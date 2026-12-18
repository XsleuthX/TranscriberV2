import { chromium, expect } from '@playwright/test';
import { createAppServer } from '../server/app.js';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import ffmpeg from 'ffmpeg-static';

await mkdir('.test-temp',{recursive:true});
const folder=await mkdtemp(path.resolve('.test-temp','reference-'));
const file=path.join(folder,'reference.mp4');
const fixture=spawnSync(ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=s=640x360:r=25:d=4',
  '-f','lavfi','-i','sine=frequency=220:duration=4','-c:v','libx264','-preset','ultrafast','-c:a','aac',file],{windowsHide:true});
if (fixture.status) throw Error(fixture.stderr);
let fail=false, hold=false, deleted=0, uploads=0, error;
const server=createAppServer({MEDIA_TEMP_DIR:folder},{providers:{fetch:async (url,init)=>{
  try {
    expect(init.headers.Authorization).toBe('Bearer test-openai');
    if(url.endsWith('/files')) {
      expect(init.body.get('purpose')).toBe('user_data');
      expect(init.body.get('expires_after[seconds]')).toBe('3600');
      expect(init.body.get('file').size).toBeGreaterThan(1000);
      expect(init.body.get('file').name).toBe('reference.mp4');
      uploads++;
      return Response.json({id:'file-test'});
    }
    if (url.endsWith('/files/file-test')) {
      expect(init.method).toBe('DELETE'); deleted++; return Response.json({deleted:true});
    }
    expect(url.endsWith('/responses')).toBeTruthy();
    const data=JSON.parse(init.body);
    expect(data.model).toBe('gpt-6.3-astra');
    expect(data.store).toBe(false);
    expect(data.tools[0]).toEqual({type:'video_read',execution:'server'});
    const content=data.input[0].content;
    expect(content[0].file_id).toBe('file-test');
    expect(data.text.format.strict).toBe(true);
    if (fail) return Response.json({error:{message:'Model unavailable'}},{status:403});
    if (hold) await new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason)));
    const match=content[1].text.includes('using only candidate IDs');
    if (match) expect(content.some(c=>c.type==='input_image')).toBeTruthy();
    const beat={title:'The opening',start:0,end:2,shot:'B-Roll',visual:'Close-up of hands',sound:'Natural sound',edit:'Build curiosity',dialogue:'',narration:'',graphic:'',graphicType:'',
      first:match?'m1':'',last:match?'m1':''};
    const plan={title:'At the workshop',beats:[beat,{...beat,start:2,end:4,title:'The reveal',shot:'Studio',first:'',last:''}]};
    return Response.json({status:'completed',output:[
      {type:'video_read_call',status:'completed',call_id:'one'},
      {type:'video_read_call_output',call_id:'one',output:{frames:[{timestamp_seconds:0}],audio:{start_seconds:0}}},
      {type:'message',content:[{type:'output_text',text:JSON.stringify(plan)}]}
    ]});
  } catch(e) { if (!init.signal?.aborted) error=e; throw e; }
}}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
  browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port);
  const button=name=>page.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog',{name:'Analyze Reference Video'});
  await page.locator('.drawer-tab button[title="AI Assistant"]').click();
  const open=()=>button('Analyze Reference Video').click();
  await open();
  await expect(dialog).toBeVisible();
  await expect(button('Analyze video')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await open();
  const importVideo=async ()=>{
    await dialog.locator('input[type=file]').setInputFiles(file);
    await expect.poll(()=>dialog.locator('video').evaluate(v=>v.duration)).toBe(4);
  };
  await importVideo();
  const key=()=>dialog.getByLabel('OpenAI API key').fill('test-openai');
  await key();
  await expect(button('Analyze video')).toBeEnabled();
  await dialog.screenshot({path:'.test-temp/reference-options.png'});
  await dialog.getByRole('radio',{name:/Rewrite for a new subject/}).check();
  await expect(button('Analyze video')).toBeDisabled();
  await dialog.locator('textarea').fill('Profile a baker');
  await dialog.getByLabel('Target length').selectOption('custom');
  await dialog.getByLabel('Target seconds').fill('30');
  await dialog.getByLabel('Analysis detail').selectOption('shots');
  await button('Analyze video').click();
  await expect(button('Add to Story')).toBeVisible();
  await expect(dialog.getByText('Story · 0:15 – 0:30')).toBeVisible();
  await dialog.getByRole('button',{name:'Reference · 0:02 – 0:04'}).click();
  await expect.poll(()=>dialog.locator('video').evaluate(v=>v.currentTime)).toBeCloseTo(2);
  await dialog.screenshot({path:'.test-temp/reference-review.png'});
  await button('Back').click();
  await dialog.getByRole('radio',{name:/Reconstruct original/}).check();
  await page.setViewportSize({width:720,height:620});
  await expect.poll(()=>dialog.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<=innerHeight)).toBe(true);
  await page.setViewportSize({width:1440,height:900});
  fail=true;
  await button('Analyze video').click();
  await expect(dialog.getByRole('alert')).toHaveText('Model unavailable');
  fail=false;hold=true;
  await button('Analyze video').click();
  await expect.poll(()=>uploads).toBe(3);
  await button('Stop analysis').click();
  await expect.poll(()=>deleted).toBe(3);
  hold=false;
  const apply=async()=>{
    await button('Analyze video').click();
    await button('Add to Story').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-story-row^="ref_"]')).toHaveCount(2);
  };
  const undo=async()=>{
    await page.getByRole('button',{name:/Undo/}).first().click();
    await expect(page.locator('[data-story-row^="ref_"]')).toHaveCount(0);
  };
  await apply();
  await expect(page.locator('[data-story-row^="ref_"] .dsrc select').first()).not.toHaveValue('');
  await expect(page.locator('[data-story-row^="ref_"] .reference-cell img')).toHaveCount(2);
  const shot=page.locator('[data-story-row^="ref_"] .dcard').first();
  await expect(shot.locator('.dnotes')).toHaveValue('Visual — Close-up of hands\nAudio — Natural sound\nEdit — Build curiosity');
  await expect(shot.locator('.dbody')).toHaveText('');
  await expect(page.locator('[data-story-row^="ref_"] .dcard')).toHaveCount(2);
  await undo();
  await open();await key();
  await apply();
  await expect(page.locator('[data-story-row^="ref_"] .dsrc select').first()).toHaveValue('');
  await page.getByLabel('Include producer notes').first().check();
  await button('Push to Multi-Timeline').first().click();
  await expect(page.locator('[data-track-id=NOTES] .mtlclip')).toHaveCount(2);
  await expect(page.locator('[data-track-id=SUB] .mtlclip')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('F4');
  await undo();
  await open();await key();
  await importVideo();
  await dialog.getByRole('radio',{name:/Assemble my footage/}).check();
  await dialog.locator('.ref-sources input').first().check();
  await apply();
  await expect(page.locator('[data-story-row^="ref_"] .dsrc select').first()).not.toHaveValue('');
  await expect(page.locator('[data-story-row^="ref_"] .dtitle').nth(1)).toHaveValue(/Shot needed/);
  expect(errors).toEqual([]);
  expect(deleted).toBe(uploads);
  console.log('Reference video modal, FFmpeg, mocked API, preview, cancellation, 4 modes and Undo passed.');
} finally {
  if (error) console.error(error);
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(folder,{recursive:true,force:true,maxRetries:5});
}

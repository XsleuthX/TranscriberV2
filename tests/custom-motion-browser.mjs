import {chromium,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import fs from 'node:fs/promises';
await fs.mkdir('.test-temp',{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.setDefaultTimeout(6500);
const errors=[],prompts=[];
page.on('pageerror',e=>{console.log(e.message);errors.push(e.message);});
const url=process.env.APP_URL||'http://localhost:4173';
const studio=page.getByRole('dialog',{name:'Motion Studio'});
const button=name=>studio.getByRole('button',{name,exact:true});
const click=name=>button(name).click();
const prompt=studio.getByLabel('Animation prompt');
const open=async()=>{
  await page.getByText('Plug-in',{exact:true}).first().click();
  await page.getByRole('button',{name:'Motion Studio',exact:true}).first().click();
  await expect(studio).toBeVisible();
};
const shot=name=>page.screenshot({path:'.test-temp/custom-'+name+'.png'});
try{
  await page.route('**/*',r=>r.request().url().startsWith(url)||!r.request().url().startsWith('http')?r.continue():r.abort());
  await page.route('**/api/keys',r=>r.fulfill({json:{openai:true,anthropic:true,deepseek:true}}));
  const plan={settings:{title:'Dawn',duration:1,background:'#10243a'},reply:'A sun rises over the horizon.',add:[
    {id:'sun',name:'Sun',type:'ellipse',w:18,h:32,x:73,y:50,color:'#feb65d',keys:[{at:0,y:78},{at:45,y:50}]},
    {id:'water',name:'Water',type:'box',w:100,h:38,x:50,y:81,color:'#136670',enter:'grow'},
    {id:'horizon',name:'Horizon',type:'line',x:50,y:62,w:100,h:2,stroke:3,enter:'draw'},
    {id:'title',name:'Title',type:'text',text:'Dawn',x:30,y:43,w:42,h:18,enter:'rise'}]};
  const responses=[plan,{settings:{background:'#000000'},changes:{color:'#ebecba'}},
    {changes:{text:'黎明',color:'#f9e6bb'},reply:'Changed just the title.'},
    {reply:'A subtitle appears after the title.',add:[{id:'line2',name:'Subtitle',type:'text',text:'First light',x:30,y:55,w:23,h:7,start:25}]},{reply:'The sun completes its rise just before halfway.'}];
  await page.route('**/api/ai',r=>{
    prompts.push(r.request().postDataJSON().messages[0].content);
    return r.fulfill({json:{content:[{type:'text',text:JSON.stringify(responses.shift())}]}});
  });
  await page.goto(url);await open();await studio.getByLabel('Template',{exact:true}).selectOption('custom');
  await click('Try an eclipse');
  await expect(studio.locator('.ca-list button')).toHaveCount(9);
  await shot('example');
  await click('Undo change');
  await prompt.fill('Animate sunrise with a title.');
  await click('Generate animation');
  await expect(studio.locator('.ca-list button')).toHaveCount(4);
  await expect(button('Pause preview')).toBeVisible();
  await click('Pause preview');
  await studio.getByLabel('Preview frame').press('End');
  await click('Select Title in preview');
  await prompt.fill('Translate it to Chinese and use a pale gold colour.');
  await click('Edit element');
  await expect(studio.locator('.ms-error')).toContainText('Unsupported');
  await expect(studio.getByRole('textbox',{name:'Text',exact:true})).toHaveValue('Dawn');
  await click('Edit element');
  await expect(studio.getByRole('textbox',{name:'Text',exact:true})).toHaveValue('黎明');
  expect(prompts[2]).toContain('Only edit element "title"');
  expect(prompts[2]).toContain('Animate sunrise');
  await shot('selected');
  await click('Undo change');await expect(studio.getByRole('textbox',{name:'Text',exact:true})).toHaveValue('Dawn');
  await click('Redo change');await expect(studio.getByRole('textbox',{name:'Text',exact:true})).toHaveValue('黎明');
  const el=button('Select Title in preview'),box=await el.boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+18,y-12,{steps:5});await page.mouse.up();
  await expect.poll(async()=>Math.round((await el.boundingBox()).x-box.x)).toBe(18);
  await click('Return to whole scene');await prompt.fill('Add a subtitle.');
  await click('Edit scene');await expect(studio.locator('.ca-list button')).toHaveCount(5);
  await click('Chat 3');await expect(studio.locator('.ca-chat')).toContainText('Changed just the title.');
  await prompt.fill('When does the sun finish rising?');
  await click('Edit scene');await expect(studio.locator('.ca-chat')).toContainText('just before halfway');
  await expect(button('Play preview')).toBeVisible();
  await studio.getByLabel('Preview frame').press('End');
  await shot('chat');
  await click('Save version');await click('Approve v1');
  await expect(button('Render to Media Pool')).toBeVisible();
  await click('Close Motion Studio');await page.waitForTimeout(1150);
  await page.reload();await open();await expect(button('Chat 4')).toBeVisible();
  await click('Edit Title');await expect(studio.getByRole('textbox',{name:'Text',exact:true})).toHaveValue('黎明');
  await click('Whole scene');await click('Render to Media Pool');
  const link=studio.getByRole('link',{name:'Download'});
  await expect(link.or(studio.locator('.ms-error'))).toBeVisible({timeout:90000});
  if(!await link.count())throw Error(await studio.locator('.ms-error').innerText());
  const [file]=await Promise.all([page.waitForEvent('download'),link.click()]);
  await file.saveAs('.test-temp/custom.mp4');
  // Inspect actual encoded frames. Browser seek completion may precede presentation.
  const rgb=execFileSync(ffmpeg,['-loglevel','error','-i','.test-temp/custom.mp4',
    '-vf','scale=320:180','-pix_fmt','rgb24','-f','rawvideo','-'],{maxBuffer:8*1024*1024,windowsHide:true});
  const stride=320*180*3;
  expect(rgb.length).toBe(stride*25);
  const pixels=[1,16].map(i=>rgb[stride*i+(90*320+233)*3]);
  expect(pixels[1]-pixels[0]).toBeGreaterThan(140);
  await click('Add to Timeline');
  await expect(page.locator('[aria-label="Program monitor"] video')).toBeVisible();
  expect(errors).toEqual([]);
  console.log('Custom AI animation passed. Simulated chat, live rendering. Sun pixel values',pixels);
}catch(e){
  await shot('failed');console.log((await page.locator('body').innerText()).slice(-450));throw e;
}finally{await browser.close();}

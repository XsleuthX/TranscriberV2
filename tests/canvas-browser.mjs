import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
await fs.mkdir('.test-temp',{recursive:true});
const url=process.env.APP_URL||'http://localhost:4173';
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:960}});
const calls=[],errors=[];
page.on('dialog',d=>d.accept());page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(15000);
const app=page.locator('dialog.cs'),status=app.getByRole('status');
const btn=name=>app.getByRole('button',{name,exact:true}),click=name=>btn(name).click();
const ready=async (match=/Preview ready/)=>{await expect(status).toContainText(match,{timeout:30000})};
const shot=name=>page.screenshot({path:'.test-temp/canvas-'+name+'.png'});
async function exportVideo(name){
  await click('Render to Media Pool');
  const link=app.locator('a[download]');
  await expect(link.or(app.locator('footer .cs-red'))).toBeVisible({timeout:420000});
  if(!await link.count())throw Error(await status.innerText());
  const [download]=await Promise.all([page.waitForEvent('download'),link.click()]);
  const path='.test-temp/'+name;
  await download.saveAs(path);
  execFileSync(ffmpeg,['-v','error','-xerror','-i',path,'-f','null','-'],{windowsHide:true});
}
try{
  await page.route('**/*',r=>r.request().url().startsWith(url)||!r.request().url().startsWith('http')?r.continue():r.abort());
  await page.route('**/api/keys',r=>r.fulfill({json:{openai:true}}));
  const code='export const defaults={name:"Beta"};export function draw({ctx,width,height,images,frame,t,motion:m,params}){m.background("#cedaff","#fbfbff");for(let i=0;i<6;i++)m.screen(images["asset"+(i+1)],i*320,0,320,180,{radius:8});m.text(params.name,width/2,height/2,120);m.cursor(width/2+t*130,640,t-.2);ctx.translate(100,0)}';
  await page.route('**/api/ai',r=>{
    calls.push(r.request().postDataJSON());
    return r.fulfill({json:{content:[{type:'text',text:calls.length===1?code:code.replace('Beta','Release')}]}})
  });
  await page.goto(url);
  await page.locator('.drawer-tab button[title="AI Assistant"]').click();
  await page.getByLabel('AI provider',{exact:true}).selectOption('openai');
  await page.getByLabel('AI model',{exact:true}).selectOption('gpt-4.1-mini');
  const open=async()=>{await page.getByText('Plug-in',{exact:true}).first().click();await page.getByRole('button',{name:'Creative Studio',exact:true}).click()};
  await open();
  if(process.env.CANVAS_DEMO){
    await click('Showcase · Canvas');await ready();await shot('demo');
    expect(await app.getByLabel('Film frame').getAttribute('max')).toBe('899');
    await click('Save version');await click('Approve v1');
    console.log('Showcase ready');
    await exportVideo('CanvasShowcase.mp4');console.log('Showcase export OK');
    await click('New');
  }
  await click('Add screenshots');
  const files=[];
  for(let i=0;i<6;i++){
    const png=await page.evaluate(i=>{
      const c=document.createElement('canvas');c.width=1920;c.height=1080;
      const ctx=c.getContext('2d');ctx.fillStyle='hsl('+i*60+' 95% 47%)';ctx.fillRect(0,0,1920,1080);
      ctx.fillStyle='white';ctx.font='80px Arial';ctx.fillText('Workspace '+(i+1),675,560);
      return c.toDataURL().split(',')[1]
    },i);
    files.push({name:'Workspace-'+(i+1)+'.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  }
  await app.locator('input[type=file]').first().setInputFiles(files);
  await expect(app.locator('aside').getByText('asset6',{exact:true})).toBeVisible();
  await app.getByLabel('Direction for asset2').fill('Focus on Translate');
  await click('Move asset2 up');
  await app.getByText('Set focus point',{exact:true}).first().click();
  await click('Focus point for asset2');
  await expect(btn('Clear focus')).toBeVisible();
  await shot('assets');
  await click('Back to brief');
  await app.getByLabel('Film duration').fill('1');
  await click('Use showcase brief');
  await expect(app.getByLabel('Creative brief')).toHaveValue(/product film/);
  await app.getByLabel('Creative brief').fill('Show all six images.');
  await app.getByLabel('Send thumbnails to AI').check();
  await click('Generate film');await ready(/Version saved/);
  const req=calls[0],prompt=req.messages[0].content;
  expect(req.frames).toHaveLength(6);expect(prompt).toContain('Focus on Translate');expect(prompt).toContain('"focus":[');
  expect(prompt).toContain('Canvas 2D');expect(prompt).toContain('"fps":60');
  expect(prompt).not.toContain('data:image');expect(prompt).toContain('"width":1920');
  expect(prompt.indexOf('Workspace-2')).toBeLessThan(prompt.indexOf('Workspace-1'));
  const colors=await app.locator('canvas').evaluate(c=>Array.from({length:6},(_,i)=>[...c.getContext('2d').getImageData(i*160+20,20,1,1).data].join('/')));
  expect(new Set(colors).size).toBe(6);
  await app.getByLabel('Send thumbnails to AI').uncheck();
  await app.getByLabel('Creative direction').fill('Use Release as the title.');
  await click('Apply direction');await ready(/Version saved/);
  expect(calls[1].frames).toBeUndefined();expect(calls[1].messages[0].content).toContain(code);
  await click('Code');expect(await app.getByLabel('Composition code').inputValue()).toContain('Release');
  await click('Play film');await expect(btn('Pause film')).toBeEnabled({timeout:30000});
  await click('Pause film');await click('Approve v2');
  await exportVideo('CanvasTest.mp4');
  console.log('Six-image generation, revision, local playback and export passed');
  await click('New');await click('Add screenshots');
  await app.locator('input[type=file]').first().setInputFiles(files.slice(0,2));
  await click('Build local reel without AI');await ready();await shot('reel');
  await app.getByLabel('Canvas frame rate').selectOption('30');
  await click('Run preview');await ready();
  expect(await app.getByLabel('Film frame').getAttribute('max')).toBe('449');
  expect(calls).toHaveLength(2);expect(errors).toEqual([]);
  console.log('Local reel, frame rate and network boundaries passed');
}catch(e){await shot('error');console.error(await status.textContent({timeout:500}).catch(()=>''),errors);throw e}
finally{await browser.close()}

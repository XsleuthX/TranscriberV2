import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import {lowerThird} from '../src/creative-examples.js';
await fs.mkdir('.test-temp',{recursive:true});
const url=process.env.APP_URL||'http://localhost:4173';
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:960}});
page.setDefaultTimeout(13000);
page.on('dialog',d=>d.accept());
const errors=[],requests=[],blocked=[];
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,400));});
page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('ERR_FAILED'))console.log(m.text().slice(0,220));});
const app=page.locator('dialog.cs'),status=app.getByRole('status');
const btn=name=>app.getByRole('button',{name,exact:true}),click=name=>btn(name).click();
const screenshot=name=>page.screenshot({path:'.test-temp/creative-'+name+'.png'});
const done=async pattern=>{
  await expect(status).toHaveText(pattern,{timeout:30000});
};
async function open(name='Creative Studio'){
  await page.getByText('Plug-in',{exact:true}).first().click();
  await expect(page.getByRole('button',{name:'Template Studio',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'3D & creative code',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name,exact:true}).click();
  if(name==='Motion Studio'){
    await expect(page.getByRole('button',{name:'My templates',exact:true})).toBeVisible();await screenshot('motion');
    await page.getByRole('button',{name:'My templates',exact:true}).click();
  }
  await expect(app).toBeVisible();
}
async function render(name){
  await click('Render to Media Pool');
  const link=app.locator('a[download]');
  await expect(link.or(app.locator('footer .cs-red'))).toBeVisible({timeout:290000});
  if(!await link.count())throw Error(await status.innerText());
  const [download]=await Promise.all([page.waitForEvent('download'),link.click()]);
  await download.saveAs('.test-temp/'+name);
}
const source=lowerThird().code;
const replies=[source,'The opening title could be cooler.',source.replace('#58dddd','#ff8855'),
  'export function Scene(){throw Error("Test failure")}',source,'Use warmer type.',source.replace('#58dddd','#fb9988'),source];
try{
  await page.route('**/*',r=>{
    const u=r.request().url();if(u.startsWith(url)||!u.startsWith('http'))return r.continue();
    blocked.push(u);return r.abort();
  });
  await page.route('**/api/keys',r=>r.fulfill({json:{openai:true}}));
  await page.route('**/api/ai',r=>{
    requests.push(r.request().postDataJSON());return r.fulfill({json:{content:[{type:'text',text:replies.shift()}]}});
  });
  await page.goto(url);
  await page.locator('.drawer-tab button[title="AI Assistant"]').click();
  await page.getByLabel('AI provider',{exact:true}).selectOption('openai');
  await page.getByLabel('AI model',{exact:true}).selectOption('gpt-4.1-mini');
  await open();
  await click('Solar bloom · Hybrid');await done(/Preview ready/);
  await screenshot('demo');
  await click('Play film');
  const video=app.locator('video');
  await expect(video).toHaveCSS('opacity','1');
  await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(.7);
  const stats=await video.evaluate(v=>({duration:v.duration,decoded:v.getVideoPlaybackQuality().totalVideoFrames,dropped:v.getVideoPlaybackQuality().droppedVideoFrames}));
  console.log('Solar bloom playback',stats);
  expect(stats.duration).toBeCloseTo(8);expect(stats.decoded).toBeGreaterThan(8);
  await click('Pause film');
  await click('Save version');await click('Approve v1');
  await click('Save template');await done(/Template saved/);
  if(process.env.RENDER_EXAMPLE)await render('Bloom.mp4');
  console.log('Native hybrid preview, version, approval, matching defaults OK');
  await click('New');
  await app.getByLabel('Film duration').fill('1');
  await app.getByLabel('Transparent').check();
  await app.getByLabel('Creative brief').fill('Lower third for Alex Chen');
  await click('Generate film');await done(/Version saved/);
  expect(requests[0].max_tokens).toBe(32768);
  await click('Review 8 frames');await done(/Review ready/);
  expect(requests[1].max_tokens).toBe(8192);
  expect(requests[1].frames.length).toBe(8);
  await click('Use as direction');await click('Apply direction');await done(/Version saved .*v2/);
  expect(requests[2].messages[0].content).toContain('cooler');
  await app.getByLabel('Creative direction').fill('Check errors');
  await click('Apply direction');await done(/Test failure/);
  await click('Repair with AI');await done(/Version saved .*v3/);
  expect(requests[4].messages[0].content).toContain('Test failure');
  await app.getByLabel('Apply one revision automatically').check();
  await click('Review and revise');await done(/Version saved .*v4/);
  expect(requests[5].frames.length).toBe(8);
  expect(requests[6].messages[0].content).toContain('Use warmer type.');
  await click('Approve v4');
  await click('Expose fields with AI');await done(/changed the sampled frames/);
  await click('Versions');
  await click('Save template');await done(/Template saved/);
  await click('Close Creative Studio');await page.waitForTimeout(950);await page.reload();await open('Motion Studio');
  await click('Lower third for Alex Chen · 4 fields');await done(/Preview ready/);
  await app.getByLabel('name',{exact:true}).fill('Rui Li');
  await click('Run preview');await done(/Preview ready/);await screenshot('template');
  await click('Play film');await expect(video).toHaveCSS('opacity','1',{timeout:30000});
  const cache=await video.evaluate(v=>v.src);await click('Pause film');
  await app.getByLabel('Film frame').fill('8');await click('Play film');
  await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(.45);
  await expect(video).toHaveCSS('opacity','1');expect(await video.evaluate(v=>v.src)).toBe(cache);await click('Pause film');
  await click('Save version');await click('Approve v1');await click('Templates');
  await app.getByText('Batch render',{exact:true}).click();
  await app.getByLabel('Batch values').fill('One\nTwo');
  await click('Render batch to Media Pool');await done(/2 added/);
  await render('Creative.webm');
  const data=execFileSync(ffmpeg,['-loglevel','error','-c:v','libvpx','-i','.test-temp/Creative.webm','-vf','scale=160:90','-f','rawvideo','-pix_fmt','rgba','-'],{maxBuffer:4e6,windowsHide:true});
  const stride=160*90*4;
  expect(data.length).toBe(stride*25);expect(data[15*stride+3]).toBe(0);
  expect(data[15*stride+(73*160+18)*4+3]).toBeGreaterThan(200);
  await click('Add to Timeline');await expect(page.locator('[aria-label="Program monitor"] video')).toBeVisible();
  console.log('Template round trip, simulated review, repair, batch and WebM alpha OK');
  await page.reload();await open();await click('New');await click('Code');
  const code=app.getByLabel('Composition code');
  await code.fill('export function Scene(){if(typeof document!=="undefined"||typeof localStorage!=="undefined")throw Error("Host access");fetch("https://blocked.invalid/preview").catch(()=>{});return <div>Safe</div>}');
  await click('Run preview');await done(/Preview ready/);
  expect(blocked.some(u=>u.includes('blocked.invalid'))).toBe(false);
  await code.fill('export function Scene(){while(true){} }');
  await click('Run preview');await click('Cancel');await done(/Cancelled/);
  await code.fill('export function Scene(){ return <div>Restored</div> }');
  await click('Run preview');await done(/Preview ready/);
  await click('New');
  await click('Assets');
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');ctx.fillStyle='red';ctx.fillRect(0,0,64,64);return c.toDataURL().split(',')[1];});
  await app.locator('input[type=file]').first().setInputFiles({name:'square.png',buffer:Buffer.from(png,'base64'),mimeType:'image/png'});
  await expect(app.locator('aside').getByText('asset1',{exact:true})).toBeVisible();
  await click('Code');
  await code.fill('import React from "react";import {AbsoluteFill,useCurrentFrame} from "remotion"; export default function Poster({assets}){return <AbsoluteFill><img src={assets.asset1} width={200} height={200}/></AbsoluteFill>}');
  await click('Run preview');await done(/Preview ready/);
  expect(await app.locator('canvas').evaluate(c=>c.getContext('2d').getImageData(20,20,1,1).data[0])).toBeGreaterThan(225);
  // One large image in eight clip cards used to exceed the JSX markup limit.
  const large=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=800;
    const ctx=c.getContext('2d');ctx.fillStyle='#ed152e';ctx.fillRect(0,0,800,800);
    const strip=ctx.getImageData(0,0,800,256);
    for(let i=0;i<strip.data.length;i+=65536)crypto.getRandomValues(new Uint8Array(strip.data.buffer,i,Math.min(65536,strip.data.length-i)));
    ctx.putImageData(strip,0,0);
    return c.toDataURL().split(',')[1];
  });
  expect(large.length*8).toBeGreaterThan(4500000);
  await click('Assets');
  await app.locator('input[type=file]').first().setInputFiles({name:'thumb.png',buffer:Buffer.from(large,'base64'),mimeType:'image/png'});
  await expect(app.locator('aside').getByText('asset2',{exact:true})).toBeVisible();
  await click('Code');
  await code.fill('export function Scene({assets}){return <div style={{display:"flex"}}>{Array.from({length:8},(_,i)=><img key={i} width={180} height={180} src={assets.asset2}/>)}<div style={{width:180,height:180,backgroundImage:"url("+assets.asset2+")",backgroundSize:"cover"}}/><svg width="180" height="180"><image href={assets.asset2} width="180" height="180"/></svg></div>}');
  await click('Run preview');await done(/Preview ready/);
  const channels=await app.locator('canvas').evaluate(c=>Array.from({length:10},(_,i)=>Array.from(c.getContext('2d').getImageData(i*90+45,60,1,1).data)));
  for(const [r,g,b] of channels){expect(r).toBeGreaterThan(210);expect(g).toBeLessThan(50);expect(b).toBeLessThan(80);}
  await code.fill('export function Scene(){return <div>{"x".repeat(4500001)}</div>}');
  await click('Run preview');await done(/frame layout exceeds/);
  console.log('Local image composition, repeated thumbnails and layout guard OK');
  await click('Close Creative Studio');
  await page.waitForTimeout(1000);
  await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const r=indexedDB.open('transcriber',1);r.onsuccess=()=>resolve(r.result);});
    await new Promise(resolve=>{
      const tx=db.transaction('projects','readwrite'),store=tx.objectStore('projects'),r=store.get('current');
      r.onsuccess=()=>{
        const doc=r.result;doc.ui.ws='story';
        doc.rows=[{id:'row',label:'',cards:[{id:'gfx',kind:'caption',col:'video',body:'Maya Chen',label:'Name Super',cueRefs:[],sourceCueRefs:[]}]}];
        doc.mtl.clips=[];store.put(doc,'current');
      };
      tx.oncomplete=resolve;
    });db.close();
  });
  await page.reload();await page.keyboard.press('F4');
  await page.getByRole('button',{name:'Motion Studio',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Motion Studio'}).getByRole('button',{name:'Creative Studio',exact:true}).click();
  await expect(app.getByLabel('Creative brief')).toHaveValue('Maya Chen');
  await click('Studio ID · 2D');await done(/Preview ready/);
  await app.getByLabel('Film duration').fill('1');await click('Run preview');await done(/Preview ready/);
  await click('Save version');await click('Approve v1');await render('Card.webm');await click('Attach to card');
  await expect(page.getByRole('button',{name:/Motion Studio ✓/}).first()).toBeVisible();
  console.log('Story Assembly handoff OK');
  expect(errors).toEqual([]);
  console.log('Worker isolation, cancellation and restart OK',requests.length,'simulated requests');
}catch(e){
  await screenshot('error');console.log('Status:',await status.textContent({timeout:900}).catch(()=>''));throw e;
}finally{await browser.close();}

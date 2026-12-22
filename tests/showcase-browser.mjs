import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
await fs.mkdir('.test-temp',{recursive:true});
const url=process.env.APP_URL||'http://localhost:4173';
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:960}});
const errors=[],calls=[];
page.on('dialog',d=>d.accept());
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(25000);
const app=page.locator('dialog.cs'),btn=name=>app.getByRole('button',{name,exact:true}),click=name=>btn(name).click();
const status=app.getByRole('status');
const video=app.locator('video');
try{
  await page.route('**/*',r=>r.request().url().startsWith(url)||!r.request().url().startsWith('http')?r.continue():r.abort());
  await page.route('**/api/keys',r=>r.fulfill({json:{openai:true}}));
  const half='export function Scene({frame,assets}){\nconst source=assets["asset"+(1+Math.floor(frame*6/375))];\nreturn <im';
  const rest='return <img src={source} style={{width:"100%"}}/>;\n}';
  await page.route('**/api/ai',r=>{
    calls.push(r.request().postDataJSON());
    return r.fulfill({json:{incomplete:calls.length===1,content:[{type:'text',text:calls.length===1?half:rest}]}});
  });
  await page.goto(url);
  await page.locator('.drawer-tab button[title="AI Assistant"]').click();
  await page.getByLabel('AI provider',{exact:true}).selectOption('openai');
  await page.getByLabel('AI model',{exact:true}).selectOption('gpt-4.1-mini');
  await page.getByText('Plug-in',{exact:true}).first().click();
  await page.getByRole('button',{name:'Creative Studio',exact:true}).click();
  for(const [name,seconds] of [['Foldable · 3D',15],['Studio ID · 2D',5]]){
    await click(name);await expect(status).toContainText('Preview ready',{timeout:30000});
    await click('Play film');await expect(video).toHaveCSS('opacity','1');
    await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(1.1);
    const stats=await video.evaluate(v=>({duration:v.duration,frames:v.getVideoPlaybackQuality().totalVideoFrames,dropped:v.getVideoPlaybackQuality().droppedVideoFrames}));
    console.log(name,stats);
    expect(stats.duration).toBeCloseTo(seconds,1);
    expect(stats.frames-stats.dropped).toBeGreaterThan(12);
    await click('Pause film');
    await app.getByLabel('Film frame').fill('30');await click('Play film');
    await expect(video).toHaveCSS('opacity','1');
    await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(1.35);
    await click('Pause film');
    await click('New');
  }
  await click('Assets');
  for(let i=1;i<=6;i++){
    const png=await page.evaluate(n=>{
      const c=document.createElement('canvas');c.width=1280;c.height=720;
      const ctx=c.getContext('2d');ctx.fillStyle='hsl('+n*50+' 80% 40%)';ctx.fillRect(0,0,1280,720);
      ctx.font='50px Arial';ctx.fillStyle='white';ctx.fillText('Workspace '+n,50,120);
      return c.toDataURL().split(',')[1];
    },i);
    await app.locator('input[type=file]').first().setInputFiles({name:'Workspace-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await expect(app.locator('aside').getByText('asset'+i,{exact:true})).toBeVisible();
  }
  await app.getByLabel(/Send reference thumbnails/).check();await click('Direction');
  const brief='Create a 15-second Transcriber UI showcase. Use six screens in sequence. '+('Keep each screenshot readable. '.repeat(155))+'From footage to story.';
  await app.getByLabel('Creative brief').fill(brief);
  await click('Generate film');await expect(btn('Finish script')).toBeVisible();
  expect(calls).toHaveLength(1);expect(calls[0].max_tokens).toBe(32768);
  expect(calls[0].frames.length).toBe(6);expect(calls[0].messages[0].content).toContain('From footage to story.');
  await click('Finish script');await expect(status).toContainText('Version saved',{timeout:30000});
  expect(calls).toHaveLength(2);
  const prompt=calls[1].messages[0].content;
  expect(prompt).toContain('const source=assets');expect(prompt).not.toContain('return <im');
  await click('Code');
  expect(await app.getByLabel('Composition code').inputValue()).toBe(half.slice(0,half.lastIndexOf('\n')+1)+rest);
  expect(errors).toEqual([]);
  console.log('Six-image composition and explicitly requested continuation passed.');
}catch(e){await page.screenshot({path:'.test-temp/showcase-error.png'});console.log(await status.textContent({timeout:1500}).catch(()=>''));throw e;}
finally{await browser.close();}
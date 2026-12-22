import {seedLegacy,openLegacy} from './legacy-studio.mjs';
import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
await fs.mkdir('.test-temp',{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
const page=await browser.newPage({viewport:{width:1480,height:940}});
page.setDefaultTimeout(10000);
const errors=[],prompts=[];
page.on('pageerror',e=>{console.log('page error',e.message);errors.push(e.message);});
page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('ERR_FAILED'))console.log(m.text().slice(0,400));});
page.on('dialog',d=>d.accept());
const url=process.env.APP_URL||'http://localhost:4173';
const studio=page.getByRole('dialog',{name:'3D Studio'});
const btn=name=>studio.getByRole('button',{name,exact:true});
const click=name=>btn(name).click();
const shot=name=>page.screenshot({path:'.test-temp/director-'+name+'.png'});
const status=studio.getByRole('status');
const open=async()=>{
  await page.getByText('Plug-in',{exact:true}).first().click();
  await openLegacy(page);
  await expect(studio).toBeVisible();
};
const ready=async()=>{
  await expect(studio.locator('.ds-error').or(btn('Play preview').and(studio.locator('button:enabled')))).toBeVisible({timeout:30000});
  if(await studio.locator('.ds-error').count())throw Error(await status.innerText());
};
const render=async file=>{
  await click('Render to Media Pool');
  const link=studio.locator('a[download]');
  await expect(link.or(studio.locator('.ds-error'))).toBeVisible({timeout:300000});
  if(!await link.count())throw Error(await status.innerText());
  const [dl]=await Promise.all([page.waitForEvent('download'),link.click()]);
  await dl.saveAs('.test-temp/'+file);
  console.log(file,(await fs.stat('.test-temp/'+file)).size);
};
try{
  await page.route('**/*',r=>r.request().url().startsWith(url)||!r.request().url().startsWith('http')?r.continue():r.abort());
  await page.route('**/api/keys',r=>r.fulfill({json:{openai:true,anthropic:true,deepseek:true}}));
  const responses=[
    JSON.stringify({title:'First light',shots:[{title:'Reveal',action:'Spin a blue knot',seconds:.5},{title:'Hold',action:'End on gold',seconds:.5}]}),
    'add("group","Rig",{r:[0,t*60,0]});add("knot","Knot",{parent:"Rig",color:"#348aff",r:[0,0,t*70],s:3});add("text","Name",{text:"Hello",y:86});',
    'return {color:"#ffd281"};',
    'return o.id==="Name"?{text:"星光"}:{};'
  ];
  await page.route('**/api/ai',r=>{
    prompts.push(r.request().postDataJSON().messages[0].content);
    return r.fulfill({json:{content:[{type:'text',text:responses.shift()}]}});
  });
  await page.goto(url);await seedLegacy(page);await open();
  await click('Phone Duo demo');await ready();await shot('duo');
  const scrub=studio.getByLabel('3D preview frame');
  const at=async i=>{await scrub.fill(String(i));await page.waitForTimeout(400);};
  await at(24);await shot('detail');
  await at(324);await shot('hero');
  await click('Play preview');await expect.poll(()=>scrub.evaluate(el=>+el.value)).not.toBe(324);await click('Pause preview');
  await click('Save version');await click('Approve v1');
  if(process.env.RENDER_DUO)await render('Phone-Duo.mp4');
  if(process.env.DEMO_ONLY){console.log('Demo OK');}else{
    await click('New');
    await studio.getByLabel('Duration',{exact:true}).fill('1');
    await studio.getByLabel('Creative brief').fill('A spinning blue knot.');
    await click('Plan shots');
    await expect(studio.getByLabel('Shot 2 title')).toHaveValue('Hold');
    await studio.getByLabel('Shot 2 action').fill('Finish in teal');
    await click('Generate scene');await ready();
    expect(prompts[1]).toContain('Finish in teal');
    await studio.getByLabel('Edit target').selectOption('object:Knot');
    await studio.getByLabel('Revision').fill('Use golden metal');
    await click('Apply direction');await ready();
    await expect(studio.locator('.ds-tree')).toContainText('Knot');
    await studio.getByLabel('Edit target').selectOption('shot:1');
    await studio.getByLabel('Revision').fill('Localise the title');
    await click('Apply direction');await ready();
    await click('Undo edit');await ready();await click('Redo edit');await ready();
    await click('Save version');await click('Approve v1');
    await click('Close 3D Studio');await page.waitForTimeout(1100);await page.reload();await open();
    await click('Run preview');await ready();await shot('knot');
    await render('knot.mp4');
    const data=execFileSync(ffmpeg,['-loglevel','error','-i','.test-temp/knot.mp4','-vf','scale=160:90','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:4e6,windowsHide:true});
    const stride=160*90*3;
    expect(data.length).toBe(stride*25);
    expect(data.subarray(0,stride).equals(data.subarray(10*stride,11*stride))).toBe(false);
    await click('Add to Timeline');
    await expect(page.locator('[aria-label="Program monitor"] video')).toBeVisible();
    await page.reload();await open();await click('New');
    await studio.getByLabel('Duration',{exact:true}).fill('1');
    await studio.getByLabel('Transparent background').check();
    await click('Assets');
    const upload=studio.locator('input[type=file]').first();
    await upload.setInputFiles({name:'logo.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><circle fill="#ed0750" cx="64" cy="64" r="60"/></svg>')});
    await expect(status).toHaveText(/Linked asset1/);
    const xyz=Buffer.from(new Float32Array([-1,-1,0,1,-1,0,0,1,0]).buffer);
    const model={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],
      buffers:[{byteLength:36,uri:'data:application/octet-stream;base64,'+xyz.toString('base64')}],bufferViews:[{buffer:0,byteLength:36}],
      accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-1,-1,0],max:[1,1,0]}]};
    await upload.setInputFiles({name:'mesh.gltf',mimeType:'model/gltf+json',buffer:Buffer.from(JSON.stringify(model))});
    await expect(status).toHaveText(/Linked asset2/);
    await click('Code');
    await studio.getByLabel('Animation code').fill('add("model","Triangle",{asset:"asset2",p:[-1,0,0]});add("image","Logo",{asset:"asset1",p:[1,0,0],s:1+t});');
    await btn('Run preview').first().click();await ready();
    await click('Save version');await click('Approve v1');await render('assets.webm');
    const rgba=execFileSync(ffmpeg,['-loglevel','error','-c:v','libvpx','-i','.test-temp/assets.webm','-vf','scale=160:90','-frames:v','1','-f','rawvideo','-pix_fmt','rgba','-'],{windowsHide:true});
    const pixel=(x,y)=>rgba.subarray((y*160+x)*4,(y*160+x+1)*4);
    expect(pixel(0,0)[3]).toBeLessThan(10);
    expect(pixel(62,45)[3]).toBeGreaterThan(240);
    expect(pixel(98,45)[3]).toBeGreaterThan(240);
    expect(pixel(98,45)[0]).toBeGreaterThan(175);
    expect(errors).toEqual([]);
    console.log('3D Studio passed',prompts.length,'simulated provider requests.');
  }
}catch(e){await shot('error');console.log((await studio.innerText({timeout:1500}).catch(()=>'' )).slice(-370));throw e;}
finally{await browser.close();}

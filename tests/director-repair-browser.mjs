import {seedLegacy,openLegacy} from './legacy-studio.mjs';
import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
const url=process.env.APP_URL||'http://localhost:4173';
const brief=(await fs.readFile('tests/fixtures/foldable-brief.txt','utf8')).trim().replaceAll('\r','');
const scene=await fs.readFile('tests/fixtures/foldable-scene.txt','utf8');
const bad='const x=1;\nadd("camera","Camera",{p});';
const invalidColor='add("plane","Left Wallpaper Wave 0",{color:"#4a81c99"});';
const replies=[bad,invalidColor,invalidColor,scene,'return {p};'];
const posted=[];
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.setDefaultTimeout(18000);
const studio=page.getByRole('dialog',{name:'3D Studio'});
const btn=name=>studio.getByRole('button',{name,exact:true});
const click=name=>btn(name).click();
const status=studio.getByRole('status');
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await fs.mkdir('.test-temp',{recursive:true});
  await page.route('**/*',r=>r.request().url().startsWith(url)||!r.request().url().startsWith('http')?r.continue():r.abort());
  await page.route('**/api/keys',r=>r.fulfill({json:{openai:true}}));
  await page.route('**/api/ai',r=>{
    posted.push(r.request().postDataJSON());
    return r.fulfill({json:{content:[{type:'text',text:replies.shift()}]}});
  });
  await page.goto(url);await seedLegacy(page);
  await page.locator('.drawer-tab button[title="AI Assistant"]').click();
  await page.getByLabel('AI provider',{exact:true}).selectOption('openai');
  await page.getByLabel('AI model',{exact:true}).selectOption('gpt-4.1-mini');
  await page.getByText('Plug-in',{exact:true}).first().click();
  await openLegacy(page);await click('New');
  await click('Assets');
  await studio.locator('input[type=file]').first().setInputFiles(process.env.TEST_IMAGE||{
    name:'example.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><circle fill="blue" cx="64" cy="64" r="60"/></svg>')
  });
  await expect(status).toHaveText(/Linked asset1/);
  await studio.getByLabel(/Send up to four/).check();
  const field=studio.getByLabel('Creative brief');
  await field.fill('a'.repeat(16001));
  await expect(field).toHaveValue('a'.repeat(16001));
  await expect(btn('Generate scene')).toBeDisabled();
  await field.fill(brief);
  await expect(field).toHaveValue(brief);
  await click('Generate scene');
  await expect(status).toHaveText(/Scene line 2 .*'p' is not defined/);
  await expect(field).toHaveValue(brief);
  expect(posted).toHaveLength(1);
  expect(posted[0].messages[0].content).toContain(JSON.stringify(brief));
  expect(posted[0].messages[0].content).toContain('Reference frames in order: asset1');
  expect(posted[0].frames[0].image).toMatch(/^data:image\/jpeg;base64,/);
  await page.screenshot({path:'.test-temp/repair-panel.png'});
  await click('Repair with AI');
  await expect(status).toHaveText(/Frame 1 .*Left Wallpaper Wave 0 .*color = #4a81c99.*#RRGGBB/);
  expect(posted).toHaveLength(2);
  expect(posted[1].messages[0].content).toContain(JSON.stringify(bad));
  expect(posted[1].messages[0].content).toContain("'p' is not defined");
  await click('Repair with AI');
  await expect(studio.getByText(/The same error returned/)).toBeVisible();
  expect(posted[2].messages[0].content).toContain('color = #4a81c99');
  await click('Repair with AI');
  await expect(status).toHaveText(/Preview ready .*375 frames/,{timeout:20000});
  expect(posted[3].messages[0].content).toContain('same error');
  await expect(studio.locator('.ds-tree')).toContainText('Left pivot');
  const scrub=studio.getByLabel('3D preview frame');
  for(const i of [32,105,145,196,324]){
    await scrub.fill(String(i));await page.waitForTimeout(350);
    await studio.locator('canvas').screenshot({path:'.test-temp/fold-'+i+'.png'});
  }
  if(process.env.RENDER_FOLD){
    await click('Save version');await click('Approve v1');await click('Render to Media Pool');
    const link=studio.locator('a[download]');
    await expect(link).toBeVisible({timeout:240000});
    const [dl]=await Promise.all([page.waitForEvent('download'),link.click()]);
    await dl.saveAs('.test-temp/Foldable.mp4');
  }
  await studio.getByLabel('Edit target').selectOption('object:Left pivot');
  await studio.getByLabel('Revision').fill('Shift the pivot');
  await click('Apply direction');
  await expect(status).toHaveText(/Override 1 line 1 .*'p' is not defined/);
  await expect(btn('Play preview')).toBeEnabled();
  await studio.getByText('Inspect failed code',{exact:true}).click();
  await studio.getByLabel('Failed code').fill('return {p:[-.012,0,0]};');
  await click('Test edited code');
  await expect(status).toHaveText(/Preview ready .*375 frames/,{timeout:20000});
  expect(posted).toHaveLength(5);
  expect(errors).toEqual([]);
  console.log('Foldable passed',brief.length,'characters, actual local thumbnail bytes in intercepted request',posted[0].frames[0].image.length,'AI repair and local repair, 375 frames');
}catch(e){
  console.log('status',await status.textContent({timeout:900}).catch(()=>''),errors);
  await page.screenshot({path:'.test-temp/repair-error.png'});throw e;
}finally{await browser.close();}

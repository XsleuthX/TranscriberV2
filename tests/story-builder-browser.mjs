import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
await fs.mkdir('.test-temp',{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_CHANNEL==='chromium'?{}:{channel:process.env.BROWSER_CHANNEL||'msedge'})});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],prompts=[];
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/keys',r=>r.fulfill({json:{openai:true,anthropic:true,deepseek:true}}));
  const plan={title:'A garden at sunrise',beats:[
    {title:'First light',clips:['c2'],visual:'Open on the wide shot.',narration:'Before the city wakes, the garden is already changing.',graphicType:'Title Card',graphic:'First light',soundType:'Music',sound:'Begin with a quiet piano phrase.'},
    {title:'Why I keep coming back',clips:['c1'],edit:'Let the answer breathe.',graphicType:'GFX',graphic:'Every morning'},
    {title:'Closing reflection',clips:['c3'],missing:'A wide view of the garden at dusk.'}
  ]};
  await page.route('**/api/ai',r=>{
    prompts.push(r.request().postDataJSON().messages[0].content);
    const result=prompts.length===1?{title:'No',beats:[{title:'Unselected',clips:['c4']}]}:plan;
    return r.fulfill({json:{content:[{type:'text',text:JSON.stringify(result)}]}});
  });
  await page.goto(process.env.APP_URL||'http://localhost:4173');
  const read=()=>page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const r=indexedDB.open('transcriber',1);r.onsuccess=()=>resolve(r.result);});
    const doc=await new Promise(resolve=>{const r=db.transaction('projects').objectStore('projects').get('current');r.onsuccess=()=>resolve(r.result);});db.close();return doc;
  });
  await expect.poll(async()=>!!(await read())?.mtl).toBe(true);
  const base=await read();
  const asset=(name,footageType,label,dialogue,description,out)=>({name,type:'local',footageType,offline:true,duration:60,url:null,words:[],cuesB:[],
    clips:[{id:'first',shot:footageType,label,description,topics:'Garden',in:1,out,enabled:true,color:'#2055af'}],
    cues:dialogue?[{id:'s1',textOverride:dialogue,startOverride:1,endOverride:out}]:[]});
  const media={
    one:asset('Garden interview.mp4','Interview','An early start','I come back every morning because the flowers never look the same.','',13),
    two:asset('Pond.mp4','B-Roll','Lilies at sunrise','Do not send ambient speech','Sunlight breaks through the trees above a pond of water lilies.',8),
    three:asset('Archive.mp4','Archive','The first season','It started with a single flowerpot.','An old photograph of the garden.',6),
    four:asset('Private.mp4','Interview','Unrelated','Never send this transcript','',5)};
  const doc={...base,media,activeAsset:'one',rows:[{id:'keep',isSection:true,sectionLabel:'Keep me',cards:[]}],ui:{...base.ui,ws:'timeline',track:'A'}};
  await page.evaluate(async doc=>{const db=await new Promise(resolve=>{const r=indexedDB.open('transcriber',1);r.onsuccess=()=>resolve(r.result);});await new Promise(resolve=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').put(doc,'current');tx.oncomplete=resolve;});db.close();},doc);
  await page.reload();await page.keyboard.press('F3');
  const lib=page.locator('.cl-lib'),dialog=page.getByRole('dialog',{name:'Story Builder'});
  const click=(node,name)=>node.getByRole('button',{name,exact:true}).click();
  const shot=name=>page.screenshot({path:'.test-temp/clip-builder-'+name+'.png'});
  await lib.getByLabel('Select An early start',{exact:true}).check();
  await click(lib,'Story Builder');
  await expect(dialog.getByLabel('Use An early start')).toBeChecked();
  await dialog.getByLabel('Filter collection').selectOption({label:'B-Roll (1)'});
  await dialog.getByLabel('Select matches').check();
  await dialog.getByLabel('Filter collection').selectOption({label:'Archive (1)'});
  await dialog.getByLabel('Select matches').check();
  await dialog.getByLabel('Filter collection').selectOption('');
  await click(dialog,'Selected only');
  await expect(dialog).toContainText('3 selected');
  await dialog.getByLabel('Story angle').fill('Follow the gardener through a morning. Show how a private ritual grew into a neighbourhood garden.');
  await dialog.getByLabel('Target runtime').fill('0:25');
  await page.setViewportSize({width:1280,height:720});
  await shot('brief');
  await click(dialog,'Build draft');
  await expect(dialog.getByRole('alert')).toContainText('outside');
  expect((await read()).rows).toHaveLength(1);
  await click(dialog,'Build draft');
  await expect(dialog).toContainText('3 rows · 0:24 / 0:25 target');
  expect(prompts[1]).not.toContain('Never send this');
  expect(prompts[1]).not.toContain('Do not send ambient');
  await page.setViewportSize({width:1440,height:900});
  await shot('review');
  await click(dialog,'Move row 2 up');
  await dialog.getByLabel('Include row 3').uncheck();
  await expect(dialog).toContainText('2 rows · 0:19');
  await dialog.getByLabel('Row 2 Voice-over').fill('The garden wakes early.');
  await click(dialog,'Append to Story');
  await expect.poll(async()=>(await read()).rows.length).toBe(4);
  const rows=(await read()).rows;
  expect(rows[0].id).toBe('keep');
  expect(rows[1].sectionLabel).toBe(plan.title);
  expect(rows[2].cards[0]).toMatchObject({assetKey:'one',libraryClipId:'first',cueRefs:['s1'],sin:1,sout:13});
  expect(rows[3].cards[0].cueRefs).toEqual([]);
  expect(rows[3].cards[1].body).toBe('The garden wakes early.');
  await expect(page.locator('.dcard').first()).toBeVisible();
  await shot('story');
  await page.getByRole('button',{name:/Undo/}).first().click();
  await expect.poll(async()=>(await read()).rows.length).toBe(1);
  await page.locator('.drawer-tab button[title="AI Assistant"]').click();
  await click(page.locator('.ref-launch').filter({hasText:'Story Builder'}).locator('..'),'Story Builder');
  await expect(dialog).toContainText('0 selected');
  await dialog.getByLabel('Use An early start').check();
  await dialog.getByLabel('Use Lilies at sunrise').check();
  await dialog.getByLabel('Use The first season').check();
  await click(dialog,'Build draft');
  await click(dialog,'Append to Story');
  await expect.poll(async()=>(await read()).rows.length).toBe(5);
  await page.reload();
  await expect.poll(async()=>(await read()).rows[2]?.cards[0]?.assetKey).toBe('two');
  expect(errors).toEqual([]);
  console.log('Story Builder selection, evidence boundaries, preview, reorder, omit, VO editing, source links, undo, sidebar entry and reload OK');
}finally{await browser.close();}

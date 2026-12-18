import {chromium,expect} from '@playwright/test';
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_CHANNEL==='chromium'?{}:{channel:process.env.BROWSER_CHANNEL||'msedge'})});
try {
  const page=await browser.newPage({viewport:{width:1440,height:922}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/keys',r=>r.fulfill({json:{openai:true,anthropic:true,deepseek:true}}));
  await page.goto(process.env.APP_URL||'http://localhost:4173');
  const read=()=>page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const r=indexedDB.open('transcriber',1);r.onsuccess=()=>resolve(r.result);});
    const doc=await new Promise(resolve=>{const r=db.transaction('projects').objectStore('projects').get('current');r.onsuccess=()=>resolve(r.result);});db.close();return doc;
  });
  await expect.poll(async()=>!!(await read())?.mtl).toBe(true);
  const base=await read();

  const asset=name=>({name,type:'local',offline:true,duration:36,url:null,clips:[],words:[],cuesB:[],
    cues:['Opening remarks','On public transport','Final thoughts'].map((line,i)=>({id:'line'+i,textOverride:line,startOverride:2+i*4,endOverride:5+i*4}))});
  const one=asset('Camera A.mp4'),two=asset('Camera B.mp4');
  two.cues[1].textOverride='Travel by train';
  const passage='我第一次去那片池塘的时候，看到水面上只有几片叶子。每天早上出门，我都会绕过去看一眼，看看有没有新的花苞。后来，邻居也开始一起照顾这些花。';
  two.cues[0].textOverride='你是从什么时候开始种荷花的？';
  two.cues[1].textOverride=passage+'有一年夏天，池子里第一朵荷花开了。那天刚下过雨，我拿着手机拍了张照片，发到我们小区的群里。没过几分钟，楼下就来了好几个人，连平常不太出门的老先生也下来了。他说，小时候家门口也有这么一个池塘。后来他每天都带着孙女来看花，小姑娘还给每一朵花取了名字。以前大家在电梯里见面，只是点点头，现在总会停下来聊几句。';
  two.duration=80;
  Object.assign(two.cues[1],{startOverride:6,endOverride:62});
  Object.assign(two.cues[2],{startOverride:63,endOverride:67});
  two.cues[2].textOverride='后来是谁帮你照顾这个花园？';
  two.cues.forEach((c,i)=>c.speaker=i===1?'Speaker 2':'Speaker 1');
  one.clips=[];
  const doc={...base,media:{one,two:{...two,footageType:'Interview'}},activeAsset:'one',rows:[{id:'sec',isSection:true,sectionLabel:'Intro',cards:[]},{id:'target',label:'Travel',cards:[]}],ui:{...base.ui,ws:'timeline',track:'A'}};
  await page.evaluate(async doc=>{const db=await new Promise(resolve=>{const r=indexedDB.open('transcriber',1);r.onsuccess=()=>resolve(r.result);});await new Promise(resolve=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').put(doc,'current');tx.oncomplete=resolve;});db.close();},doc);
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>console.error(e.message));
  await page.reload();await page.keyboard.press('F3');
  const lib=page.locator('.cl-lib'),editor=page.locator('.cl-dialog');
  const button=(s,name)=>s.getByRole('button',{name,exact:true});
  const click=(s,name)=>button(s,name).click();
  const shot=name=>page.screenshot({path:'.test-temp/clip-'+name+'.png'});

  const {default:ffmpeg}=await import('ffmpeg-static');
  const {execFileSync}=await import('node:child_process');
  const names=['Archive.mp4','Broll.mp4'];
  const list=names.map(name=>'.test-temp/'+name);
  for(const file of list)execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i',
    'color=red:d=1.4:r=25[a];color=blue:d=2.2:r=25[b];color=green:d=1.4:r=25[c];[a][b][c]concat=n=3:v=1:a=0',
    '-c:v','libx264','-y',file],{windowsHide:true});
  await expect(lib).toBeVisible();
  await page.locator('[title="Open Media Pool"]').first().click();
  await page.locator('input[type=file][accept^="video"]').first().setInputFiles(list);
  await page.keyboard.press('Escape');
  await expect(page.locator('.vhead')).toHaveText('Archive.mp4');
  await page.locator('input[accept=".srt,.vtt"]').first().setInputFiles({name:'voice.srt',mimeType:'text/plain',buffer:Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nShared voice\n\n2\n00:00:04,000 --> 00:00:04,850\nWater lilies\n')});
  const archive=d=>Object.values(d.media).find(a=>a.name==='Archive.mp4');
  await expect.poll(async()=>archive(await read())?.cues.length).toBe(2);
  let scans=0,calls=0;
  page.on('request',r=>{if(r.url().includes('/api/media/shots?'))scans++;});
  await page.route('**/api/ai',async r=>{
    calls++;
    const body=r.request().postDataJSON(),prompt=body.messages[0].content;
    if(prompt.includes('SOURCE CUES:')){
      expect(body.frames).toBeUndefined();
      expect(prompt).toContain('travel by public transport');
      expect(prompt).toContain('"maxCount":1');
      expect(prompt).toContain('"maxTotal":6');
      expect(prompt).not.toContain('Shared voice');
      expect(prompt).not.toContain(passage);
      return r.fulfill({json:{content:[{type:'text',text:JSON.stringify({clips:[
        {from:'c2',to:'c2',label:'Transport',score:97},{from:'c3',to:'c3',label:'Other',score:40}]})}]}});
    }
    const rows=JSON.parse(prompt.split('\nINPUT\n')[1]);
    expect(rows.filter(c=>c.type==='Interview').map(c=>c.dialogue)).toEqual(['On public transport']);
    expect(body.frames.length).toBe(4);
    expect(rows.filter(c=>c.type==='Interview').every(c=>c.dialogue&&!c.visual)).toBe(true);
    expect(rows.filter(c=>c.type==='B-Roll').every(c=>c.visual&&!c.dialogue)).toBe(true);
    expect(rows.filter(c=>c.type==='Archive'&&c.dialogue==='Shared voice')).toHaveLength(2);
    const clips=rows.map(c=>({id:c.id,title:'Log '+c.id,description:'Scene '+c.type,people:['Editor'],locations:['Marina Bay'],
      shotSize:'Wide',activities:['Walking'],topics:['Heritage'],in:999,out:9999}));
    await r.fulfill({json:{content:[{type:'text',text:JSON.stringify({clips})}]}});
  });
  await click(lib,'Log footage');
  const dialog=page.locator('.log-dialog');
  for(const [name,type] of [['Camera A.mp4','Interview'],['Broll.mp4','B-Roll'],['Archive.mp4','Archive']])
    await dialog.getByLabel('Footage type for '+name).selectOption(type);
  await click(dialog.locator('.log-source').filter({hasText:'Camera A.mp4'}),'Make active');
  await expect(dialog.locator('.log-source').filter({hasText:'Camera B.mp4'}).getByRole('checkbox')).toBeDisabled();
  await dialog.getByLabel('Shot size for Broll.mp4').selectOption('Close-up');
  await click(dialog,'Find clips');
  await expect(dialog.getByRole('alert')).toContainText('count or total runtime');
  expect(calls).toBe(0);
  await dialog.getByLabel('Interview topic').fill('travel by public transport');
  await dialog.getByLabel('Quote count').fill('1');
  await dialog.getByLabel('Total runtime').fill('0:06');
  await shot('profiles');
  await click(dialog,'Find clips');
  await expect(dialog.locator('.log-draft')).toHaveCount(5,{timeout:15000});
  expect(scans).toBe(1);expect(calls).toBe(1);
  await expect(dialog).toContainText('1 interview quote');
  await expect(dialog).not.toContainText('Opening remarks');
  await expect(dialog.locator('.is-quote .clip-words')).toHaveText('On public transport');
  await expect(dialog.locator('.is-quote details')).not.toHaveAttribute('open');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await click(dialog,'AI log selected');
  await expect(dialog.getByText('AI logged',{exact:true})).toHaveCount(5);
  await shot('logged');
  await click(dialog,'Save to library');
  await expect(lib.locator('article')).toHaveCount(5);
  await expect.poll(async()=>archive(await read())?.clips.length).toBe(3);
  const saved=await read();
  expect(archive(saved).clips.map(c=>[c.in,c.out,c.shot,c.cueRefs.length])).toEqual([[0,1.4,'Archive',1],[1.4,3.6,'Archive',1],[3.6,5,'Archive',1]]);
  expect(saved.media.one.clips[0]).toMatchObject({in:6,out:9,shot:'Interview',shotSize:''});
  expect(Object.values(saved.media).find(a=>a.name==='Broll.mp4').clips[0]).toMatchObject({in:0,out:5,shot:'B-Roll',shotSize:'Close-up'});
  await page.reload();await expect(lib.locator('article')).toHaveCount(5);
  await click(lib,'Collections');
  await expect(lib.locator('.log-gallery')).toContainText('Activities');
  await shot('collections');
  await lib.locator('.log-gallery button').filter({hasText:'Marina Bay'}).click();
  await click(lib,'+ Combine filters');
  await lib.getByLabel('Collection',{exact:true}).selectOption({label:'Close-up (1)'});
  await expect(lib.locator('article')).toHaveCount(1);
  await expect(lib).toContainText('Broll.mp4');
  await click(lib,'Review');
  await editor.locator('summary').click();
  await editor.getByLabel('Activities').fill('Gardening');
  await click(editor,'Save changes');
  await expect(lib.getByLabel('Collection',{exact:true}).locator('option')).toContainText(['Gardening (1)']);
  expect(calls).toBe(2);expect(errors).toEqual([]);
  await page.unroute('**/api/ai');
  await page.route('**/api/ai',async r=>{
    const prompt=r.request().postDataJSON().messages[0].content;
    expect(prompt).not.toContain('On public transport');
    expect(prompt).toContain(passage);
    const clips=[1,2,3].map(i=>({from:'c'+i,to:'c'+i,label:'Flower garden '+i,why:'Useful detail'}));
    await r.fulfill({json:{content:[{type:'text',text:JSON.stringify({clips})}]}});
  });
  {
    await page.locator('.mdlist .asset').filter({hasText:'Camera B.mp4'}).click();
    await click(lib,'Log footage');
    await dialog.getByLabel('Quote count').fill('3');
    await click(dialog,'Find clips');
  }
  await expect(dialog.locator('.is-quote')).toHaveCount(3);
  await expect(dialog.getByText('Camera B.mp4',{exact:true})).toHaveCount(1);
  const long=dialog.locator('.clip-words').nth(1);
  await expect(long).toHaveText(two.cues[1].textOverride);
  expect(await long.evaluate(el=>el.clientHeight>100&&el.scrollHeight<=el.clientHeight+1)).toBe(true);
  await expect(dialog.getByText('Flower garden 2')).toBeHidden();
  await shot('quote-review');
  await dialog.locator('summary').nth(1).click();
  await expect(dialog.getByText('Flower garden 2')).toBeVisible();
  await expect(dialog.getByLabel('Select suggestion 2')).toBeChecked();
  await dialog.getByLabel('Select suggestion 2').uncheck();
  await expect(dialog).toContainText('2 of 3 selected');
  expect(errors).toEqual([]);
  console.log('Full Chinese quote, collapsed descriptions and selection OK');
  console.log('Mixed footage, transcript-only interview, whole B-roll, archive cuts, AI isolation, editable collections and reload OK');
}finally{await browser.close();}

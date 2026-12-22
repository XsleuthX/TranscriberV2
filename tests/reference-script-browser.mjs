import { chromium, expect } from '@playwright/test';
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_CHANNEL === 'chromium' ? {} : { channel: process.env.BROWSER_CHANNEL || 'msedge' }) });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/keys', route => route.fulfill({ json: { anthropic:true, openai:true } }));
  await page.goto(process.env.APP_URL || 'http://localhost:4173');
  const read = () => page.evaluate(async () => {
    const db = await new Promise(resolve => { const req = indexedDB.open('transcriber', 1); req.onsuccess = () => resolve(req.result); });
    const result = await new Promise(resolve => { const req = db.transaction('projects').objectStore('projects').get('current'); req.onsuccess = () => resolve(req.result); }); db.close(); return result;
  });
  await expect.poll(async () => !!(await read())?.mtl).toBe(true);
  const original = await read();

  const requests=[];
  await page.route('**/api/ai',route=>{
    const payload=route.request().postDataJSON();
    requests.push(payload);
    const reply=requests.length===1?{rows:[]}:{rows:[{through:1,cards:[
      {label:"Interview",column:"video",body:"测试对白",notes:"Cut on action"},
      {label:"Music",column:"audio",body:"Piano"}]}]};
    return route.fulfill({json:{content:[{type:"text",text:JSON.stringify(reply)}]}});
  });
  const button=name=>page.getByRole("button",{name,exact:true});
  await page.locator('.drawer-tab button[title="AI Assistant"]').click();
  await expect(button("Translate Sub A → Sub B")).toHaveCount(0);
  await expect(button('Analyze Reference Video')).toBeVisible();
  await button('Analyze Reference Script').click();
  const dialog=page.getByRole('dialog',{name:'Analyze Reference Script'});
  await dialog.getByLabel('Script file').setInputFiles({name:'Demo.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from("UEsDBBQAAAAIAJB5kl2RPFRVfgAAAOUAAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbdKyU8uzU3NK1GoyM3JK7Yqt1UqLcqzKs8vSlGysym3SspPqQTRJUk5YKoITCaDyAIQAeHbGRhYgZAJkFR41DZJAco3A/Gfbe1+sX7q0/U7n8/ca6MPUg0ii8BkAZiEmIdpqm9pcWaygmcebl36ECfpQx2oD3OwPsJjdgBQSwECFAAUAAAACACQeZJdkTxUVX4AAADlAAAAEQAAAAAAAAAAAAAAgAEAAAAAd29yZC9kb2N1bWVudC54bWxQSwUGAAAAAAEAAQA/AAAArQAAAAAA","base64")});
  await expect(dialog.getByLabel('Script text')).toHaveValue('00:00:04:00 → 00:00:06:00 测试对白 | Music In');
  expect(requests.length).toBe(0);
  if(process.env.SCRIPT_SCREENSHOT)await dialog.screenshot({path:'../script.png'});
  await button("Analyze script").click();
  await expect(dialog.getByRole('alert')).toContainText('Incomplete');
  await button("Analyze script").click();
  await expect(dialog.locator('td').nth(1)).toContainText("测试对白");
  await expect(dialog.locator('td').last()).toContainText('Music In');
  expect((await read()).rows).toEqual(original.rows);
  await button('Add to Story').click();
  await expect.poll(async()=>(await read()).rows.length).toBe(original.rows.length+2);
  const row=(await read()).rows.at(-1);
  expect(row.cards[0]).toMatchObject({assetKey:null,col:'video',sin:4,sout:6,label:'Interview',notes:'Cut on action',body:'测试对白'});
  expect(row.cards[1]).toMatchObject({kind:'music',col:'audio',label:'Music',body:'Piano'});
  await page.getByRole('button',{name:/Undo/}).first().click();
  await expect.poll(async()=>(await read()).rows).toEqual(original.rows);
  expect(errors).toEqual([]);
  console.log('DOCX script upload, sidebar, invalid response, preview, timestamps, cards, append and Undo passed.');
}finally {await browser.close();}

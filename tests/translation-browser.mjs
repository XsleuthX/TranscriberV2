import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch({headless:true,
  ...(process.env.BROWSER_CHANNEL==='chromium' ? {} : {channel:process.env.BROWSER_CHANNEL || 'msedge'})});
try {
  const page = await browser.newPage({viewport:{width:1650,height:970}});
  const errors = [], calls = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/keys', route => route.fulfill({json:{anthropic:true, openai:true }}));
  let interrupt = true;
  await page.route('**/api/ai', route => {
    const prompt = route.request().postDataJSON().messages[0].content;
    const batch = JSON.parse(prompt.split('\n\n').at(-1));
    calls.push(batch.map(c => c.i));
    if (calls.length === 1) return route.fulfill({json:{incomplete:true}});
    if (interrupt && batch[0].i >= 201) {
      return route.fulfill({status:403,json:{error:{message:'Test provider interrupted'}}});
    }
    let translations = batch.map(({i}) => ({i,text:'第' + i + '句， 继续, 再见！'})).reverse();
    if (calls.length === 3) translations = translations.slice(1);
    return route.fulfill({json:{content:[{type:'text',text:JSON.stringify({translations})}]}});
  });
  await page.goto(process.env.APP_URL || 'http://localhost:4173');
  await expect(page.getByText('All changes saved')).toBeVisible();
  const read = () => page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const r = indexedDB.open('transcriber', 1);
      r.onsuccess = () => resolve(r.result);
    });
    const doc = await new Promise(resolve => {
      const r = db.transaction('projects').objectStore('projects').get('current');
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    return doc;
  });
  await expect.poll(async () => !!(await read())?.activeAsset).toBe(true);
  const doc = await read();
  const key = doc.activeAsset;
  const cues = Array.from({length:647}, (_, i) => ({
    id:'c' + i, ws:null, we:null, textOverride:'Line ' + i + '.', startOverride:2*i, endOverride:2*i+1.5
  }));
  const existing = cues.slice(0,126).map(c=>({...c,id:c.id+'_B',textOverride:'已校对，原文。'}));
  doc.media[key].cues = cues;
  doc.media[key].cuesB = existing;
  await page.evaluate(async doc => {
    const db = await new Promise(resolve => {
      const r = indexedDB.open('transcriber', 1);
      r.onsuccess = () => resolve(r.result);
    });
    await new Promise(resolve => {
      const tx = db.transaction('projects','readwrite');
      tx.objectStore('projects').put(doc,'current');
      tx.oncomplete = resolve;
    });
    db.close();
  },doc);
  await page.reload();
  await page.keyboard.press('F2');
  const translate = page.locator('.drawer-tab button[title="Translate"]');
  await translate.click();
  await expect(page.getByLabel('AI provider',{exact:true})).toHaveValue('openai');
  await expect(page.getByLabel('AI model',{exact:true})).toHaveValue('gpt-6-luna');
  const button = name => page.getByRole('button',{name,exact:true});
  await button('Translate missing · 521').click();
  await expect(page.locator('.drawer')).toContainText('Test provider interrupted');
  await expect(button('Translate missing · 446')).toBeVisible();
  const asset = async () => (await read()).media[key];
  await expect.poll(async () => (await asset()).cuesB.filter(c=>c.textOverride).length).toBe(201);
  interrupt = false;
  await page.reload();
  await page.keyboard.press('F2');
  if (!await button('Translate missing · 446').isVisible()) await translate.click();
  await button('Translate missing · 446').click();
  await expect(button('Translate all again')).toBeVisible({timeout:30000});
  await expect.poll(async () => (await asset()).cuesB.filter(c=>c.textOverride).length).toBe(647);
  const translated = (await asset()).cuesB;
  expect(translated.slice(0,126)).toEqual(existing);
  expect(calls.flat().every(i=>i>=126)).toBe(true);
  expect(translated.slice(126).every((b,i)=>b.id===cues[i+126].id+'_B'
    && b.textOverride==='第'+(i+126)+'句， 继续, 再见！' && b.startOverride===cues[i+126].startOverride)).toBe(true);
  await button('Subtitle F2').click();
  await page.locator('.barsel[title="Which subtitle track this view reads and writes"]').selectOption('B');

  await expect(button('No Punctuations')).toBeVisible();
  await button('No Punctuations').click();
  await expect.poll(async () => (await asset()).cuesB[646].textOverride).toBe('第646句  继续  再见');
  expect((await asset()).cues).toEqual(cues);
  await page.getByRole('button',{name:/Undo/}).first().click();
  await expect.poll(async () => (await asset()).cuesB[646].textOverride).toBe(translated[646].textOverride);
  expect(errors).toEqual([]);
  console.log('647 cues, shorter B, incomplete and partial replies, interruption, resume after reload, cleanup and Undo passed.');
} finally {await browser.close();}

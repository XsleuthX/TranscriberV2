import { chromium, expect } from '@playwright/test';
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_CHANNEL === 'chromium' ? {} : { channel: process.env.BROWSER_CHANNEL || 'msedge' }) });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } }), errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/keys', route => route.fulfill({ json: { anthropic:true, openai:true } }));
  let answer = items => ({ flags: [] });
  await page.route('**/api/ai', route => {
    const prompt = route.request().postDataJSON().messages[0].content;
    const items = JSON.parse(prompt.split('PROJECT ITEMS:\n')[1]); requests.push(items);
    const response = answer(items, prompt);
    return route.fulfill({ json: { content: [{ type: 'text', text: typeof response === 'string' ? response : JSON.stringify(response) }] } });
  });
  await page.goto(process.env.APP_URL || 'http://localhost:4173');
  const read = () => page.evaluate(async () => {
    const db = await new Promise(resolve => { const req = indexedDB.open('transcriber', 1); req.onsuccess = () => resolve(req.result); });
    const result = await new Promise(resolve => { const req = db.transaction('projects').objectStore('projects').get('current'); req.onsuccess = () => resolve(req.result); }); db.close(); return result;
  });
  await expect.poll(async () => !!(await read())?.mtl).toBe(true);
  const original = await read();
  const texts = ['Opening sentence.', 'Bridge sentence.', 'Closing sentence.'];
  const words = texts.map((t, i) => ({ t, i, s: i * 4, e: i * 4 + 2, sp: 'S1' }));
  const cues = texts.map((text, i) => ({ id: 'cue' + i, ws: i, we: i, textOverride: text, startOverride: i * 4, endOverride: i * 4 + 2 }));
  const fixture = { ...original, reviews: [], activeAsset: 'two', media: Object.fromEntries(['one', 'two'].map(key => [key, { name: key, type: 'local', url: null, duration: 12, words, cues,
    cuesB: cues.map(c => ({ ...c, id: c.id + '_B', textOverride: c.textOverride + ' translated' })), clips: [] }])),
    rows: [{ id: 'row', label: 'Story', cards: [{ id: 'card', assetKey: 'one', kind: 'cue', col: 'video', label: 'Interview', cueRefs: cues.map(c => c.id), sourceCueRefs: cues.map(c => c.id), sin: 0, sout: 10 }] }] };
  const seed = async () => {
    await page.evaluate(async value => {
      const db = await new Promise(resolve => { const req = indexedDB.open('transcriber', 1); req.onsuccess = () => resolve(req.result); });
      await new Promise(resolve => { const tx = db.transaction('projects', 'readwrite'); tx.objectStore('projects').put(value, 'current'); tx.oncomplete = resolve; }); db.close();
    }, fixture); await page.reload(); await expect(page.locator('.asset b').filter({ hasText: /^one$/ })).toBeVisible(); await page.keyboard.press('F4');
  };
  const undo = () => page.getByRole('button', { name: /Undo/ }).first().click();
  const removeLine = async index => {
    const body = page.locator('.dbody').first(); await body.focus();
    await body.evaluate((el, at) => {
      const span = el.querySelectorAll('[data-story-cue]')[at], range = document.createRange(); range.selectNode(span);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    }, index);
    await page.keyboard.press('Backspace');
    await expect(body).not.toBeFocused();
  };

  const editors=page.locator('.mtxt');
  const menu=async (n,label)=>{
    await editors.nth(n).click({button:'right'});
    await page.locator('.ctx').getByRole('button',{name:label,exact:true}).click();
  };
  const check=async expected=>{
    await expect(editors).toHaveText(expected);
    await expect.poll(async()=>(await read()).media.one.cues.length).toBe(expected.length);
    const project=await read();
    expect(project.media.two.cues).toEqual(cues);
    expect(project.media.one.cuesB).toEqual(fixture.media.one.cuesB);
    expect(project.rows[0].cards[0].cueRefs).toEqual(project.media.one.cues.map(c=>c.id));
  };
  await seed();
  await page.getByTitle('Edit cues individually').click();
  await menu(1,'Delete');
  await check([texts[0],texts[2]]);
  await undo();await check(texts);
  await menu(1,'Merge with next');
  await check([texts[0],texts[1]+' '+texts[2]]);
  await undo();await check(texts);
  await menu(1,'Push Up');
  await check([texts[1],texts[2],'']);
  await undo();await check(texts);
  await menu(1,'Push Down');
  await check([texts[0],'',texts[1],texts[2]]);
  await undo();await check(texts);
  await menu(1,'Add Caption');
  await check([texts[0],texts[1],'',texts[2]]);
  await expect(editors.nth(2)).toBeFocused();
  await undo();await check(texts);
  await menu(1,'Split');
  await expect(editors).toHaveCount(4);
  await undo();await check(texts);
  await editors.nth(1).fill('Modified');
  await editors.first().click();
  await menu(1,'Reset');
  await check(texts);
  console.log('All seven Story cue commands and cross-source Undo passed.');
  await expect.poll(async()=>(await read()).media.one.cues[1].textOverride).toBe(null);
  const afterReset=(await read()).media.one.cues;
  await page.locator('.barsel[title="Which subtitle track this view reads and writes"]').selectOption('B');
  await menu(1,'Delete');
  await expect.poll(async()=>(await read()).media.one.cuesB.length).toBe(2);
  expect((await read()).media.one.cues).toEqual(afterReset);
  await undo();
  await expect(editors).toHaveCount(3);
  await editors.nth(1).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(editors.nth(2)).toBeFocused();
  await page.keyboard.type('New line');
  await page.keyboard.press('Tab');
  await expect.poll(async()=>(await read()).media.one.cuesB[2]?.textOverride).toBe('New line');
  expect((await read()).media.one.cues).toEqual(afterReset);
  expect(errors).toEqual([]);
  console.log('Sub B isolation and Enter at line end passed.');
}finally{await browser.close()}

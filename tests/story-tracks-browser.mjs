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
  const texts = ['Opening sentence.', 'Bridge sentence.', 'Closing sentence.'];
  const words = texts.map((t, i) => ({ t, i, s: i * 4, e: i * 4 + 2, sp: 'S1' }));
  const cues = texts.map((text, i) => ({ id: 'cue' + i, ws: i, we: i, textOverride: text, startOverride: i * 4, endOverride: i * 4 + 2 }));
  const fixture = { ...original, reviews: [], activeAsset: 'two', media: Object.fromEntries(['one', 'two'].map(key => [key, { name: key, type: 'local', url: null, duration: 12, words, cues,
    cuesB: cues.map(c => ({ ...c, id: c.id + '_B', textOverride: c.textOverride + ' translated' })), clips: [] }])),
    rows: [{ id: 'row', label: 'Story', cards: [{ id: 'card', assetKey: 'one', kind: 'cue', col: 'video', label: 'Interview', cueRefs: cues.map(c => c.id), sourceCueRefs: cues.map(c => c.id), sin: 0, sout: 10 }] }] };
  fixture.activeAsset='one';
  const card=fixture.rows[0].cards[0];
  card.cueRefs=card.sourceCueRefs=['cue1'];card.sin=4;card.sout=6;
  const seed = async () => {
    await page.evaluate(async value => {
      const db = await new Promise(resolve => { const req = indexedDB.open('transcriber', 1); req.onsuccess = () => resolve(req.result); });
      await new Promise(resolve => { const tx = db.transaction('projects', 'readwrite'); tx.objectStore('projects').put(value, 'current'); tx.oncomplete = resolve; }); db.close();
    }, fixture); await page.reload(); await expect(page.locator('.asset b').filter({ hasText: /^one$/ })).toBeVisible(); await page.keyboard.press('F4');
  };

  await seed();
  page.on('dialog',dialog=>dialog.accept());
  const select=value=>page.locator('.barsel[title="Which subtitle track this view reads and writes"]').selectOption(value);
  const lines=page.locator('[data-card-id="card"] .dbody [data-story-cue]');
  await expect(lines).toHaveText(['Bridge sentence.']);
  await page.keyboard.press('F2');
  await select('DUAL');
  const srt='1\n00:00:00,000 --> 00:00:01,000\n开场\n\n2\n00:00:01,000 --> 00:00:02,000\n前段\n\n3\n00:00:04,000 --> 00:00:04,900\n中段一\n\n4\n00:00:04,900 --> 00:00:06,000\n中段二\n\n5\n00:00:08,000 --> 00:00:10,000\n结尾\n';
  await page.getByLabel('Subtitle file for Sub B').setInputFiles({name:'independent.srt',mimeType:'text/plain',buffer:Buffer.from(srt)});
  await expect.poll(async ()=>(await read()).media.one.cuesB.length).toBe(5);
  await page.keyboard.press('F4');
  await select('B');
  await expect(lines).toHaveText(['中段一','中段二']);
  await expect(lines.last()).toHaveAttribute('title',/^00:00:04:22/);
  await page.getByTitle('Edit cues individually').click();
  await page.locator('.mini .mtxt').last().fill('中段二改');
  await page.keyboard.press('Tab');
  await expect.poll(async ()=>(await read()).media.one.cuesB[3].textOverride).toBe('中段二改');
  await page.getByTitle('Edit cues individually').click();
  await select('A'); await expect(lines).toHaveText(['Bridge sentence.']);
  await select('B'); await expect(lines).toHaveText(['中段一','中段二改']);
  await page.getByRole('button',{name:'Google Docs',exact:true}).click();
  await expect(page.locator('.docs-preview')).toContainText('中段二改');
  await page.getByLabel('Close Google Docs').click();
  await page.getByRole('button',{name:'Push to Timeline',exact:true}).first().click();
  await expect.poll(async()=>JSON.stringify((await read()).mtl.clips)).toContain('中段二改');
  const doc=await read();
  expect(doc.rows[0].cards[0].cueRefs).toEqual(['cue1']);
  expect(doc.media.one.cues[1].textOverride).toBe('Bridge sentence.');
  await page.reload();await expect(page.locator('[data-collab-workspace=multi]')).toBeVisible();await page.keyboard.press('F4');
  await select('B');await expect(lines).toHaveText(['中段一','中段二改']);
  await select('A');await expect(lines).toHaveText(['Bridge sentence.']);
  expect(errors).toEqual([]);
  console.log('Imported 3 vs 5 cues, dialogue edits, source links, Docs, timeline and reload passed.');
}finally {await browser.close();}

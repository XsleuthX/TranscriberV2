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
  // Enter continues typing in the new linked paragraph.
  const editCues=page.getByTitle('Edit cues individually');
  const push=async()=>{
    if ((await read()).mtl.clips.length) page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'Push to Timeline',exact:true}).first().click();
    await expect.poll(async()=>(await read()).mtl.clips.length).toBeGreaterThan(0);
    return (await read()).mtl.clips;
  };
  await seed();
  await page.locator('[data-story-cue=cue1]').click();
  await expect(page.locator('.vhead')).toHaveText('one');
  await expect(page.locator('.vtc')).toHaveText('00:00:04:00');
  await page.locator('[data-story-cue=cue1]').evaluate(el=>window.getSelection().collapse(el.firstChild,6));
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-story-cue]')).toHaveCount(4);
  await expect(page.locator('[data-story-cue]').nth(2)).toHaveText('sentence.');
  await page.keyboard.type('New ');
  await page.keyboard.press('Tab');
  await expect.poll(async()=>(await read()).media.one.cues[2].textOverride).toBe('New sentence.');
  await seed();
  await editCues.click();
  const edit=page.locator('.mtxt').nth(1);
  await edit.click();
  await edit.evaluate(el=>window.getSelection().collapse(el.firstChild,6));
  await page.keyboard.press('Enter');
  await expect(page.locator('.mtxt')).toHaveCount(4);
  await expect(page.locator('.mtxt').nth(2)).toBeFocused();
  await undo();
  await expect(page.locator('.mtxt')).toHaveCount(3);
  await edit.click();
  await edit.evaluate(el=>window.getSelection().collapse(el.firstChild,6));
  await page.locator('.split-story').nth(1).click();
  await expect(page.locator('.mtxt')).toHaveCount(4);
  await expect.poll(async()=>(await read()).media.one.cues.length).toBe(4);
  const splitDoc=await read(), halves=splitDoc.media.one.cues.slice(1,3);
  expect(splitDoc.media.two.cues).toEqual(cues);
  expect(splitDoc.media.one.cuesB).toEqual(fixture.media.one.cuesB);
  expect(halves[0].endOverride).toBe(halves[1].startOverride);
  expect(halves[0].endOverride).toBeGreaterThan(4);
  expect(halves[0].endOverride).toBeLessThan(6);
  expect(splitDoc.rows[0].cards[0].cueRefs).toEqual(splitDoc.media.one.cues.map(c=>c.id));
  const pushed=await push();
  expect(pushed.filter(c=>c.kind==='subtitle').map(c=>[c.sourceCueId,c.sin,c.sout]))
    .toEqual(splitDoc.media.one.cues.map(c=>[c.id,c.startOverride,c.endOverride]));
  await seed();
  await removeLine(1);
  const trimmed=await push();
  expect(trimmed.filter(c=>c.trackId==='INTERVIEW').map(c=>[c.sin,c.sout,c.pin,c.pout])).toEqual([[0,2,0,2],[8,10,2,4]]);
  expect(trimmed.filter(c=>c.kind==='subtitle').map(c=>[c.sourceCueId,c.pin,c.pout])).toEqual([['cue0',0,2],['cue2',2,4]]);
  await seed();
  await page.getByRole('button',{name:'Instructions column'}).click();
  await page.locator('[data-column=audio]').getByRole('button',{name:'Add card'}).click();
  await page.locator('.addrow').filter({hasText:'GFX'}).click();
  await expect(page.locator('.tcpop')).toBeVisible();
  await page.keyboard.press('Escape');
  const graphic=page.locator('[data-column=audio] [data-shot=GFX] .dbody');
  await graphic.fill('Title');
  await graphic.press('End');await page.keyboard.press('Enter');await page.keyboard.insertText('Second line');
  await graphic.press('Tab');
  await expect.poll(async()=>(await read()).rows[0].cards[1]?.body).toContain('Second line');
  const gfxTimeline=await push();
  expect(gfxTimeline.filter(c=>c.kind==='overlay').map(c=>c.trackId)).toEqual(['OVL']);
  expect(gfxTimeline.filter(c=>c.kind==='subtitle')).toHaveLength(3);
  await seed();
  await page.getByRole('button',{name:'Instructions column'}).click();
  const left=page.locator('[data-column=video]'),right=page.locator('[data-column=audio]');
  await left.locator('.dgrip').dragTo(right);
  await expect(right.locator('[data-story-cue]')).toHaveCount(3);
  const add=async(cell,family,label)=>{
    await cell.getByRole('button',{name:'Add card'}).click();
    await expect(page.locator('.family-choice b')).toHaveText(['Main Shots 主要画面','Name Super 名称字卡','VO 旁白','GFX 美术']);
    await page.locator('.family-choice[data-family='+family+']').click();
    if(family!=='voice'){
      await expect(page.locator('.tcpop')).toBeVisible();
      await page.keyboard.press('Escape');
    }
    await cell.locator('.dcard[data-family='+family+'] select.dsel').last().selectOption({label});
  };
  await add(left,'voice','Natural Sound 自然声');
  await add(right,'super','End Credits 鸣谢字卡');
  await add(left,'gfx','Insert Image 图片');
  await add(right,'shot','Archive 档案画面');
  const result=await push();
  for (const lane of ['INTERVIEW','ARCHIVE','NATURAL','ENDCREDITS','IMAGE'])
    expect(result.filter(c=>c.trackId===lane)).toHaveLength(1);
  expect(result.filter(c=>c.kind==='subtitle').map(c=>c.sourceCueId)).toEqual(['cue0','cue1','cue2']);
  console.log('Cross-column drag, four bilingual menus and named Story tracks passed.');
  console.log('Story Enter, GFX overlay, explicit cue split, media identity and trimmed timeline ranges passed.');
  for (const [index, refs, range] of [[0, ['cue1', 'cue2'], [4, 10]], [2, ['cue0', 'cue1'], [0, 6]]]) {
    await seed(); await removeLine(index);
    await expect.poll(async () => (await read()).rows[0].cards.map(c => [c.cueRefs, c.sin, c.sout])).toEqual([[refs, ...range]]);
    await expect(page.locator('.dtc')).toHaveText(`${index === 0 ? '00:00:04:00' : '00:00:00:00'} → ${index === 0 ? '00:00:10:00' : '00:00:06:00'}`);
    expect((await read()).media.one.cues).toEqual(cues); expect((await read()).media.two.cues).toEqual(cues);
    await undo(); await expect(page.locator('[data-story-cue]')).toHaveCount(3);
    await expect.poll(async () => (await read()).rows[0].cards[0].sin).toBe(0);
  }
  await seed(); await removeLine(1);
  await expect.poll(async () => (await read()).rows[0].cards.map(c => [c.cueRefs, c.sin, c.sout])).toEqual([[['cue0'], 0, 2], [['cue2'], 8, 10]]);
  await expect(page.locator('.dcard')).toHaveCount(2); await undo(); await expect(page.locator('.dcard')).toHaveCount(1); await expect(page.locator('[data-story-cue]')).toHaveCount(3);
  await seed(); await page.locator('.dbody').fill(''); await expect(page.locator('.dbody')).toHaveCount(0);
  await expect.poll(async () => (await read()).rows[0].cards.length).toBe(0); await undo(); await expect(page.locator('[data-story-cue]')).toHaveCount(3);
  await seed(); await page.getByTitle('Edit cues individually').click();
  await page.locator('.mtxt').first().fill(''); await page.locator('.mtxt').first().press('Tab');
  await expect.poll(async () => (await read()).rows[0].cards[0].sin).toBe(4); await undo(); await expect(page.locator('.mtxt')).toHaveCount(3);
  await seed(); await page.locator('.dbody').fill('Bridge sentence.\nClosing sentence.'); await page.locator('.dbody').press('Tab');
  await expect.poll(async () => (await read()).rows[0].cards[0].cueRefs).toEqual(['cue1', 'cue2']);
  await page.reload(); await page.keyboard.press('F4'); await expect(page.locator('[data-story-cue]')).toHaveCount(2);
  fixture.media.one.cues = cues.map((c, i) => i < 2 ? { ...c, textOverride: 'Repeated sentence.' } : c);
  await seed(); await removeLine(0);
  await expect.poll(async () => (await read()).rows[0].cards[0].cueRefs).toEqual(['cue1', 'cue2']);
  await expect.poll(async () => (await read()).rows[0].cards[0].sin).toBe(4);
  fixture.media.one.cues = cues;
  await seed(); await page.locator('.barsel[title="Which subtitle track this view reads and writes"]').selectOption('B'); await removeLine(0);
  await expect.poll(async () => (await read()).rows[0].cards[0].cueRefs).toEqual(['cue1', 'cue2']);
  expect((await read()).media.one.cues).toEqual(cues); expect((await read()).media.one.cuesB).toEqual(fixture.media.one.cuesB);
  await undo(); await expect(page.locator('[data-story-cue]')).toHaveCount(3);
  expect(errors).toEqual([]);
  console.log('Native first/middle/last/all deletion, repeated text, Sub B, card bounds/splitting, mini editor, paste-style replacement, Undo, source isolation and reload passed.');
  fixture.media.one.words = Array.from({ length: 60 }, (_, i) => ({ t: 'word' + i, i, s: i, e: i + .8, sp: 'S1' }));
  const run = async () => {
    await seed(); await page.locator('.asset').filter({ has: page.locator('b', { hasText: /^one$/ }) }).click();
    await page.locator('.drawer-tab button[title="AI Assistant"]').click(); await page.getByLabel('AI preset').selectOption('transcript_check');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
  };
  const start = requests.length;
  answer = items => ({ flags: items[0].id === 25 ? [
    { target: items[0].target, reason: 'Second batch valid', suggestion: 'Corrected' },
    { target: 'r9999', reason: 'Unissued target', suggestion: 'Never apply' },
    { target: items[1].target, suggestion: 'No reason' },
  ] : [{ target: ' ' + items[0].target.toUpperCase() + ' ', explanation: 'Valid other batch', suggestion: 'Corrected' }] });
  await run(); await expect(page.getByText(/Skipped 2 invalid flags/)).toBeVisible();
  expect(requests.slice(start).map(batch => batch.length)).toEqual([25, 25, 10]);
  await expect.poll(async () => (await read()).reviews.map(f => f.id)).toEqual([0, 25, 50]);
  await page.getByLabel('AI review flags').getByRole('button', { name: 'Apply suggestion' }).nth(1).click();
  await expect.poll(async () => (await read()).media.one.words[25].t).toBe('Corrected');
  expect((await read()).media.one.words[26].t).toBe('word26'); expect((await read()).media.two.words).toEqual(words);
  const retryStart = requests.length;
  answer = (items, prompt) => items[0].id === 25 && !prompt.includes('previous response') ? '{"not_flags":[]}' : { flags: [{ target: items[0].target, reason: 'After format repair' }] };
  await run(); await expect(page.getByText('3 flags added. Review them in the editor.')).toBeVisible();
  expect(requests.slice(retryStart).map(batch => batch[0].id)).toEqual([0, 25, 25, 50]);
  const failedStart = requests.length;
  answer = items => items[0].id === 25 ? 'invalid JSON' : { flags: [{ target: items[0].target, reason: 'Remaining batch checked' }] };
  await run(); await expect(page.getByText(/1 batches could not be reviewed/)).toBeVisible();
  expect(requests.slice(failedStart).map(batch => batch[0].id)).toEqual([0, 25, 25, 50]);
  await expect.poll(async () => (await read()).reviews.map(f => f.id)).toEqual([0, 50]);
  expect(errors).toEqual([]);
  console.log('Multi-batch review continues past invalid flags, validates aliases, preserves valid suggestions, repairs format once and skips irreparable batches without losing later results.');
} finally { await browser.close(); }

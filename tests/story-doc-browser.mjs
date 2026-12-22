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
  const seed = async () => {
    await page.evaluate(async value => {
      const db = await new Promise(resolve => { const req = indexedDB.open('transcriber', 1); req.onsuccess = () => resolve(req.result); });
      await new Promise(resolve => { const tx = db.transaction('projects', 'readwrite'); tx.objectStore('projects').put(value, 'current'); tx.oncomplete = resolve; }); db.close();
    }, fixture); await page.reload(); await expect(page.locator('.asset b').filter({ hasText: /^one$/ })).toBeVisible(); await page.keyboard.press('F4');
  };
  const first = fixture.rows[0].cards[0];
  first.notes = "Cut to river.\nReturn to studio.";
  fixture.media.one.startTc="01:00:00:00";
  fixture.rows[0].cards.push(
    {id:"gfx",col:"audio",kind:"caption",label:"GFX",title:"",body:"经济展望\n增长  预测\n\n2026 <3% & more"},
    {id:"vo",col:"audio",kind:"music",label:"Music",title:"Music In 音乐开始",body:"Soft piano"},
  );
  fixture.rows.unshift({id:"intro",isSection:true,sectionLabel:"Teaser",cards:[]});
  fixture.rows.push({id:"lower",cards:[{id:"name",col:"video",kind:"caption",label:"Name Super",body:"Speaker 1"}]});
  await seed();
  // Inspect clipboard payloads without touching the system clipboard.
  await page.evaluate(()=>{
    Object.defineProperty(navigator,"clipboard",{value:{write:async ([item])=>{
      window.payload = Object.fromEntries(await Promise.all(item.types.map(async t=>[t,await (await item.getType(t)).text()])));
    }}});
  });
  const button = name=>page.getByRole("button",{name,exact:true});
  await button("Google Docs").click();
  const modal=page.locator(".docs-modal"), preview=modal.locator(".docs-preview");
  await expect(preview.locator("tr")).toHaveCount(4);
  await expect(preview.locator("tr").nth(2).locator("td").first()).toHaveText("1");
  await expect(preview.locator("tr").nth(3).locator("td").last()).toHaveText("");
  await expect(preview).toContainText("Speaker 1 00:00:00:00 → 00:00:10:00");
  if (process.env.DOC_SCREENSHOT) {
    await expect(page.getByText("Project restored.",{exact:true})).toBeHidden();
    await modal.screenshot({path:process.env.DOC_SCREENSHOT});
  }
  const copy = button("Copy script for Docs");
  await copy.click();
  await expect(modal.getByRole("status")).toContainText("Table copied");
  const data=await page.evaluate(()=>window.payload);
  expect(data["text/plain"]).toContain("Opening sentence.\nBridge sentence.\nClosing sentence.");
  expect(data["text/html"]).not.toMatch(/TRANSCRIBER-PROJECT|unlinked|<button|<input/i);
  expect(data["text/html"]).toContain("2026 &lt;3% &amp; more");
  const editor=await browser.newPage();
  await editor.setContent('<div contenteditable="true"></div>');
  await editor.locator("div").focus();
  await editor.evaluate(html=>document.execCommand("insertHTML",false,html),data["text/html"]);
  const pasted=editor.locator("table");
  await expect(pasted.locator("tr")).toHaveCount(4);
  await expect(pasted.locator('td[colspan="2"]')).toHaveText("Teaser");
  await expect(pasted.locator("tr").first().locator("td").first()).toHaveCSS("background-color","rgb(252, 231, 206)");
  await expect(pasted.locator("tr").nth(1).locator("td").last()).toHaveCSS("background-color","rgb(255, 244, 113)");
  await expect(pasted.locator("tr").nth(2).locator("td").first()).toHaveCSS("border-left-style","solid");
  for(const [name,rgb] of [["Interview 采访画面","249, 230, 174"],["Name Super 名称字卡","220, 233, 255"],["Music In 音乐开始","200, 236, 213"],["GFX 美术","234, 217, 255"]]){
    await expect(pasted.getByText(name,{exact:true})).toHaveCSS("background-color","rgb("+rgb+")");
  }
  const cells=pasted.locator("tr").nth(2).locator("td");
  expect((await cells.nth(1).boundingBox()).width).toBeGreaterThan((await cells.last().boundingBox()).width);
  expect(await cells.last().locator("p").allTextContents()).toEqual(["GFX 美术","经济展望","增长\u00a0 预测","","2026 <3% & more","Music In 音乐开始","Soft piano"]);
  await editor.close();
  await modal.getByLabel("Producer notes").uncheck();
  await modal.getByLabel("Source names").check();
  await expect(preview).not.toContainText("Cut to river.");
  await expect(preview.getByText("one",{exact:true})).toHaveCount(1);
  await page.evaluate(()=>{
    navigator.clipboard.write=async()=>{throw Error("Denied")};
    document.execCommand=op=>{
      if(op!=="copy")return false;
      const clipboardData=new DataTransfer();
      document.dispatchEvent(new ClipboardEvent("copy",{clipboardData,cancelable:true}));
      window.copied=clipboardData.getData("text/html");return true;
    };
  });
  await copy.click();
  expect(await page.evaluate(()=>window.copied)).toContain("<table");
  await page.evaluate(()=>{document.execCommand=()=>false;});
  await copy.click();
  await expect(modal.getByRole("status")).toContainText("Ctrl+C");
  expect(await page.evaluate(()=>window.getSelection().toString())).toContain("Teaser");
  await modal.getByLabel("Restore data").check();
  const download=page.waitForEvent("download");
  await button("Download .html").click();
  const path=await (await download).path();
  await button("Bring back").click();
  await modal.locator('input[type=file]').setInputFiles(path);
  await expect(modal).toHaveCount(0);
  const prefs = page.locator('.drawer-tab button[title="Preferences"]');
  await prefs.click();
  await button("Use source TC").click();
  await prefs.click();
  await page.locator(".barsel").first().selectOption("B");
  await button("Google Docs").click();
  await expect(preview).toContainText("Opening sentence. translated");
  await expect(preview).toContainText("01:00:00:00 → 01:00:10:00");
  expect(errors).toEqual([]);
  console.log("Story Docs preview, HTML and text clipboard, editable table, fallbacks, restore and Sub B OK");
} finally { await browser.close(); }

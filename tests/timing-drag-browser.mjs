import { chromium, expect } from '@playwright/test';
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:960}});
page.setDefaultTimeout(6000);
async function drag(locator,dx,offset){
  await expect(locator).toBeVisible();
  const box=await locator.boundingBox(),x=box.x+(offset??box.width/2),y=box.y+box.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+dx,y,{steps:8});
  expect(await page.evaluate(()=>document.documentElement.classList.contains('tx-timing-drag')&&!getSelection().toString())).toBe(true);
  await page.mouse.up();
  await expect(page.locator('html')).not.toHaveClass(/tx-timing-drag/);
}
try{
  await page.goto(process.env.APP_URL||'http://127.0.0.1:3420');
  await expect(page.getByText('All changes saved')).toBeVisible();
  await page.keyboard.press('F2');
  const pill=page.locator('.pill[title^="Drag to scrub"]').first();
  const before=await pill.innerText();
  await drag(pill,12);
  await expect(pill).not.toHaveText(before);
  await pill.click();
  await expect(page.locator('.pill.on')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.ctext').first().dblclick();
  expect(await page.evaluate(()=>getSelection().toString().length)).toBeGreaterThan(0);
  await pill.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('F3');
  await drag(page.locator('.tllane'),150,50);
  await drag(page.locator('.tlmark.end'),30);
  await page.getByRole('button',{name:'Add clip',exact:true}).click();
  const clip=page.locator('.tlclip.sel');
  await expect(clip).toBeVisible();
  const width=(await clip.boundingBox()).width;
  await drag(clip.locator('.tlh.r'),-30);
  expect((await clip.boundingBox()).width).toBeLessThan(width);
  console.log('Subtitle scrub and text editing, range selection and clip trim passed.');
}finally{await browser.close();}

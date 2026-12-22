import {chromium,expect} from '@playwright/test';
import {once} from 'node:events';
import {createAppServer} from '../server/app.js';
import {mkdir} from 'node:fs/promises';
const env={NODE_ENV:'development'};
const app=createAppServer(env,{iconik:{localDriveSetup:true}});
app.listen(0,'127.0.0.1');await once(app,'listening');
const origin=env.APP_ORIGIN='http://127.0.0.1:'+app.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
  const page=await browser.newPage({viewport:{width:1366,height:900}});
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.route('**/api/drive/config',route=>route.abort(),{times:1});
  await page.route('https://accounts.google.com/gsi/client',r=>r.fulfill({contentType:'text/javascript',body:
    "window.google={accounts:{oauth2:{initTokenClient:opts=>({requestAccessToken:()=>opts.callback({access_token:'fake',expires_in:3600})})}}}"}));
  await page.route('https://apis.google.com/js/api.js',r=>r.fulfill({contentType:'text/javascript',body:"window.gapi={load:(api,opts)=>opts.callback()}"}));
  await page.goto(origin);
  await page.getByTitle('Open Media Pool',{exact:true}).first().click();
  await button('Google Drive').click();
  await expect(page.getByRole('alert')).toContainText('Cannot reach Transcriber');
  await button('Retry connection').click();
  await expect(page.locator('.drive-setup code')).toHaveText(origin);
  await mkdir('.test-temp',{recursive:true});
  await page.screenshot({path:'.test-temp/drive-setup.png'});
  await page.getByLabel('Web OAuth client ID').fill('123-example.apps.googleusercontent.com');
  await page.getByLabel('Google Cloud project number').fill('cloud-project');
  await page.getByLabel('Restricted Picker API key').fill('test-key-for-picker-only-123456');
  await button('Save settings').click();
  await expect(page.getByRole('alert')).toContainText('numeric project number');
  await page.getByLabel('Google Cloud project number').fill('123');
  await button('Save settings').click();
  await button('Edit Drive settings').click();
  await expect(page.getByLabel('Restricted Picker API key')).toHaveValue('');
  await page.locator('.drive-setup').getByText('Cancel',{exact:true}).click();
  await button('Sign in to Google Drive').click();
  await expect(button('Choose from Google Drive')).toBeVisible();
  const other=await browser.newPage({viewport:{width:1280,height:800}});
  await other.route('https://accounts.google.com/**',r=>r.fulfill({contentType:'text/javascript',body:"window.google={accounts:{oauth2:{}}}"}));
  await other.route('https://apis.google.com/**',r=>r.fulfill({contentType:'text/javascript',body:"window.gapi={load:(api,opts)=>opts.callback()}"}));
  await other.goto(origin);await other.getByTitle('Open Media Pool',{exact:true}).first().click();
  await other.getByRole('button',{name:'Google Drive',exact:true}).click();
  await expect(other.getByRole('button',{name:'Sign in to Google Drive'})).toBeVisible();
  console.log('Passed offline retry, local configuration, validation, masked key, sign-in and second session with mock Google.');
}finally{
 await browser?.close();app.close();app.closeAllConnections();
}

import { chromium, expect } from '@playwright/test';
import { createAppServer } from '../server/app.js';
const env = { NODE_ENV: 'production', APP_ORIGIN: 'http://127.0.0.1', APP_PASSWORD: 'browser-test-password-only',GOOGLE_DRIVE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_DRIVE_PROJECT_NUMBER:'123',GOOGLE_DRIVE_PICKER_KEY:'test-web-client' };
const server = createAppServer(env);
let browser;
try {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  env.APP_ORIGIN = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_CHANNEL === 'chromium' ? {} : { channel: process.env.BROWSER_CHANNEL || 'msedge' }) });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let googleLoads=0;
  await page.route('https://accounts.google.com/gsi/client',r=>{
    googleLoads++;
    return r.fulfill({contentType:'text/javascript',body:`
      window.loginRequests=[];
      window.google={accounts:{oauth2:{initTokenClient:opts=>({requestAccessToken:({prompt})=>{
        window.loginRequests.push({prompt,scope:opts.scope,include:opts.include_granted_scopes});
        if(loginRequests.length===1)return opts.callback({error:'org_internal'});
        opts.callback({access_token:'fake',expires_in:3600,scope:opts.scope});
      }})}}};
    `});
  });
  await page.route('https://apis.google.com/js/api.js',r=>r.fulfill({contentType:'text/javascript',body:'window.gapi={load:(api,o)=>o.callback()}'}));
  await page.goto(env.APP_ORIGIN);
  expect(googleLoads).toBe(0);
  await expect(page.getByLabel('Workspace password')).toBeVisible();
  await page.getByLabel('Workspace password').fill(env.APP_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  const btn=name=>page.getByRole('button',{name,exact:true});
  await page.getByTitle('Open Media Pool',{exact:true}).first().click();
  expect(googleLoads).toBe(0);
  await btn('Google Drive').click();
  await btn('Sign in to Google Drive').click();
  await expect(page.locator('.cloud-form')).toContainText('restricted');
  await btn('Sign in to Google Drive').click();
  await btn('Switch Google account').click();
  await expect(btn('Choose from Google Drive')).toBeVisible();
  await expect(page.locator('.drive-setup')).toHaveCount(0);
  const requests=await page.evaluate(()=>window.loginRequests);
  expect(requests).toEqual(Array(3).fill({prompt:'select_account',scope:'https://www.googleapis.com/auth/drive.file',include:false}));
  await btn('Disconnect Drive').click();
  await expect(btn('Sign in to Google Drive')).toBeVisible();
  await btn('Done').click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Workspace password')).toBeVisible();
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Hosted browser checks passed: production sign-in, protected app, and sign-out.');
} finally {
  await browser?.close(); server.closeAllConnections(); await new Promise(r => server.close(r));
}

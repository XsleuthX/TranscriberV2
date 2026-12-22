import {chromium,expect} from '@playwright/test';
import {once} from 'node:events';
import {createAppServer} from '../server/app.js';
const env={APP_PASSWORD:'test-workspace-password',ICONIK_OAUTH_CLIENT_ID:'mock-local',ICONIK_OAUTH_CLIENT_SECRET:'test-only'};
const id='11111111-1111-1111-1111-111111111111';
const server=createAppServer(env,{iconik:{fetch:async(url,o)=>{
  const u=new URL(url);
  if(u.pathname==='/API/assets/v1/assets/')return Response.json({pages:2,objects:[
    {id,title:u.searchParams.get('page')==='1'?'Interview.mp4':'City.mp4',category:'VIDEO',date_created:'2026-12-01T09:00:00Z'}
  ]});
  if(u.pathname==='/API/search/v1/search/')return Response.json({pages:1,objects:JSON.parse(o.body).query==='city'?[{id,title:'City skyline.mp4'}]:[]});
  if(u.pathname.endsWith('/proxies/'))return Response.json({objects:[{id,filename:'test.mp4',url:'https://storage.test/media.mp4'}]});
  if(u.pathname.endsWith('/assets/'+id+'/'))return Response.json({title:'City skyline.mp4'});
  if(!url.endsWith('/oauth/token/')||o.body.get('code')!=='test-grant')return new Response('',{status:403});
  return Response.json({access_token:'mock-token',expires_in:3600,scope:'assets:read'});
}}});
server.listen(0,'127.0.0.1');await once(server,'listening');
const origin=env.APP_ORIGIN='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true,channel:'msedge'});
  const context=await browser.newContext({viewport:{width:1500,height:900}});
  await context.route('https://app.iconik.io/**',route=>{
    const u=new URL(route.request().url());
    if(u.pathname!=='/oauth/authorize')return route.abort();
    const target=new URL(u.searchParams.get('redirect_uri'));
    target.searchParams.set('state',u.searchParams.get('state'));
    target.searchParams.set('code','test-grant');
    return route.fulfill({contentType:'text/html',body:'<script>location.assign('+JSON.stringify(target.href)+')</script>'});
  });
  const p=await context.newPage();
  await p.goto(origin);await p.getByLabel('Workspace password').fill(env.APP_PASSWORD);
  await p.getByRole('button',{name:'Sign in',exact:true}).click();
  await p.getByTitle('Open Media Pool',{exact:true}).first().click();
  await p.getByRole('button',{name:'Iconik',exact:true}).click();
  const sign=p.getByRole('button',{name:'Sign in with Iconik'});
  await sign.click();
  const disconnect=p.getByRole('button',{name:'Disconnect Iconik'});
  await expect(disconnect).toBeEnabled({timeout:14000});
  await expect(p.getByLabel('Iconik API token')).toHaveCount(0);
  await expect(p.getByText('Interview.mp4',{exact:true})).toBeVisible();
  const library=p.getByRole('region',{name:'Iconik asset library'});
  await library.getByRole('button',{name:'Next'}).click();
  await expect(library.getByText('City.mp4',{exact:true})).toBeVisible();
  await library.getByLabel('Search Iconik assets').fill('city');
  await library.getByRole('button',{name:'Search',exact:true}).click();
  await expect(library.getByText('City skyline.mp4',{exact:true})).toBeVisible();
  await p.route('https://storage.test/**',r=>r.abort());
  await library.getByRole('button',{name:'Add',exact:true}).click();
  await expect(library.getByRole('button',{name:'Reconnect',exact:true})).toBeVisible();
  await library.getByRole('button',{name:'Clear',exact:true}).click();
  await expect(library.getByText('Interview.mp4',{exact:true})).toBeVisible();
  await disconnect.click();
  await expect(library).toHaveCount(0);
  await expect(sign).toBeEnabled();
  console.log('Cross-site OAuth popup, workspace session, per-user sign-in and disconnect passed (mock provider).');
}finally{await browser?.close();server.close();server.closeAllConnections();}

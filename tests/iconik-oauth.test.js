import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {createAppServer} from '../server/app.js';

const assetId='11111111-1111-1111-1111-111111111111',proxyId='22222222-2222-2222-2222-222222222222';
test('Iconik sign-in binds each grant to its own browser, rejects replay and never falls back to shared credentials',async t=>{
  const env={ICONIK_OAUTH_CLIENT_ID:'unit-client',ICONIK_OAUTH_CLIENT_SECRET:'unit-secret',ICONIK_AUTH_TOKEN:'forbidden-shared'};
  const tokens=[],auth=[];
  const app=createAppServer(env,{iconik:{fetch:async(url,opts)=>{
    if(url.endsWith('/oauth/token/')){
      const fields=Object.fromEntries(opts.body);tokens.push(fields);
      return Response.json({access_token:'user-'+fields.code,scope:'assets:read',expires_in:3600});
    }
    auth.push(opts.headers.Authorization);
    return Response.json(url.includes('proxies')?{objects:[{id:proxyId,filename:'v.mp4',url:'https://storage.test/v.mp4'}]}:{title:'Test'});
  }}});
  app.listen(0,'127.0.0.1');await once(app,'listening');
  t.after(()=>{app.close();app.closeAllConnections();});
  const base=env.APP_ORIGIN='http://127.0.0.1:'+app.address().port;
  const call=(route,body,cookie='')=>fetch(base+'/api/iconik/'+route,{headers:{cookie,'Content-Type':'application/json'},
    method:body?'POST':'GET',body:body&&JSON.stringify(body)});
  async function start(){
    const r=await call('oauth/start',{}),cookie=r.headers.get('set-cookie').split(';')[0];
    const {url}=await r.json(),params=new URL(url).searchParams;
    assert.equal(params.get('scope'),'assets:read');
    assert.equal(params.get('redirect_uri'),base+'/api/iconik/oauth/callback');
    assert.equal(params.get('code_challenge_method'),'S256');
    assert.ok(!url.includes('unit-secret'));
    return {state:params.get('state'),challenge:params.get('code_challenge'),cookie};
  }
  const a=await start(),b=await start();
  const finish=(flow,cookie,code)=>call('oauth/finish',{state:flow.state,code},cookie);
  assert.equal((await finish(a,b.cookie,'bad')).status,403);
  assert.equal((await finish(a,'','bad')).status,403);assert.equal(tokens.length,0);
  const sign=async(flow,code)=>{
    const r=await finish(flow,flow.cookie,code);assert.equal(r.status,200);
    const form=tokens.at(-1);
    assert.equal(form.client_secret,'unit-secret');
    assert.equal(form.grant_type,'authorization_code');
    assert.equal(createHash('sha256').update(form.code_verifier).digest('base64url'),flow.challenge);
    assert.deepEqual(await r.json(),{connected:true});
    return r.headers.getSetCookie()[0].split(';')[0];
  };
  const first=await sign(a,'amy'),second=await sign(b,'bob');
  assert.equal((await finish(a,a.cookie,'retry')).status,403);
  assert.equal((await call('resolve',{link:assetId})).status,401);
  assert.equal((await call('connect',{token:'fake'})).status,403);
  for(const cookie of [first,second])assert.equal((await call('resolve',{link:assetId},cookie)).status,200);
  assert.deepEqual(auth,['Bearer user-amy','Bearer user-amy','Bearer user-bob','Bearer user-bob']);
  await call('oauth/logout',{},first);
  assert.equal((await call('resolve',{link:assetId},first)).status,401);
  assert.equal((await call('resolve',{link:assetId},second)).status,200);
});

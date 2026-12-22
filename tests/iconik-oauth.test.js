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
      return Response.json({access_token:'user-'+fields.code,scope:fields.code==='library'?'collections:read assets:read':
        fields.code==='excess'?'assets:read collections:write':'assets:read',expires_in:3600});
    }
    auth.push(opts.headers.Authorization);
    const path=new URL(url);
    if(path.pathname.startsWith('/API/assets/v1/collections/')){
      assert.equal(opts.headers.Authorization,'Bearer user-library');
      assert.equal(path.searchParams.get('include_keyframes'),'true');
      if(path.pathname==='/API/assets/v1/collections/'){
        assert.equal(path.searchParams.get('is_root'),'true');
        return Response.json({objects:[{title:'Reels',id:assetId,permissions:['private']}]});
      }
      assert.equal(path.pathname,'/API/assets/v1/collections/'+assetId+'/contents/');
      assert.equal(path.searchParams.get('object_types'),'assets,collections');
      return Response.json({objects:[{title:'Interview',id:proxyId,object_type:'assets',duration_milliseconds:6000,
        keyframes:[{type:'KEYFRAME',url:'http://localhost/foo'},{type:'KEYFRAME',url:'https://storage.test/frame.jpg'}],
        proxies:[{url:'private'}]},{id:assetId,title:'Nested',object_type:'collections'}]});
    }
    if(path.pathname.endsWith('/keyframes/'))return Response.json({objects:[
      {url:'https://127.0.0.1/private'},{type:'KEYFRAME_MAP',url:'https://storage.test/sheet.jpg'}]});
    if(path.pathname==='/API/assets/v1/assets/'||path.pathname==='/API/search/v1/search/'){
      assert.equal(path.searchParams.get('per_page'),'20');
      if(path.pathname.includes('/search/')){
        assert.equal(opts.method,'POST');
        assert.equal(JSON.parse(opts.body).query,'demo');
        assert.deepEqual(JSON.parse(opts.body).doc_types,['assets']);
        assert.equal(path.searchParams.get('save_search_history'),'false');
        return new Response('',{status:403});
      }
      assert.equal(path.searchParams.get('page'),'2');
      return Response.json({pages:3,objects:[{id:assetId,title:auth.at(-1).endsWith('amy')?'A':'B',status:'ACTIVE',url:'private',created_by_user_info:{email:'private'}},{id:'bogus'},{id:proxyId,status:'DELETED'}]});
    }
    return Response.json(url.includes('proxies')?{objects:[{id:proxyId,filename:'v.mp4',url:'https://storage.test/v.mp4'}]}:{title:'Test'});
  }}});
  app.listen(0,'127.0.0.1');await once(app,'listening');
  t.after(()=>{app.close();app.closeAllConnections();});
  const base=env.APP_ORIGIN='http://127.0.0.1:'+app.address().port;
  const call=(route,body,cookie='')=>fetch(base+'/api/iconik/'+route,{headers:{cookie,'Content-Type':'application/json'},
    method:body?'POST':'GET',body:body&&JSON.stringify(body)});
  async function start(collections=false){
    const r=await call('oauth/start',{collections}),cookie=r.headers.get('set-cookie').split(';')[0];
    const {url}=await r.json(),params=new URL(url).searchParams;
    assert.equal(params.get('scope'),collections?'assets:read collections:read':'assets:read');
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
  assert.equal((await call('library',{})).status,401);
  assert.equal((await call('library',{page:-1},first)).status,400);
  for(const [cookie,title] of [[first,'A'],[second,'B']]){
    const response=await call('library',{page:2},cookie);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.deepEqual(await response.json(),{assets:[{id:assetId,title,date:'',category:''}],more:true});
  }
  assert.equal((await call('library',{query:'demo'},second)).status,403);
  assert.equal((await call('library',{collection:'root'},first)).status,403);
  const bad=await start(true);
  assert.equal((await finish(bad,bad.cookie,'excess')).status,401);
  const account=await sign(await start(true),'library');
  assert.ok((await (await call('oauth/status',null,account)).json()).collections);
  assert.equal((await call('library',{collection:'../invalid'},account)).status,400);
  const root=await (await call('library',{collection:'root'},account)).json();
  assert.equal(root.assets[0].collection,true);
  const contents=await (await call('library',{collection:assetId},account)).json();
  assert.equal(contents.assets[1].collection,true);
  assert.equal(contents.assets[0].duration,6);
  assert.equal(contents.assets[0].preview.url,'https://storage.test/frame.jpg');
  assert.ok(!JSON.stringify([root,contents]).includes('private'));
  assert.equal((await call('thumbnail',{id:assetId})).status,401);
  assert.equal((await call('thumbnail',{id:'invalid'},account)).status,400);
  assert.deepEqual(await (await call('thumbnail',{id:proxyId},account)).json(),{preview:{url:'https://storage.test/sheet.jpg',map:true}});
  await call('oauth/logout',{},first);
  assert.equal((await call('library',{},first)).status,401);
  assert.equal((await call('resolve',{link:assetId},first)).status,401);
  assert.equal((await call('resolve',{link:assetId},second)).status,200);
});

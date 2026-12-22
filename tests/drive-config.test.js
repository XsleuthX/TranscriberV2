import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createAppServer} from '../server/app.js';
import {validateDriveSettings} from '../src/drive-settings.js';
const config={clientId:'123-test.apps.googleusercontent.com',appId:'123',apiKey:'test-key-for-picker-only-123456'};
async function fixture(t,mode,allow){
  const env={NODE_ENV:mode};
  const app=createAppServer(env,{iconik:{localDriveSetup:allow}});
  app.listen(0,'127.0.0.1');await once(app,'listening');
  t.after(()=>{app.close();app.closeAllConnections();});
  const origin=env.APP_ORIGIN='http://127.0.0.1:'+app.address().port;
  const url=origin+'/api/drive/config';
  return {get:async()=> (await fetch(url)).json(),post:(body,from=origin)=>fetch(url,{method:'POST',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)})};
}
test('Drive values require the numeric project, client ID and restricted key',()=>{
  assert.equal(validateDriveSettings(config),'');
  for(const bad of [{appId:'project-name'},{clientId:'google-secret'},{apiKey:''},{apiKey:'GOCSPX-wrong-kind-of-credential'}])
    assert.ok(validateDriveSettings({...config,...bad}));
});
test('normal server refuses configuration mutations',async t=>{
  const server=await fixture(t,'development',false);
  assert.equal((await server.get()).canConfigure,false);
  assert.equal((await server.post(config)).status,403);
});
test('launcher accepts settings in memory, refuses extra fields and cross-origin writes',async t=>{
  const server=await fixture(t,'development',true);
  assert.equal((await server.get()).canConfigure,true);
  assert.equal((await server.post(config,'https://other.test')).status,403);
  assert.equal((await server.post({...config,secret:'never'})).status,400);
  assert.equal((await server.post({...config,apiKey:''})).status,400);
  assert.equal((await server.get()).clientId,'');
  assert.deepEqual(await (await server.post(config)).json(),{saved:true});
  assert.deepEqual(await server.get(),{...config,canConfigure:true});
  const second=await fixture(t,'development',true);
  assert.equal((await second.get()).clientId,'');
});

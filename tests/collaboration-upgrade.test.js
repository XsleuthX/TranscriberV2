import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import {createAppServer} from '../server/app.js';
import {applyDelta,diffProject,unpackRevision} from '../src/project-delta.js';
import {recordChange,previousVersion,publicRevision} from '../server/project-store.js';

const document={media:{a:{type:'local',name:'Interview',words:[{t:'Test',s:0,e:1}],cues:[{id:'a',ws:0,we:0}],cuesB:[],clips:[]}},
  rows:[{id:'r',label:'Opening',cards:[]}],mtl:{tracks:[],clips:[],markers:[]},rules:{},reviews:[],
  settings:{projectName:'First',dictionary:{asr:[],tr:[]},priming:true}};
test('limited changes preserve baseline and refuse unsafe paths, revisions, indices and oversized batches',()=>{
  const edited=structuredClone(document);
  edited.media.a.cues[0].textOverride='Edit';delete edited.rules;
  const ops=diffProject(document,edited);
  assert.deepEqual(applyDelta(document,ops),edited);
  assert.equal(document.media.a.cues[0].textOverride,undefined);
  assert.deepEqual(applyDelta(edited,diffProject(edited,document)),document);
  assert.equal(diffProject(document,edited,1),null);
  for(const p of [['__proto__','x'],['media','constructor'],['rows',1],['rows','0'],[]])
    assert.throws(()=>applyDelta(document,[[p,3]]));
  assert.throws(()=>unpackRevision({from:2,revision:3,batches:[ops]},document,1));
});
test('compaction falls back to full snapshot, keeps recent undo and handles structural changes',()=>{
  let r={revision:1,document};
  for(let i=2;i<=40;i++){
    const next={...document,settings:{...document.settings,projectName:'Revision '+i}};
    r=recordChange(r,next,diffProject(r.document,next));
  }
  assert.equal(r.recent.length,30);
  assert.equal(previousVersion(r,10).settings.projectName,'Revision 10');
  assert.equal(previousVersion(r,9),null);
  assert.deepEqual(publicRevision(r,'viewer',1).document,r.document);
  assert.deepEqual(unpackRevision(publicRevision(r,'editor',10),previousVersion(r,10),10).document,r.document);
});
test('reviewer comments, owner-only restore, stale patch, playback cookie, live revocation and durable reload', {timeout:30000},async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'collab-upgrade-'));
  const env={COLLAB_DATA_DIR:dir,COLLAB_DATABASE_URL:process.env.TEST_PG_URL};
  let server,origin,url;
  async function start(){
    server=createAppServer(env);server.listen(0,'127.0.0.1');await once(server,'listening');
    origin='http://127.0.0.1:'+server.address().port;url=origin+'/api/collaboration/projects';
  }
  const stop=async()=>{const done=once(server,'close');server.close();server.closeAllConnections();await done;};
  t.after(async()=>{if(server.listening)await stop();await rm(dir,{recursive:true,force:true});});
  await start();
  async function api(key,suffix='',method='GET',body,status=200){
    const res=await fetch(url+suffix,{method,headers:key?{Authorization:'Bearer '+key}:{},body:body&&JSON.stringify(body)});
    const data=await res.json();assert.equal(res.status,status,data.error);return data;
  }
  const p=await api(null,'','POST',{document},201);url+='/'+p.id;
  const {ownerKey:owner,editorKey:editor,viewerKey:viewer}=p;
  const {reviewerKey:reviewer}=await api(owner,'/links','POST',{access:'reviewer'});
  assert.equal((await api(reviewer)).manager,false);
  await api(reviewer,'/links','POST',{},403);
  await api(editor,'/versions','GET',null,403);
  const clientId='a'.repeat(32),identity={name:'Alex',participantId:clientId,clientId};
  const join=async key=>{
    const ws=new WebSocket(origin.replace('http:','ws:')+'/api/collaboration/live/'+p.id,{origin});
    await once(ws,'open');ws.send(JSON.stringify({type:'join',...identity,key}));return ws;
  };
  const bad=await join('0'.repeat(48));
  assert.equal((await once(bad,'close'))[0],1008);
  const peer=await join(reviewer);
  assert.equal(JSON.parse((await once(peer,'message'))[0]).type,'ready');
  const operation={action:'create',id:'b'.repeat(32),text:'Check',anchor:{workspace:'subtitle',kind:'cue',assetKey:'a',track:'A',id:'a'}};
  assert.equal((await api(reviewer,'/discussion','POST',{...identity,operation})).threads.length,1);
  const patch={revision:1,changes:[[['settings','projectName'],'Second']]};
  await api(reviewer,'','PATCH',patch,403);
  assert.equal((await api(editor,'','PATCH',patch)).batches.length,1);
  const stale=await api(editor,'','PATCH',patch,409);
  assert.equal(unpackRevision(stale,p.document,1).document.settings.projectName,'Second');
  await api(owner,'/versions','POST',{revision:1,restore:1},409);
  assert.equal((await api(owner,'/versions')).versions[0].revision,1);
  const restored=await api(owner,'/versions','POST',{revision:2,restore:1});
  assert.deepEqual(restored.document,p.document);
  assert.equal(restored.revision,3);
  assert.equal((await api(viewer,'/discussion')).threads.length,1);
  const response=await fetch(url,{headers:{Authorization:'Bearer '+reviewer}});
  const cookie=response.headers.get('set-cookie').split(';')[0];
  assert.ok(!cookie.includes(reviewer));await response.text();
  const upload=await fetch(url+'/media',{method:'PUT',headers:{Authorization:'Bearer '+owner,'Content-Type':'video/mp4'},body:'bytes'});
  const media=url+'/media/'+(await upload.json()).id;
  assert.equal(await (await fetch(media,{headers:{cookie}})).text(),'bytes');
  const closed=once(peer,'close');
  await api(owner,'/links','POST',{access:'reviewer'});await closed;
  assert.equal((await fetch(media,{headers:{cookie}})).status,403);
  await api(reviewer,'','GET',null,403);
  await stop();await start();url+='/'+p.id;
  assert.deepEqual((await api(editor)).document,p.document);
  assert.equal((await api(owner,'/versions')).versions.length,2);
  assert.equal((await api(owner,'/versions','POST',{revision:3,restore:2})).document.settings.projectName,'Second');
});

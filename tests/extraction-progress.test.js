import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {Readable} from 'node:stream';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {iconikMiddleware} from '../server/iconik.js';
import {extractionStatus,timedStage} from '../src/extraction-progress.js';

test('ETA uses active time and bytes, avoids guessed totals and distinguishes the queue',()=>{
  assert.match(extractionStatus({phase:'queued',ahead:2}).phase,/2 ahead/);
  assert.equal(extractionStatus({phase:'queued',ahead:1}).percent,null);
  const s={phase:'extracting',bytes:2e6,elapsed:20};
  assert.equal(extractionStatus(s).percent,null);
  assert.match(extractionStatus(s).phase,/2.0 MB read/);
  assert.deepEqual(extractionStatus(s,1e7),{phase:'Extracting audio · 20% · ~1m 20s left',percent:20});
  assert.equal(extractionStatus({...s,total:4e6},1e7).percent,50);
  assert.match(timedStage('Reading',.29,1).phase,/29% · Estimating/);
  assert.match(timedStage('Reading',1,30).phase,/Finishing/);
  assert.equal(extractionStatus({...s,total:1e6}).percent,null);
});

test('live progress is bound to the Iconik session and cleared on failure and completion',{timeout:15000},async t=>{
  const id=randomUUID(),proxy=randomUUID();
  let openCount=0,release,started;
  const gate=new Promise(resolve=>{release=resolve;});
  const firstRead=new Promise(resolve=>{started=resolve;});
  const data=Buffer.alloc(32044);
  data.write('RIFF');data.writeUInt32LE(32036,4);data.write('WAVEfmt ',8);
  data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
  data.writeUInt32LE(16000,24);data.writeUInt32LE(32000,28);
  data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);
  data.write('data',36);data.writeUInt32LE(32000,40);
  const middleware=iconikMiddleware({},{
    fetch:async()=>Response.json({objects:[{id:proxy,status:'CLOSED',url:'https://storage.test/source.wav'}]}),
    openMedia:async()=>{
      openCount++;
      if(openCount>1)throw Error('Disconnected');
      async function* stream(){
        yield data.subarray(0,16022);
        started();await gate;
        yield data.subarray(16022);
      }
      return Object.assign(Readable.from(stream()),{statusCode:200,headers:{'content-length':data.length}});
    }
  });
  const app=http.createServer((req,res)=>middleware(req,res,()=>res.end()));
  app.listen(0,'127.0.0.1');await once(app,'listening');
  t.after(()=>{release();app.closeAllConnections();app.close();});
  const base='http://127.0.0.1:'+app.address().port+'/api/iconik/';
  async function login(){
    const r=await fetch(base+'connect',{method:'POST',body:JSON.stringify({token:'test'})});
    return r.headers.get('set-cookie').split(';')[0];
  }
  const a=await login(),b=await login(),first=randomUUID(),second=randomUUID();
  const get=(cookie,job,read=false)=>fetch(base+(read?'audio/'+id+'/'+proxy:'audio-progress'),
    {headers:{cookie,'X-Audio-Job':job,Accept:'audio/mpeg'}});
  const running=get(a,first,true);
  await firstRead;
  assert.equal((await get(b,first)).status,404);
  assert.equal((await get(a,'bad')).status,400);
  const progress=await get(a,first);
  assert.equal(progress.headers.get('cache-control'),'no-store');
  const p=await progress.json();
  assert.equal(p.phase,'extracting');assert.equal(p.bytes,16022);assert.equal(p.total,data.length);
  assert.equal((await get(a,first,true)).status,409);
  const next=get(b,second,true);
  for(let i=0;i<30;i++){
    const status=await get(b,second);
    if(status.ok){
      assert.deepEqual(await status.json(),{phase:'queued',ahead:1,elapsed:0});
      break;
    }
    assert.ok(i<29);await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.equal(openCount,1);
  release();
  const audio=await running;assert.equal(audio.status,200);await audio.arrayBuffer();
  assert.ok(!(await next).ok);
  assert.equal((await get(a,first)).status,404);
  assert.equal((await get(b,second)).status,404);
});

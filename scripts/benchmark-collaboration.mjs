// Loopback only. TEST_PG_URL, if provided, must point to a disposable test DB.
import {spawnSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';
import assert from 'node:assert/strict';
import {unpackRevision} from '../src/project-delta.js';

const count=65000;
const words=Array.from({length:count},(_,i)=>({t:'example',s:i*.4,e:(i+1)*.4,sp:'S1',i}));
const cues=Array.from({length:count/10},(_,i)=>({id:'c'+i,ws:i*10,we:i*10+9,textOverride:'This is example footage for testing speech in a project.'}));
let doc={media:{a:{type:'local',name:'Interview',words,cues,cuesB:[],clips:[]}},rows:[{id:'r',label:'Opening',cards:[]}],mtl:{tracks:[],clips:[],markers:[]},rules:{},reviews:[],settings:{projectName:'Demo',dictionary:{asr:[],tr:[]},priming:true}};

const rounds=Number(process.env.BENCH_ROUNDS||30);
const p95=a=>Math.round(a.sort((x,y)=>x-y)[Math.ceil(.95*a.length)-1]);
const playback=process.env.BENCH_PLAYBACK==='1';
const period=playback?500:1000;
const media=playback?spawnSync(ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=s=1280x720:r=25:d=20',
  '-f','lavfi','-i','sine=frequency=440:duration=20','-c:v','libx264','-preset','ultrafast','-crf','20','-c:a','aac',
  '-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{windowsHide:true,maxBuffer:128*1024**2}).stdout:null;
for(const n of playback?[10]:[5,10,20]){
  const child=fork(new URL('./benchmark-server.mjs',import.meta.url),[],{windowsHide:true,execArgv:['--max-old-space-size=1400']});
  let ended=false,measuring=false,traffic=0,startup=0,requests=0,events=0,conflicts=0,received=0;
  const clients=[],write=[],fanout=[],presence=[],starts=new Map();
  const message=()=>once(child,'message',{signal:AbortSignal.timeout(30000)}).then(([m])=>m);
  try{
    const {port,affinity}=await message();
    const origin='http://127.0.0.1:'+port;
    let url=origin+'/api/collaboration/projects',key;
    async function call(suffix='',method='GET',body){
      const r=await fetch(url+suffix,{method,headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},
        body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000)});
      const raw=await r.arrayBuffer();
      if(measuring){requests++;traffic+=raw.byteLength;}
      else if(method==='GET')startup+=raw.byteLength;
      const data=JSON.parse(Buffer.from(raw).toString());
      if(r.status===409)conflicts++;
      else if(!r.ok)throw Error(r.status+' '+data.error);
      return {data,stale:r.status===409};
    }
    const {data:room}=await call('','POST',{document:doc});
    key=room.editorKey;url+='/'+room.id;
    let shared,mediaBytes=0,conversionMs;
    const rangeTimes=[];
    if(media){
      const start=performance.now();
      const r=await fetch(url+'/media?proxy=1',{method:'PUT',headers:{Authorization:'Bearer '+key,'Content-Type':'video/mp4'},body:media});
      shared=await r.json();assert.equal(r.status,201,shared.error);assert.ok(shared.proxy);conversionMs=Math.round(performance.now()-start);
    }
    async function stream(i,second){
      const at=(second+i)%20;
      const begin=Math.floor(at*shared.size/20),end=Math.floor((at+1)*shared.size/20)-1;
      const start=performance.now();
      const r=await fetch(url+'/media/'+shared.id,{headers:{Authorization:'Bearer '+key,Range:'bytes='+begin+'-'+end}});
      assert.equal(r.status,206);
      const bytes=(await r.arrayBuffer()).byteLength;
      assert.equal(bytes,end-begin+1);mediaBytes+=bytes;rangeTimes.push(performance.now()-start);
    }
    const timed=async fn=>{const start=performance.now();while(!fn()){if(performance.now()-start>12000)throw Error('Timed out waiting for room');await delay(4);}};
    const cue=i=>['media','a','cues',i,'textOverride'];
    const joinAt=performance.now();
    await Promise.all(Array.from({length:n},async(_,i)=>{
      const {data}=await call();
      const ws=new WebSocket(origin.replace('http:','ws:')+'/api/collaboration/live/'+room.id,{origin});
      const id=(i+1).toString(16).padStart(32,'0');
      const client={ws,id,rev:data.revision,doc:data.document,hint:0};clients[i]=client;
      ws.on('message',bytes=>{
        const msg=JSON.parse(bytes);
        if(measuring){traffic+=bytes.length;events++;}
        if(msg.type==='ready')client.ready=true;
        if(msg.type==='revision')client.hint=Math.max(msg.revision,client.hint);
        if(measuring&&msg.type==='person'&&msg.person.activity){
          const t=starts.get(msg.person.activity.id);
          if(t){presence.push(performance.now()-t);received++;}
        }
      });
      await once(ws,'open');
      ws.send(JSON.stringify({type:'join',key,clientId:id,participantId:id,name:'Editor '+i}));
      await timed(()=>client.ready);
    }));
    const joinMs=Math.round(performance.now()-joinAt);
    await delay(200);
    child.send('start');await message();measuring=true;
    const begin=performance.now();
    const send=seq=>clients.forEach(({ws},i)=>{
      const id='c'+(seq*n+i);starts.set(id,performance.now());
      ws.send(JSON.stringify({type:'activity',activity:{workspace:'subtitle',kind:'cue',track:'A',assetKey:'a',id,
        start:1,end:3,editing:true,draft:'Reviewing the interview, line '+seq,quote:'ex'}}));
    });
    let seq=0;send(seq++);const pulse=setInterval(()=>send(seq++),500);
    const adopt=(c,data)=>{
      assert.ok(data.batches,'Unexpected full snapshot during measured run');
      c.doc=unpackRevision(data,c.doc,c.rev).document;c.rev=data.revision;
    };
    let rev=1;
    const expected=new Map();
    try{
      for(let r=0;r<rounds;r++){
        const start=performance.now();
        // Every fifth round two writers race on distinct cues, then rebase.
        const ranges=media&&r%2===0?Promise.all(clients.map((_,i)=>stream(i,r/2))):null;
        const writers=r%5===0?2:1;
        await Promise.all(Array.from({length:writers},async(_,j)=>{
          const i=(r+j)%n,c=clients[i];
          for(let tries=0;tries<3;tries++){
            const {data,stale}=await call('','PATCH',{revision:c.rev,changes:[[cue(i),'Editor '+i+' round '+r]]});
            adopt(c,data);
            if(!stale){expected.set(i,`Editor ${i} round ${r}`);write.push(performance.now()-start);return;}
          }
          throw Error('Stale write was never accepted');
        }));
        rev+=writers;
        await Promise.all(clients.map(async c=>{
          await timed(()=>c.hint>=rev);
          if(c.rev<rev)adopt(c,(await call('?delta=1&revision='+c.rev)).data);
          assert.equal(c.rev,rev);
        }));
        fanout.push(performance.now()-start);
        await ranges;
        await delay(Math.max(0,begin+(r+1)*period-performance.now()));
      }
    }finally{clearInterval(pulse);}
    await timed(()=>received===seq*n*(n-1));
    measuring=false;
    child.send('stats');const stats=await message();
    const {data:final}=await call();
    for(const [index,text] of expected)assert.equal(final.document.media.a.cues[index].textOverride,text);
    assert.equal(final.revision,1+write.length);
    for(const c of clients){assert.equal(c.ws.readyState,1);assert.deepEqual(c.doc,final.document);c.ws.close();}
    child.send('stop');ended=true;
    console.log(JSON.stringify({users:n,storage:process.env.TEST_PG_URL?'PostgreSQL':'file',affinity,joinMs,
      joinMB:+((startup-Buffer.byteLength(JSON.stringify(final)))/1e6).toFixed(2),...stats,edits:write.length,conflicts,
      requests,events,presenceDeliveries:received,rawOutboundMB:+(traffic/1e6).toFixed(3),
      ...(media?{sourceMB:media.length/1e6,proxyMB:shared.size/1e6,conversionMs,mediaBytes,p95RangeMs:p95(rangeTimes)}:{}),
      p95WriteMs:p95(write),p95AllSyncedMs:p95(fanout),p95PresenceMs:p95(presence),consistent:true}));
  }finally{for(const c of clients) c?.ws.terminate();if(!ended)child.kill();}
}

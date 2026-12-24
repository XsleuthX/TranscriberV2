import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {setTimeout as sleep} from 'node:timers/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import {lookAheadBlocks,MiB} from '../src/drive-cache.js';

test('Drive lookahead adapts to bitrate and remains bounded',()=>{
  assert.equal(lookAheadBlocks(300*MiB,1200,3*MiB,60),5);
  assert.equal(lookAheadBlocks(5000*MiB,500,3*MiB,60),8);
  assert.equal(lookAheadBlocks(5000*MiB,NaN,3*MiB,60),1);
});

test('a cancelled range returning 503 cannot disconnect a newer seek',async t=>{
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;delete navigator.serviceWorker;});
  const B=3*1024*1024, N=B*32;
  let onRequest,onMessage,releaseOld,started,releaseShared,failures=[],tries=0,sharedReads=0;
  const sharedGate=new Promise(resolve=>releaseShared=resolve);
  const oldIsReading=new Promise(r=>started=r),respondOld=new Promise(r=>releaseOld=r);
  const controller={};
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{controller,register:async()=>{},addEventListener:(k,fn)=>{if(k==='message')onMessage=fn;}}});
  const client={postMessage:(data,ports)=>onMessage({data,ports,source:controller})};
  const self={clients:{get:async()=>client},location:{origin:'https://test.invalid'},addEventListener:(k,fn)=>{if(k==='fetch')onRequest=fn;}};
  runInNewContext(readFileSync('public/cloud-media-sw.js','utf8'),{self,URL,Request,Response,MessageChannel,ReadableStream,Number,Promise,setTimeout,clearTimeout});
  globalThis.fetch=async(url,opts)=>{
   if(url==='/api/drive/config')return Response.json({apiKey:'test'});
   if(!url.includes('alt=media'))return Response.json({id:'fixture',size:N,name:'sample.mp4',mimeType:'video/mp4',capabilities:{canDownload:true}});
   const [a,b]=opts.headers.Range.slice(6).split('-').map(Number);
   if(a===2*B){sharedReads++;await sharedGate;opts.signal.throwIfAborted();}
   if(a===B){tries++;started();await respondOld;return new Response(null,{status:503});}
   return new Response(new Uint8Array(b-a+1),{status:206,headers:{'Content-Range':'bytes '+a+'-'+b+'/'+N}});
  };
  const m=await import('../src/cloud-media.js');
  const {url}=await m.driveSource('fixture',msg=>{failures.push(msg);m.forgetSource(url);},{id:'fixture',guest:true});
  function range(start){
    return new Promise(resolve=>onRequest({clientId:'test',request:new Request(self.location.origin+url,{headers:{Range:'bytes='+start+'-'+(start+100)}}),respondWith:resolve}));
  }
  const stale=await range(B);const reader=stale.body.getReader();const oldRead=reader.read();
  await oldIsReading;await reader.cancel();await oldRead;
  const current=await range(12*B);
  assert.equal(current.status,206);
  assert.equal((await current.arrayBuffer()).byteLength,101);
  releaseOld();
  await sleep(100);
  assert.equal(tries,1);
  assert.deepEqual(failures,[]);
  assert.equal(m.driveError(url),undefined);
  assert.equal(m.isDriveSource(url),true);
  // A thumbnail and a player can request the same block at the same time.
  const thumbnail=await range(2*B);
  const player=await range(2*B+1);
  const playback=player.arrayBuffer();
  await thumbnail.body.cancel();
  await sleep(30);
  releaseShared();
  assert.equal((await playback).byteLength,101);
  assert.equal(sharedReads,1);
  m.forgetSource(url);
});

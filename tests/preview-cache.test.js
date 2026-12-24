import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryMovie,buildProxy,proxyFor} from '../src/preview-cache.js';

const MiB=1024**2;
test('Temporary MP4 supports out-of-order writes and rewrites across page boundaries',async()=>{
  const file=temporaryMovie(4*MiB);
  const expected=new Uint8Array(3*MiB+12);
  for(const [position,data] of [
    [3*MiB+8,Uint8Array.of(50,60,70,80)],
    [0,new Uint8Array(MiB+24).fill(5)],
    [MiB-2,Uint8Array.of(1,2,3,4)],
    [4,Uint8Array.of(55,44,33,22)],
    [2*MiB+1,Uint8Array.of(11)]
  ]){
    file.write({position,data});
    expected.set(data,position);
    data.fill(0);
  }
  const result=file.finish();
  assert.equal(result.type,'video/mp4');
  assert.equal(result.size,expected.length);
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()),expected);
});

test('Temporary previews enforce the byte limit before allocating more output',()=>{
  const file=temporaryMovie(4);
  file.write({position:0,data:Uint8Array.of(1,2,3,4)});
  assert.throws(()=>file.write({position:3,data:Uint8Array.of(8,9)}),/preview limit/);
  assert.equal(file.finish().size,4);
});

test('Rejected storage locks allow temporary previews but never repeat an interrupted encode',async t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{
    request:async()=>{throw new DOMException('Unavailable','SecurityError');}
  }}});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;});
  let attempts=0,reason;
  const opts={path:'mock',duration:2486,controller:new AbortController(),
    onTemporary:e=>{reason=e;},encode:async sink=>{
      attempts++;
      sink.write({position:0,data:Uint8Array.of(8)});
      throw Error('Source disconnected');
    }};
  await assert.rejects(buildProxy(opts),/Source disconnected/);
  assert.equal(reason,'SecurityError');
  assert.equal(attempts,1);
  assert.equal(proxyFor('mock'),undefined);
  await assert.rejects(buildProxy({...opts,duration:7200}),/512 MiB/);
  assert.equal(attempts,1);
});

test('Low storage skips disk work and an interrupted temporary conversion is never retried',async t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  let scanned=false,attempts=0;
  const storage={
    getDirectory:async()=>({getDirectoryHandle:async()=>({entries(){scanned=true;throw Error('Unexpected cache scan');}})}),
    estimate:async()=>({quota:100*MiB,usage:90*MiB})
  };
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{storage}});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;});
  const controller=new AbortController();
  let reason;
  await assert.rejects(buildProxy({path:'low',duration:2486,controller,onTemporary:e=>{reason=e;},
    encode:async sink=>{
      attempts++;
      await sink.write({position:0,data:Uint8Array.of(1)});
      controller.abort();
    }}),{name:'AbortError'});
  assert.equal(reason,'Insufficient quota');
  assert.equal(scanned,false);
  assert.equal(attempts,1);
  assert.equal(proxyFor('low'),undefined);
});

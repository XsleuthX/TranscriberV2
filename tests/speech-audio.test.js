import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {Readable,Writable} from 'node:stream';
import {once} from 'node:events';
import {sendProxyAudio} from '../server/speech-audio.js';
import {providerMiddleware} from '../server/providers.js';

// Real PCM container with silence, no network dependency.
function wav(seconds){
  const data=Buffer.alloc(44+32000*seconds);
  data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);
  data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
  data.writeUInt32LE(16000,24);data.writeUInt32LE(32000,28);
  data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);
  data.write('data',36);data.writeUInt32LE(data.length-44,40);
  return data;
}
test('speech relay compresses long WAVs, preserves short repairs and rejects corrupt files before billing',async t=>{
  const files=[];
  const app=createServer(providerMiddleware({OPENAI_API_KEY:'fixture'},{fetch:async(url,options)=>{
    files.push(options.body.get('file'));
    return Response.json({text:''});
  }}));
  app.listen(0,'127.0.0.1');await once(app,'listening');
  t.after(()=>app.close());
  const post=body=>fetch('http://127.0.0.1:'+app.address().port+'/api/transcribe',{method:'POST',body});
  assert.equal((await post(wav(20))).status,200);
  assert.equal(files[0].name,'audio.mp3');
  assert.equal(files[0].type,'audio/mpeg');
  assert.ok(files[0].size>100000&&files[0].size<130000);
  assert.equal((await post(wav(1))).status,200);
  assert.equal(files[1].name,'audio.wav');
  const broken=wav(20);broken.fill(0,12);
  assert.equal((await post(broken)).status,422);
  assert.equal(files.length,2);
});
test('ten concurrent proxy requests serialize media reads and tolerate cancellation, truncation and size limits',async()=>{
  const data=wav(1);
  let opened=0,active=0,peak=0;
  const run=(size,signal=new AbortController().signal)=>{
    const response=new Writable({write(c,enc,done){done();}});
    response.setHeader=()=>{};
    return sendProxyAudio({RENDER:'true'},async()=>{
      opened++;peak=Math.max(peak,++active);
      const source=Readable.from([data]);
      source.on('close',()=>active--);
      return Object.assign(source,{statusCode:200,headers:{'content-length':size}});
    },response,signal,true);
  };
  const jobs=Array.from({length:10},()=>run(data.length));
  const abort=new AbortController();
  const cancelled=assert.rejects(run(data.length,abort.signal),{name:'AbortError'});
  abort.abort();
  await Promise.all([...jobs,cancelled]);
  assert.equal(peak,1);assert.equal(opened,10);
  await assert.rejects(run(data.length+10),{status:422});
  await assert.rejects(run(5*1024**3),{status:413});
});

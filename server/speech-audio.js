import {spawn} from 'node:child_process';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createReadStream} from 'node:fs';
import {mkdtemp,rm,stat,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import ffmpeg from 'ffmpeg-static';
import {extractionBudget} from './extraction-budget.js';

const failure=(message,status=422)=>Object.assign(Error(message),{status});
const maxInput=4*1024**3;
const maxSeconds=7200;
const compressedLimit=(maxSeconds+1)*6000;
const workLimit=12;

// Separate lanes keep a long proxy read from delaying a small speech request.
function lane(){
  let tail=Promise.resolve(),pending=0;
  return async(signal,work)=>{
    if(pending>=workLimit)throw failure('Audio queue full. Try again shortly.',429);
    pending++;
    const job=tail.then(()=>{signal.throwIfAborted();return work();});
    tail=job.catch(()=>{});
    try{return await job;}finally{pending--;}
  };
}
const proxies=lane(),chunks=lane();

async function encode(env,open,signal,compressed,consume){
  const space=extractionBudget(env);
  const limit=compressed?compressedLimit:maxSeconds*64000;
  let dir,source,child;
  try{
    space.add(limit+1048576);
    dir=await mkdtemp(path.join(tmpdir(),'tx-speech-'));
    const output=path.join(dir,compressed?'audio.mp3':'audio.f32');
    source=await open(signal);
    if(source.statusCode!==200)throw failure('Iconik proxy unavailable. Reconnect and retry.',502);
    const expected=Number(source.headers?.['content-length']);
    if(expected>maxInput)throw failure('Choose a proxy smaller than 4 GiB.',413);
    let bytes=0;
    const meter=new Transform({transform(data,encoding,done){
      bytes+=data.length;
      done(bytes>maxInput?failure('Proxy exceeds 4 GiB.',413):null,data);
    }});
    signal.throwIfAborted();
    child=spawn(env.FFMPEG_PATH||ffmpeg,['-nostdin','-loglevel','error','-xerror',
      '-protocol_whitelist','pipe','-threads','1','-i','pipe:0','-map','0:a:0','-vn','-sn','-dn',
      '-map_metadata','-1','-threads','1','-ac','1','-ar','16000','-t','7201',
      ...(compressed?['-c:a','libmp3lame','-b:a','48k','-f','mp3']:['-f','f32le']),output],
      {windowsHide:true,stdio:['pipe','ignore','ignore'],signal});
    const closed=new Promise((resolve,reject)=>{
      child.once('error',reject);
      child.once('close',code=>resolve(code));
    });
    const [sent,exit]=await Promise.allSettled([pipeline(source,meter,child.stdin,{signal}),closed]);
    signal.throwIfAborted();
    if(sent.reason?.status)throw sent.reason;
    if(exit.status!=='fulfilled'||exit.value!==0||sent.status!=='fulfilled'||(expected>0&&bytes!==expected))
      throw failure('Unable to stream this proxy. Try Options → Use local copy with a file that has audio.');
    const {size}=await stat(output);
    if(!size||size>limit)throw failure('Use audio up to two hours long.',413);
    return await consume({output,bytes,size});
  }finally{
    source?.destroy();
    if(child&&child.exitCode===null&&!child.killed)child.kill();
    if(dir)await rm(dir,{recursive:true,force:true,maxRetries:4}).then(()=>space.release()).catch(()=>{});
    else space.release();
  }
}

export function sendProxyAudio(env,open,res,signal,compressed){
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(15*60*1000)]);
  return proxies(deadline,()=>encode(env,open,deadline,compressed,async({output,bytes,size})=>{
    res.setHeader('Content-Type',compressed?'audio/mpeg':'application/octet-stream');
    res.setHeader('Content-Length',size);
    res.setHeader('X-Source-Bytes',bytes);
    await pipeline(createReadStream(output),res,{signal:deadline});
  }));
}

export function compressSpeech(env,wav,signal){
  return chunks(signal,()=>encode(env,async()=>Object.assign(Readable.from([wav]),{statusCode:200}),signal,true,
    ({output})=>readFile(output)));
}

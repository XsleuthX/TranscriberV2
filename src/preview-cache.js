// Playback-only records. Source URLs and object URLs never enter the project or the disk index.
const folder='transcriber-previews-v1', life=7*86400000;
const MiB=1024**2, limit=2048*MiB;
const entries=new Map(),listeners=new Set();
let revision=0,epoch=0;
export const proxyVersion=()=>revision;
export function subscribeProxies(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
function changed(){revision++;for(const fn of listeners)fn();}
export function proxyFor(path){return entries.get(path);}
export function playbackURL(path){const item=entries.get(path);return item?.enabled?item.url:path;}
export function enableProxy(path,enabled){
  const item=entries.get(path);
  if(!item)return;
  item.enabled=enabled;changed();
}
export function releaseProxy(path){
  const item=entries.get(path);
  if(!item)return;
  entries.delete(path);
  URL.revokeObjectURL(item.url);item.cleanup?.();changed();
}
function install(path,file,persisted){
  releaseProxy(path);
  entries.set(path,{url:URL.createObjectURL(file),size:file.size,name:file.name,enabled:true,persisted});
  changed();
}
const supported=()=>!!(globalThis.navigator?.storage?.getDirectory&&globalThis.crypto?.subtle);
async function directory(create){
  const root=await navigator.storage.getDirectory();
  return root.getDirectoryHandle(folder,{create});
}
export async function previewKey(parts){
  if(!supported())return '';
  const bytes=new TextEncoder().encode(JSON.stringify(parts));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
// Only fingerprint a local file supplied by the user, never trust a saved project name.
const localKeys=new WeakMap();
export function localPreviewKey(file){
  if(!localKeys.has(file))localKeys.set(file,(async()=>{
    if(!supported())return '';
    const bytes=65536,positions=[0,Math.floor(file.size/2),Math.max(0,file.size-bytes)];
    const samples=await new Blob(positions.map(start=>file.slice(start,start+bytes))).arrayBuffer();
    const sampleHash=new Uint8Array(await crypto.subtle.digest('SHA-256',samples));
    return previewKey(['local',file.name,file.size,file.lastModified,...sampleHash]);
  })());
  return localKeys.get(file);
}
export async function restoreProxy(path,key,current){
  if(!key||!supported())return false;
  const generation=epoch;
  try{
    const dir=await directory(false);
    const file=await (await dir.getFileHandle(key+'.mp4')).getFile();
    if(!file.size||file.lastModified<Date.now()-life||epoch!==generation||!current())return false;
    if(!entries.has(path))install(path,file,true);
    return true;
  }catch{return false;}
}
async function reserve(dir,required){
  let total=0;
  const files=[];
  for await(const [name,handle] of dir.entries()){
    if(handle.kind!=='file')continue;
    const file=await handle.getFile();
    total+=file.size;files.push({name,time:file.lastModified,size:file.size});
  }
  for(const file of files.sort((a,b)=>a.time-b.time)){
    if([...entries.values()].some(item=>item.name===file.name))continue;
    if(file.name.endsWith('.mp4')&&file.size&&file.time>Date.now()-life&&total+required<=limit)continue;
    await dir.removeEntry(file.name);total-=file.size;
  }
  if(total+required>limit)throw Error('Preview cache is full. Clear playback cache or close other projects.');
  const info=await navigator.storage.estimate?.();
  if(info?.quota&&info.quota-(info.usage||0)<required)
    throw Error('Not enough browser storage. Clear playback cache or free space and retry.');
  return limit-total;
}

const jobs=new Map();
export function cancelProxy(path){jobs.get(path)?.abort();}
export async function clearProxies(){
  epoch++;
  for(const job of jobs.values())job.abort();
  for(const path of [...entries.keys()])releaseProxy(path);
  if(!supported())return;
  try{
    const root=await navigator.storage.getDirectory();
    await root.removeEntry(folder,{recursive:true});
  }catch(e){if(e.name!=='NotFoundError')throw e;}
}
export async function discardProxy(path,key){
  releaseProxy(path);
  if(!key)return;
  try{await (await directory(false)).removeEntry(key+'.mp4');}catch{}
}
// Only completed movies with the original running time become reusable.
async function verify(file,duration,signal){
  const video=document.createElement('video');
  const url=URL.createObjectURL(file);
  let timer;
  try{
    await new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('Preview verification failed. The original is unchanged.'));
      video.onloadedmetadata=resolve;video.onerror=fail;
      timer=setTimeout(fail,15000);
      signal.addEventListener('abort',fail,{once:true});
      video.preload='metadata';video.muted=true;video.src=url;
    });
    if(video.videoWidth!==640||video.videoHeight!==360||!Number.isFinite(video.duration)||
       Math.abs(video.duration-duration)>.25)
      throw Error('Preview verification failed. Duration or dimensions did not match.');
  }finally{
    clearTimeout(timer);video.onloadedmetadata=video.onerror=null;
    video.removeAttribute('src');video.load();URL.revokeObjectURL(url);
  }
}

// Write privately under a temporary name. Only publish after validation.
export async function buildProxy({path,key,duration,controller,encode}){
  const {signal}=controller;
  const generation=epoch;
  const estimate=Math.ceil(duration*1_250_000/8)+4*MiB;
  const check=()=>{
    signal.throwIfAborted();
    if(generation!==epoch)throw new DOMException('Cache cleared','AbortError');
  };
  if(jobs.size)throw Error('Another preview is being prepared. Wait for it to finish.');
  jobs.set(path,controller);
  const run=async lock=>{
    if(!lock)throw Error('Another tab is preparing a preview. Try again after it finishes.');
    check();
    let dir;
    if(supported()){
      try{dir=await directory(true);}catch{}
    }
    if(!dir){
      if(duration>900)throw Error('Long previews need browser storage. Allow site storage and try again.');
      const blob=await encode(null,160*MiB);
      await verify(blob,duration,signal);
      check();install(path,blob,false);return;
    }
    if(estimate>limit)throw Error('Estimated proxy exceeds the 2 GiB browser preview limit.');
    const available=await reserve(dir,estimate);
    check();
    if(key&&await restoreProxy(path,key,()=>!signal.aborted&&generation===epoch))return;
    let name=crypto.randomUUID()+'.tmp';
    const fileHandle=await dir.getFileHandle(name,{create:true});
    let sink,complete=false;
    try{
      sink=await fileHandle.createWritable();
      check();
      await encode(sink,available);
      check();
      await sink.close();sink=null;
      let file=await fileHandle.getFile();
      check();
      if(!file.size)throw Error('Could not save the preview.');
      await verify(file,duration,signal);
      check();
      if(key){
        const finalName=key+'.mp4';
        if(fileHandle.move){
          await fileHandle.move(finalName);
        }else{
          const final=await dir.getFileHandle(finalName,{create:true});
          await file.stream().pipeTo(await final.createWritable(),{signal});
          await dir.removeEntry(name);
        }
        name=finalName;
        file=await (await dir.getFileHandle(name)).getFile();
      }
      check();
      install(path,file,!!key);
      if(!key)entries.get(path).cleanup=()=>dir.removeEntry(name).catch(()=>{});
      complete=true;
    }finally{
      if(sink)await sink.abort().catch(()=>{});
      if(!complete)await dir.removeEntry(name).catch(()=>{});
    }
  };
  try{
    if(navigator.locks)await navigator.locks.request(folder,{ifAvailable:true},run);
    else await run(true);
  }finally{jobs.delete(path);}
}

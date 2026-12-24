// Playback-only records. Source URLs and object URLs never enter the project or the disk index.
const folder='transcriber-previews-v1', life=7*86400000;
const MiB=1024**2, limit=2048*MiB, temporaryLimit=512*MiB;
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
function install(path,file,persisted,temporary=false){
  releaseProxy(path);
  entries.set(path,{url:URL.createObjectURL(file),size:file.size,name:file.name,enabled:true,persisted,temporary});
  changed();
}
function supported(){
  try{return !!(globalThis.navigator?.storage?.getDirectory&&globalThis.crypto?.subtle);}
  catch{return false;}
}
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

// MP4 finalization can rewrite an earlier header. Keep immutable pages so a
// positional write never requires copying the whole movie into a JS buffer.
export function temporaryMovie(maxBytes){
  const pages=[];
  let size=0;
  return {
    write({position,data}){
      if(position+data.byteLength>maxBytes)
        throw Error('Temporary preview limit reached (512 MiB). Clear playback cache or allow site storage.');
      for(let i=0;i<data.byteLength;){
        const at=position+i,index=Math.floor(at/MiB),offset=at%MiB;
        const count=Math.min(MiB-offset,data.byteLength-i);
        const page=pages[index]??new Blob();
        const before=page.slice(0,offset),after=page.slice(offset+count);
        pages[index]=new Blob([before,new Uint8Array(offset-before.size),data.subarray(i,i+count),after]);
        i+=count;
      }
      size=Math.max(size,position+data.byteLength);
    },
    finish(){
      const blank=new Blob([new Uint8Array(MiB)]);
      const parts=Array.from(pages,(page,i)=>{
        const missing=Math.min(MiB,size-i*MiB)-(page?.size||0);
        return missing?new Blob([page??blank.slice(0,0),blank.slice(0,missing)]):page;
      });
      return new Blob(parts,{type:'video/mp4'});
    }
  };
}

// Write privately under a temporary name. Only publish after validation.
export async function buildProxy({path,key,duration,controller,encode,onTemporary}){
  const {signal}=controller;
  const generation=epoch;
  const estimate=Math.ceil(duration*1_250_000/8)+4*MiB;
  const check=()=>{
    signal.throwIfAborted();
    if(generation!==epoch)throw new DOMException('Cache cleared','AbortError');
  };
  if(jobs.size)throw Error('Another preview is being prepared. Wait for it to finish.');
  jobs.set(path,controller);
  const used=[...entries.values()].reduce((sum,item)=>sum+(item.temporary?item.size:0),0);
  const remaining=temporaryLimit-used;
  const useTemporary=async movie=>{
    check();
    const file=movie.finish();
    await verify(file,duration,signal);
    check();install(path,file,false,true);
  };
  const temporary=async reason=>{
    check();
    if(estimate>remaining)throw Error('The saved cache is unavailable and this preview exceeds the remaining temporary preview limit (512 MiB per tab). Free space or close other previews.');
    onTemporary?.(reason);
    const movie=temporaryMovie(remaining);
    await encode(movie);
    await useTemporary(movie);
  };
  const run=async lock=>{
    if(!lock)throw Error('Another tab is preparing a preview. Try again after it finishes.');
    check();
    if(!supported())return temporary('Storage API unavailable');
    let dir,available,fileHandle,sink;
    if(estimate>limit)throw Error('Estimated proxy exceeds the 2 GiB browser preview limit.');
    let name;
    try{
      dir=await directory(true);
      check();
      if(key&&await restoreProxy(path,key,()=>!signal.aborted&&generation===epoch))return;
      // Check before pruning the cache. Zero is also a valid reported quota.
      const info=await navigator.storage.estimate?.();
      if(Number.isFinite(info?.quota)&&info.quota-(info.usage||0)<estimate)
        return temporary('Insufficient quota');
      available=await reserve(dir,estimate);
      check();
      name=crypto.randomUUID()+'.tmp';
      fileHandle=await dir.getFileHandle(name,{create:true});
      sink=await fileHandle.createWritable();
    }catch(error){
      if(fileHandle)await dir.removeEntry(name).catch(()=>{});
      return temporary(error.name);
    }
    // Drive and the proxy share site storage. Keep bounded MP4 pages so a
    // failed write or commit doesn't require a second read of the source.
    // Larger jobs stream to disk only.
    let backup=estimate<=remaining?temporaryMovie(remaining):null;
    const output={async write(chunk){
      check();
      const end=chunk.position+chunk.data.byteLength;
      if(sink&&end>remaining)backup=null;
      backup?.write(chunk);
      if(!sink)return;
      try{
        if(end>available)throw new DOMException('Preview cache is full','QuotaExceededError');
        await sink.write(chunk);
      }catch(error){
        check();
        if(!backup)throw error;
        await sink.abort().catch(()=>{});
        sink=null;
        check();
        onTemporary?.(error.name);
      }
    }};
    let complete=false,encoded=false;
    try{
      check();
      await encode(output);
      check();
      if(!sink)return await useTemporary(backup);
      encoded=true;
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
    }catch(error){
      check();
      if(backup&&encoded&&error.name==='QuotaExceededError'){
        onTemporary?.(error.name);
        return await useTemporary(backup);
      }
      throw error;
    }finally{
      if(sink)await sink.abort().catch(()=>{});
      if(!complete)await dir.removeEntry(name).catch(()=>{});
    }
  };
  try{
    let entered=false;
    try{
      if(navigator.locks)await navigator.locks.request(folder,{ifAvailable:true},lock=>{entered=true;return run(lock);});
      else {entered=true;await run(true);}
    }catch(error){
      if(entered)throw error;
      await temporary(error.name);
    }
  }finally{jobs.delete(path);}
}

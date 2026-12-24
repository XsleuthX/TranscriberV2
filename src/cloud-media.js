import {guestRead,guestHeaders,guestMetadata,reviewFile,enableFile,validFileId} from './drive-sharing.js';
import {MiB,diskLimit,cacheIdentity,diskRead,diskWrite,diskContents,clearDisk,cacheEpoch,lookAheadBlocks} from './drive-cache.js';
import {cancelProxy,clearProxies,previewKey,proxyFor,releaseProxy,restoreProxy} from './preview-cache.js';

const capacity=32*MiB;
const blockSize=source=>source.drive?(source.size>capacity?3:1)*MiB:512*1024;
const clipLimit=192*MiB;
let pinned=null,writesPaused=false;
const sources=new Map(),blocks=new Map(),pending=new Map();
let used=0,worker,google,config,grant;
export const cloudIdentity=m=>(m?.iconik||m?.drive)?JSON.stringify([m.iconik?.assetId,m.iconik?.proxyId,m.drive?.id,m.drive?.guest,m.drive?.resourceKey]):'';
export function bindFailures(path,handler){const source=sources.get(path);if(source)source.fail=handler;}
export const sourceSize=path=>sources.get(path)?.size;
export const cloudPreviewKey=path=>sources.get(path)?.previewKey||'';
export const isDriveSource=path=>!!sources.get(path)?.drive;
export const driveError=path=>sources.get(path)?.blocked||sources.get(path)?.error;
export function clearDriveError(path,retry=false){
  const source=sources.get(path);
  if(!source?.drive)return;
  source.error=null;
  if(retry){source.blocked=null;source.misses=0;}
}
// Local diagnostics count attempted provider media reads, including
// retries. Exclude metadata, cache hits, credentials and project activity.
export function driveReads(path){
  const s=sources.get(path);
  if(!s?.reads)return {minute:0,burst:0};
  const now=performance.now();
  s.reads=s.reads.filter(t=>now-t<60000);
  return {minute:s.reads.length,burst:s.reads.filter(t=>now-t<10000).length};
}
export function drivePolicy(path){
  const s=sources.get(path);
  return {mode:s?.mode||'smart',disk:!!s?.disk,retries:s?.retries||0,guest:!!s?.guest,held:!!s&&!!pressured(s)};
}
export function setDriveMode(path,mode){
  const s=sources.get(path);
  if(!s?.drive)return;
  for(const item of sources.values())if(item.drive){item.warm?.abort();item.mode=mode;}
  try{localStorage.setItem('tx.driveMode',mode);}catch{}
  if(mode==='stream'){
    saves.clear();releasePin();
    for(const [key,item] of sources)if(item.drive){cancelProxy(key);releaseProxy(key);}
  }
}
export function driveActivity(path,el,event){
  const s=sources.get(path);
  if(!s?.drive)return;
  if(event==='play')writesPaused=false;
  if(event==='seeking'&&s.guest){
    s.settleAt=performance.now()+140;
    s.noPrefetchUntil=performance.now()+3000;
  }
  s.playing=!!el&&!el.paused&&!el.ended&&!el.seeking;
  if(event==='waiting')s.waiting=true;
  if(!s.playing||event==='playing')s.waiting=false;
  if(!s.playing||s.waiting)s.warm?.abort();
  if(el&&Number.isFinite(el.duration))s.duration=el.duration;
}
function releasePin(){
  if(!pinned)return;
  pinned.stop.abort();
  pinned=null;
}
export async function clearMediaCache(){
  // A paused player may still request more data after the clear action.
  // Ignore those background writes until the user plays or caches again.
  writesPaused=true;saves.clear();
  releasePin();blocks.clear();used=0;
  for(const s of sources.values()){s.warm?.abort();s.stored?.clear();}
  await Promise.all([clearDisk(),clearProxies()]);
}
export function forgetSource(path){
  if(!path)return;
  cancelProxy(path);releaseProxy(path);
  clearInterval(sources.get(path)?.proxyTimer);
  if(pinned?.path===path)releasePin();
  sources.get(path)?.warm?.abort();
  sources.delete(path);
  for(const [id,item] of saves)if(item.path===path)saves.delete(id);
  for(const [id,job] of pending)if(id.startsWith(path+':'))job.controller.abort();
  for(const [id,bytes] of blocks)if(id.startsWith(path+':')){used-=bytes.length;blocks.delete(id);}
}
function remember(id,bytes){
  if(blocks.has(id))return;
  while(used+bytes.length>capacity&&blocks.size){
    const first=blocks.keys().next().value;
    used-=blocks.get(first).length;blocks.delete(first);
  }
  blocks.set(id,bytes);used+=bytes.length;
}
// Keep a small queue of references to existing blocks. A busy disk may
// skip a speculative write, but can never delay a media response.
const saves=new Map();
let saveScheduled=false;
function pressured(s){
  return s.waiting || s.holdUntil>performance.now();
}
function scheduleSave(){
  if(saveScheduled||!saves.size)return;
  saveScheduled=true;
  const run=async()=>{
    const item=saves.entries().next().value;
    if(item){
      const [id,{path,source,start,bytes,generation}]=item;
      saves.delete(id);
      if(sources.get(path)===source&&!pressured(source)&&pinned?.path!==path)
        await persist(source,start,bytes,generation);
    }
    saveScheduled=false;
    scheduleSave();
  };
  if(globalThis.requestIdleCallback)requestIdleCallback(run,{timeout:1200});
  else setTimeout(run,20);
}
function queueSave(id,path,source,start,bytes,generation){
  if(writesPaused||!source.disk||source.mode==='stream'||pressured(source)||
     pinned?.path===path||generation!==cacheEpoch()||saves.size>=4)return;
  saves.set(id,{path,source,start,bytes,generation});
  scheduleSave();
}
export function driveFeedback(path,ahead,drops,waiting){
  const s=sources.get(path);
  if(!s?.drive)return;
  s.aheadSeconds=ahead;
  if(waiting||drops>0){
    s.holdUntil=performance.now()+5000;
    s.warm?.abort();
  }
}
async function persist(source,start,bytes,generation){
  if(writesPaused||!source.disk||source.mode==='stream'||generation!==cacheEpoch())return;
  try{
    await diskWrite(source.disk,start,bytes,generation);
    if(generation===cacheEpoch())source.stored.add(start);
  }catch{source.disk='';source.stored.clear();}
}
async function loadBlock(path,source,start,signal,id){
  const end=Math.min(source.size,start+blockSize(source))-1;
  const generation=cacheEpoch();
  let bytes;
  if(source.disk&&source.mode!=='stream'&&source.stored.has(start)){
    try{bytes=await diskRead(source.disk,start,end-start+1);}
    catch{source.disk='';source.stored.clear();}
    if(!bytes)source.stored.delete(start);
  }
  signal.throwIfAborted();
  if(!bytes){
    bytes=await source.read(start,end,signal);
    signal.throwIfAborted();
    if(bytes.length!==end-start+1)throw Error('Incomplete media range. Reconnect the source.');
    if(source.drive)queueSave(id,path,source,start,bytes,generation);
  }
  signal.throwIfAborted();
  if(sources.get(path)!==source)throw new DOMException('Disconnected','AbortError');
  if(generation===cacheEpoch())remember(id,bytes);
  return bytes;
}
// A seek, a thumbnail and an audio reader can share a block. Cancel the
// underlying request only when the final consumer goes away.
async function getBlock(path,source,start,signal){
  signal?.throwIfAborted();
  if(source.drive&&!source.guest&&!driveReady())throw Error('Reconnect Google Drive in Media Pool.');
  if(source.checkAccess)await source.checkAccess();
  signal?.throwIfAborted();
  if(sources.get(path)!==source)throw new DOMException('Disconnected','AbortError');
  if(pinned?.path===path&&pinned.blocks.has(start))return pinned.blocks.get(start);
  const id=path+':'+start;
  if(blocks.has(id)){
    const b=blocks.get(id);blocks.delete(id);blocks.set(id,b);return b;
  }
  let job=pending.get(id);
  if(!job||job.controller.signal.aborted){
    job={controller:new AbortController(),users:0};
    pending.set(id,job);
    job.work=loadBlock(path,source,start,job.controller.signal,id).finally(()=>{
      if(pending.get(id)===job)pending.delete(id);
    });
  }
  job.users++;
  let released=false;
  const release=()=>{
    if(released)return;
    released=true;
    if(!--job.users&&pending.get(id)===job)job.controller.abort();
  };
  signal?.addEventListener('abort',release,{once:true});
  try{return await job.work;}
  finally{signal?.removeEventListener('abort',release);release();}
}

export function driveCacheState(path){
  const s=sources.get(path);
  if(!s?.drive)return;
  if(pinned?.path===path)return pinned.complete?'Ready':Math.floor(100*pinned.loaded/pinned.size)+'%';
  if(s.size<=(s.disk?diskLimit:clipLimit))return 'Cache entire video';
}
export async function bufferDriveClip(path){
  const s=sources.get(path);
  if(pinned?.path===path){releasePin();return;}
  if(!s?.drive||s.size>(s.disk?diskLimit:clipLimit))throw Error('Not enough browser storage for this clip.');
  writesPaused=false;
  releasePin();setDriveMode(path,'smart');
  const job=pinned={path,size:s.size,loaded:0,blocks:new Map(),stop:new AbortController()};
  const generation=cacheEpoch();
  try{
    if(s.size>clipLimit){
      const estimate=await navigator.storage?.estimate?.();
      const available=(estimate?.quota??Infinity)-(estimate?.usage||0);
      if(available<s.size-s.stored.size*blockSize(s))throw Error('Insufficient browser space. Clear playback cache and try again.');
    }
    for(let start=0;start<s.size;start+=blockSize(s)){
      const bytes=await getBlock(path,s,start,job.stop.signal);
      if(pinned!==job)return;
      saves.delete(path+':'+start);
      if(s.disk&&!s.stored.has(start))await persist(s,start,bytes,generation);
      if(s.size<=clipLimit)job.blocks.set(start,bytes);
      else if(!s.disk)throw Error('Browser storage full. Smart cache will continue in memory.');
      job.loaded+=bytes.length;
    }
    if(s.size>clipLimit&&(await diskContents(s.disk)).size!==Math.ceil(s.size/blockSize(s)))throw Error('Video cache was evicted. Check available storage.');
    if(pinned===job)job.complete=true;
  }catch(error){
    if(pinned!==job)return;
    releasePin();throw error;
  }
}

// Count the browser's own buffer toward a 12-second target. Never run a
// second chain while one is in flight or keep advancing its original limit.
function readAhead(path,s,offset,end){
  if(s.guest&&(s.blocked||s.noPrefetchUntil>performance.now()||s.reading))return;
  if(writesPaused||!s.drive||!s.playing||s.mode==='stream'||pinned?.path===path||
     pressured(s)||s.warm||s.aheadSeconds>=12)return;
  const size=blockSize(s);
  const depth=lookAheadBlocks(s.size,s.duration,size,12-(s.aheadSeconds||0));
  const limit=Math.min(end,s.size-1,offset+size*depth);
  if(limit<offset+size)return;
  const warm=s.warm=new AbortController();
  const fill=async()=>{
    for(let next=offset+size;next<=limit&&!warm.signal.aborted;next+=size){
      if(pressured(s)||s.aheadSeconds>=12||s.mode==='stream')break;
      if(blocks.has(path+':'+next)||s.stored.has(next))continue;
      await getBlock(path,s,next,warm.signal);
    }
  };
  fill().catch(()=>{}).finally(()=>{if(s.warm===warm)s.warm=null;});
}
async function answer(event){
  const {path,start,end}=event.data;
  const port=event.ports[0],source=sources.get(path);
  if(!source)return port.postMessage({error:'Unknown media session'});
  if(start===undefined)return port.postMessage({size:source.size,mime:source.mime});
  const reader=new AbortController();
  port.onmessage=event=>{if(event.data?.cancel)reader.abort();};
  try{
    const size=blockSize(source),offset=Math.floor(start/size)*size;
    const block=await getBlock(path,source,offset,reader.signal);
    if(reader.signal.aborted)return;
    const bytes=block.slice(start-offset,end-offset+1);
    port.postMessage({bytes},[bytes.buffer]);
    if(source.drive)readAhead(path,source,offset,end);
  }catch(e){
    if(reader.signal.aborted)return;
    port.postMessage({error:'Media unavailable'});
    // Only the active HTML media element can declare a Drive stream lost.
    // An old seek, abandoned stream or thumbnail request cannot detach it.
    if(source.drive){
      source.error=e;
      source.holdUntil=performance.now()+5000;
      source.warm?.abort();
    }
    else if(e.name!=='AbortError')source.fail?.(e.message);
  }finally{port.close();}
}
if(navigator.serviceWorker)navigator.serviceWorker.addEventListener('message',event=>{
  if(event.data?.type==='tx-range'&&event.ports[0]&&event.source===navigator.serviceWorker.controller)void answer(event);
});
async function enableWorker(){
  if(!navigator.serviceWorker)throw Error('Use HTTPS or localhost to enable Drive playback.');
  await navigator.serviceWorker.register('/cloud-media-sw.js',{scope:'/',updateViaCache:'none'});
  if(!navigator.serviceWorker.controller)await new Promise((resolve,reject)=>{
    const done=()=>{
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('controllerchange',done);
      if(navigator.serviceWorker.controller)resolve();else reject(Error('Reload the app to enable Drive playback.'));
    };
    const timer=setTimeout(done,8000);
    navigator.serviceWorker.addEventListener('controllerchange',done);
    if(navigator.serviceWorker.controller)done();
  });
}
async function cached(source){
  if(!Number.isSafeInteger(source.size)||source.size<1)throw Error('Missing media size.');
  await (worker??=enableWorker().catch(e=>{worker=null;throw e;}));
  const path='/__tx_media/'+crypto.randomUUID();
  sources.set(path,source);
  // The provider has already verified the file and version. Avoid even the
  // initial media GET if the complete proxy is available in this browser.
  if(source.drive){
    source.proxyTimer=setInterval(async()=>{
      if(!proxyFor(path)||sources.get(path)!==source)return;
      try{await source.checkAccess();}
      catch(error){
        if(sources.get(path)!==source)return;
        if([401,403,404].includes(error.status)||!source.guest&&!driveReady()){
          releaseProxy(path);source.fail?.('Drive access or file version changed. Reconnect the file.');
        }
      }
    },60000);
    source.proxyTimer.unref?.();
  }
  if(source.mode!=='stream'&&await restoreProxy(path,source.previewKey,()=>sources.get(path)===source))return path;
  try{await getBlock(path,source,0);}catch(error){forgetSource(path);throw error;}
  return path;
}
// Chrome exposes some provider errors only as TypeError. Serialize public
// media reads per file so simultaneous seek, preview and cache requests
// cannot each start their own retry sequence. Cache hits never wait here.
async function publicRange(source,signal,read){
  signal.throwIfAborted();
  while(source.reading){
    await source.reading;
    signal.throwIfAborted();
  }
  if(source.blocked){
    if(performance.now()<source.blocked.until)throw source.blocked;
    source.blocked=null;
  }
  let release;
  source.reading=new Promise(resolve=>{release=()=>{
    signal.removeEventListener('abort',release);
    source.reading=null;
    resolve();
  };});
  signal.addEventListener('abort',release,{once:true});
  try{return await read();}
  finally{if(!signal.aborted)release();}
}
async function readDrivePart(source,read,signal){
  if(!source?.guest)return read();
  try{
    const bytes=await read();
    signal.throwIfAborted();
    source.misses=0;
    return bytes;
  }catch(e){
    signal.throwIfAborted();
    if(!(e instanceof TypeError))throw e;
    source.misses=(source.misses||0)+1;
    if(source.misses<2)throw e;
    // This could be a masked 403 or a transport failure. Do not report
    // an HTTP status that the browser did not actually expose.
    const blocked=Object.assign(Error('Public Drive read failed twice (network or CORS). Wait before retrying or connect Drive.'),{
      publicMedia:true,manual:true,retryable:true,until:performance.now()+30000
    });
    source.blocked=blocked;
    throw blocked;
  }
}
async function readRange(url,start,end,headers={},signal,source){
  const drive=!!(headers['X-Goog-Api-Key']||headers.Authorization);
  if(!drive)return fetchRange(url,start,end,headers,signal,false);
  // Keep the key in a header, never the URL. A failed large transfer can
  // retry in smaller parts, preserving successful parts within this read.
  const deadline=AbortSignal.timeout(39000);
  const stop=signal?AbortSignal.any([signal,deadline]):deadline;
  let offset=start,attempt=0,result;
  return guestRead(async()=>{
    stop.throwIfAborted();
    const chunk=[end-start+1,MiB,MiB/2][attempt++];
    if(attempt>1&&source)source.retries++;
    while(offset<=end){
      stop.throwIfAborted();
      const last=Math.min(end,offset+chunk-1);
      const bytes=await readDrivePart(source,()=>{
        if(source){
          const now=performance.now();
          source.reads=source.reads.filter(t=>now-t<60000);
          source.reads.push(now);
        }
        return fetchRange(url,offset,last,headers,stop,true,source?.size);
      },stop);
      if(offset===start&&last===end)return bytes;
      result??=new Uint8Array(end-start+1);
      result.set(bytes,offset-start);
      offset=last+1;
    }
    return result;
  });
}
async function fetchRange(url,start,end,headers,signal,drive,total){
  const timeout=AbortSignal.timeout(drive?12000:30000);
  const response=await fetch(url,{headers:{...headers,Range:'bytes='+start+'-'+end},cache:'no-store',
    // A website-restricted Google key needs the origin, never a project URL.
    ...(headers['X-Goog-Api-Key']?{credentials:'omit',referrerPolicy:'strict-origin',redirect:'error'}:{credentials:'same-origin'}),
    signal:signal?AbortSignal.any([signal,timeout]):timeout});
  if(response.status!==206){
    await response.body?.cancel();
    throw Object.assign(Error('Playback requires byte ranges (HTTP '+response.status+').'),{status:response.status});
  }
  const range=response.headers.get('Content-Range');
  if(range&&(!range.startsWith('bytes '+start+'-'+end+'/')||(total&&range!=='bytes '+start+'-'+end+'/'+total))){
    await response.body?.cancel();
    throw Error('Media changed. Reconnect in Media Pool.');
  }
  const length=Number(response.headers.get('Content-Length'));
  if(length&&length!==end-start+1){await response.body?.cancel();throw Error('Unexpected range size.');}
  const reader=response.body.getReader(),bytes=new Uint8Array(end-start+1);
  let pos=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if(pos+value.length>bytes.length){await reader.cancel();throw Error('Unexpected range size.');}
    bytes.set(value,pos);pos+=value.length;
  }
  if(pos!==bytes.length)throw new TypeError('Incomplete media range.');
  return bytes;
}
export async function iconikSource(asset,fail){
  // Storage without CORS can still play natively through the 307 redirect.
  const url=asset.url;
  if(!asset.size||!navigator.serviceWorker)return url;
  const ext=(asset.proxyName||'').split('.').pop().toLowerCase();
  const mime={mp4:'video/mp4',webm:'video/webm',mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav'}[ext];
  if(!mime)return url;
  try{
    const key=asset.revision&&asset.assetId&&asset.proxyId?
      await previewKey(['iconik',asset.assetId,asset.proxyId,asset.revision,asset.size]):'';
    return await cached({size:asset.size,revision:asset.revision,previewKey:key,mime,fail,read:async(a,b)=>{
      try{return await readRange(url,a,b);}
      catch{return readRange(url+(url.includes('?')?'&':'?')+'fresh=1',a,b);}
    }});
  }catch{return url;}
}

// Give the demuxer bounded reads through the same cache as the player.
// A range error here must never disconnect an otherwise playable source.
export function audioRanges(path,signal){
  const source=sources.get(path);
  if(!source)return null;
  return {revision:source.revision||'',size:source.size,getSize:()=>source.size,
    async read(start,end){
      const result=new Uint8Array(end-start),size=blockSize(source);
      for(let offset=start;offset<end;){
        if(sources.get(path)!==source)throw Error('Source disconnected.');
        const base=Math.floor(offset/size)*size;
        const block=await getBlock(path,source,base,signal);
        const count=Math.min(end-offset,block.length-(offset-base));
        result.set(block.subarray(offset-base,offset-base+count),offset-start);
        offset+=count;
      }
      return result;
    }};
}
export function audioProxyRanges(proxy){
  return {getSize:()=>proxy.size,prefetchProfile:'network',read:async(start,end)=>{
    try{return await readRange(proxy.url,start,end-1);}
    catch{return readRange(proxy.url+'?fresh=1',start,end-1);}
  }};
}

export async function driveSettings(values){
  let response;
  try{
    response=await fetch('/api/drive/config',{cache:'no-store',signal:AbortSignal.timeout(10000),
      ...(values?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values)}:{})});
  }catch{
    const local=['127.0.0.1','localhost','[::1]'].includes(location.hostname);
    throw Error(local?'Cannot reach Transcriber. Start the Windows launcher, keep its window open and retry.':'Cannot reach the workspace server. Check your connection and retry.');
  }
  if(response.status===401)throw Error('The workspace session expired. Reload and sign in again.');
  const body=await response.json().catch(()=>null);
  if(!response.ok||!body)throw Error(body?.error?.message||body?.error||'Drive setup is unavailable. Start the updated Transcriber launcher and retry.');
  return body;
}
const scripts=new Map();
function script(src){
  if(!scripts.has(src)){
    const pending=new Promise((resolve,reject)=>{
      const el=document.createElement('script');el.src=src;el.async=true;
      const timer=setTimeout(()=>el.onerror(),16000);
      el.onload=()=>{clearTimeout(timer);resolve();};
      el.onerror=()=>{
        clearTimeout(timer);el.remove();scripts.delete(src);
        reject(Error('Google sign-in could not load. Check your connection or browser content blockers and retry.'));
      };
      document.head.append(el);
    });
    scripts.set(src,pending);
  }
  return scripts.get(src);
}
async function loadGoogle(){
  await Promise.all([script('https://accounts.google.com/gsi/client'),script('https://apis.google.com/js/api.js')]);
  await new Promise((resolve,reject)=>{
    const fail=()=>reject(Error('Google Picker failed to load. Check that the Picker API is enabled and retry.'));
    if(!window.gapi?.load||!window.google?.accounts?.oauth2)return fail();
    window.gapi.load('picker',{callback:resolve,onerror:fail,timeout:15000,ontimeout:fail});
  });
  return window.google;
}
export async function prepareYouTubeLogin(){
  const {clientId}=await driveSettings();
  if(!clientId)throw Error('Google login is not configured. Load an SRT or VTT file instead.');
  await script('https://accounts.google.com/gsi/client');
  return clientId;
}
export function prepareDrive(settings){
  if(config&&(config.clientId!==settings.clientId||config.appId!==settings.appId||config.apiKey!==settings.apiKey)){
    grant=null;
    for(const [path,source] of sources)if(source.drive&&!source.guest)forgetSource(path);
  }
  config=settings;
  return google??=loadGoogle().catch(e=>{google=null;throw e;});
}
export const driveReady=()=>grant&&Date.now()<grant.until-10000;
const driveScope='https://www.googleapis.com/auth/drive.file';
export function disconnectDrive(){
  grant=null;
  for(const [path,source] of sources)if(source.drive&&!source.guest)forgetSource(path);
}
function driveSignInError(code){
  switch(code){
    case 'popup_closed':return 'Sign-in cancelled. Choose a Google account to connect Drive.';
    case 'popup_failed_to_open':return 'Allow pop-ups for Transcriber, then try Google Drive again.';
    case 'access_denied':case 'org_internal':case 'admin_policy_enforced':
      return 'Drive access was declined or restricted. Try another Google account or ask the host to check the Google app audience and your organization’s policies.';
    case 'invalid_client':case 'unauthorized_client':case 'origin_mismatch':
      return 'Google rejected the app configuration. Ask the host to check the web client ID and authorized origin for '+location.origin+'.';
    default:return 'Could not connect Google Drive. Try signing in again.';
  }
}
export function signInDrive(){
  return new Promise((resolve,reject)=>{
    const client=window.google.accounts.oauth2.initTokenClient({
      client_id:config.clientId,scope:driveScope,include_granted_scopes:false,
      callback:r=>{
        if(r.error||!r.access_token||!(Number(r.expires_in)>10))return reject(Error(driveSignInError(r.error)));
        if(r.scope&&!r.scope.split(/\s+/).includes(driveScope))
          return reject(Error('Allow access to files selected in Google Drive to continue.'));
        disconnectDrive();
        grant={token:r.access_token,until:Date.now()+Number(r.expires_in)*1000};
        resolve();
      },
      error_callback:e=>reject(Error(driveSignInError(e?.type)))
    });
    client.requestAccessToken({prompt:'select_account'});
  });
}
export const driveTypes=['video/mp4','video/webm','video/quicktime','video/x-quicktime','video/mov','video/x-m4v','audio/mp4','audio/mpeg','audio/wav','audio/x-wav','audio/x-m4a','audio/flac','audio/aac','audio/ogg'];
export const driveFolder='application/vnd.google-apps.folder';
const validDriveId=validFileId;
export function pickDrive({parent,folder=false}={}){
  return new Promise((resolve,reject)=>{
    if(!driveReady())return reject(Error('Sign in to Google Drive again.'));
    const p=window.google.picker;
    const account=grant;
    const view=new p.DocsView(p.ViewId.DOCS).setIncludeFolders(true).setMimeTypes(folder?driveFolder:driveTypes.join(','));
    if(parent&&validDriveId(parent))view.setParent(parent);
    if(folder)view.setSelectFolderEnabled(true);
    const picker=new p.PickerBuilder().setAppId(config.appId).setDeveloperKey(config.apiKey)
      .setOAuthToken(grant.token).setOrigin(location.origin)
      .addView(view)
      .setCallback(data=>{
        if(account!==grant)return reject(Error('Google account changed. Choose the file again.'));
        if(data.action===p.Action.PICKED){
          const file=data.docs?.[0];
          if(!validDriveId(file?.id))return reject(Error('Choose a valid Drive item.'));
          if(folder&&file.mimeType!==driveFolder)return reject(Error('Choose a folder.'));
          resolve({id:file.id,name:file.name||'Drive folder'});
        }
        else if(data.action===p.Action.CANCEL)resolve(null);
      }).build();
    picker.setVisible(true);
  });
}
function authorization(){
  if(!driveReady())throw Error('Reconnect Google Drive in Media Pool.');
  return {Authorization:'Bearer '+grant.token};
}
// Only project metadata is persisted. The library, Drive previews and grants stay in this tab.
const libraryFields='id,name,mimeType,size,thumbnailLink,modifiedTime,videoMediaMetadata(durationMillis),capabilities(canDownload)';
const driveApi='https://www.googleapis.com/drive/v3/files';
export function thumbnailUrl(link){
  try{
    const u=new URL(link);
    if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^lh\d+\.googleusercontent\.com$/.test(u.hostname))return u.href;
  }catch{}
  return null;
}
async function libraryGet(path,signal){
  const account=grant;
  const res=await fetch(driveApi+path,{headers:authorization(),cache:'no-store',redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  if(account!==grant)throw Error('Google account changed.');
  if(res.status===401){grant=null;throw Error('Sign in to Drive again.');}
  if(!res.ok)throw Object.assign(Error(res.status===429?'Drive is busy. Try again shortly.':'Drive could not load this view. Refresh or choose a file in Google Drive.'),{status:res.status});
  const body=await res.json();
  if(account!==grant)throw Error('Google account changed.');
  return body;
}
export function driveLibraryQuery({folder,folders,query,token}){
  const escape=value=>value.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  const filters=['trashed = false'];
  if(folder){
    if(!validDriveId(folder))throw Error('Invalid Drive folder.');
    filters.push("'"+folder+"' in parents");
  }
  const media=driveTypes.map(type=>"mimeType = '"+type+"'");
  media.push("(mimeType = 'application/octet-stream' and name contains '.mov')");
  if(folder||folders)media.unshift("mimeType = '"+driveFolder+"'");
  filters.push('('+(folders&&!folder?media[0]:media.join(' or '))+')');
  if(query)filters.push("name contains '"+escape(query)+"'");
  return new URLSearchParams({q:filters.join(' and '),fields:'nextPageToken,incompleteSearch,files('+libraryFields+')',
    orderBy:folders?'folder,name_natural':'modifiedTime desc',pageSize:'24',supportsAllDrives:'true',
    includeItemsFromAllDrives:'true',...(token?{pageToken:token}:{})});
}
export async function driveLibraryPage(view,signal){
  const result=await libraryGet('?'+driveLibraryQuery(view),signal);
  if(!Array.isArray(result.files))throw Error('Drive returned no file listing. Try Google Picker.');
  return {...result,files:result.files.filter(file=>validDriveId(file.id)&&typeof file.name==='string')};
}
export async function driveProjectPage(items,signal){
  let cursor=0;
  const files=[];
  async function worker(){
    while(cursor<items.length){
      signal.throwIfAborted();
      const index=cursor++,item=items[index];
      if(!validDriveId(item.id))throw Error('Invalid Drive file.');
      try{
        const file=await libraryGet('/'+item.id+'?supportsAllDrives=true&fields='+libraryFields,signal);
        files[index]={...file,...item};
      }catch(error){
        if(![403,404].includes(error.status))throw error;
        files[index]={...item,offline:true};
      }
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  return {files};
}

const publicKey=data=>data.publicKey||data.apiKey;
export async function reviewDriveSharing(id){
  const account=grant;
  const auth=()=>{
    if(account!==grant)throw Error('Drive account changed. Review again.');
    return authorization();
  };
  const key=publicKey(await driveSettings());
  const review=await reviewFile(id,auth,key);
  return {...review,enable:()=>enableFile(review,auth,key,readRange)};
}
export async function driveSource(id,fail,publicRef=null){
  if(!validDriveId(id))throw Error('Invalid Google Drive file.');
  const base='https://www.googleapis.com/drive/v3/files/'+id+'?supportsAllDrives=true';
  const account=grant;
  let headers,key;
  if(publicRef){
    if(publicRef.id!==id)throw Error('Invalid guest file.');
    key=publicKey(await driveSettings());
    headers=guestHeaders(publicRef,key);
  }
  async function metadata(){
    if(publicRef)return guestMetadata(publicRef,key);
    if(account!==grant)throw Error('Reconnect Google Drive.');
    const res=await fetch(base+'&fields=id,name,mimeType,size,version,capabilities(canDownload)',{
      headers:authorization(),cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(account!==grant)throw Error('Drive account changed. Choose the file again.');
    if(res.status===401)grant=null;
    if(!res.ok)throw Object.assign(Error(res.status===429?'Drive is busy. Retry later.':'Select the same file in Google Drive and check your access.'),{status:res.status});
    const info=await res.json();
    if(account!==grant)throw Error('Drive account changed. Choose the file again.');
    return info;
  }
  const info=await guestRead(metadata);
  if(info.id!==id)throw Error('Drive returned a different file.');
  if(!info.capabilities?.canDownload)throw Error('The Drive owner must allow downloads for this file.');
  let mime=String(info.mimeType||'').split(';')[0].toLowerCase();
  if(mime==='application/octet-stream'&&/\.mov$/i.test(info.name))mime='video/quicktime';
  if(!driveTypes.includes(mime))throw Error('Select a MOV, MP4, WebM or supported audio file.');
  info.mimeType=['video/mov','video/x-quicktime'].includes(mime)?'video/quicktime':mime;
  let mode='smart',disk='',stored=new Set();
  try{if(localStorage.getItem('tx.driveMode')==='stream')mode='stream';}catch{}
  try{
    disk=await cacheIdentity(id,info,!!publicRef);
    if(disk)stored=await diskContents(disk);
  }catch{disk='';}
  let validated=Date.now(),validation;
  const checkAccess=()=>{
    if(!publicRef&&account!==grant)throw Error('Reconnect Google Drive.');
    if(Date.now()-validated<300000)return;
    return validation??=guestRead(metadata).then(next=>{
      if(!next.capabilities?.canDownload||next.id!==id||next.version!==info.version||next.size!==info.size)
        throw Object.assign(Error('File or access changed. Reconnect in Media Pool.'),{status:403});
      validated=Date.now();
    }).finally(()=>{validation=null;});
  };
  const source={drive:true,guest:!!publicRef,mode,disk,previewKey:disk,stored,checkAccess,reads:[],retries:0,revision:info.version||'',size:Number(info.size),mime:info.mimeType,fail,read:async(a,b,signal)=>{
    if(!publicRef&&account!==grant)throw Error('Reconnect to Google Drive.');
    try{
      const read=()=>readRange(base+'&alt=media',a,b,headers||authorization(),signal,source);
      if(publicRef&&source.settleAt>performance.now()){
        // Give rapid cue clicks time to cancel superseded, uncached ranges.
        await new Promise(resolve=>setTimeout(resolve,source.settleAt-performance.now()));
        signal.throwIfAborted();
      }
      const bytes=await (publicRef?publicRange(source,signal,read):read());
      if(!publicRef&&account!==grant)throw Error('Google account changed.');
      return bytes;
    }
    catch(e){
      if(signal.aborted)throw signal.reason;
      if(e.manual)throw e;
      if(!publicRef&&e.status===401&&account===grant)grant=null;
      const retryable=e instanceof TypeError||e.name==='TimeoutError'||[500,502,503,504].includes(e.status);
      const reason=e.name==='TimeoutError'?'Drive read timed out.':
        e instanceof TypeError?'Drive read failed. Possible network or CORS error.':
        e.status?'Drive returned HTTP '+e.status+'.':'Drive media changed or returned an invalid byte range.';
      if(publicRef){
        const message=e.status===403?'Google declined direct playback (403).':
          e.status===429?'Drive is busy (429). Try again later.':reason;
        throw Object.assign(Error(message),{publicMedia:true,status:e.status,retryable});
      }
      if(e.status===403||e.status===429)throw Error('Check Drive access and quota. Retry later.');
      throw Object.assign(Error(reason),{status:e.status,retryable});
    }
  }};
  const url=await cached(source);
  return {url,id,name:info.name,mimeType:info.mimeType};
}

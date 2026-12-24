// Provider credentials and cached video remain in this tab. The player
// consumes normal seekable URLs. The worker only transports byte ranges.
const capacity=32*1024*1024;
const blockSize=source=>source.drive?(source.size>capacity?3:1)*1024*1024:512*1024;
const clipLimit=192*1024*1024;
let pinned=null;
export function driveCacheState(path){
  if(pinned?.path===path)return pinned.complete?'Ready':Math.floor(100*pinned.loaded/pinned.size)+'%';
  if(sourceSize(path)<=clipLimit)return 'Buffer full clip';
}
export async function bufferDriveClip(path){
  const source=sources.get(path);
  if(!source?.drive||source.size>clipLimit)throw Error('Use a Drive proxy up to 192 MiB.');
  if(pinned?.path===path){pinned=null;return;}
  const job=pinned={path,size:source.size,loaded:0,blocks:new Map()};
  let next=0;
  const fill=async()=>{
    while(pinned===job&&next<source.size){
      const start=next;
      next+=blockSize(source);
      const bytes=await getBlock(path,source,start);
      if(pinned!==job)return;
      job.blocks.set(start,bytes);
      job.loaded+=bytes.length;
    }
  };
  try{
    await Promise.all([fill(),fill(),fill()]);
    job.complete=true;
  }catch(error){
    if(pinned!==job)return;
    pinned=null;
    throw error;
  }
}
const sources=new Map(),blocks=new Map(),pending=new Map();
let used=0,worker,google,config,grant;
export const cloudIdentity=m=>(m?.iconik||m?.drive)?JSON.stringify([m.iconik?.assetId,m.iconik?.proxyId,m.drive?.id]):'';
export function bindFailures(path,handler){const source=sources.get(path);if(source)source.fail=handler;}
export const sourceSize=path=>sources.get(path)?.size;
export const isDriveSource=path=>!!sources.get(path)?.drive;
export function clearMediaCache(){
  pinned=null;blocks.clear();used=0;
}
export function forgetSource(path){
  if(pinned?.path===path)pinned=null;
  sources.delete(path);
  for(const [id,bytes] of blocks)if(id.startsWith(path+':')){used-=bytes.length;blocks.delete(id);}
}
async function getBlock(path,source,start){
  if(source.drive&&!driveReady())throw Error('Reconnect Google Drive in Media Pool.');
  if(pinned?.path===path&&pinned.blocks.has(start))return pinned.blocks.get(start);
  const id=path+':'+start;
  if(blocks.has(id)){
    const b=blocks.get(id);blocks.delete(id);blocks.set(id,b);return b;
  }
  if(pending.has(id))return pending.get(id);
  const end=Math.min(source.size,start+blockSize(source))-1;
  const work=source.read(start,end).then(bytes=>{
    if(bytes.length!==end-start+1)throw Error('Incomplete media range. Reconnect the source.');
    if(sources.get(path)===source){
      while(used+bytes.length>capacity){
        const first=blocks.keys().next().value;
        used-=blocks.get(first).length;blocks.delete(first);
      }
      blocks.set(id,bytes);used+=bytes.length;
    }
    return bytes;
  }).finally(()=>pending.delete(id));
  pending.set(id,work);return work;
}
// Overlap Drive round trips only once the player asks for a stream.
// Do not prefetch when reconnecting the pool, probing metadata or reading
// a small bounded range. Demand reads can always jump ahead on seek.
function readAhead(path,source,offset,end){
  if(!source.drive||pinned?.path===path)return;
  const size=blockSize(source);
  for(let i=1;i<=2&&source.ahead<2;i++){
    const next=offset+i*size,id=path+':'+next;
    if(next>end||next>=source.size||blocks.has(id)||pending.has(id))continue;
    source.ahead++;
    // A speculative error must not disconnect the currently playing asset.
    getBlock(path,source,next).catch(()=>{}).finally(()=>source.ahead--);
  }
}
async function answer(event){
  const {path,start,end}=event.data;
  const port=event.ports[0],source=sources.get(path);
  if(!source)return port.postMessage({error:'Unknown media session'});
  if(start===undefined)return port.postMessage({size:source.size,mime:source.mime});
  try{
    const size=blockSize(source),offset=Math.floor(start/size)*size;
    const current=getBlock(path,source,offset);
    readAhead(path,source,offset,end);
    const block=await current;
    const bytes=block.slice(start-offset,end-offset+1);
    port.postMessage({bytes},[bytes.buffer]);
  }catch(e){
    port.postMessage({error:'Media unavailable'});source.fail?.(e.message);
  }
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
  try{await getBlock(path,source,0);}catch(error){forgetSource(path);throw error;}
  return path;
}
async function readRange(url,start,end,headers={}){
  const response=await fetch(url,{headers:{...headers,Range:'bytes='+start+'-'+end},cache:'no-store',
    credentials:'same-origin',signal:AbortSignal.timeout(30000)});
  if(response.status!==206){
    await response.body?.cancel();
    throw Object.assign(Error('Playback requires byte ranges (HTTP '+response.status+').'),{status:response.status});
  }
  const range=response.headers.get('Content-Range');
  if(range&&!range.startsWith('bytes '+start+'-'+end+'/'))throw Error('Media changed. Reconnect in Media Pool.');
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
  if(pos!==bytes.length)throw Error('Incomplete media range.');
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
    return await cached({size:asset.size,revision:asset.revision,mime,fail,read:async(a,b)=>{
      try{return await readRange(url,a,b);}
      catch{return readRange(url+(url.includes('?')?'&':'?')+'fresh=1',a,b);}
    }});
  }catch{return url;}
}

// Give the demuxer bounded reads through the same cache as the player.
// A range error here must never disconnect an otherwise playable source.
export function audioRanges(path){
  const source=sources.get(path);
  if(!source)return null;
  return {revision:source.revision||'',size:source.size,getSize:()=>source.size,
    async read(start,end){
      const result=new Uint8Array(end-start),size=blockSize(source);
      for(let offset=start;offset<end;){
        if(sources.get(path)!==source)throw Error('Source disconnected.');
        const base=Math.floor(offset/size)*size;
        const block=await getBlock(path,source,base);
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
    for(const [path,source] of sources)if(source.drive)forgetSource(path);
  }
  config=settings;
  return google??=loadGoogle().catch(e=>{google=null;throw e;});
}
export const driveReady=()=>grant&&Date.now()<grant.until-10000;
const driveScope='https://www.googleapis.com/auth/drive.file';
export function disconnectDrive(){
  grant=null;
  for(const [path,source] of sources)if(source.drive)forgetSource(path);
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
export function pickDrive(){
  return new Promise((resolve,reject)=>{
    if(!driveReady())return reject(Error('Sign in to Google Drive again.'));
    const p=window.google.picker;
    const picker=new p.PickerBuilder().setAppId(config.appId).setDeveloperKey(config.apiKey)
      .setOAuthToken(grant.token).setOrigin(location.origin)
      .addView(new p.DocsView(p.ViewId.DOCS).setIncludeFolders(true).setMimeTypes(driveTypes.join(',')))
      .setCallback(data=>{
        if(data.action===p.Action.PICKED)resolve(data.docs[0].id);
        else if(data.action===p.Action.CANCEL)resolve(null);
      }).build();
    picker.setVisible(true);
  });
}
function authorization(){
  if(!driveReady())throw Error('Reconnect Google Drive in Media Pool.');
  return {Authorization:'Bearer '+grant.token};
}
export async function driveSource(id,fail){
  if(!/^[a-zA-Z0-9_-]{1,200}$/.test(id))throw Error('Invalid Google Drive file.');
  const base='https://www.googleapis.com/drive/v3/files/'+id+'?supportsAllDrives=true';
  const account=grant;
  const res=await fetch(base+'&fields=id,name,mimeType,size,version,capabilities(canDownload)',{
    headers:authorization(),cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(account!==grant)throw Error('Drive account changed. Choose the file again.');
  if(res.status===401)grant=null;
  if(!res.ok)throw Error(res.status===429?'Drive is busy. Retry later.':'Select the same file in Google Drive and check your access.');
  const info=await res.json();
  if(account!==grant)throw Error('Drive account changed. Choose the file again.');
  if(!info.capabilities?.canDownload)throw Error('The Drive owner must allow downloads for this file.');
  let mime=String(info.mimeType||'').split(';')[0].toLowerCase();
  if(mime==='application/octet-stream'&&/\.mov$/i.test(info.name))mime='video/quicktime';
  if(!driveTypes.includes(mime))throw Error('Select a MOV, MP4, WebM or supported audio file.');
  info.mimeType=['video/mov','video/x-quicktime'].includes(mime)?'video/quicktime':mime;
  const url=await cached({drive:true,revision:info.version||"",ahead:0,size:Number(info.size),mime:info.mimeType,fail,read:async(a,b)=>{
    if(account!==grant)throw Error('Reconnect to Google Drive.');
    try{
      const bytes=await readRange(base+'&alt=media',a,b,authorization());
      if(account!==grant)throw Error('Google account changed.');
      return bytes;
    }
    catch(e){
      if(e.status===401&&account===grant)grant=null;
      if(e.status===403||e.status===429)throw Error('Check Drive access and quota. Retry later.');
      throw Error('Drive playback interrupted. Reconnect in Media Pool.');
    }
  }});
  return {url,id,name:info.name,mimeType:info.mimeType};
}

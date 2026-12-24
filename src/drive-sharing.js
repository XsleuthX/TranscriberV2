// Only the explicit link-sharing marker and Google's optional link resource
// key may travel with a shared project. Keep credentials and URLs out.
export const validFileId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,200}$/.test(id);
export function sharedDriveReference(drive){
  if(!validFileId(drive?.id))throw Error('Invalid Drive identity.');
  const ref={id:drive.id};
  if(drive.guest===true){
    ref.guest=true;
    if(drive.resourceKey){
      if(!validFileId(drive.resourceKey))throw Error('Invalid Drive resource key.');
      ref.resourceKey=drive.resourceKey;
    }
  }
  return ref;
}

export function guestHeaders(drive,key){
  const ref=sharedDriveReference(drive);
  if(!ref.guest||!key)throw Error('Guest playback requires a browser key for the Drive API.');
  const headers={'X-Goog-Api-Key':key};
  if(ref.resourceKey)headers['X-Goog-Drive-Resource-Keys']=ref.id+'/'+ref.resourceKey;
  return headers;
}

// Bound retries to transient transport failures. A visible access denial
// is final. Three 12-second attempts fit the worker's 45-second deadline.
export async function guestRead(read,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  for(let attempt=0; ; attempt++){
    try{return await read();}
    catch(error){
      const transient=error instanceof TypeError||error.name==='TimeoutError'||[500,502,503,504].includes(error.status);
      if(!transient||attempt>=2)throw error;
      await wait(600*2**attempt);
    }
  }
}

export function driveViewURL(drive,embed=false,seconds=0){
  const ref=sharedDriveReference(drive);
  if(!ref.guest)throw Error('A public Drive link is required.');
  const url=new URL('https://drive.google.com/file/d/'+ref.id+(embed?'/preview':'/view'));
  if(ref.resourceKey)url.searchParams.set('resourcekey',ref.resourceKey);
  // Drive accepts a whole-second start hint. Never skip the start of a word.
  if(Number.isFinite(seconds)&&seconds>=1)url.searchParams.set('t',Math.floor(seconds)+'s');
  return url.href;
}

const base=id=>'https://www.googleapis.com/drive/v3/files/'+id;
export async function guestMetadata(drive,key){
  const headers=guestHeaders(drive,key);
  const response=await fetch(base(drive.id)+'?supportsAllDrives=true&fields=id,name,mimeType,size,version,capabilities(canDownload)',{
    headers,credentials:'omit',referrerPolicy:'strict-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok){
    const info=await response.json().catch(()=>({}));
    const reason=info.error?.details?.find(d=>d.reason)?.reason||'';
    const invalid=/API_KEY|SERVICE_DISABLED|CONSUMER_INVALID/.test(reason)||response.status===400||response.status===401;
    throw Object.assign(Error(invalid?'The browser key must allow the Drive API and this site. Ask the workspace host.':
      'Guest access unavailable. Reconnect with your own Google account or ask the owner to check link sharing.'),{status:response.status,invalid});
  }
  const data=await response.json();
  if(data.id!==drive.id)throw Error('Drive returned a different file.');
  return data;
}

// Re-read actual Drive metadata before any write. Never use a project label
// or an editor-supplied link as the identity presented for confirmation.
export async function reviewFile(id,auth,key){
  if(!validFileId(id))throw Error('Invalid Drive file.');
  const res=await fetch(base(id)+'?supportsAllDrives=true&fields=id,name,size,mimeType,ownedByMe,trashed,version,resourceKey,permissions(type,role,allowFileDiscovery),capabilities(canShare,canDownload)',{
    headers:auth(),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('Sign in to the file owner’s account and choose the same file in Media Pool.');
  const info=await res.json();
  if(info.id!==id||info.trashed||!Number(info.size)||!(/^(video|audio)\//.test(info.mimeType)||info.mimeType==='application/octet-stream'&&/\.mov$/i.test(info.name)))
    throw Error('Choose an available video or audio file.');
  const ref=sharedDriveReference({id,guest:true,resourceKey:info.resourceKey});
  let already=false;
  try{
    const publicInfo=await guestMetadata(ref,key);
    if(!publicInfo.capabilities?.canDownload)throw Error('Drive blocks downloads. Keep individual access or use a proxy.');
    already=true;
  }catch(e){
    // Drive normally hides private files from an anonymous files.get.
    if(e.status!==404||e.invalid)throw e;
  }
  if(!already){
    if(info.permissions?.some(p=>p.type==='anyone'))throw Error('A public permission already exists. Check Drive download restrictions or try again later.');
    if(!info.ownedByMe||!info.capabilities?.canShare||!info.capabilities.canDownload)
      throw Error('Only the Drive file owner can enable link sharing here. Check workspace policies and download access.');
  }
  return {ref,already,name:info.name,size:info.size,version:info.version};
}

export async function enableFile(review,auth,key,verifyRange){
  const id=review.ref.id;
  const current=await reviewFile(id,auth,key);
  if(current.name!==review.name||current.version!==review.version||current.size!==review.size||current.already!==review.already)
    throw Error('The file or its permissions changed. Review it again.');
  if(!current.already){
    let res;
    try{
      res=await fetch(base(id)+'/permissions?supportsAllDrives=true&fields=id',{
        method:'POST',headers:{...auth(),'Content-Type':'application/json'},credentials:'omit',
        cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000),
        body:JSON.stringify({type:'anyone',role:'reader',allowFileDiscovery:false})});
    }catch{throw Error('Could not confirm the permission change. Check sharing in Google Drive before retrying.');}
    if(!res.ok)throw Error(res.status>=500?'Sharing status unknown. Check Google Drive before retrying.':'Google declined link sharing. Check the file owner and workspace policy.');
  }
  for(let attempt=0;attempt<3;attempt++){
    let checked;
    try{
      checked=current.already?current:await reviewFile(id,auth,key);
    }catch(error){
      if(error.invalid||error.status===403||error.status===401)break;
    }
    if(checked?.already){
      try{
        await verifyRange(base(id)+'?supportsAllDrives=true&alt=media',0,0,guestHeaders(checked.ref,key));
      }catch{
        // The owner has explicitly approved this link and Drive confirms
        // public metadata. Offer Google's player without claiming a stream.
        return {ref:checked.ref,verified:false};
      }
      return {ref:checked.ref,verified:true};
    }
    if(attempt<2)await new Promise(resolve=>setTimeout(resolve,800*(attempt+1)));
  }
  throw Error('Could not verify public access. Check sharing and downloads in Drive. Set General access to Restricted there to revoke link access.');
}

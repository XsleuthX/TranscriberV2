import React,{useEffect,useRef,useState} from 'react';
import {iconikRequest} from './IconikImport.jsx';
import {driveViewURL} from './drive-sharing.js';
import DriveLibrary from './DriveLibrary.jsx';
import DriveSetup from './DriveSetup.jsx';
import {driveCacheState,bufferDriveClip,drivePolicy,setDriveMode,driveActivity,driveFeedback,driveReads,driveError} from './cloud-media.js';
import {disconnectDrive,driveSettings,bindFailures,cloudIdentity,driveReady,driveSource,forgetSource,iconikSource,prepareDrive,signInDrive,sourceSize} from './cloud-media.js';

// Navigation is one-way. Google owns playback inside the cross-origin frame.
// Batch rapid clicks and remount even when the same word is selected again.
export function DriveGuestViewer({drive,time,request,position,reason,retry,openDrive,name,stageRef,width,height}){
  const [target,setTarget]=useState({time,request});
  useEffect(()=>{
    const timer=setTimeout(()=>setTarget({time,request}),280);
    return ()=>clearTimeout(timer);
  },[time,request]);
  return <>
    <div className="vhead"><strong>Drive preview</strong> · {name}</div>
    <div className="vstage" aria-label="Source player" ref={stageRef} style={{width,height,alignSelf:'center'}}>
      <iframe className="drive-inline" key={target.request} title="Google Drive video"
        src={driveViewURL(drive,true,target.time)} referrerPolicy="no-referrer" allowFullScreen/>
    </div>
    <div className="vbar drive-cue">
      <div role="status"><strong>Target {position}</strong> · Press Play in Drive after a jump.</div>
      <div>Click a word or subtitle to jump. Highlighting stays on your selection.</div>
      <div className="drive-cue-actions">
        <button type="button" className="btn sm" title={reason||'Return to synchronized playback'} onClick={retry}>Retry direct playback</button>
        <button type="button" className="btn sm" onClick={openDrive}>Connect Google Drive</button>
        <a href={driveViewURL(drive,false,time)} rel="noreferrer" target="_blank">Open in Drive ↗</a>
      </div>
    </div>
  </>;
}

export function DrivePlayback({videoRef,url,failure,retry,position,asset,openDrive,onPreview}){
  const [open,setOpen]=useState(false);
  const [stats,setStats]=useState({});
  const [issue,setIssue]=useState('');
  const cache=driveCacheState(url);
  const policy=drivePolicy(url);
  const reads=driveReads(url);
  const [,redraw]=useState(0);
  useEffect(()=>{
    const el=videoRef.current;
    if(!el)return;
    let seekSince=null,lastSeek=0,dropped=0;
    const activity=event=>{
      driveActivity(url,el,event?.type);
      if(event?.type==='seeking')seekSince??=performance.now();
      if(seekSince!==null&&['seeked','error','emptied'].includes(event?.type)){
        lastSeek=performance.now()-seekSince;
        seekSince=null;
      }
    };
    const changes=['play','playing','waiting','pause','seeking','seeked','loadedmetadata','ended','emptied','error'];
    activity();
    changes.forEach(event=>el.addEventListener(event,activity));
    let stalls=0,waitingSince=null,waitMs=0;
    const resume=()=>{if(waitingSince!==null){waitMs+=performance.now()-waitingSince;waitingSince=null;}};
    const wait=()=>{if(!el.seeking&&!el.paused&&el.currentTime>0&&waitingSince===null){stalls++;waitingSince=performance.now();}};
    const events=['playing','pause','seeking','ended'];
    el.addEventListener('waiting',wait);
    events.forEach(event=>el.addEventListener(event,resume));
    const sample=()=>{
      const v=videoRef.current;
      if(!v||!Number.isFinite(v.duration)||v.duration<=0)return;
      let ahead=0,played=0;
      for(let i=0;i<v.buffered.length;i++){
        if(v.buffered.start(i)<=v.currentTime&&v.currentTime<=v.buffered.end(i))ahead=v.buffered.end(i)-v.currentTime;
      }
      for(let i=0;i<v.played.length;i++)played+=v.played.end(i)-v.played.start(i);
      const q=v.getVideoPlaybackQuality?.(),bytes=v.webkitAudioDecodedByteCount;
      const audio=typeof bytes!=='number'?'Unknown':bytes>0?'Decoded':played>=2?'No audio decoded':'Checking…';
      const seekMs=seekSince===null?lastSeek:performance.now()-seekSince;
      const waiting=(!v.paused&&!v.ended&&v.readyState<3)||(v.seeking&&seekMs>750);
      driveFeedback(url,ahead,(q?.droppedVideoFrames||0)-dropped,waiting);
      dropped=q?.droppedVideoFrames||0;
      setStats({ahead:ahead.toFixed(1),rate:(8*sourceSize(url)/v.duration/1e6).toFixed(1),
        frames:q?q.droppedVideoFrames+' / '+q.totalVideoFrames:'Unknown',
        stalls,seconds:((waitMs+(waitingSince===null?0:performance.now()-waitingSince))/1000).toFixed(1),
        audio,muted:v.muted||!v.volume,waiting,seekSeconds:(seekMs/1000).toFixed(1),seeking:v.seeking});
    };
    sample();
    const timer=setInterval(sample,750);
    return ()=>{changes.forEach(event=>el.removeEventListener(event,activity));driveActivity(url,null);clearInterval(timer);el.removeEventListener('waiting',wait);events.forEach(event=>el.removeEventListener(event,resume));};
  },[url,videoRef]);
  const silent=stats.audio==='No audio decoded';
  return <div className="drive-playback">
    {failure&&<div role="alert">
      <div>{failure.message}</div>
      <button type="button" onClick={retry}>Retry at {position}</button>
      {policy.guest&&asset?.drive?.guest&&<>
        <button type="button" onClick={openDrive}>Connect Google Drive</button>
        <GuestActions asset={asset} canPreview/>
      </>}
    </div>}
    <button type="button" aria-label="Drive playback details" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?'Close ×':stats.waiting?'Buffering…':silent?stats.audio:'Drive ⓘ'}
    </button>
    {open&&<div role="status">
      {!stats.audio?'Reading media…':<>
        <div>{policy.guest?'Public Drive':'Signed-in Drive'} · {policy.retries} retries</div>
        <div title="Video requests from this tab for this file, including retries. Cached reads are excluded.">Media requests · {reads.burst} in 10s · {reads.minute} in 60s</div>
        {onPreview&&<button type="button" onClick={onPreview}>Use Drive preview</button>}
        <div>File average · {stats.rate} Mbps</div>
        <div>Buffered · {stats.ahead} s ahead</div>
        <div>Stalls · {stats.stalls} ({stats.seconds} s)</div>
        <div>{stats.seeking?'Seeking':'Last seek'} · {stats.seekSeconds} s</div>
        <div>Dropped frames · {stats.frames}</div>
        <div>Audio · {stats.audio}{stats.muted?' (muted)':''}</div>
        <label className="cache-choice">Playback
          <select aria-label="Drive playback mode" value={policy.mode} onChange={e=>{
            setDriveMode(url,e.target.value);setIssue('');redraw(n=>n+1);
          }}>
            <option value="smart">Smart cache</option><option value="stream">Stream</option>
          </select>
        </label>
        <div>{policy.mode==='stream'?'Memory only':policy.held?'Cache paused for playback':policy.disk?'Saved on this browser':'Memory only · browser storage unavailable'}</div>
        {cache&&<button type="button" style={{marginTop:5,background:'#2458ad'}} onClick={async()=>{
          setIssue('');
          try{await bufferDriveClip(url);}catch(e){setIssue(e.message);}
        }}>{cache==='Ready'?'Fully buffered · Release':cache.endsWith('%')?'Buffering '+cache+' · Cancel':cache+' ('+Math.ceil(sourceSize(url)/1048576)+' MiB)'}</button>}
        {!cache&&<div>Use a smaller file for full caching.</div>}
        {issue&&<div>{issue}</div>}
        {silent?'Check for an audio track or try an MP4 with AAC audio.':stats.waiting?'Try a smaller playback proxy.':null}
      </>}
    </div>}
  </div>;
}

export function useCloudMedia({media,history,patchAsset,ready,notify}){
  const entries=useRef(new Map());
  const [status,setStatus]=useState({});
  const show=(key,value)=>setStatus(old=>({...old,[key]:value}));
  const canDrive=m=>m?.drive&&(driveReady()||m.drive.guest);
  async function connect(key,{remote,prepared,driveFirst=false,renew=false}={}){
    const asset=history.current.media[key],identity=cloudIdentity(asset);
    if(!identity||asset.sharedFile){if(prepared)forgetSource(prepared.url);return;}
    const previous=entries.current.get(key);
    const entry={identity,renew};
    entries.current.set(key,entry);
    const current=()=>entries.current.get(key)===entry&&cloudIdentity(history.current.media[key])===identity;
    const fail=message=>{
      if(!current())return;
      if(entry.kind==='iconik'&&canDrive(asset))return void connect(key,{driveFirst:true});
      forgetSource(entry.url);entry.url=null;
      patchAsset(key,{url:null,offline:true});
      show(key,{label:'Reconnect',error:message,preview:!!entry.guest,identity});
    };
    show(key,{label:'Connecting…'});
    let url;
    try{
      if(asset.iconik&&!driveFirst){
        try{
          const info=remote||await iconikRequest('resolve',{link:asset.iconik.assetId,proxyId:asset.iconik.proxyId});
          if(!current())return;
          entry.kind='iconik';
          entry.audioProxy=info.audioProxy;entry.revision=info.revision;
          url=await iconikSource(renew?{...info,url:info.url+'?retry='+Date.now()}:info,fail);
        }catch(e){
          if(!canDrive(asset))throw e;
        }
      }
      if(!url&&asset.drive){
        entry.kind='drive';
        if(prepared)url=prepared.url;
        // Keep an authorized owner on their own stream. Only a browser
        // without a usable grant takes the public path.
        else if(asset.drive.guest){
          if(driveReady()){
            try{url=(await driveSource(asset.drive.id,fail)).url;}
            catch{if(!current())return;}
          }
          if(!url){
            try{
              url=(await driveSource(asset.drive.id,fail,asset.drive)).url;
              entry.guest=true;
            }catch(error){
              entry.guest=!!error.publicMedia;
              throw error;
            }
          }
        }
        if(!url)url=(await driveSource(asset.drive.id,fail)).url;
      }
      if(!current()){forgetSource(url);return;}
      if(!url)throw Error('Reconnect this source in Media Pool.');
      bindFailures(url,fail);
      entry.url=url;
      patchAsset(key,{url,offline:false});
      show(key,{label:(entry.guest?'Drive · guest':entry.kind==='drive'?'Drive':'Iconik')+(url.startsWith('/__tx_media/')?' · cached ranges':' · direct'),kind:entry.kind});
    }catch(e){
      fail(e.message);
    }finally{
      if(prepared?.url&&prepared.url!==url)forgetSource(prepared.url);
      if(previous?.url&&previous.url!==url)forgetSource(previous.url);
    }
  }
  function failed(key,url,code){
    const entry=entries.current.get(key);
    if(!entry||entry.url!==url)return;
    // A decoder failure doesn't invalidate the Drive grant or the demuxer's byte source.
    const issue=driveError(url);
    if(entry.kind==='drive'&&!issue&&(code===3||code===4)){
      show(key,{kind:'drive',audioOnly:true,label:'Drive · audio only'});
      return;
    }
    if(entry.kind==='iconik'&&!entry.renew)return void connect(key,{renew:true});
    if(entry.kind==='iconik'&&canDrive(history.current.media[key]))return void connect(key,{driveFirst:true});
    forgetSource(url);entry.url=null;
    patchAsset(key,{url:null,offline:true});
    show(key,{label:'Reconnect',identity:entry.identity,preview:!!issue?.publicMedia&&!!entry.guest,error:issue?.message||'Playback failed. Reconnect or select a compatible MP4.'});
    notify('Playback failed. Open Media Pool to reconnect.');
  }
  useEffect(()=>{
    if(!ready)return;
    for(const [key,entry] of entries.current){
      const asset=media[key];
      if(entry.identity!==cloudIdentity(asset)||asset?.sharedFile){
        forgetSource(entry.url);entries.current.delete(key);
      }
    }
    for(const [key,m] of Object.entries(media)){
      const entry=entries.current.get(key);
      if(!cloudIdentity(m)||m.sharedFile||m.url?.startsWith('blob:'))continue;
      if(entry){
        if(entry.url&&m.url!==entry.url)patchAsset(key,{url:entry.url,offline:false});
        continue;
      }
      if(m.iconik||canDrive(m))void connect(key);
      else if(m.url||!m.offline)patchAsset(key,{url:null,offline:true});
    }
  },[media,ready]);
  const resumeDrive=async(onlyMissing=false)=>{
    for(const [key,m] of Object.entries(history.current.media)){
      if(m.drive&&!m.sharedFile&&(!onlyMissing||!m.url)&&(!m.iconik||!m.url||entries.current.get(key)?.kind==='drive'))
        await connect(key,{driveFirst:true});
    }
  };
  async function resumeIconik(onlyMissing=false){
    for(const [key,m] of Object.entries(history.current.media)){
      if(m.iconik&&!m.sharedFile&&(!onlyMissing||!m.url))await connect(key);
    }
  }
  function detachDrive(){
    disconnectDrive();
    for(const [key,entry] of entries.current){
      if(entry.kind!=='drive'||entry.guest)continue;
      entries.current.delete(key);
      const asset=history.current.media[key];
      if(!asset||asset.sharedFile||cloudIdentity(asset)!==entry.identity)continue;
      patchAsset(key,{url:null,offline:true});
      show(key,{label:'Reconnect'});
    }
  }
  function audioInfo(key,url){
    const entry=entries.current.get(key);
    if(url&&entry?.url===url&&entry.kind==='iconik')return {audioProxy:entry.audioProxy,revision:entry.revision};
  }
  return {connect,status,failed,resumeDrive,resumeIconik,detachDrive,audioInfo};
}

// Local guidance only. Invitations contain provider IDs, never the owner's
// credentials, signed URLs or cached playback handles.
function projectSources(media){
  return Object.entries(media).filter(([,m])=>cloudIdentity(m)&&!m.sharedFile);
}

function GuestActions({asset,canPreview,retry}){
  const [viewing,setViewing]=useState(false);
  const dialog=useRef(null);
  useEffect(()=>{
    if(viewing)dialog.current?.showModal();
  },[viewing]);
  return <>
    {retry&&<button className="btn sm" title={asset.name} onClick={retry}>Retry guest playback</button>}
    {canPreview&&<>
      <button className="btn sm" title={asset.name} onClick={()=>setViewing(true)}>Drive preview</button>
      {viewing&&<dialog className="guest-preview" aria-label="Google Drive preview" ref={dialog}
        onKeyDown={e=>e.stopPropagation()} onClose={()=>setViewing(false)}>
        <header><strong>{asset.name}</strong><button className="btn sm" onClick={()=>dialog.current.close()}>Close preview</button></header>
        <iframe title="Google Drive video" src={driveViewURL(asset.drive,true)}
          referrerPolicy="no-referrer" allowFullScreen/>
        <footer>Google controls this preview. It won’t follow transcript edits or timeline seeks.
          <a target="_blank" rel="noreferrer" href={driveViewURL(asset.drive)}>Open in Drive ↗</a>
        </footer>
      </dialog>}
    </>}
  </>;
}

export function SharedPlayback({media,cloud,activeAsset,open,previewing}){
  const missing=projectSources(media).filter(([key,m])=>!(previewing&&key===activeAsset)&&!m.url&&cloud.status[key]?.label!=='Connecting…');
  if(!missing.length)return null;
  const guest=missing.find(([key,m])=>key===activeAsset&&m.drive?.guest)||missing.find(([,m])=>m.drive?.guest);
  const status=guest&&cloud.status[guest[0]];
  return <div className="shared-playback">
    <strong>{missing.length} offline {missing.length===1?'source':'sources'}</strong>
    <span>{guest?(status?.error||'Public Drive video unavailable.'): 'Connect your own account to play shared media.'}</span>
    {guest&&<GuestActions key={guest[0]+cloudIdentity(guest[1])} asset={guest[1]} canPreview={status?.preview}
      retry={()=>cloud.connect(guest[0],{driveFirst:true})}/>}
    {['iconik','drive'].map(provider=>{
      const list=missing.filter(([,m])=>m[provider]);
      if(!list.length)return null;
      const [key,m]=list.find(([id])=>id===activeAsset)||list[0];
      return <button key={provider} className="btn sm" title={m.name}
        onClick={()=>open(provider,key)}>Connect {provider==='drive'?'Google Drive':'Iconik'}</button>;
    })}
  </div>;
}

export function ProjectAccess({media,cloud,source}){
  const entries=projectSources(media).filter(([,m])=>m[source]);
  if(!entries.length)return null;
  const pending=entries.filter(([,m])=>!m.url);
  return <div className="project-access" role="status">
    {!pending.length?'All linked sources are playable. Choose Done to return to the project.':<>
      <strong>{source==='drive'&&pending.some(([,m])=>m.drive.guest)?'Retry the public link or sign in for individual access.':source==='drive'?'Sign in, then choose any files still offline in Google Drive.':'Sign in to reconnect these Iconik assets.'}</strong>
      <div>If access is denied, ask the owner to share {source==='drive'?'the file with downloads enabled':'the asset and its proxy'} with your account.</div>
      {pending.map(([key,m])=><div key={key}><b>{m.name}</b> · {cloud.status[key]?.error||cloud.status[key]?.label||'Offline'}</div>)}
      <button className="btn sm" disabled={pending.some(([key])=>cloud.status[key]?.label==='Connecting…')}
        onClick={()=>source==='drive'?cloud.resumeDrive(true):cloud.resumeIconik(true)}>Retry linked media</button>
    </>}
  </div>;
}

export function DriveImport({onSelect,onResume,onDisconnect,media,selected,readOnly,shared}){
  const [state,setState]=useState('loading'),[message,setMessage]=useState('');
  const [attempt,retry]=useState(0);
  const [settings,setSettings]=useState(null);
  const reload=()=>retry(n=>n+1);
  useEffect(()=>{
    let active=true;
    setState('loading');setMessage('');setSettings(null);
    async function load(){
      const data=await driveSettings();
      if(!active)return;
      setSettings(data);
      if(!data.clientId||!data.apiKey||!/^\d+$/.test(data.appId)){
        if(data.canConfigure){setState('setup');return;}
        throw Error('Google Drive is not configured for this workspace. Ask the host to set the web client ID, project number and restricted Picker key.');
      }
      await prepareDrive(data);
      if(active)setState(driveReady()?'ready':'login');
    }
    load().catch(e=>{if(active){setMessage(e.message);setState('error');}});
    return ()=>{active=false;};
  },[attempt]);
  if(state==='setup')return <DriveSetup initial={settings} onSaved={reload}
    onCancel={settings?.apiKey&&settings?.clientId&&settings?.appId?reload:null}/>;
  const run=async fn=>{
    setState('busy');setMessage('');
    try{await fn();}catch(e){setMessage(e.message);}
    finally{setState(driveReady()?'ready':'login');}
  };
  async function connect(){
    await signInDrive();
    await onResume();
  }
  if(state==='ready')return <DriveLibrary {...{media,selected,readOnly,shared,onSelect}}
    onDisconnect={()=>{onDisconnect();setState('login');setMessage('Drive disconnected in this tab. Project references are kept.');}}
    onExpired={()=>{onDisconnect();setState('login');setMessage('Sign in to Google Drive again.');}}
    onSwitch={()=>run(connect)}/>;
  return <div className="cloud-form">
    <p>Choose your Google account, then pick a file. Google may display {location.hostname} on the consent screen. Transcriber reads the files you choose. Sharing a Drive file publicly requires separate confirmation.</p>
    {state==='loading'&&<span>Preparing Google Drive…</span>}
    {state==='error'&&<>
      <div role="alert" className="drive-issue">{message}</div>
      <button type="button" className="btn pri" onClick={reload}>Retry connection</button>
    </>}
    {state==='login'&&<button className="btn pri" onClick={()=>run(connect)}>Sign in to Google Drive</button>}
    {state==='busy'&&<span>Connecting…</span>}
    {state!=='error'&&message&&<span role="status">{message}</span>}
    {settings?.canConfigure&&['login','error'].includes(state)&&
      <button type="button" className="drive-edit" onClick={()=>setState('setup')}>Edit Drive settings</button>}
  </div>;
}

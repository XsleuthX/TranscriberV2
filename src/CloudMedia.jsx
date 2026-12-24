import React,{useEffect,useRef,useState} from 'react';
import {iconikRequest} from './IconikImport.jsx';
import DriveSetup from './DriveSetup.jsx';
import {driveCacheState,bufferDriveClip} from './cloud-media.js';
import {disconnectDrive,driveSettings,bindFailures,cloudIdentity,driveReady,driveSource,forgetSource,iconikSource,prepareDrive,pickDrive,signInDrive,sourceSize} from './cloud-media.js';

export function DrivePlayback({videoRef,url}){
  const [open,setOpen]=useState(false);
  const [stats,setStats]=useState({});
  const [issue,setIssue]=useState('');
  const cache=driveCacheState(url);
  useEffect(()=>{
    const el=videoRef.current;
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
      const waiting=!v.paused&&!v.seeking&&!v.ended&&v.readyState<3;
      setStats({ahead:ahead.toFixed(1),rate:(8*sourceSize(url)/v.duration/1e6).toFixed(1),
        frames:q?q.droppedVideoFrames+' / '+q.totalVideoFrames:'Unknown',
        stalls,seconds:((waitMs+(waitingSince===null?0:performance.now()-waitingSince))/1000).toFixed(1),
        audio,muted:v.muted||!v.volume,waiting});
    };
    sample();
    const timer=setInterval(sample,750);
    return ()=>{clearInterval(timer);el.removeEventListener('waiting',wait);events.forEach(event=>el.removeEventListener(event,resume));};
  },[url,videoRef]);
  const silent=stats.audio==='No audio decoded';
  return <div className="drive-playback">
    <button type="button" aria-label="Drive playback details" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?'Close ×':stats.waiting?'Buffering…':silent?stats.audio:'Drive ⓘ'}
    </button>
    {open&&<div role="status">
      {!stats.audio?'Reading media…':<>
        <div>File average · {stats.rate} Mbps</div>
        <div>Buffered · {stats.ahead} s ahead</div>
        <div>Stalls · {stats.stalls} ({stats.seconds} s)</div>
        <div>Dropped frames · {stats.frames}</div>
        <div>Audio · {stats.audio}{stats.muted?' (muted)':''}</div>
        {cache&&<button type="button" style={{marginTop:5,background:'#2458ad'}} onClick={async()=>{
          setIssue('');
          try{await bufferDriveClip(url);}catch(e){setIssue(e.message);}
        }}>{cache==='Ready'?'Fully buffered · Release':cache.endsWith('%')?'Buffering '+cache+' · Cancel':cache+' ('+Math.ceil(sourceSize(url)/1048576)+' MiB)'}</button>}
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
  async function connect(key,{remote,prepared,driveFirst=false,renew=false}={}){
    const asset=history.current.media[key],identity=cloudIdentity(asset);
    if(!identity||asset.sharedFile){if(prepared)forgetSource(prepared.url);return;}
    const previous=entries.current.get(key);
    const entry={identity,renew};
    entries.current.set(key,entry);
    const current=()=>entries.current.get(key)===entry&&cloudIdentity(history.current.media[key])===identity;
    const fail=message=>{
      if(!current())return;
      if(entry.kind==='iconik'&&asset.drive&&driveReady())return void connect(key,{driveFirst:true});
      forgetSource(entry.url);entry.url=null;
      patchAsset(key,{url:null,offline:true});
      show(key,{label:'Reconnect',error:message});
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
          if(!asset.drive||!driveReady())throw e;
        }
      }
      if(!url&&asset.drive){
        entry.kind='drive';
        url=(prepared||await driveSource(asset.drive.id,fail)).url;
      }
      if(!current()){forgetSource(url);return;}
      if(!url)throw Error('Reconnect this source in Media Pool.');
      bindFailures(url,fail);
      entry.url=url;
      patchAsset(key,{url,offline:false});
      show(key,{label:(entry.kind==='drive'?'Drive':'Iconik')+(url.startsWith('/__tx_media/')?' · cached ranges':' · direct'),kind:entry.kind});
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
    if(entry.kind==='drive'&&(code===3||code===4)){
      show(key,{kind:'drive',audioOnly:true,label:'Drive · audio only'});
      return;
    }
    if(entry.kind==='iconik'&&!entry.renew)return void connect(key,{renew:true});
    if(entry.kind==='iconik'&&history.current.media[key]?.drive&&driveReady())return void connect(key,{driveFirst:true});
    forgetSource(url);entry.url=null;
    patchAsset(key,{url:null,offline:true});
    show(key,{label:'Reconnect',error:'Playback failed. Reconnect or select a compatible MP4.'});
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
      if(m.iconik||driveReady())void connect(key);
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
      if(entry.kind!=='drive')continue;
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

export function SharedPlayback({media,cloud,activeAsset,open}){
  const missing=projectSources(media).filter(([key,m])=>!m.url&&cloud.status[key]?.label!=='Connecting…');
  if(!missing.length)return null;
  return <div className="shared-playback">
    <strong>{missing.length} offline {missing.length===1?'source':'sources'}</strong>
    <span>Connect your own account to play shared media.</span>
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
      <strong>{source==='drive'?'Sign in, then choose any files still offline in Google Drive.':'Sign in to reconnect these Iconik assets.'}</strong>
      <div>If access is denied, ask the owner to share {source==='drive'?'the file with downloads enabled':'the asset and its proxy'} with your account.</div>
      {pending.map(([key,m])=><div key={key}><b>{m.name}</b> · {cloud.status[key]?.error||cloud.status[key]?.label||'Offline'}</div>)}
      <button className="btn sm" disabled={pending.some(([key])=>cloud.status[key]?.label==='Connecting…')}
        onClick={()=>source==='drive'?cloud.resumeDrive(true):cloud.resumeIconik(true)}>Retry linked media</button>
    </>}
  </div>;
}

export function DriveImport({onSelect,onResume,onDisconnect,media,selected,readOnly}){
  const [state,setState]=useState('loading'),[message,setMessage]=useState('');
  const [backup,setBackup]=useState(selected||'');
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
    setMessage('Drive connected. Choose a file or reopen a shared file to grant access.');
  }
  return <div className="cloud-form">
    <p>Choose your Google account, then pick a file. Google may display {location.hostname} on the consent screen. Transcriber reads the files you select and leaves the originals unchanged.</p>
    {state==='loading'&&<span>Preparing Google Drive…</span>}
    {state==='error'&&<>
      <div role="alert" className="drive-issue">{message}</div>
      <button type="button" className="btn pri" onClick={reload}>Retry connection</button>
    </>}
    {state==='login'&&<button className="btn pri" onClick={()=>run(connect)}>Sign in to Google Drive</button>}
    {state==='ready'&&<>
      {!readOnly&&<label>Use this file as
        <select value={backup} onChange={e=>setBackup(e.target.value)}>
          <option value="">Separate media asset</option>
          {Object.entries(media).filter(([,m])=>m.iconik&&!m.sharedFile).map(([id,m])=>
            <option value={id} key={id}>Backup for {m.name}</option>)}
        </select>
      </label>}
      {backup&&<p>Use the same edit with matching duration and start frame. Iconik stays primary.</p>}
      <button className="btn pri" onClick={()=>run(async()=>{
        const id=await pickDrive();if(!id)return;
        if(readOnly&&!Object.values(media).some(m=>!m.sharedFile&&m.drive?.id===id))
          throw Error('Choose a Drive file already linked to this project.');
        await onSelect(id,readOnly?'':backup);setMessage('Source connected.');
      })}>Choose from Google Drive</button>
      <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
        <button className="btn sm" onClick={()=>run(connect)}>Switch Google account</button>
        <button className="btn sm" onClick={()=>{
          onDisconnect();setState('login');setMessage('Drive disconnected in this tab. Project references are kept.');
        }}>Disconnect Drive</button>
      </div>
    </>}
    {state==='busy'&&<span>Connecting…</span>}
    {state!=='error'&&message&&<span role="status">{message}</span>}
    {settings?.canConfigure&&['login','error'].includes(state)&&
      <button type="button" className="drive-edit" onClick={()=>setState('setup')}>Edit Drive settings</button>}
  </div>;
}

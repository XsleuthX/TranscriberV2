import React,{useRef,useState} from 'react';
import {AudioLines,CheckCircle2,ChevronDown,FolderOpen,FileAudio} from 'lucide-react';

export default function BrowserAudioPanel({state,ready,connected,canUseServer,busy,disabled,folder,
  chooseFolder,forgetFolder,prepare,stop}){
  const [open,setOpen]=useState(false);
  const file=useRef(null);
  const running=state?.state==='preparing';
  const failed=state?.state==='failed';
  const locked=busy||disabled||running;
  const start=options=>{setOpen(false);prepare(options);};
  const useLocal=<button className="btn sm" disabled={locked} onClick={()=>file.current.click()}
    title="Select a saved WAV or a matching local recording"><FileAudio size={14}/>Use local copy</button>;
  const extract=<button title={canUseServer?"Streams the Iconik proxy to the app server":"Reads audio on this device"} className="btn sm" disabled={locked||!connected}
    onClick={()=>start()}><AudioLines size={15}/>Prepare audio</button>;

  return <section className="cloud-audio" aria-label="Audio preparation">
    <input ref={file} hidden type="file" accept="audio/*,video/*" onChange={e=>{
      const local=e.target.files[0];
      e.target.value='';
      if(local)start({local});
    }}/>
    <div className="audio-row">
      {running?<span role="status" aria-label="Media audio preparation">{state.phase}</span>:
        ready?<span className="audio-ready" role="status"><CheckCircle2 size={15}/>Audio ready</span>:
        !connected?useLocal:extract}
      {running&&!busy?<button className="btn sm" aria-label="Stop preparation" onClick={stop}>Stop</button>:
        !running&&<button className="btn sm audio-options" aria-expanded={open} onClick={()=>setOpen(!open)}>
          Options<ChevronDown size={13}/>
        </button>}
    </div>
    {running&&<progress className="audio-meter" aria-label="Audio preparation stage" max={100} value={state.percent??undefined}/>}
    {failed&&<div role="alert" className="audio-error">{state.error}</div>}
    <div className="audio-details" hidden={!open||running}>
      {ready&&<div className="audio-file">{state.message}</div>}
      {folder&&<div className="audio-folder"><FolderOpen size={14}/>{folder}</div>}
      <div className="audio-actions">
        {window.showDirectoryPicker?<button className="btn sm" disabled={locked}
          onClick={chooseFolder}>{folder?'Change folder':'Choose audio folder'}</button>:
          <span>Folder access requires desktop Chrome or Edge.</span>}
        {folder&&<button className="btn sm" disabled={locked} onClick={forgetFolder}>Forget folder</button>}
        {ready&&connected&&folder&&<button className="btn sm" disabled={locked} onClick={()=>start()}>Save WAV</button>}
        {(ready||connected)&&useLocal}
        {canUseServer&&!ready&&<button disabled={locked} className="btn sm" onClick={()=>start({browserOnly:true})}>Try in browser</button>}
      </div>
      {canUseServer&&<p>Iconik audio is prepared on the server. Use a matching local copy to avoid a proxy transfer.</p>}
      <p>{!connected?'Reconnect in Media Pool or select a matching local file.':folder?
        'Choose this folder again next session to reuse saved WAVs.':
        'Choose a private folder to save WAVs for later use.'}</p>
      <p>Local recognition runs on this device. Cloud recognition sends audio to the selected provider.</p>
    </div>
  </section>;
}

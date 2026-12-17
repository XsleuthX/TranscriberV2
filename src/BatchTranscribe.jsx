import React, {useRef, useState} from 'react';
import {FolderOpen, X} from 'lucide-react';

function filename(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,120).trim();
  return (base || 'Transcript') + ' - Transcript';
}

export async function saveTranscript(folder, name, text) {
  const base = filename(name);
  let index = 1;
  // A repeat batch or two media files with the same name get separate exports.
  while (true) {
    const path = base + (index===1 ? '' : ' ('+index+')') + '.txt';
    try {
      await folder.getFileHandle(path);
      index++;
    } catch (error) {
      if (error.name!=='NotFoundError') throw error;
      const file = await folder.getFileHandle(path,{create:true});
      const writer = await file.createWritable();
      try {
        await writer.write(text);
        await writer.close();
      } catch (error) {
        await writer.abort().catch(()=>{});
        throw error;
      }
      return path;
    }
  }
}

function download(item) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([item.text],{type:'text/plain;charset=utf-8'}));
  link.download = filename(item.name)+'.txt';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),5000);
}

export default function BatchTranscribe({media,selected,onSelected,replace,onReplace,onStart,onCancel,busy,
  items,available,disabled,job,settings,onClose}) {
  const [folder,setFolder] = useState(null);
  const [error,setError] = useState('');
  const [choosing,setChoosing] = useState(false);
  const dialog = useRef(null);
  const sources = Object.keys(media).filter(k=>media[k].mediaKind!=='image' && available(k));
  const existing = key => media[key].cues?.length || media[key].words?.length;
  const eligible = sources.filter(key=>replace || !existing(key));
  const queued = eligible.filter(k=>selected.has(k));
  const completed = items.filter(i=>i.state==='completed').length;
  const done = items.filter(i=>!['pending','running'].includes(i.state)).length;
  const hasPicker = typeof window.showDirectoryPicker==='function';
  const choose = async () => {
    setError('');
    setChoosing(true);
    try {
      const dir = await window.showDirectoryPicker({id:'transcriber-batch',mode:'readwrite',startIn:'documents'});
      setFolder(dir);
      return dir;
    } catch (e) {
      if (e.name!=='AbortError') setError('Choose a writable folder. '+e.message);
    } finally { setChoosing(false); }
  };
  const start = async () => {
    const destination = folder || (hasPicker && await choose());
    if (!dialog.current || (hasPicker && !destination)) return;
    onStart(queued,destination);
  };
  return <div className="ovl" onClick={onClose}>
    <section ref={dialog} className="modal batch-modal" role="dialog" aria-modal="true" aria-label="Batch transcription" onClick={e=>e.stopPropagation()}>
      <header className="mhead"><div><strong>Batch transcribe media</strong><p>{settings}</p></div>
        <button className="btn sm" aria-label="Close batch transcription" onClick={onClose}><X size={16}/></button>
      </header>
      <div className="batch-scroll">
        {!busy && <>
          <div className="batch-row"><strong>{queued.length} of {eligible.length} selected</strong>
            <button className="btn sm" onClick={()=>onSelected(new Set(eligible))}>Select eligible media</button>
            <button className="btn sm" onClick={()=>onSelected(new Set())}>Clear selection</button>
          </div>
          <div className="batch-files">
            {sources.length===0 && <p>Add or relink media to start a batch.</p>}
            {sources.map(key=><label key={key}>
              <input type="checkbox" aria-label={'Batch source '+media[key].name} disabled={!eligible.includes(key)}
                checked={selected.has(key)&&eligible.includes(key)} onChange={e=>{
                  const next=new Set(selected);
                  if (e.target.checked) next.add(key); else next.delete(key);
                  onSelected(next);
                }}/>
              <span>{media[key].name}</span>
              {!!existing(key) && <small>{replace?'Replace':'Already transcribed'}</small>}
            </label>)}
          </div>
          <label className="batch-row"><input type="checkbox" aria-label="Replace existing transcripts in batch"
            checked={replace} onChange={e=>onReplace(e.target.checked)}/>Include and replace existing transcripts</label>
          {hasPicker ? <div className="batch-row">
            <button className="btn" disabled={choosing} onClick={choose}><FolderOpen size={15}/>{folder?'Change folder':'Choose folder'}</button>
            <span>{folder ? folder.name+' · TXT' : 'Choose where to save the TXT files when you start.'}</span>
          </div> : <p>Download each completed TXT below. Open in Chrome or Edge to save directly to a folder.</p>}
          {error && <p role="alert">{error}</p>}
        </>}
        {!!items.length && <div aria-label="Batch transcription results" role="status">
          <div className="batch-row"><strong>{completed} completed</strong>
            <span>{items.filter(i=>i.state==='failed').length} failed · {items.length-done} remaining</span>
          </div>
          <progress aria-label="Batch progress" max={items.length} value={done+(busy && job ? (job.pct||0)/100:0)}/>
          {items.map(i=><p key={i.key} className="batch-result">
            <span>{i.name || media[i.key]?.name || i.key}: {i.state}
              {i.state==='running' && job && ' · '+job.phase+' '+Math.round(job.pct)+'%'}
              {i.error && ' — '+i.error}{i.path && ' · '+i.path}</span>
            {i.text!=null && <button className="btn sm" onClick={()=>download(i)}>Download TXT</button>}
          </p>)}
        </div>}
      </div>
      <footer className="mfoot">
        <small>{busy?'Keep this tab open. You can close this dialog.':'Cloud transcription uses your provider’s billing.'}</small>
        {busy ? <button className="btn" onClick={onCancel}>Cancel batch transcription</button> :
          <button className="btn pri" disabled={choosing || disabled || !queued.length} onClick={start}>Start batch transcription</button>}
      </footer>
    </section>
  </div>;
}

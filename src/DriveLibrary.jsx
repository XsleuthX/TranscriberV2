import React,{useEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Clock3,Cloud,FileAudio,FileVideo,Folder,FolderOpen,Grid2X2,List,Plus,RefreshCw,Search,Film} from 'lucide-react';
import {driveFolder,driveLibraryPage,driveProjectPage,driveReady,loadDriveThumb,pickDrive,thumbnailUrl} from './cloud-media.js';
import './iconik-library.css';
import './drive-library.css';

function Preview({file}){
  const node=useRef(null);
  const [src,setSrc]=useState('');
  const folder=file.mimeType===driveFolder;
  const seconds=Math.floor(Number(file.videoMediaMetadata?.durationMillis)/1000);
  const Icon=folder?Folder:file.mimeType?.startsWith('audio/')?FileAudio:FileVideo;
  useEffect(()=>{
    const link=thumbnailUrl(file.thumbnailLink);
    if(folder||!link)return;
    const controller=new AbortController();
    let local;
    const load=async()=>{
      observer?.disconnect();
      try{
        const blob=await loadDriveThumb(link,controller.signal);
        if(!controller.signal.aborted)setSrc(local=URL.createObjectURL(blob));
      }catch{
        // Some thumbnails are displayable only as an image, without CORS.
        if(!controller.signal.aborted)setSrc(link);
      }
    };
    const observer=window.IntersectionObserver?new IntersectionObserver(rows=>{
      if(rows.some(row=>row.isIntersecting))load();
    }):null;
    if(observer)observer.observe(node.current);else load();
    return ()=>{controller.abort();observer?.disconnect();if(local)URL.revokeObjectURL(local);};
  },[file.thumbnailLink,folder]);
  return <span className="ik-preview" ref={node}>
    {src?<img alt="" decoding="async" referrerPolicy="no-referrer" src={src} onError={()=>setSrc('')}/>:<Icon size={folder?34:28} fill={folder?'currentColor':'none'}/>}
    {seconds>0&&<span className="ik-duration">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>}
  </span>;
}

const initial=section=>({section,path:[],query:'',page:0,tokens:['']});
export default function DriveLibrary({media,selected,readOnly,onSelect,onDisconnect,onSwitch,onExpired,shared}){
  const [grid,setGrid]=useState(true),[input,setInput]=useState('');
  const [backup,setBackup]=useState(readOnly?'':selected);
  const [view,setView]=useState(()=>initial(readOnly||shared?'In project':'Recent assets'));
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[result,setResult]=useState(null);
  const {section,path,query,page,tokens}=view;
  const folder=path.at(-1);
  const project=section==='In project';
  const folders=section==='Folders';
  const linked=Object.entries(media).filter(([,m])=>m.drive?.id&&!m.sharedFile);
  const known=new Map(linked.map(([key,m])=>[m.drive.id,key]));
  const targets=Object.entries(media).filter(([,m])=>m.iconik&&!m.sharedFile);
  const target=targets.some(([k])=>k===backup)?backup:'';
  const projectFiles=project?JSON.stringify(linked.map(([key,m])=>({key,id:m.drive.id,name:m.name,mimeType:m.mimeType}))):'';
  const reset=(next,notice='')=>{setInput(next.query);setMessage(notice);setResult(null);setView(next);};
  const show=changes=>reset({...view,page:0,tokens:[''],...changes});
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      let data;
      if(project){
        const items=JSON.parse(projectFiles).filter(m=>m.name.toLowerCase().includes(query.toLowerCase()));
        data=await driveProjectPage(items.slice(page*24,page*24+24),controller.signal);
        data.nextPageToken=items.length>(page+1)*24?'next':'';
      }else data=await driveLibraryPage({folder:folder?.id,folders,query,token:tokens[page]},controller.signal);
      if(!controller.signal.aborted)setResult(data);
    }
    load().catch(error=>{
      if(controller.signal.aborted)return;
      if(!driveReady())onExpired();
      else setResult({error:error.message});
    });
    return ()=>controller.abort();
  },[view,projectFiles]);
  async function run(action){
    setBusy(true);setMessage('');
    try{await action();}
    catch(error){if(!driveReady())onExpired();else setMessage(error.message);}
    finally{setBusy(false);}
  }
  const choose=(file=null)=>run(async()=>{
    const picked=(!file||file.offline)?await pickDrive({parent:folder?.id}):file;
    if(!picked)return;
    if(file&&file.id!==picked.id)throw Error('Choose the same Drive file as “'+file.name+'”.');
    if(readOnly&&!known.has(picked.id))throw Error('Choose a Drive file already linked to this project.');
    const key=file?.key||target;
    if(await onSelect(picked.id,key)===false)return;
    reset({...view},'Source connected.');
  });
  const enter=file=>show({path:[...path,{name:file.name,id:file.id,from:view}],query:''});
  const goTo=i=>reset(path[i]?.from||view);
  return <section className="ik-library drive-library" aria-label="Google Drive library">
    <div className="ik-tools">
      <strong>Google Drive</strong>
      {[[Clock3,'Recent assets'],[FolderOpen,'Folders'],[Film,'In project']].map(([Icon,name])=>
        (!readOnly||name==='In project')&&<button key={name} className="btn" aria-pressed={name===section} disabled={busy}
          onClick={()=>reset(initial(name))}><Icon size={15}/>{name}</button>)}
      <button className="btn sm gh ik-disconnect" onClick={onSwitch} disabled={busy}>Switch Google account</button>
      <button className="btn sm gh" onClick={onDisconnect} disabled={busy}>Disconnect Drive</button>
    </div>
    <form className="ik-search" onSubmit={e=>{e.preventDefault();show({query:input.trim()});}}>
      <input type="search" maxLength={160} aria-label="Search Drive assets" placeholder={project?'Search project files':folders&&!folder?'Search connected folders':'Search connected files by name'} value={input}
        onChange={e=>{setInput(e.target.value);if(!e.target.value&&query)show({query:''});}}/>
      {query&&<button type="button" className="btn sm" onClick={()=>show({query:''})}>Clear</button>}
      <button className="btn pri"><Search size={14}/>Search</button>
      <button type="button" className="btn" title="Refresh Drive assets" onClick={()=>show({})}><RefreshCw size={14}/></button>
      <button type="button" className="btn" title="Thumbnail grid" aria-pressed={grid} onClick={()=>setGrid(true)}><Grid2X2 size={15}/></button>
      <button type="button" className="btn" title="List view" aria-pressed={!grid} onClick={()=>setGrid(false)}><List size={15}/></button>
    </form>
    <div className="drive-actions-row cloud-form">
      <button className="btn pri" disabled={busy} onClick={()=>choose()}><Plus size={15}/>Choose from Google Drive</button>
      {folders&&<button className="btn" disabled={busy} onClick={()=>run(async()=>{
        const chosen=await pickDrive({folder:true,parent:folder?.id});
        if(chosen)enter(chosen);
      })}><FolderOpen size={15}/>Choose folder</button>}
      {!readOnly&&targets.length>0&&<label>Use this file as
        <select value={target} onChange={e=>setBackup(e.target.value)} disabled={busy}>
          <option value="">Separate media asset</option>
          {targets.map(([key,m])=><option value={key} key={key}>Backup for {m.name}</option>)}
        </select>
      </label>}
    </div>
    <nav className="ik-trail" aria-label="Drive path">
      <button onClick={()=>reset(initial(section))}>{section}</button>
      {path.map((f,i)=><React.Fragment key={i}><ChevronRight size={13}/>
        <button title={f.name} onClick={()=>goTo(i+1)}>{f.name}</button></React.Fragment>)}
      {query&&<span> / “{query}”</span>}
      {result?.files?.length>0&&<small>{result.files.length} {result.files.length===1?'item':'items'} on this page</small>}
    </nav>
    <div className={'ik-results '+(grid?'ik-grid':'ik-rows')} key={section+folder?.id+page+query}>
      {!result?<p role="status">Loading Drive…</p>:result.error?<p role="alert">{result.error}</p>:!result.files.length?
        <div className="drive-empty"><Cloud size={33}/><strong>{query?'No matches':project?'No linked Drive files':folders&&!folder?'No connected folders':'No connected media here'}</strong>
          <span>{query?'Try a different name or browse Google Drive.':folders&&!folder?'Choose a folder in Google Drive. Only files already selected for Transcriber will appear.':folder?'Use Choose from Google Drive to select media inside this folder. Folder access alone doesn’t include its files.':'Choose from Google Drive to grant access to a file.'}</span></div>:
      result.files.map(file=>{
        const directory=file.mimeType===driveFolder;
        const existing=known.has(file.id);
        const blocked=file.capabilities?.canDownload===false;
        const attach=!file.key&&target&&media[target]?.drive?.id!==file.id;
        const Tag=directory?'button':'div';
        const size=Number(file.size);
        const type=file.mimeType?.startsWith('audio/')?'Audio':'Video';
        const meta=[directory?'Folder':blocked?'Downloads disabled':file.offline?'Select in Drive':existing?'In project':type,
          size>0?(size/1e6).toFixed(1)+' MB':''].filter(Boolean).join(' · ');
        return <Tag key={file.key||file.id} className={'ik-item'+(directory?' ik-collection':'')}
          {...directory?{'aria-label':'Open '+file.name,onClick:()=>enter(file),disabled:busy}:{}}>
          <Preview file={file}/>
          <span className="ik-meta"><span title={file.name}>{file.name}</span><small>{meta}</small></span>
          {directory?<ChevronRight size={15}/>:<button className={'btn sm '+(existing&&!attach?'':'pri')}
            disabled={busy||blocked||(readOnly&&!existing)} onClick={()=>choose(file)}>
            {file.offline?'Choose file':attach?'Link backup':existing?'Reconnect':'Add'}</button>}
        </Tag>;
      })}
    </div>
    {result&&(page>0||result.nextPageToken)&&<div className="ik-nav">
      <button className="btn sm" disabled={busy||!page} onClick={()=>reset({...view,page:page-1})}><ChevronLeft size={14}/>Previous</button>
      <span>Page {page+1}</span>
      <button className="btn sm" disabled={busy||!result.nextPageToken} onClick={()=>reset({...view,page:page+1,tokens:[...tokens.slice(0,page+1),result.nextPageToken]})}>Next<ChevronRight size={14}/></button>
    </div>}
    <div className="ik-message" role="status">{busy?'Connecting…':message||(
      project?'Reconnect linked files with this Google account.':target?'Match the original edit and duration. Iconik stays primary.':
      'Only files you’ve authorized appear here. Use Google Picker to browse the rest of Drive.')}</div>
  </section>;
}

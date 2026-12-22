import React,{useEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,FileVideo,Folder,FolderOpen,Grid2X2,List,RefreshCw,Search,Clock3} from 'lucide-react';
import './iconik-library.css';

function Preview({item,requestIconik}){
  const node=useRef(null);
  const [preview,setPreview]=useState(item.preview);
  const [retry,setRetry]=useState(!item.preview);
  useEffect(()=>{
    if(item.collection||!retry)return;
    const controller=new AbortController();
    const load=()=>{
      observer?.disconnect();
      requestIconik('thumbnail',{id:item.id},controller.signal).then(({preview})=>{
        if(!controller.signal.aborted)setPreview(preview);
      }).catch(()=>{}); // A missing keyframe must not block import.
    };
    const observer=window.IntersectionObserver?new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting))load();
    }):null;
    if(observer)observer.observe(node.current);else load();
    return ()=>{controller.abort();observer?.disconnect();};
  },[item,requestIconik,retry]);
  return <span className="ik-preview" ref={node}>
    {preview?<img loading="lazy" decoding="async" referrerPolicy="no-referrer" src={preview.url} alt=""
      onLoad={e=>{
        if(!preview.map)return;
        // Iconik contact sheets use 320px tiles. Show just one tile.
        const image=e.currentTarget;
        image.style.width=Math.max(1,Math.round(image.naturalWidth/320))*100+'%';
        image.style.height='auto';
      }}
      onError={()=>{setPreview(null);setRetry(true);}}/>:
      item.collection?<Folder size={34} fill="currentColor"/>:<FileVideo size={28}/>}
    {item.collection&&preview&&<Folder className="ik-folder" fill="currentColor" size={22}/>}
    {!item.collection&&item.duration>0&&<span className="ik-duration">{Math.floor(item.duration/60)}:{String(item.duration%60).padStart(2,'0')}</span>}
  </span>;
}

export default function IconikLibrary({media,readOnly,busy,status,disconnect,link,setLink,importAsset,requestIconik,collections}){
  const [input,setInput]=useState('');
  const [grid,setGrid]=useState(true);
  const [view,setView]=useState({source:collections?'Collections':'Recent assets',path:[],page:1,query:''});
  const [result,setResult]=useState(null);
  const {query,page,source,path}=view;
  const folder=path.at(-1);
  function show(changes){
    setResult(null);
    setView({...view,page:1,...changes});
  }
  function home(source){
    setInput('');show({source,path:[],query:''});
  }
  function navigate(depth){
    setInput('');
    show({path:path.slice(0,depth),query:'',page:path[depth]?.fromPage||1});
  }
  function enter(item){
    setInput('');
    const parent=query?[]:path;
    show({source:'Collections',path:[...parent,{id:item.id,title:item.title,fromPage:query?1:page}],query:''});
  }
  useEffect(()=>{
    const controller=new AbortController();
    const collection=!query&&source==='Collections'?(folder?.id||'root'):undefined;
    requestIconik('library',{query,page,collection},controller.signal).then(data=>{
      if(!controller.signal.aborted)setResult(data);
    }).catch(error=>{if(!controller.signal.aborted)setResult({error:error.message});});
    return ()=>controller.abort();
  },[view,requestIconik]);
  const known=new Map(Object.values(media).filter(m=>m.iconik).map(m=>[m.iconik.assetId,m.iconik.proxyId]));
  return <section className="ik-library" aria-label="Iconik asset library">
    <div className="ik-tools">
      <strong>Iconik</strong>
      {collections&&<button className="btn" aria-pressed={source==='Collections'&&!query} onClick={()=>home('Collections')}><FolderOpen size={15}/> Collections</button>}
      <button className="btn" aria-pressed={source==='Recent assets'&&!query} onClick={()=>home('Recent assets')}><Clock3 size={14}/> Recent assets</button>
      <button className="btn sm gh ik-disconnect" disabled={busy} onClick={disconnect}>Disconnect Iconik</button>
    </div>
    {!collections&&<p>Assets only. To browse collections, reconnect with Read your collections enabled.</p>}
    <form className="ik-search" onSubmit={e=>{e.preventDefault();show({query:input.trim()});}}>
      <input type="search" value={input} onChange={e=>setInput(e.target.value)} maxLength={200}
        aria-label="Search Iconik assets" placeholder={collections?'Search all assets and collections':'Search all assets'}/>
      {query&&<button type="button" className="btn sm" onClick={()=>{setInput('');show({query:''});}}>Clear</button>}
      <button className="btn pri"><Search size={14}/> Search</button>
      <button className="btn" type="button" title="Refresh assets" onClick={()=>show({page})}><RefreshCw size={14}/></button>
      <button className="btn" type="button" aria-pressed={grid} title="Thumbnail grid" onClick={()=>setGrid(true)}><Grid2X2 size={15}/></button>
      <button className="btn" type="button" aria-pressed={!grid} title="List view" onClick={()=>setGrid(false)}><List size={15}/></button>
    </form>
    <nav className="ik-trail" aria-label="Iconik path">
      {query?<span>Search results for “{query}”</span>:<>
        <button onClick={()=>navigate(0)}>{source}</button>
        {path.map((f,i)=><React.Fragment key={i}><ChevronRight size={13}/>
          <button title={f.title} onClick={()=>navigate(i+1)}>{f.title}</button></React.Fragment>)}
      </>}
    </nav>
    <div key={JSON.stringify(view)} className={'ik-results '+(grid?'ik-grid':'ik-rows')}>
      {!result?<p role="status">Loading {source.toLowerCase()}…</p>:result.error?<p role="alert">{result.error}</p>:
        !result.assets.length?<p>{query?'No matches. Try another search.':'Nothing to show on this page.'}</p>:
        result.assets.map(a=>{
          const existing=known.has(a.id);
          const Container=a.collection?'button':'div';
          return <Container key={a.id} className={'ik-item'+(a.collection?' ik-collection':'')}
            {...a.collection?{onClick:()=>enter(a),'aria-label':'Open '+a.title}:{}}>
            <Preview item={a} requestIconik={requestIconik}/>
            <span className="ik-meta">
              <span title={a.title}>{a.title}</span>
              <small>{a.collection?'Collection':existing?'In project':[a.category,a.date].filter(Boolean).join(' · ')||'Asset'}</small>
            </span>
            {a.collection?<ChevronRight size={15}/>:<button className={'btn sm '+(existing?'':'pri')}
              disabled={busy||(!existing&&readOnly)} onClick={()=>importAsset(a.id,known.get(a.id))}>{existing?'Reconnect':'Add'}</button>}
          </Container>;
        })}
    </div>
    <div className="ik-nav">
      <button className="btn sm" disabled={page===1||!result} onClick={()=>show({page:page-1})}><ChevronLeft size={14}/> Previous</button>
      <span>Page {page}</span>
      <button className="btn sm" disabled={!result?.more} onClick={()=>show({page:page+1})}>Next <ChevronRight size={14}/></button>
    </div>
    <form className="ik-link" onSubmit={e=>{e.preventDefault();importAsset(link,known.get(link));}}>
      <input aria-label="Iconik asset link" placeholder="Or paste an asset link or ID" value={link} onChange={e=>setLink(e.target.value)} required/>
      <button className="btn" disabled={busy||!link.trim()}>Import / reconnect asset</button>
    </form>
    <div className="ik-message" role="status">{status||(readOnly?'Reconnect media already in this project.':'')}</div>
  </section>;
}

import React, { memo, useEffect, useRef, useState } from 'react';
import { Check, FileText, GripVertical, Maximize2, Minimize2, Play, Plus, Search, X } from 'lucide-react';
import MediaLibrary from './MediaLibrary.jsx';
import { FRAME, mergeSubtitle, storyDestination } from './timeline.js';

import { isPicture, isSound, storyRole } from './story-cards.js';

const labels = { NOTES:'Producer notes', V1:'Main video', V2:'B-roll', A1:'Original', A2:'Effects', A3:'Voice-over', A4:'Music', SUB:'Subtitles', OVL:'Overlay' };
const colors = { NOTES:'#725487', V1:'#136968', V2:'#305b9f', A1:'#337652', A2:'#45693e', A3:'#a14920', A4:'#9e4264', SUB:'#ffd57d', OVL:'#7950a6' };
export const trackLabel = t => t.storyLabel || labels[t.id] || t.name;
export const trackColor = t => colors[t.id] || (t.kind === 'note' ? colors.NOTES : t.kind === 'subtitle' ? colors.SUB : t.kind === 'overlay' ? colors.OVL : t.kind === 'video' ? colors.V2 : colors.A1);

// Only decode visible frames. Limit concurrent decoders even for very long projects.
const queue = new Set();
let busy = 0;
function pump() {
  while (busy < 2 && queue.size) {
    const job = queue.values().next().value;
    queue.delete(job);
    busy++;
    job(() => { busy--; pump(); });
  }
}
export const Filmstrip = memo(function Filmstrip({ url, start, end, count = 1 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!url) return;
    const canvas = ref.current, context = canvas.getContext('2d');
    let stop;
    const job = done => {
      const video = document.createElement('video');
      video.muted = true;
      let i = 0;
      const seek = () => {
        video.currentTime = Math.max(0, Math.min(video.duration - .04, start + (end - start) * (i + .15) / count));
      };
      stop = () => {
        clearTimeout(timeout);
        video.onloadedmetadata = video.onerror = video.onseeked = null;
        video.removeAttribute('src');
        video.load();
        stop = null;
        done();
      };
      const timeout = setTimeout(stop, 8000);
      video.onerror = stop;
      video.onloadedmetadata = seek;
      video.onseeked = () => {
        const w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) return stop();
        const scale = Math.max(128/w, 72/h), sw = 128/scale, sh = 72/scale;
        context.drawImage(video, (w-sw)/2, (h-sh)/2, sw, sh, i*128, 0, 128, 72);
        if (++i === count) stop(); else seek();
      };
      video.src = url;
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); queue.add(job); pump(); }
      else queue.delete(job);
    });
    const debounce = setTimeout(() => observer.observe(canvas), 150);
    return () => { clearTimeout(debounce); observer.disconnect(); queue.delete(job); stop?.(); };
  }, [url, start, end, count]);
  return url ? <canvas ref={ref} width={128*count} height="72" aria-hidden="true" /> : null;
});

function Preview({ item, close }) {
  const {asset, start, end, card} = item;
  return <div className="cut-preview">
    <button onClick={close} aria-label="Close preview"><X size={16}/></button>
     {item.type==='Overlay' ? <img alt={item.title} src={asset.url}/> :
    <video autoPlay controls playsInline src={asset.url} aria-label={card?.title || item.title}
      onLoadedMetadata={e => e.target.currentTime = start}
      onPlay={e => { if (e.target.currentTime >= end) e.target.currentTime = start; }}
      onTimeUpdate={e => { if (e.target.currentTime >= end) e.target.pause(); }}/>}
  </div>;
}

export function CardShelf({doc, cards, add, begin, finish, openPool, pause, libraryOpen, setLibraryOpen,
  notesOption, media, tracks, onImport, insertAsset, beginAsset}) {
  const tab = libraryOpen ? 'Media library' : 'Story cards';
  const [floating, setFloating] = useState(false);
  const [position, setPosition] = useState({left:12, top:8});
  const [panelSize, setPanelSize] = useState({});
  const shelf = useRef(null);
  useEffect(() => {
    if (!floating) return;
    const el = shelf.current;
    const parent = el.offsetParent;
    const observer = new ResizeObserver(() => {
      setPosition(p=>({
        left:Math.max(0,Math.min(p.left,parent.clientWidth-el.offsetWidth)),
        top:Math.max(0,Math.min(p.top,parent.clientHeight-el.offsetHeight))
      }));
    });
    observer.observe(parent);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[floating]);
  const resize = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = shelf.current;
    const parent = el.offsetParent;
    const scale = el.getBoundingClientRect().width / el.offsetWidth;
    const startWidth = el.offsetWidth, startHeight = el.offsetHeight;
    const move = m => setPanelSize({
      width:Math.min(parent.clientWidth-position.left, Math.max(285,startWidth+(m.clientX-e.clientX)/scale)),
      height:Math.min(parent.clientHeight-position.top, Math.max(212,startHeight+(m.clientY-e.clientY)/scale))
    });
    const end = () => {
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',end);
      window.removeEventListener('pointercancel',end);
      window.removeEventListener('blur',end);
    };
    window.addEventListener('pointermove',move);
    window.addEventListener('pointerup',end);
    window.addEventListener('pointercancel',end);
    window.addEventListener('blur',end);
  };
  const [filter, setFilter] = useState('All');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState([]);
  const [preview, setPreview] = useState(null);
  const used = new Set(doc.clips.map(c => c.storyCardId));

  const matching = cards.filter(({card,asset,description,planned}) => {
    const text = [card.title,card.label,storyRole(card).text,description,card.body,card.notes,asset?.name].join(' ').toLowerCase();
    return text.includes(query.toLowerCase()) && (
      filter === 'All' || (filter === 'Video' && isPicture(card)) || (filter === 'Unused' && !used.has(card.id)) || (filter === 'Planned' && planned) ||
      (filter === 'Interview' && card.label==='Interview') ||
      (filter === 'B-roll' && storyDestination(card) === 'V2') ||
      (filter === 'With notes' && !!card.notes?.trim()) ||
      (filter === 'Narration' && card.kind==='vo'));
  });
  const drag = e => {
    if (!floating || e.button !== 0) return;
    const el = e.currentTarget.closest('aside'), parent = el.offsetParent;
    const z = el.getBoundingClientRect().width / el.offsetWidth;
    const move = m => setPosition({
      left:Math.max(0, Math.min(parent.clientWidth - el.offsetWidth, position.left + (m.clientX-e.clientX)/z)),
      top:Math.max(0, Math.min(parent.clientHeight - el.offsetHeight, position.top + (m.clientY-e.clientY)/z))
    });
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', () => window.removeEventListener('mousemove', move), {once:true});
  };
  return <aside ref={shelf} className={'cut-shelf' + (floating ? ' floating' : '')} style={floating ? {...position,...panelSize} : undefined}>
    <header>
      {['Story cards','Media library'].map(name => <button key={name} aria-pressed={tab===name} onClick={() => {setLibraryOpen(name==='Media library');setPreview(null);}}>{name}</button>)}
      <span onMouseDown={drag}>{floating && <GripVertical size={14}/>}</span>
      <button title={floating ? 'Dock panel' : 'Float panel'} onClick={() => {setPosition({left:12, top:8});setFloating(!floating);}}>
        {floating ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}
      </button>
    </header>
    {preview && <Preview key={preview.id || preview.card.id} item={preview} close={()=>setPreview(null)}/>}
    {libraryOpen ? <MediaLibrary {...{media,tracks,onImport,finish,Filmstrip}} insert={insertAsset}
      begin={beginAsset} relink={openPool} preview={item=>{pause();setPreview(item);}}/> : <>
      <div className="cut-search">
        <Search size={15}/><input aria-label="Search Story cards" placeholder="Search Story cards" value={query} onChange={e=>setQuery(e.target.value)}/>
        <select value={filter} aria-label="Filter Story cards" onChange={e=>setFilter(e.target.value)}>
          {['All','Video','Unused','Interview','B-roll','With notes','Narration','Planned'].map(x=><option key={x}>{x}</option>)}
        </select>
      </div>
      {notesOption}
      <div className="cut-list">
        {!matching.length && <p>{cards.length ? 'No matching cards.' : 'Create cards in Story or add footage from Media.'}</p>}
        {matching.map(item => {
          const { card:c, asset, planned, start, end, row, description } = item;
          const checked = picked.includes(c.id);
          return <article key={c.id} data-shelf-id={c.id} draggable
            onDragStart={e => { e.dataTransfer.setData('text/plain', c.id); e.dataTransfer.effectAllowed='copy'; begin(checked ? picked : [c.id]); }}
            onDragEnd={finish}>
            <input type="checkbox" aria-label={'Select '+c.title} checked={checked}
              onChange={()=>setPicked(checked ? picked.filter(id=>id!==c.id) : [...picked,c.id])}/>
            {c.kind==='caption' || (isSound(c) && !asset?.url) ? <span className="note-thumb"><FileText size={18}/></span> :
            <button className="cut-thumb" title={asset?.url ? 'Preview '+c.title : 'Preview unavailable'} disabled={!asset?.url}
              onClick={()=>{pause();setPreview(item);}}>
              <Filmstrip url={asset?.url} start={start} end={end}/><Play size={14} fill="white"/>
              <small>{Math.max(0,end-start).toFixed(1)}s</small>
            </button>}
            <div title={[c.title,description,asset?.name].filter(Boolean).join('\n')}>
              <b>{row} · {c.title || c.label || c.kind}</b>
              <span>{description || asset?.name || c.label}</span>
              <small>{used.has(c.id) && <Check size={12}/>} {storyRole(c).text}{planned ? (isSound(c) ? ' · Planned' : ' · Needs footage') : asset && !asset.url && ' · Offline'}</small>
            </div>
            <button className="cut-add" title={'Add '+c.title+' to timeline'}  onClick={()=>add([c.id])}><Plus size={16}/></button>
          </article>;
        })}
      </div>
    </>}
    <footer className="mdadd">
      {tab === 'Story cards' && (picked.length ? <>
        <button className="btn sm pri" onClick={()=>{if(add(picked))setPicked([]);}}>Add selected ({picked.length})</button>
        <button className="btn sm" onClick={()=>setPicked([])}>Clear</button></> :
        <button className="btn sm pri" disabled={!cards.length} onClick={()=>add()}>Build from Story</button>)}
      {libraryOpen && <label className="btn sm pri"><Plus size={14}/> Add media
        <input type="file" multiple accept="video/*,audio/*" hidden
          onChange={e=>{onImport(e.target.files);e.target.value='';}}/>
      </label>}
      <button className="btn sm" onClick={openPool}>{libraryOpen ? 'Media Pool' : 'Add media'}</button>
    </footer>
    {floating && <span className="shelf-resize" title="Drag to resize panel" onPointerDown={resize}/>}
  </aside>;
}

export function ProducerNoteEditor({ clip, doc, onCommit }) {
  const locked = doc.tracks.some(t => t.id === clip.trackId && t.locked);
  return <div className="cut-caption">
    <textarea rows={5} aria-label="Producer note text" disabled={locked} value={clip.text ?? clip.title}
      onChange={e => {
        const text = e.target.value;
        onCommit(d => ({...d, clips:d.clips.map(c => c.id === clip.id ? {...c,text,title:text.slice(0,60)} : c)}));
      }}/>
    <p>{clip.pin.toFixed(2)}s – {clip.pout.toFixed(2)}s</p>
    <p>Production note · Visible only on this timeline</p>
  </div>;
}

export function CaptionEditor({ clip, doc, onCommit, trim, notify }) {
  const style = clip.captionStyle || {};
  const change = (patch, all=false) => onCommit(d => ({...d, clips:d.clips.map(c =>
    (all ? c.kind === 'subtitle' : c.id === clip.id) && !d.tracks.find(t=>t.id===c.trackId)?.locked ? {...c,...patch} : c)}));
  const options = {font:['System','Serif','Monospace'], position:['Bottom','Middle','Top'], align:['Center','Left','Right'], background:['Dark','Light','None']};
  return <div className="cut-caption">
    <textarea aria-label="Subtitle text" rows={2} value={clip.text ?? clip.title} onChange={e=>change({text:e.target.value,title:e.target.value.slice(0,60)})}/>
    <div className="cut-edges">{['l','r'].map(edge=><div key={edge}>
      {edge==='l'?'In':'Out'} {(edge==='l'?clip.pin:clip.pout).toFixed(2)}s
      {[-1,1].map(n=><button className="btn sm" key={n} title={(edge==='l'?'In':'Out')+(n<0?' −1 frame':' +1 frame')} onClick={()=>trim(edge,n*FRAME)}>{n<0?'−':'+'}</button>)}
    </div>)}</div>
    <div className="cut-style">
      {Object.entries(options).map(([key,values])=><label key={key}>{key}
        <select value={style[key] || values[0]} onChange={e=>change({captionStyle:{...style,[key]:e.target.value}})}>
          {values.map(x=><option key={x}>{x}</option>)}
        </select></label>)}
      <label>Size <input type="range" min="12" max="48" value={style.size || 18} onChange={e=>change({captionStyle:{...style,size:+e.target.value}})}/></label>
      <label>Colour <input type="color" value={style.color || '#ffffff'} onChange={e=>change({captionStyle:{...style,color:e.target.value}})}/></label>
    </div>
    <button className="btn sm" onClick={()=>change({captionStyle:style},true)}>Apply style to all</button>
    <button className="btn sm" onClick={()=>{
      const result=mergeSubtitle(doc,clip.id);
      if(result===doc)notify('No next subtitle in this clip.');else onCommit(result);
    }}>Merge next</button>
  </div>;
}

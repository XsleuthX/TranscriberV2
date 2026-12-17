import React, {useEffect, useMemo, useState} from 'react';
import {AudioLines, ChevronDown, ImagePlus, Play, Plus, Search} from 'lucide-react';

function mediaType(asset) {
  if (asset.mediaKind === 'image') return 'Overlay';
  if (asset.mediaKind === 'audio' || asset.mimeType?.startsWith('audio/') ||
      /\.(mp3|wav|m4a|aac|flac|ogg|opus|aiff?)$/i.test(asset.name)) return 'Audio';
  return 'Video';
}

function sourceItems(media) {
  return Object.entries(media).reverse().flatMap(([key, asset]) => {
    if (asset.type==='youtube' && !asset.url) return [];
    const type = mediaType(asset);
    const item = {key, asset, type, title:asset.name, start:0, end:asset.duration || 0, id:key};
    const clips = (asset.clips || []).map(clip => ({
      ...item, id:key+'/'+clip.id, title:clip.label || asset.name,
      start:clip.in, end:clip.out, saved:true
    }));
    return [item, ...clips];
  });
}

function timeLabel(seconds) {
  return Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
}

function AssetRow({item, tracks, insert, begin, finish, preview, expanded, toggle, relink, Filmstrip}) {
  const {asset, type, title, saved} = item;
  const audio = type === 'Audio';
  const image = type === 'Overlay';
  const [range, setRange] = useState({});
  const [target, setTarget] = useState('');
  const [captions, setCaptions] = useState(true);
  const [sound, setSound] = useState(null);
  const destinations = tracks.filter(t => audio ? t.kind === 'audio' : image ? t.kind === 'video' :
    ['audio','video'].includes(t.kind));
  const suggested = image ? 'V2' : !audio ? 'V1' : /\b(vo|voice[ -]?over|narration)\b|旁白/i.test(title) ? 'A3' : 'A4';
  const available = id => destinations.some(t => t.id === id && !t.locked);
  const trackId = [target, suggested].find(available) || destinations.find(t => !t.locked)?.id;
  const track = destinations.find(t => t.id === trackId);
  const start = Number(range.start ?? item.start);
  const end = Number(range.end ?? item.end);
  const spec = {...item, start, end, trackId, captions, sound};
  const ready = !!asset.url && end > start && start >= 0 && (image || end <= asset.duration + .02);
  const summary = image ? end+'s' : timeLabel(Math.max(0, end-start));
  return <div className="library-entry" data-asset-id={item.id}>
    <article draggable={ready} onDragStart={e => {
      if (!ready) return e.preventDefault();
      e.dataTransfer.setData('text/plain',title);
      e.dataTransfer.effectAllowed='copy';
      begin(spec);
    }} onDragEnd={finish}>
      <button className={'cut-thumb '+type.toLowerCase()} disabled={!asset.url}
        title={'Preview '+title} onClick={()=>preview(spec)}>
        {image ? <img alt="" draggable={false} src={asset.url}/> : audio ? <AudioLines size={22}/> :
          <Filmstrip url={asset.url} start={start} end={end}/>}
        {!image && <Play size={13} fill="white"/>}
      </button>
      <button className="library-details" aria-expanded={expanded} onClick={toggle}
        title={saved ? title+' · '+asset.name : title}>
        <b>{title}</b>
        <span>{saved ? 'Clip' : type} · {asset.url ? (end > 0 ? summary : 'Loading…') : 'Offline'}
          {asset.url && track && ' · '+track.label} <ChevronDown size={11}/></span>
      </button>
      {asset.url ? <button className="cut-add" disabled={!ready || !track}
        title={'Add '+title+' at playhead'} onClick={()=>insert(spec)}><Plus size={16}/></button> :
        <button className="library-link" onClick={relink}>Relink</button>}
    </article>
    {expanded && <div className="library-options">
      {saved && <small>{asset.name}</small>}
      <label>Track<select aria-label="Destination track" value={trackId || ''} onChange={e=>setTarget(e.target.value)}>
        {destinations.map(t=><option key={t.id} value={t.id} disabled={t.locked}>{t.label}</option>)}
      </select></label>
      <div className="library-range">
        {!image && <label>In (s)<input aria-label="Source in seconds" type="number" min="0" step=".04"
          value={range.start ?? item.start} onChange={e=>setRange({...range,start:e.target.value})}/></label>}
        <label>{image ? 'Duration (s)' : 'Out (s)'}<input aria-label={image?'Overlay duration':'Source out seconds'}
          type="number" min="0" step=".04" value={range.end ?? item.end} onChange={e=>setRange({...range,end:e.target.value})}/></label>
      </div>
      {type==='Video' && track?.kind==='video' && <label><input type="checkbox"
        checked={sound ?? trackId==='V1'} onChange={e=>setSound(e.target.checked)}/>Source audio</label>}
      {!!asset.cues?.length && <label><input type="checkbox" checked={captions}
        onChange={e=>setCaptions(e.target.checked)}/>Subtitles</label>}
      {asset.url && !ready && <small role="status">Choose a valid range within the source.</small>}
      <button className="btn sm pri" disabled={!ready || !track} onClick={()=>insert(spec)}>Add at playhead</button>
    </div>}
  </div>;
}

export default function MediaLibrary({media, tracks, onImport, ...actions}) {
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState('All');
  const [expanded,setExpanded] = useState(null);
  const items = useMemo(()=>sourceItems(media),[media]);
  const assetCount = Object.keys(media).length;
  useEffect(()=>{
    setQuery('');
    setFilter('All');
  },[assetCount]);
  const matches = items.filter(item => (filter==='All' || (filter==='Clips' ? item.saved : item.type===filter)) &&
    (item.title+' '+item.asset.name).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="cut-search">
      <Search size={15}/><input type="search" aria-label="Search media" placeholder="Search media" value={query}
        onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="Filter media" value={filter} onChange={e=>setFilter(e.target.value)}>
        {['All','Clips','Video','Audio','Overlay'].map(x=><option key={x}>{x}</option>)}
      </select>
    </div>
    <div className="cut-list library-list">
      {matches.map(item=><AssetRow key={item.id} item={item} tracks={tracks} {...actions}
        expanded={expanded===item.id} toggle={()=>setExpanded(expanded===item.id ? null : item.id)}/>)}
      {!matches.length && <p>{items.length ? 'No matching media.' : 'Add a video, recording or overlay to begin.'}</p>}
    </div>
    <div className="library-import">
      <label><ImagePlus size={14}/> Add overlay
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
          onChange={e=>{onImport(e.target.files);e.target.value='';}}/>
      </label>
      <span>Drag to a track or use +</span>
    </div>
  </>;
}

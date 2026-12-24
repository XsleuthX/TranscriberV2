import React, {useEffect, useRef, useState} from 'react';
import {ExternalLink, Search} from 'lucide-react';

import YouTubeCaptions from './YouTubeCaptions.jsx';

const validId = id => typeof id==='string' && /^[\w-]{11}$/.test(id);

function readVideoId(text) {
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://'+text);
    const host = url.hostname.replace(/^(www\.|m\.|music\.)/,'');
    const [,type,part] = url.pathname.split('/');
    if (host==='youtu.be') return type;
    if (host==='youtube.com' || host==='youtube-nocookie.com') {
      return type==='watch' ? url.searchParams.get('v') : ['embed','shorts','live'].includes(type) ? part : null;
    }
  } catch {}
  return null;
}
function decode(value) {
  return value?.replace(/&(?:amp|quot|lt|gt|#39);/g,entity=>({
    '&amp;':'&','&quot;':'"','&lt;':'<','&gt;':'>','&#39;':"'"
  })[entity]) || '';
}

export default function YouTubeLibrary({media,initialId,configured,onSave,onAttach,onOpen,onCaptions}) {
  const [query,setQuery] = useState('');
  const [label,setLabel] = useState('');
  const [key,setKey] = useState('');
  const [cc,setCC] = useState(false);
  const [items,setItems] = useState([]);
  const [next,setNext] = useState('');
  const [selected,setSelected] = useState(validId(initialId) ? initialId : '');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const current = useRef(null);
  const saved = Object.entries(media).find(([,asset])=>asset.type==='youtube' && asset.youtubeId===selected);
  const selectedItem = items.find(item=>item.id.videoId===selected);
  useEffect(()=>()=>current.current?.abort(),[]);
  useEffect(()=>setLabel(''),[selected]);
  const search = async (page='') => {
    const text=query.trim();
    if (!text || busy) return;
    setMessage('');
    if (!page) {
      setNext('');setItems([]);
      const id=readVideoId(text);
      if (validId(id)) { setSelected(id);return; }
      if (/^(https?:\/\/|(?:www\.|m\.)?youtu(?:be\.com|\.be)\/)/i.test(text)) {
        setMessage('Paste a YouTube video link, including its video ID.');return;
      }
      if (!key.trim() && !configured) {
        setMessage('Enter a YouTube Data API v3 key below to search by keyword.');return;
      }
    }
    const controller=new AbortController();
    current.current=controller;
    setBusy(true);
    try {
      const response=await fetch('/api/youtube-search',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json',...(key.trim()?{'X-User-Key':key.trim()}:{})},
        body:JSON.stringify({query:text,page,creativeCommons:cc})});
      const data=await response.json();
      if (!response.ok) throw new Error(data.error?.message || 'YouTube search unavailable.');
      const results=data.items.filter(item=>validId(item.id?.videoId) && item.snippet);
      setItems(previous=>[...new Map([...(page?previous:[]),...results].map(x=>[x.id.videoId,x])).values()]);
      setNext(data.next);
      if (!page) setSelected('');
      if (!results.length) setMessage('No matching videos found.');
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message);
    } finally { setBusy(false); }
  };
  return <div className="yt-library mlist">
    <form onSubmit={e=>{e.preventDefault();search();}}>
      <div className="yt-query">
        <input type="search" aria-label="YouTube search" placeholder="Search YouTube or paste a video link"
          disabled={busy} value={query} maxLength={500} onChange={e=>{setQuery(e.target.value);setNext('');}}/>
        <button className="btn pri" disabled={busy || !query.trim()}><Search size={15}/>{busy?'Searching…':'Search'}</button>
      </div>
      <div className="yt-options">
        {!configured && <input type="password" autoComplete="off" aria-label="YouTube Data API key" placeholder="API key for keyword search"
          value={key} onChange={e=>setKey(e.target.value)}/>}
        <label><input type="checkbox" checked={cc} disabled={busy}
          onChange={e=>{setCC(e.target.checked);setNext('');}}/> Creative Commons only</label>
      </div>
    </form>
    {message && <p role="status">{message}</p>}
    <div className={'yt-content'+(items.length && selected?' split':'')}>
      {!!items.length && <div className="yt-results">
        {items.map(({id:{videoId},snippet})=><button key={videoId} aria-pressed={selected===videoId}
          onClick={()=>setSelected(videoId)}>
          <img src={'https://i.ytimg.com/vi/'+videoId+'/mqdefault.jpg'} alt="" loading="lazy"/>
          <span>{decode(snippet.title)}<small>{decode(snippet.channelTitle)}</small></span>
        </button>)}
        {next && <button disabled={busy} onClick={()=>search(next)}>More results</button>}
      </div>}
      {selected && <section className="yt-preview">
        <iframe title="YouTube preview" src={'https://www.youtube-nocookie.com/embed/'+selected}
          referrerPolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen/>
        <strong>{decode(selectedItem?.snippet.title) || saved?.[1].name || 'YouTube video'}</strong>
        {!saved && <input className="yt-label" aria-label="Reference name" placeholder="Reference name (optional)"
          value={label} maxLength={160} onChange={e=>setLabel(e.target.value)}/>}
        <div className="yt-options">
          <button className="btn pri" disabled={!!saved} onClick={()=>onSave(selected,label)}>
            {saved?'Saved in Media Pool':'Save reference'}</button>
          {saved && <button className="btn pri" onClick={()=>onOpen(saved[0])}>Open in player</button>}
          <label className="btn">Attach video or audio<input hidden type="file" accept="video/*,audio/*" onChange={e=>{
            const file=e.target.files?.[0];
            if (file) onAttach(selected,file);
            e.target.value='';
          }}/></label>
          <a href={'https://www.youtube.com/watch?v='+selected} target="_blank" rel="noreferrer">
            Open on YouTube <ExternalLink size={12}/></a>
        </div>
        {onCaptions&&<YouTubeCaptions key={selected} id={selected} onImport={text=>onCaptions(selected,label,text)}/>}
        <p>Attach a local copy you have permission to use for editing, transcription or AI analysis.</p>

      </section>}
    </div>
    <details className="yt-info"><summary>YouTube access and privacy</summary>
      <p>Keyword search sends your query through Transcriber to the YouTube Data API. A key entered here lasts until you leave this tab.
      Links work without a key. Thumbnails and player previews connect to YouTube. The project saves the video ID and your label when you save a reference.
      Remove the entry in the Media Pool to delete the reference.</p>
      <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube Terms of Service</a> ·
      <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer"> Google Privacy Policy</a> ·
      <a href="https://developers.google.com/youtube/v3/getting-started" target="_blank" rel="noreferrer"> Get an API key</a>
    </details>
  </div>;
}

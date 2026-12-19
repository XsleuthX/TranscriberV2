import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowUp,ArrowDown,Search,Sparkles,X} from 'lucide-react';
import {collectionOptions} from './footage-log.js';
import {entryKey,searchable,shotOf} from './clip-library.js';
import {storyLabelText} from './story-cards.js';
import {buildStory,librarySources,parseRuntime,secondsOf,sourceSignature,styles} from './story-builder.js';
import './story-builder.css';

function clock(n){
  const s=Math.round(n);
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
function range(e,format){
  return format(e.asset,e.clip.in)+' → '+format(e.asset,e.clip.out);
}
function Review({draft,update,byId,format}){
  const change=(i,patch)=>update({...draft,beats:draft.beats.map((b,k)=>i===k?{...b,...patch}:b)});
  const move=(i,to)=>{
    const beats=[...draft.beats];
    beats.splice(to,0,...beats.splice(i,1));
    update({...draft,beats});
  };
  return <div className="sb-review">
    <input aria-label="Story title" maxLength={180} value={draft.title} onChange={e=>update({...draft,title:e.target.value})}/>
    {draft.beats.map((b,i)=>{
      function patchCard(card,patch){
        change(i,{cards:b.cards.map(c=>c.id===card.id?{...c,...patch}:c)});
      }
      return <section key={b.id} className={b.skip?'sb-skip':''}>
        <div className="sb-line">
          <input aria-label={'Include row '+(i+1)} type="checkbox" checked={!b.skip} onChange={()=>change(i,{skip:!b.skip})}/>
          <b>{i+1}. {b.label}</b><small>{clock(secondsOf(b))}</small>
          <button className="btn sm" disabled={!i} aria-label={'Move row '+(i+1)+' up'} onClick={()=>move(i,i-1)}><ArrowUp size={15}/></button>
          <button className="btn sm" disabled={i===draft.beats.length-1} aria-label={'Move row '+(i+1)+' down'} onClick={()=>move(i,i+1)}><ArrowDown size={15}/></button>
        </div>
        {!b.skip&&<div className="sb-columns">
          <div>{b.cards.filter(c=>c.libraryClipId).map(c=>{
            const e=byId.get(entryKey(c.assetKey,c.libraryClipId));
            return <div key={c.id} className="sb-select">
              <small>{storyLabelText(c.label)} · {e.asset.name} · {range(e,format)}</small>
              <div dir="auto">{e.text||c.title}</div>
              {c.notes&&<div className="sb-notes">{c.notes}</div>}
            </div>;
          })}</div>
          <div>{b.cards.filter(c=>!c.libraryClipId).map(c=>
            <label key={c.id}>{storyLabelText(c.label)}
              <textarea rows={2} aria-label={'Row '+(i+1)+' '+c.label} value={c.body||c.notes}
                onChange={e=>patchCard(c,c.kind==='sfx'||c.kind==='music'?{notes:e.target.value}:{body:e.target.value})}/>
            </label>)}</div>
        </div>}
      </section>;
    })}
  </div>;
}

export default function StoryBuilder({lib,initial,brief,provider,close,apply,openLibrary}){
  const {media,track,text,time,format,quoteModel:model}=lib;
  const dialog=useRef(null),job=useRef(null);
  const entries=useMemo(()=>librarySources(media,track,text,time),[media,track,text,time]);
  const groups=useMemo(()=>collectionOptions(entries),[entries]);
  const [chosen,choose]=useState(()=>new Set(initial));
  const [filter,setFilter]=useState(''),[query,search]=useState(''),[only,setOnly]=useState(false);
  const [settings,set]=useState({angle:brief||'',style:'Feature story',language:'Match source',runtime:'',vo:true,graphics:true,sound:true});
  const [status,report]=useState(''),[error,warn]=useState(''),[draft,update]=useState(null);
  const [limit,more]=useState(60);
  const patch=values=>{set(old=>({...old,...values}));warn('');};
  const terms=searchable(query).trim().split(/\s+/);
  const visible=entries.filter(e=>(!only||chosen.has(e.uid))&&(!filter||e.buckets.some(b=>b.id===filter))&&terms.every(t=>e.hay.includes(t)));
  const selected=entries.filter(e=>e.valid&&chosen.has(e.uid));
  const kept=draft?.beats.filter(b=>!b.skip)||[];
  const duration=kept.reduce((n,b)=>n+secondsOf(b),0);
  const busy=!!status;
  const stale=draft&&sourceSignature(selected)!==draft.signature;
  const cancel=()=>{job.current?.abort();job.current=null;report('');};
  useEffect(()=>()=>job.current?.abort(),[]);
  useEffect(()=>{
    const el=dialog.current;
    if(lib.keyDialog)el.close();
    else if(!el.open)el.showModal();
    return ()=>el.close();
  },[lib.keyDialog]);
  function toggle(items,on){
    const next=new Set(chosen);
    for(const e of items)if(e.valid){if(on)next.add(e.uid);else next.delete(e.uid);}
    choose(next);warn('');
  }
  async function generate(){
    if(job.current||!selected.length||lib.readOnly)return;
    if(!lib.hasQuoteKey){lib.setupQuoteKey();return;}
    const controller=job.current=new AbortController();
    warn('');report('Reading clips…');
    try{
      const target=parseRuntime(settings.runtime);
      const result=await buildStory(selected,{...settings,model,provider,target},lib.askForQuotes,controller.signal,report);
      controller.signal.throwIfAborted();
      update({...result,target,signature:sourceSignature(selected),byId:new Map(selected.map(e=>[e.uid,e]))});
    }catch(e){if(!controller.signal.aborted)warn(e.message);}
    finally{if(job.current===controller){report('');job.current=null;}}
  }
  function append(){
    if(stale||lib.readOnly||!kept.length||!draft.title.trim())return;
    const title=draft.title.trim();
    const rows=kept.map(({id,label,cards})=>({id,label,cards:cards.filter(c=>c.libraryClipId||c.body.trim()||c.notes.trim())}));
    apply([{id:crypto.randomUUID(),label:title,isSection:true,sectionLabel:title,cards:[]},...rows]);
  }
  const all=visible.filter(e=>e.valid);
  const checked=!!all.length&&all.every(e=>chosen.has(e.uid));
  return <dialog className="sb-dialog" ref={dialog} aria-label="Story Builder" onKeyDown={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();if(busy)cancel();else close();}}>
    <header className="sb-line">
      {draft&&<button className="btn sm" onClick={()=>update(null)}><ArrowLeft size={14}/> Brief</button>}
      <strong>Story Builder</strong>
      <small>{draft?'Review draft':model}</small>
      <button className="btn sm" aria-label="Close Story Builder" onClick={()=>{cancel();close();}}><X size={17}/></button>
    </header>
    {draft?<Review {...{draft,update,byId:draft.byId,format}}/>:!entries.length?
      <div className="sb-empty"><strong>Start with a few saved clips</strong>
        <p>Save quotes or shots in the Clip Library, then return here to build a story.</p>
        <button className="btn pri" onClick={openLibrary}>Open Clip Library</button>
      </div>:
      <div className="sb-work" inert={busy?true:undefined}>
        <aside>
          <label>Story angle<textarea rows={5} maxLength={2400} placeholder="What should the audience discover? Describe the opening, focus or ending you have in mind."
            value={settings.angle} onChange={e=>patch({angle:e.target.value})}/></label>
          <label>Story style<select value={settings.style} onChange={e=>patch({style:e.target.value})}>
            {Object.keys(styles).map(s=><option key={s}>{s}</option>)}</select></label>
          <label>Target runtime<input value={settings.runtime} placeholder="Auto · e.g. 2:30 or 150" onChange={e=>patch({runtime:e.target.value})}/></label>
          <label>Script language<select value={settings.language} onChange={e=>patch({language:e.target.value})}>
            {['Match source','English','简体中文','繁體中文','Malay','Tamil'].map(s=><option key={s}>{s}</option>)}</select></label>
          <fieldset><legend>Draft instructions</legend>
            {[['vo','Voice-over'],['graphics','Graphics and supers'],['sound','Music and sound']].map(([k,name])=>
              <label key={k}><input type="checkbox" checked={settings[k]} onChange={e=>patch({[k]:e.target.checked})}/>{name}</label>)}
          </fieldset>
        </aside>
        <div className="sb-pool">
          <div className="sb-line sb-search">
            <Search size={16}/><input aria-label="Search library" type="search" value={query} placeholder="Search quotes, tags or shots" onChange={e=>{search(e.target.value);more(60);}}/>
            <select aria-label="Filter collection" value={filter} onChange={e=>{setFilter(e.target.value);more(60);}}>
              <option value="">All collections</option>
              {groups.map(([group,list])=><optgroup key={group} label={group}>
                {list.map(o=><option key={o.id} value={o.id}>{o.label} ({o.count})</option>)}</optgroup>)}
            </select>
          </div>
          <div className="sb-line sb-tools">
            <label><input type="checkbox" disabled={!all.length} checked={checked} onChange={()=>toggle(all,!checked)}/>Select matches ({all.length})</label>
            <button className="btn sm" aria-pressed={only} onClick={()=>setOnly(!only)}>{only?'Show all':'Selected only'}</button>
            <button className="btn sm" disabled={!chosen.size} onClick={()=>{choose(new Set());setOnly(false);}}>Clear</button>
          </div>
          <div className="sb-list">
            {!visible.length&&<div className="sb-empty">No matching clips</div>}
            {visible.slice(0,limit).map(e=><label className="sb-item" key={e.uid}>
              <input type="checkbox" disabled={!e.valid} aria-label={'Use '+e.clip.label} checked={e.valid&&chosen.has(e.uid)} onChange={ev=>toggle([e],ev.target.checked)}/>
              <span><b>{e.clip.label}</b><small>{e.visual?'B-Roll':shotOf(e.clip)} · {e.asset.name} · {e.valid?range(e,format):'Check clip range'}{e.text?' · Sub '+e.cueTrack:''}{!e.asset.url?' · Offline':''}</small>
                {(e.text||e.clip.description)&&<span dir="auto">{e.text||e.clip.description}</span>}</span>
            </label>)}
            {limit<visible.length&&<button className="btn" onClick={()=>more(limit+60)}>Show more</button>}
          </div>
        </div>
      </div>}
    {(error||stale)&&<div role="alert">{stale?'Your clips changed. Return to Brief to generate a fresh draft.':error}</div>}
    {(draft||entries.length>0)&&<footer className="sb-line">
      {busy?<><b role="status">{status}</b><button className="btn" onClick={cancel}>Cancel</button></>:draft?
        <><div><b>{kept.length} rows · {clock(duration)}{draft.target?' / '+clock(draft.target)+' target':''}</b>
          <small>{draft.notice||'Selected footage only. Existing Story rows stay in place.'}</small></div>
          <button className="btn pri" disabled={!kept.length||!draft.title.trim()||!!stale||lib.readOnly} onClick={append}>Append to Story</button></>:
        <><div><b>{selected.length} selected · {clock(selected.reduce((n,e)=>n+e.clip.out-e.clip.in,0))} available</b>
          <small>Brief, selected dialogue, notes and logs go to {{openai:'OpenAI',anthropic:'Anthropic',deepseek:'DeepSeek'}[provider]||provider}. Multiple paid requests may apply.</small></div>
          <button className="btn pri" disabled={!selected.length||lib.readOnly} onClick={generate}><Sparkles size={15}/>{lib.hasQuoteKey?'Build draft':'Set API key'}</button></>}
    </footer>}
  </dialog>;
}

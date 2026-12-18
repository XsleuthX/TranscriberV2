import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,Scissors,Sparkles,X} from 'lucide-react';
import {types,sizes,profile,framing,fields,planSource,logBatch,logType} from './footage-log.js';
import {cachedScan,scanVideo} from './shot-detection.js';
import {excerpt} from './clip-library.js';
import {findSourceQuotes,interviewLimits} from './clip-search.js';
import ClipReadout from './ClipReadout.jsx';
import './footage-log.css';

function clock(seconds){
  const n=Math.round(seconds);
  return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
}

export function ShotSize({value,onChange,label='Shot size',disabled=false}){
  return <select aria-label={label} disabled={disabled} value={value} onChange={e=>onChange(e.target.value)}>
    <option value="">Unspecified</option>{sizes.map(s=><option key={s}>{s}</option>)}
  </select>;
}
export function LogFields({clip,patch}){
  return <details className="log-fields">
    <summary>Descriptions & collections</summary>
    <label>Description<textarea rows={3} value={clip.description||''} onChange={e=>patch({description:e.target.value})}/></label>
    {Object.entries(fields).map(([key,label])=><label key={key}>{label}
      <input value={clip[key]||''} onChange={e=>patch({[key]:e.target.value})} placeholder="Separate with commas"/>
    </label>)}
  </details>;
}
const instructions={
  Interview:'Find key quotes in the transcript',
  'B-Roll':'Keep one shot for the entire file',
  Archive:'Scan cuts and link overlapping dialogue'
};
function TypeMenu({label,value,change,disabled=false,bulk=false}){
  return <select aria-label={label} value={value} disabled={disabled} onChange={e=>change(e.target.value)}>
    <option value="" disabled={bulk}>{bulk?'Set selected type…':'Choose type…'}</option>
    {types.map(name=><option key={name}>{name}</option>)}
  </select>;
}

export default function FootageLogger({lib,indexes,close,done,ClipEditor,Thumb,initial}){
  const {media,activeAsset,format,pause,apiKey,hasKey,setup,classify,fileFor}=lib;
  const dialog=useRef(null),ctrl=useRef(null);
  const sources=Object.keys(media).filter(k=>media[k].type!=='youtube'&&media[k].mediaKind!=='image');
  const [chosen,choose]=useState(new Set(sources.includes(activeAsset)?[activeAsset]:[]));
  const [drafts,setDrafts]=useState(()=>initial?.map(e=>({...e,selected:true}))||null);
  const [lang,language]=useState('English'),[busy,work]=useState(''),[issue,warn]=useState('');
  const [editing,edit]=useState(null),[limit,more]=useState(48);
  const [topic,setTopic]=useState(''),[count,setCount]=useState(''),[total,setTotal]=useState('');
  const selected=drafts?.filter(d=>d.selected)||[];
  const singleSource=drafts?.every(d=>d.key===drafts[0].key)?drafts[0]?.asset.name:null;
  const eligible=sources.filter(k=>k===activeAsset||profile(media[k])!=='Interview');
  const checked=eligible.filter(k=>chosen.has(k));
  const interview=checked.includes(activeAsset)&&profile(media[activeAsset])==='Interview';
  const [target,setTarget]=useState(null);
  const quotes=selected.filter(e=>logType(e)==='Interview');
  const runtime=quotes.reduce((t,e)=>t+e.clip.out-e.clip.in,0);
  const allReady=checked.length>0&&checked.every(k=>profile(media[k]));
  const pending=selected.filter(e=>!e.logged);
  const usesText=pending.some(e=>logType(e)!=='B-Roll'),usesStills=pending.some(e=>logType(e)!=='Interview');
  const evidence=[usesText?'dialogue':null,usesStills?'one still per visual clip':null].filter(Boolean).join(' and ');
  const batchSize=8;
  useEffect(()=>{
    pause();
    return ()=>ctrl.current?.abort();
  },[]);
  useEffect(()=>{
    if(lib.keyDialog)dialog.current.close();
    else if(!dialog.current.open)dialog.current.showModal();
  },[lib.keyDialog]);
  function toggle(key,on){
    warn('');
    choose(prev=>{const next=new Set(prev);if(on)next.add(key);else next.delete(key);return next;});
  }
  function update(i,patch){
    setDrafts(old=>old.map((e,j)=>j===i?{...e,...patch}:e));
  }
  function cancel(){
    ctrl.current?.abort();ctrl.current=null;work('');
  }
  async function prepare(){
    let goals;
    const items=[];
    if(interview){
      try{goals=interviewLimits(count,total);}catch(e){warn(e.message);return;}
      const source=indexes[activeAsset];
      if(!source.lines.length){warn('Load timed subtitles or transcribe '+media[activeAsset].name+' first.');return;}
      source.lines.forEach((line,index)=>items.push({id:'c'+(index+1),assetKey:activeAsset,index,
        cueId:line.id,text:line.text,start:line.start,end:line.end}));
      if(!lib.hasQuoteKey){lib.setupQuoteKey();return;}
    }
    setTarget(goals);
    const remote=!['localhost','127.0.0.1','[::1]'].includes(location.hostname);
    const needsScan=checked.some(k=>profile(media[k])==='Archive'&&!cachedScan(media[k].url,0,media[k].duration));
    if(remote&&needsScan&&!window.confirm('Archive shot detection temporarily uploads the selected archive files to the app server. Continue?'))return;
    const controller=ctrl.current=new AbortController(),signal=controller.signal;
    warn('');work('Preparing clips…');
    const list=[],errors=[];
    let existing=0;
    try{
      let matches=[];
      if(interview){
        const result=await findSourceQuotes(items,topic.trim()||'Find the strongest standalone interview quotes.',
          prompt=>lib.askForQuotes(prompt,signal),status=>{if(!signal.aborted)work(status);},goals);
        signal.throwIfAborted();
        matches=result.clips;
        if(!matches.length)errors.push('No matching interview quotes. Try a broader topic or longer runtime.');
      }
      for(const key of checked){
        const asset=media[key],index=indexes[key];
        try{
          let cuts;
          if(profile(asset)==='Archive'){
            if(!asset.url||!fileFor(key)||!asset.duration||asset.mediaKind==='audio')throw Error('Link a playable local video.');
            cuts=cachedScan(asset.url,0,asset.duration)??await scanVideo({url:asset.url,file:fileFor(key),start:0,end:asset.duration,
              duration:asset.duration,signal,onProgress:(label,p)=>{if(!signal.aborted)work(asset.name+' · '+label+' '+p+'%');}});
          }
          signal.throwIfAborted();
          const candidates=profile(asset)==='Interview'?
            matches.filter(q=>q.assetKey===key).map(q=>({in:q.in,out:q.out,label:q.label,notes:q.why,shot:'Interview',shotSize:framing(asset)})):
            planSource(asset,index,cuts);
          for(const clip of candidates){
            if(asset.clips.some(c=>Math.abs(c.in-clip.in)<.001&&Math.abs(c.out-clip.out)<.001)){existing++;continue;}
            list.push({asset,index,key,clip,selected:true});
          }
        }catch(e){if(signal.aborted)return;errors.push(asset.name+' — '+e.message);}
      }
      if(existing)errors.push(existing+' matching ranges already saved. Select them in Library to edit their log.');
      if(list.length)setDrafts(list);
      warn(errors.join('  '));
    }catch(e){if(!signal.aborted)warn('Find clips failed. '+e.message);}
    finally{if(!signal.aborted)work('');}
  }
  async function log(){
    if(!hasKey){setup();return;}
    const signal=(ctrl.current=new AbortController()).signal;
    warn('');
    try{
      for(let i=0;i<pending.length;i+=batchSize){
        const part=pending.slice(i,i+batchSize);
        work('Logging '+(i+1)+'–'+(i+part.length)+' of '+pending.length);
        const result=await logBatch(part,lang,apiKey,signal);
        if(signal.aborted)return;
        setDrafts(old=>old.map(e=>result[part.indexOf(e)]||e));
        if(result.some(e=>e.logIssue))warn('Some clips need review. Their original labels were kept.');
      }
    }catch(e){if(!signal.aborted)warn(e.message);}
    finally{if(!signal.aborted)work('');}
  }
  const stop=()=>{if(busy){cancel();return;}close();};
  return <dialog className="cl-ui cl-dialog log-dialog" ref={dialog} onCancel={e=>{e.preventDefault();stop();}} onKeyDown={e=>e.stopPropagation()}>
    <header>
      {drafts&&!initial&&<button className="btn sm" disabled={!!busy} onClick={()=>{setDrafts(null);warn('');more(48);}}><ArrowLeft size={13}/> Sources</button>}
      <strong>{drafts?'Review clips':'Log footage'}</strong>
      <span className="log-sub">{drafts?(singleSource||drafts.length+' clips'):checked.length+' of '+sources.length+' sources selected'}</span>
      <button className="btn sm" disabled={!!busy} aria-label="Close logging" onClick={close}><X size={16}/></button>
    </header>
    {!drafts?<>
      <div className="log-modes">{types.map(t=><div key={t}><strong>{t}</strong>{instructions[t]}</div>)}</div>
      {interview&&<div className="log-brief" onChange={()=>warn('')}>
        <div>
          <label>Interview topic<input aria-label="Interview topic" maxLength={1400} disabled={!!busy} placeholder="e.g. Why he started growing water lilies" value={topic} onChange={e=>setTopic(e.target.value)}/></label>
          <label>Quote count<input type="number" disabled={!!busy} min="1" step="1" placeholder="e.g. 5" value={count} onChange={e=>setCount(e.target.value)}/></label>
          <label>Total runtime<input disabled={!!busy} placeholder="1:30 or 90" value={total} onChange={e=>setTotal(e.target.value)}/></label>
        </div>
        <small>Set a count, runtime or both. Find clips sends only the transcript of {media[activeAsset].name} to {lib.quoteModel}. Charges may apply.</small>
      </div>}
      <div className="log-tools">
        <label className="cl-check"><input type="checkbox" aria-label="Select all sources" disabled={!!busy||!eligible.length}
          checked={!!eligible.length&&checked.length===eligible.length} onChange={e=>choose(new Set(e.target.checked?eligible:[]))}/> Select all</label>
        <TypeMenu label="Set selected type" bulk disabled={!!busy||!checked.length} value="" change={type=>classify(checked,{footageType:type})}/>
      </div>
      <div className="log-scroll">
        <div className="log-column-labels"><span>Source</span><span>Footage type</span><span>Shot size</span></div>
        {!sources.length&&<p className="cl-empty">Add your footage in Media Pool to start logging.</p>}
        {sources.map(key=>{
          const asset=media[key],type=profile(asset),index=indexes[key];
          return <div className="log-source" key={key}>
            <div className="log-choice"><label><input type="checkbox" checked={checked.includes(key)} disabled={!!busy||!eligible.includes(key)} onChange={e=>toggle(key,e.target.checked)}/>
              <span><strong>{asset.name}</strong><small>{key===activeAsset?'Active · ':''}{index.lines.length?'Sub '+index.track+' · '+index.lines.length+' cues':type==='Interview'?'Needs a transcript':'No dialogue loaded'}{!asset.url?' · Offline':''}</small></span>
            </label>
              {!eligible.includes(key)&&<button className="btn sm" disabled={!!busy}
                onClick={()=>{lib.activate(key);toggle(key,true);}}>Make active</button>}
            </div>
            <TypeMenu label={'Footage type for '+asset.name} value={type} disabled={!!busy} change={value=>{classify([key],{footageType:value});toggle(key,!!value);}}/>
            {type==='Archive'?<small>Size per shot</small>:<ShotSize label={'Shot size for '+asset.name} value={framing(asset)}
              disabled={!type||!!busy} onChange={value=>classify([key],{shotSize:value})}/>}
          </div>;
        })}
      </div>
    </>:<>
      <div className="log-tools log-summary">
        <label className="cl-check"><input type="checkbox" aria-label="Select all suggestions" disabled={!!busy}
          checked={!!selected.length&&selected.length===drafts.length}
          onChange={e=>{const selected=e.target.checked;setDrafts(old=>old.map(d=>({...d,selected})));}}/> {selected.length} of {drafts.length} selected</label>
        {quotes.length>0&&<small>
          {quotes.length!==selected.length&&<>{quotes.length} interview {quotes.length===1?'quote':'quotes'} · </>}
          {clock(runtime)}{target?.maxTotal?' / '+clock(target.maxTotal):''}
          {target?.maxCount>quotes.length&&' · Target '+target.maxCount+' quotes'}</small>}
        <select aria-label="Log language" value={lang} disabled={!!busy} onChange={e=>language(e.target.value)}>
          <option>English</option><option value="Simplified Chinese">简体中文</option><option value="Traditional Chinese">繁體中文</option>
        </select>
        <button className="btn sm" disabled={!pending.length||!!busy} onClick={log}><Sparkles size={14}/>{hasKey?'AI log selected':'Set up OpenAI'}</button>
      </div>
      <div className="log-scroll">
        {drafts.slice(0,limit).map((entry,i)=>{
          const {clip,asset,index}=entry,part=excerpt(index,clip);
          const voice=logType(entry)==='Interview';
          return <div className={'log-draft'+(voice?' is-quote':'')} key={i}>
            <input type="checkbox" aria-label={'Select suggestion '+(i+1)} disabled={!!busy} checked={entry.selected} onChange={e=>update(i,{selected:e.target.checked})}/>
            {!voice&&<Thumb asset={asset} clip={clip}/>}
            <ClipReadout source={!singleSource?asset.name:null} speaker={voice?part.speakers.join(' · '):''}
              range={format(asset,clip.in)+' → '+format(asset,clip.out)} text={voice?part.text:''}
              title={clip.label} notes={clip.notes} extra={!voice&&clip.shot!=='B-Roll'?part.text:null} description={clip.description} issue={entry.logIssue}
              tags={[clip.shot,clip.shotSize,...Object.keys(fields).map(k=>clip[k]),entry.logged?'AI logged':''].filter(Boolean)}/>
            <button className="btn sm" disabled={!!busy} onClick={()=>edit(i)}><Scissors size={12}/> Review</button>
          </div>;
        })}
        {limit<drafts.length&&<button className="btn" onClick={()=>more(n=>n+48)}>Show more</button>}
      </div>
    </>}
    {issue&&<div role="alert" className="log-error">{issue}</div>}
    <footer>{busy?<><span role="status">{busy}</span><button className="btn" onClick={cancel}>Cancel</button></>:drafts?
      <><span className="log-sub" title="Optional AI logging uses GPT-4.1 mini">{pending.length?'AI logging sends '+evidence+' to OpenAI · '+Math.ceil(pending.length/batchSize)+(pending.length>batchSize?' requests':' request')+' · Charges may apply.':selected.length?'AI logging complete.':''}</span>
      <button className="btn pri" disabled={!selected.length} onClick={()=>done(selected)}>{initial?'Update library':'Save to library'}</button></>:
      <><span className="log-sub">{!allReady&&checked.length?'Choose a type for each selected source.':'Source settings are saved in the project.'}</span>
      <button className="btn pri" disabled={!allReady} onClick={prepare}>{interview?'Find clips':'Prepare clips'}</button></>}</footer>
    {editing!=null&&<ClipEditor entry={drafts[editing]} format={format} pause={pause} onClose={()=>edit(null)}
      submit="Update clip" onSave={clip=>{
        const old=drafts[editing].clip;
        const changed=old.in!==clip.in||old.out!==clip.out||old.posterTime!==clip.posterTime;
        update(editing,{clip,...(changed?{logged:false,logIssue:''}:{})});edit(null);
      }}/>}
  </dialog>;
}

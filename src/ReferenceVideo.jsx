import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Clapperboard, Copy, Film, Layers, PenLine, Plus, Sparkles, X } from 'lucide-react';
import { groupReferenceRows, buildReferenceRows, details, mediaEstimate, modes, options, validateSettings } from './reference-plan.js';
import { referenceStills, collectCandidates, referenceSnapshot, requestReference } from './reference-media.js';
import { assemblySources } from './ai-assembly.js';
import './reference-video.css';

const icons={reconstruct:Film,template:Copy,rewrite:PenLine,match:Layers};
const time = seconds => {
  const ticks=Math.round(seconds*100);
  return Math.floor(ticks/6000)+':'+String(Math.floor(ticks/100)%60).padStart(2,'0')+
    (ticks%100 ? '.'+String(ticks%100).padStart(2,'0') : '');
};
const eligible = asset => asset.url && !asset.offline && !['audio','image'].includes(asset.mediaKind);

export default function ReferenceVideo({media,activeAsset,apiKey,serverKey,onImport,fileFor,onClose,onApply,
    cueText,cueTime,makeCard,history,readOnly}) {
  const dialog=useRef(), player=useRef(), picker=useRef(), task=useRef(), panel=useRef();
  const videos=Object.entries(media).filter(([,asset])=>eligible(asset));
  const [source,setSource]=useState(()=>videos.find(([id])=>id===activeAsset)?.[0] || videos[0]?.[0] || '');
  const asset=media[source];
  const [loaded,setLoaded]=useState(null);
  const duration=loaded?.url===asset?.url && loaded ? loaded.duration : 0;
  const [mode,setMode]=useState('template'), [detail,setDetail]=useState('detailed');
  const [include,setInclude]=useState(options), [brief,setBrief]=useState(''), [language,setLanguage]=useState('English');
  const [custom,setCustom]=useState(false), [seconds,setSeconds]=useState('180');
  const [selected,setSelected]=useState([]), [key,setKey]=useState('');
  const [status,setStatus]=useState(''), [error,setError]=useState(''), [result,setResult]=useState(null);
  const [feature,setFeature]=useState(false);
  const [stills,setStills]=useState(true);
  const [active,setActive]=useState(0);
  const targets=videos.filter(([id])=>id!==source);
  const busy=!!status;
  const missingKey=!apiKey && !serverKey;
  const target=custom && mode!=='reconstruct' ? Number(seconds) : duration;
  const disabled=readOnly || !duration || !include.length || !(target>0 && target<=7200) ||
    (mode==='rewrite' && !brief.trim()) || (mode==='match' && !selected.length) || (missingKey && !key.trim());
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return ()=>{task.current?.abort(); el.close();};
  },[]);
  function choose(id) {
    setSource(id); setSelected([]); setLoaded(null); setError('');
  }
  function cancel() {
    task.current?.abort();
    task.current=null;
    setStatus('');
    setError('Analysis stopped. No Story changes were made.');
  }
  function seek(index) {
    setActive(index);
    if (player.current) { player.current.pause(); player.current.currentTime=result.plan.beats[index].start; }
  }
  async function analyze() {
    if (task.current || disabled) return;
    const controller=task.current=new AbortController(), signal=controller.signal;
    const progress=message=>{if (!signal.aborted) setStatus(message);};
    const keys=[source,...(mode==='match'?selected:[])];
    const cues=mode==='reconstruct'?assemblySources({media:{[source]:asset}},source,false,cueText,cueTime):[];
    const config={mode,detail,include,brief,feature:feature&&mode!=='reconstruct',language,target,duration,localDialogue:cues.length>0 && include.includes('Dialogue')};
    setError('');
    player.current?.pause();
    try {
      validateSettings(config);
      if (keys.slice(1).some(id=>!targets.some(([k])=>k===id))) throw new Error('A source changed. Select your footage again.');
      const snapshot=referenceSnapshot(media,keys,cueText,cueTime);
      const candidates=await collectCandidates(media,keys.slice(1),cueText,cueTime,signal,progress);
      let {plan,warning}=await requestReference({file:fileFor(source),url:asset.url,key:apiKey||key.trim(),config,candidates,signal,progress});
      signal.throwIfAborted();
      const rows=buildReferenceRows(plan,config,candidates,{key:source,cues},makeCard);
      if(mode==='reconstruct'&&stills){
        try{
          const images=await referenceStills(asset.url,plan.beats,signal,progress);
          images.forEach((image,i)=>{rows[i+1].references=[image];});
          if(images.length<plan.beats.length)warning+=' Some reference frames exceeded the image budget.';
        }catch(e){
          signal.throwIfAborted();
          warning+=' Reference frames unavailable. The timed script is ready.';
        }
      }
      signal.throwIfAborted();
      let length=0;
      const timings=rows.slice(1).map(({cards:[card]})=>{
        const start=length;
        length+=card.sout-card.sin;
        return time(start)+' – '+time(length);
      });
      setResult({plan,warning,rows,snapshot,keys,timings,length});
      setActive(0);
      if (player.current) player.current.currentTime=plan.beats[0].start;
      panel.current.scrollTop=0;
    } catch (e) {
      if (!signal.aborted) setError(e.message || 'Could not analyze this reference.');
    } finally {
      if (task.current===controller) { task.current=null; setStatus(''); }
    }
  }
  function apply() {
    if (readOnly || referenceSnapshot(history.current.media,result.keys,cueText,cueTime)!==result.snapshot)
      return setError('A source or transcript changed. Go back and analyze again before adding this assembly.');
    onApply(groupReferenceRows(result.rows,result.plan.beats));
  }
  const toggle=(list,item)=>list.includes(item)?list.filter(v=>v!==item):[...list,item];
  return <dialog ref={dialog} aria-labelledby="ref-title" className="ref-dialog"
    onCancel={e=>{e.preventDefault(); busy?cancel():onClose();}}>
    <header>
      <span className="ref-icon"><Clapperboard size={21}/></span>
      <div><h2 id="ref-title">Analyze Reference Video</h2>
        <div className="ref-sub">{result?'Review your Story assembly':'Create a Story assembly from a finished edit'}</div>
      </div>
      <span className="ref-model"><Sparkles size={14}/> GPT-6.3 Astra</span>
      <button type="button" className="ref-close" aria-label="Close analysis" onClick={onClose}><X size={19}/></button>
    </header>
    <div className="ref-content" ref={panel}>
      <div className="ref-side">
        <div className="ref-group">
          <div className="ref-line"><label htmlFor="ref-source">Reference video</label>
            {!result && <button className="ref-link" disabled={busy} onClick={()=>picker.current.click()}><Plus size={14}/> Import video</button>}
          </div>
          <input hidden type="file" ref={picker} accept="video/*,.mxf,.mov,.mkv" aria-label="Import reference video"
            onChange={e=>{const file=e.target.files[0];if(file) choose(onImport([file]));e.target.value='';}}/>
          <select id="ref-source" value={source} disabled={busy||!!result} onChange={e=>choose(e.target.value)}>
            <option value="" disabled>Choose a Media Pool video</option>
            {videos.map(([id,a])=><option value={id} key={id}>{a.name}</option>)}
          </select>
          {asset?.url ? <video ref={player} key={asset.url} src={asset.url} controls playsInline preload="metadata"
            onLoadedMetadata={e=>{
              const v=e.currentTarget;
              if (v.videoWidth && Number.isFinite(v.duration) && v.duration>0)
                setLoaded({url:asset.url,duration:v.duration});
              else setError('Choose a video with a readable duration and picture.');
            }}
            onError={()=>{setLoaded(null);setError('Video unavailable. Relink in Media Pool or import a playable MP4.');}}/>
            : <button className="ref-placeholder" disabled={busy||!!result} onClick={()=>picker.current.click()}>
              <Film size={30}/>Import a video to get started<small>Files are added to Media Pool</small>
            </button>}
        </div>
        {result ? <div className="ref-context">
          <b>{modes[mode][0]}</b>
          <p>{result.rows.length-1} beats · {time(result.length)} planned</p>
          <p>Click a time to check the reference. Review cut points and generated wording before editing.</p>
          {result.warning && <p role="alert">{result.warning}</p>}
        </div> : <fieldset disabled={busy}>
          {mode==='reconstruct'&&<label className="ref-line"><input type="checkbox" checked={stills} onChange={e=>setStills(e.target.checked)}/> Include reference frames</label>}
          {mode!=='reconstruct'&&<label>Story structure<select value={feature?'feature':'original'} onChange={e=>setFeature(e.target.value==='feature')}>
            <option value="original">Follow the source</option><option value="feature">Feature story 人物特写</option></select></label>}
          <label>Analysis detail<select value={detail} onChange={e=>setDetail(e.target.value)}>
            {Object.entries(details).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          <div className="ref-pair">
            <label>Target length<select value={custom && mode!=='reconstruct'?'custom':'same'} disabled={mode==='reconstruct'} onChange={e=>setCustom(e.target.value==='custom')}>
              <option value="same">{duration?'Match · '+time(duration):'Match video'}</option><option value="custom">Custom</option>
            </select></label>
            <label>Language<select value={language} onChange={e=>setLanguage(e.target.value)}>
              {['English','简体中文','繁體中文','Bahasa Melayu','Español','Français','Deutsch','日本語','한국어','Same as video'].map(v=><option key={v}>{v}</option>)}
            </select></label>
          </div>
          {custom && mode!=='reconstruct' && <label>Target seconds<input type="number" min="1" max="7200" value={seconds} onChange={e=>setSeconds(e.target.value)}/></label>}
          {missingKey && <label>OpenAI API key<input type="password" autoComplete="off" placeholder="For this dialog only" value={key} onChange={e=>setKey(e.target.value)}/></label>}
          <div className="ref-disclosure">
            {duration>0 && <strong>Est. media input · US${mediaEstimate(duration,detail)}</strong>}
            <p>One sample pass. Actual reads, text, output and extra sources affect cost.</p>
            <p>Transcriber prepares a smaller copy with audio for OpenAI and requests deletion after analysis.</p>
          </div>
        </fieldset>}
      </div>
      {result ? <div className="ref-main">
        <h3>{result.plan.title}</h3>
        {result.plan.beats.map((beat,i)=>{
          const cards=result.rows[i+1].cards, visual=cards[0];
          return <article key={i} className={active===i?'is-active':''}>
            <div className="ref-line"><button className="ref-link" onClick={()=>seek(i)}>Reference · {time(beat.start)} – {time(beat.end)}</button><small>{beat.shot}</small></div>
            {mode!=='reconstruct' && <p className="ref-sub">Story · {result.timings[i]}</p>}
            {result.rows[i+1].references?.map(src=><img key={i} src={src} alt="Reference frame" style={{width:'min(220px,100%)',display:'block',margin:'6px 0'}}/>)}
            {i>0&&beat.continuesRow&&<small>Same story row · </small>}<b>{visual.title}</b><p>{visual.body}</p>
            {cards.slice(1).map(c=><p key={c.id}><b>{c.label}</b> · {c.body}</p>)}
            {visual.notes && <p className="ref-sub" style={{whiteSpace:'pre-line'}}>{visual.notes}</p>}
            {mode==='match' && <small>{visual.assetKey ? media[visual.assetKey]?.name+' · '+time(visual.sin)+' – '+time(visual.sout) : 'Unlinked · footage needed'}</small>}
          </article>;
        })}
      </div> : <fieldset disabled={busy} className="ref-main">
        <fieldset><legend>What would you like to create?</legend>
          <div className="ref-grid">{Object.entries(modes).map(([id,[title,hint]])=>{
            const Icon=icons[id];
            return <label key={id} className={'ref-mode '+(mode===id?'selected':'')}>
              <input type="radio" name="reference-mode" checked={mode===id} onChange={()=>{setMode(id);setError('');}}/>
              <Icon size={18}/><b>{title}</b><small>{hint}</small>
              {mode===id && <Check className="ref-check" size={16}/>}
            </label>;
          })}</div>
        </fieldset>
        {mode==='match' && <fieldset><legend>Choose source footage</legend>
          <div className="ref-sources">
            {!targets.length && <p>Import more footage in Media Pool to match it to this reference.</p>}
            {targets.map(([id,a])=><label key={id}><input type="checkbox" checked={selected.includes(id)}
              disabled={selected.length>=5&&!selected.includes(id)} onChange={()=>setSelected(toggle(selected,id))}/>{a.name}</label>)}
          </div>
          <small>Share Sub A transcripts and up to six sample frames per video with OpenAI. Select up to five sources. Matched clip lengths follow the footage.</small>
        </fieldset>}
        <fieldset><legend>Include in the script</legend>
          <div className="ref-checks">{options.map(name=><label key={name}>
            <input type="checkbox" checked={include.includes(name)} onChange={()=>setInclude(toggle(include,name))}/>{name}
          </label>)}</div>
          {!include.length && <small>Choose at least one element.</small>}
        </fieldset>
        <label>Editorial brief {mode!=='rewrite' && <small> · Optional</small>}
          <textarea placeholder={mode==='rewrite'?'Describe your new subject, audience and angle…':'E.g. Keep the opening hook, interview rhythm and natural sound breaks.'}
            rows={3} maxLength={4000} value={brief} onChange={e=>setBrief(e.target.value)}/>
        </label>
      </fieldset>}
    </div>
    <footer>
      <div className="ref-feedback" role={error?'alert':'status'}>{error || status || (result?'Adds a new section and keeps existing cards.':'Preview before adding to Story.')}</div>
      {result ? <><button className="ref-secondary" onClick={()=>{setError('');setResult(null);panel.current.scrollTop=0;}}><ArrowLeft size={15}/> Back</button>
        <button className="ref-primary" disabled={readOnly} onClick={apply}><Plus size={16}/> Add to Story</button></>
        : <><button className="ref-secondary" onClick={busy?cancel:onClose}>{busy?'Stop analysis':'Cancel'}</button>
          <button className="ref-primary" disabled={disabled||busy} onClick={analyze}><Sparkles size={16}/>{busy?'Analyzing…':'Analyze video'}</button></>}
    </footer>
  </dialog>;
}

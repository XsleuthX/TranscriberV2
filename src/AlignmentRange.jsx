import React,{useEffect,useMemo,useRef,useState} from 'react';
import {cueWindows} from './alignment-selection.js';
import './alignment-range.css';

export default function AlignmentRange({pcm,samples,track,cues,time,text,format,duration,url,audioOnly,mediaName,initial,onClose,onStart}){
  const dialog=useRef(null), player=useRef(null), bar=useRef(null);
  const [cachedAudio,setCachedAudio]=useState(null);
  // Saved projects can have 16 kHz mono audio even before video is relinked.
  useEffect(()=>{
    if(url || !pcm?.byteLength)return;
    const head=new DataView(new ArrayBuffer(44));
    const label=(i,str)=>[...str].forEach((c,k)=>head.setUint8(i+k,c.charCodeAt(0)));
    label(0,'RIFF');label(8,'WAVEfmt ');label(36,'data');
    for(const [i,n] of [[4,36+pcm.byteLength],[16,16],[24,16000],[28,32000],[40,pcm.byteLength]])head.setUint32(i,n,true);
    for(const [i,n] of [[20,1],[22,1],[32,2],[34,16]])head.setUint16(i,n,true);
    const src=URL.createObjectURL(new Blob([head,pcm],{type:'audio/wav'}));
    setCachedAudio(src);
    return ()=>URL.revokeObjectURL(src);
  },[pcm,url]);
  const waveform=useMemo(()=>{
    const a=samples || (pcm && new Int16Array(pcm));
    if(!a?.length)return '';
    const peaks=[];
    for(let i=0;i<360;i++){
      const end=Math.floor(a.length*(i+1)/360);
      let peak=0;
      for(let j=Math.floor(a.length*i/360);j<end;j+=Math.max(1,Math.floor(a.length/180000)))peak=Math.max(peak,Math.abs(a[j]));
      peaks.push(peak);
    }
    const scale=13/(Math.max(...peaks)||1);
    return peaks.map((v,i)=>'M'+i+' '+(16-v*scale)+'v'+Math.max(1,2*v*scale)).join(' ');
  },[samples,pcm]);
  const times=useMemo(()=>cues.map(time),[cues,time]);
  const [mode,modeTo]=useState('Cues'), [query,search]=useState('');
  const [checked,setChecked]=useState(()=>new Set(initial>=0 && times[initial]?[initial]:[]));
  const [bounds,setBounds]=useState({from:0,to:duration});
  const [clock,setClock]=useState(0);
  useEffect(()=>{const d=dialog.current;d.showModal();return ()=>d.close();},[]);
  const visible=useMemo(()=>cues.map((c,i)=>i).filter(i=>!query || (i+1+' '+text(cues[i])).toLowerCase().includes(query.toLowerCase())),[query,cues,text]);
  const byVideo=mode==='Video range';
  const selected=byVideo ? new Set(times.flatMap((t,i)=>t.end>bounds.from && t.start<bounds.to?[i]:[])) : checked;
  const total=selected.size;
  function jump(t) {
    if(player.current) player.current.currentTime=t;
    setClock(t);
  }
  function change(edge,n) {
    if(!Number.isFinite(n))return;
    const value=edge==='from'?Math.max(0,Math.min(bounds.to-.04,n)):Math.min(duration,Math.max(bounds.from+.04,n));
    setBounds({...bounds,[edge]:value});
    player.current?.pause();
    jump(value);
  }
  function selectAll(){
    const next=new Set(checked);
    for(const i of visible)next.add(i);
    setChecked(next);
  }
  const windows=()=>cueWindows(times,selected,duration,byVideo?bounds:null);
  let problem='';
  try{windows();}catch(e){problem=e.message;}
  const percent=t=>100*t/duration+'%';
  return <dialog ref={dialog} className="alignment-range" aria-label="Re-align subtitles" onCancel={onClose}>
    <header><div><strong>Re-align Sub {track}</strong><div title={mediaName}>{mediaName}</div></div>
      <button className="btn" aria-label="Close range selection" onClick={onClose}>×</button></header>
    <nav>{['Cues','Video range'].map(m=><button key={m} aria-pressed={mode===m}
      onClick={()=>{player.current?.pause();modeTo(m);}}>{m}</button>)}</nav>
    {!byVideo ? <>
      <div className="ar-search"><input type="search" placeholder="Find a cue" aria-label="Find a cue" value={query} onChange={e=>search(e.target.value)}/>
        <button className="btn" onClick={selectAll}>{query?'Select matches':'Select all'}</button>
        <button className="btn" onClick={()=>setChecked(new Set())}>Clear</button></div>
      <div className="ar-list">{visible.map(i=><label key={i} data-checked={checked.has(i)}>
        <input type="checkbox" aria-label={'Cue '+(i+1)} checked={checked.has(i)} onChange={e=>{
          const next=new Set(checked);e.target.checked?next.add(i):next.delete(i);setChecked(next);
        }}/><span>{i+1}</span><time>{format(times[i].start)}<br/>{format(times[i].end)}</time><span>{text(cues[i])||'Empty cue'}</span>
      </label>)}{!visible.length && <p>No matching cues</p>}</div>
    </> : <div className="ar-video">
      {(url || cachedAudio) && <video className={audioOnly || !url?'sound':''} src={url || cachedAudio} ref={player} controls preload="metadata"
        onTimeUpdate={e=>setClock(e.currentTarget.currentTime)} />}
      <div className="ar-screen">{format(clock)}</div>
      <div className="ar-bar" ref={bar} onPointerDown={e=>{
        if(e.target!==e.currentTarget)return;
        const rect=bar.current.getBoundingClientRect();
        jump(duration*(e.clientX-rect.left)/rect.width);
      }}>
        <div style={{left:percent(bounds.from),right:percent(duration-bounds.to)}}/>
        {waveform && <svg aria-hidden="true" viewBox="0 0 360 32" preserveAspectRatio="none"><path d={waveform} stroke="#5375ad" strokeWidth=".65"/></svg>}
        <i style={{left:percent(clock)}}/>
        {['from','to'].map((edge,i)=><input type="range" key={edge} min={0} max={duration} step="any"
          aria-label={i?'Out point':'In point'} value={bounds[edge]} onChange={e=>change(edge,Number(e.target.value))}/>)}
      </div>
      <div className="ar-fields">{['from','to'].map((edge,i)=><div key={edge}>
        <button className="btn" onClick={()=>change(edge,clock)} title="Use current playback time">{i?'Set Out':'Set In'}</button>
        <input title="Seconds" className="ar-time" key={bounds[edge]} aria-label={i?'Out seconds':'In seconds'}
          type="number" step="0.04" min="0" max={duration} defaultValue={Number(bounds[edge].toFixed(3))}
          onBlur={e=>{if(e.target.value!=="" && Number(e.target.value)!==Number(bounds[edge].toFixed(3)))change(edge,e.target.valueAsNumber);e.target.value=Number(bounds[edge].toFixed(3));}}
          onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>
        <span>{format(bounds[edge])}</span>
      </div>)}</div>
    </div>}
    <footer><span>{problem || total+' cue'+(total===1?'':'s')+' selected'}</span>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn pri" disabled={!total || !!problem} onClick={()=>onStart(windows())}>Re-align selected cues</button></footer>
  </dialog>;
}

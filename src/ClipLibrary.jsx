import FootageLogger,{ShotSize,LogFields} from './FootageLogger.jsx';
import {profile,framing,collections,collectionOptions} from './footage-log.js';
import {shotRanges,scanVideo,cachedScan} from './shot-detection.js';
import React,{useState,useMemo,useEffect,useRef} from 'react';
import {Star,Play,Clapperboard,X,Search,Plus,ChevronLeft,ChevronRight,Scissors,Sparkles,GripVertical} from 'lucide-react';
import {shotLabels} from './story-cards.js';
import {parseStoryTimecode} from './story-range.js';
import {dragType,entryKey,excerpt,sourceIndex,storyTargets,shotOf,tagsOf,validRange,searchable,windows,visualMatches} from './clip-library.js';
import {displayFrame,searchFrames} from './clip-frames.js';
import './clip-library.css';

function DisplayFrame({surface}){
  const ref=useRef(null);
  useEffect(()=>{ref.current.getContext('2d').drawImage(surface,0,0);},[surface]);
  return <canvas ref={ref} width={surface.width} height={surface.height} title="Iconik preview · display only"/>;
}

function Thumb({asset,clip}){
  const ref=useRef(null);
  const [image,set]=useState(null);
  useEffect(()=>{
    set(null);
    if(!asset.url||asset.mediaKind==='audio'||asset.mediaKind==='image')return;
    let live=true;
    const observer=new IntersectionObserver(entries=>{
      if(!entries[0].isIntersecting)return;
      observer.disconnect();
      displayFrame(asset.url,clip).then(img=>{if(live)set(img);});
    });
    observer.observe(ref.current);
    return ()=>{live=false;observer.disconnect();};
  },[clip.in,clip.out,clip.posterTime,asset.url,asset.mediaKind]);
  return <div className={asset.url?"cl-thumb":"cl-thumb offline"} ref={ref}>
    {asset.mediaKind==="image"&&asset.url?<img src={asset.url} alt=""/>:typeof image==="string"?<img alt="" src={image}/>:image?<DisplayFrame surface={image}/>:<Clapperboard size={20}/>}
    <span>{(clip.out-clip.in).toFixed(1)}s</span>
  </div>;
}

export function Destination({rows,value,onChange}){
  return <select aria-label="Story destination" value={value} onChange={e=>onChange(e.target.value)}>
    <option value="new">New row per clip</option>
    {storyTargets(rows).map((row,i)=><option key={row.id} value={row.id}>
      {'Row '+(i+1)+' · '+String(row.label||row.cards[0]?.title||row.cards[0]?.body||'Empty').slice(0,40)}
    </option>)}
  </select>;
}

function ClipTimecode({name,value,display,offset,min,max,change}){
  const [typed,type]=useState(null);
  const drag=useRef(null);
  const fps=25;
  const frames=t=>Math.floor(t*fps+1e-6);
  function step(frame){
    const time=Math.max(Math.ceil(min*fps-1e-6),Math.min(frames(max),frame))/fps;
    type(null);
    change(time);
  }
  return <input type="text" aria-label={name+' timecode'} spellCheck={false}
    title="Drag left or right by frame · Shift for seconds · Click to type HH:MM:SS:FF"
    placeholder="HH:MM:SS:FF" value={typed??display}
    onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX,frame:frames(value),moved:false};
    }}
    onPointerMove={e=>{
      const d=drag.current;
      if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return;
      const dx=e.clientX-d.x;
      if(!d.moved&&Math.abs(dx)<3)return;
      if(!d.moved){e.currentTarget.blur();window.getSelection()?.removeAllRanges();d.moved=true;}
      const next=d.frame+Math.round(dx/3)*(e.shiftKey?fps:1);
      if(next!==d.last){d.last=next;step(next);}
    }}
    onPointerUp={e=>{
      if(drag.current&&!drag.current.moved){e.currentTarget.focus();e.currentTarget.select();}
      drag.current=null;
    }}
    onLostPointerCapture={()=>{drag.current=null;}}
    onChange={e=>{
      type(e.target.value);
      const seconds=parseStoryTimecode(e.target.value,offset,fps);
      change(seconds==null?'':Math.round(seconds*fps)/fps);
    }}
    onBlur={()=>type(null)}
    onKeyDown={e=>{
      if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        e.preventDefault();
        step(frames(value)+(e.key==='ArrowUp'?1:-1)*(e.shiftKey?fps:1));
      }
    }}/>;
}

export function ClipEditor({entry,format,onClose,onSave,submit='Save changes',pause}){
  const {asset,clip,index}=entry;
  const [draft,set]=useState(()=>({...clip,shotSize:framing(clip)||(profile(asset)!=='Archive'?framing(asset):'')})),[issue,warn]=useState('');
  const dialog=useRef(null),monitor=useRef(null),raf=useRef(0);
  const patch=part=>set(d=>({...d,...part}));
  const valid=validRange(draft,index.duration);
  const {text,speakers}=valid?excerpt(index,draft):{};
  useEffect(()=>{
    pause();
    dialog.current.showModal();
    return ()=>cancelAnimationFrame(raf.current);
  },[]);
  function jump(time){
    const v=monitor.current;
    if(v){v.pause();v.currentTime=time;}
  }
  function play(){
    const v=monitor.current;
    if(!v)return;
    if(!v.paused){v.pause();return;}
    v.currentTime=draft.in;
    const tick=()=>{
      if(v.currentTime>=draft.out){v.pause();v.currentTime=draft.out;return;}
      if(!v.paused)raf.current=requestAnimationFrame(tick);
    };
    v.play().then(tick).catch(e=>{if(e.name!=='AbortError')warn('Unable to play this source. Relink it in Media Pool.');});
  }
  const offset=parseStoryTimecode(format(asset,0))??0;
  const edge=(field,name)=><div className="cl-edge">
    <label>{name}<ClipTimecode name={name} value={draft[field]} display={draft[field]===''?'':format(asset,draft[field])} offset={offset}
      min={field==='out'&&Number.isFinite(draft.in)?draft.in+.04:0}
      max={field==='in'&&Number.isFinite(draft.out)?draft.out-.04:index.duration}
      change={time=>{patch({[field]:time});if(Number.isFinite(time)&&time>=0&&time<=index.duration)jump(time);}}/></label>
    <button className="btn sm" disabled={!asset.url} onClick={()=>{const v=monitor.current;if(v){v.pause();patch({[field]:Math.floor(v.currentTime*25+1e-6)/25});}}}>Set {name}</button>
  </div>;
  return <dialog className="cl-dialog cl-ui" ref={dialog} onCancel={onClose} onKeyDown={e=>e.stopPropagation()}>
    <header><strong>Review clip</strong><span className="cl-fade">{asset.name}</span><button className="btn" aria-label="Close review" onClick={onClose}><X size={15}/></button></header>
    <div className="cl-editor">
      <div>
        {asset.url?<video ref={monitor} controls playsInline src={asset.url} onLoadedMetadata={()=>jump(clip.in)}
          onPause={()=>cancelAnimationFrame(raf.current)} onError={()=>warn('Cannot play this media. Check the source in Media Pool.')}/>:
          <div className="cl-offline">Relink the source in Media Pool for playback.</div>}
        <div className="cl-actions"><button className="btn sm" disabled={!asset.url||!valid} onClick={play}><Play size={12}/> Play range</button>
          {valid?<span className="cl-time">{format(asset,draft.in)} → {format(asset,draft.out)} · {(draft.out-draft.in).toFixed(2)}s</span>:
          <span role="alert">Set In before Out within {index.duration.toFixed(2)}s.</span>}</div>
        <div className="cl-trims">{edge('in','In')}{edge('out','Out')}</div>
        <small className="cl-fade">Drag by frame · Shift-drag by second · Click to type HH:MM:SS:FF</small>
        {asset.url&&asset.mediaKind!=='audio'&&asset.mediaKind!=='image'&&clip.shot!=='Interview'&&
          <div className="cl-actions">
            <button className="btn sm" disabled={!valid} onClick={()=>{
              const v=monitor.current;if(!v)return;
              v.pause();
              if(v.currentTime<draft.in||v.currentTime>=draft.out){warn('Choose a frame inside the clip.');return;}
              warn('');patch({posterTime:v.currentTime});
            }}>Use current frame for AI</button>
            {Number.isFinite(draft.posterTime)&&draft.posterTime>=draft.in&&draft.posterTime<draft.out&&
              <button className="btn sm" onClick={()=>patch({posterTime:null})}>{format(asset,draft.posterTime)} · Reset</button>}
          </div>}
        {issue&&<p role="alert">{issue}</p>}
        <div className="cl-excerpt">{speakers?.length>0&&<strong>{speakers.join(' · ')}<br/></strong>}{text||'No dialogue in this range'}</div>
      </div>
      <div className="cl-fields">
        {submit==="Save changes"&&<small>Changes affect the library and source export. Existing Story cuts keep their own edits.</small>}
        <label>Clip title<input value={draft.label} onChange={e=>patch({label:e.target.value})}/></label>
        <label>Story category<select value={shotOf(draft)} onChange={e=>patch({shot:e.target.value})}>{shotLabels.map(label=><option key={label}>{label}</option>)}</select></label>
        <label>Shot size<ShotSize value={framing(draft)} onChange={shotSize=>patch({shotSize})}/></label>
        <LogFields clip={draft} patch={patch}/>
        <label>Tags<input value={draft.tags||''} placeholder="Topic, location, scene" onChange={e=>patch({tags:e.target.value})}/></label>
        <label>Producer notes<textarea rows="4" value={draft.notes||''} onChange={e=>patch({notes:e.target.value})}/></label>
        <label className="cl-check"><input type="checkbox" checked={!!draft.favorite} onChange={e=>patch({favorite:e.target.checked})}/> Favorite</label>
      </div>
    </div>
    <footer><button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn pri" disabled={!valid||!draft.label?.trim()} onClick={()=>onSave({...draft,label:draft.label.trim(),tags:tagsOf(draft).join(', ')})}>{submit}</button></footer>
  </dialog>;
}

export function useSources(media,track,text,time){
  return useMemo(()=>Object.fromEntries(Object.entries(media).map(([key,asset])=>[key,sourceIndex(asset,track,text,time)])),[media,track,text,time]);
}


function Visuals({lib,asset,index,inspect,save}){
  const {activeAsset:key,format,tlSel,apiKey,hasKey,setup,file}=lib;
  const start=tlSel?.start??0,end=Math.min(index.duration,tlSel?.end??index.duration);
  const [cuts,setCuts]=useState(()=>cachedScan(asset.url,start,end));
  const whole=profile(asset)==='B-Roll';
  const [mode,setMode]=useState(whole?'whole':cuts?'shots':'intervals');
  const [level,setLevel]=useState('balanced');
  const [step,interval]=useState(5),[page,go]=useState(0),[brief,write]=useState('');
  const [matches,show]=useState(null),[error,warn]=useState(''),[progress,report]=useState(null);
  const [picks,pick]=useState(new Map());
  const controller=useRef(null);
  const detected=mode==='shots';
  const ranges=useMemo(()=>cuts?shotRanges(start,end,cuts,level):[],[start,end,cuts,level]);
  const count=whole?1:detected?ranges.length:Math.max(1,Math.ceil((end-start-.03999)/step));
  const pages=Math.ceil(count/24),current=Math.max(0,Math.min(pages-1,page));
  const frames=(whole?[{in:start,out:end,label:asset.name,id:'frame0'}]:detected?ranges.slice(current*24,current*24+24):windows(start,end,step,current))
    .map(frame=>({...frame,shot:profile(asset)||'B-Roll',shotSize:framing(asset)}));
  const visible=matches||frames;
  const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const saved=clip=>asset.clips.some(c=>Math.abs(c.in-clip.in)<.001&&Math.abs(c.out-clip.out)<.001);
  const selected=[...picks.values()].filter(c=>!saved(c));
  const available=visible.filter(c=>!saved(c));
  const checked=available.length>0&&available.every(c=>picks.has(c.id));
  function choose(clips,on){
    pick(old=>{
      const next=new Map(old);
      for(const c of clips)if(on)next.set(c.id,c);else next.delete(c.id);
      return next;
    });
  }
  function saveShots(clips){
    const sorted=clips.slice().sort((a,b)=>a.in-b.in);
    if(save(sorted.map(clip=>({key,clip,index}))))choose(clips,false);
  }
  function reset(){
    controller.current?.abort();controller.current=null;report(null);show(null);warn('');
  }
  function changeView(next){
    reset();go(0);setMode(next);pick(new Map());
  }
  useEffect(()=>()=>controller.current?.abort(),[]);
  if(!asset.url||['audio','image'].includes(asset.mediaKind)||!frames.length)
    return <p className="cl-empty">Open a linked video in Media Pool to browse shots.</p>;
  async function run(kind){
    if(kind==='ai'&&!hasKey){setup();return;}
    if(kind==='scan'&&!local&&!window.confirm('Detect shots uploads the full file to this app’s server for temporary processing, including when only a range is selected. Continue?'))return;
    reset();
    const ctrl=new AbortController();controller.current=ctrl;
    const signal=ctrl.signal;
    const onProgress=(label,percent)=>{if(!signal.aborted)report({label,percent});};
    try{
      if(kind==='scan'){
        onProgress('Preparing video',0);
        const result=await scanVideo({url:asset.url,file,start,end,duration:index.duration,signal,onProgress});
        if(!signal.aborted){setCuts(result);setMode('shots');go(0);pick(new Map());}
      }else{
        onProgress('Finding matches');
        const result=await searchFrames(asset.url,frames,brief,apiKey,signal);
        if(!signal.aborted)show(visualMatches(result,frames));
      }
    }catch(e){if(!signal.aborted)warn(e.message);}
    finally{if(!signal.aborted){report(null);controller.current=null;}}
  }
  const flip=n=>{reset();go(n);};
  return <>
    <div className="cl-actions cl-scan">
      {whole?<strong>Single B-Roll shot</strong>:detected?<button className="btn sm" onClick={()=>changeView('intervals')}>Intervals</button>:
        <button className="btn sm pri" disabled={!!progress} onClick={()=>cuts?changeView('shots'):run('scan')}>
          <Scissors size={13}/>{cuts?'Show shots':'Detect shots'}
        </button>}
      {!whole&&(detected?<select aria-label="Cut sensitivity" value={level} onChange={e=>{changeView('shots');setLevel(e.target.value);}}>
        <option value="fewer">Fewer cuts</option><option value="balanced">Balanced</option><option value="more">More cuts</option>
      </select>:<select value={step} aria-label="Sample interval" onChange={e=>{changeView('intervals');interval(+e.target.value);}}>
        {[2,5,10,30,60].map(n=><option key={n} value={n}>Every {n}s</option>)}
      </select>)}
      {!whole&&<strong>{count} {detected?(count===1?'shot':'shots'):'samples'}</strong>}
      <span className="cl-time">{format(asset,start)} – {format(asset,end)}</span>
      {pages>1&&<div className="cl-row">
        <button className="btn sm" aria-label="Previous shots" disabled={!current} onClick={()=>flip(current-1)}><ChevronLeft size={14}/></button>
        {current+1} / {pages}
        <button className="btn sm" aria-label="Next shots" disabled={current+1>=pages} onClick={()=>flip(current+1)}><ChevronRight size={14}/></button>
      </div>}
    </div>
    {progress?<div className="cl-actions" role="status">
      <progress value={progress.percent} max="100"/>{progress.label} {progress.percent!=null?progress.percent+'%':''}
      <button className="btn sm" onClick={reset}>Cancel</button>
    </div>:<>
      <div className="cl-actions">
        <input className="cl-query" aria-label="Describe shots" value={brief} onChange={e=>{write(e.target.value);reset();}} placeholder="e.g. Wide shots of a lotus pond"/>
        <button className="btn sm" disabled={!brief.trim()} onClick={()=>run('ai')}><Sparkles size={13}/>Find shots</button>
        {matches&&<button className="btn sm" onClick={reset}>Show all</button>}
      </div>
      <div className="cl-tip" role="status">{error||(matches?'Found '+matches.length+' possible matches. Review the cuts before saving.':
        (whole?'One clip covers the source or marked range.':detected?(count===1?'No cuts found. Try More cuts.':'Review detected cuts before saving.'):
        local?'Detect shots runs locally.':'Detect shots uses the app server.')+
        ' Find shots sends up to '+frames.length+' stills to OpenAI. API charges may apply.')}</div>
    </>}
    <div key={mode+current+level+step+!!matches} className="cl-grid cl-shots">{visible.map(clip=><article key={clip.id} data-picked={picks.has(clip.id)&&!saved(clip)}>
      <div className="cl-controls">{saved(clip)?<span className="cl-saved">Saved</span>:
        <input type="checkbox" aria-label={'Select '+clip.label} checked={picks.has(clip.id)} onChange={e=>choose([clip],e.target.checked)}/>}</div>
      <button className="cl-open" title="Locate on timeline" onClick={()=>lib.select({key,clip},true)}><Thumb {...{asset,clip}}/>
        <strong>{clip.label}</strong><small className="cl-time">{format(asset,clip.in)} → {format(asset,clip.out)}</small></button>
      <div className="cl-row">
        <button className="btn sm" onClick={()=>inspect({asset,index,key,clip})}><Play size={12}/> Review</button>
        <button className="btn sm" disabled={saved(clip)} onClick={()=>saveShots([clip])}><Plus size={12}/> Save clip</button>
      </div>
    </article>)}</div>
    <footer>
      <label className="cl-check"><input type="checkbox" disabled={!available.length} checked={checked} onChange={()=>choose(available,!checked)}/> Select page</label>
      {selected.length>0&&<button className="btn sm" onClick={()=>pick(new Map())}>Clear selection</button>}
      <button className="btn pri" disabled={!selected.length} onClick={()=>saveShots(selected)}>Save selected{selected.length?' ('+selected.length+')':''}</button>
    </footer>
  </>;
}
const windowKey = 'transcriber.clipLibraryBounds';
function fitLibrary(box, parent) {
  const w = parent.clientWidth, h = parent.clientHeight;
  const width = Math.min(w-12, Math.max(330, box?.width ?? 432));
  const height = Math.min(h-12, Math.max(340, box?.height ?? Math.min(680,h-190)));
  return {width,height,left:Math.max(6,Math.min(w-width-6,box?.left ?? w-width-40)),
    top:Math.max(6,Math.min(h-height-6,box?.top ?? 128))};
}

export function ClipLibraryWindow({lib,draggable,close}) {
  const panel=useRef(null), gesture=useRef(null);
  const [box,place]=useState(null);
  React.useLayoutEffect(()=>{
    const parent=panel.current.parentElement;
    let saved;
    try {
      const value=JSON.parse(localStorage.getItem(windowKey));
      if (['width','height','left','top'].every(k=>Number.isFinite(value?.[k]))) saved=value;
    } catch { /* Storage is optional. */ }
    place(fitLibrary(saved,parent));
    const observer=new ResizeObserver(()=>place(current=>fitLibrary(current,parent)));
    observer.observe(parent);
    return ()=>observer.disconnect();
  },[]);
  function move(start,dx,dy,resize) {
    const next=resize ? {...start,width:start.width+dx,height:start.height+dy}
      : {...start,left:start.left+dx,top:start.top+dy};
    place(fitLibrary(next,panel.current.parentElement));
  }
  function remember(){
    try { localStorage.setItem(windowKey,JSON.stringify(box)); } catch { /* Private browsing. */ }
  }
  function handle(resize) {
    return {
      onPointerDown(e){
        if(e.button!==0 || e.target.closest('button'))return;
        const parent=panel.current.parentElement;
        gesture.current={x:e.clientX,y:e.clientY,box,scale:parent.getBoundingClientRect().width/parent.offsetWidth};
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e){
        const g=gesture.current;
        if(!g || !e.currentTarget.hasPointerCapture(e.pointerId))return;
        move(g.box,(e.clientX-g.x)/g.scale,(e.clientY-g.y)/g.scale,resize);
      },
      onLostPointerCapture(){gesture.current=null;remember();},
      onKeyDown(e){
        if(e.target!==e.currentTarget || !e.key.startsWith('Arrow'))return;
        e.preventDefault();e.stopPropagation();
        move(box,e.key==='ArrowLeft'?-12:e.key==='ArrowRight'?12:0,e.key==='ArrowUp'?-12:e.key==='ArrowDown'?12:0,resize);
      },
      onKeyUp(e){if(e.key.startsWith('Arrow'))remember();}
    };
  }
  return <aside ref={panel} className="cl-window" role="dialog" aria-label="Clip library" style={box}
    onDragStart={e=>{if(e.target.closest('article[draggable=true]'))panel.current.classList.add('cl-dropping');}}
    onDragEnd={()=>panel.current.classList.remove('cl-dropping')}
    onKeyDown={e=>{if(e.key==='Escape'&&!e.target.closest('dialog')){e.stopPropagation();close();}}}>
    <ClipLibrary pool lib={lib} draggable={draggable} moveHandle={handle(false)} close={close}/>
    <div className="cl-resize" tabIndex={0} role="group" aria-label="Resize clip library" title="Drag or use arrow keys to resize" {...handle(true)}/>
  </aside>;
}

export default function ClipLibrary({lib,children,expanded,expand,pool=false,moveHandle,draggable=false,picker=false,close}){
  const {media,activeAsset,track,text,time,format,rows,send,change,save,select,selClip,pause}=lib;
  const [logging,log]=useState(null),[extra,combine]=useState([]);
  const [tab,switchTo]=useState('Library'),[query,search]=useState(''),[scope,source]=useState(''),[facet,filter]=useState('');
  const [selected,pick]=useState(new Set()),[editing,inspect]=useState(null),[target,dest]=useState('new'),[limit,more]=useState(48);
  const indexes=useSources(media,track,text,time);
  const transcript=tab==='Transcript';
  const entries=useMemo(()=>Object.entries(media).flatMap(([key,asset])=>{
    const index=indexes[key];
    if(transcript&&profile(asset)==='B-Roll')return [];
    const list=transcript?index.lines.map(line=>({id:line.id,label:line.text.slice(0,80),in:line.start,out:line.end,shot:profile(asset)||'Interview',shotSize:framing(asset)})):asset.clips||[];
    return list.map(clip=>{
      const part=profile(asset)==='B-Roll'?{speakers:[],text:''}:excerpt(index,clip);
      const buckets=collections(clip,part,asset);
      return {key,asset,index,clip,uid:entryKey(key,clip.id),...part,buckets,
        hay:searchable([clip.label,clip.description,clip.notes,asset.name,part.text,...buckets.map(b=>b.label)].join(' '))};
    });
  }),[media,indexes,transcript]);
  const facets=useMemo(()=>collectionOptions(entries),[entries]);
  const selectedFilters=[...extra,facet].filter(Boolean);
  const results=useMemo(()=>{
    const terms=searchable(query).split(' ');
    return entries.filter(e=>(!scope||scope===e.key)&&[...extra,facet].every(f=>!f||e.buckets.some(b=>b.id===f))&&terms.every(t=>e.hay.includes(t)));
  },[entries,scope,query,extra,facet]);
  const picked=results.filter(e=>selected.has(e.uid));
  const toggle=uid=>pick(old=>{const n=new Set(old);if(n.has(uid))n.delete(uid);else n.add(uid);return n;});
  function reset(){combine([]);search('');source('');filter('');pick(new Set());more(48);}
  function navigate(name){switchTo(name);reset();}
  const destination=storyTargets(rows).some(r=>r.id===target)?target:'new';
  const canJoin=transcript&&picked.length>1&&picked.every(e=>e.key===picked[0].key);
  return <section className="cl-lib cl-ui" aria-label="Clip library">
    <header {...moveHandle} tabIndex={moveHandle?0:undefined} title={moveHandle?'Drag or use arrow keys to move':undefined}>
      {moveHandle&&<GripVertical size={16}/>}
      <strong>Clip library</strong>
      {!pool&&!picker&&<nav>{['Library','Collections','Transcript','Visuals','Export order'].map(name=>
        <button key={name} aria-pressed={name===tab} onClick={()=>navigate(name)}>{name}</button>)}</nav>}
      {!picker&&<div className="cl-tools">
      {!pool&&<button className="btn sm pri" disabled={lib.readOnly} onClick={()=>log({})}><Clapperboard size={13}/> Log footage</button>}
      {!picker&&tab==='Library'&&lib.openBuilder&&<button className="btn sm" disabled={lib.readOnly||lib.builderBusy}
        onClick={()=>lib.openBuilder(picked.map(e=>e.uid))}><Sparkles size={13}/> Story Builder</button>}
      </div>}
      {(!pool||moveHandle) && (picker||moveHandle?<button className="btn sm" aria-label="Close clip library" onClick={close}><X size={15}/></button>:
        <button className="btn sm" aria-pressed={expanded} onClick={()=>expand(!expanded)}>{expanded?"Show timeline":"Expand library"}</button>)}
    </header>
    {tab==='Collections'?<div className="log-gallery">
      {!facets.length?<div className="cl-empty"><strong>No collections yet</strong>Save clips to build collections automatically.</div>:
        facets.map(([group,options])=><section key={group}>
          <h3>{group}</h3>
          <div>{options.map(o=><button key={o.id} onClick={()=>{navigate('Library');filter(o.id);}}>
            <span>{o.label}</span><b>{o.count}</b>
          </button>)}</div>
        </section>)}
    </div>:tab==='Export order'?children:<>
      {tab==='Visuals'?(profile(media[activeAsset])==='Interview'?<div className="cl-empty">
        <strong>Interview · {media[activeAsset].name}</strong>Find dialogue by speaker, topic or keyword.
        <button className="btn pri" onClick={()=>{navigate('Transcript');source(activeAsset);}}>Browse transcript</button>
      </div>:media[activeAsset]&&<Visuals key={JSON.stringify([activeAsset,media[activeAsset].url,lib.tlSel?.start,lib.tlSel?.end,indexes[activeAsset].duration])} {...{lib,asset:media[activeAsset],index:indexes[activeAsset],inspect,save}}/>):<>
        <div className="cl-actions">
          <label className="cl-query"><Search size={14}/><input type="search" aria-label="Search clips" placeholder={transcript?'Search spoken words':'Search clips, tags or dialogue'} value={query} onChange={e=>{search(e.target.value);pick(new Set());more(48);}}/></label>
          <select aria-label="Filter source" value={scope} onChange={e=>{source(e.target.value);pick(new Set());more(48);}}>
            <option value="">All sources</option>{Object.entries(media).map(([key,a])=><option key={key} value={key}>{a.name}</option>)}
          </select>
          <select aria-label="Collection" value={facet} onChange={e=>{filter(e.target.value);pick(new Set());more(48);}}>
            <option value="">{extra.length?'Add filter…':'All collections'}</option>{facets.map(([group,list])=>
              <optgroup key={group} label={group}>{list.map(o=><option key={o.id} value={o.id} disabled={extra.includes(o.id)}>{o.label} ({o.count})</option>)}</optgroup>)}
          </select>
          <small>{results.length} {transcript?'cues':'clips'}</small>
        </div>
        {!!selectedFilters.length&&<div className="log-filters">
          {selectedFilters.map(id=>{
            const group=facets.find(([,list])=>list.some(o=>o.id===id));
            const name=group?.[1].find(o=>o.id===id)?.label||'Unavailable';
            return <button className="btn sm" key={id} onClick={()=>{if(facet===id)filter('');else combine(extra.filter(f=>f!==id));pick(new Set());}}>{group?.[0]} · {name}<X size={12}/></button>;
          })}
          {facet&&<button className="btn sm" onClick={()=>{combine([...extra,facet]);filter('');}}>+ Combine filters</button>}
        </div>}
        {draggable && !!results.length && <div className="cl-tip">Drag a clip into a Story cell.</div>}
        {!results.length?<div className="cl-empty">
          {entries.length||query||facet||scope||extra.length?<><strong>No matches</strong><button className="btn" onClick={reset}>Reset filters</button></>:
           transcript?'Load subtitles or transcribe a source to find dialogue.':<>
            <Clapperboard size={26}/><strong>Save your first clip</strong>
            {pool?'Open Clips (F3) to collect footage.':'Mark In and Out on the timeline, or browse dialogue and shots.'}
            {!pool&&<div><button className="btn" onClick={()=>navigate('Transcript')}>Browse transcript</button>
            <button className="btn" onClick={()=>navigate('Visuals')}>Browse visuals</button></div>}</>}
        </div>:<div className={'cl-grid'+(transcript?' cl-lines':'')}>
          {results.slice(0,limit).map(entry=>{
            const {clip,asset,key,uid,speakers,text}=entry;
            return <article key={uid} data-current={key===activeAsset&&clip.id===selClip} data-picked={selected.has(uid)}
              draggable={draggable} onDragStart={e=>{
                e.dataTransfer.setData(dragType,JSON.stringify((selected.has(uid)?picked:[entry]).map(x=>[x.key,x.clip.id])));
                e.dataTransfer.effectAllowed='copy';
              }}>
              <div className="cl-controls">
                <input type="checkbox" aria-label={'Select '+clip.label} checked={selected.has(uid)} onChange={()=>toggle(uid)}/>
                {!transcript&&<button aria-label={'Favorite '+clip.label} aria-pressed={!!clip.favorite} onClick={()=>change(entry,{favorite:!clip.favorite})}><Star size={15} fill={clip.favorite?'#ffce50':'none'}/></button>}
              </div>
              <button className="cl-open" onClick={()=>pool||picker?inspect(entry):select(entry,transcript)}
                title={pool||picker?'Preview and trim':'Locate on timeline'}>
                {!transcript&&<Thumb {...{asset,clip}}/>}
                <strong>{transcript?text:clip.label}</strong>
                <small title={asset.name}>{!asset.url?'Offline · ':''}{asset.name}</small>
                <small className="cl-time">{format(asset,clip.in)} → {format(asset,clip.out)}</small>
                <div className="cl-tags">{[...(transcript?['Sub '+entry.cueTrack]:[shotOf(clip)]),...entry.buckets.filter(b=>!['Story type','Status'].includes(b.group)).slice(0,5).map(b=>b.label)].map((t,i)=><span key={i}>{t}</span>)}</div>
                {!transcript&&clip.description&&<p>{clip.description}</p>}
                {!transcript&&(text||!clip.description)&&<p>{text||clip.notes||(profile(asset)==='B-Roll'?'Visual footage':'No dialogue')}</p>}
              </button>
              <div className="cl-row">
                <button className="btn sm" onClick={()=>inspect(entry)}><Scissors size={12}/>Review</button>
                {transcript?<button className="btn sm" onClick={()=>save([entry])}>+ Save</button>:
                  !pool&&!picker&&<button className="btn sm" onClick={()=>select(entry)}>Locate</button>}
                {!transcript&&<button className="btn sm" onClick={()=>send([entry],destination)}>+ Story</button>}
              </div>
            </article>;
          })}
          {limit<results.length&&<button className="btn" onClick={()=>more(n=>n+48)}>Show more</button>}
        </div>}
        {results.length>0&&<footer>
          <label className="cl-check"><input type="checkbox" aria-label="Select visible clips" checked={!!picked.length&&picked.length===Math.min(limit,results.length)}
            onChange={e=>pick(new Set(e.target.checked?results.slice(0,limit).map(x=>x.uid):[]))}/>{picked.length} selected</label>
          {transcript?<>{canJoin&&<button className="btn" onClick={()=>inspect({...picked[0],clip:{...picked[0].clip,out:Math.max(...picked.map(e=>e.clip.out))}})}>Review as one range</button>}
            <button className="btn pri" disabled={!picked.length} onClick={()=>{save(picked);pick(new Set());}}>Save clips</button></>:
          <>
            {!pool&&!picker&&!!picked.length&&<button className="btn sm" disabled={lib.readOnly} onClick={()=>log({initial:picked})}>Log selected</button>}
            {!picker&&!!picked.length&&<button className="btn sm" onClick={()=>{
              if(window.confirm('Remove '+picked.length+' from the library and source export? Story cards and media will remain.')){change(picked,null);pick(new Set());}
            }}>Remove</button>}
            {!picker&&<Destination rows={rows} value={destination} onChange={dest}/>}
            <button className="btn pri" disabled={!picked.length} onClick={()=>{send(picked,destination);pick(new Set());}}>Add to Story</button>
          </>}
        </footer>}
      </>}
    </>}
    {logging&&<FootageLogger {...{lib,indexes,ClipEditor,Thumb}} initial={logging.initial} close={()=>log(null)}
      done={items=>{if(logging.initial)lib.updateLogs(items);else save(items);log(null);navigate('Library');}}/>}
    {editing&&<ClipEditor entry={editing} {...{format,pause}} submit={tab==='Library'?'Save changes':'Save clip'} onClose={()=>inspect(null)}
      onSave={clip=>{if(tab==='Library')change(editing,clip);else save([{...editing,clip}]);inspect(null);}}/>}
  </section>;
}

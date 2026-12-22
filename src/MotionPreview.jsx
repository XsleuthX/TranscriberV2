import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Targets} from './CustomAnimation.jsx';
import {Player} from '@remotion/player';
import {Play,Pause,SkipBack,ChevronLeft,ChevronRight,Scan,Maximize2,Minimize2} from 'lucide-react';
import {MotionScene,paint} from './MotionScene.jsx';
import {fps,ratios,timing} from './motion.js';

export function usePhoto(url){
  const [loaded,set]=useState(null);
  useEffect(()=>{
    if(!url)return;
    const img=new Image();
    let live=true;
    img.onload=()=>{if(live)set({url,img});};
    img.onerror=()=>{if(live)set({url,error:true});};
    img.crossOrigin='anonymous';img.src=url;
    return ()=>{live=false;};
  },[url]);
  return loaded?.url===url?loaded:null;
}

// Keep preview footage separate from the exported composition. Let the decoder
// play between seeks, but re-anchor on scrubs, loops and accumulated drift.
function Footage({asset,seconds,playing}){
  const video=useRef(null);
  const [ready,setReady]=useState(false),[failed,fail]=useState(false);
  useLayoutEffect(()=>{
    const el=video.current;
    if(!ready||!el)return;
    const end=Number.isFinite(el.duration)?Math.max(0,el.duration-1/fps):Infinity;
    const target=Math.min(seconds,end),run=playing&&seconds<end;
    if(!run&&!el.paused)el.pause();
    if((!run||!el.seeking)&&Math.abs(el.currentTime-target)>(run ? .09 : .004))el.currentTime=target;
    if(run&&el.paused&& !el.seeking){
      el.play().catch(e=>{if(e.name!=='AbortError')fail(true);});
    }
  },[seconds,playing,ready]);
  if(asset.mediaKind==='image')return <img src={asset.url} alt=""/>;
  return failed?<span className="ms-offline">Preview unavailable</span>:
    <video ref={video} muted playsInline preload="auto" src={asset.url} onLoadedMetadata={()=>setReady(true)} onError={()=>fail(true)}/>;
}

function CompareFrame({spec,media,frame}){
  const canvas=useRef(null),[width,height]=ratios[spec.ratio];
  const photo=usePhoto(spec.template==='photo'?media[spec.imageKey]?.url:null);
  useLayoutEffect(()=>{
    paint(canvas.current.getContext('2d'),spec,photo?.img,Math.min(frame,timing(spec).frames-1));
  },[frame,spec,photo]);
  return <canvas ref={canvas} width={width} height={height} style={{display:'block',position:'relative',width:'100%',height:'100%'}}/>;
}

function Stage({spec,label,asset,guides,seconds,playing,children}){
  const [width,height]=ratios[spec.ratio];
  return <div className="ms-monitor">
    <div className="ms-monitor-title">{label}<span>{width} × {height} · {spec.duration}s · {spec.transparent?'WebM with alpha':'MP4'}</span></div>
    <div className="ms-stage">
      <div className="ms-screen" style={{aspectRatio:width+'/'+height,width:'min(100cqw, '+100*width/height+'cqh)'}}>
        {spec.transparent&&asset?.url&&<Footage key={asset.url} asset={asset} seconds={seconds} playing={playing}/>}
        {children}
        {guides&&<div className="ms-guides" aria-label="5% and 10% safe margins"/>}
      </div>
    </div>
  </div>;
}

export default function MotionPreview({spec,media,photo,reference,compare,label,preview,busy,expanded,expand,editor}){
  const player=useRef(null),[width,height]=ratios[spec.ratio];
  const {frames,enter,hold,exit}=timing(spec);
  const length=Math.max(frames,reference?timing(reference).frames:0);
  const [frame,setFrame]=useState(Math.round(frames*.55)),[playing,play]=useState(false);
  const [source,choose]=useState(preview.key),[start,offset]=useState(preview.start),[showSource,show]=useState(true);
  const [guides,guide]=useState(false);
  const list=Object.entries(media).filter(([,a])=>a.url&&a.mediaKind!=='audio'&&a.type!=='youtube');
  const key=source||list.find(([,a])=>!a.motionId)?.[0]||'',asset=media[key];
  const hasSource=!!list.length&&(spec.transparent||reference?.transparent);
  const input=useMemo(()=>({spec,image:photo?.img}),[spec,photo]);
  useEffect(()=>{
    const p=player.current;
    const tick=e=>setFrame(e.detail.frame),start=()=>play(true),stop=()=>play(false);
    p.addEventListener('frameupdate',tick);p.addEventListener('play',start);p.addEventListener('pause',stop);
    if(p.getCurrentFrame()>=length)p.seekTo(Math.floor(frames*.55));
    return ()=>{p.removeEventListener('frameupdate',tick);p.removeEventListener('play',start);p.removeEventListener('pause',stop);};
  },[length,frames]);
  useEffect(()=>{if(busy)player.current?.pause();},[busy]);
  const seek=n=>{player.current?.pause();player.current?.seekTo(Math.min(length-1,Math.max(0,n)));};
  const jump=editor?.jump;
  useEffect(()=>{
    if(!jump)return;
    const p=player.current;
    p.pause();p.seekTo(Math.max(0,Math.min(frames-1,Math.round(jump.pct*(frames-1)/100))));
    if(jump.play)p.play();
  },[jump]);
  const common={asset:hasSource&&showSource?asset:null,seconds:Number(start)+frame/fps,playing,guides};
  const end=asset?.duration>0&&asset.mediaKind!=='image'&&Number(start)+length/fps>asset.duration+.01;
  return <>
    <div className="ms-line ms-info">
      {hasSource?<><select aria-label="Preview footage" title="Preview only · excluded from export" value={key}
        onChange={e=>{choose(e.target.value);offset(e.target.value===preview.key?preview.start:0);show(true);seek(0);}}>
        {!key&&<option value="">Choose preview footage</option>}
        {list.map(([id,a])=><option value={id} key={id}>{a.name}</option>)}
      </select>
      {showSource&&asset&&asset.mediaKind!=='image'&&<label className="ms-offset">In (s)
        <input aria-label="Preview source in seconds" min={0} max={asset.duration||86400} type="number" step={.04}
          value={start} onChange={e=>{offset(e.target.value===''?'':Math.max(0,Math.min(asset.duration||86400,+e.target.value)));seek(0);}}
          onBlur={()=>offset(Math.round(Number(start)*fps)/fps)}/></label>}
      {asset&&<button onClick={()=>show(x=>!x)}>{showSource?'Checkerboard':'Preview over source'}</button>}
      </>:<small>{fps} fps · {spec.transparent?'Transparent overlay':'Full screen'}</small>}
      <button className="ms-safe" aria-pressed={guides} title="Show safe margins in the preview only" onClick={()=>guide(x=>!x)}><Scan size={15}/>Guides</button>
      <button aria-label={expanded?'Restore editor':'Expand preview'} title={expanded?'Restore editor':'Expand preview'}
        onClick={()=>expand(!expanded)}>{expanded?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button>
    </div>
    <div className="ms-deck">
      <div className={'ms-monitors'+(reference?' paired':'')}>
        {reference&&<Stage label={'Compare · v'+compare} spec={reference} {...common}>
          <CompareFrame spec={reference} media={media} frame={frame}/>
        </Stage>}
        <Stage label={label} spec={spec} {...common}>
          <Player ref={player} component={MotionScene} inputProps={input} fps={fps} compositionWidth={width} compositionHeight={height}
            durationInFrames={length} initialFrame={Math.round(frames*.55)} loop style={{width:'100%',height:'100%',backgroundColor:'transparent'}}/>
          {editor&&<Targets editor={editor} frame={frame} pause={()=>player.current?.pause()}/>}
        </Stage>
      </div>
      <div className="ms-line ms-scrub">
        <button aria-label="First frame" onClick={()=>seek(0)}><SkipBack size={15}/></button>
        <button aria-label="Previous frame" disabled={!frame} onClick={()=>seek(frame-1)}><ChevronLeft size={16}/></button>
        <button aria-label={playing?'Pause preview':'Play preview'} disabled={busy} onClick={()=>player.current?.toggle()}>{playing?<Pause size={17}/>:<Play size={17}/>}</button>
        <button aria-label="Next frame" disabled={frame===length-1} onClick={()=>seek(frame+1)}><ChevronRight size={16}/></button>
        <div className="ms-rail">
          <input type="range" aria-label="Preview frame" min={0} max={length-1} value={Math.min(frame,length-1)} onChange={e=>seek(+e.target.value)}/>
          {editor?<div className="ms-segments" title="Selected element timing">
            <span style={{width:(editor.item?editor.item.end-editor.item.start:100)*frames/length+'%',marginLeft:(editor.item?.start||0)*frames/length+'%'}}/>
          </div>:<div className="ms-segments" title="Entrance · Hold · Exit">
            {[enter,hold,exit].map((n,i)=><span key={i} style={{width:n/length*100+'%'}}/>)}
          </div>}
        </div>
        <small>{(frame/fps).toFixed(2)} / {length/fps}s</small>
      </div>
    </div>
    {hasSource&&showSource&&end&&<small className="ms-tail">Source ends early. Preview holds the last frame.</small>}
  </>;
}

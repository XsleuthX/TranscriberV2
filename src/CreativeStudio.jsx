import React,{useState,useRef,useEffect} from 'react';
import {Play,Pause,SkipBack,Download,X,Sparkles,Check,Plus,Clapperboard,FileImage,Code2} from 'lucide-react';
import {demoPlan,demoImage,screenReel} from './canvas-showcase.js';
import {filmRate,withScore,continuation,readFilms,startPlan,modes,maxBrief,codeLimit,controls,validate,filmCode,templateOf,variants,withTurn,creativePrompt,checkpoints} from './creative.js';
import {example,lowerThird,phoneStudy} from './creative-examples.js';
import {openRenderer,paint,sample,exportFilm} from './creative-render.js';
import {formats,hex} from './director.js';
import './creative.css';
import phoneVideo from './demo-preview/Foldable.mp4?url';
import bloomVideo from './demo-preview/Bloom.mp4?url';
import starterVideo from './demo-preview/Starter.webm?url';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const keyOf=p=>JSON.stringify([p.code,p.params,p.duration,p.ratio,p.transparent,p.background,p.mode,filmRate(p),withScore(p),p.assets.map(a=>[a.id,a.name,a.sample])]);
const tag=v=>'v'+v;
const stamp=(n,fps)=>String(Math.floor(n/fps)).padStart(2,'0')+':'+String(n%fps).padStart(2,'0');
const note=(p,txt)=>withTurn(p,'Director',txt);
const canvas=()=>document.createElement('canvas');
async function imageData(file){
  if(!file||file.size>20000000||!/^image\/(png|jpeg|webp)$/.test(file.type))throw Error('Use a PNG, JPEG or WebP image up to 20 MB.');
  const bitmap=await createImageBitmap(file);
  try{
    if(!bitmap.width||bitmap.width*bitmap.height>24000000)throw Error('Use an image up to 24 megapixels.');
    const c=canvas(),scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
    c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));
    c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);
    return {file,width:bitmap.width,height:bitmap.height,url:c.toDataURL(file.type==='image/jpeg'?'image/jpeg':'image/png',.94),thumb:sample(c,480)};
  }finally{bitmap.close();}
}
function FocusPoint({asset,image,onChange}){
  return <details className="cs-focus">
    <summary>{asset.focus?'Change focus point':'Set focus point'}</summary>
    <button className="cs-pick" aria-label={'Focus point for '+asset.id} onClick={event=>{
      const bounds=event.currentTarget.getBoundingClientRect();
      const pos=(value,origin,size)=>Math.max(0,Math.min(1,Math.round(1000*(value-origin)/size)/1000));
      onChange(event.detail?[pos(event.clientX,bounds.left,bounds.width),pos(event.clientY,bounds.top,bounds.height)]:[.5,.5]);
    }}>
      <img src={image.url} alt=""/>
      {asset.focus&&<i style={{left:asset.focus[0]*100+'%',top:asset.focus[1]*100+'%'}}/>}
    </button>
    {asset.focus?<button onClick={()=>onChange(undefined)}>Clear focus</button>:<small>Click the detail to highlight in the next generation.</small>}
  </details>;
}
function sources(plan,images){
  return Object.fromEntries(plan.assets.map(a=>[a.id,plan.mode==='Canvas'?images[a.id]?.file:images[a.id]?.url]));
}
async function loadSampleImages(plan,signal){
  const result={};
  for(const a of plan.assets){
    const url=demoImage(a);
    if(!url)continue;
    const response=await fetch(url,{signal});
    if(!response.ok)throw Error('Could not open sample images.');
    result[a.id]=await imageData(await response.blob());
  }
  return result;
}
function Inputs({p,patch}){
  return p.fields.map(k=>{
    const v=p.params[k],change=value=>patch({params:{...p.params,[k]:value}});
    return <label key={k}>{k}
      {typeof v==='boolean'?<input type="checkbox" checked={v} onChange={e=>change(e.target.checked)}/>:
        typeof v==='number'?<input type="number" step="any" value={v} onChange={e=>change(+e.target.value)}/>:
        <input type={hex(v)?'color':'text'} maxLength={4000} value={v} onChange={e=>change(e.target.value)}/>}
    </label>;
  });
}
function mediaFile(blob,name){
  return new File([blob],name.replace(/[\\/:*?"<>|]/g,'-')+(blob.type==='video/mp4'?'.mp4':'.webm'),{type:blob.type});
}

export default function CreativeStudio({lib,card,creative,films,storeFilm,close,insert,attach,register,switchStudio}){
  const projects=readFilms(films),templates=projects.filter(x=>x.master);
  const linked=projects.find(x=>x.id===lib.media[card?.motionAssetKey]?.motionId);
  const preset=templates.find(x=>'template:'+x.id===creative)?.versions[0];
  const first=creative==='templates'||preset?null:linked||projects.findLast(x=>!x.master&&(card?x.cardId===card.id:!x.versions.at(-1).template));
  const [id,identify]=useState(first?.id||''),[version,select]=useState(first?.versions.length||0);
  const project=projects.find(x=>x.id===id),saved=project?.versions[version-1];
  const [p,set]=useState(()=>preset||saved||startPlan(card));
  const [tab,view]=useState(creative==='templates'||p.template?'Templates':'Direction');
  const [frame,seek]=useState(0),[playing,play]=useState(false),[compiled,mark]=useState('');
  const [busy,work]=useState(''),[error,warn]=useState(''),[notice,say]=useState(''),[failed,reject]=useState(null);
  const [images,link]=useState({}),[share,sharing]=useState(false),[auto,autoReview]=useState(false);
  const [prompt,write]=useState(''),[checks,samples]=useState([]),[fields,pick]=useState([]);
  const [batch,lines]=useState(''),[field,column]=useState('');
  const [review,setReview]=useState(''),[expanded,zoom]=useState(false);
  const el=useRef(),screen=useRef(),job=useRef(),engine=useRef(),lock=useRef(false),counter=useRef(0);
  const player=useRef(),cache=useRef(null),clock=useRef(null);
  const ready=!!compiled&&compiled===keyOf(p);
  const clean=same(p,saved||startPlan(card)),approved=!!saved&&clean&&version===project.approved;
  const locked=!!p.template,vision=lib.quoteModel==='gpt-4.1-mini';
  const rendered=approved&&Object.entries(lib.media).find(([,v])=>v.motionId===id&&v.motionVersion===version&&v.url);
  const isCanvas=p.mode==='Canvas',fps=filmRate(p),timestamp=n=>stamp(n,fps);
  const n=p.duration*fps,[w,h]=formats[p.ratio],assets=sources(p,images);
  const needs=p.assets.some(a=>!images[a.id]);
  const library=creative==='templates'&&!id&&!locked&&!p.code;
  const pane=library?['Templates']:locked?['Templates','Assets','Versions']:['Direction','Assets','Code','Versions','Templates'];
  const textFields=p.fields.filter(k=>typeof p.params[k]==='string'&&!hex(p.params[k]));
  const batchKey=textFields.includes(field)?field:textFields[0];
  const missingSamples=p.assets.filter(a=>!images[a.id]&&demoImage(a));
  const sampleKey=missingSamples.map(a=>a.sample+':'+a.id).join(',');
  useEffect(()=>{
    if(!sampleKey||busy)return;
    const ctrl=new AbortController();
    loadSampleImages({assets:missingSamples},ctrl.signal).then(found=>{
      if(!ctrl.signal.aborted)link(old=>({...found,...old}));
    }).catch(e=>{if(!ctrl.signal.aborted)warn(e.message);});
    return ()=>ctrl.abort();
  },[sampleKey,busy]);
  useEffect(()=>{
    const d=el.current;
    if(lib.keyDialog)d.close();else if(!d.open)d.showModal();
    return ()=>d.close();
  },[lib.keyDialog]);
  useEffect(()=>()=>{job.current?.abort();engine.current?.stop();counter.current++;discardVideo();},[]);
  const clear=()=>{warn('');say('');};
  function pause(){
    counter.current++;
    const video=player.current;
    if(video){
      if(!video.paused)video.pause();
      if(clock.current!=null)video.cancelVideoFrameCallback?.(clock.current);
      clock.current=null;
      if(video.readyState>=2&&video.style.opacity==='1'){
        const c=screen.current,ctx=c.getContext('2d');
        ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(video,0,0,c.width,c.height);
        seek(Math.min(n-1,Math.floor(video.currentTime*fps)));
      }
    }
    play(false);
  }
  function discardVideo(){
    const video=player.current;
    if(video){video.pause();video.removeAttribute('src');video.load();}
    if(cache.current?.url)URL.revokeObjectURL(cache.current.url);
    cache.current=null;
  }
  function reset(){pause();discardVideo();engine.current?.stop();engine.current=null;mark('');samples([]);setReview('');}
  function patch(d){
    clear();pause();reject(null);
    const next={...p,...d};
    if(keyOf(next)!==keyOf(p)){reset();pick([]);}
    set(next);
  }
  const leave=()=>!busy&&(clean||confirm('Discard unsaved changes to this production?'));
  function load(item,index=item?.versions.length||0,next=item?.versions[index-1]||startPlan(card),t=null){
    if(!leave())return false;
    const keepImages=item?.id===id&&id&&same(p.assets.map(a=>[a.name,a.id,a.sample]),next.assets.map(a=>[a.name,a.id,a.sample]));
    reset();clear();reject(null);set(next);identify(item?.id||'');select(index);write('');seek(0);
    if(!keepImages)link({});sharing(false);autoReview(false);lines('');column('');pick([]);view(t||(next.template?'Templates':'Direction'));
    return true;
  }
  function persist(next,label){
    validate(next);
    const name=next.name.trim()||'Untitled film';
    const out={id:id||crypto.randomUUID(),name,approved:project?.approved||0,versions:[...project?.versions||[],next],cardId:project?.cardId||card?.id};
    storeFilm(out);identify(out.id);select(out.versions.length);set(next);
    say(label+' · '+tag(out.versions.length));
  }
  async function run(label,fn){
    if(job.current)return;
    const abort=new AbortController();job.current=abort;pause();clear();work(label);
    try{await fn(abort.signal);}catch(e){if(!abort.signal.aborted)warn(e.message||'Could not complete this step.');}
    finally{if(abort.signal.aborted)say('Cancelled');job.current=null;work('');}
  }
  async function show(i,token=counter.current){
    if(lock.current||!engine.current)return;
    lock.current=true;
    try{
      const {bitmap}=await engine.current.frame(i);
      if(token!==counter.current){bitmap.close();return;}
      paint(screen.current,bitmap,p);seek(i);
    }catch(e){if(token===counter.current){reset();warn(e.message);}}
    finally{lock.current=false;}
  }
  // Never skip over unrendered frames. Encode edits once, then let the browser's
  // media clock handle presentation. Only bundled, unedited examples use stock video.
  function startPlayback(){
    run('Preparing playback…',async signal=>{
      const video=player.current;
      if(!cache.current?.url){
        const stock=cache.current?.stock;
        let blob;
        if(stock){
          const response=await fetch(stock,{signal});
          if(response.ok)blob=await response.blob();
        }
        if(!blob)blob=await exportFilm(p,assets,signal,percent=>work('Preparing playback · '+percent+'%'),true);
        signal.throwIfAborted();
        const url=URL.createObjectURL(blob);cache.current={url,fromStart:cache.current?.fromStart};video.src=url;
      }
      const token=counter.current;
      video.muted=!withScore(p);
      const target=frame>=n-1||cache.current.fromStart?0:frame/fps;
      cache.current.fromStart=false;
      const cancel=()=>video.pause();
      signal.addEventListener('abort',cancel,{once:true});
      try{
        // Present the player before resuming. Chromium can suspend hidden muted
        // videos, especially when seeking in a transparent WebM.
        play(true);
        if(target!==video.currentTime)video.currentTime=target;
        await video.play();
        signal.throwIfAborted();
        if(token!==counter.current)return;
        const update=(now,meta)=>{
          if(token!==counter.current||video.paused)return;
          seek(Math.min(n-1,Math.round(meta.mediaTime*fps)));
          clock.current=video.requestVideoFrameCallback(update);
        };
        clock.current=video.requestVideoFrameCallback?.(update);
      }catch(e){
        if(token===counter.current){
          play(false);
          if(!signal.aborted&&e.name!=='AbortError')discardVideo();
        }
        throw e;
      }
      finally{signal.removeEventListener('abort',cancel);}
    });
  }
  function scrub(i){
    pause();seek(i);if(cache.current)cache.current.fromStart=false;
    const token=counter.current;
    function go(){if(token!==counter.current)return;if(lock.current)requestAnimationFrame(go);else show(i,token);}
    go();
  }
  // Build in a fresh worker. Keep the previous engine and preview until the candidate passes.
  async function prepare(next,signal,files=assets,compare=false){
    const fps=filmRate(next);
    validate(next);
    if(next.assets.some(a=>!files[a.id]))throw Error('Relink the images in Assets first.');
    if(!next.code.trim())throw Error('Enter a creative brief or paste JSX.');
    work('Checking composition…');
    const r=await openRenderer(next,files,signal),off=canvas();
    try{
      const tests=[0,...checkpoints(next),next.duration*fps-1],snaps=[];
      let defaults;
      for(const i of tests){
        const result=await r.frame(i);
        paint(off,result.bitmap,next);
        if(i===0)defaults=controls(result.defaults);
        else if(i!==tests.at(-1))snaps.push({frame:i,image:sample(off)});
      }
      if(compare&&(!checks.length||!same(checks,snaps)))throw Error('The new defaults changed the sampled frames. The approved design is intact.');
      const params={...defaults};
      if(next.template)for(const k of Object.keys(params))if(Object.hasOwn(next.params,k))params[k]=next.params[k];
      if(next.template&&next.fields.some(k=>!Object.hasOwn(params,k)))throw Error('Template controls are missing from the composition.');
      const pos=Math.floor(next.duration*fps*.62),result=await r.frame(pos);
      signal.throwIfAborted();
      const checked=validate({...next,params});
      paint(screen.current,result.bitmap,checked);
      counter.current++;engine.current?.stop();engine.current=r;
      if(compiled!==keyOf(checked)){discardVideo();cache.current={fromStart:true};}
      mark(keyOf(checked));seek(pos);samples(snaps);pick(Object.keys(params));setReview('');reject(null);
      return checked;
    }catch(e){r.stop();throw e;}
  }
  async function preview(next,signal,files){
    const checked=await prepare(next,signal,files);
    set(checked);say('Preview ready · 10 frames checked');
  }
  function demo(next){
    if(load(null,0,next))run('Opening example…',async signal=>{
      await preview(next,signal,{});
      cache.current={fromStart:true,stock:next.code===phoneStudy().code?phoneVideo:next.code===example().code?bloomVideo:starterVideo};
    });
  }
  function openShowcase(){
    const next=demoPlan();
    if(!load(null,0,next))return;
    run('Opening Canvas showcase…',async signal=>{
      const found=await loadSampleImages(next,signal);
      signal.throwIfAborted();
      link(found);
      await preview(next,signal,sources(next,found));
    });
  }
  function localReel(){
    const next=screenReel(p);
    run('Composing screenshots…',async signal=>{
      await preview(next,signal,sources(next,images));
      view('Direction');
    });
  }
  function addImages(files,relink){
    if(!files.length)return;
    run('Reading images…',async signal=>{
      if(!relink&&p.assets.length+files.length>6)throw Error('Use up to six local images.');
      const list=[...p.assets],updated={...images};
      for(const file of files){
        const image=await imageData(file);signal.throwIfAborted();
        let i=1;while(list.some(a=>a.id==='asset'+i))i++;
        const key=relink||'asset'+i;
        updated[key]=image;
        if(!relink)list.push({name:file.name.slice(0,220),id:key,width:image.width,height:image.height});
      }
      reset();link(updated);
      if(!relink)patch({assets:list});
    });
  }
  function removeAsset(a){
    const updated={...images};delete updated[a.id];link(updated);
    patch({assets:p.assets.filter(x=>x!==a)});
  }
  function moveAsset(i,step){
    const list=[...p.assets];
    list.splice(i+step,0,list.splice(i,1)[0]);patch({assets:list});
  }
  function needsKey(){
    if(lib.hasQuoteKey)return false;
    lib.setupQuoteKey();return true;
  }
  async function ask(next,action,direction,signal,prior=null,snaps=[]){
    const pictures=[];
    if(share&&vision)for(const a of next.assets)pictures.push({label:'Reference '+a.id,image:images[a.id].thumb});
    for(const s of snaps)pictures.push({label:'Render at '+(s.frame/fps).toFixed(2)+'s',image:s.image});
    const prompt=creativePrompt(next,action,direction,prior,pictures.map(x=>x.label));
    const result=await lib.askForQuotes(prompt,signal,pictures.map((x,i)=>({id:'frame'+i,image:x.image})),false,action!=='review');
    signal.throwIfAborted();
    return result;
  }
  async function direct(action='write',request=prompt,prior=null){
    if(needsKey())return;
    run(action==='review'?'Reviewing eight frames…':'Writing composition…',async signal=>{
      validate(p);
      if(needs)throw Error('Relink the images in Assets first.');
      let base=p;
      if(action==='review'){
        if(!vision||!ready)throw Error('Preview with GPT-4.1 mini selected to review frames.');
        const response=await ask(p,'review',request,signal,null,checks);
        setReview(response.slice(0,4000));view('Direction');
        if(!auto){say('Review ready. Adjust the direction or apply the feedback.');return;}
        request=('Implement this visual review, preserving the approved brief. '+response).slice(0,4000);
        work('Revising from the review…');
      }
      if(action==='expose')request='Expose editable parameters without changing the current design.';
      const compare=action==='expose'||!!prior?.compare;
      let response;
      try{
        response=await ask(base,action==='review'?'write':action,request,signal,prior);
      }catch(e){
        if(e.incomplete&&e.partial){
          const prefix=action==='continue'?continuation(prior.code):'';
          reject({code:prefix+e.partial,diagnostic:'The model stopped early. The partial script is available below.',request,compare,truncated:true});
          view('Code');
        }
        throw e;
      }
      const code=filmCode(action==='continue'?continuation(prior.code,response):response);
      base=withTurn(base,'You',request||p.brief);
      const next={...base,code,params:{},name:base.name||base.brief.split('\n')[0].slice(0,55)||'New film'};
      try{
        const candidate=await prepare(next,signal,assets,compare);
        persist(note(candidate,compare?'Exposed producer fields with matching samples.':'Preview checked and version saved.'),'Version saved');
        write('');view(compare?'Versions':'Direction');
      }catch(e){
        if(!signal.aborted){reject({code,diagnostic:e.message,request,compare});view('Code');}
        throw e;
      }
    });
  }
  function convert(){
    run('Verifying template…',async signal=>{
      const t=templateOf(p,fields);
      const checked=await prepare(t,signal,assets,true);
      const master={id:crypto.randomUUID(),name:checked.template,versions:[checked],approved:1,master:true};
      storeFilm(master);pick(fields);view('Templates');say('Template saved · 8 matching frames');
    });
  }
  function useTemplate(item){
    const t=item.versions[0];
    if(load(null,0,t)&&!t.assets.length)run('Preparing template…',s=>preview(t,s,{}));
  }
  function render(many=false){
    run('Rendering…',async signal=>{
      const films=many?variants(p,batchKey,batch):[p];
      for(const [i,film] of films.entries()){
        const blob=await exportFilm(film,assets,signal,percent=>work('Rendering '+(i+1)+' / '+films.length+' · '+percent+'%'));
        const file=mediaFile(blob,film.name+'-'+tag(version));
        register(file,{duration:p.duration,width:w,height:h,motionId:many?crypto.randomUUID():id,motionVersion:version,mediaKind:'video',creative:true});
        say((i+1)+' added to Media Pool. Download to keep a copy.');
      }
    });
  }
  const available=!busy&&!lib.readOnly;
  const canAsk=available&&!needs&&prompt.length<=4000&&p.brief.length<=maxBrief;
  const runButton=<button className="cs-secondary" disabled={!!busy||!p.code.trim()||needs} onClick={()=>run('Preparing preview…',s=>preview(locked?p:{...p,params:{}},s))}>Run preview</button>;
  const saveButton=<button disabled={!available||clean||!ready} onClick={()=>persist(p,'Saved')}>Save version</button>;
  const opener=(index)=>{if(index!==version||!clean)load(project,index);};
  const lastReview=review;
  return <dialog ref={el} className={'cs '+(expanded?'cs-full':'')} aria-label={locked||library?'Motion Studio':'Creative Studio'} onKeyDown={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();if(expanded)zoom(false);else if(leave())close();}}>
    <header>
      <div className="cs-logo"><Clapperboard size={18}/></div><b>{locked||library?'Motion Studio':'Creative Studio'}</b>
      <select aria-label="My productions" value={id} disabled={!!busy} onChange={e=>load(projects.find(x=>x.id===e.target.value))}>
        <option value="">My productions</option>
        {projects.filter(x=>!x.master).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      {!library&&<button disabled={!!busy} onClick={()=>locked?(leave()&&switchStudio('templates')):load(null)}><Plus size={14}/>{locked?'New from template':'New'}</button>}
      <button className="cs-end" disabled={!!busy} onClick={()=>{if(leave())switchStudio(false);}}>{locked||library?'Built-in templates':'Motion Studio'}</button>
      <button aria-label={locked||library?'Close Motion Studio':'Close Creative Studio'} disabled={!!busy} onClick={()=>{if(leave())close();}}><X size={17}/></button>
    </header>
    <main>
      <section className="cs-work">
        <div className="cs-row cs-meta">
          <input aria-label="Production name" value={p.name} placeholder="Untitled film" maxLength={80} disabled={!available} onChange={e=>patch({name:e.target.value})}/>
          {version>0&&<button onClick={()=>view('Versions')}>{tag(version)}{approved?' · Approved':clean?'':' · Edited'}</button>}
          <small className="cs-end">{w} × {h} · {fps} fps · {p.transparent?'WebM':'MP4'}</small>
          <button onClick={()=>zoom(!expanded)}>{expanded?'Restore':'Expand'}</button>
        </div>
        <div className="cs-monitor">
          <canvas ref={screen} style={{width:'min(100cqw, '+100*w/h+'cqh)',aspectRatio:w+'/'+h,visibility:ready&&!playing?'visible':'hidden'}}/>
          <video ref={player} muted={!withScore(p)} loop playsInline preload="auto" aria-label="Continuous preview"
            onTimeUpdate={e=>{if(playing&&!e.target.requestVideoFrameCallback)seek(Math.min(n-1,Math.floor(e.target.currentTime*fps)));}}
            style={{position:'absolute',width:'min(100cqw, '+100*w/h+'cqh)',aspectRatio:w+'/'+h,pointerEvents:'none',opacity:playing?1:0}}/>
          {!ready&&<div className="cs-empty">
            <span>{library?'Choose a template':needs?'Local images required':p.code?'Ready to preview':p.assets.length?'Your screenshots':'Compose with motion'}</span>
            <p>{library?'Select a saved design or the starter template on the right.':needs?'Relink your references in Assets.':p.code?'Run this version locally to check the result.':p.assets.length?'Write a brief in Direction or try a local preview.':'Start with a brief or open a working example.'}</p>
            {!p.code&&!needs&&p.assets.length>0&&<div className="cs-screens">{p.assets.map(a=><div key={a.id}><img alt={a.name} src={images[a.id].thumb}/><small>{a.id}</small></div>)}</div>}
            <div className="cs-row" style={{flexWrap:"wrap",justifyContent:"center"}}>{library?<button onClick={()=>switchStudio('creative')}>Create in Creative Studio</button>:needs?<button onClick={()=>view('Assets')}>Open assets</button>:p.code?runButton:<>
              {p.assets.length>0?<button disabled={!available||needs} onClick={localReel}>Preview screenshot reel</button>:<>
              <button disabled={!!busy} onClick={openShowcase}>Showcase · Canvas</button>
              <button disabled={!!busy} onClick={()=>demo(phoneStudy())}>Foldable · 3D</button>
              <button disabled={!!busy} onClick={()=>demo(example())}>Solar bloom · Hybrid</button>
              <button disabled={!!busy} onClick={()=>demo(lowerThird())}>Studio ID · 2D</button></>}
            </>}</div>
          </div>}
        </div>
        <div className="cs-row cs-player">
          <button aria-label="First frame" disabled={!ready||!!busy} onClick={()=>scrub(0)}><SkipBack size={15}/></button>
          <button aria-label={playing?'Pause film':'Play film'} disabled={!ready||!!busy} onClick={()=>playing?pause():startPlayback()}>{playing?<Pause size={16}/>:<Play size={16}/>}</button>
          <input type="range" aria-label="Film frame" min={0} max={n-1} value={Math.min(n-1,frame)} disabled={!ready||!!busy} onChange={e=>scrub(Number(e.target.value))}/>
          <span>{timestamp(Math.min(n-1,frame))} / {timestamp(n)}</span>
        </div>
        <div className="cs-strip">{checks.map(s=><button key={s.frame} disabled={!!busy} title={'View '+timestamp(s.frame)} onClick={()=>scrub(s.frame)}>
          <img alt="" src={s.image}/><small>{timestamp(s.frame)}</small></button>)}</div>
        {!locked&&!library&&<div className="cs-row cs-config">
          <label>Direction<select aria-label="Render mode" disabled={!!busy} value={p.mode} onChange={e=>patch({mode:e.target.value})}>{modes.map(m=><option key={m}>{m}</option>)}</select></label>
          {isCanvas&&<label>FPS<select aria-label="Canvas frame rate" value={fps} disabled={!!busy} onChange={e=>patch({canvasFps:Number(e.target.value)})}>{[25,30,60].map(rate=><option key={rate}>{rate}</option>)}</select></label>}
          <label>Format<select disabled={!!busy} value={p.ratio} onChange={e=>patch({ratio:e.target.value})}>{Object.keys(formats).map(r=><option key={r}>{r}</option>)}</select></label>
          <label>Seconds<input aria-label="Film duration" type="number" min={1} max={30} step={1} disabled={!!busy} value={p.duration} onChange={e=>patch({duration:Math.max(1,Math.min(30,Math.round(+e.target.value)))})}/></label>
          <label>Backdrop<input disabled={!!busy||p.transparent} type="color" value={p.background} onChange={e=>patch({background:e.target.value})}/></label>
          <label className="cs-check"><input type="checkbox" checked={p.transparent} disabled={!!busy} onChange={e=>patch({transparent:e.target.checked})}/>Transparent</label>
        </div>}
      </section>
      <aside>
        <nav>{pane.map(x=><button key={x} aria-pressed={tab===x} onClick={()=>view(x)}>{x}</button>)}</nav>
        <fieldset disabled={!available}>
        {tab==='Direction'&&<>
          <div className="cs-row"><b>Creative director</b><small className="cs-end">{lib.quoteModel}</small></div>
          {!p.code&&<div className="cs-row cs-actions">
            <button onClick={()=>{patch({mode:'Canvas'});view('Assets');}}>Add screenshots</button>
            {p.assets.length>0&&!isCanvas&&<button onClick={()=>patch({mode:'Canvas'})}>Use Canvas</button>}
          </div>}
          {isCanvas&&<div className="cs-canvas">
            <div className="cs-row"><b>Canvas</b><button className="cs-end" onClick={()=>view('Assets')}>{p.assets.length} / 6 images</button></div>
            {!p.code&&!p.brief&&<button onClick={()=>patch({brief:'Create a fast-paced product film using every uploaded screenshot in the listed order. Open on the most striking detail. Reveal the full interface, then zoom into the key action on each screen. Use focus points for click targets, match cuts between related areas and short, readable titles. Finish with a clean end card for '+(p.name||'the product')+'.'})}>Use showcase brief</button>}
            {p.assets.length>0&&!needs&&(vision?
              <label className="cs-check"><input type="checkbox" checked={share} onChange={e=>sharing(e.target.checked)}/>Send thumbnails to AI</label>:
              <button onClick={lib.useVisionModel}>Enable images with GPT-4.1 mini</button>)}
            {p.duration===15&&!p.transparent&&<label className="cs-check"><input type="checkbox" checked={withScore(p)} onChange={e=>patch({soundtrack:e.target.checked})}/>Showcase music · 128 BPM</label>}
          </div>}
          <details open={!p.code}><summary>Creative brief · {p.brief.length} / {maxBrief}</summary>
            <textarea aria-label="Creative brief" rows={7} placeholder="Describe the action, look and exact wording…" value={p.brief} onChange={e=>patch({brief:e.target.value})}/>
          </details>
          {p.history.length>0&&<div className="cs-thread">{p.history.slice(-4).map((m,i)=><div key={i}><b>{m.role}</b><p>{m.text}</p></div>)}</div>}
          {p.code&&<textarea aria-label="Creative direction" rows={4} placeholder="Describe a change to this version…" value={prompt} onChange={e=>write(e.target.value)}/>}
          {prompt.length>4000||p.brief.length>maxBrief?<small className="cs-red">Trim the brief to {maxBrief} characters and revisions to 4,000.</small>:null}
          <button className="cs-primary" disabled={!canAsk||!(p.code?prompt:p.brief).trim()} onClick={()=>direct()}><Sparkles size={15}/>{!lib.hasQuoteKey?'Set up AI':p.code?'Apply direction':'Generate film'}</button>
          <small>AI receives the brief, code, image names, focus points and directions{share&&vision?', plus reference thumbnails':''}. Provider charges may apply.</small>
          {ready&&<div className="cs-review">
            <b>Visual review</b>
            {vision?<>
              <small>Send eight sampled frames for feedback. Review uses one AI request. Automatic revision adds a second.</small>
              <label className="cs-check"><input type="checkbox" checked={auto} onChange={e=>autoReview(e.target.checked)}/>Apply one revision automatically</label>
              <button disabled={!canAsk} onClick={()=>direct('review')}>{auto?'Review and revise':'Review 8 frames'}</button>
            </>:<><small>Visual review uses GPT-4.1 mini. Switching also changes the AI Assistant model.</small>
              <button onClick={lib.useVisionModel}>Switch to GPT-4.1 mini</button></>}
            {lastReview&&<><p>{lastReview}</p><button onClick={()=>write(lastReview)}>Use as direction</button></>}
          </div>}
          {failed&&<button onClick={()=>view('Code')}>Inspect rejected code</button>}
        </>}
        {tab==='Assets'&&<>
          <div className="cs-row"><b>{isCanvas?'Screenshots':'Reference images'} · {p.assets.length}/6</b>
            {!locked&&<button className="cs-end" onClick={()=>view('Direction')}>Back to brief</button>}
          </div>
          <small>Add PNG, JPEG or WebP files in story order. Keep originals for relinking.</small>
          {!locked&&p.assets.length<6&&<label className="cs-file"><FileImage size={16}/>Add local images<input type="file" multiple accept="image/jpeg,image/webp,image/png" onChange={e=>{addImages(Array.from(e.target.files));e.target.value='';}}/></label>}
          {!locked&&p.assets.length>0&&!p.code&&<button disabled={needs} onClick={localReel}>Build local reel without AI</button>}
          {p.assets.map((a,i)=><div key={a.id} className="cs-asset">
            {images[a.id]&&<img src={images[a.id].thumb} alt=""/>}
            <div><b>{a.id}</b><small title={a.name}>{a.name}</small></div>
            {!images[a.id]&&<label className="cs-file">Relink<input type="file" accept="image/jpeg,image/webp,image/png" onChange={e=>addImages(Array.from(e.target.files),a.id)}/></label>}
            {!locked&&<div className="cs-row">
              <button aria-label={'Move '+a.id+' up'} disabled={!i} onClick={()=>moveAsset(i,-1)}>↑</button>
              <button aria-label={'Move '+a.id+' down'} disabled={i===p.assets.length-1} onClick={()=>moveAsset(i,1)}>↓</button>
              <button aria-label={'Remove '+a.id} onClick={()=>removeAsset(a)}><X size={14}/></button>
            </div>}
            {!locked&&<input className="cs-role" aria-label={'Direction for '+a.id} placeholder="What should the viewer notice?" maxLength={180} value={a.role||''} onChange={e=>patch({assets:p.assets.map(x=>x===a?{...a,role:e.target.value}:x)})}/>}
            {!locked&&isCanvas&&images[a.id]&&<FocusPoint asset={a} image={images[a.id]} onChange={focus=>patch({assets:p.assets.map(x=>x===a?{...a,focus}:x)})}/>}
          </div>)}
          {!locked&&(vision?<label className="cs-check"><input type="checkbox" checked={share} onChange={e=>sharing(e.target.checked)}/>Send reference thumbnails with AI requests</label>:<><small>Switch AI Assistant to include reference images in requests.</small><button onClick={lib.useVisionModel}>Switch to GPT-4.1 mini</button></>)}
          {!locked&&Object.entries(lib.media).filter(([k,v])=>v.mediaKind==='image'&&lib.fileFor(k)).map(([k,v])=><button key={k} onClick={()=>addImages([lib.fileFor(k)])}>{v.name}</button>)}
        </>}
        {tab==='Code'&&<>
          {failed&&<div className="cs-review"><b>{failed.truncated?'Incomplete draft':'Rejected draft'}</b><small className="cs-red">{failed.diagnostic}</small>
            <small>The working version is intact. Finishing or repairing sends the draft in another AI request. Charges may apply.</small>
            {failed.truncated&&<button className="cs-primary" onClick={()=>direct('continue',failed.request,failed)}>Finish script</button>}
            <button onClick={()=>direct('repair',failed.request,failed)}>Repair with AI</button>
            <details><summary>Inspect draft</summary><textarea readOnly value={failed.code} rows={8}/><button onClick={()=>patch({code:failed.code})}>Edit this draft</button></details>
          </div>}
          <div className="cs-row"><Code2 size={17}/><b>{isCanvas?'Canvas.js':'Composition.jsx'}</b><small className="cs-end">{p.code.length} / {codeLimit}</small></div>
          <textarea className="cs-source" aria-label="Composition code" rows={18} value={p.code} spellCheck={false} onChange={e=>patch({code:e.target.value})}/>
          {ready&&runButton}
          <details><summary>Runtime</summary>{isCanvas?<p>Export function draw({"{ctx, images, motion, t, width, height}"}) and draw a complete frame. Use images.asset1 with ctx.drawImage or motion.screen. Time is in seconds.</p>:<p>Export Scene for React, Remotion and SVG, or setup for Three.js. Combine them for a hybrid film. Export flat defaults for reusable fields. See the bundled guide for the interfaces.</p>}</details>
        </>}
        {tab==='Versions'&&<>
          <b>Production history</b>
          {!project&&<small>Save a preview or generate a film to start version history.</small>}
          {project?.versions.map((v,i)=><button className="cs-version" key={i} aria-pressed={version===i+1} onClick={()=>opener(i+1)}>
            <b>v{i+1} {project.approved===i+1?'· Approved':''}</b>
            <span>{v.history.findLast(h=>h.role==='You')?.text||v.name||'Manual edit'}</span></button>).reverse()}
          {!locked&&approved&&ready&&<>
            <b>Convert to template</b>
            <small>Choose the controls producers can edit. Saving checks eight default frames against this preview.</small>
            {Object.keys(p.params).map(k=><label className="cs-check" key={k}><input type="checkbox" checked={fields.includes(k)} onChange={e=>pick(e.target.checked?[...fields,k]:fields.filter(x=>x!==k))}/>{k}</label>)}
            {Object.keys(p.params).length>0&&<button className="cs-primary" disabled={!fields.length} onClick={convert}>Save template</button>}
            <button onClick={()=>direct('expose')}>Expose fields with AI</button>
            <small>AI refactoring uses one provider request and saves a new version only when samples match.</small>
          </>}
        </>}
        {tab==='Templates'&&<>
          {locked&&<>
            <b>{p.template}</b><Inputs {...{p,patch}}/>
            {!ready&&!needs&&<small>Run preview to check your changes.</small>}
            {approved&&ready&&textFields.length>0&&<details><summary>Batch render</summary>
              <label>Vary one text field<select value={batchKey} onChange={e=>column(e.target.value)}>{textFields.map(k=><option key={k}>{k}</option>)}</select></label>
              <textarea aria-label="Batch values" rows={4} placeholder="One value per line, up to 12" value={batch} onChange={e=>lines(e.target.value)}/>
              <button onClick={()=>render(true)}>Render batch to Media Pool</button>
            </details>}
          </>}
          <b>My templates</b>
          {templates.length===0&&<small>Approve a creative version, then select its fields in Versions.</small>}
          {templates.map(item=><button key={item.id} onClick={()=>useTemplate(item)}>{item.name} · {item.versions[0].fields.length} fields</button>)}
          <button onClick={()=>{const t=lowerThird();useTemplate({versions:[{...t,template:t.name,params:{name:'Alex Chen',role:'Field producer',accent:'#58dddd',showRole:true},fields:['name','role','accent','showRole']}]});}}>Studio ID · Starter template</button>

        </>}
        </fieldset>
      </aside>
    </main>
    <footer>
      <small role="status" className={error?'cs-red':''}>{busy||error||notice||(ready?'Preview ready':locked||library?'Motion Studio · Template settings':'Creative Studio · Local renderer')}</small>
      {busy?<button onClick={()=>job.current?.abort()}>Cancel</button>:<>
        {!library&&(!clean||!saved)&&saveButton}
        {clean&&saved&&!approved&&<button className="cs-primary" disabled={!ready} onClick={()=>{storeFilm({...project,approved:version});say('Approved '+tag(version));view('Versions');}}><Check size={15}/>Approve {tag(version)}</button>}
        {approved&&!rendered&&<button className="cs-primary" disabled={!ready} onClick={()=>render()}>Render to Media Pool</button>}
        {rendered&&<>
          <a href={rendered[1].url} download={rendered[1].name}><Download size={14}/>Download</a>
          {card&&<button onClick={()=>card.motionAssetKey===rendered[0]?attach(null,null):attach(...rendered)}>{card.motionAssetKey===rendered[0]?'Detach':'Attach to card'}</button>}
          <button className="cs-primary" onClick={()=>insert(...rendered)}>Add to Timeline</button>
        </>}
      </>}
    </footer>
  </dialog>;
}

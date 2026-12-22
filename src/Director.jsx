import React,{useState,useRef,useEffect,useMemo} from 'react';
import {Box,Play,Pause,SkipBack,Plus,Sparkles,ArrowUp,ArrowDown,Trash2,X,Undo2,Redo2,Download,Check,Maximize2,Minimize2} from 'lucide-react';
import {maxBrief,maxDirection,repairPrompt,fps,formats,blankPlan,readDirectors,ranges,planPrompt,codePrompt,storyboard,unpack,validatePlan} from './director.js';
import {makeStage,compilePreview,exportScene,loadAsset,releaseTree} from './director-render.js';
import {duo} from './duo.js';
import './director.css';

const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const tabs=['Storyboard','Objects','Assets','Code'];
const stamp=t=>Math.floor(t/60)+':'+(t%60).toFixed(2).padStart(5,'0');
const signature=p=>JSON.stringify([p.code,p.edits,p.shots,p.assets,p.duration,p.ratio,p.transparent,p.background]);
const requestSample='A 15-second product reveal with two metallic phones. Open on the camera glass, orbit the pair and hold the final title.';
function ShotList({p,patch,focus,active}){
  const total=p.shots.reduce((a,s)=>a+s.seconds,0);
  const set=(i,d)=>patch({shots:p.shots.map((s,j)=>i===j?{...s,...d}:s)});
  function reorder(shots){
    const edits=p.edits.flatMap(e=>{
      if(e.shot===null)return [e];
      const shot=shots.indexOf(p.shots[e.shot]);
      return shot<0?[]:[{...e,shot}];
    });
    patch({shots,edits});
  }
  const move=(i,n)=>{const next=[...p.shots];next.splice(i+n,0,...next.splice(i,1));reorder(next);};
  const remove=i=>{
    const next=p.shots.filter((s,j)=>j!==i);
    if(p.edits.some(e=>e.shot===i)&&!confirm('Remove this shot and its specific revisions?'))return;
    const n=Math.max(0,i-1),prior=next[n];
    const updated={...prior,seconds:+(prior.seconds+p.shots[i].seconds).toFixed(3)};
    patch({shots:next.map(s=>s===prior?updated:s),edits:p.edits.filter(e=>e.shot!==i).map(e=>e.shot>i?{...e,shot:e.shot-1}:e)});
  };
  function split(){
    const i=p.shots.reduce((a,s,j)=>s.seconds>p.shots[a].seconds?j:a,0);
    const next=[...p.shots],half=+(next[i].seconds/2).toFixed(3);
    next[i]={...next[i],seconds:half};
    next.splice(i+1,0,{title:'New shot',action:'',seconds:+(p.shots[i].seconds-half).toFixed(3)});
    patch({shots:next,edits:p.edits.map(e=>e.shot>i?{...e,shot:e.shot+1}:e)});
  }
  return <>
    <div className="ds-row"><b>{p.shots.length} shots</b><small className={Math.abs(total-p.duration)>.001?'ds-error':''}>{+total.toFixed(3)} / {p.duration}s</small>
      <button className="ds-right" disabled={p.shots.length>=10||p.shots.every(s=>s.seconds<.4)} onClick={split}><Plus size={13}/>Shot</button></div>
    {ranges(p.shots).map((s,i)=><div key={i} className={'ds-shot '+(active===i?'ds-on':'')}>
      <div className="ds-row">
        <button aria-label={'Preview shot '+(i+1)} onClick={()=>focus(i)}>{String(i+1).padStart(2,'0')}</button>
        <input aria-label={'Shot '+(i+1)+' title'} maxLength={90} value={s.title} onChange={e=>set(i,{title:e.target.value})}/>
        <input aria-label={'Shot '+(i+1)+' seconds'} type="number" step={.1} min={.2} max={30} value={s.seconds||''} onChange={e=>set(i,{seconds:Math.min(30,Math.max(0,+e.target.value))})}/>s
      </div>
      <textarea rows={3} placeholder="Describe the action and camera movement" aria-label={'Shot '+(i+1)+' action'} maxLength={600} value={s.action} onChange={e=>set(i,{action:e.target.value})}/>
      <div className="ds-row"><small>{stamp(s.start)} – {stamp(s.end)}</small>
        <button className="ds-right" aria-label="Move up" disabled={!i} onClick={()=>move(i,-1)}><ArrowUp size={14}/></button>
        <button aria-label="Move down" disabled={i===p.shots.length-1} onClick={()=>move(i,1)}><ArrowDown size={14}/></button>
        <button aria-label="Delete shot" disabled={p.shots.length===1} onClick={()=>remove(i)}><Trash2 size={14}/></button>
      </div>
    </div>)}
  </>;
}

function AssetPanel({p,add,linked,lib,sharing,share,patch}){
  const ref=useRef(),[video,setVideo]=useState('');
  useEffect(()=>()=>{if(video)URL.revokeObjectURL(video);},[video]);
  return <>
    <b>Local references</b>
    <label className="ds-upload">Import image or 3D model<input type="file" accept=".png,.jpg,.jpeg,.webp,.svg,.glb,.gltf" onChange={e=>{add(e.target.files[0]);e.target.value='';}}/></label>
    <small>PNG, JPEG, WebP, SVG or self-contained GLB / glTF. Reconnect originals after reopening the project.</small>
    {p.assets.map(a=><div key={a.id} className="ds-shot"><div className="ds-row"><strong>{a.id}</strong><small>{a.name}</small>
      <button className="ds-right" aria-label={'Remove '+a.id} onClick={()=>patch({assets:p.assets.filter(x=>x!==a)})}><Trash2 size={14}/></button></div>
      {linked.has(a.id)?<small>Linked · {a.type}</small>:<label className="ds-upload">Relink<input type="file" onChange={e=>add(e.target.files[0],a)}/></label>}</div>)}
    <label className="ds-upload">Open reference video<input type="file" accept="video/*" onChange={e=>{if(e.target.files[0])setVideo(URL.createObjectURL(e.target.files[0]));}}/></label>
    {video&&<><video ref={ref} src={video} controls muted playsInline/>
      <button onClick={()=>{
        const v=ref.current;if(!v?.videoWidth)return;v.pause();
        const c=document.createElement('canvas');c.width=Math.min(v.videoWidth,1920);c.height=v.videoHeight*c.width/v.videoWidth;
        c.getContext('2d').drawImage(v,0,0,c.width,c.height);
        c.toBlob(b=>{if(b)add(new File([b],'Frame-'+v.currentTime.toFixed(2)+'.jpg',{type:'image/jpeg'}));},'image/jpeg',.92);
      }}>Add current frame</button></>}
    {lib.quoteModel==='gpt-4.1-mini'?<label className="ds-check"><input type="checkbox" checked={sharing} onChange={e=>share(e.target.checked)}/>Send up to four image previews with AI requests</label>:
      <small>AI uses filenames and IDs. Select GPT-4.1 mini in AI Assistant to optionally send image previews.</small>}
    <b>Media Pool images</b>
    {Object.entries(lib.media).filter(([,a])=>a.mediaKind==='image'&&a.url).map(([id,a])=><button key={id} disabled={!lib.fileFor(id)} onClick={()=>add(lib.fileFor(id))}>{a.name}</button>)}
  </>;
}

export default function Director({lib,card,productions,saveProduction,switchStudio,register,insert,attach,close}){
  const projects=useMemo(()=>readDirectors(productions),[productions]);
  const initial=card?(projects.find(x=>x.id===lib.media[card.motionAssetKey]?.motionId)||projects.findLast(x=>x.cardId===card.id)):projects.at(-1);
  const fresh=()=>blankPlan([card?.body||card?.title,card?.notes].filter(Boolean).join('\n').slice(0,maxBrief),
    card?.sout>card?.sin?Math.min(30,Math.max(1,Math.round((card.sout-card.sin)*fps)/fps)):15);
  const [id,select]=useState(initial?.id||''),[version,view]=useState(initial?.approved||initial?.versions.length||0);
  const project=projects.find(x=>x.id===id),saved=project?.versions[version-1];
  const [p,set]=useState(()=>saved||fresh()),[tab,open]=useState(0),[request,write]=useState('');
  const [error,warn]=useState(''),[notice,say]=useState(''),[busy,work]=useState(''),[expanded,expand]=useState(false);
  const [frames,playable]=useState(null),[frame,seek]=useState(0),[playing,play]=useState(false),[scope,target]=useState('');
  const [failed,rejectTake]=useState(null);
  const retry=failed&&failed.base===p&&failed.scope===scope&&failed.request===request?failed:null;
  const overBrief=p.brief.length>maxBrief,overDirection=request.length>maxDirection;
  const [sharing,share]=useState(false),[linked,link]=useState(new Map()),[compiled,mark]=useState('');
  const dialog=useRef(null),canvas=useRef(null),stage=useRef(null),job=useRef(null),resources=useRef(new Map());
  const history=useRef({undo:[],redo:[]}),ready=!!frames&&compiled===signature(p);
  const clean=equal(p,saved||fresh()),approved=saved&&clean&&version===project.approved;
  const rendered=approved&&Object.entries(lib.media).find(([,a])=>a.motionId===id&&a.motionVersion===version&&a.url);
  const range=ranges(p.shots),active=range.findIndex(s=>frame/fps>=s.start&&frame/fps<s.end);
  const objects=useMemo(()=>{
    const map=new Map();
    if(frames)for(let i=0;i<frames.length;i++)for(const obj of frames[i])if(!map.has(obj.id))map.set(obj.id,{...obj,first:i});
    return [...map.values()];
  },[frames]);
  const [w,h]=formats[p.ratio],length=Math.round(p.duration*fps);
  const linkedCard=card&&(!project||project.cardId===card.id);
  useEffect(()=>{
    const el=dialog.current;
    if(!lib.keyDialog&&!el.open)el.showModal();else if(lib.keyDialog)el.close();
    return ()=>el.close();
  },[lib.keyDialog]);
  useEffect(()=>()=>{job.current?.abort();stage.current?.dispose();release();},[]);
  function release(){
    for(const v of resources.current.values())v.isTexture?v.dispose():releaseTree(v);
    resources.current=new Map();
  }
  useEffect(()=>{
    if(!ready||busy)return;
    try{stage.current.draw(frames[frame]||frames[0],p);}catch(e){warn(e.message);play(false);}
  },[frame,ready,frames,busy,p]);
  useEffect(()=>{
    if(!playing||!ready)return;
    let raf;const origin=performance.now()-frame*1000/fps;
    function tick(now){seek(Math.max(0,Math.floor((now-origin)*fps))%frames.length);raf=requestAnimationFrame(tick);}
    raf=requestAnimationFrame(tick);return ()=>cancelAnimationFrame(raf);
  },[playing,frames,ready]);
  function clear(){warn('');say('');}
  function replace(next){
    history.current.undo.push(p);if(history.current.undo.length>24)history.current.undo.shift();
    history.current.redo=[];set(next);
  }
  function patch(d){
    clear();play(false);replace({...p,...d});
    if(d.shots||d.code!==undefined)target('');
  }
  function scrub(n){play(false);seek(Math.max(0,Math.min(length-1,n)));}
  function focus(i){scrub(Math.round((range[i].start+range[i].seconds*.5)*fps));target('shot:'+i);}
  function chooseObj(obj){
    play(false);target(obj?'object:'+obj.id:'');
    if(obj&&!frames[frame]?.some(o=>o.id===obj.id))seek(obj.first);
  }
  function leave(){return !busy&&(clean||confirm('Discard the unsaved production changes?'));}
  function load(item,n=item?.approved||item?.versions.length||0,next=item?.versions[n-1]||fresh()){
    if(!leave())return false;
    clear();rejectTake(null);play(false);playable(null);mark('');select(item?.id||'');view(n);set(next);open(0);seek(0);target('');write('');
    stage.current?.reset(new Map());release();link(resources.current);share(false);
    history.current={undo:[],redo:[]};
    if(next.code)say('Choose Run preview to evaluate this saved composition locally.');
  }
  function save(){
    try{
      validatePlan(p);
      const next={id:id||crypto.randomUUID(),name:p.title||'Untitled production',approved:project?.approved||0,
        cardId:project?project.cardId:card?.id,versions:[...project?.versions||[],p]};
      saveProduction(next);select(next.id);view(next.versions.length);clear();say('Saved version '+next.versions.length);
    }catch(e){warn(e.message);}
  }
  async function run(label,fn){
    if(job.current)return;
    const task=new AbortController();job.current=task;clear();work(label);play(false);
    try{await fn(task.signal);}catch(e){if(!task.signal.aborted)warn(e.message||'The operation failed.');}
    finally{if(task.signal.aborted)say('Cancelled');work('');job.current=null;}
  }
  function add(file,relink){
    if(!file)return;
    run('Reading local asset…',async signal=>{
      if(!relink&&p.assets.length>=12)throw Error('Use up to 12 assets per production.');
      const type=/\.(glb|gltf)$/i.test(file.name)?'model':'image';
      if(relink&&type!==relink.type)throw Error('Select the original '+relink.type+'.');
      const resource=await loadAsset(file,type);signal.throwIfAborted();
      let n=1;
      while(p.assets.some(a=>a.id==='asset'+n)||resources.current.has('asset'+n))n++;
      const key=relink?.id||'asset'+n;
      resources.current.set(key,resource);link(new Map(resources.current));mark('');
      if(!relink)replace({...p,assets:[...p.assets,{id:key,type,name:file.name.slice(0,250)}]});
      say('Linked '+key+'. Refer to this ID in your brief.');
    });
  }
  function thumbnails(){
    if(!sharing||lib.quoteModel!=='gpt-4.1-mini')return;
    const list=p.assets.filter(a=>a.type==='image'&&linked.has(a.id)).slice(0,4);
    if(!list.length)return;
    return list.map((a,i)=>{
      const img=linked.get(a.id).image,c=document.createElement('canvas');
      c.width=480;c.height=Math.max(1,Math.min(900,480*img.height/img.width));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      return {id:'frame'+i,image:c.toDataURL('image/jpeg',.83)};
    });
  }
  function ask(prompt,signal,jsonOutput=false){
    const thumbs=thumbnails();
    const hint=thumbs?'\\nReference frames in order: '+p.assets.filter(a=>a.type==='image'&&linked.has(a.id)).slice(0,4).map(a=>a.id).join(', '):'';
    return lib.askForQuotes(prompt+hint,signal,thumbs,jsonOutput);
  }
  async function preview(next,signal,restriction,keepHistory=false){
    if(next.assets.some(a=>!linked.has(a.id)))throw Error('Relink missing files in Assets before previewing.');
    work('Building frames…');
    const f=await compilePreview(next,signal);signal.throwIfAborted();
    if(restriction&&ready){
      if(f.every((list,i)=>equal(list,frames[i])))throw Error('No change to the selected target. Try a more specific direction.');
      for(let i=0;i<f.length;i++){
        const shot=range[restriction.shot];
        const keep=o=>restriction.id?o.id!==restriction.id:i/fps<shot.start||i/fps>=shot.end;
        if(!equal(f[i].filter(keep),frames[i].filter(keep)))throw Error('That revision affected another object or shot. The previous take is intact.');
      }
    }
    const first=restriction?.shot!=null?Math.ceil(range[restriction.shot].start*fps):restriction?.id?frame:Math.round(f.length*.52);
    if(!stage.current)stage.current=makeStage(canvas.current);
    const g=stage.current;
    try{
      g.reset(resources.current);g.draw(f[Math.min(first,f.length-1)],next);
    }catch(e){g.reset(resources.current);if(ready)g.draw(frames[frame],p);throw e;}
    if(next!==p&&!keepHistory)replace(next);
    mark(signature(next));playable(f);seek(Math.min(first,f.length-1));open(1);
    say('Preview ready · '+f.length+' frames');
  }
  async function tryTake(result,revise,partial,signal,prior=null){
    const next={...p,chat:[...p.chat,{prompt:(revise?request:p.brief).slice(0,maxDirection),target:partial?scope:'Whole scene'}].slice(-12)};
    if(partial)next.edits=[...p.edits,{...partial,code:result}];else{next.code=result;next.edits=[];}
    try{
      if(!result.trim())throw Error('The AI returned an empty script.');
      await preview(next,signal,partial);
    }catch(e){
      if(!signal.aborted){
        const repeated=prior?.diagnostic===e.message;
        rejectTake({base:p,scope,request,revise,partial,code:result,diagnostic:e.message,repeated});
        open(3);
      }
      throw e;
    }
    rejectTake(null);write('');if(!partial)target('');
  }
  function generate(planOnly=false,revise=false,repair=null){
    if(!lib.hasQuoteKey)return lib.setupQuoteKey();
    if(planOnly&&p.code&&!confirm('Create a fresh storyboard? You can undo or return to a saved version.'))return;
    run(planOnly?'Planning shots…':repair?'Repairing code…':revise?'Directing the edit…':'Writing animation…',async signal=>{
      if(planOnly){
        const story=storyboard(await ask(planPrompt(p),signal,true),p);signal.throwIfAborted();
        replace(story);rejectTake(null);target('');open(0);say('Review the shots, then choose Generate scene.');return;
      }
      validatePlan(p);
      if(p.assets.some(a=>!linked.has(a.id)))throw Error('Relink missing files in Assets before generating.');
      const partial=revise&&scope?(scope.startsWith('shot:')?{id:'',shot:Number(scope.slice(5))}:{id:scope.slice(7),shot:null}):null;
      const prompt=codePrompt(p,revise?request:p.code?'Adapt the current design to this updated brief, shot order, timing and assets.':'',partial);
      const result=unpack(await ask(repair?repairPrompt(prompt,repair.code,repair.diagnostic,partial,repair.repeated):prompt,signal));
      signal.throwIfAborted();
      await tryTake(result,revise,partial,signal,repair);
    });
  }
  function restore(from,to){
    const stack=history.current,name=stack[from].pop();if(!name)return;
    stack[to].push(p);set(name);target('');clear();scrub(0);
    if(name.code&&signature(name)!==compiled&&name.assets.every(a=>linked.has(a.id)))run('Restoring…',signal=>preview(name,signal,null,true));
  }
  function render(){
    run('Rendering…',async signal=>{
      const blob=await exportScene(canvas.current,stage.current,frames,p,signal,n=>work('Rendering '+n+'%'));
      const file=new File([blob],(project.name.replace(/[\\/:*?"<>|]/g,'-')+'-v'+version+(p.transparent?'.webm':'.mp4')),{type:blob.type});
      register(file,{duration:p.duration,width:w,height:h,motionId:id,motionVersion:version,mediaKind:'video',director:true});
      say('Added to Media Pool. Download a copy for relinking.');
    });
  }
  const title=p.title||'New production';
  const end=()=>{if(leave())close();};
  const changeDuration=value=>{
    const n=Math.min(30,Math.max(1,Math.round(value*fps)/fps));
    if(n===p.duration)return;
    let left=n;
    const shots=p.shots.map((s,i)=>{const seconds=i===p.shots.length-1?+left.toFixed(3):+(s.seconds*n/p.duration).toFixed(3);left-=seconds;return {...s,seconds};});
    patch({duration:n,shots});
  };
  const tree=useMemo(()=>{
    const list=[];
    function walk(parent,depth){for(const o of objects.filter(x=>(x.parent||'')===parent)){list.push({...o,depth});walk(o.id,depth+1);}}
    walk('',0);return list;
  },[objects]);
  return <dialog aria-label="3D Studio" ref={dialog} className={'ds '+(expanded?'ds-expanded':'')} onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(expanded)expand(false);else end();}}>
    <header className="ds-row"><Box size={22}/><strong>3D Studio</strong>
      <select aria-label="Saved productions" disabled={!!busy} value={id} onChange={e=>load(projects.find(x=>x.id===e.target.value))}>
        <option value="">New production</option>{projects.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <button disabled={!!busy} onClick={()=>load(null)}><Plus size={15}/>New</button>
      <button disabled={!!busy} onClick={()=>{const d=duo();if(load(null,0,d)!==false)run('Opening demo…',signal=>preview(d,signal,null,true));}}>Phone Duo demo</button>
      <button className="ds-right" disabled={!!busy} onClick={()=>{if(leave())switchStudio(false);}}>2D Studio</button>
      <button aria-label="Close 3D Studio" disabled={!!busy} onClick={end}><X size={17}/></button>
    </header>
    <main>
      <section className="ds-left">
        <div className="ds-row"><strong>{title}</strong><small>{w} × {h} · {fps} fps · {p.transparent?'WebM':'MP4'}</small>
          <button className="ds-right" onClick={()=>expand(!expanded)} aria-label="Expand preview">{expanded?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button></div>
        <div className="ds-monitor">
          <div className="ds-view">
            <canvas ref={canvas} style={{aspectRatio:w+'/'+h,width:'min(100cqw, '+100*w/h+'cqh)',visibility:ready||busy.startsWith('Rendering')?'visible':'hidden'}}
              onClick={e=>{if(!ready||busy)return;const r=e.currentTarget.getBoundingClientRect();const k=stage.current.pick((e.clientX-r.x)/r.width,(e.clientY-r.y)/r.height);chooseObj(objects.find(o=>o.id===k));open(1);}}/>
            {!ready&&!busy.startsWith('Rendering')&&<div className="ds-empty"><Box size={36}/><b>{retry?'Your brief is still here':p.code?'Ready to preview':'Start with a brief'}</b>
              <span>{retry?'Open Code to inspect the script or repair it with AI.':p.code?'Run existing code locally or generate a scene to follow the revised brief.':'Plan the shots or generate a scene directly.'}</span>
              {p.code&&<button disabled={!!busy} onClick={()=>run('Building…',signal=>preview(p,signal))}>Run preview</button>}</div>}
          </div>
          <div className="ds-row ds-transport">
            <button disabled={!ready||!!busy} aria-label="First frame" onClick={()=>scrub(0)}><SkipBack size={15}/></button>
            <button disabled={!ready||!!busy} aria-label={playing?'Pause preview':'Play preview'} onClick={()=>play(!playing)}>{playing?<Pause size={17}/>:<Play size={17}/>}</button>
            <input type="range" aria-label="3D preview frame" min={0} max={length-1} value={Math.min(frame,length-1)} disabled={!ready||!!busy} onChange={e=>scrub(+e.target.value)}/>
            <small>{stamp(Math.min(frame,length-1)/fps)} / {p.duration}s</small>
          </div>
        </div>
        <div className="ds-beats">{range.map(s=><button key={s.index} disabled={!!busy} style={{flex:s.seconds+' 1 0'}} title={s.action}
          aria-pressed={active===s.index} onClick={()=>focus(s.index)}>{s.index+1} · {s.title}</button>)}</div>
        <div className="ds-prompt">
          {ready?<><div className="ds-row"><b>Direct</b><small className={overDirection?'ds-error':''}>{request.length} / {maxDirection}</small><select aria-label="Edit target" value={scope} disabled={!!busy} onChange={e=>{
            const k=e.target.value;if(k.startsWith('shot:'))focus(+k.slice(5));else chooseObj(objects.find(o=>o.id===k.slice(7)));}}>
            <option value="">Whole scene</option>
            <optgroup label="Shots">{range.map(s=><option key={s.index} value={'shot:'+s.index}>{s.index+1} · {s.title}</option>)}</optgroup>
            <optgroup label="Objects">{tree.map(o=><option key={o.id} value={'object:'+o.id}>{o.id}</option>)}</optgroup></select>
            <button className="ds-right" aria-label="Undo edit" disabled={!!busy||!history.current.undo.length} onClick={()=>restore('undo','redo')}><Undo2 size={15}/></button>
            <button aria-label="Redo edit" disabled={!!busy||!history.current.redo.length} onClick={()=>restore('redo','undo')}><Redo2 size={15}/></button></div>
            <textarea rows={2} aria-label="Revision" disabled={!!busy} value={request} onChange={e=>write(e.target.value)} aria-invalid={overDirection} placeholder="Try “Rotate this phone 25 degrees during the second shot.”"/>
          </>:<><div className="ds-row"><b>Creative brief</b><small>{lib.quoteModel}</small><small className={overBrief?'ds-error':''}>{p.brief.length} / {maxBrief}</small>
            <button className="ds-right" aria-label="Undo edit" disabled={!!busy||!history.current.undo.length} onClick={()=>restore('undo','redo')}><Undo2 size={15}/></button>
            <button aria-label="Redo edit" disabled={!!busy||!history.current.redo.length} onClick={()=>restore('redo','undo')}><Redo2 size={15}/></button></div>
            <textarea aria-label="Creative brief" rows={3} disabled={!!busy} placeholder={requestSample} value={p.brief} aria-invalid={overBrief} onChange={e=>patch({brief:e.target.value})}/></>}
          {(ready?overDirection:overBrief)&&<small className="ds-error" role="alert">Full text retained. Shorten by {(ready?request.length-maxDirection:p.brief.length-maxBrief)} characters to continue.</small>}
          <div className="ds-row"><small>AI receives brief, shots, asset names, code and recent edits{sharing?' plus image previews':''}. Charges may apply.</small>
            {!ready&&<button disabled={!!busy||overBrief||!p.brief.trim()||lib.readOnly} onClick={()=>generate(true)}>Plan shots</button>}
            <button className="ds-primary" disabled={!!busy||lib.readOnly||(ready?overDirection:overBrief)||!(ready?request:p.brief).trim()} onClick={()=>generate(false,ready)}><Sparkles size={14}/>{!lib.hasQuoteKey?'Set up AI':ready?'Apply direction':'Generate scene'}</button>
          </div>
        </div>
      </section>
      <aside>
        <nav>{tabs.map((t,i)=><button key={t} aria-pressed={tab===i} onClick={()=>open(i)}>{t}</button>)}</nav>
        <fieldset disabled={!!busy||lib.readOnly}>
          {tab===0&&<>
            <label>Name<input maxLength={100} value={p.title} placeholder="Untitled production" onChange={e=>patch({title:e.target.value})}/></label>
            <div className="ds-row"><label>Format<select value={p.ratio} onChange={e=>patch({ratio:e.target.value})}>{Object.keys(formats).map(r=><option key={r}>{r}</option>)}</select></label>
              <label>Seconds<input aria-label="Duration" type="number" step={.2} min={1} max={30} value={p.duration} onChange={e=>changeDuration(+e.target.value)}/></label>
              <label>Backdrop<input type="color" disabled={p.transparent} value={p.background} onChange={e=>patch({background:e.target.value})}/></label></div>
            <label className="ds-check"><input type="checkbox" checked={p.transparent} onChange={e=>patch({transparent:e.target.checked})}/>Transparent background</label>
            <ShotList p={p} patch={patch} focus={focus} active={active}/>
          </>}
          {tab===1&&<><div className="ds-row"><b>Scene hierarchy</b><small>{objects.length} objects</small></div>
            {!ready?<small>Run a preview to select objects.</small>:<div className="ds-tree">
            {tree.map(o=><button key={o.id} style={{paddingLeft:10+Math.min(o.depth,6)*15}} aria-pressed={scope==='object:'+o.id}
              onClick={()=>chooseObj(o)}><i style={{background:o.color||'#95a6c5'}}/>{o.id}<small>{o.type}</small></button>)}</div>}
            {!!p.chat.length&&<details><summary>Recent directions</summary>{[...p.chat].reverse().map((v,i)=><p key={i}><b>{v.target}</b><br/>{v.prompt}</p>)}</details>}
          </>}
          {tab===2&&<AssetPanel {...{p,add,linked,lib,sharing,share,patch}}/>}
          {tab===3&&retry&&<div className="ds-repair">
            <b>{retry.partial?'Revision':'Scene'} could not run</b>
            <small className="ds-error">{retry.diagnostic}</small>
            {retry.repeated&&<small>The same error returned. Try editing the reported value in the failed code and test locally before paying for another repair.</small>}
            <small>{ready?'Previous preview kept. ':''}Repair sends the failed code and error with your request. Charges may apply.</small>
            <div className="ds-row">
              <button className="ds-primary" onClick={()=>generate(false,retry.revise,retry)}>Repair with AI</button>
              <button onClick={()=>{rejectTake(null);clear();}}>Dismiss</button>
            </div>
            <details><summary>Inspect failed code</summary>
              <textarea rows={10} className="ds-code" spellCheck={false} aria-label="Failed code" value={retry.code} onChange={e=>rejectTake({...retry,code:e.target.value})}/>
              <button onClick={()=>run('Checking edits…',signal=>tryTake(retry.code,retry.revise,retry.partial,signal))}>Test edited code</button>
            </details>
          </div>}
          {tab===3&&<><div className="ds-row"><b>Creative code</b><button className="ds-right" onClick={()=>run('Building…',signal=>preview(p,signal))} disabled={!p.code.trim()}>Run preview</button></div>
            <small>Isolated JavaScript · t in seconds · 25 fps. Use add(type, id, options) to place objects.</small>
            <textarea className="ds-code" spellCheck={false} aria-label="Animation code" rows={17} maxLength={24000} value={p.code} onChange={e=>patch({code:e.target.value})}/>
            {p.edits.map((edit,i)=><details key={i}><summary>{edit.id||'Shot '+(edit.shot+1)} · override {i+1}</summary>
              <textarea className="ds-code" rows={6} value={edit.code} maxLength={4000} onChange={e=>patch({edits:p.edits.map((v,k)=>k===i?{...v,code:e.target.value}:v)})}/>
              <button onClick={()=>patch({edits:p.edits.filter((_,k)=>k!==i)})}>Remove override</button></details>)}
            <details><summary>Example</summary><code>add("knot","Orbit",&#123;r:[t*18,t*45,0],s:2.6,color:"#ffb347",metal:.8&#125;);</code></details>
          </>}
        </fieldset>
      </aside>
    </main>
    <footer className="ds-row">
      {project&&<select aria-label="3D version" value={version} disabled={!!busy} onChange={e=>load(project,+e.target.value)}>{project.versions.map((_,i)=><option key={i} value={i+1}>v{i+1}{project.approved===i+1?' · Approved':''}</option>)}</select>}
      <small className={error?'ds-error':''} role="status">{busy||error||notice||(!ready&&p.code?'Preview changes before approval.':lib.quoteModel)}</small>
      {busy?<button className="ds-right" onClick={()=>job.current?.abort()}>Cancel</button>:<>
        <button className="ds-right" disabled={lib.readOnly||overBrief||clean||!p.code&&!p.brief} onClick={save}>Save version</button>
        {clean&&saved&&!approved&&<button className="ds-primary" disabled={!ready||lib.readOnly} onClick={()=>{saveProduction({...project,approved:version});say('Approved v'+version);}}><Check size={15}/>Approve v{version}</button>}
        {approved&&!rendered&&<button className="ds-primary" disabled={!ready||lib.readOnly} onClick={render}>Render to Media Pool</button>}
        {rendered&&<><a href={rendered[1].url} download={rendered[1].name}><Download size={15}/>Download</a>
          {linkedCard&&card.motionAssetKey!==rendered[0]&&<button onClick={()=>attach(...rendered)}>Attach to card</button>}
          {linkedCard&&card.motionAssetKey===rendered[0]&&<button onClick={()=>attach(null,null)}>Detach</button>}
          <button className="ds-primary" onClick={()=>insert(...rendered)}>Add to Timeline</button></>}
      </>}
    </footer>
  </dialog>;
}

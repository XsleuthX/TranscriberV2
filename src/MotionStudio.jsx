import React,{useEffect,useRef,useState,useMemo} from 'react';
import {CustomPanel} from './CustomAnimation.jsx';
import {customBrief,customReply,recentTurns} from './custom-motion.js';
import MotionPreview,{usePhoto} from './MotionPreview.jsx';
import {Clapperboard,Check,Copy,Plus,Sparkles,X,Download} from 'lucide-react';
import {renderMotion} from './MotionScene.jsx';
import {copyStyle,timing,defaults,fps,fromCard,motionBrief,proposal,ratios,readProjects,templates} from './motion.js';
import './motion.css';
import {readFilms} from './creative.js';
import {readDirectors} from './director.js';

function Timing({spec,change}){
  const {enter,exit,hold}=timing(spec);
  const max=Math.min(50,Math.floor(spec.duration*fps*.4));
  return <details className="ms-timing">
    <summary>Animation timing <span>{(enter/fps).toFixed(2)}s in · {(exit/fps).toFixed(2)}s out</span></summary>
    <div className="ms-grid">
      {['intro','outro'].map((k,i)=><label key={k}>{i?'Exit':'Entrance'} · {i?exit:enter} frames
        <input aria-label={i?'Exit frames':'Entrance frames'} type="range" min={0} max={max} value={i?exit:enter}
          onChange={e=>change({[k]:+e.target.value/fps})}/></label>)}
    </div>
    <div className="ms-line"><small>Hold · {(hold/fps).toFixed(2)}s</small>
      <button onClick={()=>change({intro:0,outro:0})}>Cut in / out</button>
      <button onClick={()=>change({intro:.7,outro:.38})}>Reset timing</button>
    </div>
  </details>;
}

function Looks({spec,change}){
  return <div className="ms-looks" role="group" aria-label="Lower third style">
    {['Classic','Ribbon','Editorial'].map(look=><button key={look} aria-pressed={look===spec.look}
      onClick={()=>change({look})}><span className={'ms-example '+look} style={{'--ms-accent':spec.accent,'--ms-panel':spec.background}}>
        <i/><i/></span>{look}</button>)}
  </div>;
}

function Fields({startCustom,masters,useMaster,spec:s,change,media,upload,fromStory,approvedStyles}){
  const field=(key,opts)=><select aria-label={{ratio:'Format',motion:'Entrance',position:'Position',side:'Side'}[key]} value={s[key]} onChange={e=>change({[key]:e.target.value})}>
    {opts.map(v=><option key={v}>{v}</option>)}</select>;
  const series=['bars','steps'].includes(s.template);
  const item=(i,key,value)=>change({[key]:s[key].map((v,j)=>i===j?value:v)});
  return <>
    <div className="ms-grid">
      <label>Template<select aria-label="Template" value={s.template} onChange={e=>{
        if(e.target.value.startsWith('template:'))return useMaster(e.target.value);
        if(e.target.value==='custom')return startCustom();
        const next=defaults(e.target.value),sample=defaults(s.template);
        change({...copyStyle(next,s),position:next.position,duration:s.duration,ratio:s.ratio,imageKey:s.imageKey,
          ...(fromStory||s.title!==sample.title||s.subtitle!==sample.subtitle?{title:s.title,subtitle:s.subtitle}:{})});
      }}>
        {masters.length>0&&<optgroup label="My templates">{masters.map(item=><option key={item.id} value={'template:'+item.id}>{item.name}</option>)}</optgroup>}
        <optgroup label="Built-in templates">{Object.entries(templates).filter(([key])=>key!=='custom').map(([key,label])=><option key={key} value={key}>{label}</option>)}</optgroup>
        <optgroup label="Legacy"><option value="custom">AI animation</option></optgroup>
      </select></label>
      <label>Format{field('ratio',Object.keys(ratios))}</label>
    </div>
    {approvedStyles.length>0&&<label>Reuse approved style
      <select aria-label="Reuse approved style" value="" onChange={e=>{
        const donor=approvedStyles.find(p=>p.id===e.target.value);
        if(donor)change(copyStyle(s,donor.versions[donor.approved-1].spec));
      }}>
        <option value="">Choose a style · keep my text</option>
        {approvedStyles.map(p=><option key={p.id} value={p.id}>{p.name} · {templates[p.versions[p.approved-1].spec.template]} · v{p.approved}</option>)}
      </select></label>}
    {s.template==='lower'&&<Looks spec={s} change={change}/>}
    {s.template==='photo'&&<div className="ms-line"><label className="ms-grow">Media Pool photo
      <select value={s.imageKey} onChange={e=>change({imageKey:e.target.value})}>
        <option value="">Choose a photo</option>
        {Object.entries(media).filter(([,a])=>a.mediaKind==='image').map(([id,a])=>
          <option value={id} key={id}>{a.name}{!a.url?' (offline)':''}</option>)}
      </select></label><label className="ms-upload">Import<input type="file" accept="image/png,image/jpeg,image/webp"
        onChange={e=>{const file=e.target.files[0];if(file)change({imageKey:upload(file)});e.target.value='';}}/></label></div>}
    <label>{s.template==='statistic'?'Number and unit':'Title'}<input maxLength={100} value={s.title} onChange={e=>change({title:e.target.value})}/></label>
    <label>Second line<input maxLength={150} value={s.subtitle} onChange={e=>change({subtitle:e.target.value})}/></label>
    {series&&<div className="ms-series">{s.labels.map((v,i)=><div key={i} className="ms-line">
      <input aria-label={'Label '+(i+1)} maxLength={40} value={v} onChange={e=>item(i,'labels',e.target.value)}/>
      {s.template==='bars'&&<input aria-label={'Value '+(i+1)} type="number" min={0} max={1e9} value={s.values[i]}
        onChange={e=>item(i,'values',Math.max(0,Math.min(1e9,+e.target.value)))}/>}
    </div>)}</div>}
    <div className="ms-grid">
      <label>Accent<input type="color" value={s.accent} onChange={e=>change({accent:e.target.value})}/></label>
      <label>{s.template==='lower'?'Panel':'Background'}<input type="color" disabled={s.template==='photo'||(s.transparent&&s.template!=='lower')}
        value={s.background} onChange={e=>change({background:e.target.value})}/></label>
      <label>Duration (s)<input type="number" min="1" max="30" step=".2" value={s.duration}
        onChange={e=>change({duration:Math.round(Math.min(30,Math.max(1,+e.target.value))*fps)/fps})}/></label>
      <label>Entrance{field('motion',['Slide','Rise','Fade'])}</label>
      {!series&&s.template!=='statistic'&&<label>Position{field('position',['Top','Center','Bottom'])}</label>}
      {s.template==='lower'&&<label>Side{field('side',['Left','Right'])}</label>}
      <label className={s.template==='lower'?'ms-wide':''}>Text size · {s.size}%<input type="range" min={60} max={140} value={s.size} onChange={e=>change({size:+e.target.value})}/></label>
    </div>
    <Timing spec={s} change={change}/>
    {s.template!=='photo'&&<label className="ms-check"><input type="checkbox" checked={s.transparent} onChange={e=>change({transparent:e.target.checked})}/> Transparent background</label>}
  </>;
}

const Creative=React.lazy(()=>import('./CreativeStudio.jsx'));
const Director=React.lazy(()=>import('./Director.jsx'));
export default function MotionStudio(props){
  if(props.creative)return <Creative {...props}/>;
  return props.director?<Director {...props}/>:<Graphics {...props}/>;
}
function Graphics({switchStudio,lib,card,data,save,register,insert,attach,close,preview,films,productions}){
  const masters=useMemo(()=>readFilms(films).filter(x=>x.master),[films]);
  const hasLegacy=useMemo(()=>readDirectors(productions).length>0,[productions]);
  const [expanded,expand]=useState(false);
  const projects=useMemo(()=>readProjects(data),[data]);
  const attached=lib.media[card?.motionAssetKey];
  const initial=card?(projects.find(p=>p.id===attached?.motionId&&p.cardId===card.id)||projects.findLast(p=>p.cardId===card.id)):projects.at(-1);
  const [id,select]=useState(initial?.id||''),[version,view]=useState(initial?.approved||initial?.versions.length||0);
  const project=projects.find(p=>p.id===id),versions=project?.versions||[],saved=versions[version-1];
  const [spec,set]=useState(saved?.spec||fromCard(card)),[name,rename]=useState(project?.name||card?.title||'');
  const [request,write]=useState(project?'':card?.notes?.slice(0,1600)||''),[lastPrompt,remember]=useState('');
  const [compare,pair]=useState(0),[busy,work]=useState(''),[notice,say]=useState(''),[error,warn]=useState('');
  const custom=spec.template==='custom';
  const [selected,target]=useState(''),[turns,converse]=useState(saved?.turns||[]),[jump,go]=useState(null);
  const history=useRef({past:[],future:[]});
  const item=custom?spec.layers.find(l=>l.id===selected):null;
  const dialog=useRef(null),job=useRef(null);
  const [width,height]=ratios[spec.ratio];
  const photo=usePhoto(spec.template==='photo'?lib.media[spec.imageKey]?.url:null);
  const missing=spec.template==='photo'&&!photo?.img;
  const empty=custom?!spec.layers.length:spec.template==='lower'&&!spec.title.trim() || !spec.title.trim()&&!spec.subtitle.trim()&&['statistic','title'].includes(spec.template);
  const dirty=JSON.stringify(spec)!==JSON.stringify(saved?.spec||fromCard(card))||(custom&&!!saved&&JSON.stringify(turns)!==JSON.stringify(saved.turns||[]));
  const unsaved=(custom&&!saved&&!spec.layers.length?!!turns.length:dirty)||name!==(project?.name||card?.title||'');
  const approved=!!saved&&project.approved===version&&!unsaved;
  const rendered=approved&&Object.entries(lib.media).find(([,a])=>a.motionId===id&&a.motionVersion===version&&a.url);
  const linked=card&&(!id||project?.cardId===card.id);
  const cardText=linked?fromCard(card):null;
  useEffect(()=>{
    const el=dialog.current;
    if(lib.keyDialog)el.close();else if(!el.open)el.showModal();
    return ()=>el.close();
  },[lib.keyDialog]);
  useEffect(()=>()=>job.current?.abort(),[]);
  const clear=()=>{warn('');say('');};
  function resetSession(list=[]){
    history.current={past:[],future:[]};target('');converse(list);go(null);
  }
  const snapshot=()=>({spec,selected,turns,lastPrompt});
  function checkpoint(){
    const h=history.current;
    h.past.push(snapshot());if(h.past.length>40)h.past.shift();h.future=[];
  }
  function step(from,to){
    const h=history.current,prior=h[from].pop();
    if(!prior)return;
    h[to].push(snapshot());clear();set(prior.spec);target(prior.selected);converse(prior.turns);remember(prior.lastPrompt);
    const l=prior.spec.layers.find(x=>x.id===prior.selected);
    go({pct:l?(l.start+l.end)/2:55});
  }
  function choose(id,seek=false,added){
    if(busy)return;
    target(id);
    const l=added||spec.layers?.find(x=>x.id===id);
    if(l&&(seek||added))go({pct:(l.start+l.end)/2});
  }
  const change=patch=>{
    if(custom)checkpoint();
    clear();set(prev=>({...prev,...patch}));
  };
  const editor=custom?{spec,item,selected,choose,patch:change,jump,disabled:!!busy||lib.readOnly,
    undo:()=>step('past','future'),redo:()=>step('future','past'),
    canUndo:history.current.past.length>0,canRedo:history.current.future.length>0}:null;
  const leave=()=>!busy&&(!unsaved||window.confirm('Discard unsaved animation edits?'));
  function startCustom(){
    if(!leave())return;
    const base=defaults('custom');
    clear();resetSession();select('');view(0);pair(0);rename(card?.title||'');remember('');
    set({...base,ratio:spec.ratio,duration:spec.duration,transparent:!!card&&fromCard(card).transparent});
    write(card?[card.body||card.title,card.notes].filter(Boolean).join('\n').slice(0,1600):'');
    requestAnimationFrame(()=>dialog.current?.querySelector('textarea[aria-label="Animation prompt"]')?.focus());
  }
  function load(p,n=p?.approved||p?.versions.length||0){
    if(!leave())return;
    clear();select(p?.id||'');view(n);rename(p?.name||card?.title||'');set(p?.versions[n-1]?.spec||fromCard(card));
    resetSession(p?.versions[n-1]?.turns);write('');remember('');pair(0);
  }
  function commit(copy=false){
    const newId=copy||!id?crypto.randomUUID():id;
    const list=copy?[]:versions;
    const label=(name.trim()||spec.title.trim()||templates[spec.template]).slice(0,70)+(copy?' copy':'');
    const next={id:newId,name:label,cardId:copy?null:(project?project.cardId:card?.id),approved:copy?0:project?.approved||0,
      versions:[...list,{spec,...(custom?{turns}:{}),prompt:lastPrompt,parent:copy?0:version}]};
    if(custom)resetSession(turns);
    save(next);select(newId);view(next.versions.length);rename(label);pair(0);remember('');clear();say('Saved v'+next.versions.length);
  }
  async function run(label,task){
    if(job.current)return;
    const ctrl=new AbortController();job.current=ctrl;clear();work(label);
    try{await task(ctrl.signal);}
    catch(e){if(!ctrl.signal.aborted)warn(e.message||'Unable to complete this action.');}
    finally{if(ctrl.signal.aborted)say('Cancelled');work('');job.current=null;}
  }
  function generate(){
    if(!lib.hasQuoteKey)return lib.setupQuoteKey();
    run('Designing…',async signal=>{
      if(custom){
        const scope=item?.id||'';
        const prompt=customBrief(spec,scope,turns,request,versions[compare-1]?.spec);
        const result=await lib.askForQuotes(prompt,signal);
        signal.throwIfAborted();
        let update;
        try{update=customReply(result,spec,scope);}
        catch(e){throw Error((scope?'Only the selected element can change. ':'')+e.message+' Your design is unchanged.');}
        checkpoint();
        set(update.spec);remember(request);
        converse(recentTurns([...turns,{request,reply:update.reply,target:item?.name||'Whole scene'}]));
        const changed=update.spec.layers.find(l=>l.id===scope);
        if(!update.advice)go(changed?{pct:(changed.start+changed.end)/2}:{pct:0,play:true});
        write('');say(update.reply);
        return;
      }
      const result=await lib.askForQuotes(motionBrief(spec,request,versions[compare-1]?.spec),signal);
      signal.throwIfAborted();
      set(proposal(result,spec));remember(request);write('');say('Preview updated. Save a version to keep this edit.');
    });
  }
  function render(){
    run('Rendering 0%',async signal=>{
      const blob=await renderMotion(spec,photo?.img,signal,n=>work('Rendering '+n+'%'));
      signal.throwIfAborted();
      if(!blob.size)throw Error('The encoder returned an empty file.');
      const file=new File([blob],name.replace(/[\\/:*?"<>|]/g,'-')+'-v'+version+(spec.transparent?'.webm':'.mp4'),
        {type:spec.transparent?'video/webm':'video/mp4'});
      register(file,{duration:spec.duration,width,height,motionId:id,motionVersion:version,mediaKind:'video'});
      say('Added to Media Pool. Download a copy for relinking.');
    });
  }
  const end=()=>{if(leave())close();};
  return <dialog className="ms" ref={dialog} aria-label="Motion Studio" onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(expanded)expand(false);else end();}}>
    <header className="ms-line">
      <Clapperboard size={21}/><strong>Motion Studio</strong>
      <select aria-label="Saved animations" value={id} disabled={!!busy} onChange={e=>{if(e.target.value==='legacy:3d'){if(leave())switchStudio(true);return;}load(projects.find(p=>p.id===e.target.value));}}>
        <option value="">New animation</option>
        {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        {hasLegacy&&<option value="legacy:3d">Open saved 3D projects…</option>}
      </select>
      <button disabled={!!busy} onClick={()=>load(null)}><Plus size={15}/>{custom?'Templates':'New'}</button>
      <button className="ms-blue" disabled={!!busy} onClick={()=>{if(leave())switchStudio('templates');}}>My templates</button>
      <button className="ms-blue" disabled={!!busy||lib.readOnly} onClick={()=>{if(leave())switchStudio('creative');}}>Creative Studio</button>
      <button disabled={!!busy||!!missing||empty||lib.readOnly} onClick={()=>commit(true)}><Copy size={15}/>Duplicate</button>
      <button className="ms-end" aria-label="Close Motion Studio" disabled={!!busy} onClick={end}><X size={20}/></button>
    </header>
    <main className={expanded?"ms-expanded":""}>
      <section className="ms-left">
        <MotionPreview editor={editor} expanded={expanded} expand={expand} spec={spec} media={lib.media} photo={photo} preview={preview} busy={!!busy}
          reference={versions[compare-1]?.spec} compare={compare}
          label={unsaved||!saved?'Draft':('v'+version+(approved?' · Approved':''))}/>
        <details key={custom?'custom':'settings'} className="ms-brief" open={custom}>
          <summary>{custom?'AI animation':'Adjust template with AI'}</summary>
          <div className="ms-line">
            {custom?<div className="ms-line ca-scope"><b>{item?'Editing':spec.layers.length?'Whole scene':'Describe your animation'}</b>
              {item&&<button aria-label="Return to whole scene" title="Return to whole scene" disabled={!!busy} onClick={()=>choose('')}>{item.name} <X size={13}/></button>}</div>
              :<b>Describe a change</b>}
            <small>{lib.quoteModel}</small></div>
          <textarea disabled={!!busy} aria-label="Animation prompt" rows={2} maxLength={1600} value={request} onChange={e=>write(e.target.value)}
            onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing&&request.trim()&&!lib.readOnly&&!busy){e.preventDefault();generate();}}}
            placeholder={custom?(item?'Try “Make this gold and delay it by half a second.”':spec.layers.length?'Describe the next change or select an element in the preview.':'Try “Draw a path between two cities, then animate a small plane along it.”'):'Try “Use a jade accent and let the name rise gently into place.”'}/>
          <div className="ms-line"><small>{custom?'AI receives this prompt, recent chat and visible designs. Charges may apply.':<>AI receives this prompt and {compare?'both visible designs’':'this design’s'} settings. Charges may apply.</>}</small>
            <button className="ms-blue" disabled={!!busy||!request.trim()||lib.readOnly} onClick={generate}><Sparkles size={16}/>{!lib.hasQuoteKey?'Set up AI':custom?item?'Edit element':spec.layers.length?'Edit scene':'Generate animation':'Update preview'}</button></div>
        </details>
      </section>
      <fieldset disabled={!!busy||lib.readOnly}>
        <label>Animation name<input value={name} placeholder={spec.title||'Untitled animation'} maxLength={75} onChange={e=>rename(e.target.value)}/></label>
        {!custom&&cardText?.title&&(cardText.title!==spec.title||cardText.subtitle!==spec.subtitle)&&
          <button title={cardText.title+' '+cardText.subtitle}
            onClick={()=>{change({title:cardText.title,subtitle:cardText.subtitle});remember('');}}>Use current Story card text</button>}
        {custom?<CustomPanel editor={editor} turns={turns}/>:<Fields masters={masters} useMaster={k=>{if(leave())switchStudio(k);}} startCustom={startCustom} approvedStyles={projects.filter(p=>p.approved&&p.id!==id)} spec={spec} fromStory={linked} change={change} media={lib.media} upload={file=>register(file,{duration:5,mediaKind:'image'})}/>}
        {!custom&&empty&&<small>Add the main text before saving.</small>}
        {missing&&<small>Choose or relink a photo before saving.</small>}
        {card?.motionAssetKey&&<div className="ms-line"><small>On this card · {card.motionName} {!lib.media[card.motionAssetKey]?.url?'(offline)':''}</small>
          <button disabled={unsaved} onClick={()=>attach(null,null)}>Detach</button></div>}
        {saved&&!custom&&<details><summary>Version details</summary><small>{saved.parent?'Based on v'+saved.parent:'Original'} · {saved.prompt||'Manual design'}</small></details>}
      </fieldset>
    </main>
    <footer>
      {(error||notice||busy)&&<div role="status" className={'ms-line ms-status'+(error?' ms-error':'')}>{busy||error||notice}
        {busy&&<button onClick={()=>job.current?.abort()}>Cancel</button>}</div>}
      <div className="ms-line ms-actions">
        {!!saved&&<>
          <select aria-label="Version" value={version} disabled={!!busy} onChange={e=>load(project,+e.target.value)}>
            {versions.map((v,i)=><option key={i} value={i+1}>v{i+1}{project.approved===i+1?' · Approved':''}</option>)}
          </select>
          <select aria-label="Compare versions" value={compare} onChange={e=>pair(+e.target.value)}>
            <option value={0}>Compare</option>{versions.map((v,i)=><option key={i} value={i+1}>With v{i+1}</option>)}
          </select>
          {unsaved&&<button disabled={!!busy} onClick={()=>load(project,version)}>Reset</button>}
        </>}
        <div className="ms-grow"/>
        <button className={unsaved||!saved?'ms-primary':''} disabled={!!busy||lib.readOnly||!!missing||empty||!!saved&&!unsaved&&version===versions.length}
          onClick={()=>commit()}>{saved&&!unsaved&&version<versions.length?'Restore as new':'Save version'}</button>
        {saved&&!approved&&<button className={!unsaved?'ms-primary':''} disabled={!!busy||unsaved||lib.readOnly||!!missing}
          onClick={()=>{save({...project,approved:version});clear();say('Approved v'+version+'. Existing timeline clips stay on their original versions.');}}><Check size={16}/>Approve v{version}</button>}
        {approved&&!rendered&&<small>Local export · Remotion reports usage</small>}
        {approved&&!rendered&&<button className="ms-primary" disabled={!!busy||lib.readOnly||!!missing} onClick={render}>Render to Media Pool</button>}
        {rendered&&<>
          <a download={rendered[1].name} href={rendered[1].url}><Download size={15}/>Download</a>
          {linked&&card.motionAssetKey!==rendered[0]&&<button disabled={!!busy||lib.readOnly} onClick={()=>attach(rendered[0],rendered[1])}>Attach to card</button>}
          <button className="ms-primary" disabled={!!busy||lib.readOnly} onClick={()=>insert(rendered[0],rendered[1])}>Add to Timeline</button>
        </>}
      </div>
    </footer>
  </dialog>;
}

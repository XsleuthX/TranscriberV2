import React,{useRef,useState} from 'react';
import {ArrowDown,ArrowUp,Copy,Trash2,Sparkles,MessageCircle,Layers,Undo2,Redo2} from 'lucide-react';
import {layer,kinds,effects,maxLayers} from './custom-motion.js';
import {pose} from './custom-paint.js';
import {ratios,timing} from './motion.js';
import './custom-animation.css';

export function example(){
  const layers=[
    {id:'glow',name:'Sky',type:'ellipse',x:82,y:48,w:61,h:108,color:'#10354b',enter:'fade'},
    {id:'orbit',name:'Orbit',type:'ring',x:75,y:49,w:34,h:60.44,stroke:2,color:'#3c7182',enter:'draw',speed:45},
    {id:'moon',name:'Moon',type:'ellipse',x:75,y:49,w:23,h:40.89,color:'#ffc976',enter:'pop',start:7,speed:21},
    {id:'shadow',name:'Eclipse',type:'ellipse',x:75,y:49,w:23,h:40.89,color:'#10354b',start:8,enter:'fade',speed:6,
      keys:[{at:0,x:102,y:42},{at:58,x:80,y:45},{at:100,x:76,y:48}]},
    {id:'star',name:'Orbiting star',type:'polygon',points:[[50,0],[61,38],[100,50],[61,62],[50,100],[39,62],[0,50],[39,38]],
      x:58,y:49,w:3,h:5.33,color:'#fff6d9',enter:'pop',keys:[{at:30,x:61,y:32},{at:60,x:71,y:19.6},{at:100,x:85,y:24.4,angle:180}]},
    {id:'kicker',name:'Series',type:'text',text:'FIELD NOTES    /    01',color:'#71dacc',x:27,y:29,w:38,h:4,bold:true,align:'left',enter:'wipe',speed:22},
    {id:'title',name:'Headline',type:'text',text:'An eclipse',x:29,y:45,w:42,h:16,align:'left',start:6,enter:'rise',speed:25},
    {id:'rule',name:'Gold rule',type:'box',x:12,y:60,w:8,h:.65,color:'#ffc976',enter:'grow',start:18,speed:20},
    {id:'caption',name:'Caption',type:'text',text:'When shadows meet the light',x:30,y:69,w:44,h:6,color:'#cedfe9',align:'left',bold:false,start:24,enter:'rise',speed:22}
  ].map(layer);
  return {title:'An eclipse',background:'#0b2235',transparent:false,ratio:'16:9',duration:6,layers};
}

const round=n=>Math.round(n*100)/100;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
function move(l,dx,dy){
  const shift=(n,d)=>round(clamp(n+d,-100,200));
  return {...l,x:shift(l.x,dx),y:shift(l.y,dy),keys:l.keys.map(k=>({...k,...(k.x!=null?{x:shift(k.x,dx)}:{}),...(k.y!=null?{y:shift(k.y,dy)}:{})}))};
}
export function Targets({editor,frame,pause}){
  const {spec,selected,choose,patch,disabled}=editor;
  const [w,h]=ratios[spec.ratio];
  const pct=Math.min(100,100*frame/(timing(spec).frames-1));
  const drag=useRef(null);
  const [offset,setOffset]=useState(null);
  if(!spec.layers.length)return <div className="ca-blank">
    <Sparkles size={28}/><strong>What should move?</strong>
    <span>Describe the scene below or try an editable example.</span>
    <button disabled={disabled} onClick={()=>patch(example())}>Try an eclipse</button>
  </div>;
  function delta(e){
    const d=drag.current;
    return {dx:(e.clientX-d.x)/d.w*100,dy:(e.clientY-d.y)/d.h*100};
  }
  return <div className="ca-targets" onClick={e=>{if(e.target===e.currentTarget)choose('');}}>
    {spec.layers.map(l=>{
      const active=selected===l.id;
      const p=pose(active&&offset?move(l,offset.dx,offset.dy):l,pct,w,h);
      if(!p)return null;
      return <button aria-label={'Select '+l.name+' in preview'} key={l.id} title={l.name}
        disabled={disabled} aria-pressed={active}
        style={{left:100*p.x/w+'%',top:100*p.y/h+'%',width:100*p.w*p.sx/w+'%',height:100*p.h*p.sy/h+'%',
          transform:'translate(-50%,-50%) rotate('+p.angle+'deg)'}}
        onClick={()=>{pause();choose(l.id);}}
        onPointerDown={e=>{
          if(e.button!==0||drag.current)return;
          pause();choose(l.id);
          const r=e.currentTarget.parentElement.getBoundingClientRect();
          drag.current={x:e.clientX,y:e.clientY,w:r.width,h:r.height};
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e=>{if(drag.current&&e.currentTarget.hasPointerCapture(e.pointerId))setOffset(delta(e));}}
        onLostPointerCapture={()=>{drag.current=null;setOffset(null);}}
        onPointerUp={e=>{
          if(!drag.current)return;
          const {dx,dy}=delta(e);drag.current=null;setOffset(null);
          if(Math.abs(dx)+Math.abs(dy)>.35)patch({layers:spec.layers.map(x=>x.id===l.id?move(l,dx,dy):x)});
        }}/>
    })}
  </div>;
}

export function CustomPanel({editor,turns}){
  const {spec:s,selected,choose,patch,undo,redo,canUndo,canRedo}=editor;
  const [chat,showChat]=useState(false);
  const index=s.layers.findIndex(l=>l.id===selected),l=s.layers[index];
  const edit=values=>patch({layers:s.layers.map(a=>a===l?{...a,...values}:a)});
  const pick=id=>{showChat(false);choose(id,true);};
  const add=(type,copy)=>{
    const id='item_'+crypto.randomUUID().slice(0,8);
    const item=copy?{...move(l,3,3),id,name:(l.name.slice(0,62)+' copy')}:layer({type,id,name:type+' '+(s.layers.length+1),w:24,h:14,
      text:type==='text'?'New text':'',color:s.transparent?'#ffffff':'#58cdbb',points:[[0,100],[50,0],[100,100]]});
    patch({layers:[...s.layers,item]});choose(id,false,item);
  };
  function reorder(delta){
    const arr=s.layers.slice();arr.splice(index,1);arr.splice(index+delta,0,l);patch({layers:arr});
  }
  const range=(title,k,min,max,unit='%',step=1)=><label>{title} · {round(l[k])}{unit}
    <input aria-label={title} type="range" value={l[k]} min={min} max={max} step={step}
      onChange={e=>edit({[k]:+e.target.value})}/></label>;
  return <>
    <div className="ms-line ca-toolbar">
      <button aria-pressed={!chat} onClick={()=>showChat(false)}><Layers size={14}/>Layers</button>
      <button aria-pressed={chat} onClick={()=>showChat(true)}><MessageCircle size={14}/>Chat {turns.length||''}</button>
      <div className="ms-grow"/>
      <button title="Undo change" aria-label="Undo change" disabled={!canUndo} onClick={undo}><Undo2 size={16}/></button>
      <button title="Redo change" aria-label="Redo change" disabled={!canRedo} onClick={redo}><Redo2 size={16}/></button>
    </div>
    {chat?<div className="ca-chat">
      {!turns.length&&<small>Use the prompt below the preview to start a conversation.</small>}
      {[...turns].reverse().map((t,i)=><div key={i}><small>{t.target}</small><p>{t.request}</p><div>{t.reply}</div></div>)}
    </div>:<>
      <div className="ms-line ca-head">
        <button aria-pressed={!l} onClick={()=>pick('')}>Whole scene</button>
        <select aria-label="Add element" disabled={s.layers.length>=maxLayers} value="" onChange={e=>add(e.target.value)}>
          <option value="" disabled>+ Add element</option>{kinds.map(t=><option key={t}>{t}</option>)}
        </select>
      </div>
      {!!s.layers.length&&<div className="ca-list">
        {[...s.layers].reverse().map(a=><button aria-label={'Edit '+a.name} title={a.name} key={a.id} aria-pressed={l===a} onClick={()=>pick(a.id)}>
          <i style={{background:a.color}}/><span>{a.name}</span><small>{a.type}</small>
          <span className="ca-track"><i style={{left:a.start+'%',width:(a.end-a.start)+'%'}}/></span>
        </button>)}
      </div>}
      {l?<div className="ca-properties" key={l.id}>
        <div className="ms-line ca-tools"><strong>{l.name}</strong>
          <button title="Bring forward" disabled={index===s.layers.length-1} onClick={()=>reorder(1)}><ArrowUp size={14}/></button>
          <button title="Send backward" disabled={!index} onClick={()=>reorder(-1)}><ArrowDown size={14}/></button>
          <button title="Duplicate element" disabled={s.layers.length>=maxLayers} onClick={()=>add(l.type,true)}><Copy size={14}/></button>
          <button title="Remove element" onClick={()=>{patch({layers:s.layers.filter(a=>a!==l)});pick('');}}><Trash2 size={14}/></button>
        </div>
        {l.type==='text'&&<label>Text<textarea rows={2} value={l.text} maxLength={240} onChange={e=>edit({text:e.target.value})}/></label>}
        <div className="ms-grid">
          <label>Colour<input type="color" value={l.color} onChange={e=>edit({color:e.target.value})}/></label>
          {range('Opacity','opacity',0,1,'',.01)}
          {['counter','ring'].includes(l.type)&&<label>Value<input type="number" value={l.value} onChange={e=>edit({value:clamp(+e.target.value,-1e12,1e12)})}/></label>}
          {l.type==='counter'&&<label>Unit<input value={l.unit} maxLength={18} onChange={e=>edit({unit:e.target.value})}/></label>}
          {range('Width','w',.5,150,'%',.5)}{range('Height','h',.5,150,'%',.5)}
          {['enter','exit'].map(k=><label key={k}>{k==='enter'?'Entrance':'Exit'}<select value={l[k]} onChange={e=>edit({[k]:e.target.value})}>
            {effects.map(v=><option key={v}>{v}</option>)}</select></label>)}
          {range('Start','start',0,Math.max(0,l.end-1))}{range('End','end',Math.min(100,l.start+1),100)}
        </div>
        <small>{round(l.start*s.duration/100)}s – {round(l.end*s.duration/100)}s · Drag in preview to move</small>
      </div>:<>
        <div className="ms-grid">
          <label>Format<select value={s.ratio} onChange={e=>patch({ratio:e.target.value})}>{Object.keys(ratios).map(r=><option key={r}>{r}</option>)}</select></label>
          <label>Duration (s)<input type="number" min={1} max={30} step={.04} value={s.duration} onChange={e=>patch({duration:Math.round(clamp(+e.target.value,1,30)*25)/25})}/></label>
        </div>
        <label className="ms-check"><input type="checkbox" checked={s.transparent} onChange={e=>patch({transparent:e.target.checked})}/> Transparent background</label>
        {!s.transparent&&<label>Background<input type="color" value={s.background} onChange={e=>patch({background:e.target.value})}/></label>}
        {!s.layers.length&&<small>Try “Animate three milestones along a path. Reveal Research, Filming and Edit in order.”</small>}
      </>}
    </>}
  </>;
}

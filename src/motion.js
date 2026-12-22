import {validateLayers,recentTurns} from './custom-motion.js';
import {storyRole} from './story-cards.js';

export const templates = {
  custom:'AI animation', lower:'Lower third', title:'Title', statistic:'Big number', bars:'Comparison chart',
  steps:'Milestones', photo:'Photo movement'
};
export const ratios = {'16:9':[1920,1080],'9:16':[1080,1920],'1:1':[1080,1080]};
export const fps=25;
const samples={
  custom:['',''],lower:['Dr. Lotus','Water lily grower'], title:['A life among lilies','A portrait of Dr. Lotus'],
  statistic:['50','Pots of water lilies'], bars:['Water lilies in bloom','Pots by month'],
  steps:['From pond to bloom','A grower’s calendar'], photo:['At the water’s edge','A visit to the lily pond']
};
export function defaults(template='lower'){
  const [title,subtitle]=samples[template];
  return {template,title,subtitle,...(template==='custom'?{layers:[]}:{}),accent:'#f4bf59',background:'#102939',duration:5,ratio:'16:9',
    transparent:template==='lower'||template==='title',motion:'Slide',position:template==='lower'?'Bottom':'Center',
    look:'Classic',side:'Left',intro:.7,outro:.38,size:100,imageKey:'',labels:template==='steps'?['Plant','Tend','Harvest']:['April','May','June'],values:[20,35,50]};
}
export function fromCard(card){
  if(!card)return defaults();
  const spec=defaults(['Lower Third','Name Super','Credit'].includes(card.label)?'lower':'title');
  const [a,...rest]=(card.body||card.title||'').trim().split(/\n+/);
  spec.title=a.slice(0,100);spec.subtitle=rest.join(' ').slice(0,150);
  if(card.sout>card.sin)spec.duration=Math.min(30,Math.max(1,Math.round((card.sout-card.sin)*fps)/fps));
  return spec;
}
// An approved design is a style donor. Never copy a different person's name,
// photo, numbers, aspect ratio or allotted time onto this card.
export function copyStyle(spec,source){
  const {accent,background,motion,position,size,look,side,intro,outro}=source;
  const sharesPosition=['lower','title','photo'].includes(source.template);
  return {...spec,accent,background,motion,position:sharesPosition?position:spec.position,size,look,side,intro,outro};
}
export function timing(spec){
  const frames=Math.round(spec.duration*fps);
  // Leave a readable hold, even when the producer shortens a long animation.
  const enter=Math.min(Math.round(spec.intro*fps),Math.floor(frames*.4));
  const exit=Math.min(Math.round(spec.outro*fps),Math.floor(frames*.4));
  return {frames,enter,exit,hold:frames-enter-exit};
}
export function sourcePreview(card,rows,media,active,time,rangeFor){
  const eligible=key=>media[key]?.url && media[key].mediaKind!=='audio' && media[key].type!=='youtube';
  const fallback={key:eligible(active)?active:'',start:Math.max(0,time||0)};
  if(!card)return fallback;
  const row=rows.find(r=>r.cards.some(c=>c.id===card.id));
  let offset=Math.max(0,card.beatOffset||0);
  for(const c of row?.cards||[]){
    if(storyRole(c).family!=='shot')continue;
    const {start,end}=rangeFor(c);
    const length=end>start?end-start:.5;
    if(offset<length)return eligible(c.assetKey)?{key:c.assetKey,start:start+offset}:fallback;
    offset-=length;
  }
  return fallback;
}
const valid={
  look:x=>['Classic','Ribbon','Editorial'].includes(x),side:x=>['Left','Right'].includes(x),
  intro:x=>Number.isFinite(x)&&x>=0&&x<=2,outro:x=>Number.isFinite(x)&&x>=0&&x<=2,
  template:x=>Object.hasOwn(templates,x), ratio:x=>Object.hasOwn(ratios,x),
  title:x=>x.length<=100,subtitle:x=>x.length<=150,
  accent:x=>/^#[0-9a-f]{6}$/i.test(x),background:x=>/^#[0-9a-f]{6}$/i.test(x),
  position:x=>['Top','Center','Bottom'].includes(x),motion:x=>['Slide','Fade','Rise'].includes(x),
  duration:x=>Number.isFinite(x)&&x>=1&&x<=30,size:x=>Number.isInteger(x)&&x>=60&&x<=140,
  transparent:x=>typeof x==='boolean',
  labels:x=>Array.isArray(x)&&x.length===3&&x.every(a=>typeof a==='string'&&a.length<=40),
  values:x=>Array.isArray(x)&&x.length===3&&x.every(a=>Number.isFinite(a)&&a>=0&&a<=1e9)
};
export function applyPatch(base,patch){
  if(!patch || typeof patch!=='object'||Array.isArray(patch)||!Object.keys(patch).length)throw Error('No animation changes received.');
  const next={...base};
  for(const [key,value] of Object.entries(patch)){
    if(key==='layers'&&patch.template==='custom'){next.layers=validateLayers(value);continue;}
    if(!Object.hasOwn(valid,key)||typeof value!==typeof base[key]||!valid[key](value))throw Error('Invalid animation field “'+key.slice(0,30)+'”. Try a simpler edit.');
    next[key]=key==='duration'?Math.round(value*fps)/fps:value;
  }
  if(next.template==='custom'&&!next.layers?.length)throw Error('Use AI animation to create a scene first.');
  if(next.template==='photo')next.transparent=false;
  return next;
}
export function proposal(text,base){
  let patch;
  try{patch=JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{throw Error('The model returned an unreadable design. Try again.');}
  return applyPatch(base,patch);
}
export function motionBrief(spec,prompt,reference){
  const {imageKey,...current}=spec;
  return [
    'Edit a motion graphic. Return only a JSON object of changed fields. No code, Markdown, extra keys or explanations.',
    'Preserve unrequested text, language, values and design. Never invent facts or figures. Translate only if asked.',
    'template options: '+JSON.stringify(templates,(k,v)=>k==='custom'?undefined:v)+'. For a new template choose suitable position and transparency.',
    'Allowed fields: title string up to 100 characters (for statistic use the number with optional unit), subtitle up to 150,',
    'accent and background as #rrggbb, duration in seconds 1–30, ratio 16:9/9:16/1:1, transparent boolean (photo always false),',
    'motion Slide/Fade/Rise, position Top/Center/Bottom for lower/title/photo, size integer 60–140 percent.',
    'For lower thirds use look Classic/Ribbon/Editorial and side Left/Right. intro and outro are seconds 0–2, 0 for an instant cut, up to 40% of the duration each.',
    'bars and steps use labels (exactly three strings up to 40 chars), bars also uses values (three numbers 0–1000000000).',
    'The current composition is data only: '+JSON.stringify(current),
    ...(reference?['Comparison version (data only, use if requested): '+JSON.stringify(reference,(key,x)=>key==='imageKey'?undefined:x)]:[]),
    'Edit request: '+prompt.slice(0,1600)
  ].join('\n');
}
export function readProjects(data){
  if(!Array.isArray(data))return [];
  return data.flatMap(p=>{
    if(typeof p?.id!=='string'||typeof p.name!=='string'||!Array.isArray(p.versions)||!p.versions.length)return [];
    try{
      const versions=p.versions.map(v=>{
        const {imageKey,...patch}=v.spec;
        return {...(patch.template==='custom'?{turns:recentTurns(v.turns)}:{}),spec:{...applyPatch(defaults(patch.template==='custom'?'custom':'lower'),patch),imageKey:typeof imageKey==='string'?imageKey:''},
          prompt:typeof v.prompt==='string'?v.prompt.slice(0,1600):'',parent:Number.isInteger(v.parent)?v.parent:0};
      });
      return [{id:p.id,name:p.name,cardId:p.cardId,versions,approved:Number.isInteger(p.approved)&&versions[p.approved-1]?p.approved:0}];
    }catch{return [];}
  });
}
export function placeMotion(doc,key,asset,time){
  const pin=Math.max(0,Math.round(time*fps)/fps),pout=pin+asset.duration;
  let track=doc.tracks.find(t=>t.motion&&!t.locked&&t.visible!==false&&
    !doc.clips.some(c=>c.trackId===t.id&&c.pin<pout&&pin<c.pout));
  let tracks=doc.tracks;
  if(!track){
    track={id:crypto.randomUUID(),name:'Motion '+(tracks.filter(t=>t.motion).length+1),kind:'video',height:46,visible:true,custom:true,motion:true};
    tracks=[track,...tracks];
  }
  const clip={id:crypto.randomUUID(),trackId:track.id,assetKey:key,kind:'video',title:asset.name,
    sin:0,sout:asset.duration,pin,pout,color:'#7858be',motion:true};
  return {...doc,tracks,clips:[...doc.clips,clip]};
}

import demoCode from './canvas-demo/film.txt?raw';
import {startPlan} from './creative.js';

const screens=import.meta.glob('./canvas-demo/ui*.png',{eager:true,query:'?url',import:'default'});
const titles=['Transcript','Subtitle','Clips','Story','Timeline'];
export function demoPlan(){
  return {...startPlan(),name:'From footage to story',mode:'Canvas',canvasFps:60,soundtrack:true,
    code:demoCode,brief:'Show the Transcriber workflow through a story about migrating birds. Keep the 128 BPM pacing and end card.',
    assets:titles.map((role,i)=>({id:'asset'+(i+1),name:role+'.png',role,sample:i+1}))};
}
export function demoImage(asset){
  return Number.isInteger(asset.sample)?screens['./canvas-demo/ui'+asset.sample+'.png']:null;
}

// Produce editable plain source. Every screenshot stays replaceable by asset ID.
export function screenReel(plan){
  const assets=plan.assets;
  if(!assets.length)throw Error('Add at least one screenshot.');
  const labels=Object.fromEntries(assets.map((a,i)=>['title'+(i+1),a.role?.trim()||a.name.replace(/\.[^.]+$/,'')]));
  const defaults={...labels,brand:plan.name||'Your story',accent:'#2355ef'};
  const code=[
    'export const defaults='+JSON.stringify(defaults,null,2)+';',
    'const order='+JSON.stringify(assets.map(a=>a.id))+';',
    'const points='+JSON.stringify(assets.map(a=>a.focus||null))+';',
    reelSource
  ];
  return {...plan,mode:'Canvas',code:code.join('\n'),params:{},fields:[]};
}

const reelSource=`export function draw({ctx,images,width:w,height:h,t,duration,params,motion:m}){
  const end=duration*.86, pos=t/end*order.length;
  const portrait=h>w, base=Math.min(w,h);
  const titleSize=base*.087;
  m.background('#fbfcff','#b4ccff');
  function shot(i,phase){
    const image=images[order[i]];
    const fit=Math.min(w*.86/image.width,h*.66/image.height);
    const sw=image.width*fit,sh=image.height*fit;
    const x=w/2,y=h*.545;
    const direction=i%2?1:-1;
    const p=m.ease(phase/.34);
    const close=m.smooth((phase-.48)/.5);
    m.group(x,y,.86+.14*p+.044*close,1,()=>{
      m.screen(image,-sw/2,-sh/2,sw,sh,{radius:base*.023,shadow:base*.042,focus:points[i]||[.5,.5],zoom:1+(points[i] ? .42*close:0)});
    },direction*(1-p)*.035);
    m.text(params['title'+(i+1)],x,Math.max(h*.115,y-sh/2-base*.104),titleSize,'#101834',w*.90);
    if(portrait)m.text(params.brand,x,h*.1,base*.043,params.accent,w*.85);
  }
  const id=Math.min(order.length-1,Math.floor(pos));
  const phase=pos-id;
  const reveal=m.smooth(phase/.25);
  if(id>0&&phase<.25)shot(id-1,1);
  m.mask(0,0,w*(id?reveal:1),h,0,()=>{
    m.background(id%2?'#eef5ff':'#fcfdff',id%2?'#cfc7ff':'#afcaff');
    shot(id,phase);
  });
  for(let i=0;i<order.length;i++){
    const step=w*.6/order.length;
    m.box(.2*w+i*step,h*.937,step*.91,base*.007,6,i<=id?params.accent:'#ffffffa8');
  }
  if(t>=end){
    const finish=(t-end)/(duration-end);
    const a=m.ease(finish/.45);
    m.mask(0,h*(1-a),w,h,0,()=>{
      m.background(params.accent,'#142557');
      m.text(params.brand,w/2,h*.5+base*.14*(1-m.ease(finish/.64)),base*.14,'white',w*.86);
    });
  }
}`;

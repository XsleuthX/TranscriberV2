import React,{useRef,useLayoutEffect} from 'react';
import {useCurrentFrame} from 'remotion';
import {drawScene} from './custom-paint.js';
import {fps,ratios,timing} from './motion.js';

const clamp=x=>Math.max(0,Math.min(1,x));
const ease=x=>1-(1-clamp(x))**3;
export function paint(ctx,s,image,frame){
  const [w,h]=ratios[s.ratio],unit=Math.min(w,h)/1080;
  const W=w/unit,H=h/unit,seconds=frame/fps,total=s.duration,scale=s.size/100;
  const {frames,enter:inFrames,exit:outFrames}=timing(s);
  const phase=inFrames?frame/inFrames:2;
  const enter=ease(phase),exit=outFrames?ease((frames-1-frame)/outFrames):1;
  const a=enter*exit,sub=ease((phase-.23)/.85);
  const rect=(x,y,b,d,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,b,d);};
  const circle=(x,y,r,color)=>{ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();};
  const font=(size,bold)=>{ctx.font=(bold?700:400)+' '+size+'px "Segoe UI","Microsoft YaHei",sans-serif';};
  function text(str,x,y,size,width,bold=false,color='white',align='left'){
    if(!str)return;
    font(size*scale,bold);
    const measured=ctx.measureText(str).width;
    if(measured>width)font(size*scale*width/measured,bold);
    ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(str,x,y);
  }
  ctx.clearRect(0,0,w,h);
  ctx.save();ctx.scale(unit,unit);
  if(s.template==='custom'){
    drawScene(ctx,s,100*frame/(frames-1),W,H);
    ctx.restore();return;
  }
  if(!s.transparent){
    rect(0,0,W,H,s.background);
    if(s.template==='photo'&&image){
      const zoom=Math.max(W/image.width,H/image.height)*(1+.12*seconds/total);
      const iw=image.width*zoom,ih=image.height*zoom;
      ctx.drawImage(image,(W-iw)/2,(H-ih)/2,iw,ih);
      const shade=ctx.createLinearGradient(0,0,0,H);
      shade.addColorStop(0,'#02101b90');shade.addColorStop(.5,'#02101b48');shade.addColorStop(1,'#02101bc0');
      ctx.fillStyle=shade;ctx.fillRect(0,0,W,H);
    }else{
      const x=W*(.86-.06*seconds/total),y=H*.08;
      const wash=ctx.createRadialGradient(x,y,0,x,y,W*.85);
      wash.addColorStop(0,s.accent+'2f');wash.addColorStop(1,s.accent+'00');
      ctx.fillStyle=wash;ctx.fillRect(0,0,W,H);
      for(let j=0;j<4;j++)circle(x,H*1.19,280+j*105+seconds*4,s.accent+'07');
    }
  }
  ctx.globalAlpha=a;
  ctx.translate(s.motion==='Slide'?(s.template==='lower'&&s.side==='Right'?65:-65)*(1-a):0,s.motion==='Rise'?65*(1-a):0);
  const mid=H*({Top:.19,Center:.5,Bottom:.8}[s.position]);
  const pad=W*.074,bound=W-pad*2;
  if(s.template==='lower'){
    font(74*scale,true);const t=ctx.measureText(s.title).width;
    font(41*scale,false);const d=ctx.measureText(s.subtitle).width;
    const width=Math.min(bound,Math.max(t,d,285)+114),height=(s.subtitle?195:135)*scale;
    const y=mid-height/2, right=s.side==='Right', x=right?W-pad-width:pad;
    ctx.save();ctx.beginPath();ctx.rect(right?x+width*(1-enter):x,y,width*enter,height);ctx.clip();
    if(s.look==='Editorial'){
      const left=x+8;
      ctx.shadowColor='#000b';ctx.shadowBlur=9;ctx.shadowOffsetY=2;
      text(s.title,left,mid-(s.subtitle?42:12)*scale,76,width-16,true);
      rect(left,mid+(s.subtitle?9:41)*scale,(width-28)*enter,5,s.accent);
      ctx.globalAlpha=a*sub;
      text(s.subtitle,left,mid+53*scale,39,width-16,true);
    }else if(s.look==='Ribbon'){
      const edge=s.subtitle?mid+17*scale:y+height;
      rect(x,y,width,edge-y,s.background);
      text(s.title,x+34,(edge+y)/2,73,width-68,true);
      if(s.subtitle){
        const bar=Math.min(width,d+70);
        rect(x,edge,bar*sub,y+height-edge,s.accent);
        const rgb=s.accent.match(/[a-f0-9]{2}/gi).map(n=>parseInt(n,16));
        ctx.globalAlpha=a*sub;
        text(s.subtitle,x+34,(edge+y+height)/2,41,bar-68,false,
          rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>150?'#102332':'white');
      }else rect(x,y+height-7,width,7,s.accent);
    }else{
      rect(x,y,width,height,s.background+'e6');rect(x,y,10,height,s.accent);
      text(s.title,x+48,mid-(s.subtitle?30:0)*scale,74,width-92,true);
      ctx.globalAlpha=a*sub;
      text(s.subtitle,x+50,mid+43*scale,41,width-92,false,'#eaf0f5');
    }
    ctx.restore();
  }else if(s.template==='title'||s.template==='photo'){
    ctx.shadowBlur=20;ctx.shadowColor='#0008';
    rect(W*.5-63*enter,mid-109*scale,126*enter,7,s.accent);
    text(s.title,W/2,mid-17*scale,110,bound,true,'white','center');
    ctx.globalAlpha=a*sub;
    text(s.subtitle,W/2,mid+89*scale,46,bound,false,'white','center');
  }else if(s.template==='statistic'){
    const count=s.title.replace(/[\d,]+(?:\.\d+)?/,value=>{
      const n=Number(value.replaceAll(',',''));
      if(!Number.isFinite(n)||seconds>=total*.56)return value;
      return (n*ease(seconds/(total*.56))).toFixed(Math.min(6,value.split('.')[1]?.length||0));
    });
    text(count,W/2,H/2-50*scale,285,bound,true,s.accent,'center');
    text(s.subtitle,W/2,H/2+167*scale,58,bound,true,'white','center');
  }else{
    rect(pad,H*.134,87*enter,7,s.accent);
    text(s.title,pad,H*.22,80,bound,true);
    text(s.subtitle,pad,H*.31,41,bound,false,'#d2dee7');
    for(let i=0;i<3;i++){
      const burst=inFrames?frame/Math.max(1,Math.min(inFrames,(frames-outFrames-1)/1.82)):2;
      const y=H*(.46+i*.163),v=ease((burst-.22*i-.15)/1.23);
      ctx.globalAlpha=a*v;
      if(s.template==='bars'){
        text(s.labels[i],pad,y,43,bound*.62,true);
        text(String(s.values[i]),W-pad,y,46,bound*.29,true,s.accent,'right');
        rect(pad,y+45,bound,26,'#ffffff26');
        rect(pad,y+45,bound*v*s.values[i]/Math.max(...s.values,1e-9),26,s.accent);
      }else{
        if(i<2)rect(pad+39,y,2,H*.163*v,s.accent);
        circle(pad+40,y,40,s.accent);
        text('0'+(i+1),pad+40,y,27,58,true,'#112333','center');
        text(s.labels[i],pad+130,y,60,bound-140,true);
      }
    }
  }
  ctx.restore();
}
export function MotionScene({spec,image}){
  const canvas=useRef(null),frame=useCurrentFrame(),[width,height]=ratios[spec.ratio];
  useLayoutEffect(()=>paint(canvas.current.getContext('2d'),spec,image,Math.min(frame,Math.round(spec.duration*fps)-1)),[frame,spec,image]);
  return <canvas ref={canvas} width={width} height={height} style={{display:'block',width,height}}/>;
}
export async function renderMotion(spec,image,signal,progress){
  if(!window.VideoEncoder)throw Error('Export needs WebCodecs. Open Transcriber in current Chrome or Edge on localhost or HTTPS.');
  const {renderMediaOnWeb}=await import('@remotion/web-renderer');
  const [width,height]=ratios[spec.ratio];
  const inputProps={spec,image};
  const result=await renderMediaOnWeb({
    composition:{component:MotionScene,id:'MotionStudio',fps,width,height,durationInFrames:Math.round(spec.duration*fps),defaultProps:inputProps},
    inputProps,container:spec.transparent?'webm':'mp4',videoCodec:spec.transparent?'vp8':'h264',
    muted:true,transparent:spec.transparent,signal,onProgress:({progress:p})=>progress(Math.round(p*100))
  });
  return result.getBlob();
}

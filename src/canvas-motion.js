// Worker-only Canvas primitives. All coordinates are in the full output's pixels.
const clamp=t=>Math.max(0,Math.min(1,t));
const ease=t=>1-(1-clamp(t))**4;
const smooth=t=>{t=clamp(t);return t*t*(3-2*t);};
const mix=(a,b,t)=>a+(b-a)*t;
export function createMotion(ctx,width,height,scale){
  function group(x,y,zoom,opacity,fn,angle=0){
    if(zoom<=0||opacity<=0)return;
    ctx.save();
    try{
      ctx.translate(x,y);ctx.rotate(angle);ctx.scale(zoom,zoom);ctx.globalAlpha*=clamp(opacity);fn();
    }finally{ctx.restore();}
  }
  function rect(x,y,w,h,r=0){
    ctx.beginPath();ctx.roundRect(x,y,w,h,Math.max(0,r));
  }
  function box(x,y,w,h,r,color){
    rect(x,y,w,h,r);ctx.fillStyle=color;ctx.fill();
  }
  function mask(x,y,w,h,r,fn){
    if(w<=0||h<=0)return;
    ctx.save();
    try{rect(x,y,w,h,r);ctx.clip();fn();}finally{ctx.restore();}
  }
  function background(top,bottom){
    const g=ctx.createLinearGradient(0,0,width*.7,height);
    g.addColorStop(0,top);g.addColorStop(1,bottom);
    ctx.fillStyle=g;ctx.fillRect(0,0,width,height);
  }
  function text(value,x,y,size,color='#152143',maxWidth=width,align='center',weight=600){
    ctx.save();
    ctx.fillStyle=color;ctx.textBaseline='middle';ctx.textAlign=align;
    ctx.font=weight+' '+size+'px "Segoe UI", Arial, sans-serif';
    if('letterSpacing' in ctx)ctx.letterSpacing=-size*.04+'px';
    ctx.fillText(String(value),x,y,maxWidth);ctx.restore();
  }
  // Map a normalized region of the source to a clipped destination.
  function screen(image,x,y,w,h,{crop=[0,0,1,1],fit='contain',radius=0,shadow=0,zoom=1,focus=[.5,.5],matte='#fff'}={}){
    if(!image?.width||!image.height)throw Error('A screenshot is missing. Check the asset IDs.');
    if(w<=0||h<=0)return;
    const [u,v,cw,ch]=crop;
    if(!(cw>0&&ch>0&&zoom>0))throw Error('Use a positive crop width, height and zoom.');
    const sw=image.width*cw,sh=image.height*ch;
    const k=(fit==='cover'?Math.max:Math.min)(w/sw,h/sh)*zoom;
    const dw=sw*k,dh=sh*k;
    ctx.save();
    if(shadow>0){
      ctx.shadowColor='rgba(8,21,70,.24)';ctx.shadowBlur=shadow*scale;ctx.shadowOffsetY=shadow*scale*.42;
    }
    box(x,y,w,h,radius,matte);ctx.restore();
    mask(x,y,w,h,radius,()=>ctx.drawImage(image,u*image.width,v*image.height,sw,sh,
      x+(w-dw)*clamp(focus[0]),y+(h-dh)*clamp(focus[1]),dw,dh));
  }
  function cursor(x,y,elapsed=-1,size=1){
    const phase=clamp(elapsed/.35);
    group(x,y,size*(1-.14*Math.sin(phase*Math.PI*2)*(phase<.5)),1,()=>{
      if(elapsed>=0&&phase<1){
        ctx.beginPath();ctx.arc(0,0,12+60*ease(phase),0,Math.PI*2);
        ctx.strokeStyle='rgba(43,103,255,'+(1-phase)+')';ctx.lineWidth=4;ctx.stroke();
      }
      ctx.beginPath();
      for(const [i,[a,b]] of [[0,0],[4,55],[19,41],[31,64],[42,59],[30,36],[50,33]].entries())
        if(!i)ctx.moveTo(a,b);else ctx.lineTo(a,b);
      ctx.closePath();ctx.lineJoin='round';ctx.strokeStyle='white';ctx.lineWidth=5;ctx.stroke();ctx.fillStyle='#111936';ctx.fill();
    },-.13);
  }
  return Object.freeze({clamp,mix,ease,smooth,mask,group,box,text,background,screen,cursor});
}
export async function canvasRenderer({width,height,scale,assets},draw){
  const surface=new OffscreenCanvas(width*scale,height*scale);
  const ctx=surface.getContext('2d');
  if(!ctx)throw Error('Canvas 2D is unavailable in this browser.');
  const images=Object.create(null);
  // Decode once per worker. Local bytes stay out of markup and AI requests.
  for(const [key,file] of Object.entries(assets)){
    try{
      const bitmap=await createImageBitmap(file);
      const factor=Math.min(1,3200/Math.max(bitmap.width,bitmap.height));
      if(factor===1)images[key]=bitmap;
      else{
        images[key]=await createImageBitmap(bitmap,{resizeWidth:Math.max(1,Math.round(bitmap.width*factor)),
          resizeHeight:Math.max(1,Math.round(bitmap.height*factor)),resizeQuality:'high'});
        bitmap.close();
      }
    }catch{throw Error('Cannot decode '+key+'. Relink a valid local image.');}
  }
  Object.freeze(images);
  const motion=createMotion(ctx,width,height,scale);
  return info=>{
    // reset also discards any unbalanced save, clip, shadow or transform from the last call.
    ctx.reset();ctx.scale(scale,scale);ctx.imageSmoothingQuality='high';
    try{
      const result=draw({...info,ctx,images,assets:images,motion});
      if(result?.then)throw Error('Draw synchronously. Images are already decoded.');
      return surface.transferToImageBitmap();
    }catch(e){throw Error('Frame '+info.frame+' · '+(e.message||e));}
  };
}

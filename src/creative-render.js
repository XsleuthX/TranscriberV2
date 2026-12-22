import {formats} from './director.js';
import music from './canvas-demo/showcase.m4a?url';
import {filmRate,withScore} from './creative.js';
// This trusted bridge gets a private port. Only the disposable worker receives source code.
// HTML is rasterized as a non-interactive SVG image, never mounted in the application.
function bridge(){
  window.addEventListener('message',function bind(event){
    if(event.source!==parent||!event.ports[0])return;
    window.removeEventListener('message',bind);
    const port=event.ports[0],canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const worker=new Worker(URL.createObjectURL(new Blob([event.data],{type:'text/javascript'})));
    const report=e=>port.postMessage({error:String(e.message||e).slice(0,500)});
    // Keep trusted, canvas-encoded images out of the JSX layout and its size budget.
    // Tokens are short, URL-safe and private to this renderer.
    const images=new Map();
    const tokenPrefix='tcimage'+crypto.getRandomValues(new Uint32Array(4)).join('x')+'x';
    const tokenPattern=new RegExp(tokenPrefix+'[0-9]+x','g');
    let width,height;
    port.onmessage=({data})=>{
      if(data.init){
        width=data.width;height=data.height;
        if(data.canvasMode){worker.postMessage(data);return;}
        data.sceneAssets={};
        for(const [id,url] of Object.entries(data.assets)){
          const token=tokenPrefix+images.size+'x';
          images.set(token,url);
          data.sceneAssets[id]=token;
        }
        canvas.width=width*data.scale;canvas.height=height*data.scale;
      }
      worker.postMessage(data);
    };
    worker.onerror=report;
    worker.onmessage=async({data})=>{
      try{
        if(data.error)throw Error(data.error);
        if(data.bitmap){
          if(!(data.bitmap instanceof ImageBitmap))throw Error('Invalid Canvas buffer.');
          port.postMessage({bitmap:data.bitmap,defaults:data.defaults},[data.bitmap]);
          return;
        }
        ctx.clearRect(0,0,canvas.width,canvas.height);
        if(data.layer){
          if(!(data.layer instanceof ImageBitmap))throw Error('Invalid 3D buffer.');
          ctx.drawImage(data.layer,0,0,canvas.width,canvas.height);data.layer.close();
        }
        if(data.html){
          if(typeof data.html!=='string'||data.html.length>4500000)throw Error('The frame layout exceeds 4.5 million characters. Reduce generated elements or inline data.');
          const inert=document.createElement('template');
          inert.innerHTML=data.html;
          if(inert.content.querySelector('script,iframe,video,audio,object,embed,link,base,meta,canvas,form'))throw Error('Use static JSX, SVG and local images. Active HTML elements are unavailable.');
          // Stay in the inert template document so detached images never attempt a fetch.
          const root=inert.content.ownerDocument.createElement('div');
          root.style.cssText='position:relative;overflow:hidden;width:'+width+'px;height:'+height+'px;color:white;font-family:Arial,sans-serif';
          const css=inert.content.ownerDocument.createElement('style');
          css.textContent='*,*::before,*::after{box-sizing:border-box}';
          // Repeated HTML thumbnails share a single source. Preserve each
          // element's own size, object-fit, crop, opacity and transform.
          for(const token of images.keys()){
            const nodes=inert.content.querySelectorAll('img[src="'+token+'"]');
            if(nodes.length<2)continue;
            const key='tc'+token.slice(tokenPrefix.length);
            css.textContent+='img[data-tc-image="'+key+'"]{content:url("'+token+'")}';
            for(const node of nodes){
              node.removeAttribute('src');
              node.setAttribute('data-tc-image',key);
            }
          }
          root.append(css,inert.content);
          const xml=new XMLSerializer().serializeToString(root);
          const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+canvas.width+'" height="'+canvas.height+'" viewBox="0 0 '+width+' '+height+'"><foreignObject width="100%" height="100%">'+xml+'</foreignObject></svg>';
          // Expand only trusted base64 PNG/JPEG URLs, after escaping the SVG.
          // Bound the final URI too, including repeated SVG and CSS references.
          const encoded=encodeURIComponent(svg);
          let size=encoded.length;
          const uri=encoded.replace(tokenPattern,token=>{
            const url=images.get(token);
            if(!url)return '';
            size+=url.length;
            if(size>64000000)throw Error('Too much image data in one frame. Reuse screenshots with img elements or use smaller files.');
            return url;
          });
          const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+uri;
          await img.decode();ctx.drawImage(img,0,0);
        }
        const bitmap=await createImageBitmap(canvas);
        port.postMessage({bitmap,defaults:data.defaults},[bitmap]);
      }catch(e){report(e);}
    };
  });
}

export async function openRenderer(plan,assets,signal,full=false){
  const [width,height]=formats[plan.ratio],scale=full?1:.5,fps=filmRate(plan);
  const {default:runtime}=await import('virtual:creative-worker');
  signal.throwIfAborted();
  const box=document.createElement('iframe'),nonce=crypto.randomUUID().replaceAll('-','');
  box.setAttribute('sandbox','allow-scripts');
  box.hidden=true;box.title='Isolated creative renderer';
  box.referrerPolicy='no-referrer';
  box.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'nonce-'+nonce+'\' \'unsafe-eval\'; worker-src blob:; connect-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><script nonce="'+nonce+'">('+bridge.toString()+')()</script>';
  const {port1:port,port2}=new MessageChannel();
  let pending,disposed=false,init=true;
  const stop=()=>{
    if(disposed)return;
    disposed=true;port.close();box.remove();signal.removeEventListener('abort',stop);
    pending?.reject(Error('Renderer stopped.'));
  };
  function fail(error){pending?.reject(error);stop();}
  port.onmessage=({data})=>{
    if(data.error)return fail(Error(data.error));
    if(!pending){data.bitmap?.close();return;}
    pending.resolve(data);
  };
  signal.addEventListener('abort',stop,{once:true});
  box.onload=()=>{if(!disposed)box.contentWindow.postMessage(runtime,'*',[port2]);};
  document.body.appendChild(box);
  return {stop,async frame(frame){
    if(disposed)throw Error('Renderer stopped. Run preview again.');
    if(pending)throw Error('A frame is already rendering.');
    const timeout=setTimeout(()=>fail(Error('Frame took too long. Check for loops or reduce scene complexity.')),init?12000:6000);
    try{
      return await new Promise((resolve,reject)=>{
        pending={resolve,reject};
        port.postMessage(init?{init:true,canvasMode:plan.mode==='Canvas',frame,code:plan.code,params:plan.params,assets,width,height,fps,scale,durationInFrames:plan.duration*fps}:{frame});
        init=false;
      });
    }finally{pending=null;clearTimeout(timeout);}
  }};
}
export function paint(canvas,bitmap,plan){
  if(canvas.width!==bitmap.width||canvas.height!==bitmap.height){
    canvas.width=bitmap.width;canvas.height=bitmap.height;
  }
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(!plan.transparent){ctx.fillStyle=plan.background;ctx.fillRect(0,0,canvas.width,canvas.height);}
  ctx.drawImage(bitmap,0,0);bitmap.close();
}
export function sample(canvas,width=400){
  const small=document.createElement('canvas');
  small.width=width;small.height=Math.round(width*canvas.height/canvas.width);
  const ctx=small.getContext('2d');ctx.fillStyle='#182130';ctx.fillRect(0,0,width,small.height);
  ctx.drawImage(canvas,0,0,width,small.height);
  return small.toDataURL('image/jpeg',.86);
}
// Interleave the already encoded score with video. No microphone, audio encoder
// or network service is required, including on browsers without AAC encoding.
async function addScore(out,signal){
  const {Input,BufferSource,MP4,EncodedPacketSink,EncodedAudioPacketSource}=await import('mediabunny');
  const response=await fetch(music,{signal});
  if(!response.ok)throw Error('The local score could not be opened. Turn off music to render silently.');
  const input=new Input({source:new BufferSource(await response.arrayBuffer()),formats:[MP4]});
  try{
    const source=await input.getPrimaryAudioTrack();
    const track=new EncodedAudioPacketSource('aac');
    const decoderConfig=await source.getDecoderConfig();
    out.addAudioTrack(track);
    const packets=[];
    for await(const packet of new EncodedPacketSink(source).packets()){
      signal.throwIfAborted();
      if(packet.timestamp>=-1e-5&&packet.timestamp<15)packets.push(packet);
    }
    if(!packets.length)throw Error('No audio in the local score.');
    let index=0;
    return async time=>{
      while(index<packets.length&&packets[index].timestamp<time){
        await track.add(packets[index],index===0?{decoderConfig}:undefined);
        index++;
      }
    };
  }finally{input.dispose();}
}
export async function exportFilm(p,assets,signal,progress,preview=false){
  const fps=filmRate(p);
  if(!window.VideoEncoder)throw Error('Use Edge or Chrome on localhost or HTTPS for export.');
  const {BufferTarget,CanvasSource,Output,Mp4OutputFormat,WebMOutputFormat,QUALITY_HIGH}=await import('mediabunny');
  const canvas=document.createElement('canvas');
  [canvas.width,canvas.height]=formats[p.ratio].map(v=>preview?v/2:v);
  const out=new Output({target:new BufferTarget(),format:p.transparent?new WebMOutputFormat():new Mp4OutputFormat()});
  // Keep color and alpha independently seekable for transparent previews in Chromium.
  const track=new CanvasSource(canvas,{codec:p.transparent?'vp8':'avc',alpha:p.transparent?'keep':'discard',
    ...(preview&&p.transparent?{keyFrameInterval:1/fps}:{}),bitrate:QUALITY_HIGH});
  out.addVideoTrack(track,{frameRate:fps});
  const score=withScore(p)?await addScore(out,signal):null;
  const engine=await openRenderer(p,assets,signal,!preview);
  try{
    await out.start();
    const n=p.duration*fps;
    for(let i=0;i<n;i++){
      signal.throwIfAborted();
      const {bitmap}=await engine.frame(i);
      paint(canvas,bitmap,p);
      await track.add(i/fps,1/fps);
      if(score)await score((i+1)/fps);
      if(i%4===0)progress(Math.round(100*(i+1)/n));
    }
    await out.finalize();signal.throwIfAborted();
    return new Blob([out.target.buffer],{type:p.transparent?'video/webm':'video/mp4'});
  }catch(e){
    if(out.state==='started')await out.cancel().catch(()=>{});
    throw e;
  }finally{engine.stop();}
}

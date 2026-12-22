// Bundled as a self-contained classic worker. Lives only inside the opaque preview frame.
import {canvasRenderer} from './canvas-motion.js';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server.browser';
import * as Remotion from '../node_modules/remotion/dist/cjs/index.js';
import {VideoContext} from '../node_modules/remotion/dist/cjs/use-video.js';
import * as THREE from 'three';
import {transform} from 'sucrase';
const {Internals:I}=Remotion;
const h=React.createElement;
const send=self.postMessage.bind(self);
const requireLocal=name=>{
  if(name==='react')return React;
  if(name==='remotion')return Remotion;
  if(name==='three')return THREE;
  throw Error('Unavailable import '+name+'. Use react, remotion or three.');
};
function readModule(input){
  const src=transform(input,{transforms:['jsx','imports'],production:true,jsxPragma:'React.createElement',jsxFragmentPragma:'React.Fragment'}).code;
  const exports={};
  const bindings={React,THREE,Remotion,...Object.fromEntries(['interpolate','spring','Easing','useCurrentFrame','useVideoConfig','AbsoluteFill','Sequence','interpolateColors','random'].map(k=>[k,Remotion[k]]))};
  const context=Object.keys(bindings);
  // Inner function lets conventional imports shadow the provided convenience bindings.
  const build=new Function(...context,'exports','require','"use strict";return (function(){\n'+src+
    '\nreturn {draw:exports.draw||exports.default,Scene:exports.Scene||exports.default||(typeof Scene==="function"?Scene:null),setup:exports.setup||(typeof setup==="function"?setup:null),defaults:exports.defaults||{}};})();\n//# sourceURL=composition.jsx');
  return build(...Object.values(bindings),exports,requireLocal);
}
let config,base,program,render3d,canvas,sceneAssets,paintCanvas;
async function start(data){
  const {code,width,height,durationInFrames,fps,params,assets,scale}=data;
  config={id:'Film',width,height,durationInFrames,fps,defaultProps:{},props:{}};
  sceneAssets=data.sceneAssets;
  program=readModule(code);
  if(data.canvasMode){
    if(typeof program.draw!=='function')throw Error('Canvas mode requires export function draw({ctx, images, t, width, height}) { … }.');
    base={width,height,durationInFrames,fps,duration:durationInFrames/fps,params:{...program.defaults,...params}};
    paintCanvas=await canvasRenderer(data,program.draw);
    return;
  }
  if(typeof program.Scene!=='function'&&typeof program.setup!=='function')throw Error('Export a Scene component or a setup function.');
  base={width,height,durationInFrames,fps,duration:durationInFrames/fps,assets,params:{...program.defaults,...params}};
  if(program.setup){
    canvas=new OffscreenCanvas(width*scale,height*scale);
    const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true});
    renderer.setSize(width*scale,height*scale,false);
    renderer.debug.onShaderError=(gl,program,vertex,fragment)=>{
      const details=[gl.getProgramInfoLog(program),gl.getShaderInfoLog(vertex),gl.getShaderInfoLog(fragment)].filter(Boolean).join(' ');
      throw Error('Shader compilation failed. '+details.slice(0,390));
    };
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(36,width/height,.01,5000);
    camera.position.z=8;
    const update=program.setup({...base,THREE,renderer,scene,camera});
    if(update!=null&&typeof update!=='function')throw Error('setup should return a per-frame function.');
    render3d=info=>{
      const handled=update?.(info);
      if(handled!==true)renderer.render(scene,camera);
      return canvas.transferToImageBitmap();
    };
  }
}
function markup(info){
  const time={frame:{Film:info.frame},playing:false,playbackRate:1,rootId:'Film'};
  let node=h(program.Scene,{...info,assets:sceneAssets});
  for(const [ctx,value] of [[I.CanUseRemotionHooks,true],[VideoContext,config],[I.TimelineContext,time],[I.AbsoluteTimeContext,time],[I.RemotionEnvironmentContext,{isPlayer:true,isRendering:true,isStudio:false,isClientSideRendering:true}]]){
    node=h(ctx.Provider,{value},node);
  }
  return renderToStaticMarkup(node);
}
self.onmessage=async({data})=>{
  try{
    if(data.init)await start(data);
    const info={...base,frame:data.frame,t:data.frame/base.fps,progress:data.frame/Math.max(1,base.durationInFrames-1)};
    if(paintCanvas){
      const bitmap=paintCanvas(info);
      send({bitmap,defaults:data.init?program.defaults:null},[bitmap]);
      return;
    }
    const layer=render3d?.(info);
    const html=program.Scene?markup(info):'';
    send({html,layer,defaults:data.init?program.defaults:null},layer?[layer]:[]);
  }catch(e){
    const where=String(e.stack||'').match(/composition\.jsx:(\d+)/);
    send({error:((where?'Line '+Math.max(1,Number(where[1])-3)+' · ':'')+String(e.message||e)).slice(0,480)});
  }
};

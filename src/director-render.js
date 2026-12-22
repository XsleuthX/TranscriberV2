import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {buildPhone} from './director-phone.js';
import {formats,fps,validatePlan} from './director.js';

export function compilePreview(plan,signal){
  validatePlan(plan);
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./director.worker.js',import.meta.url),{type:'module'});
    function done(error,frames){
      signal.removeEventListener('abort',cancel);clearTimeout(timer);worker.terminate();
      if(error)reject(Error(error));else resolve(frames);
    }
    const cancel=()=>done('Cancelled');
    const timer=setTimeout(()=>done('The code took too long. Reduce its complexity.'),15000);
    signal.addEventListener('abort',cancel,{once:true});
    worker.onmessage=e=>done(e.data.error,e.data.frames);
    worker.onerror=e=>done(e.message||'Animation worker unavailable.');
    if(signal.aborted)cancel();else worker.postMessage(plan);
  });
}
export async function loadAsset(file,type){
  if(!file||file.size>32*1024*1024)throw Error('Choose a local file under 32 MB.');
  if(type==='image'){
    const img=new Image(),url=URL.createObjectURL(file);
    try{
      img.src=url;await img.decode();
      if(!img.naturalWidth||img.naturalWidth*img.naturalHeight>20000000)throw Error('Use a smaller image.');
      const canvas=document.createElement('canvas');
      const ratio=Math.min(1,2048/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=img.naturalWidth*ratio;canvas.height=img.naturalHeight*ratio;
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;return map;
    }finally{URL.revokeObjectURL(url);}
  }
  const bytes=await file.arrayBuffer(),v=new DataView(bytes),glb=v.getUint32(0,true)===0x46546c67;
  const json=JSON.parse(new TextDecoder().decode(glb?bytes.slice(20,20+v.getUint32(12,true)):bytes));
  const manager=new T.LoadingManager();
  manager.setURLModifier(url=>{if(!/^(blob:|data:)/i.test(url))throw Error('Use a self-contained model. External URLs are blocked.');return url;});
  for(const item of [...json.buffers||[],...json.images||[]]){
    if(item.uri&&!/^data:/i.test(item.uri))throw Error('Embed all textures and buffers in the model.');
  }
  if(json.nodes?.length>1000||json.accessors?.some(a=>a.count>1500000))throw Error('Use a lighter model for browser playback.');
  const result=await new GLTFLoader(manager).parseAsync(bytes,'');
  const bounds=new T.Box3().setFromObject(result.scene),center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
  if(!size.length())throw Error('Model has no visible geometry.');
  result.scene.position.sub(center);
  const root=new T.Group();root.add(result.scene);root.scale.setScalar(2/(size.y||size.length()));return root;
}
const degrees=Math.PI/180;
function entity(o,resources){
  if(o.type==='group')return new T.Group();
  if(o.type==='phone')return buildPhone(o.view==='back',resources.get(o.asset));
  if(o.type==='model'){
    const item=new T.Group(),copy=resources.get(o.asset).clone();
    copy.traverse(c=>{if(c.material)c.material=Array.isArray(c.material)?c.material.map(m=>m.clone()):c.material.clone();});
    item.add(copy);return item;
  }
  if(o.type==='directional')return new T.DirectionalLight();
  if(o.type==='point')return new T.PointLight();
  if(o.type==='line')return new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial());
  const g=({
    sphere:()=>new T.SphereGeometry(.5,40,24),plane:()=>new T.PlaneGeometry(),image:()=>new T.PlaneGeometry(),
    box:()=>o.radius?new RoundedBoxGeometry(1,1,1,3,o.radius):new T.BoxGeometry(),
    torus:()=>new T.TorusGeometry(.4,o.tube||.085,16,56),
    knot:()=>new T.TorusKnotGeometry(.31,o.tube||.075,96,14),
    cylinder:()=>new T.CylinderGeometry(o.radius??.5,o.radius??.5,1,48),cone:()=>new T.ConeGeometry(o.radius??.5,1,48)
  })[o.type]();
  const m=o.type==='image'?new T.MeshBasicMaterial({map:resources.get(o.asset),side:T.DoubleSide,transparent:true}):
    new T.MeshStandardMaterial({side:T.DoubleSide});
  return new T.Mesh(g,m);
}
export function releaseTree(root,keep=new Set()){
  const gone=new Set();
  root.traverse(n=>{
    if(n.geometry&&!keep.has(n.geometry))gone.add(n.geometry);
    if(n.material)for(const m of [].concat(n.material)){
      gone.add(m);for(const v of Object.values(m))if(v?.isTexture&&!keep.has(v))gone.add(v);
    }
  });
  gone.forEach(v=>v.dispose());
}
export function makeStage(canvas){
  const c=canvas.getContext('2d');
  const gpu=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
  gpu.setPixelRatio(1);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(35,16/9,.025,5000);
  const generator=new T.PMREMGenerator(gpu),room=new RoomEnvironment(),env=generator.fromScene(room,.03);
  scene.environment=env.texture;scene.environmentIntensity=.65;
  room.dispose();generator.dispose();
  const key=new T.DirectionalLight(0xfff6ea,1.8);key.position.set(3,6,5);
  const fill=new T.DirectionalLight(0xb2dfff,1.3);fill.position.set(-6,2,3);
  scene.add(key,fill,new T.HemisphereLight(0xd5ecff,0x5d6577,.68));
  const objects=new Map(),picked=new Map(),ray=new T.Raycaster();
  let size='',textBounds=[],resources=new Map(),drawables=[];
  function clean(){
    const keep=new Set(resources.values());
    for(const r of resources.values())r.traverse?.(n=>{
      if(n.geometry)keep.add(n.geometry);
      if(n.material)for(const m of [].concat(n.material))for(const t of Object.values(m))if(t?.isTexture)keep.add(t);
    });
    for(const m of objects.values()){m.removeFromParent();m.target?.removeFromParent();releaseTree(m,keep);}
    objects.clear();picked.clear();
  }
  function sync(frame,plan,full=false){
    if(gpu.getContext().isContextLost())throw Error('WebGL context lost. Reopen the studio.');
    const [width,height]=formats[plan.ratio],factor=full?1:.5,W=width*factor,H=height*factor;
    if(size!==W+'x'+H){
      size=W+'x'+H;canvas.width=W;canvas.height=H;
      gpu.setSize(W,H,false);camera.aspect=W/H;
    }
    const cp=frame.find(x=>x.type==='camera')||{};
    camera.position.fromArray(cp.p||[0,0,8]);camera.lookAt(...cp.target||[0,0,0]);camera.fov=cp.fov||35;camera.updateProjectionMatrix();
    const map=new Map(frame.map(o=>[o.id,o]));
    const opacity=o=>(o.opacity??1)*(o.parent?opacity(map.get(o.parent)):1);
    drawables=[];
    for(const node of objects.values())node.visible=false;
    for(const o of frame){
      if(['camera','text'].includes(o.type)||objects.has(o.id))continue;
      const obj=entity(o,resources);objects.set(o.id,obj);
      obj.traverse(m=>{if(m.isMesh||m.isLine)picked.set(m,o.id);});
      if(obj.isDirectionalLight)scene.add(obj.target);
    }
    for(const o of frame){
      const obj=objects.get(o.id);
      if(!obj)continue;
      const parent=objects.get(o.parent)||scene,alpha=opacity(o);
      if(obj.parent!==parent)parent.add(obj);
      obj.visible=alpha>.0001;
      obj.position.fromArray(o.p||[0,0,0]);
      obj.rotation.set(...(o.r||[0,0,0]).map(v=>v*degrees));
      if(Array.isArray(o.s))obj.scale.fromArray(o.s);else obj.scale.setScalar(o.s??1);
      const color=o.color||'#ffffff';
      if(obj.isLight){
        obj.color.set(color);obj.intensity=alpha*(o.intensity??2);
        if(obj.target)obj.target.position.fromArray(o.target||[0,0,0]);
        continue;
      }
      if(obj.isLine){
        const pts=o.points.map(p=>new T.Vector3(...p));
        if(obj.geometry.attributes.position?.count!==pts.length){obj.geometry.dispose();obj.geometry=new T.BufferGeometry();}
        obj.geometry.setFromPoints(pts);obj.geometry.computeBoundingSphere();
      }
      obj.traverse(m=>{
        if(!m.material||obj.isGroup&&o.type==='group')return;
        if(obj.visible)drawables.push(m);
        for(const mat of [].concat(m.material)){
          if(mat.userData.baseAlpha===undefined){mat.userData.baseAlpha=mat.opacity;mat.userData.blend=mat.transparent;}
          mat.opacity=mat.userData.baseAlpha*alpha;
          const transparent=!!mat.userData.blend||alpha<.999;
          if(mat.transparent!==transparent){mat.transparent=transparent;mat.needsUpdate=true;}
          if(mat.userData.tint||obj===m)mat.color?.set(color);
          if(obj===m&&mat.isMeshStandardMaterial){
            mat.metalness=o.metal??.22;mat.roughness=o.rough??.31;
            mat.emissive.set(color);mat.emissiveIntensity=o.glow||0;
          }
        }
      });
    }
    gpu.render(scene,camera);
    c.clearRect(0,0,W,H);
    if(!plan.transparent){
      const g=c.createRadialGradient(W*.48,H*.42,0,W*.48,H*.42,W*.82);
      g.addColorStop(0,plan.background);g.addColorStop(1,'#010206');c.fillStyle=g;c.fillRect(0,0,W,H);
    }
    c.save();c.globalAlpha=cp.opacity??1;c.drawImage(gpu.domElement,0,0,W,H);c.restore();
    textBounds=[];
    for(const o of frame.filter(x=>x.type==='text')){
      const x=W*(o.x??50)/100,y=H*(o.y??50)/100,sz=H*(o.size??6)/100;
      c.save();c.globalAlpha=opacity(o);c.fillStyle=o.color||'white';c.textAlign='center';c.textBaseline='middle';
      c.font=(o.bold?'600 ':'400 ')+sz+'px "Segoe UI","Microsoft YaHei",sans-serif';
      c.fillText(o.text,x,y,.9*W);
      const w=Math.min(.9*W,c.measureText(o.text).width);
      if(c.globalAlpha>.03)textBounds.unshift({x,y,w,sz,id:o.id});
      c.restore();
    }
  }
  return {
    reset(next){clean();resources=next;},
    draw:sync,
    pick(x,y){
      const text=textBounds.find(t=>Math.abs(x*canvas.width-t.x)<t.w/2&&Math.abs(y*canvas.height-t.y)<t.sz*.6);
      if(text)return text.id;
      ray.setFromCamera({x:2*x-1,y:1-2*y},camera);
      return picked.get(ray.intersectObjects(drawables,false)[0]?.object)||'';
    },
    dispose(){clean();env.dispose();gpu.dispose();gpu.forceContextLoss();}
  };
}
export async function exportScene(canvas,stage,frames,p,signal,progress){
  if(!window.VideoEncoder)throw Error('Use current Edge or Chrome on HTTPS or localhost for export.');
  const {BufferTarget,CanvasSource,Output,Mp4OutputFormat,WebMOutputFormat,QUALITY_HIGH}=await import('mediabunny');
  stage.draw(frames[0],p,true);
  const out=new Output({target:new BufferTarget(),format:p.transparent?new WebMOutputFormat():new Mp4OutputFormat()});
  const track=new CanvasSource(canvas,{codec:p.transparent?'vp8':'avc',alpha:p.transparent?'keep':'discard',bitrate:QUALITY_HIGH});
  out.addVideoTrack(track,{frameRate:fps});
  try{
    await out.start();
    for(let i=0;i<frames.length;i++){
      signal.throwIfAborted();stage.draw(frames[i],p,true);
      await track.add(i/fps,1/fps);
      if(i%4===0){progress(Math.round(100*(i+1)/frames.length));await new Promise(resolve=>setTimeout(resolve,0));}
    }
    await out.finalize();signal.throwIfAborted();
    return new Blob([out.target.buffer],{type:p.transparent?'video/webm':'video/mp4'});
  }catch(e){
    if(out.state==='started')await out.cancel().catch(()=>{});
    throw e;
  }
}

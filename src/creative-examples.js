import {startPlan} from './creative.js';
import phoneCode from './foldable-source.js';
export const phoneStudy=()=>({...startPlan(),name:'iPhone Duo',mode:'Hybrid',background:'#030610',
  brief:'A 15-second foldable concept showcase. Glide around the titanium hinge and open into a continuous animated blue display. Finish with iPhone Duo and Unfold the extraordinary.',code:phoneCode});
export const example=()=>({...startPlan(),name:'Solar bloom',duration:8,mode:'Hybrid',background:'#080c19',
  brief:'An orbital sculpture of copper and pearl opens like an iris. Pair with an editorial headline and a quiet, dark background.',
  code:`export const defaults = {
  eyebrow: "MOTION STUDIES    /    01",
  title: "Solar bloom",
  subtitle: "An exploration of light and form",
  copper: "#ff9957",
  blades: 42
};

export function setup({THREE:T, scene, camera, params}) {
  const rig = new T.Group();
  scene.add(rig);
  const count = Math.round(Math.min(96, Math.max(6, params.blades)));
  const copper = new T.MeshStandardMaterial({color:params.copper,metalness:.68,roughness:.27});
  const pearl = new T.MeshStandardMaterial({color:0xffedd0,metalness:.44,roughness:.24});
  const shape = new T.Shape();
  shape.moveTo(-.15,0);
  shape.bezierCurveTo(.15,.3,1.36,.3,1.58,.03);
  shape.bezierCurveTo(1.67,-.15,.18,-.13,-.15,0);
  const foil = new T.ExtrudeGeometry(shape,{depth:.022,bevelSegments:3,bevelSize:.018,bevelThickness:.016,curveSegments:16});
  const petals = [];
  for (let band=0;band<2;band++) for(let i=0;i<count;i++){
    const pivot = new T.Group();
    const leaf = new T.Mesh(foil,band ? pearl : copper);
    pivot.add(leaf);
    pivot.rotation.z = (i + .5*band)/count*Math.PI*2;
    rig.add(pivot);
    petals.push({leaf,i,band});
  }
  const core = new T.Mesh(new T.SphereGeometry(.44,64,40),new T.MeshStandardMaterial({
    color:0x431d12,roughness:.19,metalness:.45,emissive:0x401400
  }));
  rig.add(core);
  const halo = new T.Mesh(new T.TorusGeometry(.49,.012,12,128),new T.MeshBasicMaterial({color:0xffd2a2}));
  rig.add(halo);
  function lamp(c,power,x,y,z){
    const light = new T.DirectionalLight(c,power);
    light.position.set(x,y,z);
    scene.add(light);
    return light;
  }
  const moving = lamp(0xfff4dd,4,3,4,2);
  lamp(0xff8744,3,-4,1,-2);
  lamp(0x9bb6ff,2,-2,-1,3);
  scene.add(new T.HemisphereLight(0xffd8be,0x633331,1.3));
  camera.fov=33;
  camera.updateProjectionMatrix();
  return ({t,progress})=>{
    const open=interpolate(progress,[0,.6,1],[0,1,1],{easing:Easing.inOut(Easing.cubic)});
    camera.position.z=6.9+2.05*open;
    rig.position.x=1.69+.38*open;
    rig.rotation.set(.2*Math.sin(t*.65),1.14-1.22*open,t*.13);
    moving.position.x=4*Math.cos(t*.86);
    for(const {leaf,i,band} of petals){
      const phase=i/count*Math.PI*4+t*1.6;
      const wave=Math.sin(phase+band);
      leaf.position.set(.49+open*.22,.01,band*.11);
      leaf.rotation.set(.54+.43*wave, .72*(1-open)+.24*wave,1.12-.76*open+.18*wave+band*.16);
      leaf.scale.setScalar(band?.7:.97);
    }
  };
}

export function Scene({params,t,progress}){
  const f=useCurrentFrame();
  const enter=interpolate(f,[5,38],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp',easing:Easing.out(Easing.cubic)});
  return <AbsoluteFill style={{fontFamily:'Arial',color:'#fff6e8',opacity:enter}}>
    <div style={{position:'absolute',top:344,left:138,transform:'translateY('+(1-enter)*40+'px)'}}>
      <div style={{fontSize:23,fontWeight:600,letterSpacing:6,color:params.copper}}>{params.eyebrow}</div>
      <div style={{fontSize:140,fontFamily:'Georgia',letterSpacing:-7,marginTop:27}}>{params.title}</div>
      <div style={{fontSize:34,marginTop:20,color:'#c2bfca'}}>{params.subtitle}</div>
    </div>
    <svg width="850" height="8" style={{position:'absolute',left:138,top:880}}>
      <rect width="640" height="3" fill="#383948"/>
      <rect width={640*progress} height="3" fill={params.copper}/>
    </svg>
  </AbsoluteFill>;
}`});
export const lowerThird=()=>({...startPlan(),name:'Studio ID',duration:5,mode:'2D',transparent:true,
  brief:'A spare, two-line lower third with an accent rule.',
  code:`export const defaults={name:"Alex Chen",role:"Field producer",accent:"#58dddd",showRole:true};
export function Scene({params,frame,durationInFrames}){
  const k = interpolate(frame,[0,15,durationInFrames-9,durationInFrames-1],[0,1,1,0],
    {easing:Easing.inOut(Easing.cubic),extrapolateLeft:'clamp',extrapolateRight:'clamp'});
  return <AbsoluteFill style={{justifyContent:'flex-end',alignItems:'flex-start',padding:100}}>
    <div style={{background:'#0a152e',color:'white',opacity:k,borderLeft:'12px solid '+params.accent,
      padding:'23px 55px 26px 32px',minWidth:480,fontFamily:'Arial',transform:'translateX('+(k-1)*85+'px)'}}>
      <div style={{fontSize:64,fontWeight:700}}>{params.name}</div>
      {params.showRole&&<div style={{fontSize:36,color:params.accent,marginTop:5}}>{params.role}</div>}
    </div>
  </AbsoluteFill>;
}`});

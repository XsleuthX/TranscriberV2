export default `// Foldable product study | Three.js + Remotion
export const defaults = {
  title: "iPhone Duo",
  tagline: "Unfold the extraordinary.",
  lacquer: "#8395ae",
  glass: "#3869fc",
  openBy: 8
};

export function setup({THREE:T,scene,camera,params}) {
  camera.fov=31;
  camera.updateProjectionMatrix();
  const product = new T.Group();
  scene.add(product);

  // A procedural studio reflection map with long softboxes.
  const data=new Uint8Array(512*256*4);
  for(let y=0;y<256;y++)for(let x=0;x<512;x++){
    const u=x/512, v=y/256;
    const soft=(a,w)=>Math.exp(-Math.pow((u-a)/w,2));
    const a=(soft(.12,.023)+soft(.26,.015)+soft(.69,.05)+soft(.91,.012))*.96;
    const n=(y*512+x)*4;
    const val=14+178*v*v+180*a+85*Math.exp(-Math.pow((v-.51)/.024,2));
    data[n]=Math.min(255,val);data[n+1]=Math.min(255,val*1.06);data[n+2]=Math.min(255,val*1.18);data[n+3]=255;
  }
  const env=new T.DataTexture(data,512,256);
  env.mapping=T.EquirectangularReflectionMapping;
  env.colorSpace=T.SRGBColorSpace;env.needsUpdate=true;
  scene.environment=env;
  function mat(color,metalness,roughness){
    return new T.MeshStandardMaterial({color,metalness,roughness});
  }
  const frame=mat(0xe3e6ee,.96,.14), black=mat(0x060911,.54,.17);
  const satin=mat(params.lacquer,.79,.33),glass=mat(0x101a31,.62,.09);
  function part(parent,g,m,x,y,z){
    const obj=new T.Mesh(g,m);obj.position.set(x,y,z);parent.add(obj);return obj;
  }
  function plate(parent,w,h,r,d,m,x,y,z){
    const s=new T.Shape(),a=w/2,b=h/2;
    s.moveTo(-a+r,-b);s.lineTo(a-r,-b);s.quadraticCurveTo(a,-b,a,-b+r);
    s.lineTo(a,b-r);s.quadraticCurveTo(a,b,a-r,b);
    s.lineTo(-a+r,b);s.quadraticCurveTo(-a,b,-a,b-r);
    s.lineTo(-a,-b+r);s.quadraticCurveTo(-a,-b,-a+r,-b);
    const g=d?new T.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelSize:.006,bevelThickness:.006,bevelSegments:4,curveSegments:12}):new T.ShapeGeometry(s,12);
    return part(parent,g,m,x,y,z-d/2);
  }
  function disc(parent,r,d,m,x,y,z){
    const c=part(parent,new T.CylinderGeometry(r,r,d,64),m,x,y,z);
    c.rotation.x=Math.PI/2;return c;
  }
  const clock={value:0},brightness={value:1};
  const metalCore=part(product,new T.CylinderGeometry(.076,.076,3.06,48),frame,0,0,-.09);
  const wings=[];
  for(const sign of [-1,1]){
    const wing=new T.Group();product.add(wing);wings.push(wing);
    wing.position.x=sign*.006;
    const x=sign*1.012;
    plate(wing,2,3.16,.155,.128,frame,x,0,-.097);
    plate(wing,1.985,3.145,.149,.012,satin,x,0,-.167);
    plate(wing,1.988,3.148,.146,.019,black,x,0,-.022);
    const screen=new T.ShaderMaterial({
      uniforms:{clock,brightness,side:{value:sign},hue:{value:new T.Color(params.glass)}},
      vertexShader:"varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:\`
        varying vec2 v;
        uniform float clock,side,brightness;
        uniform vec3 hue;
        void main(){
          vec2 q=v+vec2(side*1.012,0.);
          float k=clock*.46;
          vec3 col=vec3(.012,.024,.105)+hue*(.13+.05*cos(q.x+k));
          for(int i=0;i<5;i++){
            float a=float(i);
            float edge=q.y+.03*q.x-.33*sin(q.x*1.39+.45*a-k)-.21*sin(2.*q.x+k*.7)+1.5-.68*a;
            vec3 c=mix(hue,vec3(.3,.89,1.),.18+.17*cos(a+k));
            col+=c*exp(-abs(edge)*4.)*.56;
            col=mix(col,col*.35,.71*smoothstep(.0,.012,edge)*exp(-abs(edge)*4.5));
            col+=vec3(.6,.85,1.)*exp(-abs(edge)*58.)*.55;
          }
          col+=.075*exp(-pow(abs(q.x-.7*q.y-2.*sin(k)),2.));
          gl_FragColor=vec4(sqrt(col*brightness),1.);
        }\`
    });
    plate(wing,1.944,3.064,.131,0,screen,x-sign*.012,0,-.004);
    plate(wing,.035,.41,.017,.049,frame,sign*2.018,.35,-.095);
    for(const h of [-1.07,1.07])part(wing,new T.BoxGeometry(.016,.027,.125),satin,sign*2.013,h,-.098);
    if(sign===1){
      plate(wing,.94,.91,.21,.062,satin,1.405,.985,-.206);
      for(const [dx,dy] of [[-.21,.201],[-.21,-.201],[.168,0]]){
        const a=1.405-dx,b=.985+dy;
        disc(wing,.188,.059,frame,a,b,-.257);
        disc(wing,.169,.06,black,a,b,-.268);
        disc(wing,.126,.03,glass,a,b,-.286);
        disc(wing,.087,.025,black,a,b,-.29);
        disc(wing,.051,.012,glass,a,b,-.3);
        disc(wing,.014,.004,new T.MeshBasicMaterial({color:0x84a7e8}),a+.023,b+.031,-.31);
      }
      disc(wing,.064,.018,mat(0xfff5cd,.1,.35),1.22,1.266,-.24);
    }
  }
  function light(color,s,x,y,z){
    const l=new T.DirectionalLight(color,s);l.position.set(x,y,z);scene.add(l);return l;
  }
  const main=light(0xf1f7ff,2.65,4,3,2);
  light(0x8299ff,2,-3,-2,-3);
  light(0xffccaa,1.25,1,4,-4);
  const smooth=(a,b,t)=>{const r=Math.min(1,Math.max(0,(t-a)/(b-a)));return r*r*(3-2*r);};
  return ({progress})=>{
    const t=15*progress,finish=smooth(8,11.5,t),reveal=smooth(0,5.7,t);
    const arc=Math.sin(Math.PI*smooth(4.1,11.5,t));
    const open=smooth(1.8,Math.min(10,Math.max(5,params.openBy)),t);
    wings[0].rotation.y=(88.9-79*open-7.5*finish)*Math.PI/180;
    wings[1].rotation.y=-wings[0].rotation.y;
    product.position.y=.61*finish;
    product.rotation.set(-.14*(1-finish),.07*(1-reveal),-.26+.34*open-.08*finish);
    const angle=2.27*(1-reveal)-.48*arc;
    const pull=3.9+4.53*smooth(.6,6.8,t)+1.61*finish;
    camera.position.set(pull*Math.sin(angle),2.35*(1-reveal)-.41*arc,pull*Math.cos(angle)+.5*(1-reveal));
    camera.lookAt(0,.95*(1-reveal),.76*(1-reveal));
    main.position.x=5*Math.cos(.61*t);
    clock.value=t;
    brightness.value=.08+.92*smooth(2.1,5.5,t);
    scene.environmentRotation.y=.44*Math.sin(t*.77);
  };
}

export function Scene({progress,params,height}){
  const t=15*progress;
  const ease=(a,b)=>interpolate(t,[a,b],[0,1],{easing:Easing.inOut(Easing.cubic),extrapolateLeft:"clamp",extrapolateRight:"clamp"});
  const title=ease(10.3,11.7);
  return <AbsoluteFill style={{color:'#f7f9ff',fontFamily:'Arial',textAlign:'center'}}>
    <div style={{position:'absolute',width:'100%',top:'77.2%',fontWeight:600,fontSize:height*.066,letterSpacing:-3,opacity:title,transform:'translateY('+(1-title)*22+'px)'}}>{params.title}</div>
    <div style={{position:'absolute',width:'100%',top:'86.6%',color:'#c9d8f6',fontSize:height*.033,opacity:ease(11.7,12.7)}}>{params.tagline}</div>
    <AbsoluteFill style={{background:'#030610',opacity:1-ease(0,.9)+ease(14.3,15)}}/>
  </AbsoluteFill>;
}`;

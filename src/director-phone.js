import * as T from 'three';
function outline(w,h,r){
  const shape=new T.Shape(),x=w/2,y=h/2;
  shape.moveTo(-x+r,-y);shape.lineTo(x-r,-y);shape.absarc(x-r,-y+r,r,-Math.PI/2,0);
  shape.lineTo(x,y-r);shape.absarc(x-r,y-r,r,0,Math.PI/2);
  shape.lineTo(-x+r,y);shape.absarc(-x+r,y-r,r,Math.PI/2,Math.PI);
  shape.lineTo(-x,-y+r);shape.absarc(-x+r,-y+r,r,Math.PI,Math.PI*1.5);
  return shape;
}
function wallpaper(){
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=1600;
  const c=canvas.getContext('2d');
  c.fillStyle='#020817';c.fillRect(0,0,768,1600);
  for(let i=0;i<5;i++){
    c.save();c.translate(340+i*88,595+i*281);c.rotate(-.65+i*.08);
    const g=c.createLinearGradient(0,-330,0,420);
    g.addColorStop(0,['#557bd6','#bdefff','#759bff','#a2fffc','#4ea4fa'][i]);
    g.addColorStop(.03,'#539cff');g.addColorStop(.22,'#1958bb');g.addColorStop(.75,'#041539');g.addColorStop(1,'#06112d');
    c.fillStyle=g;c.beginPath();c.ellipse(0,0,790,330,0,0,Math.PI*2);c.fill();c.restore();
  }
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;return texture;
}
export function buildPhone(back,screen){
  const item=new T.Group(),shell=new T.Group();item.add(shell);
  shell.rotation.y=back?Math.PI:0;
  const finish=(color,metalness=.6,roughness=.25)=>new T.MeshStandardMaterial({color,metalness,roughness});
  const frame=finish('#8f9eaf',.94,.19),rear=finish('#adb4c2',.62,.35);
  frame.userData.tint=rear.userData.tint=true;
  const black=finish('#070a11',.44,.16),edge=finish('#c4d3f0',.99,.12);
  function attach(parent,g,m,x,y,z){
    const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
  }
  function plate(parent,w,h,r,d,z,m,x=0,y=0,b=.006){
    const geo=new T.ExtrudeGeometry(outline(w-2*b,h-2*b,r-b),{depth:d,bevelSize:b,bevelThickness:b,bevelSegments:3,curveSegments:10});
    return attach(parent,geo,m,x,y,z-d/2);
  }
  plate(shell,1.56,3.18,.255,.148,0,frame,0,0,.018);
  plate(shell,1.545,3.165,.252,.009,.084,edge);
  plate(shell,1.529,3.15,.245,.01,.093,black);
  const display=new T.ShapeGeometry(outline(1.464,3.078,.216),16);
  const pos=display.attributes.position,uv=display.attributes.uv;
  for(let j=0;j<pos.count;j++)uv.setXY(j,pos.getX(j)/1.464+.5,pos.getY(j)/3.078+.5);
  const glass=new T.MeshStandardMaterial({map:screen||wallpaper(),metalness:.07,roughness:.12});
  glass.emissiveMap=glass.map;glass.emissive.set('#ffffff');glass.emissiveIntensity=.48;
  attach(shell,display,glass,0,0,.105);
  plate(shell,.45,.112,.055,.005,.109,black,0,1.392,.002);
  attach(shell,new T.CircleGeometry(.027,24),finish('#122d5c'),.14,1.393,.116);
  const reverse=new T.Group();reverse.rotation.y=Math.PI;shell.add(reverse);
  plate(reverse,1.517,3.139,.232,.009,.089,rear);
  plate(reverse,.815,.848,.186,.067,.135,rear,-.276,1.055,.021);
  const lens=finish('#050817',.46,.075),inner=finish('#0d1a38',.76,.17),accent=finish('#8997ac',.88,.22);
  function disk(x,y,r,z,d,m){
    const mesh=attach(reverse,new T.CylinderGeometry(r,r,d,64),m,x,y,z);mesh.rotation.x=Math.PI/2;return mesh;
  }
  for(const [x,y] of [[-.462,1.245],[-.462,.866],[-.123,1.055]]){
    disk(x,y,.182,.196,.061,edge);disk(x,y,.171,.229,.014,black);
    disk(x,y,.146,.238,.009,lens);disk(x,y,.098,.245,.01,inner);
    disk(x,y,.071,.251,.006,lens);disk(x,y,.037,.256,.003,inner);
    attach(reverse,new T.TorusGeometry(.135,.003,6,48),accent,x,y,.245);
    disk(x+.028,y+.021,.011,.261,.003,new T.MeshBasicMaterial({color:'#9bbffa'}));
  }
  disk(-.114,1.345,.071,.19,.008,edge);disk(-.114,1.345,.057,.196,.005,finish('#fbefd4',.12,.32));
  disk(-.122,.758,.072,.188,.008,black);disk(.005,.824,.016,.186,.01,inner);
  for(const [side,y,h] of [[-1,.94,.15],[-1,.54,.28],[-1,.18,.28],[1,.455,.45]]){
    const button=plate(shell,.08,h,.03,.018,0,edge,side*.785,y,.004);button.rotation.y=side*Math.PI/2;
  }
  return item;
}

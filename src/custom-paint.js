const clamp=n=>Math.max(0,Math.min(1,n));
const ease=t=>1-(1-clamp(t))**3;
function tween(l,prop,t){
  let value=prop==='scale'?1:l[prop],time=0;
  for(const key of l.keys){
    if(key[prop]===undefined)continue;
    if(key.at>t){
      const p=(t-time)/(key.at-time);
      return value+(key[prop]-value)*p*p*(3-2*p);
    }
    value=key[prop];time=key.at;
  }
  return value;
}
// One transform drives drawing, hit testing, selection outlines and frame export.
export function pose(l,pct,W,H){
  if(pct<l.start||pct>l.end)return null;
  const t=100*(pct-l.start)/(l.end-l.start);
  const p={x:tween(l,'x',t)*W/100,y:tween(l,'y',t)*H/100,
    angle:tween(l,'angle',t),opacity:tween(l,'opacity',t),w:l.w*W/100,h:l.h*H/100,
    sx:tween(l,'scale',t),sy:tween(l,'scale',t),reveal:1,draw:1,t};
  function effect(type,progress,sign){
    if(type==='none'||!l.speed)return;
    const v=ease(progress/l.speed);
    if(type==='draw'&&['ring','line','curve','arrow'].includes(l.type))p.draw*=v;
    else if(type==='wipe'||type==='draw')p.reveal*=v;
    else{
      p.opacity*=v;
      if(type==='slide')p.x-=sign*(1-v)*W*.09;
      if(type==='rise')p.y+=sign*(1-v)*H*.085;
      if(type==='pop'){p.sx*=v;p.sy*=v;}
      if(type==='grow'){p.x-=p.w*p.sx*(1-v)/2;p.sx*=v;}
    }
  }
  effect(l.enter,t,1);effect(l.exit,100-t,-1);
  return p.opacity>.001&&p.sx>.001&&p.sy>.001&&p.reveal>.001&&p.draw>.001?p:null;
}
function label(c,l,p){
  const lines=(l.type==='counter'?(l.from+(l.value-l.from)*ease(p.t/65)).toLocaleString('en-US',{maximumFractionDigits:2})+l.unit:l.text).split('\n');
  const font=(l.bold?'700 ':'400 ')+'100px "Segoe UI","Microsoft YaHei",sans-serif';
  c.font=font;
  const size=Math.min(p.h/(lines.length*1.23),p.w*100/Math.max(1,...lines.map(s=>c.measureText(s).width)));
  c.font=font.replace('100px',size+'px');
  c.textBaseline='middle';c.textAlign=l.align;
  lines.forEach((s,i)=>c.fillText(s,l.align==='center'?0:l.align==='left'?-p.w/2:p.w/2,(i-(lines.length-1)/2)*size*1.23));
}
function shape(c,l,p,unit){
  const a=p.w/2,b=p.h/2;
  c.fillStyle=c.strokeStyle=l.color;c.lineWidth=l.stroke*unit;c.lineCap=c.lineJoin='round';
  if(l.type==='text'||l.type==='counter')return label(c,l,p);
  c.beginPath();
  switch(l.type){
    case 'box':c.roundRect(-a,-b,p.w,p.h,Math.min(p.h,p.w)*l.radius/100);break;
    case 'ellipse':c.ellipse(0,0,a,b,0,0,Math.PI*2);break;
    case 'ring':c.ellipse(0,0,a,b,0,-Math.PI/2,-Math.PI/2+2*Math.PI*clamp(l.value/100)*p.draw);c.stroke();return;
    case 'arrow':case 'line':{
      const end=p.w*p.draw-a,tip=Math.min(p.w*.24,Math.max(c.lineWidth*2,Math.min(b,44*unit)));
      c.moveTo(-a,0);c.lineTo(end,0);
      if(l.type==='arrow'){c.moveTo(end-tip,-tip*.74);c.lineTo(end,0);c.lineTo(end-tip,tip*.74);}
      c.stroke();return;
    }
    case 'polygon':case 'curve':{
      const pts=l.points.map(([x,y])=>[p.w*x/100-a,p.h*y/100-b]);
      c.moveTo(...pts[0]);
      if(l.type==='polygon'){pts.slice(1).forEach(pt=>c.lineTo(...pt));c.closePath();break;}
      // Flatten the quadratic segments to reveal the path by distance.
      const path=[pts[0]];
      let total=0;
      for(let i=1;i<pts.length-1;i++){
        const [x,y]=path.at(-1),[u,v]=pts[i],[nx,ny]=pts[i+1];
        const last=i===pts.length-2;
        for(let j=1;j<=16;j++){
          const t=j/16,r=1-t;
          const px=r*r*x+2*r*t*u+t*t*(last?nx:(u+nx)/2),py=r*r*y+2*r*t*v+t*t*(last?ny:(v+ny)/2);
          total+=Math.hypot(px-path.at(-1)[0],py-path.at(-1)[1]);path.push([px,py,total]);
        }
      }
      for(const [x,y,d] of path.slice(1)){if(d>total*p.draw)break;c.lineTo(x,y);}
      c.stroke();return;
    }
  }
  c.fill();
}
export function drawScene(ctx,s,pct,W,H){
  if(!s.transparent){ctx.fillStyle=s.background;ctx.fillRect(0,0,W,H);}
  for(const l of s.layers){
    const p=pose(l,pct,W,H);
    if(!p)continue;
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.angle*Math.PI/180);ctx.scale(p.sx,p.sy);
    ctx.globalAlpha=p.opacity;
    if(p.reveal<1){ctx.beginPath();ctx.rect(-p.w/2,-p.h/2,p.w*p.reveal,p.h);ctx.clip();}
    shape(ctx,l,p,Math.min(W,H)/1080);
    ctx.restore();
  }
}

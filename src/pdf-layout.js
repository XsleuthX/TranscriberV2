// A page at a time. Geometry comes from the rendered rules, selectable text
// from the PDF text layer. No document actions, attachments or links are run.
import {getDocument, GlobalWorkerOptions, Util} from 'pdfjs-dist/build/pdf.mjs';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {mergeSheets, cleanLine} from './production-script.js';
GlobalWorkerOptions.workerSrc=worker;

function centers(values,min) {
  const out=[];
  for(let i=0;i<values.length;i++)if(values[i]>=min){
    const start=i;
    while(values[i+1]>=min)i++;
    out.push(Math.round((start+i)/2));
  }
  return out;
}
function pageLayout(canvas,items,page,withImages) {
  const {width:w,height:h}=canvas;
  const data=canvas.getContext('2d').getImageData(0,0,w,h).data;
  const dark=i=>data[i]<156 && data[i+1]<156 && data[i+2]<156;
  const heights=new Uint32Array(h),widths=new Uint32Array(w);
  for(let y=0;y<h;y++)for(let x=0,run=0;x<w;x++){
    run=dark((y*w+x)*4)?run+1:0;
    if(run>heights[y])heights[y]=run;
  }
  const ys=centers(heights,w*.52);
  if(ys.length>=2)for(let x=0;x<w;x++)
    for(let y=ys[0];y<=ys.at(-1);y++)if(dark((y*w+x)*4))widths[x]++;
  const xs=centers(widths,Math.max(30,(ys.at(-1)-ys[0])*.8));
  const valid=(xs.length===4||xs.length===5)&&xs[1]-xs[0]<w*.16 && ys.length>=2;
  function lines(left,right,top,bottom,detectStrike=false){
    const result=[];
    const inside=items.filter(t=>t.x>=left-1&&t.x<right-1&&t.y>top&&t.y<bottom+1);
    inside.sort((a,b)=>a.y-b.y);
    for(const t of inside){
      if(!result.length || t.y-result.at(-1)[0].y>Math.max(2,t.height*.28))result.push([]);
      result.at(-1).push(t);
    }
    return result.map(group=>{
      group.sort((a,b)=>a.x-b.x);
      let s='',px=0;
      for(const t of group){
        if(s && t.x-px>t.height*.19 && !/\s$/.test(s))s+=' ';
        s+=t.str;px=t.x+t.width;
      }
      const a=group[0],lo=Math.round(a.x),hi=Math.round(px);
      if(detectStrike && hi-lo>Math.max(25,a.height*2.5)){
        for(let y=Math.round(a.y-a.height*.48);y<Math.round(a.y-a.height*.18);y++){
          let ink=0;
          for(let x=lo;x<hi;x++){let i=(y*w+x)*4;if(dark(i)||(data[i]>175&&data[i+1]<95&&data[i+2]<95))ink++;}
          if(ink>(hi-lo)*.965){s='[Check deletion] '+s;break;}
        }
      }
      return cleanLine(s);
    }).filter(Boolean);
  }
  if(!valid||!items.length)return {page,text:lines(0,w,0,h).join('\n'),rows:[]};
  function image(top,bottom){
    if(!withImages||xs.length!==5)return '';
    let x0=w,y0=h,x1=0,y1=0,n=0;
    for(let y=top+4;y<bottom-4;y++)for(let x=xs[3]+4;x<xs[4]-4;x++){
      const i=4*(y*w+x);
      if(data[i]+data[i+1]+data[i+2]>710)continue;
      n++;x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    if(n<1500||y1-y0<38||x1-x0<48||n/((x1-x0)*(y1-y0))<.12)return '';
    const crop=document.createElement('canvas'),rw=x1-x0+1,rh=y1-y0+1;
    const scale=Math.min(1,760/rw,960/rh);
    crop.width=Math.round(rw*scale);crop.height=Math.round(rh*scale);
    crop.getContext('2d').drawImage(canvas,x0,y0,rw,rh,0,0,crop.width,crop.height);
    return crop.toDataURL('image/jpeg',.82);
  }
  const rows=[];
  for(let i=1;i<ys.length;i++){
    const top=ys[i-1],bottom=ys[i];
    const cell=n=>lines(xs[n],xs[n+1],top,bottom,n===1||n===2);
    const number=cell(0).join(''),video=cell(1),audio=cell(2),refs=xs.length===5?cell(3):[];
    if(/^no\.?$|^序号$/i.test(number)||/^(visuals|script \/|画面$)/i.test(video[0]||''))continue;
    const j=(Math.round((bottom+top)/2)*w+xs[0]+6)*4;
    const gray=!number&&data[j]<242&&data[j]>145&&Math.abs(data[j]-data[j+2])<6;
    const yellow=!number&&data[j]>235 && data[j+1]>220 && data[j+2]<145;
    const picture=yellow||gray?'':image(top,bottom);
    rows.push({page,number,video,audio,refs:refs.filter(v=>!/^Reference$/i.test(v)),
      pictures:picture?[picture]:[],band:gray?'sync':yellow?'cue':''});
  }
  return {page,rows,text:rows.length?'':lines(0,w,0,h).join('\n')};
}

export async function readPDF(file,signal,progress,images=true) {
  if(file.size>200_000_000)throw Error('Split the PDF into files under 200 MB.');
  const bytes=await file.arrayBuffer();
  signal.throwIfAborted();
  const task=getDocument({data:bytes,isEvalSupported:false,enableXfa:false,disableAutoFetch:true,
    maxImageSize:20000000, useWasm:false,stopAtErrors:true});
  const abort=()=>{void task.destroy();};
  signal.addEventListener('abort',abort,{once:true});
  try{
    const doc=await task.promise;
    if(doc.numPages>150)throw Error('Split the script into PDFs of 150 pages or fewer.');
    const sheets=[];
    let size=0;
    for(let number=1;number<=doc.numPages;number++){
      signal.throwIfAborted();
      progress('Reading PDF · page '+number+' of '+doc.numPages);
      const page=await doc.getPage(number);
      const base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(1600/base.width,2400/base.height)});
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      await page.render({canvasContext:ctx,viewport,annotationMode:0}).promise;
      const {items}=await page.getTextContent();
      const positioned=items.filter(t=>t.str?.trim()).map(t=>{
        const matrix=Util.transform(viewport.transform,t.transform);
        return {str:t.str,x:matrix[4],y:matrix[5],height:t.height*viewport.scale,width:t.width*viewport.scale};
      });
      const sheet=pageLayout(canvas,positioned,number,images);
      sheets.push(sheet);
      size+=sheet.rows.reduce((n,r)=>n+(r.pictures[0]?.length||0),0);
      canvas.width=canvas.height=0;page.cleanup();
      if(size>16_000_000)throw Error('Too many reference images. Turn off reference images and reopen this PDF.');
    }
    signal.throwIfAborted();
    return mergeSheets(sheets);
  }finally{
    signal.removeEventListener('abort',abort);
    if(!signal.aborted)await task.destroy();
  }
}

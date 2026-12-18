import { readSlice } from './media-ingest.js';
import { assemblySources } from './ai-assembly.js';

export function referenceSnapshot(media, keys, cueText, cueTime) {
  return JSON.stringify(keys.map(key => {
    const asset = media[key];
    if (!asset) return null;
    const cues = assemblySources({media:{[key]:asset}}, key, false, cueText, cueTime);
    return [key,asset.name,asset.url,asset.size,cues];
  }));
}

function waitFor(video,event,signal) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const timeout = setTimeout(fail,20000);
    function cleanup() {
      clearTimeout(timeout);
      video.removeEventListener(event,done);
      video.removeEventListener('error',fail);
      signal.removeEventListener('abort',fail);
    }
    function done() { cleanup(); resolve(); }
    function fail() { cleanup(); reject(signal.reason || new Error('Cannot sample this video. Reconnect it or deselect it.')); }
    video.addEventListener(event,done);
    video.addEventListener('error',fail);
    signal.addEventListener('abort',fail);
  });
}

async function sampleVideo(url,signal) {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  const canvas = document.createElement('canvas');
  const samples = [];
  try {
    const ready = waitFor(video,'loadedmetadata',signal);
    video.src=url;
    await ready;
    if (!Number.isFinite(video.duration) || !video.videoWidth) throw new Error('No readable video. Deselect this source.');
    const scale = Math.min(1,480/video.videoWidth,320/video.videoHeight);
    canvas.width = Math.max(1,Math.round(scale*video.videoWidth));
    canvas.height = Math.max(1,Math.round(scale*video.videoHeight));
    const count=Math.min(6,Math.ceil(video.duration/4)), step=video.duration/count;
    for (let index=0;index<count;index++) {
      const start=index*step, end=Math.min(video.duration,(index+1)*step);
      const seek = waitFor(video,'seeked',signal);
      video.currentTime=(start+end)/2;
      await seek;
      canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
      samples.push({type:'frame',index,start,end,image:canvas.toDataURL('image/jpeg',0.73)});
    }
    return samples;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

export async function collectCandidates(media, keys, cueText, cueTime, signal, progress) {
  const result=[];
  for (const [i,assetKey] of keys.entries()) {
    const asset=media[assetKey];
    progress('Sampling source '+(i+1)+' of '+keys.length+'…');
    const cues=assemblySources({media:{[assetKey]:asset}},assetKey,false,cueText,cueTime)
      .map(({index,cueId,start,end,text})=>({type:'cue',index,cueId,start,end,text}));
    const frames=await sampleVideo(asset.url,signal);
    for (const item of [...cues,...frames])
      result.push({...item,assetKey,source:'Source '+(i+1),id:'m'+(result.length+1)});
  }
  if (keys.length && !result.length) throw new Error('No usable frames or dialogue were found.');
  return result;
}

export async function requestReference({file,url,key,config,candidates,signal,progress}) {
  const request = async (route,body,headers={})=>{
    const response=await fetch('/api/media/'+route,{method:'POST',signal,headers,body});
    const data=await response.json().catch(()=>null);
    if (!response.ok || !data) throw new Error(data?.error?.message || data?.error || 'Video analysis failed (HTTP '+response.status+').');
    return data;
  };
  if (!file) {
    progress('Reading reference video…');
    const source=await fetch(url,{signal});
    if (!source.ok) throw new Error('Reconnect the reference video in Media Pool.');
    file=await source.blob();
  }
  const body=JSON.stringify({config,candidates:candidates.map(({id,type,source,start,end,text,image})=>({id,type,source,start,end,text,image}))});
  if (new Blob([body]).size > 8*1024*1024) throw new Error('Select fewer sources to fit the analysis request.');
  const {id}=await request('start',JSON.stringify({size:file.size}));
  let submitted=false;
  try {
    const chunk=8*1024*1024;
    for (let offset=0;offset<file.size;offset+=chunk) {
      signal.throwIfAborted();
      progress('Sending video to Transcriber · '+Math.floor(100*offset/file.size)+'%');
      await request('chunk?id='+id+'&offset='+offset,await readSlice(file.slice(offset,offset+chunk)));
    }
    progress('Preparing proxy and analyzing with Astra…');
    const result=await request('reference?id='+id,body,{'Content-Type':'application/json',...(key?{'x-user-key':key}:{})});
    submitted=true;
    return result;
  } finally {
    if (!submitted) await fetch('/api/media/delete?id='+id,{method:'DELETE'}).catch(()=>{});
  }
}

export async function referenceStills(url,beats,signal,progress){
  const video=document.createElement('video'),canvas=document.createElement('canvas');
  video.muted=true;
  const images=[];
  let bytes=0;
  try{
    const ready=waitFor(video,'loadedmetadata',signal);
    video.src=url;
    await ready;
    const scale=Math.min(1,420/video.videoWidth,300/video.videoHeight);
    canvas.width=Math.max(1,Math.round(video.videoWidth*scale));
    canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
    for(const b of beats){
      signal.throwIfAborted();
      progress('Capturing reference '+(images.length+1)+' of '+beats.length+'…');
      const done=waitFor(video,'seeked',signal);
      video.currentTime=(b.start+b.end)/2;
      await done;
      canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
      const frame=canvas.toDataURL('image/jpeg',.72);
      bytes+=frame.length;
      if(bytes>12000000)break;
      images.push(frame);
    }
  }finally{
    video.removeAttribute('src');video.load();
  }
  return images;
}

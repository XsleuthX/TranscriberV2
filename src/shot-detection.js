const sensitivity={fewer:.44,balanced:.26,more:.13};

// Prefer the strongest transition within a short cluster (eg. a dissolve).
// Keep every retained boundary common to both neighbouring B-roll clips.
export function shotRanges(start,end,cuts,level='balanced'){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<.039999)return [];
  const minLength=level==='more'?.24:.48;
  const marks=[];
  for(const [at,score] of cuts){
    if(!Number.isFinite(at)||!Number.isFinite(score)||score<(sensitivity[level]??.26)||
       at-start<minLength||end-at<minLength)continue;
    const previous=marks.at(-1);
    if(previous&&at-previous[0]<minLength){
      if(score>previous[1])marks[marks.length-1]=[at,score];
    }else marks.push([at,score]);
  }
  const times=[start,...marks.map(m=>m[0]),end];
  return times.slice(1).map((out,i)=>({
    id:'frame'+i,in:times[i],out,shot:'B-Roll',label:'Shot '+(i+1)
  }));
}

// Cache changes of picture, never the source file or images. Relinking a file
// gives it a new blob URL and automatically invalidates this session cache.
const scans=new Map();
const cacheKey=(url,start,end)=>JSON.stringify([url,start,end]);
export function cachedScan(url,start,end){
  const full=scans.get(cacheKey(url,0,'full'));
  if(full&&full.end>=end)return full.cuts;
  return scans.get(cacheKey(url,start,end))?.cuts;
}
export async function scanVideo({url,file,start,end,duration,signal,onProgress}){
  if(end-start>7200)throw Error('Mark a range of up to two hours on the timeline.');
  if(!file)throw Error('Relink the video file in Media Pool to scan it.');
  const request=async(route,body)=>{
    const res=await fetch('/api/media/'+route,{method:body?'POST':'GET',signal,body});
    const data=await res.json().catch(()=>null);
    if(!res.ok||!data)throw Error(data?.error?.message||data?.error||'Shot scan failed (HTTP '+res.status+').');
    return data;
  };
  const {id}=await request('start',JSON.stringify({size:file.size,purpose:'shots'}));
  try{
    const size=8*1024*1024;
    for(let offset=0;offset<file.size;offset+=size){
      const chunk=file.slice(offset,offset+size);
      await request('chunk?id='+id+'&offset='+offset,chunk);
      onProgress('Preparing video',Math.round(100*(offset+chunk.size)/file.size));
    }
    onProgress('Scanning shots',0);
    await request('shots?id='+id,JSON.stringify({start,end}));
    for(;;){
      signal.throwIfAborted();
      const status=await request('status?id='+id);
      if(status.state==='failed')throw Error(status.error);
      if(status.state==='ready'){
        const key=cacheKey(url,start,start===0&&end===duration?'full':end);
        scans.set(key,{end,cuts:status.cuts});
        if(scans.size>12)scans.delete(scans.keys().next().value);
        return status.cuts;
      }
      onProgress('Scanning shots',status.progress||0);
      await new Promise(resolve=>setTimeout(resolve,450));
    }
  }finally{
    await fetch('/api/media/delete?id='+id,{method:'DELETE',signal:AbortSignal.timeout(15000)}).catch(()=>{});
  }
}

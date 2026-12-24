// Report the measured stage only. Queueing, transfer and browser decoding
// have different rates, so an estimate from one cannot time the next.
export function timedStage(label,fraction,elapsed,detail=''){
  if(!Number.isFinite(fraction)||fraction<0)return {phase:label+(detail?' · '+detail:''),percent:null};
  const percent=Math.min(99,Math.floor(fraction*100+1e-8));
  let eta='Estimating…';
  if(fraction>=1)eta='Finishing…';
  else if(elapsed>=3&&fraction>=.01){
    const seconds=Math.max(1,Math.round(elapsed*(1-fraction)/fraction));
    const min=Math.floor(seconds/60);
    eta='~'+(min?min+'m ':'')+(seconds%60)+'s left';
  }
  return {phase:label+' · '+percent+'% · '+eta,percent};
}

export function extractionStatus(state,size){
  if(state.phase==='queued')return {phase:state.ahead?'Queued · '+state.ahead+' ahead':'Starting extraction…',percent:null};
  if(state.phase==='connecting')return {phase:'Connecting to Iconik…',percent:null};
  if(state.phase==='sending')return {phase:'Receiving audio…',percent:null};
  const total=state.total||size;
  const fraction=total>0&&state.bytes<=total?state.bytes/total:null;
  return timedStage('Extracting audio',fraction,state.elapsed,(state.bytes/1e6).toFixed(1)+' MB read');
}

export function watchExtraction(job,size,signal,report){
  const stop=new AbortController();
  let timer;
  async function poll(){
    if(stop.signal.aborted||signal.aborted)return;
    try{
      const response=await fetch('/api/iconik/audio-progress',{
        cache:'no-store',headers:{'X-Audio-Job':job},
        signal:AbortSignal.any([signal,stop.signal,AbortSignal.timeout(5000)])
      });
      if(response.ok){
        const state=await response.json();
        if(stop.signal.aborted||signal.aborted)return;
        const {phase,percent}=extractionStatus(state,size);
        report(phase,2+Math.round((percent||0)*.22),percent);
      }
    }catch{
      // A missed status update must never interrupt or retry the media read.
    }
    if(!stop.signal.aborted&&!signal.aborted)timer=setTimeout(poll,2000);
  }
  timer=setTimeout(poll,850);
  return ()=>{clearTimeout(timer);stop.abort();};
}

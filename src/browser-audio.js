import {timedStage,watchExtraction} from './extraction-progress.js';
import {audioRanges,audioProxyRanges,isDriveSource,sourceSize} from './cloud-media.js';

// Only the mono signal needs to fit in RAM for alignment and speech jobs.
const rate=16000, maxSamples=rate*60*60*2, maxBytes=44+maxSamples*2;
const limit='Use a recording of up to two hours for browser audio preparation.';
async function readWav(file,signal){
  if(file.size<46||file.size>maxBytes)throw Error('Invalid audio length.');
  const h=new DataView(await file.slice(0,44).arrayBuffer());
  if(h.getUint32(0)!==0x52494646||h.getUint32(4,true)!==file.size-8||h.getUint32(8)!==0x57415645||
     h.getUint32(12)!==0x666d7420||h.getUint32(16,true)!==16||h.getUint16(20,true)!==1||
     h.getUint16(22,true)!==1||h.getUint32(24,true)!==rate||h.getUint16(34,true)!==16||
     h.getUint32(36)!==0x64617461||h.getUint32(40,true)!==file.size-44||file.size%2)
    throw Error('Invalid WAV. Remove the incomplete file and try again.');
  const samples=new Float32Array((file.size-44)/2);
  for(let offset=44;offset<file.size;offset+=1048576){
    signal.throwIfAborted();
    const data=new Int16Array(await file.slice(offset,offset+1048576).arrayBuffer());
    for(let i=0,base=(offset-44)/2;i<data.length;i++)samples[base+i]=data[i]/32768;
  }
  return samples;
}

async function audioFileName(asset,info){
  const range=audioRanges(asset.url),drive=isDriveSource(asset.url);
  const key=drive?['drive',asset.drive.id,range.revision,range.size]:
    ['iconik',asset.iconik.assetId,asset.iconik.proxyId,info?.revision,range?.size,info?.audioProxy?.id,info?.audioProxy?.revision];
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(key)));
  const id=Array.from(new Uint8Array(hash).slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');
  return 'Transcriber-'+key[0]+'-'+id+'.wav';
}

async function convert(source,handle,signal,progress,duration){
  const {Input,ALL_FORMATS,Output,StreamTarget,BufferTarget,WavOutputFormat,Conversion}=await import('mediabunny');
  signal.throwIfAborted();
  const input=new Input({source,formats:ALL_FORMATS});
  let sink,job;
  const cancel=()=>{if(job?.state==='executing')void job.cancel().catch(()=>{});input.dispose();};
  signal.addEventListener('abort',cancel,{once:true});
  try{
    const track=await input.getPrimaryAudioTrack();
    if(!track||!await track.canDecode())throw Error('No supported audio track.');
    const seconds=await track.computeDuration();
    if(seconds>7200.1)throw Error(limit);
    if(duration>0&&Math.abs(duration-seconds)>1)throw Error('Audio length does not match the video.');
    signal.throwIfAborted();
    if(handle)sink=await handle.createWritable();
    const target=sink?new StreamTarget(new WritableStream({
      write(chunk){
        signal.throwIfAborted();
        if(chunk.position+chunk.data.byteLength>maxBytes)throw Error(limit);
        return sink.write(chunk);
      }
    }),{chunked:true,chunkSize:1024*1024}):new BufferTarget();
    const output=new Output({target,format:new WavOutputFormat()});
    job=await Conversion.init({input,output,tracks:'primary',showWarnings:false,video:{discard:true},
      audio:{codec:'pcm-s16',sampleRate:rate,numberOfChannels:1,forceTranscode:true},tags:{}});
    if(!job.isValid)throw Error('This browser cannot decode the audio track.');
    let previous=-1;
    job.onProgress=value=>{
      const pct=Math.floor(100*value);
      if(pct!==previous){previous=pct;progress(pct);}
    };
    signal.throwIfAborted();
    await job.execute();
    signal.throwIfAborted();
    if(sink){await sink.close();sink=null;}
    return await readWav(handle?await handle.getFile():new Blob([target.buffer]),signal);
  }finally{
    signal.removeEventListener('abort',cancel);
    input.dispose();
    if(sink)await sink.abort().catch(()=>{});
  }
}

export async function demuxLocal(file,report,signal=new AbortController().signal){
  const {BlobSource}=await import('mediabunny');
  return convert(new BlobSource(file),null,signal,pct=>report?.('Reading audio · '+pct+'%',Math.round(5+pct*.24)));
}

export async function prepareCloudAudio({asset,info,folder,local,report,signal,browserOnly=false,cached}){
  const drive=isDriveSource(asset.url);
  if(!local&&(!asset.url||(!drive&&!asset.iconik)))throw Error('Reconnect this source in Media Pool first.');
  const name=folder&&asset.url?await audioFileName(asset,info):null;
  let handle;
  if(name){
    report('Checking audio folder',1);
    handle=await folder.getFileHandle(name,{create:true});
    const file=await handle.getFile();
    if(cached){
      if(file.size)return {samples:cached.samples,message:'File already exists · '+name};
      report('Saving prepared audio',5);
      const sink=await handle.createWritable();
      try{
        await sink.write(cached.wav());
        signal.throwIfAborted();
        await sink.close();
      }catch(error){await sink.abort().catch(()=>{});throw error;}
      return {samples:cached.samples,message:'Saved '+name};
    }
    if(file.size&&local)handle=null; // Never replace a saved WAV with a different local file.
    else if(file.size){
      report('Reading saved WAV',5);
      const samples=await readWav(file,signal);
      if(asset.duration>0&&Math.abs(samples.length/rate-asset.duration)>1)
        throw Error('Saved WAV duration differs from the current recording. Check the selected folder.');
      return {samples,message:'Reused '+name};
    }
  }
  const {CustomSource,BlobSource}=await import('mediabunny');
  const decode=(source,label,duration,base=2)=>{
    const start=performance.now();
    return convert(source,handle,signal,pct=>{
      const stage=timedStage(label,pct/100,(performance.now()-start)/1000);
      report(stage.phase,base+Math.round((29-base)*pct/100),stage.percent);
    },duration);
  };
  const result=(samples,label)=>({samples,message:label+(handle?' · Saved '+name:' · Ready in this tab')});
  if(local)return result(await decode(new BlobSource(local),'Reading local copy',asset.duration),'Local copy');
  if(!drive&&!browserOnly){
    const proxyId=info?.audioProxy?.id||asset.iconik.proxyId;
    const label=info?.audioProxy?'Iconik audio proxy':'Iconik video proxy';
    report('Preparing Iconik audio on server',2);
    const started=performance.now();
    const job=crypto.randomUUID();
    const stop=watchExtraction(job,info?.audioProxy?info.audioProxy.size:sourceSize(asset.url),signal,report);
    let response;
    try{
      response=await fetch('/api/iconik/audio/'+encodeURIComponent(asset.iconik.assetId)+'/'+encodeURIComponent(proxyId),
        {signal,headers:{Accept:'audio/mpeg','X-Audio-Job':job},cache:'no-store'});
    }finally{stop();}
    if(!response.ok){
      const data=await response.json().catch(()=>({}));
      throw Error(data.error?.message||data.error||'Iconik audio unavailable. Try Options → Use local copy.');
    }
    report('Receiving audio…',25);
    const blob=await response.blob();
    signal.throwIfAborted();
    if(!blob.size)throw Error('Empty audio from Iconik.');
    const seconds=((performance.now()-started)/1000).toFixed(1);
    const mb=n=>(Number(n)/1e6).toFixed(2)+' MB';
    const input=response.headers.get('X-Source-Bytes');
    const stats=(input?mb(input)+' read · ':'')+mb(blob.size)+' received in '+seconds+' s';
    const samples=await decode(new BlobSource(blob),'Decoding audio',asset.duration,25);
    return result(samples,label+' · '+stats);
  }
  if(!drive&&info?.audioProxy){
    try{
      return result(await decode(new CustomSource(audioProxyRanges(info.audioProxy)),'Reading Iconik audio proxy',asset.duration),'Iconik audio proxy');
    }catch(error){
      signal.throwIfAborted();
      if(error.name==='NotAllowedError'||error.name==='QuotaExceededError')throw error;
    }
  }
  const ranges=audioRanges(asset.url);
  if(!ranges)throw Error('Can’t read this proxy directly. Download it in Iconik, then choose Use local copy.');
  const label=drive?'Google Drive':'Iconik video proxy';
  try{
    return result(await decode(new CustomSource(ranges),'Extracting from '+label),label);
  }catch(error){
    signal.throwIfAborted();
    if(error.message===limit||error instanceof DOMException)throw error;
    throw Error('Unable to read '+label+' audio. Reconnect or choose a matching local copy. '+error.message);
  }
}

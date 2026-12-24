import {audioRanges,cloudPreviewKey,drivePolicy,isDriveSource} from './cloud-media.js';
import {buildProxy,localPreviewKey} from './preview-cache.js';

// Keep the original for export and processing. Only the playback layer sees this MP4.
export async function makePreview(path,file,duration,controller,progress){
  const {signal}=controller;
  if(isDriveSource(path)&&drivePolicy(path).mode==='stream')
    throw Error('Select Smart cache under Drive ⓘ before saving a preview.');
  const key=file?await localPreviewKey(file):cloudPreviewKey(path);
  signal.throwIfAborted();
  await buildProxy({path,key,duration,controller,encode:async(sink,available)=>{
    const {Input,BlobSource,UrlSource,CustomSource,ALL_FORMATS,Output,Mp4OutputFormat,
      StreamTarget,BufferTarget,Conversion}=await import('mediabunny');
    signal.throwIfAborted();
    const ranges=audioRanges(path,signal);
    const source=file?new BlobSource(file):ranges?
      new CustomSource({...ranges,maxCacheSize:16*1024**2,prefetchProfile:'network'}):
      new UrlSource(new URL(path,location.href),{maxCacheSize:16*1024**2,getRetryDelay:()=>null});
    const input=new Input({source,formats:ALL_FORMATS});
    let conversion;
    const cancel=()=>{
      if(conversion?.state==='executing')void conversion.cancel().catch(()=>{});
      input.dispose();
    };
    signal.addEventListener('abort',cancel,{once:true});
    try{
      const video=await input.getPrimaryVideoTrack();
      if(!video)throw Error('Missing video track.');
      const audio=await input.getPrimaryAudioTrack();
      const target=sink?new StreamTarget(new WritableStream({
        write(chunk){
          signal.throwIfAborted();
          if(chunk.position+chunk.data.byteLength>available)
            throw Error('Preview cache is full. Clear playback cache and try again.');
          return sink.write(chunk);
        }
      }),{chunked:true,chunkSize:1024*1024}):new BufferTarget();
      // Write the sample table last. Fast-start in memory would retain the entire movie.
      const output=new Output({format:new Mp4OutputFormat({fastStart:false}),target});
      conversion=await Conversion.init({input,output,tracks:'primary',showWarnings:false,
        video:{codec:'avc',width:640,height:360,fit:'contain',
          forceTranscode:true,keyFrameInterval:1,bitrate:850000},
        audio:{codec:'aac',bitrate:96000},tags:{}});
      signal.throwIfAborted();
      if(!conversion.isValid||!conversion.utilizedTracks.includes(video)||
         (audio&&!conversion.utilizedTracks.includes(audio)))
        throw Error('This browser cannot encode the video or audio track.');
      let last=-1;
      conversion.onProgress=f=>{
        const percent=Math.min(99,Math.floor(f*100));
        if(last!==percent){last=percent;progress(percent);}
      };
      await conversion.execute();
      signal.throwIfAborted();
      if(!sink)return new Blob([target.buffer],{type:'video/mp4'});
    }finally{
      signal.removeEventListener('abort',cancel);
      input.dispose();
    }
  }});
}

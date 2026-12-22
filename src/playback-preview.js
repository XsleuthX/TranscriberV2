// A preview exists only while this viewer is open. Never replace the project's
// source, dimensions, or transcript timing with the temporary playback copy.
export async function makePreview(url,signal,progress){
  const {Input,UrlSource,ALL_FORMATS,Output,Mp4OutputFormat,BufferTarget,Conversion}=await import('mediabunny');
  signal.throwIfAborted();
  const input=new Input({source:new UrlSource(new URL(url,location.href),{
    maxCacheSize:16*1024**2,getRetryDelay:()=>null
  }),formats:ALL_FORMATS});
  let conversion;
  const cancel=()=>{
    if(conversion?.state==='executing')void conversion.cancel().catch(()=>{});
    input.dispose();
  };
  signal.addEventListener('abort',cancel,{once:true});
  try{
    const video=await input.getPrimaryVideoTrack();
    if(!video)throw Error('Missing video track');
    const width=await video.getDisplayWidth(),height=await video.getDisplayHeight();
    const scale=Math.min(1,640/Math.max(width,height));
    const even=n=>Math.max(2,2*Math.round(n*scale/2));
    const target=new BufferTarget();
    const output=new Output({format:new Mp4OutputFormat(),target});
    conversion=await Conversion.init({input,output,tracks:'primary',showWarnings:false,
      video:{codec:'avc',width:even(width),height:even(height),fit:'contain',
        forceTranscode:true,keyFrameInterval:1,bitrate:1000000},
      audio:{codec:'aac'},tags:{}});
    signal.throwIfAborted();
    if(!conversion.isValid||!conversion.utilizedTracks.includes(video)||
      ((await input.getPrimaryAudioTrack())&&!conversion.utilizedTracks.some(t=>t.type==='audio')))
      throw Error('Unsupported preview encoding');
    let last=-1;
    conversion.onProgress=f=>{
      const percent=Math.floor(f*100);
      if(last!==percent){last=percent;progress(percent);}
    };
    signal.throwIfAborted();
    await conversion.execute();
    signal.throwIfAborted();
    return new Blob([target.buffer],{type:'video/mp4'});
  }finally{
    signal.removeEventListener('abort',cancel);
    input.dispose();
  }
}

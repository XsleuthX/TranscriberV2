import {spawn} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';

let running=false;
// Serialize transcodes on the single-CPU host. Accept local containers only.
export async function makeProxy(env,input,output,mime) {
  if(running)throw Object.assign(Error('Another proxy is processing. Try again shortly.'),{status:429});
  running=true;
  const video=mime.startsWith('video/');
  try {
    await new Promise((resolve,reject)=>{
      const child=spawn(env.FFMPEG_PATH||ffmpeg,[
        '-nostdin','-loglevel','error','-protocol_whitelist','file','-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3,wav,ogg,flac',
        '-threads','1','-filter_threads','1','-i',input,'-map_metadata','-1','-map_chapters','-1',
        ...(video?['-map','0:v:0','-map','0:a:0?','-vf',"scale=w='min(960,iw)':h='min(540,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
          '-c:v','libx264','-threads','1','-preset','veryfast','-pix_fmt','yuv420p','-crf','26','-maxrate','1100k','-bufsize','2200k']:['-map','0:a:0']),
        '-c:a','aac','-b:a','96k','-ac','2','-movflags','+faststart','-f','mp4',output
      ],{windowsHide:true,stdio:'ignore',timeout:20*60*1000,killSignal:'SIGKILL'});
      child.once('error',reject);
      child.once('close',code=>code===0?resolve():reject(Object.assign(Error('Proxy conversion failed. Try a shorter MP4 or audio file.'),{status:422})));
    });
    return video?'video/mp4':'audio/mp4';
  } finally {running=false;}
}

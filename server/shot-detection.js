import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import ffmpeg from 'ffmpeg-static';

// FFmpeg seeks relative to the first frame. Convert its relative PTS back to
// source seconds once, before any filtering or pagination in the editor.
export function detectCuts(job,env,start,end,signal) {
  return new Promise((resolve,reject)=>{
    const length=end-start;
    const filter="scale=96:54:flags=area,format=gbrp,select='gte(scene,0)',"+
      "metadata=print:key=lavfi.scene_score:function=greater:value=0.09:file=-";
    const child=spawn(env.FFMPEG_PATH||ffmpeg,[
      '-nostdin','-hide_banner','-loglevel','error','-nostats','-progress','pipe:2',
      '-protocol_whitelist','file','-threads','2','-ss',String(start),'-t',String(length),'-i',job.input,
      '-map','0:v:0','-an','-sn','-dn','-filter_threads','1','-vf',filter,'-f','null','-'
    ],{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const cuts=[];
    let at=null,decoded=0,error='';
    const stop=()=>child.kill();
    signal.addEventListener('abort',stop,{once:true});
    if(signal.aborted)stop();
    createInterface({input:child.stdout}).on('line',line=>{
      if(error)return;
      if(line.startsWith('frame:'))at=Number(line.split('pts_time:')[1]);
      if(!line.startsWith('lavfi.scene_score='))return;
      const score=Number(line.split('=')[1]);
      if(Number.isFinite(at)&&at>0&&at<length&&Number.isFinite(score)){
        if(cuts.length>=30000){error='Too many transitions. Mark a shorter range on the timeline.';stop();return;}
        cuts.push([+(start+at).toFixed(6),score]);
      }
      at=null;
    });
    createInterface({input:child.stderr}).on('line',line=>{
      if(line.startsWith('frame='))decoded=Number(line.slice(6))||0;
      if(line.startsWith('out_time_us=')){
        const seconds=Number(line.slice(12))/1e6;
        if(Number.isFinite(seconds))job.progress=Math.max(job.progress,Math.min(99,Math.floor(seconds/length*100)));
      }
    });
    child.once('error',()=>{error='Could not launch FFmpeg. Check the app installation.';});
    child.once('close',code=>{
      signal.removeEventListener('abort',stop);
      if(signal.aborted)return reject(Error('Shot scan cancelled or timed out. Try a shorter range.'));
      if(error||code!==0||!decoded)return reject(Error(error||'Cannot decode this video range. Try a linked MP4.'));
      resolve(cuts);
    });
  });
}

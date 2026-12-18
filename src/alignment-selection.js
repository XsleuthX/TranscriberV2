// A selection may contain holes. Never include intervening cues in the audio
// request or move their boundaries when two runs are selected.
export function cueWindows(times, selected, duration, bounds) {
  const runs=[];
  for(let i=0;i<times.length;i++){
    if(!selected.has(i)) continue;
    const first=i;
    while(i+1<times.length && selected.has(i+1)) i++;
    const lo=times[first-1]?.end ?? 0;
    const hi=times[i+1]?.start ?? duration;
    const from=Math.max(0,lo,bounds?.from ?? times[first].start-1);
    const to=Math.min(duration,hi,bounds?.to ?? times[i].end+1);
    if(!(to>from)) throw new Error('No space between adjacent cues. Expand the selection.');
    runs.push({first,last:i,from,to});
  }
  return runs;
}

export function retimeCue(cue, aligned) {
  const {startOverride,endOverride,matchedWords,suspect,qualityReasons,alignmentStatus,timingEstimated}=aligned;
  return {...cue,startOverride,endOverride,matchedWords,suspect,qualityReasons,alignmentStatus,timingEstimated};
}

export function shiftAlignment(result,offset) {
  for(const cue of result.cues){
    cue.startOverride+=offset;
    cue.endOverride+=offset;
    cue.orig={...cue.orig,start:cue.startOverride,end:cue.endOverride};
  }
  for(const w of result.words){w.s+=offset;w.e+=offset;}
  return result;
}

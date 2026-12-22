import { storyRole, isPicture, isSound, dialogueSlices } from './story-cards.js';
import { defaultTracks } from './timeline.js';
import { manualStoryRange, storyRange } from './story-range.js';

export function producerTrack(index=0) {
  return {id:index ? 'NOTES_'+(index+1) : 'NOTES',name:index ? 'Producer notes '+(index+1) : 'Producer notes',
    kind:'note',height:38,locked:false};
}

export function cardSubtitles(card, source, clip) {
  const {cues,words,cueTime,cueText}=source;
  const bounds={start:clip.sin,end:clip.sout};
  const slices=dialogueSlices(card,cues,words,bounds,cueTime,cueText);
  if (card.kind==='vo' && card.captions && !card.assetKey && manualStoryRange(card) && card.body?.trim()) {
    slices.push({...bounds,text:card.body});
  }
  return slices.map(({id,start,end,text},i)=>({
    id:clip.id+'_sub_'+i, trackId:'SUB', kind:'subtitle', title:text.slice(0,60), text,
    storyCardId:card.id, assetKey:clip.assetKey, groupId:clip.groupId, sourceCueId:id,
    sin:start,sout:end,pin:clip.pin+(start-clip.sin),pout:clip.pin+(end-clip.sin),color:'#4A5560',
  }));
}

// Each row is a sequence of pictures with parallel graphics and sound.
// Source In/Out, project placement and transcript timing are separate.
export function assembleStory(rows, tracks, sourceFor, {selection, at=0, overlayTrack=null, includeNotes=false}={}) {
  const chosen=selection && new Set(selection);
  const stamp=crypto.randomUUID();
  const clips=[], lanes=[...tracks];
  const defaults=defaultTracks();
  let cursor=at;
  const ensure=track=>{
    if (!lanes.some(t=>t.id===track.id)) lanes.push(track);
    return track.id;
  };
  function append(item) {
    clips.push({...item,id:stamp+'_'+clips.length});
    return clips.at(-1);
  }
  function addParallel(item) {
    // Simultaneous dialogue, explicit subtitles and annotations must never
    // overwrite one another. Reuse a free lane for the next occurrence.
    let index=0;
    const base=item.trackId;
    while (clips.some(c=>c.trackId===item.trackId && c.pin<item.pout-1e-5 && item.pin<c.pout-1e-5)) {
      index++;
      const track=lanes.find(t=>t.id===base);
      item.trackId=ensure(item.kind==='note' ? producerTrack(index) :
        {...track,id:base+'_'+(index+1),name:(track?.name || 'Subtitles')+' '+(index+1),
          storyLabel:track?.storyLabel && track.storyLabel+' '+(index+1),
          kind:item.kind,height:track?.height || 32,visible:true,locked:false});
    }
    return append(item);
  }
  function place(card,pin,defaultDuration) {
    const source=sourceFor(card);
    const {start,end}=storyRange(card,source.cues,c=>source.cueTime(c,source.words));
    const timed=end>start && (!isSound(card) || manualStoryRange(card) || card.cueRefs?.length);
    const duration=timed ? end-start : defaultDuration;
    const base={storyCardId:card.id,title:card.title || card.label,assetKey:card.assetKey,
      sin:start,sout:timed ? end : start+duration,pin,pout:pin+duration,groupId:stamp+'_g'+clips.length};
    const role=storyRole(card);
    const trackId=role.track;
    const kind=isPicture(card) ? 'video' : isSound(card) ? 'audio' : trackId==='SUB' ? 'subtitle' : 'overlay';
    const label=role.name;
    // Reuse reserved media tracks, retaining their lock, visibility and mix settings.
    if (!(overlayTrack && kind==='video')) {
      const i=lanes.findIndex(t=>t.id===trackId);
      const lane=lanes[i] || defaults.find(t=>t.id===trackId) ||
        {id:trackId,kind,name:label,height:kind==='video'?46:34,visible:true,locked:false};
      const named={...lane,storyLabel:label,storyBase:trackId,storyTitle:role.text};
      if (i<0) lanes.push(named);
      else lanes[i]=named;
    }
    if(kind==='overlay' && typeof card.motionAssetKey==='string' && Number.isFinite(card.motionDuration) && card.motionDuration>0){
      const length=timed?Math.min(duration,card.motionDuration):card.motionDuration;
      Object.assign(base,{sin:0,sout:length,pout:pin+length});
      addParallel({...base,trackId,kind,title:card.motionName||base.title,assetKey:card.motionAssetKey,motion:true});
    } else if (kind==='overlay' || kind==='subtitle') {
      addParallel({...base,trackId,kind,text:card.body || card.title});
    } else {
      let clip;
      if (kind==='audio') {
        const muteOriginal=trackId==='MUTE';
        clip=addParallel({...base,trackId,kind,muteOriginal,assetKey:muteOriginal ? null : card.assetKey,
          planned:!muteOriginal && !card.assetKey});
      } else {
        clip=append({...base,trackId:overlayTrack || trackId,kind,storySequence:!overlayTrack,planned:!card.assetKey});
        if (!overlayTrack && card.assetKey) append({...base,kind:'audio',trackId:'A1'});
      }
      cardSubtitles(card,source,clip).forEach(addParallel);
    }
    if (includeNotes && card.notes?.trim()) {
      addParallel({...base,trackId:ensure(producerTrack()),kind:'note',assetKey:null,
        text:card.notes,title:card.notes.slice(0,60),sin:0,sout:duration});
    }
    return base.pout;
  }
  for (const row of rows) {
    const cards=row.cards.filter(c=>!chosen || chosen.has(c.id));
    const rowStart=cursor;
    for (const c of cards.filter(isPicture)) cursor=place(c,cursor,0.5);
    const duration=cursor-rowStart || 3;
    const hasPicture=cursor>rowStart;
    for (const c of cards.filter(c=>!isPicture(c))) {
      const offset=!chosen&&Number.isFinite(c.beatOffset)?Math.max(0,Math.min(duration,c.beatOffset)):0;
      const end=place(c,rowStart+offset,duration);
      // A cue marks the following scene without adding a gap before it.
      if (!hasPicture && (row.band!=='music' || chosen)) cursor=Math.max(cursor,end);
    }
  }
  return {clips,tracks:lanes,duration:cursor-at};
}

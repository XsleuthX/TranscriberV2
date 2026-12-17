import { storyDestination, dialogueSlices } from './story-cards.js';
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
  let cursor=at;
  const ensure=track=>{
    if (!lanes.some(t=>t.id===track.id)) lanes.push(track);
    return track.id;
  };
  function append(item) {
    clips.push({...item,id:stamp+'_'+clips.length});
    return clips.at(-1);
  }
  function addText(item) {
    // Simultaneous dialogue, explicit subtitles and annotations must never
    // overwrite one another. Reuse a free lane for the next occurrence.
    let index=0;
    const base=item.trackId;
    while (clips.some(c=>c.trackId===item.trackId && c.pin<item.pout-1e-5 && item.pin<c.pout-1e-5)) {
      index++;
      item.trackId=ensure(item.kind==='note' ? producerTrack(index) :
        {id:base+'_'+(index+1),name:(item.kind==='subtitle'?'Subtitles ':'Overlay ')+(index+1),
          kind:item.kind,height:32,visible:true,locked:false});
    }
    append(item);
  }
  function place(card,pin,defaultDuration) {
    const source=sourceFor(card);
    const {start,end}=storyRange(card,source.cues,c=>source.cueTime(c,source.words));
    const timed=end>start && (card.col!=='audio' || manualStoryRange(card) || card.cueRefs?.length);
    const duration=timed ? end-start : defaultDuration;
    const base={storyCardId:card.id,title:card.title || card.label,assetKey:card.assetKey,
      sin:start,sout:timed ? end : start+duration,pin,pout:pin+duration,groupId:stamp+'_g'+clips.length};
    const trackId=storyDestination(card);
    if (card.kind==='caption') {
      addText({...base,trackId,kind:trackId==='SUB'?'subtitle':'overlay',text:card.body || card.title});
    } else {
      let clip;
      if (card.col==='audio') {
        if (trackId==='DIALOGUE') ensure({id:trackId,kind:'audio',name:'Dialogue',height:38});
        clip=append({...base,trackId,kind:'audio',planned:!card.assetKey});
      } else {
        clip=append({...base,trackId:overlayTrack || trackId,kind:'video',storySequence:!overlayTrack,planned:!card.assetKey});
        if (!overlayTrack && card.assetKey) append({...base,kind:'audio',trackId:'A1'});
      }
      cardSubtitles(card,source,clip).forEach(addText);
    }
    if (includeNotes && card.notes?.trim()) {
      addText({...base,trackId:ensure(producerTrack()),kind:'note',assetKey:null,
        text:card.notes,title:card.notes.slice(0,60),sin:0,sout:duration});
    }
    return base.pout;
  }
  for (const row of rows) {
    const cards=row.cards.filter(c=>!chosen || chosen.has(c.id));
    const rowStart=cursor;
    const parallel=c=>c.col==='audio' || c.kind==='caption';
    for (const c of cards.filter(c=>!parallel(c))) cursor=place(c,cursor,0.5);
    const duration=cursor-rowStart || 3;
    const hasPicture=cursor>rowStart;
    for (const c of cards.filter(parallel)) {
      const end=place(c,rowStart,duration);
      if (!hasPicture) cursor=Math.max(cursor,end);
    }
  }
  return {clips,tracks:lanes,duration:cursor-at};
}

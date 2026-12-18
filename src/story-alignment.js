import {resolveStoryCard} from './story-tracks.js';
import {isSourceCard} from './story-cards.js';
import {storyRange} from './story-range.js';
import {retimeCue} from './alignment-selection.js';

const base=id=>String(id).replace(/_B$/,'');
const overlaps=(a,b)=>a.start<b.end-.00001 && a.end>b.start+.00001;

// The Story editor shows Sub A when a source's Sub B is empty.
// Resolve that choice per source, even when another file is in the player.
export function planCard(card,asset,track,text,time){
  if(!asset || !card.assetKey || !(isSourceCard(card)||card.kind==='vo'))return null;
  card=resolveStoryCard(card,asset,track,text,time);
  if(card.missingDialogue)return null;
  const words=asset.words||[];
  const field=track==='B' && asset.cuesB?.some(c=>text(c,words).trim())?'cuesB':'cues';
  const cues=asset[field]||[];
  const refs=new Set((card.cueRefs||[]).map(base));
  const linked=cues.filter(c=>refs.has(base(c.id)));
  const {start,end}=storyRange(card,cues,c=>time(c,words));
  if(!(end>start && start>=0 && Number.isFinite(end)))return null;
  const live=isSourceCard(card) && linked.length>0;
  const lines=live ? linked.map(c=>text(c,words)) : (card.body||'').split(/\r?\n/).filter(l=>l.trim());
  if(!lines.length || lines.some(l=>!l.trim()))return null;
  if(refs.size!==linked.length)throw new Error('Missing linked subtitles');
  // Do not retime half a shared subtitle or replace an unrelated cue with a draft.
  const selected=linked.map(c=>c.id);
  const occupied=cues.filter(c=>overlaps(time(c,words),{start,end}));
  if(occupied.some(c=>!selected.includes(c.id)) || linked.some(c=>{
    const t=time(c,words);
    return t.start<start-.001 || t.end>end+.001;
  }))throw new Error('Range crosses other subtitles');
  if(!live && linked.length && (linked.length!==lines.length || linked.some((c,i)=>text(c,words).trim()!==lines[i].trim())))
    throw new Error('Dialogue differs from linked subtitles');
  const signature=JSON.stringify([card.assetKey,field,card.kind,card.rangeMode,start,end,lines,linked.map(c=>[c.id,time(c,words)])]);
  return {id:card.id,key:card.assetKey,field,lines,start,end,selected,signature};
}

export function storyQueue(rows,media,track,text,time,only){
  const jobs=[],skips=[];
  for(const [index,row] of rows.entries())for(const card of row.cards){
    if(only && card.id!==only)continue;
    try{
      const item=planCard(card,media[card.assetKey],track,text,time);
      if(!item)continue;
      if(jobs.some(other=>other.key===item.key && other.field===item.field &&
          (overlaps(item,other)||item.selected.some(id=>other.selected.includes(id)))))throw new Error('Overlapping dialogue');
      jobs.push({...item,row:index+1});
    }catch(error){skips.push('Row '+(index+1)+' · '+error.message);}
  }
  return {jobs,skips};
}

// Apply only unchanged cards. This runs once after the last request so an
// interrupted batch never makes a partial edit and the whole edit is undoable.
export function applyStoryResults(doc,track,completed,text,time,blocked=new Set()){
  const media={...doc.media}, links=new Map(), skipped=[];
  let applied=0;
  const cards=new Map(doc.rows.flatMap(r=>r.cards.map(c=>[c.id,c])));
  for(const {item,result} of completed){
    const asset=media[item.key], card=cards.get(item.id);
    let current;
    try{if(card && !blocked.has(item.id))current=planCard(card,asset,track,text,time);}catch{}
    const updates=result.cues;
    if(current?.signature!==item.signature || updates.length!==item.lines.length ||
      updates.some(c=>c.startOverride<item.start-.001 || c.endOverride>item.end+.001)){
      skipped.push('Row '+item.row+' · changed or outside range');continue;
    }
    let cues=asset[item.field]||[];
    if(item.selected.length){
      const changes=new Map(item.selected.map((id,i)=>[id,updates[i]]));
      cues=cues.map(c=>changes.has(c.id)?retimeCue(c,changes.get(c.id)):c);
    }else{
      const ids=updates.map(()=>'dialogue_'+crypto.randomUUID());
      const added=updates.map((cue,i)=>({...cue,ws:null,we:null,id:ids[i]+(item.field==='cuesB'?'_B':'')}));
      cues=[...cues,...added].sort((a,b)=>time(a,asset.words).start-time(b,asset.words).start);
      links.set(item.id,ids);
    }
    media[item.key]={...asset,[item.field]:cues};
    applied++;
  }
  const rows=!links.size?doc.rows:doc.rows.map(r=>({...r,cards:r.cards.map(c=>{
    const ids=links.get(c.id);
    return ids?{...c,cueTrack:track,cueRefs:ids,sourceCueRefs:ids,bodyManual:!isSourceCard(c),captions:true}:c;
  })}));
  return {media,rows,applied,skipped};
}

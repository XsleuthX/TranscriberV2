import {canLinkDialogue} from './story-cards.js';
import {manualStoryRange} from './story-range.js';

const base = id=>String(id).replace(/_B$/,'');
export const storyTrack = (asset,track,text) =>
  track==='B' && asset?.cuesB?.some(c=>text(c,asset.words||[]).trim()) ? 'B' : 'A';

const list = (asset,track) => (track==='B'?asset.cuesB:asset.cues) || [];

// Store links in the track where they were made. Render a view of the other
// track from that source's actual time window, never the ordinal in the SRT.
export function resolveStoryCard(card,asset,track,text,time) {
  if (!asset || !card.cueRefs?.length || !canLinkDialogue(card)) return card;
  const target=storyTrack(asset,track,text);
  const refs=new Set(card.cueRefs.map(base));
  const selected=tk=>list(asset,tk).filter(c=>refs.has(base(c.id)));
  let origin=card.cueTrack || 'A';
  let linked=selected(origin);
  if (!card.cueTrack && !linked.length) {
    linked=selected('B');
    if(linked.length)origin='B';
  }
  if (origin===target && linked.length===refs.size) return card;
  const words=asset.words || [];
  const spans=linked.map(c=>time(c,words));
  const fixed=manualStoryRange(card) || !spans.length;
  const start=fixed ? card.sin : Math.min(...spans.map(t=>t.start));
  const end=fixed ? card.sout : Math.max(...spans.map(t=>t.end));
  if (!(end>start)) return card;
  if (!list(asset,target).length && origin===target) return card;
  const ids=[];
  for (const c of list(asset,target)) {
    const t=time(c,words);
    const shared=Math.min(end,t.end)-Math.max(start,t.start);
    // Ignore tiny spillovers at neighbouring cuts. A single translated line
    // can cover several originals, and several lines can cover one original.
    if (shared>0 && shared+1e-5>=.5*Math.min(end-start,t.end-t.start) && text(c,words).trim()) ids.push(base(c.id));
  }
  if (!ids.length) return {...card,cueRefs:[],sourceCueRefs:[],cueTrack:target,sin:start,sout:end,
    ...(card.kind==='vo' ? {} : {body:'',missingDialogue:true})};
  return {...card,cueRefs:ids,sourceCueRefs:ids,cueTrack:target};
}

export function storyView(rows,media,track,text,time) {
  return rows.map(row=>({...row,cards:row.cards.map(c=>resolveStoryCard(c,media[c.assetKey],track,text,time))}));
}

// Editing a label, moving a row or opening the cue editor must not replace
// native links with projected ones. Only a change to the links reanchors them.
export function changeStory(rows,view,change) {
  const saved=new Map(rows.flatMap(r=>r.cards.map(c=>[c.id,c])));
  const shown=new Map(view.flatMap(r=>r.cards.map(c=>[c.id,c])));
  return change(view).map(row=>({...row,cards:row.cards.map(c=>{
    const old=saved.get(c.id), before=shown.get(c.id);
    if (c===before) return old;
    const {missingDialogue,...next}=c;
    if (!old || before===old || c.assetKey!==before.assetKey || c.cueRefs!==before.cueRefs) return next;
    const out={...old};
    for (const field of Object.keys(next)) if (next[field]!==before[field]) out[field]=next[field];
    return out;
  })}));
}

// Share an ID only for an actual time match. Reusing the row index can also
// trick the translation tool into thinking an unrelated cue was translated.
export function importedLinks(cues,asset,track,time) {
  const stamp=t=>Math.round(t.start*1000)+'/'+Math.round(t.end*1000);
  const ids=new Map();
  for (const c of [...list(asset,track==='A'?'B':'A'),...list(asset,track)])
    ids.set(stamp(time(c,asset.words||[])),base(c.id));
  const used=new Set();
  return cues.map(c=>{
    let id=ids.get(stamp({start:c.startOverride,end:c.endOverride}));
    if (!id || used.has(id)) id='import_'+crypto.randomUUID();
    used.add(id);
    return {...c,id:id+(track==='B'?'_B':'')};
  });
}

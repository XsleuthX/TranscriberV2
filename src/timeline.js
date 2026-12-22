// Timeline positions are seconds; media plays at its original speed.
export function defaultTracks() {
  return [
    { id: "V2", kind: "video", name: "V2", height: 46, collapsed: false, locked: false, visible: true },
    { id: "V1", kind: "video", name: "V1", height: 46, collapsed: false, locked: false, visible: true },
    { id: "A1", kind: "audio", name: "A1 Sync", height: 38, muted: false, solo: false, locked: false },
    { id: "A2", kind: "audio", name: "A2 SFX", height: 32, muted: false, solo: false, locked: false },
    { id: "A3", kind: "audio", name: "A3 VO", height: 32, muted: false, solo: false, locked: false },
    { id: "A4", kind: "audio", name: "A4 Music", height: 32, muted: false, solo: false, locked: false },
    { id: "SUB", kind: "subtitle", name: "Subtitle", language: "EN", height: 26, locked: false, visible: true },
    { id: "OVL", kind: "overlay", name: "Overlay", height: 26, locked: false, visible: true },
  ];
}

// Keep user-created tracks distinct from the reserved Story destinations.
export function newMediaTrack(tracks, kind) {
  const missing = defaultTracks().find(t=>t.kind===kind && !tracks.some(existing=>existing.id===t.id));
  if (missing) return {...missing,custom:true};
  const prefix = kind === 'video' ? 'V' : 'A';
  let number = kind === 'video' ? 3 : 5;
  while (tracks.some(t => t.id === prefix + number)) number++;
  const id = prefix + number;
  return { id, name:id, kind, height:kind === 'video' ? 46 : 32, visible:true, custom:true };
}

export const FRAME = 1 / 25;
export const activeAt = (clip, time) => time >= clip.pin && time < clip.pout;
export const sourceTime = (clip, time) => (clip.sin || 0) + time - clip.pin;
export { storyDestination } from './story-cards.js';

// All Story shots occupy sequence time. Manually layered footage stays independent.
export const sequenceShot = c => c.trackId === 'V1' || (c.kind === 'video' && c.storySequence === true);
export const independentText = c => c.kind === 'subtitle' || c.kind === 'note';

export function resolveTimeline(doc, rows) {
  const cards = new Map(rows.flatMap(r => r.cards).map(c => [c.id, c]));
  return { ...doc, clips: doc.clips.map(c => ({ ...c,
    assetKey: c.kind === 'note' || c.muteOriginal ? null : c.assetKey || cards.get(c.storyCardId)?.assetKey || null,
  })) };
}
export function expandedSelection(doc, ids) {
  const groups = new Set(doc.clips.filter(c => ids.has(c.id) && !independentText(c) && c.groupId).map(c => c.groupId));
  return new Set(doc.clips.filter(c => ids.has(c.id) || groups.has(c.groupId)).map(c => c.id));
}
export function lockedSelection(doc, ids) {
  return doc.clips.some(c => ids.has(c.id) && doc.tracks.find(t => t.id === c.trackId)?.locked);
}
export function hasCollisions(clips, changed) {
  const ends = new Map(), touched = new Map();
  for (const c of [...clips].sort((a,b) => a.pin - b.pin)) {
    const t = c.trackId;
    if (c.pin < ((changed.has(c.id) ? ends : touched).get(t) ?? 0) - 1e-5) return true;
    ends.set(t, Math.max(ends.get(t) || 0, c.pout));
    if (changed.has(c.id)) touched.set(t, Math.max(touched.get(t) || 0, c.pout));
  }
  return false;
}
export function moveClips(doc, ids, delta, trackId, primaryId) {
  ids = expandedSelection(doc, ids);
  if (lockedSelection(doc, ids)) return doc;
  const moving = doc.clips.filter(c => ids.has(c.id));
  if (!moving.length) return doc;
  delta = Math.max(delta, -Math.min(...moving.map(c => c.pin)));
  const primary = moving.find(c => c.id === primaryId) || moving[0];
  const target = doc.tracks.find(t => t.id === trackId);
  if (target && (target.locked || target.kind !== primary.kind)) return doc;
  const clips = doc.clips.map(c => !ids.has(c.id) ? c : { ...c,
    pin: c.pin + delta, pout: c.pout + delta,
    ...(target && c.trackId === primary.trackId && target.id !== c.trackId
      ? {trackId:target.id, ...(c.kind === 'video' ? {storySequence:false} : {})} : {}),
  });
  return hasCollisions(clips, ids) ? doc : { ...doc, clips };
}
export function trimClips(doc, id, edge, delta, media = {}, magnetic = false) {
  const ids = expandedSelection(doc, new Set([id]));
  if (lockedSelection(doc, ids)) return doc;
  const primary = doc.clips.find(c => c.id === id);
  if (!primary) return doc;
  if (independentText(primary) || primary.kind === 'overlay') {
    // An attached motion graphic has finite source frames, unlike text overlays.
    let start = primary.motion ? Math.max(0,primary.pin-primary.sin) : 0;
    let end = primary.motion ? primary.pin-primary.sin+(media[primary.assetKey]?.duration||primary.sout) : Infinity;
    for (const c of doc.clips) {
      if (c.trackId !== primary.trackId || c.id === id) continue;
      if (c.pout <= primary.pin + 1e-5) start = Math.max(start, c.pout);
      if (c.pin >= primary.pout - 1e-5) end = Math.min(end, c.pin);
    }
    const pin = edge === 'l' ? Math.min(primary.pout - FRAME, Math.max(start, primary.pin + delta)) : primary.pin;
    const pout = edge === 'r' ? Math.max(primary.pin + FRAME, Math.min(end, primary.pout + delta)) : primary.pout;
    const sin = Math.max(0, sourceTime(primary, pin));
    const clips = doc.clips.map(c => c.id === id ? { ...c, pin, pout, sin, sout: sin + (pout - pin) } : c);
    return pin < 0 || hasCollisions(clips, ids) ? doc : { ...doc, clips };
  }
  const main = magnetic && doc.clips.find(c => ids.has(c.id) && sequenceShot(c));
  const isMedia = c => c.kind === 'video' || c.kind === 'audio';
  const siblings = doc.clips.filter(c => ids.has(c.id) &&
    (isMedia(primary) ? isMedia(c) : c.id === id));
  let low = -Infinity, high = Infinity;
  for (const c of siblings) {
    if (edge === 'l') {
      low = Math.max(low, main ? -Infinity : -c.pin, -(c.sin || 0));
      high = Math.min(high, c.pout - c.pin - FRAME);
    } else {
      low = Math.max(low, FRAME - (c.pout - c.pin));
      // Until metadata is available, never extend past the known source out.
      if (media[c.assetKey]?.mediaKind !== 'image')
        high = Math.min(high, (media[c.assetKey]?.duration ?? c.sout) - c.sout);
    }
  }
  delta = Math.max(low, Math.min(high, delta));
  const pin = edge === 'l' ? primary.pin + delta : primary.pin;
  const pout = edge === 'r' ? primary.pout + delta : primary.pout;
  const clips = doc.clips.flatMap(c => {
    if (!ids.has(c.id)) return [c];
    if (siblings.some(s => s.id === c.id)) return [{ ...c,
      ...(edge === 'l' ? { pin: c.pin + delta, sin: (c.sin || 0) + delta }
        : { pout: c.pout + delta, sout: c.sout + delta }),
    }];
    // Linked subtitle cues keep their rhythm and are cropped to the media edit.
    const left = Math.max(c.pin, pin), right = Math.min(c.pout, pout);
    return right <= left ? [] : [{ ...c, pin: left, pout: right,
      sin: sourceTime(c, left), sout: sourceTime(c, right) }];
  });
  if (main) {
    const change = edge === 'l' ? -delta : delta;
    const shifts = new Map(mainClips(doc).filter(c => c.pin >= main.pout - 1e-5).map(c => [c.id, change]));
    if (edge === 'l') shifts.set(main.id, change);
    return shiftMain(doc, clips, shifts, ids);
  }
  return hasCollisions(clips, ids) ? doc : { ...doc, clips };
}
export function razorClips(doc, time, selected = new Set()) {
  const ids = selected.size ? expandedSelection(doc, selected) : new Set(doc.clips.map(c => c.id));
  const textOnly = selected.size && !doc.clips.some(c => ids.has(c.id) && !independentText(c));
  const lockedGroups = new Set(doc.clips.filter(c => !textOnly && c.groupId &&
    doc.tracks.find(t => t.id === c.trackId)?.locked).map(c => c.groupId));
  const cutGroups = new Set(doc.clips.filter(c => ids.has(c.id) && c.groupId &&
    !lockedGroups.has(c.groupId) && time > c.pin + FRAME / 2 && time < c.pout - FRAME / 2).map(c => c.groupId));
  return { ...doc, clips: doc.clips.flatMap(c => {
    if (!ids.has(c.id) || lockedGroups.has(c.groupId) || doc.tracks.find(t => t.id === c.trackId)?.locked) return [c];
    const rightGroup = textOnly ? c.groupId : c.groupId ? `${c.groupId}_cut_${time}` : null;
    if (c.pin >= time) return cutGroups.has(c.groupId) ? [{ ...c, groupId: rightGroup }] : [c];
    if (time <= c.pin + FRAME / 2 || time >= c.pout - FRAME / 2) return [c];
    const mid = sourceTime(c, time);
    const text = c.kind === 'subtitle' ? (c.text || c.title || '').trim() : '';
    const continuous = !/\s/.test(text) && /[一-鿿ぁ-ヿ]/u.test(text);
    const words = continuous ? Array.from(text) : text.split(/\s+/);
    const space = continuous ? '' : ' ';
    const index = Math.max(1, Math.min(words.length - 1, Math.round(words.length * (time - c.pin) / (c.pout - c.pin))));
    const part = text => words.length > 1 ? { text, title: text.slice(0,60) } : {};
    return [{ ...c, ...part(words.slice(0,index).join(space)), id: `${c.id}_L_${time}`, pout: time, sout: mid },
      { ...c, ...part(words.slice(index).join(space)), id: `${c.id}_R_${time}`, pin: time, sin: mid, groupId: rightGroup }];
  }) };
}
export function deleteClips(doc, selection, ripple = false) {
  const ids = expandedSelection(doc, selection);
  if (lockedSelection(doc, ids)) return doc;
  const gone = doc.clips.filter(c => ids.has(c.id));
  if (!gone.length) return doc;
  let clips = doc.clips.filter(c => !ids.has(c.id));
  const deletedMain = gone.filter(sequenceShot);
  if (ripple === 'main' && deletedMain.length) {
    const shifts = new Map(mainClips({ clips }).map(c => [c.id,
      -deletedMain.reduce((total, x) => total + (x.pout <= c.pin + 1e-5 ? x.pout - x.pin : 0), 0)]));
    return shiftMain(doc, clips, shifts);
  }
  if (ripple === true && gone.some(c => !independentText(c))) {
    // Only close empty sequence intervals. Never cut through surviving footage,
    // shift locked material, double-count overlapping A/V, or desync linked tracks.
    const ranges = gone.map(c => [c.pin, c.pout]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
      const prev = merged.at(-1);
      if (prev && r[0] <= prev[1]) prev[1] = Math.max(prev[1], r[1]);
      else merged.push([...r]);
    }
    const gaps = merged.filter(([a, b]) => !clips.some(c => c.pin < b && c.pout > a) &&
      !clips.some(c => c.pin >= b && doc.tracks.find(t => t.id === c.trackId)?.locked));
    clips = clips.map(c => {
      const shift = gaps.reduce((s, [a, b]) => s + (c.pin >= b ? b - a : 0), 0);
      return { ...c, pin: c.pin - shift, pout: c.pout - shift };
    });
  }
  return { ...doc, clips };
}
export function programClips(doc, time) {
  const solo = doc.tracks.some(t => t.kind === 'audio' && t.solo);
  const on = doc.clips.filter(c => !c.planned && activeAt(c, time));
  const silence=on.some(c=>c.muteOriginal && doc.tracks.some(t=>t.id===c.trackId && !t.muted));
  const videoTracks = doc.tracks.filter(t => t.kind === 'video' && t.visible !== false)
    .sort((a,b)=>Number(!!a.motion)-Number(!!b.motion)||a.name.localeCompare(b.name, undefined, { numeric: true }));
  return {
    video: videoTracks.flatMap(t => on.filter(c => c.trackId === t.id)).concat(
      on.filter(c=>c.kind==='overlay'&&c.motion&&doc.tracks.some(t=>t.id===c.trackId&&t.kind==='overlay'&&t.visible!==false))),
    audio: on.filter(c => c.kind === 'audio' && !c.muteOriginal && !(silence && c.trackId==='A1') && doc.tracks.some(t => t.id === c.trackId && !t.muted && (!solo || t.solo))),
    text: on.filter(c => !c.motion && ['subtitle', 'overlay'].includes(c.kind) &&
      doc.tracks.some(t => t.id === c.trackId && t.visible !== false)),
  };
}

// Only the primary sequence and its explicitly linked items ripple.
// All other layers retain their absolute project times.
const mainClips = doc => doc.clips.filter(sequenceShot).sort((a,b) => a.pin - b.pin);
function shiftMain(doc, clips, shifts, changed = new Set()) {
  const groups = new Map();
  for (const c of clips) if (c.groupId && shifts.has(c.id)) groups.set(c.groupId, shifts.get(c.id));
  let invalid = false;
  const moved = clips.map(c => {
    const delta = shifts.get(c.id) ?? groups.get(c.groupId);
    if (!delta) return c;
    if (c.pin + delta < -1e-5) invalid = true;
    changed.add(c.id);
    return { ...c, pin: Math.max(0, c.pin + delta), pout: c.pout + delta };
  });
  if (invalid || lockedSelection({ ...doc, clips: moved }, changed) || hasCollisions(moved, changed) ||
      moved.some(c => c.pout <= c.pin || (changed.has(c.id) && !doc.tracks.some(t => t.id === c.trackId)))) return doc;
  return { ...doc, clips: moved };
}

// Keep imported edit points exact. A second rounding to FRAME can put the
// proposed start just inside the previous shot and invalidate the entire move.
export function snapEdit(pos,doc,playhead,zoom,on,exclude=new Set(),lane,length=0) {
  const quantized=Math.round(pos*25)/25;
  if(!on)return quantized;
  const tolerance=Math.max(FRAME/2,10/Math.max(.1,zoom));
  let best=quantized,distance=Infinity;
  const offer=at=>{
    const d=Math.abs(pos-at);
    if(at>=0 && d<=tolerance && d<distance){distance=d;best=at;}
  };
  // Prefer butt edits on the destination track, including a dragged right edge.
  for(const c of doc.clips)if(c.trackId===lane&&!exclude.has(c.id)){
    offer(c.pout);
    if(length>0)offer(c.pin-length);
  }
  if(distance!==Infinity)return best;
  offer(0);offer(playhead);
  for(const m of doc.markers||[])offer(m.time);
  for(const c of doc.clips)if(!exclude.has(c.id)){offer(c.pin);offer(c.pout);}
  return best;
}

export function gapAt(doc,trackId,time){
  let left=null,right=null;
  for(const c of doc.clips){
    if(c.trackId!==trackId)continue;
    if(c.pin<=time && c.pout>time)return null;
    if(c.pout<=time&&(!left||c.pout>left.pout))left=c;
    if(c.pin>time&&(!right||c.pin<right.pin))right=c;
  }
  return left&&right&&right.pin-left.pout>1e-5?{start:left.pout,end:right.pin}:null;
}

export function rippleGap(doc,trackId,time){
  const gap=gapAt(doc,trackId,time);
  if(!gap||doc.tracks.find(t=>t.id===trackId)?.locked)return doc;
  const next=doc.clips.filter(c=>c.trackId===trackId&&c.pin>=gap.end);
  const groups=new Set(next.map(c=>c.groupId).filter(Boolean));
  const sequence=doc.clips.some(c=>sequenceShot(c)&&(next.includes(c)||groups.has(c.groupId)));
  // Never remove a slice of another Story shot, or separate a linked group.
  if(sequence&&doc.clips.some(c=>sequenceShot(c)&&c.pin<gap.end-1e-5&&c.pout>gap.start+1e-5))return doc;
  const ids=new Set(next.map(c=>c.id));
  for(const c of doc.clips)if(sequence&&sequenceShot(c)&&c.pin>=gap.end-1e-5)ids.add(c.id);
  const moving=doc.clips.filter(c=>ids.has(c.id));
  const linked=new Set(moving.map(c=>c.groupId).filter(Boolean));
  if(doc.clips.some(c=>linked.has(c.groupId)&&c.trackId===trackId&&!ids.has(c.id)))return doc;
  return shiftMain(doc,doc.clips,new Map(moving.map(c=>[c.id,gap.start-gap.end])));
}

// A magnetic reorder at the current cut is normally a no-op. Allow a shot
// to slide up against its neighbour when the existing space is empty.
export function adjacentCut(doc,clip,delta) {
  let edge=delta<0?0:Infinity;
  for(const other of doc.clips){
    if(other.id===clip.id||!sequenceShot(other))continue;
    if(delta<0 && other.pout<=clip.pin+1e-5)edge=Math.max(edge,other.pout);
    if(delta>0 && other.pin>=clip.pout-1e-5)edge=Math.min(edge,other.pin);
  }
  const shift=edge-(delta<0?clip.pin:clip.pout);
  return Number.isFinite(shift)&&Math.abs(shift)>1e-5&&Math.abs(delta)>=Math.abs(shift)-1e-5
    ? moveClips(doc,new Set([clip.id]),shift,clip.trackId,clip.id) : doc;
}

export function mainCut(doc, time = Infinity) {
  const list = mainClips(doc);
  if(!Number.isFinite(time))return list.at(-1)?.pout??0;
  let edge=0;
  for(const c of list){
    if(time<c.pin)return time-edge<c.pin-time?edge:c.pin;
    if(time<(c.pin+c.pout)/2)return c.pin;
    edge=c.pout;
  }
  return edge;
}

export function insertAtCut(doc, added, at, duration) {
  const later=mainClips(doc).filter(c=>c.pin>=at-1e-5);
  // Inserting into existing space consumes the gap before rippling later shots.
  duration=Math.max(0,duration-Math.max(0,(later[0]?.pin??at)-at));
  const shifts = new Map(later.map(c => [c.id, duration]));
  const ripple = duration > 0 && shifts.size > 0;
  const shifted = ripple ? shiftMain(doc, doc.clips, shifts) : doc;
  if (ripple && shifted === doc) return doc;

  // Allocate captions after the ripple so only true overlaps need another lane.
  const tracks = [...shifted.tracks];
  const clips = [...shifted.clips];
  const defaults = defaultTracks();
  for (const item of added) {
    let track = tracks.find(t => t.id === item.trackId);
    if (!track) {
      track = defaults.find(t => t.id === item.trackId);
      if (!track) return doc;
      tracks.push(track);
    }
    const family=item.storyCardId && ['audio','overlay'].includes(item.kind) && track.storyBase;
    if (track.locked && family) return doc;
    if (independentText(item) || item.kind === 'overlay' || family) {
      const free = lane => !lane.locked && !clips.some(c =>
        c.trackId === lane.id && c.pin < item.pout - 1e-5 && item.pin < c.pout - 1e-5);
      if (!free(track)) {
        const matches=t=>t.kind===item.kind && (!family || t.storyBase===family);
        const primary = tracks.find(t => matches(t) && !t.id.includes('_')) || track;
        track = tracks.find(t => matches(t) && free(t));
        if (!track) {
          let index = 2;
          while (tracks.some(t => t.id === primary.id+'_'+index)) index++;
          track = { ...primary, id:primary.id+'_'+index, name:primary.name+' '+index,
            storyLabel:primary.storyLabel && primary.storyLabel+' '+index,
            locked:false, visible:true, collapsed:false };
          tracks.push(track);
        }
      }
    }
    if (track.locked || track.kind !== item.kind) return doc;
    clips.push(track.id === item.trackId ? item : { ...item, trackId:track.id });
  }
  if (hasCollisions(clips, new Set(added.map(c => c.id)))) return doc;
  return { ...shifted, tracks, clips };
}

export function reorderMain(doc, id, at) {
  const list = mainClips(doc), clip = list.find(c => c.id === id);
  if (!clip || (at >= clip.pin && at <= clip.pout)) return doc;
  const length = clip.pout - clip.pin;
  const shifts = new Map([[id, at - clip.pin - (at > clip.pin ? length : 0)]]);
  for (const c of list) {
    if (c.pin >= at && c.pin < clip.pin) shifts.set(c.id, length);
    if (c.pin > clip.pin && c.pin < at) shifts.set(c.id, -length);
  }
  return shiftMain(doc, doc.clips, shifts);
}

export function mergeSubtitle(doc, id) {
  const a = doc.clips.find(c => c.id === id && c.kind === 'subtitle');
  if (!a || lockedSelection(doc, new Set([id]))) return doc;
  const b = doc.clips.filter(c => c.trackId === a.trackId && c.pin >= a.pout - 1e-5)
    .sort((x,y) => x.pin - y.pin)[0];
  if (!b || b.groupId !== a.groupId) return doc;
  const first = a.text || a.title || '', last = b.text || b.title || '';
  const text = first + (/[一-鿿ぁ-ヿ]$/u.test(first) && /^[一-鿿ぁ-ヿ]/u.test(last) ? '' : ' ') + last;
  return { ...doc, clips: doc.clips.filter(c => c !== b).map(c => c === a ?
    { ...a, text, title: text.slice(0,60), pout: b.pout, sout: a.sin + (b.pout - a.pin) } : c) };
}

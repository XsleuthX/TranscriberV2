import {createStoryCard,shotLabels} from './story-cards.js';
import {readAssemblyJSON} from './ai-assembly.js';

export const dragType='application/x-transcriber-library';
export const entryKey=(key,id)=>JSON.stringify([key,id]);
export const shotOf=c=>shotLabels.includes(c.shot)?c.shot:'Main Shot';
export const tagsOf=c=>[...new Set(String(c.tags||'').split(/[,，]/).map(t=>t.trim()).filter(Boolean))];
export const searchable=s=>String(s).normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
export const validRange=(c,end)=>Number.isFinite(c.in)&&Number.isFinite(c.out)&&c.in>=0&&c.out-c.in>=.03999&&c.out<=end+.00001;
export const storyTargets=rows=>rows.filter(row=>!row.isSection&&!row.band);

// Index timed cues once per source. Overlapping cues can have different end times.
export function sourceIndex(asset,preferred,text,time) {
  const words=asset.words||[];
  const read=tk=>(tk==='B'?asset.cuesB:asset.cues)?.flatMap(c=>{
    const {start,end}=time(c,words), value=text(c,words).trim();
    if(!value || !(end>start) || !Number.isFinite(end))return [];
    const speaker=String(words[c.ws]?.sp||c.speaker||'').replace(/^S(\d+)$/,'Speaker $1');
    return [{id:c.id,start,end,text:value,speaker}];
  }).sort((a,b)=>a.start-b.start)||[];
  let track=preferred, lines=read(track);
  if(!lines.length){track=track==='A'?'B':'A';lines=read(track);}
  let maxEnd=0;
  for(const line of lines)line.maxEnd=maxEnd=Math.max(maxEnd,line.end);
  const duration=asset.duration||Math.max(maxEnd,words.at(-1)?.e||0,(asset.clips||[]).reduce((n,c)=>Math.max(n,c.out),0));
  return {lines,track,duration};
}

export function excerpt(index,clip) {
  const {lines,track}=index;
  let lo=0,hi=lines.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(lines[mid].maxEnd<=clip.in)lo=mid+1;else hi=mid;
  }
  const linked=[];
  for(let i=lo;i<lines.length&&lines[i].start<clip.out;i++)if(lines[i].end>clip.in)linked.push(lines[i]);
  return {cueTrack:track,cueRefs:linked.map(c=>String(c.id).replace(/_B$/,'')),
    speakers:[...new Set(linked.map(c=>c.speaker).filter(Boolean))],text:linked.map(c=>c.text).join('\n')};
}

export function makeLibraryCard({key,clip,index},col='video') {
  const {cueRefs,cueTrack}=excerpt(index,clip);
  return createStoryCard({kind:'clip',col,assetKey:key,title:clip.label,label:shotOf(clip),notes:clip.notes||'',
    sin:clip.in,sout:clip.out,cueRefs,cueTrack,libraryClipId:clip.id});
}

export function insertCards(rows,cards,destination) {
  if(destination==='new')return [...rows,...cards.map(card=>({id:crypto.randomUUID(),label:'',cards:[card]}))];
  if(!storyTargets(rows).some(r=>r.id===destination))return rows;
  return rows.map(row=>row.id===destination?{...row,cards:[...row.cards,...cards]}:row);
}

// Each frame is a suggested range for review, never a claim about exact shot boundaries.
export function windows(start,end,seconds,page) {
  const result=[];
  for(let i=page*24;i<(page+1)*24;i++){
    const from=start+i*seconds,to=Math.min(end,from+seconds);
    if(to-from<.04)break;
    result.push({id:'frame'+i,in:from,out:to,label:'Shot '+(i+1),shot:'B-Roll'});
  }
  return result;
}
export function visualMatches(raw,frames) {
  const {matches}=readAssemblyJSON(raw);
  if(!Array.isArray(matches))throw Error('Could not read the visual matches. Try again.');
  const results=new Map();
  for(const match of matches){
    const frame=frames.find(f=>f.id===match?.id);
    if(!frame||results.has(frame.id)||typeof match.title!=='string'||!match.title.trim())continue;
    results.set(frame.id,{...frame,label:match.title.trim().slice(0,100),tags:tagsOf(match).slice(0,6).join(', ').slice(0,180)});
  }
  return [...results.values()].sort((a,b)=>a.in-b.in);
}

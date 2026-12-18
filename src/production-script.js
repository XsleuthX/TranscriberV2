import {createStoryCard,storyFamilies} from './story-cards.js';

const roles=storyFamilies.flatMap(f=>f.options);
export const featureStoryGuide='Feature story preset: Open on a revealing incident, introduce the subject through a familiar result, show the work and let a later callback reveal character. Find a personal complication and a practical question the audience shares. Close on an image and a reflection. Adapt this arc to the evidence. Brief voiceover should bridge gaps only. Keep intentional repeated material. Write missing shots and interview questions in notes, never fabricated quotations.';
export const productionGuidance=[
  'A numbered row is one editorial idea. Keep ordered selects and simultaneous elements together. Retain intentional callbacks and nonchronological source order.',
  'Treat interview multicam as Interview, cutaways as B-Roll, and Insert Graphics as GFX. Name Super and End Credits retain exact line breaks. Either column can contain any card family.',
  'Keep Show & Tell, montage, camera sync, speed changes, producer instructions and reference descriptions in notes. Audio From identifies a separate source for Dialogue or Natural Sound. Never turn stage directions, filenames, labels or graphics into dialogue.',
  'Follow the actual genre and editorial progression. For a feature, look for an opening incident, introduction, demonstration, return to the hook, obstacle, relevance and closing reflection. Do not force a fixed sequence or invent evidence. Preserve the speaker’s language.'
].join('\n');

export function cleanLine(value) {
  const line=value.trim();
  // Omit access details rather than showing or sending them with the script.
  if (/^(?:pw|passwd|password|passcode|access code|密码|密碼|口令)\s*[:：=]/i.test(line))return '';
  return line;
}

export function mergeSheets(pages){
  const blocks=[],plain=[],skipped=[];
  for(const sheet of pages){
    if(!sheet.rows.length){
      if(sheet.text.trim())plain.push(sheet.text);
      else skipped.push(sheet.page);
      continue;
    }
    for(const item of sheet.rows){
      const r={...item,video:[...item.video],audio:[...item.audio],refs:[...item.refs],pictures:[...item.pictures]};
      const lines=[...r.video,...r.audio];
      if(!lines.length&&!r.pictures.length&&!r.refs.length)continue;
      if(!r.number && lines.some(v=>/^(sync\b|同步)/i.test(v)))r.band='sync';
      if(!r.number && lines.some(v=>/^(end credits|片尾|鸣谢字卡)/i.test(v)))r.band='credits';
      if(!r.number && lines.some(v=>/^music (in|out)\b|^音乐(开始|结束)/i.test(v)))r.band='music';
      if(r.number)r.band='';
      const prev=blocks.at(-1);
      const continues=prev&&!r.number&&(
        (!r.band&&(!prev.band||prev.band==='credits'))||
        (prev.band==='sync'&&r.band==='sync'&&!lines.some(v=>/^sync\b|^同步/i.test(v))));
      if(continues){
        for(const k of ['video','audio','refs','pictures'])prev[k].push(...r[k]);
        prev.lastPage=r.page;
      }else blocks.push(r);
    }
  }
  const readable=blocks.some(b=>b.number && (b.video.length||b.audio.length));
  const hasText=blocks.some(b=>b.video.length||b.audio.length);
  if(!hasText&&!plain.length)throw Error('No selectable script text found. Run OCR on scanned pages and save a searchable PDF.');
  const table=blocks.map(r=>[r.number||r.band,r.video.join(' / '),r.audio.join(' / '),r.refs.join(' / ')].join(' | '));
  const source=pages.map(p=>p.rows.length?blocks.map((b,i)=>b.page===p.page?table[i]:'').filter(Boolean).join('\n'):p.text).filter(Boolean).join('\n');
  return {blocks:readable?blocks:[],source:source.replace(/(?:https?:\/\/|www\.|links\.)\S+/gi,'[link omitted]'),pages:pages.length,skipped,other:pages.filter(p=>p.text).map(p=>p.page)};
}

const tags=[
  [/^(?:interview multicam|多机位画面)/i,'Interview'],
  [/^(?:cutaway shots?|插播画面)/i,'B-Roll'],
  [/^(?:montage visuals?|快速剪辑画面)/i,'B-Roll'],
  [/^(?:insert graphics|插入图形)/i,'GFX'],
  [/^(?:audio from|音频来源)/i,'Dialogue'],
  ...roles.map(o=>[o.text,o.label]),
  ...roles.map(o=>[o.name,o.label]),
  ...roles.map(o=>[o.text.split(' ').at(-1),o.label])
];
function tag(line){
  for(const [pattern,label] of tags){
    const match=typeof pattern==='string'?
      (line.toLowerCase()===pattern.toLowerCase()||line.toLowerCase().startsWith(pattern.toLowerCase()+' ')):
      pattern.test(line);
    if(match)return label;
  }
}
const fileName=/^(?:.+\.(?:mp4|mov|m4v|avi|mxf|mkv|wav|mp3|m4a|webm|png|jpe?g|aif{1,2}|psd)|(?:DJI_|[0-9]{8}_BEN)\S+)$/i;
const code=/\b\d{1,2}:\d\d:\d\d[:.,]\d{1,3}\b/g;
export function sourceTiming(line,fps=0) {
  const raw=line.match(code)||[];
  const issue=message=>({sourceTC:line,review:message});
  if(raw.length!==2)return issue('Incomplete source range');
  const parse=t=>{
    const [h,m,s,f]=t.split(/[:.,]/).map(Number);
    if(m>59||s>59)return NaN;
    return h*3600+m*60+s+(t.includes('.')||t.includes(',')?Number('0.'+t.split(/[.,]/)[1]):f/(fps||1000));
  };
  const [sin,sout]=raw.map(parse);
  if(!(sout>sin))return issue('Check source In / Out');
  const frame=raw.filter(t=>t.split(':').length===4);
  if(sout-sin>180)return issue('Check unusually long select');
  if(frame.length&&!fps)return {sourceTC:line};
  if(frame.some(t=>+t.split(':')[3]>=fps))return issue('Check source frame rate');
  return {sourceTC:line,sin,sout,rangeMode:'manual',sourceFps:fps};
}

function card(label,col,input){
  const role=roles.find(o=>o.label===label);
  return createStoryCard({label,col,kind:role.kind,title:role.text,...input});
}
function columnCards(lines,col,fps,context) {
  const list=[];
  let label=col==='video'?'Main Shot':'Voice-over',source='',active=null,heading='';
  function flush(){
    if(!active)return;
    const {body,notes,...fields}=active;
    if(!body.length&&!notes.length&&!fields.sourceTC&&!source){active=null;return;}
    const title=source||heading||roles.find(o=>o.label===label).text;
    if(/^(?:montage|快速剪辑画面)/i.test(heading))notes.unshift(heading);
    list.push(card(label,col,{title,sourceFile:source,sourceLabel:heading,body:body.join('\n'),notes:notes.join('\n'),...fields}));
    active=null;
  }
  const ensure=()=>active??={body:[],notes:[]};
  for(const line of lines){
    const times=line.match(code);
    if(times){
      if(active?.sourceTC||active?.body.length)flush();
      Object.assign(ensure(),sourceTiming(line,fps));
      continue;
    }
    const key=tag(line);
    if(key){
      flush();label=key;heading=line;source='';
      if(key==='B-Roll'&&/^(?:montage|快速剪辑画面)/i.test(line)&&!list.length)label='Main Shot';
      const voiceFile=line.match(/\s(\S+\.(?:wav|aif|mp3|m4a))$/i);
      if(voiceFile){source=voiceFile[1];heading=line.slice(0,-source.length).trim();ensure();}
      continue;
    }
    if(/^\[.*\]$/.test(line)){
      if(!active && /^\[(?:interview|show\s*&\s*tell|brolls?|open and enter)/i.test(line))context.push(line);
      else ensure().notes.push(line);
      continue;
    }
    if(fileName.test(line)){
      if(source||active?.sourceTC||active?.body.length)flush();
      source=line;ensure();
      if(/\.(mp4|mov)\.\1$/i.test(line))active.review='Check repeated file extension';
      continue;
    }
    if(line.startsWith('[Check deletion]')){
      ensure().notes.push(line);active.review='Confirm struck text';continue;
    }
    if(['B-Roll','Natural Sound','SFX','Music','Music Out','Mute Video'].includes(label) ||
       (!heading&&!source&&!active?.sourceTC) || (label==='GFX'&&/logo|posts?|\.psd/i.test(line)))ensure().notes.push(line);
    else ensure().body.push(line);
  }
  flush();return list;
}

export function buildProductionRows(blocks,fps=0){
  const seen=new Map();
  const rows=blocks.map(b=>{
    const context=[...b.refs],lines=[...b.video,...b.audio];
    const row={id:crypto.randomUUID(),label:b.number||b.band||'Script',cards:[],sourceNumber:b.number,
      sourcePage:b.page,sourceLastPage:b.lastPage||b.page,references:b.pictures,band:b.band};
    if(b.band==='sync'||b.band==='cue'){
      const sectionLabel=lines.join('  ·  ');
      return {...row,isSection:true,sectionLabel,label:sectionLabel};
    }
    if(b.band==='music'){
      const music=lines.findIndex(v=>tag(v)==='Music'||tag(v)==='Music Out');
      const rest=lines.slice(music+1);
      const title=rest.shift()||'Music cue';
      const notes=rest.join('');
      row.cards.push(card(tag(lines[music])||'Music','audio',{title,notes}));
    }else if(b.band==='credits'){
      row.cards.push(card('End Credits','video',{body:lines.slice(1).join('\n')}));
    }else{
      row.cards.push(...columnCards(b.video,'video',fps,context),...columnCards(b.audio,'audio',fps,context));
    }
    for(const c of row.cards){
      if(!c.sourceFile||!c.sourceTC||!c.body)continue;
      const key=c.sourceFile.toLowerCase()+' '+c.sourceTC;
      const group=seen.get(key)||[];
      group.push(c);
      seen.set(key,group);
    }
    row.referenceNote=context.join('\n');
    return row;
  });
  for(const group of seen.values()){
    if(group.some(c=>c.body!==group[0].body))for(const c of group){
      c.review=[c.review,'Same source range, different dialogue'].filter(Boolean).join(' · ');
    }
  }
  return rows;
}

export function safeReferences(values){
  return Array.isArray(values)?values.filter(s=>typeof s==='string'&&s.length<2000000&&s.startsWith('data:image/jpeg;base64,')&&!/[^a-zA-Z0-9+/=]/.test(s.slice(23))):[];
}

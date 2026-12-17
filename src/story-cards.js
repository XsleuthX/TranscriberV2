// Manual entry, transcript selections and reference analysis share this vocabulary.
export const shotLabels = ['Main Shot', 'B-Roll', 'Cutaway', 'Interview', 'Archive', 'Studio'];
export const captionLabels = ['Lower Third', 'Title Card', 'Subtitle', 'Credit'];
export const audioRoles = [
  {kind:'vo', label:'Voice-over', title:'VO 旁白', track:'A3'},
  {kind:'music', label:'Music', title:'Music 音乐', track:'A4'},
  {kind:'sfx', label:'SFX', title:'SFX 音效', track:'A2'},
];
export const cardNames = {cue:'Cues', clip:'Clip', generic:'Blank card', caption:'Caption', vo:'VO', music:'Music', sfx:'SFX'};
export const isSourceCard = card => card.kind === 'cue' || card.kind === 'clip';
export const canLinkDialogue = card => isSourceCard(card) || card.kind === 'generic' || card.kind === 'vo';
export const storyLabels = card => card.kind === 'caption' ? captionLabels :
  card.col !== 'audio' ? shotLabels : isSourceCard(card) ? ['Original audio'] : audioRoles.map(role=>role.label);

export function createStoryCard(input, activeAsset = null) {
  const kind = input.kind || 'generic';
  const role = audioRoles.find(r => r.kind === kind);
  const col = role || (isSourceCard(input) && input.col === 'audio') ? 'audio' : 'video';
  const allowed = storyLabels({kind,col});
  const label = role?.label || (allowed.includes(input.label) ? input.label : allowed[0]);
  const refs = ids => [...new Set((ids || []).map(id=>String(id).replace(/_B$/,'')))];
  const cueRefs = canLinkDialogue({kind}) ? refs(input.cueRefs) : [];
  const card = {
    id:'card_'+crypto.randomUUID(), title:role?.title || 'Untitled', notes:'', speaker:null,
    assetKey:isSourceCard({kind}) ? activeAsset : null, sin:null, sout:null, body:'',
    ...input, kind, col, label, cueRefs, sourceCueRefs:refs(input.sourceCueRefs || cueRefs),
    bodyManual:!cueRefs.length,
  };
  if (kind==='clip' && card.sout>card.sin) card.rangeMode='manual';
  return card;
}

export function storyDestination(card) {
  if (card.kind==='caption') return card.label==='Subtitle' ? 'SUB' : 'OVL';
  if (card.col==='audio') {
    if (isSourceCard(card)) return 'DIALOGUE';
    return audioRoles.find(r=>r.kind===card.kind)?.track || 'A3';
  }
  return ['B-Roll','Cutaway','Archive'].includes(card.label) ? 'V2' : 'V1';
}

export function labelPatch(card, label) {
  if (!storyLabels(card).includes(label)) return {};
  if (card.col!=='audio' || isSourceCard(card)) return {label};
  const role = audioRoles.find(r=>r.label===label);
  const title = audioRoles.some(r=>r.title===card.title) ? role.title : card.title;
  return {label,title,kind:role.kind,captions:false,cueRefs:[],sourceCueRefs:[]};
}

export function changeColumn(card, col) {
  if (col===card.col) return card;
  if (!isSourceCard(card)) return null;
  if (col==='audio') return {...card,col,shotLabel:card.label,label:'Original audio'};
  return {...card,col,label:card.shotLabel || 'Main Shot'};
}

export function producerNotes({visual='',sound='',edit=''}) {
  return [['Visual',visual],['Audio',sound],['Edit',edit]]
    .filter(([,text])=>text.trim()).map(([heading,text])=>heading+' — '+text.trim()).join('\n');
}

// Clip boundaries restrict the *visible* portion of a source cue. The cue itself
// keeps its original ID and timing, including when it spans several shots.
export function dialogueSlices(card, cues, words, bounds, cueTime, cueText) {
  if (!canLinkDialogue(card) || (card.kind==='vo' && !card.captions)) return [];
  const ids = new Set((card.cueRefs || []).map(id=>id.replace(/_B$/,'')));
  const result = [];
  for (const cue of cues) {
    if (!ids.has(cue.id.replace(/_B$/,''))) continue;
    const range=cueTime(cue,words);
    const start=Math.max(range.start,bounds.start), end=Math.min(range.end,bounds.end);
    const text=cueText(cue,words);
    if (end>start && text.trim()) result.push({id:cue.id,start,end,text});
  }
  return result;
}

// A spanning line is written once in the script. All participating clips keep
// the cue reference so isolating, moving or trimming a shot still works.
export function continuedDialogue(rows) {
  const continued=new Map();
  let previous;
  for (const row of rows) {
    if (row.isSection) previous=null;
    for (const c of row.cards) {
      if (c.col==='audio' || c.kind==='caption') continue;
      if (c.assetKey && previous?.assetKey===c.assetKey && c.rangeMode==='manual' &&
          previous.rangeMode==='manual' && Math.abs(previous.sout-c.sin)<1e-5) {
        const shared=(c.cueRefs || []).filter(id=>previous.cueRefs?.includes(id));
        if (shared.length) continued.set(c.id,new Set(shared));
      }
      previous=c;
    }
  }
  return continued;
}

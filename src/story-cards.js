// Card kind describes its contents and links. Column controls placement only.
// Keep persisted labels stable across projects and the reference analysis schema.
function family(id, kind, options) {
  return {id, options:options.map(([label, text, track, content=kind]) =>
    ({family:id, label, text, name:text.slice(0,text.lastIndexOf(' ')), track, kind:content}))};
}
export const storyFamilies = [
  family('shot','generic',[
    ['Main Shot','Main Shots 主要画面','V1'],
    ['B-Roll','Brolls 插播画面','V2'],
    ['Studio','Studio 棚内拍摄','STUDIO'],
    ['Interview','Interview 采访画面','INTERVIEW'],
    ['Archive','Archive 档案画面','ARCHIVE'],
  ]),
  family('super','caption',[
    ['Name Super','Name Super 名称字卡','SUPER'],
    ['Lower Third','Lower Thirds 小标字卡','LOWER'],
    ['Title Card','Title Caption 主标题','TITLE'],
    ['Credit','Source Credit 引用','CREDIT'],
    ['End Credits','End Credits 鸣谢字卡','ENDCREDITS'],
  ]),
  family('voice','vo',[
    ['Voice-over','VO 旁白','A3'],
    ['Dialogue','Dialogue 对话声','DIALOGUE'],
    ['PTC','PTC 主持台词','PTC'],
    ['Natural Sound','Natural Sound 自然声','NATURAL','sfx'],
    ['Mute Video','Mute Video 禁音','MUTE','sfx'],
    ['Music','Music In 音乐开始','A4','music'],
    ['Music Out','Music Out 音乐结束','MUSICOUT','music'],
    ['SFX','Sound Effect 特效声','A2','sfx'],
  ]),
  family('gfx','caption',[
    ['GFX','GFX 美术','OVL'],
    ['Insert Image','Insert Image 图片','IMAGE'],
    ['Insert Animation','Insert Animation 动画','ANIMATION'],
    ['Visual Effects','Visual Effects 特效','VFX'],
  ]),
];
const roles = new Map(storyFamilies.flatMap(f=>f.options.map(r=>[r.label,r])));
const subtitle = {family:'subtitle',label:'Subtitle',text:'Subtitle 字幕',name:'Subtitles',track:'SUB',kind:'caption'};
const defaults = {audio:'Voice-over',nat:'Natural Sound',ambience:'Natural Sound',caption:'Name Super',vo:'Voice-over',music:'Music',sfx:'SFX'};
export const isSourceCard = card => card.kind === 'cue' || card.kind === 'clip';
export function storyRole(card) {
  const label=card.label;
  if (card.kind==='caption' && label==='Subtitle') return subtitle;
  if (label==='Original audio') return roles.get('Dialogue');
  const role=roles.get(label==='Cutaway' ? 'B-Roll' : label);
  if (role && (role.kind===card.kind || !card.kind ||
      (role.family==='voice' && ['audio','nat','ambience','vo','music','sfx'].includes(card.kind)) ||
      (role.kind==='generic' && isSourceCard(card)))) return role;
  return roles.get(defaults[card.kind] || 'Main Shot');
}
export const storyLabels = card => {
  const role=storyRole(card);
  return storyFamilies.find(f=>f.id===role.family)?.options.map(r=>r.label) || [role.label];
};
export const shotLabels = storyLabels({kind:'generic'});
export const captionLabels = [...storyLabels({kind:'caption'}),...storyLabels({label:'GFX'})];
export const storyLabelText = label => label===subtitle.label ? subtitle.text : roles.get(label)?.text || label;
export const storyDestination = card => storyRole(card).track;
export const isPicture = card => storyRole(card).family==='shot';
export const isSound = card => storyRole(card).family==='voice';
export const canLinkDialogue = card => isSourceCard(card) || card.kind === 'generic' || card.kind === 'vo';

export function createStoryCard(input, activeAsset = null) {
  const role = storyRole(input);
  const kind = isSourceCard(input) ? input.kind : role.kind;
  const col = input.col || (role.family==='voice' ? 'audio' : 'video');
  const label = role.label;
  const refs = ids => [...new Set((ids || []).map(id=>String(id).replace(/_B$/,'')))];
  const cueRefs = canLinkDialogue({kind}) ? refs(input.cueRefs) : [];
  const card = {
    id:'card_'+crypto.randomUUID(), title:role.family==='shot' ? 'Untitled' : role.text, notes:'', speaker:null,
    assetKey:isSourceCard({kind}) ? activeAsset : null, sin:null, sout:null, body:'',
    ...input, kind, col, label, cueRefs, sourceCueRefs:refs(input.sourceCueRefs || cueRefs),
    bodyManual:!cueRefs.length,
  };
  if (kind==='clip' && card.sout>card.sin) card.rangeMode='manual';
  return card;
}

export function labelPatch(card, label) {
  const role=roles.get(label);
  const current=storyRole(card);
  if (!role || role.family!==current.family) return {};
  const patch={label};
  if (card.title===current.text || card.title===current.label) patch.title=role.text;
  if (role.family==='voice') patch.kind=role.kind;
  return patch;
}

export function changeColumn(card, col) {
  return col===card.col ? card : {...card,col};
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
      if (!isPicture(c)) continue;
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

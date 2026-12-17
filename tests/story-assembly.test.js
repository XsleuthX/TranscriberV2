import {test} from 'node:test';
import assert from 'node:assert/strict';
import { createStoryCard as make, continuedDialogue, labelPatch, changeColumn, storyLabels, storyDestination } from '../src/story-cards.js';
import { assembleStory } from '../src/story-sequence.js';
import { programClips } from '../src/timeline.js';
import { buildReferenceRows,options } from '../src/reference-plan.js';

const config={mode:'reconstruct',duration:4,target:4,include:options,localDialogue:true};
const source={key:'film',cues:[{id:'c1',cueId:'c1',start:1.84,end:3.2,text:'Spoken line'}]};
const sourceFor=()=>({...source,words:[],cueText:c=>c.text,cueTime:c=>c});
const beat={title:'Pond',shot:'Main Shot',start:0,end:2,visual:'Lotus leaves',sound:'Quiet ambience',edit:'Cut on movement',
  narration:'',dialogue:'',graphic:'',graphicType:'',first:'',last:''};
const plan={title:'Test story',beats:[beat,{...beat,start:2,end:4,shot:'B-Roll'}]};
const assemble=rows=>assembleStory(rows,[],sourceFor);

test('a manual clip and a generated clip produce identical edits and use live dialogue across cuts',()=>{
  const generated=buildReferenceRows(plan,config,[],source);
  const manual=plan.beats.map(b=>({cards:[make({kind:'clip',label:b.shot,title:b.title,sin:b.start,sout:b.end,
    assetKey:'film',cueRefs:['c1_B'],notes:'Visual — Lotus leaves\nAudio — Quiet ambience\nEdit — Cut on movement'})]}));
  const timeline=rows=>assemble(rows).clips.map(c=>[c.kind,c.trackId,c.pin,c.pout,c.sin,c.sout,c.text,c.sourceCueId]);
  assert.deepEqual(timeline(generated),timeline(manual));
  const second=generated[2].cards[0];
  assert.deepEqual([...continuedDialogue(generated).get(second.id)],second.cueRefs);
  assert.equal(continuedDialogue(generated.slice(2)).size,0);
  const clips=assemble(generated).clips;
  const speech=clips.filter(c=>c.kind==='subtitle');
  assert.deepEqual(speech.map(c=>[c.pin,c.pout]),[[1.84,2],[2,3.2]]);
  assert.deepEqual(speech.map(c=>c.text),['Spoken line','Spoken line']);
  assert.equal(clips.filter(c=>c.kind==='note').length,0);
  const annotated=assembleStory(generated,[],sourceFor,{includeNotes:true});
  assert.equal(annotated.clips.filter(c=>c.kind==='note').length,2);
  assert.equal(clips.filter(c=>c.kind==='audio').length,2);
  const edited=assembleStory(generated,[],()=>({...sourceFor(),cueText:()=> 'Corrected'}));
  assert.ok(edited.clips.filter(c=>c.kind==='subtitle').every(c=>c.text==='Corrected'));
});

test('seven card types constrain labels and column changes',()=>{
  assert.deepEqual(storyLabels(make({kind:'music'})),['Voice-over','Music','SFX']);
  assert.deepEqual(storyLabels(make({kind:'caption'})),['Lower Third','Title Card','Subtitle','Credit']);
  assert.equal(changeColumn(make({kind:'music'}),'video'),null);
  const clip=make({kind:'clip',label:'Archive',assetKey:'film',cueRefs:['c1']});
  const audio=changeColumn(clip,'audio');
  assert.equal(storyDestination(audio),'DIALOGUE');
  assert.equal(storyDestination(changeColumn(audio,'video')),'V2');
  assert.deepEqual(labelPatch(clip,'SFX'),{});
  const vo=make({kind:'vo'});
  assert.equal(storyDestination({...vo,...labelPatch(vo,'Music')}),'A4');
});

test('production directions and drafts never become automatic subtitles or duplicate audio',()=>{
  const draft={...beat,dialogue:'Unverified',narration:'New script',graphic:'Pond',graphicType:'Title Card'};
  const rows=buildReferenceRows({title:'New',beats:[draft]},{...config,mode:'rewrite'},[],source);
  assert.deepEqual(rows[1].cards.map(c=>c.kind),['generic','vo','caption']);
  const doc=assemble(rows);
  assert.equal(doc.duration,4);
  assert.deepEqual(doc.clips.filter(c=>c.kind==='subtitle'),[]);
  assert.equal(doc.clips.filter(c=>c.kind==='overlay').length,1);
  assert.equal(programClips(doc,1).audio.length,0);
  assert.equal(rows[1].cards[1].body,'New script');
  assert.ok(rows[1].cards[0].notes.includes('Quiet ambience'));
  assert.equal(rows[1].cards[0].body,'');
  const unheard=buildReferenceRows(plan,{...config,include:['Shot descriptions']},[],source);
  assert.ok(assemble(unheard).clips.every(c=>c.kind!=='subtitle'));
});

test('explicit subtitles and opted-in VO have independent timing. Music, effects and notes stay silent as text',()=>{
  const cards=['vo','music','sfx'].map(kind=>make({kind,body:'Draft',sin:0,sout:4,assetKey:'film',cueRefs:['c1'],rangeMode:'manual'}));
  cards.push(make({kind:'caption',label:'Subtitle',body:'Translated title',sin:0,sout:1}));
  const lines=()=>assemble([{cards}]).clips.filter(c=>c.kind==='subtitle').map(c=>c.text);
  assert.deepEqual(lines(),['Translated title']);
  cards[0].captions=true;
  assert.deepEqual(lines(),['Spoken line','Translated title']);
  cards[0].assetKey=null;cards[0].cueRefs=[];
  assert.deepEqual(lines(),['Draft','Translated title']);
});

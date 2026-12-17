import {test} from 'node:test';
import {storySplitPoint} from '../src/cue-split.js';
import assert from 'node:assert/strict';
import { createStoryCard as make, continuedDialogue, labelPatch, changeColumn, storyFamilies, storyLabels, storyDestination } from '../src/story-cards.js';
import { assembleStory } from '../src/story-sequence.js';
import { defaultTracks, insertAtCut, mainCut, programClips } from '../src/timeline.js';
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

test('four card families offer 22 independent tracks, regardless of column',()=>{
  const destinations=new Set();
  assert.deepEqual(storyFamilies.map(f=>f.options.length),[5,5,8,4]);
  for (const {options} of storyFamilies) {
    const root=make({kind:options[0].kind,label:options[0].label});
    assert.deepEqual(storyLabels(root),options.map(r=>r.label));
    for (const role of options) {
      assert.match(role.text,/\p{Script=Han}/u);
      const card={...root,...labelPatch(root,role.label)};
      destinations.add(storyDestination(card));
      for (const col of ['video','audio']) {
        const moved=changeColumn(card,col);
        assert.deepEqual(moved,{...card,col});
        const created=make({...card,col});
        assert.equal(created.col,col);
        const doc=assembleStory([{cards:[created]}],defaultTracks(),sourceFor);
        assert.equal(doc.clips[0].trackId,role.track);
        assert.ok(doc.tracks.some(t=>t.id===role.track && role.text.startsWith(t.storyLabel)));
        assert.equal(doc.clips.length,1);
      }
    }
  }
  assert.equal(destinations.size,22);
});

test('cross-column pictures retain sync, and mute ranges only silence original audio',()=>{
  const shot=make({kind:'clip',label:'Archive',assetKey:'film',cueRefs:['c1'],sin:0,sout:4});
  const voice=make({kind:'vo',label:'PTC',col:'video',assetKey:'film'});
  const mute=make({kind:'sfx',label:'Mute Video',sin:0,sout:2,rangeMode:'manual'});
  const cards=[voice,changeColumn(shot,'audio'),mute];
  const doc=assembleStory([{cards}],defaultTracks(),sourceFor);
  assert.deepEqual(labelPatch(shot,'SFX'),{});
  assert.equal(mainCut(doc),4);
  assert.equal(doc.clips.find(c=>c.trackId==='SUB').sourceCueId,'c1');
  assert.deepEqual(programClips(doc,1).audio.map(c=>c.trackId),['PTC']);
  assert.deepEqual(programClips(doc,2).audio.map(c=>c.trackId),['A1','PTC']);
});

test('overlapping titles and effects use numbered lanes of their own type on build and insert',()=>{
  const cards=['Title Card','SFX','Title Card','SFX'].map(label=>make({label}));
  const built=assembleStory([{cards}],defaultTracks(),sourceFor);
  assert.deepEqual(built.clips.map(c=>c.trackId),['TITLE','A2','TITLE_2','A2_2']);
  const next=assembleStory([{cards:cards.slice(0,2)}],built.tracks,sourceFor);
  const doc=insertAtCut({...built,tracks:next.tracks},next.clips,0,0);
  assert.deepEqual(doc.clips.slice(4).map(c=>c.trackId),['TITLE_3','A2_3']);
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

test('Story splits use real word boundaries across languages and reject mismatched text',()=>{
  const words=[{t:'Short',s:0},{t:'pause.',s:3.2},{t:'镜',s:6},{t:'头',s:6.72}];
  assert.equal(storySplitPoint({ws:0,we:1},'Short pause.',5,words),3.2);
  assert.equal(storySplitPoint({ws:2,we:3},'镜头',1,words),6.72);
  assert.equal(storySplitPoint({ws:0,we:1},'Short edit.',5,words),null);
  assert.equal(storySplitPoint({ws:0,we:1},'Short pause.',2,words),null);
  assert.equal(storySplitPoint({},'Segment only',7,words),null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReferenceRows, validatePlan, validateSettings, resolveMatch, mediaEstimate, options } from '../src/reference-plan.js';
import { referenceSnapshot } from '../src/reference-media.js';

const settings={mode:'template',duration:10,target:90,detail:'detailed',brief:'',include:options,language:'English'};
const beat={title:'Opening',shot:'B-Roll',start:0,end:4,visual:'Hands at work',sound:'Sound up',edit:'Start close',dialogue:'',narration:'',graphic:'',graphicType:'',first:'',last:''};
const plan={title:'Test',beats:[beat,{...beat,start:4,end:10}]};
const candidates=[0,1,2].map(i=>({id:'m'+i,type:'cue',index:i,assetKey:i===2?'other':'own',start:i,end:i+1,cueId:'cue'+i,text:'Word'+i}));
const build=(mode,data=plan)=>buildReferenceRows(data,{...settings,mode},candidates,{key:'movie'});

test('template and rewrite scale to the target length without using the reference as new footage',()=>{
  for (const mode of ['template','rewrite']) {
    const [section,a,b]=build(mode);
    assert.equal(section.isSection,true);
    assert.equal(a.cards[0].assetKey,null);
    assert.equal(a.cards[0].sout,36);
    assert.equal(b.cards[0].sin,36);
    assert.equal(b.cards[0].sout,90);
    assert.equal(b.cards.length,1);assert.match(b.cards[0].notes,/Audio — Sound up/);
    assert.equal(a.cards[0].aiAssembly.reference,'movie');
  }
});
test('reconstruction uses exact original ranges and keeps production directions out of dialogue',()=>{
  const [,a,b]=build('reconstruct');
  assert.equal(a.cards[0].assetKey,'movie');
  assert.equal(b.cards[0].sout,10);
  assert.equal(b.cards[0].rangeMode,'manual');
  assert.equal(b.cards[0].bodyManual,true);
  assert.equal(b.cards.length,1);
  assert.equal(b.cards[0].body,'');
  assert.match(b.cards[0].notes,/Hands at work/);
});
test('each shot links the same source cue across a cut, keeping picture In and Out',()=>{
  const [,a,b]=buildReferenceRows(plan,{...settings,mode:'reconstruct'},[],
    {key:'movie',cues:[{cueId:'a',start:3,end:6,text:'Original line'}]});
  assert.deepEqual(a.cards[0].cueRefs,['a']);
  assert.equal(a.cards[0].body,'Original line');
  assert.deepEqual(b.cards[0].cueRefs,['a']);
  assert.equal(a.cards[0].sout,4);
  assert.equal(b.cards[0].sin,4);
  assert.equal(b.cards.filter(c=>c.kind==='cue').length,0);
});
test('a sampled frame suggests a short clip at its midpoint instead of the whole source',()=>{
  const [,a]=buildReferenceRows({...plan,beats:[{...beat,first:'f1',last:'f1'}]},
    {...settings,target:4,mode:'match'},[{id:'f1',type:'frame',index:0,assetKey:'own',start:0,end:100}],{key:'movie'});
  assert.deepEqual([a.cards[0].sin,a.cards[0].sout],[48,52]);
});
test('matching uses real source text and timing, keeps missing footage unlinked and rejects mixed IDs',()=>{
  const [,a,b]=build('match',{...plan,beats:[{...beat,first:'m0',last:'m1'},plan.beats[1]]});
  assert.equal(a.cards[0].assetKey,'own');
  assert.equal(a.cards[0].sout,2);
  assert.deepEqual(a.cards[0].cueRefs,['cue0','cue1']);
  assert.equal(a.cards[0].body,'Word0 Word1');
  assert.match(b.cards[0].title,/Shot needed/);
  assert.equal(b.cards[0].assetKey,null);
  for (const [first,last] of [['m0','m2'],['m1','m0'],['m9','m1'],['','m2']])
    assert.throws(()=>resolveMatch({first,last},candidates));
});
test('malformed, overlapping or out-of-source responses and invalid settings are rejected',()=>{
  validateSettings(settings);
  assert.equal(mediaEstimate(60,'detailed'),'0.40');
  for(const change of [{mode:'rewrite'},{language:''},{duration:0},{include:[]},{detail:'invalid'}])
    assert.throws(()=>validateSettings({...settings,...change}));
  for (const change of [{start:3},{end:15},{start:NaN},{shot:'Bad'},{first:'m0'},{sound:42},{graphicType:'Subtitle'},{graphic:'Stray'}])
    assert.throws(()=>validatePlan({...plan,beats:[beat,{...plan.beats[1],...change}]},settings));
});
test('detect changed source transcript or reconnected reference, ignore resource-only edits',()=>{
  const media={ref:{name:'Ref',url:'blob:1'},own:{name:'Own',cues:[{id:'c',text:'Hello',start:0,end:1}]}};
  const snap=()=>referenceSnapshot(media,['ref','own'],c=>c.text,c=>c);
  const before=snap();
  media.ref.duration=10;
  assert.equal(snap(),before);
  media.own.cues[0].text='Edited';
  assert.notEqual(snap(),before);
  const edited=snap();
  media.ref.url='blob:2';
  assert.notEqual(snap(),edited);
});

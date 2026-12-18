import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeSheets, buildProductionRows,sourceTiming,cleanLine} from '../src/production-script.js';
import {exportProjectJSON,importProjectJSON} from '../src/project-json.js';
import {storyDocument} from '../src/story-document.js';
import {assembleStory} from '../src/story-sequence.js';
import {groupReferenceRows} from '../src/reference-plan.js';
import {createStoryCard} from '../src/story-cards.js';
import {parseScript} from '../src/reference-script.js';
const row=(number,video,audio=[],extra={})=>({number,video,audio,refs:[],pictures:[],page:1,band:'',...extra});
const jpeg='data:image/jpeg;base64,YWJj';
test('Merge cross-page selects and keep sync and music outside the numbered story',()=>{
  const pdf=mergeSheets([{page:1,rows:[row('',[],['Music In 音乐开始','Song'],{band:'cue'}),
    row('1',['Interview Multicam 多机位画面','CamA.mp4','10:00:01:04 - 10:00:03:01','一句话'],['[Interview]'],{pictures:[jpeg]})]},
    {page:2,rows:[row('',['接下去','Cutaway Shots 插播画面','B.mp4'],[],{page:2,pictures:[jpeg]}),
    row('',['Sync:','Camera A'],[],{page:2}),row('2',['Insert Graphics','Logo'],['VO 旁白 VO01.wav','接着说'])]}]);
  const [music,a,sync,b]=buildProductionRows(pdf.blocks);
  assert.equal(music.cards[0].label,'Music');assert.equal(sync.band,'sync');assert.ok(sync.isSection);
  assert.equal(a.sourceLastPage,2);assert.equal(a.references.length,2);
  assert.equal(a.cards[0].body,'一句话\n接下去');assert.equal(a.cards[1].label,'B-Roll');
  assert.equal(a.cards[0].sin,null);assert.equal(a.cards[1].sourceTC,undefined);
  assert.equal(b.cards[1].sourceFile,'VO01.wav');assert.equal(b.cards[1].body,'接着说');
  assert.equal(b.cards[0].body,'');assert.equal(b.cards[0].notes,'Logo');
  const built=assembleStory([music,a],[],()=>({words:[],cues:[]}));
  assert.equal(built.clips.find(c=>c.kind==='video').pin,0);
});
test('Audio From and two pictures retain independent source selects in the original order',()=>{
  const [beat]=buildProductionRows([row('33',['Audio From 音频来源','A.wav','06:01:08:19 - 06:01:11:09','哦 那一个',
    'Main Shots 主要画面','C1.mp4','03:31:31:13 - 03:31:32:10','C2.mp4','03:32:22:02 - 03:32:25:09'])],25);
  assert.deepEqual(beat.cards.map(c=>c.label),['Dialogue','Main Shot','Main Shot']);
  assert.deepEqual(beat.cards.map(c=>c.sin),[21668.76,12691.52,12742.08]);
  assert.equal(beat.cards[0].col,'video');
  assert.ok(beat.cards.every(c=>c.assetKey===null));
});
test('Invalid frame counts and reversed times stay visible without invented timing',()=>{
  const bad=sourceTiming('18:46:44:07 - 18:46:23:08');
  assert.ok(bad.review);assert.equal(bad.sin,undefined);
  assert.ok(sourceTiming('00:00:01:12 - 00:00:03:48',25).review);
  assert.equal(sourceTiming('00:00:01:12 - 00:00:03:48',50).sout,3.96);
  assert.equal(cleanLine('PW: private'),'');
  assert.throws(()=>mergeSheets([{page:1,rows:[],text:''}]),/OCR/);
});
test('Repeated lines are allowed. Conflicting lines and deletions are flagged',()=>{
  const beat=(i,s)=>row(i,['Interview','shot.mp4','00:00:01:04 - 00:00:02:20',s,'[Check deletion] omitted']);
  const rows=buildProductionRows([beat('1','ABC'),beat('2','ABC'),beat('3','XYZ')]);
  assert.equal(rows[1].cards[0].body,'ABC');
  assert.match(rows[0].cards[0].review,/different dialogue/);
  assert.match(rows[2].cards[0].notes,/omitted/);
});
test('Project and rich table preserve references and reject arbitrary image sources',()=>{
  const project={media:{},rules:{},mtl:{clips:[],tracks:[],markers:[]},rows:buildProductionRows([row('9',['Main Shots','A.mp4'],[],{pictures:[jpeg]})])};
  const restored=importProjectJSON(exportProjectJSON(project));
  assert.deepEqual(restored.rows,project.rows);
  const exportTable=refs=>storyDocument([{script:[],instructions:[],references:refs}],'Script').html;
  assert.ok(exportTable([jpeg]).includes(jpeg));assert.ok(!exportTable(['https://bad']).includes('https://bad'));
  project.rows[0].references=['https://bad'];assert.throws(()=>importProjectJSON(exportProjectJSON(project)));
});
test('AI script ranges are bound to source items rather than the entire row',()=>{
  const input=['00:00:01:00 - 00:00:02:00','00:04:01:00 - 00:04:02:00'];
  const cards=[1,2].map(item=>({label:'Main Shot',column:'video',item,title:'Scene'}));
  const [r]=parseScript(JSON.stringify({rows:[{through:2,cards}]}),input,'reconstruct');
  assert.deepEqual(r.cards.map(c=>c.sin),[1,241]);
});
test('A second video shot shares its row, preserving the later overlay entry point',()=>{
  const shot=i=>({id:String(i),cards:[createStoryCard({label:'Main Shot',sin:i,sout:i+2,rangeMode:'manual'}),
    createStoryCard({label:'Name Super',kind:'caption',sin:i,sout:i+2,rangeMode:'manual',body:'Name'})]});
  const rows=groupReferenceRows([{cards:[]},shot(0),shot(2)],[{}, {continuesRow:true}]);
  assert.equal(rows.length,2);assert.equal(rows[1].cards.length,4);
  const built=assembleStory(rows,[],()=>({cues:[],words:[]}));
  assert.deepEqual(built.clips.filter(c=>c.kind==='overlay').map(c=>c.pin),[0,2]);
});

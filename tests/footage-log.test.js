import test from 'node:test';
import assert from 'node:assert/strict';
import {profile,passages,planSource,logRequest,applyLog,collections,collectionOptions} from '../src/footage-log.js';
import {excerpt,makeLibraryCard} from '../src/clip-library.js';
import {storyDestination} from '../src/story-cards.js';
import {exportProjectJSON,importProjectJSON} from '../src/project-json.js';
import {defaultTracks} from '../src/timeline.js';

const index={duration:18,track:'B',lines:[
  {start:0,end:3,text:'开场',speaker:'Speaker 1'},
  {start:3,end:8,text:'第一段结束。',speaker:'Speaker 1'},
  {start:8,end:9,text:'Another line',speaker:'Speaker 1'},
  {start:9,end:11,text:'Answer',speaker:'Speaker 2'},
  {start:14,end:16,text:'New thought',speaker:'Speaker 2'}
].map((l,i)=>({...l,id:'c'+i+'_B',maxEnd:l.end}))};
const asset={name:'Camera.mp4',type:'local',duration:18,words:[],cues:[],cuesB:[],clips:[]};
const plan=(footageType,shotSize)=>planSource({...asset,footageType,shotSize},index,[[5,.7],[12,.9]]);

test('interviews use complete timed cues, pauses, Chinese punctuation and speaker changes',()=>{
  assert.deepEqual(passages(index).map(c=>[c.in,c.out]),[[0,8],[8,9],[9,11],[14,16]]);
  assert.ok(plan('Interview','Medium').every(c=>c.shotSize==='Medium'));
  assert.throws(()=>planSource({...asset,footageType:'Interview'},{lines:[]}),/Transcribe/);
  assert.equal(profile({footageType:'other'}),'');
});
test('the same source yields one whole B-roll clip or multiple archive shots, including silent intervals',()=>{
  const b=plan('B-Roll','Close-up'),a=plan('Archive');
  assert.equal(b.length,1);
  assert.deepEqual(b.map(c=>[c.in,c.out,c.shotSize]),[[0,18,'Close-up']]);
  assert.deepEqual(a.map(c=>[c.in,c.out]),[[0,5],[5,12],[12,18]]);
  const cards=a.map(clip=>makeLibraryCard({key:'archive',clip,index}));
  assert.ok(cards.every(c=>storyDestination(c)==='ARCHIVE'&&c.cueTrack==='B'));
  assert.deepEqual(cards[0].cueRefs,['c0','c1']);
  assert.deepEqual(cards[1].cueRefs,['c1','c2','c3']);
  assert.equal(storyDestination(makeLibraryCard({key:'b',clip:b[0],index})),'V2');
});
test('AI inputs respect source type even after a Story category change and cannot alter timecodes or chosen framing',()=>{
  const entries=['Interview','B-Roll','Archive'].map(footageType=>({asset:{...asset,footageType},index,clip:{...plan(footageType)[0],shot:'Main Shot',shotSize:footageType==='B-Roll'?'Wide':''}}));
  const rows=logRequest(entries);
  assert.ok(rows[0].dialogue&&!rows[0].visual);
  assert.ok(rows[1].visual&&!rows[1].dialogue);
  assert.ok(rows[2].dialogue&&rows[2].visual);
  const result=applyLog(JSON.stringify({clips:rows.map(r=>({id:r.id,title:'Morning',shotSize:'Medium',in:999,out:1000,shot:'Interview'}))}),entries);
  assert.deepEqual(result.map(e=>e.clip.shotSize),['','Wide','Medium']);
  assert.deepEqual(result.map(e=>e.clip.out),[8,18,5]);
  assert.ok(result.every(e=>e.clip.shot==='Main Shot'));
});
test('collections refresh automatically, keep names scoped by category and survive project JSON',()=>{
  const clip={...plan('B-Roll','Wide')[0],id:'one',topics:'News, NEWS',people:'Paris',locations:'Paris',activities:'Walking',description:'A park'};
  const round=importProjectJSON(exportProjectJSON({media:{a:{...asset,footageType:'B-Roll',clips:[clip]}},activeAsset:'a',
    rows:[],mtl:{tracks:defaultTracks(),clips:[],markers:[]},rules:{},ui:{ws:'timeline'}}));
  const a=round.media.a;
  assert.equal(profile(a),'B-Roll');
  assert.equal(a.clips[0].description,'A park');
  const buckets=collections(a.clips[0],excerpt(index,clip),a);
  const options=new Map(collectionOptions([{buckets}]));
  assert.equal(options.get('Topics')[0].count,1);
  assert.notEqual(options.get('People')[0].id,options.get('Locations')[0].id);
  assert.equal(options.get('Shot size')[0].label,'Wide');
});

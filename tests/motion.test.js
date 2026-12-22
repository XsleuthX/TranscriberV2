import {test} from 'node:test';
import assert from 'node:assert/strict';
import {copyStyle,timing,sourcePreview,defaults,fromCard,motionBrief,placeMotion,proposal,readProjects} from '../src/motion.js';
import {programClips,defaultTracks,trimClips} from '../src/timeline.js';
import {assembleStory} from '../src/story-sequence.js';
import {exportProjectJSON,importProjectJSON} from '../src/project-json.js';

test('Motion preview resolves the Story picture at a beat offset, then falls back to live footage',()=>{
  const card={id:'g',label:'GFX',kind:'caption',beatOffset:2.6};
  const rows=[{cards:[{id:'v1',kind:'cue',sin:7,sout:9},card,{id:'v2',kind:'clip',assetKey:'shot',sin:37,sout:45}]}];
  const media={shot:{url:'blob:shot'},other:{url:'blob:other'}};
  const resolve=()=>sourcePreview(card,rows,media,'other',70,c=>({start:c.sin,end:c.sout}));
  assert.deepEqual(resolve(),{key:'shot',start:37.6});
  media.shot.url=null;
  assert.deepEqual(resolve(),{key:'other',start:70});
  media.other.mediaKind='audio';
  assert.equal(resolve().key,'');
});

test('Reusable motion styles exclude content and retain the recipient’s time and format',()=>{
  const spec={...defaults(),title:'荷花医生',subtitle:'园艺师',duration:1,ratio:'9:16',imageKey:'original'};
  const styled=copyStyle(spec,{...defaults('steps'),intro:2,outro:2,look:'Editorial',side:'Right'});
  assert.deepEqual(styled,{...spec,look:'Editorial',side:'Right',intro:2,outro:2});
  assert.deepEqual(timing(styled),{enter:10,exit:10,hold:5,frames:25});
  assert.equal(timing({...styled,intro:0,outro:0}).hold,25);
  assert.equal(fromCard({label:'GFX',body:''}).title,'');
  const {look,side,intro,outro,...legacy}=spec;
  const old=readProjects([{id:'p',name:'Old',versions:[{spec:legacy}]}])[0];
  assert.deepEqual(old.versions[0].spec,spec);
  for(const json of ['{"side":"top"}','{"look":"bad"}','{"intro":-1}','{"outro":5}'])assert.throws(()=>proposal(json,spec));
});

test('AI motion edits stay bounded and local image identity is never in the brief',()=>{
  const s={...defaults(),imageKey:'private-id'};
  assert.ok(!motionBrief(s,'青色').includes('private-id'));
  assert.ok(motionBrief(s,'好'.repeat(100000)).length<3400);
  assert.equal(proposal('{"title":"荷花医生"}',s).title,'荷花医生');
  for(const p of [{duration:0},{template:'toString'},{labels:[1]},{code:'foo'},{accent:'red'},{imageKey:'url'},[]])
    assert.throws(()=>proposal(JSON.stringify(p),s));
  assert.equal(s.title,'Dr. Lotus');
});

test('A motion track is above picture, independent of sync audio, and never replaces a locked or busy lane',()=>{
  const base={tracks:defaultTracks(),clips:[{id:'v',kind:'video',trackId:'V1',pin:0,pout:6}],markers:[]};
  const asset={name:'Lower third',duration:2};
  let doc=placeMotion(base,'motion',asset,0);
  assert.deepEqual(programClips(doc,1).video.map(c=>c.trackId),['V1',doc.tracks[0].id]);
  assert.equal(programClips(doc,1).audio.length,0);
  doc=placeMotion(doc,'motion',asset,2);
  assert.equal(doc.tracks.length,base.tracks.length+1);
  doc=placeMotion(doc,'motion',asset,1);
  assert.equal(doc.tracks.length,base.tracks.length+2);
  doc.tracks[0].locked=doc.tracks[1].locked=true;
  assert.equal(placeMotion(doc,'motion',asset,4).tracks.length,doc.tracks.length+1);
});

test('Story motion uses the original GFX lane, honours card length, and survives portable project export',()=>{
  const card={kind:'caption',label:'GFX',id:'gfx',col:'audio',body:'荷花医生\n园艺师',sin:27,sout:30,rangeMode:'manual',
    cueRefs:[],sourceCueRefs:[],motionAssetKey:'m',motionDuration:5,motionName:'Title.webm'};
  const spec=fromCard(card);
  assert.equal(spec.subtitle,'园艺师');assert.equal(spec.duration,3);
  const rows=[{id:'r',cards:[card],label:''}];
  const doc=assembleStory(rows,defaultTracks(),()=>({cues:[]}));
  const clip=programClips(doc,1).video[0];
  assert.equal(clip.trackId,'OVL');assert.equal(clip.sin,0);assert.equal(clip.sout,3);
  assert.equal(programClips(doc,1).text.length,0);
  assert.equal(trimClips(doc,clip.id,'r',10,{m:{duration:5}}).clips[0].sout,5);
  const project={id:'studio',versions:[{spec,prompt:'',parent:0}],name:'Title',approved:1};
  const asset={name:'Title.webm',type:'local',words:[],cues:[],cuesB:[],clips:[],motionId:'studio',motionVersion:1};
  const saved=importProjectJSON(exportProjectJSON({media:{m:asset},rows,rules:{},mtl:{...doc,markers:[],motionProjects:[project]}}));
  assert.equal(saved.media.m.offline,true);
  assert.equal(saved.rows[0].cards[0].motionAssetKey,'m');
  assert.equal(readProjects(saved.mtl.motionProjects)[0].versions[0].spec.title,'荷花医生');
  assert.equal(programClips(saved.mtl,1).video[0].assetKey,'m');
});

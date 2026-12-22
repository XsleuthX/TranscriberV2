import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceTime, resolveTimeline, moveClips, trimClips, razorClips, deleteClips, programClips } from '../src/timeline.js';
const clip = (id, trackId, kind, pin, pout, extra = {}) => ({ id, trackId, kind, pin, pout, sin: 10, sout: 10 + pout - pin, assetKey: 'a', ...extra });
const doc = clips => ({ tracks: [
  { id: 'V1', name: 'V1', kind: 'video' }, { id: 'V2', name: 'V2', kind: 'video' },
  { id: 'A1', name: 'A1', kind: 'audio' }, { id: 'A2', name: 'A2', kind: 'audio' },
  { id: 'SUB', name: 'SUB', kind: 'subtitle' }], clips });
test('program resolves track order, muted/solo audio and visible subtitles', () => {
  const d = doc([clip('top', 'V2', 'video', 0, 5), clip('base', 'V1', 'video', 0, 8),
    clip('a', 'A1', 'audio', 0, 8), clip('b', 'A2', 'audio', 0, 8), clip('s', 'SUB', 'subtitle', 2, 3)]);
  assert.deepEqual(programClips(d, 2).video.map(c => c.id), ['base', 'top']);
  d.tracks[3].solo = true;
  assert.deepEqual(programClips(d, 2).audio.map(c => c.id), ['b']);
  d.tracks[3].muted = true; d.tracks[4].visible = false;
  assert.equal(programClips(d, 2).audio.length, 0);
  assert.equal(programClips(d, 2).text.length, 0);
  assert.equal(programClips(d, 5).video.length, 1);
});
test('source offsets and older story-based projects resolve independently of selected asset', () => {
  const d = resolveTimeline(doc([{ id: 'x', storyCardId: 'c', pin: 100, sin: 20 }]), [{ cards: [{ id: 'c', assetKey: 'other' }] }]);
  assert.equal(d.clips[0].assetKey, 'other');
  assert.equal(sourceTime(d.clips[0], 103), 23);
});
test('group movement clamps once to zero, preserving A/V and cue offsets', () => {
  const d = doc([clip('v', 'V1', 'video', 2, 7, { groupId: 'g' }), clip('a', 'A1', 'audio', 2, 7, { groupId: 'g' }),
    clip('s', 'SUB', 'subtitle', 4, 5, { groupId: 'g' })]);
  const moved = moveClips(d, new Set(['v']), -10, 'V2', 'v');
  assert.deepEqual(moved.clips.map(c => c.pin), [0, 0, 2]);
  assert.equal(moved.clips[0].trackId, 'V2');
  assert.equal(moved.clips[1].trackId, 'A1');
});
test('multi-selection moves together and same-track collisions reject the entire edit', () => {
  const d = doc([clip('x', 'V1', 'video', 0, 5), clip('y', 'V2', 'video', 2, 5), clip('z', 'V1', 'video', 8, 10)]);
  assert.equal(moveClips(d, new Set(['x', 'y']), 5), d);
  assert.deepEqual(moveClips(d, new Set(['x', 'y']), 1).clips.map(c => c.pin), [1, 3, 8]);
});
test('trimming updates source boundaries, crops linked subtitles, and respects source length', () => {
  const d = doc([clip('v', 'V1', 'video', 2, 7, { groupId: 'g' }), clip('a', 'A1', 'audio', 2, 7, { groupId: 'g' }),
    clip('s', 'SUB', 'subtitle', 2, 4, { groupId: 'g' })]);
  const left = trimClips(d, 'v', 'l', 1, { a: { duration: 20 } });
  assert.deepEqual(left.clips.map(c => [c.pin, c.sin]), [[3, 11], [3, 11], [3, 11]]);
  const right = trimClips(d, 'v', 'r', 100, { a: { duration: 18 } });
  assert.equal(right.clips[0].sout, 18); assert.equal(right.clips[0].pout, 10);
});
test('locked linked tracks block moves, trims, delete and razor', () => {
  const d = doc([clip('v', 'V1', 'video', 0, 5, { groupId: 'g' }), clip('a', 'A1', 'audio', 0, 5, { groupId: 'g' })]);
  d.tracks[2].locked = true;
  assert.equal(moveClips(d, new Set(['v']), 1), d);
  assert.equal(trimClips(d, 'v', 'l', 1), d);
  assert.equal(deleteClips(d, new Set(['v'])), d);
  assert.deepEqual(razorClips(d, 2).clips, d.clips);
});
test('razor retains right-hand subtitle links and accurate source time', () => {
  const d = doc([clip('v', 'V1', 'video', 0, 8, { groupId: 'g' }), clip('a', 'A1', 'audio', 0, 8, { groupId: 'g' }),
    clip('s', 'SUB', 'subtitle', 5, 7, { groupId: 'g' })]);
  const cut = razorClips(d, 4);
  assert.equal(cut.clips.length, 5);
  const right = cut.clips.filter(c => c.pin >= 4);
  assert.equal(new Set(right.map(c => c.groupId)).size, 1);
  assert.equal(right.find(c => c.kind === 'video').sin, 14);
});
test('ripple delete closes a shared gap once and keeps all tracks synchronized', () => {
  const d = doc([clip('v', 'V1', 'video', 0, 5, { groupId: 'g' }), clip('a', 'A1', 'audio', 0, 5, { groupId: 'g' }),
    clip('next', 'V1', 'video', 5, 9), clip('nextAudio', 'A1', 'audio', 5, 9)]);
  const result = deleteClips(d, new Set(['v']), true);
  assert.deepEqual(result.clips.map(c => c.pin), [0, 0]);
});
test('ripple delete never shifts into surviving footage or locked tracks', () => {
  const d = doc([clip('v', 'V1', 'video', 0, 5), clip('music', 'A1', 'audio', 0, 9), clip('next', 'V1', 'video', 5, 9)]);
  assert.equal(deleteClips(d, new Set(['v']), true).clips.at(-1).pin, 5);
});

import { mainCut, reorderMain, insertAtCut, mergeSubtitle } from '../src/timeline.js';
const sequence = () => doc([
  clip('v','V1','video',0,10,{groupId:'g'}), clip('a','A1','audio',0,10,{groupId:'g'}),
  clip('s','SUB','subtitle',2,4,{groupId:'g',text:'One two'}), clip('s2','SUB','subtitle',5,7,{groupId:'g',text:'Three'}),
  clip('v2','V1','video',10,14,{groupId:'h'}), clip('a2','A1','audio',10,14,{groupId:'h'}),
  clip('music','A2','audio',0,14), clip('cutaway','V2','video',1,7)
]);
test('editing a subtitle cannot change other cues, sound or picture',()=>{
  const d=sequence(), ids=new Set(['s']);
  d.tracks[0].locked=true;
  const left=trimClips(d,'s','l',.4);
  assert.equal(left.clips[2].pin,2.4);
  assert.equal(trimClips(d,'s','r',3).clips[2].pout,5);
  const moved=moveClips(d,ids,.5,'SUB','s');
  assert.equal(moved.clips[2].pin,2.5);
  const others=d.clips.filter(c=>c.id!=='s');
  for(const result of [left,moved,deleteClips(d,ids,'main')])
    assert.deepEqual(result.clips.filter(c=>c.id!=='s'),others);
  const split=razorClips(d,3,ids);
  assert.equal(split.clips.length,d.clips.length+1);
  assert.equal(split.clips[3].groupId,'g');
  assert.equal(mergeSubtitle(split,split.clips[2].id).clips[2].text,'One two');
});
test('magnetic insert and reorder carry captions, leave music and cutaways fixed, and respect locks',()=>{
  const d=sequence();
  const starts=d=>d.clips.map(c=>c.pin);
  assert.equal(mainCut(d,8),10);
  assert.equal(mainCut(d),14);
  const moved=reorderMain(d,'v2',0);
  assert.deepEqual(starts(moved),[4,4,6,9,0,0,0,1]);
  assert.deepEqual(starts(reorderMain(moved,'v2',14)),starts(d));
  const added=[clip('new','V1','video',10,12)];
  assert.deepEqual(starts(insertAtCut(d,added,10,2)),[0,0,2,5,12,12,0,1,10]);
  assert.deepEqual(starts(deleteClips(d,new Set(['v']),'main')),[0,0,0,1]);
  d.tracks[2].locked=true;
  assert.equal(insertAtCut(d,added,10,2),d);
  assert.equal(reorderMain(d,'v2',0),d);
});
test('magnetic edge trims ripple the main sequence without cutting independent layers',()=>{
  const d=sequence();
  const left=trimClips(d,'v','l',3,{},true);
  assert.deepEqual(left.clips.map(c=>c.pin),[0,0,0,2,7,7,0,1]);
  assert.equal(left.clips[0].sin,13);
  const right=trimClips(d,'v','r',2,{a:{duration:22}},true);
  assert.deepEqual(right.clips.map(c=>c.pin),[0,0,2,5,12,12,0,1]);
});

import { storyDestination, expandedSelection } from '../src/timeline.js';

test('Story labels route production notes, picture and typed audio without reading the script', () => {
  for (const label of ['B-Roll','Cutaway']) assert.equal(storyDestination({label,col:'video'}),'V2');
  assert.equal(storyDestination({label:'Interview',body:'B-roll',col:'video'}),'INTERVIEW');
  for (const [kind,track] of [['cue','V1'],['music','A4'],['vo','A3'],['sfx','A2']])
    assert.equal(storyDestination({col:'audio',kind}),track);
  assert.equal(storyDestination({kind:'caption',label:'Subtitle'}),'SUB');
  assert.equal(storyDestination({kind:'caption',label:'Title Card'}),'TITLE');
});

test('Story B-roll is a sequence shot, while producer notes can be edited independently and never play', () => {
  const d=doc([
    clip('cut','V2','video',0,4,{groupId:'g',storySequence:true}),
    clip('sound','A1','audio',0,4,{groupId:'g'}),
    clip('speech','SUB','subtitle',1,3,{groupId:'g'}),
    clip('note','NOTES','note',0,4,{groupId:'g',text:'Crickets'}),
    clip('main','V1','video',4,7)
  ]);
  d.tracks.push({id:'NOTES',name:'Producer notes',kind:'note'});
  assert.deepEqual([...expandedSelection(d,new Set(['note']))],['note']);
  assert.deepEqual(programClips(d,2).text.map(c=>c.id),['speech']);
  assert.deepEqual(programClips(d,2).audio.map(c=>c.id),['sound']);
  assert.equal(mainCut(d,1),0);
  const trim=trimClips(d,'note','l',1,{},true);
  assert.deepEqual(trim.clips.map(c=>c.pin),[0,0,1,1,4]);
  assert.deepEqual(deleteClips(d,new Set(['note']),'main').clips.map(c=>c.id),['cut','sound','speech','main']);
  const split=razorClips(d,2,new Set(['note']));
  assert.equal(split.clips.length,6);
  assert.deepEqual(split.clips.filter(c=>c.kind==='note').map(c=>c.groupId),['g','g']);
  assert.deepEqual(reorderMain(d,'cut',7).clips.map(c=>c.pin),[3,3,4,3,0]);
  assert.equal(trimClips(d,'cut','r',-1,{},true).clips.at(-1).pin,3);
  assert.equal(deleteClips(d,new Set(['cut']),'main').clips[0].pin,0);
  d.tracks.at(-1).locked=true;
  assert.equal(reorderMain(d,'cut',7),d);
});

import {snapEdit,adjacentCut,gapAt,rippleGap} from '../src/timeline.js';
test('snapping uses exact destination cuts on either edge before nearby playheads',()=>{
  const d=doc([clip('one','V1','video',0,1.015),clip('two','V1','video',4.514,7),clip('title','SUB','subtitle',1.04,1.5)]);
  assert.equal(snapEdit(1.04,d,1.04,80,true,new Set(),'V1',2),1.015);
  assert.equal(snapEdit(2.52,d,2.52,80,true,new Set(),'V1',2),4.514-2);
  assert.equal(snapEdit(1.04,d,1.04,80,false,new Set(),'V1',2),1.04);
  assert.equal(mainCut(d,1.02),1.015);
  assert.equal(insertAtCut(d,[clip('new','V1','video',1.015,2)],1.015,.985).clips[1].pin,4.514);
});
test('magnetic moves and ripple gap keep grouped audio and captions in sync and leave music fixed',()=>{
  const d=doc([clip('a','V1','video',0,2),clip('b','V1','video',3,5,{groupId:'b'}),
    clip('sound','A1','audio',3,5,{groupId:'b'}),clip('words','SUB','subtitle',3.5,4,{groupId:'b'}),
    clip('c','V1','video',5,6),clip('music','A2','audio',0,9)]);
  assert.equal(gapAt(d,'V1',1),null);
  assert.equal(gapAt(d,'V1',6),null);
  assert.deepEqual(gapAt(d,'V1',2.2),{start:2,end:3});
  assert.deepEqual(adjacentCut(d,d.clips[1],-1).clips.map(c=>c.pin),[0,2,2,2.5,5,0]);
  assert.deepEqual(rippleGap(d,'V1',2.2).clips.map(c=>c.pin),[0,2,2,2.5,4,0]);
  d.tracks[2].locked=true;
  assert.equal(rippleGap(d,'V1',2.2),d);
  d.tracks[2].locked=false;
  d.clips.push(clip('other','A1','audio',2,2.5));
  assert.equal(rippleGap(d,'V1',2.2),d);
});

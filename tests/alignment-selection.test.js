import test from 'node:test';
import assert from 'node:assert/strict';
import {cueWindows} from '../src/alignment-selection.js';
import {storyQueue,applyStoryResults} from '../src/story-alignment.js';
const text=c=>c.textOverride;
const time=c=>({start:c.startOverride,end:c.endOverride});
const cue=(id,start,end,label)=>({id,textOverride:label,startOverride:start,endOverride:end});
function fixture(){
  return {media:{v:{words:[],cues:[cue('a',1,3,'First'),cue('b',4,6,'Second')],cuesB:[]}},
    rows:[{id:'r1',cards:[
      {id:'dialogue',kind:'cue',assetKey:'v',cueRefs:['a'],label:'Interview'},
      {id:'draft',kind:'clip',assetKey:'v',rangeMode:'manual',sin:7,sout:10,body:'Third\nFourth'},
      {id:'title',kind:'caption',assetKey:'v',sin:2,sout:3,body:'Ignore me'},
      {id:'music',kind:'music',assetKey:'v',sin:3,sout:5,body:'Ignore me'}
    ]}]};
}
test('a disjoint selection never includes the unselected interval',()=>{
  const times=[{start:0,end:1},{start:1.1,end:2.9},{start:3,end:4}];
  assert.deepEqual(cueWindows(times,new Set([0,2]),6),[
    {first:0,last:0,from:0,to:1.1},{first:2,last:2,from:2.9,to:5}]);
  assert.deepEqual(cueWindows(times,new Set([1,2]),6,{from:1.3,to:3.5}),[{first:1,last:2,from:1.3,to:3.5}]);
});
test('draft dialogue becomes linked subtitles inside manual bounds and notes are preserved',()=>{
  const doc=fixture();
  const {jobs}=storyQueue(doc.rows,doc.media,'A',text,time);
  assert.deepEqual(jobs.map(x=>x.id),['dialogue','draft']);
  const result=[{item:jobs[0],result:{cues:[cue('temp',1.1,2,'First')]}},
    {item:jobs[1],result:{cues:[cue('temp1',7.1,8,'Third'),cue('temp2',8.1,9,'Fourth')]}}];
  doc.rows[0].cards[1].notes='new notes';
  const next=applyStoryResults(doc,'A',result,text,time);
  assert.equal(next.applied,2);
  assert.deepEqual(next.media.v.cues.map(text),['First','Second','Third','Fourth']);
  assert.equal(next.media.v.cues[0].id,'a');
  const card=next.rows[0].cards[1];
  assert.deepEqual(card.cueRefs,next.media.v.cues.slice(2).map(c=>c.id));
  assert.equal(card.notes,'new notes');
  assert.deepEqual([card.sin,card.sout],[7,10]);
});
test('skip duplicate cards, stale edits and changed ranges without altering other tracks',()=>{
  const doc=fixture();
  doc.media.v.cuesB=[cue('a_B',1,3,'Translation')];
  doc.rows[0].cards.push({...doc.rows[0].cards[0],id:'again'});
  const {jobs,skips}=storyQueue(doc.rows,doc.media,'B',text,time);
  assert.equal(skips.length,1);
  assert.deepEqual(jobs[0].lines,['Translation']);
  doc.media.v.cuesB[0].textOverride='edited while listening';
  doc.rows[0].cards[1].sout=9;
  const next=applyStoryResults(doc,'B',jobs.map(item=>({item,result:{cues:item.lines.map((line,i)=>cue('tmp',item.start+i,item.start+i+.6,line))}})),text,time);
  assert.equal(next.skipped.length,2);
  assert.equal(next.applied,0);
  assert.equal(next.media.v.cuesB[0].textOverride,'edited while listening');
  assert.equal(next.media.v.cues[0].textOverride,'First');
});

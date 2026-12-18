import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleTimes,visiblePixels} from '../src/clip-frames.js';
import {findSourceQuotes,interviewLimits} from '../src/clip-search.js';
import {applyLog} from '../src/footage-log.js';

test('frame candidates stay strictly inside trimmed footage and support a producer-selected poster',()=>{
  const clip={in:43.6,out:44.32};
  const times=sampleTimes(clip,90);
  assert.equal(times.length,5);
  assert.ok(times.every(n=>n>clip.in&&n<clip.out));
  assert.equal(sampleTimes({...clip,posterTime:44.1},90)[0],44.1);
  assert.deepEqual(sampleTimes({...clip,posterTime:50},90),times);
  assert.ok(sampleTimes(clip,44).every(t=>t<44));
  assert.equal(sampleTimes({in:0,out:.04},90).length,1);
  assert.deepEqual(sampleTimes(clip,20),[]);
});
test('black, near-black and transparent samples fail while low-light detail is usable',()=>{
  const blank=new Uint8ClampedArray(4000);
  assert.equal(visiblePixels(blank),false);
  blank.fill(5);
  assert.equal(visiblePixels(blank),false);
  for(let i=0;i<80;i+=4)blank[i]=55;
  assert.equal(visiblePixels(blank),true);
});
test('a contradictory black description leaves producer-written metadata intact',()=>{
  const entry={clip:{label:'Water lilies',shot:'Archive',in:4,out:6}};
  for(const description of ['Black screen with dialogue','黑屏']){
    const [result]=applyLog(JSON.stringify({clips:[{id:'frame0',title:'Wrong',description}]}),[entry]);
    assert.equal(result.clip.label,entry.clip.label);
    assert.ok(result.logIssue);
  }
});
test('structured count and combined runtime are enforced over multiple interviews',async()=>{
  const items=Array.from({length:6},(_,i)=>({assetKey:i<3?'one':'two',id:'c'+i,index:i%3,cueId:'r'+i,start:(i%3)*4,end:(i%3+1)*4,text:'Quote '+i}));
  let calls=0;
  const ask=async prompt=>{
    calls++;
    assert.ok(prompt.includes('SOURCE CUES:'));
    const a=prompt.includes('"assetKey":"one"')?0:3;
    return JSON.stringify({clips:[{from:'c'+a,to:'c'+a,score:99},{from:'c'+(a+1),to:'c'+(a+2),score:75}]});
  };
  const result=await findSourceQuotes(items,'flowers',ask,()=>{},interviewLimits('2','0:08'));
  assert.deepEqual(result.clips.map(c=>c.assetKey),['one','two']);
  assert.equal(calls,2);
  const durationOnly=await findSourceQuotes(items,'flowers',ask,()=>{},interviewLimits('','8'));
  assert.equal(durationOnly.clips.reduce((n,c)=>n+c.out-c.in,0),8);
  const countOnly=await findSourceQuotes(items,'flowers',ask,()=>{},interviewLimits('1',''));
  assert.equal(countOnly.clips.length,1);
  assert.equal(interviewLimits('','1:30').maxTotal,90);
  for(const args of [['',''],['-1',''],['1.2',''],['','0'],['','1:60']])assert.throws(()=>interviewLimits(...args));
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captionsFromSegments,screenQuietOutro} from '../src/subtitle-quality.js';

const profile={maxChars:24,maxDur:5.5,targetCps:7,cjk:true,gapBreak:.32};
const audio=()=>({rms:new Float32Array(600).fill(.05),step:.05,threshold:.012,duration:30});
const split=(segments,words=[],activity=audio(),terms=[])=>captionsFromSegments(segments,words,profile,t=>t,terms,activity).cues;
const body=c=>c.textOverride;

test('Mandarin phrases spanning provider fragments survive with and without word anchors',()=>{
  const raw='有时我们也不得不在深思熟虑后向我们很重视的朋友和伙伴说不或是说一些他们不爱听的话';
  const segments=[{start:0,end:3,text:raw.slice(0,11)},{start:3,end:11,text:raw.slice(11)}];
  const words=[...raw].map((t,i)=>({t,s:i*.25,e:(i+1)*.25}));
  for(const w of [[],words]){
    const cs=split(segments,w);
    assert.equal(cs.map(body).join(''),raw);
    assert.ok(cs.some(c=>body(c).includes('深思熟虑')));
    assert.ok(cs.some(c=>body(c).startsWith('或是')));
    assert.ok(cs.every((c,i)=>c.startOverride<c.endOverride && (!i || cs[i-1].endOverride<=c.startOverride)));
  }
});
test('A break does not leave a connector alone, or cut a protected compound',()=>{
  const sentence='这意味着我们必须对自己的核心利益有着清醒和明确的认识因此更容易受到外来势力的影响';
  const cs=split([{start:1,end:13,text:sentence}]);
  assert.ok(cs.every(c=>body(c)!=='这意味着'));
  for(const term of ['核心利益','外来势力'])assert.ok(cs.some(c=>body(c).includes(term)));
  assert.equal(cs.map(body).join(''),sentence);
});
test('Clip estimates respect segment boundaries and move only within a nearby pause',()=>{
  const segments=[{start:0,end:1.8,text:'大家不需要说'},{start:1.8,end:6.8,text:'看到一则标题很吸引人。'}];
  const activity=audio();
  activity.rms.fill(.001,35,42);
  const cs=split(segments,[],activity);
  assert.equal(cs.length,2);
  assert.ok(Math.abs(cs[0].endOverride-1.925)<.001);
  assert.equal(cs[0].endOverride,cs[1].startOverride);
  assert.ok(cs.every(c=>c.timingEstimated));
  const words=segments.map(({start,end,text})=>({s:start,e:end,t:text}));
  const timed=split(segments,words,activity);
  assert.equal(timed[0].endOverride,1.8);
  assert.equal(timed[1].startOverride,1.8);
});
test('A short music disclaimer is suppressed only at an isolated ending, with raw evidence retained',()=>{
  const activity=audio();
  const speech={start:1,end:17,text:'大家好'};
  const credit={start:28.55,end:29.95,text:'未经许可,不得翻唱或使用'};
  const input=[speech,credit];
  const filtered=screenQuietOutro(input,[],activity);
  assert.deepEqual(filtered.suppressed,[credit]);
  assert.deepEqual(filtered.segments,[speech]);
  for(const other of [[{...speech,end:26},credit],[speech,{...credit,start:24}],[speech,{...credit,text:'大家明天见'}],[speech,{...credit,text:'感谢观看'}]])
    assert.equal(screenQuietOutro(other,[],activity).segments.length,2);
  assert.equal(input.length,2);
});

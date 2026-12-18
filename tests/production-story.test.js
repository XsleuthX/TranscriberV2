import test from 'node:test';
import assert from 'node:assert/strict';
import {captionsFromSegments,reviewCaptionQuality,screenQuietOutro} from '../src/subtitle-quality.js';
import {resolveStoryCard,storyView,changeStory,importedLinks} from '../src/story-tracks.js';
import {scriptBatches,parseScript,scriptPrompt} from '../src/reference-script.js';

const profile={maxChars:24,gapBreak:.32,maxDur:5.5,targetCps:7,cjk:true};
const text=c=>c.textOverride;
const time=c=>({start:c.startOverride,end:c.endOverride});
const cue=(id,startOverride,endOverride,textOverride=id)=>({id,startOverride,endOverride,textOverride});

test('Chinese news clauses are rebalanced across Whisper boundaries without changing speech',()=>{
  const phrases=['大家不需要说','看到一则标题很吸引人','或者是很耸动的新闻','就觉得这一定是真的','有的时候标题越耸动','内容可能越虚假'];
  const raw=phrases.join('');
  const segments=[0,16,32].map((n,i)=>({start:n*.29,end:(i===2?raw.length:n+16)*.29,text:i===2?raw.slice(n):raw.slice(n,n+16)}));
  const built=captionsFromSegments(segments,[],profile);
  assert.deepEqual(built.cues.map(text),phrases);
  const timed=captionsFromSegments([{start:1,end:16,text:raw}],[{t:raw,s:1,e:16}],profile);
  assert.equal(timed.cues.map(text).join(''),raw);
  assert.ok(timed.cues.length>=4 && timed.cues.every(c=>c.timingEstimated));
  assert.equal(time(timed.cues[0]).start,1);
  assert.equal(time(timed.cues.at(-1)).end,16);
});

test('Chinese repeated tails are flagged and a quiet stock ending requires audio evidence',()=>{
  const lines=[cue('a',0,4,'我们需要努力但这并不代表'),cue('b',4,7,'但这并不代表我们要放弃')];
  assert.ok(reviewCaptionQuality(lines,text,time).cues[1].suspect);
  const segments=[{start:0,end:4,text:'最后一句'},{start:9,end:10,text:'未经许可,不得翻唱或使用'}];
  assert.equal(screenQuietOutro(segments,[],null).segments.length,2);
  const activity={rms:new Float32Array(100).fill(.1,0,40),duration:10,threshold:.01,step:.1};
  assert.equal(screenQuietOutro(segments,[],activity).segments.length,1);
  activity.rms[94]=.1;
  assert.equal(screenQuietOutro(segments,[],activity).segments.length,2);
});

const asset={words:[],cues:[cue('a',0,2),cue('b',2,4),cue('c',4,6)],
  cuesB:[cue('b_B',0,1),cue('x_B',1,2.04),cue('y_B',2.04,3),cue('z_B',3,4),cue('end_B',4,6)]};
const card={id:'shot',kind:'cue',assetKey:'one',cueRefs:['b'],sourceCueRefs:['b'],sin:2,sout:4};

test('Import links match millisecond time ranges, never the row number',()=>{
  const other={...asset,cuesB:[]};
  const [split,linked]=importedLinks([cue('t',0,1),cue('u',4,6)],other,'B',time);
  assert.notEqual(split.id,'a_B');
  assert.equal(linked.id,'c_B');
});

test('Legacy ID collision, mismatched tracks, metadata edit and a B-origin card',()=>{
  const rows=[{cards:[card]}];
  const view=storyView(rows,{one:asset},'B',text,time);
  assert.deepEqual(view[0].cards[0].cueRefs,['y','z']);
  const saved=changeStory(rows,view,v=>[{cards:[{...v[0].cards[0],notes:'Cut here'}]}]);
  assert.deepEqual(saved[0].cards[0],{...card,notes:'Cut here'});
  const fromB={...card,cueTrack:'B',cueRefs:['b'],sin:0,sout:1};
  assert.deepEqual(resolveStoryCard(fromB,asset,'A',text,time).cueRefs,['a']);
  assert.equal(resolveStoryCard(card,{...asset,cuesB:[cue('b_B',20,22)]},'B',text,time).missingDialogue,true);
  assert.equal(resolveStoryCard(card,{...asset,cuesB:[]},'B',text,time),card);
});

test('Independent tracks handle merged and split dialogue with manual In/Out',()=>{
  const other={...asset,cuesB:[cue('m_B',0,4),cue('n_B',4,6)]};
  assert.deepEqual(resolveStoryCard(card,other,'B',text,time).cueRefs,['m']);
  assert.deepEqual(resolveStoryCard({...card,cueTrack:'B',cueRefs:['m']},other,'A',text,time).cueRefs,['a','b']);
  const clip={...card,kind:'clip',rangeMode:'manual',sin:3,sout:4};
  assert.deepEqual(resolveStoryCard(clip,asset,'B',text,time).cueRefs,['z']);
});

test('Script batches validate coverage and labels, respect SRT ranges and ignore model links',()=>{
  const items=Array.from({length:29},(_,i)=>i+'\n00:00:04,200 --> 00:00:06,800\nDialogue '+i);
  const batches=scriptBatches(items.join('\n\n'));
  assert.deepEqual(batches.map(b=>b.length),[28,1]);
  assert.ok(scriptPrompt(batches[1],'reconstruct','').includes('Dialogue 28'));
  const make=(through,label)=>JSON.stringify({rows:[{through,cards:[{label,column:'audio',body:'Title',assetKey:'bad',sin:100}]}]});
  const card=parseScript(make(1,'GFX'),batches[1],'reconstruct')[0].cards[0];
  assert.equal(card.assetKey,null);assert.equal(card.sin,4.2);assert.equal(card.sout,6.8);
  assert.equal(card.col,'audio');assert.equal(card.kind,'caption');
  assert.equal(parseScript(make(1,'GFX'),batches[1],'template')[0].cards[0].sin,null);
  assert.throws(()=>parseScript(make(1,'GFX'),batches[0],'reconstruct'));
  assert.throws(()=>parseScript(make(1,'Unknown'),batches[1],'reconstruct'));
});

test('Only a shared phrase at overlapping timestamps is joined, and the cut is marked for review',()=>{
  const repeated='但这并不代表';
  const first={text:'虽然原有的国际秩序已经不复存在 '+repeated,start:275.03,end:280.05};
  const second={text:repeated+'我们需要放弃以',start:278.25,end:281.601};
  const build=(b)=>captionsFromSegments([first,b],[],profile).cues;
  const joined=build(second);
  assert.equal(joined.map(text).join('').split(repeated).length,2);
  assert.ok(joined.some(c=>c.qualityReasons.some(r=>r.includes(repeated))));
  assert.ok(joined.every((c,i)=>!i || c.startOverride>=joined[i-1].endOverride));
  const sequential=build({...second,start:280.05,end:283.4});
  assert.equal(sequential.map(text).join('').split(repeated).length,3);
});

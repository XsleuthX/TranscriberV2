import {test} from 'node:test';
import assert from 'node:assert/strict';
import {librarySources,wireClips,buildStory,parseRuntime,draftRows,sourceSignature,secondsOf} from '../src/story-builder.js';
import {assembleStory} from '../src/story-sequence.js';
import {defaultTracks} from '../src/timeline.js';
import {featureStoryGuide,productionGuidance} from '../src/production-script.js';
const text=c=>c.text,time=c=>c;
const media={
  a:{name:'One',duration:60,clips:[{id:'x',label:'Flower',in:1,out:4,shot:'Interview',notes:'Check name'}],
    cues:[{id:'spoken',start:0,end:5,text:'Original.'},{id:'secret',start:6,end:7,text:'Private'}],
    cuesB:[{id:'zh_B',start:1,end:4,text:'原话'}]},
  b:{name:'Two',duration:10,footageType:'B-Roll',clips:[{id:'x',label:'Bloom',in:0,out:5,shot:'B-Roll',description:'Purple petals',topics:'Garden',shotSize:'Wide'}],
    cues:[{id:'other',start:0,end:5,text:'Background voice'}]}
};
const entries=librarySources(media,'B',text,time);
const settings={style:'Feature story',language:'English',target:9,angle:'Quiet bloom',vo:true,graphics:true,sound:true};
const sample={title:'A day',beats:[
  {title:'Open',clips:['c2'],narration:'Dawn.',graphicType:'Title Card',graphic:'Flowers',soundType:'Music',sound:'Light piano',missing:'Aerial'},
  {title:'Close',clips:['c1'],dialogue:'Spoof',start:88,graphicType:'GFX',graphic:'Morning',edit:'Hold for reaction'}
]};
test('Builder uses reference conventions and only selected evidence, including the chosen subtitle language',async()=>{
  const result=await buildStory(entries,settings,async prompt=>{
    for(const part of [featureStoryGuide,productionGuidance,'Purple petals','Garden','原话','Quiet bloom'])assert.ok(prompt.includes(part));
    for(const part of ['Private','Background voice','Original.'])assert.ok(!prompt.includes(part));
    return JSON.stringify(sample);
  },new AbortController().signal,()=>{});
  const [opening,ending]=result.beats;
  assert.equal(ending.cards[0].libraryClipId,'x');
  assert.equal(ending.cards[0].assetKey,'a');
  assert.equal(ending.cards[0].cueTrack,'B');
  assert.deepEqual(ending.cards[0].cueRefs,['zh']);
  assert.deepEqual(opening.cards[0].cueRefs,[]);
  assert.equal(ending.cards[0].body,'');
  assert.equal(ending.cards[0].sin,1);
  assert.equal(ending.cards[0].sout,4);
  assert.match(ending.cards[0].notes,/Check name/);
  assert.match(opening.cards[0].notes,/Shot needed/);
  assert.deepEqual(opening.cards.map(c=>c.label),['B-Roll','Voice-over','Title Card','Music']);
  assert.equal(secondsOf(opening)+secondsOf(ending),8);
  const sequence=assembleStory(result.beats,defaultTracks(),c=>({cues:media[c.assetKey]?.cuesB||[],words:[],cueTime:time,cueText:text}));
  assert.equal(sequence.duration,8);
  for(const lane of ['V2','INTERVIEW','TITLE','A3','A4','OVL'])assert.ok(sequence.clips.some(c=>c.trackId===lane));
  assert.deepEqual(sequence.clips.filter(c=>c.trackId==='SUB').map(c=>[c.text,c.pin,c.pout]),[['原话',5,8]]);
});
test('Builder rejects unknown, duplicate and overlapping source selections and invalid instructions',()=>{
  const plan=clips=>({title:'Test',beats:[{title:'Beat',clips}]});
  for(const clips of [[],['c0'],['c1','c1'],['x']])assert.throws(()=>draftRows(plan(clips),entries,settings));
  const alt={...entries[0],clip:{...entries[0].clip,id:'y',in:3,out:5}};
  assert.throws(()=>draftRows(plan(['c1','c3']),[...entries,alt],settings),/overlapping/);
  assert.throws(()=>draftRows({...sample,beats:[{...sample.beats[0],graphicType:'Interview'}]},entries,settings));
  assert.ok(draftRows(sample,entries,{}).beats.every(b=>b.cards.length===1));
  assert.notEqual(sourceSignature(entries),sourceSignature(librarySources(media,'A',text,time)));
  assert.equal(wireClips(entries)[0].seconds,3);
  assert.equal(parseRuntime('2:30'),150);
  assert.equal(parseRuntime(''),null);
  assert.throws(()=>parseRuntime('2:70'));
});
test('Builder inspects the tail of large collections and keeps the original IDs through shortlisting',async()=>{
  const list=Array.from({length:70},(_,i)=>({...entries[0],text:'long quote '.repeat(60),clip:{...entries[0].clip,id:'k'+i}}));
  const seen=[];
  const result=await buildStory(list,settings,async prompt=>{
    const batch=JSON.parse(prompt.split('\nCLIPS\n').at(-1));
    if(prompt.includes('Shortlist up to')){
      seen.push(...batch.map(c=>c.id));
      return JSON.stringify({selected:[batch.at(-1).id]});
    }
    return JSON.stringify({title:'Closing',beats:[{title:'Last',clips:['c70']}]});
  },new AbortController().signal,()=>{});
  assert.equal(seen.length,70);
  assert.equal(result.beats[0].cards[0].libraryClipId,'k69');
});
test('Builder stops on cancellation, invalid JSON or an empty answer',async()=>{
  const run=(ask,signal=new AbortController().signal)=>buildStory(entries,settings,ask,signal,()=>{});
  const c=new AbortController();
  await assert.rejects(run(async()=>{c.abort();return JSON.stringify(sample);},c.signal),{name:'AbortError'});
  await assert.rejects(run(async()=>'{'),/Incomplete/);
  await assert.rejects(run(async()=>'{}'),/No usable/);
});

function archive(count,description){
  const asset={name:'Feature.mp4',duration:count*2.3-.002,footageType:'Archive',cues:[],clips:
    Array.from({length:count},(_,i)=>({id:'log'+i,in:i*2.3,out:(i+1)*2.3,shot:'Archive',label:'Scene '+i,description}))};
  return librarySources({source:asset},'A',text,time);
}
test('157 logged archive cuts stay together on Luna with a 180 second brief',async()=>{
  const list=archive(157,'A cutaway in the garden. '.repeat(7));
  const before=list.at(-1).asset.clips.at(-1).out;
  assert.ok(list.every(e=>e.valid));
  assert.equal(list.at(-1).clip.out,list.at(-1).asset.duration);
  assert.equal(list.at(-1).asset.clips.at(-1).out,before);
  const invalid={...list[0].asset,duration:before-1};
  assert.equal(librarySources({invalid},'A',text,time).at(-1).valid,false);
  let calls=0;
  const result=await buildStory(list,{...settings,model:'gpt-6-luna',target:180},async prompt=>{
    calls++;
    assert.ok(!prompt.includes('Shortlist up to'));
    const choices=JSON.parse(prompt.split('\nCLIPS\n').at(-1));
    assert.equal(choices.length,157);
    assert.match(prompt,/180\.00 seconds/);
    return JSON.stringify({title:'Three minutes',beats:[{title:'Intro',clips:choices.slice(0,77).map(c=>c.id)},{title:'End',clips:['c157']}]});
  },new AbortController().signal,()=>{});
  assert.equal(calls,1);
  assert.equal(result.beats[1].cards[0].libraryClipId,'log156');
  assert.ok(Math.abs(result.beats.reduce((s,b)=>s+secondsOf(b),0)-180)<1);
});
test('Larger selections tolerate noisy rankings without accepting IDs outside the eligible pool',async()=>{
  const list=archive(300,'A visual description. '.repeat(9));
  let batches=0,finalCalls=0;
  const result=await buildStory(list,{...settings,target:180,model:'gpt-6-luna'},async prompt=>{
    const batch=JSON.parse(prompt.split('\nCLIPS\n').at(-1));
    if(prompt.includes('Shortlist up to')){
      batches++;
      if(batches===1)return 'invalid JSON';
      if(batches===2)return JSON.stringify([{id:batch[1].id},'c1',batch[1].id,' made-up ']);
      if(batches===3)return JSON.stringify({selected:batch.map(c=>c.id)});
      return JSON.stringify({selected:['c1']});
    }
    finalCalls++;
    assert.ok(batch.reduce((n,c)=>n+c.seconds,0)>=180);
    assert.equal(new Set(batch.map(c=>c.id)).size,batch.length);
    assert.ok(batch.every(c=>/^c\d+$/.test(c.id)&&Number(c.id.slice(1))<=300));
    assert.ok(JSON.stringify(batch).length<=96000);
    return JSON.stringify({title:'Archive',beats:[{title:'Closing',clips:[batch.at(-1).id]}]});
  },new AbortController().signal,()=>{});
  assert.ok(batches>3);
  assert.equal(finalCalls,1);
  assert.match(result.notice,/local clip selection/);
  await assert.rejects(buildStory(list.slice(0,3),settings,async()=>JSON.stringify({title:'A',beats:[{title:'Unknown',clips:['c4']}]}),new AbortController().signal,()=>{}),/outside/);
});
test('Shortlist transport errors stop promptly without extra requests',async()=>{
  let calls=0;
  await assert.rejects(buildStory(archive(157,'Scene'),settings,async()=>{calls++;throw Error('Rate limit');},new AbortController().signal,()=>{}),/Rate limit/);
  assert.equal(calls,1);
});

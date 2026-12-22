import {test} from 'node:test';
import assert from 'node:assert/strict';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import {compile} from '../src/director-vm.js';
import {duo} from '../src/duo.js';
import {maxBrief,repairPrompt,planPrompt,storyboard,blankPlan,ranges,readDirectors,codePrompt,validatePlan} from '../src/director.js';
import {exportProjectJSON,importProjectJSON} from '../src/project-json.js';
import {defaultTracks} from '../src/timeline.js';

test('Long briefs reach planning, code generation and saved versions with the ending intact',()=>{
  const p=blankPlan('a'.repeat(maxBrief-5)+'Final');
  assert.match(planPrompt(p),/Final$/);
  assert.match(codePrompt(p),/Final/);
  assert.equal(readDirectors([{name:'Long brief',id:'test',versions:[p],approved:0}])[0].versions[0].brief,p.brief);
  assert.throws(()=>validatePlan({...p,brief:p.brief+'!'}),/Creative brief exceeds/);
});

test('Creative code errors identify the original scene or override line for repair',async()=>{
  const p=blankPlan('Unfold',1);
  p.code='const x=2;\nadd("box","Panel",{p});';
  await assert.rejects(compile(p,variant),/Scene line 2 .*'p' is not defined/);
  const repair=repairPrompt(codePrompt(p),p.code,"'p' is not defined",null);
  assert.ok(repair.includes("Unfold")&&repair.includes("'p' is not defined")&&repair.includes('{p}'));
  p.code='add("box","Panel",{p:[0,0,0]});';
  p.edits=[{id:'Panel',shot:null,code:'const x=1;\nreturn {p};'}];
  await assert.rejects(compile(p,variant),/Override 1 line 2 .*'p' is not defined/);
  p.edits[0].code='return {p:[0,0,1]};';
  assert.equal((await compile(p,variant)).length,25);
});

test('Phone Duo produces 375 frames, two assemblies and a camera arc',async()=>{
  const p=duo(),frames=await compile(p,variant);
  assert.equal(frames.length,375);
  assert.deepEqual(ranges(p.shots).map(s=>s.start),[0,3,6,10,12]);
  const find=(i,id)=>frames[i].find(o=>o.id===id);
  assert.equal(find(100,'Glass display').parent,'Blue handset');
  assert.notDeepEqual(find(0,'Camera').p,find(190,'Camera').p);
  assert.equal(find(0,'Camera').opacity,0);
  assert.equal(find(374,'Camera').opacity,0);
  assert.equal(find(330,'Tagline').opacity,1);
});

test('Storyboard uses target duration and keeps overrides local to their object or shot',async()=>{
  const p=storyboard(JSON.stringify({shots:['A','B'].map(title=>({title,action:'turn',seconds:8}))}),blankPlan('Ad',2));
  assert.deepEqual(p.shots.map(s=>s.seconds),[1,1]);
  p.code='add("box","Box",{s:t+1});add("sphere","Ball",{s:1})';
  p.edits=[{id:'Ball',shot:null,code:'return {s:2,id:"Other"}'},{id:'',shot:1,code:'return {opacity:u}'}];
  const f=await compile(p,variant);
  assert.equal(f[0][0].s,1);
  assert.equal(f[0][1].s,2);
  assert.equal(f[24][1].opacity,undefined);
  assert.equal(f[25][1].opacity,0);
  assert.equal(f[44][1].id,'Ball');
  assert.throws(()=>validatePlan({...p,duration:5}),/add up/);
});

test('Scene VM has no browser or server APIs and rejects invalid graphs',async()=>{
  const run=code=>compile({...blankPlan('',1),code},variant);
  await run('if([typeof fetch,typeof window,typeof document,typeof process,typeof require,typeof postMessage].some(t=>t!=="undefined"))throw Error("Host access");add("group","Scene");');
  await assert.rejects(run('add("group","A",{parent:"B"});add("group","B",{parent:"A"})'),/parent/);
  await assert.rejects(run('add("iframe","Frame")'),/Invalid type/);
  await assert.rejects(run('add("image","Brand",{asset:"missing"})'),/Brand .*asset = missing.*linked image ID/);
  await assert.rejects(run('for(let i=0;i<121;i++)add("box","A"+i)'),/120 objects/);
});

test('CSS alpha multiplies animated opacity once on all six generated wallpaper layers',async()=>{
  const code=`for(let i=0;i<3;i++)for(const side of ["Left","Right"]){
    add("plane",side+" Wallpaper Wave "+i,{color:"#4a81c991",opacity:clamp((t-2)/4)*.15});
  }`;
  const f=await compile({...blankPlan(),code},variant);
  assert.equal(f.length,375);
  for(const frame of f)assert.equal(frame.length,6);
  for(const o of f[0])assert.equal(o.opacity,0);
  for(const o of f[160]){
    assert.equal(o.color,"#4a81c9");
    assert.ok(Math.abs(o.opacity-.15*145/255)<1e-10);
  }
  const short=(await compile({...blankPlan('',1),code:'add("text","Tag",{text:"A",color:"#abcd"});add("group","Blue",{color:"#05f"});add("box","Opaque",{color:"#AaBBcC"});'},variant))[0];
  assert.equal(short[0].color,'#aabbcc');
  assert.equal(short[0].opacity,221/255);
  assert.equal(short[1].color,'#0055ff');
  assert.equal(short[2].color,'#AaBBcC');
  assert.equal(short[2].opacity,undefined);
});

test('Invalid animation properties show frame, object, property, bad value and required format',async()=>{
  const run=code=>compile({...blankPlan('',1),code},variant);
  await assert.rejects(run('add("plane","Wave",{color:t<.4?"#fff":"#aaaaa"})'),/Frame 11 .*Wave .*color = #aaaaa.*#RRGGBB/);
  await assert.rejects(run('add("plane","Wave",{opacity:2,color:"#0000"})'),/opacity = 2.*0 to 1/);
  await assert.rejects(run('add("box","Frame",{radius:t})'),/Frame 2 .*radius changed/);
  await assert.rejects(run('add("box","Frame",{p:[1,2]})'),/p = .1,2.*x,y,z/);
  assert.match(repairPrompt("brief","code","error",null,true),/same error/);
});

test('Version selection survives project JSON and the prompt limits conversation history',()=>{
  const p=duo();
  p.chat=Array.from({length:8},(_,i)=>({target:'Whole scene',prompt:'Request '+i}));
  const prod={id:'demo',name:p.title,versions:[p],approved:1};
  const doc=importProjectJSON(exportProjectJSON({media:{},rows:[],rules:{},mtl:{tracks:defaultTracks(),clips:[],markers:[],directorProjects:[prod]}}));
  assert.deepEqual(readDirectors(doc.mtl.directorProjects),[prod]);
  assert.doesNotMatch(codePrompt(p),/Request 4/);
  assert.match(codePrompt(p),/Request 5/);
});

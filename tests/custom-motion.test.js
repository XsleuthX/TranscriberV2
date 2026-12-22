import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaults,readProjects} from '../src/motion.js';
import {layer,validateLayers,customReply,customBrief,recentTurns} from '../src/custom-motion.js';
import {pose} from '../src/custom-paint.js';
import {exportProjectJSON,importProjectJSON} from '../src/project-json.js';
import {defaultTracks} from '../src/timeline.js';

const original=defaults('custom');
const scene=customReply(JSON.stringify({settings:{duration:3.127,background:'#062333'},add:[
  {type:'text',id:'name',name:'名字',text:'Lotus'},
  {type:'ellipse',id:'sun',name:'Sun',x:12,y:66,keys:[{at:50,y:24}]}
]}),original).spec;

test('Conversations can answer a question or update one element without replacing the rest',()=>{
  const answer=customReply('{"reply":"Try a larger label."}',scene,'name');
  assert.equal(answer.spec,scene);assert.equal(answer.advice,true);
  const {spec}=customReply('{"changes":{"text":"荷花","color":"#2ac6ab"}}',scene,'name');
  assert.equal(spec.layers[0].text,'荷花');
  assert.equal(spec.layers[1],scene.layers[1]);
  assert.equal(spec.duration,3.12);assert.equal(scene.layers[0].text,'Lotus');
  assert.equal(original.layers.length,0);
});
test('Reject edits outside the selection and malformed or executable data without partial changes',()=>{
  const before=JSON.stringify(scene);
  for(const obj of [{settings:{duration:5}},{changes:{id:'sun'}},{changes:{type:'line'}},{edit:[]},{changes:{w:0}},
    {changes:{__html:'invalid'}},{changes:{keys:[{at:50,x:2},{at:20,x:3}]}},{changes:{color:'url(https://example.org)'}}])
    assert.throws(()=>customReply(JSON.stringify(obj),scene,'name'));
  for(const obj of [{add:[{id:'sun',type:'box'}]},{order:['sun','sun']},{remove:['missing']},{settings:{duration:50}},
    {edit:[{id:'name',text:'changed'},{id:'sun',keys:[{at:1,z:4}]}]},{add:[{type:'polygon',id:'a',points:[]}]}])
    assert.throws(()=>customReply(JSON.stringify(obj),scene));
  assert.throws(()=>validateLayers(Array.from({length:33},(_,i)=>({id:String(i),type:'text'}))));
  assert.equal(JSON.stringify(scene),before);
});
test('Layer movement and hit testing share the same keyframes and visibility window',()=>{
  const moving=layer({...scene.layers[1],enter:'none',start:20,end:80});
  assert.equal(pose(moving,10,100,100),null);
  assert.equal(pose(moving,20,100,100).y,66);
  assert.equal(pose(moving,35,100,100).y,45);
  assert.equal(pose(moving,50,100,100).y,24);
  assert.equal(pose(moving,100,100,100),null);
});
test('Whole-scene edits add, remove, update and reorder layers atomically',()=>{
  const {spec}=customReply(JSON.stringify({settings:{transparent:true},edit:[{id:'sun',x:41}],remove:['name'],
    add:[{type:'curve',id:'path',points:[[0,100],[50,0],[100,50]]}],order:['path','sun']}),scene);
  assert.equal(spec.transparent,true);
  assert.deepEqual(spec.layers.map(x=>x.id),['path','sun']);
  assert.equal(spec.layers[1].x,41);
});
test('Project JSON preserves custom scenes and bounded conversation, omitting media and stale messages from requests',()=>{
  const turns=Array.from({length:20},(_,i)=>({request:'turn-'+i+'!',reply:'Updated.',target:'Whole scene'}));
  const project={id:'custom',name:'Test',versions:[{spec:scene,prompt:'Translate',parent:0,turns:recentTurns(turns)}],approved:1};
  const doc=importProjectJSON(exportProjectJSON({media:{},rows:[],rules:{},mtl:{tracks:defaultTracks(),clips:[],markers:[],motionProjects:[project]}}));
  const saved=readProjects(doc.mtl.motionProjects)[0];
  assert.deepEqual(saved.versions[0].spec,scene);
  assert.equal(saved.versions[0].turns.length,12);
  const prompt=customBrief({...scene,imageKey:'secret-file'},'name',turns,'Change the colour');
  assert.ok(!prompt.includes('turn-14!')&&!prompt.includes('secret-file'));
  assert.ok(prompt.includes('turn-15!')&&prompt.includes('turn-19!'));
});

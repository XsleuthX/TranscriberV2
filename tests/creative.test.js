import {test} from 'node:test';
import assert from 'node:assert/strict';
import {continuation,readFilms,validate,filmCode,creativePrompt,checkpoints,controls,templateOf,variants,withTurn,startPlan} from '../src/creative.js';
import {phoneStudy,example,lowerThird} from '../src/creative-examples.js';
import {exportProjectJSON,importProjectJSON} from '../src/project-json.js';
import {defaultTracks} from '../src/timeline.js';
test('Native scripts survive project JSON as text, with approval and fixed template controls',()=>{
  const p=phoneStudy();
  p.params={title:'Demo',speed:2};
  const template=templateOf(p,['title']);
  const prod={id:'master',name:'Test',versions:[template],approved:1,master:true};
  const doc=importProjectJSON(exportProjectJSON({media:{},rows:[],rules:{},mtl:{tracks:defaultTracks(),clips:[],markers:[],creativeFilms:[prod]}}));
  assert.deepEqual(readFilms(doc.mtl.creativeFilms),[prod]);
  assert.deepEqual(readFilms([{...prod,approved:2}]),[]);
  assert.throws(()=>templateOf(p,['unknown']));
  assert.throws(()=>controls({deep:{foo:1}}));
  assert.throws(()=>controls({constructor:'x'}));
  assert.throws(()=>validate({...p,duration:0}));
});
test('Template variations preserve source, hidden values and master',()=>{
  const p=lowerThird();p.params={name:'First',color:'#80c0f0',count:3};
  const t=templateOf(p,['name','color']);
  const list=variants(t,'name','Alice\n\n陈明');
  assert.equal(list.length,2);
  assert.equal(list[1].params.name,'陈明');
  assert.equal(list[1].params.count,3);
  assert.equal(list[0].code,t.code);
  assert.equal(t.params.name,'First');
  assert.throws(()=>variants(t,'count','3'));
  assert.throws(()=>variants(t,'color','text'));
  assert.throws(()=>variants(t,'name','a\n'.repeat(13)));
});
test('Planning keeps recent feedback and exact version source; visual review uses ordered timestamps',()=>{
  let p=example();
  for(let i=0;i<14;i++)p=withTurn(p,'You','turn-'+i+'!');
  assert.equal(p.history.length,10);
  const request=creativePrompt(p,'review','contrast',null,['Reference asset1','Render at 1.50s']);
  assert.ok(request.includes(p.code)&&request.includes('turn-13!')&&!request.includes('turn-9!'));
  assert.match(request,/Render at 1.50s/);
  assert.equal(filmCode('```jsx\n'+p.code+'\n```'),p.code);
  assert.deepEqual(checkpoints(p),[12,37,62,87,112,137,162,187]);
  assert.equal(startPlan({body:'test',sin:1,sout:5}).duration,4);
});

test('Truncated code resumes at the last complete line, leaving the partial draft intact',()=>{
  const first='export const defaults={name:"News"};\nexport function Scene(){\n';
  const draft=first+'return <incom';
  const tail='return <div/>;}';
  assert.equal(continuation(draft,tail),first+tail);
  assert.equal(continuation(draft,first+tail),first+tail);
  assert.equal(continuation('one incomplete line',tail),tail);
  const prompt=creativePrompt(example(),'continue','',{code:draft});
  assert.ok(prompt.endsWith(first));
  assert.equal(filmCode('x'.repeat(50000)).length,50000);
});

test('Canvas persists image order, focus and timing through project and template saves',async()=>{
  const {filmRate,withScore}=await import('../src/creative.js');
  const p={...startPlan(),mode:'Canvas',code:'export function draw({ctx}){}',params:{title:'Hello'},soundtrack:true,
    assets:[{name:'Home.png',id:'asset2',focus:[.22,.35]},{name:'Details.png',id:'asset1',role:'Overview'}]};
  assert.equal(filmRate(p),60);assert.equal(filmRate(startPlan()),25);
  assert.ok(withScore(p));assert.ok(!withScore({...p,transparent:true}));assert.ok(!withScore({...p,duration:6}));
  assert.deepEqual(checkpoints(p),[56,168,281,393,506,618,731,843]);
  assert.throws(()=>validate({...p,canvasFps:120}));
  assert.throws(()=>validate({...p,assets:[p.assets[0],p.assets[0]]}));
  assert.throws(()=>validate({...p,assets:[{...p.assets[0],focus:[.4,7]}]}));
  const prod={id:'film',name:'Screens',versions:[templateOf(p,['title'])],approved:1,master:true};
  const saved=importProjectJSON(exportProjectJSON({media:{},rows:[],rules:{},mtl:{tracks:defaultTracks(),clips:[],markers:[],creativeFilms:[prod]}}));
  assert.deepEqual(readFilms(saved.mtl.creativeFilms),[prod]);
  assert.equal(variants(prod.versions[0],'title','A')[0].mode,'Canvas');
});
test('Canvas prompts include the drawing API, timing and revision source',()=>{
  const p={...startPlan(),mode:'Canvas',canvasFps:30,code:'export function draw({ctx}){}'};
  for(const action of ['write','expose','repair','continue']){
    const prompt=creativePrompt(p,action,'Make it blue',{code:'export function draw({ctx}){\n...'});
    assert.match(prompt,/motion.screen/);assert.ok(prompt.includes('export function draw('));assert.match(prompt,/"fps":30/);
    assert.ok(!prompt.includes('export function Scene'));
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {excerpt,sourceIndex,insertCards,makeLibraryCard,validRange,windows,visualMatches} from '../src/clip-library.js';
import {assembleStory} from '../src/story-sequence.js';
import {findSourceQuotes} from '../src/clip-search.js';
const text=c=>c.text,time=c=>c;
const asset={duration:15,cues:[],words:[{sp:'S3'}],cuesB:[
  {id:'a_B',start:0,end:2,text:'Before'},
  {id:'b_B',start:2,end:4,text:'火车',ws:0},
  {id:'c_B',start:4,end:7,text:'站台'},
  {id:'d_B',start:7,end:9,text:'After'}
]};
const index=sourceIndex(asset,'A',text,time);
test('library preserves source, B links and exact limits into Multi-Timeline',()=>{
  const clip={id:'x',in:2.5,out:6,shot:'B-Roll',notes:'platform',label:'Station'};
  const card=makeLibraryCard({clip,key:'other',index});
  assert.deepEqual(card.cueRefs,['b','c']);
  assert.equal(card.cueTrack,'B');
  assert.deepEqual(excerpt(index,clip).speakers,['Speaker 3']);
  const rows=insertCards([], [card], 'new');
  const built=assembleStory(rows,[],()=>({key:'other',words:asset.words,cues:asset.cuesB,cueText:text,cueTime:time}));
  assert.ok(built.clips.some(c=>c.trackId==='V2'&&c.assetKey==='other'&&c.sin===2.5&&c.sout===6));
  assert.deepEqual(built.clips.filter(c=>c.trackId==='SUB').map(c=>[c.text,c.sin,c.sout]),[['火车',2.5,4],['站台',4,6]]);
  assert.deepEqual(excerpt(index,{in:2,out:4}).cueRefs,['b']);
  assert.deepEqual(excerpt(index,{in:10,out:13}).cueRefs,[]);
});
test('only numbered rows accept clips, and invalid ranges are rejected',()=>{
  const rows=[{id:'section',cards:[],isSection:true},{id:'band',cards:[],band:'music'},{id:'valid',cards:[]}];
  for(const id of ['section','band','missing'])assert.equal(insertCards(rows,[{}],id),rows);
  assert.equal(insertCards(rows,[{},{}],'valid')[2].cards.length,2);
  assert.equal(insertCards(rows,[{},{}],'new').length,5);
  for(const clip of [{in:-1,out:1},{in:3,out:2},{in:1,out:16},{in:'',out:3}])assert.equal(validRange(clip,15),false);
});
test('visual IDs resolve only to sampled source windows',()=>{
  const frames=windows(2,130,5,1);
  assert.deepEqual(frames.map(c=>[c.in,c.out]),[[122,127],[127,130]]);
  const matches=visualMatches(JSON.stringify({matches:[{id:'frame25',title:'Water',tags:['Pond'],out:555},
    {id:'frame25',title:'Duplicate'},{id:'missing',title:'Unknown'}]}),frames);
  assert.equal(matches.length,1);
  assert.equal(matches[0].out,130);
  assert.equal(matches[0].shot,'B-Roll');
});
test('same timestamps on different cameras never suppress valid quotes',async()=>{
  const items=['cam1','cam2'].map((key,i)=>({id:'c'+i,index:0,cueId:'a',assetKey:key,text:'hello',start:1,end:5}));
  const result=await findSourceQuotes(items,'',async prompt=>{
    const id=prompt.includes('cam1')?'c0':'c1';
    return JSON.stringify({clips:[{from:id,to:id}]});
  });
  assert.deepEqual(result.clips.map(c=>c.assetKey),['cam1','cam2']);
});

test('visual search forwards bounded JPEG samples, never remote image links',async t=>{
  const {createAppServer}=await import('../server/app.js');
  const {once}=await import('node:events');
  let requests=0;
  const server=createAppServer({OPENAI_API_KEY:'test'},{providers:{fetch:async(url,options)=>{
    requests++;
    const body=JSON.parse(options.body);
    assert.equal(body.messages[0].content[2].image_url.url,'data:image/jpeg;base64,ABCD');
    assert.equal(body.messages[0].content[1].text,'frame1');
    return Response.json({choices:[{message:{content:'{"matches":[]}'}}]});
  }}});
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const send=image=>fetch('http://127.0.0.1:'+server.address().port+'/api/ai',{method:'POST',
    headers:{'x-ai-provider':'openai','x-ai-model':'gpt-4.1-mini','content-type':'application/json'},
    body:JSON.stringify({messages:[{role:'user',content:'Station'}],frames:[{id:'frame1',image}]})});
  assert.equal((await send('https://invalid.example/')).status,400);
  assert.equal((await send('data:image/jpeg;base64,ABCD')).status,200);
  assert.equal(requests,1);
});

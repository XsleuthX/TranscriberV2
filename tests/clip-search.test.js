import test from 'node:test';
import assert from 'node:assert/strict';
import { findSourceQuotes } from '../src/clip-search.js';

const cues = n => Array.from({ length:n }, (_,i) => ({
  id:'c'+(i+1), assetKey:'one', index:i, cueId:'original'+i, text:'Sentence '+i+'.',
  start:i*5, end:(i+1)*5
}));
const bounds = values => JSON.stringify({minCount:null,maxCount:null,minSeconds:null,maxSeconds:null,minTotal:null,maxTotal:null,...values});
const reply = clips => JSON.stringify({clips});
const quote = (a,b=a,score=90) => ({from:'c'+a,to:'c'+b,score});

test('continues after a short provider reply and meets a global count above ten', async () => {
  let passage = 0;
  const found = await findSourceQuotes(cues(30),'Fifteen five-second quotes',async prompt => {
    if (prompt.startsWith('Interpret')) return bounds({minCount:15,maxCount:15,minSeconds:5,maxSeconds:5});
    const first = passage++ * 8 + 1;
    return reply(Array.from({length:8},(_,i)=>quote(first+i)));
  });
  assert.equal(found.clips.length,15);
  assert.equal(found.note,'');
  assert.equal(passage,2);
  assert.ok(found.clips.every((c,i)=>c.in===i*5 && c.out-c.in===5));
});

test('preserves a continuous 135-second quote spanning a passage boundary', async () => {
  const found = await findSourceQuotes(cues(90),'One 135-second quote', async prompt => {
    if (prompt.startsWith('Interpret')) return bounds({minCount:1,maxCount:1,minSeconds:135,maxSeconds:135});
    return reply(prompt.includes('start inside c1 through') ? [quote(39,65)] : []);
  });
  assert.equal(found.clips[0].cueRefs.length,27);
  assert.equal(found.clips[0].out-found.clips[0].in,135);
});

test('filters invalid durations, duplicates and unknown ranges, reports a shortfall', async () => {
  const found = await findSourceQuotes(cues(6),'Four ten-second clips', async prompt =>
    prompt.startsWith('Interpret') ? bounds({minCount:4,maxCount:4,minSeconds:10,maxSeconds:10}) :
      reply([quote(1),quote(1,2),quote(1,2),quote(6,9),quote(2,3)]));
  assert.equal(found.clips.length,1);
  assert.match(found.note,/1 of 4/);
});

test('prefers a feasible count over one broad overlapping quote, applies total runtime once', async () => {
  const found = await findSourceQuotes(cues(45),'Two clips totalling at most ten seconds', async prompt =>
    prompt.startsWith('Interpret') ? bounds({minCount:2,maxCount:2,maxTotal:10}) :
      reply(prompt.includes('start inside c1 through') ? [quote(1,2,99),quote(1,1,95)] : [quote(42,42,98)]));
  assert.deepEqual(found.clips.map(p=>p.in),[0,205]);
});
test('a 30 minute podcast runtime is filled across the source with one first pass', async () => {
  const source = cues(360);
  const passages = new Set();
  const brief = 'Find me the best quotes in the video, so that they can be pulled into a timeline that can be produced into a 30 minute podcast video.';
  const found = await findSourceQuotes(source,brief,async prompt => {
    if (prompt.startsWith('Interpret')) {
      assert.ok(prompt.includes(brief));
      return bounds({minTotal:1800,maxTotal:1800});
    }
    const batch = JSON.parse(prompt.split('SOURCE CUES:\n')[1].split('\nEditor brief:')[0]);
    assert.ok(!passages.has(batch[0].id),'should read all passages before asking for more');
    passages.add(batch[0].id);
    return reply([{from:batch[0].id,to:batch.at(-1).id,label:'Selected quote'}]);
  });
  assert.ok(passages.size>1);
  assert.equal(found.note,'');
  assert.equal(found.clips.reduce((sum,c)=>sum+c.out-c.in,0),1800);
});

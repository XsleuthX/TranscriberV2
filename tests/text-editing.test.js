import test from 'node:test';
import assert from 'node:assert/strict';
import { alignScriptLines, alignmentLines, englishScript, recognitionWords } from '../src/script-alignment.js';
import { replaceText, replaceTimedWords, textMatches, timedText } from '../src/text-replace.js';
const heard = (t, s, e) => ({ t, s, e, sp: 'S1' });

test('alignment keeps every input line and uses its own acoustic timestamps', () => {
  const lines = ['  Hello, world!  ', 'Second line.', 'Hello world again.'];
  const result = alignScriptLines(lines, [heard('Hello world', 1, 2), heard('Second', 7, 7.5), heard('line', 7.5, 8), heard('Hello', 12, 12.3), heard('world', 12.3, 12.6), heard('again', 12.6, 13)]);
  assert.deepEqual(result.cues.map(c => c.textOverride), lines);
  assert.deepEqual(result.cues.map(c => [c.startOverride, c.endOverride]), [[1, 2], [7, 8], [12, 13]]);
  assert.equal(result.estimatedLines, 0); assert.equal(result.matched, 7);
});
test('CJK alignment reconciles multi-character Whisper tokens and punctuation', () => {
  const lines = ['你好，世界！', '第二句。', '第三句！'];
  const result = alignScriptLines(lines, [heard('你好', 0, 1), heard('世界', 1, 2), heard('第二句', 5, 6.5), heard('第三句', 9, 10.5)]);
  assert.deepEqual(result.cues.map(c => c.textOverride), lines);
  assert.deepEqual(result.cues.map(c => [c.startOverride, c.endOverride]), [[0, 2], [5, 6.5], [9, 10.5]]);
  assert.equal(result.estimatedLines, 0);
});
test('missing words are flagged as estimates, unrelated scripts fail without invented alignment', () => {
  const result = alignScriptLines(['Hello corrected world.', 'Next line.'], [heard('Hello', 1, 1.4), heard('world', 2, 2.6), heard('Next', 4, 4.5), heard('line', 4.5, 5)]);
  assert.equal(result.estimatedLines, 1); assert.equal(result.cues[1].startOverride, 4);
  assert.ok(result.words.every(w => Number.isFinite(w.s) && w.e > w.s));
  assert.throws(() => alignScriptLines(['Unrelated script.'], [heard('Different speech', 0, 1)]), /does not match/);
});
test('punctuation/hyphen differences and overlapping provider times remain readable and ordered', () => {
  const result = alignScriptLines(['End-of-line.', '你好，世界！'], [heard('End of line', 0, 1), heard('你', 3, 3.5), heard('好', 3.4, 4), heard('世界', 4, 5)]);
  assert.deepEqual(result.cues.map(c => c.textOverride), ['End-of-line.', '你好，世界！']);
  assert.equal(result.matched, 7); assert.equal(result.estimatedLines, 1);
  assert.ok(result.words.every((w, i, all) => w.e > w.s && (!i || w.s >= all[i - 1].e)));
  assert.ok(result.words.some(w => w.t.includes('，')));
});
test('long scripts align without a quadratic recording-sized allocation', () => {
  const input = Array.from({ length: 6000 }, (_, i) => `word${i}.`);
  const result = alignScriptLines(input, input.map((t, i) => heard(t, i * .4, i * .4 + .3)));
  assert.equal(result.matched, 6000); assert.equal(result.cues.at(-1).startOverride, 5999 * .4);
});
test('find/replace is literal, case selectable and supports punctuation, deletion and dollar text', () => {
  assert.equal(textMatches('A.b a.b a?b', 'a.b').length, 2);
  assert.equal(textMatches('A.b a.b', 'a.b', true).length, 1);
  assert.equal(replaceText('a.b a.b', 'a.b', '$&', false).text, '$& $&');
  assert.equal(replaceText('foo foo', 'foo', '', false, 1).text, 'foo ');
});
test('transcript replacements inherit timing and preserve unaffected word anchors', () => {
  const words = [heard('Bad', 0, .5), heard('word,', .7, 1.3), heard('ends.', 2, 2.7)].map((w, i) => ({ ...w, i }));
  const result = replaceTimedWords(words, 'bad word,', 'Better phrase.');
  assert.equal(result.count, 1); assert.equal(timedText(result.words).text, 'Better phrase. ends.');
  assert.deepEqual([result.words.at(-1).s, result.words.at(-1).e], [2, 2.7]);
  assert.ok(result.words.slice(0, -1).every(w => w.s >= 0 && w.e <= 1.3));
  assert.equal(replaceTimedWords(words, 'word,', '').words.length, 2);
  const cjk = replaceTimedWords([heard('你', 0, .5), heard('好', .5, 1)], '你好', '您好');
  assert.equal(timedText(cjk.words).text, '您好');
});
test('replace supports recording-sized transcripts without exceeding argument limits', () => {
  const words = Array.from({ length: 20000 }, (_, i) => ({ ...heard(`word${i}`, i * .3, i * .3 + .25), i }));
  const result = replaceTimedWords(words, 'word19999', 'last');
  assert.equal(result.words.length, 20000); assert.equal(result.words.at(-1).t, 'last');
  assert.equal(result.words.at(-1).s, words.at(-1).s);
});

test('missing lines cannot collapse into an 8 ms gap or fill an empty pause',()=>{
  const lines=['Before', ...Array.from({length:10},(_,i)=>'missing '+i),'After'];
  for(const start of [1.008,17]) {
    assert.throws(()=>alignScriptLines(lines,[heard('Before',0,1),heard('After',start,start+1)]),/Insufficient speech for lines 2–11/);
  }
});
test('unmatched edges stay with their own phrase across long pauses',()=>{
  const result=alignScriptLines(['Our first sentence ends','The second sentence begins'],
    [heard('Our first sentence',0,1),heard('second sentence begins',15,16)]);
  assert.ok(result.cues[0].endOverride<2 && result.cues[1].startOverride>14);
  assert.equal(result.reviewLines,2);
});
test('spoken number variants and repeated phrases keep the correct order',()=>{
  const result=alignScriptLines(['We need two more','We need 3 more','第八集'],
    [heard('We need 2 more',1,2),heard('We need three more',7,8),heard('第8集',11,12)]);
  assert.deepEqual(result.cues.map(c=>c.startOverride),[1,7,11]);
  assert.equal(result.matched,11);
});
test('audio latency needs consistent pause evidence and preserves source objects',()=>{
  const heardWords=Array.from({length:15},(_,i)=>heard('word'+i,i*2+1,i*2+2));
  const lines=heardWords.map(w=>w.t);
  const rms=new Float32Array(640);
  heardWords.forEach(w=>rms.fill(1,20*w.s+6,20*w.e+6));
  const activity={step:.05,threshold:.5,duration:32,rms};
  const result=alignScriptLines(lines,heardWords,{activity});
  assert.ok(Math.abs(result.shift-.3)<1e-6);
  assert.equal(heardWords[0].s,1);
  assert.equal(result.cues[0].startOverride,1.3);
  rms.fill(1);
  assert.equal(alignScriptLines(lines,heardWords,{activity}).shift,0);
});

test('alignment reads pasted timed captions without speaking IDs or timestamps',()=>{
  const blocks='1\r\n00:00:01,000 --> 00:00:03,000\r\nOne\nline\r\n\r\n2\n00:00:04,000 --> 00:00:06,000\nNext';
  assert.deepEqual(alignmentLines(blocks),['One\nline','Next']);
  assert.deepEqual(alignmentLines('WEBVTT\n\n00:00.000 --> 00:02.000\n你好'),['你好']);
  assert.deepEqual(alignmentLines('  hello  \n\n2026'),['  hello  ','2026']);
  assert.throws(()=>alignmentLines(blocks.replace('\r\n\r\n','\r\n')),/blank line/);
  assert.equal(englishScript(['We will have the data and we will share this with our team. '.repeat(5)]),true);
  assert.equal(englishScript(['We will have the data and we will share this with our team. '.repeat(5),'中文']),false);
});
test('timed segments can replace missing word data without duplicating good words',()=>{
  const src=recognitionWords({words:[{word:'First',start:0,end:1},{word:'lost',start:2,end:2}],
    segments:[{text:'First',start:0,end:1},{text:'Second part',start:2,end:4}]});
  assert.deepEqual(src.map(x=>x.t),['First','Second','part']);
  const r=alignScriptLines(['First','Second part'],src);
  assert.equal(r.reviewLines,1);
  assert.equal(r.cues[1].timingEstimated,true);
});
test('a localized speech gap is reviewable with audio evidence but never bridged across silence',()=>{
  const input=['The first section','Two missing words','The final section'];
  const src=[heard('The first section',0,1),heard('The final section',5,6)];
  const activity={step:.05,threshold:.5,rms:new Float32Array(120),duration:6};
  assert.throws(()=>alignScriptLines(input,src,{activity}),/6 of 9.*Insufficient speech/);
  activity.rms.fill(.9,28,86);
  const r=alignScriptLines(input,src,{activity});
  assert.equal(r.cues[1].alignmentStatus,'review');
  assert.equal(r.cues[1].matchedWords,0);
  assert.equal(r.cues[2].startOverride,5);
  assert.ok(r.cues[1].startOverride>1 && r.cues[1].endOverride<5);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import {shotRanges} from '../src/shot-detection.js';
import {detectCuts} from '../server/shot-detection.js';

const spans=ranges=>ranges.map(c=>[c.in,c.out]);
test('cuts tile only the marked range, ignore short edges and keep the strongest nearby transition',()=>{
  const rows=shotRanges(4,9,[[2,1],[4.2,.6],[5,.4],[5.15,.8],[7,.7],[8.9,.9],[10,.8]]);
  assert.deepEqual(spans(rows),[[4,5.15],[5.15,7],[7,9]]);
  assert.ok(rows.every(r=>r.shot==='B-Roll'));
  assert.deepEqual(shotRanges(4,4,[]),[]);
  assert.deepEqual(spans(shotRanges(0,8,[])),[[0,8]]);
});
test('changing sensitivity reuses scores and keeps unique IDs for the AI picker',()=>{
  const cuts=[[1,.15],[2,.28],[4,.6]];
  assert.equal(shotRanges(0,5,cuts,'fewer').length,2);
  assert.equal(shotRanges(0,5,cuts).length,3);
  assert.deepEqual(shotRanges(0,5,cuts,'more').map(r=>r.id),['frame0','frame1','frame2','frame3']);
});
test('FFmpeg finds silent source cuts with an accurate non-zero source offset',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'cuts-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const input=join(folder,'clip.mp4');
  execFileSync(ffmpeg,['-loglevel','error','-f','lavfi','-i',
    'color=red:d=1.4:r=25[a];color=blue:d=2.2:r=25[b];color=green:d=1.4:r=25[c];[a][b][c]concat=n=3:v=1:a=0',
    '-c:v','libx264',input],{windowsHide:true});
  const job={input,progress:0};
  const cuts=await detectCuts(job,{},.5,4.25,new AbortController().signal);
  assert.deepEqual(spans(shotRanges(.5,4.25,cuts)),[[.5,1.4],[1.4,3.6],[3.6,4.25]]);
  assert.ok(job.progress>0);
  assert.deepEqual(await detectCuts(job,{},1.65,3,new AbortController().signal),[]);
  await assert.rejects(detectCuts(job,{},0,5,AbortSignal.abort()),/cancelled/);
});

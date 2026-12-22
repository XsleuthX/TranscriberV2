import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSubtitles, subtitleRanges, subtitleOverlaps } from '../src/subtitle-export.js';
import { formatAudit } from '../src/vet-audit.js';

const ranges = (pairs, offset) => subtitleRanges(pairs, [], ([start,end]) => ({start,end}), offset);

test('nested and unsorted cues flag all affected rows and retain file order', () => {
  const rows = ranges([[3,4],[1,9],[2,3],[4,7],[9,12]]);
  const flags = subtitleOverlaps(rows);
  assert.deepEqual([...flags.keys()].sort(), [0,1,2,3]);
  for (const [i,j] of flags) {
    assert.notEqual(i,j);
    assert.ok(rows[i].start < rows[j].end && rows[j].start < rows[i].end);
  }
  assert.deepEqual(rows.map(r => r.index), [0,1,2,3,4]);
});

test('shared boundaries are clean and one millisecond overlaps are visible', () => {
  assert.equal(subtitleOverlaps(ranges([[0,1],[1,2],[3,4]])).size, 0);
  assert.equal(subtitleOverlaps(ranges([[0,1.0004],[1,2]])).size, 0);
  assert.equal(subtitleOverlaps(ranges([[0,1.001],[1,2]], 3600)).size, 2);
  assert.equal(subtitleOverlaps(ranges([[0,1],[0,1],[0,1]])).size, 3);
});

test('Vet flags the same rows as export for unsorted millisecond overlaps', () => {
  const cues = [[1,2],[0,1.001],[2,4]].map(([start,end],index) => ({index,start,end,text:'OK'}));
  const flags = formatAudit(cues, {format:true}, {}).filter(f => f.check === 'overlap');
  assert.deepEqual(flags.map(f=>f.index), [0,1]);
});

test('SRT and VTT use checked times and carry rounded milliseconds into the next hour', () => {
  const rows = ranges([[59.9998,60.44]],3540);
  assert.equal(formatSubtitles(rows, () => 'Hi'), '1\n01:00:00,000 --> 01:00:00,440\nHi\n');
  assert.equal(formatSubtitles(rows, () => 'Hi','vtt'), 'WEBVTT\n\n1\n01:00:00.000 --> 01:00:00.440\nHi\n');
});

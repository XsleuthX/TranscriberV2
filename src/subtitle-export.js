// Work in the exact millisecond intervals written to SRT and WebVTT.
function milliseconds(seconds) {
  return Math.max(0, Math.round(seconds * 1000));
}

function stamp(ms, separator) {
  const digits = (n, width = 2) => String(Math.floor(n)).padStart(width, '0');
  return digits(ms / 3600000) + ':' + digits(ms / 60000 % 60) + ':' +
    digits(ms / 1000 % 60) + separator + digits(ms % 1000, 3);
}

export function subtitleRanges(cues, words, cueTime = cue => cue, offset = 0) {
  return cues.map((cue, index) => {
    const { start, end } = cueTime(cue, words);
    return { index, start: milliseconds(start + offset), end: milliseconds(end + offset) };
  });
}

// Keep one example partner per affected cue, even for nested or out-of-order
// timestamps. Enumerating every pair could be quadratic for a broken import.
export function subtitleOverlaps(ranges) {
  const partners = new Map();
  let longest;
  const valid = ranges.filter(r => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start);
  for (const range of valid.sort((a, b) => a.start - b.start)) {
    if (longest && longest.end > range.start) {
      if (!partners.has(longest.index)) partners.set(longest.index, range.index);
      partners.set(range.index, longest.index);
    }
    if (!longest || range.end > longest.end) longest = range;
  }
  return partners;
}

export function formatSubtitles(ranges, getText, format = 'srt') {
  const vtt = format === 'vtt';
  const time = ms => stamp(ms, vtt ? '.' : ',');
  return (vtt ? 'WEBVTT\n\n' : '') + ranges.map(({ index, start, end }) =>
    `${index + 1}\n${time(start)} --> ${time(end)}\n${getText(index)}\n`
  ).join('\n');
}

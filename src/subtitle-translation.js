// Match linked B cues by ID. Imported tracks can instead match exact timecodes.
// Never shift the remaining translations up a row when a cue is missing.
export function translationPlan(asset, cueText, cueTime) {
  const {cues, cuesB = [], words} = asset;
  const stamp = cue => {
    const {start, end} = cueTime(cue, words);
    return Math.round(start * 1000) + '/' + Math.round(end * 1000);
  };
  const byId = new Map(cuesB.map(c => [c.id, c]));
  const byTime = new Map(cuesB.map(c => [stamp(c), c]));
  const reserved = new Set(cues.map(c => c.id + '_B'));
  const matched = new Set();
  const list = [], missing = [];
  const targets = cues.map((cue, i) => {
    const id = cue.id + '_B';
    let previous = byId.get(id);
    if (!previous) {
      const candidate = byTime.get(stamp(cue));
      if (candidate && !reserved.has(candidate.id) && !matched.has(candidate)) previous = candidate;
    }
    if (previous) matched.add(previous);
    const text = cueText(cue, words);
    if (text.trim()) {
      const item = {i, text};
      list.push(item);
      if (!previous || !cueText(previous, words).trim()) missing.push(item);
    }
    if (previous) return previous;
    return {...cue, id, textOverride:'', orig:{...cueTime(cue, words), text:''}};
  });
  const conflict = cuesB.some(c => !matched.has(c) && cueText(c, words).trim());
  return {list, missing, targets, conflict};
}

// Accept only unambiguous answers for IDs from this request. An omitted cue
// cannot change the destination of any other line.
function validated(batch, result) {
  const rows = Array.isArray(result) ? result : result?.translations;
  const requested = new Set(batch.map(item => item.i));
  const accepted = new Map(), seen = new Set();
  if (!Array.isArray(rows)) return accepted;
  for (const row of rows) {
    if (!requested.has(row?.i)) continue;
    if (seen.has(row.i)) accepted.delete(row.i);
    else if (typeof row.text === 'string' && row.text.trim()) accepted.set(row.i, row.text.trim());
    seen.add(row.i);
  }
  return accepted;
}

export async function translateSubtitles(items, {batchSize, request, apply, progress, signal}) {
  let done = 0, consecutiveFailures = 0;
  const failed = [];
  async function translateBatch(batch, depth = 0) {
    signal.throwIfAborted();
    let reason = 'Missing, duplicate or empty translations';
    let result;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        progress(done, batch, attempt || depth ? 'Retrying' : 'Translating');
        result = await request(batch);
        break;
      } catch (error) {
        signal.throwIfAborted();
        if (error.splitBatch) {
          reason = error.message;
          break;
        }
        const temporary = error.transient || /failed to fetch|network error|timed out|AI connection ended/i.test(error.message);
        if (!temporary || attempt) throw error;
        progress(done, batch, 'Waiting to retry');
        await new Promise(resolve => setTimeout(resolve, error.status === 429 ? 3000 : 1000));
        signal.throwIfAborted();
      }
    }
    signal.throwIfAborted();
    const accepted = validated(batch, result);
    if (accepted.size) {
      apply(accepted);
      done += accepted.size;
      consecutiveFailures = 0;
    }
    const pending = batch.filter(item => !accepted.has(item.i));
    if (!pending.length) return;
    if (depth < 2) {
      const size = Math.ceil(pending.length / 2);
      for (let i = 0; i < pending.length; i += size) {
        await translateBatch(pending.slice(i, i + size), depth + 1);
      }
      return;
    }
    failed.push(...pending.map(item => item.i + 1));
    if (++consecutiveFailures >= 3) throw new Error(reason + '. Repeated invalid replies.');
  }
  for (let start = 0; start < items.length; start += batchSize) {
    await translateBatch(items.slice(start, start + batchSize));
  }
  return {done, failed};
}

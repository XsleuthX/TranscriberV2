export const referenceModel = 'gpt-6.3-astra';
export const modes = {
  reconstruct: ['Reconstruct original', 'Link each beat to the reference video.'],
  template: ['Extract template', 'Keep the structure and replace specifics with prompts.'],
  rewrite: ['Rewrite for a new subject', 'Draft original scenes and narration from your brief.'],
  match: ['Assemble my footage', 'Match your clips and flag missing shots.'],
};
export const details = {
  quick: 'Quick overview', detailed: 'Detailed breakdown', shots: 'Shot by shot',
};
export const options = ['Shot descriptions', 'Camera movement', 'Dialogue', 'Voiceover', 'Music and SFX', 'On-screen text', 'Editorial purpose', 'Pacing', 'Missing shots', 'Story structure'];
export const shotLabels = ['Main Shot', 'B-Roll', 'Cutaway', 'Interview', 'Archive', 'Studio'];

export function mediaEstimate(seconds, detail) {
  // Example single pass at 768 x 432 before compression. Astra chooses actual reads.
  const tokens = seconds * (404 * ({quick: 0.5, detailed: 2, shots: 4})[detail] + 20);
  return (tokens * (tokens > 272000 ? 16 : 8) / 1e6).toFixed(2);
}

export function validateSettings(config) {
  const {mode, detail, include, brief, language, target, duration} = config;
  if (!Object.hasOwn(modes, mode) || !Object.hasOwn(details, detail) ||
      !Array.isArray(include) || !include.length || include.length > options.length ||
      include.some(name => !options.includes(name)) ||
      typeof brief !== 'string' || brief.length > 4000 ||
      typeof language !== 'string' || !language.trim() || language.length > 60 ||
      !(Number.isFinite(duration) && duration > 0 && duration <= 7200) ||
      !(Number.isFinite(target) && target > 0 && target <= 7200))
    throw new Error('Check your video, duration and analysis options. Use a reference up to two hours long.');
  if (mode === 'rewrite' && !brief.trim()) throw new Error('Describe the new subject in the editorial brief.');
}

export function validatePlan(plan, config) {
  const {beats, title} = plan;
  if (typeof title !== 'string' || !title.trim() || title.length > 200 ||
      !Array.isArray(beats) || !beats.length || beats.length > 500)
    throw new Error('Astra returned an empty or oversized assembly. Try a shorter reference or less detail.');
  let end = 0;
  for (const beat of beats) {
    const invalid = ['title','script','audio','notes','first','last'].some(k => typeof beat?.[k] !== 'string' || beat[k].length > 5000);
    if (invalid || !beat.title.trim() || !beat.script.trim() || !shotLabels.includes(beat.shot) ||
        !Number.isFinite(beat.start) || !Number.isFinite(beat.end) ||
        beat.start < end || beat.end <= beat.start || beat.end > config.duration + 0.05 ||
        beat.start >= config.duration || (config.mode !== 'match' && (beat.first || beat.last)))
      throw new Error('The breakdown contains invalid text or reference times. Try a shorter video or less detail.');
    end = beat.end;
  }
  return plan;
}

// IDs sent to the model are temporary. Only the editor resolves them to sources.
export function resolveMatch(beat, candidates) {
  if (!beat.first && !beat.last) return null;
  const from = candidates.findIndex(c => c.id === beat.first);
  const to = candidates.findIndex(c => c.id === beat.last);
  const items = candidates.slice(from, to + 1), first = items[0], last = items.at(-1);
  if (from < 0 || to < from || items.some((c,i) => c.assetKey !== first.assetKey ||
      c.type !== first.type || c.index !== first.index + i) || !(last.end > first.start))
    throw new Error('A suggested clip used an unknown or mixed source range. No changes were made.');
  return {assetKey:first.assetKey, start:first.start, end:last.end, sample:first.type==='frame' && from===to,
    refs:items.filter(c => c.cueId).map(c => c.cueId), quote:items.map(c => c.text).filter(Boolean).join(' ')};
}

export function buildReferenceRows(plan, config, candidates, reference, makeCard) {
  validatePlan(plan, config);
  const id = () => 'ref_' + crypto.randomUUID();
  const rows = [{id:id(), isSection:true, label:plan.title, sectionLabel:modes[config.mode][0] + ' · ' + plan.title, cards:[]}];
  const original = config.mode === 'reconstruct';
  const total = plan.beats.reduce((sum,b) => sum + b.end - b.start, 0);
  let cursor = 0;
  for (const b of plan.beats) {
    const match = config.mode === 'match' ? resolveMatch(b, candidates) : null;
    const missing = config.mode === 'match' && !match;
    const planned = (b.end-b.start)*config.target/total;
    // A sampled frame represents a window, not evidence for the whole interval.
    if (match?.sample && match.end-match.start > planned) {
      match.start = (match.start+match.end-planned)/2;
      match.end = match.start+planned;
    }
    const start = original ? b.start : match?.start ?? cursor;
    const end = original ? Math.min(config.duration,b.end) : match?.end ?? start + planned;
    const assetKey = original ? reference.key : match?.assetKey ?? null;
    const aiAssembly = {model:referenceModel, mode:config.mode, reference:reference.key, start:b.start, end:b.end};
    const title = (missing ? 'Shot needed · ' : '') + b.title;
    const cards = [makeCard({kind:assetKey?'clip':'generic', assetKey, title, label:b.shot,
      body:b.script, bodyManual:true, notes:b.notes, sin:start, sout:end, rangeMode:'manual', aiAssembly})];
    // Quotes retain actual Sub A words and timing. Generated sound directions are
    // unlinked production notes, never a second copy of the reference soundtrack.
    const local = original && config.include.includes('Dialogue') ?
      (reference.cues || []).filter(c=>c.start>=start && c.start<end) : [];
    const refs = local.length ? local.map(c=>c.cueId) : match?.refs;
    const quote = local.length ? local.map(c=>c.text).join(' ') : match?.quote;
    if (quote) cards.push(makeCard({kind:'cue', col:'audio', label:'Soundbite', title:'Soundbite',
      assetKey, cueRefs:refs, sourceCueRefs:refs, body:quote, sin:start, sout:end,
      aiAssembly:{...aiAssembly, embeddedAudio:true}}));
    if (b.audio.trim()) cards.push(makeCard({kind:'audio', col:'audio', label:'Audio notes', title:'Audio notes',
      assetKey:null, body:b.audio, bodyManual:true, sin:cursor, sout:cursor + end-start, aiAssembly}));
    rows.push({id:id(), label:title, cards});
    cursor += end-start;
  }
  return rows;
}

import {sharedDriveReference} from './drive-sharing.js';
import { safeReferences } from './production-script.js';
import { emptyVet, validVet } from './subtitle-vet.js';
import { emptyDiscussion, validateDiscussion } from './collaboration-activity.js';
const FORMAT = 'transcriber-project';
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new Error('Invalid project JSON: ' + message); };
const array = (value, label) => { if (!Array.isArray(value)) fail(label + ' must be an array.'); };
const ids = (values, label) => {
  array(values, label); const seen = new Set();
  for (const value of values) {
    if (!object(value) || typeof value.id !== 'string' || !value.id || seen.has(value.id)) fail(label + ' contains a missing or duplicate ID.');
    seen.add(value.id);
  }
  return seen;
};
function encodePCM(buffer) {
  const bytes = new Uint8Array(buffer); let result = '';
  // Chunks divisible by three can be concatenated as base64 without padding.
  for (let offset = 0; offset < bytes.length; offset += 24576)
    result += btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24576)));
  return { encoding: 'pcm16-base64', data: result, byteLength: bytes.length };
}
function decodePCM(value) {
  if (!object(value) || value.encoding !== 'pcm16-base64' || typeof value.data !== 'string' ||
    !Number.isSafeInteger(value.byteLength) || value.byteLength < 0 || value.byteLength % 2 ||
    value.data.length !== 4 * Math.ceil(value.byteLength / 3))
    fail('Invalid cached audio encoding.');
  // A repeated group over an entire recording can overflow the regexp stack.
  // Verify padding once, then validate each bounded chunk before decoding it.
  const padding = (3 - value.byteLength % 3) % 3;
  if (!value.data.endsWith('='.repeat(padding))) fail('Invalid cached audio encoding.');
  const payloadLength = value.data.length - padding;
  const bytes = new Uint8Array(value.byteLength); let at = 0;
  for (let offset = 0; offset < value.data.length; offset += 32768) {
    const payload = value.data.slice(offset, Math.min(offset + 32768, payloadLength));
    if (/[^A-Za-z0-9+/]/.test(payload)) fail('Invalid cached audio encoding.');
    const chunk = atob(value.data.slice(offset, offset + 32768));
    for (let i = 0; i < chunk.length; i++) bytes[at++] = chunk.charCodeAt(i);
  }
  return bytes.buffer;
}
export function exportProjectJSON(project) {
  const media = Object.fromEntries(Object.entries(project.media).map(([id, asset]) => {
    const copy = { ...asset, url: null, offline: true };
    // Iconik session/proxy routes expire. Only persistent asset identity travels.
    if (copy.drive) copy.drive={id:copy.drive.id};
    if (copy.iconik) copy.iconik = { assetId: copy.iconik.assetId, proxyId: copy.iconik.proxyId };
    if (asset.pcm instanceof ArrayBuffer) copy.pcm = encodePCM(asset.pcm);
    else delete copy.pcm;
    return [id, copy];
  }));
  return JSON.stringify({ format: FORMAT, version: 1, exportedAt: new Date().toISOString(),
    project: { media, rows: project.rows, mtl: project.mtl, rules: project.rules, reviews: project.reviews || [], vet: project.vet || emptyVet(),
      discussion: project.discussion || emptyDiscussion(),
      activeAsset: project.media[project.activeAsset] ? project.activeAsset : Object.keys(project.media)[0] || null, ui: project.ui || {}, v: 1 } }, null, 2);
}
export function importProjectJSON(text) {
  const envelope = JSON.parse(text, (key, value) => {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) fail('Unsafe object key.');
    return value;
  });
  if (envelope?.format !== FORMAT || envelope.version !== 1 || !object(envelope.project)) fail('Unsupported format or version.');
  const p = envelope.project;
  let discussion;
  try { discussion = validateDiscussion(p.discussion); } catch (error) { fail(error.message); }
  if (p.vet != null && !validVet(p.vet)) fail('Invalid subtitle vet rules, decisions or history.');
  p.vet = p.vet || emptyVet();
  if (!object(p.media)) fail('Media is missing.');
  for (const [key, asset] of Object.entries(p.media)) {
    if (!key || !object(asset) || typeof asset.name !== 'string' || !['local', 'iconik', 'youtube', 'drive'].includes(asset.type)) fail('Invalid media entry.');
    array(asset.words, 'Words'); ids(asset.cues, 'Sub A cues'); ids(asset.cuesB, 'Sub B cues'); ids(asset.clips, 'Source clips');
    asset.words.forEach(w => { if (!object(w) || typeof w.t !== 'string' || !Number.isFinite(w.s) || !Number.isFinite(w.e) || w.s < 0 || w.e < w.s) fail('Invalid transcript word.'); });
    for (const cue of [...asset.cues, ...asset.cuesB]) {
      const segmentOnly = cue.ws == null && cue.we == null && typeof cue.textOverride === 'string' &&
        Number.isFinite(cue.startOverride) && Number.isFinite(cue.endOverride) && cue.endOverride > cue.startOverride;
      if ((!segmentOnly && (!Number.isInteger(cue.ws) || !Number.isInteger(cue.we) || cue.ws < 0 || cue.we < cue.ws ||
        (asset.words.length && cue.we >= asset.words.length))) ||
        (cue.textOverride != null && typeof cue.textOverride !== 'string')) fail('Invalid cue range or text.');
      for (const field of ['startOverride', 'endOverride']) if (cue[field] != null && (!Number.isFinite(cue[field]) || cue[field] < 0)) fail('Invalid cue timing.');
    }
    for (const clip of asset.clips) if (!Number.isFinite(clip.in) || !Number.isFinite(clip.out) || clip.in < 0 || clip.out <= clip.in) fail('Invalid source clip timing.');
    asset.url = null; asset.offline = true;
    if(asset.drive!=null){
      if(!object(asset.drive)||typeof asset.drive.id!=='string'||!/^[a-zA-Z0-9_-]{1,200}$/.test(asset.drive.id))fail('Invalid Drive identity.');
      asset.drive=sharedDriveReference(asset.drive);
    }
    if (asset.iconik) {
      if (!object(asset.iconik) || typeof asset.iconik.assetId !== 'string') fail('Invalid Iconik identity.');
      asset.iconik = { assetId: asset.iconik.assetId, proxyId: asset.iconik.proxyId };
    }
    if (asset.pcm != null) {
      asset.pcm = decodePCM(asset.pcm);
      if (!Number.isFinite(asset.pcmRate) || asset.pcmRate <= 0) fail('Invalid audio sample rate.');
    }
  }
  ids(p.rows, 'Story rows'); const cardIds = new Set();
  for (const row of p.rows) {
    if(row.isSection && row.label==null)row.label='Section';
    if (typeof row.label !== 'string') fail('Invalid Story section title.');
    if(row.references!=null&&(!Array.isArray(row.references)||safeReferences(row.references).length!==row.references.length))fail('Invalid Story reference images.');
    for(const field of ['band','referenceTime','referenceNote','sourceNumber'])if(row[field]!=null&&typeof row[field]!=='string')fail('Invalid Story reference.');
    for(const field of ['sourcePage','sourceLastPage'])if(row[field]!=null&&!Number.isSafeInteger(row[field]))fail('Invalid PDF page.');
    ids(row.cards, 'Story cards');
    for (const card of row.cards) {
      if (cardIds.has(card.id)) fail('Duplicate Story card ID.'); cardIds.add(card.id);
      // Removing a source intentionally leaves its cards as missing-source
      // placeholders. A backup must retain those references and authored text.
      if (card.assetKey != null && typeof card.assetKey !== 'string') fail('Invalid Story source reference.');
      for (const field of ['cueRefs', 'sourceCueRefs']) { array(card[field], field); if (card[field].some(id => typeof id !== 'string')) fail('Invalid Story cue reference.'); }
      if (card.body != null && typeof card.body !== 'string') fail('Invalid Story text.');
      for (const field of ['title', 'label', 'notes', 'speaker', 'sourceTC', 'sourceLabel', 'sourceFile', 'review']) if (card[field] != null && typeof card[field] !== 'string') fail('Invalid Story label.');
      if (!['cue', 'clip', 'audio', 'caption', 'generic', 'music', 'sfx', 'vo', 'nat', 'ambience'].includes(card.kind) || !['video', 'audio'].includes(card.col)) fail('Invalid Story card type.');
      if(card.captions!=null && typeof card.captions!=='boolean')fail('Invalid Story subtitle setting.');
      if(card.rangeMode!=null&&!['manual','cues'].includes(card.rangeMode))fail('Invalid Story range mode.');
      if(card.rangeMode==='manual'&&(!Number.isFinite(card.sin)||!Number.isFinite(card.sout)||card.sin<0||card.sout<=card.sin))fail('Invalid manual Story range.');
      for (const field of ['sin', 'sout']) if (card[field] != null && (!Number.isFinite(card[field]) || card[field] < 0)) fail('Invalid Story timing.');
    }
  }
  if (!object(p.mtl)) fail('Timeline is missing.');
  const tracks = ids(p.mtl.tracks, 'Tracks'); ids(p.mtl.clips, 'Timeline clips'); array(p.mtl.markers, 'Markers');
  for (const track of p.mtl.tracks) {
    if (!['video', 'audio', 'subtitle', 'overlay', 'note'].includes(track.kind) || typeof track.name !== 'string') fail('Invalid track.');
    if (track.height != null && (!Number.isFinite(track.height) || track.height < 12 || track.height > 300)) fail('Invalid track height.');
  }
  for (const clip of p.mtl.clips) {
    if (!tracks.has(clip.trackId) || (clip.assetKey != null && typeof clip.assetKey !== 'string')) fail('Unknown timeline track or invalid source reference.');
    for (const field of ['pin', 'pout', 'sin', 'sout']) if (!Number.isFinite(clip[field]) || clip[field] < 0) fail('Invalid timeline timing.');
    const style = clip.captionStyle;
    if (style != null && (!object(style) ||
        (style.size != null && (!Number.isFinite(style.size) || style.size < 12 || style.size > 48)) ||
        (style.color != null && (typeof style.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(style.color))) ||
        (style.font != null && !['System','Serif','Monospace'].includes(style.font)) ||
        (style.background != null && !['Dark','Light','None'].includes(style.background)) ||
        (style.align != null && !['Center','Left','Right'].includes(style.align)) ||
        (style.position != null && !['Top','Middle','Bottom'].includes(style.position)))) fail('Invalid subtitle style.');
    if (clip.pout <= clip.pin || clip.sout < clip.sin) fail('Invalid timeline range.');
    for (const field of ['title', 'text', 'color']) if (clip[field] != null && typeof clip[field] !== 'string') fail('Invalid timeline label.');
  }
  if (!object(p.rules) || !object(p.ui) || (p.activeAsset != null && !p.media[p.activeAsset])) fail('Settings or active media is missing.');
  if (p.ui.dictionary != null) {
    if (!object(p.ui.dictionary)) fail('Invalid dictionary.');
    for (const field of ['asr','tr']) {
      array(p.ui.dictionary[field], 'Dictionary');
      if (p.ui.dictionary[field].some(r => !object(r) || typeof r.from !== 'string' || typeof r.to !== 'string')) fail('Invalid dictionary entry.');
    }
  }
  if (p.ui.priming != null && typeof p.ui.priming !== 'boolean') fail('Invalid priming preference.');
  for (const value of Object.values(p.rules)) if (!['string', 'number', 'boolean'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value))) fail('Invalid subtitle rule.');
  array(p.reviews, 'Review flags');
  for (const review of p.reviews) {
    if (!object(review) || typeof review.target !== 'string' || typeof review.reason !== 'string' || typeof review.preset !== 'string' || !['cue', 'word', 'clip', 'card', 'multi'].includes(review.kind)) fail('Invalid review flag.');
    for (const field of ['preset', 'presetLabel', 'suggestion', 'reviewId', 'signature']) if (review[field] != null && typeof review[field] !== 'string') fail('Invalid review text.');
  }
  const ui = {};
  if (typeof p.ui.projectName === 'string') ui.projectName = p.ui.projectName.slice(0, 300);
  for (const [field, min, max] of [['uiZoom', .5, 2], ['docSize', 10, 40], ['mtlZoom', 2, 800], ['time', 0, 8640000]])
    if (Number.isFinite(p.ui[field]) && p.ui[field] >= min && p.ui[field] <= max) ui[field] = p.ui[field];
  if (['transcript', 'subtitle', 'timeline', 'story', 'multi'].includes(p.ui.ws)) ui.ws = p.ui.ws;
  if (['A', 'B', 'DUAL'].includes(p.ui.track)) ui.track = p.ui.track;
  if (typeof p.ui.storyAudio === 'boolean') ui.storyAudio = p.ui.storyAudio;
  if (typeof p.ui.mtlSnap === 'boolean') ui.mtlSnap = p.ui.mtlSnap;
  if (typeof p.ui.priming === 'boolean') ui.priming = p.ui.priming;
  if (p.ui.dictionary) ui.dictionary = Object.fromEntries(['asr','tr'].map(field =>
    [field,p.ui.dictionary[field].map(({from,to})=>({from,to}))]));
  return { media: p.media, rows: p.rows, mtl: p.mtl, rules: p.rules, reviews: p.reviews, vet: p.vet, discussion, activeAsset: p.activeAsset, ui, v: 1 };
}

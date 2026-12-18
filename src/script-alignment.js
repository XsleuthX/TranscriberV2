// Use the same token boundaries for pasted lines and Whisper words. In
// particular a Chinese sentence is not one whitespace-delimited word.
const normalize = text => text.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function scriptTokens(text) {
  const parts = String(text).match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu) || [], tokens = [];
  for (const part of parts.flatMap(t => t.split(/(?<=[-–—])/u))) {
    if (normalize(part)) tokens.push(part);
    else if (tokens.length) tokens[tokens.length - 1] += part;
  }
  return tokens;
}

const englishNumbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
const digits = '零一二三四五六七八九';

function matchKey(text) {
  const word = normalize(text);
  const number = englishNumbers.indexOf(word);
  if (number >= 0) return String(number);
  if (word.length === 1 && digits.includes(word)) return String(digits.indexOf(word));
  return word === '〇' ? '0' : word;
}

// A unique shared phrase is a much stronger location than a common word.
// Take the longest ordered chain of these anchors and match the gaps locally.
function phraseAnchors(target, source) {
  const phrases = tokens => {
    const found = new Map();
    for (let i=0; i+2<tokens.length; i++) {
      const width = /\p{Script=Han}/u.test(tokens[i].norm) ? 5 : 3;
      if (i+width > tokens.length) continue;
      const key = tokens.slice(i,i+width).map(t=>t.norm).join('|');
      found.set(key, found.has(key) ? -1 : i);
    }
    return found;
  };
  const known = phrases(source);
  const tails = [];
  for (const [key, i] of phrases(target)) {
    const j = known.get(key);
    if (i < 0 || j == null || j < 0) continue;
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo+hi) >>> 1;
      if (tails[mid].j < j) lo = mid+1;
      else hi = mid;
    }
    tails[lo] = {i,j,prev:tails[lo-1]};
  }
  const chain = [];
  for (let node=tails.at(-1); node; node=node.prev) chain.push(node);
  return chain.reverse();
}

function matchSpeech(target, source) {
  const mapping = new Map();
  let begin = 0, left = 0;
  const anchors = phraseAnchors(target,source);
  anchors.push({i:target.length,j:source.length});
  for (const anchor of anchors) {
    const positions = new Map();
    for (let j=left; j<anchor.j; j++) {
      const token = source[j].norm;
      if (!positions.has(token)) positions.set(token,[]);
      positions.get(token).push(j);
    }
    // Maximum-weight ordered matches. Query only positions before this word.
    const best = new Array(anchor.j - left + 1);
    function prefix(index) {
      let result;
      for (let k=index; k>0; k-=k & -k) {
        if (best[k] && best[k].score > (result?.score || 0)) result=best[k];
      }
      return result;
    }
    for (let i=begin; i<anchor.i; i++) {
      const candidates = positions.get(target[i].norm);
      if (!candidates) continue;
      const expected = left + (i-begin) * (anchor.j-left) / (anchor.i-begin);
      // Bound the search for unusually repetitive stretches without distinctive phrases.
      let lo=0, hi=candidates.length;
      while(lo<hi) {
        const mid=(lo+hi) >>> 1;
        if(candidates[mid]<expected) lo=mid+1;
        else hi=mid;
      }
      for (let p=Math.min(lo+48,candidates.length)-1; p>=Math.max(0,lo-48); p--) {
        const j=candidates[p];
        const before=i>0 && source[j-1]?.norm===target[i-1].norm;
        const after=i+1<target.length && source[j+1]?.norm===target[i+1].norm;
        const prev=prefix(j-left);
        const weight = 1 + Math.min(6,target[i].norm.length)*.15 + Number(before) + Number(after);
        const distance = Math.abs(j-expected)/Math.max(1,anchor.j-left);
        const node = {i,j,prev,score:(prev?.score || 0)+weight-distance*.8};
        for (let k=j-left+1; k<best.length; k+=k & -k) {
          if (!best[k] || node.score>best[k].score) best[k]=node;
        }
      }
    }
    for(let node=prefix(best.length-1); node; node=node.prev) mapping.set(node.i,node.j);
    if(anchor.i<target.length) mapping.set(anchor.i,anchor.j);
    begin=anchor.i+1;
    left=anchor.j+1;
  }
  return mapping;
}

// A provider can assign the entire preceding pause to the first word.
// Trim only unusually long tokens. Keep the side joined to the spoken phrase.
function boundWordTimes(source, activity) {
  for (let i=0; i<source.length; i++) {
    const word=source[i];
    const previous=source[i-1], next=source[i+1];
    const limit=Math.max(1.25, .22*word.norm.length);
    if (word.e-word.s<=limit) continue;
    const leadsPhrase=next && (!previous || next.s-word.e <= word.s-previous.e+.05);
    const oldStart=word.s, oldEnd=word.e;
    if (leadsPhrase) word.s=word.e-Math.min(limit,.35+word.norm.length*.065);
    else word.e=word.s+Math.min(limit,.35+word.norm.length*.065);
    if (activity) {
      const {rms,threshold,step}=activity;
      const a=Math.max(0,Math.floor(oldStart/step)), b=Math.min(rms.length,Math.ceil(oldEnd/step));
      let quiet=0;
      for (let k=a; k<b; k++) {
        const index=leadsPhrase ? b-1-(k-a) : k;
        quiet=rms[index]<threshold ? quiet+1 : 0;
        if (quiet*step<.25) continue;
        const boundary=(leadsPhrase ? index+quiet : index-quiet+1)*step;
        if (leadsPhrase && oldEnd-boundary>=.12) word.s=Math.max(word.s,boundary);
        if (!leadsPhrase && boundary-oldStart>=.12) word.e=Math.min(word.e,boundary);
        break;
      }
    }
    word.estimated=true;
  }
}

// Estimate recognition latency only when gaps consistently line up better
// with quiet audio after shifting. Never use the pasted script as a clock.
function syncPauses(source, activity) {
  if (!activity) return 0;
  const {step, rms, threshold, duration}=activity;
  const gaps=[];
  for(let i=1; i<source.length; i++) {
    const a=source[i-1].e, b=source[i].s;
    if (b-a>=.28 && b-a<=3 && a>.65 && b<duration-.65) gaps.push([Math.round(a/step),Math.round(b/step)]);
  }
  if(gaps.length<10) return 0;
  const energy = shift => gaps.map(([a,b])=>{
    let count=0;
    for(let i=a;i<b;i++) if(rms[i+shift]>=threshold) count++;
    return count/(b-a);
  });
  const mean = list=>list.reduce((a,b)=>a+b,0)/list.length;
  const baseline=energy(0);
  let best=mean(baseline), delta=0;
  for(let k=-Math.floor(.6/step);k<=Math.floor(.6/step);k++){
    const score=mean(energy(k));
    if(score<best){ best=score; delta=k; }
  }
  if(mean(baseline)-best<.10 || best>.35 ||
     energy(delta).filter((v,i)=>v<baseline[i]-.08).length < gaps.length*.4) return 0;
  const shift=delta*step;
  if(source.some(w=>w.e+shift<=0 || w.s+shift>=duration)) return 0;
  for(const w of source) {
    w.s=Math.max(0,w.s+shift);
    w.e=Math.min(duration,w.e+shift);
  }
  return shift;
}

// Some recognizers attach a leading word to the preceding sentence.
// Move it only if that timestamp is quiet and a clear onset precedes word two.
function recoverOnset(mine,activity) {
  if(!activity || mine.length<2) return;
  const [first,second]=mine;
  if(first.edited || second.edited || second.s-first.e<.35 || second.s-first.s>4) return;
  const {step,rms,threshold}=activity;
  const start=Math.round(first.s/step), end=Math.round(second.s/step);
  let quiet=0;
  for(let i=start; i<end; i++) {
    if(rms[i]<threshold){quiet++;continue;}
    if(quiet*step>=.35 && i*step>=first.e-.12 && rms[i+1]>=threshold && (end-i)*step<=.9) {
      first.s=i*step;
      first.e=second.s;
      first.timingEstimated=true;
      return;
    }
    if((i-start)*step>.12) return;
    quiet=0;
  }
}

// A pasted SRT/VTT block is one caption. Never match cue IDs or timecodes
// against speech. Plain text still uses one non-empty line per caption.
export function alignmentLines(raw) {
  const text=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const stamp=/^\s*(?:\d+:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(?:\d+:)?\d{2}:\d{2}[.,]\d{3}/;
  const blocks=text.split(/\n[ \t]*\n+/);
  if(!text.split('\n').some(l=>stamp.test(l))) return text.split('\n').filter(l=>l.trim());
  const lines=[];
  for(const block of blocks) {
    if(!block.trim() || /^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(block.trim()) && !block.includes('-->')) continue;
    const rows=block.split('\n');
    const i=rows.findIndex(l=>stamp.test(l));
    if(i<0 || rows.slice(i+1).some(l=>stamp.test(l)) || !rows.slice(i+1).join('').trim()) {
      throw new Error('Check the pasted subtitles. Separate each timed cue with a blank line.');
    }
    lines.push(rows.slice(i+1).join('\n').trimEnd());
  }
  return lines;
}

// In Auto mode, avoid re-detecting English separately for each short clip.
// Leave short, multilingual or ambiguous scripts to the selected engine.
export function englishScript(lines) {
  const text=lines.join(' ');
  if (/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u.test(text)) return false;
  const words=text.toLowerCase().match(/\p{L}+/gu)||[];
  const common=words.filter(w=>/^(the|we|and|you|that|our|are|for|with|this|will|have|from|they|their|but|was|would|which|these)$/.test(w));
  return words.length>=40 && new Set(common).size>=5 && common.length/words.length>=.08;
}

// Some responses contain timed segments without usable word timestamps.
// Use only segments with no word evidence and mark all derived times.
export function recognitionWords(data) {
  const valid=w=>w.t && Number.isFinite(w.s) && Number.isFinite(w.e) && w.e>w.s;
  const tokens=(data.words||[]).map(x=>({t:String(x.word??x.text??'').trim(),
    s:Number(x.start??NaN),e:Number(x.end??NaN),sp:'S1'})).filter(valid);
  const result=[...tokens];
  for(const segment of data.segments||[]) {
    const s=Number(segment.start??NaN),e=Number(segment.end??NaN),t=String(segment.text??'').trim();
    if(!valid({s,e,t}) || tokens.some(w=>w.s<e && w.e>s)) continue;
    const parts=scriptTokens(t);
    parts.forEach((part,i)=>result.push({t:part,s:s+(e-s)*i/parts.length,e:s+(e-s)*(i+1)/parts.length,
      sp:'S1',timingEstimated:true}));
  }
  return result.sort((a,b)=>a.s-b.s);
}

// Only bridge an internal recognition gap if surrounding phrases matched,
// the recording has activity there and every missing line has room.
// Weight interpolation by audible frames to avoid filling long pauses.
function recoverGap(words,i,end,activity,coverage) {
  if (!activity || coverage<.65 || i<2 || end+1>=words.length ||
      words[i-2].edited || words[end+1].edited) return false;
  const {step,rms,threshold}=activity;
  const from=words[i-1].e,to=words[end].s;
  const count=words[end-1].line-words[i].line+1;
  if(to-from<.4*count || to-from>Math.min(60,9*count)) return false;
  const frames=[];
  for(let j=Math.ceil(from/step); j<Math.floor(to/step);j++) if(rms[j]>=threshold) frames.push(j);
  if(frames.length*step<Math.max(.25*count,.12*(to-from)) || frames.length<end-i) return false;
  const weights=words.slice(i,end).map(w=>/\p{Script=Han}/u.test(w.t)?1:1.5+normalize(w.t).length*.28);
  const total=weights.reduce((a,b)=>a+b,0);
  let cursor=0,weight=0;
  for(let j=i;j<end;j++){
    weight+=weights[j-i];
    const next=Math.min(frames.length-(end-j-1),Math.max(cursor+1,Math.round(frames.length*weight/total)));
    words[j].s=frames[cursor]*step;
    words[j].e=(frames[next-1]+1)*step;
    words[j].recovered=true;
    cursor=next;
  }
  return true;
}

export function alignScriptLines(lines, heard, { normalizeText = text => text, frame = .04, activity } = {}) {
  const norm = text => matchKey(normalizeText(text));
  const source = heard.flatMap(word => {
    const parts = scriptTokens(word.t).filter(t => norm(t));
    if (!Number.isFinite(word.s) || !Number.isFinite(word.e) || word.e <= word.s) return [];
    const weight = parts.reduce((sum, t) => sum + norm(t).length, 0); let offset = 0;
    return parts.map(t => {
      const s = word.s + (word.e - word.s) * offset / weight; offset += norm(t).length;
      return { t, s, e: word.s + (word.e - word.s) * offset / weight, estimated: !!word.timingEstimated, sp: word.sp || 'S1', norm: norm(t) };
    });
  }).sort((a, b) => a.s - b.s || a.e - b.e);
  if (!source.length) throw new Error('Whisper returned no usable word timestamps. Existing subtitles were kept.');
  const shift=syncPauses(source,activity);
  boundWordTimes(source,activity);
  for (let i = 0; i < source.length;) {
    let end = i + 1, limit = source[i].e;
    while (end < source.length && source[end].s < limit - .000001) { limit = Math.max(limit, source[end].e); end++; }
    if (end > i + 1) {
      const start = source[i].s, weight = source.slice(i, end).reduce((sum, w) => sum + w.norm.length, 0); let done = 0;
      for (let j = i; j < end; j++) { source[j].s = start + (limit - start) * done / weight; done += source[j].norm.length; source[j].e = start + (limit - start) * done / weight; source[j].estimated = true; }
    }
    i = end;
  }
  const target = lines.flatMap((text, line) => scriptTokens(text).filter(t => norm(t)).map(t => ({ t, line, norm: norm(t) })));
  if (!target.length) throw new Error('Paste lines containing spoken words.');
  const mapping = matchSpeech(target,source);
  if (!mapping.size) throw new Error('The pasted text does not match the recognized speech. Check the source/language and retry. Existing subtitles were kept.');
  const score = mapping.size + ' of ' + target.length + ' script tokens matched';
  const words = target.map((word, i) => {
    const anchor = mapping.has(i) ? source[mapping.get(i)] : null;
    return { t: word.t, i, line: word.line, sp: anchor?.sp || 'S1', s: anchor?.s, e: anchor?.e, edited: !anchor, timingEstimated: !anchor || !!anchor.estimated };
  });
  for (let i = 0; i < words.length;) {
    if (words[i].s != null) { i++; continue; }
    let end = i; while (end < words.length && words[end].s == null) end++;
    const prev = words[i-1], next = words[end];
    const first = (mapping.get(i-1) ?? -1) + 1, last = mapping.get(end) ?? source.length;
    // Only borrow time within a cue. Never spread missing lines over a pause.
    const left = prev?.line === words[i].line, right = next?.line === words[end-1].line;
    const missing = words[end-1].line - words[i].line + 1 - Number(left) - Number(right);
    const fail = () => {
      throw new Error(score + '. Insufficient speech for lines ' + (words[i].line+1) + '–' + (words[end-1].line+1) +
        '. Check the script or align a shorter section. Existing subtitles were kept.');
    };
    let from = prev?.e ?? source[0].s, to = next?.s ?? source.at(-1).e;
    if (missing > 0 && last-first < missing && recoverGap(words,i,end,activity,mapping.size/target.length)) {
      i=end;
      continue;
    }
    if (first < last) {
      from = source[first].s;
      to = source[last-1].e;
    }
    if (missing > 0 && (last-first < missing || to-from < .35*missing || to-from > 9*(missing+Number(left)+Number(right)))) fail();
    if (to-from < .035*(end-i)) {
      if (left) {
        from = (prev.s+prev.e)/2;
        prev.e = from;
        prev.timingEstimated = true;
      }
      if (right) {
        to = (next.s+next.e)/2;
        next.s = to;
        next.timingEstimated = true;
      }
    }
    if (to <= from) fail();
    const weights = target.slice(i,end).map(w => /\p{Script=Han}/u.test(w.t) ? .22 : .24+.05*w.norm.length);
    const total = weights.reduce((a,b)=>a+b,0);
    let done=0;
    for (let j=i; j<end; j++) {
      const w=words[j];
      if (!missing && words[i].line !== words[end-1].line && to-from > total) {
        // Preserve silence between a missing suffix and the next line's prefix.
        w.s = w.line === prev.line ? from+done : to-(total-done);
        w.e = w.s+weights[j-i];
      } else {
        const span = !missing && left !== right ? Math.min(to-from,total) : to-from;
        const start = right && !left ? to-span : from;
        w.s = start+span*done/total;
        w.e = start+span*(done+weights[j-i])/total;
      }
      done+=weights[j-i];
    }
    i = end;
  }
  if (target.length>=10 && mapping.size<target.length*.25)
    throw new Error(score + ' against ' + source.length + ' recognized tokens. Check the media, language and script. Existing subtitles were kept.');
  const variedAudio=activity?.rms.some(v=>v>=activity.threshold);
  const groups = lines.map(()=>[]);
  for (const word of words) groups[word.line].push(word);
  let lastEnd=0;
  const cues = lines.map((text, line) => {
    const mine = groups[line];
    recoverOnset(mine,activity);
    const start = mine[0]?.s, end = mine.at(-1)?.e;
    const matchedWords = mine.filter(w=>!w.edited).length;
    if (!Number.isFinite(start+end) || start < lastEnd-.000001 || end-start < Math.max(.04,frame)-.000001 ||
        (!matchedWords && end-start < .35)) {
      throw new Error(score + '. No reliable time for line ' + (line+1) + '. Check the script and recording. Existing subtitles were kept.');
    }
    lastEnd=end;
    const timingEstimated = mine.some(w=>w.timingEstimated);
    const qualityReasons=[];
    if (mine.some(w=>w.recovered)) qualityReasons.push('Speech gap · estimated from audio activity');
    else if (matchedWords < mine.length*.65) qualityReasons.push('Few words matched');
    if (variedAudio && end-start >= .6) {
      const {rms,step,threshold}=activity;
      let active=0;
      for(let k=Math.floor(start/step); k<Math.min(rms.length,Math.ceil(end/step));k++) if(rms[k]>=threshold) active++;
      if(active*step < (end-start)*.08) qualityReasons.push('Very little audible speech');
    }
    if (end-start > 7) qualityReasons.push('Long cue');
    if (end-start < .35 || mine.length/(end-start) > (/\p{Script=Han}/u.test(text) ? 12 : 7)) qualityReasons.push('Short cue');
    if (mine.some((w,i)=>i && w.s-mine[i-1].e>1.2)) qualityReasons.push('Pause inside line');
    const suspect=qualityReasons.length>0;
    return { id: `al_${line}`, ws: mine[0].i, we: mine.at(-1).i,
      textOverride: text, startOverride: start, endOverride: end, orig: { start, end, text },
      timingEstimated, matchedWords, suspect, qualityReasons,
      alignmentStatus: suspect ? 'review' : timingEstimated ? 'estimated' : 'matched' };
  });
  return { words, cues, shift, matched: mapping.size, estimatedLines: cues.filter(c => c.timingEstimated).length,
    reviewLines: cues.filter(c=>c.suspect || c.timingEstimated).length };
}

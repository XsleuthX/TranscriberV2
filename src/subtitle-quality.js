// Text comes from decode order. Acoustic word ranges may anchor it only after
// reconciliation; punctuation/case differences are harmless, word differences aren't.
export const speechText = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const length = text => [...String(text).replace(/\s/gu, '')].length;
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const closing = /^[%％‰°\s\p{Pe}\p{Pf},.!?;:，。！？、；：…]+$/u;
const punctuation = /[,.!?;:，。！？；：][\p{Pe}\p{Pf}"'’”]*\s*$/u;
const commaEnd = /[,，][\p{Pe}\p{Pf}"'’”]*\s*$/u;

// Score a whole run of speech. A cheap cut here can leave a costly one-word
// caption downstream, so choose the least costly sequence of cuts together.
const sentenceEnd = /[.!?。！？…][\p{Pe}\p{Pf}"'’”]*\s*$/u;
const weakEnd = /\b(?:a|an|the|than|of|for|with|from|to|by|and|or|in|on|at|that|will|can|is|are|our|their|this|these|more|most|less|fewer|very|each|every|another)$/i;
const clauseStart = /^(?:and|but|because|which|while|when|who|so|although|where|if|to)\b/i;

// Chinese news subtitles tend to follow spoken clauses. Use a soft target:
// a short complete clause is preferable to filling the line with the next one.
function captionProfile(text, profile) {
  if (!cjk.test(text)) return profile;
  const chinese = profile.locale !== 'ja' && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
  return {...profile,cjk:true,chinese,maxChars:Math.min(profile.maxChars || 24,chinese?18:24),targetCps:7};
}
// A pause is a hint about phrase structure. Keep verified word anchors
// intact. Only estimated boundaries may move a few frames into a nearby lull.
function localPause(activity,t) {
  if(!activity?.rms?.length)return null;
  const {rms,step,threshold}=activity;
  const centre=Math.floor(t/step), radius=Math.ceil(.75/step);
  let peak=0;
  for(let i=Math.max(0,centre-radius);i<Math.min(rms.length,centre+radius);i++)peak=Math.max(peak,rms[i]);
  const limit=Math.min(threshold*.76,peak*.21);
  let best=null;
  for(let i=Math.max(0,centre-radius);i<Math.min(rms.length,centre+radius);){
    if(rms[i]>=limit){i++;continue;}
    const a=i;
    while(i<rms.length && i<centre+radius && rms[i]<limit)i++;
    const duration=(i-a)*step, mid=(i+a)*step/2;
    const distance=Math.abs(t-mid);
    if(duration<.19 || distance>.45)continue;
    const score=Math.min(1,duration/.46)*(1-distance/.5);
    if(!best || score>best.score)best={mid,score};
  }
  return best;
}

// Use the original provider spans instead of spreading time uniformly over
// an entire merged paragraph when the word stream does not match the text.
function segmentClock(segment,letters,profile) {
  const linear=n=>segment.start+(segment.end-segment.start)*n/letters;
  if(!profile.chinese || !profile.activity)return linear;
  const points=[{n:0,t:segment.start}];
  if(speechText(segment.text).length===letters)for(const p of segment.knots||[]){
    if(p.n>points.at(-1).n && p.n<letters && p.t>points.at(-1).t && p.t<segment.end)points.push(p);
  }
  points.push({n:letters,t:segment.end});
  return n=>{
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      if(n<=b.n)return a.t+(b.t-a.t)*(n-a.n)/(b.n-a.n);
    }
    return segment.end;
  };
}

// Protect common multiword expressions that word-level segmentation alone
// may split. The project glossary still protects names and specialist terms.
const phrases = [
  '深思熟虑','深思熟慮','处变不惊','處變不驚','不知不觉','不言而喻','不可或缺','理所当然','毫无疑问','与此同时','换句话说',
  '外来势力','外來勢力','国际舞台','國際舞台','国际秩序','国家利益','核心利益','国家安全','世界各地','国际社会','国际关系',
  '同一套','同一种','同一个','同一份','身份认同','社会结构','扩大合作','直接和间接','直接或间接','安全和稳定','广交朋友','不复存在',
  '公共产品','公共服务','人工智能','信息安全','视频报道','新闻报道','视频报导','新聞報道','经济发展','社会发展','清醒的判断',
  '越来越多','越来越少','越来越大','越来越好','不得不','换言之','这意味着','这就是','这并不代表','多边主义','多元文化',
];

function chineseCut(units, end) {
  const tail=units[end-1].text, head=units[end].text;
  if (punctuation.test(tail)) return -5;
  const left=units.slice(Math.max(0,end-4),end).map(u=>u.text).join('').trimEnd();
  const right=units.slice(end,end+5).map(u=>u.text).join('').trimStart();
  let score=0;
  if (/\s$/u.test(tail) || /^\s/u.test(head)) score-=4;
  if (/^(?:但是|因为|所以|如果|而且|同时|不过|那么|然后|因此|虽然|我们|他们|或者|有的时候|这意味着|之所以|是因为|就觉得|也会|也为|但|才能|只能|以便|例如|比如|看到|为了|从而|更要|纵使|尽管|甚至|近期|如今|对于|还有|另外|而是|以及|我国|这对|各国|有时|这样|也不|便对|了解|以[^的]{1,5}为)/u.test(right)) score-=4;
  if (/^(?:是|如|对|也|来|为|让|将|就|又|仍|并|和|或|以|在)/u.test(right)) score-=1.5;
  if (!/(?:真的|好的|是的|可以)$/u.test(left) && /(?:[可的是把被将向与或和在为对以但也很就更越让给才该每各第从及到能]|一个|还未|已经|必须|需要|一定是|不敢|我们|他们|因此|因为|如果|但是|还是|而且|国际|高度|没有|不会|以及|对于|或者|可能|多么)$/u.test(left)) score+=7;
  if (/^[了的着过吗呢吧地得们性力化者式型度]($|[^于])/u.test(right)) score+=16;
  if (/^[上中下外内里后前]$/u.test(head)) score+=4;
  // ICU may tokenize a compound as a sequence of single Han characters.
  if (/^\p{Script=Han}$/u.test(tail) && /^\p{Script=Han}$/u.test(head) && !/^[是就也而但为]|[了时]$/u.test(head)) score+=5;
  if (/(?:一|两|[零二三四五六七八九十百千万\d])$/u.test(left) && /^[个只条则万亿种名年月日次秒分时点]/u.test(right)) score+=12;
  if (/^[，。！？、：；）》」”]/u.test(right) || /[（《「“]$/u.test(left)) score+=20;
  // Parallel constructions often repeat the object as the next subject.
  if (left.length>=2 && left.slice(-2)===right.slice(0,2)) return -16;
  if (/^是[^否]/u.test(right)) score-=4;
  if (/^.{2}(?:不敢|不能|不愿|不想|必须|需要|将会)/u.test(right)) score-=3;
  if (/(?:有的|或者|一定|不一定|判断|影响|表示|说明|认为|意思|仍然|需要|就是)$/u.test(left) && /^是/u.test(right)) score+=6;
  if (/^(?:有的时候|这意味着|是因为|我们必须|因此|但是|而且|也为)/u.test(right)) score-=5;
  if (/^.{1,4}越/u.test(right) && /越.{1,3}$/u.test(left)) score-=6;
  if (/^(?:不敢|向来|已经|仍然|必须|可以|需要|可能)/u.test(right)) score+=3;
  // A new subject or predicate often starts a clause, even without commas.
  if (/^(?:国际舞台|各国|国家之间|动员|了解|追求|把握|或是|向我们|因此|但是|因为|繁荣和|是更加|之所以|增强了|最近|同一|提供|只能|随后|目前|当时|此外|为此|预计|同时|但这)/u.test(right)) score-=6;
  if (/(?:更多|高度|外来|之所以|一些|这意味着|这说明|这表示|也就是|这样的|自己的|这种|这些|这个问题的|正在|保持|导致|以及|已经|或者是|更加|针对|对于|仍然|不得不在)$/u.test(left)) score+=10;
  if (/^(?:自己的|他们的|我们的|这[个种样]|对于|如何|或是说|例如)/u.test(right) && /(?:追求|保护|维护|把握|进行|坚持|支持|扩大|推动|有些|一些|各国|了解)$/u.test(left)) score+=12;
  if (/^(?:因为|如果|但是|所以|这意味着|因此|我们|他们|我国|各国)/u.test(right) && /(?:的|了|后|时|中|者|们|国|数|题|性)$/u.test(left)) score-=5;
  if (/(?:们|这|所|各|如|多|有|在|与|从|须|向)$/u.test(left) && /^(?:一个|一种|我们|他们|这样|大家)/u.test(right)) score+=7;
  if (/(?:同|靠|一[个份次家项位只条张篇场种则套]|希望|能够|了解|维护好|属于|致力于|拥有|扩大|认为|指出|抵御|涉及|受到|增强了|必须|保护|来自|面对着|采取|直接和|间接和)$/u.test(left)) score+=10;
  if (/^(?:而言|来说|之间|以及其|的发展|和间接|与间接)/u.test(right)) score+=13;
  if (/^(?:和|与|及|或)[^者是]/u.test(right))score+=10;
  if (/^(?:最近|更要|便对|了解|只能|但是|同一|动员|增强了)/u.test(right))score-=4;
  if (/(?:而言|来说|之后|以后|之前|以来|过后|当中|之下|的时候|情况下)$/u.test(left))score-=4;
  if (/^(?:对于|对|向|在|和|为)$/u.test(tail) && !/\s$/u.test(tail))score+=7;
  // One strong cue to a break should not win repeatedly when the same
  // connector matches several grammatical patterns.
  if (/(?:有时|有时候|如今|然而|目前|同时|既然|因此|于是|这意味着|这说明|缺乏|符合|具有|尽管|依然|维护|必须|拥有|需要|之所以|一个|遭到|针对|不少|其中一个)$/u.test(left)) return Math.max(12,score);
  if (/^(?:如今|正在|仍然|还在|此时)/u.test(right) && /(?:舞台|社会|经济|市场|形势|国家|我们|他们|局势)$/u.test(left))score+=12;
  if (/^(?:已经|早已|现在|开始|正在)/u.test(right) && /(?:益|任|务|求|事|题|工作|政策)$/u.test(left))score-=7;
  if (/^(?:之间|之中|方面|之内|以内|以外|以上|以往|以下)/u.test(right))score+=5;
  if (/^(?:有时|有时候|正因如此|这时候|这时|接下来|与此同时|后来|最终|还有|另外)/u.test(right))score-=7;
  return Math.max(-10,score);
}

function bestBreaks(units, profile) {
  const count = units.length;
  const cost = Array(count + 1).fill(Infinity), previous = Array(count + 1);
  cost[0] = 0;
  const gapBreak = profile.gapBreak ?? .7;
  const max = profile.maxChars || (profile.cjk ? 24 : 42);
  const hardMax = max + Math.ceil(max * (profile.cjk ? .2 : .32));
  for (let end = 1; end <= count; end++) {
    const last = units[end - 1], next = units[end];
    const tail = last.text.trim();
    const gap = next ? next.s - last.e : Infinity;
    const mandatory = !next || gap >= gapBreak || last.sp !== next.sp || sentenceEnd.test(tail);
    let penalty = 0;
    if (!mandatory) {
      const ahead = next.text.trim();
      penalty = punctuation.test(tail) || /[–—]$/u.test(tail) ? 0 : 5;
      if (profile.chinese) {
        penalty=last.insideWord ? 50 : chineseCut(units,end);
        const pause=localPause(profile.activity,(last.e+next.s)/2);
        if(pause)penalty-=pause.score*7;
        if(last.providerEnd)penalty-=1.25;
      }
      else if (!profile.cjk) {
        if (weakEnd.test(tail)) penalty += 6;
        if (clauseStart.test(ahead)) penalty -= 3;
        // Prefer "change / and more frequent ..." to "change and more / frequent ...".
        if (/^(?:more|less|fewer|most)$/i.test(tail) && /^(and|or|but)$/i.test(units[end-2]?.text.trim())) penalty += 10;
        if (/^(?:and|or|but)$/i.test(ahead) && /^(?:more|less|fewer|most)$/i.test(units[end+1]?.text.trim())) penalty -= 3;
        if (/^[A-Z]/.test(tail) && /^[A-Z]/.test(ahead) && !punctuation.test(tail)) penalty += 5;
      } else {
        if (/^(?:但是|因为|所以|如果|而且|同时|不过|那么|然后)/u.test(ahead)) penalty -= 2;
        if (/[的把被将向与或和在为对]$/u.test(tail) || /^[了的着过吗呢吧]/u.test(ahead)) penalty += 4;
      }
      penalty -= Math.min(3, Math.max(0,gap) * 8);
    }
    let chars = 0, words = 0;
    for (let start = end - 1; start >= 0; start--) {
      const first = units[start];
      if (start < end - 1) {
        const right = units[start + 1];
        const shortLead = start === 0 && (profile.cjk ? first.chars <= 2 : first.words === 1)
          && right.s - first.e < 1.6 && !punctuation.test(first.text);
        const listItem = !profile.cjk && commaEnd.test(first.text) && commaEnd.test(right.text) && right.s-first.e<=1;
        if ((!shortLead && !listItem && right.s - first.e >= gapBreak) || first.sp !== right.sp || sentenceEnd.test(first.text)) break;
      }
      chars += first.chars;
      words += first.words;
      const duration = Math.max(.04, last.e - first.s);
      if (start < end - 1 && chars > hardMax) break;
      const orphan = profile.cjk ? chars < 4 : words < 3;
      const overflow = Math.max(0, chars / max - 1);
      const overTime = Math.max(0, duration - (profile.maxDur || 5.5));
      const fast = Math.max(0, chars / duration / (profile.targetCps || 17) - 1);
      const target = Math.min(11,max);
      const shape = profile.chinese ? 0.105*(chars-target)**2 + 0.04*Math.max(0,chars-14)**2 + .75*Math.max(0,duration-3.5)**2 : 0;
      const stub=profile.chinese && chars<=5 && !punctuation.test(tail) && !mandatory && (chars<=4 || penalty>=-5) ? 9 : 0;
      const score = cost[start] + (profile.chinese ? 3.4+shape+stub : 5) + penalty + (orphan ? 18 : 0) +
        (duration < .6 ? 12 : 0) + overflow * overflow * 70 + overTime * overTime * 5 +
        2 * (1 - chars / max) ** 2 + Math.min(8, fast * fast * 3);
      if (score < cost[end]) {
        cost[end] = score;
        previous[end] = start;
      }
    }
  }
  const ranges = [];
  for (let end = count; end > 0; end = previous[end]) ranges.push([previous[end], end]);
  return ranges.reverse();
}

function captionPieces(text, terms, segment, mine, reconciled, profile) {
  const boundaries = new Map();
  let total = 0;
  if (reconciled) mine.forEach((word, index) => {
    total += speechText(word.t).length;
    boundaries.set(total, index);
  });
  const tokens = lexicalTokens(text, profile.chinese ? [...terms,...phrases] : terms);
  const units = [];
  const letters = speechText(text).length || 1;
  const estimate = segmentClock(segment,letters,profile);
  let done = 0, buffer = '', start = 0, firstWord = 0;
  for (const token of tokens) {
    buffer += token;
    done += speechText(token).length;
    if (reconciled && !boundaries.has(done)) continue;
    const lastWord = boundaries.get(done);
    const first = mine[firstWord];
    units.push({text:buffer, providerEnd:profile.chinese && segment.knots?.some(p=>p.n===done), chars:length(buffer), words:buffer.trim().split(/\s+/).length,
      s:reconciled ? first?.s ?? segment.start : estimate(start),
      e:reconciled ? mine[lastWord].e : estimate(done), sp:reconciled ? first?.sp : undefined});
    start = done;
    firstWord = lastWord + 1;
    buffer = '';
  }
  if (buffer || !units.length) return [text];
  // Punctuation has no spoken length. A separate unit would reuse a
  // timestamp or fall back to the entire segment's duration.
  for(let i=units.length-1;i>=0 && units.length>1;i--){
    if(speechText(units[i].text)) continue;
    const [mark]=units.splice(i,1);
    const neighbor=units[i] ?? units[i-1];
    neighbor.text=units[i] ? mark.text+neighbor.text : neighbor.text+mark.text;
    neighbor.chars+=mark.chars;
  }
  return bestBreaks(units,profile).map(([a,b])=>units.slice(a,b).map(u=>u.text).join(''));
}

export function segmentWords(words, rules) {
  const units=[];
  words.forEach((w,i)=>{
    const prev=units.at(-1);
    if(prev && prev.sp===w.sp && w.s-prev.e<.3 &&
        (/^[%％‰°.,!?。！？、，]+$/u.test(w.t) || (/\d$/u.test(prev.text) && /^[-–—]\d/.test(w.t)))) {
      prev.text+=w.t;
      prev.chars+=length(w.t);
      prev.e=w.e;
      prev.we=i;
    } else units.push({...w,text:w.t,chars:length(w.t),words:1,ws:i,we:i});
  });
  const result = [];
  let start = 0;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i], next = units[i+1];
    if (next && !sentenceEnd.test(unit.text) && unit.sp === next.sp &&
        (next.s-unit.e < rules.gapBreak || (commaEnd.test(unit.text) && commaEnd.test(next.text) && next.s-unit.e<=1))) continue;
    const run = units.slice(start,i+1);
    const profile = captionProfile(run.map(w=>w.text).join(''),rules);
    if (profile.chinese) {
      const tokens=lexicalTokens(run.map(w=>w.text).join(''),[]);
      let pos=0, boundary=0, j=0;
      for (const unit of run) {
        pos+=unit.text.length;
        while (boundary<pos && j<tokens.length) boundary+=tokens[j++].length;
        unit.insideWord=pos<boundary;
      }
    }
    for (const [a,b] of bestBreaks(run,profile)) {
      const ws = run[a].ws;
      result.push({id:'c'+result.length+'_'+ws,ws,we:run[b-1].we,textOverride:null,startOverride:null,endOverride:null});
    }
    start = i+1;
  }
  return result;
}

export function cleanChineseCaption(text) {
  return text.split('\n').map(line => line
    .replace(/(?![,，])\p{P}/gu, '')
    .replace(/[ \t\u3000]*[,，][ \t\u3000]*/gu, '  ')
    .trim()).join('\n');
}
const finite = value => value != null && value !== '' && Number.isFinite(Number(value));
const inOrder = words => words.every((w,i) => i === 0 || (w.s >= words[i-1].s && w.e >= words[i-1].e));
const unique = list => [...new Set(list)];
export function confidenceReasons(segment) {
  const reasons = [];
  if (finite(segment.logprob) && segment.logprob < -.85) reasons.push('Low recognition confidence; compare with audio.');
  if (finite(segment.noSpeech) && segment.noSpeech > .55) reasons.push('Model reports possible non-speech.');
  if (finite(segment.compress) && segment.compress > 2.6) reasons.push('Repetitive decoding; compare with audio.');
  return reasons;
}
export function normaliseSpeech(data, offset = 0) {
  const words = (data.words || []).filter(w => finite(w.start) && finite(w.end) && Number(w.start) + offset >= 0 && Number(w.end) > Number(w.start))
    .map(w => ({ s: Number(w.start) + offset, e: Number(w.end) + offset, t: String(w.word ?? w.text ?? '').trim(),
      sp: 'S1', edited: false, timingEstimated: !!data.timingEstimated })).filter(w => w.t);
  const segments = (data.segments || []).filter(s => finite(s.start) && finite(s.end) && Number(s.start) + offset >= 0 && Number(s.end) > Number(s.start) && String(s.text || '').trim())
    .map(s => ({ start: Number(s.start) + offset, end: Number(s.end) + offset, text: String(s.text).trim(),
      logprob: finite(s.avg_logprob ?? s.logprob) ? Number(s.avg_logprob ?? s.logprob) : null,
      noSpeech: finite(s.no_speech_prob ?? s.noSpeech) ? Number(s.no_speech_prob ?? s.noSpeech) : null,
      compress: finite(s.compression_ratio ?? s.compress) ? Number(s.compression_ratio ?? s.compress) : null,
      timingEstimated: !!(s.timingEstimated || data.timingEstimated), qualityReasons: [...(s.qualityReasons || [])] }));
  return { words, segments };
}
// Remove only decoded overlap that can be located in the incoming segment's
// word stream. When alignment fails, retain the text and flag the boundary.
export function appendSpeechChunk(target, data, offset, overlap = 0) {
  const incoming = normaliseSpeech(data, offset), cut = offset + overlap;
  for (const s of incoming.segments) {
    if (s.end <= cut) continue;
    if (s.start < cut) {
      const mine = incoming.words.filter(w => (w.s + w.e) / 2 >= s.start - .05 && (w.s + w.e) / 2 <= s.end + .05);
      const same = mine.length && inOrder(mine) && speechText(mine.map(w => w.t).join('')) === speechText(s.text);
      const dropped = mine.filter(w => w.e <= cut);
      if (same && dropped.length) {
        s.text = afterLetters(s.text, speechText(dropped.map(w => w.t).join('')).length).replace(/^[\s,，。.!?！？;；:：]+/u, '');
        s.start = mine[dropped.length]?.s ?? cut;
      } else {
        s.qualityReasons.push('Chunk boundary could not be reconciled; retained overlap text for review.');
        s.timingEstimated = true;
      }
    }
    if (s.text && !target.segments.some(old => speechText(old.text) === speechText(s.text) && Math.abs(old.start - s.start) < .5 && Math.abs(old.end - s.end) < .5))
      target.segments.push(s);
  }
  for (const w of incoming.words) {
    if (w.e <= cut || target.words.some(old => speechText(old.t) === speechText(w.t) && Math.abs(old.s - w.s) < .35 && Math.abs(old.e - w.e) < .35)) continue;
    target.words.push(w);
  }
}
function afterLetters(text, count) {
  let at = 0, seen = 0;
  for (const ch of text) { if (seen >= count) break; at += ch.length; seen += speechText(ch).length; }
  return text.slice(at);
}
function lexicalTokens(text, terms) {
  // Proper names in the user's dictionary, plus common English honorifics,
  // stay together even in a Chinese sentence.
  const protectedRanges = [];
  for (const term of terms.filter(Boolean).sort((a,b) => b.length - a.length)) {
    let at = 0;
    while ((at = text.toLowerCase().indexOf(term.toLowerCase(), at)) >= 0) { protectedRanges.push([at, at + term.length]); at += term.length; }
  }
  for (const match of text.matchAll(/\b(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+[\p{L}\p{M}]+/gu)) protectedRanges.push([match.index, match.index + match[0].length]);
  // Keep currency, numeric ranges, decimal separators and suffixes on a
  // single time anchor even when the recognizer emits punctuation separately.
  for (const match of text.matchAll(/(?:\p{Sc}\s*)?[+-]?\p{N}+(?:[.,]\p{N}+)*(?:\s*[-–—−]\s*\p{Sc}?\p{N}+(?:[.,]\p{N}+)*)?(?:\s*[%％‰°])?/gu)) {
    protectedRanges.push([match.index,match.index+match[0].length]);
  }
  for (const match of text.matchAll(/\p{Script=Latin}+(?:[-‑]\p{Script=Latin}+)+/gu)) protectedRanges.push([match.index,match.index+match[0].length]);
  const raw = [...new Intl.Segmenter(cjk.test(text) ? 'zh' : 'en', { granularity: 'word' }).segment(text)].flatMap(part=>{
    // ICU occasionally joins the end of one clause with the next subject
    // (虾米虾米 becomes 虾 / 米虾 / 米). Restore the repeated word boundary
    // before applying protected glossary ranges.
    if(part.segment.length!==2 || !/^\p{Script=Han}{2}$/u.test(part.segment))return [part];
    const i=part.index+1;
    const repeated=i>=2 && text.slice(i-2,i)===text.slice(i,i+2);
    const connective=/^[性力化者度][也但并又而]$/u.test(part.segment);
    return repeated || connective ? [{index:i-1,segment:text[i-1]},{index:i,segment:text[i]}] : [part];
  });
  const tokens = [];
  for (let i = 0; i < raw.length; i++) {
    let token = raw[i].segment, end = raw[i].index + token.length;
    let protectedEnd = Math.max(end, ...protectedRanges.filter(([a,b]) => a < end && b > raw[i].index).map(([,b]) => b));
    while (i + 1 < raw.length && raw[i + 1].index < protectedEnd) {
      token += raw[++i].segment; end = raw[i].index + raw[i].segment.length;
      protectedEnd = Math.max(protectedEnd, ...protectedRanges.filter(([a,b]) => a < end && b > raw[i].index).map(([,b]) => b));
    }
    if (tokens.length && (closing.test(token) || /^[–—]$/u.test(token))) tokens[tokens.length - 1] += token;
    else tokens.push(token);
  }
  return tokens;
}
export function coalesceSegmentFragments(segments, terms = [], activity=null) {
  const result=[];
  for(const source of [...segments].sort((a,b)=>a.start-b.start)) {
    const s={...source}, prev=result.at(-1);
    // A chunk join can decode one phrase twice. Require a substantial
    // overlap, an exact shared phrase, distinct surrounding text and
    // plausible timing on both sides. Never collapse sequential repeats.
    if(prev && s.start>prev.start && s.end>prev.end && prev.end-s.start>=.8 &&
        (!prev.sp || !s.sp || prev.sp===s.sp)) {
      const overlap=prev.end-s.start;
      const left=prev.text.trimEnd(), right=s.text.trimStart();
      for(let n=Math.min(24,left.length-1,right.length-1);n>=6;n--) {
        const phrase=right.slice(0,n);
        if(!/^\p{Script=Han}+$/u.test(phrase) || !left.endsWith(phrase))continue;
        const close=(duration,str)=>Math.abs(duration*n/length(str)-overlap)<=overlap*.32;
        if(!close(prev.end-prev.start,left) || !close(s.end-s.start,right))continue;
        prev.text=left.slice(0,-n).trimEnd();
        prev.end=s.start;
        prev.timingEstimated=true;
        prev.qualityReasons=[...(prev.qualityReasons||[]),'Repeated text in overlapping audio kept once; verify this cut: '+phrase];
        result.push(s);
        break;
      }
      if(result.at(-1)===s)continue;
    }
    if(prev && /\p{N}$/u.test(prev.text.trimEnd()) && /^[%％‰°][.!?。！？,，]*$/u.test(s.text.trim()) &&
        s.start>=prev.start && s.start<=prev.end+.25 && (!prev.sp || !s.sp || prev.sp===s.sp)) {
      prev.text=prev.text.trimEnd()+s.text.trim();
      prev.end=Math.max(prev.end,s.end);
      continue;
    }
    const longRun=activity && prev && /\p{Script=Han}/u.test(s.text) && /\p{Script=Han}/u.test(prev.text);
    const listItem=prev && commaEnd.test(prev.text) && /^\s*[\p{L}-]+,\s*$/u.test(s.text);
    // Leave room for a final coordinated phrase when a buffer is full.
    const continuationTail=longRun && /^[和与及]/u.test(s.text);
    const groupLimit=continuationTail?41:longRun?36:20;
    const textLimit=continuationTail?155:longRun?120:55;
    if(prev && s.start-prev.end>=-.05 && s.start-prev.end<=(listItem ? 1 : .25) && s.end-prev.start<=groupLimit &&
        length(prev.text+s.text)<=160 && (!prev.sp || !s.sp || prev.sp===s.sp)) {
      const separator=/[A-Za-z0-9,.!?;:]$/.test(prev.text) && /^[A-Za-z0-9]/.test(s.text) ? ' ' : '';
      const joined=prev.text+separator+s.text, boundary=prev.text.length;
      const lexical=[...new Intl.Segmenter('zh',{granularity:'word'}).segment(joined)];
      const splitWord=lexical.some(t=>t.isWordLike && cjk.test(t.segment) && t.index<boundary && t.index+t.segment.length>boundary);
      const name=/\b(?:Dr|Mr|Mrs|Ms|Prof)\.?$/u.test(prev.text) && /^[A-Z][a-z]/.test(s.text);
      const leadingPunct=/^[,，。.!?！？;；:：]/u.test(s.text);
      const left=speechText(prev.text), right=speechText(s.text);
      const termSplit=terms.some(term=>{const normal=speechText(term); for(let i=1;i<normal.length;i++) if(left.endsWith(normal.slice(0,i)) && right.startsWith(normal.slice(i))) return true; return false;});
      const commaTail = !punctuation.test(prev.text) && commaEnd.test(lexicalTokens(s.text, terms)[0] || '');
      const shortEnding = /^[^\s.!?]+(?:\s+[^\s.!?]+)?[.!?](?:\s|$)/u.test(s.text.trim());
      const continuation = !sentenceEnd.test(prev.text) && (!prev.sp || !s.sp || prev.sp === s.sp)
        && (shortEnding || weakEnd.test(prev.text.trim()) || s.text.trim().split(/\s+/).length <= 2 && !cjk.test(s.text) || length(s.text) < 5 ||
            (!punctuation.test(prev.text) && length(prev.text)<textLimit));
      if(listItem || splitWord || name || leadingPunct || termSplit || commaTail || continuation) {
        if(activity && cjk.test(joined)) prev.knots=[...(prev.knots||[]),{n:left.length,t:(prev.end+s.start)/2}];
        prev.text=joined; prev.end=Math.max(prev.end,s.end);
        prev.timingEstimated=!!(prev.timingEstimated || s.timingEstimated);
        for(const [field,fn] of [['logprob',Math.min],['noSpeech',Math.max],['compress',Math.max]]) {
          const values=[prev[field],s[field]].filter(finite).map(Number); prev[field]=values.length?fn(...values):null;
        }
        prev.qualityReasons=unique([...(prev.qualityReasons || []),...(s.qualityReasons || [])]);
        continue;
      }
    }
    result.push(s);
  }
  return result;
}
// Some recognizers return a whole Chinese phrase as one timestamped word.
// Subdivide only that span, retaining its endpoints and marking estimates.
function phraseAnchors(words,terms) {
  return words.flatMap(w=>{
    const chars=speechText(w.t).length;
    if (chars<9 || !/\p{Script=Han}/u.test(w.t) || !(w.e>w.s)) return [w];
    const tokens=lexicalTokens(w.t,terms).filter(token=>speechText(token));
    if(tokens.length<2)return [w];
    let done=0;
    return tokens.map(t=>{
      const s=w.s+(w.e-w.s)*done/chars;
      done+=speechText(t).length;
      return {...w,t,s,e:done===chars?w.e:w.s+(w.e-w.s)*done/chars,timingEstimated:true};
    });
  });
}

export function captionsFromSegments(segments, words, profile, fix = text => text, terms = [], activity=null) {
  const cues = []; let unreconciled = 0;
  for (const s of coalesceSegmentFragments(segments,terms,profile.locale==='ja'?null:activity)) {
    const text = fix(String(s.text || '').trim());
    if (!text || !finite(s.start) || !finite(s.end) || s.end <= s.start) continue;
    const prof = captionProfile(text,{...profile,activity});
    let mine = words.filter(w => (w.s + w.e) / 2 >= s.start - .05 && (w.s + w.e) / 2 <= s.end + .05);
    const reconciled = mine.length > 0 && inOrder(mine) && speechText(mine.map(w => w.t).join('')) === speechText(text);
    if (!reconciled) unreconciled++;
    else if (prof.chinese && length(text)>prof.maxChars) mine=phraseAnchors(mine,terms);
    const pieces = captionPieces(text, terms, s, mine, reconciled, prof);
    let cursor = 0, wordIndex = 0, wordLetters = 0;
    const allLetters = speechText(text).length || length(text) || 1;
    const estimate=segmentClock(s,allLetters,prof);
    let previousEnd=s.start;
    for (const piece of pieces) {
      cursor += speechText(piece).length || (allLetters === length(text) ? length(piece) : 0);
      let start, end;
      if (reconciled) {
        const first = wordIndex;
        while (wordIndex < mine.length && wordLetters < cursor) wordLetters += speechText(mine[wordIndex++].t).length;
        start = mine[first]?.s ?? s.start; end = mine[Math.max(first, wordIndex - 1)]?.e ?? s.end;
      } else {
        start=previousEnd;
        end=estimate(cursor);
        if(prof.chinese && cursor<allLetters){
          const pause=localPause(activity,end);
          if(pause && Math.abs(pause.mid-end)<=.25 && pause.mid>start+.65 && pause.mid<s.end-.65)end=pause.mid;
        }
        previousEnd=end;
      }
      const reasons = [...confidenceReasons(s), ...(s.qualityReasons || [])];
      const estimated = !!s.timingEstimated || (!reconciled && pieces.length > 1) || (reconciled && mine.some(w => w.timingEstimated));
      if (estimated) reasons.push('Split timing is estimated; compare with audio.');
      if (end - start < .6) reasons.push('Short caption; review readability.');
      if (end - start > prof.maxDur) reasons.push('Long caption; review pacing against audio.');
      if (length(piece) > prof.maxChars * 1.4) reasons.push('Long phrase retained to avoid splitting a word or name.');
      if (length(piece) / Math.max(.04,end - start) > prof.targetCps * 1.5) reasons.push('Fast reading speed; review caption breaks.');
      end = Math.max(end, start + .04);
      cues.push({ id: `s${cues.length}`, ws: null, we: null, textOverride: piece.trim(), startOverride: start, endOverride: end,
        orig: { start, end, text: piece.trim() }, timingSource: estimated ? 'estimated' : reconciled ? 'word' : 'segment',
        timingEstimated: estimated, confidence: { logprob: s.logprob ?? null, noSpeech: s.noSpeech ?? null, compress: s.compress ?? null },
        qualityReasons: unique(reasons), suspect: reasons.length > 0 });
    }
  }
  return { cues, unreconciled };
}
// Transcript mode must use the same authoritative prose as Subtitle mode.
// A provider's out-of-order/mismatched word array must never rewrite sentences.
export function transcriptWordsFromSegments(segments, words, fix = text => text, terms = []) {
  if (!segments.length) return words.map((w,i)=>({...w,i,t:fix(w.t)}));
  const result=[];
  for(const s of coalesceSegmentFragments(segments,terms)) {
    const text=fix(String(s.text || '').trim()); if(!text || !(s.end>s.start)) continue;
    const mine=words.filter(w=>(w.s+w.e)/2>=s.start-.05 && (w.s+w.e)/2<=s.end+.05);
    const same=mine.length && inOrder(mine) && speechText(mine.map(w=>fix(w.t)).join(''))===speechText(text);
    if(same) {
      let rest=text;
      for(let i=0;i<mine.length;i++) {
        let cut=i===mine.length-1 ? rest.length : rest.length-afterLetters(rest,speechText(fix(mine[i].t)).length).length;
        while(cut<rest.length && /^[%％‰°\p{Pe}\p{Pf},.!?;:，。！？、；：…]$/u.test(rest[cut])) cut++;
        const t=rest.slice(0,cut).trim(); rest=rest.slice(cut);
        if(t) result.push({...mine[i],t,timingEstimated:!!(mine[i].timingEstimated || s.timingEstimated),timingSource:'word'});
      }
    } else {
      const tokens=lexicalTokens(text,terms), weights=tokens.map(t=>Math.max(1,speechText(t).length)), total=weights.reduce((a,b)=>a+b,0);
      let used=0;
      for(let i=0;i<tokens.length;i++) {
        const from=s.start+(s.end-s.start)*used/total; used+=weights[i];
        const t=tokens[i].trim();
        if(t) result.push({t,s:from,e:s.start+(s.end-s.start)*used/total,sp:'S1',edited:false,timingEstimated:true,timingSource:'estimated'});
      }
    }
  }
  return result.map((w,i)=>({...w,i}));
}
// Never discard a cue swallowed by an overlap. Adjust two partially overlapping
// intervals at a shared boundary; retain nested intervals and flag for a person.
export function sanitiseCaptionTimes(cues, cueTime) {
  const out = [...cues].sort((a,b) => cueTime(a).start - cueTime(b).start).map(c => ({ ...c, qualityReasons: [...(c.qualityReasons || [])] }));
  for (let i = 1; i < out.length; i++) {
    const previous = out[i - 1], current = out[i], a = cueTime(previous), b = cueTime(current);
    if (b.start >= a.end) continue;
    const reason = 'Overlapping recognition timestamps; compare both captions with audio.';
    for (const c of [previous,current]) { c.qualityReasons = unique([...c.qualityReasons,reason]); c.suspect = true; }
    if (b.end > a.end && a.end - b.start < .5) {
      const boundary = (a.end + b.start) / 2;
      previous.endOverride = boundary; current.startOverride = boundary;
    }
  }
  return out;
}
const boilerplate = /未[经經][许許]可[,， ]*不得翻唱或使用|amara\.org|字幕组|subtitles?\s+by|thank(?:s|\s+you)?\s+for\s+watching|谢谢观看|谢谢收看|请不吝点赞|www\.[a-z0-9-]+\.(?:com|org|net)|^(?:音乐|掌声|BGM|MUSIC|APPLAUSE)$/i;
// Only screen isolated endings. Require quiet audio for ordinary sign-offs.
// The music disclaimer has stricter gap, rate and end-of-file checks.
// This runs on recognition data only, never on imports or user scripts.
export function screenQuietOutro(segments, words, activity) {
  const unchanged={segments,words,suppressed:[]};
  if (!activity) return unchanged;
  const {duration,threshold,rms,step}=activity;
  const signoff=/^(?:thank(?:s|you)forwatching|谢谢观看|谢谢收看|感謝觀看|感谢观看|未经许可不得翻唱或使用|未經許可不得翻唱或使用)$/u;
  const ordered=[...segments].sort((a,b)=>a.start-b.start);
  const timed=[...words].sort((a,b)=>a.s-b.s);
  const source=ordered.length ? ordered : timed.map(w=>({text:w.t,start:w.s,end:w.e}));
  const last=source.at(-1);
  if(!last || duration-last.end>4 || last.end>duration+.5) return unchanged;
  for(let i=source.length-1;i>=Math.max(1,source.length-7);i--){
    const from=source[i].start;
    if(last.end-from>5) break;
    if(from-source[i-1].end<3 || !signoff.test(speechText(source.slice(i).map(s=>s.text).join('')))) continue;
    if(timed.some(w=>w.e>last.end+.5)) return unchanged;
    const start=Math.max(0,Math.floor((from-.1)/step));
    const stop=Math.min(rms.length,Math.ceil((last.end+.1)/step));
    // A short stock music-rights caption after a long speech gap can
    // occur over an audible credit sting. Preserve it in suppressed data.
    const credits=/^未[经經][许許]可不得翻唱或使用$/u.test(speechText(source.slice(i).map(s=>s.text).join(''))) &&
      from-source[i-1].end>=8 && last.end-from<=1.8 && duration-last.end<=.75;
    if(start>=stop || !rms.some(v=>v>threshold) || (!credits && rms.subarray(start,stop).some(v=>v>Math.min(threshold*.45,.012)))) return unchanged;
    const tail=timed.filter(w=>w.s>=from-.25);
    if(tail.length && !signoff.test(speechText(tail.map(w=>w.t).join('')))) return unchanged;
    return {segments:ordered.slice(0,i),words:timed.slice(0,timed.length-tail.length),suppressed:source.slice(i)};
  }
  return unchanged;
}

export function reviewCaptionQuality(cues, cueText, cueTime) {
  let removed = 0; const out = [];
  for (const c of cues) {
    const text = cueText(c);
    if (!String(text).trim()) { removed++; continue; }
    const reasons = [...(c.qualityReasons || [])];
    if (boilerplate.test(text)) reasons.push('Possible boilerplate or non-speech; retained for audio review.');
    const prev = out.at(-1);
    if (prev && speechText(text) && speechText(text) === speechText(cueText(prev)) && cueTime(c).start - cueTime(prev).end < 1)
      reasons.push('Immediate repeated phrase; retained because repetition may be genuine.');
    if (prev && /[\p{Script=Han}]/u.test(text) && cueTime(c).start-cueTime(prev).end<.5) {
      const before=speechText(cueText(prev)), after=speechText(text);
      for(let n=Math.min(16,before.length,after.length);n>=5;n--){
        if(before.endsWith(after.slice(0,n))){
          reasons.push('Repeated phrase across a cut; check the recording.');
          break;
        }
      }
    }
    out.push({ ...c, qualityReasons: unique(reasons), suspect: !!c.suspect || reasons.length > 0 });
  }
  return { cues: out, removed };
}
// Energy is only a screen for possible missing speech. Bridge brief phonetic
// pauses, use a robust noise floor (not the loudest peak), and never retry
// uncovered quiet intervals simply because they are long.
export function audioActivity(samples, rate = 16000) {
  const win = Math.max(1, Math.floor(rate * .05)), n = Math.ceil(samples.length / win), rms = new Float32Array(n);
  for (let i=0; i<n; i++) { let sum=0; const end=Math.min(samples.length,(i+1)*win); for(let j=i*win;j<end;j++) sum+=samples[j]*samples[j]; rms[i]=Math.sqrt(sum/Math.max(1,end-i*win)); }
  const sorted = [...rms].sort((a,b)=>a-b);
  const threshold = Math.max(.002, (sorted[Math.floor(n*.2)] || 0)*3, (sorted[Math.floor(n*.9)] || 0)*.12);
  return { rms, threshold, step: win/rate, duration: samples.length/rate };
}
export function activityFraction(activity, from, to) {
  const first=Math.max(0,Math.floor(from/activity.step)), last=Math.min(activity.rms.length,Math.ceil(to/activity.step));
  let active=0; for(let i=first;i<last;i++) if(activity.rms[i]>activity.threshold) active++;
  return active/Math.max(1,last-first);
}
export function missingAudioRanges(activity, covered, minActive = .55) {
  const spans = covered.map(([from,to])=>[from-.15,to+.15]).sort((a,b)=>a[0]-b[0]);
  const ranges=[]; let index=0, from=null, last=null, active=0;
  const flush=()=> { if(from != null && active*activity.step>=minActive && last-from>=.65)
    for(let a=from;a<last;a+=18) ranges.push({from:a,to:Math.min(last,a+18),activeSeconds:active*activity.step});
    from=null; last=null; active=0; };
  for(let i=0;i<activity.rms.length;i++) {
    const time=i*activity.step;
    while(index<spans.length && spans[index][1]<time) index++;
    const isCovered=index<spans.length && spans[index][0]<=time;
    if(isCovered) { flush(); continue; }
    if(activity.rms[i]>activity.threshold) { if(from==null) from=time; last=Math.min(activity.duration,time+activity.step); active++; }
    else if(from!=null && time-last>.3) flush();
  }
  flush(); return ranges;
}
export function acceptableRepair(data, offset, range, existing, activity) {
  const result=normaliseSpeech(data,offset), accepted=[];
  for(const s of result.segments) {
    if(s.start<range.from-.35 || s.end>range.to+.35 || confidenceReasons(s).length || boilerplate.test(s.text)) continue;
    if(activityFraction(activity,s.start,s.end)<.18 || existing.some(old=>s.start<old.end-.02 && s.end>old.start+.02)) continue;
    s.repaired=true;
    s.qualityReasons.push('Possible missing audio recovered automatically; confirm against audio.');
    accepted.push(s);
  }
  return { segments: accepted, words: result.words.filter(w=>accepted.some(s=>w.s>=s.start-.05 && w.e<=s.end+.05)) };
}
// Conservative UTF-8 byte budget also bounds tokens without guessing that
// 224 Whisper tokens equals 224 characters. Keep terminology and latest tail.
export function buildSpeechPrompt(terms = [], tail = '', budget = 192) {
  const size = value => new TextEncoder().encode(value).length;
  let seed=''; for(const term of terms.filter(Boolean)) { const candidate=seed ? seed+'、'+term : term; if(size(candidate)>Math.floor(budget*.55)) continue; seed=candidate; }
  let context=''; for(const ch of [...String(tail).trim()].reverse()) { if(size(seed+'\n'+ch+context)>budget) break; context=ch+context; }
  return [seed,context].filter(Boolean).join('\n');
}
export function correctGlossary(text, rules) {
  let result=text;
  for(const [from,to] of rules) {
    if(!from) continue;
    const escaped=from.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const before=/^[A-Za-z0-9]/.test(from) ? '(?<![\\p{Script=Latin}\\p{N}_])' : '';
    const after=/[A-Za-z0-9]$/.test(from) ? '(?![\\p{Script=Latin}\\p{N}_])' : '';
    result=result.replace(new RegExp(before+escaped+after,'giu'),()=>to);
  }
  return result;
}

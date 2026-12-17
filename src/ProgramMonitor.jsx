import React, { useEffect, useRef, useState } from 'react';
import { programClips, sourceTime } from './timeline.js';

function Layer({ clip, url, time, playing, rate, volume, muted, audio, register, onError, onMetadata }) {
  const ref = useRef(null);
  const latest = useRef();
  latest.current = { time, playing, rate, volume, muted };
  const sync = () => {
    const el = ref.current, state = latest.current;
    if (!el) return;
    el.muted = !audio || state.muted;
    el.volume = Math.max(0, Math.min(1, state.volume * (clip.gain ?? 1)));
    el.playbackRate = state.rate;
    const target = Math.max(0, sourceTime(clip, state.time));
    if (el.readyState && Math.abs(el.currentTime - target) > (state.playing ? 0.15 : 0.005)) el.currentTime = target;
    if (state.playing && el.paused && el.readyState >= 2) {
      el.play().catch(error => { if (error.name !== 'AbortError') onError('Playback was blocked. Press Play again or reconnect the source.'); });
    } else if (!state.playing && !el.paused) el.pause();
  };
  useEffect(sync, [time, playing, rate, volume, muted, clip.sin, clip.pin]);
  useEffect(() => { register(clip.id, ref.current); return () => { register(clip.id, null); }; }, [clip.id]);
  const Tag = audio ? 'audio' : 'video';
  return <Tag ref={el => { ref.current = el; register(clip.id, el); }} src={url} preload="auto" playsInline
    onLoadedMetadata={e => { onMetadata(clip.assetKey, e.currentTarget.duration); sync(); }} onCanPlay={sync}
    onError={() => onError('Source unavailable or unsupported. Reconnect Iconik or relink the local file in Media Pool.')}
    style={audio ? { display: 'none' } : { position: 'absolute', inset: 0, width: '100%', height: '100%',
      objectFit: 'contain', background: 'transparent', opacity: clip.opacity ?? 1,
      transform: `translate(${clip.x || 0}%, ${clip.y || 0}%) scale(${clip.scale ?? 1})` }} />;
}

export default function ProgramMonitor({ openPool, doc, media, time, playing, rate, volume, muted, cc, duration, onTime, onStop, onMetadata }) {
  const elements = useRef(new Map());
  const latest = useRef();
  const [error, setError] = useState('');
  const [buffering, setBuffering] = useState(false);
  const active = programClips(doc, time);
  latest.current = { doc, media, time, rate, duration, onTime, onStop };
  const register = (id, el) => el ? elements.current.set(id, el) : elements.current.delete(id);
  const fail = message => { setError(message); onStop(); };
  useEffect(() => { setError(''); }, [playing, time, media]);
  useEffect(() => {
    if (!playing) { setBuffering(false); return; }
    let raf, last = performance.now();
    const tick = now => {
      const s = latest.current;
      const visible = programClips(s.doc, s.time);
      const layers = [...visible.video, ...visible.audio].filter(c=>s.media[c.assetKey]?.mediaKind!=='image');
      const missing = layers.some(c => !s.media[c.assetKey]?.url);
      if (missing) { fail('Timeline source is offline. Relink it or reconnect Iconik in Media Pool.'); return; }
      const waiting = layers.some(c => {
        const el = elements.current.get(c.id);
        return !el || el.readyState < 2 || el.seeking;
      });
      setBuffering(waiting);
      if (!waiting) {
        const next = Math.min(s.duration, s.time + Math.min((now - last) / 1000, 0.1) * s.rate);
        s.onTime(next);
        if (next >= s.duration) { s.onStop(); return; }
      } else {
        // Hold all sources at the project frame while any layer buffers.
        for (const el of elements.current.values()) if (!el.paused) el.pause();
      }
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const captions = active.text.filter(c => c.kind === 'subtitle');
  const offline = [...active.video,...active.audio].some(c => !media[c.assetKey]?.url);
  return <div className="vstage" aria-label="Program monitor" style={{ background: '#000', overflow: 'hidden' }}>
    {active.video.map(c => {
      const asset = media[c.assetKey];
      if (!asset?.url) return null;
      if (asset.mediaKind==='image') return <img key={c.id} alt={c.title} src={asset.url}
        onError={()=>fail('Image unavailable. Relink it in Media Pool.')}
        style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain',
          opacity:c.opacity ?? 1,transform:`translate(${c.x || 0}%, ${c.y || 0}%) scale(${c.scale ?? 1})`}}/>;
      return <Layer key={c.id} clip={c} url={asset.url}
        {...{time,playing,rate,volume,muted,register,onMetadata}} onError={fail}/>;
    })}
    {active.audio.map(c => media[c.assetKey]?.url && <Layer key={c.id} audio clip={c} url={media[c.assetKey].url}
      {...{ time, playing, rate, volume, muted, register, onMetadata }} onError={fail} />)}
    <div style={{position:'absolute',inset:'35% 8% auto',textAlign:'center',color:'white',fontSize:24,
      whiteSpace:'pre-wrap',overflowWrap:'anywhere',textShadow:'0 2px 4px black',pointerEvents:'none'}}>
      {active.text.filter(c=>c.kind==='overlay').map(c=><div key={c.id}>{c.text || c.title}</div>)}
    </div>
    {!doc.clips.length && <div className="cut-monitor-empty">Add a Story card or media to start your preview</div>}
    {offline && <div className="cut-monitor-empty">
      <p>Source offline</p>
      <button className="btn pri" onClick={openPool}>Relink in Media Pool</button>
    </div>}
    {cc && ['Top','Middle','Bottom'].map(position => {
      const lines = captions.filter(c => (c.captionStyle?.position || 'Bottom') === position);
      if (!lines.length) return null;
      return <div key={position} className="vcc" style={position === 'Bottom' ? {} :
        {bottom:'auto',top:position==='Top'?'5%':'50%',transform:position==='Middle'?'translateY(-50%)':undefined}}>
        {lines.map(c => {
          const s=c.captionStyle || {};
          return <div key={c.id} style={{textAlign:(s.align || 'Center').toLowerCase()}}>
            <span style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:s.size || 18,
              fontFamily:({Serif:'Georgia, serif',Monospace:'monospace'})[s.font] || 'system-ui',
              background:({Light:'#ffffffe0',None:'transparent'})[s.background] || '#101114d9',
              color:s.color || '#ffffff'}}>{c.text ?? c.title}</span></div>;
        })}
      </div>;
    })}
    {!offline && (error || buffering) && <div role="status" style={{ position: 'absolute', top: 8, left: 8, right: 8,
      color: 'white', background: '#181818dd', padding: 8, fontSize: 12 }}>{error || 'Buffering sources…'}</div>}
  </div>;
}

import {VetCard} from './SubtitleVet.jsx';
import {X} from 'lucide-react';
import React, { useEffect, createContext, useContext, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
export const AIReviewContext = createContext({ flags: [], activeAsset: '', editTrack: 'A' });
export function ReviewHint({ kind, id, track, assetKey, wordStart, wordEnd, startTime, endTime }) {
  const review = useContext(AIReviewContext), [open, setOpen] = useState(false);
  const button = useRef(null);
  const popup = useRef(null);
  const bounds = button.current?.getBoundingClientRect();
  useEffect(()=>{
    if (!open) return;
    const outside = e => {
      if (!button.current?.contains(e.target) && !popup.current?.contains(e.target)) setOpen(false);
    };
    const escape = e => { if (e.key==='Escape') setOpen(false); };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    document.addEventListener('scroll',outside,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',escape);
      document.removeEventListener('scroll',outside,true);
    };
  },[open]);
  const flags = review.flags.filter(flag => {
    if (kind !== 'multi' && flag.assetKey && flag.assetKey !== (assetKey ?? review.activeAsset)) return false;
    if (kind === 'transcript') return flag.track !== 'B' && (flag.kind === 'word' ? +flag.id >= wordStart && +flag.id <= wordEnd : flag.kind === 'cue' && (flag.ws != null ? flag.we >= wordStart && flag.ws <= wordEnd : flag.end > startTime && flag.start < endTime));
    return flag.kind === kind && flag.id === id && (kind === 'card' || !flag.track || flag.track === (track ?? review.editTrack));
  });
  if (!flags.length) return null;
  const label=flags.every(f=>f.origin==='vet')?'Vet':flags.some(f=>f.origin==='vet')?'Review':'AI';
  return <span className="ai-hint" onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
    <button ref={button} type="button" className="ai-flag" aria-label={`${label} flags: ${flags.length}`} aria-expanded={open}
      onClick={() => setOpen(true)} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>{label} {flags.length}</button>
    {open && createPortal(<div ref={popup} role="dialog" aria-label={label==='AI'?'AI review hint':'Vet review hint'}
      className="ai-popover" onClick={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()}
      style={{position:'fixed',zIndex:10000,left:Math.max(8,Math.min(window.innerWidth-328,bounds?.left||8)),
        top:Math.max(8,Math.min(window.innerHeight-265,(bounds?.bottom||8)+5))}}>
      <button className="hint-close" aria-label="Close hint" onClick={()=>setOpen(false)}><X size={14}/></button>
      {flags.map(f=>f.origin==='vet' ?
        <VetCard key={f.key} flag={f} onReveal={()=>{setOpen(false);review.reveal(f);}}
          onApply={()=>review.apply(f)} onDismiss={()=>review.dismiss(f)}/> :
        <div className="ai-explanation" key={f.reviewId}>
          <button className="vet-seek" onClick={()=>{setOpen(false);review.reveal(f);}}>
            {f.presetLabel} {f.track && '· Sub '+f.track} {Number.isFinite(f.start) && '· '+f.start.toFixed(2)+'s'}
          </button>
          <span>{f.stale ? 'Content changed. Run review again.' : f.reason}</span>
          {f.suggestion!=null && <strong>{f.suggestion || 'Remove text'}</strong>}
          <div className="vet-actions">
            {f.suggestion!=null && <button className="pri" aria-label="Apply suggestion" disabled={f.stale} onClick={()=>review.apply(f)}>Apply</button>}
            <button aria-label="Dismiss flag" onClick={()=>review.dismiss(f)}>Dismiss</button>
          </div>
        </div>)}
    </div>,document.body)}
  </span>;
}

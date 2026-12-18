import React,{useRef,useState} from 'react';
import {safeReferences} from './production-script.js';
import './story-references.css';

export function ReferenceImages({row,patch}){
  const viewer=useRef(),[image,show]=useState('');
  const images=safeReferences(row.references);
  const page=row.sourcePage;
  const subtitle=page?'PDF · p. '+page+(row.sourceLastPage>page?'–'+row.sourceLastPage:''):row.referenceTime;
  return <div className="reference-cell">
    {subtitle&&<small>{subtitle}{row.sourceNumber?' · No. '+row.sourceNumber:''}</small>}
    {images.map((src,i)=><button type="button" className="ref-image" aria-label={'Enlarge reference '+(i+1)} key={i}
      onClick={()=>{show(src);viewer.current.showModal()}}>
      <img loading="lazy" src={src} alt={'Reference '+(i+1)}/>
    </button>)}
    {patch?<textarea aria-label="Reference notes" placeholder="Reference notes" rows={Math.min(10,Math.max(2,(row.referenceNote||'').split('\n').length))}
      value={row.referenceNote||''} onChange={e=>patch({referenceNote:e.target.value})}/>:row.referenceNote}
    {!!images.length&&<dialog className="ref-zoom" ref={viewer} onClick={()=>viewer.current.close()} aria-label="Reference image">
      <button type="button" autoFocus>Close</button>{image&&<img src={image} alt="Enlarged reference"/>}
    </dialog>}
  </div>;
}

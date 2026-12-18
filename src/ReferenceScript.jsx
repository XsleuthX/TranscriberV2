import React,{useEffect,useRef,useState} from 'react';
import {FileText,Upload,X} from 'lucide-react';
import {readScript,scriptBatches,scriptPrompt,parseScript} from './reference-script.js';
import {buildProductionRows} from './production-script.js';
import {ReferenceImages} from './StoryReferences.jsx';
import {storyRole} from './story-cards.js';

export default function ReferenceScript({ask,model,provider,readOnly,hasKey,onKey,onClose,onApply,format}) {
  const dialog=useRef(), picker=useRef(), job=useRef();
  const [source,setSource]=useState(''), [name,setName]=useState('');
  const [mode,setMode]=useState('reconstruct'), [brief,setBrief]=useState('');
  const [status,setStatus]=useState(''), [error,setError]=useState(''), [result,setResult]=useState(null);
  const [feature,setFeature]=useState(false);
  const [pdf,setPDF]=useState(null), [keepImages,setImages]=useState(true), [fps,setFps]=useState(0);
  const [useTable,setTable]=useState(true),[reviewOnly,setReview]=useState(false);
  const local=mode==='reconstruct' && !!pdf?.blocks?.length && useTable;
  const checks=result?.filter(r=>r.cards.some(c=>c.review))||[];
  const batches=()=>scriptBatches(source);
  let count=0;
  try { count=batches().length; } catch { /* Show size errors on Analyze. */ }
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return ()=>{job.current?.abort();el.close();};
  },[]);
  async function load(file) {
    if(!file)return;
    const task=job.current=new AbortController();
    setStatus('Reading file…');setError('');setSource('');setName('');setPDF(null);setTable(true);setFps(0);
    try {
      const layout=/\.pdf$/i.test(file.name)?await (await import('./pdf-layout.js')).readPDF(file,task.signal,setStatus,keepImages):null;
      const value=layout?.source??await readScript(file);
      task.signal.throwIfAborted();
      setPDF(layout);setSource(value);setName(file.name);
    } catch(e){setError(task.signal.aborted?'Import cancelled.':e.message);}
    finally{job.current=null;setStatus('');}
  }
  async function analyze(){
    setReview(false);setError('');
    if(local){setResult(buildProductionRows(pdf.blocks,fps));return;}
    const task=new AbortController();
    job.current=task;
    setError('');
    try{
      const parts=batches(), rows=[];
      for(const [i,part] of parts.entries()){
        setStatus('Analyzing '+(i+1)+' of '+parts.length+'…');
        const raw=await ask(scriptPrompt(part,mode,brief,feature),task.signal);
        task.signal.throwIfAborted();
        rows.push(...parseScript(raw,part,mode));
      }
      setResult(rows);
    }catch(e){setError(task.signal.aborted?'Analysis canceled. Your story is unchanged.':e.message);}
    finally{job.current=null;setStatus('');}
  }
  return <dialog ref={dialog} aria-label="Analyze Reference Script" className="ref-dialog script-dialog"
    onCancel={e=>{e.preventDefault();onClose();}}>
    <header>
      <div className="ref-icon"><FileText size={21}/></div>
      <h2>Analyze Reference Script</h2>
      <span className="ref-model">{local?'On this device':model}</span>
      <button className="ref-close" aria-label="Close script analysis" onClick={onClose}><X size={18}/></button>
    </header>
    {result ? <div className="script-preview">
      <div className="script-summary"><h3>Story preview · {result.filter(r=>!r.band).length} rows</h3>
        {!!checks.length&&<button className="ref-secondary" aria-pressed={reviewOnly} onClick={()=>setReview(v=>!v)}>{reviewOnly?'Show all rows':checks.length+' rows to check'}</button>}</div>
      <p>Review the draft before adding it. Cards start unlinked so you can choose footage later.</p>
      <table><thead><tr><th>No.</th><th>Script / 画面</th><th>Instructions</th>{local&&<th>Reference</th>}</tr></thead>
        <tbody>{(reviewOnly?checks:result).map((row,i)=>row.isSection?
          <tr className={'pdf-band '+row.band} key={row.id}><td>§</td><td colSpan={3}>{row.sectionLabel}</td></tr>:
          <tr className={row.band?'pdf-band '+row.band:''} key={row.id}><td>{row.sourceNumber||(row.band?'§':i+1)}</td>
          {['video','audio'].map(col=><td key={col}>{row.cards.filter(c=>c.col===col).map(c=>{
            const role=storyRole(c);
            return <div key={c.id} className="family-choice" data-family={role.family}>
              <b>{role.text}</b>
              {c.title && c.title!==role.text && <div>{c.title}</div>}
              {c.sourceTC && <div><small>{c.sourceTC}</small></div>}
              {c.review && <div className="pdf-review">{c.review}</div>}
              {!c.sourceTC && c.sout>c.sin && <small>{format(c.sin)} → {format(c.sout)}</small>}
              <div>{c.body}</div>
              {c.notes && <div className="script-note">{c.notes}</div>}
            </div>;
          })}</td>)}{local&&<td><ReferenceImages row={row}/></td>}</tr>)}</tbody>
      </table>
    </div> : <div className="ref-content">
      <fieldset disabled={!!status} className="ref-side">
        <div className="ref-group">
          <button className="ref-secondary pdf-select" onClick={()=>picker.current.click()}><Upload size={17}/> {name?'Choose another file':'Open PDF or script'}</button>
          <input type="file" aria-label="Script file" accept=".pdf,application/pdf,.docx,.txt,.md,.srt,.vtt,.tsv,.csv" hidden ref={picker}
            onChange={e=>{load(e.target.files?.[0]);e.target.value='';}}/>
          <small>{name || 'PDF up to 200 MB · DOCX, TXT, MD, SRT, VTT, TSV or CSV up to 12 MB'}</small>
          {!name&&<label className="ref-line"><input type="checkbox" checked={keepImages} onChange={e=>setImages(e.target.checked)}/> Include PDF reference images</label>}
        </div>
        <label className="ref-group">Create
          <select value={mode} onChange={e=>setMode(e.target.value)}>
            <option value="reconstruct">Recreate original script</option>
            <option value="template">Reusable template</option>
            <option value="rewrite">Rewrite for a new brief</option>
          </select>
        </label>
        {mode!=='reconstruct'&&<label className="ref-group">Story structure<select value={feature?'feature':'original'} onChange={e=>setFeature(e.target.value==='feature')}>
          <option value="original">Follow the source</option><option value="feature">Feature story 人物特写</option></select></label>}
        {mode==='rewrite' && <label className="ref-group">New brief<textarea rows={5} maxLength={1800} value={brief} onChange={e=>setBrief(e.target.value)}/></label>}
        {!!pdf?.blocks.length&&mode==='reconstruct'&&<>
          <label className="ref-line"><input type="checkbox" checked={useTable} onChange={e=>setTable(e.target.checked)}/> Recreate table locally</label>
          {local&&<label className="ref-group">Source frame rate
            <select value={fps} onChange={e=>setFps(+e.target.value)}>
              <option value="0">Keep original timecodes</option>{[24,25,30,50,60].map(f=><option key={f} value={f}>{f} fps</option>)}
            </select>
          </label>}
        </>}
      </fieldset>
      <div className="ref-main">
        {status&&<div role="progressbar" className="pdf-reading">{status}</div>}
        {pdf&&<div className="pdf-info">
          <b>{pdf.pages} pages{local?' · '+pdf.blocks.filter(b=>b.number).length+' story rows · '+pdf.blocks.filter(b=>b.pictures.length).length+' illustrated rows':''}</b>
          {!!pdf.skipped.length&&<p role="alert">No readable text on pages {pdf.skipped.join(', ')}. Check for scanned pages.</p>}
          {local&&!!pdf.other.length&&<p role="alert">Pages {pdf.other.join(', ')} have no matching grid. Switch off local reconstruction for a text analysis of all readable pages.</p>}
        </div>}
        {local?<div className="pdf-intro">
          <h3>Production table detected</h3>
          <p>Preview the selects, sync groups and music cues before adding them to Story. Text outside the table stays out of this import.</p>
          <p>{fps?'Converts valid frame times using '+fps+' fps. Check against each source before linking.':'For mixed cameras, original frame codes stay as written until you set clip timing.'}</p>
          <small>No API key needed. Only the extracted rows and references are saved in the project.</small>
        </div>:<>
        <label className="ref-group">Script text
          <textarea rows={14} value={source} disabled={!!status} onChange={e=>{setSource(e.target.value);setError('');}}
            placeholder="Open a PDF or paste a script. Review the text before AI analysis."/>
        </label>
        {pdf&&<small>Text mode omits images, styles and the original grid. Remove private information before sending.</small>}
        <small>Analyze sends this text{mode==='rewrite'?' and your brief':''} to {{anthropic:'Anthropic',openai:'OpenAI',deepseek:'DeepSeek'}[provider] || provider}{count>1?' in '+count+' batches':''}. Provider charges may apply.</small></>}
      </div>
    </div>}
    <footer>
      <div className="ref-feedback" role={error?'alert':'status'}>{error || status || (result?'Adds a new section. Undo removes it.':'')}</div>
      {result ? <>
        <button className="ref-secondary" onClick={()=>setResult(null)}>Back</button>
        <button className="ref-primary" disabled={readOnly} onClick={()=>onApply([
          {id:crypto.randomUUID(),isSection:true,label:'Reference script',sectionLabel:name.replace(/\.[^.]+$/,'') || 'Reference script',cards:[]},...result
        ])}>Add to Story</button></> :
        status ? <button className="ref-secondary" onClick={()=>job.current ? job.current.abort() : onClose()}>Cancel</button> :
        local ? <button className="ref-primary" disabled={readOnly} onClick={analyze}>Preview table</button> :
        !hasKey ? <button className="ref-primary" onClick={onKey}>Set API key</button> :
        <button className="ref-primary" disabled={readOnly || !source.trim() || (mode==='rewrite' && !brief.trim())} onClick={analyze}>Analyze script</button>}
    </footer>
  </dialog>;
}

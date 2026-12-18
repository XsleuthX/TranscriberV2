import React,{useEffect,useRef,useState} from 'react';
import {FileText,Upload,X} from 'lucide-react';
import {readScript,scriptBatches,scriptPrompt,parseScript} from './reference-script.js';
import {storyRole} from './story-cards.js';

export default function ReferenceScript({ask,model,provider,readOnly,hasKey,onKey,onClose,onApply,format}) {
  const dialog=useRef(), picker=useRef(), job=useRef();
  const [source,setSource]=useState(''), [name,setName]=useState('');
  const [mode,setMode]=useState('reconstruct'), [brief,setBrief]=useState('');
  const [status,setStatus]=useState(''), [error,setError]=useState(''), [result,setResult]=useState(null);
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
    setStatus('Reading file…');setError('');
    try {
      const value=await readScript(file);
      setSource(value);setName(file.name);
    } catch(e){setError(e.message);}
    finally{setStatus('');}
  }
  async function analyze(){
    const task=new AbortController();
    job.current=task;
    setError('');
    try{
      const parts=batches(), rows=[];
      for(const [i,part] of parts.entries()){
        setStatus('Analyzing '+(i+1)+' of '+parts.length+'…');
        const raw=await ask(scriptPrompt(part,mode,brief),task.signal);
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
      <span className="ref-model">{model}</span>
      <button className="ref-close" aria-label="Close script analysis" onClick={onClose}><X size={18}/></button>
    </header>
    {result ? <div className="script-preview">
      <h3>Story preview · {result.length} rows</h3>
      <p>Review the draft before adding it. Cards start unlinked so you can choose footage later.</p>
      <table><thead><tr><th>No.</th><th>Script / 画面</th><th>Instructions</th></tr></thead>
        <tbody>{result.map((row,i)=><tr key={row.id}><td>{i+1}</td>
          {['video','audio'].map(col=><td key={col}>{row.cards.filter(c=>c.col===col).map(c=>{
            const role=storyRole(c);
            return <div key={c.id} className="family-choice" data-family={role.family}>
              <b>{role.text}</b>
              {c.title && c.title!==role.text && <div>{c.title}</div>}
              {c.sout>c.sin && <small>{format(c.sin)} → {format(c.sout)}</small>}
              <div>{c.body}</div>
              {c.notes && <div className="script-note">{c.notes}</div>}
            </div>;
          })}</td>)}</tr>)}</tbody>
      </table>
    </div> : <div className="ref-content">
      <fieldset disabled={!!status || !hasKey} className="ref-side">
        <div className="ref-group">
          <button className="ref-secondary" onClick={()=>picker.current.click()}><Upload size={15}/> Upload script</button>
          <input type="file" aria-label="Script file" accept=".docx,.txt,.md,.srt,.vtt,.tsv,.csv" hidden ref={picker}
            onChange={e=>{load(e.target.files?.[0]);e.target.value='';}}/>
          <small>{name || 'Word (.docx), TXT, Markdown, SRT, VTT, TSV or CSV'}</small>
        </div>
        <label className="ref-group">Create
          <select value={mode} onChange={e=>setMode(e.target.value)}>
            <option value="reconstruct">Recreate original script</option>
            <option value="template">Reusable template</option>
            <option value="rewrite">Rewrite for a new brief</option>
          </select>
        </label>
        {mode==='rewrite' && <label className="ref-group">New brief<textarea rows={5} maxLength={1800} value={brief} onChange={e=>setBrief(e.target.value)}/></label>}
      </fieldset>
      <div className="ref-main">
        <label className="ref-group">Script text
          <textarea rows={14} value={source} disabled={!!status || !hasKey} onChange={e=>{setSource(e.target.value);setError('');}}
            placeholder={hasKey?"Paste a script or upload a file. You can edit the text here before analysis.":"Set an API key for this provider before loading your script."}/>
        </label>
        <small>Analyze sends this text{mode==='rewrite'?' and your brief':''} to {{anthropic:'Anthropic',openai:'OpenAI',deepseek:'DeepSeek'}[provider] || provider}{count>1?' in '+count+' batches':''}. Provider charges may apply.</small>
      </div>
    </div>}
    <footer>
      <div className="ref-feedback" role={error?'alert':'status'}>{error || status || (result?'Adds a new section. Undo removes it.':'')}</div>
      {result ? <>
        <button className="ref-secondary" onClick={()=>setResult(null)}>Back</button>
        <button className="ref-primary" disabled={readOnly} onClick={()=>onApply([
          {id:crypto.randomUUID(),isSection:true,sectionLabel:name.replace(/\.[^.]+$/,'') || 'Reference script',cards:[]},...result
        ])}>Add to Story</button></> :
        status ? <button className="ref-secondary" onClick={()=>job.current ? job.current.abort() : onClose()}>Cancel</button> :
        !hasKey ? <button className="ref-primary" onClick={onKey}>Set API key</button> :
        <button className="ref-primary" disabled={readOnly || !source.trim() || (mode==='rewrite' && !brief.trim())} onClick={analyze}>Analyze script</button>}
    </footer>
  </dialog>;
}

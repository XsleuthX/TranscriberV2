import DriveSharing from './DriveSharing.jsx';
import {canEdit} from './project-delta.js';
import React, { useEffect, useRef, useState } from 'react';
import { WORKSPACE_NAMES } from './collaboration-activity.js';
import './collaboration.css';

function fieldLabel({path},base) {
  const fields = {projectName:'Project title',textOverride:'Text',startOverride:'Start time',endOverride:'End time',
    words:'Transcript',body:'Body',label:'Label',title:'Title','(order)':'Order'};
  const parts = [];
  let node=base;
  for(const key of path){
    if (Array.isArray(node)) {
      const i=node.findIndex(item=>item.id===key);
      node=node[i];
      parts.push(i<0 ? fields[key]||key : '#'+(i+1));
    } else {
      node=node?.[key];
      if(key==='settings'||key==='media')continue;
      parts.push(node?.name || fields[key] || ({cues:'Sub A',cuesB:'Sub B',rows:'Story',cards:'Cards',clips:'Clips',mtl:'Timeline'})[key] || key);
    }
  }
  return parts.join(' · ');
}

function preview(value) {
  if(value===undefined)return 'Absent';
  if(value===null)return 'Default';
  if(value==='')return 'Empty text';
  if(typeof value==='string')return value;
  if(Array.isArray(value)&&value.length&&value.every(item=>typeof item?.t==='string'))
    return value.map(word=>word.t).join(' ');
  return JSON.stringify(value,null,2);
}

function ConflictReview({conflict,resolve,onBackup}){
  const [choices,choose]=useState(new Map());
  useEffect(()=>choose(new Map()),[conflict]);
  const {details,base}=conflict;
  return <section className="collab-conflict" aria-label="Review conflicting edits">
    <h3>Two people changed the same content</h3>
    <p>Sync is paused. Choose a version for each change. All independent edits are kept.</p>
    {details.map(item=><div className="collab-field" key={item.id}>
      <strong>{fieldLabel(item,base)}</strong>
      <details><summary>Original</summary><pre>{preview(item.original)}</pre></details>
      <div className="collab-sides">
        {['local','remote'].map(side=><button key={side} aria-pressed={choices.get(item.id)===side}
          onClick={()=>choose(prev=>new Map(prev).set(item.id,side))}>
          <b>{side==='local'?'Mine':'Shared'}{choices.get(item.id)===side?' ✓':''}</b>
          <span>{preview(side==='local'?item.mine:item.shared)}</span>
        </button>)}
      </div>
    </div>)}
    <div className="collab-actions">
      <button className="collab-primary" disabled={choices.size!==details.length} onClick={()=>resolve(choices)}>
        Apply choices ({choices.size}/{details.length})
      </button>
      <button onClick={onBackup}>Download my project backup</button>
    </div>
    <details><summary>Choose one side for all changes</summary>
      <button onClick={()=>resolve('remote')}>Use shared versions</button>
      <button onClick={()=>resolve('local')}>Use my versions</button>
    </details>
  </section>;
}

export default function Collaboration({ proxyRequest, collaboration: c, media, fileFor, onUploaded, onBackup, openDrive, onDriveAccess }) {
  const [open, setOpen] = useState(false), [message, setMessage] = useState('');
  const [driveBusy,setDriveBusy]=useState(false);
  const [mediaOpen,setMediaOpen]=useState(false);
  const mediaTrigger=useRef(null);
  const sharing=mediaOpen&&c.target&&canEdit(c.role);
  useEffect(()=>{if(proxyRequest){setOpen(true);setMediaOpen(true);}},[proxyRequest]);
  const panel = useRef(null), trigger = useRef(null);
  useEffect(() => {
    if(open)panel.current?.querySelector('button')?.focus();
  }, [open,sharing]);
  const close = () => {
    if(driveBusy)return;
    setMediaOpen(false);
    if(sharing){requestAnimationFrame(()=>mediaTrigger.current?.focus());return;}
    setOpen(false);trigger.current?.focus();
  };
  const copy = async value => { try { await navigator.clipboard.writeText(value); setMessage('Link copied.'); } catch { setMessage('Select and copy the link below.'); } };
  const link = (label, value) => value && <label className="collab-link">{label}<span><input aria-label={label} value={value} readOnly onFocus={e => e.target.select()} /><button onClick={() => copy(value)}>Copy</button></span></label>;
  return <>
    <button ref={trigger} className="btn sm" onClick={() => setOpen(true)} aria-label="Collaboration and sharing">{c.target ? c.presenceOnline ? `${c.people.length} online · ${c.role || 'connecting'}` : 'Shared project' : 'Share project'}</button>
    {c.target && <span className="collab-status" role="status">{c.status}</span>}
    {(c.error || c.conflict) && !open && <button className="btn sm collab-alert" onClick={() => setOpen(true)}>Review sync issue</button>}
    {open && <div className="collab-shade" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <section ref={panel} className="collab-panel" role="dialog" aria-modal="true" aria-label={sharing?"Share Media":"Project collaboration"} onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); close(); }
        if (event.key === 'Tab') {
          const controls = [...panel.current.querySelectorAll('summary, button:not(:disabled), input:not(:disabled)')].filter(el=>el.getClientRects().length);
          const first = controls[0], last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
        {sharing?<div className="share-media-dialog">
          <header><h2>Share Media</h2><button onClick={close} aria-label="Close Share Media">×</button></header>
          <p>Upload a smaller proxy or the original file for everyone with a project link. A proxy requires uploading the source once for conversion.</p>
          <p>Shared uploads replace direct playback and use server bandwidth. Manage Google Drive guest playback from Project collaboration.</p>
          {c.error&&<p className="collab-alert" role="alert">{c.error}</p>}
          {!Object.keys(media).length&&<p>Add media to your project first.</p>}
            {Object.entries(media).map(([id,asset])=><div className="collab-media" key={id}>
              <span>{asset.name}<small>{asset.sharedFile?(asset.sharedFile.proxy?'Shared proxy':'Shared original'):asset.iconik?'Iconik · individual access':asset.drive?(asset.drive.guest?'Drive · guest access':'Drive · individual access'):'Local / reconnect required'}</small></span>
              {[true,false].map(proxy=><label className="collab-upload" key={String(proxy)}>{c.busy?'Working…':proxy?'Upload proxy':'Upload media'}
                <input aria-label={(proxy?'Upload proxy for ':'Upload shared media for ')+asset.name} type="file" accept="video/mp4,video/webm,video/quicktime,audio/*" disabled={c.busy||!c.ready}
                  onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)c.upload(file,id,onUploaded,proxy);}}/></label>)}
              {fileFor(id)&&<button disabled={c.busy} onClick={()=>c.upload(fileFor(id),id,onUploaded,true)}>Share linked proxy</button>}
              {fileFor(id)&&<button disabled={c.busy} onClick={()=>c.upload(fileFor(id),id,onUploaded)}>Share linked file</button>}
            </div>)}

          <button className="collab-primary" onClick={close}>Done</button>
        </div>:<>
        <header><h2>Project collaboration</h2><button onClick={close} aria-label="Close collaboration">×</button></header>
        <p>{c.target ? c.status : 'Create a shared copy of this project. Teammates use your workspace sign-in and a project link.'}</p>
        <label>Your display name<input aria-label="Your display name" maxLength={60} value={c.name} onChange={e => c.setName(e.target.value)} /></label>
        <small>Display names identify active browsers; they are not verified user accounts.</small>
        {c.error && <p className="collab-alert" role="alert">{c.error}</p>}
        {(!c.target||c.role==='owner')&&<DriveSharing media={media} onChange={onDriveAccess}
          openDrive={()=>{close();openDrive();}} busy={driveBusy} setBusy={setDriveBusy}/>}
        {!c.target ? <><p>Transcript, subtitles, Story, timelines, review decisions and team rules will be shared. Private cloud files require individual access. Sharing a project alone never changes file permissions. Local files need a shared copy.</p><button className="collab-primary" disabled={driveBusy || c.busy || !c.canCreate} onClick={c.create}>{c.busy ? 'Creating…' : 'Create shared project'}</button></> : <>
          {c.conflict && <ConflictReview conflict={c.conflict} resolve={c.resolve} onBackup={onBackup}/>}
          {!c.conflict && <div className="collab-sync">
            <small>{c.revision ? 'Shared revision '+c.revision+' · '+(c.transport||'Connecting…') : 'Connecting to project'}</small>
            <button onClick={c.syncNow}>{c.error?'Retry sync':'Sync now'}</button>
          </div>}
          <ul className="collab-people">{c.people.map(p => <li key={p.clientId}><span className="collab-dot" style={{background:p.colour}} />{p.name}{p.clientId===c.clientId?' (you)':''}<small>{p.activity?.workspace?WORKSPACE_NAMES[p.activity.workspace]+' · ':''}{p.role}</small></li>)}</ul>
          {c.manager && <>
            <h3>Invitations</h3>
            <small>Keep your own project URL private. Save it to manage access later. Replacing a link disconnects everyone using that role.</small>
            {['editor','reviewer','viewer'].map(access=><div className="invite-row" key={access}>
              <div className="collab-sync">
                <span>{access==='editor'?'Edit and comment':access==='reviewer'?'Comment only':'View only'}</span>
                {(access!=='editor'||c.role==='owner')&&<button disabled={c.busy} onClick={()=>c.newLink(access)}>Create / replace {access} link</button>}
              </div>
              {link(access[0].toUpperCase()+access.slice(1)+' link',c[access+'Link'])}
            </div>)}
            <div className="collab-sync"><h3>Version history</h3><button disabled={c.busy} onClick={c.loadVersions}>{c.versions?'Refresh history':'Show versions'}</button></div>
            {c.versions&&<div className="version-list">{!c.versions.length&&<small>No earlier revisions available.</small>}
              {c.versions.map(v=><div className="collab-sync" key={v.revision}><span>Revision {v.revision} · {new Date(v.updatedAt).toLocaleString()}</span>
                <button disabled={c.busy||!!c.conflict} onClick={()=>c.restore(v.revision)}>Restore</button></div>)}
            </div>}
          </>}
          {canEdit(c.role)&&<button ref={mediaTrigger} disabled={driveBusy} className="collab-primary" onClick={()=>setMediaOpen(true)}
            aria-haspopup="dialog">Share Media</button>}
          {c.role==='reviewer'&&<p>You can comment and reply. Ask the owner for an editor link to change the project.</p>}
          {c.role === 'viewer' && <p>You have view-only access. Playback, navigation and exports are available. Ask the owner for an editor link to change the project.</p>}
          <p><small>Leave a text field to share your edit. Incoming changes reset Undo history to protect teammates’ edits. Keep this tab open until changes are shared.</small></p>
          <button disabled={driveBusy} onClick={c.local}>Return to my local project</button>
        </>}
        {message && <p role="status">{message}</p>}
        </>}
      </section>
    </div>}
  </>;
}

import {connectRoom} from './live-client.js';
import {canEdit,diffProject,unpackRevision} from './project-delta.js';
import { useEffect, useRef, useState } from 'react';
import { equal, mergeDocuments, projectLink } from './collaboration-core.js';
import { emptyDiscussion, registerMember, applyDiscussionOperation } from './collaboration-activity.js';

function browserIdentity(storage, key) {
  let id = storage.getItem(key);
  if (!/^[a-f0-9]{32}$/.test(id || '')) { id = crypto.randomUUID().replaceAll('-', ''); storage.setItem(key, id); }
  return id;
}

export function sharedTarget() {
  // Password sign-in submits to a new URL. Restore the invitation fragment
  // saved by the login form without ever sending its access key to that form.
  const invitation = sessionStorage.getItem('transcriber.returnHash');
  if (!window.location.hash && invitation) window.history.replaceState(null, '', window.location.pathname + invitation);
  if (invitation) sessionStorage.removeItem('transcriber.returnHash');
  const params = new URLSearchParams(window.location.hash.slice(1));
  const id = params.get('project'), key = params.get('key');
  return id ? { id, key: key || '' } : null;
}
const typing = () => {
  const el = document.activeElement;
  if (!el?.closest('.tx') || el.closest('.collab-panel,.team-ui') || el.readOnly) return false;
  return el.isContentEditable || el.matches('textarea,input:not([type]),input[type=text],input[type=number]');
};

export default function useCollaboration({ ready, history, getDocument, applyDocument, documentVersion, settingsVersion, beforeCreate }) {
  const [target] = useState(sharedTarget);
  useEffect(() => {
    const changed = () => { if (!equal(sharedTarget(),target)) window.location.reload(); };
    window.addEventListener('hashchange',changed);return()=>window.removeEventListener('hashchange',changed);
  },[target]);
  const [state, setState] = useState({ status: target ? 'Connecting…' : 'Local project', ready: false,
    role: null, revision: 0, people: [], members: [], presenceOnline: false, discussion: emptyDiscussion(), discussionError: '', commentBusy: false,
    conflict: null, error: '', editorKey:target && sessionStorage.getItem('invite.'+target.id), viewerKey: '', busy: false });
  const [name, setName] = useState(() => localStorage.getItem('transcriber.displayName') || 'Teammate');
  useEffect(() => {
    const changed = event => { if (event.key === 'transcriber.displayName') setName(event.newValue || 'Teammate'); };
    window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
  },[]);
  const [participantId] = useState(() => browserIdentity(localStorage, 'transcriber.participantId'));
  const [clientId] = useState(() => crypto.randomUUID().replaceAll('-', ''));
  const refs = useRef({}); refs.current.get = getDocument; refs.current.apply = applyDocument;
  refs.current.state = state;
  const session = useRef({ base: null, revision: 0, role: null, conflict: null, busy: false, stopped: false,
    clientId, participantId, name, interacting: false, activity: null }); session.current.name = name;
  history.setReadOnly(!!target && (!state.ready || !canEdit(state.role)));
  const update = value => setState(s => ({ ...s, ...value }));
  useEffect(() => {
    const s = session.current;
    if (target && s.base && canEdit(s.role) && !s.conflict && !equal(refs.current.get(), s.base)) {
      update({ status: state.error ? 'Offline · changes kept on this device' : 'Changes pending' });
      s.syncSoon?.();
    }
  }, [documentVersion, ...settingsVersion]);
  const request = async (suffix = '', options = {}, access = target) => {
    const response = await fetch(`/api/collaboration/projects${access ? '/' + access.id : ''}${suffix}`, {
      ...options, headers: { 'Content-Type': 'application/json', ...(access ? { Authorization: 'Bearer ' + access.key } : {}), ...options.headers },
      signal: options.signal || AbortSignal.timeout(30000) });
    const data = await response.json();
    if (!response.ok && response.status !== 409) throw new Error(typeof data.error === 'string' ? data.error : data.error?.message || 'Shared project request failed.');
    return { data, conflict: response.status === 409 };
  };

  useEffect(()=>{
    if(target&&ready)return connectRoom({target,s:session.current,request,clientId,participantId,setState});
  },[ready,target]);
  useEffect(()=>{session.current.pulse?.();},[name]);

  useEffect(() => {
    if (!target || !ready) return;
    const s = session.current; let stopped = false, timeout;
    const integrate = data => {
      const local = refs.current.get();
      const result = s.base && canEdit(data.role) ? mergeDocuments(s.base, local, data.document) : { document: data.document, conflicts: [] };
      if (result.conflicts.length) {
        s.conflict = { base: s.base, remote: data.document, revision: data.revision, details: result.details };
        s.role = data.role;
        update({ ready: true, manager:data.manager, role: data.role, conflict: s.conflict, status: 'Review conflicting edits', error: '' }); return false;
      }
      s.base = data.document; s.revision = data.revision; s.role = data.role;
      if (!equal(local, result.document)) refs.current.apply(result.document);
      update({ ready: true, manager:data.manager, role: data.role, revision: data.revision, error: '', status: 'Connected' });
      return result.document;
    };
    const tick = async () => {
      if (s.busy||s.restoring) return;
      s.busy = true;
      try {
        if (s.conflict) return;
        // Defer incoming document updates until a native editor commits on blur.
        // Otherwise an uncommitted contentEditable change has no merge baseline.
        s.deferred = s.base && ((canEdit(s.role) && typing()) || s.interacting);
        if (s.deferred) { update({ status: canEdit(s.role) ? 'Editing locally · sync on blur' : 'Connected' }); return; }
        // Resolve this link's role from a full snapshot on first connection.
        // A viewer must not inherit an editor's pending draft from this device.
        let { data } = await request(`?delta=1&revision=${s.role ? s.revision : 0}`);
        data=unpackRevision(data,s.base,s.revision);
        if (stopped) return;
        // An editor can receive focus or begin dragging during the HTTP request.
        if (s.base && ((canEdit(s.role) && typing()) || s.interacting)) { s.deferred = true; return; }
        // applyDocument updates React settings on the next render. Reading the
        // previous render here could immediately write an old project title back.
        const snapshot = data.unchanged ? (canEdit(s.role) ? refs.current.get() : s.base) : integrate(data);
        if (!snapshot) return;
        if (data.unchanged) { s.role = data.role; update({ ready: true, manager:data.manager, role: data.role, revision: s.revision }); }
        if (canEdit(s.role)) {
          if (!equal(snapshot, s.base)) {
            update({ status: 'Syncing…' });
            const changes=data.incremental?diffProject(s.base,snapshot):null;
            const response = await request('', {method:changes?'PATCH':'PUT',
              body:JSON.stringify({revision:s.revision,...(changes?{changes}:{document:snapshot})})});
            response.data=unpackRevision(response.data,s.base,s.revision);
            if (stopped) return;
            if (response.conflict) {
              if (typing() || s.interacting) s.deferred=true;
              else if (integrate(response.data)) s.syncSoon();
              return;
            }
            // Local actions may have happened during the request. Keep those
            // pending while advancing the acknowledged baseline.
            s.base = response.data.document; s.revision = response.data.revision;
            update({ revision: s.revision, status: equal(refs.current.get(), s.base) ? 'All changes shared' : 'Changes pending', error: '' });
          } else update({ status: 'All changes shared', error: '' });
        } else update({ status: s.role==='reviewer'?'Live · review only':'Live · view only', error: '' });
      } catch (error) {
        if (!stopped) update({ error: error.message, status: s.base ? 'Offline · changes kept on this device' : 'Unable to open shared project' });
      } finally {
        s.busy = false;
      }
    };
    let pending = false;
    const loop = async () => {
      if (stopped) return;
      pending = false;
      await tick();
      if (stopped) return;
      const idle = s.hasHints && refs.current.state.presenceOnline && !refs.current.state.error;
      timeout = setTimeout(loop, pending ? 120 : idle ? 8000 : 1500);
    };
    s.syncSoon = () => {
      if (stopped || pending || s.conflict) return;
      pending = true;
      if (!s.busy) { clearTimeout(timeout); timeout = setTimeout(loop, 120); }
    };
    void loop();
    const resume = () => { s.syncSoon(); s.pulse?.(); };
    const commit = event => {
      if (event.target.isContentEditable || event.target.matches?.('input,textarea')) s.syncSoon();
    };
    window.addEventListener('online', resume);
    window.addEventListener('focus', resume);
    document.addEventListener('focusout', commit);
    const onUnload = event => {
      if (s.base && canEdit(s.role) && (typing() || !equal(refs.current.get(), s.base))) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onUnload);
    const begin = event => { if (event.target.closest?.('.tx')) s.interacting = true; };
    const end = () => { if (s.interacting && s.deferred) s.syncSoon(); s.interacting = false; };
    window.addEventListener('pointerdown', begin, true); window.addEventListener('dragstart', begin, true);
    for (const type of ['pointerup','pointercancel','dragend','blur']) window.addEventListener(type, end, true);
    return () => {
      stopped = true; clearTimeout(timeout); s.syncSoon = null;
      window.removeEventListener('online', resume);
      window.removeEventListener('focus', resume);
      document.removeEventListener('focusout', commit);
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pointerdown', begin, true); window.removeEventListener('dragstart', begin, true);
      for (const type of ['pointerup','pointercancel','dragend','blur']) window.removeEventListener(type, end, true);
    };
  }, [ready, target]);

  const run = async action => {
    update({ busy: true, error: '' });
    try { return await action(); } catch (error) { update({ error: error.message }); }
    finally { update({ busy: false }); }
  };
  const create = () => run(async () => {
    document.activeElement?.blur();
    // A tick lets native blur handlers commit their last edit before publishing.
    await new Promise(resolve => setTimeout(resolve, 0));
    await beforeCreate?.();
    const { data } = await request('', { method: 'POST', body: JSON.stringify({ document: refs.current.get(), discussion: refs.current.state.discussion }) }, null);
    sessionStorage.setItem('invite.'+data.id,data.editorKey);
    window.location.assign(projectLink(window.location, data.id, data.ownerKey||data.editorKey)); window.location.reload();
  });
  const newLink = access => run(async () => {
    const {data}=await request('/links',{method:'POST',body:JSON.stringify({access})});
    if(access==='editor')sessionStorage.setItem('invite.'+target.id,data.editorKey);
    update({[access+'Key']:data[access+'Key']});
  });
  const loadVersions=()=>run(async()=>{
    const {data}=await request('/versions');
    update({versions:data.versions});
  });
  const restore=revision=>run(async()=>{
    const s=session.current;
    if(s.busy||s.conflict||!equal(s.base,refs.current.get()))throw Error('Sync pending edits before restoring.');
    if(!window.confirm('Restore revision '+revision+' for everyone? This creates a new revision and keeps comments.'))return;
    s.restoring=true;
    try{
      const {data,conflict}=await request('/versions',{method:'POST',body:JSON.stringify({revision:s.revision,restore:revision})});
      if(conflict)throw Error(data.error);
      // Reintegrate via normal sync so edits made in flight also get conflict checks.
      update({versions:null,status:'Restoring…'});
    }finally{s.restoring=false;s.syncSoon?.();}
  });
  const resolve = preference => {
    const s = session.current, conflict = s.conflict; if (!conflict) return;
    const result = mergeDocuments(conflict.base, refs.current.get(), conflict.remote, preference);
    // The editor can dismiss the panel and keep working during a conflict.
    // Never apply a selection to an unseen or subsequently edited value.
    const reviewed = new Map(conflict.details.map(item=>[item.id,item]));
    if (result.details.some(item=>!equal(item,reviewed.get(item.id)) ||
        (preference instanceof Map && !preference.has(item.id)))) {
      s.conflict = {...conflict,details:result.details};
      update({conflict:s.conflict,status:'Edits changed · review again'});
      return;
    }
    s.base = conflict.remote; s.revision = conflict.revision; s.conflict = null;
    refs.current.apply(result.document);
    update({ conflict: null, revision: s.revision, status: 'Changes pending', error: '' });
    s.syncSoon?.();
  };
  const upload = (file, assetKey, onUploaded,proxy=false) => run(async () => {
    const { data } = await request(proxy?'/media?proxy=1':'/media', { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file,
      signal: AbortSignal.timeout(30 * 60 * 1000) });
    onUploaded(assetKey, { id: data.id, name: file.name, proxy:!!data.proxy });
  });
  const mediaURL = fileId => `/api/collaboration/projects/${target.id}/media/${fileId}`;
  const comment = async operation => {
    update({ commentBusy: true, discussionError: '' });
    try {
      const op = { ...operation, id: operation.id || crypto.randomUUID().replaceAll('-', '') };
      let discussion;
      if (target) {
        const result = await request('/discussion', { method: 'POST', body: JSON.stringify({ clientId, participantId, operation: op }) });
        discussion = result.data;
      } else {
        const now = new Date().toISOString();
        const current = registerMember(refs.current.state.discussion, participantId, name.trim() || 'Teammate', now);
        discussion = applyDiscussionOperation(current, op, current.members.find(m => m.id === participantId), now);
      }
      setState(current => ({ ...current, discussion: discussion.revision >= current.discussion.revision ? discussion : current.discussion, members: discussion.members, commentBusy: false, discussionError: '' }));
      return discussion;
    } catch (error) { update({ commentBusy: false, discussionError: error.message }); throw error; }
  };
  const refreshDiscussion = async () => {
    if(!target)return refs.current.state.discussion;
    try {
      const {data}=await request('/discussion');
      setState(current=>({...current,discussion:data.revision>=current.discussion.revision?data:current.discussion,discussionError:''}));
      return data;
    }catch(error){update({discussionError:error.message});throw error;}
  };
  async function claimTranscript(assetKey,onLost){
    const s=session.current;
    const send=(action,lease)=>request('/transcription',{method:'POST',
      body:JSON.stringify({action,assetKey,lease,revision:s.revision})});
    if(!s.base?.media?.[assetKey]||s.conflict)throw Error('Sync this source before transcribing.');
    const {data:{lease}}=await send('acquire');
    let stopped=false;
    const timer=setInterval(()=>send('renew',lease).catch(()=>{if(!stopped)onLost();}),25000);
    return async completed=>{
      stopped=true;clearInterval(timer);
      if(completed){
        // Give the shared document time to publish before another editor can start.
        s.syncSoon?.();
        for(let i=0;i<40;i++){
          await new Promise(resolve=>setTimeout(resolve,250));
          if(equal(s.base?.media?.[assetKey]?.words,refs.current.get().media[assetKey]?.words))break;
        }
      }
      await send('release',lease).catch(()=>{});
    };
  }
  return { ...state, target, claimTranscript, name, setName: value => { setName(value); localStorage.setItem('transcriber.displayName', value); },
    clientId, participantId, comment, refreshDiscussion, setActivity: value => { if (!equal(session.current.activity,value)) { session.current.activity = value; session.current.pulse?.(); } },
    create, newLink, loadVersions, restore, resolve, upload, mediaURL, canCreate: ready,
    syncNow: () => { document.activeElement?.blur(); session.current.syncSoon?.(); session.current.pulse?.(); },
    hydrate: (checkpoint, discussion) => {
      if (checkpoint?.base && Number.isSafeInteger(checkpoint.revision)) { session.current.base = checkpoint.base; session.current.revision = checkpoint.revision; }
      if (discussion) update({ discussion, members: discussion.members || [] });
    },
    checkpoint: () => ({ base: session.current.base, revision: session.current.revision }),
    editorLink: state.manager && (state.editorKey||state.role==='editor') ? projectLink(window.location,target.id,state.editorKey||target.key) : '',
    reviewerLink:state.reviewerKey?projectLink(window.location,target.id,state.reviewerKey):'',
    viewerLink: state.viewerKey ? projectLink(window.location, target.id, state.viewerKey) : '',
    local: () => window.location.assign(window.location.pathname + window.location.search) };
}

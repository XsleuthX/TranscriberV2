import {makeProxy} from './shared-proxy.js';
import path from 'node:path';
import { mkdir, readFile, rename, open, unlink, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { json, readBody, sameOrigin } from './access.js';
import { importProjectJSON } from '../src/project-json.js';
import { applyDelta, diffProject, canEdit, canComment } from '../src/project-delta.js';
import { postgresStore, publicRevision, previousVersion, recordChange } from './project-store.js';
import { liveRooms } from './live-room.js';
import { cleanActivity, emptyDiscussion, validateDiscussion, registerMember, applyDiscussionOperation, participantColour } from '../src/collaboration-activity.js';

const idPattern = /^[a-f0-9]{32}$/;
const token = () => randomBytes(24).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
const matches = (key, hash) => typeof key === 'string' && /^[a-f0-9]{48}$/.test(key) &&
  typeof hash === 'string' && hash.length === 64 && timingSafeEqual(Buffer.from(digest(key)), Buffer.from(hash));
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const roleFor = (record,key) => ['owner','editor','reviewer','viewer'].find(role=>matches(key,record[role+'Hash']));
const manages = (record,role) => role==='owner'||(!record.ownerHash && role==='editor');
const publicRecord=(record,role,from)=>({...publicRevision(record,role,from),manager:manages(record,role)});
const maxDocument=16*1024**2;

function updatedDocument(current,input) {
  if(!input.changes)return validateSharedDocument(input.document);
  let next;
  try { next=applyDelta(current.document,input.changes); }
  catch { fail(400,'Invalid project changes.'); }
  // Fast path only for scalar edits on existing rows with unchanged structure.
  // Anything else passes through the complete project interchange validator.
  const simple=input.changes.every(([p,value])=>{
    if(typeof value!=='string')return false;
    if(p.length===2&&p[0]==='settings'&&p[1]==='projectName')return value.length<=300;
    if(p[0]==='media'&&p.length===5&&['cues','cuesB'].includes(p[2])&&p[4]==='textOverride')
      return Number.isInteger(p[3]) && !!current.document.media[p[1]]?.[p[2]]?.[p[3]];
    return p[0]==='rows'&&p.length===5&&p[2]==='cards'&&['title','body','notes'].includes(p[4])&&
      Number.isInteger(p[1])&&Number.isInteger(p[3])&&!!current.document.rows[p[1]]?.cards[p[3]];
  });
  return simple?next:validateSharedDocument(next);
}

export function validateSharedDocument(doc) {
  if (!doc || !doc.settings || typeof doc.settings.projectName !== 'string' || doc.settings.projectName.length > 300)
    fail(400, 'A project title of up to 300 characters is required.');
  // Reuse the project interchange validator, then take only validated fields.
  // This also rejects prototype keys and strips playback/session URLs.
  let clean;
  try { clean = importProjectJSON(JSON.stringify({ format: 'transcriber-project', version: 1,
    project: { ...doc, ui: doc.settings, activeAsset: null } })); }
  catch (error) { fail(400, error.message); }
  const { media, rows, mtl, rules, reviews, vet, ui: settings } = clean;
  for (const asset of Object.values(media)) {
    delete asset.url; delete asset.offline; delete asset.pcm; delete asset.pcmRate;
    if (asset.sharedFile && (!idPattern.test(asset.sharedFile.id) || typeof asset.sharedFile.name !== 'string'))
      fail(400, 'Invalid shared media identity.');
  }
  return { media, rows, mtl, rules, reviews, vet, settings };
}

// One Node process owns this durable store. Each project operation is queued,
// so a compare-and-swap check and atomic rename form a single transaction.
export function collaborationMiddleware(env = {}, options = {}) {
  const root = path.resolve(env.COLLAB_DATA_DIR || 'data/collaboration');
  const mediaSecret=token();
  const playback=(record,role)=>digest(mediaSecret+record.id+record[role+'Hash']).slice(0,48);
  const locks = new Map(), presence = new Map(), transcriptions = new Map();
  const db=env.COLLAB_DATABASE_URL?postgresStore(env.COLLAB_DATABASE_URL):null;
  // Immutable document trees are shared between readers. Mutation handlers
  // replace the changed branches and publish only after the durable write.
  const cache=new Map();
  function remember(record) {
    cache.delete(record.id);cache.set(record.id,{...record});
    while(cache.size>4)cache.delete(cache.keys().next().value);
  }
  const locked = async (id, action) => {
    const previous = locks.get(id) || Promise.resolve();
    const work = previous.catch(() => {}).then(action); locks.set(id, work);
    try { return await work; } finally { if (locks.get(id) === work) locks.delete(id); }
  };
  async function load(id) {
    if(cache.has(id))return {...cache.get(id)};
    try {
      const record=db?await db.read(id):JSON.parse(await readFile(path.join(root,id+'.json'),'utf8'));
      if(!record)fail(404,'Shared project not found.');
      remember(record);return {...record};
    }
    catch (error) { if (error.code === 'ENOENT') fail(404, 'Shared project not found.'); throw error; }
  }
  async function persist(record) {
    try {
      if(db)await db.write(record);else await writeFileRecord(record);
    } catch(error) { cache.delete(record.id);throw error; }
    remember(record);
    live.broadcast(record.id,{type:'revision',revision:record.revision,discussionRevision:record.discussion?.revision||0});
  }
  async function writeFileRecord(record) {
    await mkdir(root, { recursive: true });
    const temp = path.join(root, record.id + '.' + token() + '.tmp');
    const file = await open(temp, 'wx', 0o600);
    try { await file.writeFile(JSON.stringify(record)); await file.sync(); } finally { await file.close(); }
    try {
      // Windows can briefly deny replacing a file opened by a reader/scanner.
      // Keep the old record intact and retry the same atomic rename in-place.
      for(let attempt=0;;attempt++){
        try{await rename(temp,path.join(root,record.id+'.json'));break;}
        catch(error){if(attempt>=4||!['EPERM','EACCES','EBUSY'].includes(error.code))throw error;await new Promise(resolve=>setTimeout(resolve,10*3**attempt));}
      }
    }
    finally { await unlink(temp).catch(() => {}); }
  }
  const connected=p=>p.live?.readyState===1;
  const expired=(p,now)=>!connected(p)&&p.seen<now-15000;
  const leave=(id,user)=>{
    const people=presence.get(id);
    if(people?.get(user.clientId)!==user)return false;
    return people.delete(user.clientId);
  };
  const arrive=(id,input,peer,key=input.key)=>locked(id,async()=>{
    const record=await load(id), role=roleFor(record,key);
    if(!role)fail(403,'Invalid invitation.');
    if(!idPattern.test(input.clientId)||typeof input.name!=='string'||!input.name.trim())fail(400,'Enter a display name.');
    const participantId=input.participantId||input.clientId;
    if(!idPattern.test(participantId))fail(400,'Invalid participant identity.');
    let activity;
    try{activity=cleanActivity(input.activity);}catch(e){fail(400,e.message);}
    const people=presence.get(id)||new Map(),now=Date.now();
    presence.set(id,people);
    for(const [k,p] of people)if(expired(p,now)){
      people.delete(k);live.broadcast(id,{type:'left',clientId:k});
    }
    if(people.size>=100&&!people.has(input.clientId))fail(429,'Too many active participants.');
    let discussion=record.discussion||emptyDiscussion();
    const name=input.name.trim().slice(0,60);
    if(input.participantId&&!discussion.members.some(m=>m.id===participantId&&m.name===name)){
      try{discussion=registerMember(discussion,participantId,name,new Date(now).toISOString());}catch(e){fail(400,e.message);}
      record.discussion=discussion;await persist(record);
    }
    const colour=discussion.members.find(m=>m.id===participantId)?.colour||participantColour(participantId);
    const user={clientId:input.clientId,participantId,name,colour,role,activity,seen:now};
    const old=people.get(user.clientId);
    if(peer) {
      if(peer.readyState!==1)fail(400,'Connection closed.');
      Object.defineProperty(user,'live',{value:peer});
      if(connected(old||{}))old.live.terminate();
    }
    if(peer||!old||!connected(old))people.set(user.clientId,user);
    if(!peer&&!connected(old||{}))live.broadcast(id,{type:'person',person:user});
    return {user,snapshot:{revision:record.revision,discussionRevision:discussion.revision,members:discussion.members,
      people:[...people.values()].map(p=>connected(p)||now-p.seen<5000?p:{...p,activity:null})}};
  });
  const live=liveRooms(env,arrive,leave);
  async function commit(current,document,restoredFrom){
    const changes=diffProject(current.document,document);
    // A serialized delta upper-bounds added bytes (including new keys). Only
    // measure the full tree for large replacements or near the limit.
    let bytes=changes&&current.upperBytes ? current.upperBytes+Buffer.byteLength(JSON.stringify(changes)) : Infinity;
    if(bytes>maxDocument)bytes=Buffer.byteLength(JSON.stringify(document));
    if(bytes>maxDocument)fail(413,'Project exceeds 16 MiB.');
    const next=recordChange(current,document,changes,restoredFrom);
    next.upperBytes=bytes;
    await persist(next);return next;
  }
  const middleware = async (req, res, next) => {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/collaboration/')) return next();
    try {
      if (!sameOrigin(req, env)) fail(403, 'Open the configured app address.');
      if (url.pathname === '/api/collaboration/projects' && req.method === 'POST') {
        const input = JSON.parse((await readBody(req, 16 * 1024 * 1024)).toString());
        const ownerKey=token(), editorKey = token(), viewerKey = token();
        const record = { id: randomBytes(16).toString('hex'), revision: 1,
          ownerHash:digest(ownerKey), editorHash: digest(editorKey), viewerHash: digest(viewerKey),
          document: validateSharedDocument(input.document), discussion: validateDiscussion(input.discussion), updatedAt: new Date().toISOString() };
        record.upperBytes=Buffer.byteLength(JSON.stringify(record.document));
        await persist(record);
        return json(res, 201, { ...publicRecord(record, 'owner'), ownerKey, editorKey, viewerKey });
      }
      const route = /^\/api\/collaboration\/projects\/([a-f0-9]{32})(?:\/(presence|discussion|links|media|versions|transcription)(?:\/([a-f0-9]{32}))?)?$/.exec(url.pathname);
      if (!route) fail(404, 'Unknown collaboration route.');
      const [, id, operation, mediaId] = route;
      const key = req.headers.authorization?.replace(/^Bearer /, '') || (operation === 'media' && req.method === 'GET' ? url.searchParams.get('key') : '');
      // All record reads share the writer queue. This also avoids Windows
      // reader handles racing the atomic replacement of the project record.
      const record = await locked(id,()=>load(id));
      let role = roleFor(record,key);
      if(!key&&operation==='media'&&req.method==='GET'){
        const cookie=/(?:^|;\s*)tx_play=([a-f0-9]{48})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
        if(cookie)role=['owner','editor','reviewer','viewer'].find(r=>record[r+'Hash']&&playback(record,r)===cookie);
      }
      if (!role) fail(403, 'This project link is invalid. Ask the owner for a new link.');
      if(operation==='transcription'&&req.method==='POST'){
        if(!canEdit(role))fail(403,'An editor link is required to transcribe.');
        const {action,assetKey,lease,revision}=JSON.parse((await readBody(req,2048)).toString());
        if(typeof assetKey!=='string'||!['acquire','renew','release'].includes(action))fail(400,'Invalid transcription request.');
        return await locked(id,async()=>{
          const current=await load(id);
          if(!canEdit(roleFor(current,key)))fail(403,'Invitation revoked.');
          const now=Date.now(),slot=id+'/'+assetKey;
          for(const [name,entry] of transcriptions)if(entry.until<=now)transcriptions.delete(name);
          const held=transcriptions.get(slot);
          if(action==='acquire'){
            if(!Object.hasOwn(current.document.media,assetKey)||revision!==current.revision)
              fail(412,'Sync this source with the project, then try again.');
            if(held)fail(423,'Transcription is already in progress for this source. The result will appear here when shared.');
          }else if(!held||held.lease!==lease)fail(423,'Transcription reservation expired.');
          if(action==='release'){
            transcriptions.delete(slot);
            return json(res,200,{ok:true});
          }
          const entry={lease:held?.lease||token(),until:now+90000};
          transcriptions.set(slot,entry);
          return json(res,200,{lease:entry.lease});
        });
      }
      if (operation === 'links' && req.method === 'POST') {
        if (!manages(record,role)) fail(403, 'Only the project owner can manage links.');
        const {access='viewer'}=JSON.parse((await readBody(req,1024)).toString()||'{}');
        if(!['reviewer','viewer','editor'].includes(access)||(!record.ownerHash&&access==='editor'))fail(400,'Invalid access level.');
        return await locked(id, async () => {
          const current=await load(id),newKey=token();
          current[access+'Hash']=digest(newKey);await persist(current);
          live.revoke(id,access);
          return json(res,200,{[access+'Key']:newKey});
        });
      }
      if (operation === 'presence' && req.method === 'POST') {
        const input=JSON.parse((await readBody(req,16000)).toString());
        return json(res,200,(await arrive(id,input,null,key)).snapshot);
      }
      if (operation === 'discussion' && req.method === 'GET') {
        const discussion = record.discussion || emptyDiscussion();
        return json(res, 200, url.searchParams.get('revision') === String(discussion.revision) ? { unchanged: true, revision: discussion.revision } : discussion);
      }
      if (operation === 'discussion' && req.method === 'POST') {
        if (!canComment(role)) fail(403, 'Viewers can read comments. An editor or reviewer link is needed to comment.');
        const input = JSON.parse((await readBody(req, 24000)).toString());
        const active = presence.get(id)?.get(input.clientId);
        if (!active || active.role!==role || active.participantId !== input.participantId || expired(active,Date.now())) fail(403, 'Reconnect to the project before commenting.');
        return await locked(id, async () => {
          const current = await load(id), discussion = current.discussion || emptyDiscussion();
          if(!canComment(roleFor(current,key)))fail(403,'Invitation revoked.');
          const actor = discussion.members.find(m => m.id === input.participantId);
          try { current.discussion = applyDiscussionOperation(discussion, input.operation, actor, new Date().toISOString()); }
          catch (error) { fail(400, error.message); }
          if (Buffer.byteLength(JSON.stringify(current.discussion)) > 8 * 1024 * 1024) fail(413, 'This project has reached its 8 MiB comment archive limit.');
          if (current.discussion !== discussion) await persist(current);
          return json(res, 200, current.discussion);
        });
      }
      if (operation === 'media' && req.method === 'PUT' && !mediaId) {
        if (!canEdit(role)) fail(403, 'Viewers cannot upload media.');
        const proxy=url.searchParams.get('proxy')==='1';
        let mime = req.headers['content-type']?.split(';')[0];
        if (!/^(video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|wav|x-wav|webm|ogg|flac))$/.test(mime || '')) fail(415, 'Upload an MP4, WebM, MOV or supported audio file.');
        const limit = Number(env.COLLAB_MAX_MEDIA_BYTES) || 2 * 1024 ** 3;
        if (Number(req.headers['content-length']) > limit) fail(413, 'Media exceeds the shared upload size limit.');
        const folder = path.join(root, id); await mkdir(folder, { recursive: true });
        const fileId = randomBytes(16).toString('hex'), target = path.join(folder, fileId);
        const file = await open(target + '.tmp', 'wx', 0o600); let size = 0;
        try {
          for await (const part of req) { size += part.length; if (size > limit) fail(413, 'Media exceeds the shared upload size limit.'); await file.writeFile(part); }
          if (!size) fail(400, 'The media file is empty.');
          await file.sync(); await file.close();
          if(proxy){
            mime=await makeProxy(env,target+'.tmp',target,mime);
            await unlink(target+'.tmp');
            size=(await stat(target)).size;
            if(!size||size>limit)fail(413,'Proxy exceeds storage limit.');
          }else await rename(target + '.tmp', target);
          await locked(id, async () => {
            const current = await load(id); if(!canEdit(roleFor(current,key)))fail(403,'Invitation revoked.');
            current.files={...current.files,[fileId]:{mime,size}};await persist(current);
          });
        } catch (error) { await file.close().catch(() => {}); await unlink(target + '.tmp').catch(() => {}); await unlink(target).catch(() => {}); throw error; }
        return json(res, 201, { id: fileId, size,proxy });
      }
      if (operation === 'media' && req.method === 'GET' && mediaId) {
        const meta = record.files?.[mediaId]; if (!meta) fail(404, 'Shared media not found.');
        const file = path.join(root, id, mediaId); await stat(file);
        let start = 0, end = meta.size - 1;
        if (req.headers.range) {
          const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
          if (!range || (!range[1] && !range[2])) { res.setHeader('Content-Range', `bytes */${meta.size}`); return res.writeHead(416).end(); }
          if (!range[1]) start = Math.max(0, meta.size - Number(range[2]));
          else { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
          if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= meta.size) { res.setHeader('Content-Range', `bytes */${meta.size}`); return res.writeHead(416).end(); }
          res.statusCode = 206; res.setHeader('Content-Range', `bytes ${start}-${end}/${meta.size}`);
        }
        res.setHeader('Content-Type', meta.mime); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Length', end - start + 1);
        const stream = createReadStream(file, { start, end }); res.once('close', () => stream.destroy()); stream.on('error', () => res.destroy()).pipe(res); return;
      }
      if(operation==='versions'){
        if(!manages(record,role))fail(403,'Only the owner can restore versions.');
        if(req.method==='GET')return json(res,200,{versions:(record.recent||[]).map(e=>({revision:e.revision-1,updatedAt:e.previousAt}))});
        if(req.method==='POST'){
          const input=JSON.parse((await readBody(req,1024)).toString());
          return await locked(id,async()=>{
            const current=await load(id);
            if(!manages(current,roleFor(current,key)))fail(403,'Owner access required.');
            if(input.revision!==current.revision)fail(409,'Project changed. Sync before restoring.');
            const document=previousVersion(current,input.restore);
            if(!document)fail(404,'That version is no longer available.');
            return json(res,200,publicRecord(await commit(current,document,input.restore),role));
          });
        }
      }
      if (!operation && req.method === 'GET') {
        // Media element requests cannot set Authorization. Give them a
        // playback-only cookie scoped to this project, never an invitation URL.
        res.setHeader('Set-Cookie','tx_play='+playback(record,role)+'; Path=/api/collaboration/projects/'+id+'/media/; HttpOnly; SameSite=Strict'+(env.APP_ORIGIN?.startsWith('https:')?'; Secure':''));
        if(url.searchParams.get('revision')===String(record.revision))
          return json(res,200,{revision:record.revision,role,manager:manages(record,role),unchanged:true,incremental:true});
        const from=url.searchParams.get('delta')==='1'?Number(url.searchParams.get('revision')):undefined;
        return json(res,200,publicRecord(record,role,from));
      }
      if (!operation && ['PUT','PATCH'].includes(req.method)) {
        if (!canEdit(role)) fail(403,'An editor link is needed to change the project.');
        const input = JSON.parse((await readBody(req,maxDocument)).toString());
        const patch=req.method==='PATCH';
        if(patch&&!Array.isArray(input.changes))fail(400,'Missing changes.');
        return await locked(id, async () => {
          const current = await load(id);
          if(!canEdit(roleFor(current,key)))fail(403,'Invitation revoked.');
          const from=patch?input.revision:undefined;
          if(input.revision!==current.revision)return json(res,409,publicRecord(current,role,from));
          const document=patch?updatedDocument(current,input):validateSharedDocument(input.document);
          return json(res,200,publicRecord(await commit(current,document),role,from));
        });
      }
      fail(405, 'Method not allowed.');
    } catch (error) {
      if(!error.status && !(error instanceof SyntaxError))options.onError?.(error);
      if (!res.headersSent) json(res, error.status || (error instanceof SyntaxError ? 400 : 500),
        { error: error.status || error instanceof SyntaxError ? error.message : 'Unable to access shared project storage.' });
      else res.destroy();
    }
  };
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [id, people] of presence) { for (const [key, person] of people) if (expired(person,now)) {people.delete(key);live.broadcast(id,{type:'left',clientId:key});} if (!people.size) presence.delete(id); }
  }, 15000); cleanup.unref();
  middleware.attach=live.attach;
  middleware.close = () => {clearInterval(cleanup);live.close();void db?.close();};
  return middleware;
}

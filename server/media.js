import { randomBytes } from 'node:crypto';
import { mkdtemp, open, rm, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { extractionBudget } from './extraction-budget.js';
import ffmpeg from 'ffmpeg-static';
import { sameOrigin, json, readBody } from './access.js';
import { detectCuts } from './shot-detection.js';
import { analyzeReference } from './reference.js';

export function mediaMiddleware(env = {}, deps = {}) {
  const jobs = new Map(), queue = []; let running = false, scanning = false;
  const maxSize = Number(env.MAX_MEDIA_BYTES) || 5 * 1024 ** 3;
  const ownerOf = req => /(?:^|;\s*)transcriber_media=([a-f0-9]{48})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  async function remove(job) { jobs.delete(job.id); await rm(job.folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); job.space.release(); }
  async function work() {
    if (running) return;
    running = true;
    try {
      while (queue.length) {
        const job = queue.shift();
        if (!jobs.has(job.id)) continue;
        job.state = 'extracting';
        try {
          await new Promise((resolve, reject) => {
            const child = spawn(env.FFMPEG_PATH || ffmpeg, ['-nostdin', '-v', 'error', '-y', '-i', job.input,
              '-vn', '-ac', '1', '-ar', '16000', '-t', '7201', '-f', 'f32le', job.audio], { windowsHide: true });
            job.child = child;
            const timer = setTimeout(() => child.kill(), 20 * 60 * 1000);
            child.on('error', reject);
            child.on('close', code => { clearTimeout(timer); job.child = null;
              code === 0 ? resolve() : reject(new Error('Audio could not be extracted. Check that this media contains a supported audio track.')); });
          });
          const size = (await stat(job.audio)).size;
          if (!size) throw new Error('This media has no audio samples.');
          if (size > 7200 * 16000 * 4) throw new Error('Media longer than two hours must be divided before importing.');
          job.state = 'ready';
          await rm(job.input, { force: true });
        } catch (error) { job.state = 'failed'; job.error = error.message; }
        job.touched = Date.now();
      }
    } finally { running = false; }
  }
  const sweeper = setInterval(() => {
    for (const job of jobs.values()) if (!job.child && !job.analysis && Date.now() - job.touched > 3600000) void remove(job);
  }, 60000); sweeper.unref();
  const middleware = async (req, res, next) => {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/media/')) return next();
    if (!sameOrigin(req, env)) return json(res, 403, { error: 'Open the app from its configured address.' });
    let job;
    try {
      const route = url.pathname.slice('/api/media/'.length);
      if (route === 'start' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req, 1024)).toString());
        if (!Number.isSafeInteger(body.size) || body.size <= 0 || body.size > maxSize)
          return json(res, 413, { error: `Media must be between 1 byte and ${Math.floor(maxSize / 1024 ** 3)} GB.` });
        if (jobs.size >= 12) return json(res, 429, { error: 'Audio preparation is busy. Try again after current imports finish.' });
        const owner = ownerOf(req) || randomBytes(24).toString('hex');
        if (!ownerOf(req)) res.setHeader('Set-Cookie', `transcriber_media=${owner}; HttpOnly; SameSite=Strict; Path=/api/media; Max-Age=43200${env.APP_ORIGIN?.startsWith('https:') ? '; Secure' : ''}`);
        const space = extractionBudget(env);
        const shots=body.purpose==='shots';
        space.add(body.size + (shots?0:7201 * 16000 * 4) + 1024 * 1024);
        const id = randomBytes(24).toString('hex');
        let folder;
        try { folder = await mkdtemp(path.join(env.MEDIA_TEMP_DIR || tmpdir(), 'transcriber-media-')); }
        catch (error) { space.release(); throw error; }
        job = { id, owner, space, folder, shots, input: path.join(folder, 'input'), audio: path.join(folder, 'audio.f32'), size: body.size, received: 0, state: 'uploading', touched: Date.now() };
        jobs.set(id, job);
        return json(res, 201, { id });
      }
      job = jobs.get(url.searchParams.get('id'));
      if (!job || job.owner !== ownerOf(req)) return json(res, 404, { error: 'Media preparation expired. Import it again.' });
      job.touched = Date.now();
      if (job.shots && !['shots','chunk','delete','status'].includes(route))
        return json(res,400,{error:'This upload is reserved for shot detection.'});
      if (route==='shots' && req.method==='POST') {
        const {start,end}=JSON.parse((await readBody(req,1024)).toString());
        if(!job.shots||job.state!=='uploading'||job.writing||job.received!==job.size)
          return json(res,409,{error:'Shot scan upload is incomplete.'});
        if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end-start<.04||end-start>7200)
          return json(res,400,{error:'Choose a video range of up to two hours.'});
        if(scanning)return json(res,429,{error:'A shot scan is already running. Try again after it finishes.'});
        scanning=true;
        job.state='scanning';job.progress=0;
        const controller=job.analysis=new AbortController();
        job.scan=detectCuts(job,env,start,end,AbortSignal.any([controller.signal,AbortSignal.timeout(20*60*1000)]))
          .then(cuts=>{job.cuts=cuts;job.state='ready';job.progress=100;})
          .catch(error=>{job.state='failed';job.error=error.message;})
          .finally(()=>{job.touched=Date.now();scanning=false;job.analysis=null;});
        return json(res,202,{state:job.state});
      }
      if(job.scan && route==='delete' && req.method==='DELETE'){
        job.analysis?.abort();await job.scan;
        await remove(job);
        return json(res,200,{deleted:true});
      }
      if (route === 'reference' && req.method === 'POST') {
        if (job.state !== 'uploading' || job.writing || job.received !== job.size)
          return json(res, 409, { error: 'Reference upload is incomplete.' });
        const key = req.headers['x-user-key'] || env.OPENAI_API_KEY;
        if (!key) return json(res, 501, { error: 'Add an OpenAI API key first.' });
        job.state = 'analyzing';
        const controller = job.analysis = new AbortController();
        const cancel = () => controller.abort();
        res.once('close', cancel);
        try {
          const body = JSON.parse((await readBody(req, 8 * 1024 * 1024)).toString());
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15 * 60 * 1000)]);
          const result = await analyzeReference(job, body, env, key, signal, deps.fetch);
          if (!res.destroyed) return json(res, 200, result);
        } catch (error) {
          if (!res.destroyed) return json(res, error.status || 502, { error: error.message });
        } finally {
          res.off('close',cancel);
          await remove(job);
        }
        return;
      }
      if (job.analysis && route === 'delete' && req.method === 'DELETE') {
        job.analysis.abort();
        return json(res, 202, { cancelled: true });
      }
      if (route === 'chunk' && req.method === 'POST') {
        if (job.state !== 'uploading' || job.writing || Number(url.searchParams.get('offset')) !== job.received)
          return json(res, 409, { error: 'Upload offset does not match. Import it again.' });
        job.writing = true;
        try {
          const bytes = await readBody(req, 8 * 1024 * 1024);
          if (!bytes.length || job.received + bytes.length > job.size) throw new Error('Incorrect media size.');
          const handle = await open(job.input, 'a');
          try { await handle.writeFile(bytes); } finally { await handle.close(); }
          job.received += bytes.length;
        } finally { job.writing = false; }
        return json(res, 200, { received: job.received });
      }
      if (route === 'finish' && req.method === 'POST') {
        if (job.state !== 'uploading' || job.writing || job.received !== job.size) return json(res, 409, { error: 'Media upload is incomplete.' });
        job.state = 'queued'; queue.push(job); void work();
        return json(res, 202, { state: job.state });
      }
      if (route === 'status' && req.method === 'GET') return json(res, 200, { state: job.state, error: job.error, progress:job.progress, cuts:job.cuts });
      if (route === 'audio' && req.method === 'GET' && job.state === 'ready') {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', (await stat(job.audio)).size);
        res.setHeader('Cache-Control', 'no-store');
        return createReadStream(job.audio).on('error', () => res.destroy()).pipe(res);
      }
      if (route === 'delete' && req.method === 'DELETE') { job.child?.kill(); await remove(job); return json(res, 200, { deleted: true }); }
      return json(res, 400, { error: 'Invalid media operation.' });
    } catch (error) { return json(res, error.status || 400, { error: error.message }); }
  };
  middleware.close = async () => { clearInterval(sweeper); for (const job of jobs.values()) { if(job.scan){job.analysis?.abort();await job.scan;} job.child?.kill(); await remove(job); } };
  return middleware;
}

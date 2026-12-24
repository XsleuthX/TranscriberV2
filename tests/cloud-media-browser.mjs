import {Readable} from 'node:stream';
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import ffmpeg from 'ffmpeg-static';
import {createAppServer} from '../server/app.js';

// Actual browser decoders, service workers and server. All third-party
// responses are synthetic, including sign-in, picker, metadata and storage.
const dir=mkdtempSync(path.join(tmpdir(),'tx-cloud-'));
const assetId='11111111-1111-1111-1111-111111111111',proxyId='22222222-2222-2222-2222-222222222222';
const id='fixtureDriveFile';
const delay=Number(process.env.DRIVE_DELAY_MS||0);
const heavy=process.env.HIGH_BITRATE==='1';
const errors=[];
let browser,cdn,server,video,origin,noCors=false,deny=false;
let ownerUrl,blockedSeeks=0;
let refusedLarge=0,smallRecovery=0;
let driveVersion='1',firstRangeBytes=0;
let guestFailure='',pickerOrigins=[],previewRequests=0;
let metrics,needsPicker=false,guest=false,guestBytes=0,writes=0,viewerUrl;
function fresh(){return {providerBytes:0,ranges:0,appMedia:0,appApi:0,redirects:0,serverReads:0,connections:0};}
function generate(cmd,args){
  const r=spawnSync(cmd,args,{cwd:dir,windowsHide:true});
  if(r.status!==0)throw r.error||Error(r.stderr.toString().slice(-500));
}
const listen=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port;};
const p95=list=>Math.round(list.sort((a,b)=>a-b)[Math.ceil(list.length*.95)-1]);
try{
  const gitSSL='C:/Program Files/Git/usr/bin/openssl.exe';
  generate(existsSync(gitSSL)?gitSSL:'openssl',['req','-newkey','rsa:2048','-nodes','-x509','-subj','/CN=storage.test','-days','1','-keyout','key.pem','-out','cert.pem']);
  const resolution=heavy?'1920x1080':delay?'1280x720':'640x360';
  generate(ffmpeg,['-loglevel','error','-f','lavfi','-i','testsrc2=s='+resolution+':r=25:d=24','-f','lavfi','-i','sine=frequency=440:duration=24','-c:v','libx264','-g','25','-preset','veryfast','-pix_fmt','yuv420p',
    ...heavy?['-b:v','44500k','-maxrate','44500k','-minrate','44500k','-bufsize','44500k','-x264-params','nal-hrd=cbr']:['-b:v',delay?'9000k':'900k'],
    '-c:a','aac','-b:a','96k','-movflags','+faststart','test.mp4']);
  video=readFileSync(path.join(dir,'test.mp4'));
  generate(ffmpeg,['-loglevel','error','-i','test.mp4','-frames:v','1','thumb.png']);
  generate(ffmpeg,['-loglevel','error','-i','test.mp4','-vn','-c:a','copy','-movflags','+faststart','audio.m4a']);
  const audio=readFileSync(path.join(dir,'audio.m4a'));
  let allowAudio=false,mov=false,offerAudio=false,audioBytes=0;
  const track={id:'33333333-3333-3333-3333-333333333333',url:'https://storage.test/proxy.mp4?signature=audio',size:audio.length,filename:'interview.m4a',status:'CLOSED'};
  metrics=fresh();
  cdn=createServer({key:readFileSync(path.join(dir,'key.pem')),cert:readFileSync(path.join(dir,'cert.pem'))},(req,res)=>{
    const drive=req.headers.host==='www.googleapis.com';
    if(drive||!noCors){
      res.setHeader('Access-Control-Allow-Origin','*');
      res.setHeader('Access-Control-Allow-Headers','Range, Authorization, X-Goog-Api-Key, X-Goog-Drive-Resource-Keys, Content-Type');
      res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
      res.setHeader('Access-Control-Expose-Headers','Content-Range');
    }
    if(req.method==='OPTIONS')return res.writeHead(204).end();
    if(drive){
      const owner=req.headers.authorization==='Bearer fixture';
      const anonymous=req.headers['x-goog-api-key']==='test'&&!req.headers.authorization&&!req.headers.cookie;
      if(anonymous&&req.headers.referer!==origin+'/')return res.writeHead(403).end('{"error":{"details":[{"reason":"API_KEY_HTTP_REFERRER_BLOCKED"}]}}');
      if(owner&&req.url.startsWith('/drive/v3/files?')){
        const query=new URL(req.url,'https://www.googleapis.com').searchParams;
        const clip={id,thumbnailLink:'https://lh3.googleusercontent.com/fixture',name:'Drive interview',mimeType:'video/mp4',size:String(video.length),videoMediaMetadata:{durationMillis:'24000'},capabilities:{canDownload:true}};
        const folder={id:'folder_1',name:'Interviews',mimeType:'application/vnd.google-apps.folder'};
        const q=query.get('q');
        if(q.includes('missing'))return res.end(JSON.stringify({files:[]}));
        if(q.includes(' in parents'))return res.end(JSON.stringify({files:[clip]}));
        if(q.includes('apps.folder'))return res.end(JSON.stringify({files:[folder]}));
        return res.end(JSON.stringify(query.has('pageToken')?{files:[clip]}:{files:[clip,{...clip,name:'Locked',id:'other',capabilities:{canDownload:false}}],nextPageToken:'more'}));
      }
      if(owner&&req.method==='POST'&&req.url.startsWith('/drive/v3/files/'+id+'/permissions?')){
        let body='';req.on('data',b=>{body+=b;});
        req.on('end',()=>{
          assert.deepEqual(JSON.parse(body),{role:'reader',type:'anyone',allowFileDiscovery:false});
          guest=true;writes++;res.end(JSON.stringify({id:'anyoneWithLink'}));
        });return;
      }
      if(anonymous&&(!guest||req.headers['x-goog-drive-resource-keys']!==id+'/test_key'))return res.writeHead(404).end('{}');
      if(needsPicker||(!anonymous&&!owner)||!req.url.startsWith('/drive/v3/files/'+id+'?'))return res.writeHead(403).end();
      if(anonymous&&req.url.includes('alt=media')){
        guestBytes++;
        if(guestFailure==='saved403'||(guestFailure==='seek403'&&Number(req.headers.range.slice(6).split('-')[0])>video.length*.6)){
          blockedSeeks++;
          res.removeHeader('Access-Control-Allow-Origin');
          return res.writeHead(403).end();
        }
        if(guestFailure==='large'){
          const [a,b]=req.headers.range.slice(6).split('-').map(Number);
          if(b-a+1>1048576){
            refusedLarge++;
            res.removeHeader('Access-Control-Allow-Origin');
            return res.writeHead(503).end();
          }
          smallRecovery+=b-a+1;
        }
        if(guestFailure==='once'||guestFailure==='cors'){
          if(guestFailure==='once')guestFailure='';
          res.removeHeader('Access-Control-Allow-Origin');
          return res.writeHead(503).end();
        }
        if(guestFailure==='forbidden')return res.writeHead(403).end('{}');
      }
      if(!req.url.includes('alt=media'))return res.end(JSON.stringify({version:driveVersion,ownedByMe:owner,resourceKey:'test_key',name:'Drive interview',id,mimeType:mov?'video/quicktime':'video/mp4',size:String(video.length),capabilities:{canDownload:true,canShare:owner}}));
    }else if(req.headers.authorization||req.headers.cookie||!req.url.startsWith('/proxy.mp4?signature=')){
      errors.push('Unexpected credential or provider target');return res.writeHead(403).end();
    }
    const isAudio=req.url.endsWith('signature=audio');
    const source=isAudio?audio:video;
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
    const start=Number(range?.[1]||0),end=Math.min(source.length-1,Number(range?.[2]||source.length-1));
    res.setHeader('Content-Type',isAudio?'audio/mp4':'video/mp4');res.setHeader('Accept-Ranges','bytes');
    if(range){res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+source.length);}
    const bytes=source.subarray(start,end+1);
    if(isAudio)audioBytes+=bytes.length;
    metrics.providerBytes+=bytes.length;metrics.ranges++;
    if(start===0)firstRangeBytes+=bytes.length;
    if(drive&&delay)setTimeout(()=>res.end(bytes),delay);else res.end(bytes);
  });
  const port=await listen(cdn);
  const env={COLLAB_DATA_DIR:dir,ICONIK_AUTH_TOKEN:'mock',GOOGLE_DRIVE_PROJECT_NUMBER:'1234',GOOGLE_DRIVE_CLIENT_ID:'mock',GOOGLE_DRIVE_PICKER_KEY:'test'};
  server=createAppServer(env,{
    iconik:{fetch:async url=>url.endsWith('/oauth/token/')?Response.json({access_token:'viewer',expires_in:3600,scope:'assets:read'}):
      url.includes('/assets/v1/assets/?')?Response.json({objects:[]}):Response.json(url.includes('/proxies/')?{objects:[{id:proxyId,url:'https://storage.test/proxy.mp4?signature=test',size:video.length,filename:'proxy.mp4',status:'CLOSED',date_modified:process.env.PROXY_CACHE?'fixture-v1':undefined},...(offerAudio?[track]:[])]}:{title:'Iconik interview'},{status:deny?403:200}),
      openMedia:url=>{
        if(!allowAudio)throw Error('Unexpected server relay');
        metrics.serverReads++;
        const bytes=url.includes('signature=audio')?audio:video;
        if(bytes===audio)audioBytes+=bytes.length;
        async function* throttled(){
          const step=Math.ceil(bytes.length/16);
          for(let i=0;i<bytes.length;i+=step){
            yield bytes.subarray(i,i+step);
            if(bytes===video)await new Promise(r=>setTimeout(r,480));
          }
        }
        return Object.assign(Readable.from(throttled()),{statusCode:200,headers:{'content-length':bytes.length}});
      }}
  });
  server.prependListener('request',(req,res)=>{
    if(!req.url.startsWith('/api/'))return;
    const m=metrics;
    const end=res.end,write=res.write;
    const account=chunk=>{
      const size=chunk?Buffer.byteLength(chunk):0;
      m.appApi+=size;
      if(/\/(media|audio)\//.test(req.url))m.appMedia+=size;
    };
    res.write=function(chunk,...args){account(chunk);return write.call(this,chunk,...args);};
    res.end=function(chunk,...args){account(chunk);if(res.statusCode===307)m.redirects++;return end.call(this,chunk,...args);};
  });
  server.on('upgrade',()=>metrics.connections++);
  origin='http://127.0.0.1:'+await listen(server);
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true,args:[
    '--no-proxy-server','--host-resolver-rules=MAP storage.test 127.0.0.1:'+port+',MAP www.googleapis.com 127.0.0.1:'+port,
    '--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  if(heavy){
    const control=await browser.newPage();
    await control.setContent('<input type="file"><video width="480" playsinline></video>');
    await control.locator('input').setInputFiles(path.join(dir,'test.mp4'));
    console.log('Native video control',await control.evaluate(async()=>{
      const v=document.querySelector('video');
      v.src=URL.createObjectURL(document.querySelector('input').files[0]);
      await v.play();
      await new Promise(r=>setTimeout(r,10000));
      const q=v.getVideoPlaybackQuality();
      return {seconds:v.currentTime,dropped:q.droppedVideoFrames,frames:q.totalVideoFrames};
    }));
    await control.close();
  }
  async function pageFor(url,i){
    const context=await browser.newContext({viewport:{width:1366,height:900},ignoreHTTPSErrors:true});
    await context.addInitScript(n=>{
      localStorage.setItem('transcriber.displayName','Editor '+n);
      window.txStats={};
      const stats=window.txStats;
      document.addEventListener('click',e=>{if(e.target.closest?.('.viewer button[title="Play"]'))stats.click=performance.now();},true);
      document.addEventListener('playing',e=>{if(e.target.matches?.('.viewer video'))stats.started??=performance.now();},true);
      document.addEventListener('loadstart',e=>{if(e.target.matches?.('.viewer video'))stats.loaded=performance.now();},true);
      document.addEventListener('loadeddata',e=>{if(e.target.matches?.('.viewer video'))stats.decoded=performance.now();},true);
    },i);
    await context.route('https://accounts.google.com/gsi/client',r=>r.fulfill({contentType:'text/javascript',body:
      "window.google={accounts:{oauth2:{initTokenClient:opts=>({requestAccessToken:params=>{if(opts.scope!=='https://www.googleapis.com/auth/drive.file'||opts.include_granted_scopes!==false||params.prompt!=='select_account')throw Error('Unexpected Google grant');opts.callback({access_token:'fixture',scope:opts.scope,expires_in:3600})}})}}}"}));
    await context.route('https://docs.google.com/picker',r=>{
      pickerOrigins.push(r.request().headers().referer);
      return r.fulfill({contentType:'text/html',body:'Folder picker'});
    });
    await context.route('https://drive.google.com/file/**',r=>{
      previewRequests++;
      const url=new URL(r.request().url());
      if(url.searchParams.has('t'))assert.match(url.searchParams.get('t'),/^\d+s$/);
      url.searchParams.delete('t');
      assert.equal(url.href,'https://drive.google.com/file/d/'+id+'/preview?resourcekey=test_key');
      assert.equal(r.request().headers().referer,undefined);
      return r.fulfill({contentType:'text/html',body:'Drive preview fixture'});
    });
    await context.route('https://apis.google.com/js/api.js',r=>r.fulfill({contentType:'text/javascript',body:
      "window.gapi={load:(api,opts)=>{google.picker={Action:{PICKED:'picked'},ViewId:{DOCS:'docs'},DocsView:class{setIncludeFolders(){return this} setMimeTypes(){return this}setParent(id){this.parent=id;return this}setSelectFolderEnabled(v){this.folder=v;return this}},PickerBuilder:class{setAppId(){return this}setDeveloperKey(){return this}setOAuthToken(){return this}setOrigin(v){if(v!==location.origin)throw Error('Unexpected Picker origin');return this}addView(v){this.view=v;return this}setCallback(fn){this.fn=fn;return this}build(){return this}setVisible(){const f=document.createElement('iframe');f.src='https://docs.google.com/picker';f.onload=()=>{f.remove();this.fn({action:'picked',docs:[this.view.folder?{id:'folder_1',name:'Interviews',mimeType:'application/vnd.google-apps.folder'}:{id:'fixtureDriveFile'}]})};document.body.append(f)}}};opts.callback()}}"}));
    await context.route('https://lh3.googleusercontent.com/**',route=>{
      const req=route.request();
      if(req.resourceType()!=='image'||req.headers().authorization)errors.push('Unexpected credential or preflight on thumbnail');
      return route.fulfill({contentType:'image/png',body:readFileSync(path.join(dir,'thumb.png'))});
    });
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    if(i===0)page.on('console',m=>{if(m.type()==='error'&&!noCors&&!deny)console.log('Browser',m.text().slice(0,170));});
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
    return page;
  }
  const btn=(p,name)=>p.getByRole('button',{name,exact:true});
  async function driveLogin(p){
    await p.getByTitle('Open Media Pool',{exact:true}).first().click();
    await btn(p,'Google Drive').click();
    await btn(p,'Sign in to Google Drive').click({timeout:16000});
    await btn(p,'Choose from Google Drive').waitFor({timeout:20000});
  }
  const ready=async page=>{
    try{
      await page.waitForFunction(()=>document.querySelector('.viewer video')?.readyState>=2,null,{timeout:24000});
    }catch(e){
      console.log('Player status',await page.evaluate(()=>[document.querySelector('.viewer video')?.getAttribute('src'),document.querySelector('.mdlist')?.innerText,document.querySelector('.mpsource')?.innerText,navigator.serviceWorker.controller?.scriptURL]));throw e;
    }
  };
  const project=async (kind,role='editor',long=false)=>{
    const [width,height]=resolution.split('x').map(Number);
    const asset={type:kind,name:'Interview',mediaKind:'video',duration:24,width,height,words:[],cues:[],cuesB:[],clips:[],
      ...(kind==='iconik'?{iconik:{assetId,proxyId}}:{drive:{id}})};
    const media={};
    if(long){
      media.offline={...asset,type:'local',drive:undefined,name:'Offline sample'};
      asset.duration=2486;asset.drive={id,guest:true,resourceKey:'test_key'};
      asset.words=[96.35,480.75,1850.25].map((s,i)=>({s,e:s+1,i,t:'Word'+i,sp:'S1'}));
      asset.cues=asset.words.map(({s,e,i,t})=>({id:'cue'+i,ws:i,we:i,startOverride:s,endOverride:e,textOverride:t}));
    }
    media.one=asset;
    const document={media,rows:[{id:'r',label:'Opening',cards:[]}],mtl:{tracks:[],clips:[],markers:[]},rules:{},reviews:[],settings:{projectName:'Media test',dictionary:{asr:[],tr:[]},priming:true}};
    const res=await fetch(origin+'/api/collaboration/projects',{method:'POST',body:JSON.stringify({document})});
    const room=await res.json();assert.equal(res.status,201,room.error);
    ownerUrl=origin+'/#project='+room.id+'&key='+room.ownerKey;
    viewerUrl=origin+'/#project='+room.id+'&key='+room.viewerKey;
    return origin+'/#project='+room.id+'&key='+room[role+'Key'];
  };
  async function exercise(n,kind){
    metrics=fresh();
    const url=kind==='local'?origin:await project(kind);
    const pages=await Promise.all(Array.from({length:n},(_,i)=>pageFor(url,i)));
    try{
      await Promise.all(pages.map(async page=>{
        if(kind==='local'){
          await page.getByTitle('Open Media Pool',{exact:true}).first().click();
          await btn(page,'Local').click();
          await page.locator('.mpmodal input[type="file"][accept="video/*,audio/*"]').first().setInputFiles(path.join(dir,'test.mp4'));
          await btn(page,'Done').click();
          await ready(page);
          return;
        }
        await expect(page.locator('.docname')).toHaveValue('Media test',{timeout:30000});
        if(kind==='drive'){await driveLogin(page);await btn(page,'Done').click();}
        await ready(page);
        const src=await page.locator('.viewer video').getAttribute('src');
        assert.ok(src?.startsWith('/__tx_media/'),'Expected browser range cache, got '+src);
      }));
      if(!delay)await Promise.all(pages.map(p=>p.waitForFunction(()=>document.querySelector('.viewer video')?.readyState>=3)));
      await Promise.all(pages.map(p=>p.locator('.viewer .vbar button[title="Play"]').first().click()));
      // Measure steady playback separately from device and decoder startup.
      await Promise.all(pages.map(p=>p.waitForFunction(()=>document.querySelector('.viewer video')?.currentTime>=0.25)));
      const results=await Promise.all(pages.map(p=>p.evaluate(async()=>{
        const video=document.querySelector('.viewer video');
        if(video.muted||!video.volume)throw Error('Unexpected muted player');
        const stats=window.txStats;
        let stalled=0;
        video.addEventListener('waiting',()=>stalled++);
        const timeout=new Promise((_,reject)=>setTimeout(()=>reject(Error('Playback timeout')),40000));
        return Promise.race([timeout,(async()=>{
          const baseline=video.getVideoPlaybackQuality();
          if(video.paused)throw Error('Player failed to start');
          const base=video.currentTime;
          await new Promise(r=>setTimeout(r,10000));
          const elapsed=video.currentTime-base;
          const decodedAudio=video.webkitAudioDecodedByteCount;
          document.querySelector('.viewer .vbar button[title="Pause"]').click();
          const quality=video.getVideoPlaybackQuality();
          const playbackStalls=stalled;
          const seeks=[];
          for(const time of [18,3,21,3]){
            const at=performance.now();
            await new Promise(r=>{video.addEventListener('seeked',r,{once:true});video.currentTime=time;});
            if(Math.abs(video.currentTime-time)>.1)throw Error('Seek mismatch');
            seeks.push(performance.now()-at);
          }
          return {elapsed,decodedAudio,seeks,stalled:playbackStalls,dropped:quality.droppedVideoFrames-baseline.droppedVideoFrames,frames:quality.totalVideoFrames-baseline.totalVideoFrames,
            startup:stats.started-stats.click,load:stats.decoded-stats.loaded};
        })()]);
      })));
      // Only count the replayed range. Browsers can continue filling the
      // previous seek at another offset, particularly with a delayed CDN.
      const before=firstRangeBytes;
      if(kind==='drive'){
        await pages[0].getByLabel('Drive playback details').click();
        await expect(pages[0].locator('.drive-playback')).toContainText('Audio · Decoded');
      }
      await Promise.all(pages.map(async p=>{
        const size=await p.evaluate(async()=>{const response=await fetch(document.querySelector('.viewer video').src,{headers:{Range:'bytes=0-65535'}});return (await response.arrayBuffer()).byteLength;});
        assert.equal(size,65536);
      }));
      const replay=firstRangeBytes-before;
      if(!heavy)assert.equal(replay,0);
      assert.equal(metrics.appMedia,0);
      assert.equal(metrics.serverReads,0);
      if(!delay&&kind!=='local'&&!heavy)assert.ok(metrics.providerBytes>=video.length*n*.5);
      assert.ok(results.every(r=>r.decodedAudio>0),'Expected decoded AAC audio');
      if(kind!=='local')assert.ok(metrics.connections>=n);
      assert.ok(results.every(r=>r.elapsed>=9&&Number.isFinite(r.load)&&Number.isFinite(r.startup)),JSON.stringify(results));
      if(heavy&&kind==='drive'){
        const page=pages[0];
        await page.getByRole('button',{name:/Cache entire video/}).click();
        await expect(page.getByRole('button',{name:/Fully buffered/})).toBeVisible({timeout:60000});
        const previous=metrics.providerBytes;
        await page.evaluate(async()=>{
          const el=document.querySelector('.viewer video');
          const response=await fetch(el.src);
          const data=await response.arrayBuffer();
          if(!data.byteLength)throw Error('Empty full clip');
        });
        assert.equal(metrics.providerBytes,previous,'Replay used the network after buffering');
        await page.getByRole('button',{name:/Fully buffered/}).click();
        await expect(page.getByRole('button',{name:/Cache entire video/})).toBeVisible();
        console.log('Full Drive clip replay passed without new provider reads.');
      }
      if(heavy){
        const page=pages[0];
        const original=await page.locator('.viewer video').getAttribute('src');
        await btn(page,'Smooth preview').click();
        await expect(btn(page,'Use original')).toBeVisible({timeout:120000});
        await page.waitForFunction(()=>{const el=document.querySelector('.viewer video');return el.readyState>=2&&el.videoWidth<=640&&Math.abs(el.currentTime-3)<.15;});
        await page.locator('.viewer button[title="Play"]').click();
        const sample=await page.evaluate(async()=>{
          const v=document.querySelector('.viewer video');
          const first=v.getVideoPlaybackQuality();
          await new Promise(r=>setTimeout(r,10000));
          const q=v.getVideoPlaybackQuality();
          return {seconds:v.currentTime-3,audio:v.webkitAudioDecodedByteCount,width:v.videoWidth,dropped:q.droppedVideoFrames-first.droppedVideoFrames,frames:q.totalVideoFrames-first.totalVideoFrames};
        });
        console.log('Smooth preview',kind,sample);
        assert.ok(sample.seconds>=9&&sample.audio>0);
        await btn(page,'Use original').click();
        await expect(page.locator('.viewer video')).toHaveAttribute('src',original);
      }
      console.log(JSON.stringify({kind,users:n,size:video.length,...metrics,replay,delay,minAudioBytes:Math.min(...results.map(r=>r.decodedAudio)),
        loadP95:p95(results.map(r=>r.load)),startP95:p95(results.map(r=>r.startup)),
        seekP95:p95(results.flatMap(r=>r.seeks)),minSeconds:Math.min(...results.map(r=>r.elapsed)),
        stalled:results.reduce((s,r)=>s+r.stalled,0),dropped:results.reduce((s,r)=>s+r.dropped,0),frames:results.reduce((s,r)=>s+r.frames,0)}));
    }finally{await Promise.all(pages.map(p=>p.context().close()));}
  }
  if(process.env.PROXY_CACHE)await previewChecks();
  else await normalChecks();
  async function previewChecks(){
    const mode=process.env.PROXY_CACHE;
    const temporary=mode==='temporary'||mode.startsWith('quota-');
    const long=['temporary','quota-write','long','full'].includes(mode);
    if(long){
      const rate=process.env.PROXY_CACHE==='long'?2:25;
      generate(ffmpeg,['-loglevel','error','-i','test.mp4','-vf','fps='+rate+',scale=1280:720','-c:v','libx264','-preset','veryfast','-g',String(rate),'-bf','0','-b:v','880k','-c:a','copy','seed.mp4']);
      generate(ffmpeg,['-loglevel','error','-stream_loop','105','-i','seed.mp4','-t','2486','-c','copy','-movflags','+faststart','full.mp4']);
      video=readFileSync(path.join(dir,'full.mp4'));
    }
    guest=true;
    const p=await pageFor(await project('drive','viewer',true),0);
    const media=p.locator('.source-viewer video');
    if(temporary)await p.evaluate(mode=>{
      const fail=()=>{window.quotaHits++;throw new DOMException('Test quota exhausted','QuotaExceededError');};
      window.quotaHits=0;
      if(mode==='temporary')navigator.storage.getDirectory=async()=>{throw new DOMException('Private storage unavailable','SecurityError');};
      if(mode==='quota-open')navigator.storage.getDirectory=async()=>fail();
      if(mode==='quota-estimate')navigator.storage.estimate=async()=>{window.quotaHits++;return {quota:0,usage:0};};
      if(mode==='quota-write'||mode==='quota-close'){
        const create=FileSystemFileHandle.prototype.createWritable;
        FileSystemFileHandle.prototype.createWritable=async function(...args){
          const stream=await create.apply(this,args);
          if(!this.name.endsWith('.tmp'))return stream;
          if(mode==='quota-close')stream.close=async()=>fail();
          else{
            const write=stream.write.bind(stream);
            stream.write=async chunk=>chunk.position>=100*1024**2?fail():write(chunk);
          }
          return stream;
        };
      }
    },mode);
    const proxyFiles=()=>p.evaluate(async()=>{
      const root=await StorageManager.prototype.getDirectory.call(navigator.storage);
      const dir=await root.getDirectoryHandle('transcriber-previews-v1',{create:true});
      const files=[];
      for await(const h of dir.values())files.push((await h.getFile()).size);
      return files;
    });
    await ready(p);
    const original=await media.getAttribute('src');
    const originalDuration=await media.evaluate(v=>v.duration);
    console.log('Source duration',originalDuration);
    await btn(p,'Smooth preview').click();
    await p.locator('.preview-mode').filter({hasText:'Cancel'}).click({timeout:8000});
    await expect(btn(p,'Smooth preview')).toBeVisible();
    assert.deepEqual(await proxyFiles(),[]);
    const start=Date.now();
    await media.evaluate(v=>{v.currentTime=3;});
    await p.waitForFunction(()=>!document.querySelector('.viewer video').seeking);
    await btn(p,'Smooth preview').click();
    const timer=setInterval(async()=>console.log('Proxy',await p.locator('.preview-mode').innerText({timeout:1000}).catch(()=>'')),20000);
    try{
      await p.waitForFunction(()=>!document.querySelector('.preview-mode')?.textContent.includes('Cancel'),null,{timeout:900000});
      if(!await btn(p,'Use original').count()){
        console.log('Proxy issue',await p.locator('.toast').allTextContents(),errors);
        throw Error('Proxy did not finish.');
      }
    }finally{clearInterval(timer);}
    await ready(p);
    const previewInfo=await media.evaluate(v=>({w:v.videoWidth,h:v.videoHeight,d:v.duration,at:v.currentTime,blob:v.src.startsWith('blob:')}));
    const files=await proxyFiles();
    console.log('Full preview',JSON.stringify({elapsed:(Date.now()-start)/1000,originalBytes:video.length,files,...previewInfo,...metrics}));
    if(temporary){
      assert.deepEqual(files,[]);
      if(mode.startsWith('quota-')){
        assert.ok(await p.evaluate(()=>window.quotaHits>0),'Quota fault must be exercised');
        assert.equal(metrics.providerBytes,video.length,'Quota fallback should use one full source read');
      }
      await expect(p.locator('.viewer .vhead')).toContainText('Temporary · 360p');
      const size=await media.evaluate(async v=>Number((await fetch(v.src)).headers.get('Content-Length')));
      console.log('Temporary preview size',size);
      assert.ok(size>10000&&size<=512*1024**2);
    }else{assert.equal(files.length,1);assert.ok(files[0]>10000);}
    assert.ok(previewInfo.blob&&previewInfo.w===640&&previewInfo.h===360&&Math.abs(previewInfo.at-3)<.25);
    assert.ok(Math.abs(originalDuration-(long?2486:24))<1);
    assert.ok(Math.abs(previewInfo.d-originalDuration)<.25);
    await btn(p,'Use original').click();await ready(p);
    assert.equal(await media.getAttribute('src'),original);
    await media.evaluate(v=>{
      Object.defineProperty(v,'error',{configurable:true,value:{code:2}});
      v.dispatchEvent(new Event('error'));delete v.error;
    });
    await expect(btn(p,'Use original')).toBeVisible();
    await expect(media).toHaveAttribute('src',/^blob:/);
    await expect(p.locator('iframe.drive-inline')).toHaveCount(0);
    await btn(p,'Use original').click();await ready(p);
    await btn(p,'Use cached preview').click();await ready(p);
    guestFailure='forbidden';
    const reads=guestBytes;
    if(!temporary){await p.reload();await ready(p);}
    await expect(btn(p,'Use original')).toBeVisible();
    await expect(media).toHaveAttribute('src',/^blob:/);
    if(long){
      await p.locator('[data-word-index="2"]').first().click();
      await p.waitForFunction(()=>Math.abs(document.querySelector('.viewer video').currentTime-1850.25)<.2);
    }
    const playback=await media.evaluate(async v=>{
      v.currentTime=v.duration-4;
      await v.play();await new Promise(r=>setTimeout(r,1600));v.pause();
      return {at:v.currentTime,audio:v.webkitAudioDecodedByteCount,remaining:v.duration-v.currentTime};
    });
    console.log('Blocked Drive playback',playback);
    assert.ok(playback.remaining<3.5&&playback.audio>0);
    assert.equal(guestBytes,reads,'Preview playback should not read video from Drive');
    assert.equal(metrics.appMedia,0);assert.equal(metrics.serverReads,0);
    if(temporary){
      guestFailure='';
      await p.reload();await ready(p);
      await expect(btn(p,'Smooth preview')).toBeVisible();
      await p.context().close();
      assert.deepEqual(errors,[]);
      console.log('Temporary playback, cancellation, seek, audio and reload passed',mode);
      return;
    }
    guest=false;
    await p.reload();
    await expect(btn(p,'Connect Google Drive')).toBeVisible({timeout:15000});
    await expect(media).toHaveCount(0);
    guest=true;guestFailure='';driveVersion='updated';
    await p.reload();await ready(p);
    await expect(btn(p,'Smooth preview')).toBeVisible();
    assert.ok(guestBytes>reads);
    await p.getByTitle('Open Media Pool',{exact:true}).first().click();
    await btn(p,'Clear playback cache').click();
    await expect(btn(p,'Cache cleared')).toBeVisible();
    assert.deepEqual(await proxyFiles(),[]);
    await p.context().close();
    assert.deepEqual(errors,[]);
    console.log('Proxy reuse, cancellation, full duration, revision, revocation and clear passed.');
    if(!long){
      for(const kind of ['iconik','local']){
        const page=await pageFor(kind==='local'?origin:await project('iconik'),1);
        const pool=()=>page.getByTitle('Open Media Pool',{exact:true}).first().click();
        if(kind==='local'){
          await pool();await btn(page,'Local').click();
          await page.locator('.mpmodal input[type="file"][accept="video/*,audio/*"]').first().setInputFiles(path.join(dir,'test.mp4'));
          await btn(page,'Done').click();
        }
        await ready(page);
        await btn(page,'Smooth preview').click();
        await expect(btn(page,'Use original')).toBeVisible({timeout:40000});
        await ready(page);
        await page.waitForTimeout(1400);
        await page.reload();
        if(kind==='local'){
          await pool();
          await page.locator('.mpcard.on input[type=file]').first().setInputFiles(path.join(dir,'test.mp4'));
          await btn(page,'Done').click();
        }
        await ready(page);
        await expect(btn(page,'Use original')).toBeVisible();
        await expect(page.locator('.viewer .vhead')).toContainText('Cached');
        await pool();await btn(page,'Clear playback cache').click();
        await expect(btn(page,'Cache cleared')).toBeVisible();
        await btn(page,'Done').click();
        await expect(btn(page,'Smooth preview')).toBeVisible();
        await ready(page);
        await page.context().close();
        console.log('Reload and active preview removal passed',kind);
      }
      assert.deepEqual(errors,[]);
    }
  }
  async function normalChecks(){
  if(process.env.DRIVE_PAIR==='1'){
    const original=video;
    generate(ffmpeg,['-loglevel','error','-stream_loop','103','-i','test.mp4','-t','2486','-c','copy','-movflags','+faststart','pair.mp4']);
    video=readFileSync(path.join(dir,'pair.mp4'));
    guest=true;metrics=fresh();
    const editorURL=await project('drive','editor',true);
    const owner=await pageFor(ownerUrl,8),editor=await pageFor(editorURL,9);
    await Promise.all([ready(owner),ready(editor)]);
    for(const p of [owner,editor]){
      await p.locator('.vtabs .vtab').filter({hasText:'Subtitle'}).click();
      await ready(p);
    }
    await owner.evaluate(()=>{document.querySelector('.viewer video').currentTime=29;});
    await owner.waitForFunction(()=>{const v=document.querySelector('.viewer video');return !v.seeking&&v.readyState>=2&&v.currentTime>=29;});
    await owner.locator('.viewer button[title="Play"]').first().click();
    await owner.waitForFunction(()=>document.querySelector('.viewer video')?.currentTime>29.3);
    await editor.getByLabel('Drive playback details').click();
    await expect(editor.locator('.drive-playback')).toContainText('Public Drive');
    await expect(editor.locator('.drive-playback')).toContainText('Media requests');
    const seekBar=editor.locator('.viewer .vscrub');
    const box=await seekBar.boundingBox();
    const y=box.y+box.height/2;
    const x=fraction=>box.x+box.width*fraction;
    guestFailure='seek403';
    await editor.mouse.move(x(.2),y);
    await editor.mouse.down();
    for(const frac of [.66,.28,.85,.48,1850/2486])await editor.mouse.move(x(frac),y,{steps:9});
    const during=blockedSeeks;
    await editor.mouse.up();
    const retry=editor.getByRole('button',{name:'Retry direct playback'});
    await expect(retry).toBeVisible({timeout:26000});
    const retained=await editor.locator('.drive-cue strong').innerText();
    console.log('Two public Drive users',JSON.stringify({during,blockedSeeks,retained}));
    assert.equal(during,0,'Drag should update the local timecode only');
    assert.match(retained,/00:30:|00:31:/);
    await expect(retry).toHaveAttribute('title',/network or CORS/);
    await expect(editor.locator('.viewer video')).toHaveCount(0);
    const frame=editor.locator('.viewer iframe.drive-inline');
    await expect(editor.frameLocator('.viewer iframe.drive-inline').getByText('Drive preview fixture')).toBeVisible();
    await expect(frame).toHaveAttribute('src',/t=18\d\ds$/);
    await expect(owner.locator('.viewer iframe')).toHaveCount(0);
    const beforeJump=previewRequests;
    await editor.locator('.cue .ctext').first().click();
    await expect(frame).toHaveAttribute('src',/t=96s$/);
    await editor.locator('.vtabs .vtab').filter({hasText:'Transcript'}).click();
    await expect(frame).toHaveAttribute('src',/t=96s$/);
    await editor.locator('[data-word-index="1"]').first().click();
    await expect(frame).toHaveAttribute('src',/t=480s$/);
    await editor.locator('[data-word-index="2"]').first().click();
    await expect(frame).toHaveAttribute('src',/t=1850s$/);
    await expect.poll(()=>previewRequests).toBe(beforeJump+3);
    // Rapid changes, including a return to the same word, request one new frame.
    await editor.evaluate(()=>{
      for(const index of [1,0,2])document.querySelector('[data-word-index="'+index+'"]').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));
    });
    await expect.poll(()=>previewRequests).toBe(beforeJump+4);
    await expect(frame).toHaveAttribute('src',/t=1850s$/);
    await editor.waitForTimeout(2600);
    assert.equal(blockedSeeks,2,'No automatic reload loop after an unreadable 403');
    const continued=await owner.locator('.viewer video').evaluate(v=>!v.paused&&!v.error&&v.currentTime>31);
    assert.ok(continued,'An independent public viewer should keep playing');
    guestFailure='';
    await retry.click();
    await editor.waitForFunction(()=>{
      const v=document.querySelector('.viewer video');
      return v&&!v.seeking&&v.readyState>=2&&Math.abs(v.currentTime-1850)<15;
    });
    assert.equal(metrics.appMedia,0);assert.equal(metrics.serverReads,0);
    await Promise.all([editor.context().close(),owner.context().close()]);
    console.log('Two-user seek isolation and manual recovery passed.');

    // The same public link can also be in the browser's current project,
    // with no collaboration target or invitation hash.
    const saved=await pageFor(origin+'/healthz',10);
    await saved.evaluate(id=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('transcriber',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('projects');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result,tx=db.transaction('projects','readwrite');
        const words=[96.35,760.6].map((s,i)=>({s,e:s+1,i,t:'Saved'+i,sp:'S1'}));
        const one={name:'Public interview',type:'drive',drive:{id,guest:true,resourceKey:'test_key'},
          mediaKind:'video',duration:2486,words,cues:words.map(({s,e,i,t})=>({id:'c'+i,ws:i,we:i,startOverride:s,endOverride:e,textOverride:t})),cuesB:[],clips:[]};
        tx.objectStore('projects').put({media:{one},activeAsset:'one',ui:{ws:'transcript'}},'current');
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=()=>reject(tx.error);
      };
    }),id);
    await saved.goto(origin);
    await ready(saved);
    guestFailure='saved403';
    await saved.locator('[data-word-index="1"]').first().click();
    const inline=saved.locator('.source-viewer .vstage iframe.drive-inline');
    await expect(inline).toHaveAttribute('src',/resourcekey=test_key&t=760s$/,{timeout:16000});
    await expect(saved.locator('.source-viewer video,dialog.guest-preview')).toHaveCount(0);
    await saved.locator('[data-word-index="0"]').first().click();
    await expect(inline).toHaveAttribute('src',/t=96s$/);
    guestFailure='';
    await btn(saved,'Retry direct playback').click();
    await saved.waitForFunction(()=>{const v=document.querySelector('.source-viewer video');return v&&v.readyState>=2&&Math.abs(v.currentTime-96.35)<.2;});
    await saved.getByLabel('Drive playback details').click();
    await btn(saved,'Use Drive preview').click();
    await expect(inline).toHaveAttribute('src',/t=96s$/);
    await expect(saved.locator('dialog.guest-preview')).toHaveCount(0);
    const loads=previewRequests;
    guest=false;
    await saved.reload();
    await expect(saved.locator('.source-viewer .vnone')).toContainText('SOURCE OFFLINE');
    await saved.waitForTimeout(1200);
    await expect(inline).toHaveCount(0);
    assert.equal(previewRequests,loads,'Failed public verification must not open a preview');
    await saved.context().close();
    console.log('Saved public Drive project at 12:40, inline cue jumps, retry and manual preview passed.');
    guest=false;video=original;
  }
  if(process.env.DRIVE_LONG==='1'){
    // Match the duration of the long guest project without using its footage.
    generate(ffmpeg,['-loglevel','error','-stream_loop','103','-i','test.mp4','-t','2486','-c','copy','-movflags','+faststart','long.mp4']);
    const original=video;
    video=readFileSync(path.join(dir,'long.mp4'));
    guest=true;metrics=fresh();guestFailure='large';
    const p=await pageFor(await project('drive','viewer',true),7);
    await ready(p);
    assert.ok(refusedLarge>0&&smallRecovery>=3*1048576,'Large range did not recover via smaller CORS-readable responses');
    guestFailure='';
    await p.getByLabel('Drive playback details').click();
    await expect(p.locator('.drive-playback')).toContainText('Public Drive');
    const mode=p.getByLabel('Drive playback mode');
    await expect(mode).toHaveValue('smart');
    await expect(p.locator('.drive-playback')).toContainText('Saved on this browser');
    await mode.selectOption('stream');
    await expect(p.locator('.drive-playback')).toContainText('Memory only');
    await mode.selectOption('smart');
    await p.getByLabel('Drive playback details').click();
    await p.locator('.viewer button[title="Play"]').first().click();
    await p.waitForFunction(()=>document.querySelector('.viewer video')?.currentTime>2);
    const stats=await p.evaluate(async()=>{
      const v=document.querySelector('.viewer video');
      const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const event=(name)=>new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Timed out: '+name+' at '+v.currentTime)),12000);
        v.addEventListener(name,()=>{clearTimeout(timer);resolve();},{once:true});
      });
      if(Math.abs(v.duration-2486)>1)throw Error('Wrong video');
      let stalls=0;
      v.addEventListener('waiting',()=>{if(!v.seeking&&!v.paused)stalls++;});
      document.querySelector('.viewer .vbar button[title="Pause"]').click();await sleep(300);
      const seeks=[];
      for(const time of [342,1220,2410,342,70]){
        const start=performance.now();
        const done=event('seeked');v.currentTime=time;await done;
        if(Math.abs(v.currentTime-time)>.12)throw Error('Wrong seek');
        seeks.push(Math.round(performance.now()-start));
        await v.play();await sleep(1300);v.pause();
        if(v.currentTime-time<1)throw Error('Stalled at '+time);
      }
      for(const time of [155,1700,510,2180,330,1950]){v.currentTime=time;await sleep(15);}
      const done=event('seeked');v.currentTime=355;await done;await sleep(1000);
      if(v.error||Math.abs(v.currentTime-355)>.12)throw Error('Lost seek');
      const loaded=event('loadedmetadata');
      Object.defineProperty(v,'error',{configurable:true,value:{code:2}});
      v.dispatchEvent(new Event('error'));delete v.error;await loaded;
      await sleep(1200);
      if(!v.paused||Math.abs(v.currentTime-355)>.12)throw Error('Reconnect lost position '+v.currentTime);
      await v.play();await sleep(2500);v.pause();
      if(v.currentTime<357)throw Error('Resume failed');
      return {duration:v.duration,seeks,stalls,at:v.currentTime};
    });
    console.log('Long guest playback',JSON.stringify({...stats,...metrics}));
    // Another transport failure in the same minute must offer manual
    // recovery at the retained playhead, with the same URL and cache.
    const previousURL=await p.locator('.viewer video').getAttribute('src');
    await p.evaluate(()=>{
      const v=document.querySelector('.viewer video');
      Object.defineProperty(v,'error',{configurable:true,value:{code:2}});
      v.dispatchEvent(new Event('error'));delete v.error;
    });
    const retry=p.getByRole('button',{name:'Retry direct playback'});
    await expect(retry).toBeVisible();
    await expect(p.locator('.viewer iframe.drive-inline')).toHaveAttribute('src',/t=357s$/);
    await retry.click();
    await p.waitForFunction(()=>{
      const v=document.querySelector('.viewer video');
      return v.paused&&!v.seeking&&v.readyState>=2&&v.currentTime>357&&v.currentTime<358;
    });
    assert.equal(await p.locator('.viewer video').getAttribute('src'),previousURL);
    console.log('Large CORS-blocked range recovery and second interruption at 05:57 passed.');
    for(const name of ['Clips','Timeline','Transcript']){
      const tab=p.locator('.vtabs .vtab').filter({hasText:name});
      await tab.click();await expect(tab).toHaveClass(/\bon\b/);
      if(name!=='Timeline')await ready(p);
    }
    await p.getByLabel('Drive playback details').click();
    await p.getByRole('button',{name:/Cache entire video/}).click();
    await expect(p.getByRole('button',{name:/Fully buffered/})).toBeVisible({timeout:90000});
    const filled=guestBytes;
    await p.reload();await ready(p);
    await p.evaluate(()=>{document.querySelector('.viewer video').currentTime=2100;});
    await p.waitForFunction(()=>{const v=document.querySelector('.viewer video');return !v.seeking&&v.readyState>=2&&v.currentTime>2099;});
    assert.equal(guestBytes,filled,'Reload fetched cached media from Drive');
    assert.equal(metrics.appMedia,0);assert.equal(metrics.serverReads,0);
    await p.getByLabel('Drive playback details').click();
    await btn(p,'Use Drive preview').click();
    await expect(p.locator('.viewer iframe.drive-inline')).toHaveAttribute('src',/t=2100s$/);
    await p.locator('[data-word-index="0"]').first().click();
    await expect(p.locator('.viewer iframe.drive-inline')).toHaveAttribute('src',/t=96s$/);
    await p.locator('.vtabs .vtab').filter({hasText:'Subtitle'}).click();
    await p.locator('.cue .ctext').nth(1).click();
    await expect(p.locator('.viewer iframe.drive-inline')).toHaveAttribute('src',/t=480s$/);
    await expect(p.locator('.viewer .vscrub')).toHaveCount(0);
    await p.keyboard.press('Escape');
    await p.locator('.drive-cue strong').click();
    await p.keyboard.press('Space');
    await p.waitForTimeout(450);
    await expect(p.locator('.viewer iframe.drive-inline')).toHaveAttribute('src',/t=480s$/);
    guest=false;
    await p.reload();
    await expect(btn(p,'Connect Google Drive')).toBeVisible({timeout:15000});
    assert.equal(guestBytes,filled);
    await p.context().close();
    console.log('Long guest cache replay and revocation passed',video.length);
    video=original;
  }
  for(const n of (process.env.CLOUD_COUNTS||'5,10').split(',').map(Number).filter(n=>n>0)){
    for(const kind of heavy?['local','iconik','drive']:delay?['drive']:['iconik','drive'])await exercise(n,kind);
  }
  if(!heavy&&!delay){
    const ownerPage=await pageFor(await project('drive','owner'),2);
    await expect(ownerPage.locator('.docname')).toHaveValue('Media test');
    await driveLogin(ownerPage);
    const lib=ownerPage.locator('.drive-library');
    await btn(ownerPage,'Recent assets').click();
    await expect(lib.locator('.ik-item')).toHaveCount(2);
    await expect(lib.locator('.ik-duration').first()).toHaveText('0:24');
    await expect(lib.locator('.ik-item').filter({hasText:'Locked'}).getByRole('button')).toBeDisabled();
    await expect.poll(()=>lib.locator('.ik-preview img').first().evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    await lib.screenshot({path:'.test-temp/drive-library1045.png'});
    await lib.getByTitle('List view').click();
    await expect(lib.locator('.ik-rows')).toBeVisible();
    await lib.getByRole('button',{name:'Next'}).click();
    await expect(lib.getByText('Page 2')).toBeVisible();
    await lib.getByRole('button',{name:'Previous'}).click();
    await lib.getByRole('searchbox').fill('missing');await lib.getByRole('searchbox').press('Enter');
    await expect(lib.getByText('No matches')).toBeVisible();
    await btn(ownerPage,'Folders').click();
    await btn(ownerPage,'Choose folder').click();
    await expect(lib.getByLabel('Drive path').getByRole('button',{name:'Interviews'})).toBeVisible();
    assert.equal(pickerOrigins.at(-1),origin+'/');
    await lib.getByLabel('Drive path').getByText('Folders').click();
    await btn(ownerPage,'Open Interviews').click();
    await expect(lib.locator('.ik-item')).toContainText('Drive interview');
    await lib.getByTitle('Thumbnail grid').click();
    await lib.getByLabel('Drive path').getByText('Folders').click();
    await expect(btn(ownerPage,'Open Interviews')).toBeVisible();
    await btn(ownerPage,'Done').click();
    await btn(ownerPage,'Collaboration and sharing').click();
    await btn(ownerPage,'Review sharing').click();
    await expect(btn(ownerPage,'Share as viewer')).toBeDisabled();
    assert.equal(writes,0);
    await ownerPage.locator('.drive-warning input').check();
    await btn(ownerPage,'Share as viewer').click();
    await expect(ownerPage.getByText(/Guest playback verified/)).toBeVisible({timeout:12000});
    assert.equal(writes,1);
    await expect(ownerPage.locator('.collab-panel')).toContainText('Shared revision 2',{timeout:18000});
    guestFailure='once';
    const before=guestBytes;
    const guestPage=await pageFor(viewerUrl,3);
    await ready(guestPage);
    await guestPage.locator('.viewer button[title="Play"]').first().click();
    await guestPage.waitForFunction(()=>document.querySelector('.viewer video')?.currentTime>.3);
    assert.ok(guestBytes>=before+2);
    assert.equal(guestFailure,'');
    await expect(guestPage.locator('.shared-playback')).toHaveCount(0);
    assert.equal(metrics.serverReads,0);assert.equal(metrics.appMedia,0);
    await guestPage.getByLabel('Drive playback details').click();
    await guestPage.getByRole('button',{name:/Cache entire video/}).click();
    await expect(guestPage.getByRole('button',{name:/Fully buffered/})).toBeVisible();
    let previous=guestBytes;
    await guestPage.reload();await ready(guestPage);
    assert.equal(guestBytes,previous,'Smart cache should serve a replay');
    driveVersion='2';
    await guestPage.reload();await ready(guestPage);
    assert.ok(guestBytes>previous,'Another version must fetch new bytes');
    await guestPage.getByTitle('Open Media Pool',{exact:true}).first().click();
    await btn(guestPage,'Clear playback cache').click();
    await expect(btn(guestPage,'Cache cleared')).toBeVisible();
    const ledger=()=>guestPage.evaluate(()=>new Promise(resolve=>{
      const req=indexedDB.open('transcriber-drive-blocks-v1');
      req.onsuccess=()=>{const rows=req.result.transaction('sizes').objectStore('sizes').getAll();
        rows.onsuccess=()=>{resolve(rows.result.map(r=>r.start));req.result.close();};};
    }));
    assert.deepEqual(await ledger(),[],'No disk blocks should remain after clearing');
    previous=guestBytes;
    await guestPage.reload();await ready(guestPage);
    assert.ok(guestBytes>previous,'Cleared data should be fetched again');
    console.log('Guest cache reuse, new version and cache clearing passed.');
    await guestPage.context().close();
    guestFailure='cors';
    const firstBlocked=guestBytes;
    const blocked=await pageFor(viewerUrl,6);
    await expect(btn(blocked,'Retry direct playback')).toHaveAttribute('title',/network or CORS/,{timeout:18000});
    assert.equal(guestBytes-firstBlocked,2,'Persistent CORS failure needs a bounded retry count');
    await expect(blocked.locator('.viewer iframe.drive-inline')).toBeVisible();
    assert.equal(metrics.serverReads,0);assert.equal(metrics.appMedia,0);
    await blocked.context().close();
    console.log('Persistent CORS error bounded, visible, no automatic relay.');
    guestFailure='forbidden';
    const startDenied=guestBytes;
    const beforeDenied=previewRequests;
    const denied=await pageFor(viewerUrl,5);
    await expect(btn(denied,'Retry direct playback')).toHaveAttribute('title',/403/,{timeout:15000});
    assert.equal(guestBytes,startDenied+1);
    await expect(denied.frameLocator('.viewer iframe.drive-inline').getByText('Drive preview fixture')).toBeVisible();
    assert.equal(previewRequests,beforeDenied+1);
    guestFailure='';
    await btn(denied,'Retry direct playback').click();
    await ready(denied);
    await expect(denied.locator('.shared-playback')).toHaveCount(0);
    assert.equal(metrics.serverReads,0);assert.equal(metrics.appMedia,0);
    await denied.context().close();guest=false;
    const revoked=await pageFor(viewerUrl,4);
    await expect(btn(revoked,'Connect Google Drive')).toBeVisible({timeout:15000});
    await expect(btn(revoked,'Drive preview')).toHaveCount(0);
    await expect(revoked.locator('.viewer iframe.drive-inline')).toHaveCount(0);
    await driveLogin(revoked);
    await btn(revoked,'Choose from Google Drive').click();
    await expect.poll(()=>pickerOrigins.length).toBeGreaterThanOrEqual(2);
    assert.ok(pickerOrigins.every(ref=>ref===origin+'/'));
    await revoked.context().close();
    await ownerPage.context().close();
    console.log('Drive grid, folders, paging, search, owner confirmation, anonymous guest playback and revoked access passed.');
    // Decode a real AAC track via the Drive worker, intercept the outgoing
    // transcription locally and make sure no camera file was uploaded.
    allowAudio=true;metrics=fresh();
    const ik=await pageFor(await project('iconik'),2);
    await ready(ik);
    await ik.locator('.drawer-tab button[title="Transcribe"]').click();
    await btn(ik,'Prepare audio').click();
    const stage=ik.getByRole('status',{name:'Media audio preparation'});
    await expect(stage).toContainText(/Extracting audio.*%.*~.*s left/,{timeout:11000});
    const meter=ik.getByRole('progressbar',{name:'Audio preparation stage'});
    const value=Number(await meter.getAttribute('value'));
    assert.ok(value>0&&value<100);
    console.log('Measured server extraction',await stage.innerText());
    await expect(ik.locator('.cloud-audio .audio-file')).toContainText('Iconik video proxy',{timeout:18000}).catch(async e=>{
      console.log(await ik.locator('.operation-status').allTextContents());throw e;
    });
    await expect(meter).toHaveCount(0);
    await ik.evaluate(()=>{window.showDirectoryPicker=()=>navigator.storage.getDirectory().then(root=>root.getDirectoryHandle('iconik-test',{create:true}));});
    await ik.locator('.cloud-audio .audio-options').click();
    await btn(ik,'Choose audio folder').click();
    await btn(ik,'Save WAV').click();
    await expect(ik.locator('.cloud-audio .audio-file')).toContainText('Saved Transcriber-iconik-');
    assert.equal(metrics.serverReads,1);
    await ik.context().close();
    console.log('Iconik server extraction passed.');
    offerAudio=true;
    const audioPage=await pageFor(await project('iconik'),3);
    await ready(audioPage);
    await audioPage.locator('.drawer-tab button[title="Transcribe"]').click();
    await btn(audioPage,'Prepare audio').click();
    await expect(audioPage.locator('.cloud-audio .audio-file')).toContainText('Iconik audio proxy',{timeout:16000});
    assert.ok(audioBytes>0&&audioBytes<video.length);
    assert.equal(metrics.serverReads,2);
    allowAudio=false;metrics=fresh();
    console.log('Iconik audio-only bytes',audioBytes,'video file size',video.length);
    await audioPage.context().close();
    offerAudio=false;
    const original=video;
    generate(ffmpeg,['-loglevel','error','-i','test.mp4','-vf','scale=160:90','-c:v','prores_ks','-c:a','pcm_s24le','test.mov']);
    mov=true;video=readFileSync(path.join(dir,'test.mov'));
    const movPage=await pageFor(await project('drive'),4);
    await driveLogin(movPage);
    await btn(movPage,'Done').click();
    await movPage.locator('.drawer-tab button[title="Transcribe"]').click();
    await btn(movPage,'Prepare audio').click();
    await expect(movPage.locator('.cloud-audio .audio-file')).toContainText('Google Drive',{timeout:20000});
    assert.equal(metrics.serverReads,0);
    await movPage.context().close();
    console.log('Drive ProRes MOV with 24-bit PCM passed.');
    mov=false;
    // Real interleaved MP4 larger than the old browser-only 64 MiB cap.
    generate(ffmpeg,['-loglevel','error','-i','test.mp4','-c:v','libx264','-preset','ultrafast','-b:v','26000k','-minrate','26000k','-maxrate','26000k','-bufsize','26000k','-x264-params','nal-hrd=cbr','-c:a','copy','-movflags','+faststart','large.mp4']);
    video=readFileSync(path.join(dir,'large.mp4'));
    assert.ok(video.length>64*1024**2);
    const drivePage=await pageFor(await project('drive'),1);
    let mediaUploads=0,wav;
    await drivePage.route('**/api/keys',route=>route.fulfill({json:{openai:true}}));
    await drivePage.route('**/api/media/**',route=>{mediaUploads++;return route.abort();});
    await drivePage.route('**/api/transcribe',route=>{
      wav=route.request().postDataBuffer();
      return route.fulfill({json:{text:'Audio check',words:[{word:'Audio',start:0,end:1},{word:'check',start:1,end:2}],segments:[{text:'Audio check',start:0,end:2}]}});
    });
    await drivePage.reload();
    await expect(drivePage.locator('.docname')).toHaveValue('Media test');
    await driveLogin(drivePage);
    await btn(drivePage,'Done').click();
    await ready(drivePage);
    await drivePage.locator('.drawer-tab button[title="Transcribe"]').click();
    await drivePage.evaluate(()=>{window.showDirectoryPicker=()=>navigator.storage.getDirectory().then(root=>root.getDirectoryHandle('audio-test',{create:true}));});
    await drivePage.locator('.cloud-audio .audio-options').click();
    await btn(drivePage,'Choose audio folder').click();
    await expect(btn(drivePage,'Change folder')).toBeVisible();
    await btn(drivePage,'Prepare audio').click();
    await expect(drivePage.locator('.cloud-audio .audio-file')).toContainText('Saved Transcriber-drive-',{timeout:20000}).catch(async e=>{
      console.log(await drivePage.locator('.operation-status').allTextContents());throw e;
    });
    await drivePage.reload();
    await driveLogin(drivePage);
    await btn(drivePage,'Done').click();
    await ready(drivePage);
    await drivePage.locator('.drawer-tab button[title="Transcribe"]').click();
    await drivePage.evaluate(()=>{window.showDirectoryPicker=()=>navigator.storage.getDirectory().then(root=>root.getDirectoryHandle('audio-test'));});
    await drivePage.locator('.cloud-audio .audio-options').click();
    await btn(drivePage,'Choose audio folder').click();
    await expect(btn(drivePage,'Change folder')).toBeVisible();
    await btn(drivePage,'Prepare audio').click();
    await expect(drivePage.locator('.cloud-audio .audio-file')).toContainText('Reused Transcriber-drive-');
    const panel=drivePage.locator('.cloud-audio');
    await expect(panel.getByRole('status')).toHaveText('Audio ready');
    await expect(panel.locator('.audio-file')).toBeHidden();
    if(process.env.AUDIO_PREVIEW)await panel.screenshot({path:process.env.AUDIO_PREVIEW+'/ready.png'});
    expect((await panel.boundingBox()).height).toBeLessThan(65);
    await panel.locator('.audio-options').click();
    await expect(panel.locator('.audio-file')).toBeVisible();
    await expect(btn(drivePage,'Forget folder')).toBeVisible();
    if(process.env.AUDIO_PREVIEW)await panel.screenshot({path:process.env.AUDIO_PREVIEW+'/options.png'});
    await panel.locator('.audio-options').click();
    await btn(drivePage,'Transcribe → Sub A').click();
    await expect.poll(()=>!!wav,{timeout:16000}).toBe(true);
    assert.equal(wav.toString('ascii',0,4),'RIFF');
    assert.equal(wav.readUInt16LE(22),1);
    assert.equal(wav.readUInt32LE(24),16000);
    assert.equal(wav.readUInt16LE(34),16);
    assert.ok(wav.length>23*32000&&wav.subarray(44).some(b=>b!==0));
    assert.equal(mediaUploads,0);
    await drivePage.getByTitle('Open Media Pool',{exact:true}).first().click();
    await btn(drivePage,'Google Drive').click();
    await btn(drivePage,'Disconnect Drive').click();
    await btn(drivePage,'Done').click();
    await expect(drivePage.locator('.viewer video')).toHaveCount(0);
    await drivePage.locator('.cloud-audio input[type=file]').setInputFiles(path.join(dir,'test.mp4'));
    await expect(drivePage.locator('.cloud-audio .audio-file')).toContainText('Local copy',{timeout:15000});
    assert.equal(mediaUploads,0);
    await drivePage.context().close();
    console.log('Drive video bytes',video.length,'saved WAV reused after reload.');
    video=original;
    console.log('Drive AAC to mono 16 kHz WAV, no server extraction upload, disconnect passed.');
  }
  const p=await pageFor(origin,0);
  await p.getByTitle('Open Media Pool',{exact:true}).first().click();await btn(p,'Iconik').click();
  await p.getByLabel('Iconik asset link').fill(assetId);
  await btn(p,'Import / reconnect asset').click();await ready(p);
  await btn(p,'Done').click();
  await driveLogin(p);
  await p.locator('.cloud-form select').selectOption('iconik_'+assetId);
  await btn(p,'Choose from Google Drive').click();
  await expect(p.getByText('Source connected.',{exact:true})).toBeVisible({timeout:15000});
  await btn(p,'Project pool').click();
  await expect(p.locator('.cloud-state')).toContainText('backup linked');
  await expect(p.locator('.cloud-state')).toContainText('Iconik');
  await btn(p,'Done').click();await ready(p);
  await p.waitForTimeout(1400);
  deny=true;
  await p.reload();
  await driveLogin(p);await btn(p,'Done').click();await ready(p);
  await p.context().close();
  deny=false;noCors=true;
  for(let i=0;i<3;i++){
    const native=await pageFor(await project('iconik'),0);
    await ready(native);
    assert.match(await native.locator('.viewer video').getAttribute('src'),/^\/api\/iconik\/media\//);
    assert.equal(metrics.serverReads,0);
    await native.keyboard.press('F3');
    await native.locator('.cl-lib').getByRole('button',{name:'Visuals',exact:true}).click();
    const shots=[0,1].map(i=>native.locator('.cl-thumb').nth(i).locator('canvas'));
    for(const shot of shots)await expect(shot).toBeVisible({timeout:20000});
    assert.ok(await shots[0].evaluate(c=>{
      try{c.toDataURL();return false;}catch(e){return e.name==='SecurityError';}
    }),'Expected a display-only frame');
    const frames=await Promise.all(shots.map(shot=>shot.screenshot()));
    if(frames[0].equals(frames[1]))await native.screenshot({path:'.test-temp/shot-failure.png'});
    assert.ok(!frames[0].equals(frames[1]),'Each range should have its own preview');
    assert.equal(metrics.serverReads,0);
    await native.context().close();
  }
  console.log('Iconik display-only shot thumbnails passed in three sessions.');
  if(!delay){
    const viewer=await pageFor(await project('drive','viewer'),1);
    needsPicker=true;
    await btn(viewer,'Connect Google Drive').click();
    await btn(viewer,'Sign in to Google Drive').click();
    await expect(viewer.locator('.project-access')).toContainText('Select the same file',{timeout:15000});
    needsPicker=false;
    await btn(viewer,'Choose from Google Drive').click();
    await expect(viewer.locator('.project-access')).toContainText('playable');
    await btn(viewer,'Done').click();
    await ready(viewer);
    await viewer.locator('.viewer button[title="Play"]').first().click();
    await viewer.waitForFunction(()=>document.querySelector('.viewer video')?.currentTime>.25);
    await viewer.locator('.viewer button[title="Pause"]').first().click();
    await expect(viewer.locator('.docname')).toHaveJSProperty('readOnly',true);
    await expect(viewer.locator('.shared-playback')).toHaveCount(0);
    await viewer.context().close();

    Object.assign(env,{APP_ORIGIN:origin,ICONIK_OAUTH_CLIENT_ID:'mock',ICONIK_OAUTH_CLIENT_SECRET:'mock-secret'});
    const url=await project('iconik','viewer');
    const member=await pageFor(url,1);
    await member.context().route('https://app.iconik.io/**',route=>{
      const u=new URL(route.request().url());
      const target=new URL(u.searchParams.get('redirect_uri'));
      target.searchParams.set('state',u.searchParams.get('state'));
      target.searchParams.set('code','test');
      return route.fulfill({contentType:'text/html',body:'<script>location.assign('+JSON.stringify(target.href)+')</script>'});
    });
    await btn(member,'Connect Iconik').click();
    await btn(member,'Sign in for assets only').click();
    await expect(member.locator('.project-access')).toContainText('playable',{timeout:20000});
    await btn(member,'Done').click();
    await ready(member);
    await member.locator('.viewer button[title="Play"]').first().click();
    await member.waitForFunction(()=>document.querySelector('.viewer video')?.currentTime>.25);
    await member.locator('.viewer button[title="Pause"]').first().click();
    await expect(member.locator('.docname')).toHaveJSProperty('readOnly',true);
    const other=await pageFor(url,2);
    await expect(btn(other,'Connect Iconik')).toBeVisible({timeout:15000});
    await expect(other.locator('.viewer video')).toHaveCount(0);
    await other.context().close();
    await member.context().close();
    console.log('Viewer links, Drive Picker access, Iconik OAuth and separate viewer sessions passed.');
  }
  if(!delay){
    generate(ffmpeg,['-loglevel','error','-i','test.mp4','-c:v','copy','-an','-movflags','+faststart','silent.mp4']);
    video=readFileSync(path.join(dir,'silent.mp4'));
    const silent=await pageFor(await project('drive'),0);
    await expect(silent.locator('.docname')).toHaveValue('Media test');
    await driveLogin(silent);await btn(silent,'Done').click();await ready(silent);
    await silent.locator('.viewer button[title="Play"]').first().click();
    await expect(silent.getByLabel('Drive playback details')).toHaveText('No audio decoded',{timeout:12000});
    await silent.getByLabel('Drive playback details').click();
    await expect(silent.locator('.drive-playback')).toContainText('AAC audio');
    await silent.context().close();
    console.log('Video-only file detected by Drive playback details.');
  }
  assert.deepEqual(errors,[]);
  console.log('Iconik import, Drive Picker backup, access loss, reconnect and native video redirect passed.');
  }
}finally{
  await browser?.close();
  for(const s of [server,cdn])if(s?.listening){s.closeAllConnections();await new Promise(resolve=>s.close(resolve));}
  if(path.basename(dir).startsWith('tx-cloud-'))rmSync(dir,{recursive:true,force:true});
}

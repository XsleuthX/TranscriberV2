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
const errors=[];
let browser,cdn,server,video,origin,noCors=false,deny=false;
let metrics;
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
  generate(ffmpeg,['-loglevel','error','-f','lavfi','-i','testsrc2=s='+(delay?'1280x720':'640x360')+':r=25:d=24','-f','lavfi','-i','sine=frequency=440:duration=24','-c:v','libx264','-g','25','-preset','veryfast','-pix_fmt','yuv420p','-b:v',delay?'9000k':'900k','-c:a','aac','-b:a','96k','-movflags','+faststart','test.mp4']);
  video=readFileSync(path.join(dir,'test.mp4'));
  metrics=fresh();
  cdn=createServer({key:readFileSync(path.join(dir,'key.pem')),cert:readFileSync(path.join(dir,'cert.pem'))},(req,res)=>{
    const drive=req.headers.host==='www.googleapis.com';
    if(drive||!noCors){
      res.setHeader('Access-Control-Allow-Origin','*');
      res.setHeader('Access-Control-Allow-Headers','Range, Authorization');
      res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');
      res.setHeader('Access-Control-Expose-Headers','Content-Range');
    }
    if(req.method==='OPTIONS')return res.writeHead(204).end();
    if(drive){
      if(req.headers.authorization!=='Bearer fixture'||!req.url.startsWith('/drive/v3/files/'+id+'?'))return res.writeHead(403).end();
      if(!req.url.includes('alt=media'))return res.end(JSON.stringify({name:'Drive interview',id,mimeType:'video/mp4',size:String(video.length),capabilities:{canDownload:true}}));
    }else if(req.headers.authorization||req.headers.cookie||!req.url.startsWith('/proxy.mp4?signature=')){
      errors.push('Unexpected credential or provider target');return res.writeHead(403).end();
    }
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
    const start=Number(range?.[1]||0),end=Math.min(video.length-1,Number(range?.[2]||video.length-1));
    res.setHeader('Content-Type','video/mp4');res.setHeader('Accept-Ranges','bytes');
    if(range){res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+video.length);}
    const bytes=video.subarray(start,end+1);
    metrics.providerBytes+=bytes.length;metrics.ranges++;
    if(drive&&delay)setTimeout(()=>res.end(bytes),delay);else res.end(bytes);
  });
  const port=await listen(cdn);
  server=createAppServer({COLLAB_DATA_DIR:dir,ICONIK_AUTH_TOKEN:'mock',GOOGLE_DRIVE_PROJECT_NUMBER:'1234',GOOGLE_DRIVE_CLIENT_ID:'mock',GOOGLE_DRIVE_PICKER_KEY:'test'},{
    iconik:{fetch:async url=>Response.json(url.includes('/proxies/')?{objects:[{id:proxyId,url:'https://storage.test/proxy.mp4?signature=test',size:video.length,filename:'proxy.mp4',status:'CLOSED'}]}:{title:'Iconik interview'},{status:deny?403:200}),
      openMedia:()=>{metrics.serverReads++;throw Error('Unexpected server relay');}}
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
      "window.google={accounts:{oauth2:{initTokenClient:opts=>({requestAccessToken:()=>opts.callback({access_token:'fixture',expires_in:3600})})}}}"}));
    await context.route('https://apis.google.com/js/api.js',r=>r.fulfill({contentType:'text/javascript',body:
      "window.gapi={load:(api,opts)=>{google.picker={Action:{PICKED:'picked'},ViewId:{DOCS:'docs'},DocsView:class{setIncludeFolders(){return this} setMimeTypes(){return this}},PickerBuilder:class{setAppId(){return this}setDeveloperKey(){return this}setOAuthToken(){return this}setOrigin(){return this}addView(){return this}setCallback(fn){this.fn=fn;return this}build(){return this}setVisible(){this.fn({action:'picked',docs:[{id:'fixtureDriveFile'}]})}}};opts.callback()}}"}));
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
  const project=async kind=>{
    const asset={type:kind,name:'Interview',mediaKind:'video',duration:24,width:delay?1280:640,height:delay?720:360,words:[],cues:[],cuesB:[],clips:[],
      ...(kind==='iconik'?{iconik:{assetId,proxyId}}:{drive:{id}})};
    const document={media:{one:asset},rows:[{id:'r',label:'Opening',cards:[]}],mtl:{tracks:[],clips:[],markers:[]},rules:{},reviews:[],settings:{projectName:'Media test',dictionary:{asr:[],tr:[]},priming:true}};
    const res=await fetch(origin+'/api/collaboration/projects',{method:'POST',body:JSON.stringify({document})});
    const room=await res.json();assert.equal(res.status,201,room.error);
    return origin+'/#project='+room.id+'&key='+room.editorKey;
  };
  async function exercise(n,kind){
    metrics=fresh();
    const url=await project(kind);
    const pages=await Promise.all(Array.from({length:n},(_,i)=>pageFor(url,i)));
    try{
      await Promise.all(pages.map(async page=>{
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
      const before=metrics.providerBytes;
      if(kind==='drive'){
        await pages[0].getByLabel('Drive playback details').click();
        await expect(pages[0].locator('.drive-playback')).toContainText('Audio · Decoded');
      }
      await Promise.all(pages.map(async p=>{
        const size=await p.evaluate(async()=>{const response=await fetch(document.querySelector('.viewer video').src,{headers:{Range:'bytes=0-65535'}});return (await response.arrayBuffer()).byteLength;});
        assert.equal(size,65536);
      }));
      const replay=metrics.providerBytes-before;
      assert.equal(replay,0);
      assert.equal(metrics.appMedia,0);
      assert.equal(metrics.serverReads,0);
      if(!delay)assert.ok(metrics.providerBytes>=video.length*n*.5);
      assert.ok(results.every(r=>r.decodedAudio>0),'Expected decoded AAC audio');
      assert.ok(metrics.connections>=n);
      assert.ok(results.every(r=>r.elapsed>=9&&Number.isFinite(r.load)&&Number.isFinite(r.startup)),JSON.stringify(results));
      console.log(JSON.stringify({kind,users:n,size:video.length,...metrics,replay,delay,minAudioBytes:Math.min(...results.map(r=>r.decodedAudio)),
        loadP95:p95(results.map(r=>r.load)),startP95:p95(results.map(r=>r.startup)),
        seekP95:p95(results.flatMap(r=>r.seeks)),minSeconds:Math.min(...results.map(r=>r.elapsed)),
        stalled:results.reduce((s,r)=>s+r.stalled,0),dropped:results.reduce((s,r)=>s+r.dropped,0),frames:results.reduce((s,r)=>s+r.frames,0)}));
    }finally{await Promise.all(pages.map(p=>p.context().close()));}
  }
  for(const n of (process.env.CLOUD_COUNTS||'5,10').split(',').map(Number)){
    for(const kind of delay?['drive']:['iconik','drive'])await exercise(n,kind);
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
  const native=await pageFor(await project('iconik'),0);
  await ready(native);
  assert.match(await native.locator('.viewer video').getAttribute('src'),/^\/api\/iconik\/media\//);
  assert.equal(metrics.serverReads,0);
  await native.context().close();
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
}finally{
  await browser?.close();
  for(const s of [server,cdn])if(s?.listening){s.closeAllConnections();await new Promise(resolve=>s.close(resolve));}
  if(path.basename(dir).startsWith('tx-cloud-'))rmSync(dir,{recursive:true,force:true});
}

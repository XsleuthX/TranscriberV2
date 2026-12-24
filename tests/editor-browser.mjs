import {chromium,expect} from '@playwright/test';
import {createAppServer} from '../server/app.js';
import {spawnSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
const calls=[];
const server=createAppServer({}, {providers:{fetch:async(url,opts)=>{
  calls.push({url:String(url),key:opts.headers['X-Goog-Api-Key']});
  return Response.json({items:[{id:{videoId:'AbCdef12345'},snippet:{title:'Nature &amp; life',channelTitle:'Documentary'}}]});
}}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1340,height:860}});
page.setDefaultTimeout(6500);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message);});
await page.route('https://**',route=>route.fulfill({contentType:'text/html',body:'<p>Test player</p>'}));
await page.route('https://www.youtube.com/iframe_api',route=>route.fulfill({
  contentType:'application/javascript',body:`
  window.YT={Player:class {
    constructor(frame,{events}) {
      this.events=events;this.time=0;window.testPlayer=this;
      setTimeout(()=>events.onReady({target:this}),0);
    }
    destroy(){this.destroyed=true;}
    setVolume(v){this.volume=v;} mute(){this.muted=true;} unMute(){this.muted=false;}
    setPlaybackRate(v){this.speed=v;}
    playVideo(){this.events.onStateChange({data:1});}
    pauseVideo(){this.events.onStateChange({data:2});}
    seekTo(value){this.time=value;}
    getCurrentTime(){return this.time;}
    getDuration(){return 120;}
  }};
  window.onYouTubeIframeAPIReady();`
}));
const btn=name=>page.getByRole('button',{name,exact:true});
const snap=name=>page.screenshot({path:'.test-temp/check-'+name+'.png'});
try {
 await page.goto(origin);
 await expect(page.getByText('All changes saved')).toBeVisible();
 await btn('Plug-in').click();
 await expect(btn('Creative Studio')).toBeVisible();
 await page.keyboard.press('Escape');
 await page.keyboard.press('F4');
 await expect(page.getByLabel('Include producer notes')).toHaveCount(1);
 await btn('Clear Story').click({trial:true});
 page.once('dialog',d=>d.accept());
 await btn('Clear Story').click();
 await expect(page.locator('[data-story-row]')).toHaveCount(1);
 await page.keyboard.press('Control+z');
 await expect(page.locator('[data-story-row]')).toHaveCount(2);
 await page.keyboard.press('F5');
 await page.getByTitle('Float panel').click();
 const shelf=page.locator('.cut-shelf');
 const box=await shelf.boundingBox(),handle=await page.locator('.shelf-resize').boundingBox();
 await page.mouse.move(handle.x+12,handle.y+12);
 await page.mouse.down();await page.mouse.move(handle.x+140,handle.y+138,{steps:12});await page.mouse.up();
 expect((await shelf.boundingBox()).height).toBeGreaterThan(box.height+100);
 expect((await shelf.boundingBox()).width).toBeGreaterThan(box.width+100);
 await btn('Story cards').click();
 await expect(shelf).toHaveCSS('height',/px/);
 await page.getByTitle('Dock panel').click();
 await page.keyboard.press('F1');
 await btn('Find').click();
 await page.getByLabel('Find text').fill('we');
 await btn('Replace…').click();
 await snap('find');
 await btn('Close find').click();
 await page.locator('.drawer-tab button[title="Transcribe"]').click();
 await btn('Batch transcribe media').click();await snap('batch');
 await btn('Close batch transcription').click();
 await btn('Add media').click();
 await page.locator('.mptab').filter({hasText:'YouTube'}).click();
 const input=page.getByLabel('YouTube search');
 await input.fill('https://youtu.be/AbCdef12345?t=10');await btn('Search').click();
 await expect(page.locator('iframe')).toHaveAttribute('src',/embed\/AbCdef12345/);
 expect(calls).toHaveLength(0);
 await page.getByLabel('Reference name').fill('Test reference');await btn('Save reference').click();
 await expect(btn('Saved in Media Pool')).toBeVisible();
 await input.fill('nature');await page.getByLabel('YouTube Data API key').fill('fixture');
 await page.getByLabel('Creative Commons only').check();
 await btn('Search').click();
 await page.locator('.yt-results button').filter({hasText:'Nature & life'}).click();
 expect(calls[0].key).toBe('fixture');expect(calls[0].url).toContain('videoLicense=creativeCommon');
 await snap('youtube');
 const mp4=spawnSync(ffmpeg,['-v','error','-f','lavfi','-i','color=c=blue:s=160x90:d=1','-f','lavfi','-i','sine=frequency=440:duration=1','-c:v','libx264','-c:a','aac','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{windowsHide:true});
 await page.locator('.yt-preview input[accept^="video"]').setInputFiles({name:'Owned local video.mp4',mimeType:'video/mp4',buffer:mp4.stdout});
 await expect(page.locator('.mpname').filter({hasText:'Owned local video.mp4'})).toBeVisible();
 await expect(page.locator('.mpcard').filter({hasText:'Reference link'})).toContainText('Test reference');
 const ref=page.locator('.mpcard').filter({hasText:'Reference link'});
 await ref.dblclick();
 const frame=page.locator('.yt-source iframe');
 await expect(frame).toHaveAttribute('src',/embed\/AbCdef12345.*enablejsapi=1/);
 await expect(page.locator('.vtime')).toHaveText('00:00 / 02:00');
 await page.locator('.vbar [title=Play]').click();
 await expect(page.locator('.vbar [title=Pause]')).toBeVisible();
 await page.evaluate(()=>window.testPlayer.time=15);
 await expect(page.locator('.vtime')).toHaveText('00:15 / 02:00');
 await page.locator('.vbar [title=Pause]').click();
 await page.locator('.vscrub').click();
 await expect(page.locator('.vtime')).toHaveText(/0[01]:(59|00) \/ 02:00/);
 await page.locator('.vbar2 [title=Mute]').click();
 await page.locator('.vsel select').selectOption('1.5');
 await expect.poll(()=>page.evaluate(()=>[window.testPlayer.muted,window.testPlayer.speed])).toEqual([true,1.5]);
 const localClip=page.locator('.asset').filter({hasText:'Owned local video.mp4'});
 await localClip.click();
 await expect(page.locator('.vstage video')).toBeVisible();
 await expect(frame).toHaveCount(0);
 expect(await page.evaluate(()=>window.testPlayer.destroyed)).toBe(true);
 await page.locator('.asset').filter({hasText:'Test reference'}).click();
 await expect(frame).toBeVisible();
 await page.evaluate(()=>window.testPlayer.events.onError({data:150}));
 await expect(page.locator('.yt-play-error')).toContainText('cannot play outside YouTube');
 await btn('Retry').click();await expect(frame).toBeVisible();
 await btn('View reference and attach footage').click();
 await btn('Open in player').click();await expect(frame).toBeVisible();
 await localClip.click();
 await btn('Batch transcribe media').click();await snap('batch');await btn('Close batch transcription').click();
 await page.keyboard.press('F5');
 await btn('Media library').click();
 await expect(page.locator('.library-entry').filter({hasText:'Owned local video.mp4'})).toBeVisible();
 await page.keyboard.press('F2');
 for(const name of ['Transcribe','Align','Translate','AI Assistant','Cue rules','Preferences','Details']){
   const button=page.locator('.drawer-tab button[title="'+name+'"]');
   await expect(button).toHaveCount(1);
   if(!(await button.getAttribute('class'))?.includes('on')) await button.click();
   const drawer=page.locator('.drawer-body');
   const overflow=await drawer.evaluate(d=>d.scrollWidth-d.clientWidth);
   console.log(name,'horizontal overflow:',overflow);
   expect(overflow).toBeLessThan(3);
 }
 await page.keyboard.press('F1');
 await btn('Add media').click();
 await page.locator('.mptab').filter({hasText:'YouTube'}).click();
 await input.fill('https://youtu.be/CCAbcdef123');await btn('Search').click();
 await page.locator('.yt-preview input[accept^=".srt"]').setInputFiles({name:'sub.vtt',mimeType:'text/vtt',
   buffer:Buffer.from('WEBVTT\n\n00:00.000 --> 00:02.000\nLocal caption example')});
 await expect(page.getByText(/Local caption example/).first()).toBeVisible();
 await page.route('**/api/drive/config',r=>r.fulfill({json:{clientId:'test'}}));
 await page.route('https://accounts.google.com/gsi/client',r=>r.fulfill({contentType:'application/javascript',
   body:"window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>o.callback({access_token:o.include_granted_scopes?'wrong':'temporary'})})}}}"}));
 await page.route('https://youtube.googleapis.com/**',r=>{
   if(r.request().headers().authorization!=='Bearer temporary')return r.fulfill({status:403});
   return r.request().url().includes('/captions/id?tfmt=srt')?
    r.fulfill({body:'1\n00:00:00,000 --> 00:00:02,000\nImported caption example'}):
    r.fulfill({json:{items:[{id:'id',snippet:{videoId:'AbCdef12345',language:'en',name:'English'}}]}});
 });
 await btn('Add media').click();await page.locator('.mptab').filter({hasText:'YouTube'}).click();
 await input.fill('https://youtu.be/AbCdef12345');await btn('Search').click();
 await btn('Import YouTube captions').click();await btn('Sign in to YouTube').click();
 await btn('Import en English').click();
 await expect(page.getByText(/Imported caption example/).first()).toBeVisible();
 expect(errors).toEqual([]);
 console.log('All editor checks passed');
} catch(e) {await snap('failure');throw e;} finally {await browser.close();server.closeAllConnections();server.close();}

import {createAppServer} from '../server/app.js';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
if(!process.send)throw Error('Use benchmark-collaboration.mjs');
const dir=await mkdtemp(path.join(tmpdir(),'transcriber-capacity-'));
const server=createAppServer({COLLAB_DATA_DIR:dir,COLLAB_DATABASE_URL:process.env.TEST_PG_URL});
let affinity='unrestricted';
if(process.platform==='win32'){
  affinity=execFileSync('powershell.exe',['-NoProfile','-Command',
    '$p=Get-Process -Id '+process.pid+'; $p.ProcessorAffinity=1; $p.Refresh(); $p.ProcessorAffinity.ToInt64()'],{windowsHide:true,encoding:'utf8'}).trim();
  if(affinity!=='1')throw Error('Failed to pin app to CPU 0');
}
let high=0,base,at;
const measure=()=>{high=Math.max(high,process.memoryUsage.rss());};
const timer=setInterval(measure,10);
server.listen(0,'127.0.0.1',()=>process.send({port:server.address().port,affinity}));
process.on('message',async cmd=>{
  if(cmd==='start'){measure();base=process.cpuUsage();at=performance.now();process.send('ready');return;}
  const cpu=process.cpuUsage(base),ms=performance.now()-at;measure();
  if(cmd==='stats')process.send({seconds:+(ms/1000).toFixed(2),cores:+((cpu.user+cpu.system)/1000/ms).toFixed(3),
    peakRSSMiB:Math.ceil(Math.max(high/1048576,process.resourceUsage().maxRSS/1024))});
  clearInterval(timer);if(cmd==='stats')return;
  server.close(async()=>{await rm(dir,{recursive:true,force:true});process.disconnect();});server.closeAllConnections();
});

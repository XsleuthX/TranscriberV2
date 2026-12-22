import {createAppServer} from './app.js';
import {liveSetup} from './live-setup.js';
import {spawn} from 'node:child_process';
const env={NODE_ENV:'development',APP_ORIGIN:'http://127.0.0.1:3420'};
const server=createAppServer(env,{liveSetup:liveSetup(env),iconik:{localDriveSetup:true}});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Close the other Transcriber launcher before starting the live test.':e.message);process.exitCode=1;});
server.listen(3420,'127.0.0.1',()=>{
  const url=env.APP_ORIGIN+'/live-setup';
  console.log('Open '+url+' in Edge or Chrome. Leave this window open until testing is finished.');
  if(!process.argv.includes('--no-browser')&&process.platform==='win32')
    spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'}).on('error',()=>console.log('Open the address manually.'));
});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.close();server.closeAllConnections();});

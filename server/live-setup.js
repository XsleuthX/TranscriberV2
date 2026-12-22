// Only enabled by the dedicated loopback launcher. No persistence or logging.
import {validateDriveSettings} from '../src/drive-settings.js';
import {randomBytes} from 'node:crypto';
import {readBody} from './access.js';
export function liveSetup(env){
  const nonce=randomBytes(32).toString('hex');
  return async (req,res)=>{
    if(req.socket.remoteAddress!=='127.0.0.1')return res.writeHead(403).end();
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    let error=false;
    if(req.method==='POST'){
      if(req.headers.origin!==env.APP_ORIGIN||req.headers['content-type']!=='application/x-www-form-urlencoded')return res.writeHead(403).end();
      const form=new URLSearchParams((await readBody(req,12288)).toString());
      if(form.get('nonce')!==nonce)return res.writeHead(403).end();
      const value=k=>form.get(k)?.trim();
      if(value('source')==='iconik'&&!env.ICONIK_OAUTH_CLIENT_ID&&value('id')&&value('secret')){
        env.ICONIK_OAUTH_CLIENT_ID=value('id');env.ICONIK_OAUTH_CLIENT_SECRET=value('secret');
      }else if(value('source')==='drive'&&!env.GOOGLE_DRIVE_CLIENT_ID&&!validateDriveSettings({clientId:value('client'),appId:value('number'),apiKey:value('key')})){
        env.GOOGLE_DRIVE_CLIENT_ID=value('client');env.GOOGLE_DRIVE_PROJECT_NUMBER=value('number');env.GOOGLE_DRIVE_PICKER_KEY=value('key');
      }else error=true;
      if(!error)return res.writeHead(303,{Location:'/live-setup'}).end();
    }else if(req.method!=='GET')return res.writeHead(405).end();
    const section=(id,title,configured,explain,items)=>`<section><h2>${title}</h2>${configured?
      '<p class="ok">Settings loaded · sign in from Media Pool to verify access.</p>':
      '<p>'+explain+'</p><form action="/live-setup" method="post" autocomplete="off"><input type="hidden" name="nonce" value="'+nonce+'"><input type="hidden" name="source" value="'+id+'">'+
      items.map(([name,label])=>'<label>'+label+'<input type="'+(['secret','key'].includes(name)?'password':'text')+'" name="'+name+'" autocomplete="off" spellcheck="false" required></label>').join('')+
      '<button>Use '+title+' settings</button></form>'}</section>`;
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Transcriber · Live test</title>
    <style>body{font:16px/1.45 system-ui;background:#f3f6f7;color:#182f38;margin:36px auto;max-width:660px;padding:0 22px}h1{font-size:28px}h2{font-size:19px;margin:0}section{background:white;border:1px solid #d4dde0;border-radius:12px;padding:22px;margin:18px 0}label{display:block;font-weight:500;font-size:14px}input{box-sizing:border-box;width:100%;padding:9px;border:1px solid #9daeb7;border-radius:6px;margin:5px 0 14px}button,a{padding:10px 16px;border:none;border-radius:6px;background:#236779;color:white;font:inherit;cursor:pointer;display:inline-block;text-decoration:none}.ok{color:#136749}code{overflow-wrap:anywhere;background:#f2f6f7}</style>
    <h1>Transcriber · Local connection test</h1>
    <p>Set up either source first. Settings stay in memory until this local test server stops. Use only on your trusted computer. Keep the Iconik secret private.</p>
    ${error?'<p role="alert">Check each field. To replace saved settings, restart the test server.</p>':''}
    ${section('iconik','Iconik',env.ICONIK_OAUTH_CLIENT_ID,'Choose <b>Server-side app</b> with <code>assets:read</code> and <code>collections:read</code>. Register this exact redirect URI<br><code>http://127.0.0.1:3420/api/iconik/oauth/callback</code>',[['id','Application ID'],['secret','Client secret']])}
    ${section('drive','Google Drive',env.GOOGLE_DRIVE_CLIENT_ID,'Use a Google web OAuth client with <code>http://127.0.0.1:3420</code> as an authorized JavaScript origin. Enable Drive and Picker. Never enter a Google client secret.',[['client','Web OAuth client ID'],['number','Cloud project number'],['key','Restricted Picker API key']])}
    <a href="/">Open Transcriber →</a><p>You can also configure Google Drive directly in Media Pool → Google Drive. Each user signs in there.</p>`);
  };
}

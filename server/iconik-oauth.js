import {randomBytes,createHash} from 'node:crypto';
import {json,readBody} from './access.js';

export const callbackPath='/api/iconik/oauth/callback';
const base='/api/iconik/oauth/';
const random=()=>randomBytes(32).toString('base64url');
const cookie=(req,name)=>req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
const workspace=req=>cookie(req,'transcriber_session')||'';
const lifetime=12*3600;
const unauthorized=()=>Object.assign(Error('Sign in with your Iconik account in Media Pool.'),{status:401});

// A top-level cross-site return cannot rely on Strict cookies. Serve a
// credential-free landing page. The same-origin POST checks both cookies,
// the workspace session and the one-use state before any token exchange.
export function oauthReturn(res){
  const nonce=random();
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; connect-src 'self'; script-src 'nonce-"+nonce+"'; base-uri 'none'; frame-ancestors 'none'"});
  res.end('<!doctype html><meta charset="utf-8"><title>Transcriber · Iconik</title><p id="status">Completing Iconik sign-in…</p><script nonce="'+nonce+'">'+
    "(async()=>{const q=new URLSearchParams(location.search);history.replaceState(null,'',location.pathname);let ok=false;"+
    "try{const r=await fetch('/api/iconik/oauth/finish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:q.get('state'),code:q.get('code'),denied:q.has('error')})});ok=r.ok&&(await r.json()).connected===true;}catch{}"+
    "document.getElementById('status').textContent=ok?'Connected. You can close this window.':'Authorization was cancelled or expired. Close this window and retry in Media Pool.';"+
    "if(ok)window.close();})();</script>");
}

export function iconikOAuth(env,apiFetch){
  const enabled=()=>Boolean(env.ICONIK_OAUTH_CLIENT_ID||env.ICONIK_OAUTH_CLIENT_SECRET);
  const flows=new Map(),users=new Map();
  const flags='; Path=/api/iconik; HttpOnly; SameSite=Strict'+(env.APP_ORIGIN?.startsWith('https:')?'; Secure':'');
  const makeCookie=(key,val,seconds)=>key+'='+val+'; Max-Age='+seconds+flags;
  const current=req=>{
    const id=cookie(req,'tx_iconik_user'),user=users.get(id);
    return user&&user.workspace===workspace(req)&&Date.now()<user.until?user:null;
  };
  function forget(req){
    const user=current(req);
    if(user)users.delete(user.id);
    flows.delete(cookie(req,'tx_iconik_flow'));
  }
  const sweep=()=>{
    for(const store of [users,flows])for(const [k,v] of store)if(v.until<=Date.now())store.delete(k);
  };
  async function exchange(fields,collections){
    const response=await apiFetch('https://app.iconik.io/API/auth/v1/oauth/token/',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({client_id:env.ICONIK_OAUTH_CLIENT_ID,client_secret:env.ICONIK_OAUTH_CLIENT_SECRET,...fields})
    });
    if(!response.ok)throw unauthorized();
    const data=await response.json();
    const scopes=data.scope?data.scope.trim().split(/\s+/):collections?['assets:read','collections:read']:['assets:read'];
    if(!data.access_token||!Number.isFinite(Number(data.expires_in))||Number(data.expires_in)<=0||
      !scopes.includes('assets:read')||scopes.some(s=>s!=='assets:read'&&!(collections&&s==='collections:read')))throw unauthorized();
    return {token:data.access_token,refresh:data.refresh_token,expires:Date.now()+data.expires_in*1000,
      collections:scopes.includes('collections:read')};
  }
  async function session(req){
    const user=current(req);
    if(!user)throw unauthorized();
    if(user.expires<=Date.now()+30000){
      if(!user.refresh)throw unauthorized();
      user.renewing??=exchange({grant_type:'refresh_token',refresh_token:user.refresh},user.collections)
        .then(next=>Object.assign(user,next,{refresh:next.refresh||user.refresh})).catch(()=>{users.delete(user.id);throw unauthorized();})
        .finally(()=>{delete user.renewing;});
      await user.renewing;
    }
    if(current(req)!==user)throw unauthorized();
    return {id:user.id,token:user.token,collections:user.collections};
  }
  async function handle(req,res,path){
    sweep();
    const route=path.slice(base.length);
    if(route==='status'&&req.method==='GET')return json(res,200,{enabled:enabled(),connected:!!current(req),collections:!!current(req)?.collections});
    if(!enabled()||req.method!=='POST')return json(res,404,{error:'OAuth unavailable.'});
    if(route==='logout'){
      forget(req);
      res.setHeader('Set-Cookie',[makeCookie('tx_iconik_user','',0),makeCookie('tx_iconik_flow','',0)]);
      return json(res,200,{connected:false});
    }
    if(!env.ICONIK_OAUTH_CLIENT_ID||!env.ICONIK_OAUTH_CLIENT_SECRET||!env.APP_ORIGIN)
      return json(res,503,{error:'Configure Iconik OAuth and APP_ORIGIN on the server.'});
    const redirect_uri=env.APP_ORIGIN+callbackPath;
    if(route==='start'){
      const collections=JSON.parse((await readBody(req,1024)).toString()||'{}').collections===true;
      if(flows.size>=100||users.size>=100)return json(res,429,{error:'Sign-in capacity reached. Retry later.'});
      const state=random(),verifier=random(),browser=random();
      flows.delete(cookie(req,'tx_iconik_flow'));
      flows.set(browser,{state,verifier,collections,workspace:workspace(req),until:Date.now()+300000});
      res.setHeader('Set-Cookie',makeCookie('tx_iconik_flow',browser,300));
      const params=new URLSearchParams({response_type:'code',client_id:env.ICONIK_OAUTH_CLIENT_ID,
        scope:collections?'assets:read collections:read':'assets:read',redirect_uri,state,code_challenge_method:'S256',
        code_challenge:createHash('sha256').update(verifier).digest('base64url')});
      return json(res,200,{url:'https://app.iconik.io/oauth/authorize?'+params});
    }
    if(route==='finish'){
      const input=JSON.parse((await readBody(req,8192)).toString());
      const browser=cookie(req,'tx_iconik_flow'),flow=flows.get(browser);
      if(!flow||flow.state!==input.state||flow.workspace!==workspace(req)||flow.until<=Date.now())
        return json(res,403,{error:'Invalid or expired sign-in.'});
      flows.delete(browser);
      if(input.denied||typeof input.code!=='string'||!input.code)return json(res,403,{error:'Access declined.'});
      const credentials=await exchange({grant_type:'authorization_code',code:input.code,redirect_uri,code_verifier:flow.verifier},flow.collections);
      const id=random();
      forget(req);
      users.set(id,{...credentials,id,workspace:workspace(req),until:Date.now()+lifetime*1000});
      res.setHeader('Set-Cookie',[makeCookie('tx_iconik_user',id,lifetime),makeCookie('tx_iconik_flow','',0)]);
      return json(res,200,{connected:true});
    }
    return json(res,404,{error:'Unknown sign-in action.'});
  }
  return {get enabled(){return enabled();},session,handle,forget};
}

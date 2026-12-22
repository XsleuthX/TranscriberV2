import React, { useEffect, useState } from 'react';
import {FileVideo,ChevronLeft,ChevronRight,Search,RefreshCw} from 'lucide-react';

export async function iconikRequest(route, body, signal) {
  const response = await fetch(`/api/iconik/${route}`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({ error: 'Iconik server unavailable. Start the app with npm run dev or npm run preview.' }));
  if (!response.ok || data.error) throw new Error(data.error?.message || data.error || 'Iconik request failed.');
  return data;
}
export async function iconikSamples(asset, progress) {
  progress?.('Preparing Iconik audio', 10);
  const response = await fetch('/api/iconik/audio/'+encodeURIComponent(asset.iconik.assetId)+'/'+encodeURIComponent(asset.iconik.proxyId));
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error?.message || data.error || 'Iconik audio extraction failed.');
  }
  const buffer = await response.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength % 4) throw new Error('Incomplete audio received. Reconnect and retry.');
  progress?.('Audio ready · 16 kHz mono', 30);
  return new Float32Array(buffer);
}
function IconikLibrary({media,readOnly,busy,status,disconnect,link,setLink,importAsset}){
  const [input,setInput]=useState('');
  const [request,setRequest]=useState({query:'',page:1});
  const [result,setResult]=useState(null);
  const {query,page}=request;
  const show=(query,page=1)=>{setResult(null);setRequest({query,page});};
  useEffect(()=>{
    const controller=new AbortController();
    iconikRequest('library',request,controller.signal).then(data=>{
      if(!controller.signal.aborted)setResult(data);
    }).catch(error=>{if(!controller.signal.aborted)setResult({error:error.message});});
    return ()=>controller.abort();
  },[request]);
  const known=new Map(Object.values(media).filter(m=>m.iconik).map(m=>[m.iconik.assetId,m.iconik.proxyId]));
  return <section className="ik-library" aria-label="Iconik asset library">
    <div className="ik-tools">
      <div><h3>Iconik asset library</h3><p>{readOnly?'Reconnect media already in this project.':'Choose an asset to add its playback proxy to the project.'}</p></div>
      <button className="btn sm" disabled={busy} onClick={disconnect}>Disconnect Iconik</button>
    </div>
    <form className="ik-search" onSubmit={e=>{e.preventDefault();show(input.trim());}}>
      <input type="search" value={input} onChange={e=>setInput(e.target.value)} maxLength={200}
        aria-label="Search Iconik assets" placeholder="Search Iconik assets"/>
      {query&&<button type="button" className="btn sm" onClick={()=>{setInput('');show('');}}>Clear</button>}
      <button className="btn pri"><Search size={14}/> Search</button>
      <button className="btn" type="button" title="Refresh assets" onClick={()=>show(query,page)}><RefreshCw size={14}/></button>
    </form>
    <div className="ik-nav">
      <button className="btn sm" disabled={page===1||!result} onClick={()=>show(query,page-1)}><ChevronLeft size={14}/> Previous</button>
      <span>{query?'Search results':'Recent assets'} · Page {page}</span>
      <button className="btn sm" disabled={!result?.more} onClick={()=>show(query,page+1)}>Next <ChevronRight size={14}/></button>
    </div>
    {!result?<p role="status">Loading assets…</p>:result.error?<p role="alert">{result.error}</p>:
      !result.assets.length?<p>No assets found on this page.</p>:
      <div className="ik-assets">
        {result.assets.map(a=>{
          const existing=known.has(a.id);
          return <div className="ik-asset" key={a.id}>
            <FileVideo size={18}/>
            <div className="ik-meta"><div title={a.title}>{a.title}</div>
              <small>{[a.category,a.date,existing?'In project':''].filter(Boolean).join(' · ')}</small>
            </div>
            <button className={'btn sm '+(existing?'':'pri')} disabled={busy||(!existing&&readOnly)}
              onClick={()=>importAsset(a.id,known.get(a.id))}>{existing?'Reconnect':'Add'}</button>
          </div>;
        })}
      </div>}
    <form className="ik-link" onSubmit={e=>{e.preventDefault();importAsset(link,known.get(link));}}>
      <input aria-label="Iconik asset link" placeholder="Or paste an asset link or ID" value={link}
        onChange={e=>setLink(e.target.value)} required/>
      <button className="btn" disabled={busy||!link.trim()}>Import / reconnect asset</button>
    </form>
    <div className="ik-message" role="status">{status}</div>
  </section>;
}

export default function IconikImport({ onImport, reconnect, onSignedIn,media={},readOnly }) {
  const [oauth,setOAuth]=useState(null);
  const check=async()=>{
    const r=await fetch('/api/iconik/oauth/status',{cache:'no-store'});
    if(!r.ok)throw Error('The app session expired. Reload and sign in again.');
    return r.json();
  };
  useEffect(()=>{
    let disposed=false;
    check().then(value=>{if(!disposed)setOAuth(value);}).catch(e=>{if(!disposed)setStatus(e.message);});
    return ()=>{disposed=true;};
  },[]);
  const signIn=async()=>{
    const popup=window.open('about:blank','_blank','popup,width=640,height=760');
    if(!popup){setStatus('Allow pop-ups to sign in with Iconik.');return;}
    popup.opener=null;
    setBusy(true);setStatus('Approve access in the Iconik window.');
    try{
      const {url}=await iconikRequest('oauth/start',{});
      popup.location.replace(url);
      const deadline=Date.now()+300000;
      while(Date.now()<deadline){
        await new Promise(resolve=>setTimeout(resolve,1000));
        const auth=await check();
        if(auth.connected){
          setOAuth(auth);setStatus('Signed in. Reconnecting project assets…');
          await onSignedIn?.();setStatus('Connected with your Iconik account.');return;
        }
        if(popup.closed)break;
      }
      setStatus('Sign-in cancelled or timed out. Try again.');
    }catch(e){setStatus(e.message);popup.close();}
    finally{setBusy(false);}
  };
  const disconnect=async()=>{
    setBusy(true);
    try{await iconikRequest('oauth/logout',{});setOAuth({enabled:true,connected:false});setStatus('Disconnected. Reload to clear buffered media.');}
    catch(e){setStatus(e.message);}finally{setBusy(false);}
  };
  const [link, setLink] = useState(reconnect?.assetId||'');
  const [appId, setAppId] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const importAsset=async (value,proxyId)=>{
    setBusy(true); setStatus('Connecting to Iconik…');
    try {
      if(!oauth?.enabled)await iconikRequest('connect', { appId, token });
      setToken('');
      const asset = await iconikRequest('resolve', { link:value,proxyId:proxyId||(value===reconnect?.assetId?reconnect.proxyId:undefined) });
      await onImport(asset);
      setStatus(`Imported ${asset.name}. Audio is prepared on demand.`);
    } catch (error) { setStatus(error.message); }
    finally { setBusy(false); }
  };
  if(oauth?.connected)return <IconikLibrary {...{media,readOnly,busy,status,disconnect,link,setLink,importAsset}}/>;
  return <form style={{ display: 'grid', gap: 12, textAlign: 'left', width: '100%', maxWidth: 560 }} onSubmit={e=>{e.preventDefault();importAsset(link);}}>
    {oauth?.enabled&&<>
      <p>Use your company Iconik account to browse assets you can read.</p>
      <button type="button" className="btn pri" disabled={busy} onClick={signIn}>Sign in with Iconik</button>
    </>}
    {oauth&&!oauth.enabled&&<><label>Asset link<input aria-label="Iconik asset link" style={{ width: '100%' }} required value={link}
      onChange={e => setLink(e.target.value)} placeholder="https://app.iconik.io/asset/…" /></label>
    <label>Application ID (optional for bearer tokens)<input aria-label="Iconik application ID" style={{ width: '100%' }} value={appId}
      onChange={e => setAppId(e.target.value)} autoComplete="off" /></label>
    <label>API token<input aria-label="Iconik API token" style={{ width: '100%' }} type="password" value={token}
      onChange={e => setToken(e.target.value)} autoComplete="off" placeholder="Leave blank to reuse the server connection" /></label>
    <p style={{ margin: 0 }}>Playback comes directly from Iconik storage. Use an Iconik API token with permission to read the asset and its proxies. Credentials stay in server memory for this session. You can also configure them on the app server.</p>
    <button className="btn pri" disabled={busy}>{busy ? 'Connecting…' : 'Import / reconnect asset'}</button></>}
    <div role="status" style={{ whiteSpace: 'pre-wrap' }}>{status}</div>
  </form>;
}

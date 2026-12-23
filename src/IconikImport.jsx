import React, { useEffect, useState } from 'react';
import IconikLibrary from './IconikLibrary.jsx';

export async function iconikRequest(route, body, signal) {
  const response = await fetch(`/api/iconik/${route}`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({ error: 'Iconik server unavailable. Start the app with npm run dev or npm run preview.' }));
  if (!response.ok || data.error) throw new Error(data.error?.message || data.error || 'Iconik request failed.');
  return data;
}
export async function iconikSamples(asset, progress, signal) {
  progress?.('Preparing Iconik audio', 10);
  const response = await fetch('/api/iconik/audio/'+encodeURIComponent(asset.iconik.assetId)+'/'+encodeURIComponent(asset.iconik.proxyId),{signal});
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error?.message || data.error || 'Iconik audio extraction failed.');
  }
  const buffer = await response.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength % 4) throw new Error('Incomplete audio received. Reconnect and retry.');
  progress?.('Audio ready · 16 kHz mono', 30);
  return new Float32Array(buffer);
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
  const signIn=async(collections)=>{
    const popup=window.open('about:blank','_blank','popup,width=640,height=760');
    if(!popup){setStatus('Allow pop-ups to sign in with Iconik.');return;}
    popup.opener=null;
    setBusy(true);setStatus('Approve access in the Iconik window.');
    try{
      const {url}=await iconikRequest('oauth/start',{collections});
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
      setStatus(collections?'Sign-in did not finish. Check Read your collections in Iconik or choose assets only.':'Sign-in did not finish. Try again.');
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
  if(oauth?.connected)return <IconikLibrary requestIconik={iconikRequest} collections={oauth.collections} {...{media,readOnly,busy,status,disconnect,link,setLink,importAsset}}/>;
  return <form style={{ display: 'grid', gap: 12, textAlign: 'left', width: '100%', maxWidth: 560 }} onSubmit={e=>{e.preventDefault();importAsset(link);}}>
    {oauth?.enabled&&<>
      <p>Use your company Iconik account to browse assets you can read.</p>
      <button type="button" className="btn pri" disabled={busy} onClick={()=>signIn(true)}>Sign in with Iconik</button>
      <button type="button" className="btn" disabled={busy} onClick={()=>signIn(false)}>Sign in for assets only</button>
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

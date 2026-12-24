import React,{useEffect,useRef,useState} from 'react';
import {prepareYouTubeLogin} from './cloud-media.js';
import {subtitleFileText} from './subtitle-vet.js';

const scope='https://www.googleapis.com/auth/youtube.force-ssl';
export default function YouTubeCaptions({id,onImport}){
  const [client,setClient]=useState(''),[tracks,setTracks]=useState([]),[message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const auth=useRef(''),controller=useRef();
  useEffect(()=>{
    const ac=new AbortController();
    controller.current=ac;
    return ()=>{ac.abort();auth.current='';};
  },[]);
  async function run(fn){
    const {signal}=controller.current;
    setMessage('');setBusy(true);
    try{await fn(signal);}
    catch(e){if(!signal.aborted)setMessage(e.message);}
    finally{if(!signal.aborted)setBusy(false);}
  }
  async function request(path,signal){
    const res=await fetch('https://youtube.googleapis.com/youtube/v3/captions'+path,{
      headers:{Authorization:'Bearer '+auth.current},signal,redirect:'error',cache:'no-store'});
    if(!res.ok){
      auth.current='';setTracks([]);
      throw Error('Cannot read captions. Check YouTube Data API access and sign in with an account that can edit this video, or load an SRT file.');
    }
    return res;
  }
  function login(){
    run(async signal=>{
      const grant=await new Promise((resolve,reject)=>{
        window.google.accounts.oauth2.initTokenClient({client_id:client,scope,include_granted_scopes:false,
          callback:resolve,error_callback:()=>reject(Error('Google sign-in was closed or blocked.'))})
          .requestAccessToken({prompt:'select_account'});
      });
      signal.throwIfAborted();
      if(!grant.access_token)throw Error('YouTube access was not granted.');
      auth.current=grant.access_token;
      const response=await request('?part=snippet&videoId='+encodeURIComponent(id),signal);
      const data=await response.json();
      const items=(data.items||[]).filter(t=>t.id&&t.snippet?.videoId===id);
      if(!items.length)throw Error('No accessible captions found for this video.');
      setTracks(items);
    });
  }
  return <div>
    <div className="yt-options">
      <label className="btn">Load captions<input hidden type="file" accept=".srt,.vtt" disabled={busy} onChange={e=>{
        const file=e.target.files[0];e.target.value='';
        if(file)run(async signal=>{
          const text=await subtitleFileText(file);signal.throwIfAborted();onImport(text);
        });
      }}/></label>
      {!client?<button className="btn" disabled={busy} onClick={()=>run(async()=>setClient(await prepareYouTubeLogin()))}>
        Import YouTube captions</button>:
        <button className="btn" disabled={busy} onClick={login}>Sign in to YouTube</button>}
    </div>
    {client&&<p>For videos you can edit. Google asks for broad YouTube management permission. Transcriber only reads caption tracks and saves the chosen text and timings in this project.</p>}
    {tracks.map(t=><button className="btn" key={t.id} disabled={busy} onClick={()=>run(async signal=>{
      const res=await request('/'+encodeURIComponent(t.id)+'?tfmt=srt',signal);
      const text=await res.text();signal.throwIfAborted();onImport(text);
    })}>Import {t.snippet.language} {t.snippet.name||t.snippet.trackKind}</button>)}
    {(busy||message)&&<p role="status">{busy?'Loading…':message}</p>}
  </div>;
}

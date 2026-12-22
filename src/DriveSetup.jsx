import React,{useState} from 'react';
import {driveSettings} from './cloud-media.js';
import {validateDriveSettings} from './drive-settings.js';
import './drive-setup.css';

export default function DriveSetup({initial,onSaved,onCancel}){
  const [clientId,setClient]=useState(initial.clientId||'');
  const [appId,setProject]=useState(initial.appId||'');
  const [apiKey,setKey]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const submit=async e=>{
    e.preventDefault();
    const values={clientId:clientId.trim(),appId:appId.trim(),apiKey:apiKey.trim()||initial.apiKey};
    const issue=validateDriveSettings(values);
    if(issue){setError(issue);return;}
    setBusy(true);setError('');
    try{await driveSettings(values);setKey('');onSaved();}
    catch(e){setError(e.message);setBusy(false);}
  };
  return <form className="drive-setup" onSubmit={submit} autoComplete="off">
    <header><strong>Set up Google Drive</strong><span>This computer</span></header>
    <p>Use credentials from the same Google Cloud project. Enable the Drive and Picker APIs and add this JavaScript origin.</p>
    <code>{location.origin}</code>
    <label>Web OAuth client ID
      <input required spellCheck={false} autoComplete="off" placeholder="…apps.googleusercontent.com" value={clientId} onChange={e=>setClient(e.target.value)}/>
    </label>
    <label>Google Cloud project number
      <input required inputMode="numeric" spellCheck={false} placeholder="Numeric project number" value={appId} onChange={e=>setProject(e.target.value)}/>
    </label>
    <label>Restricted Picker API key
      <input type="password" required={!initial.apiKey} autoComplete="new-password" placeholder={initial.apiKey?'Leave blank to keep the current key':'Paste the restricted browser key'} value={apiKey} onChange={e=>setKey(e.target.value)}/>
    </label>
    <p>Never enter a Google client secret. Settings last until you close the launcher. Each person signs in separately.</p>
    {error&&<div role="alert">{error}</div>}
    <div className="drive-actions">
      <a href="https://console.cloud.google.com/apis/credentials" rel="noreferrer" target="_blank">Google Cloud credentials ↗</a>
      {onCancel&&<button className="btn sm" type="button" disabled={busy} onClick={onCancel}>Cancel</button>}
      <button type="submit" className="btn pri" disabled={busy}>{busy?'Saving…':'Save settings'}</button>
    </div>
  </form>;
}

import React,{useState} from 'react';
import {Globe2,LockKeyhole} from 'lucide-react';
import {driveReady,reviewDriveSharing} from './cloud-media.js';

export default function DriveSharing({media,onChange,openDrive,busy,setBusy}){
  const items=Object.entries(media).filter(([,m])=>m.drive?.id&&!m.sharedFile);
  const [choice,setChoice]=useState(null),[notice,setNotice]=useState(''),[accepted,setAccepted]=useState(false);
  if(!items.length)return null;
  const run=async fn=>{
    if(busy)return;
    setBusy(true);setNotice('');setAccepted(false);setChoice(null);
    try{await fn();}catch(e){setNotice(e.message);}
    finally{setBusy(false);}
  };
  return <section className="drive-share" aria-label="Drive guest playback">
    <h3>Google Drive guest playback</h3>
    <p>Keep individual sign-in or share selected files for direct playback without a Google account.</p>
    {!driveReady()&&<button onClick={openDrive} disabled={busy}>Connect Drive to review access</button>}
    {items.map(([key,asset])=>{
      const drive=asset.drive;
      const review=choice?.key===key&&choice.review.ref.id===drive.id?choice.review:null;
      return <div className="drive-share-row" key={key}>
        <div className="collab-sync">
          <span>{drive.guest?<Globe2 size={14}/>:<LockKeyhole size={14}/>} {asset.name}
            <small>{asset.iconik?'Drive backup · ':''}{drive.guest?'Guest playback enabled':'Individual sign-in'}</small>
          </span>
          {driveReady()&&!review&&<button disabled={busy} onClick={()=>run(async()=>{
            const details=await reviewDriveSharing(drive.id);
            setChoice({key,review:details});
          })}>{drive.guest?'Check link':'Review sharing'}</button>}
        </div>
        {review&&<div className="drive-warning">
          <strong>{review.name} · {(Number(review.size)/1e6).toFixed(1)} MB</strong>
          <p>{review.already?'This file is already public. Its current Drive permissions will stay in place.':
            'This will change the original Drive file to “Anyone with the link · Viewer”.'} Anyone with the Drive link can view and download it outside this project. The link can be forwarded. Removing a collaborator or closing this project won’t revoke access.</p>
          <p>To revoke the public link, change General access to Restricted in Google Drive. Previously downloaded copies can remain.</p>
          <label><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/> I understand who can access this file.</label>
          <div className="collab-actions"><button onClick={()=>{setChoice(null);setAccepted(false);}}>Cancel</button>
          <button className="collab-primary" disabled={!accepted||busy} onClick={()=>run(async()=>{
            const {ref,verified}=await review.enable();
            onChange(key,ref);
            setNotice(verified?'Guest playback verified on this device. The Drive file is accessible outside the project.':
              'Public link saved. Direct playback failed verification. Guests can try Drive preview. The file is also accessible outside this project.');
          })}>{review.already?'Use existing link':'Share as viewer'}</button></div>
        </div>}
        {drive.guest&&<button disabled={busy} onClick={()=>run(async()=>{
          onChange(key,{id:drive.id});
          setNotice('Guest playback removed from this project. The file is still shared in Google Drive. Set General access to Restricted there to revoke access.');
        })}>Stop using link in project</button>}
        {(drive.guest||review||notice)&&<a href={'https://drive.google.com/open?id='+encodeURIComponent(drive.id)+(drive.resourceKey?'&resourcekey='+encodeURIComponent(drive.resourceKey):'')}
          target="_blank" rel="noreferrer">Open in Drive ↗</a>}
      </div>;
    })}
    {(notice||busy)&&<p role="status">{busy?'Checking Drive access…':notice}</p>}
  </section>;
}

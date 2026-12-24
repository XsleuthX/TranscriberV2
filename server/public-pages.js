// Script-free public information. No session, app bundle or provider SDK.
const supportEmail='transcriber.x.support@gmail.com';
const contact=`<a href="mailto:${supportEmail}">${supportEmail}</a>`;
export const publicLinks='<a href="/about">About</a><a href="/privacy">Privacy policy</a><a href="/terms">Terms of service</a>';

const waveform=Array.from({length:96},(_,i)=>{
  const h=4+Math.round(66*Math.abs(Math.sin(i*.19)*Math.cos(i*.77)*Math.sin(i*.043+.3)));
  return '<rect x="'+i*4+'" y="'+(38-h/2)+'" width="2.4" height="'+h+'" rx="1.2" fill="'+(i<54?'#99b9ff':'#526485')+'"/>';
}).join('');
const pages={
  '/about':['About',`
    <section class="intro">
      <div><small>Transcriber &nbsp; / &nbsp; Video editing</small>
      <h1>From footage<br>to story.</h1>
      <p>Turn an interview into a timed transcript, edit subtitles and arrange your best clips on a timeline. Invite collaborators to review the cut together.</p>
      <a class="cta" href="/">Open workspace &nbsp; →</a></div>
      <figure aria-label="Example of a timed interview transcript">
        <figcaption>Interview 01 <span>00:12:08</span></figcaption>
        <svg viewBox="0 0 384 76" aria-hidden="true">${waveform}<path d="M215 0v76" stroke="#ffd597" stroke-width="2"/></svg>
        <p>We reached the harbor before dawn. <mark>Then the lights came on,</mark> one boat at a time.</p>
      </figure>
    </section>
    <section class="columns">
      <div><h2>Bring your own media</h2><p>Start with local files, browse Iconik collections or connect Google Drive. After workspace sign-in, open Media Pool and choose Google Drive to select a file. Google access is optional.</p></div>
      <div><h2>Choose how to transcribe</h2><p>Prepare Drive audio in your browser or stream an Iconik proxy to the app server for extraction. Save a WAV in a folder you choose. Run a local speech model or send audio to a cloud speech provider. Check the <a href="/privacy">privacy policy</a> before sharing footage.</p></div>
      <div><h2>Review with your team</h2><p>Share a project link for editing, comments or viewing. Each teammate connects their own account for linked cloud media. Export subtitles and save a project backup when you finish.</p></div>
    </section>`],
  '/privacy':['Privacy policy',`
    <article><small>Transcriber &nbsp; / &nbsp; Privacy</small><h1>Privacy policy</h1>
    <p>Transcriber is a password-protected editing workspace. You decide which media to connect, which processing tools to run and whether to share a project. For questions or deletion requests contact ${contact}.</p>
    <h2>Google Drive and Iconik</h2>
    <p>When you connect Google Drive, Google Picker lets you select files. Transcriber uses the <code>drive.file</code> permission to read selected files and previously authorized files you reconnect. The library lists authorized files and folders. It reads file IDs, names, formats, sizes, versions, thumbnails, download permissions and media bytes for playback, audio preparation and editing. It does not browse your whole Drive or edit file contents. Only after you confirm a specific file can Transcriber grant anyone with its link permission to view and download it. The file ID and optional Drive resource key then travel with the shared project to enable playback without signing in to Google. Anyone with the Drive link can access it outside this workspace. Revoke access in Google Drive by setting General access to Restricted. Removing a project link does not revoke the Drive link.</p>
    <p>The Drive access token stays in the browser tab. Disconnect Drive to end that connection. You can also <a href="https://myaccount.google.com/connections">remove access in your Google Account</a>. Iconik connections use a server session to fetch collection information, previews and authorized proxy links.</p>
    <p>Smart cache saves portions of Drive files, including public guest videos, in this browser by default. Up to 2 GiB can remain on the device after you sign out. Transcriber does not encrypt these copies. It checks Drive access and file version on reopening, skips blocks older than seven days and removes expired blocks as new data is saved. Choose Stream in Drive playback details for memory-only playback.</p>
    <p>Choosing Smooth preview creates a full video and audio copy at lower resolution on this device. This separate browser cache can hold up to 2 GiB. These unencrypted previews can remain after sign-out. Transcriber checks provider access and file versions before reopening saved cloud previews. It skips previews older than seven days and removes expired copies as it prepares new ones. Use Media Pool → Clear playback cache before leaving a shared computer.</p>
    <h2>YouTube captions</h2>
    <p>Importing captions directly requires separate Google authorization for YouTube management (<code>youtube.force-ssl</code>). The browser uses this access to list and download captions for videos you can edit. It keeps the token in memory while this import is open. Imported text and timings become project data and are visible to collaborators. Remove the reference to remove its captions from the current project. You can also supply your own caption file. See <a href="https://www.youtube.com/t/terms">YouTube Terms</a> and <a href="https://policies.google.com/privacy">Google Privacy Policy</a>.</p>
    <h2>Processing and transfers</h2>
    <p>Drive and Iconik playback normally comes directly from provider storage. Browser audio preparation reads media on your device. Local files may be uploaded to the app server for conversion when large or incompatible. When you request Iconik audio, the app server normally reads the authorized audio or video proxy and temporarily stores the extracted sound until delivery. This applies even with local speech recognition. Choose Options → Use local copy before transcription to supply a matching file on your device. Selecting a local audio folder saves unencrypted WAV files there.</p>
    <p>Local speech recognition runs in your browser. Cloud transcription and alignment send audio and relevant prompts through the app server to your chosen speech service, such as OpenAI or Groq. Translation, visual search and AI features can send selected text, images, instructions or other project context to the provider used by that feature. Only use these features with content you have permission to send. The providers apply their own retention policies.</p>
    <p>Transcriber uses Google data to provide the editing features you request. We do not sell it, use it for advertising or use it to train general-purpose AI models. Our use and transfer of information from Google APIs follows the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including its Limited Use requirements.</p>
    <h2>Shared projects and storage</h2>
    <p>Local edits and preferences remain in browser storage. Sharing a project sends its contents, including transcripts, comments, names and media references, to the hosted workspace on Render. People with a project link and workspace access can see the information permitted by their role. Linked cloud files still require provider access. Uploaded shared media can be played by project participants.</p>
    <p>The app uses a session cookie for workspace access. Hosting services may process IP addresses and request logs to operate the service. Shared projects and uploads, including replaced files, can remain on the server until an administrator removes them or temporary storage resets. Keep your own backups.</p>
    <h2>Access and deletion</h2>
    <p>Clear this site’s browser data to remove local project data. Remove saved WAVs and exports separately on your device. Disconnecting a provider does not delete existing transcripts, shared projects or local copies. To request access, correction or deletion of hosted data, email ${contact} with the project name and approximate date. Omit passwords and private access links. We may need to verify your authority over a project.</p></article>`],
  '/terms':['Terms of service',`
    <article><small>Transcriber &nbsp; / &nbsp; Workspace</small><h1>Terms of service</h1>
    <p>Transcriber provides tools for transcribing, subtitling, editing and reviewing media. Use the workspace only with permission from its administrator. For access or support contact ${contact}.</p>
    <h2>Your media</h2><p>You retain your rights to your work. Only import, process and share material you have permission to use. Obtain the permissions you need from people in recordings before using cloud processing or sharing their information. Allow Transcriber and the services you choose to process the material needed for your requests.</p>
    <h2>Workspace access</h2><p>Protect the workspace password, API keys and project links. Share access only with intended collaborators. Respect file permissions and service limits. Do not bypass access controls or interfere with another person’s work.</p>
    <h2>Providers and costs</h2><p>Google Drive, Iconik and speech or AI services are optional. Their terms, access rules and usage charges may apply. Check the selected provider and billing account before starting work, particularly for batch jobs.</p>
    <h2>Review and backups</h2><p>Review transcripts, translations, timing and AI suggestions before publishing. Export a backup of important work. Browser storage can be cleared, access can expire and server restarts can remove temporary projects or media.</p>
    <p>See the <a href="/privacy">privacy policy</a> for details on storage, sharing and deletion requests.</p></article>`]
};
const css=`
*{box-sizing:border-box}body{margin:0;background:#f7f8f5;color:#182130;font:16px/1.65 system-ui,sans-serif}
header,main,footer{max-width:1180px;margin:auto;padding-inline:5vw}
header,footer,nav,.brand,figcaption{display:flex;align-items:center;flex-wrap:wrap;gap:12px 24px}
header,footer,figcaption{justify-content:space-between}header,footer{padding-block:23px;font-size:14px}
.brand{font-size:20px;font-weight:650;gap:10px;color:#182130;text-decoration:none}
.brand b{background:#17212e;border-radius:9px;color:white;width:36px;line-height:36px;text-align:center}
a{color:#234fc3;text-underline-offset:4px}a:hover{text-decoration-thickness:2px}
header nav a{color:inherit;text-decoration:none}header nav a:hover{text-decoration:underline}
.intro,.columns{display:grid;gap:5%;align-items:center;border-block-start:1px solid #d7ddd9}
.intro{grid-template-columns:1fr 1fr;padding-block:clamp(38px,7vw,90px)}
small,figcaption{font:600 12px/1.55 ui-monospace,monospace;text-transform:uppercase;letter-spacing:.09em}
small{color:#3457ae}h1,h2{line-height:1.08;letter-spacing:-.045em}
h1{font-size:clamp(42px,5.8vw,78px);margin:20px 0}h2{font-size:23px;margin:1.8em 0 .5em;letter-spacing:-.03em}
p{margin:0 0 1.2em;color:#465265}.intro p{font-size:18px}
.cta{display:inline-block;padding:12px 21px;color:white;background:#2856cf;border-radius:10px;text-decoration:none;font-weight:600}
.cta:hover{background:#163eaa}figure{margin:0;background:#17253d;border-radius:20px;padding:clamp(20px,3vw,42px);box-shadow:0 18px 40px #18274818}
figcaption{color:#b4c7e6}svg{display:block;width:100%;margin:32px 0}.intro figure p{font:clamp(23px,2vw,31px)/1.43 Georgia,serif;color:white;margin:0}
mark{color:white;background:#375590}.columns{grid-template-columns:repeat(3,1fr);align-items:start;padding-bottom:30px}
footer{border-top:1px solid #d7ddd9}article{max-width:700px;margin:55px auto 80px;overflow-wrap:anywhere}article h1{font-size:clamp(38px,5vw,60px)}
@media(max-width:760px){.intro,.columns{grid-template-columns:1fr;gap:0}figure{margin-top:32px}nav{gap:12px}article{margin:30px auto}header{padding-bottom:18px}.columns h2{margin-top:24px}}
`;
export function publicPage(path){
  if(!Object.hasOwn(pages,path))return null;
  const [title,body]=pages[path];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} · Transcriber</title><style>${css}</style></head><body>
  <header><a class="brand" href="/about"><b aria-hidden="true">T</b>Transcriber</a><nav>${publicLinks}<a href="/">Sign in →</a></nav></header>
  <main>${body}</main><footer><nav>${publicLinks}</nav><span>Support &nbsp; ${contact}</span></footer></body></html>`;
}

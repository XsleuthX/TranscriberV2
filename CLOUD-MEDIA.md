# Direct media playback in Transcriber v10.4.9

Use **Media Pool → Iconik** for the primary source. **Google Drive** can hold
a second copy or supply a separate video. The collaboration project stores
the provider IDs. Sharing a project alone leaves provider permissions unchanged.
You can explicitly enable a Drive viewer link for individual files.

## Opening a project invitation

Sign in to the workspace if prompted. Drive files with verified guest access
play directly from Google without a Google login. For private Drive files and
Iconik proxies, each participant needs access through their own account.
Use **Connect Iconik** or **Connect Google Drive** above the workspace to
see offline files. After signing in, Transcriber tries the linked sources again.
For Drive, allow downloads and select the same file in the picker if prompted.
**Retry linked media** checks again after the owner grants access. Choose **Done**
to return to the project. Each browser keeps its own playback connection.

In **Clips → Visuals**, storage that permits playback but blocks pixel reads
can supply display-only previews. Those frames cannot be sent to visual search
or AI logging. Use a readable local copy or Drive backup for those operations.

## Company Iconik accounts

For a trusted local test, launch **Start Live Test.cmd** and open
[connection setup](http://127.0.0.1:3420/live-setup). Use **Server-side app**
with **Read your assets** (`assets:read`) and **Read your collections**
(`collections:read`). Register exactly
`http://127.0.0.1:3420/api/iconik/oauth/callback`. Copy the Application ID
and one-time client secret into the local setup form. Settings remain in
this server process until it stops. Each provider can be configured once
per run. Restart to change the settings. This form is disabled in production.

Open **Media Pool → Iconik → Sign in with Iconik**. Authorize the application
in the Iconik window. The library opens to **Collections**, 20 items per page.
Open a folder and use the path above the grid to go back up. Switch between
the thumbnail grid and list with the buttons beside search. **Recent assets**
shows new items across the library. Search also spans the entire library.
Thumbnails use temporary keyframe URLs from Iconik. Missing images fall back
to icons. No thumbnail link is stored in the project.

After adding the collection scope to an existing application, disconnect
and sign in again. **Sign in for assets only** is available if the host
or user lacks collection access. See [Iconik OAuth scopes](https://app.iconik.io/docs/authentication.html).
Choose **Add** to select a proxy or **Reconnect** for an existing asset.
Search runs on Iconik when you submit it. If your account cannot search,
use **Clear** to resume browsing or paste the asset link below the list.
Only selected assets enter the project. An asset may be listed before
its playable proxy is available. The scope, signed-in user's
roles and asset permissions must all allow access. Membership in the same
Iconik domain is required. Shared project links do not grant Iconik rights.
Disconnecting clears the app session. Previously buffered media and issued
storage URLs may still be usable. Close the tab to release its cache.

For a hosted pilot create a separate registration using the exact HTTPS
`APP_ORIGIN` followed by `/api/iconik/oauth/callback`. On the trusted server
set `ICONIK_OAUTH_CLIENT_ID` and `ICONIK_OAUTH_CLIENT_SECRET`. Do not bundle
the client secret in an installer or give it to teammates. With OAuth
configured, the app disables shared-token fallback and manual API tokens.
The workspace password is still separate. Different users should use
independent browser profiles. Iconik sessions last up to 12 hours or until
server restart. See [Iconik authentication](https://app.iconik.io/docs/authentication.html).

## Legacy token setup without OAuth

1. Open **Add media → Iconik** and paste the signed-in asset URL or UUID.
   Use an Iconik read token or leave the field blank for a configured server.
   Older integrations also need the application ID.
2. Choose **Import / reconnect asset**. The app selects an available video
   proxy and follows a temporary redirect to the storage provider. Video
   bytes travel from storage to the browser. Storage providers can charge
   for downloads. Render still serves the app, metadata, redirects and edits.
3. On reopening the project, Transcriber tries to recover the same asset
   and proxy. If it cannot, use **Project pool → Reconnect** and sign in
   again. Browser sessions expire, and a server restart clears them.

For trusted shared workspaces, a host can configure `ICONIK_AUTH_TOKEN` and
optionally `ICONIK_APP_ID`. Everyone signed into that workspace can use
that integration. Prefer separate read-only credentials where access differs.
Keep credentials out of source control. A signed media URL is visible to
its recipient in browser network tools. Treat it as confidential until expiry.

## Google Drive

Drive library thumbnails load as lazy images without an OAuth header.
If Google cannot display an image this way, the library shows a media
icon. Neither thumbnail URLs nor account tokens enter shared projects.

Sign in to the hosted workspace with the Transcriber password. Google sign-in
starts only when you choose **Media Pool → Google Drive → Sign in to Google Drive**.
The app requests `drive.file` for files you select through Google Picker.
**Switch Google account** rechecks access with a different account.
**Disconnect Drive** ends the connection in this tab and retains project links.
Neither action signs you out of Transcriber or changes file sharing permissions.
The hosted Transcriber web client uses an External production audience.
The workspace password is still required. Google sign-in takes place in the
Drive tab and only requests drive.file. Users may see the deployment domain
during consent until brand verification is complete. Workspace administrators
can still limit third-party apps. YouTube caption access has separate consent.
Self-hosted installations in Google testing mode require listed testers.


On a trusted Windows PC, use **Start Live Test.cmd** or **Start Transcriber.cmd**.
Keep that launcher open. In **Media Pool → Google Drive**, enter the web client ID,
numeric project number and restricted Google Picker API key from the same Google
Cloud project, then choose **Save settings**. The form shows the exact JavaScript
origin to register. Use **Edit Drive settings** before sign-in to correct a value.
The settings apply to this local server until it stops. They are never written
to the project or browser storage by Transcriber. Each user signs in separately.
If the tab cannot reach the local server, restart the launcher and choose
**Retry connection**. Reload an older browser tab to load this build.

The shared hosted app accepts settings from the server environment only. The
configuration form is disabled for hosted or password-protected workspaces.
The Picker key is used in browsers. Allow your trusted app origins and
`https://docs.google.com/*` for the Google-hosted picker. Keep the OAuth
client secret out of the app. See [Google Picker setup](https://developers.google.com/workspace/drive/picker/guides/web-picker-sample).

Use a browser-compatible MP4 with H.264 and AAC for the widest compatibility.
Use **Google Drive → Sign in to Google Drive → Choose from Google Drive**.
**Recent assets** and **Folders** show items already authorized for this app
on your account. Selecting a folder does not authorize its entire contents.
Use Google Picker to select additional files. **In project** lets you reconnect
existing sources. Thumbnails depend on Google making a preview available.

### Guest playback

1. As the project owner, connect your Drive account and open **Share Project**.
2. Under **Google Drive guest playback**, choose **Review sharing** for one file.
   Check the original name and size. Leave this off for confidential material.
3. Read the warning and check the box. **Share as viewer** changes the original
   file to **Anyone with the link · Viewer**. Only the Drive owner can create
   this permission here. **Use existing link** leaves existing permissions intact.
4. Wait for verification and project sync. Transcriber checks anonymous
   metadata and a byte range directly from Google. The shared project stores
   the file ID, guest flag and optional Google resource key. No OAuth token
   travels with the project. Each viewer fetches media directly from Drive.

The project ID and invitation key stay in the URL fragment. Changing the
invitation does not change the app origin. Register only trusted websites,
never the project URL. The workspace password still applies to viewers.

Project roles and Drive access are independent. A signed-in editor uses their own file grant first. For guests, anonymous
metadata can succeed even when Google rejects a media range. The app retries
readable transient server errors up to twice. Two consecutive unreadable
public media responses pause new network reads for that source for 30
seconds, unless you explicitly retry. The player retains the position
and does not start a second automatic reload cycle.

For a confirmed public video in a saved or shared project, the source panel switches
to **Drive preview** if direct reads fail after recovery or Google declines
the video request. This only affects the current viewer. To switch manually,
choose **Drive ⓘ → Use Drive preview**. Google serves the embedded player
directly and controls availability. A failed public metadata check does
not automatically load an embed.

The preview requests the selected position rounded down to the whole second.
Click a transcript word or subtitle to reload the preview at that point, then
press Play in Drive. Rapid clicks settle on the last selection. Google may
ignore a start position. The **Target** label shows the app selection.
The embedded player does not report its clock to Transcriber, so playing or
scrubbing inside it cannot advance transcript highlighting or drive a
Timeline sequence. **Retry direct playback** restores the selected position
when available. **Connect Google Drive** lets you use your own file grant.

Anyone who gets the Drive link can view and download the file outside this
project. **Stop using link in project** only removes the project reference
to public playback. Set **General access → Restricted** in Google Drive to
revoke link access. Downloaded or buffered data may remain. A permission can
succeed even if verification fails, so check Drive if the result is uncertain.

For private files or blocked guest access, grant each participant access in
Drive and have them choose the same file. Downloads must be allowed.

### Adding media

- Choose **Separate media asset** for a new source.
- Choose **Backup for …** to link a second copy to an Iconik asset. Match
  the edit, duration and first frame before linking. The app does not compare
  the video content. An incorrect copy can offset every subtitle and cut.
- Iconik stays primary when a backup is first linked. To use the backup on
  one computer, select **Drive** on that asset and choose its existing file.
  The other participants keep their own playback sessions.
- If Iconik fails, the app can switch to the linked Drive file when this
  browser already has permission. Otherwise open the Drive tab and sign in.
  Previously authorized files reconnect after sign-in. Choose the file again
  if Google needs a fresh grant. Reloading the app clears the in-memory token.

### Host configuration

In one Google Cloud project enable the Drive API and Google Picker API.
Configure Google OAuth consent, including test users if needed. Create a Web
application OAuth client and add the exact JavaScript origins you use,
including the scheme and port. For example, the Windows launcher uses
`http://127.0.0.1:3420`. Add the HTTPS staging origin separately. Create
a browser API key restricted to Google Picker API. Include the app and
`https://docs.google.com/*` in its website restrictions.
For guest playback, also authorize Google Drive API on this key or provide a
separate website-restricted Drive API key below. Allow the app origin, e.g.
`https://transcriberv2.onrender.com/*`. Guest requests send only the site
origin as their referrer. If Picker reports an invalid developer key,
check both allowed websites, the selected APIs and the Google Cloud project.
A blocked Drive key prevents guest access. Signed-in playback continues to use OAuth.

Populate these settings in the host environment or a private `app/.env`
file and restart the app. These settings are visible to the browser.
Never supply an OAuth client secret or service account key here.

| Setting | Value |
| --- | --- |
| `GOOGLE_DRIVE_CLIENT_ID` | Web client ID ending in apps.googleusercontent.com |
| `GOOGLE_DRIVE_PROJECT_NUMBER` | Numeric project number, distinct from the project name |
| `GOOGLE_DRIVE_PICKER_KEY` | Restricted Google Picker browser key |
| `GOOGLE_DRIVE_PUBLIC_KEY` | Optional restricted Drive API browser key for guest access. Defaults to the Picker key |

The app uses the [Google token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model)
and the file-specific `drive.file` scope with [Google Picker](https://developers.google.com/workspace/drive/picker/guides/overview).
It requests metadata and [byte ranges](https://developers.google.com/workspace/drive/api/guides/manage-downloads)
directly from Drive. A sign-in gesture may be needed after the token expires.
[Drive quotas](https://developers.google.com/workspace/drive/api/guides/quotas)
can affect busy projects. No public sharing link is required.

## Cache and processing

Use a current desktop Chrome or Edge browser on HTTPS or localhost. Allow the
app's service worker, Google sign-in pop-ups and the storage origin. The worker
serves virtual media URLs only. The tab uses a 32 MiB rolling cache across sources.
Iconik uses 512 KiB blocks. Drive reads 1 MiB blocks for files up to 32 MiB
and 3 MiB blocks for larger files. **Smart cache** is the default. It
targets 12 seconds ahead, including the player's reported buffer, and
limits speculative reads to 6 MiB per window. Transcriber delivers blocks
to the player before background saves. It pauses speculative work when
the player waits or drops frames. The browser may still request its own
buffer. Normal playback can skip saving blocks under pressure. Choose
**Cache entire video** to request a complete copy explicitly.

For public Drive video, dragging the transport previews the time locally.
Release to seek once. Rapid cue clicks have a short settling interval
before uncached reads. A public source uses one media request at a time
and pauses speculative reads for three seconds after a seek.

When Drive cannot deliver a range, Transcriber can retry in 1 MiB and
512 KiB pieces. Access denials and quota responses stop the attempt.
An unreadable cross-origin response can hide the server's status. The
app reports a possible network or CORS problem in this case. After one
automatic reconnect, a repeated interruption keeps the playhead.
Signed-in viewers can choose **Retry at**. Public video guests can jump to
the selected time in the inline preview as described under Guest playback.

Smart cache uses up to 2 GiB of local IndexedDB storage across Drive files.
Guest and signed-in entries are separate. Reopening requires online
permission and version checks. Further block requests recheck after five
minutes. Entries expire after seven days and are purged on later writes.
These unencrypted bytes can survive sign-out. On shared computers use
**Stream** for memory-only playback and **Media Pool → Clear playback cache**
to clear stored blocks and release any pinned video. Incognito, limited
space or missing file versions may restrict caching to memory.
The browser can also buffer media separately. This is not an offline library.

If Iconik storage does not permit browser range reads across origins or does
not supply a size, native playback follows the redirect without the app cache.
Canvas operations may require CORS. Drive requires browser range access.
No provider failure silently switches to a paid hosted relay.

**Shared proxy** opens the existing project sharing panel. Explicitly uploading
a proxy or original makes the hosted file the shared playback source and
uses server storage and bandwidth. Use local relinking for an offline copy.

### Audio extraction and hosted uploads

For transcription and alignment, Transcriber reuses cached 16 kHz mono
samples when available. Ordinary playback does not require server extraction.

- **Local** files up to 64 MiB are normally decoded in the browser at import.
  Larger files wait until audio is needed. Large and QuickTime files use
  browser demuxing first. Incompatible local formats can fall back to an
  upload to server FFmpeg.
- **Iconik** uses the app server for uncached audio, including local recognition.
  The server streams a matching M4A, MP3 or WAV proxy if available, otherwise
  the selected video proxy. FFmpeg writes only the extracted sound to temporary
  storage and sends 48 kbps mono MP3 to the browser (about 22 MB/hour).
  Server reads can consume the whole proxy. Check your Iconik transfer plan.
  Playback remains direct. **Options → Use local copy** bypasses the server
  read. **Try in browser** requires readable storage and a supported decoder.
- **Google Drive** uses authorized byte ranges in the browser, including when
  playing an active backup. Interleaved files can still require most of the
  video to be downloaded from the provider. No 64 MiB cloud file cap applies.
  QuickTime MOV files with supported sound can be transcribed even when
  the browser cannot display the picture. Try Prepare audio for an audio preview.

In **Transcribe → Options**, select **Choose audio folder** in desktop
Chrome or Edge, then **Prepare audio**. When **Audio ready** appears, open
**Options** for the filename and folder controls. The folder is optional. Without one,
samples stay in this tab. When a folder is selected the browser streams
unencrypted mono PCM WAVs (about 115 MB per hour) there during preparation.
Choose a private folder. The app does not put the folder handle in the project.
Reopen the project, connect the same source and select the same folder to
reuse its WAV. Filenames use the source and revision information available
from the provider. If the recording changes in place, use a new folder.
**Forget folder** releases the selection. Delete saved files separately.

The browser path supports recordings up to two hours and requires a decodable
audio track. The speech engine still needs the decoded mono signal in memory.
If storage blocks browser reads, choose **Use local copy** and select a file
with identical start and duration. This also works with a saved WAV while
the source is offline. An offline selection is for this session only.
During Iconik preparation, the progress bar shows the current stage. The server
counts proxy bytes read by the extraction pipeline. An estimate appears after
three seconds and 1% of the source, based on the average rate since reading
started. If the file size is unknown, the panel shows MB read. Waiting jobs
show the number ahead. Transfer and decoding follow extraction. The estimate
excludes those stages and any speech service time. The browser checks progress
about every two seconds using a session-bound identifier that expires with
the request. There is no extra read of the proxy.

Server extraction accepts streamable proxies up to 4 GiB and two hours.
A single worker processes proxy jobs serially with a 15-minute deadline including
queue time. For non-streamable containers choose a local copy. Drive has no
server extraction fallback.

Shared editors reserve a source during transcription. Reservations expire after
90 seconds without renewal. The shared project carries the resulting transcript.
This protection is per server process and project source, and resets on restart.
Large WAV chunks sent for cloud speech are compressed to mono MP3 on the
app server. The browser still sends WAV chunks to that server.

Cloud transcription sends audio chunks through the app to the selected provider.
**Share project → Share Media** lets owners and editors upload media or create
a shared proxy. These optional uploads use server storage and playback bandwidth.

### Smooth preview

Select **Smooth preview** while direct access works. Each viewer's browser
reads the full source, reusing available media blocks, and creates a 640 × 360
H.264 MP4 with AAC audio when the source has audio. Other aspect ratios fit
inside that frame. Keep the source open until conversion finishes. Switching
sources, opening the Timeline program monitor or closing the tab cancels a build.
The button shows progress, estimated remaining time and a cancel action.

**Cached · 360p** indicates a reusable preview. **Use original** switches back
at the selected time. **Use cached preview** switches without converting again.
Playback uses the same clock for transcript words, subtitles, clips and Story.
The Timeline monitor also uses enabled proxies. Transcription, exports and project
links keep the original references. Drive and Iconik media comes directly
from the provider. A project upload already hosted by Render still reads
from Render. The proxy itself is never uploaded or shared.

The browser needs a readable source, supported codecs and storage. A Drive
iframe or a storage provider that blocks browser reads cannot supply a proxy.
Drive requires Smart cache for generation. Before reusing a cloud preview,
the app verifies provider metadata and checks file identity, revision and size.
Guest and signed-in Drive previews have separate keys. Signed-in viewers may
need to reconnect. Relink a local original before reuse. The local key uses
file metadata and samples from the beginning, middle and end. Sources without
a stable revision use a session copy.

**Temporary · 360p** means the preview lasts only in the current tab.
If the browser cannot open its private file storage or reports insufficient
quota, Smooth preview automatically uses temporary storage when the estimated
output fits the remaining 512 MiB per-tab budget. During eligible conversions,
the browser also keeps temporary chunks until the saved copy is complete.
If the quota runs out during a write or the final save, the app can finish
from those chunks without downloading the video again.

Keep the tab open and avoid reloading. Temporary copies are released when
you clear playback cache or remove the source. Previews larger than the
remaining temporary budget require writable browser storage. The app
enforces the actual byte limit while writing.

The preview cache has a separate 2 GiB budget and a seven-day reuse window.
Old previews are pruned when new ones are built. Browser quotas can be lower.
Unencrypted copies can remain on this device after sign-out. **Media Pool →
Clear playback cache** removes both previews and cached Drive media blocks.

### Diagnosing a Drive clip

Play the source for a few seconds, then open **Drive ⓘ** over the picture.
The panel gives the file's average data rate, seconds buffered ahead of the
playhead, stall count, waiting time, seek duration, retries and dropped
frames. It distinguishes public from signed-in connections. Seeking is
tracked separately from playback stalls. **Media requests** counts outgoing
media GET attempts for this source in the current tab over the last 10 and
60 seconds. This includes retries and requests later cancelled. Cache hits,
metadata and browser preflight requests do not count. Reconnecting starts
new counters. These numbers are local diagnostics, not Google's quota usage. A zero buffer at the end
of playback is expected. Repeated buffering near zero during playback suggests slow
delivery. If the buffer stays full while frames drop, try a smaller picture
size and check decoding performance.

Choose **Cache entire video** in the Drive panel to fill the cache for
one file at a time. This switches to Smart cache. Wait for **Fully buffered**
or choose **Cancel** to stop. Files up to 192 MiB can be held in memory.
Larger files up to 2 GiB require available browser disk storage. **Release**
unpins the clip. Cached blocks remain eligible for reuse and eviction.
The browser's own media buffer uses additional memory.

**No audio decoded** means a supported browser reported zero decoded audio
bytes after playback. Check for a missing or unsupported track. **Decoded**
confirms decoding only. Check the source, tab mute, volume and output device
if it still sounds silent. **Unknown** means the browser does not expose this
counter. Try a fast-start MP4 proxy using H.264 and AAC stereo.

Set `DRIVE_PAIR=1` in the cloud media suite to test two public users.
See the [v10.4.9 seek checks](PERFORMANCE-v10.4.9.md) and
[v10.4.8 playback checks](PERFORMANCE-v10.4.8.md), the
[v10.4.7 playback results](PERFORMANCE-v10.4.7.md) and the
[earlier audio and playback checks](PERFORMANCE-v10.4.3.md).
See the [v10.3.3 results](PERFORMANCE-v10.3.3.md) for high-bitrate playback
and earlier simultaneous-session tests.
The [v10.3.1 baseline](PERFORMANCE-v10.3.1.md) used muted playback. The
[v10.3.2 results](PERFORMANCE-v10.3.2.md) cover both providers. The
updated `npm run test:cloud-media` checks unmuted playback with synthetic
providers. Set `DRIVE_LONG=1` for a 41:26 synthetic guest video, rapid seeks,
pause and recovery, workspace switching, full caching and revoked access.
Use `CLOUD_COUNTS=0` to skip the simultaneous-user portion.
Set `DRIVE_DELAY_MS=600` and `CLOUD_COUNTS=1` for the delayed
720p Drive test. Real-account throughput depends on the file and network.

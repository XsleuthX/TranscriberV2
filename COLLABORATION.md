# Shared projects

Open the app, then choose **Share project → Create shared project**. This creates
a shared copy and preserves your browser's local project. The header shows live
sync status separately from the browser's own autosave status.

1. Set your display name. Save your private **owner URL** from the address bar
   when the project opens. Anyone with that URL and workspace access can manage
   invitations or restore versions. There is no account-based recovery.
2. Send an **Editor link** for editing and commenting, **Reviewer link** for
   commenting, or **Viewer link** for reading and playback. All roles can export.
   Replacing a role link disconnects users of its previous link. It cannot erase
   copies they saved. The initial editor invitation stays in the owner's tab.
   On another device, create a replacement link if needed.
3. Teammates use the same hosted address and workspace password. Sign-in keeps
   the invitation. The Windows launcher is local to one computer.
4. Use [Iconik or Google Drive](CLOUD-MEDIA.md) to play directly from storage.
   Each editor needs access. Local copies can also be relinked. To host footage, choose
   **Upload proxy** or **Share linked proxy** to make a smaller playback copy,
   or use **Upload media** or **Share linked file** to retain the uploaded file.
   Creating a shared project sends no media automatically.

Project links grant role-based access. Names identify browser profiles and are
unverified. Legacy projects without an owner key retain editor management rights.
New invitations use a URL fragment. Stored records contain key hashes. Playback
uses a project-scoped HttpOnly cookie, so the player URL contains no invitation.
Project exports exclude playback URLs and access keys.

Owners can choose **Show versions** and **Restore** after pending edits sync.
Restoring creates a new revision for everyone. Comments stay current and any
missing anchors are marked. The service retains up to 30 previous revisions
within a 4 MiB history budget, keeping the newest rollback even if larger.
Back up exported projects independently.

## Working together

### Live selections and carets

The collaboration strip stays visible above all five workspaces. Each participant
gets a project colour, retained when their name changes. Their chip shows their
active workspace; click it to locate them. **Live selections** hides/shows remote
indicators on this device. Source playback, navigation and zoom remain independent.

| Workspace | Visible activity |
| --- | --- |
| Transcript | Paragraph/word selections, native text selections and edit carets |
| Subtitle | Cue selection, row ranges and text carets, scoped to the source and A/B track |
| Clips | Selected source clips, checkbox selections, selected time ranges and playheads |
| Story | Selected cards, body/title/notes carets and source-linked cue edits |
| Timeline | Selected clips/groups, sequence ranges and playheads across tracks |

The sharing panel identifies the live transport. WebSockets carry selections,
draft previews and revision notifications. A reconnect uses HTTP presence checks
roughly every 1.5 seconds with faster updates on activity. Hidden tabs clear
their selection. Click a participant to scroll to their selection.

Text ranges use source/track/entity identities and UTF-16 character offsets,
measured against the local rendered text. Indicators account for zoom and scroll.
When someone is typing an uncommitted draft that differs from your text, the
surface shows their coloured **editing draft** badge. Click it for a live text
preview and caret rather than an incorrectly positioned caret in the shared text.
Previews are limited to 2,000 characters; a caret beyond that preview is labelled.

### Comments, mentions and actions

Select text, a caption, a card, a clip or a time range, then choose **Add comment**,
the floating **Comment** button, or **Ctrl/⌘+Alt+M**. Comments open as a floating
panel; pins mark visible content with open threads. Click a pin to open its thread,
or click a thread's location to return to the original source/workspace.

- Type `@` and choose a project participant to mention them. Participants become
  available for mentions after opening the updated shared project.
- Choose an **Action owner** to assign follow-up work. **For me** shows open
  mentions and assigned actions. These are in-app notifications; no email is sent.
- Reply in a thread, change its action owner, or **Resolve** it. **Resolved**
  retains the conversation and allows **Reopen**.
- Use **This view** to filter by workspace, or **All** to inspect the full project.
- Changed/removed targets retain their original quotation and an explicit warning.
  Comments are not silently attached to a different caption, source or Story card.

Owners, editors and reviewers can comment, reply, assign and resolve. Viewers can read threads. Local
projects also support comments; those remain on that device until sharing or
exporting. Comments, replies, assignments and participant identities are included
in Project JSON and browser autosave. Server-backed comment operations append
independently of document revisions and do not change the text editor's Undo stack.
An unsent comment draft stays on this device, including mention/action selections.
Posting requires a connection; a failed request leaves the draft available to retry.

Participant IDs persist in each browser profile. A display name is not a verified
account, and the same name in another browser is a different participant. Use the
same browser for assigned actions; account-based identity across devices remains
a future feature. Comment messages are limited to 4,000 characters, with an 8 MiB
project comment archive limit.

### Document synchronization

Transcript, both subtitle tracks, Story, source clips, Timeline, review
flags/decisions, vet rules, dictionary, priming preference and project title are
shared. Navigation, playhead, selected source, view mode, zoom, player controls
and decoded audio caches stay personal.

Text fields commit when you click outside them. The app schedules a sync
about 120 ms after an edit. A small field change travels as a revision-checked
HTTP patch. Other browsers fetch the changes since their last revision. Older
clients, large replacements and expired history use a full project snapshot.
Periodic checks and reconnection retries cover missed notifications.
The sharing panel shows the acknowledged revision and offers **Sync now**
or **Retry sync**. Network delays can affect when other editors see a change.

Incoming changes wait for a local text edit or drag to finish. Selections on
existing cues, Story cards and Timeline clips survive unrelated updates.
Independent fields and identified cues, cards and clips merge automatically.
Word streams and arrays without stable IDs are treated as whole values.

When both people change the same field, or delete something the other edits,
sync pauses. Open **Review sync issue** to compare **Mine** and **Shared**.
Expand **Original** to see the previous value. Pick one side for each field,
then select **Apply choices**. To accept one side throughout, expand
**Choose one side for all changes**. A backup download is available before
you decide. Independent edits from both people are retained. The server
checks revision numbers on every write and rejects stale saves. Structurally
invalid combined projects are rejected without replacing the stored project.

Incoming revisions reset the local whole-document Undo history, so Undo cannot
roll back teammates' work. Undo/Redo still work between incoming revisions.
Viewers can navigate, play and export; project writes are rejected both by the
editor's history and by the server. Local media can be relinked per browser;
Iconik reconnects from the saved asset and proxy IDs when a server or browser
session is available. For Drive, each browser signs in and grants access to
the same file. A linked Drive backup can use the existing timeline and captions.

When disconnected, edits and their last shared baseline autosave in a separate
IndexedDB slot for that shared project. Sync retries automatically, including
after a reload. Leave the tab open until **All changes shared** before closing.
The browser prompts before leaving with unshared changes. An expired workspace
session requires signing in again. **Return to my local project** reopens the
original browser project. Project JSON import and Clear saved project are
disabled while a shared project is open; return to the local project to use them.

## Hosting and storage

The code is ready to run on the existing Node server. To use it across computers,
deploy one instance at a common HTTPS address using [DEPLOYMENT.md](DEPLOYMENT.md).
A localhost invitation only opens on that same computer.

For hosted projects, set `COLLAB_DATABASE_URL` to a private PostgreSQL connection
string. The database user needs permission to create and update the
`transcriber_projects` table. The app initializes it on first use. This stores
project checkpoints, changes, comments, roles and media metadata. Without this
setting, projects use atomic JSON files. Switching stores does not migrate existing
projects. Back up the old store first. To make a new copy, export project JSON
before switching, import locally, share again and relink or reupload your footage.

Media bytes stay in `COLLAB_DATA_DIR` with either storage option. Mount a persistent
volume at `/app/data` for Docker uploads or file-backed projects and back up both
the volume and any database. Keep one Node process and one replica because the
active rooms, cache and sessions live in the app process.

For a container test with a persistent local volume

```powershell
docker build -t transcriber:collaboration .
docker run --rm -p 3000:3000 --env-file .env -v transcriber-data:/app/data transcriber:collaboration
```

Use the usual `NODE_ENV=production`, `APP_ORIGIN` and `APP_PASSWORD` settings.
The image's data directory is writable by its `node` user. For a bind mount,
ensure the mounted directory also permits that user to write.

Proxy conversion runs one FFmpeg job at a time. It uploads the original once,
creates up to 960 × 540 H.264 video with AAC audio or an audio-only AAC file,
and removes the temporary source. Allow room for both files during conversion.
The time limit is 20 minutes. For long or complex masters, prepare a proxy
offline and share that file with **Upload media**. Check export quality against
the original source. Every hosted stream uses outbound bandwidth.

Uploads accept MP4, WebM, MOV and supported audio MIME types. Each file is streamed
to disk, with a default 2 GiB limit (`COLLAB_MAX_MEDIA_BYTES` overrides it), and
playback supports byte ranges. Configure your reverse proxy's upload size and
timeout for your footage. Browser codec compatibility still applies. Replaced
uploads are retained on disk; project/media deletion and storage administration
are not included. Monitor disk capacity and retain independent backups.

## Verification

```powershell
npm test
npm run build
npm run test:collaboration-browser
npm run test:collaboration-visible-browser
npm run benchmark:collaboration
```

The collaboration browser test starts an isolated temporary password-protected
server and isolated owner, editor, reviewer and viewer contexts. It checks link
sign-in, live editing, fallback when WebSockets are blocked, conflict resolution,
offline reload recovery, restoring a version and shared video/proxy playback.
See [the performance report](PERFORMANCE-v10.3.md) for benchmark settings.

`npm run test:collaboration-visible-browser` verifies all five workspaces with
independent editor/viewer sessions, including source/track isolation, Chinese and
emoji ranges, zoom/scroll alignment, comment operations and removed targets.

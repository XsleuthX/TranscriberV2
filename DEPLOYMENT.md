# Host Transcriber v10.3.1

Use one web service for collaboration. For the 5–10 editor pilot, target
1 CPU and 2 GB RAM. See [local performance results](PERFORMANCE-v10.3.md).
Enable HTTPS and WebSocket upgrades on the same origin. Keep auto-deploy
off during staging checks. Configure a dedicated PostgreSQL database and
use a [persistent disk](https://render.com/docs/disks) at `/app/data` for
hosted media or file-based projects. A temporary filesystem loses those
files on redeploy. Check storage and outbound bandwidth costs separately.

## How it works

GitHub stores the code and runs verification. The hosting service runs the app:
one HTTPS address serves the editor, authenticated API routes, Iconik streaming,
and FFmpeg audio extraction. GitHub Pages alone cannot run this backend; it
supports static files ([GitHub documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)).

## Repository and build workflow

The application source lives at the repository root. The GitHub Actions workflow
installs locked dependencies, runs unit/browser regressions, builds the frontend,
and builds a Docker image. It verifies the build; it does not publish a website
or push a container. Connect this repository to the chosen hosting service.

## Configure the host

Use the included Dockerfile, or install Node.js 22+, run `npm ci`,
`npm run build`, and `npm start`. Use a single running instance initially.

Set these **runtime environment variables in the hosting service**:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | Port assigned by the host; default 3000 |
| `APP_ORIGIN` | Exact public HTTPS origin, e.g. `https://transcriber.example.com`, without a trailing slash |
| `APP_PASSWORD` | A unique workspace password, at least 16 characters |
| `COLLAB_DATABASE_URL` | Private PostgreSQL URL for hosted projects and comments. Omit for local file storage. |
| `COLLAB_DATA_DIR` | Writable persistent media directory, also holds projects in file mode. Docker default `/app/data/collaboration`. |
| `COLLAB_MAX_MEDIA_BYTES` | Optional maximum shared upload size; default 2147483648 bytes (2 GiB) |
| `OPENAI_API_KEY` | Optional server key; users may instead enter a session key in the app |
| `GOOGLE_DRIVE_CLIENT_ID` | Web OAuth client ID for the exact browser origin |
| `GOOGLE_DRIVE_PROJECT_NUMBER` | Numeric Google Cloud project number for Picker |
| `GOOGLE_DRIVE_PICKER_KEY` | Restricted browser key for the Google Picker API |
| ICONIK_OAUTH_CLIENT_ID | Application ID of the company server-side OAuth app |
| ICONIK_OAUTH_CLIENT_SECRET | Client secret stored in Render only. Register the exact HTTPS app origin followed by /api/iconik/oauth/callback. |
| `ICONIK_AUTH_TOKEN`, `ICONIK_APP_ID` | Optional shared workspace integration credentials; users can instead connect in Media Pool |

Other optional settings are listed in `.env.example`. The server refuses to
start in production without its origin and password. The Docker image contains
no credentials; do not put secrets in build arguments or GitHub source files.

Your host must terminate HTTPS, preserve the public Host header, allow outgoing
HTTPS to Iconik/storage and AI services, and provide writable temporary disk
space. Every media upload request is limited to 8 MB chunks, which reduces proxy
request-size problems. Local extraction supports input up to 5 GB and audio up
to two hours; temporary disk needs room for the input plus decoded samples.
Iconik extraction needs room for proxy downloads too. Start with a service with
several GB of RAM and disk, then measure your typical recordings before sizing it.
Use `/healthz` for the host health check.

## Try the container locally

```powershell
docker build -t transcriber:2.42 .
docker run --rm -p 3000:3000 --env-file .env -v transcriber-data:/app/data transcriber:2.42
```

For that local test, set `APP_ORIGIN=http://localhost:3000` and a workspace
password in your private `.env`. Open `http://localhost:3000` and sign in.
The Dockerfile enables production mode and includes FFmpeg.

## What this hosting release provides

- One password-protected private workspace, with 12-hour HttpOnly sessions,
  bounded login attempts, same-origin API checks, and protected server keys.
- Per-browser Iconik connections held in server memory, completed proxy
  redirects, range playback, signed URL renewal and on-demand audio extraction.
- Direct Google Drive range reads using each participant's authorization. See
  [cloud media setup](CLOUD-MEDIA.md) for account configuration and limitations.
- Local media decoding in the browser when supported; large/unsupported media
  is sent in bounded chunks to this app server. The extraction queue processes
  one local job at a time, isolates upload ownership, and removes temporary files.
- Provider requests share the same API implementation in local and hosted modes.

## Persistence and current scope

Local projects autosave in **each browser's IndexedDB**. Moving to another origin,
browser, or computer does not transfer that project. Export a project backup
before moving from the local app to the hosted URL, then import it there. Local
video playback needs relinking after reload; short decoded audio may remain in
the browser cache. Transcripts, story references, and timeline edits persist.

**Share project** creates a copy with a private owner URL and role invitations.
See [the collaboration guide](COLLABORATION.md) for storage, backups and access.
Maintain a single process with either storage backend. Multi-instance rooms
and sessions are unsupported. A restart expires sessions and interrupts live
jobs. Sign back in and reconnect Iconik afterward. Server-side Iconik credentials
are shared by people with the workspace password.

The CI/container files have been prepared locally. GitHub Actions execution,
the Docker image, HTTPS reverse-proxy behavior, and your live Iconik/OpenAI
accounts require verification on the chosen host before production use.

## Verify after deployment

Sign in; import a local MP4; transcribe with your selected speech model; translate
with GPT-6.1 Sol; switch sources while editing a multi-media Story assembly;
connect a real Iconik asset; preview timeline layers and subtitles; export and
reload a project. Confirm reconnect and expired-session behavior. Keep media and
project backups outside the app while checking the first hosted release.

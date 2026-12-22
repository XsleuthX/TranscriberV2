# v10.3.1 direct playback tests

**Result** — Five and ten simultaneous Edge sessions played and sought on both
provider paths. The app sent zero bytes of video. Each participant still fetched
the video from the simulated storage provider.

These are local integration results. Live Iconik, Google Drive and Render were
not used. No hosting configuration was changed.

## Bandwidth and playback

| Path | Users | Video from provider | Video from app | App API bodies | Seek p95 | Dropped frames |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Iconik | 5 | 15.16 MB | 0 B | 13.40 kB | 36 ms | 0 / 1,242 |
| Drive | 5 | 15.16 MB | 0 B | 11.12 kB | 41 ms | 0 / 1,240 |
| Iconik | 10 | 30.32 MB | 0 B | 31.58 kB | 66 ms | 17 / 2,483 |
| Drive | 10 | 30.32 MB | 0 B | 27.67 kB | 94 ms | 27 / 2,481 |

- Each run opened a new shared project with separate browser contexts and
  WebSocket connections. Each context used the production app and its video
  element with a generated 24-second, 640 × 360, 25 fps H.264 and AAC proxy
  measuring 3,031,579 bytes. All contexts ran on one Windows computer.
- Edge buffered the entire small test file in six byte ranges per user.
  Iconik used six empty redirect responses per user. Drive requested its
  ranges directly. The test counted provider response bytes, app HTTP API
  body bytes and server-side media reads. API figures include setup and sync
  responses and exclude headers, TLS, static app assets and WebSocket traffic.
  Figures use decimal units. They are not estimates of the total Render bill.
- All players were preloaded before concurrent playback. The test played
  ten seconds per session, then sought to 18, 3, 21 and 3 seconds. Seek p95
  measures the 95th percentile from assigning a time until the browser's
  seeked event. These are buffered seeks, not remote cold-start timings.
  Rereading the first 64 KiB through the worker fetched zero additional
  provider bytes in every group.
- No waiting events occurred during timed playback. Five sessions dropped
  no frames. With ten sessions, Iconik dropped 0.68% and Drive dropped 1.09%.
  The shared decoder and CPU load on one machine can affect these figures.
  An earlier short run counted frames during seeking too and had more drops.
  The table isolates playback from seeks. These numbers cannot establish a
  speed difference between the real providers.
- One HTTP 409 appeared during concurrent project initialization. The app
  uses 409 for stale revisions. All playback checks completed. This test
  does not establish simultaneous editing performance. See the separate
  [v10.3 collaboration report](PERFORMANCE-v10.3.md) for editing tests.

## Coverage

The test uses local HTTPS fixtures for token and Picker responses, provider
metadata and video bytes. It exercises the app's real redirect, range handling,
browser cache, decoding and seeking. It also links a Drive backup to an
Iconik asset, checks the primary remains selected, denies Iconik access after
a reload, reconnects through Drive, and verifies native playback when Iconik
storage omits cross-origin access headers.

Reproduce in the app source directory with development dependencies, FFmpeg,
Edge and OpenSSL available. The script uses temporary credentials and a
temporary certificate for its local mock servers. No real provider account
is needed.

```powershell
npm ci
npm run build
npm test
npm run test:cloud-media
```

## Live pre-deployment checks

1. Configure the [provider connections](CLOUD-MEDIA.md) on a private test
   origin. Test each account's permissions and direct redirects with real
   storage. Confirm that only metadata, redirects and collaboration routes
   consume app bandwidth during playback.
2. Use five separate machines, then ten, with footage larger than the cache.
   Measure cold starts, uncached seeks, dropped frames and traffic over a
   full editing session. Test discontinuous Timeline cuts and network loss.
3. Exercise signed URL renewal, Drive token expiry, restricted downloads,
   revocation, provider throttling and the transition to matched backup media.
   Test server-side audio extraction separately from routine playback.
4. Check Render and provider usage before production rollout. Keep the current
   deployment unchanged until live results and costs are acceptable.

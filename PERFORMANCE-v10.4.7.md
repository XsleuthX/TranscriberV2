# Drive playback checks for v10.4.7

These tests used local Edge sessions with real video decoding, the app server
and service worker. Synthetic media, provider responses and accounts isolated
the player from Google and Iconik variability. These numbers do not measure
Render capacity, real provider quotas or end-to-end production latency.

## Shared project

A signed-out Drive guest opened a project containing an offline sample and a
public 41:26 MP4 (313,754,745 bytes). The app selected the playable source.
The test sampled the video, including 05:42, 20:20 and 40:10, then jumped
backward, made six rapid seeks and paused at 05:55. Five measured seeks
took 60, 58, 62, 11 and 32 ms. Playback recorded zero stalls outside seeks.
A simulated media network error restored the paused position and playback
continued on request. The test switched through Clips, Timeline and Transcript.

After explicit full caching, reloading and seeking to 35:00 used zero additional
provider media requests. Revoking access prevented reopening despite the saved
blocks. A separate short-file test verified that changing the file version
downloads fresh bytes, clearing removes the stored blocks, and a new load
after clearing reaches the provider. Reopening still requires online metadata.

## Delayed Drive reads

A 720p, 25 fps MP4 with 600 ms added per provider response played through
the ten-second sample with no stalls. The decoder dropped 7 of 251 frames.
The 95th percentile seek took 645 ms. A replay of the first 64 KiB used no
new provider bytes for that range. Browsers can still buffer other offsets.

## Concurrent playback

Each session played ten seconds of a 24-second 640 × 360 file with audio,
then sought to 18, 3, 21 and 3 seconds. The app server handled project and
control traffic. It carried zero media bytes in these playback tests.

| Source | Sessions | Stalls | Dropped / total frames | p95 seek |
| --- | ---: | ---: | ---: | ---: |
| Iconik | 5 | 0 | 0 / 1,249 | 50 ms |
| Drive | 5 | 0 | 0 / 1,250 | 35 ms |
| Iconik | 10 | 0 | 0 / 2,498 | 101 ms |
| Drive | 10 | 0 | 1 / 2,502 | 81 ms |

## Repeat the checks

Run `npm run build`, `npm test` and `npm run test:cloud-media` with local
Edge and FFmpeg available. To include the long guest test, set `DRIVE_LONG=1`.
For a separate delayed run, unset `DRIVE_LONG`, set `CLOUD_COUNTS=1` and
`DRIVE_DELAY_MS=600`, then repeat the cloud media suite.

# Cloud playback in Transcriber v10.3.2

These are local Edge measurements using generated video, simulated providers
and separate browser sessions on one Windows computer. They do not measure
live Render, Google Drive or Iconik capacity.

## Steady playback

Each session connected to a shared project and used the player controls at
1× with the media element unmuted. The test used 640 × 360 H.264 with AAC,
25 fps, 24 seconds, 3,031,579 bytes. It measured ten seconds of playback
after all players passed 0.25 seconds, then sought to 18, 3, 21 and 3 seconds.
Startup measures the Play click to the browser's first playing event after
loading initial data. It excludes login, selection and the first download.

| Source | Sessions | Start p95 | Seek p95 | Dropped frames | Stalls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Iconik | 5 | 12 ms | 41 ms | 0 / 1,248 | 0 |
| Drive | 5 | 8 ms | 32 ms | 0 / 1,248 | 0 |
| Iconik | 10 | 13 ms | 72 ms | 0 / 2,497 | 0 |
| Drive | 10 | 14 ms | 91 ms | 11 / 2,497 | 0 |

The app served zero video bytes. Each provider delivered 15.16 MB across
five viewers and 30.32 MB across ten. All players decoded AAC. Browser
counters cannot establish speaker output or whether a recording is silent.
A separate video-only test verified the missing audio warning.

An earlier five-session Iconik run timed immediately after clicking Play
advanced 8.38–8.93 seconds with zero reported stalls. The reason for the
variation is unresolved. Test both startup and sustained playback on separate
devices before relying on these numbers.

## Delayed Drive reads

Run `npm run test:cloud-media` with `DRIVE_DELAY_MS=600` and
`CLOUD_COUNTS=1` to add a fixed delay per range on a 720p, 25 fps,
26,599,216-byte H.264/AAC file. An initial comparison beginning immediately
after Play showed 6.61 seconds of progress and three stalls in ten seconds
with sequential 512 KiB reads. With 1 MiB blocks and up to two read-ahead
requests, the updated player advanced 9.38 seconds with no stalls and dropped
10 of 238 frames. These results isolate request latency on a local server.
Prefetch may transfer unused data after a seek. Bandwidth competition, actual
provider throttling and the original files' codecs remain untested.

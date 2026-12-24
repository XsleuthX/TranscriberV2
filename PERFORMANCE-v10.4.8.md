# Drive playback checks for v10.4.8

## Matched playback samples

Local headless Edge, separate guest contexts, same synthetic 168 s MP4
at 1280 × 720, 25 fps, approximately 3.5 Mbps, and a transcript with
626 cues. Each release played two 12-second samples from the start with
250 ms injected per provider response. Frame counts include startup.
The server counted requested provider bytes from initial connection
through the end of each sample, including any background reads.

| Build | Mode | MiB per sample | Dropped / total | Dropped | Stalls |
| --- | --- | ---: | ---: | ---: | ---: |
| 10.4.6 | Previous default | 18 | 20 / 602 | 3.32% | 0 |
| 10.4.7 | Smart cache | 39 | 21 / 598 | 3.51% | 0 |
| 10.4.8 | Smart cache | 15 | 18 / 599 | 3.01% | 0 |

The initial transfer fell by 61.5% versus v10.4.7. This measures
early read-ahead only. Complete playback will still require the source
bytes. The frame difference is small relative to sample variation.
The comparison used the release candidate before adding the optional
Drive preview button for repeated interruptions.

## Guest and cache tests

The cloud-media browser suite uses real playback and service workers
with synthetic Google and Iconik providers. The long scenario uses
a 41:26 file and samples positions through 40:10. It exercises blocked
large ranges, rapid seeking, automatic reconnect, manual retry,
cached reloads and permission revocation. Separate cases check missing
CORS headers on every attempt, explicit access denial and thumbnail
requests without an Authorization header.

Run `npm run build`, `npm test`, then `npm run test:cloud-media` with
`DRIVE_LONG=1` to include the long scenario. With that flag unset,
use `DRIVE_DELAY_MS=600` and `CLOUD_COUNTS=1` for a delayed 720p run.
The provider responses in these tests cannot establish real-account
throughput, Google response headers or production playback stability.

## Release browser runs

The 41:26 guest test measured seeks of 39, 40, 58, 13 and 22 ms in a
local provider simulation. It reported no stalls outside seeks. Missing
CORS headers on large transfers triggered smaller reads, a second player
interruption retained 05:57 for manual retry, and full-cache replay used
no new provider media reads. Persistent CORS failures stopped after three
attempts and offered the separate Drive preview. A permission denial
stopped after one request.

Concurrent tests used a 24-second clip at 640 × 360 and 25 fps, ten
seconds of playback, then four seeks per session. No media bytes went
through the application server during playback.

| Source | Sessions | Stalls | Dropped / total | p95 seek |
| --- | ---: | ---: | ---: | ---: |
| Iconik | 5 | 0 | 0 / 1,249 | 33 ms |
| Drive | 5 | 0 | 0 / 1,248 | 37 ms |
| Iconik | 10 | 0 | 0 / 2,498 | 116 ms |
| Drive | 10 | 0 | 7 / 2,499 | 77 ms |

A separate 720p Drive test with 600 ms added per response had no stalls,
9 dropped frames of 251 and a p95 seek time of 1,263 ms. The earlier
v10.4.7 delayed sample reported 7 of 251 and 645 ms. The new run
overlapped other browser checks. Slow connections can still show frame
loss and longer seeks. These short samples do not establish a universal
frame-rate or latency improvement.

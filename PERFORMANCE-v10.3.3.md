# v10.3.3 playback checks

These are local, headless Edge tests on one Windows computer with synthetic
providers. No private files, real provider accounts or Render capacity were
tested by this benchmark.

## High-bitrate source

The generated 24-second MP4 was 133,253,455 bytes, averaging 44.4 Mbps. It
used H.264 at 1920 × 1080, 25 fps with AAC audio. Only the average bitrate and
frame rate approximate the reported clip. Its actual resolution, codec and
network conditions are unknown. The Drive fixture delayed each range by 600 ms.
The timed sample was ten seconds of playback. The browser was unmuted.

| Source | Original frames dropped | Smooth preview frames dropped | Original stalls |
| --- | ---: | ---: | ---: |
| Local | 47 / 250 | 0 / 249 | 0 |
| Iconik | 49 / 248 | 0 / 249 | 0 |
| Drive | 48 / 247 | 0 / 247 | 0 |

The previous build progressed about six seconds with two stalls on the delayed
Drive fixture. The updated build progressed ten seconds with no stalls, although
the full-resolution picture still dropped frames. These tests separate network
stalls from presentation failures. In this run even a standalone browser video
element dropped 9 of 248 frames. They cannot identify the exact cause of jitter
on another device.

Smooth preview took a separate local conversion step before timing started.
It used a 640 × 360 H.264 preview and retained the audio track. The test
checked position after conversion, decoded audio bytes, and restoration of the
original URL. The preview is temporary, specific to the source viewer, and
uses a lower resolution than the original. Results vary by device and codec.

The Drive full-clip test reread the full file after buffering without
additional provider reads. Initial playback, seeking, filling a full clip,
releasing it and then generating a preview can each consume provider data.
Together these steps transferred 392 MB in this deliberately repeated Drive
test. No video bytes were served by the app. The pin holds up to 192 MiB
for one clip in addition to the rolling cache. Use a smaller source proxy
to reduce repeated download costs.

To reproduce, run `npm run test:cloud-media` with `HIGH_BITRATE=1`,
`CLOUD_COUNTS=1` and `DRIVE_DELAY_MS=600`. The normal command separately
uses a much lighter 3 MB file with five and ten browser sessions.

## Simultaneous playback

Separate browser contexts joined a shared project, played the lighter
640 × 360 file for ten seconds, and sought to four positions. No participant
reported a stall. All participants decoded audio. The app served zero video
bytes, while the providers delivered approximately 3 MB per viewer.

| Source | Sessions | Dropped frames | Seek p95 |
| --- | ---: | ---: | ---: |
| Iconik | 5 | 0 / 1,249 | 38 ms |
| Drive | 5 | 0 / 1,250 | 43 ms |
| Iconik | 10 | 0 / 2,501 | 87 ms |
| Drive | 10 | 13 / 2,496 | 96 ms |

The Iconik sign-in test used mock OAuth and checked nested navigation,
keyframe display, switching view, paging, searching, adding and disconnecting.
A real account needs both read scopes for Collections.

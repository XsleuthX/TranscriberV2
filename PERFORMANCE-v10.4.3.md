# v10.4.3 audio and playback checks

## Extraction

A 41-minute editing proxy on disk was piped through the production streaming
handler on a Windows workstation with the hosted storage budget enabled.
Reading 1,091,057,198 bytes produced 14,920,893 bytes of MP3 (1.37%) in
24.6 seconds. This covers local reads, FFmpeg and the response sink. It
excludes remote storage latency, network transfers, browser conversion,
queueing and speech recognition. Hosted throughput and costs remain unmeasured.

In a separate local Edge test a matching audio rendition reduced the source
read to 293,625 bytes for a 3,031,579-byte video. With a video-only choice,
saving the prepared sound to a named directory required no second proxy read.
Google Drive tests used simulated authenticated storage with real media,
including a ProRes QuickTime file with PCM24 and a 77.98 MB interleaved MP4.
Cloud speech and YouTube authorization used test doubles.

Ten simultaneous requests for one shared source resulted in one transcription
reservation. Ten independent short proxy jobs completed with at most one
active read. A cancelled queued request never opened its source. These checks
use one server process. Long jobs can queue or exceed the 15-minute deadline.

## Direct playback

The cloud media browser harness used a local provider fixture and separate
Edge contexts, a 24-second 360p H.264/AAC file and approximately ten seconds
of playback per session plus seeking. No app video relay, stalls or dropped
frames were observed in these four runs.

| Source | Viewers | Provider bytes | Start p95 (ms) | Seek p95 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Iconik | 5 | 15,157,895 | 10 | 38 |
| Drive | 5 | 15,157,895 | 8 | 38 |
| Iconik | 10 | 30,315,790 | 13 | 89 |
| Drive | 10 | 30,315,790 | 12 | 91 |

Run `npm test`, `npm run build` and `npm run test:cloud-media` with Edge
installed. The transfer measurements separate playback from extraction.
A real account can have different throughput, permissions, limits and fees.

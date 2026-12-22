# Transcriber v10.3 collaboration performance

**Recommendation** — Pilot five editors on one 1 CPU, 2 GB web service, then
increase to ten after measuring real network latency and media usage in staging.
The test results below are local. No Render service or plan was changed.

## Concurrent editing

Each group opened the same 5.01 MB project with 65,000 words and 6,500 cues.
Every editor sent about two selection or draft updates a second. The team made
36 edits in 30 seconds, including six pairs of simultaneous writes to different
cues. The server rejected the six stale writes and the clients retried them.
All clients finished with the same document as the server in all three runs.

| Editors | Peak app RAM | Mean CPU, one core | Initial project reads | Outbound over 30 s | p95 presence | p95 sync to everyone |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 195 MiB | 2.8% | 25.04 MB | 0.499 MB | 2 ms | 59 ms |
| 10 | 196 MiB | 3.9% | 50.09 MB | 2.089 MB | 5 ms | 50 ms |
| 20 | 199 MiB | 4.2% | 100.17 MB | 8.626 MB | 8 ms | 57 ms |

The join burst took 245, 757 and 1,409 ms respectively on loopback. The
outbound column excludes initial project reads. Outbound traffic grows
quickly because each participant's live activity goes to every other participant.
Twenty clients were a short stress test. The intended pilot size is 5–10.

Sync latency measures a round from the first write until every client applied
the new revision. The 95th percentile uses 30 rounds. Occasional writes took
longer, including checkpoint updates. A separate percentile over the 36
individual write responses was 144, 180 and 142 ms respectively. Two slow
writes within one simultaneous round count separately in the write sample.
These timings exclude the UI's 120 ms scheduling delay and any delay until a
user finishes typing. Do not use them as a hosted latency guarantee.

## Ten editors with shared media

A second workload ran for 60 seconds with twice the edit rate and ten concurrent
range readers. Each read one second's average bytes per second from a looping
20-second generated test clip. All clients agreed after 144 revisions and 24
expected retries. The app peaked at 197 MiB and averaged 4.2% of one core.
The 95th percentile was 50 ms for a sync round and 59 ms for a media range.

| Payload | Measured |
| --- | ---: |
| Original test clip | 19.20 MB |
| Converted proxy | 1.73 MB |
| Proxy preparation before the run | 8.04 s |
| Project sync and presence over one minute | 4.41 MB |
| Media over one minute | 51.94 MB |

Ten continuous streams at this sample's bitrate would send about **3.12 GB per
hour** of media alone. Multiply video bitrate in Mbps by 0.45 and by the number
of simultaneous streams for an approximate GB/hour figure. Actual footage,
seeks and buffering change this considerably. Prefer relinking local copies
where practical. Hosting original files can cost considerably more bandwidth.

## Scope and limitations

- The app ran on Windows with one logical processor assigned to Node and a
  1,400 MiB V8 old-space limit. The test had no 2 GB operating-system cap.
  PostgreSQL 17.12 ran separately on loopback. Peak app memory includes startup
  and project loading. CPU was measured during steady editing only. Neither
  includes PostgreSQL, browser or FFmpeg process resources.
- The clients used the real HTTP, WebSocket, PostgreSQL and range endpoints.
  They fetched deltas on notification and checked convergence. They bypassed
  workspace login and did not render the UI. Separate browser tests covered
  sign-in, live editing, reviews, version restore, fallback and playback.
- Traffic counts uncompressed application payloads in decimal MB, excluding
  headers, TLS, connection setup, app bundles, comment downloads and test setup.
  The playback workload used byte-range requests. It did not measure ten video
  decoders or simultaneous transcoding, AI calls or audio extraction.
- A long-running multi-project production workload could use more memory.
  The server caches up to four project records. The 30- and 60-second tests
  cannot establish an upper bound or rule out slow memory growth.

## Reproduce

Run from the app directory after installing dependencies. Set `TEST_PG_URL`
only to an isolated, disposable PostgreSQL database. The tests create tables
and leave test projects in that database. Without it, tests use temporary
file storage. The benchmark always launches a new local web server. On Windows
it pins that server to logical processor 0. Other systems need separate CPU
controls to make a like-for-like comparison.

```powershell
npm test
npm run build
npm run test:collaboration-browser
npm run test:collaboration-visible-browser
npm run benchmark:collaboration
$env:BENCH_PLAYBACK='1'
$env:BENCH_ROUNDS='120'
npm run benchmark:collaboration
Remove-Item Env:BENCH_PLAYBACK, Env:BENCH_ROUNDS
```

## Before production

1. Back up existing projects. Use a private staging service with one instance,
   PostgreSQL and persistent storage for hosted media. Confirm HTTPS sign-in,
   WebSocket upgrade and reconnect after a restart.
2. Use five real browsers, then ten, for at least 30 minutes with representative
   media. Include seeking, editing, comments, an offline reconnect, proxy
   conversion, transcription and a version restore.
3. Check actual CPU, memory, outbound bytes, disk growth, reconnects and response
   times. Compare exported documents from the editors and check for missing edits.
   Investigate sustained memory growth, timeouts, stalled sync or any lost edit
   before enabling production traffic.

See [Render pricing](https://render.com/pricing) for compute and storage.
[Render's outbound bandwidth guide](https://render.com/docs/outbound-bandwidth)
covers HTTP and WebSocket traffic. Database, persistent media storage and
bandwidth charges can add to the web service cost.

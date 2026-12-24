# Public Drive preview checks for v10.5.0

## Google-hosted player

In Chrome Incognito, with Google signed out and third-party cookies blocked,
a temporary local page embedded a real public 41-minute Drive video. The
preview opened at both requested positions, 30:50 and 01:36. Each load
required pressing Play. The first observed slider values after starting
were about 30:52 and 01:38 respectively. These observations came from the
browser UI. Transcriber has no live clock from the embedded player.

## Transcriber integration

The production build ran locally in Edge with simulated cloud services.
The browser tests use a cross-origin fixture to verify the requested URL,
resource key, lack of a referrer, and navigation inside Transcriber. They
do not measure Google's real playback speed or availability.

- With two simultaneous public viewers, a simulated unreadable HTTP 403
  during a long seek switched only the affected viewer into preview.
  The other kept playing. Selecting a subtitle and transcript words
  requested 96, 480 and 1850 seconds. Retrying restored direct playback.
- The read-only viewer could switch manually, select words and subtitles,
  and change modes without resetting the selected position. Repeated
  selections within the debounce window produced one new request.
- Public media errors at startup offered inline playback. A failed metadata
  check after access revocation did not load the preview.
- The separate signed-in direct Drive test used 5 and 10 sessions and
  ten seconds of playback. Each run recorded zero stalls, zero dropped
  frames and zero video bytes through the app server.

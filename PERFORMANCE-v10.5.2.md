# Smooth preview and Clips checks for v10.5.2

## Full-length browser conversion

Headless Edge ran against a local app server and a simulated public Drive
source. The 41:26 test video repeats a 1280 × 720 fixture at 25 fps with
audio. These measurements describe this computer and test source. Real
provider speed, footage complexity, storage and hardware will affect results.

| Measurement | Result |
| --- | ---: |
| Elapsed time until the proxy was playing from browser storage | 158.56 s |
| Original size | 307,254,269 bytes |
| Simulated provider traffic | 307,254,269 bytes in 98 range reads |
| App server media traffic | 0 bytes |
| Server reads of the source | 0 |
| 640 × 360 MP4 size | 250,621,278 bytes |
| Source duration | 2486.013984 s |
| Proxy duration | 2486.013993 s |

The player switched at the selected position. A simulated playback failure
on the original returned to the cached preview. With Drive video reads
denied and metadata still available, the viewer reloaded, clicked a
transcript word at 30:50.25 and played with decoded audio near the end.
No additional video bytes came from Drive during that replay.

## Additional checks

- Passed all 251 unit tests and the production build.
- Checked cancellation, revision changes, access revocation, cache clearing,
  local relinking and simulated Iconik reconnection.
- Checked two viewers with one failing Drive connection and the inline
  preview recovery path. Live Google and Iconik accounts were outside this test.
- Checked Clips with pointer dragging, typed timecodes, invalid frame rejection,
  saved ranges, Story insertion, cross-source card navigation, repeated
  centering, expanded library recovery, Review, button spacing and shot detection.

## Reproduce

Run `npm test` and `npm run build`. Run `npm run test:cloud-media` once
with `PROXY_CACHE=full` and again with `PROXY_CACHE=short`. For the two-viewer
regression run, unset `PROXY_CACHE` and set `DRIVE_PAIR=1` and `CLOUD_COUNTS=0`.
With the preview server running, use `node tests/clip-library-browser.mjs`
and set `APP_URL` if the server is on a port other than 4173.

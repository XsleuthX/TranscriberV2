# Smooth preview when browser file storage is unavailable

Headless Edge on Windows ran against the production build with a simulated
public Drive video. The test forced the browser's private directory request
to throw SecurityError. It did not change a real account or browser profile.

| Check | Result |
| --- | --- |
| Source | 1280 × 720, 25 fps, 41 min 26 s |
| Temporary preview | 640 × 360, 250,621,278 bytes |
| Time to prepare | 158.13 seconds |
| Simulated Drive video traffic | 307,254,269 bytes, one source equivalent |
| Video traffic through the app server | 0 bytes |
| Saved proxy files | 0 |
| Transcript jump to 30 min 50.25 s with Drive video reads blocked | Passed |
| Audio and playback near the end with Drive video reads blocked | Passed |
| Cancel, switch to original, return to preview, release on reload | Passed |

Conversion speed and size depend on hardware and source content. The test
covers one way storage can fail. The previous error did not identify the
cause on any particular user's computer.

Run `npm test` and `npm run build`. Run `npm run test:cloud-media` with
`PROXY_CACHE=temporary` to repeat this check. Use `PROXY_CACHE=short` to
verify saved previews on simulated Drive, simulated Iconik and local media.
All 254 unit tests and both browser checks passed.

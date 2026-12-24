# Smooth preview quota recovery in v10.5.4

Headless Edge ran the production build against a local app server and a
simulated Drive source. No user accounts, real footage or browser quotas
were changed. All 255 unit tests and five browser runs passed.

## Mid-conversion quota failure

The test forced a QuotaExceededError when a proxy write started at or beyond
100 MiB. The viewer switched to temporary playback without restarting the
conversion. With Drive video reads blocked after conversion, a transcript
jump to 30:50.25 and playback with audio near the end succeeded.

| Check | Result |
| --- | --- |
| Source | 41 min 26 s, 1280 × 720, 25 fps |
| Time to prepare | 169.63 s |
| Temporary proxy | 640 × 360, 250,621,278 bytes |
| Source size and measured provider bytes | 307,254,269 bytes each |
| Video traffic via app server | 0 bytes |
| Partial preview files left in the test cache | 0 |

## Other checks

Short tests covered a quota error opening the private file system, a reported
quota of zero, a quota error closing the output file and normal saved preview
reuse for Drive, Iconik and local media. Temporary previews disappeared on
reload. The actual device's available browser quota and the exact stage of
the reported error remain unknown.

To repeat, run `npm test` and `npm run build`, then run
`npm run test:cloud-media` with each of the following `PROXY_CACHE` values
in separate runs. Use `quota-write` for the long test and `quota-open`,
`quota-estimate`, `quota-close` and `short` for the short tests.

# Drive seek and retry checks for v10.4.9

Local Edge tests used production builds and synthetic video, permissions
and provider responses. These measurements show the app's behaviour.
They do not identify the reason for a real Google 403 or establish a
request limit.

## Public Drive scrubber

A shared project editor in Subtitle mode dragged across a 41:26 MP4 with
45 mouse moves, ending near 30:50. A local test provider delayed successful
media responses by 125 ms. The counts exclude initial loading and include
an 800 ms observation period after seeking.

| Build | Media GETs during drag | Total including release |
| --- | ---: | ---: |
| v10.4.8 | 23 | 24 |
| v10.4.9 | 0 | 1 |

This is one comparison of the same gesture on each build. Request counts
vary with cache contents, clip layout, browser buffering and timing.

## Two simultaneous public users

Both the owner and editor used public Drive access in independent browser
contexts. The owner played from 00:29. The provider returned HTTP 403
without a readable CORS header for late ranges during the editor's seek.
The editor issued no reads during the drag and two after release. The
player kept 00:30:45:19, offered a retry and resumed at the requested
position when the provider allowed access again. The owner continued
playing. No video passed through the app server. The refusal was injected
by range to test isolation, not triggered by a simulated quota.

Run the cloud browser suite after building with DRIVE_PAIR=1 for the
two-user case and DRIVE_LONG=1 for the separate long-file scenario.
The latter recorded no stalls outside seeks. Cache replay, access
revocation, persistent unreadable responses, explicit refusal and
manual recovery passed.

## Concurrent playback

Ten signed-in simulated Drive sessions recorded 27 dropped frames out
of 2,496 and zero stalls during ten seconds of playback. Other checks
were running on the same computer. The five-session Drive run recorded
zero dropped frames out of 1,248 and zero stalls.

A separate run with ten simultaneous public viewers in independent
browser contexts used a synthetic 24-second clip and ten seconds of
playback followed by four seeks. It recorded zero stalls, zero dropped
frames out of 2,500, 30 provider media GETs total and zero app-server
media bytes. The time to seek at the 95th percentile was 83 ms. These
are local tests and do not measure Render or actual Google quotas.

# NIGHT SLIDE regression results

Run from the workspace root with Node 24.24.0 and npm 11.21.3. Vitest files below live in `tests/`. To repeat an individual file, use `npm test -- tests/vehicle.test.ts` with the corresponding filename. The browser checks used headless Chromium 158, emulated touch and WebGL2 through SwiftShader. [AUDIT.md](AUDIT.md) gives the measurement method and limitations.

| Check | Steps | Expected | Actual | Pass/fail |
| --- | --- | --- | --- | --- |
| Clean setup | Install from the lockfile with npm ci, then run npm run build | Strict type checks, worker, client and server bundles succeed | Clean workspace installed 60 packages. All type checks and builds passed | pass |
| Full suite | Run npm test | No failed tests | 232 passed across 15 files | pass |
| Core gameplay | Start solo, wait for GO, pause, resume, finish, restart and return to menu | Only the intended transitions and one clock | Chromium completed the loop. core.test.ts checked transition pairs and countdown | pass |
| Fixed step | Run core.test.ts at 30, 60 and 144 Hz and inject a five-second stall | 1,200 ticks per ten seconds and at most eight catch-up steps | All three schedules and the stall limit passed | pass |
| Physics | Run vehicle.test.ts and tires.test.ts | Stationary rest, 53–57 m/s top speed, mirrored steering, finite random driving, reverse and held drift | All vehicle and tire cases passed | pass |
| Track and collision | Run world.test.ts on all three tracks | Legal spawns, ordered forward gates and no tunnelling at 60 m/s | Spawn, checkpoint, reverse and impact assertions passed | pass |
| Score and progression | Run score.test.ts and progress.test.ts | Grace, multiplier, loss, near misses, 120 s limit and single credit | Deterministic replay and all scoring and mode cases passed | pass |
| Input | Run input.test.ts and rotate with throttle held | Blur and cancellation clear input. A held press cannot retrigger | Unit cases passed. Pressed control count fell to zero on rotation | pass |
| Audio | Run audio.test.ts, start a drive, freeze and read the engine gain | One graph, running sound while driving, silent on pause | Tests passed. Browser engine gain changed from 0.094 to 0 | pass |
| UI language and mute | Switch to English, mute and reload offline | Both choices survive | English UI and pressed mute state persisted | pass |
| Phone rotation, emulation | Resize 360 × 640 → 640 × 360 → 844 × 390 → 360 × 640 in a race | Correct canvas aspect, controls separated and reachable | No intersections or out-of-viewport rectangles among measured controls | pass |
| Save | Run progress.test.ts and ui.test.ts with old, invalid, newer and denied storage | Migrate supported data and preserve protected originals | All storage and preferences assertions passed | pass |
| Ghost | Run ghost.test.ts with slower, equal, faster and aborted laps | Keep only the best valid run. Rewind on restart and interpolate at 20 Hz | All nine tests passed, including version, size, quota and visual resource cleanup | pass |
| Browser soak | Hold W in Harbor Yard for ten wall minutes with periodic resets. Collect garbage and sample counts | No persistent listener, geometry, texture or heap rise after warm-up | 151 listeners, 10 geometries, 2 textures after warm-up. Heap varied from 8.253 to 8.436 MB after minute two | pass |
| Simulation soak | Run 72,000 fixed steps with the input sequence in the audit | Same checkpoint positions and score | All ten snapshots matched. Score 680. Minor collections fell from 101 to 64 | pass |
| Lifecycle | Change maps 20 times and restart 50 times. Count listeners and pending frames | Stable counts and one frame chain | 126 listeners, one pending frame, 9 geometries and 2 textures at rest | pass |
| Software rendering | Measure the first 30 seconds in the profiled viewport | 16.7 ms per frame on average for 60 FPS | 210 frames in 30 seconds, about 7 FPS. Synchronous view CPU cost decreased | fail |
| Offline reload | Wait for worker control, disconnect, reload / and visit /privacy.html?en | Both pages load locally and solo remains playable | Both navigations came from the worker. Solo start and restart worked | pass |
| Offline Online button | Request Online with the network forced down | Localized offline message, retry and dismiss return control | Offline and retry appeared. Chromium logged one failed WS connection, with no uncaught application error | pass |
| Reconnect and cleanup | Join as guest, take the browser offline, reconnect and rejoin Harbor Yard | Release old room and show a single new session | Room badge cleared, menu returned and rejoin succeeded | pass |
| Simulated sleeping tab | Dispatch freeze and hidden visibility events during solo play and freeze in a room | Freeze solo time and audio until manual resume. Leave online room | Paused clock stayed at 7.42 s and engine gain reached zero. Online badge cleared | pass |
| Two-client rooms | Run network.test.ts with public and private joins, capacity, host departure, sleep and reconnect | Correct car relay, room membership and cleanup | Two-client relay, eight-person cap, duplicate join, timeout and host departure passed | pass |
| Protocol | Run network.test.ts and stability.test.ts | Reject incompatible versions and unsupported values. Interpolate within limits | Server input, client reply and remote interpolation cases passed | pass |
| Accounts and rankings | Run the account and ranking cases in network.test.ts on in-memory SQLite | Single-use recovery, account deletion, UTC periods and track scoping | Code rotation, session replacement, cascade and scores passed | pass |
| Production origin | Run deployment.test.ts and start the built server | Health, static files and WS on one port. Repeatable shutdown | HTTP, HEAD, v1 handshake and shutdown passed | pass |
| Loopback HTTPS and WSS | Run built files and ws alone behind a local TLS terminator using an ephemeral trusted certificate | Fetch assets and health over HTTPS, then negotiate WSS | HTTPS passed. WSS v1 returned three rooms. SQLite file creation and SIGTERM passed | pass |
| Physical phone | Rotate a real phone while steering and using pedals | Safe-area layout, release on rotation and successful continued play | untested | untested |
| Native device sleep | Suspend the OS or background a hardware browser, then resume | Solo requires resume. Stale rooms are cleared | untested | untested |
| Hardware frame rate | Repeat driving on a mid-range laptop with GPU acceleration | Sustained 60 FPS at an appropriate quality setting | untested | untested |
| Docker and persistent volume | Follow the local container steps in DEPLOYMENT.md and recreate with the same volume | Healthy non-root service and retained scores | untested | untested |
| Public proxy and TLS | Validate Caddy on the target host and perform the public smoke checks | Certificate issuance, HTTPS redirect and WSS relay | untested | untested |
| Backup and recovery | Restore a stopped database into a new volume and start with the matching key | Previous accounts and scores available | untested | untested |

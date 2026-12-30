# NIGHT SLIDE · Part C

**Release status** — Local build, gameplay checks and the loopback production service passed. Docker execution, public TLS, physical device sleep and hardware frame rate still need verification. See [the test matrix](REGRESSION.md) for individual results.

## Measurements before changes

I measured the original Part B build first. I used headless Chromium 158.0.8127.0 with SwiftShader WebGL2 and a 480 × 360 emulated touch viewport. Auto quality selected pixel ratio 0.85. The scenario ran Harbor Yard free drive with W held. The same browser, viewport, course and throttle sequence were used for the first 30 seconds after the rendering and spatial changes.

The harness measured the interval between entries to WorldView.frame and the synchronous time spent inside it with performance.now. The latter excludes simulation, UI and asynchronous GPU work. It read renderer.info, Chromium DOM counters and Runtime.getHeapUsage after forced collection. The first ten seconds of each measurement used the Chromium heap sampling profiler at a 4,096-byte interval including collected objects. The startup and initial 4.5-second warm-up samples are excluded from the comparison.

| First measured 10 seconds | Before | After |
| --- | ---: | ---: |
| Frames | 69 | 48 |
| Median frame interval | 149.1 ms | 153.8 ms |
| 95th percentile interval | 264.5 ms | 1,113.4 ms |
| Median synchronous view cost | 3.0 ms | 2.3 ms |
| 95th percentile view cost | 14.0 ms | 11.2 ms |
| Sampled allocation bytes | 10,160,852 | 5,435,268 |
| Sampled bytes per frame, approximate | 147,259 | 113,235 |
| Draw calls at the sample boundary | 18 | 12 |
| Submitted triangles at the sample boundary | 19,606 | 19,606 |
| WebGL geometries / textures | 14 / 2 | 9 / 2 |
| JS event listeners | 150 | 151 |

The earlier profile attributed about 1.0 MB to adding entries to temporary sets and 0.78 MB to spatial cell visits. Three.js program parameter setup accounted for roughly 0.80 MB. Neither path appeared among the 16 largest sampled stacks after the changes. The additional persistent listener clears input when orientation changes.

**Performance limit.** The 30-second samples rendered 225 and 210 frames respectively. The middle ten-second window improved from 135.3 to 114.8 ms median frame interval. Other windows slowed. Allocation pressure, view CPU time and draw calls fell. End-to-end FPS improvement was inconclusive. The software renderer missed 60 FPS and the long run shared resources with builds and other checks. These numbers cannot predict hardware performance.

## Ten-minute session

The measurement below covers 600 seconds of wall time running the changed simulation and renderer in the dev build. It began before the subsequent production worker, networking and layout edits. W stayed down except for a reset after the 30-second sample and each whole minute through minute nine. Each row is a point sample after collection. MB is decimal.

| Wall seconds | Simulation seconds | Used JS heap, MB | DOM nodes | JS listeners | Geometries | Textures |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0.57 | 7.455 | 801 | 151 | 9 | 2 |
| 30 | 13.71 | 8.010 | 803 | 151 | 10 | 2 |
| 60 | 27.42 | 8.060 | 803 | 151 | 10 | 2 |
| 120 | 55.79 | 8.272 | 801 | 151 | 10 | 2 |
| 180 | 78.38 | 8.260 | 802 | 151 | 10 | 2 |
| 240 | 101.23 | 8.288 | 803 | 151 | 10 | 2 |
| 300 | 117.03 | 8.326 | 802 | 151 | 10 | 2 |
| 360 | 132.20 | 8.253 | 800 | 151 | 10 | 2 |
| 420 | 146.54 | 8.432 | 802 | 151 | 10 | 2 |
| 480 | 162.41 | 8.325 | 803 | 151 | 10 | 2 |
| 540 | 180.27 | 8.436 | 802 | 151 | 10 | 2 |
| 600 | 196.70 | 8.350 | 803 | 151 | 10 | 2 |

One spark pool was first drawn during warm-up. After minute two the heap varied between 8.253 and 8.436 MB, ending at 8.350 MB. The final value was below both minute seven and minute nine. External backing storage ended at 6,276,996 bytes. There was no steady rise in listeners, active WebGL resources or post-GC heap. These observations cover this workload only. Neither GPU byte usage nor whole-process resident memory was instrumented.

At this frame rate the eight-step limit dropped simulation debt, so the browser clock reached 196.70 seconds. I separately ran a full 600 simulation seconds in Node 24.24.0 on both revisions. I used the same 72,000 fixed steps, full throttle, steering 0.4 × sin(tick / 90), handbrake when tick modulo 600 exceeded 548 and reset when tick modulo 7,200 equaled 7,198. Each step ran stepVehicle, TrackRun.update and GameSession.fixedUpdate on Harbor Yard. Forced collection every 7,200 ticks supplied the checkpoints. All ten X/Z and score snapshots matched. The final score was 680.

| Node trace | Before | After |
| --- | ---: | ---: |
| Minor collections reported as Scavenge | 101 | 64 |
| Process user CPU | 7.51 s | 5.12 s |
| Final post-GC JS heap | 8.069 MB | 8.077 MB |

A separate Chromium run on the updated client cycled maps 20 times and restarted 50 times. The resting scene kept 9 geometries, 2 textures, 126 listeners and one pending animation frame. Listener totals vary with the harness, context and active controls. Compare counts within one run.

## Changes supported by the measurements

- Road samples borrow a single numeric cell from a nested map. Range queries still return independent sets. The solver, surface geometry, scoring and fixed step retain their contracts.
- Skid meshes are hidden until populated and use a single transparent pass. Smoke and spark pools stop drawing when the last particle expires. Pools and old skid marks stay reusable.
- One active checkpoint geometry uses a draw range. Changing gates no longer requires uploading another marker. Pavement initialization writes RGBA bytes directly. Resizing sets the drawing buffer once.
- HUD labels skip redundant DOM writes. The slip gauge starts at zero. Rotation clears held input and compact landscape layouts separate pedals, steering, the map and instruments.

## Defensive controls and stability

| Layer | Controls checked and changes made | Operating limit |
| --- | --- | --- |
| Browser | Validate server replies before UI and mesh creation. Ignore callbacks from retired sockets. Report offline or blocked connections without leaving the user in a room. Clear transient fields on dismissal and sign-out. | A browser can still log a failed socket request if connectivity changes or the reported network state is stale. |
| Local storage | Preserve incompatible or unreadable saves and ghosts. Separate the worker's versioned static cache from saved data. Restrict its fetch handling to same-origin build files. | Offline reload requires a successful installation and retained storage. Local progress can be edited by the device owner. |
| Shared protocol | Keep protocol v1. Check reply size in UTF-8 bytes, discriminants, numeric ranges, model and paint indices, room and rank limits. Preserve fixed-size input batches. | WebSocket version mismatches require a compatible client. Close old tabs after an update. |
| Socket server | Exact origin list, path restriction, 256 concurrent sockets, 2 KiB messages, 40 messages/s per socket, heartbeat, timeout and send backlog limit. Close clients, finish account work and close SQLite on shutdown. | One process holds all rooms. Capacity is a configured ceiling, not a measured concurrency guarantee. |
| Accounts | Parameterized values, per-account Argon2id salts, keyed recovery digests, code rotation, session replacement, cascading deletion and bounded concurrent account jobs. Production requires a supplied key and approved origins. | Preserve the key and database together. Each account operation budget is 24 per minute per address, with four active jobs process-wide. Shared addresses can hit the limit. |
| Scoring | Server replays ordered inputs, checks position and speed and records server-banked deltas. Guests do not write rankings. | Scripted control inputs, assistance and cosmetic choices remain possible. Network jitter can also interrupt a legitimate drive. |
| Delivery | Serve an in-memory build snapshot, an explicit static file list, revalidated HTML, immutable hashed assets, a content policy and a non-root runtime. Use TLS termination and restricted backend publication. | Health checks verify HTTP liveness only. Back up the database separately. Test restores before launching. |

This review covers defensive implementation and functional stability. It excludes offensive testing, vulnerability discovery and dependency vulnerability scanning. It does not certify the deployment. The release host must validate its DNS, certificates, proxy routing, private networking, data retention and backup procedures.

## Reference material

- [OWASP WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)
- [Deployment procedures and infrastructure references](DEPLOYMENT.md)

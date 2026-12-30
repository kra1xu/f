# NIGHT SLIDE exported symbols

Paths are relative to the project root. Runtime modules use named exports. The Vite configuration uses a default export.

## Shared package

The workspace entry point for `@night-slide/shared` is `shared/src/index.ts`. It re-exports all the following symbols.

| Definition path | Value exports | Type exports |
| --- | --- | --- |
| `shared/src/config.ts` | `CONFIG`, `createPrng` | None |
| `shared/src/contracts.ts` | `bodyAxes`, `validInput` | `Contact`, `InputState`, `OrientedBox`, `SurfaceId`, `SurfaceSample`, `System`, `VehicleState`, `WorldQuery` |
| `shared/src/events.ts` | `EventBus` | `GameEvents`, `GameState`, `SessionState` |

| Re-export path | Symbols |
| --- | --- |
| `shared/src/index.ts` | `CONFIG`, `createPrng`, `bodyAxes`, `validInput`, `Contact`, `InputState`, `OrientedBox`, `SurfaceId`, `SurfaceSample`, `System`, `VehicleState`, `WorldQuery`, `EventBus`, `GameEvents`, `GameState`, `SessionState` |

- `CONFIG` freezes FIXED_DT, MAX_FRAME_DT, MAX_SUB_STEPS, COUNTDOWN_SECONDS, SKY_SEED, GRID_METRES and MAX_PIXEL_RATIO.
- `createPrng(seed)` returns a new independent Mulberry32 stream. Each call returns a number in [0, 1).
- `bodyAxes(psi)` returns forward and left vectors. `validInput(input)` checks the three normalized numeric ranges on a typed InputState.
- `WorldQuery` pairs sample with collide. `System` defines fixedUpdate and update as optional hooks and dispose as required.
- `GameState` includes SessionState and retains ready, countdown, running, paused and finished for compatibility. `GameEvents` maps each of the twelve event names to its payload. Use indexed access such as `GameEvents['vehicle:collision']` for the precise type.
- `EventBus<Events>` defaults to GameEvents. Its public methods are on and emit. Each on call returns its own unsubscribe function.

## Client modules

| Path | Export | Responsibility |
| --- | --- | --- |
| `client/src/core/GameLoop.ts` | `GameLoop` | Owns one animation frame chain. Methods are start, restart, setPaused and dispose. Calls fixedUpdate(dt) then update(frameDt, alpha) on the injected target. |
| `client/src/core/StateMachine.ts` | `StateMachine` | Exposes current, acceptsInput, secondsLeft, drivingSeconds, transition, restart, togglePause and fixedUpdate. |
| `client/src/core/Lifecycle.ts` | `DisposalBag` | Provides signal for listeners, own for resources and unsubscribe callbacks, and idempotent dispose for reverse-order teardown. |
| `client/src/ui/session.ts` | `bindSession` | Binds solo controls and visibility handling. An optional fourth argument supplies remaining seconds for a countdown clock. Returns sync and render. |
| `client/src/world/FlatWorld.ts` | `FlatWorld` | Implements WorldQuery with sample and collide. |
| `client/src/input/camera.ts` | `bindCamera` | Connects drag, pinch, wheel and keyboard input to orbit, zoom and reset until the supplied signal aborts. |
| `client/src/render/ground.ts` | `createGround` | Creates the grid plane and shader at the supplied elevation and pixel ratio. |
| `client/src/render/sky.ts` | `createSky`, `Daylight` | Builds the seeded cylindrical panorama within the texture size limit. |
| `client/src/render/WorldView.ts` | `WorldView` | Owns the WebGL2 scene and implements System and FeelHooks. Retains orbit, zoom, setGrid, setTrack, follow, reset and dispose. Orbit returns clockwise camera bearing from north in radians. |
| `client/src/ui/display.ts` | `bindDisplay` | Binds the DOM display and returns onReset, onBrightness and showHeading. |
| `client/vite.config.ts` | `default` (config) | Splits Three.js into a separately cacheable build asset. |

The browser entry point `client/src/main.ts` mounts the viewer and exports no symbols. Server and network exports are listed below.

## Solo transitions

The machine emits uppercase SessionState values. An invalid request throws in development and returns false without modifying state in production.

| From | Permitted targets |
| --- | --- |
| BOOT | MENU, ERROR |
| MENU | GARAGE, LOADING, ERROR |
| GARAGE | MENU, LOADING, ERROR |
| LOADING | COUNTDOWN, MENU, ERROR |
| COUNTDOWN | DRIVING at GO, PAUSED, LOADING, MENU, ERROR |
| DRIVING | PAUSED, RESULTS, LOADING, MENU, ERROR |
| PAUSED | Suspended COUNTDOWN or DRIVING only for resume, LOADING, MENU, ERROR |
| RESULTS | MENU, GARAGE, LOADING, ERROR |
| ERROR | BOOT, MENU |

A restart passes through LOADING and resets both timers. Countdown ticks carry secondsLeft values 3, 2, 1 and 0. Zero means GO. Driving input opens on tick 360. The elapsed clock starts counting on the next step. Hiding the tab pauses active solo play until manual resume.

## Vehicle simulation

| Path | Exports | Responsibility |
| --- | --- | --- |
| `client/src/sim/tuning.ts` | `VehicleTuning`, `DEFAULT_TUNING` | Numeric parameters in SI units and immutable defaults, including surface grip. |
| `client/src/sim/tires.ts` | `tireForces` | Resolves load transfer and combined tire forces separately at the front and rear axle. |
| `client/src/sim/vehicle.ts` | `VehicleSimState`, `createVehicleState`, `stepVehicle` | Creates or advances a vehicle with its own drift timer and handbrake recovery. |

Call `stepVehicle(state, input, world, tuning, dt, impact?)` once per fixed update while driving. It updates and returns the same object. Supply CONFIG.FIXED_DT in seconds and retain the whole returned state between ticks. Copy the state before stepping if interpolation needs a previous pose.

- A plain VehicleState is accepted. VehicleSimState adds optional driftSeconds and recoveryLeft, both in seconds. Include them in snapshots for deterministic replay. The factory starts stationary at the origin in gear 1.
- Negative gear selects reverse drive. Nonnegative gear selects forward drive. Braking opposes motion. Steering left in reverse gives negative yaw. Gear selection and engine speed belong to the caller.
- Drive and drag use absolute longitudinal speed. Each axle samples its own surface. The centre sample supplies height and gravitational acceleration from pitch and bank. The optional final gradeForce argument to tireForces includes the longitudinal component in brake limiting.
- Each integration substep resolves a 4.4 × 1.8 m oriented box against WorldQuery.collide. The optional impact callback receives a Contact and incoming normal speed in m/s. The session emits vehicle:collision for these impacts.
- The solver rotates the body velocity through each heading change. Below 3 m/s it blends the dynamic model with no-slip kinematics. Heading wraps to ±π and yaw rate is limited to ±3 rad/s.
- Slip is atan2(vy, |vx|). Drift requires more than 12° of absolute slip for 0.15 seconds, then persists until slip falls below 7°. The handbrake cuts rear lateral capacity to 45% and release restores it linearly over 0.35 seconds.
- Assist adds steering toward velocity only when the driver leaves room in that direction. Set counterSteerAssist to zero for unassisted steering.
- Pause freezes valid state. Reset takes priority and clears velocities, yaw rate, steering, rpm, slip, drift and recovery without changing pose or selected gear.

### Reproduce the asphalt drift

Start with vx = 20 m/s and all other factory defaults. Keep brake at zero and reset and pause false. Run at 120 Hz.

| Ticks | Steer | Throttle | Handbrake |
| --- | ---: | ---: | --- |
| 1–36 | +0.50 | 0.50 | On |
| 37–564 | −0.22 | 0.40 | Off |

The regression test checks ticks 85–564 for four continuous seconds of forward drift with counter-steer, positive yaw and slip between 12° and 45° in magnitude. It also checks a control run without the initial handbrake.

## Driving input

All paths below are relative to the project root. Shared InputState is unchanged.

| Path | Named exports |
| --- | --- |
| `client/src/input/controls.ts` | `FeelHooks`, `Device`, `Controls`, `Action`, `neutral`, `deadzone`, `steerCurve`, `PressBuffer`, `editing` |
| `client/src/input/keyboard.ts` | `Keyboard` |
| `client/src/input/gamepad.ts` | `Gamepads`, `PadSnapshot` |
| `client/src/input/touch.ts` | `TouchControls` |
| `client/src/input/InputManager.ts` | `InputManager` |

- Bind InputManager once with the touch root, a lifecycle signal and the session-enabled predicate. Poll once per animation frame, including pause, using the optional GameLoop target poll hook. The fixed update samples InputState with sample(dt). Time steps use seconds. PressBuffer timestamps use monotonic milliseconds.
- activeDevice identifies the last source to press or move a control. Its complete state wins. An idle poll, key release or steering decay cannot steal ownership. Changing source discards pending actions from the old source. Clear on blur, visibility changes, cancellation, editable focus and session changes. A held pad control must return to neutral after clearing.
- takeCamera() consumes a camera request separately. takePause() can consume pause before sampling so paused sessions can resume. A consumed action cannot fire again from sample(). Reset and pause are buffered for 100 ms.
- The frozen CONFIG in `shared/src/config.ts` also contains padDeadzone, steerExpo, keySteerAttack, keySteerRelease, touchRadius, pressBuffer and triggerDeadzone. Analog steering applies the signed exponent after deadzone rescaling on pad or radius normalization on touch. Keyboard steering uses linear attack and release.
- FeelHooks declares cameraImpulse(strength) and fovBoost(amount) for renderer implementations. Supply a normalized boost from 0 to 1. No effects are applied by the input adapters.
- bindCamera takes an optional enabled predicate for menu and garage navigation. WorldView.follow(x, z, heading, high, gate?) tracks the vehicle in either camera preset. Heading here is the clockwise bearing from north. The last argument selects the zero-based target gate.

## Tracks, contacts and recovery

| Definition path | Named exports | Responsibility |
| --- | --- | --- |
| `client/src/world/TrackData.ts` | `Point`, `ControlPoint`, `Pose`, `Section`, `Gate`, `Wall`, `Prop`, `Lot`, `TrackData` | Type definitions for the closed route, road cross sections, spawn, scenery and collision segments. |
| `client/src/world/spline.ts` | `catmullRom`, `sampleSpline`, `lateral` | Evaluate a wrapped point index, resample by arc length and offset a point across the banked road. |
| `client/src/world/tracks.ts` | `createTracks` | Returns fresh Harbor Yard, Falcon Pass and Pine Lot data in menu order. |
| `client/src/world/SpatialHash.ts` | `SpatialHash` | insert indexes all cells in the XZ bounds. query returns unique candidates for a point or rectangle. |
| `client/src/world/TrackWorld.ts` | `TrackWorld` | Implements WorldQuery. Exposes data and the exact road triangles for rendering. |
| `client/src/world/collision.ts` | `carBox`, `segmentContact`, `resolveWalls`, `ImpactHandler` | Construct the car footprint, clip a segment against the box, separate overlapping contacts and report impact speed. ImpactHandler is a callback type. |
| `client/src/world/TrackRun.ts` | `crossedGate`, `TrackRun` | Test swept directional crossings. Own the nextGate index, laps, elapsed time, last safe pose and recovery timers. |
| `client/src/render/geometry.ts` | `GeometryBatch`, `between`, `raised` | Batch shaded faces and compute points along or above a segment. |
| `client/src/render/courseMesh.ts` | `createCourseMesh` | Builds the course group and exposes setGate, brightness, light and lamps. The supplied DisposalBag owns the resources. |
| `client/src/render/highlands.ts` | `highlands` | Generates mountain scenery outside the rails from the road sections. |
| `client/src/render/coupe.ts` | `createCoupe`, `models`, `paints` | Builds a vehicle mesh from the configured footprint, with its nose along local −Z. |
| `client/src/ui/tracks.ts` | `bindTracks` | Connects menu selection and returns update(run, car) for target, distance, direction and lap count. |

Control points store elevation in y, full width in metres and bank in radians. Surface applies from a point to the next. TrackWorld samples triangle height and gradient on the road, then checks the optional level lot, then returns off-track grass. SurfaceSample.heading is optional. It orients pitch along the road and positive bank up toward the left. Without heading the vehicle axes define these directions.

The renderer and query share road vertices and wall endpoints. Rails follow the two road edges. Every container and tree trunk contributes four visible walls. Cones and checkpoint posts are markers. WorldView.setTrack replaces the owned course and returns the camera to its spawn. setGrid adjusts lane brightness on a course and grid brightness in FlatWorld.

Instantiate a TrackRun per start or restart. Call respawn(car) at the start. Each driving tick, save the previous XZ coordinates, step the car, then call update(previous, car, input, dt, score?). The optional score is the total banked before the crossing tick. The run accepts only the expected gate, with a forward crossing inside its width, positive body vx and a forward-facing car. A reset skips crossing detection and returns the car to the most recent accepted gate or spawn, stationary in first gear.

The track:checkpoint event carries a zero-based index and one-based lap. Crossing the last gate at the spawn completes the lap and emits track:finish with cumulative laps, elapsed driving seconds and the supplied score (default zero). The next target is gate zero if the mode continues. Ending a session manually grants no lap. Recovery emits vehicle:reset and preserves gate progress.

| Frozen CONFIG fields in `shared/src/config.ts` | Defaults |
| --- | --- |
| cellSize, sampleSpacing, checkpointExtra | 8 m, 2 m, 2 m added to the full road width |
| carLength, carWidth, collisionStep | 4.4 m, 1.8 m, 0.4 m maximum travel budget per substep including rotation |
| restitution, tangentialLoss | 0.2 normal rebound, 0.1 tangential speed loss |
| stuckSpeed, stuckSeconds, offTrackRespawn | Below 0.5 m/s with throttle for 3 continuous seconds, or 4 continuous seconds off track |

## Rendering and presentation

| Definition path | Named exports | Responsibility |
| --- | --- | --- |
| `client/src/render/motion.ts` | `arc`, `interpolate`, `BodyMotion` | Wrap angle differences, interpolate immutable inputs into a separate pose, and spring the body independently from wheel rotation. |
| `client/src/render/CameraRig.ts` | `CameraRig`, `rayFraction`, `ViewMode` | Position the camera and clip its ray to finite wall panels. Modes are menu, garage, chase, high, hood and results. |
| `client/src/render/Effects.ts` | `Effects`, `sliding` | Manage fixed GPU buffers and test rear slip and speed. |
| `client/src/render/QualityManager.ts` | `QualityManager`, `Quality` | Select auto, high, medium or low pixel density and particle detail. |
| `client/src/ui/garage.ts` | `bindGarage` | Bind body, paint, time, snow, graphics and motion controls. The fourth argument supplies SaveStore for body and paint. The fifth supplies the event bus for persistence. Returns sync for session transitions. |

WorldView.frame(previous, current, alpha, dt, gate, ghost?) reads two fixed snapshots. WorldView.animate(dt) advances visual time outside driving. snap(state, clear?) resets camera and springs, clears particles and breaks both trails. A true clear also removes past skidmarks. The application copies the reset state to the previous snapshot before rendering. Neither snapshot is mutated by the view.

WorldView.setCar takes zero-based model and paint indices. createCoupe accepts those indices after the resource owner and returns a mesh with animate(spin, steer, pitch, roll). The other view controls are setDaylight, setQuality, setReduced, setSnow and setMode. WorldView exposes contextLost, memory, ratio, mode and snow. Context loss pauses play, and restoration uploads resources on redraw. Resume requires user input.

WorldView.cameraImpulse and fovBoost accept normalized strengths. CONFIG sets chaseDistance 6.5 m, chaseHeight 2.4 m, kPos 6, kYaw 4 and velocityThreshold 3 m/s. Above the threshold the aim bisects heading and velocity. minFov and maxFov are 65° and 78°. maxShake is 0.15 m over shakeSeconds 0.3. maxPitch and maxRoll are 3° and 5° stored in radians. MAX_PIXEL_RATIO is 2. smokePool is 600, smokeSlip is 8° in radians, smokeSpeed is 5 m/s and skidSegments is 2,000 per rear tyre.

## Synthesized audio

| Definition path | Named exports | Responsibility |
| --- | --- | --- |
| `client/src/audio/AudioEngine.ts` | `AudioEngine` | Owns one lazy context and event subscriptions. Exposes activate, update, setHidden, levels, setVolume, setMuted and dispose. |
| `client/src/audio/Mixer.ts` | `Mixer` | Builds the reusable synthesis graph and gain buses. Methods are mix, drive, collision, countdown, uiClick and silence. |
| `client/src/audio/controls.ts` | `bindAudio` | Binds trusted gestures, mute, level sliders, visibility and UI clicks to a lifecycle signal. |
| `client/src/audio/settings.ts` | `Bus`, `AudioSettings`, `buses`, `readSettings`, `saveSettings` | Validate and persist normalized master, engine, tyre and ui levels and a muted flag under night-slide.audio.v1. |
| `client/src/audio/sound.ts` | `unit`, `engineHz`, `tyreSound`, `collisionLevel` | Clamp normalized values and map read-only telemetry to pitch and gain. |

AudioEngine(events, profile?) waits for activate from a gesture. With a profile the host persists audio changes through SaveStore. Without one it uses the standalone audio key. Call update(state, throttle, surface) during driving. state:changed, vehicle:reset and visibility changes silence ongoing sounds. vehicle:collision, countdown:tick and ui:click trigger envelopes. Changes emit settings:changed with an audio-prefixed key. Blocked storage leaves session controls operational.

The engine uses two oscillators and filtered noise. Positive vehicle RPM drives pitch. When RPM is unavailable, the audio layer estimates it from absolute longitudinal speed and throttle. Tyre noise depends on absolute slip and speed, with lower gain and a lower filter cutoff on snow. Collision strength uses the estimated normal impulse from mass, restitution and impactSpeed. The engine bus also carries impact sounds. The ui bus carries countdown and clicks.

CONFIG sets idleRpm 900, redlineRpm 7500, engineMinHz 40, engineMaxHz 200, screechStart 8° and screechFull 35° in radians, audioSmoothing 0.05 s, collisionVoices 4 and collisionCooldown 0.12 s. Oscillators, noise, filters, gains and collision voices are reused for the context lifetime.

## Scoring, modes and persistence

| Definition path | Named exports | Responsibility |
| --- | --- | --- |
| `client/src/game/ScoreSystem.ts` | `ScoreSystem` | Scores one run. Exposes fixedUpdate, banked, pending, multiplier, graceLeft, nearBonus, finish and dispose. |
| `client/src/game/NearMiss.ts` | `NearMiss`, `clearance` | Measure metres between a car footprint and a wall. update returns points on clean exit. reset abandons incomplete passes and retains cooldowns. |
| `client/src/game/GameSession.ts` | `GameSession` | Owns the current ScoreSystem and record eligibility. Exposes start, mode, score, elapsed, remaining, complete, fixedUpdate and dispose. |
| `client/src/game/progression.ts` | `modes`, `Mode`, `Bests`, `level`, `unlocks`, `isBetter` | Defines the mode list, its union type, per-track records, level, titles and comparison rule. |
| `client/src/game/SaveStore.ts` | `SAVE_KEY`, `StoragePort`, `Preferences`, `SaveData`, `SaveStore` | Takes a storage factory and optional legacy settings. Exposes data, status, configure, record, ghostFor, keepGhost and reset. |
| `client/src/ui/profile.ts` | `bindProfile` | Restores preferences and binds mode selection, HUD, results, warnings and confirmed data reset. The sixth argument supplies the event bus for changes. Returns render. |

Construct GameSession(events, save) once. During LOADING after respawn call start(world, mode, authority). Authority defaults to solo. Multiplayer skips local scoring and persistence. On each driving tick call GameSession.fixedUpdate(previous, car) after TrackRun.update. True requests RESULTS. The session consumes state:changed and track:finish. Neither pause nor countdown advances the clock. Restart retires the previous subscriptions.

- freeDrive allows unlimited laps and banks the chain on End run. The record is the highest banked run score.
- scoreAttack finishes after attackSeconds (120 s, 14,400 ticks). Include the last tick and bank the final chain. Ending early keeps prior banks without setting a record.
- timeTrial finishes on one ordered forward lap. The lowest positive elapsed time in seconds wins. Drift scoring is disabled.
- ScoreSystem(events, world, authority?) consumes vehicle:collision and vehicle:reset before fixedUpdate(previous, car). It emits drift:start and drift:end per scoring segment. score:banked carries whole points and the cumulative run total. score:lost carries whole points and collision or reset. Only increases in the owned run total credit the profile. Replaying a notification has no effect.

### Scoring fields in frozen CONFIG

| Fields | Rule |
| --- | --- |
| scoreMinAngle, scoreMaxAngle, scoreMinSpeed | Use absolute slip from 12° through 100° and total planar speed of at least 8 m/s. Integrate speed × angle / 30 × multiplier per second. |
| multiplierSeconds, maxMultiplier, chainGrace | Gain one multiplier step every 2 active seconds or on a slip sign switch before 1.5 s of inactivity. Cap at ×5. Bank once at grace expiry and discard fractional points. |
| nearDistance, nearPoints, nearCooldown | Award 100 unmultiplied pending points after clearing a wall within 1.2 m without touching. Shared rail panels or sides of one obstacle count together. Cooldown is 2 s per wall. TrackWorld.nearbyWalls(x, z, radius) supplies spatial hash candidates. |
| lossSpeed | A normal impact above 3 m/s or a reset discards the pending chain. |
| pointsPerLevel | Level is floor(sqrt(totalPoints / 5000)). Levels 0 through 3 grant permanent cosmetic titles. |

Both drift and near-miss points require on-track forward travel in a forward gear. The spin filter requires at least a quarter of the expected displacement for the tick and a speed-to-yaw-rate radius above 5 m. Straight travel passes the radius check.

### Save schema

The browser injects a localStorage factory into the DOM-free store. The key is `night-slide.save`. Version 2 contains settings (mode, display, car and audio), unlocks (title strings), totalPoints (nonnegative safe integer) and bests keyed by track name then mode. Version 1 accepts points or totalPoints and optional partial settings, unlocks and nested records. Migration writes on the next change. With no profile the host imports the existing standalone audio preferences.

The ready state allows writes after checking the original stored string. Corrupt, newer, changed and unavailable states keep subsequent changes in memory and trigger a warning. A confirmed menu reset explicitly replaces the profile with defaults. An unsuccessful write leaves the current session usable.

## Interface and localization

| Definition path | Named exports | Responsibility |
| --- | --- | --- |
| `client/src/ui/dictionary.ts` | `Word`, `t`, `translate` | Typed Polish and English keys, current text and safe DOM updates for data-word and data-label. |
| `client/src/ui/navigation.ts` | `bindNavigation` | Binds keyboard and focus handling once. Call sync after state changes and poll from the existing frame chain, including pause. |
| `client/src/ui/hud.ts` | `bindHud` | Subscribes to score, reset and state events with lifecycle cleanup. update(run, car) draws the route and markers and refreshes the instrument readout. |

Preferences in version 2 now accept optional language (pl or en) and assist (boolean). Existing saves default to Polish and enabled assist. UI adapters send settings:changed to the host. A confirmed reset sends ui:click with action confirm-reset. The host checks MENU before replacing data. No new GameEvents keys or StateMachine transitions are required.

HUD text and minimap update at 15 Hz. State transitions refresh immediately. Toasts use two seconds of presentation time. Navigation uses native buttons, selects, details and ranges. Arrow keys or D-pad move focus and adjust values. During driving Tab or D-pad focuses the race actions. Results focus Restart. Model 2 and paint 7 use zero-based indices and require level 1 unless equipped at load.

## Network contracts in the workspace

| Definition or re-export path | Named exports |
| --- | --- |
| `shared/src/network.ts` | `PROTOCOL_VERSION`, `courses`, `Course`, `Period`, `ControlFrame`, `PoseReport`, `CarPacket`, `RoomInfo`, `ClientMessage`, `NetError`, `ServerMessage` |
| `shared/src/index.ts` | `PROTOCOL_VERSION`, `courses`, `Course`, `Period`, `ControlFrame`, `PoseReport`, `CarPacket`, `RoomInfo`, `ClientMessage`, `NetError`, `ServerMessage` |
| `server/src/accounts.ts` | `Accounts`, `periodStart` |
| `server/src/drive.ts` | `Drive` |
| `server/src/rooms.ts` | `Rooms`, `Driver` |
| `server/src/server.ts` | `ServerOptions`, `startServer` |
| `server/src/validate.ts` | `parsePacket` |
| `client/src/net/NetworkClient.ts` | `NetworkClient` |
| `client/src/net/interpolation.ts` | `RemoteBuffer` |
| `client/src/net/labels.ts` | `label` |
| `client/src/net/lobby.ts` | `bindLobby` |
| `client/src/render/RemoteCars.ts` | `RemoteCars` |

The server launcher and privacy page export no symbols. Online free drive uses protocol version 1. Its six-tick input batches, server scoring and remote car interpolation are independent of solo ghost data. No ghost is sent over the network.

## Solo time trial ghosts

| Definition path | Named exports | Responsibility |
| --- | --- | --- |
| `client/src/game/Ghost.ts` | `GhostRun`, `GhostPose`, `GhostRecorder`, `sampleGhost`, `GHOST_HZ`, `GHOST_MAX_TICKS`, `GHOST_STEP`, `GHOST_STRIDE` | Record 20 Hz samples on fixed ticks and interpolate into a caller-owned output. |
| `client/src/game/ghostCodec.ts` | `GHOST_VERSION`, `GHOST_MAX_BYTES`, `ghostKey`, `encodeGhost`, `decodeGhost` | Validate the version, track, size, duration, fields and checksum. Encode and decode signed 16-bit words. |
| `client/src/render/GhostCar.ts` | `GhostCar` | Owns one scene group. load selects the recorded vehicle model. update consumes a read-only pose. dispose releases all resources. |

GameSession.start prepares playback and recording only for solo timeTrial. The host checks restartRequested after TrackRun.update to restart on recovery. ghostModel selects the mesh, ghostSeconds supplies the HUD time and ghostResult distinguishes saved, temporary, skipped and over-limit results. ghostPose(alpha) reuses the same pose and samples the player render instant at max(0, drivingTicks − 1 + alpha). WorldView.ghost never enters collision, scoring or effects queries.

GhostRecorder starts at spawn. fixedUpdate captures every sixth 120 Hz tick. finish appends the crossing pose when the last interval is short. sampleGhost(run, tick, out) uses fractional ticks, the real final interval and shortest-arc yaw. The eight signed words store X in 2 cm units, Y in cm, Z in 2 cm units, yaw, pitch, roll and steering in 0.0001 radians and wheel rotation in 0.001 radians modulo four turns.

Version 1 uses the key `night-slide.ghost.<track name>` and JSON fields version, hz, track, model, ticks, data and checksum. Data is big-endian Base64url without padding. A 32-bit checksum detects accidental damage. The maximum is 72,000 driving ticks, 12,001 samples and 262,144 ASCII bytes per track including metadata. Validate size before parsing and the exact sample count before allocating the playback array.

SaveStore.ghostFor(track) loads a valid run. keepGhost(run) compares the time with the profile best and existing ghost before writing a separate key. Unreadable, incompatible or concurrently changed data is protected. Storage exceptions fall back to memory. StoragePort optionally supports removeItem for confirmed profile reset.

## Audit and deployment

| Definition or re-export path | Named export | Responsibility |
| --- | --- | --- |
| `shared/src/replies.ts` | `parseReply` | Decode a bounded UTF-8 server message and check required fields, enums, list limits and numeric ranges before use. Return undefined on invalid input. |
| `shared/src/index.ts` | `parseReply` | Shared package re-export. Protocol version remains 1. |
| `server/src/options.ts` | `serverOptions` | Read environment variables into ServerOptions and check production origin, key and listener settings. |
| `server/src/site.ts` | `createSite` | Load built static files once and return the GET and HEAD request handler including /healthz. |
| `client/workerPlugin.ts` | `workerPlugin` | Emit a versioned offline worker with the two HTML pages, icon and all built assets. |

ServerOptions adds optional host, trustProxy and site. startServer shares its HTTP listener with ws. The default host is 127.0.0.1. Without a site the HTTP endpoint responds with 426. close is idempotent and waits for pending account operations before closing SQLite. The production entry point and client/offline/worker.ts export no symbols.

SpatialHash.at(x, z) returns a borrowed read-only bucket in insertion order. Use query for an independent deduplicated set spanning multiple cells. TrackWorld uses at for point sampling. No handling constants or simulation timing changed.

NetworkClient.disconnect accepts invalid, rate and timeout reasons in addition to the prior reasons. A freeze releases an online room or pauses a solo run. Orientation changes clear input. The production service worker stores only generated static assets using the night-slide-static- cache prefix. Offline play never queues account or room requests.

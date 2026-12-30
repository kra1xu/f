# NIGHT SLIDE engineering rules

## Scope and stack

- Create original names, maps, models and art. Use no real car brands or material copied from games.
- Use strict TypeScript, Vite, WebGL2 through Three.js, DOM/CSS and Vitest. Use no React or physics engine.
- Use Node LTS. Keep the server as an npm workspace. WebSockets via ws and SQLite belong to a later milestone.
- Verify exact releases before pinning. Keep package.json, package-lock.json and .nvmrc consistent.
- Supply complete runnable files with explicit imports and exports. Keep every file under 300 lines.
- No placeholders, omitted code, unfinished markers, ellipses, explicit `any`, cyclic dependencies or mutable global singletons.
- Inspect existing files and exports before using them. Ask for missing referenced source. If output space runs short, finish the current file and list remaining work.
- Update CONTRACTS.md with every new, renamed, moved or removed export. End delivery with “Files Changed / Contracts”, including files, exports, checks run and unverified items.

## Workspaces and dependency direction

- `shared/src` owns the contracts, configuration, event bus and PRNG. Import them through `@night-slide/shared`. Keep shared independent of client and server.
- `client/src` contains core, sim, input, world, render, audio, game, ui and net. Compose instances at the application entry point.
- Dependencies point inward from render/audio/ui to sim/world/game to shared. Outer layers can consume shared directly. Keep each graph acyclic.
- Never import Three.js, use DOM APIs or call Math.random in sim, world or game. Use per-instance seeded generators. Keep view geometry separate from physical queries.
- Scope listeners, random streams and GPU resources to owners. Unsubscribe and dispose them on teardown.
- `server/` can depend on shared. Keep browser code out of the server.

## Coordinate and simulation contract

Use metres, seconds and radians. Y points up. Heading ψ increases counterclockwise from +X.

- Forward is `(cos ψ, 0, -sin ψ)`. Left is `(-sin ψ, 0, -cos ψ)`.
- Body velocity vx is forward, vy is left. Positive steering turns left.
- InputState has numeric steer in [-1, 1], throttle and brake in [0, 1], plus boolean handbrake, reset and pause.
- VehicleState has numeric x, y, z, psi, vx, vy, yawRate, steerAngle, rpm, gear and slipAngle, plus boolean drifting.
- SurfaceId is one of asphalt, wet, snow or grass.
- WorldQuery.sample(x, z) returns height, pitch, bank, surface and onTrack. The first three are numeric, surface is a SurfaceId and onTrack is boolean.
- WorldQuery.collide(box) returns Contact[]. A centred OrientedBox has x, z, psi, halfLength along forward and halfWidth along left.
- Contact contains outward unit normal nx and nz, penetration depth and world point px and pz.
- System has optional fixedUpdate(dt) and update(dt, alpha), with required dispose(). All return void. Alpha is the interpolation fraction.
- Keep one frozen CONFIG. FIXED_DT is 1/120 s and MAX_FRAME_DT is 0.25 s. Clamp elapsed time before fixed steps. The static viewer draws on demand.
- FlatWorld is unbounded on-track asphalt at zero height, pitch and bank, with no barrier contacts.

## Event contract

Use a typed EventBus per owner. The default map is GameEvents. on(name, listener) returns an idempotent unsubscribe function. emit(name, payload) invokes a snapshot synchronously in registration order. A repeated registration has its own lifetime.

| Event | Payload fields |
| --- | --- |
| state:changed | previous and current GameState |
| countdown:tick | secondsLeft |
| vehicle:collision | contact and impactSpeed |
| vehicle:reset | x, y, z and psi |
| track:checkpoint | index, lap and elapsed |
| track:finish | laps, elapsed and score |
| drift:start | slipAngle, speed and surface |
| drift:end | duration and distance |
| score:banked | points and total |
| score:lost | points and reason |
| settings:changed | key and value |
| ui:click | action |

The exact payload types live in `shared/src/events.ts`. Preserve the type relationship between a name and its payload.

## Acceptance

Run `npm install`, `npm run dev`, `npm run build` and `npm test` from the root. Check the browser console, WebGL2 rendering, resize and controls. Keep the build free of type errors and tests covering unsubscribe and repeatable PRNG sequences.

## Session ownership

- Keep one GameLoop and one animation frame chain per mounted page. Restart resets timing and reuses the same listeners, renderer and loop.
- Clamp frame time to MAX_FRAME_DT. After MAX_SUB_STEPS (8), discard the remaining accumulator. Pass the fractional step to render as alpha.
- Use fixed ticks for all game time, including COUNTDOWN_SECONDS (3). Never schedule gameplay with browser timers.
- Gate gameplay input through StateMachine.acceptsInput. Use the transition table in CONTRACTS.md. Remember the suspended state, freeze timers during pause and reset the frame timestamp on resume.
- Auto-pause solo countdown and driving on hidden visibility. Require explicit resume.
- Own listeners through DisposalBag.signal and register unsubscribe functions and GPU resources with DisposalBag.own.

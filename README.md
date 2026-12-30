# NIGHT SLIDE

An original WebGL2 drifting game with three solo courses. The roads, scenery, audio and cars are generated locally. A fixed 120 Hz vehicle model handles tire grip, gradients, banking and wall impacts.

| Course | Length | Gates | Driving conditions |
| --- | ---: | ---: | --- |
| Harbor Yard | 441 m | 8 | Open asphalt yard with cones and cargo containers |
| Falcon Pass | 2.67 km | 13 | Banked mountain road with about 81 m of elevation change and continuous rails |
| Pine Lot | 688 m | 8 | Snow-covered practice lot and forest loop |

## Run locally

Use Node.js 24.24.0 LTS and npm 11.21.3. From the directory containing this file, run the following commands.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite in a WebGL2 browser. Use Ctrl+C to stop the server. The local launcher starts the game and its loopback WebSocket service together. SQLite and the local recovery key are created automatically. No remote service is required for solo play.

| Action | Controls |
| --- | --- |
| Choose a course | Use the arrows beside the track number in the menu. |
| Choose a car | Open Garage for three original bodies and eight paints. Drag to orbit and scroll or pinch to zoom. |
| Mute or unmute | Press M or select the speaker. Settings → Audio levels adjusts master, engine, tyres and interface. |
| Start a session | Select Start solo. Input opens at GO after three simulation seconds. |
| Pause or resume | Press Escape, P or use the session controls. Returning from a hidden tab requires manual resume. |
| Restart | Select Restart to begin a fresh countdown. |
| End a run | Select End run to see elapsed simulation time, then Menu or Restart. |
| Menu orbit | Drag with a mouse or one finger |
| Menu zoom | Scroll, pinch or press + and − |
| Menu camera reset | Press R, click Reset view or tap the compass |
| Adjust lane brightness and display | Open the sliders button |
| Toggle fullscreen | Use the corner frame button where supported |

## Language and navigation

The first launch uses Polish. Choose **EN** at the top to switch to English or **PL** to return. Your language and counter-steering assist setting persist with your other preferences. The two selectors in the main menu choose mode and time of day. **Ustawienia / Settings** includes controls help and the audio mixer.

| Action | Keyboard | Standard controller |
| --- | --- | --- |
| Move focus in menus | ↑ / ↓ or Tab | D-pad or left stick up / down |
| Change a selection or slider | ← / → | D-pad left / right |
| Confirm or toggle | Enter or Space | A |
| Back | Esc | B |
| Focus the race buttons while driving | Tab | D-pad |
| Restart on results | Enter | A |

Touch the visible buttons to perform the same actions. During a race, select End run for results or pause to return to the menu. The pink map arrow shows your position and heading, and the turquoise dot marks the next gate. The HUD reads the actual simulation gear. The current vehicle model uses a single forward gear.

## Sound and graphics

Audio starts on a user gesture. Web Audio synthesizes the engine, tyre noise, collisions, countdown and controls. The browser saves mute and the four levels locally when storage is available. The game runs silently if audio is blocked or missing.

Select the sliders icon for counter-steering assist, falling snow, graphics quality and reduced motion. Falling snow is visual. Surface grip and tyre sound follow the track material. Auto starts at lower resolution on phones and adjusts detail based on frame rate. Reduced motion disables shake, speed-based FOV changes and the results orbit, and softens body motion. If WebGL is interrupted, wait for the display to return and select Resume.

## Driving after GO

| Action | Keyboard | Standard gamepad | Touch |
| --- | --- | --- | --- |
| Steer | A / D or left / right | Left stick X | Slide horizontally in the left zone |
| Accelerate | W or up | Right trigger | Gas |
| Brake | S or down | Left trigger | Brake |
| Handbrake | Space | Bottom face button (0) | Handbrake |
| Respawn | R | Top face button (3) | Reset |
| Cycle chase, hood and high views | C | Left face button (2) | Camera |
| Pause or resume | Escape or P | Start (9) | Pause or Resume |

The latest active device controls the vehicle. Release held pad controls after a pause. Touch supports independent fingers for steering and pedals.

Follow the arrow to the turquoise gate. Cross each gate forward in order and return through the start line to complete a lap. The entire marked lot is drivable on Harbor Yard and Pine Lot. Cones and gate posts are visual markers. Rails, containers and tree trunks are solid.

In free drive and score attack, reset puts the car at rest facing forward at the last accepted gate or the course start. In time trial it restarts the lap from the starting line. Recovery also triggers after four continuous seconds off track or three seconds under 0.5 m/s with throttle applied. Restart discards the current chain and starts a fresh countdown on the selected course. Points already banked stay in your profile.

North is −Z in the viewer. Camera bearing is separate from vehicle heading.

## Check the project

```sh
npm test
npm run build
npm run preview
```

The build type-checks shared, the DOM-free domain, client and tests before writing the browser bundle to `client/dist`. Preview serves that bundle locally. Use `npm run typecheck` to check types alone.

See [AGENTS.md](AGENTS.md) for engineering rules and [CONTRACTS.md](CONTRACTS.md) for every export. The browser and server share the protocol and vehicle rules.

## Modes and progress

Choose a mode in the main menu before starting. The menu shows your level, title, lifetime points and personal best on the selected course.

| Mode | Goal |
| --- | --- |
| Free drive | Bank as many points as you like. End run banks the last chain. |
| Score attack | Earn the highest score in 120 seconds of driving. The final chain banks at the buzzer. |
| Time trial | Complete one lap through the gates in order. The shortest time wins. |

In scoring modes, drift forward on the course at 8 m/s or faster with 12° to 100° of slip. Maintain the drift for two seconds or switch direction inside the 1.5-second grace period to raise the multiplier, up to ×5. The bar under the pending score shows the time left to extend the chain. Let it empty to bank. Pass within 1.2 m of a wall without contact for 100 extra points. Resetting or hitting a wall above 3 m/s normal speed loses the unbanked chain.

Pause freezes every gameplay timer. Ending a timed mode early leaves its record unchanged. Banked points unlock titles at 5,000, 20,000 and 45,000 points. Level 1 unlocks the Vesper 8 and Carbon paint. A previously equipped choice remains usable when loading an older profile.

Solo progress, ghosts and preferences stay in this browser on the same origin. When the game warns that changes are temporary, the stored profile may be unreadable, newer, changed in another tab or unavailable. Reload after resolving the issue. To deliberately replace the profile with defaults, go to the main menu, open Settings and confirm **Reset saved data**.


## Racing your best lap

Choose **Próba czasowa / Time trial** and finish a lap through the gates in order. The next attempt shows your best recorded run as a translucent turquoise car. Its time appears in the HUD. The ghost follows the original racing line and cannot hit you. It disappears after its finish time.

Pause freezes the replay. Reset, automatic recovery and Restart return both cars to the starting line with a fresh countdown. Ending a trial early leaves the previous replay intact. Each course has one local ghost. A faster completed lap replaces it. Online rooms, free drive and score attack do not use ghosts.

Each ghost is limited to 10 minutes and 256 KiB of serialized data. Longer trials still count for time records. If storage is unavailable or the existing ghost cannot be read safely, a new eligible recording stays in memory for the session. Reset saved data clears local ghosts along with the solo profile.

## Playing online and offline

Open **Online** and choose guest play or sign in. New accounts receive a single-use recovery code. Save the code before closing the panel. Recovery sets a new password and issues a new code. Deleting the account requires the current password and removes its online points. See [the privacy page](client/privacy.html) in the running app at `/privacy.html?en`.

Each track has one permanent 30-player room. Player rooms hold eight including the host. A private room uses a six-character invitation and stays out of the list. Leaving as host closes the room. Sleep and disconnect remove the car. Reconnect and explicitly rejoin to play again. Rankings use server-banked points from accounts, with UTC weeks beginning Monday, calendar months, all-time totals and track filters. Guest scores last for the run.

Solo play works without a room connection. To reload offline, visit the production site online in a browser with service workers and storage enabled. Let the worker activate before going offline. The build caches the game, privacy page and their static resources. The cache excludes accounts, health checks and network traffic. A first visit needs connectivity. Clearing site storage also removes the cache, saves and ghosts. Close all game tabs after an update and reopen to use the next complete cached build.

## Run the production bundle locally

Use a fresh checkout with Node 24.24.0, npm 11.21.3 and a POSIX shell. Use the same recovery key for the life of each database. The commands below create a key only when the project has no local environment file.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
if [ ! -e .env ]; then
  node -e "require('node:fs').writeFileSync('.env','RECOVERY_KEY='+require('node:crypto').randomBytes(32).toString('hex')+'\\n',{flag:'wx',mode:0o600})"
fi
ORIGINS=http://127.0.0.1:8787 npm start
```

Open [the local build](http://127.0.0.1:8787/). The server reads the built assets once on startup, serves HTTP and WebSocket upgrades on port 8787 and stores SQLite in `.data/night.sqlite`. Restart after rebuilding. In another terminal run `curl -fsS http://127.0.0.1:8787/healthz` and expect `ok`.

The dev and preview commands use Vite plus the local WebSocket service. `npm run server` runs the socket service alone. `npm run build` checks the server and worker types as well as the client, domain, shared code and tests. The build writes `client/dist` and `server/dist/main.js`.

## Deployment and verification

- [DEPLOYMENT.md](DEPLOYMENT.md) covers Docker, HTTPS and WSS, persistent storage, checks, updates and rollback.
- [AUDIT.md](AUDIT.md) records the measurements, changes, operational limits and remaining risks.
- [REGRESSION.md](REGRESSION.md) gives the steps, expected behavior, observed results and untested cases.

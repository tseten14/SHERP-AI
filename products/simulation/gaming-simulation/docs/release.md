# Gaming Simulation on the personal Mac

## What ships

SherpAI serves an authenticated, route-split launcher at `/gaming-simulation`. Its workspace entry sits between Driving Simulation and World Simulation. In the local list, Explore Map follows Real Estate so the first four entries match the requested order. The controller uses the existing icon, link and theme components. The existing World Simulation still owns `/maps/gaming-simulation` and the embedded `/gaming-simulation/index.html`. Only that embedded engine's subtree needs the older WebAssembly policy.

The repository contains source, tests, six original concepts in three sizes and a synthetic test-track image. The game engine, real-world content and three city gallery images live on the owner's SSD. Set `SHERPAI_GAME_DATA` to an absolute private directory, or use the default below. The earlier phase hashes in the reports identify local development revisions. The published branch starts from the integrated source snapshot to keep city imagery out of public history.

| Purpose | Local location |
| --- | --- |
| Engine and authoring environments | `tools/Godot.app`, `envs/`, `sources/` |
| Model inputs, weights and intermediate outputs | `models/`, `model-tests/`, `art/` |
| Blender scenes, street reference, imagery, elevation and credits | `ann-arbor/art/`, `ann-arbor/raw/`, `ann-arbor/terrain/`, `ann-arbor/credits/` |
| Mesh and texture intermediates | `ann-arbor/chunks/`, `ann-arbor/optimized/`, `ann-arbor/materials/` |
| City and gameplay manifests | `ann-arbor/world.json`, `views.json`, `network.json`, `furniture.json`, `free-roam.json` |
| Packed city resources | `ann-arbor/native/city-<sha256>.pck` |
| Vehicles, rigged characters, clips, lane graph, audio and navigation | Selected `ann-arbor/roam-*/` directory |
| Optional signed-in gallery | `gallery/ann-arbor.webp`, `gallery/free-roam-drive.webp`, `gallery/free-roam-cabin.webp` |
| Test and comparison evidence | `profiles/`, `ann-arbor/free-roam-qa/` |

The [full-city installation](full-city.md) supersedes the pilot measurements below. The original pilot city pack was 45,259,328 bytes. The 102 checksummed gameplay files total 8,336,633 bytes. The build also reads local metadata. The working city including intermediates and review media occupied about 1.8 GiB. Budget 4 GiB for replacement builds before adding tools or weights. Prepared gameplay needs no AI, model loading, CDN, external account service or external map provider. A private offline folder and ZIP are available on the prepared Mac. Public distribution remains disabled.

## Start and verify

Use the [host setup](../../../../docs/DEVELOPER_GUIDE.md) and a local SQLite account store. The integrated host embeds the launcher in `npm run dev`. To stage the production Next.js build separately on the prepared Mac, use the following commands at the repo root with test ports free. The build must use the same Analysis switch as the host. Keep the hostname on loopback.

```sh
export SHERPAI_ENABLE_ANALYSIS=1 MAP_ENABLE_CV=0 MAP_RECORD_RUNS=0
npm run build
npm run dev -- --game-only --port 3267
```

In a second terminal at the repository root, run the website.

```sh
SHERPAI_ENABLE_ANALYSIS=1 npm run start --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3273
```

Open [the local preview](http://127.0.0.1:3273/gaming-simulation). Sign in, select a vehicle and graphics preset and click **Play here**. Use **Launch Game** for a separate native window. The primary desktop target is macOS on Apple Silicon with Godot 4.8 and Metal. A mobile browser can inspect the page and controls. It cannot launch this Mac game. For first-time authoring, follow the [world pipeline](ann-arbor.md), [model evaluation](model-evaluation.md) and [vehicle workflow](free-roam.md). Review available space and licenses before acquiring new data. On an already-prepared Mac with a pre-checksum catalog, close the game and run the following once from the product directory.

```sh
D="${SHERPAI_GAME_DATA:-$HOME/Library/Application Support/SherpAI/Gaming Simulation}"
"$D/envs/world/bin/python" worldbuild/free_roam.py
```

## Startup, streaming and exit

The page reads installation state. Only an explicit POST starts Godot. The host checks the pack hash and all gameplay resource digests by streaming the files, then launches the selected scene with fixed argument choices. This integrity pass reads the compressed pack sequentially without instantiating all city geometry. Both the world and gameplay catalog must remain unchanged during verification. The bake writes a fresh directory and publishes the matching catalog last by rename. Keep previous matched packs and catalogs until acceptance. Never regenerate assets during play.

**Play here** starts the same Free Roam scene in a minimized Metal process. The scene draws a 1280 × 720 viewport and compresses each completed image in a worker. The same-origin browser canvas decodes the newest frame. Fullscreen enlarges that image. Sound comes from the local game, so use the player’s mute button. The native window remains the higher-resolution option. Neither mode needs external access for gameplay.

The start response grants one random tab credential for the frame and control POSTs. Session storage allows a reload. Credentials stay out of URLs and status responses. A second one-time secret pairs Godot with an ephemeral listener bound to 127.0.0.1. The browser never connects directly to that listener. The launcher bounds frame sizes, discards stale images under pressure and validates batches of keyboard, pointer and session controls. Only the view and inputs travel across loopback. Geometry, audio and textures stay in the local runtime. The browser and game share no files. Blur releases held controls and pauses the drive. Closing the player connection allows eight seconds for a reload before shutdown. **Exit game** closes immediately.

The native child reports engine, vehicle, world, playable, paused and exit events. The website displays these stages and polls only while visible. The first frame timestamp measures the first observed frame after scene startup. The playable event additionally requires the spawn to be active and at least three wheels in contact. A 90-second watchdog covers native startup. The browser cancels an in-progress native start on request. The user can switch workspaces without creating a second native game. A per-data-root lock tracks the actual child PID across loopback servers. An abandoned owner is reaped if the process no longer exists.

The 160 m grid prioritizes the current cell, the surrounding ring and a cell ahead of travel. Far scenes fill the outer ring. Three asynchronous resource reads can be pending. Replacement LODs retain a visible predecessor until the new scene arrives. A failed read gets one retry. Persistent failures stop play, and the user can repair files locally and relaunch. The [geographic pipeline](ann-arbor.md) describes imagery, meshoptimizer and instancing. The [driving guide](free-roam.md) covers the Jolt car, lane rules, navigation tiles, actors, materials and audio. The [rendering audit](gameplay-quality.md) records nine scenario profiles, viewport timing and open visual issues.

Focus loss pauses an interactive game. F11 switches display mode. Esc opens the native menu. Exit stops audio, drains pending reads and terminates the process, releasing physics, rendering, input and GPU resources. The launcher removes ownership on child close. Website navigation aborts pending browser requests and cleans up listeners and timers. A closed tab leaves the independent native window available. Use **Exit to SherpAI** in that window. Preferences use an atomic write to Godot's private `user://free-roam.cfg`. Invalid ranges and duplicate key bindings fall back to safe defaults. The launch page reads only vehicle and graphics. The Liberty pack uses `user://liberty.cfg`. Browser acceptance runs redirect preferences to a disposable home.

## Trust boundaries and release policy

* The main website enforces the existing session gate. The optional standalone game-only service is a private loopback tool without a separate login. Anyone able to run local processes as a trusted desktop user can use it. Never expose, forward or tunnel its port. The launch API binds to loopback, checks host and same-origin requests, accepts empty POSTs only and restricts mode, vehicle, graphics, theme and action to fixed options. Cross-site POSTs fail. No CORS wildcard, arbitrary executable names, user paths, uploads, model prompts or Blender commands are accepted.
* The launcher limits new starts to 12 per minute per server. Only one session may claim a given data root. The child receives a minimal environment. The response selects specific JSON fields from bounded native events. Error text omits local paths. No outbound analytics are required. Check local server logs, native errors and lock ownership if startup fails. Keep diagnostic files and account state private.
* Captures require a signed-in loopback session, an allowlisted filename, a regular file under 2 MB and a WebP signature. Cache validation is private. Concepts belong to the game route. Ordinary workspaces do not fetch its artwork or instantiate game workers.
* The SSD, executable, pack, bake tools and catalog writer are trusted. Hashes detect corruption and mismatched versions. A malicious user who can rewrite local code or both manifest and assets remains outside this protection. Never mount untrusted Godot packs. Keep model checkpoints and code-executing Blender MCP in a separate offline authoring environment. See the [tool matrix](tool-matrix.md) and [rights inventory](license-manifest.md).
* Existing hosted SherpAI uses Vercel. Vercel builds, nonlocal public origins and `SHERPAI_DISABLE_GAME=1` builds omit the entry. Non-loopback requests to launcher and bridge are rejected. No game release is served there. The production deployment and private game data must remain separate.

## Acceptance procedure

From the repository root with normal local test credentials and the browser dependencies prepared, run the website checks. Product tests use the product lockfile. The repository CI shards the browser suite and allows one retry.

```sh
export SHERPAI_ENABLE_ANALYSIS=1 MAP_ENABLE_CV=0 MAP_RECORD_RUNS=0
npm run docs:check
npm run lint --workspace=@sherpai/web -- --max-warnings=0
node --test apps/web/src/lib/*.test.mjs scripts/*.test.mjs
npm run typecheck
npm run build
node --test scripts/check-account-outage.mjs
node apps/web/scripts/legacy-crossings.mjs --check
npm run test:e2e -- --workers=4 --retries=1 --reporter=line
npm audit
npm audit --prefix products/simulation/gaming-simulation
gitleaks git --log-opts="origin/main..HEAD" --redact=100 --no-banner .
git diff --check origin/main...HEAD
```

From `products/simulation/gaming-simulation`, use the prepared GIS environment. The macOS sandbox rejects external IP connections and preserves loopback. Run one renderer test at a time for comparable timing. Allow the graphical tests to finish before taking over the native window.

```sh
D="${SHERPAI_GAME_DATA:-$HOME/Library/Application Support/SherpAI/Gaming Simulation}"
G="$D/tools/Godot.app/Contents/MacOS/Godot"
npm ci
npm test
python3 tests/inspect_materials.py
"$D/envs/world/bin/python" worldbuild/test_world.py -v
"$D/envs/world/bin/python" worldbuild/coverage.py
/usr/bin/sandbox-exec -f tests/offline.sb "$G" --headless --path native --script ../tests/roam_physics.gd
for check in network nav traffic preferences congestion; do
  /usr/bin/sandbox-exec -f tests/offline.sb "$G" --headless --path native --fixed-fps 60 --script "../tests/roam_$check.gd" || exit 1
done
/usr/bin/sandbox-exec -f tests/offline.sb "$G" --headless --path native --script ../tests/roam_lifecycle.gd
/usr/bin/sandbox-exec -f tests/offline.sb python3 tests/offline.py
/usr/bin/sandbox-exec -f tests/offline.sb python3 tests/offline.py --city
/usr/bin/sandbox-exec -f tests/offline.sb python3 tests/offline.py --roam
/usr/bin/sandbox-exec -f tests/offline.sb python3 tests/site_native.py
```

The final command provisions disposable local credentials, a scratch copy of the manifests and two ephemeral loopback listeners. Headless Chromium exercises both a separate Metal window and an in-page drive. Both run with the Dummy audio driver. Pass `--web-only` to check just the in-page drive. This test verifies a changing canvas, real vehicle movement, camera input, fullscreen, pause, a scaled click on Resume, mute across reload and a clean exit. Set `SHERPAI_WEB_CAPTURES` to a private directory outside Git for optional screenshots. A test-only runner selects scripted input and logs child memory, first render and playable timing. One continuous drive checks flows 1–3 including pause, resume, graphics, camera, reset, multiple cells, signals and pedestrians. Separate tests exercise Driving and World with a live game, corrupt a copied checksum and retry, then repeat startup and exit three times. A release review also needs before-and-after navigation screenshots, remote request counts, WebKit checks and confirmation that the chosen release target has rights to the assets.

## Release checklist and rollback

1. Check the exact revision, build, host and game suites, secret scan, dependency audit, artifact list, gallery access, navigation order and standard browser policy. Inspect the coverage map and street captures for blocking geometry, traffic or rendering faults.
2. Verify a complete offline drive, launch cancellation, red signals, crossing actors, animation, audio, chunk turnover, settings and repeated process cleanup. Record typical and slow startup alongside frame intervals and peak process memory. Record untested physical devices separately.
3. Leave the pull request in draft until review. Obtain explicit approval before merging or changing production. A website code release must still keep the game local. Resolve all distribution restrictions before considering any separate public game release.
4. For immediate local shutdown exit the game, stop its dedicated sidecar and restart the host with `SHERPAI_DISABLE_GAME=1`. Set the same variable during rebuild to remove the navigation link. Keep a backup of the matching world and gameplay manifests, data directory and pack. Restore them together with the game stopped if a bake fails.
5. If an approved website release fails, stop rollout. With authorization, restore the previous ready Vercel deployment and revert the offending code on a review branch. Verify sign-in, map, Driving, World and Real Estate, confirm hosted game endpoints remain disabled, then rerun acceptance. Preserve previous deployments and branch history.

## Another city

Start a separate private data root. Estimate raw, intermediate, optimized, active and backup sizes from a small pilot. Verify licenses and pin source revisions. Replace the Ann Arbor bounds, UTM zone, projection, datum and local origin in the acquisition and terrain configuration. Update the fixed city directory name, launcher validation, UI labels and credits together. Regenerate roads and paths with turn restrictions, widths, sidewalk crossings, elevation seams and footprint holes. Match reviewed local imagery, street assets, vegetation and landmarks to the new terrain. Rebuild the cell grid, navigation, spawn lanes and camera routes. Choose new known intersections and street views for tests. Inspect cross-cell collisions and signals, compare pack and memory budgets and repeat the full offline procedure before expanding the boundary.

## Integration evidence on 15 December 2026

The Apple M5 Pro test host ran Godot 4.8 Forward+ with Metal. With external IP connections denied, the city traversal crossed 1,314 m and visited 79 cells with a 25-cell peak and no waiting frames. The separate 43-second High run at a 1920 × 1080 render size drove 245.57 m across two physical cells, completed 74 traffic lane segments, logged 13 pedestrian arrivals and advanced 28,878 animation ticks. All seven audio tracks initialized. The application frame interval was 7.04 ms at the median and 8.45 ms at p95. The pre-integration drive measured 8.56 and 10.95 ms. These observations include window scheduling and do not establish a causal speedup.

The final browser recheck passed all four scenarios covering six workflows. The sedan drove 255.05 m, observed seven stopped cars at red and one crossing, changed graphics and camera, reset, toggled fullscreen and returned through the pause menu. The SUV remained the sole runtime through navigation to Driving and World and a reload. An invalid sedan digest blocked launch. Repairing the temporary manifest allowed a pickup launch. Three repeat sedan sessions reached playable 1.17–1.25 s after the click, including the test wrapper. Peak child RSS was 526–528 MB decimal and each process exited. Earlier under concurrent load one launch took 14.39 s. Startup latency can vary considerably. The wrapper captures resident memory separately from GPU allocation.

The isolated high-DPI launcher check measured 2,105,872 transfer bytes on first visit and 228,057 on each repeat, including site scripts and artwork. It issued no external requests. Gameplay and streamed chunks transferred zero network bytes. The local gallery serves three optional city captures, so sizes vary with the installation and viewport. The browser never fetches native scene packs.

The accelerated, fixed-step physics probe sometimes logged a Jolt job-capacity warning under concurrent test load. All assertions passed. Normal-paced headless replay produced the same ride height, speed, braking distance and wall stop without the warning. Use the paced command above for release validation. The 16-car test had no simultaneous fleet standstill, although an individual car at a terminal lane waited 104 seconds. Physical controller ergonomics, actual speaker output and input-to-display latency remain unmeasured. Headless Chromium and WebKit checks do not certify the installed Chrome or Safari applications.

## Installed Free Roam web player • 15 December 2026

The private ZIP contains 3,568 geographic cells. On the M5 Pro, the verified 749,783,590-byte download passed checksum validation, extraction and installation into a fresh home. The first package lacked the continuous city test route. The replacement includes it and passed all three network-denied tests.

| Check | Observed result |
| --- | --- |
| Track, 800 × 450 | 6 distinct chunks, 4 resident at peak, 8.34 ms median and 9.06 ms p95 frame interval |
| City, 800 × 450 | 10 viewpoints, 1,314 m continuous traversal, 91 chunks visited, 25 peak, zero waiting frames |
| Separate Free Roam, High, 1920 × 1080 | 276.65 m, 62 traffic lane completions, 17 pedestrian arrivals, 32,184 animation ticks, seven audio tracks, 6.98 ms median and 8.24 ms p95 application interval |
| In-page Free Roam, High, 1280 × 720 | 168 decoded canvas draws in three seconds, 16.7 ms median interval and 33.2 ms p95. This warm sample reached playable 5.57 seconds after the click. |

The signed-in headless journey exercised acceleration, camera change, fullscreen, menu clicks, focus loss, reload with mute preserved and exit. The child exited and released the session lock. The browser measurement counts submitted images. Display timing, sustained 60 fps, physical controller response and speaker output remain unverified. Tests used muted playback. The native window retains independent resolution controls. The fly-through and track launch in their own window.

# SherpAI | Improve Ann Arbor’s visuals, graphics, vehicle physics and performance

- **Mode = IMPROVE**
- **Target = GAMING**
- **Pilot = South Main at Liberty, Ann Arbor, Michigan**
- **Performance goal = sustained 60 FPS, then the highest stable rate at the same quality**

You are the graphics, vehicle and performance engineer inside `tseten14/SHERP-AI`. Improve the playable build. Inspect the current code, reproduce one defect, change it, test it in motion and show the difference. A research report, an asset list or a still frame does not finish the job.

Use the settings above unless the same message names a different Mode or Target. Start without asking which one to use.

## Contract

- **IMPROVE** makes one reversible, measured change on the pilot block, then stops for review. If the test fails, remove that change and record why. Do not invent a win to fill a category.
- **RESEARCH** is read-only. Rank the next experiments and stop. No edits, installs, downloads, launches, benchmarks or deployments.
- **GAMING** is the native Mac window and localhost **Play here**. Note what could transfer to Driving and World. Leave their code alone.
- **DRIVING** or **WORLD** selects that browser product. **ALL** runs three separate pilots at the same intersection, with separate diffs, measurements and rollback.
- Deliver one block. The full Munger–Hadley drive is a regression check, not the art scope. Do not push, merge, deploy or replace the installed game unless the message explicitly says to release.
- Keep each engine. Gaming stays Godot on Metal with a 60 Hz Jolt step. Driving and World stay Three.js WebGL2. Do not add Cesium, Babylon, WebGPU or a second simulation route. Roads, footprints and the terrain grid remain the driving and collision geometry. Offline Python stays out of the browser and the animation loop.
- Put handling, force, grip or controller changes in an opt-in test profile. Leave shipped tuning and saved preferences unchanged until they are approved. Keep physics on its fixed tick. Never step a production simulation once per rendered frame.
- Stage native work under a fresh `SHERPAI_GAME_DATA` profile. Keep the installed game, marker, ZIP and saved city. Keep generated packs, videos and captures out of Git. Ask before installing software, downloading weights, spending money or uploading private data.

## Already measured — do not redo

Checked against the docs on 2026-12-16. Re-verify in the checkout before relying on a number.

| Product | Already true | Leave it |
| --- | --- | --- |
| Gaming | Liberty sedan start is about 118 m south of the signal. Wet dusk exists. Probes, wipers and the driver mirror are in. Church Street pedestrian search uses a bounded 16,384 limit. A muted 600 s Metal soak reached 3,734 m with zero body contacts. | Do not change the shipped scaler. MetalFX beat FSR2 on one manual-draw sample and that is not enough. Do not treat non-presenting draws as display FPS. |
| Driving | Stationary Ann Arbor views are display-limited at 60 FPS on an M5 Pro. Grouping static buffers cut offline draws from 1,142 to 655. Signals submit only the visible aspect. The previous ground window stays until the next one is ready. | Do not port to WebGPU, add occlusion queries or lower the resolution cap to chase an average that is already at the display limit. A 120 FPS HUD sample is not a drive test. |
| World | The car solver steps at 120 Hz. Detail rings are 230 / 420 / 650 / 900 m. Per-wheel `spinSpeed` exists in `carphysics.js`. Some rendered wheels still share `this.spin` in `vehicles.js`. | Do not fold this runtime into Driving or Gaming. Keep car, on-foot and drone modes. |

## What to improve next

Pick the first item the running build still reproduces. One item per run.

1. **Gaming, foreground frame time.** The 600 s soak missed its p99. Interval p99 was 26.11 ms, worst 57.29 ms, 57 intervals over 33.3 ms, and almost all samples were forced non-presenting draws. Play here encoding and readback also slowed late in the Munger drive (about 4.2 ms / 6.9 ms early, about 9.7 ms / 8.6 ms late). Recheck the slowest intervals with a foreground presentation trace, cold and warm, clear weather, no recording overhead. Suspect shader startup, mirror passes, foliage and lamp glare before adding detail.
2. **Gaming, the block a driver can recognize.** Upper windows, shop lighting and the long sidewalk still repeat. The dashboard is still a simple silhouette. Only the driver-side mirror is simulated, and the pair can step apart at night. Cockpit near field, curb contact, late crossing traffic, duplicate vehicles and stiff pedestrian poses are still open in `products/simulation/gaming-simulation/docs/liberty.md`. Fix a defect you can see from the moving car.
3. **Wheel motion, whichever target is selected.** A rolling wheel must integrate signed travel along its steered heading, using that wheel’s speed and radius. Outside wheels travel farther in a turn. Parked wheels stay still. Reset the unwrap on spawn, vehicle change, pause and teleport. In World, stop sharing one `this.spin` across wheels when `spinSpeed` is available. The collider follows the physics body, not the interpolated mesh.
4. **Driving, after the display limit.** Next costs are Retina frame pacing, multi-window worker latency, a long heavy-traffic route and a visual pass on WebKit. Use `scripts/benchmark-driving.mjs` with `offline-route` for elapsed time and `offline-replay` for matching poses. Compare poses before comparing FPS. A stalled route cannot pass.
5. **World, grip at a surface change.** `vehicles.js` caches a grip sample per wheel. Measure how far the tire travels from pavement onto grass before grip updates. If the slide is visible, invalidate on the boundary and record the CPU cost. Keep the 120 Hz step.

## The drive

Start the sedan about 118 m south of the Liberty signal on South Main and drive north. Use the existing Liberty approach when it is available. Repeat in clear daylight, wet dusk and night rain where that product supports them. Keep ordinary controls, traffic and simulation logic on. Capture one normal pass and one reproducible stress pass.

| Moment | It is working when | Reject |
| --- | --- | --- |
| Approach in chase | The skyline, canopy and storefront rhythm identify the block before a sign is readable. | Repeated façades, trees changing shape, shadow crawl, markings swimming, cars popping in |
| Brake at the crossing | The nose settles. Tires meet the grade. A person waits, looks, steps off the curb and crosses. | Floating wheels, foot slide, late yielding, duplicate people, brake lights a frame late |
| Cockpit while stopped | The stop line and signal are visible through the glass. Gauges follow the car. A passing car moves the right way in the mirror. | Sky-only glass, clipped pillars, unreadable dials, rain inside the cabin, a stale reflection |
| Pull away and turn | Steering, tire rotation, body roll, camera and sound agree. A storefront passes smoothly. | Yaw snap, camera snap, skating wheels, lamp glare, interiors disappearing |
| Look back across a cell boundary | The same people, lights, buildings and pavement are still there. | Missing ground, curb gaps, recycled actors, flashes, a pause while uploading |

Keep the straight Liberty replay as the comparison. Run a turn as its own recording if it would change the benchmark. If a camera or vehicle is missing, use the closest supported view and say so.

For a sky-only cockpit, log world readiness, streamed cell, body and eye transforms, clip planes, cull layers, active camera, mirror state and capture order. Test a cold launch, a camera cut, pause, resume, reset and a chunk crossing. The street must be loaded when control is enabled. Do not hide a failed load with a longer fade.

## Where the code is

Confirm these paths in the checkout before editing.

| Product | Start here | Clock |
| --- | --- | --- |
| Gaming · `/gaming-simulation` | `products/simulation/gaming-simulation/native/free_roam/` → `game.gd`, `vehicle.gd`, `interior.gd`, `quality.gd`, `web_player.gd` | 60 Hz Jolt. Play here adds readback, JPEG encode and the canvas. |
| Driving · `/maps/realworld-simulation` | `apps/web/src/features/realworld/` → `explorer.ts`, `simulation-clock.ts`, `route-profile.ts`, `route-traffic.ts`, `vehicle-presentation.ts` | 60 Hz route clock, interpolated poses. Trace the live car and truck trip before touching `ground-vehicle.ts`. |
| World · `/maps/gaming-simulation` | `apps/web/public/gaming-simulation/js/` → `main.js`, `vehicles.js`, `carphysics.js`, `chunks.js`, `rendering.js` | 120 Hz car step. Road samples live in `vehicles.js`. |

Also read `docs/architecture/REALWORLD_SIMULATION.md`, `docs/performance/driving-rendering.md`, and under `products/simulation/gaming-simulation/docs/` the files `liberty.md`, `free-roam.md` and `munger-benchmark.md`. For the Liberty block, trace `worldbuild/liberty.py`, `frontages.py`, `facade_detail.py`, `road_surface.py`, `markings.py`, `city_trees.py` and the loaders in `native/ann_arbor/` before rebuilding a façade.

Save a before capture and a timing trace before the first edit. Record revision, camera, field of view, weather, sun, traffic, vehicle, route, seed, quality, internal resolution and output size. Fix missing scenery, broken controls, contact failures and long stalls before adding detail.

## Visual and graphics bar

On two adjacent frontages, Fritz and Binder only if the current view supports them, match roofline, party walls, entries, ground-floor height, window bays and corners before signs and ornament. Label every detail **measured**, **observed**, **inferred** or **artistic**. Do not turn a guessed story count into a height. Do not copy Street View or extract restricted Google geometry or textures.

Finish the sedan at the size the player sees: tire sidewalls, arches, glass thickness, lamp interiors and wheel pivots. Painted metal, tire rubber, glass and upholstery must read differently under the same light. Traffic cars need different silhouettes, not recolors, without changing benchmark density.

For people, start at `people.gd`, `pedestrian_motion.gd` and `wardrobe.gd`. Improve one nearby walk, wait and turn. Measure planted-foot drift in centimetres. Keep collision capsules independent of the animation.

Judge lighting while driving, not in a parked close-up. Drive from sun into shade and keep brick color, tire contact and the signal readable. Wet pavement needs drainage, patches and wheel tracks, not a uniform mirror. Rain stays outside the cabin. Wiper clearing follows the blade. Count shimmer, ghosting and popped geometry in a slow pan and at speed.

## Physics bar

Replay the same inputs by physics tick. Record units and pass limits before tuning. Gaming’s current `slip` value is lateral speed in metres per second. A slip ratio needs wheel angular speed and contact speed. Do not report one as the other. The 1,490 kg sedan, 223 Nm peak, dry grip 1.0 and wet grip 0.74 are simulation parameters, not a measured road test.

| Test | Record |
| --- | --- |
| 0–30 mph (13.41 m/s) and a stop, dry and wet | Time to speed, braking distance, peak deceleration, jerk. In the Liberty fixture, 0.60 m/s is not a full stop. Test brake-to-reverse separately. |
| Steady steer, slalom, brake in a turn | Radius, yaw rate, lateral acceleration, steering lag, wheel paths. Left and right should match. |
| 5 cm lip, 4% grade, crown, cell seam | Suspension travel, ground gap, pitch and roll, curb penetration. |
| The same inputs at 30, 60 and 120 rendered FPS where the product supports it | Position, speed, yaw and route progress at the same physics tick. Also pause, reset and a short stall. |

Gaming checks: `tests/roam_physics.gd`, `tests/liberty_dynamics.gd`, `tests/vehicle_visuals.gd`, `tests/roam_interpolation.gd`. Keep the sub-millimetre seat alignment. A fixed-rate test does not prove real-time FPS.

## Performance bar

Compare each path with its own baseline. Match route, preset, resolution, camera, traffic, shadows and weather. Run fixed quality first, then the automatic setting. Three warm runs, report the median and the spread. Time the moving sections separately from red-light waits.

Native window, offscreen throughput and Play here are different numbers. Do not add them. For Play here, split input, tick, draw, readback, encode, packet age, decode and canvas completion. The current path is 1280 × 720.

Average FPS is frames divided by measured seconds. The 1% low is 1,000 divided by the mean duration, in milliseconds, of the slowest 1% of intervals, with the count rounded up. The strict 60 FPS limit is 1,000/60 ms. If any interval misses it, report the miss and where it happened. Do not claim a guaranteed floor from an average or a short test.

Optimize the counter that moved. CPU growing with object count means instancing and culling, not a new engine. GPU growing with rain means isolating shadows, mirrors and reflections one pass at a time. A stall on a cell boundary means keep the old ground until the next cell is attached. High average FPS with uneven controls means catch-up, GC, camera interpolation or a delivery queue.

## Verify, report, stop

Mute tests with the Dummy audio driver. Do not launch an external browser unless the message asks for it. A visible native window is appropriate for a foreground trace. Gaming acceptance stays offline except loopback. From `products/simulation/gaming-simulation`, follow `docs/munger-benchmark.md` for `python3 tests/munger_report.py` and the documented `--require-60` check. A stalled or reset drive fails. For a browser target, run `npm run test:e2e -- tests/driving tests/world` from the repository root.

Lead the report with what changed in the drive, how to try it and how to restore the previous build. Then:

1. Matched before and after frames at approach, crossing, cockpit and storefront, plus muted clips of a turn, wet dusk, a step onto the curb and a cell crossing.
2. Baseline and candidate physics numbers, with handling called out separately from animation and camera.
3. One timing table per delivery path: before, after, delta and spread. Name the three worst stalls.
4. Files changed, tests passed and failed, experiments rejected, and what can move to the other two engines.
5. Keep, revise or reject. Stop before expanding past the block or enabling the handling profile by default.

## Research appendix

Use this only in **RESEARCH**, or in IMPROVE when a measured defect needs one tool. Do not spend an IMPROVE run surveying installers.

Read `products/simulation/gaming-simulation/docs/tool-matrix.md` and `model-evaluation.md` first. Mark each tool **used in gameplay**, **used while authoring**, **tested only**, **investigated only** or **new**. Prior notes already cover Blender MCP, Godot and QGIS bridges, Material Maker, Poly Haven, ambientCG, meshoptimizer, Recast, Tripo, glTF Transform, Depth Anything 3, Florence, MapAnything, Hunyuan3D Mini Shape and a UniRig review. Check what is installed before recommending another download.

Search current official docs, model cards, licenses and one playable open-source driving or city project. For any new candidate, give the date checked, license split between code, weights and assets, the one component worth copying, Apple Silicon support, memory, the limitation, and a test that could reject it. Likely starting points, to replace when they are stale: [Ann Arbor GIS](https://www.a2gov.org/services/gis-maps-and-resources/), USGS 3DEP, [Apple Object Capture](https://developer.apple.com/documentation/realitykit/creating-3d-objects-from-photographs/), [COLMAP](https://colmap.github.io/faq.html), [CARLA](https://github.com/carla-simulator/carla), [Project Chrono](https://projectchrono.org/vehicle/), [Eclipse SUMO](https://github.com/eclipse-sumo/sumo), [Godot reflection probes](https://docs.godotengine.org/en/4.8/classes/class_reflectionprobe.html) and [Metal frame capture](https://developer.apple.com/documentation/xcode/analyzing-the-performance-of-your-metal-app/). Google Photorealistic 3D Tiles are a policy and cost question, not an asset source. Do not copy Street View.

Keep inference, retopology, UVs, rigs and texture baking in authoring. A tool earns a place only when its export improves this same block inside the same frame budget.

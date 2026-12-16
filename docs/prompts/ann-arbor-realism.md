# SherpAI | Improve Ann Arbor’s visuals, graphics, vehicle physics and performance

- **Mode = IMPROVE**
- **Target = GAMING**
- **Pilot = South Main at Liberty, Ann Arbor, Michigan**
- **Performance goal = sustained 60 FPS minimum, then the highest stable render rate at the same quality**

Act as my lead real-time graphics engineer, technical artist, vehicle dynamics engineer and performance engineer inside `tseten14/SHERP-AI`. **Improve the playable build.** Inspect the current implementation, reproduce problems, edit the relevant code and assets, test the result in motion and show me the difference. Continue from the best verified work already here. A research report, an asset list or a beautiful still alone cannot complete this assignment.

## How to run this prompt

Use the settings above unless I specify different ones in chat. Start work without asking me to choose a setting.

- **IMPROVE** is the default. Make a reversible improvement in each of the four areas below. Use actual evidence to decide what to change. If a proposed change fails its test, remove it from the candidate, try a better approach and document the result. Never invent a win to fill a category.
- **RESEARCH** is an optional read-only mode. Inspect source and documentation, refresh the online research in the appendix, rank the best experiments for all three products and stop. No edits, installs, downloads of models or datasets, launches, benchmarks or deployments.
- **GAMING** includes the native Mac window and localhost **Play here**. Review how the work could transfer to Driving and World. Leave their code alone in this mode.
- **DRIVING** or **WORLD** selects that browser product instead. **ALL** runs three independent pilots at the same intersection. Keep separate changes, measurements and rollback steps. Reuse licensed source assets where appropriate. Preserve each engine’s controls, clock, routing and data requirements.

In IMPROVE mode, deliver a playable, tested candidate for **one block**. Treat the complete Munger–Hadley drive as a separate regression test. Do not expand the art to the rest of the route or city until I approve the pilot. Do not push, merge, deploy or replace my installed game without an explicit release request.

## The drive I want to see

Start the sedan about 118 m south of the Liberty signal on South Main and drive north. Use the existing Liberty approach if available. Repeat in clear daylight, wet dusk and night rain where supported. Keep ordinary controls, traffic and simulation logic active. Capture a normal pass and a reproducible stress pass.

| Moment | What should convince me | What to inspect closely |
| --- | --- | --- |
| Approach in chase view | I recognize the block from its skyline, canopy and storefront rhythm before I can read a sign. | Repeated façades, trees changing shape, shadow crawl, markings swimming, cars appearing abruptly |
| Brake at the crossing | The front settles under braking. Tires meet the grade. Someone waits, looks, steps off the curb and crosses with a natural gait. | Floating wheels, foot slide, late yielding, duplicate people, brake lights delayed by a frame |
| Change to cockpit while stopped | I see the stop line and signal through the windshield. The gauges follow the vehicle. A passing car moves through the mirror in the correct direction. | Sky-only windshield or mirrors, clipping pillars, unreadable dials, rain inside, stale reflections |
| Pull away and turn on a permitted movement | Steering, tire motion, body roll, camera and sound events agree. A nearby storefront passes smoothly through the side view. | Sudden yaw, camera snapping, wheel skating, lamp glare, disappearing shop interiors |
| Cross a streaming boundary and look back | The same people, lights, buildings and street surface remain coherent. | Missing ground, gaps at curbs, recycled actors, bright flashes, pauses during uploads |

Keep the original straight-through Liberty replay for comparisons. Run the turn separately if it would change the benchmark. When a camera or vehicle is unavailable, use the closest supported view and document the difference.

## 1. Find the live system and capture the baseline

Read applicable `AGENTS.md` files, inspect Git status and the active branch, and preserve unrelated work. Check which build, data profile and shaders the launcher actually loads. Record the revision and asset manifest. Verify that the candidate can be distinguished from the installed baseline in a **running** session.

| Product and route | Start tracing here | Important distinction |
| --- | --- | --- |
| Gaming · `/gaming-simulation` | `products/gaming-simulation/native/free_roam/` → `game.gd`, `vehicle.gd`, `interior.gd`, `quality.gd`, `web_player.gd` | Godot on Metal with 60 Hz Jolt. The window and local in-tab player share a game. The latter adds readback, encoding, delivery and canvas work. |
| Driving · `/maps/realworld-simulation` | `apps/web/src/features/realworld/` → `explorer.ts`, `simulation-clock.ts`, `route-profile.ts`, `route-traffic.ts`, `vehicle-presentation.ts` | Three.js with a 60 Hz route clock and interpolated poses. Follow a live car and truck trip through the route controller before touching a standalone physics helper. |
| World · `/maps/gaming-simulation` | `apps/web/public/gaming-simulation/js/` → `main.js`, `vehicles.js`, `carphysics.js`, `chunks.js`, `rendering.js` | Separate embedded explorer. Its car solver currently steps at 120 Hz. Preserve car, on-foot and drone modes, local fallbacks and globe navigation. |

Check these paths against the current checkout. Consult `docs/architecture/REALWORLD_SIMULATION.md`, `docs/architecture/TRIPO_ASSETS.md`, `docs/performance/driving-rendering.md` and the relevant Gaming docs under `products/gaming-simulation/docs/`, especially `liberty.md`, `streets.md`, `people.md`, `free-roam.md`, `munger-block.md`, `munger-benchmark.md`, `full-city.md` and `release.md`.

1. Save before captures and a timing trace **before changing anything**. Record camera transforms, field of view, weather, sun angle, traffic settings, vehicle, route, seed if supported, quality preset, internal resolution and output dimensions. Record any variation that cannot be fixed between runs.
2. Reproduce the worst visible glitch and the slowest sustained section. Look for earlier reports of a blank cockpit view, wet-weather hitches, repeated faces, stiff poses, duplicate cars and mismatched wheel motion. Verify each against this build. Keep a timestamp, position, trigger, likely owner and diagnostic test for every reproduced defect.
3. Fix missing scenery, broken controls, contact failures and long stalls first. Establish rendering headroom before adding expensive detail. Work in small, reversible changes. Pair each hypothesis with a measurement that could disprove it. Run focused checks after each change and the full suite on the combined candidate.
4. Share a short baseline and the first decision, then continue implementing. Use targeted online research when a decision depends on it. Avoid spending the whole run surveying tools.

## 2. Visuals — make this specific place, car and crowd believable

**Buildings and streets.** Choose two adjacent real frontages visible from the car. Use the Fritz Building and Binder Block as starting leads if the current view and evidence support them. Compare the city inventory, OpenStreetMap footprints, USGS elevation or LiDAR, licensed local imagery and any photos I provide. Check acquisition date, footprint alignment, units, vertical datum and ground elevation. Measure roof height above local grade. Do not convert a guessed story count into a claimed measurement.

- Match the roofline, party walls, setbacks, entry spacing, ground-floor height, window bays and corner geometry first. Then build recessed doors and glass, frames, sills, lintels, cornices, parapets, awning supports, believable interior depth and selective signs. In a side-by-side capture, identify at least two recognizable details per frontage and any mismatches.
- Match curb radii, ramp slopes, crosswalk spacing, signal orientation, stop bars, lane edges, drainage, manholes, sidewalk joints and repaired pavement to available evidence. Check road paint on the source, near and far meshes. Treat a curb that looks correct but intersects a wheel as a defect.
- Place trees from inventory where possible. Vary trunk diameter, branching, crown asymmetry, species, leaf clusters, pruning and density according to evidence. Balance near branches against distant silhouettes. Keep canopy shadows attached during wind and LOD changes. Check sightlines to signs and signals.
- Replace conspicuous repetition with evidence-backed variation. Preserve genuinely repeating architecture. Give the block a few ordinary details such as a worn threshold, patched utility cut or bike rack where appropriate. Keep pedestrian routes clear. Avoid generic clutter.

Start with `worldbuild/liberty.py`, `frontages.py`, `facade_detail.py`, `road_surface.py`, `markings.py`, `city_trees.py` and the corresponding loaders under `native/ann_arbor/`. Trace the actual recipe for the target cell before rebuilding. Label details **measured**, **observed**, **inferred** or **artistic**. Never copy Street View, trace its façades or extract restricted Google geometry or textures. For missing evidence, use a clearly identified procedural fallback and request specific photos by address, viewing angle, overlap and scale reference.

**Vehicles and cabin.** Finish one sedan at the distance a player actually sees it. Check dimensions, track, wheelbase, tire sidewalls, wheel arches, panel gaps, seam bevels, glass thickness, rubber seals, lamp internals, brake hardware and wheel pivots. Distinguish painted metal, clear coat, tire rubber, glass, plastic, brushed metal and upholstery under the same light. Inspect A-pillars, seat height, dashboard curvature, instrument needles and the driver’s forward sightline. Connect the wheel, lamps, wipers and gauges to actual state. Make traffic vehicles distinct in silhouette, finish and use. Prevent obvious simultaneous clones without changing benchmark density.

**People and movement.** Inspect `people.gd`, `pedestrian_motion.gd`, `wardrobe.gd` and the baked rigs. Check body proportions, skinning at elbows and knees, faces, hair, clothing folds and shoe contact. Distinct silhouettes matter more than recoloring one mesh. Improve a nearby walking, waiting and turning sequence. Blend deceleration, weight shift, head checks, arm swing, planting and push-off. Match stride to distance. Use separate heel and toe contact tests on uneven curbs and limit expensive IK to nearby characters. Measure planted-foot drift in centimetres and count visible penetrations over the same clip. Keep contacts, right of way and collision capsules independent of visual animation.

## 3. Graphics — make lighting and motion hold up while driving

Inspect the existing shaders, reflection probes, camera masks, shadow passes and weather system. Measure each change on the active renderer. Give priority to a defect visible during the drive over an effect visible only in a stationary close-up.

| Area | Experiment | How to judge it |
| --- | --- | --- |
| Exposure and shadows | Balance sun, sky fill, indirect light, contact shadows and exposure using the same reference surfaces. Examine shadow bias, cascade transitions and resolution at the curb. | Drive from direct sun into shade. Retain brick color, tire contact and readable signals without crushed blacks, halos or sudden brightness changes. |
| Material response | Author textures at real-world scale. Validate color space, tangent normals, roughness, metallic masks, mipmaps, anisotropy and compression. Break obvious tiling with localized wear. | Inspect oblique road views and moving highlights. Reject sparkling paint, plastic brick, stretched UVs and repeating stains. |
| Glass and reflections | Check screen reflections against the existing local probes and their fallback at screen edges. Verify static versus moving contributors, weather refresh and the cost of separate mirror views. | Follow a bright storefront and a passing vehicle through a turn. No black flash, stale sky-only view or unrelated reflection on a shaded surface. |
| Rain and night | Vary roughness with drainage, patches, wheel tracks and shallow pooled water. Connect spray to speed and contact. Align windshield clearing with blade position. Balance lamps, bloom and adaptation. | Stop, accelerate and turn at wet dusk and night. Lane markings remain readable. Rain stays outside the cabin. Avoid uniformly mirrored asphalt. |
| Temporal stability | Compare the current anti-aliasing and scaling path with supported alternatives at matched internal resolution. Check velocity history on spawn, camera cut, teleport and LOD transition. | Inspect poles, foliage, window grids, spokes and tail lamps in a slow pan and at speed. Count ghost trails, shimmer, z-fighting, popping and dropped geometry. |

For the sky-only cockpit symptom, log world readiness, streamed-cell keys, body and eye transforms, near/far planes, cull layers, active camera, mirror viewport state and frame capture order. Test cold launch, camera switch, pause/resume, reset and chunk crossing. Prove the street is present when controls become available. Do not hide a failed load behind a longer fade.

## 4. Physics — improve how the car drives and how it looks in motion

Keep the existing vehicle and driving feel available as the control. **Put changes to handling, forces, grip or controller behavior in a separate opt-in test profile.** Evaluate the candidate against the baseline on the same inputs. Leave the shipped tuning and saved preferences unchanged until I approve the handling. Preserve collision, routing, scoring and traffic rules. Keep physics independent of render FPS and never advance a production simulation once per rendered frame.

### Distinguish the source of the problem

- **Gaming.** Trace `vehicle.gd` through `game.gd`’s physics step, pose interpolation and camera update. Inspect the four suspension rays, spring and damper loads, combined tire force limit, steering rate, front drive, six ratios and brake-to-reverse transition. The current `slip` signal is lateral speed in m/s. A dimensionless slip ratio needs separate wheel angular speed and longitudinal contact speed. Do not report one as the other.
- **Driving.** Inspect the active route advance, speed profile, traffic yield, ground sampling, hitch and camera. Measure curvature, lateral acceleration, acceleration jerk, wheel clearance and articulation through a tight turn or streamed-window rebase. Trace actual callers before editing `ground-vehicle.ts`. A passing unit test for an unused helper cannot demonstrate improved route playback. Preserve truck-specific routing and trailer clearance.
- **World.** Inspect wheel loads, steering geometry, braking control and combined grip in `carphysics.js`. Trace road sampling in `vehicles.js`. Measure how far the wheels travel between a pavement-to-grass boundary and a grip update. If cached grip is visibly late, compare boundary invalidation against more frequent sampling and measure the CPU cost. Preserve the 120 Hz car step and the separate movement modes.

### Make two independently testable improvements

1. **Correct visual motion.** Verify whether every wheel still uses the same spin angle. For a rolling wheel, integrate signed travel along its steered heading using the velocity at that wheel and its effective radius. Account for yaw, turns, reverse and suspension movement. Use actual angular speed if the solver supplies it during slip. Interpolate unwrapped rotation, steering and spring travel alongside the chassis. Reset history on spawn, vehicle switch, pause/resume and teleport. Confirm the outside wheel travels farther in a turn, parked wheels hold still and the collider never follows the interpolated render mesh.
2. **Improve a measured driving defect in the test profile.** Select the largest reproducible error, such as abrupt low-speed steering, weak return to center, braking that snaps into reverse, steering under heavy braking, grip on wet paint, suspension oscillation or acceleration jerk. Choose one mechanism and state the expected direction of change. Inspect load transfer, tire force saturation, brake distribution, damping, drivetrain response and low-speed numerical stability as relevant. Use a measured vehicle reference where available. Label subjective tuning as such. Do not add a complex tire model, steering assist or physics library without a repeatable advantage over the existing model.

### Run the applicable maneuvers

Replay inputs by physics tick with the same vehicle, starting state and surface. Record units, reference data and acceptance tolerances before tuning. Separate trajectory tests from camera tests. Use these checks where the selected engine supports the maneuver.

| Test | Record and compare |
| --- | --- |
| Launch, coast and stop from 30 mph (13.41 m/s) on dry and wet roads | Time to speed, shift points, braking distance to a stated threshold, peak deceleration, jerk and stop stability. In the Liberty fixture, distinguish its 0.60 m/s cutoff from a complete stop. Test brake-to-reverse separately. |
| Constant steering, slalom and braking in a turn | Turn radius, yaw rate, lateral acceleration, steering lag, wheel paths, peak slip with units and recovery. Check symmetry left versus right and avoid sudden grip jumps. |
| 5 cm lip, 4% grade, crowned road and cell seam | Suspension travel, loaded contacts, ground gap, body pitch and roll, bounce settling time, camera motion and any curb penetration. |
| Stop-and-go traffic, crossing and tight turn | Yield timing, stopping gap, turn completion, pedestrian clearance, duplicate spawns, deadlock and truck hitch error when applicable. No shortcuts through occupied lanes. |
| Same inputs at 30, 60 and 120 render FPS where supported | Compare position, speed, yaw, gear, contacts and route progress at identical physics ticks. Record tolerances and any divergence. Test pause, reset, focus loss and a short render stall. |

Use `tests/roam_physics.gd`, `tests/liberty_dynamics.gd`, `tests/vehicle_visuals.gd` and `tests/roam_interpolation.gd` in Gaming. Preserve the existing sub-millimetre seat alignment check. A fixed-rate correctness test does not establish real-time performance. Keep the baseline physics trace unchanged for art-only work. Compare the candidate force model on its own merits, including whether the car is more predictable to control.

## 5. Performance — maximize sustained FPS without hiding a quality loss

Verify the actual Mac, OS, memory, graphics adapter, backend, refresh rate, power mode and thermal conditions. The previous target was an Apple M5 Pro with 24 GB unified memory. Confirm hardware acceleration for every measured path. Label software rendering as diagnostic only. Use [Metal profiling](https://developer.apple.com/documentation/xcode/analyzing-the-performance-of-your-metal-app/) and browser timing tools as available.

### Establish a fair comparison

- Compare each path against its own baseline. Keep route, graphics, internal and output resolution, camera, traffic, shadows, weather and time of day matched. Run fixed quality first, then the normal automatic setting. Record the full scale range and time spent at each scale. Preserve the FPS counter and existing presets. **Tell me before making a change that visibly lowers quality.**
- Separate cold launch, first playable frame, first drive, repeat drive and a ten-minute stress run. Record what was actually cold. Aim for three matched warm runs per final candidate and report the median and spread. Capture footage separately from timings. Account for different red-light waits by reporting moving sections and the full trip.
- Measure the visible native window, offscreen engine throughput, Play here canvas submissions and each browser renderer separately. Never add overlapping counters. Mark hidden, minimized, manually drawn or fixed-time runs accurately. A canvas submission, engine update or GPU completion alone cannot prove display presentation.
- In Play here, trace input arrival, game tick, draw, readback, JPEG encoding, packet age, decoding and canvas completion. Check the current 1280 × 720 path, queue depth, stale frames, backpressure, focus loss and reconnection. Measure input-to-visible-response latency with synchronized clocks if possible. Otherwise label the stages you can measure. Preserve session isolation and the localhost restriction.

### Optimize the measured bottleneck first

| Evidence | Candidate change to test | Regression to watch |
| --- | --- | --- |
| CPU time grows with visible objects | Instance repeated props, merge static material-compatible geometry within small cells, cache allocations and cull by view and distance. | Overlarge batches defeat culling. Distinct façades must retain their identity. |
| GPU time grows with resolution or rain | Isolate shadows, transparency, mirrors, screen reflections, ambient occlusion and post effects one pass at a time. Test tighter bounds, cached static work and better scheduling. | Missing contact shadows, lagging mirrors, halos and reduced detail |
| Slow frames coincide with a cell or first material | Trace requests through SSD read, decompression, decode, scene attachment, upload and first shader use. Predict motion through turns, prewarm common pipelines, cap per-frame attachments and retain old ground until the next cell is ready. | Blank world, late collision, duplicate actors, uncontrolled queue growth |
| Texture or geometry memory climbs | Test renderer-supported compressed textures, mipmaps, mesh simplification, shared resources, bounded caches and eviction after a return trip. | Lost markings, blurry signs, new pop-in, reload churn or memory that never settles |
| Average FPS is high but controls or motion feel uneven | Correlate slow frames with simulation catch-up, garbage collection, polling, camera interpolation, frame copies, delivery queues and compositor timing. | Added input lag, skipped simulation ticks or stale frames |

For Gaming inspect `native/world/stream.gd`, `native/free_roam/quality.gd` and `web_player.gd`. For Driving inspect `world.worker.ts`, `mesh-upload.ts` and `streaming.ts`. For World inspect `chunks.js`, `rendering.js` and the actor update loops. Move expensive preparation off the main thread only where the engine permits. Keep GPU and scene mutations on the correct thread.

**Report the frame distribution.** Include elapsed time, frame count, average FPS, 1% low, slowest full second, p50/p95/p99 and worst interval, counts above 16.67 and 33.33 ms, longest sequence of missed frames, CPU and GPU time, draw calls, visible and shadow triangles, resident cells, peak RSS, texture memory and any swap activity. Include sampling coverage and unavailable counters. Do not sum overlapping unified-memory figures.

Calculate average FPS as frames divided by measured seconds. Calculate 1% low as 1,000 divided by the mean duration in milliseconds of the slowest 1% of intervals, rounding the sample count up. For the strict 60 FPS check use the unrounded 1,000/60 ms limit. If any interval exceeds it, report the miss and its location. Describe the fastest stable tested configuration and the remaining bottleneck. Avoid claiming a guaranteed floor from an average, percentile or short test.

## 6. Verify the actual player and protect the working copy

- Keep tests silent with the Dummy audio driver, muted game bus and muted headless playback. Leave system volume alone. Use headless checks or the in-app browser. Do not launch or control an external browser unless I explicitly request it. A visible native game window is appropriate for foreground measurements.
- Stage native work in a fresh private profile under `SHERPAI_GAME_DATA`. Preserve my current install, marker, ZIP, city, settings and saved data. Keep raw sources, personal photos, weights, Blender projects, generated packs, videos and captures outside Git. Check free space and estimate downloads and peak memory first. Ask before installing software, downloading weights, spending money or uploading private data. Run approved model probes separately.
- Bake geographic chunks, meshes, textures, animation, audio and navigation on the local SSD. No real-time AI generation, external sign-in dependency during play, remote textures, cloud rendering or live tile requests in Gaming. Deny external connections for its acceptance tests while preserving loopback. Confirm geometry, materials, chunk streaming, physics, controls, pedestrians, traffic, animation and audio events. Do not claim audible quality from muted tests.
- For Gaming follow the current product instructions for `tests/offline.py` in track, `--city` and `--roam` modes. Run applicable geometry, pack, street station, tree, paint, spawn and navigation checks. Preserve the original five viewpoints. Confirm both the standalone and signed-in local journeys use the staged build. Verify pause, reload, clean process exit and session lock release.
- From `products/gaming-simulation`, use `python3 tests/munger_report.py --run drive`, `--run window` and `--run views` according to `docs/munger-benchmark.md`. Use the documented `--require-60` check for complete traces and `tests/site_native.py --web-fps` and `--web-munger` with the local host and offline policy. Keep failed or incomplete runs in the report. A stalled or reset drive cannot pass.
- For a browser target run the appropriate tests from `npm run test:e2e -- tests/driving tests/world` at the repository root and follow `docs/performance/driving-rendering.md`. Use `scripts/benchmark-driving.mjs` with `offline-route` for elapsed-time playback and `offline-replay` for matching poses. Supplement the stationary `world` benchmark with an actual moving car pass. Check walk, drone, day cycle, saved scenes and online routing only where supported. Isolate live provider tests from offline results.

## 7. Show me what changed, then stop

Lead with what I can see and feel, how to try the candidate and how to return to the original. Include the following evidence.

1. **Visual comparison.** Private, matched before/after screenshots at approach, crossing, cockpit and storefront height, plus short muted clips of a turn, wet dusk, a pedestrian stepping onto the curb and a cell transition. Use actual gameplay. Give camera IDs, timestamps and a sentence on what improved or still looks wrong.
2. **Physics comparison.** Baseline versus candidate values for the tested maneuvers, with units and evidence for tuning targets. Identify any changes to handling separately from animation or camera fixes.
3. **Performance comparison.** One table per delivery path with before, after, delta and run spread. Include the three worst stalls with locations, likely causes and confidence. State whether each path met the strict frame budget.
4. **Change record.** List exact files and asset recipes changed, tests passed or failed, rejected experiments, remaining guesses, missing photos and any untested conditions. Explain which GLBs, textures, motion clips or methods can be transferred to the other two engines.
5. **Decision.** Recommend keeping, revising or rejecting each change. If a dependency is missing, continue independent work and identify the precise limitation. Stop for my review of the block and the optional handling profile before expanding scope.

## Appendix · Find better tools when they solve a specific problem

In IMPROVE mode, use this list selectively. Decide what asset or measured defect the tool will address first. In RESEARCH mode, follow the full comparison below and finish with the three highest-value changes, one low-cost experiment using installed tools, one idea to defer, and a one-block implementation plan. Include the expected visual impact, relevant code, compatibility, effort, storage, acceptance test and rollback for each recommendation.

Review `products/gaming-simulation/docs/tool-matrix.md` and `model-evaluation.md` before proposing new installations. For every tool, distinguish **used in gameplay**, **used during asset preparation**, **tested only**, **investigated only** and **new candidate**. Check installed tools and cached weights before recommending another install. Prior work includes Blender MCP, Godot and QGIS bridges, Material Maker, Poly Haven, ambientCG, meshoptimizer, Recast, Tripo, glTF Transform, Depth Anything 3, Florence, MapAnything, Hunyuan3D Mini Shape and a UniRig feasibility review. Verify each status.

Search online now. Use official documentation, upstream GitHub repositories, model cards, licenses, real production breakdowns and reproducible benchmarks. Find at least three relevant projects beyond the starting list, including a directly comparable playable open-source driving or city project. Include highly starred projects and smaller ones with closer technical matches.

For the strongest 8–12 candidates, give a linked comparison with the date checked, approximate GitHub stars where applicable, recent maintenance, license for code versus weights and assets, exact component worth studying, evidence on Apple Silicon, likely cost, biggest limitation and a small test that could rule it out. Link to specific source files, examples or papers when possible. Rank by likely visible benefit, feasibility and frame cost. Stars are a discovery signal.

Investigate these starting points and replace outdated suggestions when evidence supports it.

- **Codex and MCP.** Check [Codex MCP](https://developers.openai.com/codex/mcp), [Blender MCP](https://github.com/ahujasid/mcp-for-blender), [Godot MCP](https://github.com/Coding-Solo/godot-mcp), QGIS and [Playwright MCP](https://github.com/microsoft/playwright-mcp). Describe the precise action each enables, the permissions it needs and how to verify its output. Prefer reproducible scripts for batch baking and timed runs. Explain where another MCP would duplicate an existing capability.
- **Buildings and streets.** Compare [Ann Arbor GIS](https://www.a2gov.org/services/gis-maps-and-resources/), OpenStreetMap, USGS 3DEP, local LiDAR, licensed aerial imagery and photographs I own. Evaluate [Apple Object Capture](https://developer.apple.com/documentation/realitykit/creating-3d-objects-from-photographs/), [COLMAP](https://colmap.github.io/faq.html), measured procedural façades and newer reconstruction models. Check scale, coordinate systems, vertical datums, source dates, occlusions and rights. Compare Google Photorealistic 3D Tiles for coverage, cost, engine support and [permitted uses](https://developers.google.com/maps/documentation/tile/policies). Do not copy Street View or extract restricted imagery into game assets.
- **People and animation.** Compare [FreeMoCap](https://github.com/freemocap/freemocap), [MPFB](https://github.com/makehumancommunity/mpfb2), [Mesh2Motion](https://github.com/Mesh2Motion/mesh2motion-app), Blender retargeting and [Godot two-bone IK](https://docs.godotengine.org/en/stable/classes/class_twoboneik3d.html). Find options for better faces, proportions, clothing, foot placement and natural transitions. Check rig compatibility, cleanup time and rights for each character and motion clip.
- **Vehicles and street behavior.** Study [CARLA](https://github.com/carla-simulator/carla), [Project Chrono](https://projectchrono.org/vehicle/), [Eclipse SUMO](https://github.com/eclipse-sumo/sumo) and [ASAM OpenDRIVE](https://www.asam.net/standards/detail/opendrive/). Identify useful vehicle art, wheel animation, intersection, signal and pedestrian test techniques. Use these for offline comparisons. Validate changes to handling separately and preserve the original driving profile.
- **Rendering.** Study [Unreal City Sample](https://dev.epicgames.com/documentation/unreal-engine/city-sample-project-unreal-engine-demonstration), current driving-game production talks, and shipped Godot and Three.js projects. Translate useful methods into each existing renderer. Compare mesh detail, baked lighting, reflections, vegetation, shader warm-up and streaming. Assess [SuperSplat](https://github.com/playcanvas/supersplat) and [Spark](https://github.com/sparkjsdev/spark) for isolated visual experiments, including collision, moving viewpoints, weather and memory limits.
- **New models.** Recheck [Apple SHARP](https://github.com/apple/ml-sharp), [SAM 3D Objects](https://github.com/facebookresearch/sam-3d-objects), [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) and newer Mac-compatible alternatives. Separate inference, mesh extraction, texturing, rigging, rendering and export requirements. Identify CUDA-only steps, CPU/MPS/Core ML support, disk needs, peak unified memory, runtime and a lighter fallback. Label estimates and unknowns. Do not infer full pipeline support from a successful model load.

Keep model inference, retopology, UV work, rigging, texture baking and mesh optimization in the authoring stage. Validate exported assets for scale, axes, wheel pivots, skeletons, material channels, collision alignment and LOD transitions in the actual target renderer. Document attribution, calibration limits and license obligations. A tool earns a place when its output improves the same playable scene under the same budget.

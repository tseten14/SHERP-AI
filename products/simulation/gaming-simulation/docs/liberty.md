# Main and Liberty • private first drive

This candidate starts the normal sedan on South Main, about 118 m south of the Liberty signal. Drive north toward Washington and Huron. The review ends after about 305 m. The rest of Free Roam stays open. Esc offers a return to the approach in Clear or Wet dusk. C cycles Chase, Hood and Cockpit. F still cycles every weather state, including Night rain. The pilot has independent preferences in `user://liberty.cfg`.

The local Gaming Simulation page now offers **Play here** for Free Roam. The private ZIP includes **Install in SherpAI.command** for the web player and **Play Ann Arbor.command** for the standalone window. The new package is already installed in `profiles/downloaded` on the prepared Mac. The original first-drive review folder remains in `profiles/liberty/revision/extracted/Ann Arbor`. Select **Wet dusk** under **Restart at Main & Liberty** in the pause menu. Press W to accelerate, A and D to steer, S to brake and C twice from Chase for Cockpit.

For rollback, stop the game and point `SHERPAI_GAME_DATA` to `profiles/full-city` using its absolute path. The previous standalone folder and ZIP remain in `builds/pre-web-b8884ffa`. Follow [release](release.md) for the signed-in launcher. Keep the builds private.

## Reproduce

From products/simulation/gaming-simulation on the prepared Mac, allow about 5 GB for staging, the package and extraction, plus 1 GB per recorded drive. The APFS clone shares unchanged blocks. The pilot needs the staged inputs from the installed city, including the per-cell scenes. The standalone folder has only the runtime subset.

```sh
set -eu
D="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
P="$D/envs/world/bin/python"
G="$D/tools/Godot.app/Contents/MacOS/Godot"
export SHERPAI_GAME_DATA="$(mktemp -d "$D/profiles/liberty.XXXXXXXX")"
L="$SHERPAI_GAME_DATA"
cp -cR "$D/profiles/full-city/ann-arbor" "$D/profiles/full-city/gallery" "$L/"
ln -s "$D/tools" "$L/tools"
ln -s "$D/fixture-v1" "$L/fixture-v1"
offline_check() { /usr/bin/sandbox-exec -f tests/offline.sb "$@"; }
offline_check "$P" worldbuild/liberty.py
offline_check "$G" --path native --disable-render-loop --script res://ann_arbor/pack_liberty.gd
offline_check "$P" tests/compare_geography.py --full-city --godot "$G" "$D/profiles/full-city/ann-arbor" "$L/ann-arbor"
offline_check "$P" tests/city_coverage.py
offline_check "$G" --headless --path native --script ../tests/finish_pack.gd
for mode in '' --city --roam; do offline_check "$P" tests/offline.py $mode; done
"$P" scripts/package_city.py --data "$L" --output "$L/builds/Ann Arbor" --zip
ditto -x -k "$L/builds/Ann Arbor.zip" "$L/extracted"
(cd "$L/extracted/Ann Arbor" && shasum -a 256 --quiet -c SHA256SUMS)
```

The packer writes the staging profile's two manifests sequentially. Never point a running server at a profile being baked. For recovery from an interrupted bake, start with a fresh clone. The runtime looks for the Liberty scene within the mounted pack. Legacy packs do not need the scene. The ZIP contains the matching shader sources, native project, engine, notices and local data.

### Captures and timing

```sh
# Set L to the candidate profile. For the control, use D/builds/Ann Arbor as B.
B="$L/extracted/Ann Arbor"
export SHERPAI_GAME_DATA="$B/data"
mkdir -p "$L/review" "$L/drive" "$L/perf/clear"
offline_check "$G" --path "$B/native" --fixed-fps 60 --script "$PWD/tests/liberty_review.gd" -- "$L/review"
offline_check "$G" --path "$B/native" --fixed-fps 24 --script "$PWD/tests/liberty_drive.gd" -- "$L/drive" 10 2
ffmpeg -framerate 24 -i "$L/drive/%05d.jpg" -c:v libx264 -pix_fmt yuv420p -crf 17 "$L/drive.mp4"
R="$L/perf/clear"
offline_check /usr/bin/time -l "$G" --path "$B/native" --script "$PWD/tests/liberty_drive.gd" -- "$R" 0 2 auto 77 > "$R/perf.log" 2>&1
"$P" tests/liberty_metrics.py "$R"
# For the complete gallery use a fresh folder under the private profile.
# Set FFMPEG to a working local H.264 encoder if it is absent from PATH.
"$P" tests/liberty_gallery.py "$D/builds/Ann Arbor" "$B" "$L/paired"
offline_check "$G" --path "$B/native" --headless --fixed-fps 60 --script "$PWD/tests/liberty_dynamics.gd"
mkdir -p "$L/sector-check"
offline_check "$G" --path "$B/native" --headless --fixed-fps 60 --script "$PWD/tests/liberty_drive.gd" -- "$L/sector-check" 0 0 simulation 600
```

Use a fresh output directory for each drive. Weather 0 is clear, 3 night, 8 night rain and 10 wet dusk. Use 0 for chase or 2 for cockpit. Mode 5 is a fixed crossing camera in the movies and a view of the Pretzel Bell in the stills. Use movie mode 6 for the first pedestrian crossing. The old game lacks state 10. Compare night rain between builds. Add `--liberty-raster` to the still review to omit the precalculated field while retaining the new probes and art.

The replay and still scripts mute the process master bus before loading the game and fail if it becomes unmuted at startup. The gallery recorder and offline launcher tests also use Godot’s Dummy audio driver. They leave ordinary gameplay, preferences and system volume alone. Use `--audio-driver Dummy` on other graphical QA commands. The clips record consecutive 1280 × 720 game frames with two or three Jolt steps per frame and no audio track. Still views at 1920 × 1080 hold the player in lane 2138 and pause actors to eliminate camera drift. Do not derive FPS from either type of capture. The separate timing script caps at 60, counts engine draw advances, samples viewport CPU and GPU time and excludes the first three seconds. There are no image reads during measured passes. On a missed draw the harness can issue a non-presenting render and records this separately. Report engine draws independently. Only use the minimized `--disable-render-loop` mode for image capture or a labeled offscreen stress test. The early offscreen trial left Auto at the initial 120% because the normal draw counter did not advance. The revised harness feeds each non-presenting GPU sample into the controller. A separate short inspection can append `--sample` for stills with readback cost. Modes taa, metal and fsr disable MSAA and use native TAA, MetalFX temporal or FSR2 respectively. The mixed run uses `auto 600` with 75-second sectors and explicit repositioning. These sectors test loading, not a continuous 10-minute route.

## Evidence and limits

- The [street evidence](streets.md) identifies the bell and blue-gray canopy on the west, the orange trim of the Fritz Building at 223 S Main, and the lighter Binder Block on the east. The 2024 observations and [historical account](https://annarborobserver.com/the-pretzel-bell-building/) orient the work. The private OSM inventory supplies way 488659508 and way 493526513. Their west edges measure 12.36 m and 8.16 m. The added display bays, awning cuts, materials, transoms, bracket spacing and lamps are interpretations. No panorama pixels were used. See [asset terms](license-manifest.md).
- The field uses 32 azimuths and 14 samples per ray against 106 footprint and roof estimates on the existing terrain. Red stores visible sky, green an approximate diffuse contribution from nearby blockers, and blue a grade mask. Shaders combine those channels with the original drainage, tyre and repair textures. The mask fades over 12 m at its edges. It carries neither direct sun nor lamp shadows. The walls already encode paint and style in UV2. A conventional [LightmapGI](https://docs.godotengine.org/en/4.8/tutorials/3d/global_illumination/using_lightmap_gi.html) bake would need new charts and attribute storage. This field approximates street-level occlusion and warm fill, without tracing multi-bounce light, modeling drainage flow or illuminating every instance.
- Static layer 8 feeds overlapping [box-projected reflection probes](https://docs.godotengine.org/en/4.8/classes/class_reflectionprobe.html) after nearby geometry loads. Weather changes discard old captures. The player, traffic and pedestrians do not enter these cubemaps. Screen reflections can still drop moving objects. Cabin mirrors use separately rendered views. The wiper pivots and water-clearing mask use the same crank angles. Only the driver-side exterior mirror is simulated in the cabin.
- The [Tevy v1 sedan](https://tevy.dev/models/family-sedan) remains the source. The Blender re-export returned an identical GLB digest. The Godot reimport had a body and four pivots, with a 2.83 m wheelbase, 1.59 m track and 0.334 m wheel-center height. The cabin remains separate native geometry. There is no manufacturer calibration claim. The new weather selection uses the existing wet grip coefficient. The fixture reached 16.04 m/s after acceleration and used 8.90 m for its combined braking and reverse test.
- Original signal orientation served cross traffic at Liberty. The added head displays the northbound phase of the existing simulated cycle. Timings and hardware placement are illustrative. The automatic replay now observes the northbound markings ahead of the junction centers. Human control stays manual. The replay check is not a traffic safety guarantee.

## Tool trials on Apple Silicon

Versions and results supplement the [tool matrix](tool-matrix.md). All scratch tests used the existing arm64 Godot 4.8 6b1d9928d and the local network-denial policy. No bridge, Python interpreter or DCC application is packaged. No vendor received local assets.

| Tool and upstream revision | Trial and decision |
| --- | --- |
| [OREBRON](https://github.com/OREBRON/godot-mcp/tree/ff65bf18f128dbf471336b9710b9ddfe468ca7ce), Dec 10 2026, 896 KiB checkout | Ran its game-side harness on a disposable project using a one-use token and loopback WebSocket. A 300-node live page took 240 ms and a fresh 1280 × 776 PNG took 309 ms. The Go server and editor debugger were not tested. No latest release or installed Go toolchain was available, and no repository license was identified. Keep the trial local. Use the direct CLI for the reproducible multi-frame runs. |
| [Coding-Solo](https://github.com/Coding-Solo/godot-mcp/tree/1209744fad78f3998f98c7394fd0f6ef50da5281), Apr 16 2026, MIT, 32 MiB built | Isolated stdio build with Node 26.0.0, package 0.1.1, server reported 0.1.0. Version and project structure took 17 and 18 ms. Its 14 tools did not offer an equivalent live screenshot or scene-tree query. Keep the CLI. |
| [QGIS MCP](https://github.com/jjsantos01/qgis_mcp/tree/e37bf6f095e1658a8939cb7d8467c1e61d138bd2), Sep 30 2025, 488 KiB checkout | QGIS 3.44.15, Python plug-in handlers tested directly without starting the code execution socket. Two EPSG 32617 GeoJSON polygons loaded at 311.7968 and 308.7406 m², agreeing with Shapely. The CLI wrote a GeoPackage via native geometry repair. Keep the existing scripted joins. No license found for bundling the community bridge. |
| [Blender MCP](https://github.com/ahujasid/mcp-for-blender#telemetry-control), 2.6.6, GPL-3.0, and Blender 5.3.1 | Reused the prior MCP-authored .blend and ran background bpy with auto-execution disabled. The exported 918,760-byte glTF reimported as five meshes. No fresh interactive session was required for this test. |
| [Poly Haven](https://polyhaven.com/license), [Material Maker](https://github.com/RodZill4/material-maker), [ambientCG](https://docs.ambientcg.com/license/) | Retained pinned CC0 asphalt and the existing 1.8 procedural maps for both looks. No new material library was downloaded. The [Meshy bridge](https://docs.meshy.ai/en/api/local-mcp) requires remote service access and was left unused. Existing [MPS trials](model-evaluation.md) did not justify another generation pass. |

No subscriptions or new weight downloads. Scratch tools were not registered. External networking was denied during the smoke probes, without an independent audit of all telemetry code. The CMU retarget test is described below. [FreeMoCap](https://docs.freemocap.org/tutorials/blender/) needs a capture session and [Object Capture](https://developer.apple.com/documentation/realitykit/creating-3d-objects-from-photographs) needs overlapping source photography. [Chrono](https://api.projectchrono.org/wheeled_tire.html) remains a possible tire reference. No physical tire data was fitted. There is no matched Unreal result or migration proposal.

## First drive review on the 24 GB M5 Pro

The private archive built from `ebbab4b` is in `profiles/liberty/revision/builds`. Its SHA-256 sidecar and the extracted file manifest passed. The 749,613,644-byte ZIP is 466,274 bytes larger than the previous installed ZIP. Extraction with ditto took 2.35 s. The package contains 2,883 files before the checksum list. The first instrumented cold launch reached the fully populated replay in 61.82 s. Warm replay starts took 3.37–3.45 s. These include the harness waiting for tyre contact and 24 resident cells. The earlier 42.2 s measurement in [the full-city guide](full-city.md) used a different readiness criterion.

### Camera and route notes

- The player pose for the stills is (−454.803, 16.236, −168.179) in local engine metres. The west-facing shopfront camera is (−461.764, 17.620, −199.695), vertical field of view 59°. Capture logs record the transforms. Clear disables glow. The normal moving Ultra views keep its effects. The two candidate still sets differ by the street field switch. The old and new game differ by geometry, materials, environment, signal and probes together. Traffic uses the same starting configuration and crowd seed 418. Asset arrival order, actors, lamp phase and temporal history may diverge.
- On the wet cockpit replay around 6–9 s, the driver lets people cross before Liberty. An earlier camera driver hit a person here at 4.9 s. The controller now checks predicted foot traffic as well as vehicle corners. The seated view shows moving wiper arms and beading. The dashboard still has a simple silhouette. Text and orange needles are easier to read than the dark instrument surround. At night the paired mirrors are small and can appear out of step.
- At 20–24 s the stop is approximately 5 m before the first crossing stripe at northing 181. Both the chase and windshield views show the northbound red lens. The bell canopy, brick corner and pale east wall orient the junction. Upper windows, shop lighting and the long sidewalk still repeat. The added east bays carry real depth. The static curb view looks west, so it primarily checks preservation of the previous work.
- At 28–32 s the illuminated pickup crosses after the signal changes. The test driver waits. The chase roof picks up bright building and sky shapes while the roadway has separated highlights. Two white pickups look almost identical. Screen-edge cutoffs and relatively uniform lit windows remain visible. A stable off-screen reflection of each individual moving object is unproven. No planar mirror puddle or simulated transport through glazing was added.
- Around 40–48 s check the second signal and queue at Washington. At 68–78 s the drive crosses northing 320 and exits toward Huron. Watch the crown and curb transitions. The retained static sky field makes a subtle difference compared with the raster setup. The much more visible change comes from the layered shops, wet materials and cockpit. No controlled under-awning car pass, architectural survey, or real-time ray tracing claim is supported.

### Frame pacing

The replay used arm64 Godot 4.8 Metal Forward+, Auto starting at Cinematic, a 3024 × 1834 window and a 60 Hz cap. The graphic workload includes traffic, people, sound and streaming. The times below cover seconds 3–77, excluding startup. Intervals accumulate updates up to an engine draw advance. GPU and CPU p95 cover the main viewport. CPU here excludes physics, drivers and other game work. No frame generation was used. Engine submissions are different from display presentations. Xcode Command Line Tools lacked xctrace, so there is no GPU capture, glass-to-glass latency or measured display cadence. A focus or scheduling stall can affect these figures.

| Build and cockpit | Internal 3D scale | Draws/s | p50 / p95 / p99 ms | Max ms | Over 33.3 ms | CPU / GPU p95 ms | RSS / footprint GB |
| --- | --- | ---: | --- | ---: | ---: | --- | --- |
| Installed clear | 94% | 59.96 | 16.47 / 19.64 / 20.11 | 25.28 | 0 | 1.00 / 15.38 | 1.16 / 4.11 |
| First clear | 88–94% | 56.16 | 15.74 / 25.71 / 26.65 | 33.61 | 1 | 0.90 / 16.17 | 1.22 / 4.58 |
| First wet dusk | 88–100% | 55.12 | 15.88 / 24.57 / 29.09 | 3067.05 | 3 | 0.99 / 16.30 | 1.17 / 4.59 |
| Revised wet dusk | 72–100% | 58.92 | 16.68 / 18.03 / 22.68 | 825.16 | 4 | 1.00 / 13.12 | 1.20 / 4.59 |

The revision alternates mirror updates at intervals of at least 32 ms, removes secondary screen effects from those views and reserves 3 ms in the adaptive cockpit budget. The internal image ranged from about 2177 × 1320 to 3024 × 1834. Its warmup and drive included 66 non-presenting fallback draws. The first wet run had a long period of updates with no draw advances. The revised run had an 825 ms interval at 7.18 s, with a 13.27 ms main GPU sample there. Neither stall has been isolated to a renderer cause. This is an encouraging direction with a sharpness cost. It misses the 60 FPS and 18/22 ms targets. Do not authorize a city rollout from this table.

### Geography, simulation and acceptance

| Area | Verified in this pass | Art review status |
| --- | --- | --- |
| Whole city | Existing 75.832217 km² boundary plus 220 m buffer. Zero uncovered square metres. All 3,568 cell keys, 115,294 lanes and 2,734 navigation tiles retained. The measured source, near and far paint offsets remain about 4 mm. | No citywide appearance signoff. Original procedural districts remain available. |
| Main, Liberty and Washington | Three physically driven cells on the pilot. Free Roam retains the full graph. | One junction reviewed from three stations. Two additional east shopfront treatments. Existing west landmarks retained. |
| Collingwood, Fuller and Barton | Two 75-second sectors at each start plus two on Main. The last headless sweep drove 3,709.73 m total with 1,657 traffic edges and zero player body contact ticks. | Streaming and driving samples only. No certification of bridge decks or visual fidelity. |
| Campus and other districts | Existing data retained. South State and North Main checked in the spawn regression. | Next route should connect to Angell Hall and Burton Tower after the block passes. |

In the accelerated 600 s simulation, 174 distinct cell keys streamed with at most 25 resident. There were 19 physically visited cells. Logical attached scene payload totaled 47.05 MB including LOD replacements. This excludes shared resources, OS caching and physical SSD traffic. Peak engine static allocations reached 474.61 MB. A 10.7–11.7 ms attachment is expensive relative to a frame. These sector tests reset the car between starts. They exercise loading and simulation independently from sustained display performance. Earlier sweeps found a collision at lane 95156 on Fuller and overshoot beyond a terminal lane at Barton. The QA controller projects a vehicle's lateral extents, slows for sharp bends, respects stops and brakes before a dead end. This is separate from manual steering and the AI traffic planner.

The network-denied track, city and Free Roam launcher tests on the revised build used the game-only loopback service. The fixture drove 86.31 m with local sound and textures. The city traversed 1,314.26 m with 91 distinct cells and 25 resident. Free Roam traveled 276.65 m, with 17 arrivals, 32,184 animated ticks, 62 traffic edges, seven audio tracks and 12 captures. The first launcher replay received a close request after 20 seconds. The complete rerun passed. All 12 landmark stations reported ground contact. The landmark process emitted one ObjectDB warning at exit. The revised standalone headless journey exercised pause, resume, graphics, camera, reset, 62 lane transitions, a crossing and 297.97 m. It skips fullscreen. A forced frame-limit exit of the headless player printed an ObjectDB cleanup warning. The ordinary journey exited cleanly. The full pack checker needs the authoring project's façade definitions. With that project and the extraction's data it checked 6,409 texture bindings, 920 lamps, 13 families and 17,882 finishes without failures. Neither the hosted site nor the installed launcher profile changed.

### Sedan tests

Run `tests/liberty_dynamics.gd` with the bundled project. The existing 1,490 kg sedan, six forward ratios, 223 Nm nominal peak, grip 1.0 and wet grip 0.74 are simulation parameters. No model-specific road test was available. At 60 Hz Jolt the straight-line entry was 13.41 m/s. Times to reach it were 4.32 s dry and 5.93 s wet. Braking to below 0.60 m/s took 9.19 m and 10.08 m. Stopping the test there avoids selecting reverse. A constant steering input of 0.39 for six seconds produced yaw changes of 4.17 and 3.27 radians. Both slaloms registered five direction changes. The separate 5 cm lip and 4% grade retained four loaded wheels. These checks are a regression baseline. The combined-force limit and lateral slip estimate still need real tyre data, slip ratios, brake bias and instrumented calibration. Existing audio plays during simulation. Load-layered recordings and a critical listening pass remain open.

### Motion lab

The data used in this project was obtained from [mocap.cs.cmu.edu](https://mocap.cs.cmu.edu/). The database was created with funding from NSF EIA-0196217. [Subject 16](https://mocap.cs.cmu.edu/search.php?subjectnumber=16) provides a walk (15), a slow walk to stop (33), and a 90° left turn (27). About 0.8 MB of ASF and AMC input is pinned by digest in `tests/liberty_motion.py`. The source allows inclusion in products and excludes resale of raw or converted data. The trial stayed under the private lab. The installed game's own five character sources and animations remain unchanged. These are a comparison with existing [CC0 bodies](license-manifest.md), without any new vendor upload, actor recording or weights.

Blender 5.3.1 converted the 120 Hz joint angles to 30 Hz keyed positions, saved an editable scene and sampled the transformed markers. In Godot 4.8, both 55-joint skeletons used a hip rotation and 14 directional mappings. The second run scaled root motion by leg length and removed the height bias relative to the lower source toe. Here, drift measures median horizontal speed of the target toe joint while the corresponding source marker is below 85 mm and moves less than 6 mm per sample. This proxy cannot measure sole penetration on a curb.

| Motion at 30 Hz | Samples | Walker raw → corrected m/s | Hiker raw → corrected m/s |
| --- | ---: | ---: | ---: |
| Walk, frames 1–118 | 93 | 0.099 → 0.058 | 0.116 → 0.055 |
| Stop, frames 119–190 | 85 | 0.051 → 0.043 | 0.059 → 0.040 |
| Turn, frames 191–251 | 34 | 0.155 → 0.087 | 0.171 → 0.080 |

The 8.37 s side-by-side clip in `lab/motion/retarget.mp4` shows the walk until 3.93 s, stop until 6.33 s, then turn. The arms and neck are stiff and the cadence is shared. Neither body passes a close-up review. These markers stay out of gameplay pending sole contact on slopes, shoulder twist and motion blending. Compare the [humanoid profile](https://docs.godotengine.org/en/4.8/classes/class_skeletonprofilehumanoid.html), AnimationTree and [TwoBoneIK3D](https://docs.godotengine.org/en/4.8/classes/class_twoboneik3d.html) against this swing-only control before choosing a production rig.

```sh
# LAB contains the four pinned subject 16 inputs. Use the authoring profile.
export SHERPAI_GAME_DATA="$L"
LAB="$L/lab/motion"
offline_check /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python "$PWD/tests/liberty_motion.py" -- "$LAB"
offline_check "$G" --headless --path native --script "$PWD/tests/liberty_motion.gd" -- "$LAB" --raw
offline_check "$G" --disable-render-loop --fixed-fps 30 --path native --script "$PWD/tests/liberty_motion.gd" -- "$LAB"
ffmpeg -framerate 30 -i "$LAB/%04d.jpg" -c:v libx264 -pix_fmt yuv420p -crf 16 "$LAB/retarget.mp4"
```

## Review files and remaining gates

Open `Review.html` at the private profile root. It uses three local image folders, two video folders and no external dependencies. The five candidate weather states have a raster and a field-enabled set at each of three stations. The four common weather states have a corresponding installed control. The ten silent videos include two controls, five full drives, two Liberty street cameras and the closer pedestrian crossing. Use the crossing clip at 5–9 s to check the orange jacket against the zebra paint. Use the evening intersection at 29–31 s to compare headlamp light on pavement with the cockpit glare. Individual actors can vary because navigation and tile preparation complete asynchronously.

Day and night rain controls use the installed engine and data. The installed version lacks wet dusk. These captures share the player start, weather index where possible and Ultra output settings. The camera controller and stop checks were refined during the review. Compare by position and signal, with timecodes as guides. In particular the straight runs are not a bit-for-bit deterministic traffic replay. Corrections for a previous one-tick cockpit capture delay synchronize the eye transform immediately before readback and check it against the seat to within 1 mm. The test controller does not change the manual driving camera.

The 30 s built-in numbers-only benchmark reached a nominal 60 updates/s at Cinematic Auto. It collected 1,621 frame intervals but only 309 GPU samples, p95 20.45 ms, p99 28.22 ms and one interval above 33.3 ms. Auto reached a low of 65% scale. The test cannot substantiate 60 presents/s. In the independent night-rain cockpit replay, 3,865 of the 4,289 intervals after warmup used manual draws. At 72–100% scale the combined p50/p95/p99 intervals were 16.88/21.73/25.79 ms, worst 58.78 ms, two above 33.3 ms. The main viewport CPU and GPU p95 were 0.77 and 17.26 ms. It reached 289.79 m with a 4.53 GB peak footprint. Keep this as a stress test.

[Godot 4.8 viewport modes](https://docs.godotengine.org/en/4.8/classes/class_viewport.html) reported 0 for native TAA, 4 for MetalFX temporal and 2 for FSR2. The two 80% trials submitted approximately 2419 × 1467 internally. During a 16 s clear approach, MetalFX showed a lower main GPU p95 (15.88 ms versus 22.94 ms) and lower interval p95 (20.83 versus 27.72 ms) than FSR2. Most of these draws were manual. The separate samples show legible gauges, people and trees, but the actors differ in position at the same update count. Reject the first native TAA timing run because the Metal renderer logged missing uniforms. There is insufficient evidence here to change the shipped scaling method. The [render server](https://docs.godotengine.org/en/4.8/classes/class_renderingserver.html) exposes the actual render-loop setting. Use that flag to distinguish the minimized capture mode from the player window.

The following work remains before expanding beyond the junction.

1. Recheck the slowest intervals with a foreground presentation trace and a cold and warm clear drive free of recording overhead. Resolve startup shader stalls, mirror pacing, foliage shimmer and lamp glare. Confirm probe fallbacks can hold identified shapes as the façade leaves the screen.
2. Inspect the cockpit near field, storefront variation and curb contacts in the playable build. Resolve late crossing traffic, duplicate vehicles and pose rigidity. Check local evidence for rooflines, slopes, stop markings and façade gaps. Procedural detail remains labeled as inference.
3. Repeat the same stations and budget tests before routing via campus. Complete the signal, residential and grade-separated sections in ordinary Free Roam. Keep the install, motion lab and candidate isolated until approved.

### Sustained review

The first long graphical run ended at 589.50 seconds before the requested endpoint. Its last measured distance was 3,643 m, with zero player body contact ticks. The partial CSV after warmup contains 34,897 manual render intervals, 825 advances of the engine draw counter, p50/p95/p99 of 16.66/17.98/25.76 ms and 62 spikes over 33.3 ms. The longest was 548.39 ms at 585.70 s. Keep this trace for diagnosis. The missing completion record excludes it from automated acceptance. All eight sectors were exercised. The drive starts on Main, then visits Collingwood, Fuller and Barton, returning to each with a different weather setting. The city pack stays mounted between sectors.

**Completed muted retry.** The uninterrupted 600-second Metal test reached 3,734.64 m across the eight sectors, including 19 physical cells, 174 distinct streamed cells, peak residency 25 and 47.31 MB of logical cell payload. The maximum attachment was 14.58 ms. There were 1,627 traffic edge completions, zero player body contact ticks and no renderer errors. The test used the extracted build, external network denial, muted master bus and Dummy driver. It exercised the sound logic without testing speaker output.

| Output | Internal 3D range | Manual renders/s | p50 / p95 / p99 ms | Worst ms | Over 33.3 ms | CPU / GPU p95 ms |
| --- | --- | ---: | --- | ---: | ---: | --- |
| 3024 × 1834 | 1966 × 1192 to 3629 × 2201 | 59.58 | 16.66 / 17.84 / 26.11 | 57.29 | 57 | 0.75 / 16.08 |

The 597.02 s after warmup included 35,570 forced non-presenting renders. Only 794 engine window draw advances were observed. These counters can overlap. Do not add them or interpret this table as display FPS. The process reached 1.22 GB maximum RSS, 4.64 GB peak footprint, 390 MB peak engine static memory and zero recorded swaps. The target p99 was missed. The silent TAA retest finished without a renderer error at native size with GPU p95 16.14 ms and interval p95 34.61 ms. Capture scheduling differed from the earlier temporal runs. Keep Auto and require a foreground trace before choosing a new preset.

The final clip audit decoded all 15,328 frames. The three synchronized cockpit files replaced the initial camera captures after checking for decoding errors, missing frames, blank images and body contact ticks. See `review/verification.csv` in the private profile. The data for the completed soak are in `perf/muted-0-0-auto-600`.

```sh
# Reproduce the sustained offscreen workload in a new folder.
B="$L/revision/extracted/Ann Arbor"
export SHERPAI_GAME_DATA="$B/data"
R="$(mktemp -d "$L/perf/repeat.XXXXXXXX")"
offline_check /usr/bin/time -l "$B/tools/Godot.app/Contents/MacOS/Godot" --audio-driver Dummy --disable-render-loop --path "$B/native" --script "$PWD/tests/liberty_drive.gd" -- "$R" 0 0 auto 600 > "$R/perf.log" 2>&1
"$P" tests/liberty_metrics.py "$R"
```

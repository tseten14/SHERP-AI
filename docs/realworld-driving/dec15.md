# Ann Arbor Driving Simulation review, December 15, 2026

The most visible changes are at downtown intersections. Preparing two campus materials during route planning removed a recurring hitch at the turn onto State. The traffic cache fix cut retained JavaScript memory at two minutes from 448 to 222 MiB in a dense 2 km replay. The larger pack requires more memory and had intermittent stalls during testing.

## Matched views

The left image shows main at `0bdf29c`. The right shows the revised geometry and materials. These pairs are headless screenshots downsampled for review. The loopback app rendered the views. No generative or retouching pass was applied. Moving actors, labels and traffic-induced stopping positions can vary.

![Main and Liberty. Follow the south curb and yellow divider.](review/dec15/liberty.jpg)

![Chase camera on the local route. Inspect the trunk trim, pavement and far curb.](review/dec15/chase.jpg)

[Church Street](review/dec15/church.jpg) · [University Avenue](review/dec15/university.jpg) · [Aerial](review/dec15/campus-aerial.jpg) · [I-94 control outside the photo crop](review/dec15/interchange.jpg)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Imagery from [USDA NAIP](../../apps/web/public/realworld/NAIP_2024.txt). See [campus atlas credits and CC BY-SA 2.0 terms](../../apps/web/public/realworld/capture/campus-facades-license.txt) for photographic surfaces by w_lemay.

## Findings and changes

- **Roads.** The old junction mask stopped at a convex hull, leaving angular corners. New fillets join eligible connected approaches, preserve divided roads and skip disconnected grades. Paint clears intersecting pavement. The road wear coordinates now use each endpoint’s own position. Wheel paths and seams fade with distance, and Balanced asphalt uses a regional texture origin across window changes. The centerlines remain mapped polylines. The inferred curb radii are not surveyed.
- **Lane alignment.** The local archive had totals without direction counts. On asymmetric roads, counting from the center displaced both the divider and traffic. Verified direction splits now inform the paint and outer-lane offsets together. No new turn permissions or collision shortcuts were added.
- **Buildings.** Corner-only sampling missed terrain troughs between corners. For fresh geometry, the wall base now spans the lowest clearance along every crossed terrain edge and diagonal. Upper floors and intentional openings keep their datum. The material gives lintels, sills, panels and shop transoms more depth using existing bay coordinates. [City design guidelines](https://www.a2gov.org/media/3j3jpgwk/ann-arbor-design-guidelines-12-13-12-small.pdf#page=39) informed the storefront treatment. Appearance is illustrative. No individual parcel survey or wholesale footprint replacement was performed.
- **Aerial.** Roof highlights lost detail under simulated daylight. A shared luminance curve softens highlights in both raster paths. Re-encoding the existing central 2024 TIFF at WebP quality 93 instead of 87 reduced RMS channel error against that TIFF from 3.85 to 2.93 on an 8-bit scale. The file grew from 2,234,370 to 3,216,040 bytes. The 3072 × 2688 dimensions, 60 cm source sampling, georeferencing and texture count are unchanged. No synthetic detail or new flight dates.
- **Sedan.** The rear lacked distinct reflectors and trim. [Blender source](../../scripts/sedan-rear.py) casts rays into the existing body, checks normals and topology, and writes a versioned library and a compact colored mesh. The high-detail sedan gets 120 triangles and one opaque draw. Paint response changed, and wheel transforms, driving dimensions, collision proxies and fallback models remain intact. To rebuild, run the script in Blender from the repository root with `DRIVING_OUTPUT` pointing to a new scratch directory. Keep the .blend outside the repository and compare the JSON with [the runtime file](../../apps/web/src/features/realworld/sedan-rear-v1.json).
- **Work per frame.** Thin ground batches had loose bounding spheres. Conservative boxes now exclude out-of-view ground from the main pass. Visibility is restored even if rendering throws. A prepared pack no longer needs another road-wear pass or a second spatial merge at startup. Traffic, shadows, actor detail and adaptive pixel budgets were left enabled under the same settings.
- **Streaming.** The 250 m Liberty replay hit the first campus photo and brick-paver shader uploads while turning. The visual pass alone made the worst interval worse, from about 50 to 67 ms. Capturing program changes during slow draws identified the pavers and a standard material. A two-material warmup experiment peaked at 33.3 ms twice. On hardware, online routes with small windows and a point near campus now request these maps during planning, upload them and compile just their materials against the active lights. Low quality, software rendering and prepared downloads avoid this path. It moves work to route preparation, with up to three extra maps requested early. It cannot guarantee shader readiness on a slow connection.

## Measurements

Apple M5 Pro Mac17,9, 24 GiB unified memory, Darwin 25.6 arm64. Node 26.0.0, production Next build, Playwright Chromium 159.0.8154.6 headless on ANGLE Metal. Viewport 1280 × 800 at DPR 1, final surface 1280 × 678, clear daylight, default aerial layer. No frame cap override. No other benchmark deliberately ran during the paired samples. Background load, caches and browser scheduling varied.

[Individual run data](review/dec15/metrics.json) include the road and lane iterations, the material pass (`after`), and the online streaming correction (`final`) and the traffic cache fix (`fixed`). Stationary results and Dexter were collected before the memory-only fix. The small-window correction only runs during online route planning. Each slash separates two runs. Low FPS is 1,000 divided by the mean of the slowest 1% of intervals.

| Scenario | Average FPS before → after | 1% low before → after | p99 ms before → after | Retained JS MiB before → after |
|---|---|---|---|---|
| 2 km offline Reality+ replay | 60.03 / 60.03 → 59.94 / 60.03 | 53.87 / 53.80 → 45.43 / 54.16 | 18.1 / 18.3 → 18.1 / 18.1 | 228 / 228 → 219 / 219 |
| 2 km offline dense traffic | 60.02 / 60.01 → 60.01 / 60.00 | 49.88 / 52.74 → 53.30 / 53.55 | 19.2 / 18.6 → 18.4 / 18.4 | 245 / 244 → 220 / 220 |
| Online stationary Balanced | 60 / 60.01 → 59.99 / 60.01 | 53.40 / 56.82 → 56.02 / 56.34 | 17.5 / 17.5 → 17.8 / 17.7 | 97 / 97 → 97 / 97 |
| Online stationary Reality+ | 60.01 / 60 → 60 / 60.01 | 56.66 / 56.02 → 56.50 / 55.33 | 17.6 / 17.7 → 17.6 / 17.9 | 99 / 99 → 99 / 99 |
| Online Liberty → State, 250 m | 59.68 / 59.68 → 60 / 60 | 39.86 / 39.90 → 59.52 / 59.52 | 16.8 / 16.8 → 16.8 / 16.8 | Not collected |

The Munger replay advances one 1/60 wall step per frame at 8×. The busy drive uses wall time at 8× with 96 vehicles and 80 people. Both run for 12 seconds each. Stationary samples are six seconds. The monitoring hook times perspective draws, samples GPU queries every eleventh frame and records the fixed-step clock. The separate 14:00 Balanced streaming harness pins the route response and measures browser animation intervals for the trip. It exercises the actual world loader. The normal UI separately requested live routes.

- Replay median draws changed from 309 / 308 to 309 / 311, triangles from 707k / 705k to 716k / 716k. Submission p95 changed from 2.3 / 2.3 to 2.5 / 1.8 ms. GPU p95 changed from 4.80 / 5.27 to 5.10 / 4.88 ms. The intermediate lane pass had a 55.3 ms spike. The visual pass stayed under 20 ms in both runs. The first run after fixing traffic memory had one 38.6 ms interval. Two additional isolated replays produced 60.03 FPS (low 52.49, worst 20.4 ms) and 60.03 FPS (low 53.73, worst 19.3 ms).
- Balanced stationary draws fell from 309 to 306. Reality+ rose from 528 to 538, with roughly 3% more triangles. Online CPU submission p95 increased from 1.8–1.9 to 2.7–2.9 ms in Balanced and 2.3–2.8 to 3.1–3.4 in Reality+. GPU p95 increased from 3.43–3.65 to 4.02–4.06 ms and 4.29–4.65 to 5.08–5.14 respectively. There is less headroom on slower GPUs.
- Replay time to ready changed from 4.68 / 4.08 to 4.29 / 3.37 seconds. Busy runs changed from 4.30 / 4.17 to 3.87 / 3.67 seconds. Online Balanced changed from 5.20 / 3.51 to 4.20 / 3.07 seconds. Reality+ changed from 3.78 / 3.47 to 3.40 / 3.09 seconds. First loads are variable.
- The Liberty turn covered 10 / 9 scene centers before and 9 / 9 after. Maximum intervals were 50.0 / 49.9 ms on main, 66.7 / 66.6 ms after the visual pass, 33.4 / 16.8 ms after warmup and 16.8 / 16.8 ms after the traffic fix. Median acquisition times changed from 94 / 83 to 94 / 92 ms and mesh times from 100 / 101 to 117 / 114 ms. Background loading overlapped the drive. Faster rendering at the handoff does not establish faster world generation.
- The fast Dexter–Ann Arbor Road run used a 500 m window and 8× playback. It saw 8 centers before and 7 after. Both averaged 60.00 FPS with a 59.52 low and 16.8 ms maximum. Acquisition and mesh medians changed from 74.6 / 70.4 to 82.2 / 78.3 ms.

### Stress and interaction checks

Before the cache fix the 5 km Reality+ pack ran twice at 8× for 120 seconds with live endpoints blocked. Under concurrent regression load it finished five trips at 59.48 FPS, low 27.36, p99 19.2 ms and maximum 462.9 ms. Alone it finished four trips and part of a fifth at 59.89 FPS, low 42.92, p99 19.2 ms and maximum 192.4 ms. Three intervals over 33.5 ms clustered around second 95 in the isolated run. The cause is unresolved. Do not use these results as a guarantee of smooth 5 km playback.

The two runs took 9.62 and 13.64 seconds to ready and retained 771 and 772 MiB of JS after forced collection. During the isolated run reported JS heap reached 1,774 MiB at the 90-second sample. Geometry count went from 5,638 to 5,639, textures from 98 to 101, main-thread task occupancy averaged 46.6%, and the GPU query p95 was 6.90 ms. The browser does not expose complete GPU residency or unified memory attribution. There was no equivalent 5 km baseline in this review.

A 180-second 2 km stress run at 4× with 96 vehicles and 80 pedestrians completed three trips during regression testing. The average was 59.97 FPS, with a 49.44 low, 18.3 ms p99, 80.3 ms maximum and three hitches above 33.5 ms. The benchmark process and its children peaked at 2,624 MiB of summed resident memory during startup. Average CPU was about 50% of one core after startup. This measure double counts shared pages and excludes the server. At exit the page retained 388 MiB of JS. This prompted the cache investigation below.

### Traffic memory

The CPU heap sampler attributed most retained allocations to the grid that identifies nearby traffic. A lookup closure shared scope with a predicate referencing the previous grid. V8 kept the entire chain of replaced grids alive as vehicles moved. A 72-actor Node probe replaced the index 1,000 times and checked weak references after collection. All 1,000 survived before the fix. Building the new index in a separate function left only the current one. Disabling traffic also drops the index. The regression test counts replaced actor instances and checks reuse of unchanged membership.

In a separate diagnostic, the same 2 km route ran with 96 vehicles and 80 pedestrians at 8×. We forced collection at second 1 and every 20 seconds. At 1 / 20 / 40 / 60 / 80 / 100 / 120 seconds, retained JS was 220.4 / 261.1 / 297.9 / 334.2 / 373.9 / 409.1 / 447.9 MiB before and 216.2 / 221.4 / 222.4 / 221.1 / 221.9 / 222.1 / 222.0 MiB after. This removes the steady increase over the observed interval. Timing results from forced-collection runs are excluded from the frame comparisons. Driving and regression loads overlapped, and traffic and trip counts varied.

After fixing traffic retention, the isolated 5 km drive ran another 120 seconds. Time to ready was 8.32 seconds. It averaged 59.90 FPS, with a 42.54 low, p99 of 19 ms, a 92.3 ms maximum and 8 intervals over 33.5 ms. Retained JS was 677 MiB. The pack still needs considerable memory even with the cache fix.

Two sets of six dense-traffic trials each completed 1,274 m per trial. Neither set had bare capsule contacts. Each had one near-zone entry. The longest stops were 23.05 and 23.85 seconds. The controlled clock passed 1×, 2×, 4×, 8× and 1×. Three separate sessions received HTTP 200 from the unmocked online route API, started a route, changed cameras nine times, paused, resumed, switched to the prepared pack and back, and navigated to settings. All three ended with zero Driving canvases and about 4 MiB of retained JS in the new document. This checks full navigation. It cannot prove the absence of leaks in every retained workspace. Traffic step p95 was 0.4–0.6 ms. The 27 camera key presses took roughly 5–21 ms to the next main-camera submission, including browser scheduling. Display latency and a before-change input sample were unavailable.

## Running locally

Use the [local setup](README.md#try-the-branch) and a valid account. Start the local server, sign in, choose **Ann Arbor Offline** and wait for the saved scene. The paths are `/maps/realworld-simulation?driving=offline&radius=2000` and `/maps/realworld-simulation?driving=offline&radius=5000`. Keep loopback running. Choose **Calculate route**, then **Start route**. Radius changes clear the route. Use Online for trucks. Automated offline runs rejected non-loopback browser requests, live world, tile, transit and route endpoints from navigation onward, and late asset fetches while driving. This was a browser isolation check with an authenticated localhost server. The machine’s network stayed up. A separate blocked run loaded 2 km → 5 km → 2 km and calculated a route in each region. Retained JS was 215 → 698 → 243 MiB. Only local manifest, street and prepared scene requests were needed for map data.

The verified areas are squares centered at −83.743153, 42.27467 in local east/north metres. Half extents are 2,000 m and 5,000 m, with a 40 m route inset. The archive is larger, spanning −83.835…−83.645 and 42.205…42.345. The broad local aerial and USGS grid span −83.767…−83.721 and 42.260…42.294. The new central photo spans −83.753…−83.733 and 42.272…42.285. Terrain and photography have less coverage than streets. Outside the photo area expect generic ground. Outside available terrain, flat fallback is possible. Out-of-pack and disconnected routes are rejected.

### Disk and provenance

The isolated checkout uses about 508 MiB for map-data including the bundled archive and its compressed copy, plus 30 MiB under public/realworld including 7.4 MiB of captures, 6.9 MiB of mobility assets, local elevations, tree and ground textures and lighting. Browser caches and build outputs are additional. The local Driving snapshot and prepared sources were reused. New network data for this pass consisted of selected OSM records. The 73 retained lane records are versioned below. No commercial tile scraping or model-weight downloads were required.

| Installed local file | Bytes | Buildings | Road records | Trees | SHA-256 |
|---|---:|---:|---:|---:|---|
| ann-arbor-driving-2026-12-07.mbtiles | 102408192 | — | — | — | `9742132ba08d2ffe59f08ddb0255843ae3fff71f122dd4c790455a5d96e3375a` |
| ann-arbor-reality-plus-2km.scene.gz | 62939907 | 11534 | 11056 | 23416 | `8705c6184d84fe4747b1251462d0d64883a24da87aa9c75bc823711f7e4298dd` |
| ann-arbor-reality-plus-5km.scene.gz | 238778759 | 36409 | 35733 | 71514 | `8ef8794c6824668f506d8a57d5c7404b4b95269c542577cb9bcb3744176f3412` |

The original packs were 59,548,439 and 224,709,113 bytes. A trial rebuild lost measured heights, so it was discarded. The refresh preserves the original terrain, buildings, colliders, signals and 842 LiDAR heights in each pack, rebuilding street surfaces, tree selection, traffic layout and spatial batches. Most heights are still estimated. The footing change applies to freshly generated buildings. Old installed packs still open with their original street geometry.

The three large local files are excluded from Git. A fresh clone needs its own data. To update matching original installed files, run from the root with Node 22.15+ and fresh output paths. The script checks the street graph and archive identity, rejects previously refreshed input, writes exclusively and decodes each result for validation.

```sh
node --max-old-space-size=7800 scripts/refresh-driving-scene.mjs 2000 /tmp/new-2km.scene.gz
node --max-old-space-size=7800 scripts/refresh-driving-scene.mjs 5000 /tmp/new-5km.scene.gz
```

Keep backups of both original files. After validation, install the corresponding output under its table name in `apps/web/map-data/` and restart. The isolated review worktree already has both refreshed packs. A browser-only cache is insufficient input to this script. Without an installed pack use the existing online preparation flow before disconnecting.

The prepared paths load one bounded region into memory, decode in a worker and upload in batches. They do not page individual blocks off disk while driving. Online uses predictive moving windows. The older indexed 1 km mode remains separate. The full 400-window preload was not verified. Whole-city offline coverage, manual steering, and indefinite stability are outside the evidence here.

## Reproduction and diagnostics

From the checkout root with the loopback test account configured and `PLATFORM_PROBE_ORIGIN` set to the production server, run these separately. The turn harness expects Playwright’s local authenticated storage state for that origin. In the final run the harness signed in to the same server directly because the parallel regression server uses a separate database.

```sh
SPEED=8 RUNS=2 DRIVE_SECONDS=12 SAMPLE_MS=6000 BENCH_LOCAL_ONLY=1 COLLECT_HEAP=1 node scripts/benchmark-driving.mjs /tmp/measure offline-replay offline-busy balanced plus streets
SHERPAI_DRIVE_RATE=8 SHERPAI_DRIVE_TURN=1 node docs/realworld-driving/drive.cjs "$PLATFORM_PROBE_ORIGIN" /tmp/turn.json 2 /tmp/turn.png
SHERPAI_DRIVE_RATE=8 SHERPAI_DRIVE_FAST=1 SHERPAI_DRIVE_RADIUS=500 node docs/realworld-driving/drive.cjs "$PLATFORM_PROBE_ORIGIN" /tmp/fast.json 1
OFFLINE_RADIUS=5000 SPEED=8 DRIVE_SECONDS=120 BENCH_LOCAL_ONLY=1 COLLECT_HEAP=1 node scripts/benchmark-driving.mjs /tmp/large offline-route
BENCH_LOCAL_ONLY=1 node scripts/benchmark-driving.mjs /tmp/traffic offline-clock offline-interactions
SPEED=8 DRIVE_SECONDS=130 BENCH_LOCAL_ONLY=1 COLLECT_HEAP=1 BENCH_GC_PROBE=1 node scripts/benchmark-driving.mjs /tmp/gc offline-busy
SPEED=4 DRIVE_SECONDS=180 BENCH_LOCAL_ONLY=1 COLLECT_HEAP=1 node scripts/benchmark-driving.mjs /tmp/extended offline-busy
```

### Lane data

[OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. The [73-row extract](../../apps/web/src/features/realworld/directional-lanes.json) lists way ID, version, first and last longitude/latitude pairs, forward and total lanes. Query the OSM API v0.6 way history at the recorded version to reproduce the split. For example [South Main Street](https://www.openstreetmap.org/way/441448224/history/14) has one forward and two backward lanes. Both sides of the local archive lacked directional counts. We selected two-way three- and five-lane ways with a vertex between −83.757 and −83.728, 42.269 and 42.286. The way version must predate the street snapshot, both ends must agree in order within 0.000001° combined longitude and latitude error, and both positive counts must sum to the archived lane count. Live directional tags take precedence. The extract adds no turn permissions. Lane width and exact paint remain schematic.

### Tool evidence

`codex mcp list` showed the existing Blender connection among the requested tools. Temporary diagnostics used separate headless sessions. No graphics service, model, MCP server or paid dependency is required to run the feature.

| Tool | Check and limits |
|---|---|
| [Blender MCP](https://github.com/ahujasid/mcp-for-blender) | Blender 5.3.1, add-on 2.8, protocol 21, GPL-3.0. Executed the sedan fitting code against 16,705 vertices and 15,915 triangles. The source library uses unlinked objects removed after export. |
| [Spector.js MCP](https://github.com/BabylonJS/Spector.js/tree/master/mcp) | MIT, checkout 0e8d1fc, MCP 1.0.0 and Spector.js 0.9.33. Temporary launcher pointed at the installed headless shell and Metal. Captured GL state and shaders on the offline page at four poses. No GL errors reported. Main, aerial, traffic and street captures had 340 / 103 / 153 / 150 draws before and 170 / 76 / 81 / 109 after. The numbers of clear passes varied between captures. These are snapshots, unsuitable for estimating a percentage speedup. Use the timed renderer samples above. |
| [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) | Apache-2.0, 1.12.0. Attached over loopback CDP to the same headless page with usage stats and CrUX disabled. Inspected console and recorded three-second traces. Each had 169 animation callbacks, three minor collections and no major collections. Longest callback changed from 4.25 to 6.93 ms. The network panel attached after boot, so offline assertions use Playwright interception. |
| [QGIS MCP](https://github.com/jjsantos01/qgis_mcp) | Snapshot e37bf6f, plugin 1.0, QGIS 3.44.15. Ran the plugin command handlers directly in an isolated offscreen QGIS process. Ping, raster import and layer enumeration succeeded. EPSG:4326 bounds and dimensions matched the central image. GDAL independently read it. No socket server or persistent install. No explicit plugin license found in this checkout, so no redistribution. |
| [Playwright](https://github.com/microsoft/playwright) | Apache-2.0, 1.65.1 automation API. Used the repository test runner directly, including offline interception, live routes, camera, controller and GPU measurements. No separate Playwright MCP required. |
| [Godot MCP](https://github.com/Coding-Solo/godot-mcp) | MIT. No Godot project or import step in this Three.js path. No installation or runtime test. |

MapAnything, Hunyuan3D, TripoSR and UniRig had no reconstruction or rigging task with stronger evidence than the measured mesh. Existing textures, HDR lighting and shaders covered the uses considered for Poly Haven, Material Maker and FastNoise Lite. The new trim already fits in one small untextured mesh. A gltfpack or meshoptimizer conversion of the shared vehicle library would expand scope without a measured benefit.

### Regression and integration

The initial focused runs passed 34, 36 and 56 tests. The first two full production runs each passed 335 tests including all 247 Driving tests. After adding the traffic memory test, the complete run passed 336 tests including all 248 Driving tests. Eleven mapping, GeoData and CV tests were skipped by their environment conditions. No failed tests were excluded.

Production build, strict ESLint, TypeScript, 29 Node unit tests, 2,075 crossing controls, documentation checks, npm audit, branch secret scan and whitespace checks passed. The browser tests covered street geometry, materials, the car and truck, collision and braking, yielding, streamed roads, camera, pause and resume, weather, layers, local routing, cache repair, context recovery and keyboard and phone layouts.

Changes are confined to the Driving feature, its tests, assets, aerial pipeline, scripts and documentation. No shared navigation model, account logic, UI, dependency manifest, server configuration or Gaming Simulation files changed. The branch started from `0bdf29c`. Gaming development was isolated and was not merged or tested as part of this branch. Recheck main and rerun the complete suite before an approved sequential merge.

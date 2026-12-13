# Ann Arbor Offline • December 13, 2026

## What changed

Reality+ now starts with High vehicle and pedestrian detail for the 2 km and 5 km downloads. With a hardware GPU and a 2× display the renderer can draw the full 3200 × 1556 driving surface in a 1600 × 900 window. Slower devices retain adaptive resolution. The software renderer keeps the lower pixel budget.

The worker joins adjacent opaque surfaces and preserves their texture seams and layer controls. Supported GPUs submit groups of street fixtures in one call. Each fixture can still give way to its close-up model. The renderer keeps nearby detail in the scene graph, reuses tree transforms and checks tree visibility a block at a time. Minimap labels that cannot fit are removed before sorting. The map retains all 71,514 eligible trees in the larger scene. The old limit stopped at the first 9,500 source records.

## Normal playback

The headless test used a local production build on an Apple M5 Pro, Chromium with Metal, 1600 × 900 at device scale 2, daylight, clear skies and the preset route from Munger Graduate Residences. Default population limits were 54 vehicles and 48 pedestrians. Sampling starts after preparation and route start. It includes hiding the side panel and excludes initial scene loading. The headless display ran at about 60 Hz.

| Radius | Speed | Sample | Average FPS | 1% low FPS | p99 frame | Longest frame | Frames over 33.5 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 km | 8× | 14 s | 60.08 | 53.76 | 18.3 ms | 19 ms | 0 |
| 5 km | 1× | 14 s | 60.08 | 52.42 | 18.8 ms | 19.6 ms | 0 |
| 5 km | 4× | 14 s | 60.00 | 43.67 | 19.2 ms | 39.7 ms | 1 |
| 5 km | 8× | 14 s | 60.07 | 39.06 | 18.5 ms | 33 ms | 0 |
| 5 km | 8× | 60 s | 60.08 | 41.39 | 18.5 ms | 33.5 ms | 0 |

The first four samples preceded the final change to align the tree trunks. The minute-long drive used the final build with external requests and live route, world, terrain and transit endpoints blocked before navigation. The car completed two trips at 23 and 45 seconds from the start of recording, then began a third trip. The run measured 3,637 frame intervals and found no missing simulator assets, external requests, late route or asset requests, or WebGL errors. A separate clock test checked moving vehicles, walkers and signals at 1×, 2×, 4×, 8× and back to 1×.

## Aerial imagery comparison

The following 30-second runs used the same local-only 5 km Reality+ preset at 8× and the hardware above. Each started in a fresh browser. Traffic and route timing varied across runs.

| Aerial layer | Average FPS | p95 frame | p99 frame | p95 GPU | Frames over 33.5 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2022 baseline | 60.10 | 17.7 ms | 18.4 ms | 4.47 ms | 0 |
| 2024 | 59.97 | 17.5 ms | 18.5 ms | 6.40 ms | 5 |
| 2024 repeat | 59.97 | 17.8 ms | 18.6 ms | 6.25 ms | 3 |

The three active WebP files grew from 3.86 MiB to 5.71 MiB. The overview adds about 27 MiB of GPU storage with RGBA8 mipmaps. The renderer shares it between terrain and roofs. Each run fetched each file once from the local server. Frame rates stayed close to the display refresh rate, with less GPU headroom and occasional long frames. The longest frame in the two updated runs took 59.7 ms.

## Frame pacing with the 2024 layer

On the 5 km drive, an activity refresh scanned 264,156 directed road and path segments plus 30,942 possible parking spaces. A browser trace measured ten refreshes between 19.4 and 26 ms. That single task could exceed the 16.7 ms available at 60 Hz. The network now builds a spatial index and stores deterministic placement samples once. Each physics tick also checks whether it can reuse neighborhood membership while reading current positions and speeds. The saved scene prepares actor models and screen shaders before driving. The renderer handles active resizes on the next draw.

In a separate controlled check of 44 changes of focus, median refresh time fell from 11.45 to 2.0 ms. The two runs produced the same actor IDs, types and positions. The following tests kept the same imagery, traffic rules, 60 Hz physics, full actor detail and 2× display scale. The heavy test raised the population limits from 54 vehicles and 48 pedestrians to 96 and 80.

| 5 km Reality+ | Sample | Average FPS | p99 render interval | Longest render interval | Longest traffic refresh | Animation gaps over 25 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Clear · 1× | 20 s | 60.01 | 18.7 ms | 21.8 ms | 0.1 ms | 0 |
| Clear · 4× | 23 s | 60.01 | 18.8 ms | 20.3 ms | 3.8 ms | 0 |
| Clear · 8× | 61 s | 60.00 | 18.7 ms | 24.5 ms | 4.1 ms | 0 |
| Rain at dusk · 8× | 45 s | 60.00 | 18.7 ms | 20.6 ms | 4.2 ms | 0 |
| Heavy traffic · 8× | 22 s | 60.01 | 18.6 ms | 28.5 ms | 18.2 ms | 0 |
| Heavy traffic repeat · 8× | 22 s | 60.01 | 18.1 ms | 19.5 ms | 4.0 ms | 0 |

Four paused views at Central Campus, Michigan Stadium, Church Street and Thompson Street matched the earlier 2024 build pixel for pixel. This checks for visual regressions in those views. The underlying geography retains its original survey and mapping uncertainty.

The benchmark counts intervals between main render calls and separately records browser animation timestamps at the simulation clock. The latter flag gaps exceeding 1.5 refresh intervals at 60 Hz. The maximum interval between browser callbacks in these six runs was 16.8 ms. One heavy-traffic refresh took 18.2 ms. The longest interval between draw calls was 28.5 ms in that run. These measurements cover local headless playback after loading. Physical display presentation, all routes and other devices remain unverified.

## Rendering capacity

The uncapped replay uses the same downloaded scenes before and after optimization. Each replay advances 960 wall steps of 1/60 second with the 8× setting. Traffic yields can change the exact vehicle position. At the end of the two 5 km samples, the car was about 58 m farther along the route in the optimized run. The difference for 2 km was about 89 m. Both versions use Reality+ at the same viewport size. The baseline used Adaptive actor detail and started at 2400 × 1167. The optimized runs used High detail at 3200 × 1556. These measurements describe renderer throughput with the frame limiter removed. Display refresh still limits visible frames during normal playback.

| Radius | Renderer | Uncapped FPS | 1% low FPS | p95 frame | p99 frame | Median draw calls | Median CPU draw time |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 km | Baseline | 232.47 | 85.03 | 5.7 ms | 10 ms | 614 | 2.3 ms |
| 2 km | Optimized | 309.10 | 92.94 | 4.2 ms | 8.1 ms | 305 | 1.3 ms |
| 5 km | Baseline | 77.41 | 36.93 | 16.5 ms | 18.5 ms | 1,913 | 9.8 ms |
| 5 km | Optimized | 168.65 | 63.82 | 7.2 ms | 9.1 ms | 831 | 3.7 ms |

Frame intervals are measured between consecutive perspective draws. The 1% low uses the reciprocal of the average duration of the slowest 1% of intervals. For example, a 25 ms average over those intervals gives 40 FPS. These are individual local samples. An earlier optimization pass before the tree alignment change reached 151.59 FPS for 5 km and 287.67 FPS for 2 km in the same uncapped test. Different routes, background load, graphics drivers, rain and displays can affect results.

## Follow-up with architectural detail

On December 13 the same 8× replay ran after adding the façade layer and two local WebP files totaling 1,014,016 bytes. The 5 km replay reached 159.96 FPS uncapped, down from 168.65. The 2 km replay reached 307.22 FPS, down from 309.10. Median draw counts were 831 and 305 respectively. The 5 km sample reported 1,615 MiB of heap use, up from 1,544 MiB. Traffic and GPU scheduling vary across runs.

With external requests blocked, the updated 5 km drive completed two trips in a minute at 8× and began a third. Across 3,638 intervals it averaged 60.08 FPS with a 42.20 FPS 1% low, a 17.9 ms p99 and a 32.9 ms maximum. The driving surface reached 3200 × 1556 with High actor detail. This headless test used the same Mac and clear daylight settings as the earlier drive.

## Rain on Church Street

The wet-road reflection now follows the moving camera. In a separate instrumented replay to Weiser Hall, the reflection updated 88 times in 878 draws before the change and 896 times in 896 draws afterward. Stationary views can reuse a reflection. Narrow screens, software renderers and high overhead views retain the cheaper material fallback.

The following local samples used the 5 km offline scene, full actor detail and the same display settings as normal playback. The 8× run completed the route and started a second trip. Each run blocked external requests. These independent samples include different traffic conditions.

| Rain | Speed | Sample | Average FPS | p99 frame | Longest frame | Frames over 33.5 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Daylight | 1× | 16 s | 60.07 | 17.9 ms | 18.5 ms | 0 |
| Dusk | 8× | 30 s | 60.07 | 18.1 ms | 34.2 ms | 1 |

## Installed data

The [December 7 map build](https://github.com/tseten14/SHERP-AI/actions/runs/47930419900) includes an OpenStreetMap snapshot from December 6. The offline routing graph contains 17,808 street records. Driving selects its own verified archive independently of the general map. Driving bundles [USDA NAIP 2024](../../apps/web/public/realworld/NAIP_2024.txt) for central Ann Arbor and uses turn rules from November 30. See [asset credits](../../apps/web/public/realworld/REALITY_ASSETS.md).

| Radius | Compressed bytes | Buildings | Roads and paths | Trees | LiDAR heights |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 km | 59,548,439 | 11,534 | 11,056 | 23,416 | 842 |
| 5 km | 224,709,113 | 36,409 | 35,733 | 71,514 | 842 |

Both saves contain the updated pavement and crossing controls. Neither build reported missing tiles or truncation. Normalization excluded 4 invalid records in the smaller scene and 17 in the larger scene. The scenes use USGS 3DEP, terrain tiles at the edges and existing local survey evidence. During this local build, 710 additional LiDAR heights with matching building IDs and at least 96% footprint overlap were carried forward from local PostGIS. A browser rebuild from the street archive alone may have fewer measured heights. Most heights remain estimates.

SHA-256 checksums verified on disk and through the local app

```text
9742132ba08d2ffe59f08ddb0255843ae3fff71f122dd4c790455a5d96e3375a  ann-arbor-driving-2026-12-07.mbtiles
185d25bcdd37ed09550addb3e7b7852c35cd7d5100135b938de60f6614b16a28  ann-arbor-reality-plus-2km.scene.gz
3dfe78c08531e193f28cbbfca1bb437e13b8b0effbcc7d9ada1f8b17707ba99b  ann-arbor-reality-plus-5km.scene.gz
```

## Repeat the benchmark

Start a local production build with the installed files and a local test login. Use the matching origin in a second shell from the repository root. Choose separate output directories per run. Set `OFFLINE_RADIUS=2000` to repeat on the smaller scene.

```sh
export PLATFORM_PROBE_ORIGIN=http://127.0.0.1:3376
export BENCH_WIDTH=1600 BENCH_HEIGHT=900 BENCH_DPR=2 RUNS=1
export OFFLINE_RADIUS=5000 SPEED=8
BENCH_LOCAL_ONLY=1 DRIVE_SECONDS=60 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/drive-local offline-route
BENCH_WEATHER=rain BENCH_HOUR=19.6 BENCH_LOCAL_ONLY=1 DRIVE_SECONDS=30 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/drive-rain offline-route
BENCH_UNCAPPED=1 DRIVE_SECONDS=16 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/drive-replay offline-replay
BENCH_LOCAL_ONLY=1 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/drive-clock offline-clock
```

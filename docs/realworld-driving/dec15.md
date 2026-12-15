# Driving street review, December 15

## Baseline

Origin main at `0bdf29c`. Apple M5 Pro Mac17,9, 24 GiB unified memory, Darwin 25.6 arm64. Node 26.0.0, production Next build, headless Chromium on ANGLE Metal. 1280 × 800 at DPR 1, 1280 × 678 final drawing surface, clear daylight, default aerial layer. The default route starts at Munger. Local tests blocked third-party traffic and live data endpoints. The two online tests were stationary. No other benchmark was deliberately run concurrently with these samples. Background work was uncontrolled.

| Profile | FPS | Slowest 1% FPS | p99 ms | Retained JS MiB | Median calls |
|---|---|---|---|---|---|
| Offline 2 km Reality+ replay 8× | 60.03 / 60.03 | 53.87 / 53.80 | 18.1 / 18.3 | 228 / 228 | 309 / 308 |
| Online Balanced | 60.01 / 60.01 | see samples | see samples | 97 / 97 | 309 / 309 |
| Online Reality+ | 60.01 / 60.00 | 56.66 / 56.02 | 17.6 / 17.7 | 99 / 99 | 528 / 528 |

Run with the loopback test account environment and PLATFORM_PROBE_ORIGIN pointing to the production server.

```sh
SPEED=8 RUNS=2 DRIVE_SECONDS=12 SAMPLE_MS=6000 BENCH_LOCAL_ONLY=1 COLLECT_HEAP=1 node scripts/benchmark-driving.mjs /tmp/driving-results offline-replay offline-busy balanced plus streets
```

Replay advances a fixed wall step per rendered frame. Busy uses wall time, 96 vehicles and 80 people. Low FPS is 1,000 divided by mean milliseconds in the slowest 1% of render intervals. CPU submission and simulation clock times are separate, and GPU queries sample every eleventh frame. Heap excludes much of the graphics and worker memory. Screenshot and debugger overhead are outside these measurements.

## Audit

The existing renderer uses Three.js and WebGL 2. A worker prepares terrain, buildings, road ribbons and traffic layout. The mesh and collision data share an ellipsoidal local frame. The fixed-step engine follows a planned trajectory with braking, signal, pedestrian and obstruction handling. The player follows a route, with camera and playback controls. The local car graph and online route provider have different coverage and restrictions. Preserve those paths, truck handling, actor detail, dynamic resolution and predictive window handoff.

At Main and Liberty sidewalks meet at square corners. The street mask uses connected nodes but only fills the convex hull of approach end caps. Wide skewed crossings get a single radius for every paint cut. The old wear shader receives a lateral coordinate measured against the end of each segment, even at its start. Asphalt uses local rather than stable world coordinates. The worker also repeats wear intersection detection and spatial batching on every prepared scene read.

### Lane data

[OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. The [73-row extract](../../apps/web/src/features/realworld/directional-lanes.json) lists way ID, version, first and last longitude/latitude pairs, forward and total lanes. Query the OSM API v0.6 way history at the recorded version to reproduce the split. For example [South Main Street](https://www.openstreetmap.org/way/441448224/history/14) has one forward and two backward lanes. Both sides of the local archive lacked directional counts. We selected two-way three- and five-lane ways with a vertex between −83.757 and −83.728, 42.269 and 42.286. The way version must predate the street snapshot, both ends must agree in order within 0.000001° combined longitude and latitude error, and both positive counts must sum to the archived lane count. Live directional tags take precedence. The extract adds no turn permissions. Lane width and exact paint remain schematic.

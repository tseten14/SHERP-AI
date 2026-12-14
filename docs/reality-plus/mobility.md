# Reality+ vehicle dynamics and deck contact

The Drive selector loads 14 locally served vehicle models. Thirteen reuse the existing licensed ambient fleet. The player-only rigid box truck pairs the CC0 tow-truck cab, chassis and wheel hubs with a locally authored enclosed PBR cargo body. Its drivetrain, wheelbase, braking and collision dimensions differ from the tow truck, van and articulated semi. The semi bake now preserves the authored tractor, semitrailer, kingpin and six trailer wheels as separately animated components. The original GLB hash stays pinned. To rebuild only the semi, use the documented bake tools and pass `semi` to the bake command. [Asset credits and reproduction](../../apps/web/public/realworld/mobility/SOURCES.md)

Each vehicle uses its own wheelbase, steering lock, acceleration, braking, speed limit and forward gear count. The electric model has a single forward ratio. Longitudinal movement includes slope, coast resistance and a grip ceiling. A kinematic bicycle model integrates the signed distance and heading. The trailer axle follows the moving hitch in forward and reverse, with a finite articulation limit. Wheel-pair sampling sets crossfall and grade. The tractor and trailer have separate swept collision envelopes. Ambient traffic yields to both. The chase and driver cameras adapt to the selected vehicle's dimensions. The public Drive interface replaces the former walking avatar. The Drone controller and route playback continue to use their established entry points.

## Reproduced measurements

A fixed 60 Hz simulation ran each vehicle under identical input on level ground. These figures measure the simulator's class calibrations. No manufacturer performance measurements enter the calculation.

| Experiment | Sedan | Articulated semi | Electric grand tourer |
| --- | ---: | ---: | ---: |
| Speed after 6 s at full throttle | 17.30 m/s | 6.47 m/s | 25.09 m/s |
| Dry-surface braking distance from 16 m/s | 16.41 m | 25.10 m | — |

With the sedan's test grip reduced from 0.90 to 0.36, the measured braking distance increased to 36.24 m. A turning semi stayed within 0.13 m of its 60 Hz endpoint when the test timestep was doubled. Regressions cover straightening, reversing, independent trailer-wall clearance, traffic queuing and driving above and below a flyover.

## CPU timing and cadence replay

The baseline at `f956c56` and the release ran on one Apple M5 Pro under Node 26.0.0, using each version's production controller, simulation clock, terrain sampler and building collision index. Every trip supplied the same 30 seconds of steering, forward throttle, coasting, braking and reverse input. The synthetic scene contained a sloped 161 × 161 terrain grid and 289 building footprints. Both sedans contacted a building and reversed during the trip. Their different handling produced different paths.

The table reports main-thread CPU microseconds per 60 Hz **simulation tick**. Each cell is the median of 15 batches. Each batch replayed 48 trips, or 86,400 ticks. Five warmup batches preceded collection. The sampler rotated its run order. The last column reports the 90th percentile of batch averages at 60 Hz.

| Controller | 30 Hz frame inputs | 60 Hz | 120 Hz | Irregular 5–61 ms | 60 Hz p90 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sedan at f956c56 | 0.310 | 0.308 | 0.332 | 0.320 | 0.352 |
| Release sedan | 0.508 | 0.489 | 0.506 | 0.532 | 0.569 |
| Release rigid box truck | 0.653 | 0.677 | 0.670 | 0.659 | 0.726 |
| Release articulated semi | 1.097 | 1.114 | 1.113 | 1.094 | 1.205 |

At 60 Hz, the release sedan used 0.180 µs more CPU time per update (58%). Its controller adds four wheel contacts, class-specific grip and grade calculations, and a class-sized hull sweep. The semi added an independent hitch update and a second swept body.

Under 30, 60, 120 and irregular frame input, the normal accumulator submitted exactly 1,800 fixed ticks per trip. The sampler compared position, heading, signed speed and trailer heading at every tick. Across all four controllers, the maximum absolute difference against the 60 Hz run was zero. These tests use tick-indexed controls. They do not measure live keyboard input latency.

The timing includes accumulator dispatch, test input delivery, terrain sampling and indexed building collision queries. Costs for ambient traffic, LiDAR deck lookups, browser rendering, asset streaming and GPU work must be measured separately. Browser timing and geographic tests have their own evidence. [Browser measurements](render-measurements.md)

Run this command from the repository root with Node 26 and the existing dependencies. The result includes hardware, source hashes, raw CPU and elapsed time samples, visited contact counts and cadence comparisons. [Sampler](mobility-benchmark.mjs) · [Recorded result](mobility-benchmark.json)

```sh
node docs/reality-plus/mobility-benchmark.mjs > /tmp/sherpai-mobility-benchmark.json
```

## Surveyed road support

Wheel support, route playback, route rendering and simulated traffic use the road's directed, interpolated elevation profile. A spatial index matches a vehicle to a vertically reachable deck and separates a route above a junction from a crossing below. The Drone uses the measured deck as a two-sided contact surface. Absolute centreline elevations keep wheel contact stable over sloping banks. A bridge with no accepted survey uses the terrain fallback. Vehicle telemetry exposes the source of support.

The regression loaded the actual local Ann Arbor road archive, regional 3DEP terrain and all three shipped 2016 LiDAR profiles. In each 250 m scene, it found the largest sampled bridge-to-terrain offset, placed a pickup at that station, checked the directed traffic edge and landed a drone on it. The height offsets below depend on that local terrain grid. They describe pavement above sampled terrain, and cannot establish navigational or structural clearance.

| Surveyed OSM way | Peak offset above terrain | Mean pickup wheel height minus local deck | Landed drone centre above deck |
| --- | ---: | ---: | ---: |
| Fuller Road, 9257823 | 3.89 m | +0.005 m | 0.150 m |
| Broadway Street, 176797301 | 8.76 m | −0.006 m | 0.150 m |
| Broadway Street, 9686978 | 5.29 m | +0.002 m | 0.150 m |

The drone's 0.15 m offset is its collision half-height. The wheel differences test agreement between implementations sampling the same elevation data. Independent external validation would be required to infer geographic survey accuracy from these results.

## Reproduction and boundaries

Run the two Playwright suites from `apps/web`. The new suite attaches JSON calibration measurements and per-way survey results to the Playwright report.

```sh
npx playwright test tests/driving/reality-plus-mobility.spec.ts tests/driving/realworld-motion.spec.ts
```

Fifteen deterministic tests passed, including the existing 10 km drone flight, building sweep, routing and ambient braking regressions. Browser rendering and interaction checks are reported separately by the project QA suite.

Dimensions, gear shifts, grip coefficients, load transfer, signal timing and trailer limits are simulation parameters. Component motion is kinematic. The engine does not model tire deformation, payload transfer, articulated ABS, scanned vehicle interiors or structural bridge thickness. Transit observations without a confirmed roadway elevation retain their source's altitude uncertainty.

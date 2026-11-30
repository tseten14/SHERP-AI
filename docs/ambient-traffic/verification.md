# Ambient population verification

## Matched camera comparison

Five pairs use the same stored camera position, orientation and projection matrix on the original build (`0440153`) and capture build `F6B4t9RbII7maYPfqE2Tt`. The subsequent build `_TPyP9Yfr1xxIG3X7YcK-` adds an ambient-traffic clearance corridor for fixed-route Navigate playback. The saved street captures precede that change. All use the Reality View profile, 14:00 scenario lighting, clear weather and the same coordinates at 1280 × 800 CSS pixels. The original controls set the mode and location. A headless test fixes the camera for the comparison screenshot. Actor phase can vary slightly with load timing. [Comparison sheet](comparison.jpg) · [Individual frames and camera matrices](comparison/)

| Scene | Vehicles in scene | Pedestrians in scene | Parked vehicles included | Projected near-detail actors | Nearest projected near-detail model |
| --- | ---: | ---: | ---: | ---: | --- |
| Campus Overview | 54 | 48 | 22 | 0 | — |
| Main Street Drive | 54 | 48 | 22 | 5 | pedestrian · 12 m |
| Campus Drone | 54 | 48 | 22 | 0 | — |
| Campus Walk | 54 | 48 | 22 | 4 | pedestrian · 34 m |
| Residential Drive | 54 | 48 | 22 | 9 | pedestrian · 11 m |

Projected counts use one representative point per authored vehicle or pedestrian and test the camera frustum. A point behind a building or tree can pass that test. Distant silhouettes and the player's avatar are excluded. All five scenes reported zero observed buses in the unconfigured deployment. The two inspection frames place a test camera near an active simulated actor to show its mesh and street placement at a readable scale. [Main Street inspection](comparison/main-street-inspection.jpg) · [Campus pedestrian inspection](comparison/campus-walk-inspection.jpg) · [Scene counts and coordinates](comparison/after-scenes.json)

Visual review of the matched frames found an oncoming red sedan and pedestrians near the Main Street camera. The residential view shows approaching vehicles and people on the sidewalk. The campus walker appears at the far side of the plaza and the two wider aerial views show little visible change. The Main Street frame also shows two nearby pedestrians wearing similar clothing. The paired inspection sheet shows the same simulated street scene at closer range. Five captures reported zero page, shader, WebGL or failed mobility-asset errors. [Inspection sheet](inspection.jpg)

## Source and lifecycle checks

Six transit tests covered provider parsing, route/coordinate filtering, missing and ambiguous local times, source expiry, concurrent polling, credential-free startup, aborting an in-flight request, interpolated poses and the local HTTP response. A seventh test checked the bundled AADT records and preserved the difference between an unknown commercial count and a measured zero. Authenticated bus positions remain unverified. [Source access and provenance](sources.md)

## Fresh sessions, repeated toggling and navigation

In a fresh headless Chromium session, Traffic & Pedestrians was on by default. The ten-site browser run used the ordinary location search, switched among Drive, Drone, Walk, Overview and the overhead camera, and counted actors through the visible population readout. Nine views at the default 420 m activity radius had 54 vehicles including 22 parked, and 48 pedestrians. The M-14/US-23 view had 54 vehicles, five pedestrians in the surrounding window, and zero parked cars. At the narrower 250 m highway window used for the separate geographic audit there were no pedestrians. [Browser samples](browser-scenes.json) · [Building clearance and terrain](geography.md)

Ten off/on cycles reached zero ambient vehicles and pedestrians each time and restored the population. A subsequent 90-second session kept a single canvas and traffic group, with 316 registered WebGL geometries throughout. The texture count rose from 62 to 67. The simulation continued rendering at every sample. The core simulation also completed a one-hour fixed-timestep trial. These bounded observations cover the tested configuration.

Fixed Navigate replays reserve their vehicle's swept path for the scenario. Synthetic traffic continues on adjacent lanes and other decks. This corrected a reproducible East Liberty Street obstruction at about one quarter of the route. The original solo and lead-stop playback tests both reached their destination across successive scene windows with ambient traffic enabled.

## Rendering measurements

Both production builds ran on the same Apple M5 Pro Mac with 24 GiB of unified memory in headless Chromium 159.0.8154.6 using ANGLE Metal. The HTML response from the final playback build contained Next.js build ID `_TPyP9Yfr1xxIG3X7YcK-`. Both performance samplers ran sequentially after the three focused playback regressions passed. The isolated main-camera sample measured four seconds per mode after three seconds of settling, timestamping actual Three.js render submissions. Draw calls and triangles are the median for the rendered scene pass. GPU-driver completion time and display scanout were unavailable.

| Mode | Submitted frames/s, before → after | p95 submission interval, ms | Draw calls | Triangles |
| --- | ---: | ---: | ---: | ---: |
| Overview | 60 → 60 | 17.4 → 17.5 | 476 → 499 | 390,050 → 508,079 |
| Drive | 60 → 60 | 17.4 → 17.6 | 294 → 361 | 215,921 → 431,524 |
| Drone | 60 → 60 | 17.5 → 17.4 | 208 → 273 | 203,503 → 418,676 |

A separate run used the original Project Reality benchmark for browser animation cadence and estimated allocation sizes. MB are decimal. WebGL bytes count tracked buffer, texture and renderbuffer allocation requests. Encoded bytes sum same-origin simulation resources the browser had requested by that mode, including cached entries. Neither value gives total device VRAM or package download size.

| Mode | Browser callbacks/s, before → after | p95 callback interval, ms | Tracked WebGL MB | Encoded resource MB |
| --- | ---: | ---: | ---: | ---: |
| Overview | 60 → 60 | 16.7 → 16.7 | 166.21 → 166.90 | 7.97 → 8.09 |
| Drive | 60 → 60 | 16.8 → 16.7 | 166.26 → 179.30 | 7.97 → 9.70 |
| Drone | 60 → 60 | 16.7 → 16.8 | 166.49 → 179.53 | 7.98 → 9.71 |

Time from one drone keypress to the next published HUD position was 495 ms before and 461 ms after. The HUD has its own update cadence. This single sample does not isolate input/render latency. Longer sessions, low-end phones and other GPUs require separate measurements. [Baseline frame submissions](before-frames.json) · [Candidate frame submissions](after-frames.json) · [Baseline allocation run](before.json) · [Candidate allocation run](after.json)

## Reproduction

Run these commands against an already running local production server from the repository root. Use `before` with the original build to regenerate the reference poses and images. Use `after` with the same output directory to compare a candidate. Run the two profiling tools sequentially with other graphics workloads idle.

```sh
node docs/ambient-traffic/check-city.mjs http://127.0.0.1:3173 docs/ambient-traffic/browser-scenes.json
node docs/ambient-traffic/capture.mjs after http://127.0.0.1:3173 docs/ambient-traffic/comparison
node docs/ambient-traffic/sample-frames.mjs http://127.0.0.1:3173 docs/ambient-traffic/after-frames.json
node docs/project-reality/profile-renderer.mjs http://127.0.0.1:3173 docs/ambient-traffic/after.json metal "Reality View"
```

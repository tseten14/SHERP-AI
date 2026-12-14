# RealWorld Simulation engineering report

The simulation runs at `/maps/realworld-simulation` inside SherpAI's persistent workspace. Ann Arbor is the reference scene. **Drone** supports manual flight, takeoff, landing and waypoint entry. **Drive** is manual. **Navigate** plans and plays back a road route. The shared workspace menu returns to Explore or the companion tools.

[Original desktop scene](before-metal.jpg) · [Rebuilt desktop scene](after-metal.jpg) · [Street-level driving and simulated perception](stress-metal.jpg) · [Phone flight controls](phone.jpg) · [Geographic source and coverage audit](sources.md)

## Audit and changes

| Finding in the starting build | Implemented change | Verification |
| --- | --- | --- |
| The simulation clock discarded part of a slow frame. At five render frames per second, the old clock advanced 252 seconds in a 420-second trial. | Run movement on a 60 Hz fixed step with interpolation and bounded catch-up. Pause, tab visibility, blur and pointer release have explicit handling. | New controller advanced 420 seconds in the same trial. A flight exceeding 10 km ended at the same coordinates at 5, 12, 30, 60 and 144 Hz. |
| Reversing a drone input could immediately redirect its velocity. Blocked motion could still report speed. Descent and spawning were unreliable around roofs. | Separate flight state, velocity, acceleration, vertical controls and collision checks. Support powered climb, hover, landing, waypoint braking, pilot camera and third-person view. | Tested thin walls, roofs, overhangs, high ground, diagonal flight, reversal and waypoint termination. |
| A collision could advance the vehicle odometer. A single height sample left the chassis level across slopes. | Sweep the chassis through translations and turns, reject blocked travel, align the body from multiple ground samples and synchronize wheel travel. Respect oneway orientation at spawn. | Wall contact, reverse, grade, camber and ego/ambient vehicle interaction tests. |
| Route guidance used a distance fraction that did not reflect acceleration into and out of bends. Two older browser tests prescribed paths through mapped buildings. | Use a time-indexed route speed profile, brake into turns and stop when the mapped path is obstructed. Replace the intersecting fixtures with measured road centerlines. | Solo and lead-stop drives reached their destinations across at least three streamed windows. The fixture routes run along South State and East Liberty. |
| Some archive paths and polygons appeared only as search anchors. Multiple tiles could provide incomplete versions of one object. | Recover source shapes, reconcile boundaries, preserve stable source identities, validate coordinates and geometry, and index the local shapes for picking. | Seven site builds and a forced elevation outage. The source report includes coverage and timings. |
| A context loss left the user with an unusable canvas. The inspector obscured part of the scene, especially on phones. | Rebuild a failed graphics session at the selected location. Use a docked desktop inspector and an initially collapsed mobile inspector. Keep canvas and label projection aligned when the panel changes size. | Browser tests cover context loss and recovery, record inspection, keyboard modes, mobile controls and route navigation. |
| Hiding the inspector on Metal could briefly leave a black viewport with visible map labels. A resize or an adaptive quality change cleared the drawing buffer after the scene had been drawn. | Size the drawing buffer once and present a frame at its final dimensions in the same resize cycle. | Pixel-level regression reads the WebGL buffer during the resize notification. It reproduced the blank frame on the previous build. |

## Rendering, traffic and controls

Three.js, a dedicated reconstruction worker and the local metric coordinate frame already supported streamed windows and terrain. Retaining them preserved shared map state, local geographic data and route APIs. The overhaul adds independent input, flight, ground-vehicle, road-traffic, camera, sensor and environmental rendering logic. No new runtime package or paid API is required.

- **Environment.** Central Ann Arbor has a geographically registered historical 2022 NAIP image. Tagged building classes control facade treatments. Mapped entrances near a compatible ground-floor wall can receive an illustrative doorway. Roads use metric pavement textures and source-supported lane markings, including directional arrows where sufficient turn-lane information exists. Railway tracks stay outside the driving network. Geographic accuracy still depends on the supplied data. [Imagery provenance](../../apps/web/public/realworld/NAIP_2022.txt) · [Asphalt source and license](../../apps/web/public/realworld/ASPHALT_LICENSE.txt)
- **Assets and lighting.** The drone uses a locally generated GLB, loaded on demand. Street fixtures use batched procedural geometry. Trees retain their mapped positions, use spatial culling and switch to a simpler silhouette at distance. Sharp and Ultra enable shadow maps. Scenario controls change the sun, fog, wet asphalt, rain and snow. The daylight clock can run at 60×. [Reproducible aircraft generator](../../apps/web/scripts/build-survey-drone.mjs)
- **Mobility.** Light and Busy scenarios seed cars, vans and pedestrians on compatible mapped geometry. Directed edges, source lane count, grade separation, vehicle gaps, signal phases, crosswalk proximity and nearby user vehicles influence motion. A scenario shuttle can connect two mapped bus stops through reachable directed road edges. Dwell times, speeds, lane offsets, vehicle counts and service patterns are synthetic. Mapped signals use synthetic phase timing. The scripted lead-stop route scenario remains separately selectable.
- **Inspection and perception.** Search records by identifier, class or name, or click geometry in inspection mode. Records expose their source, date when known, coordinates, license and available physical attributes. Synthetic actors can be inspected separately. Perception displays scenario actor bounds, constant-heading motion projections and idealized horizontal range returns against mapped building walls. The scanner uses 96 bearings, a 40 m limit and at most five updates per second. The implementation follows the engineering distinction between known scene state and a physical sensor model. [NVIDIA's sensor validation discussion](https://developer.nvidia.com/blog/validating-active-sensors-in-nvidia-drive-sim/)
- **Recording.** The session recorder captures up to 3,600 position samples with elapsed time, speed, heading and height above rendered ground. Users can scrub or replay the path on the minimap and export the samples as GeoJSON. The recording is local to the current simulation session.
- **Traffic architecture.** Fixed-time phases, a directed road graph and clearance checks supply a repeatable browser-scale traffic experiment. CARLA's separation of traffic localization, collision checking and signal handling informed the design. [CARLA traffic manager](https://carla.readthedocs.io/en/0.9.12/adv_traffic_manager/)

## Implementation ownership

| Area | Responsibility and main files |
| --- | --- |
| Mobility and simulation architecture | The motion specialist separated fixed-step timing, input, drone dynamics, contact handling and vehicle grounding. [Simulation clock](../../apps/web/src/features/realworld/simulation-clock.ts) · [Flight controller](../../apps/web/src/features/realworld/flight.ts) · [Ground vehicle](../../apps/web/src/features/realworld/ground-vehicle.ts) |
| Geospatial data | The inventory specialist handled archive and global geometry, provenance, feature indexing, bridge ingestion and geographic validation. [Bridge importer](../../data-pipeline/ann-arbor-bridge-inventory.py) · [Geographic audit](sources.md) |
| Rendering | The graphics specialist handled materials, orthophoto placement, drone assets, vegetation, graphics quality and range scanning. [Renderer](../../apps/web/src/features/realworld/render.ts) · [Vegetation](../../apps/web/src/features/realworld/vegetation.ts) · [Range scanner](../../apps/web/src/features/realworld/range-scan.ts) |
| Integration, interface and QA | The lead integrated the work, implemented ambient traffic and recording, redesigned the command bar and inspector, and ran production builds, browser tests, accessibility checks and before-and-after benchmarks. [Simulation controls](../../apps/web/src/features/realworld/simulator.tsx) · [Traffic network](../../apps/web/src/features/realworld/traffic-network.ts) · [Session recording](../../apps/web/src/features/realworld/session-trace.tsx) |

## Performance

These are short local samples, not fleet-wide performance estimates. Each production build loaded the same default 500 m Ann Arbor scene at 1280 × 800, device pixel ratio 1 and Balanced quality. The harness measured browser animation-frame intervals for 5.5 seconds per stationary camera after one second of settling. The rebuilt layout devotes part of the window to the docked inspector. Its adaptive quality may reduce the drawing-buffer resolution on slow devices.

| Renderer and camera | Before FPS | After FPS | Before p95 frame interval | After p95 frame interval |
| --- | ---: | ---: | ---: | ---: |
| Apple M5 Pro / Metal, overview | 60.0 | 60.0 | 16.7 ms | 16.8 ms |
| Apple M5 Pro / Metal, drive | 60.0 | 60.0 | 16.8 ms | 16.8 ms |
| Apple M5 Pro / Metal, drone | 60.0 | 60.0 | 16.8 ms | 16.7 ms |
| SwiftShader software, overview | 7.6 | 8.1 | 133.4 ms | 133.4 ms |
| SwiftShader software, drive | 13.7 | 17.0 | 83.4 ms | 66.7 ms |
| SwiftShader software, drone | 15.7 | 20.3 | 66.7 ms | 50.1 ms |

Scene-ready time changed from 1.61 to 0.97 seconds on Metal and from 1.27 to 1.83 seconds on SwiftShader in these runs. At the Metal drive camera, submitted triangles changed from 164,247 to 144,415 and draw calls from 195 to 204. An earlier run of the overhaul recorded 2.04 seconds on Metal and 1.59 seconds on SwiftShader. Cache state, provider latency and scene contents affect startup, so these single samples cannot establish a cold-start speedup. [Benchmark harness](measure.mjs) · [Metal before](before-metal.json) · [Metal after](after-metal.json) · [Software before](before.json) · [Software after](after.json)

## Verification

The production build, TypeScript check and ESLint passed. All 76 project-wide Playwright tests passed, covering route navigation, companion-module switching, source geometry, vehicle and drone physics, camera controls, flight recording, mobile interaction and recovery from graphics context loss. Seven additional scene reconstructions measured source coverage, feature counts and worker timings. [Geographic audit](sources.md)

A separate controller endurance test advanced a Busy scenario through one simulated hour in 216,000 physics steps. All 48 actors retained their IDs, remained within their assigned road or walking segment, and returned finite poses at each minute. Both vehicle and pedestrian populations continued moving. This synthetic closed-loop fixture exercises controller state independently of GPU rendering. [Endurance test](../../apps/web/tests/driving/realworld-endurance.spec.ts)

The headless accessibility audit found zero automated WCAG A/AA violations in the simulation shell in Drone mode at widths of 320, 390, 768 and 1,440 pixels. Every visible command-bar button and link was inside the viewport. Keyboard, touch-control visibility and panel operation also have workflow tests. These checks cover the tested state. A screen-reader review and tests on physical touch devices are still outstanding. [Accessibility results](accessibility.json) · [Repeatable layout check](check-layout.mjs)

The stress harness exercises manual drone flight with Busy traffic and simulated perception, changes weather and camera twelve times, and cycles five driving perspectives. The runs covered 95 seconds on Metal at 60 sampled FPS and 107 seconds on 4× CPU-throttled SwiftShader at 11–26 sampled FPS. Neither run recorded a page exception or WebGL error. [Metal run](stress-metal.json) · [Software run with 4× CPU throttling](stress.json) · [Stress harness](stress.mjs)

## Operating limits

The system supports interactive kinematic simulation and geospatial inspection. It has no calibration against a physical vehicle, drone, camera or lidar. The planar scanner uses building geometry. It does not model multi-return lidar, sensor noise or inferred detections from images. Weather and lighting are illustrative scenarios without local measurement or solar ephemerides. Unknown bridge clearances, tunnel interiors, physical suspension, tire slip, wind and precipitation-dependent braking remain outside the model.

Waypoint flight follows direct segments and stops on collision. Routes and ambient traffic rely on mapped or provider centerlines. Lane geometry, signal heads, enforcement rules, priority, driveable access and participation of other road users vary by location. The simulator does not reconstruct an agency transit schedule. Ambient scenarios initialize per streamed window. Driveway parking maneuvers, emergency response, detailed bicycle dynamics and multi-agent continuity between windows would need additional modeling. Replay covers recorded telemetry and minimap positions rather than deterministic replay of a full world. Longer soak tests and measurements on physical mobile GPUs remain pending.

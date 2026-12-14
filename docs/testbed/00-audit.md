# Ann Arbor Self-Driving Testbed · Milestone 0 audit

**Status.** Audit only. Driving Simulation remains the explorer experience. The proposed Testbed would compare repeatable runs under declared assumptions. Its results would describe the modeled scenario and map evidence.

**Scope.** The active Driving Simulation at `/maps/realworld-simulation`, including Car and Truck playback, the Munger-to-Hadley defaults, and the existing lead-vehicle scenario. World Simulation has a separate runtime. Source links below are relative to this repository.

## 1. Simulation clock

[SimulationClock](../../apps/web/src/features/realworld/simulation-clock.ts) accumulates elapsed time and calls the physics update in fixed 1/60 s steps. [Explorer](../../apps/web/src/features/realworld/explorer.ts) feeds it animation-frame timestamps, caps catch-up at 12 ticks (200 ms), and resets timing around pause, visibility changes, and scene resets. Rendering interpolates vehicle poses between consecutive steps. The [follow camera](../../apps/web/src/features/realworld/follow-camera.ts) follows the interpolated pose.

The number of simulation steps per display frame varies. The route clock is floating-point seconds advanced by the step times playback rate (1×, 2×, 4× or 8×). Background traffic advances at 1×. Route progress waits when the route leaves the loaded scene or the swept vehicle would hit a collider. Worker completion, live actor state, and population changes can therefore change the tick at which the same route position is reached. The explorer has no persistent integer tick or replayable tick-indexed inputs.

The clock class runs without a browser. The current assembled drive loop requires the browser, renderer, scene worker, and view-owned traffic.

## 2. Lead-vehicle stop

[Traffic scenario](../../apps/web/src/features/realworld/traffic-scenario.ts) samples two scheduled trajectories on the selected route. Choosing **Lead vehicle stop** and starting the route builds the schedule using route length, estimated duration, and the selected vehicle. Onset is a distance fraction of that route. The two actors do not react to each other.

| Quantity | Current rule |
| --- | --- |
| Inputs and eligibility | Default vehicle is sedan. Route length and duration must be finite, length at least 60 m, and duration greater than zero. |
| Cruise speed | Route length divided by ETA, capped at 12 m/s for the sedan and 8 m/s for the truck. |
| Initial gap | The smaller of 30 m and 20% of route length, measured center to center. |
| Stopped gap | 9 m for the sedan and 12 m for the truck, center to center. |
| Lead brake onset | At 32% of route length. Onset seconds are that distance divided by cruise speed. |
| Ego response delay | Initial gap minus stopped gap, divided by cruise speed. |
| Sedan braking duration | The shortest of 3 s, cruise speed divided by 2 m/s², and the time to cruise 12% of route length. |
| Truck braking duration | Cruise speed divided by one third of the truck's service-brake parameter. The current loaded semitrailer parameter is 5.1 m/s², yielding 1.7 m/s² for this script. |
| Stopped hold | 4 s plus the ego response delay. |
| Speed recovery | Linear deceleration to zero, then linear acceleration back to cruise over the same duration after the hold. Distance uses the constant-acceleration integral with coefficient ½. |
| End | Duration equals cruise time over the route plus braking duration and hold. Sampling clamps to the duration, ego ends at route progress 1 and zero speed, and lead progress and gap become null after the lead leaves the route. |

[Explorer](../../apps/web/src/features/realworld/explorer.ts) applies the schedule subject to its swept-contact checks against static geometry and ambient/observed actors. The displayed scripted lead is separate from the ambient traffic collision list. During route playback a reservation corridor helps keep synthetic traffic clear. The [contact code](../../apps/web/src/features/realworld/mobility-contact.ts) uses a 1.1 m car half-width and a truck half-width of half the vehicle width plus 1 m for trailer off-tracking. Both profiles extend 1.3 m beyond segment ends, use a 0.08–1.65 m relative vertical interval, and skip segments shorter than 1 cm. These are illustration and traffic-spacing rules. The UI reports phase, center-to-center gap, blocked state and arrival. There is no stored score or verdict.

[Scenario tests](../../apps/web/tests/driving/realworld.spec.ts) check sedan ordering, spacing and arrival. [Truck tests](../../apps/web/tests/driving/truck-routing.spec.ts) cover the 12 m stop gap and vehicle-specific bounds.

## 3. Track export

[Session trace](../../apps/web/src/features/realworld/session-trace.tsx) exports a GeoJSON FeatureCollection of WGS84 points with `source`, `mode`, `time_s`, `speed_kmh`, `altitude_above_rendered_ground_m`, and `heading_deg`. Sampling uses the explorer's roughly 180 ms UI update interval and interpolated pose. `time_s` is monotonic wall time since recording began. The browser retains up to 3,600 samples. Its minimap replay schedules points from those elapsed times.

The export omits simulation ticks, acceleration, steering and other controls, actor and signal state, events, scenario and planner identities, seed, schema version, and map identity. Keep the explorer export compatible. Derive the Testbed's GeoJSON export from its tick log and publish the versioned run manifest alongside it.

## 4. Randomness and external inputs

No direct `Math.random` call or unseeded noise was found on the audited Driving Simulation state-update path. [Population](../../apps/web/src/features/realworld/population.ts) and [traffic](../../apps/web/src/features/realworld/traffic-network.ts) use stable string hashes to vary choices. The current population still depends on supplied edge identities, feature and window order, daytime profile, and when a view-driven update occurs. There is no run seed with independent streams per actor or subsystem.

| Clock or external input | What can affect state |
| --- | --- |
| Animation frame and keyboard | The animation frame schedules fixed steps. Key state is read live. On the render cadence, the interpolated pose can refocus population and change the actors the next step queries. |
| Observed U-M buses | [SceneView](../../apps/web/src/features/realworld/render.ts) resamples bus positions using `Date.now()` on a nominal 125 ms draw-side interval. Fix freshness and motion depend on wall time and upstream updates. Buses enter traffic interactions and ego collision checks. |
| Daylight | The explorer can advance its local time selection using `performance.now()`. The selected hour affects the ambient population as well as lighting. |
| Closures, routing and map windows | [Traffic advisories](../../apps/web/src/features/realworld/traffic-advisories.ts) resolve scheduled closures against the current date. Routing and world inputs come from provider data. Fetch completion, retry clocks and aborted requests can affect the active window or delay route progress. |
| Instrumentation and presentation | `performance.now()` also timestamps track recording, render diagnostics, wall debug refresh and graphics upload budgets. Those timestamps are presentation or measurement inputs. Upload completion can indirectly affect when a scene becomes available. |

Freeze route geometry, map content, closure state and scenario actor inputs before a Testbed run. Use a separate fixed-tick driver and seeded streams. Keep live providers in the explorer runtime.

## 5. Map data and versioning

| Feature | Current evidence and derivation |
| --- | --- |
| Road geometry and lanes | [World sources](../../apps/web/src/features/realworld/sources.ts) load bounded Ann Arbor PostGIS or the bundled archive, with OpenFreeMap coverage where available. OSM centerlines carry tags such as direction, road class, lane counts, width, bridge level and speed limit when available. [Ambient lanes](../../apps/web/src/features/realworld/ambient-lanes.ts) and the traffic network infer widths, lane offsets and connections. Valhalla supplies road-level route shapes and maneuvers through the [route API](../../apps/web/src/app/api/map/route/route.ts). There is no shared, evidenced lane graph for planner evaluation. |
| Stop lines and signals | Mapped signs and signal points inform ambient behavior. The network associates nearby controls with approach geometry and uses a synthetic 48 s cycle with 18 s green and 3 s amber. There is no versioned stop-line geometry, surveyed timing plan, or authoritative phase-to-stop-line association in the current simulation. |
| Crosswalks | Some mapped links carry crossing tags. Zebra paint is generated from matching marking tags. Pedestrian connectivity and untagged geometry can be inferred. A rendered crossing needs its own evidence record before a scenario uses it to score a planner. |
| Building walls and occluders | Collision walls follow building footprint rings and courtyard holes from the [geometry builder](../../apps/web/src/features/realworld/geometry.ts). Height can come from tags, USGS 3DEP-derived building evidence or estimates. The contact index serves these approximate surfaces. This inventory does not establish visibility from a verified driver viewpoint. |
| Elevation | Ann Arbor prefers 3DEP. Terrarium and flat fallback can change the surface when a source is unavailable. Rendering windows use local metres, with X east, Y up, Z south, and rebase as the vehicle travels. |

Source dates and evidence notes are available by layer. The checked-in compressed archive `apps/web/map-data/ann-arbor.mbtiles.gz` had SHA-256 `b82cf51edd44052514625528895d1b77842fca3e861ded27824af25319a10b04` at audit time. That identifies the input archive. One content hash does not currently identify all inputs used by a drive, including resolved route, terrain, controls, inferred lane geometry and live data.

Use a fixed, declared Ann Arbor origin for each Testbed map bundle, SI units and planar east/north coordinates. A candidate origin is 42.27695° N, 83.73825° W. Version the transform and publish bounds and feature IDs. Convert at WGS84 import/export and at the explorer adapter, where south-positive Z is the negative north coordinate. Hash the canonical bundle and its derivation versions, and preserve feature provenance as surveyed, mapped or inferred.

## 6. Perception debug view

The explorer labels this toggle **Simulated perception**. [Perception](../../apps/web/src/features/realworld/perception.ts) and [scanner view](../../apps/web/src/features/realworld/scanner-view.ts) visualize scene actor positions as approximate boxes, with constant-heading projection over 2 s when actor speed exceeds 0.2 m/s. Ego and scripted lead contribute their displayed poses. [Range scan](../../apps/web/src/features/realworld/range-scan.ts) samples the nearest mapped collision wall at each of 96 horizontal rays over a 40 m radius, at ego height plus 1.4 m. The wall scan refreshes about every 200 ms when the overlay is open.

It consumes interpolated ego pose, rendered scenario actor position, ambient/observed actor samples and the wall index. Boxes are approximate and can include occluded actors. This is a debug view of simulated ground truth and mapped geometry. A future planner visibility filter belongs in the observation layer and should have its own tests.

[Explorer screenshot](screens/explorer-lead-stop.jpg) records the Milestone 0 lead-stop phase at a scrubbed point on Munger-to-Hadley in Performance mode.

## 7. Browser and headless sharing

| Reusable in Node | Browser dependencies to leave at the boundary |
| --- | --- |
| Fixed clock and scripted lead schedule, route sampling/profile, vehicle math, traffic network, spatial contact tests and their typed data | Explorer creates the view and owns DOM input, `requestAnimationFrame`, visibility, route streaming and audio. |
| Pure terrain sampling and local coordinate conversion | Terrain acquisition uses browser image decoding and canvases. The mesh worker uses worker messaging and live acquisition. |
| Traffic-network state | AmbientTraffic and SceneView also manage Three.js objects, model loaders, displayed population and live actor updates. Geometry includes Three.js CPU types. |

The pure modules already run in Node-backed Playwright tests through the project's TypeScript tooling. There is no assembled headless runner for the explorer. Reuse the TypeScript core from Node and browser. Keep Python as an external planner adapter so there is one source of vehicle and scenario behavior.

## 8. Proposed module boundaries

| Module | Contract |
| --- | --- |
| Map bundle | Immutable, content-hashed map and route inputs, fixed coordinate transform, provenance and evidence references. |
| Scenario loader | Published versioned JSON Schema, readable validation, explicit defaults/ranges, map resolution, and canonical parameter values. Satisfy all map inputs before starting. |
| Simulation core | Pure typed state and a fixed-tick step. Seeded PRNG streams derived from run seed, subsystem and actor ID. Canonical ordered snapshots, periodic and final SHA-256 over quantized state, and ordered events. |
| Run driver and log | Headless CLI and browser driver call the same step. A versioned manifest identifies effective inputs and engine. The tick log has a JSON header and documented binary or columnar reader. Interpolation is presentation-only. |
| Planner bridge (M2) | Versioned observations and actions with lockstep replies. Local JSON-lines over stdio suits a Python process and permits bounded, schema-validated messages and hard timeout/crash handling. Model latency in ticks. |
| Metrics, replay and export | Pure metric functions read logs. Replay seeks recorded ticks and draws provenance. Exporters adapt the same logs and map records to GeoJSON, summaries and later OpenDRIVE/OpenSCENARIO subsets. |

### Smallest Milestone 1 refactor

1. Extract a single browser-independent lead-stop stepping path using the existing schedule and route sampling. Baseline the current sedan defaults, phase transitions, spacing, and end state in parity tests. Keep the existing explorer playback available throughout.
2. Add one pinned map fragment and versioned scenario for that lead-stop parity case. Own integer ticks, canonical seeds, event ordering and hashes in the Testbed core. Document the hash tolerance (proposed: quantization to 1e-6 in state units) and test it in Node and headless Chromium.
3. Add versioned manifest and tick-log readers. Establish the repeat-run and render-independence checks before authoring the pedestrian and left-turn scenarios. Keep external planners and replay UI at their stated milestones.

### Risks and known limitations

- Live routing, asynchronous window handoff and observed actors make the explorer unsuitable as a repeatable run authority.
- The lead actor's script establishes a timing comparison. Reactive following and scripted-actor contact semantics need explicit implementations and tests when closed-loop behavior is added.
- Tag and terrain fallbacks can change geometry. A road-level route and decorative crossing paint provide insufficient evidence to score lane or stop-line compliance.
- Stable feature ordering and quantized hashes are necessary to compare engines. Quantization does not guarantee cross-platform equality when an earlier decision crosses a threshold.
- The current debug overlay is an approximate diagnostic. It has no actor visibility gating, calibrated measurements, or sensor fidelity.
- No road segment was field-reviewed during this source audit. A checklist and evidence record must precede calling the demo segment verified.

### Changelog

- **M0** documents the existing explorer clock, lead scenario, exports, map, and debug view, plus the proposed Testbed boundaries. The Testbed audit adds no feature code.
- Headless Chromium verified the current Munger-to-Hadley car route, including scripted lead braking and arrival. The route fixture tests exercise scene handoffs separately. These checks establish explorer behavior on this build. Repeat-run equality remains a Milestone 1 acceptance check.

### Open questions before Milestone 1

1. Which segment on Munger-to-Hadley should anchor the lead-stop demo, and who will review the map and stop-line evidence?
2. Should the first pinned map bundle start from the distributable Ann Arbor archive or a specific PostGIS snapshot with supplemental evidence?
3. Should the first reproducibility target be Node and Chromium on the supported machines, or should acceptance also require Firefox and WebKit on the same manifest?

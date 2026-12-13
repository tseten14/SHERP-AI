# Driving simulation · Ann Arbor surface and playback checks

December 13, 2026 · based on `897b23a`

## Playback

Route playback used to multiply only route time and the player's velocity in collision predictions. At 8× a walker got one second to move during eight seconds of driving. The engine now applies the multiplier to the shared accumulator. Each substep runs the usual 1/60 s update for traffic, junction reservations, signals, pedestrians and the player. All speeds and braking distances use physical units. Vehicle animations and weather use elapsed simulation time. Streaming anticipates distance over real loading time.

The accumulator caps a long frame at 200 ms of wall time before multiplying, to avoid a backlog after a tab stall. A global pause stops the simulation. Pausing just the route returns ambient activity to 1×. Live transit observations, camera interaction and network requests keep their real timestamps. The route progress bar can wait for a light or a pedestrian while the world keeps moving.

The clock probe changes the UI selector during a real offline route, using 60 controlled 1/60 s wall frames at each setting. The elapsed world, traffic and signal clocks each advanced 1, 2, 4, 8 and 1 seconds. Moving vehicles and walkers were present in every interval. The deterministic test also compares actor positions, speeds and signal phases after 24 simulated seconds across 5, 30 and 144 Hz. The crossing fixture now starts the walker farther from the lane and places the crossing closer to the car so the two still meet under shared time.

## Street and building geometry

- Unequal segment lengths skewed the old chord normal. Intersecting adjacent edge offsets preserves perpendicular width through bends. The miter is capped at 1.45 times the offset to limit spikes. Road, curb, paint and inferred walking links use the same construction. Tagged metric and foot widths take precedence over estimates based on road class and lane count.
- Shared ground nodes supply convex corner fills. Nearly straight lane-count transitions taper into the narrower approach within one segment, up to 24 m. Lane paint stops before intersecting streets. Curbs on the far side of a T remain continuous.
- The worker builds an R-tree of street sections, junctions and triangulated ground-floor footprints. It subtracts intersecting convex patches before draping paving on the terrain triangles. Vertical curb cuts interpolate height. Building holes, above-ground parts and separate bridge decks remain distinct. The same index filters tree trunks. The driving centerline remains the mapped line.
- The 2 km inventory can reach its feature cap. Both PostGIS and the local archive prioritize nearby walking links after driving roads and buildings. Tagged sidewalks can share the pedestrian generator's fallback path. This reduces gaps, but incomplete source tags and budget limits still matter.
- On Church Street, mapped concrete roadway used the same small white slabs as a walking surface. Road concrete now uses larger joints and a darker aggregate finish. Existing offline meshes get a worker-side compatibility pass using height above the DEM. It preserves the saved traffic graph and leaves the file untouched. Newly generated meshes record pavement version 2. Older packs retain their original widths, buildings and topology until rebuilt.
- Mapped footprints, measured roof fields, supplied heights and level counts inform the building model. For unsurveyed buildings, terrain along the perimeter provides a length-weighted datum. Additional foundation samples follow grade under long walls. Facade detail fades to average window coverage when bays become subpixel. A shaded base suggests ground contact. Many buildings still have estimated heights and illustrative facades. Conflicting map footprints still require source corrections.

## Aerial coverage and rendering

The World Simulation's `chunks.js`, `surface.js` and `buildings.js` informed the use of shared surface boundaries, local coordinates, roof sampling and distance-dependent detail. Driving retains its own collision, DEM, batching and streaming pipeline. Street clipping uses exact triangle boundaries instead of relying on nearest-road distance alone.

New sessions enable the bundled [USDA NAIP 2024](../../apps/web/public/realworld/NAIP_2024.txt) imagery. The central Ann Arbor crop is 3072² at approximately 1.24 m per pixel. Balanced and higher profiles use a 3072 × 2688 detail crop at approximately 0.54 m per pixel around campus and downtown. Balanced requests it within 650 m of the crop. Survey profiles can load it earlier. Low uses the wider image. Both crops supply roof and terrain color. At low angles the renderer favors street textures and an infrared-based vegetation estimate. Textures are reused across window changes, filtered with mipmaps and anisotropy, and blended across coverage margins. A 420 ms fade introduces the detail image. Outside coverage, generated terrain remains available.

The inverse projection is a second-order approximation calibrated from the same WGS84 frame as the street graph. CPU tests bound mathematical registration error to 1 cm at sampled points after a roughly 2 km origin shift. Actual imagery accuracy depends on source resolution, acquisition date, canopy, georeferencing and GPU precision. The image can contain historical cars and shadows.

[Michigan MiSAIL](https://www.michigan.gov/dtmb/services/maps/misail) was considered for finer imagery. The project retains the documented public-domain USDA crops because permission to redistribute and cache an alternative export was unconfirmed. Rendering references include [Three.js texture filtering](https://threejs.org/docs/pages/Texture.html) and [Mapbox line joins](https://docs.mapbox.com/flutter/maps/api/latest/mapbox_maps_flutter/LineJoin.html).

## Measurements

Local production build, headless Chromium with ANGLE Metal on an Apple M5 Pro, clear daytime, 1280 × 678 static render. The baseline uses the previous renderer with the clock fix already applied at 1×. Each static sample lasted six seconds. The timing runs preceded the last extension of lane tapers to three-way ramp forks. The street captures and clock probe were repeated after that change. These are individual observations with varying traffic, asset caches and startup costs.

| Scene | FPS | p95 frame | Draw calls | Triangles | JS heap | Ready |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Balanced before | 60.01 | 17.2 ms | 335 | 371,320 | 285 MiB | 3.10 s |
| Balanced after | 60.00 | 17.3 ms | 303 | 345,606 | 267 MiB | 3.25 s |
| Reality+ offline before | 60.00 | 17.3 ms | 646 | 655,908 | 461 MiB | 2.92 s |
| Reality+ offline after | 60.00 | 17.0 ms | 663 | 694,927 | 491 MiB | 3.65 s |

The updated prepared scene cost about 0.73 s more to open and 30 MiB more JS heap in this pair. The legacy mesh pass adds work on load. An 18-second 8× offline drive at 1011 × 678 averaged 60.06 FPS with 17.5 ms p95 frames and 2.1 ms p95 simulation updates. No frame exceeded 33.5 ms in this run. An earlier development run had three such frames. These short runs cannot establish long-session stability or total GPU memory use.

## Reproduction

Use a local production server on 127.0.0.1 port 3280 with the local Ann Arbor data and offline pack installed. From the repository root run the following commands.

```sh
node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/driving balanced offline
SPEED=8 DRIVE_SECONDS=18 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/driving offline-route
node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/driving offline-clock streets
```

The streets probe checks the requested origin and radius and saves ten PNGs from fixed camera targets. Views cover South University, Church, State, I-94, campus, Liberty, residential streets, freeway ramps and bends. Dynamic agents can differ between runs. Inspect the pavement edge, center paint, curb continuity, building bases and transitions beyond imagery coverage. The tests exercise selected locations and synthetic edge cases. They do not certify every street or building in the city.

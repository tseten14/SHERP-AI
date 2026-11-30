# RealWorld terrain streaming upgrade

This note records the ground-rendering defects found in the existing RealWorld Simulation and the changes made in the current renderer. It does not replace [`docs/REALWORLD_SIMULATION.md`](REALWORLD_SIMULATION.md) or the Reality+ reviews.

## Original problem

While driving or flying, the ground could disappear, pop, or change height between loaded areas. The city itself is built in a Web Worker and drawn with Three.js. Each travel window is one local tangent frame. The previous window stays on screen until the replacement is ready.

## Root causes

1. **The replacement scene stayed hidden until every mesh was uploaded.** Terrain was already queued ahead of buildings, but [`render.ts`](../apps/web/src/features/realworld/render.ts) did not show the new landscape until buildings, trees, and street furniture had also been uploaded. On a large window that delay is long enough to drive off the previous ground.

2. **One failed elevation tile discarded the whole window.** [`terrain.ts`](../apps/web/src/features/realworld/terrain.ts) required every Terrarium tile. A timeout or a single HTTP failure replaced the window with flat ground or with the bundled DEM, so neighboring windows could use different height sources.

3. **The next window was requested late.** [`streaming.ts`](../apps/web/src/features/realworld/streaming.ts) waited until the actor was well into the outer part of the current window. Fast driving at a short radius could reach the edge before the worker finished.

4. **A short elevation timeout could flatten a slow but recoverable request.** The worker aborted elevation after 6.2 seconds even when some tiles had already decoded.

CesiumJS was not added. The existing worker, tangent frame, and Three.js scene already stream geographic windows. A second globe renderer would duplicate the camera, the depth buffer, and the animation loop without fixing the handoff bug above.

## Changes

- The previous ground, roads, and pavement stay visible until those batches are on the GPU. Buildings may finish uploading after the ground swap.
- Upload order is explicit: terrain, then pavement and water, then buildings ([`uploadRank`](../apps/web/src/features/realworld/streaming.ts)).
- Inside the bundled Ann Arbor footprint, elevation comes from the local USGS 3DEP grid so adjacent windows share one datum. Outside that footprint, Terrarium tiles are still used. A partial tile set is sampled instead of flattening the window. Missing samples inherit a neighboring height rather than sea level.
- The next window is requested earlier, and the look-ahead distance grows with speed.
- Terrain skirts cover the outer edge of each ground grid.
- The camera near plane tightens as the view rises, which reduces depth fighting between roads and the ground.

## Dependencies and datasets

No packages were added.

| Dataset | Role |
| --- | --- |
| USGS 3DEP grid in `apps/web/public/realworld/elevation-v1` | Preferred bare-earth heights inside its published bounds |
| AWS Terrain Tiles (Terrarium), via `/api/realworld/tiles/dem` | Heights outside that footprint, including a partial tile set |
| Existing NAIP crop, ground-detail textures, and OSM / local inventory | Unchanged imagery, materials, roads, and buildings |

Flat ground remains the fallback only when both the bundled grid and every remote tile are unavailable.

## What was preserved

The RealWorld route, camera controls, vehicles, pedestrians, buildings, roads, bridges, vegetation, lighting, and the Explore Maps experience were not replaced. Graphics presets are unchanged.

## One local load after the change

Measured in the running dev server at `localhost:3000`, Reality View, 500 m, chase camera, central Ann Arbor. This is a single sample, not a before-and-after benchmark.

| Reading | Value |
| --- | --- |
| Elevation source | USGS 3DEP |
| Scene ready | 653 ms (157 ms data, 208 ms worker mesh) |
| Frame interval | about 117 fps, median 8.3 ms, p95 9.4 ms |
| Scene | 315 draws, 478,044 triangles, sedan on a 5.3% grade |

Hardware was the machine running that browser session. No second machine or graphics preset was compared.

## Limits

- A controlled before-and-after drive across downtown, campus, and the river was not recorded in this change.
- Windows larger than the bundled elevation footprint, including the 2 km preset near the footprint edge, still use Terrarium and can differ in height from a neighboring 3DEP window.
- Building meshes can appear a few frames after the ground swap.
- Cesium, Google photorealistic 3D Tiles, Rapier, and SUMO were not introduced.

## Next steps

- Record a drive across downtown, campus, and the Huron River and compare ground continuity with the behavior above.
- If a 2 km window still changes height at the 3DEP boundary, blend the two samples along that boundary instead of switching sources for the whole window.
- Keep photorealistic 3D Tiles behind an optional, keyed provider if a later review allows that use.

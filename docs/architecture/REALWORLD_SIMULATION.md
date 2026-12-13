# RealWorld Simulation

Driving Simulation runs at `/maps/realworld-simulation`. Its Three.js WebGL2 runtime lives in `apps/web/src/features/realworld/`.

See the [Driving and World rendering comparison](../performance/driving-rendering.md) for the worker batching policy, lighting changes, traffic regressions and reproducible benchmarks.

## Frame

`geo.ts` builds a local tangent frame at the window origin. X is east, Y is up, Z is south. The worker in `world.worker.ts` builds one window. Roads and vehicles sample the same `SurfaceGrid` through `surfaceAt`. `streaming.ts` prepares the next window and rebases the origin. The retiring window stays until the new ground is uploaded.

Elevation inside the bundled Ann Arbor box prefers USGS 3DEP. Outside it, Terrarium comes through `/api/realworld/tiles/dem`. Flat ground is the fallback when neither loads. Central Ann Arbor uses two registered [USDA NAIP 2024](../../apps/web/public/realworld/NAIP_2024.txt) crops.

## What the loop owns

The explorer advances vehicle and ambient traffic state in fixed 60 Hz steps and interpolates poses for rendering. Route playback can run at 1×, 2×, 4×, or 8×. The default origin is on Thompson Street by Munger Graduate Residences and the default destination is Hadley Family Recreation & Well-Being Center.

The route controller checks the vehicle and trailer footprint ahead, limits approach speed to preserve a stopping gap, and slows the route clock while yielding. A swept contact check still guards the next committed pose. Ambient vehicles use a following-speed limit and a capsule separation check so they can wait and proceed when their path opens.

Car uses the sedan profile. Truck uses an articulated tractor and semitrailer with truck-specific Valhalla costing, swept-body contact and lower turn speeds. During playback the truck reserves extra lateral space with synthetic traffic so the trailer can track inside turns. The route API checks mapped truck restrictions and may end at a nearby accessible point. The lead-vehicle stop uses a scripted schedule. The [Testbed audit](../testbed/00-audit.md) describes the existing loop, scoring limits and headless boundaries.

AI scripts are not imported by the client. The reconstruction menu can show cached depth, points, confidence, SAM classes, or Florence notes from `public/realworld/da3-pilot/`. That folder is gitignored. `setExperimentalGround` reports the DA3 sheet as withheld and does not add it to the scene.

```mermaid
flowchart TD
  OSM[Inventory MVT or PostGIS] --> Worker[world.worker]
  DEM[3DEP or Terrarium] --> Worker
  Worker --> Grid[SurfaceGrid]
  Grid --> Roads[Draped roads sidewalks curbs]
  Grid --> Actors[Car truck pedestrians]
  Cache[Gitignored diagnostic files] --> Panel[Layers menu]
  Panel -.->|no mesh| Scene[Three.js scene]
  Roads --> Scene
  Actors --> Scene
```

## Street reconstruction, current

One Commons photograph, "Ann Arbor August 2013 25", is cached. A second frame is about 153 m away, so the overlap rule refuses to fuse them. Heading between those GPS points is not a camera heading. The pale relative-depth sheet stays out of the road.

TripoSR produced one chair from the official example image. It is not a vehicle and it is not placed in Ann Arbor.

## Graphics that are in the scene

Mapped roads drape on the grid. A concrete gutter and curb face sit along drive roads. The Driving worker skips yellow roadway centerlines. Route guidance appears on the minimap and in the route planner. The 3D scene still reserves the route corridor for ambient traffic placement.

Driving Simulation opens in Balanced unless the user has saved a profile. Performance uses the existing `Low` preference value. It reduces pixel and decorative work, limits the cost of visible traffic, and regularizes geometry and instance uploads. The worker transfers completed groups, and the renderer presents the incoming window after its nearby road and ground batches are prepared. Higher profiles can load additional assets. Reality View uses Poly Haven asphalt and concrete materials and can optionally display registered 2024 aerial imagery.

Vehicle collision geometry stays on the authored GLBs and the mapped surface. A generated mesh must not become a collider.

[Street asset pipeline](TRIPO_ASSETS.md) covers offline GLB import from Higgsfield and Tripo, rendering budgets, and how detailed models fit the mapped scene.

## World Simulation rendering reference

World Simulation runs its own Three.js scene in an iframe. Its renderer varies drawing-buffer resolution, builds near and distant tile detail in budgeted chunks, and batches cars, trees, and props. The tree batches update on a timer with distance hysteresis. Foreground pedestrians use a small pool with off-screen animation culling. [Render quality](../../apps/web/public/gaming-simulation/js/rendering.js) · [Chunk scheduling](../../apps/web/public/gaming-simulation/js/chunks.js) · [Tree detail](../../apps/web/public/gaming-simulation/js/trees.js) · [Traffic](../../apps/web/public/gaming-simulation/js/traffic.js) · [Pedestrians](../../apps/web/public/gaming-simulation/js/pedestrians.js)

Driving Simulation now uses textured foliage close to the camera and applies a timed, hysteretic instance update even when the chase camera changes FOV. Distant vehicles use sampled center elevation. Close vehicles still sample the surface at each wheel. Distant actor rendering is capped by profile, and near models load in smaller bursts. Traffic shares neighborhood queries within each spatial cell. The route prefetcher checks whether the remaining polyline and vehicle clearance fit a loaded window before requesting another.

The table records one 22-second headless Chromium sample before and after on the same cached Munger-to-Hadley route, using Performance mode, 4× playback, a 1440 × 900 viewport at DPR 2, and 4× CPU throttling. Both drives reached Hadley. The World Simulation reference used the same city and browser settings for a separate walk, with its own scene and traffic.

| Sample | Avg. FPS | P95 / P99 frame time | Long tasks | Avg. triangles | Avg. dynamics time per draw |
| --- | ---: | ---: | ---: | ---: | ---: |
| Driving baseline | 56.5 | 16.8 / 33.4 ms | 5 | 166,595 | 0.57 ms |
| Driving after | 57.0 | 16.8 / 33.4 ms | 5 | 161,665 | 0.46 ms |
| World reference walk | 60.0 | 16.7 / 16.8 ms | 0 | 853,220 | — |

The changes reduce work while keeping the recorded route and simulation features available. The Driving sample still has visible frame-time spikes, and the results apply to this browser and device configuration.

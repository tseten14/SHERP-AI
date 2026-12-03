# RealWorld Simulation

Driving Simulation runs at `/maps/realworld-simulation`. Its Three.js WebGL2 runtime lives in `apps/web/src/features/realworld/`.

## Frame

`geo.ts` builds a local tangent frame at the window origin. X is east, Y is up, Z is south. The worker in `world.worker.ts` builds one window. Roads and vehicles sample the same `SurfaceGrid` through `surfaceAt`. `streaming.ts` prepares the next window and rebases the origin. The retiring window stays until the new ground is uploaded.

Elevation inside the bundled Ann Arbor box prefers USGS 3DEP. Outside it, Terrarium comes through `/api/realworld/tiles/dem`. Flat ground is the fallback when neither loads. The central aerial image is one 2022 NAIP crop.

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

Performance is the default profile and uses the existing `Low` preference key. It reduces pixel and decorative work, limits the cost of visible traffic, and regularizes geometry and instance uploads. The worker transfers completed groups, and the renderer presents the incoming window after its nearby road and ground batches are prepared. Higher profiles can load additional assets. Reality View uses Poly Haven asphalt and concrete materials and can optionally display registered 2022 aerial imagery.

Vehicle collision geometry stays on the authored GLBs and the mapped surface. A generated mesh must not become a collider.

[Tripo asset pipeline](TRIPO_ASSETS.md) covers offline GLB import, size and geometry ceilings, allocation of the Studio free credit allowance, and how generated visual models fit the existing scene.

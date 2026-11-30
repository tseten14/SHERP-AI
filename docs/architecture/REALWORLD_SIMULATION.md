# RealWorld Simulation

Route: `/maps/realworld-simulation`. Code: `apps/web/src/features/realworld/`. Renderer: Three.js on WebGL2. Cesium is not linked.

## Frame

`geo.ts` builds a local tangent frame at the window origin. X is east, Y is up, Z is south. The worker in `world.worker.ts` builds one window. Roads and vehicles sample the same `SurfaceGrid` through `surfaceAt`. `streaming.ts` prepares the next window and rebases the origin. The retiring window stays until the new ground is uploaded.

Elevation inside the bundled Ann Arbor box prefers USGS 3DEP. Outside it, Terrarium comes through `/api/realworld/tiles/dem`. Flat ground is the fallback when neither loads. The central aerial image is one 2022 NAIP crop.

## What the loop owns

Driving, the truck model, pedestrians, navigation playback, and collision use mapped geometry. Mode id `Drive` is labeled Car. Truck selects the existing tow-truck GLB. Drone climb is Space or E. Descent is Q, and Tab only while Drone mode has focus.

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

Mapped roads drape on the grid. A concrete gutter and curb face sit on drive roads. Reality View uses a Poly Haven asphalt set and a concrete sidewalk material. Shadow maps are 2048. These are conventional materials on mapped geometry. They are not a photogrammetry mesh and they are not GTA-level asphalt.

Vehicle collision geometry stays on the authored GLBs and the mapped surface. A generated mesh must not become a collider.

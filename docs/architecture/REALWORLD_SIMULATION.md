# Driving and World Simulation architecture

Driving Simulation runs at `/maps/realworld-simulation` in the workspace's React tree. Start with the [Driving source map](../../apps/web/src/features/realworld/README.md). [World Simulation](#world-simulation-rendering-reference) runs at `/maps/gaming-simulation` in a same-origin iframe. The two engines have separate clocks, cameras and vehicle controllers.

See the [Driving and World rendering comparison](../performance/driving-rendering.md) for the worker batching policy, lighting changes, traffic regressions and reproducible benchmarks.

## Frame

`geo.ts` builds a local tangent frame at the window origin. X is east, Y is up, Z is south. The worker in `world.worker.ts` builds one window. Roads and vehicles sample the same `SurfaceGrid` through `surfaceAt`. For a streamed route, `streaming.ts` chooses the next window and `Explorer.streamWorld` rebases the vehicle and camera. The retiring window stays until the new ground is uploaded.

Elevation inside the bundled Ann Arbor box prefers USGS 3DEP. Outside it, Terrarium comes through `/api/realworld/tiles/dem`. Flat ground is the fallback when neither loads. Central Ann Arbor uses two registered [USDA NAIP 2024](../../apps/web/public/realworld/NAIP_2024.txt) crops.

## Saved Ann Arbor scenes

**Ann Arbor Offline** needs two independent inputs. The [offline API](../../apps/web/src/app/api/realworld/offline/route.ts) serves a street manifest and payload for routing. It also streams `ann-arbor-reality-plus-{2,5}km.scene.gz` from `apps/web/map-data/` for rendering. A valid road graph can coexist with missing geometry.

The worker checks the requested scene against its center, radius, archive revision and buffer limits. It tries the server file, then the browser cache. If both fail, the normal offline selection can rebuild and cache a complete scene from inventory and elevation. This first preparation may require network access. A saved detail scene has fixed bounds. The separate `driving=offline&scenes=local` path reads 1 km radius windows from IndexedDB.

The online 5 km view can reuse the saved scene at the default origin. Online route requests still go to Valhalla. Offline car trips use the verified graph and must stay inside the selected square. Truck routing requires Online.

## What the loop owns

The explorer advances the driver, ambient traffic, pedestrians and simulated signals in shared 60 Hz steps and interpolates poses for rendering. Playback at 2×, 4× or 8× increases the number of steps per frame. The route clock can advance less during a yield. Pausing the trip leaves traffic moving at 1×. Pausing the simulation stops the shared clock. The default origin is on Thompson Street by Munger Graduate Residences and the default destination is Hadley Family Recreation & Well-Being Center.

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

## Reconstruction diagnostics

The optional DA3 preview uses one Commons photograph, "Ann Arbor August 2013 25". Its depth is relative and the camera heading is unknown. A second frame about 153 m away fails the overlap check. These observations stay in the diagnostics panel.

## Graphics that are in the scene

Mapped roads drape on the grid. The worker clips local centerline paint and curb openings at junctions. Lane counts and turn tags inform the markings where available. Widths and stripe positions are approximate. With overlays enabled, `route-guidance.ts` draws up to five blue arrows ahead of the car, nine metres apart. These stop at the loaded boundary or a detected road gap. The minimap retains the trip overview.

Online starts in Balanced unless the user saved a profile. The saved 2 km and 5 km scenes start in Reality+ with High actor detail. Graphics recovery uses Performance, stored internally as `Low`. This reduces pixel and decorative work and limits the cost of visible traffic. The worker transfers completed groups, and the renderer presents the incoming window after its nearby road and ground batches are prepared. Reality View uses Poly Haven asphalt and concrete materials and can optionally display registered 2024 aerial imagery.

Vehicle contacts use the dimensions in [player-vehicle.ts](../../apps/web/src/features/realworld/player-vehicle.ts) and the capsules in [mobility-contact.ts](../../apps/web/src/features/realworld/mobility-contact.ts). Replacing a visual GLB alone leaves the vehicle's collision bounds unchanged.

[Street asset pipeline](TRIPO_ASSETS.md) covers offline GLB import from Higgsfield and Tripo, rendering budgets, and how detailed models fit the mapped scene.

## World Simulation rendering reference

The [client wrapper](../../apps/web/src/app/(workspace)/maps/gaming-simulation/client.tsx) sends the current workspace visibility and Explore center to [index.html](../../apps/web/public/gaming-simulation/index.html). Its [main loop](../../apps/web/public/gaming-simulation/js/main.js) suspends animation while the pane is hidden and resets frame timing on return. The [World console tests](../../apps/web/tests/world/world-console.spec.ts) exercise the embedded engine.

| Module group in [`public/gaming-simulation/js`](../../apps/web/public/gaming-simulation/js/) | Responsibility |
| --- | --- |
| `globe.js`, `local-map.js`, `navigate.js` | Pick a location, show fallback map coverage and request OSRM directions for **Drive here**. |
| `tiledata.js`, `ann-arbor.js`, `chunks.js` | Convert source geometry to tile coordinates, index nearby chunks and schedule near and distant builds. |
| `world.js`, `terrain.js`, `streets.js`, `buildings.js` | Build the street scene, grade, facades and collision surfaces. |
| `player.js`, `character.js`, `carphysics.js`, `vehicles.js` | Update movement, vehicle dynamics, player appearance and shared models. |
| `traffic.js`, `pedestrians.js`, `trees.js` | Update moving actors and limit visible detail by distance or view. |
| `atmosphere.js`, `sky-controls.js`, `rendering.js` | Apply sunlight, weather and drawing-buffer resolution changes. |

In **World Simulation**, open **Walk somewhere new** on the globe to jump to a neighborhood. Choose **Car**, **On foot**, or **Drone** to explore. Drag to look around and use WASD to move. Escape opens the controls. The time and weather button opens a local sun chart. Drag the slider to change the hour or use **Play day** to advance 12 simulated minutes per second. The lighting presets are fixed artistic views. Live time and manual time use the solar position at the selected coordinates.

The web app prepares Three.js, MapLibre and their worker and loader modules during development startup and production builds. The local Ann Arbor inventory supplies footprints, roads and other mapped features where available. Davis has one bundled detail tile. If the global basemap fails, the map draws both local areas from these sources. Other places generally need an internet connection, as do terrain, place search and live weather. The five shortcuts include time zones for offline use. Elsewhere the clock estimates the offset from longitude until weather data supplies one. Missing terrain falls back to level ground. Burton Memorial Tower and the Angell Hall portico reuse the registered campus geometry and [adapted photographs by w_lemay](../../apps/web/public/realworld/capture/campus-facades-license.txt) under CC BY-SA 2.0. Most building finishes, windows, people and traffic are simulated.

The engine loads nearby chunks before streaming the outer ring. The [city adapter](../../apps/web/public/gaming-simulation/js/ann-arbor.js) converts geographic features into the same tile coordinates used by the wider world. The shared [vehicle assets](../../apps/web/public/realworld/mobility/SOURCES.md) supply wheel pivots, paint and textured trim. The original lightweight models remain available if the detailed files fail to load.

In **Settings → Graphics**, **Auto · smoother** targets 60 FPS by changing the drawing-buffer resolution. Two slow sampling windows reduce it. Twenty fast windows allow a small increase. **Full resolution** holds the device pixel ratio up to a cap of 2 on desktop or 1.5 on mobile. Neither mode changes the DOM labels. Tree batches use separate distance thresholds when entering and leaving a detail level. Foreground pedestrians use a small pool with off-screen animation culling.

The [runtime preparation script](../../apps/web/scripts/prepare-world.mjs) copies the installed libraries and transpiles the shared campus geometry into `public/map-runtime/`. Edit the source modules and run normal development startup or a build to refresh these generated files.

## Comparing the renderers

Driving Simulation now uses textured foliage close to the camera and applies a timed, hysteretic instance update even when the chase camera changes FOV. Distant vehicles use sampled center elevation. Close vehicles still sample the surface at each wheel. Distant actor rendering is capped by profile, and near models load in smaller bursts. Traffic shares neighborhood queries within each spatial cell. The route prefetcher checks whether the remaining polyline and vehicle clearance fit a loaded window before requesting another.

The table records one 22-second headless Chromium sample before and after on the same cached Munger-to-Hadley route, using Performance mode, 4× playback, a 1440 × 900 viewport at DPR 2, and 4× CPU throttling. Both drives reached Hadley. The World Simulation reference used the same city and browser settings for a separate walk, with its own scene and traffic.

| Sample | Avg. FPS | P95 / P99 frame time | Long tasks | Avg. triangles | Avg. dynamics time per draw |
| --- | ---: | ---: | ---: | ---: | ---: |
| Driving baseline | 56.5 | 16.8 / 33.4 ms | 5 | 166,595 | 0.57 ms |
| Driving after | 57.0 | 16.8 / 33.4 ms | 5 | 161,665 | 0.46 ms |
| World reference walk | 60.0 | 16.7 / 16.8 ms | 0 | 853,220 | — |

The changes reduce work while keeping the recorded route and simulation features available. The Driving sample still has visible frame-time spikes, and the results apply to this browser and device configuration.

# Driving Simulation and World Simulation

Use **Driving Simulation** to replay an Ann Arbor trip with traffic, weather and junction controls. Choose **World Simulation** for manual street exploration, walking and drone flight. Both are under **Workspaces → Geography**.

For **Play here** or **Launch Game** on a prepared Mac, open [Gaming Simulation](../products/simulation/gaming-simulation/README.md) at `/gaming-simulation`. The browser path `/maps/gaming-simulation` opens **World Simulation**. Its saved locations and the Driving Simulation offline packs are separate from the Mac installation.

## Driving Simulation film

What changes if a driver brakes one second earlier? This two-minute animation follows a drive from Munger to Hadley in Ann Arbor and replays the same stop with different reaction times. The driving comparisons and planner examples are illustrative.

[Download for mobile (720p, 33 MB)](videos/SherpAI-Motion-Mobile.mp4?raw=true) · [Download in 4K with captions and chapter markers](videos/SherpAI-Motion-4K.mp4?raw=true)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Character animations use CC0 models from Innerscene.

## Run locally

Follow the [development setup](DEVELOPER_GUIDE.md), run `npm run dev` from the repository root and sign in. With `MAP_DATABASE_URL` unset, the bundled Ann Arbor archive supplies local geometry. Use `npm run dev:local` for local PostGIS.

| Open on the default local server | What to try | Data and limits |
| --- | --- | --- |
| [Driving Simulation](http://localhost:3000/maps/realworld-simulation) | Choose **Calculate route** and **Start route** for Munger Graduate Residences to Hadley Family Recreation & Well-Being Center. | Online car and loaded truck routes use Valhalla. Both endpoints must be in the Ann Arbor routing area. A scene can load elsewhere using online elevation and vector tiles. |
| [Ann Arbor Offline, 2 km](http://localhost:3000/maps/realworld-simulation?driving=offline) or [5 km](http://localhost:3000/maps/realworld-simulation?driving=offline&radius=5000) | Choose the radius before planning a car route. Changing radius reloads the scene and clears the route. | A local server supplies the street graph and saved scene. Each square is centered on the Munger start. The route must fit inside with a 40 m margin. The 5 km scene uses considerably more memory. |
| [World Simulation](http://localhost:3000/maps/gaming-simulation) | Open **Globe → Walk somewhere new**, choose a location, then use **Car**, **On foot** or **Drone**. | Ann Arbor uses the city inventory where covered. The app also bundles one Davis detail tile. Other locations, directions, search and live weather generally need network access. |

## Scene requests

For repeat visits, each web process keeps up to four serialized city archive windows in a [20 MiB cache](../apps/web/src/lib/map/scene-cache.ts). A request must match the center, radius and source mode. The cache excludes live PostGIS queries, detailed downloads and user overlays. It is separate from the offline packs saved in the browser. Restart the server when replacing an archive.

## Driving controls

Drag to look around. Press **C** to switch cameras or use **Recenter** to restore the camera angle. Playback controls follow the planned route. **Pause** holds the trip while traffic continues at 1×. **Pause simulation** freezes the simulation clock. At 2×, 4× and 8× the driver, ambient vehicles, walkers and signals advance together. A yield can hold the driver while other actors clear the junction.

Online starts at 2 km and uses Balanced unless a saved preference applies. The saved 2 km and 5 km scenes start in Reality+ with High actor detail. If rendering is slow, try **Performance**, reduce the scene radius and compare frame times under **Data & performance**. For rain, snow and traffic controls, open **Scenario controls**.

## Where to look next

- [User guide](USER_GUIDE.md#driving-simulation) and [driving source map](../apps/web/src/features/realworld/README.md) for controls and module ownership.
- [Simulation architecture](architecture/REALWORLD_SIMULATION.md) for scene loading, rendering and the World iframe. [Driving interactions](DRIVING_INTELLIGENCE.md) covers traffic decisions and reproducible tests.
- [Asset guide](architecture/TRIPO_ASSETS.md), [Reality View report](project-reality/README.md) and [RealWorld engineering report](realworld-overhaul/README.md) for asset preparation and earlier measurements.

---

## Historical implementation notes

The sections below preserve the original integration audit, UI, limitations and benchmarks. References to manual movement, Drone, Walk and Navigate describe earlier versions of the Driving workspace.

## Relationship to the original map

The map toolbar links to the simulation next to Explore. The new page dynamically imports its client and worker. Existing map controls, CSS, renderer, routing API, local ingestion and the editor integration retain their existing entry points. The simulation reads the same inventory and calls the current Valhalla adapter. It reuses pure route interpolation, vehicle dynamics and the original procedural car model. It has its own GPU context, collision index, controls, camera, state and data panel.

## OpenGeoWorld source audit

Reviewed the [upstream source at 2c42aa2](https://github.com/perezjoan/opengeoworld/tree/2c42aa20157a79dc4f46555a4166711585046fd8) and its MIT license. Upstream uses Node 20.9+, pnpm, an app shell with Three.js and MapLibre, a static Next.js world app, its fork of the awe engine, Rapier WASM and IndexedDB for browser-local scene handoff. SherpAI keeps the copyright and permission text in [the served license file](../apps/web/public/realworld/OPEN_GEO_WORLD_LICENSE.txt).

| Upstream modules | Findings and integration |
| --- | --- |
| `data.js`, `geo.js`, `vectortiles.js`, `basemap.js` | Upstream selects national datasets and public fallbacks, including Overpass and OpenFreeMap. Adapted its local metric projection and Terrarium decoding with cross-tile bilinear sampling. SherpAI selects the laptop inventory before falling back to OpenFreeMap globally and decodes MVT with the same vector decoder used by MapLibre. |
| `mesh.js`, `roads.js`, `nature.js` | Upstream builds terrain, polygon extrusion, roads, water and vegetation into a place model, with draped roads, bridge handling and vegetation exclusions. The native implementation batches spatially, drapes road ribbons over a shared triangulated terrain grid and instances mapped trees. Detailed quay walls, bridge decks, rail and vegetation placement heuristics remain candidates for adaptation. |
| `roofs.js`, `facades.js`, `assets/facades` | Adapted the planar gable and skillion technique and directly reused two MIT/CC0 generated façade textures. Flat fallback keeps footprints and courtyard holes. Mapped height and source survive in the inventory. The details toggle controls generic textures and illustrative centerlines. |
| `apps/world/src/lib/place.ts`, `drone.ts`, `water.ts`, `packages/engine` | The upstream world uses an awe scene, mesh collision, Rapier character motion and a generated drone. SherpAI follows the direct in-browser reconstruction design, with Three.js, an RBush over building volumes, a fixed simulation step, gravity/jump and terrain collision. Rapier, avatar/rotor animations and the upstream app are deferred. |
| `app.js`, `place-store.js`, `export.js` | Upstream transfers its scene via GLB and IndexedDB and generates GeoJSON and georeferenced 3D Tiles, including a geoid conversion. SherpAI transfers worker geometry directly and caches bounded tile payloads in memory. Exports and persistent world caching are later work. |

## Data flow and provenance

1. Search resolves an existing Ann Arbor shortcut, a longitude/latitude pair or a Photon result.
2. A worker requests a bounded square in a metric frame, extending the selected radius in each cardinal direction. Ann Arbor uses a read-only PostGIS query or bundled archive. The local view includes the selected lidar corrections. Global coverage uses OpenFreeMap's OpenMapTiles layers.
3. The worker acquires the elevation tiles and builds a terrain grid, geometry batches, road centrelines and collision rings. The rendering and ground queries sample the same grid triangles. Input is local metres with X east, Y up, Z south. Each generated world has a fresh geographic origin.
4. The main thread uploads the transferred buffers to Three.js, builds a spatial index and synchronizes the camera, player, vehicle and minimap. The route uses SherpAI's routing adapter and interpolates positions on its polyline. The short heading chord smooths turns while retaining road positions.

Online route choices are checked against drivable road geometry inside the loaded scene. This handles differences between the live routing provider and the installed street snapshot. When a route crosses a sustained gap, the planner uses a mapped alternate if one is available. Playback, timeline seeking and route arrows stop before gaps found as scenes stream in. Short gaps at ordinary intersections are tolerated. Missing tiles and scene edges defer the check until the simulator has coverage. Selecting Ann Arbor Offline stops the outgoing scene's loading and route requests before switching to the downloaded street graph.
5. A radius change replaces the scene. During travel, the worker prepares the next overlapping scene in the background and the renderer disposes the outgoing geometry after the handoff. Graphics presets cap drawing resolution and change vegetation density and view distance. Visibility also uses Three.js frustum culling. The status panel reports source, terrain fallback, render estimates and truncation.

OpenStreetMap supplies mapped geometry under the ODbL. OpenFreeMap and OpenMapTiles are credited when serving tile data. In Ann Arbor, the city tree inventory supplies mapped trees and USGS 3DEP supplies the pilot building-height derivation. Explicit OSM height tags are reported separately from lidar-derived heights and estimated or unspecified values. The [AWS Terrain Tiles dataset](https://registry.opendata.aws/terrain-tiles/) has source-specific attribution and vertical datums. The simulator shows metres above its rendered ground, and it identifies flat-ground fallback. Road widths, facades, some roof dimensions and model scale are illustrative. Route playback offers road-level guidance.

## Bounds at the original implementation checkpoint

- World loading uses overlapping bounded reconstructions with a local origin per window. The app still fetches and builds each window as a unit. Independent feature and mesh tile caching and long-session memory verification are pending.
- Global imagery and routing, national terrain/roof providers, lane guidance, bridge-grade driving and tunnel interiors are pending. The bridge deck is an approximate rendering offset. Motion currently follows sampled ground, and navigation uses the routing provider's overall time rather than a speed profile.
- Physics handles terrain, building footprint/height volumes and courtyards. It approximates pitched roofs with their maximum height for collision and does not model moving traffic or suspension.
- The minimap shows loaded road geometry, pose and route. Broader POI search on the minimap, voice guidance, persistent tiles, exports, weather effects and AI commands are pending.
- WebGL 2 and browser worker APIs are needed for the native scene. Data errors allow a retry with the previous world retained. In a graphics failure the original map remains available through the return link.

## Verification and benchmark

The production build and all 34 Playwright tests passed, including all 31 pre-existing tests. The simulation tests cover coordinate round-trips, antimeridian tile selection, terrain interpolation, roof geometry, courtyard collision, API bounds, movement and camera controls, route playback and the original-map return link. The playback regression uses a deterministic route fixture. A separate live run used the existing Valhalla endpoint from the Diag to Michigan Union and received a 444 m route with five maneuvers.

A live Photon search also generated Paris using four successful OpenFreeMap tile responses. The 500 m Paris scene included 2,030 building polygons. Chrome reported approximately 43 MB of used JavaScript heap in that session. Chrome mobile emulation at 390 CSS pixels displayed the Walk touch controls without horizontal overflow. No native mobile FPS or GPU memory byte count was measured.

Chrome on Apple M5 Pro with ANGLE Metal, 1440 × 900 at 1× pixel ratio, Medium quality. Frame figures are short browser animation-frame samples, without CPU throttling. The default page took 880 ms from navigation start to scene ready in this run.

| Ann Arbor scene | Buildings | Road and path segments | Worker data / mesh | Engine scene ready | Average / p95 interval | Draw calls / rendered triangles |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Overview, 500 m | 502 | 1,778 | 231 / 41 ms | 308 ms | 60 fps / 16.8 ms | 229 / 118,789 |
| Live route playback, 500 m | 502 | 1,778 | reused | reused | 60 fps / 16.8 ms | 103 / 59,083 |
| Overview, 2 km | 10,037 | 10,550 | 481 / 166 ms | 730 ms | 60 fps / 16.8 ms | 2,271 / 506,337 |

The 100 m, 250 m and 1 km presets also loaded. The 2 km inventory reached the cap and the viewer displayed that limit. These are local desktop observations, with shader and network timing dependent on the device and cache. Extended memory stability and city-scale streaming still need dedicated tests.

[Overview](screens/realworld-overview.png) · [Drone](screens/realworld-drone.png) · [Live route playback](screens/realworld-navigation.png)

## Ann Arbor neighborhood detail

The map toolbar links to RealWorld immediately after Explore. Within RealWorld, streets and landmarks show at overview distances. Closer views add restaurant, café and shop labels. Select a label in the scene or on the minimap, then choose **Use as destination** to open the existing route planner. Place cards show source and mapped address when available.

The laptop database and bundled archive each contain 3,778 place records, including 2,780 named records. In PostGIS, 1,888 place records carry a house number. The archive's raw point catalog stores coordinates and names without address tags. RealWorld supplements those records with attributes from matching zoom-16 tile IDs when available. Archive building footprints and parts come from those same tiles. At tile boundaries RealWorld retains the largest buffered copy for each source building ID, so an unusually large footprint may be clipped in archive mode. Laptop PostGIS remains the source for the existing lidar height pilot.

| 500 m matched scene | PostGIS place records, named | Archive place records, named | Deduplicated named places and buildings in laptop scene | p95 frame interval, before → after |
| --- | ---: | ---: | ---: | ---: |
| Main Street downtown | 376, 291 | 370, 291 | 349 | 16.8 → 16.8 ms |
| State Street near campus | 312, 242 | 312, 242 | 334 | 16.8 → 16.7 ms |

Counts include overlapping map extracts and are per scene. The final display count includes buildings and landmarks and excludes street label anchors. Close records with different names or mapped addresses remain distinct. A building and business can share a label only with a shared source record or matching name, address and proximity. Unmapped businesses, entrances and addresses remain gaps. No additional provider was needed for these scenes.

Matched captures use Chrome at 1440 × 900 CSS pixels, DPR 2, the same centers, camera inputs, radius and 3.4-second settling window. The prior default rendered a 1440 × 900 canvas. Balanced renders at 2088 × 1305, with a drawing-buffer pixel cap and more anisotropic texture filtering. Sharp reached 2880 × 1800 and Low 1080 × 675. Label text stayed at 12 CSS pixels across those two settings. Mesh batches upload progressively near the scene center while preserving footprint, part, height and sidewalk geometry. Frame timings are short local samples.

Live browser verification opened Azalea at 312 South Main Street, used it as a destination and started playback on a 66 m route. The State Street check opened Burton Memorial Tower and verified labels while flying. The production build and all 34 browser tests passed, including the original map's independent load and toolbar order.

- Main Street [before](screens/realworld-detail-main-before.png) and [after](screens/realworld-detail-main-after.png)
- State Street [before](screens/realworld-detail-state-before.png) and [after](screens/realworld-detail-state-after.png)

## Mapped street detail

**Layers & graphics** has separate toggles for Street furniture, Transit & bike racks, Traffic controls & crossings, Fences, walls & curbs, and Parking lots. Each toggle shows the number rendered in the current scene. The laptop database supplies mapped features. The bundled archive combines its stored point positions with line and polygon shapes recovered from its vector tiles.

Benches, bins, fire hydrants, picnic tables, bollards, lamps, poles, bus stop markers, bicycle racks, signals and stop signs use simplified models. Crossing paths, fences, walls, curbs and parking areas follow mapped lines or polygon footprints where available. Model dimensions and orientations are illustrative, and signal lenses do not report traffic light state.

## Manual movement speed

The Speed menu beside the speedometer offers 0.5×, 1×, 1.5× and 2× for Drone, Walk and Drive. Each mode remembers its own selection while the simulator is open. Navigate keeps its separate route playback speed.

## Directional scene loading and longer routes

Drone, Walk, Drive and active Navigate sessions request the next overlapping window in the direction of motion. During Navigate, the lookahead follows the route. Terrain and inventory requests run in the worker, and the prior geometry stays visible while the renderer prepares the replacement. A window handoff rebases the camera and both simulation poses in the same move. Local elevation changes preserve the actor's height above ground. The minimap uses the geographic position so its player marker remains aligned after rebasing.

Routes can begin outside the initial scene. The worker loads the route origin and then prepares subsequent windows during playback. The 3D ribbon is clipped to each window while the minimap retains the complete route. If a new window is late, playback holds position and progress at the loaded boundary. A failed request leaves the current area available and retries after a short delay when needed.

Chrome verification completed the live 1.562 km route from Main Street downtown to Michigan Stadium at 8× with a 250 m radius. It visited 12 windows and reached 100% progress without a reset. A separate Drone check automatically loaded the next area while flying with a 100 m radius. [Route screenshot](screens/realworld-streamed-route.png)

## Street-level realism

Road and sidewalk meshes, parking and park polygons now follow the exact triangles of the elevation surface. This keeps paths visible across terrain ridges without raising them far above the ground. The viewer uses mapped road centers, width and surface tags where available. It shows zebra markings only on crossings with a zebra tag. Stripe dimensions and widths without survey tags are illustrative.

Walk and Drone use third-person Follow cameras. Walk uses an over-the-shoulder view that pulls in near building walls. Drive and Navigate start in Chase and can switch to Overhead with the camera button or C. The original articulated pedestrian animates from actual movement and leaves a soft contact shadow. Façade selection uses material tags where available, with type-based choices for towers and other buildings. The brick, glass and stone textures are illustrative OpenGeoWorld assets covered by the existing license notice.

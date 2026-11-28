# RealWorld Simulation

RealWorld is a native, separate SherpAI mapping experience at `/maps/realworld-simulation`. This checkpoint covers world reconstruction, drone and pedestrian exploration, manual driving, and in-scene playback of Ann Arbor routes.

## Run locally

Run `npm run dev:local` from the repository root to use the laptop PostGIS instance. Open [RealWorld Simulation](http://localhost:3000/maps/realworld-simulation). The homepage navigation also links to the simulator. `npm run dev` uses the bundled Ann Arbor archive when `MAP_DATABASE_URL` is unset. Terrain, worldwide search, out-of-area vector tiles and routing use online providers. No database changes or credentials are required for the bundled archive.

Try **University of Michigan Diag** to **Michigan Union** with the default 500 m scene. Choose Navigate, select both locations, calculate a route and start playback. The minimap can also set the destination. Use **Data & performance** to inspect the active source, height coverage and frame timing.

## Relationship to the original map

The shared site header adds a plain navigation link. The new page dynamically imports its client and worker. Existing map controls, CSS, renderer, routing API, local ingestion and the editor integration retain their existing entry points. The simulation reads the same inventory and calls the current Valhalla adapter. It reuses pure route interpolation, vehicle dynamics and the original procedural car model. It has its own GPU context, collision index, controls, camera, state and data panel.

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
4. The main thread uploads the transferred buffers to Three.js, builds a spatial index and synchronizes the camera, player, vehicle and minimap. The route uses SherpAI's existing adapter and interpolates positions on its polyline. The short heading chord smooths turns while retaining road positions.
5. A radius change or nearby-area request replaces the active scene and disposes its buffers. Graphics presets cap drawing resolution and change vegetation density and view distance. Visibility also uses Three.js frustum culling. The status panel reports source, terrain fallback, render estimates and truncation.

OpenStreetMap supplies mapped geometry under the ODbL. OpenFreeMap and OpenMapTiles are credited when serving tile data. In Ann Arbor, the city tree inventory supplies mapped trees and USGS 3DEP supplies the pilot building-height derivation. Explicit OSM height tags are reported separately from lidar-derived heights and estimated or unspecified values. The [AWS Terrain Tiles dataset](https://registry.opendata.aws/terrain-tiles/) has source-specific attribution and vertical datums. The simulator shows metres above its rendered ground, and it identifies flat-ground fallback. Road widths, facades, some roof dimensions and model scale are illustrative. Route playback offers road-level guidance.

## Current bounds

- The scene moves between bounded reconstructions. There is no continuous world streaming or floating-origin rebase during active movement. A route must fit inside the loaded scene.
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

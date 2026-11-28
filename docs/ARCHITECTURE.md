# Ann Arbor driving map

## Entry points and ownership

SHERP-AI serves the web app at `/map`. Game Mode keeps its drive-and-collect tab. A player drives with keyboard or touch controls, toggles a 20 m scanner, collects nearby map records once per stable ID, and can inspect or export the collection. Its score and collection belong to the game session. Explore opens a quick manual drive at the selected location or map center. Navigate owns destinations, waypoints, directions and route playback. The approved design gives all three entries the same vehicle controller, scene and chase camera. Manual and autopilot inputs can switch during a planned trip.

Labs keeps its existing analysis and routing tools. The separate CV_BuildingFootprints_A2 editor owns SAM 3 geometry and all paint, delete, merge, split and review operations. The simulator will read published outlines through a separately permissioned mirror. The editor’s comparison layers are outside the Ann Arbor release.

## Code to reuse

Paths in this table are relative to `apps/web/src`.

| Area | Current implementation | Integration boundary |
| --- | --- | --- |
| Map and UI | `components/navigation/app.tsx`, `style.ts`, `map-layers.ts` manage the shared MapLibre scene, selection, mode transitions, layers, and 2D switch. | Retain entry points, selection and camera reset. Keep one map and GL context. |
| Route and manual driving | `routes.ts`, `drive-model.ts` and `app/api/map/route` support Valhalla, maneuver geometry, progress, speed profiles and dwell times. `free-drive.ts` snaps Street and Game Mode to road segments and chooses branches at junctions. | Adapt routing and input independently. Manual and route driving honor available posted speed data. Both support simulation speed controls. |
| Camera and cues | `chase-camera.ts`, `turn-guidance.ts`, `street-camera.ts` and the navigation map layers provide framing, turn anticipation and pavement guidance. | Preserve the Hill Street turn benchmark and Street camera controls. Navigate uses opaque basemap extrusions throughout the viewport to avoid holes between tile sources. |
| Vehicle and street models | `car.ts` mounts the original compact GLB and its procedural fallback in a Three.js custom layer. `free-drive.ts` and `vehicle/` advance the road-guided bicycle controller and car rig at a fixed timestep. `city-models.ts` instances near-field trees, lamps, signals, signs and basic benches and bus stops. | Reuse projection, instancing and disposal. The screenshot’s symbols and meshes coexist. Move inventory symbols behind the driving Data toggle. |
| Sensors and collection | `city-sensor.worker.ts`, `city-sensor.ts`, `use-city-sensor.ts`, `game.tsx` and the HUD connect an RBush index to queries, events, and collection/export. | Keep stable source IDs and reject stale worker replies. Distinguish map detections, simulated signal phases and optional CV observations. |
| City inventory | `lib/map/city-store.ts` and `app/api/map/city` serve MVT, inventory and search from PostGIS or the bundled MBTiles snapshot. | Retain the URL and tile contract through migration. The existing Python import and snapshot are the starting point for the TypeScript pipeline. |

## Height coverage and publication design

The bundled zoom-16 inventory contains 50,675 distinct building features including 209 parts. The audit found 89 explicit OSM heights, 2,907 estimates from levels and 47,679 estimates from footprint area. Of 1,190 features at exactly 5 m, 1,189 use footprint area. Missing local heights also have a 5 m style fallback. The inspector can show the external basemap’s render height. Stage 2 should report these populations separately, with city-limit counts distinct from the buffered tile extent.

Stage 2 will start with a licensed source inventory and a height comparison. For each footprint, compare a validated roof elevation statistic against local bare earth in compatible horizontal and vertical units. Track point coverage, roof/ground spread, acquisition date and confidence. Keep the source observation and the chosen height basis. Prefer a documented measurement or a reliable lidar estimate, then levels, then an explicitly labeled fallback. Use building parts for stepped geometry when overlapping outlines would otherwise create a second roof.

The planned TypeScript pipeline caches source inputs by version and checksum, resumes completed partitions, and records row counts, rejected records and failures. Normalize geometries to EPSG:4326 and match in projected metres. Keep stable entity IDs, field-level source references and source-specific redistribution terms. Check building overlaps and area ratios, road direction and topology, and point proximity and identity. Keep ambiguous matches reviewable. Exclude Microsoft footprint geometry and hold mixed-source geometry whose origin cannot be established.

| Planned PostGIS tables | Content |
| --- | --- |
| `buildings`, `building_parts`, `sam3_footprints` | Heights, bases, roof shapes, sampled colors and evidence. SAM 3 uses a separate read-only mirror for map consumers. |
| `roads`, `lanes`, `sidewalks`, `crossings`, `parking`, `barriers` | Road topology and access, mapped lane and crossing geometry, and provenance for inferred lane offsets. |
| `signals`, `signs`, `street_lights`, `poles`, `hydrants`, `trees`, `poi_shops`, `transit_stops` | Spatial controls, assets and destinations with source attributes and spatial indexes. |
| `parks`, `water`, `terrain_meta` | Surface polygons and raster footprints with source revision, resolution, units and vertical datum. |

Each published row carries `source`, `source_id`, `license`, `confidence` and `fetched_at`. Stage a complete revision, validate it, then atomically select the active revision. Keep prior releases available for replay and rollback. Use a separate read role for Martin and allowlist the published tile functions. Evaluate versioned PMTiles for offline distribution alongside the current archive. Keep large imagery and terrain in raster storage. The laptop PostGIS cluster stores the map inventory, releases and optional run and CV records. The server reads through a limited application role over a private Unix socket. The active local release supplies matching building heights to the existing tile contract. The A2 mirror still needs an authorized input.

## Simulation, scene and style design

| Layer | Owns | Typed inputs and outputs |
| --- | --- | --- |
| State | A seeded 30 Hz clock advances ego dynamics, route progress, signals, nearby entities, overlay events and budgeted traffic. `SimState` owns the authoritative state. | Adapters publish timestamped inputs. Assign them simulation ticks and persist their order, seed and data revisions. The event bus emits immutable snapshots and approaching/passed events with ID, category, range and side. Replay consumes the same journal. |
| Scene and camera | Interpolate snapshots at display cadence. A spring-damped camera uses route lookahead and speed to frame turns. MapLibre and Three.js share the projection and depth buffer. | Consume adjacent poses, route geometry, camera mode and style settings. Publish frame metadata and timings. Use distance and frustum culling, stable instance batches and a budget governor. |
| Style | Reality, Toon and Photoreal-lite operate on supported color, depth, normal and object-ID inputs. | Consume rendering outputs and camera transforms. Reproject valid history, reset it after discontinuities and seed colors by entity ID. An optional async generative adapter discards stale or unwarpable frames. |

**Car and handling.** An original GLB will have articulated wheel pivots, tires, rims, glass, configurable paint, emissive lamps and a ground shadow. Keep a procedural fallback. Integrate the kinematic bicycle in metres and seconds, filter steering by speed, and derive wheel rotation from distance. Render acceleration pitch, cornering roll, brake lights and signals from vehicle state. Manual input and route following command the same dynamics. Autopilot follows a smoothed lane path with curvature, stops and posted speeds. Use 25 mph residential and 35 mph arterial defaults where limits are missing. Simulation multipliers change elapsed simulated time while preserving the timestep.

**Reality view.** Start with charcoal ground, legible road surfaces, restrained building variation, atmospheric distance fade and one luminous route ribbon. Resolve higher-detail geometry near the car. Show upcoming objects with stable labels and highlights. Retain Streets and expose thematic data on demand. Capture the same location, heading and viewport before and after each visual stage.

**Performance and recovery.** Stage 1 preserves idle draw suppression, a Street drawing-buffer budget and tile-arrival refreshes for the HUD. Future instrumentation will report p50/p95 per stage with targets of 5 ms for state, 4 ms for queries and HUD, 1 ms for camera, 10 ms for scene and 4 ms for style. Track CPU submission, GPU timing where supported and browser presentation proxies separately. Test 33 ms input-to-presentation with a 16 ms stretch goal. Reduce optional passes and object density first. Minimal mode needs a route, car marker and list even on a browser without usable WebGL. Offline mode retains the last release and state, displays its age and advances along cached geometry.

## Delivery checks

Stage 2 verifies repeatable ingestion, before/after heights and decoded tiles before selecting the local release. Stage 3 compares the vehicle and handling on the same drive. Stage 4 captures the Reality scene and checks its frame cost. Stage 5 verifies deterministic route events, signal stops and traffic. Stage 6 exercises camera transitions, styles, temporal history and fallbacks. Stage 7 measures the full budgets and publishes run instructions and a repeatable drive script. Each stage needs a working production build and a separate local commit. The next stage starts after review.

See the [Stage 1 audit and plan](STAGE_1_PLAN.md), [progress log](PROGRESS.md) and [Hill Street benchmark](map/navigate-phase-one.md).

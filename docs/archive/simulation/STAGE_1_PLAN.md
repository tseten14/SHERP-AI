# Ann Arbor driving simulator · Stage 1 plan

Approved November 28, 2026. This plan records the pre-checkpoint audit. The [progress log](PROGRESS.md) records the resulting commits and validation.

## Checkout and local changes

SHERP-AI is private on GitHub. Local `main` is `a5e0687`. GitHub `main` is `008e1f7`, four commits ahead. The upstream commits add a route benchmark, continuous opaque building coverage during navigation, turn-aware chase camera damping, and pavement guidance. The local edits overlap upstream in `app.tsx` and `style.ts`.

| Local work | Files and effect | Checkpoint treatment |
| --- | --- | --- |
| Data ingestion and snapshot | `.github/workflows/map-data-refresh.yml`, `apps/web/scripts/ingest-city.py`, `fetch-flood-zones.py`, `fetch-overture-places.py`, `apps/web/map-data/ann-arbor.mbtiles.gz`. Adds boundary handling, building relation and part processing, EPA facilities and expanded OSM categories. Adds import adapters for FEMA NFHL and Overture Places. The compressed archive grew from 28.9 MB to 34.9 MB. | Map-data commit. Verify archive integrity and its actual source manifest. |
| Tile serving and inventory UI | `schema.sql`, `city-store.ts`, `city-objects.ts`, `city-panel.tsx`, `city-sensor.ts`, `game.tsx`, `style.ts`, and parts of `use-city-sensor.ts`. Extends geometry sensing, search and inventory display. Ships Apache 2.0, CC0, CDLA, and Foursquare notice files. | Map-data commit. The attribution points to a missing `/map-licenses/credits.html`. Document or fix the link with the checkpoint. |
| Prior Street performance work | `app.tsx`, `car.ts`, `ground-view.spec.ts`, and shared hunks in `use-city-sensor.ts`. Suppresses idle draws, caps large canvas buffers, and refreshes the HUD when tiles arrive. | Separate commit. Preserve the earlier fix through the upstream merge. |
| Generated Next.js state | `next-env.d.ts` currently points at generated development routes. | Exclude the generated dev-path change from the commits. |

The map-data changes provide useful source and rendering work for the upgrade. The current writer deletes and reloads selected source rows, so testing or rebuilding the local snapshot must use an isolated database or file. The Stage 2 publish plan will use versioned releases in a dedicated schema. The Stage 1 build and browser checks will use the local tile archive.

## What the app does today

- **Explore** uses MapLibre, OpenFreeMap/OpenMapTiles and the local city tile source. Its Street entry opens road-snapped free drive. Streets, Dark and Satellite are current dropdown choices. Existing layer toggles and inspection expose the detailed inventory. A Three.js mesh layer places trees, lamps, signs, signals, and basic bench/bus-stop forms at zoom 18 and higher. Many points still render as symbols, especially from far away or when the detailed layer is inactive.
- **Navigate** requests routes through the Valhalla adapter, plays the route with a distance/time profile, and shows speed, ETA and maneuvers. It already offers playback multipliers spanning 0.5× to 8×. The profile slows at mapped turns and crossings and adds a fixed delay at mapped stop and signal locations. It has no phase-aware signal model. GitHub main has the newer turn-aware camera and pavement cue implementation.
- **Game Mode** is a separate drive-and-collect mode. It starts from a selected place or a campus fallback, then drives along a local road graph with WASD, arrows or touch inputs. Space brakes. It streams nearby road coverage as the car moves. G toggles a 20 m map-data scanner. Nearby records enter an in-session collection by stable ID, with source and category details and CSV/GeoJSON export. The map also tracks distance driven. This is an exploration game with no destination or route autopilot of its own.
- **Vehicle mechanics** use two paths today. Street and Game Mode use `RoadDrive`, which snaps to road segments and buffers a choice at junctions. The top forward speed is capped at 12 m/s, about 27 mph, even on faster roads. Navigate follows a precomputed scalar route profile. The current car uses mounted box meshes with static wheels. The app has separate render-frame loops for Street, Navigate and Game Mode.
- **Editor** remains in private `CV_BuildingFootprints_A2`. Its SAM 3 workflow owns edits and review state. The existing SHERP-AI public case-study content and optional map detection service are distinct from the new read-only `sam3_footprints` mirror. That mirror is planned in this checkout and has no verified hosted configuration yet.

**Recommendation for Game Mode.** Keep the tab and its scanner game. Share the new vehicle controller, visualization and camera with it. Make Navigate the route/autopilot entry and retain Explore as the quick manual-drive entry. This lets a driver switch between manual and autopilot within an active trip while the existing Game Mode keeps its dedicated collection experience. The alternative is to put both Manual and Route driving in Game Mode and expose collection as a toggle there, while Navigate still plans routes. That would require a broader UI migration and game-session regression checks.

## Building height baseline

Decoded zoom-16 building tiles and deduplicated by feature ID. The updated archive has 50,675 building features, including 209 parts, across the packaged greater Ann Arbor extent. The compressed archive and expanded runtime file agree and both passed SQLite integrity checks.

| Local tile height basis | Building features |
| --- | ---: |
| Explicit OSM height tag | 89 |
| Estimate from OSM building levels | 2,907 |
| Estimate from footprint area | 47,679 |
| Missing height basis in these tiles | 0 |

In those tiles, 1,190 features are exactly 5 m, of which 1,189 are footprint-area estimates. Separately, the local paint expression uses 5 m when `height_m` is absent. The external OpenFreeMap basemap carries its own `render_height`, which is what the existing generic building readout displays. Stage 2 will report height basis and geometry scope separately for each source and for the conflated release. The current archive includes OSM, City trees, City parks and 552 EPA facility records. FEMA and Overture Places are wired in code, with no records from either in this archive.

## Proposed design

**Car and controls.** Create an original lightweight GLB with named front and rear wheel pivots, independent materials for tires, rims, body and glass, and emissive light nodes. Keep a procedural fallback and add a body-color option. Reuse the Three.js custom layer and MapLibre projection. Drive wheel spin from metres travelled, wheel angle from steering, light intensity from braking input/deceleration, and indicators from the next maneuver. Filter body pitch and roll in the render layer. Start with a fixed 30 Hz kinematic bicycle controller, interpolation, and a route lookahead controller that respects curvature and mapped speed limits. Use shared dynamics for manual and autopilot input. Keep the existing route and driving controls until equivalent behavior passes the regressions. Simulated posted-speed fallback defaults are 25 mph residential and 35 mph arterial, with separate service and other road-class handling. Preserve 1× realistic speed and make 2×, 4×, and 8× plus fast preview easy to reach.

**Reality look.** Use an original charcoal palette with distinguishable road surfaces, low-contrast blocks and a bright route ribbon. Design for legibility from a 45–65° chase camera and at intersections. Reuse the existing opaque building and turn guidance work. Add distance fade, render upper-detail meshes near the car, and reserve thematic symbols and source overlays for Data view. Buildings vary by height, material and type. Render measured lane geometries and road paint where supported. When actual lane geometry is missing, label generated offsets as inferred. Keep Streets in the style menu. Preserve the 2D switch and benchmark the same trip at each visual stage. Capture aligned before/after screenshots in `docs/screens/`.

**Data and architecture.** Reuse validated city tile archives as offline inputs. Add a resumable TypeScript pipeline with pinned source versions, licensed raw observations, and published revision IDs. Normalize in EPSG:4326 with `source`, `source_id`, `license`, `confidence`, and `fetched_at`. Keep field-level provenance and calculate geometric matches in metres. Keep the named catalog tables for buildings, parts, roads, lanes, sidewalks, crossings, controls, furniture, trees, shops, transit, parks, water, parking, barriers and terrain metadata. First improve height coverage by validating 3DEP/Michigan lidar and comparing derived roof height above the DTM with tagged heights. Use footprint estimates only as an identified fallback. Filter Microsoft-derived building footprints out of mixed upstream datasets and withhold rows with unclear geometry lineage. Put SAM 3 data in a separately permissioned read-only `sam3_footprints` mirror. The SHERP-AI app role can read that layer. A2 remains the separate editing authority. Verify the mirror input path before loading.

Use Martin for explicitly permitted PostGIS vector tile functions, with a versioned PMTiles snapshot if testing confirms it fits the existing serving and offline requirements. Keep the existing tile endpoints as compatibility adapters. Leave large imagery/terrain rasters in band-appropriate tile storage and keep coverage, source, and vertical datum in PostGIS. Supply the hosted project ref before Stage 2 approval. Keep credentials in ignored dotenv configuration and list variable names in `.env.example`.

Simulation, rendering and stylization exchange typed snapshots and events. Reuse the existing RBush sensor and Valhalla API. Journal input ticks and data revisions for replay, smooth the camera independently, and meter each render phase separately. Implement source-status and asset fallbacks before optional async generative work. Stage 1 will put those boundaries and the delivery gates in `docs/archive/simulation/ARCHITECTURE.md`.

## Exact checkpoint sequence after approval

1. Re-read `docs/archive/simulation/PROGRESS.md`, check actual Git status and fetch GitHub main. Review the exact staging set and verify a map-data-only build and browser smoke test in an isolated directory. Commit the existing map-data work on local `main`.
2. Build and smoke-test the Street performance changes and commit them separately. Preserve generated Next.js state as local tooling output.
3. Merge the four upstream navigation commits into local `main` without rewriting history. Resolve the `app.tsx` and `style.ts` overlap in favor of retaining both the local inventory and performance work and the upstream maneuver/camera features. Build and verify the combined app before recording the merge. Create the lightweight `pre-upgrade` tag at that tested baseline.
4. Finish `docs/archive/simulation/ARCHITECTURE.md` and `docs/archive/simulation/PROGRESS.md`, build and smoke-test, and make the Stage 1 documentation commit. Stop. Stage 2 starts on “continue,” then pauses at its own plan approval. Push the approved history to GitHub main after Stage 7.

Stage 1 validation covers the archived data and web build, Explore and layer toggles, route playback with a visible pavement maneuver, Street steering and 2D reversion, Game Mode collection, and Labs. No live refresh is needed for Stage 1.

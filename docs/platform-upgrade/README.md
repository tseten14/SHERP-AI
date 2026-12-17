# SherpAI platform upgrade

The November 29, 2026 local release keeps the operator in one mapping session. Explore and Navigate share a MapLibre map. RealWorld keeps a separate Three.js scene for its vehicle physics, cameras and terrain. A2, CV, Thermal, Traffic and NDC retain their own running application and unsaved inputs when the operator changes tools. The changes build on the Survey Atlas redesign and the existing geospatial and simulation engines.

[Browser verification, benchmarks and screenshot gallery](BROWSER_QA.md) · [Design audit and system](../archive/design/SURVEY_ATLAS.md) · [Explore before](before-explore.jpg) · [Explore with a measured study area](after-explore-survey.jpg) · [Simulated lead vehicle](after-simulation-traffic.jpg)

## Architecture and design

| Responsibility | Implementation |
| --- | --- |
| Lead, backend and shell | Moved map routes into one Next.js layout. The header stays mounted, native engines load on demand, visited applications keep stable keys, and old URLs remain usable. A tool can fail and retry independently. The public studio retains its own document security policy. |
| Frontend and geospatial engineering | MapLibre maintains camera, layer visibility, basemap, selections and drawn geometry. Navigate supports a shareable URL. Explore hands coordinates to A2, Traffic, CV and RealWorld on explicit action. A2 can pan while keeping its study, scan center and selection. |
| Simulation engineering | Hidden scenes suspend their graphics loop and keyboard input. Playback retains route progress across tool switches. Source geometry, terrain and routing remain separate from the kinematic model, camera and traffic scenario. |
| GeoAI and data quality | Validated inference responses and georeferencing, exposed quantitative rasters, clipped road lengths to the area of interest and distinguished model outputs from satellite observations, inventories and simulations. |
| Performance and QA | Captured a baseline, compared matched builds on localhost, exercised desktop and phone browser workflows, checked the archive and audited the production npm dependency graphs. |

The primary agent coordinated the shell, data services, footprint inspector and integration. Three specialist subagents worked concurrently on native maps and simulation, GeoAI and dependency upgrades, and independent browser and performance QA. File ownership and focused commits allowed the existing uncommitted Game Mode, map, benchmark and A2 edits to remain in the checkout.

Survey Atlas uses paper surfaces for records, dark map chrome, teal controls and ochre selections. It won over the dark control-room and portfolio alternatives because it supports long source records, dense fieldwork and a large viewport. Shared tokens, component bindings, navigation, reading pages and loading/error treatments are documented in the design audit. The persistent header exposes global module navigation. Controls inside each tool address the active task. [Design decision and tokens](../archive/design/SURVEY_ATLAS.md)

## Operator workflows

| Tool | Available locally |
| --- | --- |
| Explore Map | Search place names or coordinates, inspect a feature, switch between flat footprints and extrusions, adjust inventory opacity, turn on true-scale terrain, sample elevation, draw a distance or area, undo vertices and count visible mapped objects intersecting a study area. Counts depend on the visible layers, tile coverage and zoom. |
| Navigate | Deep-link directly to the planner, calculate real routes and alternatives where available, and retain map position, orientation and styling when changing tools. Invalid routing geometry, timing and maneuver indices are rejected. A bad alternate cannot discard a usable primary route. |
| RealWorld Simulation | Orbit, fly, walk, drive and follow a route through the streamed scene. Driver-eye, chase and overhead cameras, a seekable timeline, playback speed, telemetry, a three-second constant-steering projection and an optional simulated lead vehicle support mobility experiments. The lead vehicle brakes, stops and resumes on the calculated centerline. The follower maintains a modeled minimum spacing. |
| A2 Building Footprints | An individual selected scan or confirmed footprint exposes plan area, perimeter, polygon parts, holes and the recorded source/model in the existing editor. Polygon and multipolygon measurements handle courtyards. Values are computed from WGS 84 rings on a sphere and rounded to metres. Existing review and edit actions remain available. |
| CV Scan Satellite | Source and detection overlays, feature inspection, backend model identity and actual engine scores where returned. Satellite map captures transform through Web Mercator. Unreferenced image uploads export pixel-space outputs. Dated regional imagery has its own paired-date comparison. |
| ThermalPredict AI | A predicted raster exposes inspectable 8-bit intensities independently of its display palette. Reference evaluation checks the input dimensions, and metadata states the calibration limit. A separate Ann Arbor study supplies dated satellite land-surface temperature composites with quality flags and physical units. |
| Traffic GeoAI | Inspect actual OSM way geometry and tagged speed limits. Radius totals clip mapped centerlines to the search disk. OSRM route distance remains a separate measure. The interface distinguishes road-network estimates from measured flow and exposes missing data. |
| NDC Data Explorer | Country, year and unsaved application state survive workspace switches. The existing application and its schema validation were exercised after the dependency migration. |

## Scientific evidence and coverage

The released Ann Arbor archive contains **163,839 raw catalog records** and **50,675 distinct building IDs** in zoom-16 vector tiles. A read-only validator decoded all **2,132 tiles**, reconciled release class counts, checked object identities and registered sources, validated geographic coordinate ranges and tested building ring closure. It reported no structural errors. **74,454** catalog entries lacked names. The validators do not establish survey accuracy, roof outlines, building completeness or legal connectivity. [Archive results](archive-quality.json)

A read-only PostGIS transaction separately checked **all 214,514 served geometries**. GEOS reported zero invalid or empty geometries. Every row had a source and SRID 4326. Of 50,675 buildings, **89** carried an OSM height, **2,716** used levels, **800** used lidar estimates and **47,070** used footprint-area estimates. These categories explain the limits of the rendered skyline. [PostGIS results](postgis-quality.json) · [Repeatable query](../../data-pipeline/validate-render-inventory.sql)

Of **17,901** driving ways, **5,999** had a positive integer lane count in their source tags. Grouping ways by exact shared vertices produced **394** undirected components, including **317** single-way components. This is a geometry diagnostic. Directed routing, grade separation, legal turns and surveyed lane geometry require different evidence. The simulator follows centerlines.

The city API exposes publisher, source type, coordinates, build date, source vintage or digest where present, and known limits. Unrecorded acquisition dates, spatial resolutions, confidence and positional accuracies remain null. The City of Ann Arbor contributes street-tree and park inventories, OSM contributes mapped features, and EPA contributes registered facilities. The local PostGIS release also identifies buildings with USGS lidar-derived heights. [City street trees](https://data.a2gov.org/@city-of-ann-arbor/street-trees) · [USGS 3DEP](https://www.usgs.gov/3d-elevation-program)

NASA MODIS supports regional change comparisons. Terra daily true-color imagery is too coarse for building detection. The eight-day daytime temperature product represents satellite-derived **land-surface temperature** at nominal 1 km resolution. Weather-station air temperatures, street-level heat exposure and calibrated temperatures from user-uploaded RGB images need different data. [NASA MOD11A2 product](https://ladsweb.modaps.eosdis.nasa.gov/missions-and-measurements/products/MOD11A2/)

## Defects and verification

| Severity | Root cause | Resolution and check |
| --- | --- | --- |
| High | Module navigation discarded the page, map style and engine. | Five of five sessions retained the original document, canvas and selected style. Desktop Chromium, mobile Chromium and mobile WebKit each passed the same 17-step workflow. |
| High | WebKit moved focus while a menu link was pressed, hiding the link before release. | Pointer dismissal now acts outside the menu. WebKit navigation and a focused regression passed. |
| High | CV could substitute mock detections after a service failure and assign arbitrary geographic positions to unreferenced image pixels. | Missing inference returns an error. Tests distinguish georeferenced map captures from uploaded rasters and validate geometry, image dimensions and model identity. |
| High | The Traffic contacts server shipped a fixed login and session secret. | Authentication now requires provisioned bcrypt credentials. Production login also requires a sufficiently long session secret. Isolated HTTP tests verified refusal, login, session persistence and logout. Rotate any previously deployed credentials and session secrets before release. |
| High | Legacy Traffic dependencies brought vulnerable runtime packages into the installation. | Removed unused production dependencies, updated the server and clients, performed clean installations, and audited all 11 production npm lockfiles with zero reported advisories. |
| High | The integrated dev process could enter a Turbopack HMR hash mismatch loop. Healthy HTTP responses hid repeated top-document reloads. | The integrated launcher uses Webpack Fast Refresh. A cold start retained the same document and map canvas across every workspace and both 11-second idle checks. CSS and React edits hot-applied. The upstream trigger of the earlier hash divergence remains unresolved. The production compiler is unchanged. |
| Medium | The read-only archive's road index omitted city tree points. Every scene scanned and parsed the point catalog, and some tile features lay beyond the query envelope. | A temporary point index, exact coordinate checks, geometry envelope checks, deduplication and a shared result limit bound scene queries. Regression includes an actual published city tree and an adjacent empty extent. |
| Medium | Thermal metadata and displayed colors could imply unsupported measurements. | Quantitative model raster, explicit units, real model identity and independent observed-temperature records. The RGB model emits relative intensity. |
| Medium | Radius analysis used incomplete OSM way geometry and could count lengths outside the study disk. | A fixture-backed HTTP test exercised the actual API against overlapping mapped features. The operator can inspect segment geometry, tagged speed limit and source. |
| Medium | Multiple workspace instances could start a second Mongo process on an occupied local data directory. | Local startup discovers a reachable private socket belonging to the lock owner. A local socket regression passed, and the integrated service connected to MongoDB. |
| Medium | Hidden simulation and legacy Game Mode could keep processing frames or keys. | Visibility controls stop inactive processing. Clean-checkout regressions cover the legacy scanner and native world retention. |

## Verification details

- The Next.js production build, TypeScript and ESLint passed. All **47** main regression tests passed serially. One earlier parallel run reached the extended simulation test’s 80-second deadline. Desktop and phone automation covered **29** direct routes, the nested application documents, **48** extra viewport checks and the full module-switching journey on three browser/viewport combinations. The desktop axe scan reported zero A/AA findings across the audited routes. [Browser report](BROWSER_QA.md) · [Per-test results](production-tests.json)
- A2 passed **189** frontend tests and its production build. A headless integration check selected a controlled polygon fixture in the actual editor and read **13,173 m²**, **464 m** and one exterior ring. An independent handoff sent the Explore center at 42.2969°, −83.7312° into the A2 map. Tile placement confirmed the new center to within one display pixel at zoom 13. Both exercises made no review mutations.
- The CV, Thermal, Traffic, Contacts and NDC clients built from their patched dependencies. NDC passed **376** tests with one skip. The actual YOLO service and thermal inference checkpoint ran locally. Some workflow checks used deterministic inputs or fixture upstreams. The companion report identifies each one. [Companion verification](companion-verification.md) · [Dated regional imagery](cv-dated-imagery.jpg)
- Thermal’s three Ann Arbor composites span **July 3–26, 2024**. The two archived source files preserve the original temperature and quality bands for the same **9 × 9** grid. Strict masking, alternate quality policy, pixel inspection, date switching and source downloads were exercised in production Chromium at desktop and phone sizes and in mobile WebKit. The Thermal frontend passed six tests. [Desktop observation view](observed-thermal-1440.jpg) · [Phone observation view](observed-thermal-390.jpg)
- The Traffic backend’s HTTP regressions passed for contacts authentication and radius analysis. The server now uses Node’s native watch mode and its full npm dependency audit returned zero advisories. Four lidar pipeline cases and the private Mongo socket regression passed. The committed native app also built and typechecked in a detached checkout containing the legacy Game Mode and Map Lab. Its targeted browser regressions passed.

## Measured performance

| Measurement | Before | After |
| --- | ---: | ---: |
| Explore → Thermal frame, development median over five | 1,186 ms | 512 ms |
| Thermal → Explore canvas, same five sessions | 474 ms | 317 ms |
| Top-level document navigations per round trip | 2 | 0 |
| Explore first contentful paint, alternating local production builds | 20 ms | 24 ms |
| Explore canvas element inserted, local production | 314 ms | 358 ms |
| Local PostGIS 500 m scene, 6,527 features | 69.35 ms | 73.00 ms |
| Archive point lookup, median of five warm reads | 65.91 ms | 2.70 ms |
| Archive point lookup, first call in the recorded process | 288.94 ms | 828.46 ms |

The final development measurements use the repaired Webpack launcher. An earlier Turbopack run measured 1,530 ms outward and 114 ms on return. Changes in compiler, caches and local load affect those timings. The matched production measurements use the same build method for both versions. [Earlier development samples](after-switch-turbopack.json)

The archive benchmark used the same bounding box and original read-only file. Both runs returned 541 non-tree points. The indexed path also returned 292 tree points. Creating the temporary spatial index accounts for the first-call cost. The comparison covers point retrieval and excludes tile decoding, terrain and GPU draw time. Integrated browser timings include menu actions and element appearance. They do not measure the time to the last imagery tile. [Archive measurements](scene-points.json) · [Browser and API methodology](BROWSER_QA.md)

A separate production Chromium profile counted WebGL2 draw calls on the simulation canvas. In approximately three seconds it issued **6,068** while visible, **zero** while hidden and **7,413** after returning to the same canvas. The software renderer reported **7–8 fps** for a scene of 309,905 triangles. These figures establish suspension and resumption on this machine. Hardware frame-rate targets still need measurement. [Rendering profile](scene-rendering.json) · [Reproduction script](profile-scene.mjs)

## Implementation inventory and reproducibility

| Area | Main files |
| --- | --- |
| Shell, history, loading, errors, content policy | [Workspace layout and styles](../../apps/web/src/app/(workspace)/), [pane lifecycle and state](../../apps/web/src/components/workspace/), [status API](../../apps/web/src/app/api/workspace/), [policy](../../apps/web/next.config.ts) |
| Cartography, survey, routing, simulation | [Map controls and geometry](../../apps/web/src/components/navigation/), [routing adapter](../../apps/web/src/app/api/map/route/), [simulator and renderer](../../apps/web/src/features/realworld/) |
| City inventory and release validation | [Spatial data services](../../apps/web/src/lib/map/), [archive validator](../../data-pipeline/validate-archive.mjs), [map API](../../apps/web/src/app/api/map/city/) |
| Specialist tools | [Footprint geometry](../../products/vision/a2-footprints/frontend/src/lib/footprintMetrics.ts), [CV](../../products/vision/cv-scan-satellite/), [thermal](../../products/climate/thermalpredict-ai/), [traffic and contacts](../../products/mobility/traffic-geoai/), [NDC](../../products/climate/ndc-data-explorer/) |
| Integration tests and services | [Main regressions](../../apps/web/tests/), [Mongo socket discovery](../../scripts/local-mongo.mjs), [shared geographic messages](../../packages/map/src/workspace-center.ts), [browser and service evidence](BROWSER_QA.md) |

To repeat the archive check, run `node data-pipeline/validate-archive.mjs` from the repository root. The socket test runs with `node --test scripts/local-mongo.test.mjs`. Build the main application with `npm run build`, then run the production suite with `CI=1 ../../node_modules/.bin/playwright test --workers=1` from `apps/web`. The full local application starts with `npm run dev`. Tests use bundled headless Chromium by default. The [complete changed-file list](changed-files.txt) records additions, edits, renames and deletions since baseline `b046288`.

## Release boundary and next work

The Python advisory inventory matched seven installed package/version pairs to 14 distinct public issues across four local services. Updated A2 and CV dependency manifests pin Torch 2.13.0, Torchvision 0.28.0 and Transformers 5.24.1. They were qualified in isolated environments against real checkpoints on CPU and Apple MPS. CV retains a setuptools compatibility pin with packaging advisories. The existing installed Python environments were retained. A2 produced 94 proposals on the test crop with the patched stack, compared with 98 previously. Ground-truth labels are needed to interpret that change. The A2 backend passed 260 tests against disposable PostGIS. The npm runtime result excludes Python. The NDC development dependency graph retains four moderate Drizzle Kit tooling entries. See the component-specific evidence and qualification status. [Dependency report](companion-verification.md)

This release is local. Production credentials, external uptime, multi-user session storage, sustained hardware GPU performance, real driving behavior and independent model accuracy remain separate release qualifications. The existing user edits in the working checkout are preserved. Tests of committed native map, simulation and legacy Game Mode also ran in a clean detached checkout.

For a deployment decision, prioritize a surveyed Ann Arbor building and road holdout, licensed lane geometry and observed traffic feeds, calibrated thermal reference pairs, and a sustained GPU and memory run on target hardware. Check cold-start performance on representative networks and measure the effect of prebuilding the archive point index. Account provisioning and production secret rotation belong to the deployment operator.

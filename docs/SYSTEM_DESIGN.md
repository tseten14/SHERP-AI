# SherpAI developer guide

SherpAI is an npm monorepo with a Next.js host, native map, simulation, Real Estate and Mapping workspaces, and six companion apps. This guide covers local setup, ownership, request flow, and release checks. The user guide describes each workspace. [User guide](/settings/user-guide)

## Local setup

Use Node.js 22.13 or newer and npm. Run the following from the repository root.

```sh
npm ci
cp -n apps/web/.env.example apps/web/.env.local
node apps/web/scripts/prepare-map.mjs
```

Before starting the server, set `SHERPAI_GATE_USER`, `SHERPAI_GATE_PASSWORD` and `SHERPAI_GATE_SECRET` in `apps/web/.env.local`. Use a local account, an 8–200 character password and a separate random session secret. Keep these values out of version control. Leave `VALHALLA_URL` unset to use the default routing service.

- Run `npm run dev:site --workspace=@sherpai/web` for the website alone. Open the printed URL and sign in.
- For the integrated workspace, install the companion dependencies described in `products/README.md` and run `npm run dev`. Map preparation runs automatically in this mode. Use `npm run dev -- --port 3001` to choose a port.
- For Data Ingestion Pipeline and MapDiff comparisons, follow `docs/DEPLOYMENT_GUIDE.md` to configure Python, a JDK and PostGIS. The integrated launcher starts the private services when these dependencies are ready.

## Component ownership

| Path | Responsibility |
| --- | --- |
| `apps/web/src/app` | Next.js App Router pages, metadata, authorization entry points, API handlers, and workspace layout. |
| `apps/web/src/components/account` and `apps/web/src/components/site` | Account forms, project galleries, headers and the footprint review example. |
| `apps/web/src/components/workspace` | Workspace switcher, persistent panes and geographic view handoff. Routes live under `apps/web/src/app/(workspace)`. |
| `apps/web/src/components/navigation` | MapLibre map, styles, controls, feature inspection, and travel time comparison. Start at `app.tsx` and `directions/panel.tsx`. |
| `apps/web/src/features/realworld` | World worker, terrain and mesh generation, driving dynamics, Three.js scene, traffic, and streaming. |
| `apps/web/public/gaming-simulation` | World Simulation runtime and assets, loaded inside its dedicated workspace. |
| `apps/web/src/features/mapping` and `apps/web/src/lib/mapping-gateway.ts` | Mapping UI and same-origin, allowlisted session gateway for GeoData and MapDiff. |
| `apps/web/src/features/real-estate` and `apps/web/src/lib/real-estate` | Property browsing, public city GIS, optional local snapshots, licensed data imports, and enquiries. |
| `apps/web/src/lib/map` and `apps/web/map-data` | PostGIS and archive adapters, schema, and packaged Ann Arbor MBTiles. |
| `packages/` | Project content, design tokens, map types and Python mapping contracts. |
| `products/` | Six companion apps and the GeoData and MapDiff services. Each owns its runtime dependencies. |
| `data-pipeline/` | Inventory preparation, staging, local database commands, and offline model and terrain processing. |
| `scripts/` | Development gateway, companion launchers, and repository utilities. |

## Runtime and trust boundaries

```text
Browser
  ├─ Studio pages and Settings ── Next.js App Router
  ├─ Explore Map ─────────────── /api/map ── PostGIS or Ann Arbor archive
  │                                         Valhalla for route calculation
  ├─ Driving Simulation ──────── Web Worker ── /api/realworld, map assets
  │                              Main thread ── Physics, Three.js, HUD
  ├─ World Simulation ────────── Dedicated iframe and static runtime
  ├─ Real Estate ──────────────── /api/real-estate ── City GIS or snapshot
  ├─ GeoData and MapDiff ──────── /api/geodata, /api/mapdiff ── private services
  └─ Analysis tools ──────────── Companion iframe ── its service and data store
```

The workspace shell keeps visited map instruments and companion tools mounted during navigation. The map and simulator use the workspace context for geographic view handoff. Each tool owns its data and persistence. The site gateway resolves the HTTP-only `sherpai_gate` cookie against a revocable SQLite session record. Unauthorized API requests return 401, while page requests redirect to sign-in. Logout revokes the server-side session. Setting `SHERPAI_SIGNUP_MODE=closed` closes public registration while keeping account sign-in available.

Login and signup share an account layout, preserve the intended local destination, and expose inline validation and error feedback. The account POST handlers enforce same-origin requests and send 303 redirects with `Cache-Control: no-store`. Logout expires the session cookie at its scoped path. Work is the site directory for case studies.

`next.config.ts` owns response headers and content security policy. Workspace routes permit the map workers, data sources, and configured frame origins. Hosted companions also need to allow embedding by the host.

## Map and route APIs

| API | Request and response boundary |
| --- | --- |
| `GET /api/map/city` | Returns city inventory metadata and matching records. |
| `GET /api/map/city/tiles/{z}/{x}/{y}` | Serves vector tiles from PostGIS or the bundled archive. |
| `GET /api/map/route?from=lon,lat&to=lon,lat&mode=auto&vehicle=car` | Validates Ann Arbor coordinates, sends vehicle-specific costing to Valhalla, and returns indexed shapes, duration, and maneuvers. Driving uses car or loaded truck profiles. Walking and cycling use pedestrian and bicycle costing. Invalid requests return 400, disconnected truck or path requests can return 422 and upstream failures return 503. |
| `GET /api/realworld/world?center=lon,lat&radius=500` | Validates the scene window and returns inventory features with source metadata. Outside Ann Arbor it returns 404 and unavailable local inventory returns 503. |
| `GET /api/realworld/tiles/{source}/{z}/{x}/{y}` | Proxies supported terrain and imagery sources. |
| `GET /api/realworld/transit` | Returns reported U-M vehicle fixes when the transit adapter is configured. |

After both locations are confirmed, Navigation requests estimates for car, truck, walking and cycling. Changing the travel mode reuses the results. Changing a pin invalidates them. The estimates exclude live traffic.

Explore Map uses MapLibre vector tiles and fill extrusions. The detailed city layer comes from the inventory. Search results and map features carry source information. In pitched 3D, buildings are opaque and ground-level parts that overlap their outer shells are filtered to reduce rendering artifacts. Optional elevation uses a raster terrain source.

## Driving and World Simulation

1. `simulator.tsx` owns route controls and submits a scene center and radius to `world.worker.ts`. The worker requests inventory, terrain and building evidence. In Ann Arbor the inventory endpoint prefers PostGIS and can fall back to the bundled archive. Broader scenes can use OpenFreeMap.
2. The worker builds terrain, pavement, lane markings, buildings, colliders, and inspectable objects in a local east/up/south coordinate system. It transfers typed geometry buffers back to the browser. Markings use mapped lane information where available and include schematic paint placement. The route appears on the minimap and overlays the scene when enabled.
3. `explorer.ts` advances the route at 60 Hz and interpolates the rendered pose. The default route runs from Munger Graduate Residences to Hadley Family Recreation & Well-Being Center with a **2 km** initial scene radius. Window prefetching loads ahead of the vehicle, prioritizes nearby geometry uploads, and rebases the scene during handoff. `scene-input.ts` routes pointer drags to the camera independently of vehicle pose. Truck uses an articulated model and truck-specific playback bounds.
4. `ambient-traffic.ts` and `traffic-network.ts` simulate vehicles and pedestrians on mapped connections. The transit adapter feeds separately labeled observations. Three.js rendering profiles control drawing-buffer resolution and visual detail. Balanced is the default. Performance uses the stored value `Low` and is also the recovery profile after graphics context loss.
5. Models such as Depth Anything 3 and Florence generate optional cached evidence offline. Terrain and mapped collision geometry govern routine driving. World Simulation runs from `public/gaming-simulation` with its own controls and geography.

Ann Arbor Offline reads a versioned local binary pack with saved terrain, markings, buildings and traffic layout. The scene worker validates the archive while streaming directly into the geometry buffers. The renderer prepares those buffers before enabling playback. The local car router snaps coordinates through a spatial grid and visits route candidates in A* priority order. The 2 km and 5 km packs are separate. A route must stay inside the selected scene. See `docs/REALWORLD_SIMULATION.md` for local setup.

When changing the route path, check start alignment, pavement contact, progress at multiple playback speeds, scene handoffs, and arrival. Use Data & performance for frame timing and data provenance.

Tripo Studio exports, Blender assets, and the bundled Higgsfield finishes are visual inputs. The checked-in manifests identify the assets. Runtime rendering uses the bundled materials and meshes with the existing route and collision data. See `docs/architecture/TRIPO_ASSETS.md` for asset preparation.

The current lead-vehicle stop is scripted. Its actor and wall overlay is a debug view. The repository's `docs/testbed/00-audit.md` records the existing clock, export and data contracts, plus what a separate deterministic test mode would need.

## Companion services

The full local launcher mounts companion UIs at `/local-tools/<id>/` and proxies APIs over private Unix sockets. The workspace checks `/api/workspace/[tool]` before showing the iframe. The standalone ports are available through `npm run dev:companions -- <launcher>`.

| Tool | Source | Standalone port | Inputs and services |
| --- | --- | --- | --- |
| A2 Building Footprints | `products/a2-footprints` | 8181 | Review API, PostGIS, imagery and SAM 3. |
| CV Scan Satellite | `products/cv-scan-satellite` | 8182 | Detection API, satellite imagery, and optional Street View credentials. |
| ThermalPredict AI | `products/thermalpredict-ai` | 8183 | Inference API and model checkpoint. |
| Traffic GeoAI | `products/traffic-geoai` | 8184 | Traffic and contacts APIs with optional local MongoDB. |
| 3D Emission Map | `products/ndc-data-explorer` | 8086 | Climate TRACE emissions API. Hosted separately on Vercel. |
| Autonomy Roadmate | `products/autonomy-roadmate` | 8185 | Route comparison frontend and its roadway service configuration. |

The registry in `apps/web/src/lib/companion-apps.ts` determines visibility, paths, and hosted overrides. Local development exposes the tools. Production visibility depends on the analysis flags, and each hosted iframe needs a reachable URL. The NDC explorer has a published default for enabled hosted workspaces.

In the integrated launcher, A2 and CV Scan share one SAM 3 model over a private Unix socket. FastAPI preloads the configured local snapshot before accepting inference. Check the worker's logs or the nested `sam3` object at `/local-tools/cv-scan-satellite/api/health` for readiness and device. Set `SAM3_MODEL_DIR` to an installed snapshot using the A2 setup instructions.

The NDC map calls `/api/v1/emissions/map?gadm_id=USA&year=2024` on its own backend. U.S. states request mapped sources using the state ID and request the statewide inventory separately. These totals represent different coverage. Keep both labels accurate when editing the component. The NDC deployment builds from its product directory and uses `vercel.json` there.

## Mapping and property services

Data Ingestion Pipeline uses the GeoData service. GeoData runs geometry normalization and validation in PySpark and stores inventories, provenance, quality results, and versioned snapshots in PostGIS. MapDiff scores registered vector observations against a specific snapshot with a locally installed PyTorch checkpoint. The review API owns approval and publication. The frontend gateway uses `SHERPAI_GEODATA_URL`, `SHERPAI_MAPDIFF_URL`, and a shared `SHERPAI_MAPPING_TOKEN` on the server. A signed-in session may read. A mapping operator is required for ingestion, prediction, publishing, and rollback.

Real Estate uses public city GIS or a configured local inventory snapshot for address, building, and parcel records. Optional licensed feeds supply listings and history. The enquiry route uses its own configured delivery or storage and should be tested with test data. Keep listing agreements, household records, and credentials outside the repository.

## Data preparation and deployment

- `npm run dev:local` starts local PostgreSQL/PostGIS and seeds it from the Ann Arbor archive. Use `npm run db:status` and `npm run db:stop` to manage it. The database lives under the ignored `.local-db/` directory and `MAP_DATABASE_URL` selects the inventory connection.
- `data-pipeline/README.md` covers staging a data release and previewing the tiles. The archive, terrain packages, asset licenses, and source dates belong with the release evidence. Keep databases, private contacts, signing secrets, and model checkpoints out of git.
- The Vercel studio build packages the Ann Arbor archive for the relevant server routes and prerenders both Settings guides from the files in `docs/`. Review the required env variables from `apps/web/.env.example`. Keep browser-visible configuration in `NEXT_PUBLIC_*` and credentials in server variables.
- If PostGIS is absent, verify archive-backed search and scene loading. If a companion is hosted separately, verify its iframe, API calls, and failure state from the studio origin.

## Verification and maintenance

Use the disposable account setup in `docs/DEVELOPER_GUIDE.md` before running the production checks. Leave port 3001 available for the test server.

```sh
npm run docs:check
npm run lint
node --test apps/web/src/lib/*.test.mjs scripts/*.test.mjs
npm run typecheck
export SHERPAI_ENABLE_ANALYSIS=1
npm run build
npm run test:e2e
```

Playwright runs the production build in headless Chromium. Install the test browser with `npx playwright install chromium`. Use test gate credentials and an isolated SQLite account database in the local environment. Keep `SHERPAI_ENABLE_ANALYSIS=1` set for companion directory checks. See `apps/web/tests` for map geometry, physics, routes, simulation graphics, and browser workflows. For a documentation change, start at Home, follow **Settings** to each guide, and test the contents links at desktop and phone widths.

Exercise Mapping with a disposable PostGIS database, the live PySpark service and a compatible local MapDiff checkpoint. The browser workflow reads the fixture directories in `SHERPAI_MAPPING_E2E_ADDED` and `SHERPAI_MAPPING_E2E_REMOVED`. Real Estate browser tests use synthetic property records and keep enquiries local. Run companion test suites in their product directories and exercise the integrated routes from the same origin before releasing. Record the difference between local model inference, a fixture-backed test, and a check against a hosted provider.

Use `docs/CODEMAP.md` for code entry points, `docs/REALWORLD_SIMULATION.md` for simulation internals, and each `products/<tool>/README.md` for its setup and dependencies. Edit `docs/USER_GUIDE.md` and `docs/SYSTEM_DESIGN.md` to update the in-app guides.

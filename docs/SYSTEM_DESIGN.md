# SherpAI developer guide

SherpAI is an npm monorepo with a Next.js host, native map and simulation workspaces, and six companion apps. This guide covers local setup, ownership, request flow, and release checks. Start with the [user guide](/settings/user-guide) for the workspace workflows.

## Local setup

Use Node.js 22.13 or newer for the packaged SQLite inventory. Run the following from the repository root. Set the three gate variables in `apps/web/.env.local` using values for your local environment before signing in.

```sh
npm ci
cp -n apps/web/.env.example apps/web/.env.local
npm run dev
```

Open the URL printed by the launcher. `SHERPAI_GATE_USER`, `SHERPAI_GATE_PASSWORD`, and `SHERPAI_GATE_SECRET` configure the development sign-in. Keep real values out of version control. Use `npm run dev -- --port 3001` to choose a port and `npm run dev --workspace=@sherpai/web` for the standalone web workspace. Companion-specific dependencies, database credentials, and model weights live in each tool’s setup instructions.

## Component ownership

| Path | Responsibility |
| --- | --- |
| `apps/web/src/app` | Next.js App Router pages, metadata, authorization entry points, API handlers, and workspace layout. |
| `apps/web/src/components/navigation` | MapLibre map, styles, controls, feature inspection, and Navigate playback. Start at `app.tsx`. |
| `apps/web/src/features/realworld` | World worker, terrain and mesh generation, driving dynamics, Three.js scene, traffic, and streaming. |
| `apps/web/public/gaming-simulation` | World Simulation runtime and assets, loaded inside its dedicated workspace. |
| `apps/web/src/lib/map` and `apps/web/map-data` | PostGIS and archive adapters, schema, and packaged Ann Arbor MBTiles. |
| `packages/` | Shared content, design tokens, map contracts, and UI code. |
| `products/` | Companion frontends and their own backends, data stores, and models. |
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
  └─ Analysis tools ──────────── Companion iframe ── Its service and data store
```

The workspace shell keeps visited tools mounted while you switch between them. The map and simulator use the workspace context for geographic view handoff. Each tool owns its data and persistence. The site gateway checks the signed `sherpai_gate` cookie on application requests. The login and signup paths are reachable before signing in. Unauthorized API requests return 401, while page requests redirect to sign-in. Settings reads the active session and uses a POST endpoint for sign-out. Registering an account depends on the configured account store.

Login and signup share an account layout, preserve the intended local destination, and expose inline validation and error feedback. The account POST handlers enforce same-origin requests and send 303 redirects with `Cache-Control: no-store`. Logout expires the session cookie at its scoped path. Work is the site directory for case studies.

`next.config.ts` owns response headers and content security policy. Workspace routes permit the map workers, data sources, and configured frame origins. Hosted companions also need to allow embedding by the host.

## Map and route APIs

| API | Request and response boundary |
| --- | --- |
| `GET /api/map/city` | Returns city inventory metadata and matching records. |
| `GET /api/map/city/tiles/{z}/{x}/{y}` | Serves vector tiles from PostGIS or the bundled archive. |
| `GET /api/map/route?from=lon,lat&to=lon,lat&mode=auto&vehicle=car` | Validates Ann Arbor coordinates, sends vehicle-specific costing to Valhalla, and returns indexed shapes, duration, and maneuvers. The truck profile includes mapped access, dimensions, and load limits. Invalid requests return 400. Upstream failures return 503. |
| `GET /api/realworld/world?center=lon,lat&radius=500` | Validates the scene window and returns inventory features with source metadata. Outside Ann Arbor it returns 404 and unavailable local inventory returns 503. |
| `GET /api/realworld/tiles/{source}/{z}/{x}/{y}` | Proxies supported terrain and imagery sources. |
| `GET /api/realworld/transit` | Returns reported U-M vehicle fixes when the transit adapter is configured. |

Explore Map uses MapLibre vector tiles and fill extrusions. The detailed city layer comes from the inventory. Search results and map features carry source information. In pitched 3D, buildings are opaque and ground-level parts that overlap their outer shells are filtered to reduce rendering artifacts. Optional elevation uses a raster terrain source.

## Driving and World Simulation

1. `simulator.tsx` owns route controls and submits a scene center and radius to `world.worker.ts`. The worker requests inventory, terrain and building evidence. In Ann Arbor the inventory endpoint prefers PostGIS and can fall back to the bundled archive. Broader scenes can use OpenFreeMap.
2. The worker builds terrain, pavement, buildings, colliders, and inspectable objects in a local east/up/south coordinate system. It transfers typed geometry buffers back to the browser. Driving Simulation omits yellow pavement centerlines and shows the selected route on the minimap.
3. `explorer.ts` advances the route at 60 Hz and interpolates the rendered pose. The default route runs from Munger Graduate Residences to Hadley Family Recreation & Well-Being Center. Window prefetching loads ahead of the vehicle, prioritizes nearby geometry uploads, and rebases the scene during handoff. Truck uses an articulated model and truck-specific playback bounds.
4. `ambient-traffic.ts` and `traffic-network.ts` simulate vehicles and pedestrians on mapped connections. The transit adapter feeds separately labeled observations. Three.js rendering profiles control drawing-buffer resolution and visual detail. Reality+ is the default. Performance uses the stored value `Low` and is also the recovery profile after graphics context loss.
5. Models such as Depth Anything 3 and Florence generate optional cached evidence offline. Terrain and mapped collision geometry govern routine driving. World Simulation runs from `public/gaming-simulation` with its own controls and geography.

When changing the route path, check start alignment, pavement contact, progress at multiple playback speeds, scene handoffs, and arrival. Use Data & performance for frame timing and data provenance.

Tripo Studio exports can be imported offline as optional visual assets. A versioned catalog, content-addressed GLBs and distance-based instancing keep generated assets out of routing and simulation state. See `docs/architecture/TRIPO_ASSETS.md` for the asset preparation and free-credit workflow.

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

The NDC map calls `/api/v1/emissions/map?gadm_id=USA&year=2024` on its own backend. Its response identifies geography and whether a national source sample was truncated. The UI should carry those caveats through to totals and show an error when a request fails. The NDC deployment builds from its product directory and uses `vercel.json` there.

## Data preparation and deployment

- `npm run dev:local` starts local PostgreSQL/PostGIS and seeds it from the Ann Arbor archive. Use `npm run db:status` and `npm run db:stop` to manage it. The database lives under the ignored `.local-db/` directory and `MAP_DATABASE_URL` selects the inventory connection.
- `data-pipeline/README.md` covers staging a data release and previewing the tiles. The archive, terrain packages, asset licenses, and source dates belong with the release evidence. Keep databases, private contacts, signing secrets, and model checkpoints out of git.
- The Vercel studio build packages the Ann Arbor archive for the relevant server routes and prerenders both Settings guides from the files in `docs/`. Review the required env variables from `apps/web/.env.example`. Keep browser-visible configuration in `NEXT_PUBLIC_*` and credentials in server variables.
- If PostGIS is absent, verify archive-backed search and scene loading. If a companion is hosted separately, verify its iframe, API calls, and failure state from the studio origin.

## Verification and maintenance

```sh
npm run lint
npm run typecheck
npm run build
npm run test:e2e
```

Playwright runs the production build in headless Chromium. Install the test browser with `npx playwright install chromium`. Use test gate credentials and an isolated SQLite account database in the local environment. Build with `NEXT_PUBLIC_ANALYSIS_TOOLS=1` for the companion directory checks. See `apps/web/tests` for map geometry, physics, routes, simulation graphics, and browser workflows. For a documentation change, start at Home, follow **Settings** to each guide, and test the contents links at desktop and phone widths.

Use `docs/CODEMAP.md` for code entry points, `docs/REALWORLD_SIMULATION.md` for simulation internals, and each `products/<tool>/README.md` for its setup and dependencies. Edit `docs/USER_GUIDE.md` and `docs/SYSTEM_DESIGN.md` to update the in-app guides.

# SherpAI developer guide

The Next.js host owns accounts, site content, Settings and the workspace switcher. Maps, property records, mapping services and three simulation experiences have different data and runtime requirements. Start with the [user guide](/settings/user-guide) for controls and the [workspace directory](/) to check which tools this installation offers.

## Local setup

Use Node.js 22.13 or newer and npm. From the repository root, install the workspace dependencies and prepare the Ann Arbor archive.

```sh
npm ci
cp -n apps/web/.env.example apps/web/.env.local
node apps/web/scripts/prepare-map.mjs
```

In `apps/web/.env.local`, set `SHERPAI_GATE_USER`, `SHERPAI_GATE_PASSWORD` and a separate random `SHERPAI_GATE_SECRET`. Choose a local username of 3–32 ASCII letters, digits or underscores and a unique password of 8–200 characters. Keep credentials out of Git. Leave `VALHALLA_URL` unset to use the default routing service. An empty URL is invalid.

| Development mode | Command from the root | What starts |
| --- | --- | --- |
| Website only | `npm run dev:site --workspace=@sherpai/web -- --hostname 127.0.0.1` | Next.js. Open the printed address and sign in with local credentials. |
| Integrated workspace | `npm run dev` | Loopback gateway, website, map preparation and local workers. Install the product dependencies in `products/README.md` first. |
| Website with local inventory | `npm run dev:local` | Local PostgreSQL/PostGIS and website. See `data-pipeline/README.md` for database prerequisites. |
| Game launcher only | `npm run dev -- --game-only --port 3267` | Dedicated loopback service on a prepared Mac. Use alongside website-only mode or independently. |

Choose one website mode. The integrated server already mounts the game launcher. For Data Ingestion Pipeline and MapDiff comparisons, configure Python, a JDK and PostGIS as described in `docs/DEPLOYMENT_GUIDE.md`. The model lab has bundled examples that work independently of these services.

## Component ownership

| Path | Responsibility |
| --- | --- |
| `apps/web/src/app` | Next.js App Router pages, metadata, authorization entry points, API handlers, and workspace layout. |
| `apps/web/src/components/account` and `apps/web/src/components/site` | Account forms, launch film, headers, project galleries and the footprint review preview. |
| `apps/web/src/proxy.ts` and `apps/web/src/lib` | Host and session checks, account adapters, workspace directory, guide rendering and service clients. |
| `apps/web/src/components/workspace` | Workspace switcher, persistent panes and geographic view handoff. Routes live under `apps/web/src/app/(workspace)`. |
| `apps/web/src/components/navigation` | MapLibre map, styles, controls, feature inspection, and travel time comparison. Start at `app.tsx` and `directions/panel.tsx`. |
| `apps/web/src/features/realworld` | World worker, terrain and mesh generation, driving dynamics, Three.js scene, traffic, and streaming. |
| `apps/web/public/gaming-simulation` | World Simulation browser runtime and assets, embedded in its own workspace. |
| `apps/web/src/app/gaming-simulation` and `products/simulation/gaming-simulation` | Mac launcher UI and tab player, local Godot project, asset preparation and benchmarks. |
| `apps/web/src/features/mapping` and `apps/web/src/lib/mapping-gateway.ts` | Mapping UI and same-origin, allowlisted session gateway for GeoData and MapDiff. |
| `apps/web/src/features/real-estate` and `apps/web/src/lib/real-estate` | Property browsing, public city GIS, optional local snapshots, licensed data imports, and enquiries. |
| `apps/web/src/lib/map` and `apps/web/map-data` | PostGIS and archive adapters, schema, and packaged Ann Arbor MBTiles. |
| `packages/` | Project content, design tokens, map types and Python mapping contracts. |
| `products/` | Analysis apps, mapping services and the local game, grouped by type: `vision/`, `climate/`, `mobility/`, `simulation/` and `mapping/`. Each product owns its runtime dependencies and can be started without the rest of the site. |
| `marketing/physical-world` and `apps/web/public/film` | Home film production files and published playback assets. |
| `data-pipeline/` | Inventory preparation, staging, local database commands, and offline model and terrain processing. |
| `scripts/` | Development gateway, companion launchers, and repository utilities. |

## Runtime and trust boundaries

```text
Browser
  ├─ Site and Settings ───────── Next.js App Router and repository guides
  ├─ Ask SherpAI ─────────────── /api/chat ── OpenAI Responses API
  ├─ Explore Map ─────────────── /api/map ── PostGIS or Ann Arbor archive
  │                                         Valhalla for route calculation
  ├─ Driving Simulation ──────── Web Worker ── /api/realworld, map assets
  │                              Main thread ── Physics, Three.js, HUD
  ├─ World Simulation ────────── Dedicated iframe and static runtime
  ├─ Gaming Simulation ───────── Local Mac launcher ── Godot and Metal
  ├─ Real Estate ──────────────── /api/real-estate ── City GIS or snapshot
  ├─ GeoData and MapDiff ──────── /api/geodata, /api/mapdiff ── private services
  └─ Analysis tools ──────────── Companion iframe ── its service and data store
```

Switching workspaces keeps visited map and companion panes mounted. Each tool owns its persistence. A saved map view lives in the open map. **Send map center** passes coordinates on request to a supported iframe using its resolved origin. The [footprint preview](/platform) uses fictional geometry in browser memory. Its CSV contains sample IDs and decisions.

## Accounts and sessions

- `src/proxy.ts` allows entry to account pages and handlers, the film assets and sign-in artwork. Protected page requests redirect to sign-in with a local return path. Unauthorized API requests and other protected writes return 401. Signed-in HTML uses `private, no-store`.
- `accounts.mjs` stores salted scrypt password hashes. The default local store is `.local-db/studio-accounts.sqlite`. Set `SHERPAI_ACCOUNTS_DB` to choose a private SQLite file.
- `SHERPAI_ACCOUNTS_DATABASE_URL` selects PostgreSQL and takes precedence over SQLite. Vercel requires this connection and a session secret. Provision the private `sherpai_auth` schema with a dedicated role as described in `docs/DEPLOYMENT_GUIDE.md`. The adapter initializes tables. Switching databases does not migrate users.
- `site-gate.mjs` issues a seven-day HTTP-only `sherpai_gate` cookie. The store holds a keyed fingerprint, account ID and expiry. Logout revokes that session and expires the cookie. Rotating the configured account password invalidates its sessions on initialization.
- Login, signup and logout check browser origin. Set `SHERPAI_PUBLIC_ORIGIN` to the exact hosted origin behind a proxy. Set `SHERPAI_SIGNUP_MODE=closed` to restrict access to existing accounts. Mapping operator names are reserved during public registration.

## Site content, film and help

- [Work](/work) uses project content from `packages/content`. Keep case study titles and limitations consistent with the published project list and the assistant's available destinations.
- `launch-film.tsx` requests `physical-world.mp4` on activation, with a WebP poster and English WebVTT captions. Keep all three files available before sign-in. Check playback from Home and sign-in, keyboard dismissal and release of the video source on close.
- [Settings](/settings) prerenders `docs/USER_GUIDE.md` and `docs/SYSTEM_DESIGN.md`. The registry in `apps/web/src/lib/site-guides.mjs` maps each route to its file and supplies the heading IDs. **Find a section or phrase** searches level-two headings and the rendered text of each section.
- Give each section a unique level-two heading. Use paragraphs, flat lists, simple tables, fenced code, bold text and inline code. Put file paths in backticks. Link to app paths or HTTPS URLs. Describe local-only tools without embedding inaccessible launcher links.
- The signed-in chat handler reads the user guide at request time. Keep the guide in `next.config.ts` file tracing for `/api/chat`. The handler sends guide text, available pages, project context, the current page label and recent messages to OpenAI using the server's `OPENAI_API_KEY`. With no key configured, chat returns 503. Account help before sign-in works independently.

## Map and route APIs

| API | Request and response boundary |
| --- | --- |
| `GET /api/map/city` | Returns the inventory catalog and provenance. Use `q` for a 2–80 character search or `bbox` for bounded road attributes. Check `truncated` when a window exceeds 8,500 features. |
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

The city archive cache reuses up to four serialized windows within a 20 MiB process budget. Keys include center, radius and source mode. Live PostGIS reads, detailed downloads and user overlays stay outside this cache.

Ann Arbor Offline uses separate 2 km and 5 km packs. The worker validates the scene while streaming it into geometry buffers. The renderer prepares those buffers before playback. For car routing, `offline-pack.tsx` requests a street manifest from the local server and verifies the byte count, SHA-256 and street count before using a cached or downloaded graph. Routes must fit inside the selected scene. Truck routing needs online access to Valhalla. See `docs/REALWORLD_SIMULATION.md` for local setup.

When changing routing, check start alignment, pavement contact, progress at multiple playback speeds, scene handoffs and arrival. Compare the same route and profile under **Data & performance**. Record median and p99 frame time, 1% low FPS, draw calls and triangle counts alongside the scene source.

Tripo Studio exports, Blender assets, and the bundled Higgsfield finishes are visual inputs. The checked-in manifests identify the assets. Runtime rendering uses the bundled materials and meshes with the existing route and collision data. See `docs/architecture/TRIPO_ASSETS.md` for asset preparation.

**Lead vehicle stop** scripts a braking event. **Road closure** tests detour handling where the scene can place an obstruction. The perception overlay uses simulated actors and mapped walls. See `docs/testbed/00-audit.md` for the original clock, export and data contracts.

## Gaming Simulation on a local Mac

The local launcher and the static assets for [World Simulation](/maps/gaming-simulation) share a URL prefix. Keep the exact Mac launcher page, previews and launcher APIs behind loopback checks. Signed-in World Simulation still needs its static iframe. The website build disables the local game on Vercel, with a nonlocal public origin or when `SHERPAI_DISABLE_GAME=1`.

- On the integrated server, the launcher checks the site session before dispatching local game requests. Standalone Next.js uses a same-origin bridge to the dedicated launcher on port 3267 by default. Keep the independent launcher on loopback. It runs without the website's account flow.
- **Launch Game** opens a native window. **Play here** embeds Free Roam in a canvas and sends controls back to the same local Godot runtime. The player reads length-prefixed JPEG frames and uses a session token. Compare canvas submissions with engine FPS separately. Godot advances Jolt physics at 60 Hz and interpolates the rendered pose.
- The default game data root is `~/Library/Application Support/SherpAI/Gaming Simulation`. Set `SHERPAI_GAME_DATA` to an absolute path to override it. Prepare geometry, materials, animation and audio before play. The runtime streams local chunks from disk.
- **Download Game** verifies the prepared local ZIP against its SHA-256 sidecar before serving it. Keep private packages, geographic datasets, generated worlds and model weights outside the site bundle and Git.
- See `products/simulation/gaming-simulation/README.md` for installation, `products/simulation/gaming-simulation/docs/free-roam.md` for offline checks and `products/simulation/gaming-simulation/docs/munger-benchmark.md` for measurements. Record the route, display, quality, renderer and frame-time distribution for each mode. A fixed physics tick cannot establish a rendering frame rate.

## Companion services

The integrated launcher mounts most companion UIs at `/local-tools/<id>/` and forwards backend requests over private Unix sockets. It checks the site session and strips the host cookie before forwarding. The workspace asks `/api/workspace/[tool]` for the iframe target and readiness. Local checks probe the mount or loopback service. Hosted targets open directly in the browser, so a ready result alone cannot establish remote health.

| Tool | Source | Standalone port | Inputs and services |
| --- | --- | --- | --- |
| CV Building Footprints | `products/vision/a2-footprints` | 8181 | Review API, PostGIS, imagery, SAM 3 and SAM 3.1. |
| CV Scan Satellite | `products/vision/cv-scan-satellite` | 8182 | Entrance detection API, Street View imagery, SAM 3 and SAM 3.1. |
| Geo-Video | `products/vision/geo-video` | 8186 | Local recordings, optional GPS and motion logs, model files and temporary exports. SAM 3.1 tracks objects through the clip. |
| ThermalPredict AI | `products/climate/thermalpredict-ai` | 8183 | Inference API and model checkpoint. |
| Traffic GeoAI | `products/mobility/traffic-geoai` | 8184 | Traffic and contacts APIs with optional local MongoDB. |
| 3D Emission Map | `products/climate/ndc-data-explorer` | 8086 | Climate TRACE emissions API. Hosted separately on Vercel. |
| Autonomy Roadmate | `products/mobility/autonomy-roadmate` | 8185 | Route comparison frontend and its roadway service configuration. |

The registry in `apps/web/src/lib/companion-apps.ts` enables every Analysis tool in local development. The Vercel site lists only ThermalPredict AI, Traffic GeoAI, 3D Emission Map and Autonomy Roadmate, and only when each one has an HTTPS address. CV Building Footprints, CV Scan Satellite and Geo-Video stay on the local installation because they use SAM. Other non-Vercel builds can enable the full list with `SHERPAI_ENABLE_ANALYSIS=1` or `NEXT_PUBLIC_ANALYSIS_TOOLS=1`. Set hosted URLs before building so `next.config.ts` can include their origins in the frame policy. Hosted targets require HTTPS, a non-loopback address and a service that permits embedding. The emissions explorer has a published fallback. A visible menu entry can still show **Workspace unavailable**.

Geo-Video stays on its own loopback origin. It has no hosted target or shared gateway mount. The integrated launcher prepares its Python environment and verifies its weights before starting it. The first run needs uv and a connection to fetch dependencies. The workspace checks the local capabilities endpoint before opening the player. To run it separately, follow `products/vision/geo-video/README.md` and use `npm run dev:geo-video`. Keep upload handles private and remove test recordings after export. A separately started player survives shutdown of the integrated server.

CV Building Footprints and CV Scan Satellite share one SAM 3 worker in integrated mode. Set `SAM3_MODEL_DIR` to an installed snapshot. Check the worker logs or the nested `sam3` object at `/local-tools/cv-scan-satellite/api/health` for readiness and device.

SAM 3.1 is the separate `facebook/sam3.1` multiplex checkpoint. The same `HF_TOKEN` accepted for `facebook/sam3` is enough. Geo-Video uses it as a video tracker and draws a silhouette per object. CV Scan Satellite and CV Building Footprints run it on one still image: entrances in Facade Mapper, building outlines in a footprint scan. Facade Mapper no longer offers a Buildings target. When a tool is opened inside the SherpAI workspace, it hides its own copy of the feature name so the workspace header is the only title.

The NDC map calls `/api/v1/emissions/map?gadm_id=USA&year=2024` on its own backend. U.S. states request mapped sources using the state ID and request the statewide inventory separately. These totals represent different coverage. Keep both labels accurate when editing the component. The NDC deployment builds from its product directory and uses `vercel.json` there.

## Mapping and property services

Data Ingestion Pipeline uses the GeoData service. GeoData runs geometry normalization and validation in PySpark and stores inventories, provenance, quality results, and versioned snapshots in PostGIS. MapDiff scores registered vector observations against a specific snapshot with a locally installed PyTorch checkpoint. The review API owns approval and publication. The frontend gateway uses `SHERPAI_GEODATA_URL`, `SHERPAI_MAPDIFF_URL`, and a shared `SHERPAI_MAPPING_TOKEN` on the server. Signed-in users may read. The configured gate user and users listed in `SHERPAI_MAPPING_OPERATORS` can validate, ingest, request predictions, publish and roll back. Validation can persist a file and shared report before publication. Use synthetic inputs for tests.

Real Estate uses public city GIS or a configured local inventory snapshot for address, building, and parcel records. Optional licensed feeds supply listings and history. Keep listing agreements, household records and credentials outside the repository.

Property enquiries require `SHERPAI_GATE_SECRET` and an absolute `SHERPAI_REAL_ESTATE_ENQUIRIES_DB` path to a private SQLite file. The handler requires `consent: true`, verifies the property and limits each account to five saved enquiries per hour. A 201 response confirms storage of the contact details and message and returns a reference ID. Follow-up happens outside SherpAI. Test with synthetic records and a disposable store.

## Data preparation and deployment

- `npm run dev:local` starts local PostgreSQL/PostGIS and seeds it from the Ann Arbor archive. Use `npm run db:status` and `npm run db:stop` to manage it. The database lives under the ignored `.local-db/` directory and `MAP_DATABASE_URL` selects the inventory connection.
- `data-pipeline/README.md` covers staging a data release and previewing the tiles. The archive, terrain packages, asset licenses, and source dates belong with the release evidence. Keep databases, private contacts, signing secrets, and model checkpoints out of git.
- The Vercel website build packages the Ann Arbor archive for the relevant server routes and prerenders both Settings guides from `docs/`. Review `apps/web/.env.example`. Only browser-visible configuration belongs in `NEXT_PUBLIC_*`. Keep credentials in server variables.
- If PostGIS is absent, verify archive-backed search and scene loading. For a hosted companion, check its iframe, API calls and failure state from the website origin.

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

Playwright runs the production build in headless Chromium. Install the test browser with `npx playwright install chromium`. Use test gate credentials and an isolated SQLite account database in the local environment. Keep `SHERPAI_ENABLE_ANALYSIS=1` set for companion directory checks. See `apps/web/tests` for map geometry, physics, routes, simulation graphics, and browser workflows. For a documentation change, follow **Settings** to both guides at desktop and phone widths. Search for a heading, a phrase in a table and a command in a code block. Check fragment navigation, keyboard scrolling, empty search results and links. Confirm that the chat handler can still load the user guide in the built application.

Exercise Mapping with a disposable PostGIS database, the live PySpark service and a compatible local MapDiff checkpoint. The browser workflow reads the fixture directories in `SHERPAI_MAPPING_E2E_ADDED` and `SHERPAI_MAPPING_E2E_REMOVED`. Real Estate browser tests use synthetic property records and keep enquiries local. Run companion test suites in their product directories and exercise the integrated routes from the same origin before releasing. Record the difference between local model inference, a fixture-backed test, and a check against a hosted provider.

Use `docs/CODEMAP.md` for code entry points, `docs/REALWORLD_SIMULATION.md` for simulation internals, and each `products/<tool>/README.md` for its setup and dependencies. Edit `docs/USER_GUIDE.md` and `docs/SYSTEM_DESIGN.md` to update the in-app guides.

# SherpAI system design

This is the developer description of the system as it runs today. The product explanation for everyone else is `docs/USER_GUIDE.md`. Where an older note disagrees with the code, the code wins.

## Role of each tree

| Path | Owns |
| --- | --- |
| `apps/web` | Next.js studio: marketing pages, `/map`, `/maps/realworld-simulation`, `/maps/gaming-simulation`, Settings, and `/tools/<id>` iframe shells |
| `products/*` | Six companion apps. Their UI is not compiled into the Next.js bundle |
| `data-pipeline/` | Offline PostGIS, inventory staging, and Python jobs. Never imported by the browser or the animation loop |
| `packages/` | Shared tokens, content registry, and small contracts |
| `scripts/dev-server.mjs` | One local HTTP server that starts Next.js and the companions |

`apps/app` is a placeholder. There is no Cesium, Babylon, or second simulation route. RealWorld stays Three.js WebGL2. Map roads, footprints, and the terrain grid are the geometry used for driving and collision.

## Runtime

`npm run dev` from the repository root sets `SHERPAI_DEV_ORIGIN` and serves the site plus companions. Companion UIs are mounted at `/local-tools/<id>/`. Their APIs are proxied over private Unix sockets. The workspace shell (`apps/web/src/components/workspace/shell.tsx`) keeps visited tools mounted and asks `/api/workspace/[tool]` whether a companion is ready.

Production hosts the studio on Vercel. Companion embeds use `apps/web/src/lib/companion-apps.ts`. The emissions map’s public URL is `https://ndc-data-explorer.vercel.app/emissions-map`. The other analysis apps do not have a public embed URL in this repo; they appear when local dev is running (`NODE_ENV=development` and not `VERCEL=1`, or `NEXT_PUBLIC_ANALYSIS_TOOLS=1`).

```mermaid
flowchart LR
  subgraph browser [Browser]
    Site[Studio pages]
    Map[Explore Map]
    Sim[RealWorld Three.js]
    Frames[Companion iframes]
  end
  subgraph next [apps/web]
    Routes[App Router]
    MapAPI["/api/map"]
    WorldAPI["/api/realworld"]
  end
  subgraph data [Local data]
    MBTiles[Ann Arbor MBTiles]
    PostGIS[Laptop PostGIS]
    Public[public/realworld assets]
  end
  subgraph products [products]
    Tools[A2 CV Thermal Traffic NDC Roadmate]
  end
  Site --> Routes
  Map --> MapAPI
  Sim --> WorldAPI
  MapAPI --> PostGIS
  MapAPI --> MBTiles
  WorldAPI --> Public
  Frames --> Tools
```

## Explore Map

MapLibre draws `/map`. Base roads and buildings come from the city vector tiles. The Ann Arbor inventory is a separate vector source (`ann-arbor-objects`) served from PostGIS (`city_objects_mvt`) or the MBTiles fallback.

3D buildings are `fill-extrusion` on `city-buildings`. Rules that keep that view solid:

- Extrusion opacity is 1 in pitched 3D and while driving. The opacity slider applies to the flat map.
- Explore 3D shows the local inventory only. The global OSM extrusion layer is for driving outside that inventory.
- Ground-level OSM `building:part` polygons are omitted from the MVT function and from the client filter so they do not z-fight with the outer shell. Parts with `base_m > 0` stay.
- In Explore 3D, flat fills `city-land`, `city-wood`, and `city-parking` are hidden so translucent ground does not paint through facades.
- `fill-extrusion-vertical-gradient` stays off.

`outline_only` shells are excluded from extrusion. Overlapping parts are resolved in `apps/web/scripts/ingest-city.py` (`resolve_buildings`) before they are stored.

Optional terrain is a Terrarium raster DEM, Explore mode only. It is off by default because it changes how extrusions meet the ground.

## RealWorld Simulation

`apps/web/src/features/realworld/` owns the drive loop. The local frame is east / up / south in `geo.ts`. Roads and vehicles share `surfaceAt`. Car is the label for mode Drive. Truck uses the existing truck GLB.

The live loop does not call SAM, DA3, Florence, or TripoSR. Those jobs write files. Diagnostic images stay in the Layers menu. Collision stays on mapped surfaces and the authored vehicle meshes. Generated detail is illustrative.

## Companion tools

| Tool | Folder | What it is responsible for |
| --- | --- | --- |
| A2 Building Footprints | `products/a2-footprints` | SAM 3 scan of a square on imagery, including squares outside the city polygon. Review stays in that app |
| CV Scan Satellite | `products/cv-scan-satellite` | Detections plus a screenshot dock for facade alignment |
| ThermalPredict AI | `products/thermalpredict-ai` | RGB-to-thermal demo. Outputs are model estimates |
| Traffic GeoAI | `products/traffic-geoai` | Traffic UI and optional MongoDB contacts |
| NDC emissions map | `products/ndc-data-explorer` | Climate TRACE map and the rest of the NDC API |
| Autonomy Roadmate | `products/autonomy-roadmate` | Route comparison against roadway data |

Each product keeps its own README for ports, env, and model checkpoints. The studio only embeds them.

### Emissions map contract

The map UI calls `GET /api/v1/emissions/map?gadm_id=&year=`. `resolveGeography` in `products/ndc-data-explorer/backend/routes/emissions.js` must accept `USA`, `CAN`, `MEX`, `UGA`, and `NPL` before Uganda district lookup. Unknown district names stay 404.

National maps sample Climate TRACE sources per sector (`getEmissionSourcesForMap`) so a country the size of the United States can return. The response includes `truncated` when a sector hit the sample cap. The UI must show an error state on failure and must not invent totals.

The NDC Vercel project builds from `products/ndc-data-explorer` only. `npm run build` vendors `packages/tokens` into `frontend/src/vendor/tokens` when the monorepo is present. `vercel.json` sets `outputDirectory` to `public` after `scripts/prepare-vercel-public.mjs`.

## Accounts

Local accounts use a signed httpOnly cookie (`sherpai_gate`). Mutating `/api` routes and the workspace tools require that session. Registration is `/signup` when it is enabled. Settings reads the cookie with `parseGateSession` and does not expose the signing secret.

## Data and models

OSM, the city archive, 3DEP or Terrarium, and tagged heights are the map. Offline Python writes caches. A later job may attach provenance and a validation status; until a reviewer accepts a product, it stays out of the road mesh. There is no second database for model output and no shared model orchestrator.

| Component | State |
| --- | --- |
| Explore Map, route proxy, RealWorld drive | Implemented |
| PostGIS inventory and MBTiles fallback | Implemented. Local DB is optional |
| SAM 3 in A2 | Implemented for the scan workflow |
| DA3 and Florence notes | Offline or cached files. Not in the frame loop |
| TripoSR | Local script, not an asset library |
| DINOv3 Satellite, Cesium, TRELLIS, VGGT | Not in the repo. Do not add them without a new decision |
| Citywide photographic reconstruction | Blocked. No overlapping licensed street sequence is in the repo |

## Run and check

From the repository root, with Node.js 22 or newer:

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm run build
```

Map database on this laptop: `npm run dev:local`, then `/map`. Status and stop: `npm run db:status`, `npm run db:stop`. Files stay in `.local-db/`. After changing `apps/web/map-data/schema.sql`, apply it to that database so tile SQL matches the client.

NDC tests, from `products/ndc-data-explorer`:

```sh
npm test -- --run backend/routes/emissionsMapGeography.test.js
```

Public emissions check: `GET https://ndc-data-explorer.vercel.app/api/v1/emissions/map?gadm_id=USA&year=2024` returns 200 and `geography: national`.

## Change rules

- Prefer a small edit in the module that already owns the behavior.
- Do not import `data-pipeline` Python into client code or the animation loop.
- Do not add a second globe engine or a second simulation route.
- Companion features stay in `products/` and load as iframes.
- Do not present model output as a measurement. Name the source and the gap.
- Secrets, checkpoints, and household contact rows stay out of git.

Older working notes remain under `docs/` (map write-ups, reality-plus reports, plans). They are not a second system design. Update this file when the structure above changes.

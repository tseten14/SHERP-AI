# Products and services

[GeoData](geodata-engine/README.md) and [MapDiff](mapdiff-ai/README.md) run as private Python services for the native Mapping pages. Follow [Mapping setup](../docs/DEPLOYMENT_GUIDE.md) for the combined environment, database and permissions.

## Companion apps

The [companion registry](../apps/web/src/lib/companion-apps.ts) lists seven Analysis tools at `/tools/<id>`. Use the product folder name as the ID. The [shared development server](../scripts/dev-server.mjs) mounts six tools under `/local-tools/<id>/` and forwards their API requests. [Target selection](../apps/web/src/lib/companion-mount.mjs) prevents a hosted page from falling back to a service on the visitor’s computer. A menu entry alone does not mean a service is ready.

[Geo-Video](geo-video/README.md) processes private recordings at [127.0.0.1:8186](http://127.0.0.1:8186/). `npm run dev` prepares its Python environment and verified weights on first launch and starts the player. The initial setup needs uv and an internet connection. Open **Analysis → Geo-Video**. For website-only development, run `npm run dev:geo-video` in a second terminal. A separately started player continues running when the main server exits.

## Choose a launcher

Install the dependencies and any required model files described in the product guide first. Run these commands from the repository root.

- **Integrated workspace** — `npm run dev` starts the shared stack. Open a tool through the SherpAI site on port 3000. Use this mode for workspace handoffs and Traffic’s Ann Arbor data.
- **Standalone companion** — `npm run dev:companions -- traffic` starts only Traffic. Substitute one or more keys from the table. Without keys the [launcher](../scripts/dev-companions.mjs) starts all six. Open the listed address directly. These ports differ from some products’ own development defaults.

| Product guide | Key | Standalone entry on 127.0.0.1 | Backend |
| --- | --- | --- | --- |
| [a2-footprints](a2-footprints/README.md) | `a2` | [8181](http://127.0.0.1:8181/) | Review 8111, SAM 3 worker 8112, PostGIS |
| [cv-scan-satellite](cv-scan-satellite/README.md) | `satellite` | [8182](http://127.0.0.1:8182/) | FastAPI 8100 |
| [thermalpredict-ai](thermalpredict-ai/README.md) | `thermal` | [8183/demo](http://127.0.0.1:8183/demo) | FastAPI 8101 |
| [traffic-geoai](traffic-geoai/README.md) | `traffic` | [8184/traffic/](http://127.0.0.1:8184/traffic/) | Express serves both built apps and the API on 8184 |
| [ndc-data-explorer](ndc-data-explorer/README.md) | `ndc` | [8086/emissions-map](http://127.0.0.1:8086/emissions-map) | Express 8789 |
| [autonomy-roadmate](autonomy-roadmate/README.md) | `roadmate` | [8185](http://127.0.0.1:8185/) | TanStack Start server functions on 8185 |

## Where to edit

| Feature | UI | Logic and data |
| --- | --- | --- |
| Scan and review footprints | [Area routing](a2-footprints/frontend/src/AreaApp.tsx), [map](a2-footprints/frontend/src/App.tsx) | [Review API and model worker](a2-footprints/backend/README.md) |
| Image detections and transit entrances | [CV Scan routes](cv-scan-satellite/frontend/src/App.tsx) | [Detection and entrance API](cv-scan-satellite/backend/main.py) |
| Road recordings and exports | [Geo-Video player](geo-video/ui/) | [Local API](geo-video/api.py), [workbench](geo-video/WORKBENCH.md) and [model release](geo-video/ROAD_MODEL.md) |
| RGB to thermal prediction | [Demo](thermalpredict-ai/frontend/src/pages/Demo.tsx) | [Inference](thermalpredict-ai/backend/inference.py) |
| Street inventory and route comparison | [Inspector and map](traffic-geoai/frontend/traffic/src/pages/Index.tsx) | [Local city data](traffic-geoai/frontend/traffic/src/lib/api/city.ts), [public network](traffic-geoai/backend/routes/traffic-api.js) |
| Emissions atlas | [Explorer](ndc-data-explorer/frontend/src/pages/MapExplorer.tsx) | [Source rendering](ndc-data-explorer/frontend/src/components/map/beacons.ts), [API](ndc-data-explorer/backend/server.js) |
| Roadmate experiments | [Routes](autonomy-roadmate/src/routes/) | [Scoring](autonomy-roadmate/src/lib/av.ts), [trial statistics](autonomy-roadmate/src/lib/experimentation-statistics.ts) |

[GeoData Engine](../docs/GEODATA_ENGINE.md) and [MapDiff AI](../docs/MAPDIFF_AI.md) also live here. Their workspaces render directly in SherpAI. See the [Mapping deployment guide](../docs/DEPLOYMENT_GUIDE.md) for their shared gateway.

## Local Mac game

[Gaming Simulation](gaming-simulation/README.md) has a [dedicated site launcher](../apps/web/src/app/gaming-simulation/) at `/gaming-simulation` under Geography. Free Roam uses the installed native game whether you choose **Play here** or **Launch Game**. The separate [World Simulation browser runtime](../apps/web/public/gaming-simulation/) uses its own data and controls.

Keep credentials, local databases, model checkpoints, private recordings and licensed datasets out of Git.

# Products

Feature code lives here, grouped by type. The SherpAI website in `apps/web` is the shell and shows each feature name once. A tool opened inside that workspace hides its own copy of the name. Each folder under a type is one product: its own UI, service, dependencies and README. An outside developer can work in that folder without changing the other products.

Workspace URLs stay `/tools/<folder-name>`. The folder moved; the id did not.

| Type | What belongs here | Products |
| --- | --- | --- |
| [vision](vision/README.md) | Imagery, footprints and dashcam review | CV Building Footprints, CV Scan Satellite, Geo-Video |
| [climate](climate/README.md) | Heat and emissions | ThermalPredict AI, 3D Emission Map |
| [mobility](mobility/README.md) | Roads, traffic and route choice | Traffic GeoAI, Autonomy Roadmate |
| [simulation](simulation/README.md) | Native driving on a Mac | Gaming Simulation |
| [mapping](mapping/README.md) | Private map data services | GeoData, MapDiff |

Shared design tokens and the map handoff live in `packages/`. Do not copy those into a product. Credentials, local databases, model checkpoints, private recordings and licensed datasets stay out of Git.

## Run one product

From the repository root, after `npm ci`:

| Product | Command | Open |
| --- | --- | --- |
| [CV Building Footprints](vision/a2-footprints/README.md) | `npm run dev:companions -- a2` | http://127.0.0.1:8181/ |
| [CV Scan Satellite](vision/cv-scan-satellite/README.md) | `npm run dev:companions -- satellite` | http://127.0.0.1:8182/ |
| [Geo-Video](vision/geo-video/README.md) | `npm run dev:geo-video` | http://127.0.0.1:8186/ |
| [ThermalPredict AI](climate/thermalpredict-ai/README.md) | `npm run dev:companions -- thermal` | http://127.0.0.1:8183/demo |
| [3D Emission Map](climate/ndc-data-explorer/README.md) | `npm run dev:ndc` | http://127.0.0.1:8086/emissions-map |
| [Traffic GeoAI](mobility/traffic-geoai/README.md) | `npm run dev:companions -- traffic` | http://127.0.0.1:8184/traffic/ |
| [Autonomy Roadmate](mobility/autonomy-roadmate/README.md) | `npm run dev:companions -- roadmate` | http://127.0.0.1:8185/ |
| [Gaming Simulation](simulation/gaming-simulation/README.md) | see that README | Mac launcher |
| [GeoData](mapping/geodata-engine/README.md) | with the website mapping stack | `/tools/geodata-engine` |
| [MapDiff](mapping/mapdiff-ai/README.md) | with the website mapping stack | `/tools/mapdiff-ai` |

`npm run dev` starts the website and these tools together. Install the dependencies named in the product README before the first launch. Geo-Video’s first run needs [uv](https://docs.astral.sh/uv/) and a network connection for its Python environment.

The NDC app is also deployed from `products/climate/ndc-data-explorer`. If a host was set to `products/ndc-data-explorer`, point it at the new directory.

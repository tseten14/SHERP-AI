# Companion products

Six first-party companion applications in `products/`. Each has its own frontend build, backends, and (often) a local database. The SherpAI site **does not bundle** their UI into Next.js; instead, `/tools/<id>` pages embed them in iframes. You do not need any other repository to work on or run them.

**Shell integration:** `apps/web/src/lib/companion-apps.ts`  
**Dev orchestration:** `scripts/dev-server.mjs` (root `npm run dev`, one HTTP port).

## Index

| ID | Folder | One-line purpose | Deep docs |
| --- | --- | --- | --- |
| `a2-footprints` | [a2-footprints](./a2-footprints/) | SAM 3 building scan and footprint review (Ann Arbor) | [a2-footprints/README.md](./a2-footprints/README.md), [a2-footprints/docs/](./a2-footprints/docs/) |
| `cv-scan-satellite` | [cv-scan-satellite](./cv-scan-satellite/) | Satellite/street CV, venue finder | [cv-scan-satellite/README.md](./cv-scan-satellite/README.md) |
| `thermalpredict-ai` | [thermalpredict-ai](./thermalpredict-ai/) | RGB → thermal inference demo | [thermalpredict-ai/README.md](./thermalpredict-ai/README.md) |
| `traffic-geoai` | [traffic-geoai](./traffic-geoai/) | Traffic analysis + geocoded contacts DB | [traffic-geoai/README.md](./traffic-geoai/README.md) |
| `ndc-data-explorer` | [ndc-data-explorer](./ndc-data-explorer/) | Uganda NDC emissions / policy explorer | [ndc-data-explorer/README.md](./ndc-data-explorer/README.md) |
| `autonomy-roadmate` | [autonomy-roadmate](./autonomy-roadmate/) | Route comparison and roadway data quality | [autonomy-roadmate/README.md](./autonomy-roadmate/README.md) |

The [GeoData Engine](../docs/GEODATA_ENGINE.md) and [MapDiff AI](../docs/MAPDIFF_AI.md) Python services also live here. SherpAI renders their workspaces directly, and the [Mapping deployment guide](../docs/DEPLOYMENT_GUIDE.md) covers their shared gateway and local runtime.

## Typical layout inside a product

Most companions follow a similar shape (names vary):

```
products/<name>/
├── frontend/     # Vite + React UI
├── backend/      # FastAPI, Node, or mixed
├── scripts/      # Dev entrypoints (optional)
└── README.md     # Setup, ports, env vars — read this first
```

## Standalone ports

| Product | UI | APIs / notes |
| --- | --- | --- |
| A2 | `127.0.0.1:8181` | Review `8111`, SAM3 `8112`, private PostGIS |
| CV Scan | `127.0.0.1:8182` | FastAPI `8100` |
| ThermalPredict | `127.0.0.1:8183` | FastAPI `8101` |
| Traffic | `127.0.0.1:8184` | Combined traffic + contacts; MongoDB |
| NDC | `127.0.0.1:8086` | API `8789` |
| Autonomy Roadmate | `127.0.0.1:8185` | Route assessment, profiles and scenario comparison |

Run one tool without the full stack:

```sh
npm run dev:companions -- a2
npm run dev:ndc    # NDC only (equivalent launcher)
```

## Working on a single product

1. Read that product’s **README** (setup, `.env`, model weights).
2. Install dependencies in the paths it documents (`frontend/`, `backend/`, etc.).
3. Use `dev:companions` or the product’s own `npm run dev` while `@sherpai/web` runs separately.
4. Open `http://localhost:3000/tools/<id>` to verify the iframe and CSP headers in `apps/web/next.config.ts`.

Do not commit `.env` files, checkpoints, database dumps, or licensed third-party datasets.

# SHERP-AI

SHERP-AI is a founder-led geospatial and energy-data studio. This repository is the home for the public website and the shared foundation for bringing the founder’s mapping, routing, energy, thermal-imagery, and policy-data projects into one platform.

The public site presents project methods and sources, a synthetic footprint review workflow, and a server-side pilot inquiry form. The authenticated product is a separate milestone.

## Documentation

- [Customer overview](docs/CUSTOMER_OVERVIEW.md) explains what SHERP-AI does, what customers can explore today, and how a pilot could work.
- [Developer guide](docs/DEVELOPER_GUIDE.md) covers local setup, the codebase, system diagrams, development workflows, and the planned product architecture.

## Start the website

Requirements: Node.js 22 or newer and npm. This checkout uses npm workspaces for its verified build; the repository also retains the requested pnpm workspace and Turborepo configuration, but a `pnpm-lock.yaml` could not be generated because package-registry access was unavailable during setup.

```sh
npm ci
npm run dev
```

Run these commands from the repository root. Run `npm ci` after a fresh checkout or when dependencies change. For everyday use, run `npm run dev` and open the **Local** URL printed by Next.js. It normally uses `http://localhost:3000` and picks another available port if 3000 is busy. The site can start without environment variables. Build with `npm run build`.

## Run the map database on this laptop

Run `npm run dev:local` from the repository root and open `/map`. It starts the dedicated PostgreSQL instance and the web app. The first run imports the bundled Ann Arbor archive, including its search and road data. The verified setup uses Node 26, PostgreSQL 17 with PostGIS, and GDAL. Use `npm run db:status` to check it and `npm run db:stop` to stop it. Database files persist in the ignored `.local-db/` directory. [Local database commands and migration guide](data-pipeline/README.md)

## RealWorld Simulation

Open `/maps/realworld-simulation` for the separate 3D world, with Overview, Drone, Walk, Drive and Navigate modes. [Run instructions, architecture and verification](docs/REALWORLD_SIMULATION.md)

## Companion tools

**A2 Building Footprints** sits immediately after RealWorld Simulation in the map toolbar. It opens the existing editor from `CV_BuildingFootprints_A2` in a new browser tab. Run that project's `npm run dev` to serve it at `http://127.0.0.1:5181`. Set `NEXT_PUBLIC_CV_A2_URL` in the SherpAI web environment to use another editor address.

**CV Scan Satellite** sits immediately after A2 Building Footprints and opens the separate `CV-Scan-Satellite` app in a new browser tab. From that project, run `npm --prefix frontend run dev -- --host 127.0.0.1 --port 8082 --strictPort` and start its FastAPI backend on port 8000 using its setup guide. Set `NEXT_PUBLIC_CV_SCAN_SATELLITE_URL` in the SherpAI web environment to use another address.

**ThermalPredict AI** sits immediately after CV Scan Satellite and opens the `thermalpredict-AI` demo in a new browser tab. Set up that project using its README, then start its backend on port 8001 and its frontend on port 8083 so both companion apps can run together. From the ThermalPredict project root, run these in separate terminals:

```sh
(cd backend && ../.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8001)
VITE_API_URL=http://127.0.0.1:8001 npm --prefix frontend run dev -- --host 127.0.0.1 --port 8083 --strictPort
```

Set `NEXT_PUBLIC_THERMALPREDICT_URL` in the SherpAI web environment to link to another ThermalPredict demo address.

**Traffic GeoAI** sits immediately after ThermalPredict AI and opens the `Traffic-GeoAI` app in a new browser tab. After installing that project's dependencies and starting its local MongoDB, run these commands from the Traffic GeoAI project root. The project serves its built Traffic UI and API together on port 8084.

```sh
npm --prefix frontend/traffic run build
PORT=8084 npm start
```

Set `NEXT_PUBLIC_TRAFFIC_GEOAI_URL` in the SherpAI web environment to link to another Traffic GeoAI address.

**NDC Data Explorer** sits next to MAP in the main site navigation. The full tracked source snapshot from NDC commit `ef2c96a` lives in `products/ndc-data-explorer` with its own dependency lock, frontend, API, tests, documentation and bundled data. The copy excludes local credentials, Git metadata, dependencies and runtime output. The original checkout remains separate.

```sh
npm ci --prefix products/ndc-data-explorer
npm run dev:ndc
```

The copy serves its UI at `http://127.0.0.1:8086` and proxies the API to loopback port 8789. The included launcher uses those dedicated ports so it can run alongside the original explorer. Set `NEXT_PUBLIC_NDC_EXPLORER_URL` to link to a separately hosted instance. [NDC source guide](products/ndc-data-explorer/README.md)

## Repository map

- `apps/web` — public website (Next.js App Router).
- `apps/app` — future authenticated product shell and integration plan.
- `packages/ui` — shared accessible components.
- `packages/tokens` — cross-platform design tokens.
- `packages/map` — map layer and interaction contracts.
- `packages/content` — typed project, capability, and audience content.
- `docs` — decisions, assumptions, proof matrix, and project/market plans.
- `research` — public-source captures and evidence notes; no private buyer data.

## Project references

The existing repositories under the parent `Projects` directory are source references, not runtime dependencies. See [the integration map](docs/PLAN.md) before copying a module. Never copy `.env` files, household/contact records, database snapshots, model checkpoints, or third-party data without a separate license and privacy review.

## Status

See the [public evidence register](docs/WEBSITE_EVIDENCE.md) and [launch dependencies](docs/CONTENT_TODO.md) for source and delivery configuration.

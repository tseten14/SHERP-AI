# SherpAI

SherpAI is a founder-led geospatial and energy-data studio. This repository is the home for the public website and the shared foundation for bringing the founder’s mapping, routing, energy, thermal-imagery, and policy-data projects into one platform.

The public site presents project methods and sources and a synthetic footprint review workflow. The authenticated product is a separate milestone.

## Documentation

**Contributors:** start with the [code map](docs/CODEMAP.md), then the [developer guide](docs/DEVELOPER_GUIDE.md). Folder entry points: [apps/](apps/README.md), [apps/web](apps/web/README.md), [packages/](packages/README.md), [products/](products/README.md), [docs index](docs/README.md).

- [Customer overview](docs/CUSTOMER_OVERVIEW.md) explains what SherpAI does, what customers can explore today, and how a pilot could work.
- [Developer guide](docs/DEVELOPER_GUIDE.md) covers local setup, verification, inquiries, and publication.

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

The companion apps live under `products/`. Their links open at `/tools/<project>` in the SherpAI workspace. Use the workspace toolbar to switch projects or return to Map and RealWorld Simulation. Each workspace embeds its companion's interface. The local apps use dedicated loopback ports and can run alongside the original checkouts.

| App                    | Source directory                                | Local URL                        | Launcher name |
| ---------------------- | ----------------------------------------------- | -------------------------------- | ------------- |
| A2 Building Footprints | [a2-footprints](products/a2-footprints)         | `http://127.0.0.1:8181`          | `a2`          |
| CV Scan Satellite      | [cv-scan-satellite](products/cv-scan-satellite) | `http://127.0.0.1:8182`          | `satellite`   |
| ThermalPredict AI      | [thermalpredict-ai](products/thermalpredict-ai) | `http://127.0.0.1:8183/demo`     | `thermal`     |
| Traffic GeoAI          | [traffic-geoai](products/traffic-geoai)         | `http://127.0.0.1:8184/traffic/` | `traffic`     |
| NDC                    | [ndc-data-explorer](products/ndc-data-explorer) | `http://127.0.0.1:8086/emissions-map` | `ndc`    |

After completing the companion setup guides, run `npm run dev` from the repository root to start the main site and all five tools together. Use `npm run dev:local` to also start the map's PostGIS database. To run only the main site, use `npm run dev --workspace=@sherpai/web`. Use the companion launcher to run individual tools without starting another copy of the main site.

```sh
npm run dev:companions -- a2 satellite thermal traffic
# Equivalent standalone command for the NDC copy
npm run dev:ndc
```

The launcher reserves API ports 8111 and 8112 for A2, 8100 for CV Scan, 8101 for ThermalPredict, and 8789 for NDC. Traffic builds and serves both Traffic Insights and Geocoded Database with its API on port 8184. Install dependencies in both Traffic frontend packages and run local MongoDB before launching. A2 uses its own private PostGIS socket. If you have an A2 database to carry over, back up the original and restore it into the copy before opening the editor.

Additional model checkpoints, datasets outside the source trees, local database files, and credentials are runtime inputs. For CV Scan Street View, supply `GOOGLE_STREET_VIEW_API_KEY` in the launch environment. For A2 SAM 3 and ThermalPredict, configure model checkpoints as described in the respective setup guides. A workspace shows the launcher command when its local service is offline. Hosted overrides must permit embedding by the SherpAI origin for the workspace view. See [the web environment example](apps/web/.env.example) for those URLs and [the local verification notes](docs/PROGRESS.md) for coverage.

## Repository map

| Path | Role | Read more |
| --- | --- | --- |
| `apps/web` | Public website and map (Next.js) | [apps/web/README.md](apps/web/README.md) |
| `apps/app` | Future authenticated product | [apps/app/README.md](apps/app/README.md) |
| `packages/*` | Shared content, tokens, map contracts | [packages/README.md](packages/README.md) |
| `products/*` | Five companion tool codebases | [products/README.md](products/README.md) |
| `data-pipeline/` | Local PostGIS and inventory staging | [data-pipeline/README.md](data-pipeline/README.md) |
| `scripts/` | Root dev launcher (`dev-companions.mjs`) | [docs/CODEMAP.md](docs/CODEMAP.md) |
| `docs/` | Architecture, plans, evidence | [docs/README.md](docs/README.md) |
| `research/` | Public-source captures (not runtime) | [research/raw/README.md](research/raw/README.md) |

Feature-level “where is the code?” tables live in [docs/CODEMAP.md](docs/CODEMAP.md).

## Project references

The existing repositories under the parent `Projects` directory are source references, not runtime dependencies. See [the integration map](docs/PLAN.md) before copying a module. Never copy `.env` files, household/contact records, database snapshots, model checkpoints, or third-party data without a separate license and privacy review.

## Status

See the [public evidence register](docs/WEBSITE_EVIDENCE.md) and [launch dependencies](docs/CONTENT_TODO.md) for source and delivery configuration.

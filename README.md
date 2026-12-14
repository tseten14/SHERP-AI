# SherpAI

SherpAI is a founder-led geospatial and energy-data studio. **This repository is the entire product**: the public website, map and simulation shell, and six companion tools under `products/`. Nothing else must be cloned, linked, or checked out beside this repo for local development or deployment.

The site presents project methods and sources and a synthetic footprint review example. Sign in to open the maps, simulations, property explorer, and analysis workspaces included in this repository.

## Documentation

- [Interface engineering report](docs/PLATFORM_REDESIGN.md) covers the design system, feature review, browser checks and local measurements.
- [User guide](docs/USER_GUIDE.md) explains the whole app for people using it.
- [System design](docs/SYSTEM_DESIGN.md) explains the architecture. The [developer guide](docs/DEVELOPER_GUIDE.md) covers local checks, configuration, and release setup.
- [Feature and operations reference](docs/PLATFORM_REFERENCE.md) covers the data stores, companions, model dependencies, and verification entry points.
- [Web API reference](docs/API_REFERENCE.md) lists the supported studio endpoints and maps the companion API contracts to their owners.
- [Security policy](SECURITY.md) covers reporting, access boundaries, credentials, and deployment assumptions.
- [Engineering benchmark report](docs/performance/platform-overhaul.md) records the baseline, measured improvements and verification limits.

Folder entry points: [apps/](apps/README.md), [apps/web](apps/web/README.md), [packages/](packages/README.md), [products/](products/README.md).

## Start the website

Requirements are Node.js 22.13 or newer and npm. The checked-in npm lockfile is the one used by CI and the verified build.

```sh
npm ci
npm run dev
```

Run these commands from the repository root. Open [http://localhost:3000](http://localhost:3000) for SherpAI and all six companion tools. The development command opens one HTTP port. It serves the tool pages on the same address and connects to their APIs through private Unix sockets. Use `npm run dev -- --port 3001` to choose a different port. Build with `npm run build`.

The Workspaces menu includes [Real Estate](docs/real-estate/README_REAL_ESTATE.md) under **Geography**, and [GeoData Engine](docs/GEODATA_ENGINE.md) and [MapDiff AI](docs/MAPDIFF_AI.md) under **Mapping**. Follow the [one-time local setup](docs/DEPLOYMENT_GUIDE.md#use-the-integrated-local-launcher) to enable the PySpark pipeline and trained MapDiff model through the same `npm run dev` command.

**MapDiff AI** lets you test whether a crossing or lane marking moved, compare predictions before and after fine-tuning, and inspect the mistakes. The [executed PyTorch notebook](products/mapdiff-ai/MapDiff_AI.ipynb) creates the model used by the lab and the default comparison service. See the [evaluation](docs/MODEL_EVALUATION.md) and [research data terms](products/mapdiff-ai/release/README.md).

## Run the map database on this laptop

Run `npm run dev:local` from the repository root and open `/map` to initialize the dedicated PostgreSQL instance. Once the app is configured to use that instance, `npm run dev` starts it when needed. The first run imports the bundled Ann Arbor archive, including its search and road data. The verified setup uses Node 26, PostgreSQL 17 with PostGIS, and GDAL. Use `npm run db:status` to check it and `npm run db:stop` to stop it. Database files persist in the ignored `.local-db/` directory. [Local database commands and migration guide](data-pipeline/README.md)

## RealWorld Simulation

Open `/maps/realworld-simulation` to start driving in the shared map workspace. Choose from 14 vehicle classes, fly a drone, switch to Overview or use Navigate. Reality+ adds surveyed Ann Arbor bridge profiles, photographic landmark details and a streamed skyline. [Reality+ engineering report and comparisons](docs/reality-plus/README.md) · [Run instructions](docs/REALWORLD_SIMULATION.md)

**Ann Arbor Offline** opens the saved central 2 km Reality+ scene and uses the local street graph for car routing. The integrated local server can supply a saved pack if the browser copy is outdated. Keep the prepared pack with the archive from the same release. [Offline routing and scene benchmarks](docs/performance/ann-arbor-offline.md)

## Companion tools

The companion apps live under `products/`. Their links open at `/tools/<project>` in the SherpAI workspace. Use the workspace toolbar to switch projects or return to Map and RealWorld Simulation. The standalone launchers use the ports below.

| App                    | Source directory                                | Local URL                        | Launcher name |
| ---------------------- | ----------------------------------------------- | -------------------------------- | ------------- |
| CV Building Footprints | [a2-footprints](products/a2-footprints)         | `http://127.0.0.1:8181`          | `a2`          |
| CV Scan Satellite      | [cv-scan-satellite](products/cv-scan-satellite) | `http://127.0.0.1:8182`          | `satellite`   |
| ThermalPredict AI      | [thermalpredict-ai](products/thermalpredict-ai) | `http://127.0.0.1:8183/demo`     | `thermal`     |
| Traffic GeoAI          | [traffic-geoai](products/traffic-geoai)         | `http://127.0.0.1:8184/traffic/` | `traffic`     |
| NDC                    | [ndc-data-explorer](products/ndc-data-explorer) | `http://127.0.0.1:8086/emissions-map` | `ndc`    |
| Autonomy Roadmate      | [autonomy-roadmate](products/autonomy-roadmate) | `http://127.0.0.1:8185/`         | `roadmate`    |

Complete the companion setup guides to install each tool’s frontend and backend dependencies. Use `npm run dev:site --workspace=@sherpai/web` to run Next.js alone, or use the companion launcher for standalone development.

```sh
npm run dev:companions -- a2 satellite thermal traffic
# Equivalent standalone command for the NDC copy
npm run dev:ndc
```

Traffic’s Geocoded Database uses `MONGO_URL`, a running local MongoDB instance, or an existing Homebrew MongoDB data directory. The dev launcher starts the Homebrew database on a private socket when needed. Set `TRAFFIC_MONGO_DB_PATH` to use a different existing data directory. A2 uses its own private PostGIS socket.

Additional model checkpoints, datasets outside the source trees, local database files, and credentials are runtime inputs. For live CV Scan Street View imagery, supply `GOOGLE_STREET_VIEW_API_KEY` in the launch environment. The root launcher preloads one shared SAM 3 worker for A2 and CV Scan from the snapshot configured in the [A2 setup guide](products/a2-footprints/README.md#model-service). The [ThermalPredict setup guide](products/thermalpredict-ai/README.md) covers its separate model. Hosted overrides must permit embedding by the SherpAI origin. See [the web environment example](apps/web/.env.example) for those URLs.

## Repository map

| Path | Role | Read more |
| --- | --- | --- |
| `apps/web` | Public website and map (Next.js) | [apps/web/README.md](apps/web/README.md) |
| `apps/app` | Future authenticated product | [apps/app/README.md](apps/app/README.md) |
| `packages/*` | Shared content, tokens, map contracts | [packages/README.md](packages/README.md) |
| `products/*` | Six companion tool codebases | [products/README.md](products/README.md) |
| `data-pipeline/` | Local PostGIS and inventory staging | [data-pipeline/README.md](data-pipeline/README.md) |
| `scripts/` | Root dev and standalone tool launchers | [docs/CODEMAP.md](docs/CODEMAP.md) |
| `docs/` | Architecture, plans, evidence | [docs/README.md](docs/README.md) |
| `research/` | Public-source captures (not runtime) | [research/raw/README.md](research/raw/README.md) |

Feature-level “where is the code?” tables live in [docs/CODEMAP.md](docs/CODEMAP.md).

## Repository independence

All application source lives in this monorepo (`apps/`, `packages/`, `products/`, `data-pipeline/`). There are **no git submodules** and **no runtime paths** into sibling folders on your machine. Older standalone repositories, if any still exist elsewhere, are optional archives only—they are not part of the build.

Shared design and API contracts between companions are described in [companion modules](docs/PLAN.md#companion-modules). Still treat `.env` files, household/contact records, database snapshots, model checkpoints, and licensed third-party data as runtime inputs you supply locally—never commit them without review.

## Status

See the [public evidence register](docs/WEBSITE_EVIDENCE.md) and [launch dependencies](docs/CONTENT_TODO.md) for source and delivery configuration.

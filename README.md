# SherpAI

SherpAI is a geospatial workspace for exploring Ann Arbor, comparing trips, inspecting property records, and reviewing computer vision and map data. The repository also includes a native driving game and seven analysis tools.

[Open SherpAI](https://sherp-ai-seven.vercel.app) · [User guide](docs/USER_GUIDE.md) · [Developer setup](docs/DEVELOPER_GUIDE.md) · [Documentation index](docs/README.md)

**Intelligence for the physical world** · [Watch the two-minute launch film](marketing/physical-world/exports/SHERP-AI-Web.mp4?raw=true) · [Short cuts, captions and production files](marketing/physical-world/README.md)

## Features

### Geography and simulation

| Workspace | What you can do |
| --- | --- |
| [Explore Map](docs/MAP.md) | Search addresses and campus buildings, switch between 2D, 3D and satellite views, inspect the Ann Arbor inventory, and measure distance or area. Compare car, truck, walking and cycling routes in **Navigation**. |
| [Driving Simulation](docs/REALWORLD_SIMULATION.md) | Plan and replay car or truck routes with simulated traffic, weather and different camera views. Prepare a 2 km or 5 km Ann Arbor scene for offline driving. |
| [Gaming Simulation](products/simulation/gaming-simulation/README.md) | Drive the prepared Ann Arbor world in Free Roam on an Apple Silicon Mac. Open the local Godot game in a SherpAI tab or a separate window. The installed game runs offline. |
| [World Simulation](docs/REALWORLD_SIMULATION.md) | Explore streets by car, on foot or by drone in the browser. Use the globe to choose a location. Coverage and connectivity requirements vary. |
| [Real Estate](docs/real-estate/README_REAL_ESTATE.md) | Search Ann Arbor addresses, parcels and building records. Inspect simulated walk-throughs and compare listings or transaction history where a licensed feed is configured. |

[Watch the Driving Simulation film on mobile](docs/videos/SherpAI-Motion-Mobile.mp4?raw=true) · [4K version with captions](docs/videos/SherpAI-Motion-4K.mp4?raw=true)

### Mapping and review

| Workspace | What you can do |
| --- | --- |
| [Data Ingestion Pipeline](docs/GEODATA_GUIDE.md) | Validate and clean CSV or GeoJSON, review data quality reports, and compare map versions. Authorized operators can save observations and publish versions. |
| [MapDiff AI](docs/MAPDIFF_AI.md) | Try the model lab, compare an observation against a published map, and review proposed changes to mapped features such as crosswalks. |
| [Footprint review preview](docs/USER_GUIDE.md#how-the-site-is-organized) | Practice comparing reference and candidate outlines on synthetic data and export your decisions as a CSV. |

### Analysis tools

| Workspace | What you can do |
| --- | --- |
| [CV Building Footprints](products/vision/a2-footprints/README.md) | Detect building candidates in aerial imagery and review their outlines before adding them to a map layer. |
| [CV Scan Satellite](products/vision/cv-scan-satellite/README.md) | Scan satellite imagery for buildings, review street-facing entrance detections in Facade Mapper, and look up venues. |
| [Geo-Video](products/vision/geo-video/README.md) | Review dashcam footage on your computer. Compare object tracks and lane estimates, check redaction previews, and export annotated video or observations. |
| [ThermalPredict AI](products/climate/thermalpredict-ai/README.md) | Estimate relative surface heat from RGB aerial imagery and compare it with an optional thermal reference. |
| [Traffic GeoAI](products/mobility/traffic-geoai/README.md) | Inspect road features around an area and compare candidate routes. Contact search has its own sign-in and database. |
| [3D Emission Map](products/climate/ndc-data-explorer/README.md) | Explore Climate TRACE emissions by country, state, year and sector. Inspect mapped sources alongside area-wide totals. |
| [Autonomy Roadmate](products/mobility/autonomy-roadmate/README.md) | Compare routes under different scoring assumptions and examine how often each route wins across trials. |

**Settings** contains searchable user and developer guides. **Ask SherpAI** answers questions about the current page when configured.

Hosted tool availability depends on which services are configured. Gaming Simulation and Geo-Video run locally. See the [deployment guide](docs/DEPLOYMENT_GUIDE.md) and the [companion setup directory](products/README.md).

## Start the website

Use Node.js 22.13 or newer and npm from the repository root. CI uses `package-lock.json`. For a first run with just the Next.js site, prepare the bundled map data and copy the environment template without overwriting an existing file.

```sh
npm ci
cp -n apps/web/.env.example apps/web/.env.local
node apps/web/scripts/prepare-map.mjs
```

Set `SHERPAI_GATE_USER`, `SHERPAI_GATE_PASSWORD` and `SHERPAI_GATE_SECRET` in `apps/web/.env.local`. Use a local username, a unique password and a separate random secret. The [developer guide](docs/DEVELOPER_GUIDE.md) explains account initialization and how to test with an isolated database.

```sh
npm run dev:site --workspace=@sherpai/web -- --hostname 127.0.0.1
```

Sign in at [127.0.0.1:3000](http://127.0.0.1:3000). Open **Workspaces → Explore Map** to search the bundled inventory. Under **Campus shortcuts**, choose **Navigation** to compare car, truck, walk and cycle times. Online basemaps, routing and some searches require a connection.

On the sign-in page or Home, **Watch the film** opens the two-minute introduction with English captions. After signing in, open **Settings** for the [user guide](docs/USER_GUIDE.md) or the [in-app developer guide](docs/SYSTEM_DESIGN.md). Search by button name, command or topic. Ask SherpAI uses the same user guide when configured.

The default local account store is SQLite. A configured `SHERPAI_ACCOUNTS_DATABASE_URL` selects private Postgres storage, which Vercel requires. A local account does not automatically exist on the hosted site. See [account setup and recovery](docs/PLATFORM_REFERENCE.md).

## Gaming Simulation on the prepared Mac

Open **Workspaces → Gaming Simulation → Ann Arbor Free Roam**. Choose **Play here** to stay in the tab or **Launch Game** to open a separate window. Both use the installed Godot game and city files. Use WASD or the arrow keys to drive and Esc to pause. Choose **Exit to SherpAI** when finished.

The integrated server includes the launcher. With the website-only command above, start `npm run dev -- --game-only --port 3267` in another terminal. **Download Game** saves a private copy from an existing local installation. See the [installation instructions](products/simulation/gaming-simulation/README.md#play-on-this-mac) for restoring that copy.

See [Mac setup and controls](products/simulation/gaming-simulation/README.md), [coverage and gameplay](products/simulation/gaming-simulation/docs/free-roam.md) and [verification and rollback](products/simulation/gaming-simulation/docs/release.md). The city, captures and model weights stay on the Mac.

## Choose a development mode

| Goal | Command from the root | Requirements |
| --- | --- | --- |
| Website, maps and UI | `npm run dev:site --workspace=@sherpai/web -- --hostname 127.0.0.1` | Run the preparation script above after a fresh install. |
| Integrated site and tools | `npm run dev` | Install the [companion dependencies](products/README.md) first. The launcher prepares map assets, mounts six companion UIs and sets up and starts the separate Geo-Video player. Use `npm run dev -- --port 3001` to change ports. |
| Ann Arbor PostGIS | `npm run dev:local` | Follow the [local database guide](data-pipeline/README.md). Check with `npm run db:status` and stop with `npm run db:stop`. |
| Independent analysis app | `npm run dev:companions -- traffic` | See [launcher names, ports and model requirements](products/README.md). |
| Private road video review | `npm run dev:geo-video` | [First run](products/vision/geo-video/README.md#run-locally) uses uv to prepare the environment and weights. The integrated launcher already starts this service. |
| Production web build | `npm run build` | Run `npm run start --workspace=@sherpai/web` to serve it. Configure any hosted companions separately. |

Choose one site launcher per port. Root `npm ci` installs the host and its workspace packages. Python environments, companion dependencies, credentials, local databases and optional models have their own setup.

## Explore the repository

| Directory | Responsibility |
| --- | --- |
| [apps/web](apps/web/README.md) | Next.js site, accounts, workspace shell, maps, simulations, settings and API handlers |
| [packages](packages/README.md) | Project content, design tokens, map handoff and Python contracts |
| [products](products/README.md) | Feature apps grouped by type: vision, climate, mobility, simulation and mapping. Each app has its own README and can run without the website |
| [data-pipeline](data-pipeline/README.md) | Ann Arbor source preparation, inventory release and local PostGIS |
| [services](services/README.md) | Optional map image detector and tile server |
| [scripts](scripts/README.md) | Local launchers, release checks and benchmarks |
| [docs](docs/README.md) | Current guides, architecture, release evidence and archived plans |
| [marketing/physical-world](marketing/physical-world/README.md) | Homepage film, narration, captions and export instructions |
| [research](research/raw/README.md) | Source captures and research notes |

All application source lives in this checkout. No sibling repositories are required. Keep private inputs and credentials outside version control. See the [security policy](SECURITY.md).

## Feature setup

- [Driving and World Simulation](docs/REALWORLD_SIMULATION.md) explains driving routes, free exploration and separate 2 km and 5 km offline scenes. Keep each saved pack with its matching archive release.
- [Real Estate](docs/real-estate/README_REAL_ESTATE.md) covers City records, simulated interiors and optional provider media.
- [Mapping setup](docs/DEPLOYMENT_GUIDE.md) connects the PySpark [Data Ingestion Pipeline](docs/GEODATA_GUIDE.md) and trained [MapDiff AI](docs/MAPDIFF_AI.md) comparison service. The browser model lab works without the database. See the [training notebook](products/mapping/mapdiff-ai/MapDiff_AI.ipynb), [evaluation](docs/MODEL_EVALUATION.md) and [research data terms](products/mapping/mapdiff-ai/release/README.md).
- [Developer checks](docs/DEVELOPER_GUIDE.md#run-and-verify) cover documentation, lint, unit tests, type checking, production build and [headless browser suites](apps/web/tests/README.md).

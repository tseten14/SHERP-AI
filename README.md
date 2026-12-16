# SherpAI

SherpAI is a geospatial workspace for exploring Ann Arbor, comparing routes, simulating trips and reviewing map data. It includes a property explorer and tools for checking datasets and reviewing map changes. The Analysis menu can connect to seven companion apps, including Geo-Video for local recordings.

**Intelligence for the physical world** · [Watch the two-minute launch film](marketing/physical-world/exports/SHERP-AI-Web.mp4?raw=true) · [Short cuts, captions and production files](marketing/physical-world/README.md)

**Watch the two-minute Driving Simulation film** · [Mobile MP4](docs/videos/SherpAI-Motion-Mobile.mp4?raw=true) · [4K MP4 with captions](docs/videos/SherpAI-Motion-4K.mp4?raw=true)

[User guide](docs/USER_GUIDE.md) · [Find code by URL](docs/CODEMAP.md) · [Developer setup](docs/DEVELOPER_GUIDE.md) · [All documentation](docs/README.md)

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

## Choose a simulation

| Workspace | Open it for | Runtime |
| --- | --- | --- |
| [Driving Simulation](docs/REALWORLD_SIMULATION.md) | Plan a trip or replay a saved Ann Arbor scene with traffic and weather | Browser at `/maps/realworld-simulation` |
| [World Simulation](docs/REALWORLD_SIMULATION.md) | Explore by car, on foot or by drone | Browser at `/maps/gaming-simulation` |
| [Gaming Simulation](products/gaming-simulation/README.md) | Drive freely in the installed Ann Arbor world | Local Mac at `/gaming-simulation`, with native rendering in both play modes |

### Gaming Simulation on the prepared Mac

Open **Workspaces → Gaming Simulation → Ann Arbor Free Roam**. Choose **Play here** to stay in the tab or **Launch Game** to open a separate window. Both use the installed Godot game and city files. Use WASD or the arrow keys to drive and Esc to pause. Choose **Exit to SherpAI** when finished.

The integrated server includes the launcher. With the website-only command above, start `npm run dev -- --game-only --port 3267` in another terminal. **Download Game** saves a private copy from an existing local installation. See the [installation instructions](products/gaming-simulation/README.md#play-on-this-mac) for restoring that copy.

See [Mac setup and controls](products/gaming-simulation/README.md), [coverage and gameplay](products/gaming-simulation/docs/free-roam.md) and [verification and rollback](products/gaming-simulation/docs/release.md). The hosted site keeps the original workspace list. The city, captures and model weights stay on the Mac.

## Choose a development mode

| Goal | Command from the root | Requirements |
| --- | --- | --- |
| Website, maps and UI | `npm run dev:site --workspace=@sherpai/web -- --hostname 127.0.0.1` | Run the preparation script above after a fresh install. |
| Integrated site and tools | `npm run dev` | Install the [companion dependencies](products/README.md) first. The launcher prepares map assets, mounts six companion UIs and sets up and starts the separate Geo-Video player. Use `npm run dev -- --port 3001` to change ports. |
| Ann Arbor PostGIS | `npm run dev:local` | Follow the [local database guide](data-pipeline/README.md). Check with `npm run db:status` and stop with `npm run db:stop`. |
| Independent analysis app | `npm run dev:companions -- traffic` | See [launcher names, ports and model requirements](products/README.md). |
| Private road video review | `npm run dev:geo-video` | [First run](products/geo-video/README.md#run-locally) uses uv to prepare the environment and weights. The integrated launcher already starts this service. |
| Production web build | `npm run build` | Run `npm run start --workspace=@sherpai/web` to serve it. Configure any hosted companions separately. |

Choose one site launcher per port. Root `npm ci` installs the host and its workspace packages. Python environments, companion dependencies, credentials, local databases and optional models have their own setup.

## Explore the repository

| Directory | Responsibility |
| --- | --- |
| [apps/web](apps/web/README.md) | Next.js site, accounts, workspace shell, maps, simulations, settings and API handlers |
| [packages](packages/README.md) | Project content, design tokens, map handoff and Python contracts |
| [products](products/README.md) | Analysis apps, private GeoData and MapDiff services and the local Mac game |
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
- [Mapping setup](docs/DEPLOYMENT_GUIDE.md) connects the PySpark [Data Ingestion Pipeline](docs/GEODATA_GUIDE.md) and trained [MapDiff AI](docs/MAPDIFF_AI.md) comparison service. The browser model lab works without the database. See the [training notebook](products/mapdiff-ai/MapDiff_AI.ipynb), [evaluation](docs/MODEL_EVALUATION.md) and [research data terms](products/mapdiff-ai/release/README.md).
- [Developer checks](docs/DEVELOPER_GUIDE.md#run-and-verify) cover documentation, lint, unit tests, type checking, production build and [headless browser suites](apps/web/tests/README.md).

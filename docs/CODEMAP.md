# SherpAI code map

Use this document to go from a **URL or feature** to the **folder and files** that implement it. For commands and environment variables, see [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md). For product direction and boundaries, see [ARCHITECTURE.md](ARCHITECTURE.md) and [ROADMAP.md](ROADMAP.md).

## Start here by goal

| You want to… | Open first |
| --- | --- |
| Run the public site locally | [README.md](../README.md) → `npm run dev` |
| Change marketing copy, case studies, or SEO | [apps/web/README.md](../apps/web/README.md) → `packages/content`, `src/lib/case-studies.ts` |
| Work on the Ann Arbor map (drive, navigate, game) | [docs/MAP.md](MAP.md), `apps/web/src/components/navigation/` |
| Import, validate and version maps | [GeoData user guide](GEODATA_GUIDE.md) · [Architecture and operations](GEODATA_ENGINE.md) |
| Work on 3D RealWorld Simulation | [docs/REALWORLD_SIMULATION.md](REALWORLD_SIMULATION.md), `apps/web/src/features/realworld/` |
| Embed or debug a companion tool | [products/README.md](../products/README.md), `apps/web/src/lib/companion-apps.ts` |
| Stage map inventory / PostGIS locally | [data-pipeline/README.md](../data-pipeline/README.md) |
| Change shared design tokens or chrome | [packages/README.md](../packages/README.md) → `packages/tokens` |
| Run or extend E2E tests | `apps/web/tests/*.spec.ts`, `apps/web/playwright.config.ts` |

## Repository layout

```
SherpAI/
├── apps/
│   ├── web/          # Public Next.js site (main entry for most contributors)
│   └── app/          # Future authenticated product shell (placeholder)
├── packages/         # Shared libraries consumed by apps/web and companions
├── products/         # Six companion apps plus the GeoData and MapDiff services
├── data-pipeline/    # Ann Arbor PostGIS import, height pilot, local DB launcher
├── scripts/          # Root dev server and standalone launchers
├── docs/             # Architecture, plans, evidence, deep dives
└── research/         # Public-source captures (not runtime code)
```

`apps/web` hosts the website and native map, simulation, Mapping, and Real Estate workspaces. Companion UIs live in `products/` and load in iframes. GeoData and MapDiff backends also live in `products/` and use the native frontend.

## Public routes → code

| Route | What users see | Primary implementation |
| --- | --- | --- |
| `/` | Homepage, project gallery | `apps/web/src/app/page.tsx`, `packages/content`, `project-plates.tsx` |
| `/work`, `/work/[slug]` | Case studies | `app/work/`, `lib/case-studies.ts`, `packages/content` |
| `/capabilities`, `/approach`, `/about` | Studio pages | Matching files under `app/*/page.tsx` |
| `/platform` | Synthetic footprint review demo | `app/platform/` (noindex) |
| `/login`, `/signup`, `/settings` | Account entry and settings guides | `app/login/`, `app/signup/`, `app/settings/`, `components/account-layout.tsx` |
| `/map` | Ann Arbor MapLibre experience | `app/map/page.tsx`, `components/navigation/*` |
| `/maps/realworld-simulation` | Ann Arbor Driving Simulation | `app/maps/realworld-simulation/`, `features/realworld/*` |
| `/maps/gaming-simulation` | Separate World Simulation | `app/(workspace)/maps/gaming-simulation/`, `public/gaming-simulation/` |
| `/maps/real-estate` | Ann Arbor public property records and optional listings | `features/real-estate/`, `lib/real-estate/`, `app/api/real-estate/` |
| `/tools/geodata-engine` | PySpark ingestion, validation, and map versions | `features/mapping/geodata-workspace.tsx`, `products/geodata-engine/` |
| `/tools/mapdiff-ai` | Trained vector comparison and proposal review | `features/mapping/mapdiff-workspace.tsx`, `products/mapdiff-ai/` |
| `/tools/[tool]` | Companion workspace (iframe) | `app/tools/[tool]/page.tsx`, `lib/companion-apps.ts` |

### Map API routes (`apps/web/src/app/api/map/`)

| Endpoint | Purpose |
| --- | --- |
| `city/` | City inventory search and metadata |
| `city/tiles/[z]/[x]/[y]` | Building MVT tiles |
| `city/cv/`, `city/runs/` | CV and drive-run records when enabled |
| `route/` | Valhalla routing proxy for Navigate and Driving Simulation, including truck costing |
| `analysis/` | Lab analysis helpers |

### RealWorld API (`apps/web/src/app/api/realworld/`)

| Endpoint | Purpose |
| --- | --- |
| `world/` | World bundle for the simulation client |
| `tiles/[source]/[z]/[x]/[y]/` | Terrain and imagery tile proxy |

## `apps/web/src` at a glance

```
src/
├── app/              # Next.js App Router pages, layouts, API routes
├── components/       # Site chrome, navigation map UI, shared widgets
│   └── navigation/   # Entire /map client (large; start with app.tsx)
├── features/
│   └── realworld/    # RealWorld Simulation (3D, workers, streaming)
├── lib/              # Site config, companions, case studies, map stores
└── tests/            # Playwright specs (sibling to src under apps/web/)
```

Map-specific scripts and bundled data:

- `apps/web/scripts/` — ingest, benchmarks, map asset prep (`prepare-map.mjs` runs on dev)
- `apps/web/map-data/` — MBTiles archive, schema SQL
- `apps/web/public/` — static assets, license notices, map runtime

## Companion tools (`products/`)

| Tool | Directory | Local UI | Backends (typical) |
| --- | --- | --- | --- |
| A2 Building Footprints | `products/a2-footprints/` | `:8181` | Review API `:8111`, SAM3 `:8112`, PostGIS |
| CV Scan Satellite | `products/cv-scan-satellite/` | `:8182` | FastAPI `:8100` |
| ThermalPredict AI | `products/thermalpredict-ai/` | `:8183` | FastAPI `:8101` |
| Traffic GeoAI | `products/traffic-geoai/` | `:8184` | Node API + MongoDB |
| NDC Data Explorer | `products/ndc-data-explorer/` | `:8086` | API `:8789` |
| Autonomy Roadmate | `products/autonomy-roadmate/` | `:8185` | Roadway and route services |

Registration for the workspace shell: `apps/web/src/lib/companion-apps.ts`.  
Root `npm run dev` serves all tools on port 3000 via `scripts/dev-server.mjs`. The ports above are for the standalone launcher, `scripts/dev-companions.mjs`.

Each product has its own **README** with setup, env vars, and internal layout. Start from [products/README.md](../products/README.md).

## Shared packages (`packages/`)

| Package | Role |
| --- | --- |
| `@sherpai/content` | Project registry, slugs, publication flags for Work and homepage |
| `@sherpai/tokens` | CSS variables, companion chrome (`sherp-bar`, `sherp-mark`) |
| `@sherpai/map` | Map layer contracts shared with future product app |
| `@sherpai/ui` | Accessible UI primitives (early / thin) |

Details: [packages/README.md](../packages/README.md).

## Local development topology

`npm run dev` from the repository root, or from `apps/web`, starts the site, native workspaces, and companion tools at one browser address. `npm run dev:all` is the same command. The gateway mounts companion frontends under `/local-tools/…` and forwards their API calls to private workers. `scripts/dev-mapping.mjs` configures the separate loopback Mapping services. `npm run dev:site --workspace=@sherpai/web` starts only Next.js. `npm run dev:companions` can launch one tool on its own port.

## Tests and quality gates

| Command | What it checks |
| --- | --- |
| `npm run lint` | ESLint in `apps/web` |
| `npm run typecheck` | TypeScript in `apps/web` |
| `npm run test:e2e` | Playwright against production build on `:3001` |

Spec files are named by feature: `site.spec.ts`, `city-drive.spec.ts`, `realworld.spec.ts`, `companion-workspace.spec.ts`, etc.

## Docs index

| Topic | File |
| --- | --- |
| Customer-facing overview | [CUSTOMER_OVERVIEW.md](CUSTOMER_OVERVIEW.md) |
| Map / drive architecture | [ARCHITECTURE.md](ARCHITECTURE.md), [MAP.md](MAP.md) |
| RealWorld Simulation | [REALWORLD_SIMULATION.md](REALWORLD_SIMULATION.md) |
| Integration across legacy repos | [PLAN.md](PLAN.md) |
| Evidence and synthetic data policy | [WEBSITE_EVIDENCE.md](WEBSITE_EVIDENCE.md) |
| Inquiry / Resend / Redis | [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) |
| Decisions log | [DECISIONS.md](DECISIONS.md) |
| Current platform audit | [architecture/SHERPAI_SYSTEM_ARCHITECTURE.md](architecture/SHERPAI_SYSTEM_ARCHITECTURE.md) |

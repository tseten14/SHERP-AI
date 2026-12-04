# SherpAI web (`@sherpai/web`)

Public website and interactive map. Built with Next.js App Router, React, MapLibre GL, and Three.js (map custom layers).

## Quick commands

From the **repository root**:

```sh
npm ci
npm run dev                    # site + all companions (see root README)
npm run dev:site --workspace=@sherpai/web   # Next.js only
npm run build
npm run test:e2e
```

Environment template: [.env.example](./.env.example). Copy values into ignored `.env.local`.

## Route → folder

| User-facing path             | Code                                                             |
| ---------------------------- | ---------------------------------------------------------------- |
| `/`                          | `src/app/page.tsx`                                               |
| `/work`, `/work/[slug]`      | `src/app/work/`                                                  |
| `/map`                       | `src/app/map/page.tsx` → `src/components/navigation/app.tsx`     |
| `/maps/realworld-simulation` | `src/app/maps/realworld-simulation/` + `src/features/realworld/` |
| `/maps/gaming-simulation` | `src/app/(workspace)/maps/gaming-simulation/` + `public/gaming-simulation/` |
| `/maps/real-estate` | `src/features/real-estate/` + `src/app/api/real-estate/` |
| `/tools/geodata-engine`, `/tools/mapdiff-ai` | `src/features/mapping/` + `src/lib/mapping-gateway.ts` |
| `/tools/[tool]`              | `src/app/tools/[tool]/page.tsx`                                  |

Full route table: [docs/CODEMAP.md](../../docs/CODEMAP.md).

## Source layout

```
src/
├── app/                    # Pages, layouts, route handlers
│   ├── api/map/            # City tiles, routing, analysis
│   ├── api/realworld/      # Simulation world + tiles
├── components/
│   ├── site-header.tsx     # SherpAI wordmark and nav
│   ├── navigation/         # /map implementation (largest subtree)
│   └── ...
├── features/realworld/     # Simulation client, workers, rendering
└── lib/
    ├── companion-apps.ts   # Tool URLs, ports, iframe targets
    ├── case-studies.ts     # Work page methods and sources
    ├── site.ts             # Metadata helpers
    └── map/                # City and RealWorld data access
```

## Map (`/map`)

The map is a client-heavy module under `src/components/navigation/`.

| File / area                         | Responsibility                                  |
| ----------------------------------- | ----------------------------------------------- |
| `app.tsx`                           | Explore Map shell                               |
| `drive-model.ts`                    | Routed driving speed profiles and road geometry |
| `routes.ts`, `app/api/map/route`    | Valhalla directions                             |
| `city-store.ts`, `app/api/map/city` | PostGIS or MBTiles inventory                    |
| `game.tsx`, `city-sensor*.ts`       | Game mode collection                            |
| `car.ts`, `city-models.ts`          | Vehicle GLB and instanced scenery               |

Architecture notes: [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md), [docs/MAP.md](../../docs/MAP.md).

## Content and copy

- Project cards and slugs: `packages/content/src/index.ts`
- Case study detail: `src/lib/case-studies.ts`
- Redirects for renamed slugs: `next.config.ts`

## Static assets and data

- `public/` — illustrations, map licenses, RealWorld assets
- `map-data/` — bundled Ann Arbor MBTiles and schema
- `scripts/` — ingestion, `prepare-map.mjs` (runs before dev)

Local PostGIS workflow: [data-pipeline/README.md](../../data-pipeline/README.md).

## Tests

Playwright specs live in `tests/`. Run `npm run build` at the repository root first. The Playwright configuration serves that build on loopback port **3001**. Some integration cases need the local service and fixture setup in the [developer guide](../../docs/DEVELOPER_GUIDE.md#run-and-verify).

## Shared styling

Global site CSS: `src/app/styles.css`.  
Design tokens: `@sherpai/tokens` (`packages/tokens`).  
Companion toolbar chrome: `src/app/tools/[tool]/workspace.css` + token `chrome.css`.

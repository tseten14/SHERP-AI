# SherpAI web

The `@sherpai/web` npm workspace serves the Next.js App Router site. Follow the [root quick start](../../README.md) and [developer guide](../../docs/DEVELOPER_GUIDE.md) for accounts and launch modes.

## Source layout

| Directory | What belongs here |
| --- | --- |
| [src/app](src/app/) | Pages, layouts, metadata and route-specific styles. [Settings](src/app/settings/) renders the two in-app Markdown guides. |
| [src/app/(workspace)](src/app/(workspace)/) | Map and simulation entry points, dynamic companion route, native Mapping pages and the persistent layout |
| [src/app/api](src/app/api/) | Server request handlers. Keep the [HTTP reference](../../docs/API_REFERENCE.md) aligned with method and path changes. |
| [src/components/account](src/components/account/) | Login and registration forms, shared layout and locally generated account artwork |
| [src/components/site](src/components/site/) | Site headers, homepage preview, work gallery and footprint example |
| [src/components/workspace](src/components/workspace/) | Shared shell, directory, switcher, geographic context and companion lifecycle |
| [src/components/navigation](src/components/navigation/) | Explore Map, search, survey, layers, vehicle helpers and [directions](src/components/navigation/directions/) |
| [src/features](src/features/) | Driving engine, Real Estate and Mapping workspaces |
| [src/lib](src/lib/) | Session handling, data adapters, API boundaries, metadata and content helpers |
| [public](public/) | Browser assets and the separate [World Simulation runtime](public/gaming-simulation/) |
| [map-data](map-data/README.md) | Inventory archives, schema and fixtures read by the server |
| [scripts](scripts/) | Build preparation, artwork generation, captures and data utilities |
| [tests](tests/README.md) | Playwright suites grouped by feature |

## Working conventions

- `@/` resolves to `src/`. Keep a feature’s implementation near its owner. Shared colors and toolbar styles come from [packages/tokens](../../packages/tokens/src/).
- Check [AGENTS.md](AGENTS.md) and the installed Next.js documentation before changing routing. A workspace page may supply only metadata. Look in [shell.tsx](src/components/workspace/shell.tsx) before adding another component mount.
- Change the [content registry](../../packages/content/src/index.ts) for project membership and [case studies](src/lib/case-studies.ts) for methods and evidence.
- Edit the source of generated assets. [prepare-map.mjs](scripts/prepare-map.mjs) prepares the worker, world runtime and city files. [export-account-map.py](scripts/export-account-map.py) writes the account animation data.
- Use the [route directory](../../docs/CODEMAP.md) to find the request handler, UI and corresponding tests for a URL.

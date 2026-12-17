# SherpAI web

The `@sherpai/web` npm workspace serves the Next.js App Router site. Follow the [root quick start](../../README.md) and [developer guide](../../docs/DEVELOPER_GUIDE.md) for accounts and launch modes.

## Source layout

| Directory | What belongs here |
| --- | --- |
| [src/app](src/app/) | Pages, layouts, metadata and route-specific styles. [Settings](src/app/settings/) renders the two in-app Markdown guides. |
| [src/app/(workspace)](src/app/(workspace)/) | Map and simulation entry points, dynamic companion route, native Mapping pages and the persistent layout |
| [src/app/gaming-simulation](src/app/gaming-simulation/) | Local Mac launcher and in-tab player. [Native runtime and installation](../../products/simulation/gaming-simulation/README.md) live under products. |
| [src/app/api](src/app/api/) | Server request handlers. Keep the [HTTP reference](../../docs/API_REFERENCE.md) aligned with method and path changes. |
| [src/components/account](src/components/account/) | Login and registration forms, shared layout and locally generated account artwork |
| [src/components/site](src/components/site/) | Site headers, [film player](src/components/site/launch-film.tsx), Ask SherpAI, homepage preview, work gallery and footprint example |
| [src/components/workspace](src/components/workspace/) | Shared shell, directory, switcher, geographic context and companion lifecycle |
| [src/components/navigation](src/components/navigation/) | Explore Map, search, survey, layers, vehicle helpers and [directions](src/components/navigation/directions/) |
| [src/features](src/features/) | Driving engine, Real Estate and Mapping workspaces |
| [src/lib](src/lib/) | Session handling, data adapters, API boundaries, metadata and content helpers |
| [public](public/) | Browser assets and the separate [World Simulation runtime](public/gaming-simulation/) |
| [map-data](map-data/README.md) | Inventory archives, schema and fixtures read by the server |
| [scripts](scripts/) | Build preparation, artwork generation, captures and data utilities |
| [tests](tests/README.md) | Playwright suites grouped by feature |

## Writing for Settings

The [guide registry](src/lib/site-guides.mjs) maps the signed-in routes to Markdown. [Settings](src/app/settings/page.tsx) shows the summaries. The [guide page](src/app/settings/[guide]/page.tsx) builds the article and section links together.

| Website | Editable source | Audience |
| --- | --- | --- |
| `/settings/user-guide` | [USER_GUIDE.md](../../docs/USER_GUIDE.md) | People using the site and the [Ask SherpAI reference](src/app/api/chat/route.ts) |
| `/settings/developer-guide` | [SYSTEM_DESIGN.md](../../docs/SYSTEM_DESIGN.md) | Developers tracing the running system |

- Use one title and short, unique `##` headings. Section links use lowercase letters and digits with hyphens between words. A heading change can break a saved link.
- The [renderer](src/lib/render-doc.tsx) supports paragraphs, headings through level three, bold text, inline code, fenced code, simple lists and pipe tables. Keep table rows on one line and avoid literal pipes inside cells. Use app paths such as `/map` or HTTPS links. Keep relative repository links in contributor documentation.
- Search reads the rendered headings, instructions, table cells and examples in the browser. The server renders both articles during the build. Chat reads the user guide on demand, so keep its file in the [Next.js server bundle](next.config.ts).
- Run `npm run docs:check`, rebuild and run the [guide tests](tests/README.md#settings-guides) from the repository root. Check that each workflow names the controls a reader actually sees.

## Working conventions

- `@/` resolves to `src/`. Keep a feature’s implementation near its owner. Shared colors and toolbar styles come from [packages/tokens](../../packages/tokens/src/).
- Check [AGENTS.md](AGENTS.md) and the installed Next.js documentation before changing routing. A workspace page may supply only metadata. Look in [shell.tsx](src/components/workspace/shell.tsx) before adding another component mount.
- Change the [content registry](../../packages/content/src/index.ts) for project membership and [case studies](src/lib/case-studies.ts) for methods and evidence.
- Edit the source of generated assets. [prepare-map.mjs](scripts/prepare-map.mjs) prepares the worker, world runtime and city files. [export-account-map.py](scripts/export-account-map.py) writes the account animation data.
- Use the [route directory](../../docs/CODEMAP.md) to find the request handler, UI and corresponding tests for a URL.

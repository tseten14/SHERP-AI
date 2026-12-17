# Repository scripts

Run these from the repository root. See the [developer guide](../docs/DEVELOPER_GUIDE.md) for accounts and dependencies.

## Local development

| Command | Behavior |
| --- | --- |
| `npm run dev:site --workspace=@sherpai/web -- --hostname 127.0.0.1` | Next.js alone. Run [map preparation](../apps/web/scripts/README.md) after installing dependencies. |
| `npm run dev` | [Integrated launcher](dev-server.mjs) starts the loopback site, prepares the map and mounts analysis tools. |
| `npm run dev -- --port 3001` | Change the site port. Reserve 3001 for Playwright when running the web tests. |
| `npm run dev:companions -- a2 thermal` | [Standalone launcher](dev-companions.mjs) starts a subset. Keys and ports are in the [product directory](../products/README.md). |
| `npm run dev:geo-video` | Start the local [video player](../products/vision/geo-video/README.md) on 8186 if running the website alone. |
| `npm run dev -- --game-only --port 3267` | Start the [Mac game launcher](../products/simulation/gaming-simulation/README.md) alongside a website-only server. The integrated stack already handles launch requests. |
| `npm run dev:ndc` | Start the [emissions app launcher](../products/climate/ndc-data-explorer/scripts/dev_sherpai.mjs) independently. |

[dev-mapping.mjs](dev-mapping.mjs) handles Python services and database initialization. [local-mongo.mjs](local-mongo.mjs) checks for an existing local database socket. [Map and asset preparation](../apps/web/scripts/README.md) and [inventory scripts](../data-pipeline/README.md) have different inputs and output directories.

### Stopping local work

Press Ctrl+C in the launcher terminal. The integrated server closes its own workers, game session and temporary sockets. Stop any separately launched site, player or companion in its own terminal. Check `npm run db:status` before deciding whether to stop a shared local PostGIS instance with `npm run db:stop`.

## Verification

- `npm run docs:check` runs the [documentation checker](check-docs.mjs). It compares App Router pages and HTTP methods with the route tables, follows local Markdown references and checks Settings section IDs, links and tables. It needs no live services.
- `node --test apps/web/src/lib/*.test.mjs scripts/*.test.mjs` covers accounts, bounded requests, launcher behavior and deployment checks.
- Run [the account outage test](check-account-outage.mjs) against a production build. The [deployment checker](check-deployment.mjs) has configuration and live modes. Read [the deployment instructions](../docs/DEPLOYMENT_GUIDE.md#run-the-readiness-check) before using live mode.
- [Studio](benchmark-studio.mjs), [interface](benchmark-interface.mjs) and [driving](benchmark-driving.mjs) benchmarks measure different workflows. Record build, device, scene, viewport and data revision with the result. [Prior measurements](../docs/performance/platform-overhaul.md) provide context for comparison.

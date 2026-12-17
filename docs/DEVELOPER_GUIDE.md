# SherpAI developer setup

Start here to run the website or change a feature. The [code map](CODEMAP.md) locates files by URL and the [architecture guide](ARCHITECTURE.md) traces requests. Work from the repository root unless a product guide says otherwise. Settings displays [system design](SYSTEM_DESIGN.md) as its **Developer guide**.

## First run

Use Node.js 22.13+ and npm for the host. The local PostGIS pipeline has [additional prerequisites](../data-pipeline/README.md). Install without replacing existing local settings.

```sh
npm ci
cp -n apps/web/.env.example apps/web/.env.local
node apps/web/scripts/prepare-map.mjs
```

Edit the ignored `apps/web/.env.local` using [the template](../apps/web/.env.example).

| Setting | Behavior |
| --- | --- |
| `SHERPAI_GATE_USER` | Bootstrap username, 3–32 letters, numbers or underscores. Account names are lowercased. This user can operate the Mapping tools. |
| `SHERPAI_GATE_PASSWORD` | Use 8–200 characters. The account is created during initialization. Changing this password updates the configured account and revokes its prior sessions. |
| `SHERPAI_GATE_SECRET` | Independent random secret for session fingerprints. Generate a value locally with `openssl rand -hex 32`. |
| `SHERPAI_SIGNUP_MODE` | Defaults to `open`. Set `closed` before loading private data. Existing users retain access. |
| `SHERPAI_ACCOUNTS_DB` | Optional absolute path to a private, writable SQLite database. The default is a local `.local-db/studio-accounts.sqlite`. |
| `SHERPAI_ACCOUNTS_DATABASE_URL` | A nonempty PostgreSQL URL takes precedence over SQLite. Vercel requires this setting. Use the [private schema and TLS setup](DEPLOYMENT_GUIDE.md#2-set-the-application-environment) for a managed store. Changing stores starts a separate set of accounts. |

For a local first run, set the three gate values and leave the PostgreSQL URL and `SHERPAI_PUBLIC_ORIGIN` unset. Start the website on loopback.

```sh
npm run dev:site --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3000
```

Open [the login page](http://127.0.0.1:3000/login), sign in with the configured account and open **Settings → User guide**. Then check **Explore Map** and the **MapDiff AI** browser lab. Leave `VALHALLA_URL` unset to use the default routing service. An empty assignment disables the default.

[Map data preparation](../apps/web/scripts/prepare-map.mjs) expands the bundled archive and prepares the worker and local layers. It runs automatically during the integrated launcher and production build.

## Add the services you need

- **Integrated development.** Stop the website-only process before reusing port 3000. Install the [companion dependencies](../products/README.md) and run `npm run dev`. The [local gateway](../scripts/README.md) serves mounted tools under `/local-tools/`. Root `npm ci` covers `apps/*` and `packages/*`. Products have their own installs.
- **Analysis.** Local development enables the menu by default. A production build needs `SHERPAI_ENABLE_ANALYSIS=1` or `NEXT_PUBLIC_ANALYSIS_TOOLS=1` and configured companion URLs. [Geo-Video](../products/vision/geo-video/README.md) runs on its own loopback origin. The integrated launcher uses uv to prepare missing runtime dependencies and downloads verified weights on the first run. Later runs reuse the installed files. Check terminal output for setup errors or port 8186 conflicts. With the website-only process, run `npm run dev:geo-video` in another terminal.
- **Gaming Simulation.** On a [prepared Mac](../products/simulation/gaming-simulation/README.md), the integrated launcher handles both **Play here** and **Launch Game**. With website-only Next.js, start `npm run dev -- --game-only --port 3267` in another terminal. A custom helper port also needs `SHERPAI_GAME_PORT` in the web environment. Keep both processes on loopback. Stop separately started services when done.
- **Ask SherpAI.** Set the server-only `OPENAI_API_KEY` for live answers. The [chat endpoint](API_REFERENCE.md#ask-sherpai) sends the question, recent turns and site reference material to an external model. Use synthetic questions for tests. Settings guides work without a key.
- **GeoData and MapDiff.** Follow [Mapping setup](DEPLOYMENT_GUIDE.md). The Data Ingestion Pipeline validates an upload before publication. Predictions create proposals that an operator reviews.
- **City inventory.** Set `MAP_DATABASE_URL` for [local PostGIS](../data-pipeline/README.md) or leave it empty for the bundled archive. Driving uses separate [versioned scene packs](REALWORLD_SIMULATION.md). With PostGIS, `MAP_RECORD_RUNS=1` enables run storage. Imagery verification needs `MAP_ENABLE_CV=1`, `MAP_MAPILLARY_TOKEN`, `MAP_DETECT_URL` and a [configured detector](../services/README.md).
- **Real Estate.** Use the [property setup](real-estate/README_REAL_ESTATE.md) with synthetic records. Enquiries require a private SQLite file at the absolute path in `SHERPAI_REAL_ESTATE_ENQUIRIES_DB`. A successful save records the contact details for manual follow-up.

## Run and verify

Run these in a separate shell with test-only credentials. The temporary account store keeps registration, quota and logout tests separate from your development login. Playwright starts the production build on loopback port 3001.

```sh
export SHERPAI_GATE_USER=ci_browser
export SHERPAI_GATE_PASSWORD="$(openssl rand -hex 24)"
export SHERPAI_GATE_SECRET="$(openssl rand -hex 32)"
export SHERPAI_ACCOUNTS_DATABASE_URL="" SHERPAI_PUBLIC_ORIGIN="" OPENAI_API_KEY=""
export SHERPAI_ACCOUNTS_DB="$(mktemp -d)/accounts.sqlite"
export SHERPAI_SIGNUP_MODE=open SHERPAI_ENABLE_ANALYSIS=1
export MAP_ENABLE_CV=0 MAP_RECORD_RUNS=0 MAP_DATABASE_URL=""
export SHERPAI_GEODATA_URL="" SHERPAI_MAPDIFF_URL="" SHERPAI_MAPPING_TOKEN=""
npm run docs:check
npm run lint --workspace=@sherpai/web -- --max-warnings=0
node --test apps/web/src/lib/*.test.mjs scripts/*.test.mjs
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e -- --workers=1
```

Use [the suite directory](../apps/web/tests/README.md) for focused checks. Run integration tests with [disposable mapping inputs](DEPLOYMENT_GUIDE.md) and isolated services. Each companion has its own tests. See [CI](../.github/workflows/ci.yml) for the matrix and [prior verification](TESTING_REPORT.md) for examples of what to report.

On macOS, the [package download test](../apps/web/tests/site/gaming-simulation.spec.ts) skips unless it has a fresh scratch directory. With the test settings above and a completed build, run it in isolation. The fixture uses a tiny empty ZIP. [Native game verification](../products/simulation/gaming-simulation/docs/release.md) needs a prepared Mac.

```sh
SHERPAI_GAME_DATA="$(mktemp -d /private/tmp/sherpai-game-qa.XXXXXXXX)" \
  npm run test:e2e -- tests/site/gaming-simulation.spec.ts --workers=1
```

## When you change a feature

1. Follow the route into the UI, data adapter and service. Add focused coverage to the matching suite. Keep public URLs and asset references stable when moving files.
2. Use comments for intent, units, timing, ownership and non-obvious recovery behavior. Prefer a small named function where a comment would just narrate the next statement. Document generated inputs at the generator.
3. Update [user workflows](USER_GUIDE.md), [developer behavior](SYSTEM_DESIGN.md), [source locations](CODEMAP.md) or [API contracts](API_REFERENCE.md) as appropriate. The [Settings pages](../apps/web/src/app/settings/[guide]/page.tsx) render the first two at build time. Ask SherpAI also reads the user guide at request time. Keep secrets, private records and personal file paths out of both.
4. For Settings, use one title, level-two headings for searchable sections and level-three headings for subsections. The [guide registry](../apps/web/src/lib/site-guides.mjs) defines the routes and heading IDs. Keep headings distinct after punctuation is removed. The renderer supports lists, tables, fenced code, inline code, bold text and links to HTTPS or site paths. Use repository-relative links in developer-only files.
5. Run `npm run docs:check`. It verifies local links, Settings sections, table shapes, code map paths, page routes and API methods. Check remote URLs, data freshness and rendered behavior separately.

## Publication and assets

- Update titles, project slugs and publication flags in [shared content](../packages/content/src/index.ts). Keep [case methods and sources](../apps/web/src/lib/case-studies.ts), the gallery and sitemap aligned.
- Login and Home share the [two-minute film player](../apps/web/src/components/site/launch-film.tsx). Follow the [render instructions](../marketing/physical-world/RENDER.md) to update the approved Web export and captions. Keep `physical-world.mp4`, `physical-world.vtt` and the poster in [public/film](../apps/web/public/film/) in sync with the edit. Check both entry points after building with `npm run test:e2e -- --workers=1 --grep 'captioned film|home film'`.
- For account artwork, review the [map exporter](../apps/web/scripts/export-account-map.py) before regenerating the bundled JSON. For Driving, use the [Blender guide](realworld-blender/README.md) and [rendering notes](architecture/REALWORLD_SIMULATION.md).
- Check the [shared design tokens](../packages/README.md), keyboard focus, reduced motion, narrow layouts and both themes. Build-time canonical metadata uses `NEXT_PUBLIC_SITE_URL` and `SITE_INDEXABLE`. Preview builds keep indexing disabled.
- Review the [security policy](../SECURITY.md), [storage and recovery notes](PLATFORM_REFERENCE.md) and [deployment checks](DEPLOYMENT_GUIDE.md#managed-deployment-verification) before releasing.

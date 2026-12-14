# SherpAI developer setup

Use the [code map](CODEMAP.md) to find files by URL, the [architecture guide](ARCHITECTURE.md) to trace requests and [system design](SYSTEM_DESIGN.md) for service boundaries. Work from the repository root unless a product guide says otherwise.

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

Run `npm run dev:site --workspace=@sherpai/web` and open [the login page](http://localhost:3000/login). The site, map, Settings guides and browser model lab are good first checks. Leave `VALHALLA_URL` unset to use the default routing service. An empty assignment in an older environment file disables the default.

[Map data preparation](../apps/web/scripts/prepare-map.mjs) expands the bundled archive and prepares the worker and local layers. It runs automatically during the integrated launcher and production build.

## Add the services you need

- For all mounted tools, install the [companion dependencies](../products/README.md) and start `npm run dev`. Use one launcher on each port. The [local gateway](../scripts/README.md) serves mounted tools under `/local-tools/`.
- For GeoData and MapDiff follow [Mapping setup](DEPLOYMENT_GUIDE.md). The Data Ingestion Pipeline validates an upload before publication. Predictions create proposals that an operator reviews.
- For city inventory work use [local PostGIS](../data-pipeline/README.md). The web host can also read the bundled archive without PostgreSQL. Offline Driving uses separate [versioned scene packs](REALWORLD_SIMULATION.md).
- For a new property feed or enquiry integration use [the Real Estate guide](real-estate/README_REAL_ESTATE.md) and synthetic records. The property workspace owns `POST /api/real-estate/enquiries`.

## Run and verify

Run these in a separate shell with test-only credentials. The temporary account store keeps registration, quota and logout tests separate from your development login. Playwright starts the production build on loopback port 3001.

```sh
export SHERPAI_GATE_USER=ci_browser
export SHERPAI_GATE_PASSWORD="$(openssl rand -hex 24)"
export SHERPAI_GATE_SECRET="$(openssl rand -hex 32)"
export SHERPAI_ACCOUNTS_DB="$(mktemp -d)/accounts.sqlite"
export SHERPAI_SIGNUP_MODE=open SHERPAI_ENABLE_ANALYSIS=1
export MAP_ENABLE_CV=0 MAP_RECORD_RUNS=0
npm run docs:check
npm run lint --workspace=@sherpai/web -- --max-warnings=0
node --test apps/web/src/lib/*.test.mjs scripts/*.test.mjs
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e -- --workers=1
```

Use [the suite directory](../apps/web/tests/README.md) for focused checks. Development settings can point to persistent databases. Run integration tests with [disposable mapping inputs](DEPLOYMENT_GUIDE.md) and isolated services. Each companion has its own tests. See [CI](../.github/workflows/ci.yml) for the matrix and [prior verification](TESTING_REPORT.md) for examples of what to report.

## When you change a feature

1. Follow the route into the UI, data adapter and service. Add focused coverage to the matching suite. Keep public URLs and asset references stable when moving files.
2. Use comments for intent, units, timing, ownership and non-obvious recovery behavior. Prefer a small named function where a comment would just narrate the next statement. Document generated inputs at the generator.
3. Update [user workflows](USER_GUIDE.md), [developer behavior](SYSTEM_DESIGN.md), [source locations](CODEMAP.md) or [API contracts](API_REFERENCE.md) as appropriate. The Settings renderer supports headings, lists, tables, fenced code, inline code, bold text and links to HTTPS or site paths. Use repository-relative links in developer-only files.
4. Run `npm run docs:check`. It verifies local file links and Markdown headings, in-app page links, source paths in the code map, page routes and exported handler methods. Check remote URLs, data freshness and rendered behavior separately.

## Publication and assets

- Update titles, project slugs and publication flags in [shared content](../packages/content/src/index.ts). Keep [case methods and sources](../apps/web/src/lib/case-studies.ts), the gallery and sitemap aligned.
- For account artwork, review the [map exporter](../apps/web/scripts/export-account-map.py) before regenerating the bundled JSON. For Driving, use the [Blender guide](realworld-blender/README.md) and [rendering notes](architecture/REALWORLD_SIMULATION.md).
- Check the [shared design tokens](../packages/README.md), keyboard focus, reduced motion, narrow layouts and both themes. Build-time canonical metadata uses `NEXT_PUBLIC_SITE_URL` and `SITE_INDEXABLE`. Preview builds keep indexing disabled.
- Review the [security policy](../SECURITY.md), [storage and recovery notes](PLATFORM_REFERENCE.md) and [deployment checks](DEPLOYMENT_GUIDE.md#managed-deployment-verification) before releasing.

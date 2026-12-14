# Web verification

Run from the repository root with Node 22.13+ and the [web environment](../../../docs/DEVELOPER_GUIDE.md) configured. Playwright starts a production server on `127.0.0.1:3001` and runs headless Chromium. Leave that port available. Use disposable credentials, a separate account database and synthetic data.

```sh
npx playwright install chromium
export SHERPAI_ENABLE_ANALYSIS=1
npm run build
npm run test:e2e -- --list
npm run test:e2e -- tests/explore/ --workers=1
```

Replace `tests/explore/` with any suite below. Omit the path to run all suites. Use one worker when comparing frame timing or exercising memory-heavy scenes.

| Suite | Coverage |
| --- | --- |
| [site](site/) | Login, registration, page layouts, accessibility, guide navigation, companion frames and handoffs between tools |
| [explore](explore/) | Map recovery, search, travel modes, survey, sensor geometry and route selection |
| [driving](driving/) | Scene inputs, routes, offline storage, actors, meshes, weather and rendering |
| [world](world/) | Embedded world, controls, saved location and fallback behavior |
| [real-estate](real-estate/) | City records, buildings, walk-throughs, licensed feeds and enquiries with synthetic inputs |
| [mapping](mapping/) | Gateway permissions, model lab, dataset processing, reviews and publishing |

[Playwright configuration](../playwright.config.ts) loads `apps/web/.env.local`, creates a temporary property snapshot, and runs [auth setup](auth.setup.ts) for signed-in specs. Login specs start signed out. Credentials and `.auth/` stay local. Shared JSON and test helpers belong in [fixtures](fixtures/).

Pure account, request and launcher tests run separately with `node --test apps/web/src/lib/*.test.mjs scripts/*.test.mjs`. Web type checking covers `src`. Run Playwright discovery as well after moving a spec or fixture.

## Integration tests

The default production server has no mounted satellite tool or private Mapping services. Check the skipped tests separately when changing these features.

- [Satellite capture](site/cv-satellite-capture.spec.ts) needs the integrated development server, a signed-in session on its origin and the mounted CV Scan Satellite app. A standalone iframe cannot exercise the gateway.
- [GeoData review](mapping/geodata-review.spec.ts) writes and publishes data. After the [Python and PostGIS setup](../../../docs/GEODATA_ENGINE.md#verification-and-measured-processing-cost) and a web build, run `products/geodata-engine/.venv/bin/python products/geodata-engine/scripts/test-postgis.py --web`. The runner starts a temporary cluster, accounts and service on isolated ports.
- [Mapping workflow](mapping/mapping-workflow.spec.ts) additionally needs the MapDiff service and both [annotated crosswalk examples](../../../docs/ML_TRAINING_GUIDE.md#inspect-and-replay-an-annotated-crosswalk). Configure the host for [separate services](../../../docs/DEPLOYMENT_GUIDE.md#2-set-the-application-environment) backed by disposable data. In a shell with the test account settings, point these variables to the generated directories.

```sh
export SHERPAI_MAPPING_E2E_ADDED="$PWD/products/mapdiff-ai/artifacts/oracle-added"
export SHERPAI_MAPPING_E2E_REMOVED="$PWD/products/mapdiff-ai/artifacts/oracle-removed"
npm run test:e2e -- tests/mapping/mapping-workflow.spec.ts --workers=1
```

The signed-in suites share one storage state file. Run separate Playwright commands in sequence to avoid replacing another run’s session. GeoData review and the Mapping workflow together can exceed the [16 writes per account per minute](../../../docs/API_REFERENCE.md). Give each run its own disposable account or wait a minute between them. If you see HTTP 429, follow the response’s `Retry-After` delay.

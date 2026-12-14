# SherpAI verification history

See the [test guide](../apps/web/tests/README.md) for suite names, setup and commands. These results describe local builds.

## December 13, 2026 · Repository reorganization

All 334 Playwright cases passed across the production run and targeted reruns. The initial run passed 322, skipped 11 that needed additional services and timed out opening one property tour.

- The tour test now waits for the panorama to load before switching rooms. It passed on the rebuilt site alongside the Settings guide checks.
- Both satellite capture cases passed against the integrated development server.
- The four service-dependent GeoData checks and five Mapping workflow cases passed with temporary databases, PySpark, the local MapDiff checkpoint and annotated vector fixtures. Running both suites on one account hit the gateway's per-minute write limit. The workflow passed on a fresh account with the same limits.

The production build, lint, TypeScript, 20 Node checks and 30 GeoData tests passed. The documentation check covered 117 guides, 21 page routes and 23 HTTP methods. It checks local references and route coverage. External services and deployed environments require separate verification.

## Earlier release snapshot

The local release checks ran against the production Next.js build and the integrated development launcher. Browser tests used headless Chromium and software WebGL where needed. Account enrollment, enquiries and mapping writes used disposable stores. The live lookups read public data.

### Workspace coverage

| Workspace | Exercised workflow | Data or service used |
| --- | --- | --- |
| Studio and accounts | Sign in, register, sign out, switch workspaces with the keyboard, open both Settings guides, and follow contents links | Isolated SQLite accounts and headless desktop and phone layouts |
| Explore Map and Navigation | First-click homepage launch, zoom and recovery, feature inspection, map survey, and route handling | Ann Arbor archive plus controlled routing cases |
| Driving Simulation | Default 2 km load, camera drag during playback, truck routing, traffic, graphics recovery, scene streaming, and Blender and Higgsfield materials | Bundled street assets, recorded geographic fixtures, and headless Three.js |
| World Simulation | Embedded world, workspace controls, and WebAssembly document policy | Bundled engine and browser tests |
| Real Estate | Search and inspect parcels, compare properties, save favorites, check optional listings and enquiries | Live City GIS public address lookup, synthetic provider snapshots, and a disposable enquiry store |
| Data Ingestion Pipeline (GeoData) | Validate and ingest, inspect quality and provenance, filter a map, compare versions, and restore a historical version | PySpark with isolated PostGIS and a restricted runtime role |
| MapDiff AI | Run trained comparison, inspect proposed changes, review publication, and open the published version in Driving Simulation | Local PyTorch checkpoint and registered TbV vector fixtures |
| A2 Building Footprints | Open the review workspace, check the API, and verify review and export logic | Isolated PostGIS backend suite and the mounted workspace |
| CV Scan Satellite | Real SAM 3 facade and aerial building inference, capture georeferencing and retry, and dated imagery while zooming | Local Apple GPU inference and controlled imagery fixtures |
| ThermalPredict AI | Local RGB-to-thermal inference and optional reference comparison | Local ThermalGen checkpoint |
| Traffic GeoAI | Open the coordinate and radius UI, reject invalid coordinates, and verify a successful radius query against a controlled response | Integrated gateway and a local OSM fixture |
| 3D Emission Map | Choose the United States, load all 50 state options, look up Michigan, and verify map and inventory requests for every state | Live Climate TRACE sample and automated all-state API fixtures |
| Autonomy Roadmate | Open the integrated planning map, assess a trip, and verify route explanation logic | Live public routing and companion tests |

### Reproduce the checks

The production browser run passed 182 cases. One driving test still counted requests from before the test changed its scene radius. Its corrected check verified that switching between Explore Map and Driving Simulation retained the loaded scene and passed on a focused rerun. The two tests that require the mounted CV companion skipped in the production run and passed against the integrated launcher.

- From the root, run `npm ci`, `npm run lint`, `npm run typecheck`, and `npm run build`. See the [developer guide](DEVELOPER_GUIDE.md#run-and-verify) for loopback account settings.
- Run `npm run test:e2e -- --workers=2`. Supply the two registered vector fixture directories and private mapping services to exercise the MapDiff publishing flow. The two mounted CV capture cases use the integrated development server, separate from the standalone production browser suite.
- Run the [GeoData PostGIS test runner](GEODATA_ENGINE.md#storage-and-verification), the MapDiff and mapping-contract Python tests, and the product-specific suites from the [companion index](../products/README.md). The scope of the live source and model checks is shown in the table.

The product suites passed 262 A2 backend and 189 frontend checks, 18 GeoData and 16 MapDiff and contract checks, and 392 NDC JavaScript and 51 FastAPI checks. One optional NDC JavaScript case skipped. CV Scan passed eight frontend and five backend checks, both mounted capture cases, and live model inference. ThermalPredict passed six frontend and four backend checks. Traffic GeoAI passed four frontend and two backend checks. Roadmate passed ten automated checks.

### Verification boundaries

The release verification covers local builds and services. Hosted deployments, private property providers, live Google Street View credentials, and field accuracy for model predictions need separate checks in the environment where they are used. Software WebGL tests confirm the interactions and geometry in the test scenes. Native GPU performance varies by device.

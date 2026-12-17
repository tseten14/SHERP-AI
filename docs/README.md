# SherpAI documentation

| I want to… | Start here |
| --- | --- |
| Watch the SHERP-AI launch film (2 min) | [Web MP4](../marketing/physical-world/exports/SHERP-AI-Web.mp4?raw=true) · [Short cuts, captions and production files](../marketing/physical-world/README.md) |
| Watch the Driving Simulation film (2 min) | [Mobile MP4](videos/SherpAI-Motion-Mobile.mp4?raw=true) · [4K MP4 with captions](videos/SherpAI-Motion-4K.mp4?raw=true) |
| Read the guides shown in Settings | [User guide](USER_GUIDE.md) · [Developer guide](SYSTEM_DESIGN.md) |
| Run the project and make a first change | [Developer setup](DEVELOPER_GUIDE.md) · [Find a file by URL](CODEMAP.md) |
| Improve simulation visuals, graphics, vehicle physics and performance | [Ann Arbor simulation prompt](prompts/ann-arbor-realism.md) · One-block Gaming pilot for Astra, with Driving, World and research-only options |
| Trace a request | [Architecture](ARCHITECTURE.md) · [System design](SYSTEM_DESIGN.md) · [HTTP endpoints](API_REFERENCE.md) |
| Change the UI | [Design system](FRONTEND_DESIGN_SYSTEM.md) · [Web package](../apps/web/README.md) |
| Configure a service | [Deployment](DEPLOYMENT_GUIDE.md) · [Data stores and recovery](PLATFORM_REFERENCE.md) · [Security](../SECURITY.md) |
| Check a release | [Test suites](../apps/web/tests/README.md) · [Verification history](TESTING_REPORT.md) |

## Feature guides

- [Explore Map and Navigation](MAP.md), [Ann Arbor data preparation](../data-pipeline/README.md) and [inventory files](../apps/web/map-data/README.md).
- [Driving and World Simulation](REALWORLD_SIMULATION.md), [driving behavior](DRIVING_INTELLIGENCE.md) and [rendering architecture](architecture/REALWORLD_SIMULATION.md).
- [Gaming Simulation on the Mac](../products/simulation/gaming-simulation/README.md), [local city installation](../products/simulation/gaming-simulation/docs/full-city.md), [Free Roam controls](../products/simulation/gaming-simulation/docs/free-roam.md) and [Munger–Hadley measurements](../products/simulation/gaming-simulation/docs/munger-benchmark.md).
- [Real Estate Explorer](real-estate/README_REAL_ESTATE.md) and [data sources](real-estate/DATA_SOURCES.md).
- [Data Ingestion Pipeline walkthrough](GEODATA_GUIDE.md), [GeoData internals](GEODATA_ENGINE.md) and [mapping architecture](architecture/GEODATA_MAPDIFF.md).
- [MapDiff AI](MAPDIFF_AI.md), [model training](ML_TRAINING_GUIDE.md) and [evaluation](MODEL_EVALUATION.md).
- [Products by type](../products/README.md): [vision](../products/vision/README.md), [climate](../products/climate/README.md), [mobility](../products/mobility/README.md), [simulation](../products/simulation/README.md) and [mapping](../products/mapping/README.md). Geo-Video setup is in [its README](../products/vision/geo-video/README.md) and the [recording workflow](../products/vision/geo-video/WORKBENCH.md).

## Keeping guides current

| When you change | Edit here | Check |
| --- | --- | --- |
| Buttons, workflows or visible limitations | [USER_GUIDE.md](USER_GUIDE.md) | Settings → User guide and the reference for Ask SherpAI |
| Runtime, service or setup requirements | [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) for the site, [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) for contributors | Settings → Developer guide and a fresh local setup |
| A page or HTTP handler | [CODEMAP.md](CODEMAP.md) and [API_REFERENCE.md](API_REFERENCE.md) | URL, method, permissions, input limits, errors and relevant tests |
| A deployment flag or data store | [Environment template](../apps/web/.env.example), [deployment guide](DEPLOYMENT_GUIDE.md) and [platform reference](PLATFORM_REFERENCE.md) | Local defaults, hosted behavior and who owns the data |
| The homepage film | [Production notes](../marketing/physical-world/PRODUCTION.md) and [render instructions](../marketing/physical-world/RENDER.md) | Picture, poster and timed captions on Home and sign-in |

Settings builds its two pages from the [guide registry](../apps/web/src/lib/site-guides.mjs). Keep examples free of credentials and private data. The chat endpoint includes the user guide in requests to OpenAI. See [writing for Settings](../apps/web/README.md#writing-for-settings) for formatting and [web verification](../apps/web/tests/README.md) for browser checks.

Use code comments for decisions that the next maintainer could easily miss. Explain which process owns a worker, why a check happens before a request, which units cross a boundary or when a cache becomes stale. Keep the explanation by the code it describes. Put setup steps and long examples in the linked guides.

Run `npm run docs:check` from the repository root. It checks local references, routes, API methods and the structure of both Settings guides. It does not visit external URLs. Rebuild the site before checking a production preview.

[Archived plans and audits](archive/README.md) describe earlier decisions. Dated benchmarks, screenshots, release reports and research notes record the build and dataset measured at the time. For current behavior, use the guides above.

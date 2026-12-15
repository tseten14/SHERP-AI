# SherpAI documentation

| I want to… | Start here |
| --- | --- |
| Watch the SHERP-AI launch film (2 min) | [Web MP4](../marketing/physical-world/exports/SHERP-AI-Web.mp4?raw=true) · [Short cuts, captions and production files](../marketing/physical-world/README.md) |
| Watch the Driving Simulation film (2 min) | [Mobile MP4](videos/SherpAI-Motion-Mobile.mp4?raw=true) · [4K MP4 with captions](videos/SherpAI-Motion-4K.mp4?raw=true) |
| Use a workspace | [User guide](USER_GUIDE.md) |
| Run the project and make a first change | [Developer setup](DEVELOPER_GUIDE.md) · [Find a file by URL](CODEMAP.md) |
| Trace a request | [Architecture](ARCHITECTURE.md) · [System design](SYSTEM_DESIGN.md) · [HTTP endpoints](API_REFERENCE.md) |
| Change the UI | [Design system](FRONTEND_DESIGN_SYSTEM.md) · [Web package](../apps/web/README.md) |
| Configure a service | [Deployment](DEPLOYMENT_GUIDE.md) · [Data stores and recovery](PLATFORM_REFERENCE.md) · [Security](../SECURITY.md) |
| Check a release | [Test suites](../apps/web/tests/README.md) · [Verification history](TESTING_REPORT.md) |

## Feature guides

- [Explore Map and Navigation](MAP.md), [Ann Arbor data preparation](../data-pipeline/README.md) and [inventory files](../apps/web/map-data/README.md).
- [Driving and World Simulation](REALWORLD_SIMULATION.md), [driving behavior](DRIVING_INTELLIGENCE.md) and [rendering architecture](architecture/REALWORLD_SIMULATION.md).
- [Real Estate Explorer](real-estate/README_REAL_ESTATE.md) and [data sources](real-estate/DATA_SOURCES.md).
- [Data Ingestion Pipeline walkthrough](GEODATA_GUIDE.md), [GeoData internals](GEODATA_ENGINE.md) and [mapping architecture](architecture/GEODATA_MAPDIFF.md).
- [MapDiff AI](MAPDIFF_AI.md), [model training](ML_TRAINING_GUIDE.md) and [evaluation](MODEL_EVALUATION.md).
- [Six companion apps](../products/README.md) with their individual launchers, models and test commands.

## Keeping guides current

Settings renders `USER_GUIDE.md` and `SYSTEM_DESIGN.md` at build time. Edit those sources when a workflow changes. Update `CODEMAP.md` for a page change and `API_REFERENCE.md` for a handler change. Run `npm run docs:check` from the repository root.

[Archived plans and audits](archive/README.md) describe earlier decisions. Dated benchmarks, screenshots, release reports and research notes record the build and dataset measured at the time. For current behavior, use the guides above.

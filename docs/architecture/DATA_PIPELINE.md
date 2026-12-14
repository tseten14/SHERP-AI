# Data pipeline

The [inventory pipeline](../../data-pipeline/README.md) builds city releases and offline assets. A [separate property importer](../../data-pipeline/real-estate/ingest.py) stages public records and licensed feeds. For user uploads, see the [Data Ingestion Pipeline](GEODATA_MAPDIFF.md).

## Inventory

Node scripts stage OpenStreetMap-derived Ann Arbor vectors, optional USGS lidar heights, and a PostGIS release. `npm run dev:local` starts that database. Without `MAP_DATABASE_URL`, the web app uses `apps/web/map-data` MBTiles and OpenFreeMap outside the archive.

Each published inventory row is expected to keep source, source id, license, confidence, and fetch time. See [../DATA_COVERAGE.md](../DATA_COVERAGE.md). Building height is a mix of OSM tags, lidar, level estimates, and area fallbacks. The UI must keep those classes separate.

```mermaid
flowchart LR
  OSM[OSM archive] --> Stage[height and inventory scripts]
  Lidar[USGS lidar when present] --> Stage
  Stage --> PG[PostGIS revision]
  Stage --> Archive[MBTiles]
  PG --> API["/api/map and /api/realworld"]
  Archive --> API
  API --> Map[Explore Map]
  API --> Sim[RealWorld worker]
```

## Imagery and models

Street and model scripts read local files and write gitignored caches.

| Script | Input | Output | May enter the sim |
| --- | --- | --- | --- |
| `street-imagery.py` | A photo folder | Overlap index | No |
| `depth-anything3.py` | Photos | NPZ, preview, optional GLB | Diagnostic images only |
| `sam3-depth.py` | One photo plus a depth NPZ | Semantic mask | Diagnostic image only |
| `florence2.py` | One photo | JSON caption, boxes, OCR | Notes text only |
| `triposr-asset.py` | One isolated object photo | GLB plus metadata `geographic_verified: false` | No |

Coordinate rule: attach a longitude and latitude only when the source file has that position. Do not invent a heading from two distant photos. Do not write a GeoJSON change to OSM from a model score.

KartaView listed nearby 2016–2018 sequences, but the image hosts did not return files during the last attempt. Mapillary was not queried. Google Street View is not a source.

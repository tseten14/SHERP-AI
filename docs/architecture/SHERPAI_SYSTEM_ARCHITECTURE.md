# SHERP-AI system architecture

This is the current platform, checked against the repository on 2026-11-30. It is not a rebuild plan. Older notes in [../ARCHITECTURE.md](../ARCHITECTURE.md) and [../REALWORLD_SIMULATION.md](../REALWORLD_SIMULATION.md) still describe the map and the first simulation checkpoint. Where they disagree with the code, the code wins.

## What exists

`apps/web` is a Next.js site. It owns the studio pages, Explore Map (`/map`, MapLibre), and RealWorld Simulation (`/maps/realworld-simulation`, Three.js WebGL2). Companion tools live in `products/` and open in iframes at `/tools/<id>`. `npm run dev` from the repository root or from `apps/web` starts Next.js and those companions through `scripts/dev-server.mjs`. `npm run dev:site` inside `apps/web` starts only the site.

There is no Cesium runtime. Streaming uses a local east-north-up frame, overlapping geographic windows, and a web worker. `apps/app` is a placeholder.

```mermaid
flowchart LR
  subgraph browser [Browser]
    Site[Studio pages]
    Map[Explore Map]
    Sim[RealWorld Three.js]
    Frames[Companion iframes]
  end
  subgraph next [apps/web]
    Routes[App Router]
    MapAPI["/api/map"]
    WorldAPI["/api/realworld"]
  end
  subgraph data [Local data]
    MBTiles[Ann Arbor MBTiles]
    PostGIS[Laptop PostGIS]
    Public[public/realworld assets]
  end
  subgraph products [products]
    A2[A2 footprints]
    CV[CV Scan]
    Thermal[ThermalPredict]
    Traffic[Traffic GeoAI]
    NDC[NDC]
    Roadmate[Autonomy Roadmate]
  end
  Site --> Routes
  Map --> MapAPI
  Sim --> WorldAPI
  MapAPI --> PostGIS
  MapAPI --> MBTiles
  WorldAPI --> Public
  Frames --> products
```

## Layers, as they are

| Layer | Current home | Status |
| --- | --- | --- |
| Geographic acquisition | `data-pipeline/*.ts`, OpenFreeMap, USGS 3DEP, NAIP crop, OSM via the archive | Working for Ann Arbor inventory. Street-photo coverage is one Commons pair. |
| AI infrastructure | Separate Python venvs under `data-pipeline/` and `products/a2-footprints/` | No shared registry, scheduler, or unload policy. |
| Spatial intelligence | A2 SAM 3 editor, CV Scan, offline DA3 and Florence scripts | Predictions stay in their own outputs. |
| 3D assets | Hand-placed GLBs in `apps/web/public/realworld/` plus worker-built map meshes | TripoSR is a local script, not an asset library. |
| Storage | PostGIS or MBTiles for vectors. Files for rasters, GLBs, and model caches. | No second database for AI. |
| Simulation | `apps/web/src/features/realworld/` | Live loop does not call Python. |
| Experience | Studio shell plus six iframes | Production hosts NDC. The other five analysis apps have no public embed URL in this repo. |

## Target, not yet built

AI stays offline. A later job writes a versioned cache. The simulation reads only files that have a provenance record and a validation status. Raw depth, captions, and generated meshes do not replace OSM roads or footprints.

```mermaid
flowchart TD
  Imagery[Licensed imagery plus CRS and date] --> Jobs[Offline jobs]
  Jobs --> SAM[SAM 3 masks]
  Jobs --> DA3[DA3 depth]
  Jobs --> Florence[Florence-2 notes]
  Jobs --> Tripo[TripoSR GLB when a photo is isolated]
  SAM --> Review[Human or dataset check]
  DA3 --> Review
  Florence --> Review
  Tripo --> Review
  Review --> Cache[Cached assets with status]
  OSM[OSM roads and footprints] --> Sim[RealWorld render and physics]
  DEM[3DEP or Terrarium] --> Sim
  Cache -->|validated only| Sim
```

## Classification

| Component | Class |
| --- | --- |
| Explore Map, Valhalla route proxy, RealWorld drive, truck, pedestrians | Fully implemented. Recent drive frame times were measured. |
| PostGIS inventory and MBTiles fallback | Implemented. Local DB is optional. |
| SAM 3 in A2, including `segment_street_classes` | Implemented. One Main Street run is verified. A second SAM service exists in CV Scan. |
| DA3-BASE offline exporter and diagnostic images | Implemented. The mesh is withheld from the road. |
| Florence-2 notes in the Layers menu | Implemented for one cached JSON file. The browser does not run the model. |
| TripoSR chair test and `triposr-asset.py` | Installed and tested once. Not integrated. |
| DINOv3 Satellite | Incompatible until Hugging Face grants access. Not in the repo. |
| Cesium, TRELLIS.2, VGGT | Not installed. Do not add them without a new decision. |
| Unified model orchestrator | Planned. |
| Citywide reconstruction | Blocked. No overlapping licensed street sequence is in the repo. |

## Highest-impact next change

Improve the mapped street surface while driving: asphalt scale, sidewalk joints, and curb contact with the shared terrain grid. That is visible on every downtown block. Another foundation model would not fix it. Do not put the withheld DA3 sheet or the TripoSR chair on the map.

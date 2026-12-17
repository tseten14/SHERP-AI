# Ann Arbor height and inventory pipeline

Use Node 26, PostgreSQL 17 with PostGIS, and GDAL. The local setup discovers Homebrew PostgreSQL 17 or uses `PG_BIN` to locate its tools. The height pipeline also uses `laspy[cli,lazrs]` 2.7.0 with `lazrs` 0.8.2. Martin 1.16.1 is available for inspecting the normalized tiles.

## Find a pipeline

| Output | Start here |
| --- | --- |
| Local database | [Cluster and roles](local-db.ts), [initial seed](seed-map-archive.ts) and [schema](seed-map-archive.sql) |
| Inventory release | [Archive reconstruction](archive-inventory.ts), [coverage](coverage-counts.ts), [validation](validate-render-inventory.sql) and [release selection](select-release.ts) |
| Elevation and buildings | [USGS input](usgs-ept.ts), [height estimates](lidar-heights.ts), [terrain tiles](terrain-package.py) and [roof evidence](building-evidence.py) |
| Streets and traffic | [Turn rules](ambient-turns.py), [traffic counts](ambient-volumes.py), [bridge inventory](ann-arbor-bridge-inventory.py) and [deck profiles](bridge-surveys.py) |
| Visual assets | [Aerial registration](driving-aerial.mjs), [surface samples](reality-capture.py), [skyline](skyline.py) and [web asset scripts](../apps/web/scripts/README.md) |
| Property data | [PySpark importer](real-estate/ingest.py) and [source preparation](../docs/real-estate/PROPERTY_DATA_GUIDE.md) |

For uploaded CSV and GeoJSON files, use the separate [GeoData service](../products/mapping/geodata-engine/README.md).

## Laptop database and app

```sh
npm run dev:local
```

The launcher binds the app to loopback and starts the checkout's PostGIS cluster. The cluster listens on a Unix socket under the owner-only `.local-db/` directory. The first startup seeds the complete bundled map inventory. Subsequent startup preserves the stored catalog, revisions, drive runs and CV observations. The generated `.local-db/.env` supplies separate connections for the pipeline owner, application and Martin read role.

`npm run db:start` starts the database alone. `npm run db:status` reports its status and `npm run db:stop` shuts it down. After building the web app, `npm run start:local` runs the production server against the same database. For ordinary Next.js startup, use the local `MAP_DATABASE_URL` from the generated file in `apps/web/.env.local`. The packaged MBTiles can serve the app when no database URL is configured.

## Stage an updated release

From the repository root, run the commands below. The web build prepares the expanded base archive. Use persistent scratch directories for `$LIDAR_CACHE` and `$OUTPUT_DIR`. The pipeline prints both revision IDs.

```sh
npm run build
node data-pipeline/usgs-ept.ts "$LIDAR_CACHE"
node --env-file=.local-db/.env data-pipeline/height-pilot.ts \
  apps/web/map-data/ann-arbor.mbtiles "$LIDAR_CACHE" "$OUTPUT_DIR"
node --env-file=.local-db/.env data-pipeline/archive-inventory.ts \
  apps/web/map-data/ann-arbor.mbtiles "$OUTPUT_DIR" "$HEIGHT_REVISION"
npm --prefix data-pipeline test
```

The pilot stages OSM building geometry reconstructed from zoom-16 fragments. It estimates heights with screened lidar roof returns and nearby bare-earth cells. The inventory stage carries those values forward by stable OSM ID. It normalizes archive features within the buffered extent into the catalog tables. The source archive is treated as read-only. For the local web app, the base inventory preserves the bundled sources and road geometry. Selecting a normalized revision built from the same archive makes its validated heights available to the existing tile endpoint by stable building ID.

Repeated staging with identical inputs returns the existing release and writes its manifest to the requested output directory. Extraction runs only when an eligible release needs fresh input. EPT downloads and LAZ conversion cache completed nodes. Failures surface as a nonzero exit and leave the selected revision available. Each release loads in one transaction, so rerunning an interrupted database write can start again from the cached inputs.

In a disposable PostgreSQL 17 benchmark, restaging the same Ann Arbor archive into a clean output directory took 3.868 seconds on `71d95ed` and 0.140 seconds after checking the release before extraction. The earlier run wrote an 81.4 MB GDAL extraction. Both runs returned the same manifest with 109,142 normalized objects. Database checksums matched for buildings, roads and points of interest. A streaming COPY prototype was slower on the full archive, so first-time staging continues to use batched inserts.

Fetch the City of Ann Arbor legal boundary as EPSG:4326 GeoJSON for the city-only coverage tabulation. The reporting script prints JSON, including the boundary checksum.

```sh
node --env-file=.local-db/.env data-pipeline/coverage-counts.ts \
  "$INVENTORY_REVISION" "$CITY_BOUNDARY"
```

## Preview the staged tiles

Validate the counts and example heights. Select the inventory revision to activate its heights in the local app. Martin is optional for inspecting the normalized tiles. Supply `MAP_TILE_DATABASE_URL` to its process from the generated dotenv file.

```sh
node --env-file=.local-db/.env data-pipeline/select-release.ts "$INVENTORY_REVISION"
MAP_TILE_DATABASE_URL="$(node --env-file=.local-db/.env -p 'process.env.MAP_TILE_DATABASE_URL')" \
  martin --config services/tiles/martin.yml
```

Inspect `/catalog`, `/ann-arbor-buildings/{z}/{x}/{y}` and `/ann-arbor-inventory/{z}/{x}/{y}` on port 3051. Both use MVT layer `objects`. The inventory uses zooms 15–19. Select a previous staged revision to switch back. Martin's pilot config disables its tile cache so revision changes are visible immediately.

## Back up or migrate later

Use PostgreSQL 17's `pg_dump -Fc` against the pipeline connection from `.local-db/.env`. A full database dump carries the source inventory, normalized schemas, active revision, and local trip and CV data. Restore into a new PostgreSQL database with PostGIS and create equivalent roles before granting permissions. The web app and pipeline use environment-based connections. [PostgreSQL pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)

See [coverage and limits](../docs/DATA_COVERAGE.md) and the [Stage 2 plan](../docs/archive/simulation/STAGE_2_PLAN.md).

## Depth Anything 3, offline

`depth-anything3.py` reconstructs a supplied street-photo set with `depth-anything/DA3-BASE` (Apache 2.0). `--metric` switches to `depth-anything/DA3METRIC-LARGE`, also Apache 2.0. The script does not download imagery and the simulation does not call it. The package requires Python 3.13 or older; this machine's `python3` is 3.14, so inference uses the Python 3.11 environment in `data-pipeline/.venv-da3`.

```sh
python3 data-pipeline/test_depth_anything3.py
data-pipeline/.venv-da3/bin/python data-pipeline/depth-anything3.py ./street-photos data-pipeline/da3-cache
```

`street-imagery.py` indexes a local photo directory. Consecutive camera positions more than 25 metres apart are not treated as overlapping. The two Commons Main Street frames are 152 metres apart, so they stay separate views. Mapillary was not queried because no access token is configured.

`--masks` takes a directory of SAM 3 label images named like the photos. Nonzero pixels, such as vehicles, are removed before meshing. Copy a checked `ground.glb` to `apps/web/public/realworld/da3-pilot/ground.glb` only after the photos and alignment have been reviewed. The comparison control stays off until that file exists. Exported depth is not survey elevation. On this Mac, `pycolmap` aborts the interpreter through a second OpenMP runtime, so that import is deferred until a COLMAP export is requested. `xformers` and Gaussian splatting are not installed; the network uses its PyTorch MLP.

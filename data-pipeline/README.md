# Ann Arbor height and inventory pipeline

Use the repository dependencies and Node 26, PostgreSQL 17 with PostGIS 3.6, and GDAL. The verified local setup used Martin 1.16.1 and `laspy[cli,lazrs]` 2.7.0 with `lazrs` 0.8.2. Put `ogr2ogr` and `laspy` on the command path. Start with a disposable PostGIS database. Copy `.env.example` to an ignored `.env` and set the writer and read-role connections there.

## Run the local release

Apply `catalog.sql` with the schema owner. Create an application-specific PostgreSQL login role for tiles and run `psql -v tile_role=ROLE -f services/tiles/read-role.sql` against the same database. Keep the schema outside any exposed Data API schema. If PostGIS lives in `extensions`, the tile role needs schema usage there.

From the repository root, run the commands below. The web build prepares the expanded base archive. Use persistent scratch directories for `$LIDAR_CACHE` and `$OUTPUT_DIR`. The pipeline prints both revision IDs.

```sh
npm run build
node data-pipeline/usgs-ept.ts "$LIDAR_CACHE"
node --env-file=data-pipeline/.env data-pipeline/height-pilot.ts \
  apps/web/map-data/ann-arbor.mbtiles "$LIDAR_CACHE" "$OUTPUT_DIR"
node --env-file=data-pipeline/.env data-pipeline/archive-inventory.ts \
  apps/web/map-data/ann-arbor.mbtiles "$OUTPUT_DIR" "$HEIGHT_REVISION"
npm --prefix data-pipeline test
```

The pilot stages OSM building geometry reconstructed from zoom-16 fragments. It estimates heights with screened lidar roof returns and nearby bare-earth cells. The inventory stage carries those values forward by stable OSM ID. It normalizes archive features within the buffered extent into the catalog tables. The source archive is treated as read-only. The web app continues to use its packaged archive for its default experience.

Repeated staging with identical inputs returns the existing release. EPT downloads and LAZ conversion cache completed nodes. Failures surface as a nonzero exit and leave the selected revision available. Each release loads in one transaction, so rerunning an interrupted database write can start again from the cached inputs.

Fetch the City of Ann Arbor legal boundary as EPSG:4326 GeoJSON for the city-only coverage tabulation. The reporting script prints JSON, including the boundary checksum.

```sh
node --env-file=data-pipeline/.env data-pipeline/coverage-counts.ts \
  "$INVENTORY_REVISION" "$CITY_BOUNDARY"
```

## Preview the staged tiles

Validate the counts and example heights. Select a revision in the test database, then start Martin with `MAP_TILE_DATABASE_URL` supplied to its process from the ignored dotenv file.

```sh
node --env-file=data-pipeline/.env data-pipeline/select-release.ts "$INVENTORY_REVISION"
martin --config services/tiles/martin.yml
```

Inspect `/catalog`, `/ann-arbor-buildings/{z}/{x}/{y}` and `/ann-arbor-inventory/{z}/{x}/{y}` on port 3051. Both use MVT layer `objects`. The inventory uses zooms 15–19. Select a previous staged revision to switch back. Martin's pilot config disables its tile cache so revision changes are visible immediately.

See [coverage and limits](../docs/DATA_COVERAGE.md) and the [Stage 2 plan](../docs/STAGE_2_PLAN.md) before enabling serving on a hosted environment.

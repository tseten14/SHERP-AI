# Optional map services

These services support the map inventory. The [Next.js handlers](../apps/web/src/app/api/map/) can serve the bundled inventory without running either service.

| Service | Entry point | Integration |
| --- | --- | --- |
| Map detector | [Python server](map-detect/server.py), [dependencies](map-detect/requirements.txt) | With PostGIS configured, set `MAP_ENABLE_CV=1`, `MAP_MAPILLARY_TOKEN` and `MAP_DETECT_URL=http://127.0.0.1:8047/api/detect` in the host. Set the same `MAP_DETECT_TOKEN` in both processes to authenticate requests. |
| Martin | [Tile configuration](tiles/martin.yml), [reader role](tiles/read-role.sql) | Loopback port 3051. `MAP_TILE_DATABASE_URL` connects the tile reader to the prepared PostGIS functions. See the [data pipeline](../data-pipeline/README.md). |

For the PySpark ingestion and MapDiff services use [Mapping setup](../docs/DEPLOYMENT_GUIDE.md). The [Analysis directory](../products/README.md) lists six mounted apps plus the separate [Geo-Video player](../products/vision/geo-video/README.md) on port 8186.

# SherpAI GeoData Engine

GeoData runs road map and spatial observation ingestion in PySpark and publishes validated results into the existing SherpAI PostGIS database. Operators can inspect source metadata, quality findings and immutable revisions in the GeoData Engine workspace. MapDiff reads the same snapshots and observations and stages change proposals for human review.

## Run locally

GeoData requires Python 3.10+, a JDK 17 or 21 and a PostGIS database. Install JDK 17 on macOS with `brew install openjdk@17`, then set `JAVA_HOME` to the JDK directory. PySpark 4.1.2 and OpenJDK 17 were verified locally. [Apache Spark runtime requirements](https://spark.apache.org/docs/4.1.4/index.html#downloading)

From the repository root, start the map database and create a Python environment.

```sh
npm run db:start
export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
python3 -m venv products/geodata-engine/.venv
source products/geodata-engine/.venv/bin/activate
python -m pip install -r products/geodata-engine/backend/requirements.txt
export MAP_PIPELINE_DATABASE_URL="$(sed -n 's/^MAP_PIPELINE_DATABASE_URL=//p' .local-db/.env)"
```

Create the product schema with the pipeline owner and grant data access to a dedicated app role. The following login role uses the local cluster's owner-only Unix socket. For a hosted deployment, configure the runtime role's authentication and credentials with the database operator.

```sh
psql "$MAP_PIPELINE_DATABASE_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
DO $role$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sherp_geodata_app') THEN
    CREATE ROLE sherp_geodata_app LOGIN;
  END IF;
END
$role$;
SQL
psql "$MAP_PIPELINE_DATABASE_URL" -X -v ON_ERROR_STOP=1 --single-transaction \
  -f products/geodata-engine/backend/schema.sql \
  -v runtime_role=sherp_geodata_app \
  -f products/geodata-engine/backend/runtime-role.sql
export SHERPAI_GEODATA_DATABASE_URL="${MAP_PIPELINE_DATABASE_URL/sherp_map_owner/sherp_geodata_app}"
export SHERPAI_MAPPING_TOKEN="$(openssl rand -hex 32)"
export PYTHONPATH="packages/mapping-contracts/python:products/geodata-engine/backend"
python -m uvicorn geodata_engine.api:app --host 127.0.0.1 --port 8767
```

Use the same bearer token in GeoData, MapDiff and the SherpAI server gateway. Keep it in a server environment variable. The first-party workspace uses the signed-in gateway session. For local operator calls, set the token in the terminal and check the service health endpoint. It reports the initialized Spark and PostGIS versions.

```sh
export GEODATA_ENDPOINT=http://127.0.0.1:8767/api/geodata/v1
curl --fail-with-body -H "Authorization: Bearer $SHERPAI_MAPPING_TOKEN" \
  "$GEODATA_ENDPOINT/health"
```

## Ingest both historical samples

The script reads the bundled sources and emits the exact ingestion request. It finds the expanded MBTiles archive or expands the bundled gzip into a temporary directory. Run these commands from the repository root.

```sh
for sample in roads bridges; do
  python products/geodata-engine/scripts/sample_ingestion.py "$sample" |
    curl --fail-with-body -H "Authorization: Bearer $SHERPAI_MAPPING_TOKEN" \
      -H 'Content-Type: application/json' --data-binary @- "$GEODATA_ENDPOINT/ingestions"
done
```

- **GeoJSON roads.** The downtown Ann Arbor window intersects 154 historical road centerlines in the bundled November 2026 OpenStreetMap archive. The generator retains OSM feature IDs and road tags and cites the original dataset timestamp and digest. A source lane-count tag remains an attribute. [Archive sources and terms](../apps/web/map-data/README.md) · [OpenStreetMap copyright and attribution](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- **Spatial CSV.** The bundled Federal Highway Administration 2025 National Bridge Inventory derivative provides 91 Ann Arbor area bridge and culvert locations. It preserves structure IDs, locations and reference attributes. The inventory year is part of provenance. The per-observation capture timestamp is unknown. [FHWA 2025 inventory files](https://www.fhwa.dot.gov/bridge/nbi/ascii2025.cfm)

Query the latest road snapshot or a spatial window.

```sh
curl --fail-with-body -H "Authorization: Bearer $SHERPAI_MAPPING_TOKEN" \
  "$GEODATA_ENDPOINT/maps/ann-arbor-osm-roads/snapshot"
curl --fail-with-body --get -H "Authorization: Bearer $SHERPAI_MAPPING_TOKEN" \
  --data-urlencode 'map_id=ann-arbor-osm-roads' \
  --data-urlencode 'bbox=-83.747,42.280,-83.746,42.282' \
  --data-urlencode 'feature_type=road' --data-urlencode 'limit=10' \
  "$GEODATA_ENDPOINT/features"
```

## Ingestion contracts

Submit an `application/json` request with `dataset_id`, `format`, `purpose`, `content` and `provenance`. Supply `map_id` to publish a map. For a subsequent import, supply its current `expected_version_id`. Source content is an inline UTF-8 string. The service accepts a source file up to 2,000,000 bytes and a JSON request up to 4,500,000 bytes.

| Format | Source contract |
| --- | --- |
| `geojson` | A FeatureCollection with stable feature IDs and `properties.feature_type`. Optional `source_crs` or supported legacy CRS name. |
| `csv` | Header with `id`, `feature_type`, and either `longitude,latitude` or `x,y`. Supply `source_crs` when using `x,y`. Other columns are string attributes. |

Feature types use lowercase letters, digits and underscores. GeoData accepts 2D points, lines and polygons, including multiple parts. It interprets EPSG:4326 input in longitude, latitude order and reprojects EPSG:3857 input with explicit XY order. The wire CRS is `OGC:CRS84`. Split geometries that cross the antimeridian before upload.

An optional `coverage` is `[west,south,east,north]` in the wire CRS. The pipeline checks containment of each feature. Published snapshots preserve declared coverage through reviews and rollback. Without a declaration, coverage is the extent of the stored features. Observations can include an ISO 8601 `captured_at` with timezone and a `quality` object with `registration_error_m` and `complete_feature_types`. A completeness declaration requires a declared coverage and a source-reported registration error. Only declare completeness when the source warrants absence inference. A complete observation can have zero detected features.

The pipeline checks missing geometry, invalid coordinates, CRS conflicts, invalid polygon topology, duplicate IDs, conflicting records, unsupported feature types and incomplete provenance. Optional `repair_invalid: true` applies polygon repair when it produces valid polygonal output and logs its result. It collapses identical repeated IDs and rejects a batch with conflicting IDs or invalid records. The quality report retains the first 100 issues and counts all errors. The input limit is 2,000 rows and 100,000 coordinate positions.

A submitted job returns HTTP 200 with `status` set to `completed` or `failed`. The failed result has a readable report and publishes no partial data. Syntactically invalid requests receive a validation response before an ingestion exists. Identical input bytes and metadata reproduce the original ingestion and result, including concurrent retries. Transport and database failures can be retried using the same request.

### PySpark execution

The GeoJSON and CSV adapters parse the bounded input and establish its source CRS and row order. PySpark distributes the rows to Python worker partitions. Each partition reuses a PROJ transformer and performs geometry, coverage and attribute checks. Spark shuffles validated rows by feature ID to consolidate duplicates and find conflicts across partitions. The driver orders the bounded results, applies the submission-wide coordinate budget and hands a validated batch to the PostGIS transaction.

One GeoData process owns a reusable local Spark driver. The default is two CPU threads and 1 GiB of driver memory, with Spark sockets bound to loopback and the Spark UI disabled. Set `SHERPAI_GEODATA_SPARK_THREADS` to an integer from 1 to 8 to change local parallelism. The service initializes the Spark gateway during startup and reuses it across requests. A missing or failing driver returns HTTP 503 with code `spark_unavailable`. Committed ingestion results remain retrievable by their existing IDs, and the same request may be retried after restoring Spark.

## API

All paths below begin with `/api/geodata/v1`. List responses contain `items`, `limit`, `offset` and `total`. The default page size is 100 and the maximum is 500. The API sends private, no-store cache policy.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/health` | PostGIS, GeoData schema and Spark readiness. Reports `etl_engine` and `spark_version`. |
| GET | `/datasets` | Dataset catalog with latest ingestion and source metadata. |
| GET, POST | `/ingestions` | Ingestion history or submission. |
| GET | `/ingestions/{id}` | Ingestion result, digest and quality findings. |
| GET | `/quality/reports` | Paginated quality reports. |
| GET | `/maps` | Current published map versions and coverage. |
| GET | `/maps/{id}/versions` | Immutable revision history with source and parent pointers. |
| GET | `/maps/{id}/snapshot` | Shared MapSnapshot. Pass `version_id` to pin it. |
| GET | `/maps/{id}/compare` | Feature ID changes between `before_version_id` and `after_version_id`. |
| GET | `/maps/{id}/history` | Versioned feature records for `feature_id`. |
| POST | `/maps/{id}/rollback` | New revision copied from `version_id`, conditional on `expected_version_id`. |
| GET | `/features` | Features for `map_id` with optional `version_id`, `bbox` and `feature_type` filters. |
| GET | `/observations` | Observation metadata. |
| GET | `/observations/{id}` | Shared ObservationPackage with its normalized features. |
| GET | `/proposals` | Proposals filtered by `map_id`, `map_version_id`, `observation_id` or `review_status`. |
| POST | `/proposals` | Atomic staging of up to 100 shared changes in `{"proposals":[...]}`. |
| POST | `/proposals/{id}/review` | Apply `{"decision":"accepted"}`, `rejected` or `flagged`. Returns proposal and resulting version ID. |

Proposal batches reference an existing observation and exact base version. Staging leaves the current map intact. Approval updates the proposal and publishes the new map head in the same transaction. Repeated approvals return the existing result. Acceptance of a proposal against an older map head returns HTTP 409. Rerun inference against the refreshed snapshot to evaluate the remaining changes. Rejection and flagging record review status without publishing revisions.

## Storage and verification

The `geodata` schema contains separate datasets, ingestions, maps, versions, observations, proposals and feature sets. A feature stores its normalized JSON geometry and a generated PostGIS geometry with SRID 4326. The GiST index serves exact `ST_Intersects` windows, including polygon holes. The runtime role can insert features and revisions and update only map head and proposal review fields. Ingestion digests, source names, source version, license and submitted quality are available through the API. Map versions preserve parent and operation references.

The current implementation uses bounded synchronous file ingestion and complete immutable map snapshots. Road direction and lane counts remain source attributes. Lane graph reconstruction, topology auditing beyond per-feature geometry, background ingestion, object storage and automatic source refresh are future work.

Verify against a disposable database with the same PySpark and Java runtime. PostgreSQL binaries and the PostGIS extension must be installed. Set `PG_BIN` when the tools are outside PATH and the supported Homebrew locations.

```sh
python -m pip install pytest httpx
python products/geodata-engine/scripts/test-postgis.py -q
```

The runner creates its own cluster and limited app role in a temporary directory. It starts on a private Unix socket and stops after running the Spark reprojection, historical data, ingestion, review, versioning and spatial query tests.

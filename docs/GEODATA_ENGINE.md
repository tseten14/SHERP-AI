# SherpAI Data Ingestion Pipeline

The Data Ingestion Pipeline helps map editors catch misplaced coordinates, invalid shapes and conflicting IDs before they publish. Preview a CSV or GeoJSON file, inspect the PySpark report and choose whether to publish a complete map or save observations separately. Download cleaned data before publishing, compare revisions or open a published overlay in Driving Simulation. The [bridge example](GEODATA_GUIDE.md#try-the-ann-arbor-bridge-example) lets operators clean 96 sample rows into 91 historical crossings without bringing their own file.

[User guide](GEODATA_GUIDE.md) · [Architecture and source files](architecture/GEODATA_MAPDIFF.md) · [Historical audit](GEODATA_AUDIT.md) · [MapDiff AI](MAPDIFF_AI.md)

## System and trust boundaries

```mermaid
flowchart LR
  Browser[Input / Processing / Results] --> Gateway[Next.js mapping gateway]
  Gateway --> API[GeoData FastAPI v1]
  API --> Driver[Local PySpark driver and Python workers]
  Driver --> API
  API --> Store[PostgisStore]
  Store --> DB[(PostgreSQL and PostGIS)]
  Gateway --> Diff[MapDiff]
  Diff -->|Pinned reads and pending proposals| API
  Simulation[Driving Simulation] -->|Pinned snapshot| Gateway
```

The signed-in route is `/tools/geodata-engine`. In the [mapping components](../apps/web/src/features/mapping/), `geodata-workspace.tsx` owns selection and paging, `geodata-ingest.tsx` freezes the form during review, `geodata-records.tsx` presents history and `feature-map.tsx` renders the map.

The [gateway](../apps/web/src/lib/mapping-gateway.ts) checks the session and allowed paths, bounds JSON bodies, restricts POST to same-origin operators and supplies the private bearer and actor. All signed-in readers share this catalog, including validation metadata. The configured gate user and accounts listed in `SHERPAI_MAPPING_OPERATORS` can write.

The service requires the bearer independently. Treat holders as trusted writers who can set the actor header. Keep the backend private and restrict database credentials. Never distribute the bearer to browsers. A missing forwarded actor defaults to service for legacy clients. Review confirmation is actor-bound. The same service trust model still permits direct v1 ingestion and review. There is no independent end-user role lookup in FastAPI.

## Review protocol

```mermaid
sequenceDiagram
  participant U as Operator
  participant G as Gateway
  participant A as GeoData
  participant S as Spark
  participant D as PostGIS
  U->>G: Validate source and destination
  G->>A: POST validations
  A->>S: Parsed source rows and CRS
  S-->>A: Validated rows and findings with source ordinals
  A->>A: Restore source order, apply coordinate limit and count results
  A->>D: Insert validation only
  A-->>G: Report, fingerprint, up to 25 features
  G-->>U: Review preview
  U->>G: Confirm reviewed ID and fingerprint
  G->>A: Reauthorize POST confirm
  A->>D: Read actor-owned review and check digest
  A->>D: Lock fingerprint, check prior result and head
  D-->>A: Commit ingestion and version or observation
  A-->>G: Existing or new ingestion receipt
  G-->>U: Receipt
```

```mermaid
flowchart LR
  Source --> Validate
  Validate -->|Errors| Failed
  Failed --> Edit
  Validate -->|No errors| Review
  Review -->|Download all clean rows| Export
  Review --> Edit
  Edit --> Validate
  Review --> Confirm
  Confirm -->|Head changed| Edit
  Confirm -->|Commit| Receipt
  Confirm -->|Response lost| Retry
  Retry --> Confirm
```

For direct calls, start the [standalone service](#standalone-geodata-service) and set `GEODATA_ENDPOINT` and `SHERPAI_MAPPING_TOKEN` in a second terminal. Validation takes the same body as ingestion. For updates, use the current `version_id` from `GET /maps` as `expected_version_id`. The example below creates a new map on a fresh database. Inspect the validation output before running the confirmation block.

```sh
review=$(python products/mapping/geodata-engine/scripts/sample_ingestion.py roads |
  curl -fsS -H "Authorization: Bearer $SHERPAI_MAPPING_TOKEN" -H 'Content-Type: application/json' --data-binary @- "$GEODATA_ENDPOINT/validations")
printf '%s' "$review" | python -m json.tool
```

```sh
run=$(printf '%s' "$review" | python -c 'import json,sys; print(json.load(sys.stdin)["id"])')
printf '%s' "$review" | python -c 'import json,sys; print(json.dumps({"fingerprint":json.load(sys.stdin)["fingerprint"]}))' |
  curl --fail-with-body -H "Authorization: Bearer $SHERPAI_MAPPING_TOKEN" -H 'Content-Type: application/json' --data-binary @- "$GEODATA_ENDPOINT/validations/$run/confirm"
```

Each validation gets a unique run ID. The ingestion fingerprint depends on the SHA-256 digest of the UTF-8 source and the canonical request metadata. Two attempts with identical inputs share a fingerprint. Omitted optional fields preserve earlier v1 fingerprints.

| Request | Behavior |
| --- | --- |
| `POST /validations` | Accepts optional `attribution`, `description` and `source_date` strings alongside provenance and a timezone-aware `captured_at` when known. Returns `ready` or `failed`, source digest, destination, geometry types, quality and matching `preview` and `rows` arrays. |
| `GET /validations` | Pages through summaries. A receipt can come from an equivalent prior submission because receipts match by fingerprint. |
| `POST /validations/{id}/export` | Takes the fingerprint and returns all normalized features from the operator's ready review. Maps and observations stay unchanged. |
| `POST /validations/{id}/confirm` | Takes the fingerprint, checks the operator and stored request, rejects failed reviews and publishes the stored rows without rerunning Spark. The API cannot verify whether the operator inspected the preview. |

Reapply schema.sql and runtime-role.sql together before upgrading an existing installation. The additive geodata.validations table stores actor, timestamp, ingestion ID and JSONB request, normalized items with source ordinals, and summary. Its index orders history. Only SELECT and INSERT are granted to the app. Validation saves raw input including failed submissions indefinitely. Restrict database access and plan retention, backups and disk capacity before production. No source paths or uploaded executable files are used. No automatic pruning or distributed job queue exists.

An advisory transaction lock serializes retries of the same fingerprint. A second receipt lookup under lock handles races. The map row is locked before comparing its head, including during first creation. Feature set, generated spatial records, version, head and ingestion receipt commit together. Observations use the same receipt mechanism without a map update. Version ingestion_id links to dataset, digest and quality. Rollback copies the target into a fresh set, records restored_from_version_id and parents it to the previous head. An immediate retry returns the same restoration while that head remains current. Approval and restore create separate version events. Historical snapshots remain queryable.

GET features accepts exact feature_id in addition to the spatial filters. Explore requests 500 rows per page or 100 in bounds. Selectors show the latest 500 maps and versions. Earlier comparison context is limited to 500 features. GET compare adds counts across both full versions. include_geometry=true adds changed geometry to each paged result, taking the earlier geometry for removals. The default items remain compatible. A full join matches IDs, JSONB and type changes count, and ST_Equals handles equivalent shapes. For lines, ordered binary parts after zero-tolerance simplification preserve direction while ignoring multipart order. This is exact comparison without a positional noise tolerance.

MapDiff fetches a pinned MapSnapshot and ObservationPackage, stages evidence and leaves approval to the reviewer. The gateway does not expose proposal staging to browsers. Recompute after a stale approval. Driving Simulation receives geodataMap, geodataVersion and optionally geodataAt from simulationLink. The existing realworld/geodata-overlay consumer requests the exact version and projects its CRS84 geometry for display. A missing map or version returns 404. No simulation changes are required.

## Run locally

For both workspaces, follow the [integrated setup](DEPLOYMENT_GUIDE.md#use-the-integrated-local-launcher). From the repository root, `npm run dev` provisions the local schema and starts both services when their URLs are unset. To connect to separately managed services, set `SHERPAI_GEODATA_URL`, `SHERPAI_MAPDIFF_URL` and the shared `SHERPAI_MAPPING_TOKEN` on the server.

### Standalone GeoData service

Use the following steps to run GeoData independently on port 8767. GeoData requires Python 3.10+, a JDK 17 or 21 and a PostGIS database. Install JDK 17 on macOS with `brew install openjdk@17`, then set `JAVA_HOME` to the JDK directory. PySpark 4.1.2 and OpenJDK 17 were verified locally. [Apache Spark runtime requirements](https://spark.apache.org/docs/4.1.4/index.html#downloading)

From the repository root, start the map database and create a Python environment.

```sh
npm run db:start
export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
python3 -m venv products/mapping/geodata-engine/.venv
source products/mapping/geodata-engine/.venv/bin/activate
python -m pip install -r products/mapping/geodata-engine/backend/requirements.txt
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
  -f products/mapping/geodata-engine/backend/schema.sql \
  -v runtime_role=sherp_geodata_app \
  -f products/mapping/geodata-engine/backend/runtime-role.sql
export SHERPAI_GEODATA_DATABASE_URL="${MAP_PIPELINE_DATABASE_URL/sherp_map_owner/sherp_geodata_app}"
export SHERPAI_MAPPING_TOKEN="$(openssl rand -hex 32)"
export PYTHONPATH="packages/mapping-contracts/python:products/mapping/geodata-engine/backend"
python -m uvicorn geodata_engine.api:app --host 127.0.0.1 --port 8767
```

Use the same bearer token in GeoData, MapDiff and the SherpAI server gateway. Keep it in a server environment variable. The first-party workspace uses the signed-in gateway session. For local operator calls, set the token in the terminal and check the service health endpoint. It reports the initialized Spark and PostGIS versions.

```sh
export GEODATA_ENDPOINT=http://127.0.0.1:8767/api/geodata/v1
curl --fail-with-body -H "Authorization: Bearer $SHERPAI_MAPPING_TOKEN" \
  "$GEODATA_ENDPOINT/health"
```

## Ingest both historical samples

These legacy commands immediately publish or save. Use the review protocol above to preview first. The script reads the bundled sources and emits the exact ingestion request. It finds the expanded MBTiles archive or expands the bundled gzip into a temporary directory. Run these commands from the repository root.

```sh
for sample in roads bridges; do
  python products/mapping/geodata-engine/scripts/sample_ingestion.py "$sample" |
    curl --fail-with-body -H "Authorization: Bearer $SHERPAI_MAPPING_TOKEN" \
      -H 'Content-Type: application/json' --data-binary @- "$GEODATA_ENDPOINT/ingestions"
done
```

- **GeoJSON roads.** The downtown Ann Arbor window intersects 154 historical road centerlines in the bundled November 2026 OpenStreetMap archive. The generator retains OSM feature IDs and road tags and cites the original dataset timestamp and digest. A source lane-count tag remains an attribute. [Archive sources and terms](../apps/web/map-data/README.md) · [OpenStreetMap copyright and attribution](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- **Spatial CSV.** The bundled Federal Highway Administration 2025 National Bridge Inventory derivative provides 91 Ann Arbor area bridge and culvert locations. The practice CSV adds five duplicates and five rows with formatting problems using the shared [example edits](../apps/web/map-data/bridge-cleanup-example.json). The cleaned output preserves all 91 structure IDs, locations and reference attributes. The inventory year is part of provenance. The per-observation capture timestamp is unknown. [FHWA 2025 inventory files](https://www.fhwa.dot.gov/bridge/nbi/ascii2025.cfm)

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

The form enables `clean_csv` on CSV uploads by default. API clients opt in by setting it to true. PySpark trims surrounding whitespace on CSV cells and lowercases feature types before duplicate comparison. Each retained changed row counts once toward `repaired_count` with a `csv_normalized` finding. Matching duplicates only count toward `duplicate_count`. The cleanup flag participates in the request fingerprint when enabled. Existing requests and reviews keep their identity.

Feature types use lowercase letters, digits and underscores. GeoData accepts 2D points, lines and polygons, including multiple parts. It interprets EPSG:4326 input in longitude, latitude order and reprojects EPSG:3857 input with explicit XY order. The wire CRS is `OGC:CRS84`. Split geometries that cross the antimeridian before upload.

An optional `coverage` is `[west,south,east,north]` in the wire CRS. The pipeline checks containment of each feature. Published snapshots preserve declared coverage through reviews and rollback. Without a declaration, coverage is the extent of the stored features. Observations can include an ISO 8601 `captured_at` with timezone and a `quality` object with `registration_error_m` and `complete_feature_types`. A completeness declaration requires a declared coverage and a source-reported registration error. Only declare completeness when the source warrants absence inference. A complete observation can have zero detected features.

The pipeline checks missing geometry, invalid coordinates, CRS conflicts, invalid polygon topology, duplicate IDs, conflicting records, unsupported feature types and incomplete provenance. Optional `repair_invalid: true` applies polygon repair when it produces valid polygonal output and logs its result. It collapses identical repeated IDs and rejects a batch with conflicting IDs or invalid records. The quality report counts all issues and retains up to 100, giving blocking errors priority over warnings. The input limit is 2,000 rows and 100,000 coordinate positions.

A submitted job returns HTTP 200 with `status` set to `completed` or `failed`. The failed result has a readable report and publishes no partial data. Syntactically invalid requests receive a validation response before an ingestion exists. Identical input bytes and metadata reproduce the original ingestion and result, including concurrent retries. Transport and database failures can be retried using the same request.

### PySpark execution

The CSV and GeoJSON adapters parse the bounded input, establish the coordinate system and assign source ordinals. The driver assigns distinct trimmed IDs to buckets in round-robin order. Numeric GeoJSON IDs match their text equivalents. String IDs keep leading zeros. Each ID stays in one bucket in source order. A file dominated by one ID can use only one worker for that group.

PySpark distributes the buckets in one RDD job. Each partition reuses a PROJ transformer, validates coordinates, geometry, coverage and attributes, and compares repeated IDs with the first valid row. Only repeated IDs need canonical JSON comparison. The findings include the original row number. Invalid rows cannot claim an ID. This avoids shuffling entire geometries through a SQL window.

The driver collects the bounded results, restores source order and applies the submission-wide coordinate budget before counting final outcomes. Review stores the normalized features, source ordinals and profile. Confirmation streams the reviewed rows into PostGIS with COPY in the same transaction as the revision or observation and receipt. PostGIS still checks spatial validity. A failed transaction leaves no partial publication. The upload, review and transaction remain bounded in memory. Large files need a separate ingestion design.

One GeoData process owns a reusable local Spark driver. The default is two CPU threads and 1 GiB of driver memory, with Spark sockets bound to loopback and the Spark UI disabled. Set `SHERPAI_GEODATA_SPARK_THREADS` to an integer from 1 to 8 to change local parallelism. The service initializes the Spark gateway during startup and reuses it across requests. Health checks run a one-row CSV cleanup through a Python worker. The local development launcher reloads the service when the ingestion code or shared Python contracts change.

If Spark fails, health checks and direct ingestion return HTTP 503 with `spark_unavailable`. Reviewed validation can still save a failed report. Previously committed receipts and stored ready reviews remain available. See [diagnostics](#diagnostics-and-limits) before retrying.

## API

All paths below begin with `/api/geodata/v1`. List responses contain `items`, `limit`, `offset` and `total`. The default page size is 100 and the maximum is 500. The API sends private, no-store cache policy.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/health` | PostGIS, GeoData schema and Spark readiness. Reports `etl_engine` and `spark_version`. |
| GET | `/datasets` | Dataset catalog with latest ingestion and source metadata. |
| GET, POST | `/validations` | Review history or validation of a new source. |
| POST | `/validations/{id}/export` | All cleaned features from the operator's ready review. Requires the fingerprint. |
| POST | `/validations/{id}/confirm` | Save an observation or publish a version from the operator's ready review. Requires the fingerprint. |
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

The `geodata` schema contains separate datasets, ingestions, maps, versions, observations, proposals and feature sets. A feature stores its normalized JSON geometry and a generated PostGIS geometry with SRID 4326. The GiST index serves exact `ST_Intersects` windows, including polygon holes. The version comparison query shares its feature join and change classification across totals and paginated results. Exact geometry matches skip PostGIS topology and line-direction checks. The runtime role can insert features and revisions and update only map head and proposal review fields. Ingestion digests, source names, source version, license and submitted quality are available through the API. Map versions preserve parent and operation references.

The current implementation uses bounded synchronous file ingestion and complete immutable map snapshots. Road direction and lane counts remain source attributes. Lane graph reconstruction, topology auditing beyond per-feature geometry, background ingestion, object storage and automatic source refresh are future work.

Verify against a disposable database with the same PySpark and Java runtime. PostgreSQL binaries and the PostGIS extension must be installed. Set `PG_BIN` when the tools are outside PATH and the supported Homebrew locations.

```sh
python -m pip install pytest httpx
python products/mapping/geodata-engine/scripts/test-postgis.py -q
```

The runner creates its own cluster and limited app role in a temporary directory. It starts on a private Unix socket and stops after running the Spark reprojection, historical data, ingestion, review, versioning and spatial query tests.

## Diagnostics and limits

Quality totals satisfy input = valid + duplicate + rejected for the counted batch. Duplicates count identical extra rows. Conflicts count as rejected. Repaired is a subset of valid. Each finding includes its severity, code, message, correction and available ID or source ordinal. The total includes batch warnings and errors outside the 100 displayed findings. Some malformed documents fail before counting any records. Over-limit CSV parsing stops at 2,001 rows.

CSV cleanup uses rule revision 4. Both revisions 3 and 4 report final categories after the global position limit. Its profile includes positions checked, the valid feature extent, geometry counts and the ten most common feature types. The extent describes valid geometry. Survey coverage is a separate declaration. `parse_ms` includes initial metadata checks. `transform_ms` includes routing, Spark execution and result transfer. `pipeline_ms` also includes ordered assembly. `duration_ms` covers validation including time waiting for the driver. Successful ingestion receipts separately report `load_ms` from dataset insertion through the map or observation writes, before the receipt insert and final commit. Older reports may lack these fields.

- 401 or 403 signals a missing session, incorrect private token, failed origin check or insufficient access. Keep credentials out of diagnostics.
- 409 means review identity or head conflict. Refresh and validate the intended replacement again. For ambiguous network failures first retry the exact confirmation or look up the matching receipt in History.
- 413 or 422 indicates request size, syntax or schema errors. Fix the request. These can occur before a run exists.
- For a Spark failure, check Java, Python worker imports and service startup, then restart the process if the driver died. Reviewed validation records a failed report when storage works. Legacy ingestion returns 503. For storage failures check PostGIS, runtime grants and migration state. Transactions roll back. Outages can prevent writing any report. The gateway timeout is 35 seconds and import requests have a 40-second client deadline.

### Verification and measured processing cost

After dependency installation, with Java and the project Python environment active, use the commands below. The web runner starts a disposable database, Uvicorn, temporary local accounts and a headless Playwright server with isolated ports. Install the project's Playwright Chromium binary first. For MapDiff tests install the additional product requirements in a compatible environment. The integration test uses synthetic vectors and deterministic test scores. The optional TbV test requires a separate verified subset.

```sh
npm run build
npm run typecheck --workspace=@sherpai/web
npm run lint
python products/mapping/geodata-engine/scripts/test-postgis.py -q
python products/mapping/geodata-engine/scripts/test-postgis.py --web
PYTHONPATH=packages/mapping-contracts/python:products/mapping/geodata-engine/backend python products/mapping/geodata-engine/scripts/benchmark_ingestion.py
PYTHONPATH=packages/mapping-contracts/python:products/mapping/mapdiff-ai python -m pytest -q -rs packages/mapping-contracts/python products/mapping/mapdiff-ai/tests
git diff --check
```

### Historical DataFrame benchmark

The following tables record earlier processing revisions. Run `benchmark_ingestion.py` above for timings on your current checkout. The [current implementation](#pyspark-execution) uses a single RDD job.

Single local process measurements on Darwin arm64, Python 3.14, JDK 17, PySpark 4.1.2, two partitions. Baseline 35adbbd and DataFrame implementation each ran the following sequence once. Each generated CSV used header id,feature_type,longitude,latitude and zero-based IDs followed by bridge,-83,42 with LF endings. Times cover process(request), including initial JVM startup on the first call. Peak RSS is cumulative Python driver memory from getrusage in bytes, excluding JVM and workers. Batch includes ordered iteration. These are small point batches near the row limit only.

| Rows | Bytes | Baseline ms | DataFrame ms | Parse / validate / batch ms | Baseline / new peak RSS |
|---|---|---|---|---|---|
| 10 cold | 195 | 3234 | 4875 | 0 / 3433 / 110 | 116555776 / 147750912 |
| 10 warm | 195 | 59 | 210 | 0 / 154 / 55 | 116654080 / 148062208 |
| 500 | 8925 | 69 | 206 | 0 / 149 / 55 | 117833728 / 149225472 |
| 2000 | 36925 | 122 | 218 | 1 / 156 / 60 | 122486784 / 153468928 |

The DataFrame implementation used more time and memory here. It adds distributed category aggregation and deterministic typed processing. The bounded source, normalized transaction batch and stored review still consume driver memory. These results do not establish large-file throughput, end-to-end publication latency or concurrent service capacity.

### Local PySpark validation benchmark

On the same machine with Python 3.14, OpenJDK 17, PySpark 4.1.2 and two local threads, the benchmark ran the bridge inventory once after driver initialization, then discarded the first run of each case and took the median of five warm validations. The first inventory run dropped from 2,731 ms to 773 ms. These measurements exclude web requests and PostGIS writes.

| Input | Rows | d151fd0 | Rule revision 3 |
| --- | ---: | ---: | ---: |
| Single CSV point | 1 | 73 ms | 15 ms |
| FHWA bridges and culverts | 91 | 64 ms | 15 ms |
| Downtown road lines | 154 | 61 ms | 18 ms |
| Synthetic CSV points | 2,000 | 90 ms | 42 ms |

A second run of the new pipeline measured 18, 19, 21 and 44 ms respectively. Expect variation with load and worker startup. These timings apply to local, bounded uploads.

### Earlier engineering branch comparison

The same CSV generator, 2 partitions, PySpark 4.1.2, JDK 17 and Python 3.14 were used to compare `71d95ed` with the single-pass driver aggregation. Each local process ran a cold 10-row batch followed by 12 warm batches of each size. The small sample makes p95 and p99 equal to the maximum. Values are milliseconds.

| Rows | p50 before | p50 after | p95 before | p95 after |
| --- | ---: | ---: | ---: | ---: |
| 10 | 136.967 | 98.678 | 234.465 | 156.951 |
| 500 | 132.688 | 91.920 | 145.709 | 112.306 |
| 2,000 | 147.124 | 131.602 | 176.973 | 149.119 |

The first cold batch took 5.68 and 5.81 seconds. Cumulative Python driver peak RSS reached 155.37 and 156.47 MB. This revision introduced a linear pass with O(n) bounded slots on the driver. Spark still ordered rows within each feature-ID group at that time. Regression checks cover matching category counts across partitions, source ordering, coordinate limits and empty observations.

A disposable PostgreSQL 17 cluster compared two versions of 2,000 synthetic 50-vertex road lines with 20 property edits. Sixty timed store calls included connection setup and alternated requests with and without geometry. The p50, p95 and p99 changed from 110.143, 117.601 and 135.374 ms to 23.244, 26.238 and 29.565 ms. A separate `EXPLAIN (ANALYZE, BUFFERS)` run showed two feature hash joins and 1,980 line-direction checks per baseline query. The new plan used one feature hash join and skipped those checks on the unchanged lines. Both implementations visit each feature, and the optimized query keeps classified rows available until counts and the requested page are read. Test coverage includes reordered polygon rings, reversed lines, added and removed features, geometry selection and offsets beyond the result set. The road fixture favors snapshots with substantial unchanged geometry. [PostgreSQL CTE materialization](https://www.postgresql.org/docs/17/queries-with.html#QUERIES-WITH-CTE-MATERIALIZATION)

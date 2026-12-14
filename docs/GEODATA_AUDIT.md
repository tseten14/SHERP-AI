# Historical GeoData implementation audit

These findings describe revision `35adbbd`, before the review workflow and the current PySpark implementation. At that revision, `npm run build` succeeded and the disposable PostGIS suite passed 18 tests. For the running system, see the [pipeline guide](GEODATA_ENGINE.md) and [mapping architecture](architecture/GEODATA_MAPDIFF.md).

| Flow | Original implementation and risk | Proposed change and verification target |
|---|---|---|
| Import and provenance | geodata-ingest posts inline CSV or GeoJSON with source and license directly to ingest, asks for head ID | Separate review and confirmation, test no writes before confirmation and stale updates |
| Validation and processing | ingestion.py parses in memory then spark.py serializes local RDD jobs, partition transformers and groupByKey collect every result. Capped issues lose warning totals | Typed DataFrame, bounded iteration, partition parity and limits |
| Catalog and runs | geodata-records pages datasets, ingestions and JSON quality in PostGIS, no draft history | Persist reviews and check failure history |
| Map | geodata-workspace fetches pinned snapshots, features uses indexed ST_Intersects, feature-map renders without inspection | Click and keyboard inspection, viewport and exact window tests |
| Compare | FULL JOIN with ST_OrderingEquals flags ring rotation | Normalize polygon order, preserve line direction, test counts |
| Restore | rollback locks head and copies feature set. Immediate UI action | Confirm target and parent, verify immutable history |
| MapDiff | stage and review validate evidence and lock proposals, acceptance publishes a new version | Retain human review, run stale and repeated approval tests |
| Simulation | realworld/geodata-overlay reads pinned snapshot into local geometry | Preserve contract, verify historical retrieval |
| Security and reliability | Signed gateway restricts writes and forwards private bearer. Service token grants full access. Advisory and row locks protect retries but client can time out | Restrict review confirmation to actor, test denied writes, rollback on fault and concurrent retry |

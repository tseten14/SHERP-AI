# GeoData service

GeoData powers the **Data Ingestion Pipeline** at `/tools/geodata-engine`. Use the [integrated setup](../../../../../../docs/DEPLOYMENT_GUIDE.md) to start PySpark and PostGIS. Try the [bridge example](../../docs/GEODATA_GUIDE.md#try-the-ann-arbor-bridge-example) to compare input rows, corrections and clean downloads.

| Task | Source |
| --- | --- |
| Trace an upload | [Web form](../../../../../apps/web/src/features/mapping/geodata-ingest.tsx) → [gateway](../../apps/web/src/lib/mapping-gateway.ts) → [FastAPI](backend/geodata_engine/api.py) |
| Change validation | [Normalization](backend/geodata_engine/ingestion.py), [Spark execution](backend/geodata_engine/spark.py) and [unit tests](backend/tests/) |
| Inspect versioning | [PostGIS store](backend/geodata_engine/store.py) and [shared contracts](../../../packages/mapping-contracts/python/sherpai_mapping_contracts.py) |
| Verify integration | [Service checks](../../docs/GEODATA_ENGINE.md#verification-and-measured-processing-cost), [PostGIS runner](scripts/test-postgis.py) and [browser suite](../../apps/web/tests/mapping/) |

Validation records, published maps, observations and proposals have separate lifecycles. [MapDiff](../mapdiff-ai/README.md) proposes edits. GeoData handles review decisions and publication. See the [architecture guide](../../docs/architecture/GEODATA_MAPDIFF.md).

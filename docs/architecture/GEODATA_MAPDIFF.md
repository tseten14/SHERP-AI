# SherpAI Data Ingestion Pipeline and MapDiff AI architecture

The [Data Ingestion Pipeline](../GEODATA_GUIDE.md) validates a location file, then lets an operator publish a map version or save an observation. [MapDiff AI](../MAPDIFF_AI.md) compares the two and proposes changes for review. GeoData is the internal name for the ingestion and versioning service.

## Where to make a change

| Area | Start here |
| --- | --- |
| Workspace UI | [Mapping components](../../apps/web/src/features/mapping/) contain `geodata-workspace.tsx` for `/tools/geodata-engine` and `mapdiff-workspace.tsx` for `/tools/mapdiff-ai`. Both use `data.ts` for browser requests and response types. |
| API access | The [Next.js gateway](../../apps/web/src/lib/mapping-gateway.ts) checks the session, allowed paths, operator permissions and request size. It supplies the actor and private service token. |
| Shared formats | [Python contracts](../../packages/mapping-contracts/python/sherpai_mapping_contracts.py) define snapshots, observations and proposals in longitude–latitude order. Check the corresponding types in [data.ts](../../apps/web/src/features/mapping/data.ts) when changing a field. |
| Import and versioning | In [GeoData](../../products/mapping/geodata-engine/backend/geodata_engine/), `api.py` exposes the endpoints, `ingestion.py` validates rows, `spark.py` manages the driver and `store.py` owns transactions against the [PostGIS schema](../../products/mapping/geodata-engine/backend/schema.sql). |
| Comparison | In [MapDiff](../../products/mapping/mapdiff-ai/mapdiff_ai/), `geometry.py` associates features, `model.py` defines the classifier and `predict.py` checks the evidence for each proposed change. `api.py` talks to GeoData and `jobs.py` manages the local prediction queue. |
| Local startup | Follow the [integrated setup](../DEPLOYMENT_GUIDE.md#use-the-integrated-local-launcher). The [launcher](../../scripts/dev-mapping.mjs) starts both services from one Python environment and supplies their URLs to Next.js. |

## Data and request flow

```mermaid
flowchart LR
    U[Signed-in SherpAI workspace] -->|GeoJSON or spatial CSV| N[Next.js mapping API]
    N --> G[Data Ingestion Pipeline]
    N --> M[MapDiff AI]
    G -->|Normalize and consolidate features| E[Local PySpark workers]
    E -->|Bounded validated batch| G
    M -->|Read snapshot and observation| G
    M -->|Stage version-bound proposals| G
    G --> P[(PostGIS geodata schema)]
    U -->|Operator review| N
    G -->|Accepted proposal publishes immutable version| P
    S[Driving Simulation] -->|Read pinned overlay| N
```

**Import.** PySpark keeps rows with the same ID together. GeoData saves the checked rows and quality report in a validation record. Both export and confirmation use this record and require the original operator and fingerprint. Confirmation writes an immutable map version or observation. See the [review protocol](../GEODATA_ENGINE.md#review-protocol).

**Compare and review.** MapDiff compares aligned crosswalk polygons and lane-boundary lines. An apparent removal needs explicit survey coverage, completeness and registration accuracy. The staging endpoint stays private to the services. When an operator accepts a proposal, GeoData checks the base version and advances the map head in one transaction. Recompute remaining proposals against the new head. Driving Simulation reads a selected version as a visual overlay and keeps its own routing network.

## Training and release

The [notebook](../../products/mapping/mapdiff-ai/MapDiff_AI.ipynb) and [training CLI](../ML_TRAINING_GUIDE.md) write experiments under `products/mapping/mapdiff-ai/artifacts/`. The browser lab bundles the [reviewed release](../../products/mapping/mapdiff-ai/release/README.md) at build time. The Python service can load a separate experiment via `SHERPAI_MAPDIFF_ARTIFACT_DIR`. Compare the model version in **Compare maps** with the [evaluation report](../MODEL_EVALUATION.md) before attributing scores to a running model.

Run the [focused service checks](../GEODATA_ENGINE.md#verification-and-measured-processing-cost) after changes. The [lab tests](../../apps/web/tests/mapping/mapdiff-lab.spec.ts) cover the bundled model separately from the [gateway](../../apps/web/tests/mapping/mapping-gateway.spec.ts) and [review workflow](../../apps/web/tests/mapping/mapping-workflow.spec.ts).

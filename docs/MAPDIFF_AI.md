# MapDiff AI

MapDiff compares a map version with an aligned survey. It classifies crosswalk polygons and lane-boundary lines as unchanged, added, removed or modified. A mapping operator reviews each proposed change before publication. Model confidence is an uncalibrated score for the candidate class.

## Try the model

Open **Workspaces → Mapping → MapDiff AI** at `/tools/mapdiff-ai`. **Model lab** runs the original and fine-tuned networks in the browser on 114 generated sample inputs. The [training notebook](../products/mapping/mapdiff-ai/MapDiff_AI.ipynb) encodes each geometry with the Python service’s vectorizer. The browser calculates the four class scores from the actual weights as you change the sample.

**Training & results** shows loss by epoch, held-out scores, a confusion matrix and a downloadable report from the same experiment. See the [evaluation](MODEL_EVALUATION.md) for test construction and limitations. Both views use the bundled release and work without a connected database.

## Compare your own survey

1. In the [Data Ingestion Pipeline](GEODATA_GUIDE.md), publish a map and save a separate observation of the same area. Use `crosswalk` polygons or `lane_boundary` lines. The bridge example demonstrates cleanup and has no supported road markings.
2. In **Compare maps**, select the map and observation. Check the version and active service model, which can differ from the bundled lab model. Run the comparison as a mapping operator.
3. Inspect each proposal against the original geometry and survey. Accepting one publishes a new version. Run the comparison again against that version before accepting another change from the same batch.

## Inference path

1. MapDiff fetches the requested version and observation from GeoData. Both must arrive in the shared `OGC:CRS84` longitude–latitude contract.
2. It projects supported geometries into a local metric frame centered on the comparison extent. Association scores combine distance and geometry overlap. Each feature can be paired at most once.
3. A PyTorch classifier scores pair presence, geometric size, overlap, and displacement. Added and modified proposals use the observation geometry. Removal proposals retain the original geometry for review. Modified proposals also carry centroid shift, shape distance, overlap, and before geometry.
4. MapDiff submits the complete proposal batch to GeoData. The proposal ID is stable for a map version, observation, model, feature, and change type. GeoData owns approval, stale-version detection, and canonical version creation.

Declare the area actually covered by each vector source. The [prediction rules](../products/mapping/mapdiff-ai/mapdiff_ai/predict.py) skip unsupported types and changed candidates scoring below 0.5. Additions need a new ID and must fall inside the existing map footprint. A removal needs a feature type declared complete for the observation, a registration error between 0 and 2 meters and full coverage of the feature after shrinking the survey boundary by the larger of 0.1 m and the registration error. A modification must exceed the reported registration error. Large registration uncertainty and disjoint extents cause the request to fail.

MapDiff uses aligned vector observations as its input. Sensor metadata and references support provenance. Field estimates of pose, registration uncertainty, and visible coverage must come from an upstream observation process. The service cannot infer absences from camera frames, LiDAR returns, or uncaptured map areas.

## Local service

Use the [integrated launcher](DEPLOYMENT_GUIDE.md#use-the-integrated-local-launcher) to start both services with the web app. A reviewed [noncommercial research checkpoint](../products/mapping/mapdiff-ai/release/README.md) ships with the service. See the [training guide](ML_TRAINING_GUIDE.md) to try another checkpoint and the [architecture](architecture/GEODATA_MAPDIFF.md) for source files.

For a separate service, install both sets of dependencies in the shared environment from the setup guide. Start [standalone GeoData](GEODATA_ENGINE.md#standalone-geodata-service), then run the following from the repository root with the same `SHERPAI_MAPPING_TOKEN` configured in both processes.

```bash
PYTHONPATH=packages/mapping-contracts/python:products/mapping/mapdiff-ai \
  products/mapping/geodata-engine/.venv/bin/python -m uvicorn mapdiff_ai.api:app \
  --host 127.0.0.1 --port 8768
```

| Setting | Default or behavior |
| --- | --- |
| `SHERPAI_MAPPING_TOKEN` | Required for all MapDiff API calls |
| `SHERPAI_GEODATA_URL` | `http://127.0.0.1:8767` |
| `SHERPAI_MAPDIFF_ARTIFACT_DIR` | Product-local `release` with `checkpoint.json` and `metrics.json`. Custom directories also support legacy `checkpoint.pt` if no JSON weights exist |
| `SHERPAI_MAPDIFF_JOB_DB` | Product-local `artifacts/jobs.sqlite3` |

All paths below start with `/api/mapdiff/v1`.

| Method and path | Behavior |
| --- | --- |
| `GET /health` | Reports whether model artifacts and service authentication are configured |
| `GET /models` | Returns `items` and `active_version`. A missing or invalid release returns an empty list |
| `GET /metrics` | Returns the active checkpoint's recorded configuration, splits, training history, and aggregate scores |
| `POST /predict` | Accepts `map_id`, `observation_id`, and optional `version_id`. Returns and stages proposals synchronously |
| `POST /jobs` | Accepts the same body and returns a job with HTTP 202 |
| `GET /jobs/{job_id}` | Retrieves progress, a prediction result, or a structured error |
| `GET /proposals` | Reads the authoritative GeoData proposal list with optional `map_id`, `limit`, and `offset` |

```bash
curl -fsS http://127.0.0.1:8768/api/mapdiff/v1/predict \
  -H "Authorization: Bearer ${SHERPAI_MAPPING_TOKEN}" \
  -H 'Content-Type: application/json' \
  --data '{"map_id":"survey-map","version_id":"map-version","observation_id":"survey-observation"}'
```

Matched candidates, unchanged classifications, and skipped features are reported alongside the proposals. A request accepts at most 2,000 features per source. GeoData stages up to 100 proposed changes as one atomic batch. Narrow the input area and retry if the prediction exceeds that limit.

The persistent local queue runs one job at a time per service process and claims jobs in submission order. Identical active requests share a job. A queued request resolves the current version at execution time if it omits `version_id`. Pin a version when a result must correspond to a specific snapshot. Job records expose `job_id`, `status`, `request`, `created_at`, `updated_at`, `result` and `error`. Timestamps are Unix seconds. Status progresses from `queued` through `running` to `succeeded` or `failed`. A timed-out lease can be reclaimed after restart. The queue caps active jobs at 20 and purges terminal records older than seven days on submission. SQLite can read the queue while a writer holds a transaction. A job claim updates the lease only if the selected job is still eligible.

The expiry query uses a partial timestamp index covering terminal records. The previous plan scanned all retained terminal records by status. The new O(log n + k) index range scan visits only the k records due for expiry. On a disposable SQLite WAL database seeded with 50,000 retained completed jobs, 120 timed enqueues changed from p50/p95/p99 of 6.137/6.295/6.394 ms on `71d95ed` to 0.699/0.878/1.097 ms. The benchmark pauses background execution and measures SQLite overhead. The index adds one entry per completed job. [SQLite partial indexes](https://www.sqlite.org/partialindex.html)

A missing or incompatible checkpoint produces HTTP 503 for inference and metrics. Check `GET /models` after training and review the service log for checkpoint validation or upstream connection errors. Follow the [evaluation report](MODEL_EVALUATION.md) when interpreting scores.

Release checks cover checkpoint integrity, stage selection, classification, synthetic survey proposals and the review workflow. The optional TbV integration tests use verified local data. See the [training guide](ML_TRAINING_GUIDE.md).

# Porting audit

Reference code revision: `c7f1bc8f7fbd6ec64bb45a4de461bf4d187b8d59`. The original project and its working changes were inspected read-only.

| Source area | Inventory and disposition |
| --- | --- |
| Backend web API | Preserve FastAPI, request guards, bounded queries, jobs, scan and point handling, review and activity, geometry edits, revision checks, exports, and optional analysis tools. |
| Frontend web app | Preserve React, Leaflet, satellite and data layers, map actions, review queue, cell tools, API clients, and ArcGIS export workflow. Port browser tests with Ann Arbor fixtures. |
| Storage | Preserve PostGIS and server-side transactions. Use a dedicated Supabase project with a deployment identity check. Keep operational datasets empty initially. |
| Model service | The source sends JPEG crops to a separate segmentation service using its multipart `POST /detect?mode=satellite&engine=sam3` API. It expects raster-space polygons with image dimensions; it does not embed a checkpoint. Configure the adapter independently of the footprint store. |
| Optional quality review | Preserve coverage, baseline gap comparison, duplicate search, human adjudication, and explicit opt-in vision analysis. |
| Geography | Replace the study label, viewport, city boundary, metric projection, thresholds, comparison data, filenames and optional reference layer. |
| Desktop | Exclude native packages, fonts/assets installed by native builds, sign-in IPC, native exports/imports, native launchers, and native tests. |
| Data and credentials | Exclude source database configuration, issue/review snapshots, screenshot evidence, browser sessions, cached imagery, exports, private GIS files, model weights, and trained-model data. |

## Database and access

The source uses a server-side psycopg connection pool to Supabase Postgres. React goes through FastAPI. Its optional Supabase sign-in flow uses a publishable key, distinct from database credentials. Geometry columns are PostGIS `geometry(Geometry,4326)`, with GiST indexes on detections, scan footprints and candidates. The source indexes detection status, detection/scan links, audit history, grid status and duplicate pairs. The app transforms to the regional metric CRS when calculating sizes, distances, overlap and output area.

- `detection` holds the model, geometry, center, confidence, measured area, compactness, original scan, review status, reason and merge lineage.
- `scanned_area` records scan geometry, model and timestamp. Coverage is derived from their PostGIS union. Human grid and community review marks use separate tables. Deferred point work has its own queue.
- `candidate` and `review` serve an earlier offline comparison. Live “candidate missing” is calculated from confirmed detections against a Microsoft baseline, using coverage and centroid overlap. Human confirmation and baseline presence carry different meanings.
- `detection_event` tracks insertions, verdict changes, edits and merge history with actor and timestamp. Erase normally changes review status and preserves an audit trail. Undo of an untouched scan can remove its original rows; revision checks prevent overwriting newer reviewer changes.
- QA uses `ai_building_check` and `ai_duplicate_check` with unordered pair uniqueness. Optional study reference and stable reference identities live in separate tables. The older SQLite migration files are historical. The consolidated PostgreSQL schema is the port base.
- RLS is enabled on the application tables; optional `review_app` privileges are scoped by table, and the runtime can delete only scan-insert audit records during undo. Keep browser roles out of the application data tables. Service credentials belong to the backend.

## Source route inventory

| Verb | Path |
| --- | --- |
| GET | `/api/health` |
| GET | `/api/sync-state` |
| GET | `/api/models` |
| POST | `/api/scan` |
| GET | `/api/detections` |
| GET | `/api/detections/table` |
| GET | `/api/detections/summary` |
| GET | `/api/detections/{det_id}/history` |
| GET | `/api/detection-events` |
| GET | `/api/review-activity` |
| GET | `/api/detections/export/confirmed.gpkg` |
| GET | `/api/detections/export/confirmed.gdb.zip` |
| GET | `/api/detections/export/confirmed` |
| GET | `/api/detections/export/confirmed.csv` |
| POST | `/api/detections/import-check` |
| POST | `/api/detections/import` |
| POST | `/api/detections/{det_id}/confirm` |
| POST | `/api/detections/{det_id}/reject` |
| POST | `/api/detections/{det_id}/restore` |
| POST | `/api/detections/confirm-batch` |
| POST | `/api/detections/erase` |
| POST | `/api/detections/undo-erase` |
| POST | `/api/detections/erase-circle` |
| POST | `/api/scans/{scan_id}/undo` |
| POST | `/api/paint` |
| POST | `/api/jobs/scan` |
| POST | `/api/jobs/paint` |
| GET | `/api/jobs/{job_id}` |
| DELETE | `/api/jobs/{job_id}` |
| GET | `/api/jobs` |
| POST | `/api/detections/manual` |
| POST | `/api/detections/merge` |
| GET | `/api/coverage` |
| GET | `/api/coverage/remaining` |
| GET | `/api/detection-stats` |
| GET | `/api/ai-review/building-checks` |
| GET | `/api/ai-review/duplicate-checks` |
| POST | `/api/ai-review/building-checks/{det_id}/dismiss` |
| POST | `/api/ai-review/duplicate-checks/dismiss` |
| GET | `/api/candidates` |
| POST | `/api/review` |
| GET | `/api/stats` |
| GET | `/api/households` |
| GET | `/api/frame-stats` |
| GET | `/api/frame/drift` |
| GET | `/api/households.csv` |
| GET | `/api/hard-fn-status` |
| POST | `/api/hard-fn-status` |
| GET | `/api/ms-miss-status` |
| POST | `/api/ms-miss-status` |
| GET | `/api/grid-review/sections` |
| GET | `/api/grid-review/statuses` |
| GET | `/api/grid-review/with-buildings` |
| GET | `/api/grid-review/summary` |
| GET | `/api/grid-review/next` |
| POST | `/api/grid-review/sections/{cell_id}/complete` |
| POST | `/api/grid-review/sections/{cell_id}/ai-reviewed` |
| POST | `/api/grid-review/sections/{cell_id}/pending` |
| POST | `/api/grid-review/sections/{cell_id}/community-flag` |
| POST | `/api/grid-review/sections/{cell_id}/community-reviewed` |
| POST | `/api/grid-review/sections/{cell_id}/community-clear` |
| GET | `/api/paint-later` |
| POST | `/api/paint-later` |
| POST | `/api/paint-later/{point_id}/save` |
| DELETE | `/api/paint-later/{point_id}` |
| POST | `/api/paint-later/{point_id}/result` |
| POST | `/api/frame/rebuild` |
| POST | `/chat` |
| POST | `/continue` |
| GET | `/session/{session_id}` |
| DELETE | `/session/{session_id}` |
| POST | `/tools/invoke` |
| POST | `/confirm/{action_id}` |
| POST | `/cancel/{session_id}` |

## Ann Arbor changes

Use Census TIGER/Line incorporated place `2603000`, WGS84 exchange geometry and UTM 17N measurement. The dedicated schema adds a transactionally updated scan grid, model version metadata and a deployment identity. The baseline loads into PostGIS from the Michigan archive. New API routes expose grid progress, viewport scanning, missing/gap comparisons and supervised duplicate suggestions. Two-click geometry splitting preserves review status and records an audit event.

The standalone SAM 3 worker adapts the source segmentation service at revision `97b7093393c9c8d71a504c53c1804354a98bb42e`. Checkpoints stay outside Git. Browser imagery uses Esri World Imagery. The inference and QA path uses USGS National Map imagery. Historic research replay utilities and their research inputs are outside the port. Hosted database verification is separate from fixture runs.

## Local verification record

- The 2025 Census boundary produced 2,073 clipped 200 m grid cells.
- The Michigan Microsoft archive clipped to 27,587 comparison footprints and loaded into the disposable PostGIS test database.
- Real SAM 3 ran on Apple MPS with the local checkpoint revision `3c879f39826c281e95690f02c7821c4de09afae7`. Public-domain USGS imagery produced 10 pending footprints at Central Campus, 14 downtown and 41 in the Old West Side pilot cell. Coverage reached 3 of 2,073 cells. These are unvalidated candidate counts.
- The hosted database and optional SAMPolyBuild worker still require connection details. The full-city inference job is awaiting explicit approval.

## Local database switch

The active Ann Arbor app now starts project-owned PostgreSQL with PostGIS over a private socket. The same versioned migrations and schema names are retained for a future hosted transfer. The application database begins with the city grid and separately loaded comparison baseline. Earlier pilot and regression data stay in their disposable test database.

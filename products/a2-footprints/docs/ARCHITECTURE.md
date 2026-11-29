# Architecture

## Request flow

```text
Browser: main.tsx → AreaApp.tsx → App.tsx
  → hooks (scan / review / grid) → lib/*Api.ts
  → Vite proxy /api → review_api.py (port 8011)
  → scan_store.py / city_scan.py → db.py → PostGIS (a2_footprints)
                         │
                         └→ models/cvscan_remote.py → SAM 3 worker (port 8012)
```

The React app sends `X-CV-Area: ann_arbor` on every API call (`frontend/src/lib/apiClient.ts`). The review API resolves the `ann_arbor` schema through `backend/pipeline/areas.py`. Geometries are WGS84 (EPSG:4326) in GeoJSON and PostGIS; area and distance math use EPSG:32617 via `city_geometry.py`.

## Repository layout

| Path | Role |
| --- | --- |
| `frontend/` | Vite + React + Leaflet review UI |
| `backend/pipeline/` | FastAPI review API, PostGIS access, scans, exports, agent |
| `backend/model_service/` | Optional local SAM 3 Uvicorn worker |
| `scripts/dev/` | `npm run dev`, setup, backend tests, model launcher |
| `scripts/database/` | Local Postgres lifecycle, backup, hosted migration |
| `scripts/data/` | Boundary, baseline, offline exports |
| `scripts/scan/` | Full-city and sample grid scanning CLI |
| `scripts/qa/` | Offline Claude dedup + triage |
| `scripts/checks/` | Doc sync and git history safety checks |
| `supabase/migrations/` | Authoritative SQL schema for `a2_footprints` |
| `docs/` | Human guides + JSON catalogs consumed by the Docs page |

## Where to change behavior

| Goal | Start here |
| --- | --- |
| Scan / paint / point tools | `frontend/src/hooks/useScanTools.ts`, `lib/scanApi.ts`, `lib/paintLaterApi.ts` |
| Full-city grid scan | `backend/pipeline/city_scan.py`, `scripts/scan/scan_city.py`, `POST /api/jobs/scan-grid` |
| Review queue / keyboard | `frontend/src/hooks/useReviewQueue.ts`, `MapChrome.tsx` |
| Merge / split / erase | `App.tsx`, `EditFootprintsPanel.tsx`, `review_api.py` detection routes |
| City grid layers | `useCityLayers.ts`, `StudyLayersPanel.tsx`, `GET /api/city-grid` |
| Exports / frame rebuild | `LayersExportPanel.tsx`, `export_confirmed.py`, `enumerate_frame.py` |
| Agent chat | `frontend/src/agent/`, `backend/pipeline/agent/` |
| SAM 3 performance | `scripts/dev/dev-model.sh`, `backend/model_service/sam3_service.py`, `.env` `SAM3_*` |
| Database schema | `supabase/migrations/`, then `scripts/database/migrate_database.py` for hosted DB |

## Runtime processes

| Process | Default port | Started by |
| --- | --- | --- |
| Vite dev server | 5181 | `npm run dev` |
| Review API | 8011 | `npm run dev` |
| SAM 3 worker | 8012 | `npm run dev` (when `.venv-model` exists) |
| Local PostgreSQL | Unix socket | `npm run dev` or `npm run db:start` |

## Data contracts

- **Detections** live in `detection` with `status` pending, confirmed, or rejected, plus audit rows in `detection_event`.
- **Grid scan state** is in `scan_grid_cell` (unscanned / scanned / failed). Human grid review uses separate `grid_review_section` tables.
- **Scanned geometry** is recorded in `scanned_area` for coverage statistics.
- **Household frame** rows are rebuilt via `POST /api/frame/rebuild` into `household`.

See [HOW_IT_WORKS.md](HOW_IT_WORKS.md) for reviewer-visible behavior and [FILE_REFERENCE.md](FILE_REFERENCE.md) for module-level detail.
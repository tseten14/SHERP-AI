# Backend

## `pipeline/` — review API and database

FastAPI app (`review_api.py`) served by Uvicorn. All browser and CLI writes go through here except offline maintenance scripts that import `db.py` directly.

| Module | Role |
| --- | --- |
| `review_api.py` | HTTP routes: scan, detections, jobs, exports, grid review, agent mount, Ann Arbor city grid |
| `scan_store.py` | Persistence, merge/split/erase, audit, undo scan |
| `city_scan.py` / `city_geometry.py` / `imagery.py` | Ann Arbor grid scans and NAIP/Esri crops |
| `db.py` / `areas.py` / `api_security.py` | Connection pool, schema selection, API key guard |
| `job_queue.py` | Background scan/paint/scan-grid jobs |
| `models/cvscan_remote.py` | HTTP client to the SAM 3 worker |
| `export_confirmed.py` / `import_confirmed.py` | GIS writers and GeoJSON import |
| `enumerate_frame.py` | Household sampling frame rebuild |
| `ai_triage.py` / `dedup_confirmed.py` / `ai_review.py` | Offline Claude QA (CLI, not required for UI) |
| `agent/` | `/api/agent/*` chat, tools, sessions |
| `tests/` | pytest suite |

Run tests: `TEST_DATABASE_URL=... npm run test:backend` from repo root.

## `model_service/` — SAM 3 worker

Separate virtualenv (`.venv-model`) recommended. `app.py` exposes `/health` and `/detect`. `sam3_service.py` loads Hugging Face `facebook/sam3` weights locally.

Started by `scripts/dev/dev-model.sh` or `npm run dev:model`. Tune with `SAM3_*` environment variables (see `docs/GEOGRAPHY_AND_TUNING.md`).

## Schema

SQL lives in `supabase/migrations/`. Local dev Postgres applies the same migration on first `npm run db:start`.
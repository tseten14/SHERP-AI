# Development

## Prerequisites

- Python 3.11, Node.js 22.12+, PostgreSQL 17 + PostGIS (Homebrew: `brew install postgresql@17 postgis`)
- Approved Hugging Face access to [facebook/sam3](https://huggingface.co/facebook/sam3) for local inference
- macOS Apple Silicon: set `SAM3_DEVICE=mps` in `.env` for the model worker

## First-time setup

```sh
cd CV_BuildingFootprints_A2
npm run setup
cp -n .env.example .env
npm run dev
```

Open http://127.0.0.1:5181. The dev launcher (`scripts/dev/dev.sh`) starts local Postgres, applies migrations, the review API, optional SAM 3, and Vite.

## Common commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Full stack for local review |
| `npm run dev:model` | SAM 3 worker only |
| `npm run db:start` / `db:stop` / `db:status` | Postgres without UI |
| `npm test` | Frontend Vitest |
| `npm run test:backend` | `backend/pipeline/tests` (needs `TEST_DATABASE_URL`) |
| `npm run build` | Production frontend build |
| `npm run docs:sync` | Regenerate `FILE_REFERENCE.md` and `API_REFERENCE.md` |
| `npm run docs:check` | CI check that docs match catalogs and route decorators |

Backend tests require a disposable local database:

```sh
TEST_DATABASE_URL=postgresql://USER@127.0.0.1:5432/ann_arbor_test npm run test:backend
```

## Environment variables (`.env`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (`ann_arbor` database, `a2_footprints` schema) |
| `REVIEW_API_PORT` | Review API port (default 8011) |
| `REVIEW_API_KEY` | Required for protected writes from the browser |
| `CVSCAN_API_URL` | Model worker base URL (default `http://127.0.0.1:8012`) |
| `SAM3_DEVICE` | `mps`, `cpu`, or `cuda` |
| `SAM3_SAT_TILING` / `SAM3_SAT_MAX_DIM` | Satellite scan speed vs accuracy |
| `OPENAI_API_KEY` | Agent chat (optional) |
| `ANTHROPIC_API_KEY` | Agent fallback + `scripts/qa/run_ai_qa.sh` |

See `.env.example` and [GEOGRAPHY_AND_TUNING.md](GEOGRAPHY_AND_TUNING.md).

## Offline operations

```sh
.venv/bin/python scripts/data/fetch_boundary.py
.venv/bin/python scripts/data/fetch_baseline.py --load
.venv/bin/python scripts/scan/scan_city.py --samples --rate-limit 4
bash scripts/qa/run_ai_qa.sh --limit 25
.venv/bin/python scripts/data/export_dataset.py --status confirmed
.venv/bin/python scripts/database/backup_database.py
```

## Documentation workflow

1. Edit plain-language entries in `docs/codebase-catalog.json` or route text in `docs/api-catalog.json`.
2. Run `npm run docs:sync`.
3. Commit the JSON and generated Markdown together.

Module-level comments in Python use the module docstring at the top of each file; the browser **Docs → Codebase** tab searches the same catalog as `FILE_REFERENCE.md`.
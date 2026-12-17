# Scripts

Run all commands from the **repository root**. Prefer `npm run` for services and tests.

## Layout

| Folder | Purpose |
| --- | --- |
| [`dev/`](dev/) | `npm run dev`, `setup`, `dev:model`, `test:backend` |
| [`database/`](database/) | Local Postgres (`db:start`), backup, Supabase migration |
| [`data/`](data/) | City boundary, Microsoft baseline, offline dataset export |
| [`scan/`](scan/) | Resumable grid scanning (`scan_city.py`) |
| [`qa/`](qa/) | Offline Claude dedup + triage (`run_ai_qa.sh`) |
| [`lib/`](lib/) | `load_env.sh` — sources `.env` for shell scripts |
| [`checks/`](checks/) | Documentation sync, git history secret scan |
| [`load_settings.py`](load_settings.py) | Shared Python bootstrap for nested CLI packages |

Nested Python CLIs prepend `scripts/` to `sys.path` before `import load_settings`.

## Examples

```sh
# Development stack
npm run dev

# Database only
npm run db:start

# Sample scan (after boundary + grid seed)
.venv/bin/python scripts/scan/scan_city.py --seed-only
.venv/bin/python scripts/scan/scan_city.py --samples --rate-limit 4

# Full city (operator approval flag inside script)
.venv/bin/python scripts/scan/scan_city.py --all-city --rate-limit 6

# Reference data
.venv/bin/python scripts/data/fetch_boundary.py
.venv/bin/python scripts/data/fetch_baseline.py --load

# Maintenance
.venv/bin/python scripts/database/backup_database.py
bash scripts/qa/run_ai_qa.sh --limit 25
npm run docs:sync
```

## Moving from the old flat `scripts/` layout

| Old path | New path |
| --- | --- |
| `scripts/dev.sh` | `scripts/dev/dev.sh` (`npm run dev`) |
| `scripts/local_postgres.py` | `scripts/database/local_postgres.py` |
| `scripts/scan_city.py` | `scripts/scan/scan_city.py` |
| `scripts/fetch_boundary.py` | `scripts/data/fetch_boundary.py` |

Root `package.json` scripts already point at the new locations.
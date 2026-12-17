# CV Building Footprints

Use the React and Leaflet map to scan imagery with SAM 3 and review proposed building footprints. Ann Arbor is the default study area. Square and Multi can scan beyond the city where imagery is available. The study grid and city batch scripts remain specific to Ann Arbor. FastAPI owns database access, and a local PostgreSQL database with PostGIS holds the dataset of record. The model worker is a separate service that receives imagery crops.

**Documentation:** [docs/README.md](docs/README.md) (architecture, development, file-by-file catalog, API routes). In the app, open **Docs** from the map for the same material with search.

**Code layout:** [scripts/README.md](scripts/README.md) · [backend/README.md](backend/README.md)

[AreaApp](frontend/src/AreaApp.tsx) routes the workspace under `/ann_arbor`. For map interactions start with [scan tools](frontend/src/hooks/useScanTools.ts) or the [review queue](frontend/src/hooks/useReviewQueue.ts). Square and Multi scans enter Review. Paint now saves directly to Confirmed.

## Start the app

Requirements are Python 3.11, Node.js 22.12 or newer, and PostgreSQL with a matching PostGIS installation. On macOS with Homebrew, use `brew install postgresql@17 postgis`. Set `PG_BIN_DIR` in `.env` if your PostgreSQL binaries are installed in a custom location.

```sh
cd products/vision/a2-footprints
npm run setup
cp -n .env.example .env
npm run dev
```

Run that from the SherpAI repository root. This folder is the application; the old standalone checkout is not required.

Open http://127.0.0.1:5181 for this product’s development server. The [companion launcher](../README.md) uses port 8181 instead. The map opens at 42.2808, −83.7430 and shows the city limits. The dev command starts the project's PostgreSQL instance, applies the schema migrations, and seeds the city grid on first launch. It uses a private Unix socket and stores review data in the ignored `.local-db/` directory.

Use `npm run db:start` to start the database without the web app, `npm run db:status` to check it, and `npm run db:stop` to stop it. Closing the web app leaves PostgreSQL running for exports and scan scripts. Back up the database before moving or replacing a checkout. See [Future Supabase migration](docs/SUPABASE_SETUP.md) for the hosted configuration.

The boundary is included. To reproduce it, run `.venv/bin/python scripts/data/fetch_boundary.py`.

### Model service

For local SAM 3, obtain approved access to [facebook/sam3](https://huggingface.co/facebook/sam3). Place a Transformers-compatible snapshot under the ignored `weights/` directory, or point `SAM3_MODEL_DIR` to an existing snapshot. Set `SAM3_MODEL_VERSION` to its exact checkpoint revision. Downloading the model and installing ML dependencies can exceed 500 MB. Confirm the size before installing or downloading.

```sh
python3.11 -m venv .venv-model
PIP_CACHE_DIR="$PWD/.runtime/pip" .venv-model/bin/python -m pip install -r backend/model_service/requirements.txt
npm run dev
```

The dev command starts the model worker when the local model environment exists. Run `npm run dev:model` to start only the worker. The worker looks only for local weights and does not download them during startup. Set `SAM3_DEVICE=mps`, `cpu`, or `cuda` explicitly if auto-selection is unsuitable. For a remote GPU worker, set `CVSCAN_API_URL` to its trusted service URL. The default adapter expects `POST /detect` with the image in the multipart `file` field and `mode=satellite`. **SAM 3** sends `engine=sam3`. **SAM 3.1** sends `engine=sam3.1` and uses the multiplex checkpoint in CV Scan Satellite (`backend/sam31_service.py`). Entrance detection stays on SAM 3. Incoming results contain `image_width`, `image_height` and a `detections` array with pixel polygons, labels and confidence.

Use CV Scan Satellite's **Entrances** mode to detect entrances in street-level images. The optional A2 SAMPolyBuild adapter expects the same detection response as the A2 SAM 3 adapter. Set `ENABLE_SAMPOLYBUILD=1`, `SAMPOLYBUILD_API_URL`, and `SAMPOLYBUILD_MODEL_VERSION` to an operator-supplied worker and checkpoint.

## Baseline, scan and review

```sh
.venv/bin/python scripts/data/fetch_baseline.py --load
.venv/bin/python scripts/scan/scan_city.py --seed-only
.venv/bin/python scripts/scan/scan_city.py --samples --rate-limit 4
```

The sample cells cover Central Campus, downtown, and the Old West Side. City grid scans use USGS NAIP Plus. Inspect the imagery, pending geometries and coverage before starting a larger run. Square, Multi, and city grid scans save new detections as pending. Open **Review** and accept a detection to add it to Confirmed buildings.

After approving the full-city run, use this command in the configured environment. Run the same command again to resume.

```sh
mkdir -p .runtime
.venv/bin/python scripts/scan/scan_city.py --all-city --batch-size 20 --rate-limit 6 \
  2>&1 | tee -a .runtime/city-scan.log
```

Use Ctrl+C to stop. Failed cells can be retried. Expired leases become eligible again after 45 minutes. Add `--limit 25` to bound a run. `--batch-size` controls progress reporting, and `--rate-limit` limits scan starts per minute. The script commits one successful cell at a time. Use `--baseline-gaps --rescan --limit 25` to target comparison gaps. Successful scan count tracks geographic processing, even where the model detects zero buildings. A scanned cell is not evidence that every building in it was detected.

In Layers, toggle study layers, paint approval, and grid review. In Review, confirm or reject individual detections. Use Find overlaps in view to suggest duplicate pairs for human inspection. In Edit footprints, select same-status outlines to merge, or select one outline and draw a cutting line to split it. Delete records a reversible rejection. For an optional second opinion, set `ANTHROPIC_API_KEY` and run `bash scripts/qa/run_ai_qa.sh --limit 5` or use the agent panel.

## Exports

Use Database for GeoJSON, CSV, GeoPackage, and the File Geodatabase labeled for ArcGIS. A full dataset export or database backup can run without the UI.

```sh
.venv/bin/python scripts/data/export_dataset.py --status confirmed
.venv/bin/python scripts/database/backup_database.py
```

Outputs land in the ignored `exports/` directory. GeoJSON uses EPSG:4326. GeoPackage and File Geodatabase use EPSG:32617. The File Geodatabase writer uses pyogrio’s bundled OpenFileGDB driver.

## Tests and documentation maintenance

```sh
npm test
npm run build
npm run docs:check
TEST_DATABASE_URL=postgresql://USER@127.0.0.1:5432/ann_arbor_test npm run test:backend
```

Use a disposable local PostGIS database. Tests refuse non-loopback connections and create their own temporary schema. See [docs/README.md](docs/README.md), [porting audit](docs/PORTING_NOTES.md), [Supabase setup](docs/SUPABASE_SETUP.md), and [data and tuning notes](docs/GEOGRAPHY_AND_TUNING.md).

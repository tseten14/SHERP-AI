# How it works

The project combines satellite scans and human review to map buildings. The study grid covers Ann Arbor, Michigan. Scanning a grid cell records coverage but does not guarantee that every building was detected.

## 1. Scan

- The city is divided into **500 m grid cells**. Each cell is imaged (NAIP / Esri), clipped to the city boundary, and sent to **SAM 3**.
- Detections are stored in PostGIS with geometry, confidence, and model metadata.
- **Scan Grid** in the UI (or `scripts/scan/scan_city.py --all-city`) runs every remaining cell in sequence.
- Single-square scan, multi-square scan, **Paint** (click a roof), and **Paint later** (queue pins) support gap filling.

## 2. Review

- Pending outlines appear in the **Review** tab and on the map when unconfirmed layers are on.
- Accept (**Y**), reject (**N**), skip (**Space**), undo (**U**), accept all (**A**). Touch devices get on-map buttons.
- Paint now saves a confirmed roof. Paint later creates pending roofs for review after processing the queued pins.
- **Edit footprints**: merge duplicates (Shift+click), **split** with a cutting line, circle erase, or delete.

## 3. Quality layers

- **Layers → Study layers**: city grid (green = scanned), Microsoft baseline, candidate-missing, baseline gaps.
- **Find overlaps** suggests duplicate confirmed pairs in the current map view.
- **Grid review mode** walks land sections for accuracy QA (green / purple / yellow / blue cell states).
- Optional offline Claude QA: `bash scripts/qa/run_ai_qa.sh` (does not auto-delete buildings).

## 4. Export and sampling frame

- **Layers** or **Database**: GeoJSON, GeoPackage, File Geodatabase, CSV, household CSV.
- **Rebuild sampling frame** creates stratified `household` rows for downstream survey work (`enumerate_frame.py`).
- Offline export: `scripts/data/export_dataset.py`.

## 5. AI agent (optional)

The right-hand **Agent** panel accepts natural-language requests to query stats, run scans, focus the map, and drive review workflows when `OPENAI_API_KEY` (or Anthropic fallback) is configured.

## Roles of the three services

| Service | What it does |
| --- | --- |
| Browser (5181) | Map, tools, review, exports |
| Review API (8011) | Database, jobs, GIS exports, agent |
| SAM 3 worker (8012) | CPU, MPS or CUDA inference without database access |

For technical detail see [ARCHITECTURE.md](ARCHITECTURE.md).
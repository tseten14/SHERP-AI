# GEO-Heat-AI

Full-stack project for **RGB → thermal** drone imagery: **React** demo site, **FastAPI** inference service, and **ThermalGen** under `backend/ml/`. Built for the UMich × AWS Hackathon 2026 (urban heat resilience).

## What you get

| Piece | Role |
|--------|------|
| **`frontend/`** | Vite + React app: landing, **live demo**, dataset explorer, architecture, results, **API docs** page, documentation. |
| **`backend/`** | **FastAPI**: `POST /api/predict` runs ThermalGen; optional reference thermal for **PSNR / SSIM / LPIPS**; **`GET /api/health`**. |
| **`backend/ml/ThermalGen/`** | Model code (`thermalgen_demo`), configs, SiT + flow transport (from [ThermalGen](https://github.com/arplaboratory/ThermalGen)). |
| **`backend/ml/thermalgen_end_to_end.ipynb`** | **Main** workflow: competition pipeline (Sections 1–11) + **Section 12** (API-aligned SiT fine-tune, `save_pretrained` to `backend/ml/checkpoints/thermalgen_finetuned`). |
| **`backend/Dataset/`** | Primary paired **RGB** / **Thermal** training data. Fallbacks: `backend/ml/data/Train_2 2/Data/`, repo-root `Train_2 2/`. |

Longer technical detail: **[DOCUMENTATION.md](DOCUMENTATION.md)**.

**End-to-end notebook:** [`backend/ml/thermalgen_end_to_end.ipynb`](backend/ml/thermalgen_end_to_end.ipynb) — see **[docs/thermalgen_end_to_end.md](docs/thermalgen_end_to_end.md)** for data setup, JSON generation, and execution.

## Prerequisites

- **Node.js** 18+ (20+ recommended) and npm  
- **Python** 3.10+ with pip (for the backend venv)  
- GPU optional (CUDA / MPS / CPU); first run downloads Hugging Face weights  

## Quick start (local demo)

**1. Backend** (from repo root — one `.venv` at the repo root is enough)

```bash
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt
cd backend && uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

**2. Frontend** (second terminal)

```bash
cd frontend
npm install
npm run dev
```

Open **[http://localhost:8080/demo](http://localhost:8080/demo)** (default Vite port **8080**). The dev server **proxies `/api`** to `http://127.0.0.1:8000`.

- **RGB only:** upload an image → false-color PNG and a pixel inspector for relative predicted intensity (0–255). The output does not provide absolute temperatures.
- **With metrics:** add an optional **reference thermal** (same scene, e.g. paired `0.JPG`) → PSNR, SSIM, LPIPS appear after predict.

First inference can take minutes while weights load.

## Backend environment variables

| Variable | Purpose |
|----------|---------|
| `THERMALGEN_CHECKPOINT` | Optional explicit path to `save_pretrained` (overrides everything below). |
| *(auto)* | If unset, loads **`backend/ml/checkpoints/thermalgen_finetuned`** if present, else legacy `ML/checkpoints/...`, else the hub. |
| `THERMALGEN_IGNORE_LOCAL_CHECKPOINT` | Set to **`1`** to always use the hub model and ignore local checkpoint folders. |
| `THERMALGEN_MODEL_ID` | Hugging Face id when no env checkpoint and no usable local folder (default **`xjh19972/ThermalGen-L-2-concat`**). |
| `THERMALGEN_DATASET_IDX` | Class / dataset index for conditioning (default **`7`**). |
| `THERMALGEN_COLORMAP` | Demo PNG palette: **`inferno`** (default), `jet`, `turbo`, `magma`, `plasma`, `viridis`. |
| `THERMALGEN_DEVICE` | `cpu`, `cuda`, or `mps`. |
| `THERMALGEN_ROOT` | Path to `backend/ml/ThermalGen` if not default. |
| `THERMALGEN_ODE_METHOD_MPS` | On Apple GPU, non–fixed-step ODE paths may be swapped for **`rk4`** (MPS float64 limits). |

If MPS hits a float64 error, the server **retries once on CPU** after clearing the model cache.

**Fine-tuned weights:** With **`CFG["AUTO_EXPORT_DEMO_CHECKPOINT"] = True`** (default in the notebook), a full **Run All** runs Section 12 **`run_finetune_api()`** + **`save_pretrained`** into **`backend/ml/checkpoints/thermalgen_finetuned`**. **Restart the backend** so it reloads weights (log line `[thermalpredict] ThermalGen load source: ...`). Set the flag to **`False`** to skip that long step. **CV `fold_*.pt` files are not loaded by the API** — only this `save_pretrained` folder (or the hub).

## API (implemented)

- **`GET /api/health`** → `{ "status": "ok" }`  
- **`POST /api/predict`** → JSON with **`image`** (base64 RGB), optional **`metadata`**, optional **`ground_truth_thermal`** (base64). Response: **`thermal_image`** (base64 PNG, **RGB false-color**), **`psnr` / `ssim` / `lpips`** (numbers or `null` if no ground truth).

See **`frontend/src/pages/ApiReference.tsx`** for example payloads.

## Frontend scripts

Run from **`frontend/`**:

| Command | Description |
|---------|-------------|
| `npm run dev` | Dev server (default **8080**) |
| `npm run build` | Production build → `dist/` |
| `npm run preview` | Preview production build |
| `npm run lint` | ESLint |
| `npm test` | Vitest |

Playwright: `npx playwright test`.

## Routes (app)

| Path | Page |
|------|------|
| `/` | Landing |
| `/demo` | Live demo |
| `/dataset` | Dataset explorer |
| `/architecture` | Model architecture |
| `/docs` | Documentation |

## Project layout

```
thermalpredict-AI/
├── frontend/               # React app, projectData, Demo → /api/predict
├── backend/
│   ├── main.py             # FastAPI app
│   ├── inference.py         # ThermalGen inference
│   ├── Dataset/             # Paired RGB/ and Thermal/ training images
│   └── ml/
│       ├── ThermalGen/      # ThermalGen package (import path for backend)
│       ├── thermalgen_end_to_end.ipynb
│       ├── artifacts/       # Manifests, scalers, notebook outputs
│       ├── checkpoints/     # Fine-tunes (gitignored)
│       ├── logs/            # Training / inference logs (gitignored)
│       ├── oof_preds/       # CV OOF dumps (gitignored)
│       ├── test_preds/      # Test inference (gitignored)
│       └── submissions/     # Packaged submissions (gitignored)
├── Weather_data_and_code/   # Metadata JSON for the notebook
├── train_test_split.json    # Filename map (generate with scripts/)
├── DOCUMENTATION.md
└── README.md
```

## License

Private unless you add a public `LICENSE`.

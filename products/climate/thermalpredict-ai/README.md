# ThermalPredict AI (GEO-Heat-AI)

Full-stack project for **RGB → thermal** drone imagery: **React** demo site, **FastAPI** inference service, and **ThermalGen** under `backend/ml/`. Built for the UMich × AWS Hackathon 2026 (urban heat resilience).

## Spatial research checkpoint

[Training and data audit](docs/spatial-training.md) · [Before and after](docs/spatial-benchmark.md)

An optional model estimates relative WhiteHot camera intensity at up to 640 px on the long side with a separate uncertainty map. Its [SegFly](https://huggingface.co/datasets/markus-42/SegFly) training data carries a noncommercial share-alike license. Training is local and opt-in. No model weights or dataset shards are checked in. Existing installations keep their current model unless a spatial checkpoint is installed. Neither model measures temperature in degrees.

## What you get

| Piece | Role |
|--------|------|
| **`frontend/`** | [React routes](frontend/src/App.tsx) include the landing page, [demo](frontend/src/pages/Demo.tsx), dataset explorer, architecture and docs. |
| **`backend/`** | **FastAPI**: `POST /api/predict` runs ThermalGen; optional reference thermal for **PSNR / SSIM / LPIPS**; **`GET /api/health`**. |
| **`backend/ml/ThermalGen/`** | Model code (`thermalgen_demo`), configs, SiT + flow transport (from [ThermalGen](https://github.com/arplaboratory/ThermalGen)). |
| **`backend/ml/ThermalGen/thermalgen_end_to_end.ipynb`** | Sections 1–11 cover the competition pipeline. Section 12 fine-tunes SiT and exports the model to `backend/ml/checkpoints/thermalgen_finetuned` for the API. |
| **`backend/Dataset/`** | Primary paired **RGB** / **Thermal** training data. Fallbacks: `backend/ml/data/Train_2 2/Data/`, repo-root `Train_2 2/`. |

Longer technical detail: **[DOCUMENTATION.md](DOCUMENTATION.md)**.

The end-to-end notebook and its guide cover data setup, JSON generation, and execution. [Notebook](backend/ml/ThermalGen/thermalgen_end_to_end.ipynb) · [Setup and execution](docs/thermalgen_end_to_end.md)

## Prerequisites

- **Node.js** 18+ (20+ recommended) and npm  
- **Python** 3.10+ with pip (for the backend venv)  
- GPU optional (CUDA / MPS / CPU). The hub fallback requires a model download on first use.

## Quick start (local demo)

Start both terminals in `products/climate/thermalpredict-ai/`. The [companion launcher](../README.md) also expects the virtual environment here and serves the demo at [8183/demo](http://127.0.0.1:8183/demo) with the API on 8101. The steps below run the two services directly.

**1. Backend**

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
| `THERMALGEN_CHECKPOINT` | Optional explicit path to a `save_pretrained` directory or a supported notebook `.pt` checkpoint. |
| *(auto)* | Checks an intentionally installed `backend/ml/checkpoints/segfly.spatial.pt` first, then exported model directories, notebook fold checkpoints and the hub. See [inference.py](backend/inference.py). |
| `THERMALGEN_IGNORE_LOCAL_CHECKPOINT` | Set to **`1`** to skip local discovery. An explicit valid `THERMALGEN_CHECKPOINT` still takes precedence. |
| `THERMALGEN_MODEL_ID` | Hugging Face id when no env checkpoint and no usable local folder (default **`xjh19972/ThermalGen-L-2-concat`**). |
| `THERMALGEN_DATASET_IDX` | Class / dataset index for conditioning (default **`7`**). |
| `THERMALGEN_COLORMAP` | Demo PNG palette: **`inferno`** (default), `jet`, `turbo`, `magma`, `plasma`, `viridis`. |
| `THERMALGEN_DEVICE` | `cpu`, `cuda`, or `mps`. |
| `THERMALGEN_PT_ENSEMBLE` | Notebook checkpoints use compatible folds from the training summary by default. Set to `0` to use one checkpoint. |
| `THERMALGEN_ROOT` | Path to `backend/ml/ThermalGen` if not default. |
| `THERMALGEN_ODE_METHOD_MPS` | On Apple GPU, non–fixed-step ODE paths may be swapped for **`rk4`** (MPS float64 limits). |

The first valid prediction loads the model. Later requests reuse the loaded model. If MPS hits a float64 error during prediction, the server retries once on CPU and subsequent predictions reuse the CPU runtime. Forcing an unavailable device returns HTTP 503. Load failures wait 30 seconds before retrying.

With `CFG["AUTO_EXPORT_DEMO_CHECKPOINT"] = True`, a full notebook run exports the fine-tuned model to `backend/ml/checkpoints/thermalgen_finetuned`. Set the flag to `False` to skip the export. Restart the backend when changing checkpoint files after loading a model. Use `GET /api/model-info` to check which model the next prediction will use or which runtime is already loaded.

## API (implemented)

- **`GET /api/health`** reports API liveness with `{ "status": "ok" }`.
- **`GET /api/model-info`** reports `loaded`, `kind`, `device` and an artifact name or Hugging Face model ID.
- **`POST /api/predict`** accepts `image` (base64 RGB), optional `metadata`, and optional `ground_truth_thermal` (base64). The response includes a colorized `thermal_image`, the grayscale `intensity_png`, raster metadata and optional `psnr`, `ssim` and `lpips` scores. Spatial checkpoints also return `interval_radius_png`, `raster.grid_width`, `raster.grid_height` and `raster.outside_training_range`. Model load failures return HTTP 503 with `Retry-After`.
- **`POST /api/evaluate`** accepts `predicted_image` and `ground_truth_image` as matching-size images encoded in base64. Use intensity images for meaningful comparisons. It computes reference metrics independently of ThermalGen. The LPIPS network is reused across evaluations, and per-request scores are cleared after each use. [TorchMetrics state lifecycle](https://lightning.ai/docs/torchmetrics/stable/user-guide/overview)

See **`frontend/src/pages/ApiReference.tsx`** for example payloads.

## Runtime verification

On the engineering branch, a 192 × 128 RGB image and a local trained notebook checkpoint produced the same intensity PNG digest as `71d95ed` on CPU. On the same machine, one process per version measured warm CPU prediction p50 of 112 ms before and 117 ms after, with five timed predictions after the cold request. A reference comparison with local AlexNet weights measured warm evaluation p50 of 139 ms before and 10 ms after, with six timed evaluations after the cold request. PSNR, SSIM and LPIPS were identical. The optimized run on Apple Metal produced the same intensity digest, with warm prediction p50 of 11 ms and warm evaluation p50 of 6 ms. These samples check a single trained fold, cached weights and generated images.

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
thermalpredict-ai/
├── frontend/               # React app, projectData, Demo → /api/predict
├── backend/
│   ├── main.py             # FastAPI app
│   ├── inference.py         # ThermalGen inference
│   ├── Dataset/             # Paired RGB/ and Thermal/ training images
│   └── ml/
│       ├── ThermalGen/      # ThermalGen package (import path for backend)
│       │   └── thermalgen_end_to_end.ipynb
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

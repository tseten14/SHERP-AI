# GEO-Heat-AI — Technical Documentation

Companion to the main [README.md](README.md). The architecture and training notes below focus on the notebook’s fallback UNet. The [inference service](backend/inference.py) also supports ThermalGen model directories. Check `GET /api/model-info` to identify the active model before interpreting a prediction.

## Purpose

**GEO-Heat-AI** (UMich × AWS Hackathon, 2026) translates **RGB drone imagery** into **synthetic thermal** views for urban heat and resilience research. The system comprises a **React** frontend, **FastAPI** inference service, and an inference runtime that supports ThermalGen and notebook checkpoints.

## System architecture

```text
┌─────────────────┐     POST /api/predict      ┌──────────────────────────┐
│  React (Vite)   │ ──────────────────────────► │  FastAPI                 │
│  frontend/      │     (Vite proxy /api)       │  backend/main.py         │
│  localhost:8080  │                            │  backend/inference.py    │
└─────────────────┘                             └────────────┬─────────────┘
                                                             │
                                                  loads fold checkpoint
                                                  from backend/ml/checkpoints/
                                                             │
                                                             ▼
                                                  FallbackConditionalUNet
                                                  (4-level UNet + attention
                                                   + metadata conditioning)
```

## Frontend (`frontend/`)

- **Stack:** Vite, React 18, TypeScript, Tailwind CSS, React Router, Framer Motion.
- **Pages:**
  | Route | Page | Description |
  |-------|------|-------------|
  | `/` | Landing | Hero, stats, project overview |
  | `/demo` | Live Demo | Upload RGB → thermal prediction; optional reference thermal for metrics |
  | `/dataset` | Dataset Explorer | Training data overview, weather metadata display |
  | `/architecture` | Architecture | Model architecture visualization |
  | `/docs` | Documentation | Full technical docs with TOC, code blocks, team credits |

- **Live Demo (`/demo`):**
  - Upload an RGB aerial image → calls `POST /api/predict` → displays **false-color thermal** output (inferno colormap).
  - Optionally upload a **reference thermal** image (same scene) to display **PSNR, SSIM, LPIPS** quality metrics.
  - Switch between false color and grayscale intensity. The raster gives relative intensity without a temperature calibration.
  - Drag-and-drop or click-to-upload with image preview.

- **Data centralization:** Dataset stats, weather metadata, leaderboard rows, and demo API defaults are in `frontend/src/data/projectData.ts`.
- **Dev proxy:** `vite.config.ts` proxies `/api` → `http://127.0.0.1:8000`.

## Backend (`backend/`)

- **Stack:** FastAPI, PyTorch, torchvision, torchmetrics, matplotlib, scikit-learn.

### API endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/health` | Returns `{ "status": "ok" }` |
| `GET` | `/api/model-info` | Returns loaded model source, kind, and device |
| `POST` | `/api/predict` | RGB → thermal prediction with optional metrics |
| `POST` | `/api/evaluate` | Compare a predicted intensity image with a matching reference |

### `POST /api/predict` request body

```json
{
  "image": "<base64 RGB, optional data:image/...;base64, prefix>",
  "metadata": {
    "lat": 42.28,
    "lng": -83.74,
    "timestamp": "2024-08-15T12:00:00Z",
    "weather": {
      "temp": 28.4,
      "humidity": 60,
      "windspeed": 5,
      "wind_dir": 180,
      "radiation": 800,
      "cloud_cover": 20
    }
  },
  "ground_truth_thermal": "<optional base64 reference thermal>"
}
```

### Response excerpt

The full [response schema](backend/main.py) also returns `intensity_png` and `raster` metadata.

```json
{
  "thermal_image": "<base64 PNG, RGB false-color>",
  "psnr": 15.46,
  "ssim": 0.8525,
  "lpips": 0.3077
}
```

Metrics are `null` when no ground truth reference is provided.

### Inference pipeline (`inference.py`)

1. **Decode** base64 RGB to PIL image.
2. **Letterbox** to model resolution (default 384×384 for new architecture, 256×256 for legacy), normalize to \([-1, 1]\).
3. **Load model** using the [configured checkpoint order](README.md#backend-environment-variables).
4. **Predict** with the selected runtime. For notebook UNet checkpoints, metadata conditioning is opt-in via `THERMALGEN_PT_USE_METADATA=1`.
5. **Uncrop** output to original RGB resolution.
6. **Normalize** output range (percentile-based) for the trained model path to use full colormap range.
7. **Apply colormap** (default `inferno`) → RGB false-color PNG.
8. **Compute metrics** (if ground truth provided): PSNR, SSIM, LPIPS (AlexNet, `normalize=False` for \([0,1]\) inputs).

### Notebook checkpoint auto-selection

The backend reads `backend/ml/artifacts/fold_metrics_summary.csv` and picks the checkpoint with the highest composite score (PSNR as tiebreaker). It also loads a matching `refiner_fold_*.pt` if present.

Architecture is auto-detected from checkpoint keys:
- **4-level UNet** (new): `enc4`, `bottleneck` with 512 channels, self-attention, `up3`/`dec3`
- **3-level UNet** (legacy): 256-channel bottleneck, no attention

### MPS (Apple Silicon) handling

If MPS hits a float64 error during inference, the server automatically retries on CPU.

## Machine learning (`backend/ml/`)

### Model architecture: FallbackConditionalUNet

```text
Input RGB (3ch)
    │
    ├─► Enc1 (3→32)  ──────────────────────────────► Dec0 (64→32)
    │       ↓ pool                                        ↑ up0
    ├─► Enc2 (32→64) ─────────────────────────► Dec1 (128→64)
    │       ↓ pool                                   ↑ up1
    ├─► Enc3 (64→128) ───────────────► Dec2 (256→128)
    │       ↓ pool                          ↑ up2
    ├─► Enc4 (128→256) ──────► Dec3 (512→256)
    │       ↓ pool                   ↑ up3
    └─► Bottleneck (256→512)
            ↓ SelfAttention2d
            ↓ FiLM (metadata conditioning)
            └──────────────────────┘

Output: sigmoid → 1-channel thermal [0,1]
```

- **ConvBlock:** Conv3×3 → BatchNorm → SiLU → Conv3×3 → BatchNorm → SiLU
- **SelfAttention2d:** GroupNorm → MultiheadAttention (4 heads) with residual connection
- **FiLM conditioning:** Learned affine transform from metadata vector (γ, β per channel)
- **MetadataAdapter:** MLP fusion of 15 weather/location features + 128-dim satellite embedding → conditioning vector

### Training pipeline (`thermalgen_end_to_end.ipynb`)

| Section | What it does |
|---------|-------------|
| 1 | Setup, imports, config (`CFG` dict) |
| 2–4 | Config with all hyperparameters |
| 5–8 | Data discovery, manifest building, metadata standardization |
| 9–10 | Fold assignment (GroupKFold) |
| 11 | Main K-fold training loop |
| 11.5 | Fine-tuning pass with lower LR |
| 12 | Residual refiner training (optional, `ENABLE_REFINER`) |
| 13 | Postprocessing (affine calibration) |
| 14 | Test-time augmentation and ensemble evaluation |
| 15 | Test inference and submission generation |
| 16 | Summary and artifact paths |

### Current training configuration

| Parameter | Value | Description |
|-----------|-------|-------------|
| `EPOCHS` | 60 | Main training epochs per fold |
| `IMAGE_SIZE` | 384 | Input resolution (letterboxed) |
| `BATCH_SIZE` | 4 | Reduced for higher resolution |
| `N_FOLDS` | 3 | Cross-validation folds |
| `LR` | 2e-4 | Initial learning rate |
| `FINETUNE_EPOCHS` | 15 | Fine-tuning epochs |
| `FINETUNE_LR` | 5e-5 | Fine-tuning learning rate |
| `REFINER_EPOCHS` | 5 | Residual refiner epochs |
| `LOSS_W_CHARB` | 1.0 | Charbonnier loss weight |
| `LOSS_W_ONE_MINUS_MSSSIM` | 0.4 | MS-SSIM loss weight |
| `LOSS_W_LPIPS` | 0.3 | Perceptual loss weight |
| `LOSS_W_GRAD` | 0.1 | Gradient (Sobel) loss weight |
| `LOSS_W_STATS` | 0.05 | Scene statistics loss weight |

### Data augmentations (training)

- Horizontal flip (50%)
- Vertical flip (30%)
- Random 90°/180°/270° rotation (25%)
- Brightness jitter ×0.85–1.15 (40%)
- Brightness shift ±0.05 (20%)
- Gaussian noise σ=0.02 (15%)

### Loss function

The total loss combines five components:

1. **Charbonnier loss** — smooth L1 for pixel accuracy
2. **1 − MS-SSIM** — multi-scale structural similarity
3. **LPIPS** (AlexNet) — perceptual similarity
4. **Gradient loss** (Sobel) — edge preservation
5. **Scene statistics loss** — mean/std matching between prediction and target

### ThermalGen fine-tuning path

The notebook includes `try_build_thermalgen_model()` which attempts to load **ThermalGen-L-2-concat** (600M params) from HuggingFace and wrap it with a metadata adapter + calibration head. When available, this replaces the fallback UNet as the training backbone. Set `TRY_PRETRAINED_THERMALGEN: True` in config (default).

### Training artifacts

| Path | Content |
|------|---------|
| `backend/ml/checkpoints/fold_*_best.pt` | Base fold checkpoints |
| `backend/ml/checkpoints/fold_*_best_ft.pt` | Fine-tuned fold checkpoints |
| `backend/ml/checkpoints/refiner_fold_*.pt` | Residual refiner checkpoints |
| `backend/ml/artifacts/fold_metrics_summary.csv` | Per-fold metrics and preferred checkpoint paths |
| `backend/ml/artifacts/train_manifest_processed.csv` | Processed training manifest |
| `backend/ml/artifacts/meta_scaler.json` | Feature normalization statistics |
| `backend/ml/oof_preds/` | Out-of-fold prediction arrays |
| `backend/ml/logs/` | Training and fine-tuning logs |
| `backend/ml/submissions/` | Test submission CSVs |

### Dataset

- **~420 paired RGB/thermal images** from drone flights over the Ann Arbor area.
- Primary location: `backend/Dataset/RGB/` and `backend/Dataset/Thermal/` (same filenames).
- Fallback: `backend/ml/data/Train_2 2/Data/RGB/` and `.../Thermal/`.
- **15 weather/location features** per image (temperature, humidity, wind, solar radiation, cloud cover, time-of-day cyclical features, lat/lng).
- **128-dim satellite embeddings** from AlphaEarth-style TIFF files (when available).
- Weather data source: Open-Meteo API via `Weather_data_and_code/drone_and_weather_metadata.json`.

## Evaluation metrics

| Metric | Range | Interpretation |
|--------|-------|----------------|
| **PSNR** | 0–∞ dB | Pixel fidelity vs reference; **higher** is better |
| **SSIM** | 0–1 | Structural/texture similarity; **higher** is better |
| **LPIPS** | 0–1 | Perceptual distance (AlexNet); **lower** is better |

Metrics require a **reference thermal image** of the same scene. Without one, the API returns `null` and the demo hides the metric cards.

## Environment variables

| Variable | Purpose |
|----------|---------|
| `THERMALGEN_CHECKPOINT` | Explicit path to a `.pt` file or `save_pretrained` directory |
| `THERMALGEN_IGNORE_LOCAL_CHECKPOINT` | Set `1` to skip local checkpoints and use hub model |
| `THERMALGEN_MODEL_ID` | HuggingFace model ID for hub fallback (default: `xjh19972/ThermalGen-L-2-concat`) |
| `THERMALGEN_DATASET_IDX` | Dataset class index for ThermalGen conditioning (default: `7`) |
| `THERMALGEN_COLORMAP` | Thermal colormap: `inferno` (default), `jet`, `turbo`, `magma`, `plasma`, `viridis` |
| `THERMALGEN_DEVICE` | Force device: `cpu`, `cuda`, or `mps` |
| `THERMALGEN_PT_TTA` | Enable test-time augmentation for `.pt` inference (`0` default) |
| `THERMALGEN_PT_ENSEMBLE` | Enable multi-fold ensemble for `.pt` inference (`0` default) |
| `THERMALGEN_PT_USE_METADATA` | Use API metadata for conditioning (`0` default) |

## References

- **ThermalGen** — RGB→thermal flow matching + SiT; [arplaboratory/ThermalGen](https://github.com/arplaboratory/ThermalGen), [paper (NeurIPS 2025)](https://arxiv.org/abs/2509.24878), HuggingFace: `xjh19972/ThermalGen-L-2-concat`.
- **Hackathon** — UMich Center for Global Health Equity, MIDAS, AWS.
- **Data** — Drone imagery by Keenan Gibbons / SmithGroup; weather from Open-Meteo.
- **Satellite** — AlphaEarth embeddings (placeholder in current pipeline).

# Running the ThermalGen end-to-end notebook

The notebook covers manifests, cross-validation folds, the ThermalGen backbone and conditioning, losses, and optional test predictions. Section 12 fine-tunes SiT with flow matching and saves the checkpoint to `backend/ml/checkpoints/thermalgen_finetuned` for the FastAPI backend. The notebook detects the ThermalPredict product root and expects the input data and JSON files there. [Notebook](../backend/ml/ThermalGen/thermalgen_end_to_end.ipynb)

Training **`CFG`** lists **`backend/Dataset/RGB`** and **`.../Thermal`** first, with fallbacks to `backend/ml/data/Train_2 2/Data/` and legacy `ML/data/` paths.

## 1. Data layout

- **`backend/Dataset/RGB`** and **`.../Thermal`** — paired files with the **same filename** (e.g. `0.JPG`). Place your dataset here directly.

  If your data lives elsewhere (e.g. `~/Downloads/Train_2 2`), you can symlink:

  ```bash
  cd /path/to/thermalpredict-AI
  ln -sfn "$HOME/Downloads/Train_2 2" backend/Dataset
  ```

- **Missing images** (e.g. RGB 6–56) are automatically skipped — only images present in BOTH `RGB/` and `Thermal/` are used for training.

- **`Test/RGB`** / **`Test_2/RGB`** — optional for real test inference. The notebook config includes the training RGB as a test source so a smoke run works **without** a separate test set.

## 2. Metadata JSON (required)

The notebook reads:

- `train_test_split.json` — map each `sample_id` (filename) to `[raw_thermal_name, raw_rgb_name]` (see notebook Section 3).
- `Weather_data_and_code/drone_and_weather_metadata.json` — per-key metadata (weather, lat/lng, timestamp).

Generate stubs from your paired folders:

```bash
python backend/ml/scripts/prepare_end_to_end_data.py
```

Replace with your real competition JSON when available.

## 3. Python environment

Use the same Python environment as `backend/ml/ThermalGen`. Run these commands from `products/climate/thermalpredict-ai`.

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt
pip install -r requirements-notebook.txt
```

## 4. ThermalGen code path

The notebook loads **`backend/ml/ThermalGen`** (not `Baseline_Model/ThermalGen`). Default model id in the notebook is **`xjh19972/ThermalGen-L-2-concat`** (smaller than XL).

## 5. Smoke vs full training

The checked-in notebook may use **short-run** settings in `CFG` (e.g. `MAX_TRAIN_SAMPLES`, `EPOCHS`, `N_FOLDS`, `USE_ALPHAEARTH: False`) so it finishes in reasonable time. For a full competition run, restore:

- `MAX_TRAIN_SAMPLES` / `MAX_TEST_SAMPLES` → `None`
- `EPOCHS`, `N_FOLDS`, `BATCH_SIZE`, `USE_ALPHAEARTH`, `ENABLE_TTA` as needed
- `TEST_RGB_DIRS` → remove `Train_2 2/RGB` if you have a real held-out test folder

## 6. Execute

From `products/climate/thermalpredict-ai`, execute the notebook and save a separate copy.

```bash
jupyter nbconvert --to notebook --execute backend/ml/ThermalGen/thermalgen_end_to_end.ipynb \
  --output thermalgen_end_to_end_executed.ipynb \
  --output-dir backend/ml \
  --ExecutePreprocessor.timeout=7200
```

Or open the notebook in Jupyter / VS Code and **Run All**. First run downloads Hugging Face weights and can take a long time.

Artifacts are written under **`backend/ml/artifacts/`**, **`backend/ml/checkpoints/`**, **`backend/ml/oof_preds/`**, **`backend/ml/test_preds/`**, **`backend/ml/submissions/`**, **`backend/ml/logs/`** as configured in `CFG`.

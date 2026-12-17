# SAM 3 model service

Lightweight FastAPI worker that runs **only** segmentation inference. The review API (`backend/pipeline`) calls it over HTTP; it does not connect to Postgres.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Device, model load state, engine id |
| POST | `/detect` | Multipart image; query `mode=satellite|streetview`, `engine=sam3` |

Response includes `image_width`, `image_height`, and `detections[]` with pixel-space polygons.

## Run locally

```sh
npm run dev:model
# or
bash scripts/dev/dev-model.sh
```

Requires `.venv-model` with `backend/model_service/requirements.txt`. Set `SAM3_MODEL_DIR` to the downloaded SAM 3 snapshot directory and `SAM3_DEVICE=mps` on Apple Silicon. Once the snapshot is on disk, the worker runs offline.

The integrated SherpAI development server shares this worker between A2 Building Footprints and SAM 3 requests from CV Scan Satellite. Both can use the same Apple GPU model instance.

## Files

| File | Purpose |
| --- | --- |
| `app.py` | FastAPI routes and request validation |
| `sam3_service.py` | Model load, preprocess, inference, polygon decode |
| `requirements.txt` | Torch, transformers, FastAPI stack |

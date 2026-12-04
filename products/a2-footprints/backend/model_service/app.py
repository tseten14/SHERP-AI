"""Isolated SAM 3 service for a locally installed checkpoint."""
from contextlib import asynccontextmanager
from pathlib import Path
import logging
import os
import threading

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from PIL import UnidentifiedImageError

logger = logging.getLogger("uvicorn.error")
MAX_IMAGE_BYTES = 25_000_000
INFERENCE_LOCK = threading.Lock()


def checkpoint():
    raw = os.getenv("SAM3_MODEL_DIR", "").strip()
    path = Path(raw).expanduser() if raw else None
    return path if path and path.is_dir() and (path / "config.json").is_file() else None


def preload_model() -> bool:
    from sam3_service import load_sam3

    with INFERENCE_LOCK:
        return load_sam3()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if not checkpoint():
        logger.warning("SAM 3 needs SAM3_MODEL_DIR set to a local model snapshot.")
    else:
        try:
            if not await run_in_threadpool(preload_model):
                logger.warning("SAM 3 preload failed. The next scan will retry loading the model.")
        except ImportError:
            logger.warning("SAM 3 preload needs the model worker dependencies.")
    yield


app = FastAPI(title="Ann Arbor Segmentation", lifespan=lifespan)


@app.get("/health")
def health():
    device = "unknown"
    model_loaded = False
    try:
        from sam3_service import active_device, _model

        device = active_device()
        model_loaded = _model is not None
    except Exception:
        pass
    return {
        "configured": checkpoint() is not None,
        "weights_downloaded_by_service": False,
        "device": device,
        "model_loaded": model_loaded,
        "sam3_device_env": os.getenv("SAM3_DEVICE", ""),
    }


@app.post("/detect")
def detect(file: UploadFile = File(...), mode: str = Query("satellite", pattern="^(satellite|streetview)$"),
           engine: str = Query("sam3", pattern="^sam3$")):
    if not checkpoint():
        raise HTTPException(503, "Set SAM3_MODEL_DIR to an approved, locally installed SAM 3 model snapshot.")
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(415, "An image is required.")
    image = file.file.read(MAX_IMAGE_BYTES + 1)
    if not image or len(image) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "The image is empty or too large.")
    try:
        from sam3_service import run_detection
        with INFERENCE_LOCK:
            return {**run_detection(image, mode=mode), "engine": engine}
    except ImportError as exc:
        raise HTTPException(503, "Install the optional SAM 3 worker dependencies.") from exc
    except UnidentifiedImageError as exc:
        raise HTTPException(400, "Choose a valid image file.") from exc
    except RuntimeError as exc:
        raise HTTPException(503, "SAM 3 could not load or run. Check model files and GPU/MPS memory.") from exc

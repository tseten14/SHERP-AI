from __future__ import annotations

import traceback
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from inference import predict_rgb_to_thermal, get_model_info, evaluate_images, InvalidImage


@asynccontextmanager
async def lifespan(app: FastAPI):
    info = get_model_info()
    if info["kind"] in ("local", "local_pt"):
        print(f"\n{'='*60}")
        print(f"  Trained model found: {info['source']}")
        if info["kind"] == "local_pt":
            print("  Format: notebook .pt checkpoint")
        print(f"  Device: {info['device']}")
        print(f"{'='*60}\n")
    elif info["kind"] in ("env", "env_pt"):
        print(f"\n  Model from THERMALGEN_CHECKPOINT: {info['source']}\n")
    else:
        print(f"\n{'='*60}")
        print(f"  No trained model found — will download from Hugging Face")
        print(f"  Run thermalgen_end_to_end.ipynb to train on your dataset.")
        print(f"{'='*60}\n")
    from inference import _get_model
    _get_model()
    yield


app = FastAPI(title="GEO-Heat-AI API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PredictBody(BaseModel):
    image: str = Field(..., description="Base64-encoded RGB image (optional data: URL prefix allowed)")
    metadata: dict | None = None
    ground_truth_thermal: str | None = Field(
        default=None,
        description="Optional base64 thermal ground truth for PSNR/SSIM/LPIPS",
    )


class RasterInfo(BaseModel):
    width: int
    height: int
    kind: str
    units: str
    grid_size: int
    colormap: str
    display_stretch: str
    model: str
    temperature_calibration: str | None = None


class EvaluateBody(BaseModel):
    predicted_image: str
    ground_truth_image: str


@app.post("/api/evaluate")
def evaluate_endpoint(body: EvaluateBody):
    try:
        return evaluate_images(body.predicted_image, body.ground_truth_image)
    except InvalidImage as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class PredictResponse(BaseModel):
    thermal_image: str
    intensity_png: str
    raster: RasterInfo
    psnr: float | None = None
    ssim: float | None = None
    lpips: float | None = None


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/model-info")
def model_info():
    """Check which model the backend is using (trained vs hub)."""
    return get_model_info()


@app.post("/api/predict", response_model=PredictResponse)
def predict_endpoint(body: PredictBody):
    try:
        return predict_rgb_to_thermal(body.image, body.ground_truth_thermal, metadata=body.metadata)
    except InvalidImage as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e)) from e

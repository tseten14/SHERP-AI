from __future__ import annotations

import logging
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from inference import (
    MAX_BASE64_LENGTH,
    MODEL_RETRY_SECONDS,
    InvalidImage,
    ModelUnavailable,
    evaluate_images,
    get_model_info,
    predict_rgb_to_thermal,
)

logger = logging.getLogger(__name__)
MAX_IMAGE_FIELD_LENGTH = MAX_BASE64_LENGTH + 128  # Allow a standard image data URL prefix.


app = FastAPI(title="GEO-Heat-AI API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv(
            "THERMALPREDICT_CORS_ORIGINS",
            "http://127.0.0.1:8080,http://localhost:8080,http://127.0.0.1:8183,http://localhost:8183",
        ).split(",")
        if origin.strip() and origin.strip() != "*"
    ],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.exception_handler(RequestValidationError)
async def invalid_request(_request, exc):
    return JSONResponse(
        status_code=422,
        content={"detail": [{"loc": list(error["loc"]), "msg": error["msg"], "type": error["type"]}
                            for error in exc.errors()]},
    )


class PredictBody(BaseModel):
    image: str = Field(
        ...,
        max_length=MAX_IMAGE_FIELD_LENGTH,
        description="Base64-encoded RGB image (optional data: URL prefix allowed)",
    )
    metadata: dict | None = None
    ground_truth_thermal: str | None = Field(
        default=None,
        max_length=MAX_IMAGE_FIELD_LENGTH,
        description="Optional base64 thermal ground truth for PSNR/SSIM/LPIPS",
    )


class RasterInfo(BaseModel):
    width: int
    height: int
    kind: str
    units: str
    grid_size: int
    grid_width: int | None = None
    grid_height: int | None = None
    training_palette: str | None = None
    outside_training_range: bool | None = None
    colormap: str
    display_stretch: str
    model: str
    temperature_calibration: str | None = None


class EvaluateBody(BaseModel):
    predicted_image: str = Field(max_length=MAX_IMAGE_FIELD_LENGTH)
    ground_truth_image: str = Field(max_length=MAX_IMAGE_FIELD_LENGTH)


@app.post("/api/evaluate")
def evaluate_endpoint(body: EvaluateBody):
    try:
        return evaluate_images(body.predicted_image, body.ground_truth_image)
    except InvalidImage as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class PredictResponse(BaseModel):
    thermal_image: str
    intensity_png: str
    interval_radius_png: str | None = None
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
    info = get_model_info()
    if info["kind"] != "hub":
        info["source"] = Path(info["source"]).name
    return info


@app.post("/api/predict", response_model=PredictResponse, response_model_exclude_unset=True)
def predict_endpoint(body: PredictBody):
    try:
        return predict_rgb_to_thermal(body.image, body.ground_truth_thermal, metadata=body.metadata)
    except InvalidImage as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ModelUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail="Thermal prediction model is unavailable. Try again shortly.",
            headers={"Retry-After": str(MODEL_RETRY_SECONDS)},
        ) from exc
    except Exception as exc:
        logger.exception("Thermal prediction failed")
        raise HTTPException(status_code=500, detail="Thermal prediction failed. Please try again.") from exc

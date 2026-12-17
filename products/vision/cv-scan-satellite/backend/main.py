# FastAPI backend for scene detection: SMP U-Net buildings, SAM 3, YOLO v9, YOLO v8-world.
# Exposes /detect for uploaded images, /export/gis for researcher GIS bundles, and /streetview.
import os

# SAM 3.1 uses a few CUDA-only kernels. Metal must see this before torch imports.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import io
import logging
import math
import zipfile
from asyncio import Lock
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx
from PIL import Image

from fastapi import FastAPI, File, UploadFile, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from building_segmentation_service import run_smp_building_detection
from entrances import get_entrances, get_cta_entrances
from gis.export import export_gis_bundle
from gis.georef import GeorefBounds
from pipeline import run_building_pipeline
from sam3_service import run_detection, load_sam3
from sam31_service import run_sam31_detection
from yolo_service import run_yolo_detection
from yolo_world_service import run_yolo_world_detection

logger = logging.getLogger("uvicorn.error")
SAM3_SHARED_SOCKET = os.getenv("SAM3_SHARED_SOCKET")
MAX_IMAGE_BYTES = 25_000_000
MAX_IMAGE_PIXELS = 16_000_000
UPLOAD_FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
INFERENCE_LOCK = Lock()


app = FastAPI(
    title="CV-SCAN-GEOAI Detection API",
    description=(
        "Scene detection via SMP U-Net (satellite buildings), SAM 3, YOLO v9, or YOLO v8-world "
        "— ?engine=smp|sam3|sam3.1|yolo|yolo_world"
    ),
)


@app.on_event("startup")
async def startup():
    # FastAPI startup hook.

    # We eagerly attempt to load the heavy SAM 3 model once when the server boots so
    # the first user request does not pay the model download/initialization cost.

    # If SAM 3 cannot be loaded (missing Hugging Face access, missing token, etc.),
    # we do *not* crash the server; endpoints will fail later with a clear error.
    if SAM3_SHARED_SOCKET:
        return
    try:
        load_sam3()
    except Exception as e:
        logger.warning(f"SAM 3 preload skipped: {e}")


app.add_middleware(
    # Allow the frontend (running on a different port) to call this API.
    # This is required for browser fetch() requests to /detect and /streetview-image.
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:8080", "http://127.0.0.1:5173", "http://127.0.0.1:8080"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health():
    result = {"status": "ok"}
    if SAM3_SHARED_SOCKET:
        transport = httpx.AsyncHTTPTransport(uds=SAM3_SHARED_SOCKET)
        try:
            async with httpx.AsyncClient(transport=transport, timeout=1) as client:
                response = await client.get("http://localhost/health")
                response.raise_for_status()
                result["sam3"] = response.json()
        except httpx.HTTPError:
            result["sam3"] = {"model_loaded": False}
    return result


_GMAPS_EMBED_KEY = os.environ.get("GOOGLE_STREET_VIEW_API_KEY", "")


@app.get("/streetview-image")
async def streetview_image(
    lat: float = Query(..., ge=-90, le=90),
    lng: float = Query(..., ge=-180, le=180),
    heading: float = Query(0, allow_inf_nan=False),
):
    # Fetch a single Street View image facing toward the pin location.
    if not _GMAPS_EMBED_KEY:
        raise HTTPException(503, "Set GOOGLE_STREET_VIEW_API_KEY to enable Street View imagery")

    # User-Agent can help avoid some automated-request throttling from the provider.
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )
    }

    try:
        # We use the Google Street View metadata endpoint to resolve the panorama id (pano_id)
        # that is closest to the requested lat/lng.

        # Then we request a 640x640 thumbnail tile at the computed heading so that
        # the resulting image faces toward the selected pin.
        async with httpx.AsyncClient(timeout=20, headers=headers, follow_redirects=False) as client:
            meta_resp = await client.get(
                "https://maps.googleapis.com/maps/api/streetview/metadata",
                params={"location": f"{lat},{lng}", "source": "outdoor", "key": _GMAPS_EMBED_KEY},
            )
            if meta_resp.status_code != 200:
                raise HTTPException(502, "Street view metadata lookup failed")

            meta = meta_resp.json()
            if meta.get("status") != "OK":
                raise HTTPException(
                    404,
                    "No street view panorama found near this location. "
                    "Try dropping the pin on a road.",
                )

            pano_id = meta["pano_id"]
            pano_lat = meta.get("location", {}).get("lat", lat)
            pano_lng = meta.get("location", {}).get("lng", lng)

            # Compute heading from panorama position toward the dropped pin
            d_lat = lat - pano_lat
            d_lng = lng - pano_lng
            if abs(d_lat) > 1e-7 or abs(d_lng) > 1e-7:
                face_heading = math.degrees(math.atan2(d_lng, d_lat)) % 360
            else:
                face_heading = heading % 360

            logger.info(f"Resolved pano_id={pano_id}, heading={face_heading:.1f}° for ({lat}, {lng})")

            img_resp = await client.get(
                "https://streetviewpixels-pa.googleapis.com/v1/thumbnail",
                params={
                    "panoid": pano_id, "cb_client": "search.revgeo_and_hierarchicalsearch.geoname",
                    "w": 640, "h": 640, "yaw": face_heading, "pitch": 0, "thumbfov": 90,
                },
            )
            if img_resp.status_code != 200:
                raise HTTPException(502, "Failed to fetch street view image")

            content_type = img_resp.headers.get("content-type", "")
            if "image" not in content_type:
                raise HTTPException(502, "Street view returned non-image response")

            return Response(content=img_resp.content, media_type="image/jpeg")

    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        logger.warning("Street View fetch failed (%s)", type(exc).__name__)
        raise HTTPException(502, "Street View imagery is unavailable.") from exc


# --- Venue Finder (transit entrances) — proxied from frontend as /api/entrances* ---


@app.get("/entrances")
def search_entrances(
    query: str = Query(..., min_length=1, description="Station or location name"),
    lat_min: float | None = Query(None, description="Bounding box lat min"),
    lat_max: float | None = Query(None, description="Bounding box lat max"),
    lon_min: float | None = Query(None, description="Bounding box lon min"),
    lon_max: float | None = Query(None, description="Bounding box lon max"),
):
    """GTFS-derived transit entrances (merged from venue-finder-ai backend)."""
    results = get_entrances(
        query=query,
        lat_min=lat_min,
        lat_max=lat_max,
        lon_min=lon_min,
        lon_max=lon_max,
    )
    return {"entrances": results}


@app.get("/entrances/cta")
def cta_entrances(
    lat_min: float | None = Query(None, description="Bounding box lat min"),
    lat_max: float | None = Query(None, description="Bounding box lat max"),
    lon_min: float | None = Query(None, description="Bounding box lon min"),
    lon_max: float | None = Query(None, description="Bounding box lon max"),
):
    """Chicago CTA entrances from backend/data/entrances/cta.txt."""
    results = get_cta_entrances(
        lat_min=lat_min,
        lat_max=lat_max,
        lon_min=lon_min,
        lon_max=lon_max,
    )
    return {"entrances": results}


def validate_image(image_bytes: bytes, content_type: str) -> tuple[int, int]:
    try:
        with Image.open(io.BytesIO(image_bytes), formats=tuple(UPLOAD_FORMATS)) as image:
            if UPLOAD_FORMATS[image.format] != content_type:
                raise HTTPException(415, "The file format must match its image type.")
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise HTTPException(413, "The image exceeds the supported resolution.")
            image.load()
            return image.size
    except Image.DecompressionBombError as exc:
        raise HTTPException(413, "The image exceeds the supported resolution.") from exc
    except (OSError, ValueError) as exc:
        raise HTTPException(400, "Choose a valid JPEG, PNG, or WebP image.") from exc


async def read_upload(file: UploadFile) -> tuple[bytes, tuple[int, int]]:
    content_type = file.content_type or ""
    if content_type not in UPLOAD_FORMATS.values():
        raise HTTPException(415, "Choose a JPEG, PNG, or WebP image.")
    if file.size is not None and file.size > MAX_IMAGE_BYTES:
        raise HTTPException(413, "The image exceeds the supported file size.")
    try:
        image_bytes = await file.read(MAX_IMAGE_BYTES + 1)
    except OSError as exc:
        raise HTTPException(400, "The uploaded file could not be read.") from exc
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "The image exceeds the supported file size.")
    if not image_bytes:
        raise HTTPException(400, "The uploaded file is empty.")
    return image_bytes, await run_in_threadpool(validate_image, image_bytes, content_type)


async def run_local_model(function, *args, **kwargs):
    # YOLO World changes a shared model's class prompts before a prediction.
    async with INFERENCE_LOCK:
        return await run_in_threadpool(function, *args, **kwargs)


@app.post("/detect")
async def detect(
    file: UploadFile = File(...),
    mode: str = Query("streetview", pattern="^(streetview|satellite)$"),
    engine: str | None = Query(
        None,
        pattern="^(smp|unet|sam3|sam3\\.1|yolo|yolov9|yolo26|yolo_world|yoloworld)$",
    ),
):
    # Keep implicit satellite requests on U-Net and use an entrance-capable
    # model for implicit street-level requests.
    engine = engine or ("smp" if mode == "satellite" else "sam3")
    # Normalize legacy query values to canonical engine ids.
    yolo_aliases = ("yolo", "yolov9", "yolo26")
    yolo_world_aliases = ("yolo_world", "yoloworld")
    smp_aliases = ("smp", "unet")
    if engine in yolo_aliases:
        engine_effective = "yolo"
    elif engine in yolo_world_aliases:
        engine_effective = "yolo_world"
    elif engine in smp_aliases:
        engine_effective = "smp"
    else:
        engine_effective = engine

    if engine_effective == "smp" and mode != "satellite":
        raise HTTPException(400, "SMP U-Net supports satellite buildings only. Choose SAM 3, SAM 3.1, or YOLO for Street View.")

    image_bytes, _ = await read_upload(file)
    logger.info("POST /detect mode=%s engine=%s bytes=%s", mode, engine_effective, len(image_bytes))

    try:
        if engine_effective == "smp":
            return await run_local_model(run_smp_building_detection, image_bytes, mode=mode)
        if engine_effective == "yolo":
            return await run_local_model(run_yolo_detection, image_bytes, mode=mode)
        if engine_effective == "yolo_world":
            return await run_local_model(run_yolo_world_detection, image_bytes, mode=mode)
        if engine_effective == "sam3.1":
            try:
                return await run_local_model(run_sam31_detection, image_bytes, mode)
            except RuntimeError as exc:
                raise HTTPException(503, str(exc)) from exc
        if SAM3_SHARED_SOCKET:
            return await detect_with_shared_sam3(image_bytes, file.content_type, mode)
        return await run_local_model(run_detection, image_bytes, mode)
    except HTTPException:
        raise
    except FileNotFoundError as exc:
        logger.warning("Detection model asset missing: %s", exc)
        raise HTTPException(
            503, "This model’s weights are unavailable on the server. Choose another model."
        ) from exc
    except Exception as exc:
        logger.exception("Detection failed")
        raise HTTPException(500, "Image detection failed. Please try again.") from exc


async def detect_with_shared_sam3(image: bytes, content_type: str, mode: str) -> dict:
    transport = httpx.AsyncHTTPTransport(uds=SAM3_SHARED_SOCKET)
    try:
        async with httpx.AsyncClient(transport=transport, timeout=httpx.Timeout(90, connect=3)) as client:
            response = await client.post(
                "http://localhost/detect",
                params={"engine": "sam3", "mode": mode},
                files={"file": ("capture", image, content_type)},
            )
            if response.status_code in (400, 413, 415, 429, 503):
                raise HTTPException(response.status_code, response.json()["detail"])
            response.raise_for_status()
            return response.json()
    except httpx.TimeoutException as exc:
        raise HTTPException(504, "SAM 3 timed out. Try a smaller image and run the scan again.") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(503, "The local SAM 3 worker is starting or unavailable. Try again shortly.") from exc


@app.post("/export/gis")
async def export_gis(
    file: UploadFile = File(...),
    west: float | None = Query(None, description="Map bounds west longitude (WGS84)"),
    south: float | None = Query(None, description="Map bounds south latitude (WGS84)"),
    east: float | None = Query(None, description="Map bounds east longitude (WGS84)"),
    north: float | None = Query(None, description="Map bounds north latitude (WGS84)"),
    bundle: bool = Query(
        True,
        description="When true, return a zip containing GeoJSON, KML, and Shapefile",
    ),
):
    """
    Run SMP building segmentation and export WGS84 GIS artifacts for researchers.

    Supply map bounds (west/south/east/north) to georeference PNG/JPEG captures.
    Without bounds, exports still succeed but contain empty geometries.
    """
    image_bytes, (width, height) = await read_upload(file)
    bounds_values = [west, south, east, north]
    if any(v is not None for v in bounds_values):
        if any(v is None for v in bounds_values):
            raise HTTPException(400, "Provide all bounds: west, south, east, north")
        if not (-180 <= west < east <= 180 and -85.051129 <= south < north <= 85.051129):
            raise HTTPException(400, "Bounds must describe a north-up Web Mercator viewport within one world")
        georef_bounds = GeorefBounds(
            west=west,  # type: ignore[arg-type]
            south=south,  # type: ignore[arg-type]
            east=east,  # type: ignore[arg-type]
            north=north,  # type: ignore[arg-type]
            image_width=width,
            image_height=height,
        )
    else:
        georef_bounds = None

    try:
        return await run_local_model(build_gis_response, image_bytes, georef_bounds, bundle)
    except FileNotFoundError as exc:
        logger.warning("GIS model or export asset is missing: %s", exc)
        raise HTTPException(503, "A required GIS export asset is unavailable.") from exc
    except Exception as exc:
        logger.exception("GIS export pipeline failed")
        raise HTTPException(500, "GIS export failed. Please try again.") from exc


def build_gis_response(image_bytes: bytes, georef_bounds: GeorefBounds | None, bundle: bool) -> Response:
    pipeline_result = run_building_pipeline(image_bytes, georef_bounds=georef_bounds)
    gdf = pipeline_result["geodataframe"]
    building_count = len(gdf)

    with TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        paths = export_gis_bundle(gdf, tmp, stem="buildings")

        if not bundle:
            geojson_bytes = paths["geojson"].read_bytes()
            return Response(
                content=geojson_bytes,
                media_type="application/geo+json",
                headers={
                    "Content-Disposition": 'attachment; filename="buildings.geojson"',
                    "X-Buildings-Count": str(building_count),
                },
            )

        bundle_path = tmp / "buildings_gis_bundle.zip"
        with zipfile.ZipFile(bundle_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(paths["geojson"], arcname="buildings.geojson")
            zf.write(paths["kml"], arcname="buildings.kml")
            zf.write(paths["shapefile"], arcname="buildings_shapefile.zip")

        return Response(
            content=bundle_path.read_bytes(),
            media_type="application/zip",
            headers={
                "Content-Disposition": 'attachment; filename="buildings_gis_bundle.zip"',
                "X-Buildings-Count": str(building_count),
            },
        )

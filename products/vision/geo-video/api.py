"""Loopback, single-process prototype. Secret handles are never written to exports."""

import asyncio
import json
import os
import secrets
import shutil
import sys
import tempfile
import time
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from models import LABELS, Options, ProviderName
from vision.road_provider import RoadVision, ready
from vision.sam3 import Sam3Dashcam
from vision.sam3 import ready as sam3_ready
from vision.sam31 import ready as sam31_ready
from vision.yolo import YOLO11n
from vision.yolo import ready as yolo_ready
from weights import verified

BASE = Path(__file__).resolve().parent
LIMIT = int(os.getenv("GEOVIDEO_MAX_BYTES", str(2 * 1024**3)))
ACTIVE = {"queued", "processing"}
OUTPUTS = {
    "frames.csv": "text/csv",
    "summary.json": "application/json",
    "tracks.json": "application/json",
    "events.json": "application/json",
    "sites.geojson": "application/geo+json",
    "review.mp4": "video/mp4",
    "annotated.mp4": "video/mp4",
    "observations.ndjson": "application/x-ndjson",
}


@dataclass
class Job:
    folder: Path
    data: dict = field(
        default_factory=lambda: {"video_id": uuid4().hex, "status": "uploading"}
    )
    expiry: float = field(default_factory=lambda: time.time() + 3600)
    task: asyncio.Task | None = None
    started: float | None = None
    pages: list = field(default_factory=list)

    def clear_outputs(self):
        for name in (*OUTPUTS, "index.json", "request.json"):
            (self.folder / name).unlink(missing_ok=True)
        self.pages = []

    def snapshot(self):
        status = self.data.copy()
        if self.started:
            elapsed = time.monotonic() - self.started
            status.update(
                elapsed=elapsed, fps=status.get("frames", 0) / max(0.001, elapsed)
            )
        size = sum(p.stat().st_size for p in self.folder.iterdir() if p.is_file())
        return {**status, "expires": self.expiry, "storage_bytes": size}


jobs: dict[str, Job] = {}


async def remove(key):
    job = jobs.pop(key, None)
    if job:
        if job.task and not job.task.done():
            job.task.cancel()
            with suppress(asyncio.CancelledError):
                await job.task
        shutil.rmtree(job.folder, ignore_errors=True)


async def reap():
    while True:
        await asyncio.sleep(30)
        for key, j in list(jobs.items()):
            if j.expiry < time.time() and j.data["status"] not in ACTIVE:
                await remove(key)


@asynccontextmanager
async def lifespan(app):
    parent = os.getenv("GEOVIDEO_DATA_DIR")
    if parent:
        Path(parent).expanduser().mkdir(mode=0o700, parents=True, exist_ok=True)
        parent = Path(parent).expanduser().resolve()
    with tempfile.TemporaryDirectory(
        prefix="sherpai-geovideo-", dir=parent
    ) as directory:
        app.state.root = Path(directory)
        app.state.queue = asyncio.Semaphore(1)
        app.state.probe = asyncio.Semaphore(1)
        cleanup = asyncio.create_task(reap())
        try:
            yield
        finally:
            cleanup.cancel()
            with suppress(asyncio.CancelledError):
                await cleanup
            for key in list(jobs):
                await remove(key)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.middleware("http")
async def boundary(request: Request, call_next):
    if request.method not in ("HEAD", "GET"):
        origin = request.headers.get("origin")
        if request.headers.get("x-geovideo") != "1" or (
            origin and origin != "http://" + request.headers.get("host", "")
        ):
            return Response(status_code=403)
        if (
            request.url.path != "/videos"
            and "/sidecars/" not in request.url.path
            and (
                not request.headers.get("content-length", "0").isdecimal()
                or int(request.headers.get("content-length", "0")) > 4096
                or "transfer-encoding" in request.headers
            )
        ):
            return Response(status_code=413)
    response = await call_next(request)
    response.headers.update(
        {
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Security-Policy": "default-src 'self'; object-src 'none'; media-src 'self' blob:; frame-ancestors http://localhost:* http://127.0.0.1:*; base-uri 'none'",
        }
    )
    return response


def get(key):
    if key not in jobs:
        raise HTTPException(404, "Recording expired or deleted.")
    return jobs[key]


def worker_env():
    """A constrained child still needs a home directory and the local model cache."""
    env = {
        "PATH": os.defpath,
        "OPENBLAS_NUM_THREADS": "1",
        "OMP_NUM_THREADS": "1",
        "PYTORCH_ENABLE_MPS_FALLBACK": "1",
    }
    for key in (
        "HOME",
        "USER",
        "TMPDIR",
        "LANG",
        "HF_HOME",
        "HUGGINGFACE_HUB_CACHE",
        "HF_TOKEN",
        "HUGGING_FACE_HUB_TOKEN",
    ):
        if os.environ.get(key):
            env[key] = os.environ[key]
    return env


async def worker(job, mode):
    proc = await asyncio.create_subprocess_exec(
        sys.executable,
        str(BASE / "worker.py"),
        mode,
        str(job.folder),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        stdin=asyncio.subprocess.DEVNULL,
        env=worker_env(),
    )
    try:
        async with asyncio.timeout(35 if mode == "inspect" else 10800):
            async for line in proc.stdout:
                text = line.decode().strip()
                if not text:
                    continue
                try:
                    message = json.loads(text)
                except json.JSONDecodeError:
                    continue
                if isinstance(message, dict):
                    job.data.update(message)
            if await proc.wait() or "error" in job.data:
                raise ValueError(
                    job.data.get(
                        "error",
                        "Worker stopped. Check file integrity or resource limits.",
                    )
                )
    finally:
        if proc.returncode is None:
            with suppress(ProcessLookupError):
                proc.kill()
            await proc.wait()


@app.post("/videos")
async def upload(request: Request, ext: str):
    if ext.lower() not in ("mp4", "mov", "m4v"):
        raise HTTPException(415, "Select MP4, MOV or M4V.")
    size = request.headers.get("content-length", "")
    if not size.isdecimal() or not 0 < int(size) <= LIMIT:
        raise HTTPException(413, f"Use a recording up to {LIMIT // 1048576} MiB.")
    if len(jobs) >= 8 or shutil.disk_usage(app.state.root).free < int(size) + 1024**3:
        raise HTTPException(503, "Delete a recording or free disk space.")
    key = secrets.token_urlsafe(32)
    job = Job(Path(tempfile.mkdtemp(dir=app.state.root)))
    jobs[key] = job
    try:
        total = 0
        async with asyncio.timeout(600):
            with (job.folder / "source").open("xb") as dest:
                async for chunk in request.stream():
                    total += len(chunk)
                    if total > int(size):
                        raise HTTPException(413, "Upload exceeds declared length.")
                    dest.write(chunk)
        if total != int(size):
            raise HTTPException(400, "Incomplete upload.")
        async with app.state.probe:
            await worker(job, "inspect")
        job.data["metadata"]["bytes"] = total
        job.data.update(status="ready")
        return {"key": key, **job.snapshot()}
    except (TimeoutError, ValueError) as e:
        raise HTTPException(422, str(e) or "Upload or inspection timed out.") from e
    finally:
        if job.data["status"] != "ready":
            await remove(key)


async def analyze(job, opts):
    try:
        async with app.state.queue:
            job.started = time.monotonic()
            job.data.update(status="processing", stage="Loading models")
            await worker(job, "analyze")
            job.pages = json.loads((job.folder / "index.json").read_text())
            job.data.update(status="complete")
    except asyncio.CancelledError:
        job.data.update(status="cancelled")
    except (OSError, ValueError, TimeoutError) as exc:
        job.data.update(status="failed", error=str(exc) or "Processing timed out.")
    finally:
        if job.data["status"] != "complete":
            job.clear_outputs()
        job.expiry = time.time() + opts.retention * 3600
        snapshot = job.snapshot()
        job.started = None
        job.data = snapshot


@app.get("/capabilities")
async def capabilities():
    try:
        verified("nanodet")
        verified("yunet")
        baseline = True
    except (OSError, ValueError):
        baseline = False
    return {
        "max_bytes": LIMIT,
        "review": {
            "plate_blur_requires_opt_in": True,
            "ocr_in_worker": False,
            "pavement": "disabled after evaluation",
            "camera_required": ["longitudinal_range", "closing_path", "relative_pose"],
            "sensor_required": ["headway", "acceleration", "yaw", "camera_position"],
            "unverified": ["lamps", "visual_lane_departure", "image_forecast"],
        },
        "open-source": {
            "available": baseline,
            "modes": ["fast", "balanced", "detail"],
            "version": "NanoDet 2022nov",
            "benchmark": "Kranj car AP50 61.7% • 15 labeled frames",
            "unsupported": [
                "signal state",
                "speed limits",
                "damage",
                "semantic segmentation",
                "relative depth",
            ],
            "labels": list(LABELS.values()),
            "layers": ["objects", "paint", "appearance"],
        },
        "yolo": {
            "available": baseline and yolo_ready(),
            "modes": ["fast", "balanced"],
            "version": "YOLO11n COCO",
            "benchmark": "Kranj car AP50 83.3% • 15 labeled frames",
            "unsupported": [
                "animals",
                "signal state",
                "speed limits",
                "damage",
                "detail",
                "semantic segmentation",
                "relative depth",
            ],
            "labels": YOLO11n.capabilities,
            "layers": ["objects", "paint", "appearance"],
        },
        "geovision": {
            "available": baseline and ready(),
            "modes": ["fast", "balanced"],
            "version": "GeoVision v2",
            "benchmark": "Kranj car AP50 78.6% • 15 labeled frames",
            "unsupported": [
                "animals",
                "signal state",
                "speed limits",
                "damage",
                "detail",
            ],
            "experimental": True,
            "labels": RoadVision.capabilities,
            "layers": ["objects", "paint", "semantic", "closeness", "conditions"],
        },
        "sam3": {
            "available": baseline and sam3_ready(),
            "modes": ["fast", "balanced"],
            "version": "Meta SAM 3",
            "benchmark": "Cars, trucks and people at 640px • every frame • lanes via OpenCV",
            "unsupported": [
                "detail",
                "semantic segmentation",
                "relative depth",
                "signal state",
                "speed limits",
                "damage",
            ],
            "experimental": True,
            "labels": Sam3Dashcam.capabilities,
            "layers": ["objects", "paint", "appearance"],
        },
        "sam3.1": {
            "available": baseline and sam31_ready(),
            "modes": ["fast", "balanced"],
            "version": "Meta SAM 3.1 multiplex",
            "benchmark": "facebook/sam3.1 video tracker • cars, trucks, buses and people",
            "unsupported": [
                "detail",
                "semantic segmentation",
                "relative depth",
                "signal state",
                "speed limits",
                "damage",
            ],
            "experimental": True,
            "labels": Sam3Dashcam.capabilities,
            "layers": ["objects", "paint", "appearance"],
        },
    }


@app.post("/videos/{key}/sidecars/{slot}")
async def sidecar(key: str, slot: str, request: Request):
    if slot not in ("telemetry", "imu", "roads"):
        raise HTTPException(404)
    size = request.headers.get("content-length", "")
    if not size.isdecimal() or not 0 < int(size) <= 4194304:
        raise HTTPException(413, "Use a sidecar up to 4 MiB.")
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > int(size):
            raise HTTPException(413)
    job = get(key)
    if job.data["status"] in ACTIVE:
        raise HTTPException(409)
    if len(data) != int(size):
        raise HTTPException(400, "Incomplete sidecar.")
    (job.folder / slot).write_bytes(data)
    return {"size": len(data)}


@app.post("/videos/{key}")
async def start(key: str, opts: Options):
    job = get(key)
    if job.data["status"] in ACTIVE:
        raise HTTPException(409, "Already queued.")
    if opts.provider == "geovision" and not ready():
        raise HTTPException(
            422, "Restore the bundled GeoVision v2 checkpoints and manifest."
        )
    if opts.provider == "yolo" and not yolo_ready():
        raise HTTPException(422, "Restore the bundled YOLO11n checkpoint.")
    if opts.provider == "sam3" and not sam3_ready():
        raise HTTPException(
            422,
            "Install SAM 3 dependencies (requirements-ml.txt) and set HF_TOKEN for facebook/sam3.",
        )
    if opts.provider == "sam3.1" and not sam31_ready():
        raise HTTPException(
            422,
            "Install the SAM 3 package and set HF_TOKEN for facebook/sam3.1.",
        )
    if opts.roads and not opts.telemetry:
        raise HTTPException(422, "Add GPS data to match roads.")
    for slot in ("roads", "telemetry", "imu"):
        side = job.folder / slot
        if getattr(opts, slot) and not side.is_file():
            raise HTTPException(422, "Missing sensor sidecar.")
        if not getattr(opts, slot):
            side.unlink(missing_ok=True)
    job.clear_outputs()
    request = {
        "options": opts.model_dump(),
        "job_id": uuid4().hex,
        "video_id": job.data["video_id"],
        "metadata": job.data["metadata"],
    }
    (job.folder / "request.json").write_text(json.dumps(request))
    job.data = {
        **request,
        "status": "queued",
        "device": "CPU",
        "frames": 0,
        "video_time": 0,
    }
    job.task = asyncio.create_task(analyze(job, opts))
    return job.snapshot()


@app.post("/videos/{key}/compare")
async def compare(key: str, provider: ProviderName | None = None):
    original = get(key)
    if original.data["status"] != "complete":
        raise HTTPException(409, "Complete the primary run first.")
    options = Options.model_validate(original.data["options"])
    if options.mode == "detail":
        raise HTTPException(
            422, "Use matching Balanced or Fast scan settings for comparison."
        )
    if len(jobs) >= 8 or shutil.disk_usage(app.state.root).free < 1024**3:
        raise HTTPException(503, "Clear another result or free disk space.")
    if provider == options.provider:
        raise HTTPException(422, "Choose a different model for comparison.")
    # Existing clients omit the target and expect the original two-way pairing.
    options.provider = provider or (
        "geovision" if options.provider == "open-source" else "open-source"
    )
    token = secrets.token_urlsafe(32)
    other = Job(Path(tempfile.mkdtemp(dir=app.state.root)))
    jobs[token] = other
    try:
        (other.folder / "source").hardlink_to(original.folder / "source")
        for name in ("telemetry", "imu", "roads"):
            if getattr(options, name):
                shutil.copyfile(original.folder / name, other.folder / name)
        other.data.update(
            status="ready",
            metadata=original.data["metadata"],
            video_id=original.data["video_id"],
        )
        state = await start(token, options)
        return {"key": token, **state}
    except BaseException:
        await remove(token)
        raise


@app.delete("/videos/{key}/results")
async def clear_derived(key: str):
    job = get(key)
    if job.data["status"] in ACTIVE:
        raise HTTPException(409)
    job.clear_outputs()
    for name in ("telemetry", "imu", "roads"):
        (job.folder / name).unlink(missing_ok=True)
    job.data = {
        "video_id": job.data["video_id"],
        "metadata": job.data["metadata"],
        "status": "ready",
    }
    return job.snapshot()


@app.get("/videos/{key}")
async def status(key: str):
    return get(key).snapshot()


@app.post("/videos/{key}/cancel")
async def cancel(key: str):
    job = get(key)
    if job.data["status"] in ACTIVE:
        job.task.cancel()
        with suppress(asyncio.CancelledError):
            await job.task
        if job.data["status"] in ACTIVE:
            job.clear_outputs()
            job.data.update(status="cancelled")
    return job.snapshot()


@app.delete("/videos/{key}")
async def delete(key: str):
    await remove(key)
    return {"status": "deleted"}


@app.get("/videos/{key}/frames/{page}")
async def observations(key: str, page: int):
    job = get(key)
    if not 0 <= page < len(job.pages):
        raise HTTPException(404)
    with (job.folder / "observations.ndjson").open("rb") as src:
        src.seek(job.pages[page][1])
        rows = [src.readline().strip() for _ in range(120)]
    return Response(
        b"[" + b",".join(filter(None, rows)) + b"]", media_type="application/json"
    )


@app.get("/videos/{key}/index")
async def timeline(key: str):
    return [p[0] for p in get(key).pages]


@app.get("/videos/{key}/files/{name}")
async def output(key: str, name: str):
    job = get(key)
    if name not in OUTPUTS or job.data["status"] != "complete":
        raise HTTPException(404)
    return FileResponse(
        job.folder / name,
        media_type=OUTPUTS[name],
        filename=None if name == "review.mp4" else name,
    )


def theme_path(stylesheet: str) -> Path:
    """The design tokens live at the repo root. Walk up so a deeper product folder still finds them."""
    for root in BASE.parents:
        candidate = root / "packages" / "tokens" / "src" / stylesheet
        if candidate.is_file():
            return candidate
    raise HTTPException(404)


@app.get("/theme/{stylesheet}")
def theme(stylesheet: str):
    if stylesheet not in {"companion.css", "chrome.css", "styles.css"}:
        raise HTTPException(404)
    return FileResponse(theme_path(stylesheet), media_type="text/css")


app.mount("/", StaticFiles(directory=BASE / "ui", html=True), name="player")

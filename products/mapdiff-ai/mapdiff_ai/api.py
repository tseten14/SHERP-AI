"""Private MapDiff API backed by GeoData staging and a locally trained checkpoint."""

from contextlib import asynccontextmanager
from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from hmac import compare_digest
import json
import logging
import os
from pathlib import Path
import pickle
import sqlite3
from typing import Annotated, Literal
from urllib.parse import quote

import httpx
import torch
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, ValidationError

from sherpai_mapping_contracts import ChangeProposal, Identifier, MapSnapshot, ObservationPackage

from .jobs import PredictionJobs
from .model import MODEL_ARCHITECTURE, GeometryChangeNet, load_checkpoint
from .predict import predict

logger = logging.getLogger(__name__)
PROPOSALS_PATH = "/api/geodata/v1/proposals"
DEFAULT_GEODATA_URL = "http://127.0.0.1:8767"
PRODUCT = Path(__file__).resolve().parents[1]
DEFAULT_ARTIFACTS = PRODUCT / "release"
MAX_UPSTREAM_BYTES = 16 * 1024 * 1024
MAX_REQUEST_BYTES = 16 * 1024
bearer = HTTPBearer(auto_error=False)


class PredictionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    map_id: Identifier
    version_id: Identifier | None = None
    observation_id: Identifier


class PredictionResponse(BaseModel):
    map_id: str
    version_id: str
    observation_id: str
    model_version: str
    compared_features: int
    unchanged: int
    skipped_features: int
    proposals: list[ChangeProposal]


class StagingResponse(BaseModel):
    items: list[ChangeProposal]


class PredictionJobError(BaseModel):
    status_code: int
    detail: str


class PredictionJobResponse(BaseModel):
    job_id: str
    status: Literal["queued", "running", "succeeded", "failed"]
    request: PredictionRequest
    created_at: float
    updated_at: float
    result: PredictionResponse | None
    error: PredictionJobError | None


@dataclass(frozen=True)
class AvailableModel:
    network: GeometryChangeNet
    report: dict

    @property
    def version(self) -> str:
        return self.report["model_version"]


def mapping_token() -> str:
    return os.environ.get("SHERPAI_MAPPING_TOKEN", "")


def authorize(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> None:
    token = mapping_token()
    if not token:
        raise HTTPException(503, "Mapping service authentication is unconfigured")
    if credentials is None or not compare_digest(credentials.credentials.encode(), token.encode()):
        raise HTTPException(401, "Invalid bearer token", headers={"WWW-Authenticate": "Bearer"})


def checkpoint_path(directory: Path) -> Path:
    portable = directory / "checkpoint.json"
    return portable if portable.is_file() else directory / "checkpoint.pt"


# File signatures are part of the cache key so replacing either file reloads the pair.
@lru_cache(maxsize=2)
def read_artifact(directory: Path, signatures: tuple[tuple[int, int, int], ...]) -> AvailableModel:
    checkpoint = checkpoint_path(directory)
    report = json.loads((directory / "metrics.json").read_text())
    if not isinstance(report, dict) or sha256(checkpoint.read_bytes()).hexdigest() != report.get("checkpoint_sha256"):
        raise ValueError("Checkpoint digest does not match the local model report")
    model, version = load_checkpoint(checkpoint)
    if (
        version != report.get("model_version")
        or report.get("architecture") != MODEL_ARCHITECTURE
        or not all(isinstance(report.get(key), str) for key in ("training_source", "architecture", "trained_at"))
        or not isinstance(report.get("splits"), dict)
    ):
        raise ValueError("Checkpoint and report metadata disagree")
    return AvailableModel(model, report)


def _artifact() -> AvailableModel | None:
    directory = Path(os.environ.get("SHERPAI_MAPDIFF_ARTIFACT_DIR", str(DEFAULT_ARTIFACTS)))
    try:
        stats = [checkpoint_path(directory).stat(), (directory / "metrics.json").stat()]
        signatures = tuple((item.st_mtime_ns, item.st_size, item.st_ino) for item in stats)
        return read_artifact(directory, signatures)
    except FileNotFoundError:
        return None
    except (ValueError, AttributeError, KeyError, TypeError, OSError, RuntimeError, EOFError, pickle.UnpicklingError):
        logger.exception("Invalid MapDiff checkpoint or metrics")
        return None


def require_artifact() -> AvailableModel:
    artifact = _artifact()
    if artifact is None:
        raise HTTPException(503, "No usable MapDiff checkpoint. Check the release files or the configured artifact directory.")
    return artifact


def geodata_client() -> httpx.Client:
    try:
        url = httpx.URL(os.environ.get("SHERPAI_GEODATA_URL", DEFAULT_GEODATA_URL))
    except httpx.InvalidURL as exc:
        raise HTTPException(503, "GeoData service URL is invalid") from exc
    if url.scheme not in {"http", "https"} or not url.host or url.userinfo:
        raise HTTPException(503, "GeoData service URL is invalid")
    return httpx.Client(base_url=url, timeout=12, headers={"Authorization": f"Bearer {mapping_token()}"})


def geodata_json(client: httpx.Client, method: str, path: str, **kwargs):
    try:
        with client.stream(method, path, **kwargs) as response:
            if response.status_code in {400, 404, 409, 413, 422}:
                raise HTTPException(response.status_code, "GeoData could not process the requested operation")
            if not response.is_success:
                raise HTTPException(502, "GeoData returned an upstream error")
            payload = bytearray()
            for chunk in response.iter_bytes():
                if len(payload) + len(chunk) > MAX_UPSTREAM_BYTES:
                    raise HTTPException(413, "GeoData response exceeds the MapDiff input limit")
                payload.extend(chunk)
        return json.loads(payload)
    except httpx.TimeoutException as exc:
        raise HTTPException(504, "GeoData request timed out") from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "GeoData request failed") from exc


def path_segment(identifier: str) -> str:
    if identifier in {".", ".."} or "/" in identifier or "\\" in identifier:
        raise HTTPException(422, "Invalid map or observation identifier")
    return quote(identifier, safe="")


def execute_prediction(request: PredictionRequest) -> dict:
    artifact = require_artifact()
    map_segment = path_segment(request.map_id)
    observation_segment = path_segment(request.observation_id)
    version_query = {"version_id": request.version_id} if request.version_id is not None else {}
    with geodata_client() as client:
        try:
            snapshot = MapSnapshot.model_validate(geodata_json(
                client, "GET", f"/api/geodata/v1/maps/{map_segment}/snapshot", params=version_query,
            ))
            observation = ObservationPackage.model_validate(geodata_json(
                client, "GET", f"/api/geodata/v1/observations/{observation_segment}",
            ))
        except ValidationError as exc:
            raise HTTPException(502, "GeoData returned an invalid shared contract") from exc
        if (
            snapshot.map_id != request.map_id or observation.observation_id != request.observation_id
            or (request.version_id is not None and snapshot.version_id != request.version_id)
        ):
            raise HTTPException(502, "GeoData returned different map or observation identifiers")
        try:
            result = predict(snapshot, observation, artifact.network, artifact.version)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        if result["proposals"]:
            payload = {"proposals": [proposal.model_dump(mode="json") for proposal in result["proposals"]]}
            try:
                staged = StagingResponse.model_validate(
                    geodata_json(client, "POST", PROPOSALS_PATH, json=payload),
                )
            except ValidationError as exc:
                raise HTTPException(502, "GeoData returned an invalid staged proposal response") from exc
            requested = {proposal.proposal_id for proposal in result["proposals"]}
            if len(staged.items) != len(requested) or {proposal.proposal_id for proposal in staged.items} != requested:
                raise HTTPException(502, "GeoData did not confirm the entire proposal batch")
            result["proposals"] = staged.items
    return result


def _run_job(payload: dict) -> dict:
    result = execute_prediction(PredictionRequest.model_validate(payload))
    return PredictionResponse.model_validate(result).model_dump(mode="json")


@asynccontextmanager
async def lifespan(service: FastAPI):
    torch.set_num_threads(1)
    database = Path(os.environ.get("SHERPAI_MAPDIFF_JOB_DB", str(PRODUCT / "artifacts" / "jobs.sqlite3")))
    try:
        jobs = PredictionJobs(database, _run_job)
    except (OSError, sqlite3.Error):
        logger.exception("MapDiff background jobs are unavailable")
        jobs = None
    service.state.jobs = jobs
    try:
        yield
    finally:
        if jobs is not None:
            jobs.close()


class LimitRequestSize:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return
        lengths = [value for name, value in scope["headers"] if name == b"content-length"]
        if lengths and (len(lengths) != 1 or not lengths[0].isdigit()):
            await JSONResponse({"detail": "Invalid Content-Length"}, status_code=400)(scope, receive, send)
            return
        if lengths and (len(lengths[0]) > 10 or int(lengths[0]) > MAX_REQUEST_BYTES):
            await JSONResponse({"detail": "MapDiff request exceeds 16 KiB"}, status_code=413)(scope, receive, send)
            return
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > MAX_REQUEST_BYTES:
                await JSONResponse({"detail": "MapDiff request exceeds 16 KiB"}, status_code=413)(scope, receive, send)
                return
            body.extend(chunk)
            if not message.get("more_body", False):
                break

        delivered = False

        async def receive_bounded_body():
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, receive_bounded_body, send)


app = FastAPI(
    title="SherpAI MapDiff AI", version="1.0", lifespan=lifespan,
    docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False,
)
app.add_middleware(LimitRequestSize)


@app.get("/api/mapdiff/v1/health", dependencies=[Depends(authorize)])
def health():
    return {"status": "ok" if _artifact() is not None and mapping_token() else "unconfigured"}


@app.get("/api/mapdiff/v1/models", dependencies=[Depends(authorize)])
def models():
    artifact = _artifact()
    if artifact is None:
        return {"items": [], "active_version": None}
    return {
        "items": [{
            "version": artifact.version,
            "architecture": artifact.report["architecture"],
            "training_source": artifact.report["training_source"],
            "trained_at": artifact.report["trained_at"],
            "available": True,
        }],
        "active_version": artifact.version,
    }


@app.get("/api/mapdiff/v1/metrics", dependencies=[Depends(authorize)])
def metrics():
    return require_artifact().report


@app.post("/api/mapdiff/v1/predict", response_model=PredictionResponse, dependencies=[Depends(authorize)])
def predict_from_geodata(request: PredictionRequest):
    return execute_prediction(request)



def job_store(request: Request) -> PredictionJobs:
    jobs = request.app.state.jobs
    if jobs is None:
        raise HTTPException(503, "MapDiff background jobs storage is unavailable")
    return jobs


@app.post(
    "/api/mapdiff/v1/jobs", status_code=202, response_model=PredictionJobResponse,
    dependencies=[Depends(authorize)],
)
def enqueue_prediction(request: PredictionRequest, http_request: Request):
    require_artifact()
    path_segment(request.map_id)
    path_segment(request.observation_id)
    return job_store(http_request).enqueue(request.model_dump(mode="json"))


@app.get(
    "/api/mapdiff/v1/jobs/{job_id}", response_model=PredictionJobResponse, dependencies=[Depends(authorize)],
)
def prediction_job(job_id: Identifier, request: Request):
    return job_store(request).get(job_id)


@app.get("/api/mapdiff/v1/proposals", dependencies=[Depends(authorize)])
def list_proposals(
    map_id: Identifier | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    params = {"limit": limit, "offset": offset}
    if map_id is not None:
        params["map_id"] = map_id
    with geodata_client() as client:
        return geodata_json(client, "GET", PROPOSALS_PATH, params=params)

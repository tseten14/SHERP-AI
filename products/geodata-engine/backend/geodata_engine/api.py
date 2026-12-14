"""Authenticated versioned GeoData API for the SherpAI gateway and MapDiff."""

import hmac
import logging
import os
import re
from contextlib import asynccontextmanager
from typing import Annotated, Literal

import psycopg
from fastapi import APIRouter, Depends, FastAPI, Header, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sherpai_mapping_contracts import ChangeProposal
from starlette.datastructures import Headers
from starlette.exceptions import HTTPException

from . import spark
from .ingestion import (
    MAP_ID,
    RESOURCE_ID_PATTERN,
    IngestionRequest,
    InputError,
    check_worker,
    checked_bounds,
    read_json,
)
from .store import PostgisStore, StoreError

PREFIX = "/api/geodata/v1"
MAX_BODY = 4_500_000
LOGGER = logging.getLogger(__name__)
ReviewDecision = Literal["accepted", "rejected", "flagged"]
ReviewStatus = Literal["pending_review", "accepted", "rejected", "flagged"]


def error(status, code, message):
    return JSONResponse(
        {"detail": {"code": code, "message": message}},
        status_code=status,
        headers={"Cache-Control": "no-store"},
    )


class BoundedBody:
    """Apply a streaming size ceiling before FastAPI parses a JSON submission."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (
            scope["type"] != "http"
            or scope["method"] != "POST"
            or not scope["path"].startswith(PREFIX + "/")
        ):
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        content_type = headers.get("content-type", "").split(";", 1)[0].lower()
        if content_type != "application/json":
            await error(
                415, "unsupported_media_type", "Send an application/json request."
            )(scope, receive, send)
            return
        length = headers.get("content-length")
        if length is not None and (
            not length.isdecimal() or len(length) > 10 or int(length) > MAX_BODY
        ):
            await error(
                413, "body_too_large", "The request exceeds the supported size."
            )(scope, receive, send)
            return
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body.extend(message.get("body", b""))
            if len(body) > MAX_BODY:
                await error(
                    413, "body_too_large", "The request exceeds the supported size."
                )(scope, receive, send)
                return
            if not message.get("more_body", False):
                break
        try:
            read_json(body.decode("utf-8"))
        except (ValueError, RecursionError):
            await error(
                422,
                "invalid_json",
                "Provide valid UTF-8 JSON with unique keys and finite numbers.",
            )(scope, receive, send)
            return

        async def replay():
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, replay, send)


class StageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposals: list[ChangeProposal] = Field(min_length=1, max_length=100)

    @field_validator("proposals")
    @classmethod
    def reviewable_ids(cls, proposals):
        if any(
            re.fullmatch(RESOURCE_ID_PATTERN, proposal.proposal_id) is None
            for proposal in proposals
        ):
            raise ValueError(
                "Proposal IDs must be URL path identifiers of up to 128 characters."
            )
        return proposals


class ReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: ReviewDecision


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fingerprint: MAP_ID


class RollbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version_id: MAP_ID
    expected_version_id: MAP_ID


def pagination(
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
):
    return limit, offset


def actor(value: Annotated[str | None, Header(alias="X-Sherpai-Actor")] = None):
    if value is None:
        return "service"
    if re.fullmatch(r"[a-z0-9_]{3,32}", value) is None:
        raise StoreError(422, "invalid_actor", "The forwarded actor is invalid.")
    return value


def parse_bbox(bbox):
    if bbox is None:
        return None
    try:
        bounds = tuple(float(value) for value in bbox.split(","))
        return checked_bounds(bounds, area=True)
    except ValueError as exc:
        raise StoreError(
            422,
            "invalid_bbox",
            "Use west,south,east,north in longitude and latitude with nonzero area.",
        ) from exc


def create_app(store=None, token=None):
    if store is None:
        store = PostgisStore(os.getenv("SHERPAI_GEODATA_DATABASE_URL"))
    if token is None:
        token = os.getenv("SHERPAI_MAPPING_TOKEN")
    bearer = HTTPBearer(auto_error=False)

    def authorize(
        credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    ):
        if not token:
            raise StoreError(
                503,
                "service_unconfigured",
                "Configure the private mapping service token.",
            )
        if credentials is None or not hmac.compare_digest(
            credentials.credentials.encode(), token.encode()
        ):
            raise StoreError(
                401,
                "authentication_required",
                "Provide a valid mapping service bearer token.",
            )

    @asynccontextmanager
    async def lifespan(_app):
        try:
            # Spark's Java gateway uses fork/pre-exec on POSIX. Launch it on
            # the service main thread before accepting any request threads.
            if token and getattr(store, "dsn", None):
                try:
                    spark.spark_version()
                except spark.SparkUnavailable as exc:
                    LOGGER.error("GeoData Spark startup failed: %s", exc)
            yield
        finally:
            await run_in_threadpool(spark.stop)

    app = FastAPI(
        title="SherpAI Data Ingestion Pipeline",
        version="1.0",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        redirect_slashes=False,
    )
    app.add_middleware(BoundedBody)

    @app.exception_handler(StoreError)
    async def store_error(_request, exc):
        response = error(exc.status, exc.code, str(exc))
        if exc.status == 401:
            response.headers["WWW-Authenticate"] = "Bearer"
        return response

    @app.exception_handler(InputError)
    async def input_error(_request, exc):
        return error(422, exc.code, str(exc))

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, exc):
        problems = [
            {"location": list(item["loc"]), "message": item["msg"]}
            for item in exc.errors()
        ]
        return JSONResponse(
            {
                "detail": {
                    "code": "invalid_request",
                    "message": "One or more request fields are invalid.",
                    "fields": problems,
                }
            },
            status_code=422,
            headers={"Cache-Control": "no-store"},
        )

    @app.exception_handler(psycopg.Error)
    async def database_error(_request, exc):
        LOGGER.warning(
            "GeoData database request failed (%s, %s)", type(exc).__name__, exc.sqlstate
        )
        return error(
            503,
            "storage_unavailable",
            "GeoData could not reach or use its PostGIS schema.",
        )

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc):
        response = await http_exception_handler(request, exc)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(spark.SparkUnavailable)
    async def spark_error(_request, exc):
        LOGGER.warning(
            "GeoData Spark request failed (%s)", type(exc.__cause__).__name__
        )
        return error(503, "spark_unavailable", str(exc))

    @app.middleware("http")
    async def no_cache(request, call_next):
        response = await call_next(request)
        response.headers["Cache-Control"] = "private, no-store"
        return response

    router = APIRouter(prefix=PREFIX, dependencies=[Depends(authorize)])

    @router.get("/health")
    def health():
        return {
            **store.health(),
            "etl_engine": "pyspark",
            "spark_version": check_worker(),
        }

    @router.get("/datasets")
    def datasets(page: Annotated[tuple[int, int], Depends(pagination)]):
        return store.datasets(*page)

    @router.post("/validations")
    def validate(request: IngestionRequest, username: Annotated[str, Depends(actor)]):
        return store.validate(request, username)

    @router.get("/validations")
    def validations(page: Annotated[tuple[int, int], Depends(pagination)]):
        return store.validations(*page)

    @router.post("/validations/{run_id}/confirm")
    def confirm(
        run_id: MAP_ID, request: Confirmation, username: Annotated[str, Depends(actor)]
    ):
        return store.confirm(run_id, request.fingerprint, username)

    @router.post("/validations/{run_id}/export")
    def export(
        run_id: MAP_ID, request: Confirmation, username: Annotated[str, Depends(actor)]
    ):
        return store.export(run_id, request.fingerprint, username)

    @router.get("/ingestions")
    def ingestions(page: Annotated[tuple[int, int], Depends(pagination)]):
        return store.ingestions(*page)

    @router.post("/ingestions")
    def ingest(request: IngestionRequest, username: Annotated[str, Depends(actor)]):
        return store.ingest(request, username)

    @router.get("/ingestions/{ingestion_id}")
    def ingestion(ingestion_id: MAP_ID):
        return store.ingestion(ingestion_id)

    @router.get("/quality/reports")
    def reports(page: Annotated[tuple[int, int], Depends(pagination)]):
        return store.reports(*page)

    @router.get("/maps")
    def maps(page: Annotated[tuple[int, int], Depends(pagination)]):
        return store.maps(*page)

    @router.get("/maps/{map_id}/versions")
    def versions(map_id: MAP_ID, page: Annotated[tuple[int, int], Depends(pagination)]):
        return store.versions(map_id, *page)

    @router.get("/maps/{map_id}/snapshot")
    def snapshot(map_id: MAP_ID, version_id: MAP_ID | None = None):
        return store.snapshot(map_id, version_id)

    @router.get("/maps/{map_id}/compare")
    def compare(
        map_id: MAP_ID,
        before_version_id: MAP_ID,
        after_version_id: MAP_ID,
        page: Annotated[tuple[int, int], Depends(pagination)],
        include_geometry: bool = False,
    ):
        return store.compare(
            map_id,
            before_version_id,
            after_version_id,
            *page,
            include_geometry=include_geometry,
        )

    @router.get("/maps/{map_id}/history")
    def history(
        map_id: MAP_ID,
        feature_id: Annotated[str, Query(min_length=1, max_length=200)],
        page: Annotated[tuple[int, int], Depends(pagination)],
    ):
        return store.history(map_id, feature_id, *page)

    @router.post("/maps/{map_id}/rollback")
    def rollback(map_id: MAP_ID, request: RollbackRequest):
        return store.rollback(map_id, request.version_id, request.expected_version_id)

    @router.get("/features")
    def features(
        map_id: MAP_ID,
        page: Annotated[tuple[int, int], Depends(pagination)],
        version_id: MAP_ID | None = None,
        bbox: Annotated[str | None, Query(max_length=140)] = None,
        feature_type: Annotated[str | None, Query(max_length=200)] = None,
        feature_id: Annotated[str | None, Query(max_length=128)] = None,
    ):
        return store.features(
            map_id,
            version_id,
            parse_bbox(bbox),
            feature_type,
            *page,
            feature_id=feature_id,
        )

    @router.get("/observations")
    def observations(page: Annotated[tuple[int, int], Depends(pagination)]):
        return store.observations(*page)

    @router.get("/observations/{observation_id}")
    def observation(observation_id: MAP_ID):
        return store.observation(observation_id)

    @router.get("/proposals")
    def proposals(
        page: Annotated[tuple[int, int], Depends(pagination)],
        map_id: MAP_ID | None = None,
        map_version_id: MAP_ID | None = None,
        observation_id: MAP_ID | None = None,
        review_status: ReviewStatus | None = None,
    ):
        return store.proposals(
            map_id, map_version_id, observation_id, review_status, *page
        )

    @router.post("/proposals")
    def stage(request: StageRequest):
        return {"items": store.stage(request.proposals)}

    @router.post("/proposals/{proposal_id}/review")
    def review(
        proposal_id: MAP_ID,
        request: ReviewRequest,
        username: Annotated[str, Depends(actor)],
    ):
        return store.review(proposal_id, request.decision, username)

    app.include_router(router)
    return app


app = create_app()

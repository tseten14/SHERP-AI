"""Shared wire formats for the Data Ingestion Pipeline and MapDiff AI."""

from datetime import datetime
from math import isfinite
from sys import float_info
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


SchemaVersion = Literal["1.0"]
NormalizedCrs = Literal["OGC:CRS84"]
BBox = tuple[float, float, float, float]
Identifier = Annotated[str, Field(min_length=1, max_length=200)]
JsonObject = dict[str, Any]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Provenance(Contract):
    source: Annotated[str, Field(min_length=1, max_length=500)]
    source_url: str | None = None
    license: str | None = None
    source_version: str | None = None


class Geometry(Contract):
    type: Literal[
        "Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon"
    ]
    coordinates: list[Any]

    @field_validator("coordinates")
    @classmethod
    def normalized_coordinates(cls, value: list[Any], info) -> list[Any]:
        def position(point):
            if (
                not isinstance(point, (list, tuple))
                or len(point) not in (2, 3)
                or any(
                    isinstance(number, bool)
                    or not isinstance(number, (int, float))
                    or abs(number) > float_info.max
                    or not isfinite(number)
                    for number in point
                )
                or not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90)
            ):
                raise ValueError("Expected a finite longitude/latitude position")

        def array(items, check, minimum):
            if not isinstance(items, (list, tuple)) or len(items) < minimum:
                raise ValueError("Invalid or empty coordinate sequence")
            for item in items:
                check(item)

        def line(items):
            array(items, position, 2)

        def ring(items):
            array(items, position, 4)
            if tuple(items[0]) != tuple(items[-1]):
                raise ValueError("Polygon rings must close")

        def polygon(items):
            array(items, ring, 1)

        checks = {
            "Point": position,
            "MultiPoint": lambda items: array(items, position, 1),
            "LineString": line,
            "MultiLineString": lambda items: array(items, line, 1),
            "Polygon": polygon,
            "MultiPolygon": lambda items: array(items, polygon, 1),
        }
        if kind := info.data.get("type"):
            checks[kind](value)
        return value


class MapFeature(Contract):
    id: Identifier
    feature_type: Identifier
    geometry: Geometry
    properties: JsonObject = Field(default_factory=dict)


class FeaturePackage(Contract):
    schema_version: SchemaVersion = "1.0"
    coverage: BBox | None = None
    crs: NormalizedCrs = "OGC:CRS84"
    features: list[MapFeature]
    provenance: Provenance

    @field_validator("coverage")
    @classmethod
    def normalized_bbox(cls, value: BBox | None) -> BBox | None:
        if value is not None:
            west, south, east, north = value
            if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
                raise ValueError("Expected west, south, east, north in OGC:CRS84")
        return value

    @field_validator("features")
    @classmethod
    def unique_feature_ids(cls, value: list[MapFeature]) -> list[MapFeature]:
        if len({feature.id for feature in value}) != len(value):
            raise ValueError("Duplicate feature IDs")
        return value


class MapSnapshot(FeaturePackage):
    map_id: Identifier
    version_id: Identifier


class ObservationPackage(FeaturePackage):
    observation_id: Identifier
    source: Identifier
    captured_at: datetime | None = None
    vehicle_pose: JsonObject | None = None
    sensor_references: list[str] = Field(default_factory=list)
    quality: JsonObject = Field(default_factory=dict)

    @field_validator("captured_at")
    @classmethod
    def timezone_required(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("Observation timestamps must include a timezone")
        return value


class ChangeProposal(Contract):
    schema_version: SchemaVersion = "1.0"
    proposal_id: Identifier
    map_id: Identifier
    map_version_id: Identifier
    observation_id: Identifier
    feature_id: Identifier
    feature_type: Identifier
    change_type: Literal["added", "removed", "modified"]
    geometry: Geometry
    confidence: Annotated[float, Field(ge=0, le=1)]
    model_version: Identifier
    evidence: JsonObject = Field(default_factory=dict)
    review_status: Literal["pending_review", "accepted", "rejected", "flagged"] = "pending_review"

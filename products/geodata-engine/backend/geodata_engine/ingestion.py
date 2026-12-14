"""Read bounded submissions, normalize geometry and produce a quality report."""

import csv
import hashlib
import io
import json
import math
import re
from collections import Counter
from dataclasses import dataclass, field
from functools import partial
from itertools import chain
from time import perf_counter
from typing import Annotated, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)
from pyproj import Transformer
from pyproj.exceptions import ProjError
from shapely import get_coordinates, make_valid, transform
from shapely.errors import ShapelyError
from shapely.geometry import mapping, shape
from shapely.validation import explain_validity
from sherpai_mapping_contracts import MapFeature, Provenance

from . import spark

MAX_CONTENT = 2_000_000
MAX_FEATURES = 2_000
MAX_POSITIONS = 100_000
MAX_ISSUES = 100
CRS84 = "OGC:CRS84"
RESOURCE_ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
MAP_ID = Annotated[str, StringConstraints(pattern=RESOURCE_ID_PATTERN)]
FEATURE_TYPE = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{0,63}$")]
FEATURE_TYPE_PATTERN = re.compile(r"[a-z][a-z0-9_]{0,63}")
CSV_FIELDS = {"id", "feature_type", "longitude", "latitude", "x", "y"}
DEPTH = {
    "Point": 0,
    "MultiPoint": 1,
    "LineString": 1,
    "MultiLineString": 2,
    "Polygon": 2,
    "MultiPolygon": 3,
}


class ObservationQuality(BaseModel):
    model_config = ConfigDict(extra="forbid")

    registration_error_m: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    complete_feature_types: list[FEATURE_TYPE] = Field(
        default_factory=list, max_length=30
    )


def checked_bounds(bounds, *, area=False):
    west, south, east, north = bounds
    if (
        not all(math.isfinite(value) for value in bounds)
        or not -180 <= west <= east <= 180
        or not -90 <= south <= north <= 90
        or (area and (west == east or south == north))
    ):
        raise ValueError("Provide ordered longitude and latitude bounds in OGC:CRS84.")
    return bounds


def contains_bounds(outer, inner):
    west, south, east, north = outer
    return (
        west <= inner[0] <= inner[2] <= east and south <= inner[1] <= inner[3] <= north
    )


class IngestionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    attribution: str | None = Field(None, max_length=500)
    description: str | None = Field(None, max_length=2000)
    source_date: str | None = Field(None, max_length=100)
    dataset_id: MAP_ID
    format: Literal["geojson", "csv"]
    purpose: Literal["map", "observation"]
    map_id: MAP_ID | None = None
    content: str = Field(min_length=1, max_length=MAX_CONTENT)
    source_crs: str | None = Field(default=None, max_length=80)
    captured_at: AwareDatetime | None = None
    provenance: Provenance
    clean_csv: bool = False
    repair_invalid: bool = False
    expected_version_id: MAP_ID | None = None
    coverage: tuple[float, float, float, float] | None = None
    quality: ObservationQuality = Field(default_factory=ObservationQuality)

    @model_validator(mode="after")
    def validate_purpose(self):
        if self.clean_csv and self.format != "csv":
            raise ValueError("CSV cleanup requires a CSV source.")
        if not self.provenance.source.strip():
            raise ValueError("Provide a source name.")
        if self.purpose == "map":
            if self.map_id is None:
                raise ValueError("map_id is required for a map ingestion.")
            if self.quality.model_fields_set:
                raise ValueError(
                    "Registration and completeness quality belong to observation ingestions."
                )
        elif self.map_id is not None or self.expected_version_id is not None:
            raise ValueError("Map and version IDs belong to map ingestions.")
        if self.purpose == "observation" and len(self.provenance.source) > 200:
            raise ValueError(
                "Observation source names may contain up to 200 characters."
            )
        if self.coverage is not None:
            checked_bounds(self.coverage, area=True)
        types = self.quality.complete_feature_types
        if len(set(types)) != len(types):
            raise ValueError("complete_feature_types must contain unique values.")
        if types and (
            self.coverage is None or self.quality.registration_error_m is None
        ):
            raise ValueError(
                "Completeness requires declared coverage and a registration error measurement."
            )
        if len(self.content.encode("utf-8")) > MAX_CONTENT:
            raise ValueError("The source file exceeds 2 MB.")
        return self


class InputError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


@dataclass
class Processed:
    source_crs: str | None = None
    features: list[MapFeature] = field(default_factory=list)
    issues: list[dict] = field(default_factory=list)
    input_count: int = 0
    duplicate_count: int = 0
    error_count: int = 0
    issue_count: int = 0
    repaired_count: int = 0
    metrics: dict = field(default_factory=dict)
    source_rows: list[int] = field(default_factory=list)

    def issue(self, code, message, *, row=None, feature_id=None, severity="error"):
        self.issue_count += 1
        if severity == "error":
            self.error_count += 1
            # A long run of duplicates must not hide the row blocking the import.
            if len(self.issues) == MAX_ISSUES:
                for index in range(MAX_ISSUES - 1, -1, -1):
                    if self.issues[index]["severity"] == "warning":
                        self.issues.pop(index)
                        break
        if len(self.issues) < MAX_ISSUES:
            self.issues.append(
                {
                    "code": code,
                    "message": message,
                    "correction": {
                        "duplicate_feature": "The first matching row was kept.",
                        "csv_normalized": "Check the cleaned values in the output.",
                        "spark_unavailable": "Retry when the processing service is ready.",
                        "conflicting_feature_id": "Assign distinct IDs or reconcile the records.",
                        "coverage_mismatch": "Check the CRS and declared survey bounds.",
                        "incomplete_provenance": "Add the provider URL and license if known.",
                        "geometry_repaired": "Check the corrected shape against the original.",
                        "invalid_coordinates": "Check longitude first (−180 to 180), then latitude (−90 to 90), or specify the projected CRS for x and y.",
                        "invalid_csv_row": "Match the number of fields in the header and quote text containing commas.",
                        "invalid_geometry": "Check for intersecting edges. For polygons, try the repair option and inspect the result.",
                        "position_limit": "Simplify the shapes or split the source into smaller datasets.",
                        "missing_feature_id": "Give each feature a stable, nonempty ID.",
                    }.get(code, "Check this source record and validate again."),
                    "row": row,
                    "feature_id": feature_id,
                    "severity": severity,
                }
            )

    def report(self):
        return {
            "input_count": self.input_count,
            "valid_count": len(self.features),
            "duplicate_count": self.duplicate_count,
            "error_count": self.error_count,
            "issue_count": self.issue_count,
            "repaired_count": self.repaired_count,
            "rejected_count": self.input_count
            - len(self.features)
            - self.duplicate_count,
            "metrics": self.metrics,
            "issues": self.issues,
        }


def _json_constant(_value):
    raise ValueError("JSON numbers must be finite.")


def _unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("JSON object keys must be unique.")
        result[key] = value
    return result


def read_json(text):
    document = json.loads(
        text, parse_constant=_json_constant, object_pairs_hook=_unique_keys
    )
    ensure_json_values(document)
    return document


def ensure_json_values(document):
    values = [document]
    while values:
        value = values.pop()
        if isinstance(value, dict):
            values.extend(value.keys())
            values.extend(value.values())
        elif isinstance(value, (list, tuple)):
            values.extend(value)
        elif isinstance(value, str):
            if "\0" in value:
                raise ValueError("Null characters are unsupported.")
            value.encode("utf-8")
        elif isinstance(value, float) and not math.isfinite(value):
            raise ValueError("JSON numbers must be finite.")


def ingestion_fingerprint(request):
    raw_hash = hashlib.sha256(request.content.encode("utf-8")).hexdigest()
    metadata = request.model_dump(mode="json", exclude={"content"})
    if not request.clean_csv:
        del metadata["clean_csv"]  # preserve existing reviews and receipts
    for name in ("attribution", "description", "source_date"):
        if metadata[name] is None:
            del metadata[name]  # keep historical v1 fingerprints stable
    key = json.dumps(
        [raw_hash, metadata], sort_keys=True, allow_nan=False, separators=(",", ":")
    )
    return "ing_" + hashlib.sha256(key.encode()).hexdigest(), raw_hash


def _crs(name):
    supported = {
        "EPSG:4326": CRS84,
        "CRS84": CRS84,
        "OGC:CRS84": CRS84,
        "URN:OGC:DEF:CRS:OGC:1.3:CRS84": CRS84,
        "URN:OGC:DEF:CRS:EPSG::4326": CRS84,
        "EPSG:3857": "EPSG:3857",
        "URN:OGC:DEF:CRS:EPSG::3857": "EPSG:3857",
    }
    normalized = supported.get(name.strip().upper()) if isinstance(name, str) else None
    if normalized is None:
        raise InputError(
            "unsupported_crs",
            "Supported source CRS values are OGC:CRS84, EPSG:4326 and EPSG:3857.",
        )
    return normalized


def _geojson(request):
    try:
        document = read_json(request.content.lstrip("\ufeff"))
    except (ValueError, RecursionError) as error:
        raise InputError(
            "invalid_geojson",
            "The source must contain valid GeoJSON with finite numbers.",
        ) from error
    if not isinstance(document, dict) or document.get("type") != "FeatureCollection":
        raise InputError(
            "invalid_geojson", "The GeoJSON root must be a FeatureCollection."
        )
    rows = document.get("features")
    if not isinstance(rows, list):
        raise InputError(
            "invalid_geojson", "The FeatureCollection must contain a features array."
        )
    embedded = None
    if "crs" in document:
        declared = document["crs"]
        properties = declared.get("properties") if isinstance(declared, dict) else None
        if not isinstance(properties, dict) or declared.get("type") != "name":
            raise InputError(
                "unsupported_crs",
                "The GeoJSON CRS declaration must use a supported named CRS.",
            )
        embedded = _crs(properties.get("name"))
    supplied = _crs(request.source_crs) if request.source_crs is not None else None
    if embedded is not None and supplied is not None and embedded != supplied:
        raise InputError(
            "crs_conflict", "The supplied CRS disagrees with the GeoJSON declaration."
        )
    return supplied or embedded or CRS84, rows


def _csv(request):
    reader = csv.DictReader(
        io.StringIO(request.content.lstrip("\ufeff"), newline=""), strict=True
    )
    try:
        header = reader.fieldnames or []
        keys = set(header)
        geographic = {"longitude", "latitude"}
        projected = {"x", "y"}
        if keys & geographic and keys & projected:
            raise InputError("invalid_csv_header", "Use one coordinate column pair.")
        if geographic <= keys:
            columns = ("longitude", "latitude")
            source_crs = (
                _crs(request.source_crs) if request.source_crs is not None else CRS84
            )
            if source_crs != CRS84:
                raise InputError(
                    "crs_conflict",
                    "Longitude and latitude columns must be geographic degrees.",
                )
        elif projected <= keys and request.source_crs is not None:
            columns = ("x", "y")
            source_crs = _crs(request.source_crs)
        else:
            raise InputError(
                "invalid_csv_header",
                "Use longitude and latitude, or x and y with an explicit source_crs.",
            )
        if len(keys) != len(header) or "" in keys or not {"id", "feature_type"} <= keys:
            raise InputError(
                "invalid_csv_header",
                "Use unique column names including id and feature_type.",
            )
        rows = []
        for row in reader:
            rows.append((row, columns))
            if len(rows) > MAX_FEATURES:
                break
    except csv.Error as error:
        raise InputError(
            "invalid_csv", f"The CSV syntax is invalid near line {reader.line_num}."
        ) from error
    return source_crs, rows


def _positions(coordinates, depth, remaining):
    if not isinstance(coordinates, (tuple, list)) or not coordinates:
        raise InputError("missing_coordinates", "Provide nonempty coordinate arrays.")
    if depth:
        for child in coordinates:
            _positions(child, depth - 1, remaining)
        return
    if len(coordinates) != 2 or any(
        type(value) not in (float, int) for value in coordinates
    ):
        raise InputError(
            "invalid_coordinates", "Positions must contain two numeric coordinates."
        )
    try:
        finite = all(math.isfinite(value) for value in coordinates)
    except OverflowError:
        finite = False
    if not finite:
        raise InputError(
            "invalid_coordinates", "Positions must contain finite coordinates."
        )
    remaining[0] -= 1
    if remaining[0] < 0:
        raise InputError("position_limit", "The source exceeds the coordinate limit.")


def _line_sequences(geometry_type, coordinates):
    if geometry_type == "LineString":
        return (coordinates,)
    if geometry_type in {"Polygon", "MultiLineString"}:
        return coordinates
    if geometry_type == "MultiPolygon":
        return (ring for polygon in coordinates for ring in polygon)
    return ()


def _transform_positions(positions, transformer):
    x, y = transformer.transform(positions[:, 0], positions[:, 1], errcheck=True)
    positions[:, 0] = x
    positions[:, 1] = y
    return positions


def normalize_geometry(
    document, source_crs=CRS84, transformer=None, *, repair=False, remaining=None
):
    geometry_type = document.get("type") if isinstance(document, dict) else None
    if not isinstance(geometry_type, str) or geometry_type not in DEPTH:
        raise InputError(
            "unsupported_geometry",
            "Provide a Point, LineString, Polygon or corresponding multi-geometry.",
        )
    coordinates = document.get("coordinates")
    _positions(
        coordinates,
        DEPTH[geometry_type],
        remaining if remaining is not None else [MAX_POSITIONS],
    )
    if geometry_type in {"Polygon", "MultiPolygon"}:
        for ring in _line_sequences(geometry_type, coordinates):
            if len(ring) < 4 or ring[0] != ring[-1]:
                raise InputError(
                    "invalid_ring",
                    "Polygon rings must be closed and contain at least four positions.",
                )
    if source_crs == "EPSG:3857" and transformer is None:
        transformer = Transformer.from_crs(source_crs, CRS84, always_xy=True)
    try:
        geometry = shape({"type": geometry_type, "coordinates": coordinates})
        if transformer is not None:
            if any(
                abs(value) > 20_037_508.342_789_244
                for point in get_coordinates(geometry)
                for value in point
            ):
                raise InputError(
                    "invalid_coordinates",
                    "Web Mercator coordinates are outside its supported extent.",
                )
            geometry = transform(
                geometry, lambda positions: _transform_positions(positions, transformer)
            )
    except InputError:
        raise
    except (ProjError, ShapelyError, TypeError, ValueError) as error:
        raise InputError(
            "invalid_geometry", "The coordinates cannot form the requested geometry."
        ) from error
    for x, y in get_coordinates(geometry):
        if not (-180 <= x <= 180 and -90 <= y <= 90):
            raise InputError(
                "invalid_coordinates",
                "Coordinates lie outside longitude and latitude bounds.",
            )
    original_error = None
    if not geometry.is_valid:
        original_error = explain_validity(geometry)
        if not repair or geometry_type not in {"Polygon", "MultiPolygon"}:
            raise InputError("invalid_geometry", f"Invalid geometry. {original_error}")
        try:
            geometry = make_valid(geometry)
        except ShapelyError as error:
            raise InputError("invalid_geometry", "Polygon repair failed.") from error
        if (
            geometry.geom_type not in {"Polygon", "MultiPolygon"}
            or not geometry.is_valid
        ):
            raise InputError(
                "invalid_geometry",
                "Polygon repair would produce a mixed or lower-dimensional geometry.",
            )
    if geometry.is_empty:
        raise InputError("invalid_geometry", "The geometry is empty.")
    result = mapping(geometry)
    for line in _line_sequences(result["type"], result["coordinates"]):
        if any(abs(right[0] - left[0]) > 180 for left, right in zip(line, line[1:])):
            raise InputError(
                "antimeridian_crossing",
                "Split antimeridian-crossing geometry before ingestion.",
            )
    return result, geometry.bounds, original_error


def _source_id(row, source_format):
    if source_format == "csv":
        raw = row[0].get("id")
    elif isinstance(row, dict):
        properties = row.get("properties")
        raw = row.get(
            "id", properties.get("id") if isinstance(properties, dict) else None
        )
    else:
        return None
    if type(raw) is int:
        raw = str(raw)
    if isinstance(raw, str) and 0 < len(raw.strip()) <= 128:
        return raw.strip()
    return None


def _draft(row, source_format, clean_csv):
    if source_format == "csv":
        fields, (x_field, y_field) = row
        if None in fields or any(value is None for value in fields.values()):
            raise InputError(
                "invalid_csv_row",
                "The CSV record does not match the header column count.",
            )
        changed = []
        if clean_csv:
            # Keep IDs as text, including leading zeros. Only feature types
            # have a lowercase contract. Preserve internal spaces in names.
            cleaned = {key: value.strip() for key, value in fields.items()}
            cleaned["feature_type"] = cleaned["feature_type"].lower()
            changed = [key for key in fields if fields[key] != cleaned[key]]
            fields = cleaned
        try:
            coordinates = [float(fields[x_field]), float(fields[y_field])]
        except ValueError as error:
            raise InputError(
                "invalid_coordinates", "The CSV coordinates must be numeric."
            ) from error
        return (
            fields["feature_type"],
            {"type": "Point", "coordinates": coordinates},
            {key: value for key, value in fields.items() if key not in CSV_FIELDS},
            changed,
        )
    if not isinstance(row, dict) or row.get("type") != "Feature":
        raise InputError("invalid_feature", "Each record must be a GeoJSON Feature.")
    properties = row.get("properties")
    if not isinstance(properties, dict):
        raise InputError(
            "missing_attributes", "Provide a properties object containing feature_type."
        )
    return (
        properties.get("feature_type"),
        row.get("geometry"),
        {
            key: value
            for key, value in properties.items()
            if key not in {"id", "feature_type"}
        },
        [],
    )


@dataclass(frozen=True)
class _RowResult:
    number: int
    positions: int
    feature_id: str | None
    feature: MapFeature | None = None
    issue: tuple[str, str] | None = None
    bounds: tuple[float, float, float, float] | None = None


def _canonical(feature):
    return json.dumps(
        feature.model_dump(mode="json"), sort_keys=True, separators=(",", ":")
    )


def _validate_partition(
    buckets, source_format, source_crs, repair, coverage, clean_csv
):
    projector = (
        Transformer.from_crs(source_crs, CRS84, always_xy=True)
        if source_crs != CRS84
        else None
    )
    first = {}
    for number, feature_id, row in chain.from_iterable(buckets):
        remaining = [MAX_POSITIONS]
        bbox = None
        try:
            feature_type, document, properties, changed = _draft(
                row, source_format, clean_csv
            )
            if feature_id is None:
                raise InputError(
                    "missing_feature_id",
                    "Provide a stable feature ID up to 128 characters.",
                )
            if document is None:
                raise InputError(
                    "missing_coordinates", "Provide geometry for every feature."
                )
            if (
                not isinstance(feature_type, str)
                or FEATURE_TYPE_PATTERN.fullmatch(feature_type) is None
            ):
                raise InputError(
                    "invalid_feature_type",
                    "Provide a lowercase feature type using letters, digits or underscores.",
                )
            geometry, bbox, repaired = normalize_geometry(
                document,
                source_crs,
                projector,
                repair=repair,
                remaining=remaining,
            )
            if coverage is not None and not contains_bounds(coverage, bbox):
                raise InputError(
                    "coverage_mismatch", "The feature is outside the declared coverage."
                )
            ensure_json_values([feature_id, properties])
            feature = MapFeature(
                id=feature_id,
                feature_type=feature_type,
                geometry=geometry,
                properties=properties,
            )
            issue = (
                ("geometry_repaired", f"Polygon repair resolved {repaired}.")
                if repaired
                else None
            )
            if changed:
                issue = (
                    "csv_normalized",
                    "Cleaned " + ", ".join(changed)[:200] + ".",
                )
            # Only serialize for a repeat. Comparing typed objects directly would
            # treat JSON true and 1 as the same attribute.
            if feature_id in first:
                original_row, original = first[feature_id]
                if isinstance(original, MapFeature):
                    original = _canonical(original)
                    first[feature_id] = (original_row, original)
                if _canonical(feature) == original:
                    issue = (
                        "duplicate_feature",
                        f"Identical to row {original_row}. Skipped.",
                    )
                else:
                    issue = (
                        "conflicting_feature_id",
                        f"This ID differs from row {original_row}.",
                    )
                feature = None
            else:
                first[feature_id] = (number, feature)
        except InputError as error:
            feature = None
            issue = (error.code, str(error))
        except (ValueError, RecursionError):
            feature = None
            issue = (
                "invalid_attributes",
                "Feature ID, type or properties do not meet the MapFeature contract.",
            )
        yield _RowResult(
            number, MAX_POSITIONS - remaining[0], feature_id, feature, issue, bbox
        )


def _buckets(rows, source_format, partitions):
    """Route each ID once, before sending the bounded upload to Spark.

    The source is already in memory. Round-robin distinct IDs across tasks,
    keeping repeats in source order without shuffling normalized geometry.
    """
    buckets = [[] for _ in range(partitions)]
    routes = {}
    for number, row in enumerate(rows, 1):
        feature_id = _source_id(row, source_format)
        index = (
            number % partitions
            if feature_id is None
            else routes.setdefault(feature_id, len(routes) % partitions)
        )
        buckets[index].append((number, feature_id, row))
    return [bucket for bucket in buckets if bucket] or [[]]


def _run_pipeline(context, rows, validator, processed, partitions, source_format):
    start = perf_counter()
    buckets = _buckets(rows, source_format, partitions or context.defaultParallelism)
    # One PySpark action. Only typed rows and compact findings cross back to
    # the driver. Source ordinals, not worker completion, decide the global cap.
    ordered = [None] * len(rows)
    results = context.parallelize(buckets, len(buckets)).mapPartitions(validator)
    for row in results.collect():
        ordered[row.number - 1] = row
    transformed = perf_counter()

    categories = Counter()
    geometry_counts = Counter()
    types = Counter()
    positions = 0
    extent = None
    for row in ordered:
        positions += row.positions
        code, message = row.issue or (None, None)
        if row.positions and positions > MAX_POSITIONS:
            code, message = (
                "position_limit",
                "The source exceeds the coordinate limit.",
            )
        elif code == "duplicate_feature":
            processed.duplicate_count += 1
        elif row.feature:
            processed.features.append(row.feature)
            processed.source_rows.append(row.number)
            processed.repaired_count += int(
                code in {"geometry_repaired", "csv_normalized"}
            )
            geometry_counts[row.feature.geometry.type] += 1
            types[row.feature.feature_type] += 1
            west, south, east, north = row.bounds
            if extent is None:
                extent = [west, south, east, north]
            else:
                extent = [
                    min(extent[0], west),
                    min(extent[1], south),
                    max(extent[2], east),
                    max(extent[3], north),
                ]
        categories[code or "valid"] += 1
        if code:
            processed.issue(
                code,
                message,
                row=row.number,
                feature_id=row.feature_id,
                severity="warning"
                if code in {"duplicate_feature", "geometry_repaired", "csv_normalized"}
                else "error",
            )
    processed.metrics.update(
        spark_version=context.version,
        partitions=len(buckets),
        categories=dict(categories),
        profile={
            "output_crs": CRS84,
            "bounds": extent,
            "geometry_counts": dict(geometry_counts),
            "feature_types": dict(types.most_common(10)),
            "distinct_types": len(types),
            "positions_checked": positions,
        },
        transform_ms=round((transformed - start) * 1000),
        pipeline_ms=round((perf_counter() - start) * 1000),
    )


def check_worker():
    """Check the Python worker and driver together without writing any data."""
    probe = IngestionRequest(
        dataset_id="health",
        purpose="observation",
        format="csv",
        clean_csv=True,
        content="id,feature_type,longitude,latitude\n001, POINT ,0,0",
        provenance=Provenance(source="Readiness check"),
    )
    batch = process(probe, partitions=1)
    if len(batch.features) != 1 or batch.features[0].feature_type != "point":
        raise spark.SparkUnavailable("The PySpark worker failed its processing check.")
    return batch.metrics["spark_version"]


def process(request, *, partitions=None, report_unavailable=False):
    started = perf_counter()
    processed = Processed(metrics={"rules": "4" if request.clean_csv else "3"})
    try:
        return _process(request, processed, started, partitions)
    except spark.SparkUnavailable:
        if not report_unavailable:
            raise
        processed.features.clear()
        processed.source_rows.clear()
        processed.duplicate_count = processed.repaired_count = 0
        processed.issue("spark_unavailable", "PySpark could not check this batch.")
        return processed
    finally:
        processed.metrics["duration_ms"] = round((perf_counter() - started) * 1000)
        processed.metrics["metadata"] = request.model_dump(
            mode="json", exclude={"content"}, exclude_none=True
        )


def _process(request, processed, started, partitions):
    if not request.provenance.license or not request.provenance.source_url:
        processed.issue(
            "incomplete_provenance",
            "Source URL or license is missing.",
            severity="warning",
        )
    try:
        source_crs, rows = (_geojson if request.format == "geojson" else _csv)(request)
        processed.source_crs = source_crs
        processed.input_count = len(rows)
        if len(rows) > MAX_FEATURES:
            raise InputError(
                "feature_limit", f"A source may contain up to {MAX_FEATURES} records."
            )
        if not rows and not request.quality.complete_feature_types:
            raise InputError(
                "empty_dataset",
                "Provide at least one feature or a complete empty observation.",
            )
    except InputError as error:
        processed.metrics["parse_ms"] = round((perf_counter() - started) * 1000)
        processed.issue(error.code, str(error))
        return processed

    validate = partial(
        _validate_partition,
        source_format=request.format,
        source_crs=source_crs,
        repair=request.repair_invalid,
        coverage=request.coverage,
        clean_csv=request.clean_csv,
    )
    processed.metrics["parse_ms"] = round((perf_counter() - started) * 1000)
    spark.run(
        partial(
            _run_pipeline,
            rows=rows,
            validator=validate,
            processed=processed,
            partitions=partitions,
            source_format=request.format,
        )
    )
    return processed

"""Metric-space candidates shared by training, evaluation, and inference."""

from dataclasses import dataclass

import numpy as np
from pyproj import CRS, Transformer
from shapely import hausdorff_distance
from shapely.geometry.base import BaseGeometry
from shapely.ops import transform
from shapely.strtree import STRtree

FEATURE_GEOMETRIES = {"crosswalk": "Polygon", "lane_boundary": "LineString"}
MAX_MATCH_DISTANCE_M = 9.0
LINE_BUFFER_M = 0.4


@dataclass(frozen=True)
class Feature:
    id: str
    feature_type: str
    geometry: BaseGeometry


@dataclass(frozen=True)
class Candidate:
    before: Feature | None
    after: Feature | None

    @property
    def feature(self) -> Feature:
        selected = self.after if self.after is not None else self.before
        if selected is None:
            raise ValueError("A candidate must have at least one geometry")
        return selected


def local_transformers(coverage: tuple[float, float, float, float]) -> tuple[Transformer, Transformer]:
    west, south, east, north = coverage
    if east - west > 0.5 or north - south > 0.5 or max(abs(south), abs(north)) > 85:
        raise ValueError("Coverage must be a local, non-polar area no wider than 0.5 degrees")
    local = CRS.from_proj4(
        f"+proj=aeqd +lat_0={(south + north) / 2} +lon_0={(west + east) / 2} "
        "+datum=WGS84 +units=m +no_defs"
    )
    return (
        Transformer.from_crs("OGC:CRS84", local, always_xy=True),
        Transformer.from_crs(local, "OGC:CRS84", always_xy=True),
    )


def project_geometry(geometry: BaseGeometry, transformer: Transformer) -> BaseGeometry:
    result = transform(transformer.transform, geometry)
    if result.is_empty or not result.is_valid or not np.isfinite(result.bounds).all():
        raise ValueError("Coordinate transformation produced invalid geometry")
    return result


def geometry_iou(before: BaseGeometry, after: BaseGeometry) -> float:
    if before.geom_type == "LineString":
        before = before.buffer(LINE_BUFFER_M)
        after = after.buffer(LINE_BUFFER_M)
    intersection = before.intersection(after).area
    union = before.area + after.area - intersection
    return min(1.0, intersection / union) if union > 0 else 0.0


def associate(before: list[Feature], after: list[Feature]) -> list[Candidate]:
    """Greedily assign lowest-cost one-to-one edges within a local distance gate."""
    centers = [feature.geometry.centroid for feature in after]
    tree = STRtree(centers)
    edges = []
    for before_index, old in enumerate(before):
        center = old.geometry.centroid
        for after_index in tree.query(center.buffer(MAX_MATCH_DISTANCE_M).envelope):
            new = after[after_index]
            if new.feature_type != old.feature_type:
                continue
            distance = center.distance(centers[after_index])
            if distance > MAX_MATCH_DISTANCE_M:
                continue
            overlap = geometry_iou(old.geometry, new.geometry)
            if old.id != new.id and overlap < 0.05 and distance > 2.0:
                continue
            score = distance + 5.0 * (1.0 - overlap) - (0.5 if old.id == new.id else 0.0)
            edges.append((score, old.id, new.id, before_index, int(after_index)))
    used_before = set()
    used_after = set()
    candidates = []
    for _, _, _, before_index, after_index in sorted(edges):
        if before_index in used_before or after_index in used_after:
            continue
        used_before.add(before_index)
        used_after.add(after_index)
        candidates.append(Candidate(before[before_index], after[after_index]))
    candidates.extend(Candidate(feature, None) for i, feature in enumerate(before) if i not in used_before)
    candidates.extend(Candidate(None, feature) for i, feature in enumerate(after) if i not in used_after)
    return candidates


FEATURE_NAMES = (
    "before_present", "after_present", "is_polygon", "before_size", "after_size",
    "centroid_distance", "hausdorff_distance", "one_minus_iou", "size_change",
    "centroid_distance_relative", "hausdorff_distance_relative",
)


def candidate_vector(candidate: Candidate) -> np.ndarray:
    before = candidate.before.geometry if candidate.before is not None else None
    after = candidate.after.geometry if candidate.after is not None else None
    is_polygon = candidate.feature.geometry.geom_type == "Polygon"
    sizes = [0.0 if geom is None else geom.area if is_polygon else geom.length for geom in (before, after)]
    center_distance = 0.0
    shape_distance = 0.0
    mismatch = 0.0
    size_change = 0.0
    if before is not None and after is not None:
        center_distance = before.centroid.distance(after.centroid)
        shape_distance = float(hausdorff_distance(before, after))
        mismatch = 1.0 - geometry_iou(before, after)
        size_change = abs(sizes[0] - sizes[1]) / max(sizes)
    scale = np.sqrt(max(sizes)) if is_polygon else max(sizes)
    return np.asarray([
        before is not None, after is not None, is_polygon,
        np.log1p(sizes[0]) / 5, np.log1p(sizes[1]) / 5,
        np.log1p(center_distance), np.log1p(shape_distance), mismatch, size_change,
        center_distance / max(scale, 1.0), shape_distance / max(scale, 1.0),
    ], dtype=np.float32)


def simple_baseline(candidate: Candidate, minimum_displacement_m: float = 0.65) -> str:
    """Predict change from missing features and a fixed metric displacement threshold."""
    if candidate.before is None:
        return "added"
    if candidate.after is None:
        return "removed"
    distance = hausdorff_distance(candidate.before.geometry, candidate.after.geometry)
    return "modified" if distance > minimum_displacement_m else "unchanged"

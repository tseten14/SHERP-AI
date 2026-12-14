"""Align georeferenced vectors, classify candidates, and prepare review proposals."""

from hashlib import sha256
import json
from math import isfinite

import numpy as np
from shapely import force_2d, hausdorff_distance
from shapely.geometry import box, shape

from sherpai_mapping_contracts import ChangeProposal, MapFeature, MapSnapshot, ObservationPackage

from .geometry import (
    FEATURE_GEOMETRIES, Candidate, Feature, associate, candidate_vector, geometry_iou,
    local_transformers, project_geometry,
)
from .model import CLASSES, GeometryChangeNet, probabilities

MAX_INPUT_FEATURES = 2_000
MAX_PROPOSALS = 100
MAX_REGISTRATION_ERROR_M = 2.0
MIN_CONFIDENCE = 0.5


def _map_geometry(item: MapFeature):
    geometry = force_2d(shape(item.geometry.model_dump()))
    if geometry.is_empty or not geometry.is_valid or not np.isfinite(geometry.bounds).all():
        raise ValueError(f"Invalid geometry for feature {item.id}")
    if geometry.geom_type != FEATURE_GEOMETRIES[item.feature_type]:
        raise ValueError(f"{item.feature_type} requires {FEATURE_GEOMETRIES[item.feature_type]}")
    if geometry.geom_type == "LineString" and (not geometry.is_simple or geometry.length <= 0):
        raise ValueError(f"Degenerate or self-intersecting line for feature {item.id}")
    return geometry


def _observation_quality(observation: ObservationPackage) -> tuple[float | None, set[str]]:
    registration = observation.quality.get("registration_error_m")
    feature_types = observation.quality.get("complete_feature_types", [])
    if (
        not isinstance(feature_types, list)
        or any(not isinstance(feature_type, str) for feature_type in feature_types)
    ):
        raise ValueError("complete_feature_types must be an array of feature types")
    if registration is not None and (
        isinstance(registration, bool) or not isinstance(registration, (int, float))
        or not isfinite(registration) or not 0 <= registration <= MAX_REGISTRATION_ERROR_M
    ):
        raise ValueError(f"registration_error_m must be between 0 and {MAX_REGISTRATION_ERROR_M}")
    if feature_types and (registration is None or observation.coverage is None):
        raise ValueError("Complete feature observations require coverage and registration_error_m")
    return registration, set(feature_types)


def _as_footprint(bounds):
    if bounds is None or bounds[0] >= bounds[2] or bounds[1] >= bounds[3]:
        return None
    return box(*bounds)


def _metric_features(features: list[MapFeature], transformer, other_footprint) -> tuple[list[Feature], int]:
    rows = []
    skipped = 0
    for feature in features:
        if feature.feature_type not in FEATURE_GEOMETRIES:
            skipped += 1
            continue
        geometry = _map_geometry(feature)
        if other_footprint is not None and not other_footprint.intersects(geometry):
            skipped += 1
            continue
        rows.append(Feature(feature.id, feature.feature_type, project_geometry(geometry, transformer)))
    return rows, skipped


def _proposal(
    candidate: Candidate, decision: str, confidence: float, model_version: str,
    snapshot: MapSnapshot, observation: ObservationPackage,
    originals: dict[str, MapFeature], observations: dict[str, MapFeature], registration: float | None,
) -> ChangeProposal:
    old = candidate.before
    new = candidate.after
    chosen = originals[old.id] if decision == "removed" else observations[new.id]
    feature_id = old.id if old is not None else chosen.id
    versions = [snapshot.map_id, snapshot.version_id, observation.observation_id, model_version,
                feature_id, decision]
    digest = sha256(json.dumps(versions, ensure_ascii=False).encode()).hexdigest()
    evidence = {
        "observation_feature_id": new.id if new is not None else None,
        "map_feature_id": old.id if old is not None else None,
        "registration_error_m": registration,
        "sensor_references": observation.sensor_references,
        "observed_properties": chosen.properties if new is not None else None,
        "geometry_source": "existing_map" if decision == "removed" else "observed_vector",
    }
    if old is not None:
        evidence["before_geometry"] = originals[old.id].geometry.model_dump()
    if old is not None and new is not None:
        evidence["centroid_shift_m"] = old.geometry.centroid.distance(new.geometry.centroid)
        evidence["geometry_iou"] = geometry_iou(old.geometry, new.geometry)
        evidence["hausdorff_distance_m"] = float(hausdorff_distance(old.geometry, new.geometry))
    return ChangeProposal(
        proposal_id=f"mapdiff-{digest[:40]}",
        map_id=snapshot.map_id,
        map_version_id=snapshot.version_id,
        observation_id=observation.observation_id,
        feature_id=feature_id,
        feature_type=chosen.feature_type,
        change_type=decision,
        geometry=chosen.geometry,
        confidence=confidence,
        model_version=model_version,
        evidence=evidence,
    )


def predict(
    snapshot: MapSnapshot, observation: ObservationPackage,
    model: GeometryChangeNet, model_version: str,
) -> dict:
    if len(snapshot.features) > MAX_INPUT_FEATURES or len(observation.features) > MAX_INPUT_FEATURES:
        raise ValueError(f"Map and observation may contain up to {MAX_INPUT_FEATURES} features each")
    registration, complete_types = _observation_quality(observation)
    old_footprint = _as_footprint(snapshot.coverage)
    new_footprint = _as_footprint(observation.coverage)
    if old_footprint is not None and new_footprint is not None and not old_footprint.intersects(new_footprint):
        raise ValueError("Map and observation coverage do not overlap")

    response = {
        "map_id": snapshot.map_id, "version_id": snapshot.version_id, "model_version": model_version,
        "observation_id": observation.observation_id, "compared_features": 0, "unchanged": 0,
        "skipped_features": 0, "proposals": [],
    }
    bounds = observation.coverage or snapshot.coverage
    if bounds is None:
        if not snapshot.features and not observation.features:
            return response
        raise ValueError("Vector inference requires a declared map or observation coverage")
    project, _ = local_transformers(bounds)
    before, skipped_before = _metric_features(snapshot.features, project, new_footprint)
    after, skipped_after = _metric_features(observation.features, project, old_footprint)
    response["skipped_features"] = skipped_before + skipped_after
    candidates = associate(before, after)
    if not candidates:
        return response
    response["compared_features"] = len(candidates)
    scores = probabilities(model, np.stack([candidate_vector(candidate) for candidate in candidates]))
    originals = {item.id: item for item in snapshot.features}
    observations = {item.id: item for item in observation.features}
    # A feature missing near the survey edge could be outside the measured area.
    # Apply the uncertainty margin in meters before checking full coverage.
    observed_inner = (
        project_geometry(new_footprint, project).buffer(-max(registration, 0.1))
        if new_footprint is not None and registration is not None else None
    )
    existing_inner = project_geometry(old_footprint, project) if old_footprint is not None else None
    proposals = []
    for candidate, distribution in zip(candidates, scores, strict=True):
        index = int(distribution.argmax())
        decision = CLASSES[index]
        confidence = float(distribution[index])
        old, new = candidate.before, candidate.after
        if decision == "unchanged":
            response["unchanged"] += 1
            continue
        if confidence < MIN_CONFIDENCE:
            response["skipped_features"] += 1
            continue
        if decision == "removed":
            allowed = (
                old is not None and new is None and old.feature_type in complete_types
                and observed_inner is not None and observed_inner.covers(old.geometry)
            )
        elif decision == "added":
            allowed = (
                old is None and new is not None and new.id not in originals
                and existing_inner is not None and existing_inner.covers(new.geometry)
            )
        else:
            allowed = (
                old is not None and new is not None
                and hausdorff_distance(old.geometry, new.geometry) > (registration or 0.0)
            )
        if not allowed:
            response["skipped_features"] += 1
            continue
        proposals.append(_proposal(
            candidate, decision, confidence, model_version, snapshot, observation,
            originals, observations, registration,
        ))
    if len(proposals) > MAX_PROPOSALS:
        raise ValueError(
            f"Prediction produced {len(proposals)} proposals. GeoData accepts up to "
            f"{MAX_PROPOSALS} per batch. Narrow the input area and retry."
        )
    response["proposals"] = proposals
    return response

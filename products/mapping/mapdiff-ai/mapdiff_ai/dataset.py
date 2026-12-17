"""Download and prepare the pinned Argoverse 2 TbV vector subset."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from urllib.parse import quote

import numpy as np
from shapely import affinity
from shapely.geometry import LineString, Polygon
from shapely.geometry.base import BaseGeometry

from .geometry import Candidate, Feature, associate, geometry_iou

SUBSET_VERSION = "av2-tbv-geometry-v1"
DATA_DIRECTORY = Path(__file__).resolve().parents[1] / "data"
MANIFEST = DATA_DIRECTORY / "tbv-subset-v1.json"
LABEL_FILE = "tbv-labels.json"
S3_PREFIX = "https://argoverse.s3.amazonaws.com/"
UPSTREAM_PREFIX = "https://raw.githubusercontent.com/johnwlambert/tbv/"
CITIES_BY_SPLIT = {
    "train": {"ATX", "MIA", "PIT"},
    "validation": {"DTW"},
    "test": {"PAO", "WDC"},
    "oracle_test": {"WDC"},
}


@dataclass(frozen=True)
class Example:
    log_id: str
    candidate: Candidate
    label: str
    reference: BaseGeometry


def read_verified(path: Path, expected_digest: str) -> bytes:
    data = path.read_bytes()
    if sha256(data).hexdigest() != expected_digest:
        raise ValueError(f"Data integrity check failed for {path.name}")
    return data


def read_manifest() -> dict:
    manifest = json.loads(MANIFEST.read_text())
    entries = manifest["entries"]
    if len({row["log_id"] for row in entries}) != len(entries):
        raise ValueError("A log appears more than once in the data manifest")
    if any(row["city"] not in CITIES_BY_SPLIT[row["split"]] for row in entries):
        raise ValueError("A log belongs to an unexpected geographic split")
    return manifest


def download_subset(destination: Path) -> None:
    manifest = read_manifest()

    def download(url: str, path: Path, digest: str, max_bytes: int) -> None:
        if path.is_file() and sha256(path.read_bytes()).hexdigest() == digest:
            return
        data = subprocess.run(
            ["curl", "--fail", "--silent", "--show-error", "--retry", "2", "--max-time", "20",
             "--max-filesize", str(max_bytes), url],
            capture_output=True, check=True,
        ).stdout
        if len(data) > max_bytes or sha256(data).hexdigest() != digest:
            raise ValueError(f"Downloaded file differs from the pinned object {path.name}")
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix(".download")
        temporary.write_bytes(data)
        temporary.replace(path)

    def download_map(row: dict) -> None:
        download(
            S3_PREFIX + quote(row["key"]),
            destination / "maps" / row["filename"],
            row["sha256"],
            row["bytes"],
        )

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(download_map, manifest["entries"]))
    pinned_repo = UPSTREAM_PREFIX + manifest["upstream_commit"]
    download(
        f"{pinned_repo}/labeled_data/tbv_val_split_annotations.json",
        destination / LABEL_FILE,
        manifest["official_annotations_sha256"],
        400_000,
    )


def xy(points: list[dict]) -> list[tuple[float, float]]:
    return [(point["x"], point["y"]) for point in points]


def crosswalk_polygon(row: dict) -> Polygon:
    left, right = xy(row["edge1"]), xy(row["edge2"])
    if len(left) < 2 or len(right) < 2:
        return Polygon()
    origin = np.asarray(left[0])
    if np.linalg.norm(origin - right[-1]) < np.linalg.norm(origin - right[0]):
        right.reverse()
    return Polygon([*left, *reversed(right)])


def load_map(data_root: Path, row: dict, *, crosswalks_only: bool = False) -> list[Feature]:
    data = json.loads(read_verified(data_root / "maps" / row["filename"], row["sha256"]))
    features = []
    for feature_id, raw in data["pedestrian_crossings"].items():
        geometry = crosswalk_polygon(raw)
        if geometry.is_valid and geometry.area > 0.25:
            features.append(Feature(f"crosswalk:{feature_id}", "crosswalk", geometry))
    if crosswalks_only:
        return features

    known_boundaries = set()
    for segment_id, segment in data["lane_segments"].items():
        for side in ("left", "right"):
            points = xy(segment[f"{side}_lane_boundary"])
            if len(points) < 2 or segment[f"{side}_lane_mark_type"] in {"NONE", "UNKNOWN"}:
                continue
            line = LineString(points)
            normalized = line.normalize().wkb
            if not line.is_valid or line.length < 2 or normalized in known_boundaries:
                continue
            known_boundaries.add(normalized)
            features.append(Feature(f"lane_boundary:{segment_id}:{side}", "lane_boundary", line))
    return features


def perturb(geometry: BaseGeometry, rng: np.random.Generator, *, modified: bool) -> BaseGeometry:
    """Apply a controlled geometric edit before emulating local registration noise."""
    if modified:
        angle = rng.uniform(0.0, 2 * np.pi)
        displacement = rng.uniform(0.35, 2.7)
        scale = rng.uniform(0.76, 1.24)
        geometry = affinity.scale(geometry, xfact=scale, yfact=rng.uniform(0.80, 1.20), origin="centroid")
        geometry = affinity.rotate(geometry, rng.uniform(-9, 9), origin="centroid")
        return affinity.translate(geometry, displacement * np.cos(angle), displacement * np.sin(angle))
    angle = rng.uniform(0.0, 2 * np.pi)
    displacement = rng.uniform(0.01, 0.62)
    geometry = affinity.rotate(geometry, rng.uniform(-1.8, 1.8), origin="centroid")
    return affinity.translate(geometry, displacement * np.cos(angle), displacement * np.sin(angle))


def controlled_examples(
    data_root: Path, *, seed: int, max_features_per_log: int,
) -> dict[str, list[Example]]:
    if max_features_per_log < 1:
        raise ValueError("max_features_per_log must be positive")
    samples: dict[str, list[Example]] = {"train": [], "validation": [], "test": []}
    for row in read_manifest()["entries"]:
        split = row["split"]
        if split == "oracle_test":
            continue
        log_seed = int.from_bytes(sha256(row["log_id"].encode()).digest()[:8], "little")
        rng = np.random.default_rng(seed ^ log_seed)
        features = load_map(data_root, row)
        if not features:
            raise ValueError(f"No supported vector features in {row['filename']}")
        if len(features) > max_features_per_log:
            indices = rng.choice(len(features), size=max_features_per_log, replace=False)
            features = [features[index] for index in indices]
        for before in features:
            observed = perturb(before.geometry, rng, modified=False)
            modified = perturb(before.geometry, rng, modified=True)
            after = Feature(before.id, before.feature_type, observed)
            modified_after = Feature(before.id, before.feature_type, perturb(modified, rng, modified=False))
            samples[split].extend([
                Example(row["log_id"], Candidate(before, after), "unchanged", before.geometry),
                Example(row["log_id"], Candidate(None, after), "added", before.geometry),
                Example(row["log_id"], Candidate(before, None), "removed", before.geometry),
                Example(row["log_id"], Candidate(before, modified_after), "modified", modified),
            ])
    return samples


def translation_examples(examples: list[Example], seed: int) -> list[Example]:
    """One matched control and one rigid edit per source, within the original split."""
    result = []
    for example in examples:
        if example.label != "unchanged":
            continue
        before = example.candidate.before
        key = f"{seed}:shift:{example.log_id}:{before.id}"
        rng = np.random.default_rng(int.from_bytes(sha256(key.encode()).digest()[:8], "little"))
        for label, low, high in (("unchanged", 0, 0.62), ("modified", 0.8, 2.7)):
            angle = rng.uniform(0, 2 * np.pi)
            distance = rng.uniform(low, high)
            shifted = affinity.translate(before.geometry, distance * np.cos(angle), distance * np.sin(angle))
            after = Feature(before.id, before.feature_type, shifted)
            reference = before.geometry if label == "unchanged" else shifted
            result.append(Example(example.log_id, Candidate(before, after), label, reference))
    return result


def oracle_inputs(data_root: Path, row: dict, events: list[dict]):
    before = load_map(data_root, row, crosswalks_only=True)
    expected_deletions = {}
    expected_additions = {}
    skipped = Counter()
    for index, event in enumerate(events):
        if event["change_type"] not in {"insert_crosswalk", "delete_crosswalk"}:
            skipped["unsupported_lane_events"] += 1
            continue
        reference = Polygon(event["polygon"])
        if not reference.is_valid or reference.is_empty:
            skipped["invalid_polygon"] += 1
            continue
        if event["change_type"] == "insert_crosswalk":
            feature = Feature(f"event:{index}", "crosswalk", reference)
            expected_additions[feature.id] = feature
        else:
            matched = max(before, key=lambda item: geometry_iou(item.geometry, reference), default=None)
            if matched is None or geometry_iou(matched.geometry, reference) < 0.25:
                skipped["no_overlapping_map_crosswalk"] += 1
            elif matched.id in expected_deletions:
                skipped["duplicate_deletion_for_same_crosswalk"] += 1
            else:
                expected_deletions[matched.id] = reference
    after = [item for item in before if item.id not in expected_deletions]
    after.extend(expected_additions.values())
    return before, after, expected_deletions, expected_additions, skipped


def oracle_labels(data_root: Path) -> dict[str, list[dict]]:
    manifest = read_manifest()
    labels = json.loads(read_verified(data_root / LABEL_FILE, manifest["official_annotations_sha256"]))
    return {entry["log_id"]: entry["events"] for entry in labels}


def oracle_examples(data_root: Path) -> tuple[list[Example], dict]:
    """Form crosswalk vector observations from real event labels for a bounded oracle evaluation."""
    manifest = read_manifest()
    by_log = oracle_labels(data_root)
    candidates = []
    skipped = Counter()
    missed_associations = Counter()
    included = Counter()
    for row in manifest["entries"]:
        if row["split"] != "oracle_test":
            continue
        before, after, deleted_ids, added_ids, skipped_events = oracle_inputs(
            data_root, row, by_log[row["log_id"]],
        )
        included["added"] += len(added_ids)
        included["removed"] += len(deleted_ids)
        skipped.update(skipped_events)
        for candidate in associate(before, after):
            deleted = candidate.before is not None and candidate.before.id in deleted_ids
            added = candidate.after is not None and candidate.after.id in added_ids
            if deleted:
                reference = deleted_ids[candidate.before.id]
                if added:
                    missed_associations["added"] += 1
                candidates.append(Example(row["log_id"], candidate, "removed", reference))
            elif added:
                reference = added_ids[candidate.after.id].geometry
                candidates.append(Example(row["log_id"], candidate, "added", reference))
            else:
                candidates.append(Example(row["log_id"], candidate, "unchanged", candidate.feature.geometry))
    return candidates, {
        "source_split": "TbV code VAL, held-out WDC logs",
        "included_events": dict(included),
        "skipped_events": dict(skipped),
        "missed_associations": dict(missed_associations),
        "added_geometry_is_label_input": True,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIRECTORY / "tbv")
    args = parser.parse_args()
    download_subset(args.data_dir)
    print(f"Verified {len(read_manifest()['entries'])} TbV vector files in {args.data_dir}")

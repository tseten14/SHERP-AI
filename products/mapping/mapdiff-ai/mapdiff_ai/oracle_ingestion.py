"""Write local GeoData ingestion requests from a pinned TbV annotated event log."""

import argparse
import json
from pathlib import Path
from urllib.parse import quote

import numpy as np
from pyproj import Transformer
from shapely.geometry import box, mapping
from shapely.ops import transform

from .dataset import (
    DATA_DIRECTORY, S3_PREFIX, UPSTREAM_PREFIX, oracle_inputs, oracle_labels, read_manifest, read_verified,
)

# City origins and UTM zones from Argoverse's MIT-licensed av2/geometry/utm.py.
# https://github.com/argoverse/av2-api/blob/main/src/av2/geometry/utm.py
CITY_ORIGINS = {
    "WDC": (18, -77.0355047439081, 38.889377),
}
DEFAULT_LOGS = {
    "added": "iq1DbXgcmkBLNjBydqZ2b3uAVCESglqa__Summer_2020",
    "removed": "v6E56tiTAAK6x4aPUSb2J0pYf2qFq4r1__Summer_2020",
}


def city_to_wgs84(city: str):
    zone, longitude, latitude = CITY_ORIGINS[city]
    to_utm = Transformer.from_crs(4326, 32600 + zone, always_xy=True)
    x0, y0 = to_utm.transform(longitude, latitude)
    to_wgs84 = Transformer.from_crs(32600 + zone, 4326, always_xy=True)

    def convert(x, y):
        return to_wgs84.transform(np.asarray(x) + x0, np.asarray(y) + y0)

    return convert


def map_coverage(data_root: Path, row: dict) -> tuple[float, float, float, float]:
    content = read_verified(data_root / "maps" / row["filename"], row["sha256"])
    data = json.loads(content)
    coords = np.asarray([
        (point["x"], point["y"])
        for area in data["drivable_areas"].values()
        for point in area["area_boundary"]
    ])
    minima, maxima = coords.min(axis=0), coords.max(axis=0)
    extent = box(*minima, *maxima)
    return transform(city_to_wgs84(row["city"]), extent).bounds


def export_requests(data_root: Path, log_id: str, destination: Path) -> None:
    manifest = read_manifest()
    row = next((
        item for item in manifest["entries"] if item["split"] == "oracle_test" and item["log_id"] == log_id
    ), None)
    if row is None:
        raise ValueError("Select an annotated oracle test log from the pinned WDC subset")
    before, after, removed, added, skipped = oracle_inputs(data_root, row, oracle_labels(data_root)[log_id])
    project = city_to_wgs84(row["city"])
    coverage = map_coverage(data_root, row)
    footprint = box(*coverage)
    prefix = f"tbv-oracle-{log_id}"
    upstream = UPSTREAM_PREFIX + manifest["upstream_commit"]

    def collection(features):
        output = []
        for feature in features:
            geometry = transform(project, feature.geometry)
            if not footprint.covers(geometry):
                raise ValueError(f"Feature {feature.id} is outside the original map extent")
            output.append({
                "type": "Feature", "id": feature.id, "geometry": mapping(geometry),
                "properties": {"feature_type": feature.feature_type, "tbv_log_id": log_id},
            })
        return json.dumps({"type": "FeatureCollection", "features": output}, separators=(",", ":"))

    common = {"format": "geojson", "source_crs": "OGC:CRS84", "coverage": coverage}
    map_request = {
        **common, "dataset_id": f"{prefix}-before", "map_id": prefix, "purpose": "map",
        "content": collection(before),
        "provenance": {
            "source": "Argoverse 2 Trust, but Verify HD vector map",
            "source_url": S3_PREFIX + quote(row["key"]),
            "license": "CC-BY-NC-SA-4.0", "source_version": "TbV v1.0",
        },
    }
    observation = {
        **common, "dataset_id": f"{prefix}-oracle", "purpose": "observation",
        "content": collection(after),
        "provenance": {
            "source": "Argoverse 2 TbV event-reconstructed oracle vectors",
            "source_url": f"{upstream}/labeled_data/tbv_val_split_annotations.json",
            "license": "CC-BY-NC-SA-4.0", "source_version": manifest["upstream_commit"],
        },
        "quality": {"registration_error_m": 0.0, "complete_feature_types": ["crosswalk"]},
    }
    destination.mkdir(parents=True, exist_ok=True)
    for name, content in (
        ("map-ingestion.json", map_request),
        ("observation-ingestion.json", observation),
        ("expected.json", {"log_id": log_id, "map_id": prefix, "added": sorted(added),
                           "removed": sorted(removed), "skipped": skipped,
                           "unchanged_vectors": len(before) - len(removed),
                           "scope": "Oracle comparison with annotator polygons and original map context"}),
    ):
        (destination / name).write_text(json.dumps(content, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIRECTORY / "tbv")
    parser.add_argument("--output", type=Path, required=True)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--scenario", choices=DEFAULT_LOGS, default="added")
    selection.add_argument("--log-id")
    options = parser.parse_args()
    export_requests(options.data_dir, options.log_id or DEFAULT_LOGS[options.scenario], options.output)
    print(f"Wrote local TbV oracle ingestion requests to {options.output}")

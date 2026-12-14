"""Print requests for two historical datasets already distributed with SherpAI."""

import argparse
import csv
import gzip
import io
import json
import shutil
import sqlite3
import tempfile
from contextlib import contextmanager
from pathlib import Path

from shapely.geometry import box, shape

ROOT = Path(__file__).resolve().parents[3]
MAP_DATA = ROOT / "apps/web/map-data"
ROAD_BOUNDS = (-83.75, 42.279, -83.744, 42.284)


@contextmanager
def _archive(path):
    if path.is_file():
        with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as conn:
            yield conn
        conn.close()
        return
    compressed = path.with_suffix(path.suffix + ".gz")
    with tempfile.TemporaryDirectory(prefix="geodata-sample-") as directory:
        archive = Path(directory) / "sample.mbtiles"
        with gzip.open(compressed, "rb") as source, archive.open("wb") as destination:
            shutil.copyfileobj(source, destination)
        with sqlite3.connect(archive.as_uri() + "?mode=ro", uri=True) as conn:
            yield conn
        conn.close()


def roads(path=MAP_DATA / "ann-arbor.mbtiles"):
    west, south, east, north = ROAD_BOUNDS
    window = box(*ROAD_BOUNDS)
    features = []
    with _archive(path) as conn:
        manifest = json.loads(
            conn.execute("SELECT manifest FROM city_metadata").fetchone()[0]
        )
        rows = conn.execute(
            """
            SELECT o.id, o.feature
            FROM objects AS o JOIN object_bounds AS b ON b.id = o.rowid
            WHERE b.minx <= ? AND b.maxx >= ? AND b.miny <= ? AND b.maxy >= ?
              AND o.drive = 1 AND o.id LIKE 'osm/way/%'
            ORDER BY o.id
            """,
            (east, west, north, south),
        )
        for feature_id, raw in rows:
            feature = json.loads(raw)
            if not shape(feature["geometry"]).intersects(window):
                continue
            properties = feature["properties"]
            tags = json.loads(properties.get("tags", "{}"))
            features.append(
                {
                    "type": "Feature",
                    "id": feature_id,
                    "geometry": feature["geometry"],
                    "properties": {
                        "feature_type": "road",
                        "source_feature_id": properties["source_id"],
                        "road_class": properties["subclass"],
                        "name": properties["name"],
                        "osm_tags": tags,
                    },
                }
            )
    return {
        "dataset_id": "ann-arbor-osm-2026-11",
        "format": "geojson",
        "purpose": "map",
        "map_id": "ann-arbor-osm-roads",
        "content": json.dumps(
            {"type": "FeatureCollection", "features": features}, separators=(",", ":")
        ),
        "source_crs": "OGC:CRS84",
        "provenance": {
            "source": "OpenStreetMap contributors via the SherpAI Ann Arbor archive",
            "source_url": "https://www.openstreetmap.org/copyright",
            "license": "ODbL-1.0",
            "source_version": f"{manifest['osm_timestamp']} / sha256:{manifest['osm_sha256']}",
        },
    }


def bridges(path=MAP_DATA / "ann-arbor-bridges-2025.json"):
    inventory = json.loads(path.read_text(encoding="utf-8"))
    example = json.loads(
        (MAP_DATA / "bridge-cleanup-example.json").read_text(encoding="utf-8")
    )
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(
        (
            "id",
            "feature_type",
            "longitude",
            "latitude",
            "facility",
            "crosses",
            "length_m",
        )
    )
    records = inventory["records"]
    # Append the originals so the example contains both exact duplicates
    # and repeats that match only after normalization.
    edited = [r | example["edits"].get(r["id"], {}) for r in records]
    repeats = [r for r in records if r["id"] in example["repeat"]]
    for record in edited + repeats:
        writer.writerow(
            (
                record["id"],
                record["kind"],
                *record["at"],
                record["facility"],
                record["crosses"],
                str(record["lengthM"]).removesuffix(".0"),
            )
        )
    return {
        "dataset_id": "ann-arbor-fhwa-nbi-2025",
        "format": "csv",
        "clean_csv": True,
        "description": example["description"],
        "purpose": "observation",
        "content": stream.getvalue(),
        "source_crs": "OGC:CRS84",
        "provenance": {
            "source": "Federal Highway Administration National Bridge Inventory",
            "source_url": inventory["source"],
            "license": inventory["license"],
            "source_version": f"{inventory['year']} / sha256:{inventory['sha256']}",
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sample", choices=("roads", "bridges"))
    parser.add_argument("--source", type=Path, help="Override the bundled input file.")
    args = parser.parse_args()
    generate = {"roads": roads, "bridges": bridges}[args.sample]
    request = generate(args.source) if args.source is not None else generate()
    print(json.dumps(request, ensure_ascii=False))


if __name__ == "__main__":
    main()

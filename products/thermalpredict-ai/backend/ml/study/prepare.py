"""Build a versioned, memory-mappable cache. Never mix thermal palettes."""

import argparse
import hashlib
import io
import json
from datetime import datetime
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
from PIL import Image

from .fetch import REV, SHARDS

SIZE = (640, 512)
CACHE = "pairs-v1"


def location(exif):
    gps = exif.get_ifd(34853)
    if gps.get(1) != "N" or gps.get(3) not in ("W", "E"):
        raise ValueError("missing GPS")
    lat, lon = [sum(float(x) / 60**i for i, x in enumerate(gps[k])) for k in (2, 4)]
    return lat, lon if gps[3] == "E" else -lon


def decode(row):
    if row["modality"] != "thermal" or not row["RGB_aligned"]:
        raise ValueError("unpaired")
    images = [
        Image.open(io.BytesIO(row[key]["bytes"]))
        for key in ("RGB_aligned", "image", "label")
    ]
    if any(im.size != SIZE for im in images):
        raise ValueError("shape")
    rgb, thermal, label = images
    if thermal.getexif().get(270) != "WhiteHot":
        raise ValueError("palette")
    return rgb, thermal, label


def original(path):
    rgb = Image.open(path)
    thermal = Image.open(path.parent.parent / "Thermal" / path.name)
    if (
        thermal.size != SIZE
        or thermal.getexif().get(270) != "IronRed"
        or rgb.size != (4000, 3000)
    ):
        raise ValueError("unexpected camera")

    def time(im):
        return datetime.strptime(im.getexif()[306], "%Y:%m:%d %H:%M:%S")

    delta = np.subtract(location(thermal.getexif()), location(rgb.getexif()))
    if (
        abs((time(rgb) - time(thermal)).total_seconds()) > 1
        or np.linalg.norm(delta * [111000, 82000]) > 1
    ):
        raise ValueError("unsynchronized")
    # Fixed M3T field of view fitted on 57..86 only, excluded from the audit.
    x, y = (160 - 1.606) * 12.5, (120 + 3.179) * 12.5
    w, h = 160 * 0.6383 * 12.5, 128 * 0.6383 * 12.5
    return (
        rgb.resize(SIZE, Image.Resampling.LANCZOS, box=(x - w, y - h, x + w, y + h)),
        thermal,
        Image.new("L", SIZE),
    )


def pack(images):
    rgb, thermal, label = images
    exif = thermal.getexif()
    if exif.get(272) != "M3T":
        raise ValueError("sensor")
    lat, lon = location(exif)
    stamp = datetime.strptime(exif[306], "%Y:%m:%d %H:%M:%S").isoformat()
    x = np.array(rgb.convert("RGB"))
    y = np.array(thermal.convert("L"))
    if min(x.std(), y.std()) < 3 or (y == 0).mean() > 0.3 or (y == 255).mean() > 0.3:
        raise ValueError("flat or clipped")
    return np.dstack([x, y, np.asarray(label.convert("L"))]), {
        "lat": lat,
        "lon": lon,
        "stamp": stamp,
        "palette": exif[270],
        "rgb": hashlib.sha256(x).hexdigest(),
        "target": hashlib.sha256(y).hexdigest(),
    }


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def prepare_shard(root, i, source):
    dest = root / CACHE
    dest.mkdir(exist_ok=True)
    meta = dest / f"{i}.json"
    data = dest / f"{i}.npy"
    if meta.exists() and data.exists():
        result = json.loads(meta.read_text())
        if (
            result["source"] == source
            and data.stat().st_size == result["bytes"]
            and result.get("processed_sha256") == digest(data)
        ):
            return result
    file = root / f"{i}.parquet"
    with file.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != source:
            raise ValueError(f"Checksum failed for {file}")
    table = pq.ParquetFile(file)
    tmp = data.with_suffix(".tmp")
    a = np.lib.format.open_memmap(
        tmp, mode="w+", dtype="uint8", shape=(table.metadata.num_rows, 512, 640, 5)
    )
    rows = []
    rejected = []
    offset = 0
    for batch in table.iter_batches(8):
        for row in batch.to_pylist():
            try:
                pixels, info = pack(decode(row))
                a[offset] = pixels
                rows.append(
                    dict(
                        shard=i,
                        index=offset,
                        scene=row["scene"],
                        altitude=row["altitude"],
                        name=row["image"]["path"],
                        **info,
                    )
                )
            except (OSError, ValueError, KeyError, TypeError) as err:
                rejected.append([i, offset, str(err)])
            offset += 1
    del a
    tmp.replace(data)
    result = {
        "source": source,
        "bytes": data.stat().st_size,
        "processed_sha256": digest(data),
        "rows": rows,
        "rejected": rejected,
    }
    tmp.write_text(json.dumps(result))
    tmp.replace(meta)
    return result


def unique(rows, rejected):
    seen = set()
    for r in rows:
        if seen.intersection((r["rgb"], r["target"])):
            rejected.append([r["shard"], r["index"], "duplicate"])
            continue
        seen.update((r["rgb"], r["target"]))
        yield r


def prepare(root):
    files = {
        item["path"]: item["lfs"]["oid"]
        for item in json.loads((root / "tree.json").read_text())
    }
    rows = []
    rejected = []
    for i in SHARDS:
        part = prepare_shard(root, i, files[f"data/train-{i:05d}-of-00761.parquet"])
        rows.extend(part["rows"])
        rejected.extend(part["rejected"])
    rows = list(unique(rows, rejected))
    manifest = {"revision": REV, "cache": CACHE, "rows": rows, "rejected": rejected}
    (root / CACHE / "manifest.json").write_text(json.dumps(manifest))
    print(len(rows), "accepted,", len(rejected), "rejected")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    prepare(parser.parse_args().root)

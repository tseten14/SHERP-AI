"""Acquire bounded ranges of RDD2022 (Arya et al., CC BY 4.0, doi:10.6084/m9.figshare.21431547)."""

import hashlib
import io
import json
import urllib.request
import zipfile
from pathlib import Path

from .data import LAB

BASE = LAB / "rdd"
URL = "https://ndownloader.figshare.com/files/38030910"
# Pinned uncompressed outer members. Each member is itself a ZIP.
PARTS = {
    "Japan": (1136050224, 1072598857, 480),
    "India": (609341032, 526709145, 640),
    "Czech": (352223767, 257117218, 160),
    "United_States": (0x2FC1F2C6A, 444335958, 160),
    "China_MotorBike": (160193594, 192030116, 160),
}
INDEX = Path(__file__).resolve().parents[1] / "reports" / "rdd.json"


def fetch(start, size):
    file = BASE / f"{start}-{size}.bin"
    if not file.exists():
        req = urllib.request.Request(
            URL, headers={"Range": f"bytes={start}-{start + size - 1}"}
        )
        with urllib.request.urlopen(req, timeout=90) as response:
            if (
                response.getheader("Content-Range")
                != f"bytes {start}-{start + size - 1}/13264172619"
            ):
                raise ValueError("Unexpected Figshare byte range")
            body = response.read(size + 1)
        if len(body) != size:
            raise ValueError("Short archive")
        file.write_bytes(body)
    body = file.read_bytes()
    digest = hashlib.sha256(body).hexdigest()
    if (
        INDEX.exists()
        and json.loads(INDEX.read_text())["chunks"].get(file.name) != digest
    ):
        raise ValueError("Unexpected RDD2022 checksum")
    return body


def subset(country):
    offset, size, count = PARTS[country]
    offset += 30 + len(f"RDD2022/{country}.zip")
    # Central directory fits in the tail. ZipFile adjusts offsets relative to it.
    tail = 4_000_000
    with zipfile.ZipFile(io.BytesIO(fetch(offset + size - tail, tail))) as z:
        files = [
            i
            for i in z.infolist()
            if "/train/" in i.filename and i.filename.endswith((".jpg", ".xml"))
        ]
        for i in files:
            i.header_offset += size - tail
        by_name = {
            Path(i.filename).stem: i for i in files if i.filename.endswith(".xml")
        }
        images = [
            i
            for i in files
            if i.filename.endswith(".jpg") and Path(i.filename).stem in by_name
        ][:count]
        if len(images) != count:
            raise ValueError(f"Unexpected {country} file layout")
        for group in ([by_name[Path(i.filename).stem] for i in images], images):
            low = min(i.header_offset for i in group)
            high = max(i.header_offset + i.compress_size + 256 for i in group)
            if high - low > 80_000_000:
                raise ValueError("Range too large")
            z.fp = io.BytesIO(fetch(offset + low, high - low))
            for i in group:
                i.header_offset -= low
                # ZipFile also records the next header relative to its input stream.
                i._end_offset += size - tail - low
                if i.file_size > 4_000_000:
                    raise ValueError("Large member")
                yield i.filename, z.read(i)


def acquire():
    BASE.mkdir(parents=True, exist_ok=True)
    for country in PARTS:
        print(country, flush=True)
        print(sum(len(data) for _, data in subset(country)), flush=True)
    if not INDEX.exists():
        INDEX.write_text(
            json.dumps(
                {
                    "source": URL,
                    "license": "CC BY 4.0",
                    "members": PARTS,
                    "chunks": {
                        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                        for p in sorted(BASE.glob("*.bin"))
                    },
                },
                indent=2,
            )
        )


if __name__ == "__main__":
    acquire()

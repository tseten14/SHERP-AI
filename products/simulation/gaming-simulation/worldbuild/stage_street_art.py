"""Restore authoring inputs before the offline bake. Network use requires --fetch-tree."""

import argparse
import hashlib
import json
from pathlib import Path
from shutil import copyfile, copyfileobj
from urllib.request import urlopen
from PIL import Image
from geography import DATA


ORIGINALS = {
    "red": "0892287f-ecba-46d9-83da-1f501fed4687",
    "cream": "c0638d3d-7795-4624-a318-1ea22e45b343",
    "office": "9d6d5558-7953-4938-b2e1-34da2b123ce6",
    "shop": "e999789c-c009-4201-b90b-fadbdfc166f1",
    "cafe": "d30dbbcb-4bfc-469f-ae4f-bdfa93e198f2",
    "bank": "d30dbbcb-4bfc-469f-ae4f-bdfa93e198f2",
}


def matches(path, record):
    if not path.is_file() or path.stat().st_size != record["size"]:
        return False
    with path.open("rb") as f:
        return hashlib.file_digest(f, "md5").hexdigest() == record["md5"]


def stage(originals, fetch_tree):
    art = DATA / "art/street-pass"
    art.mkdir(parents=True, exist_ok=True)
    for kind, identity in ORIGINALS.items():
        dst = art / (kind + ".jpg")
        if dst.is_file():
            continue
        if originals is None:
            raise SystemExit(
                f"Supply --originals with the original PNGs to restore {dst.name}"
            )
        img = Image.open(originals / f"exec-{identity}.png").convert("RGB")
        if kind in {"bank", "cafe"}:
            row = int(kind == "bank")
            img = img.crop(
                (0, row * img.height // 2, img.width, (row + 1) * img.height // 2)
            )
        img.thumbnail((768, 512), Image.Resampling.LANCZOS)
        img.save(dst, quality=90)
    index = Path(__file__).with_name("tree-files.json")
    files = json.loads(index.read_text())
    print(f"Complete tree source: {sum(r['size'] for r in files.values())/1e6:.2f} MB.")
    for name, record in files.items():
        dst = art / "tree-source" / name
        if matches(dst, record):
            continue
        if not fetch_tree:
            raise SystemExit(
                f"Missing verified {name}. Use --fetch-tree during preparation."
            )
        dst.parent.mkdir(parents=True, exist_ok=True)
        partial = dst.with_suffix(".download")
        with urlopen(record["url"], timeout=120) as src, partial.open("wb") as out:
            copyfileobj(src, out)
        if not matches(partial, record):
            raise ValueError("Tree source integrity mismatch: " + name)
        partial.replace(dst)
    copyfile(index, art / "tree-source/source.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--originals", type=Path)
    parser.add_argument("--fetch-tree", action="store_true")
    args = parser.parse_args()
    stage(args.originals, args.fetch_tree)

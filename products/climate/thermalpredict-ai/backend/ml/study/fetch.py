"""Download pinned, aligned SegFly research shards into a local cache."""

import argparse
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from subprocess import run

REV = "3b8fd22435d3cbc9df1e208ecba2e05d231c9c4b"
SOURCE = "markus-42/SegFly"
# Systematic sample across altitudes, plus separate validation and test scenes.
SHARDS = sorted(
    {
        *range(58, 86, 2),
        *range(168, 219),
        *range(270, 294, 4),
        *range(298, 343, 2),
        *range(345, 367, 4),
        *range(396, 425, 4),
        *range(481, 505, 4),
        *range(511, 537, 2),
        543,
        545,
        *range(657, 677, 2),
        *range(681, 705, 4),
    }
)


def download(url, path):
    run(
        ["curl", "-fLsS", "--retry", "4", "--max-time", "240", url, "-o", str(path)],
        check=True,
    )


def fetch(root):
    root.mkdir(parents=True, exist_ok=True)
    catalog = root / "tree.json"
    if not catalog.exists():
        download(
            f"https://huggingface.co/api/datasets/{SOURCE}/tree/{REV}/data?limit=1000",
            catalog,
        )
    files = {item["path"]: item for item in json.loads(catalog.read_text())}

    def one(i):
        name = f"data/train-{i:05d}-of-00761.parquet"
        item = files[name]
        path = root / f"{i}.parquet"
        temp = path.with_suffix(".part")
        if not path.exists():
            download(
                f"https://huggingface.co/datasets/{SOURCE}/resolve/{REV}/{name}", temp
            )
        src = path if path.exists() else temp
        with src.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != item["lfs"]["oid"]:
                raise ValueError(f"Invalid checksum for {src}")
        if src != path:
            src.replace(path)
        print(i, flush=True)

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(one, SHARDS))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--accept-cc-by-nc-sa-4", required=True, action="store_true")
    fetch(parser.parse_args().root)

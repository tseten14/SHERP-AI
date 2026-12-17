"""Record source revisions, layer coverage and dependencies with the local city package."""

import json
import shutil
from collections import Counter
from pathlib import Path
from geography import DATA, REPO, digest


def record():
    public = REPO / "apps/web/public/realworld"
    output = DATA / "credits"
    output.mkdir(exist_ok=True)
    for source in [
        public / "NAIP_2024.txt",
        public / "capture/campus-facades-license.txt",
        public / "mobility/SOURCES.md",
        public / "mobility/sources.json",
    ]:
        shutil.copyfile(
            source,
            output
            / (
                "mobility-sources.json"
                if source.name == "sources.json"
                else source.name
            ),
        )
    inventory = json.loads((DATA / "inventory.json").read_text())
    direct_inputs = [
        public / p
        for p in [
            "capture/naip-2024.webp",
            "ann-arbor-naip-2024.webp",
            "window-interiors.webp",
            "deciduous-slices.webp",
            "ground-grain.webp",
            "daylight.hdr",
            "reality-brick.webp",
            "brick-pavers.webp",
            "brick-pavers-normal.webp",
            "studio/manifest.json",
            "capture/campus-facades.webp",
            "capture/building-evidence.json",
            "elevation-v1/manifest.json",
        ]
    ]
    direct_inputs += sorted((public / "elevation-v1").glob("*.bin"))
    direct_inputs.append(REPO / "apps/web/map-data/ann-arbor.mbtiles")
    direct_inputs.extend(
        REPO / p
        for p in [
            "products/simulation/gaming-simulation/assets.json",
            "products/simulation/gaming-simulation/docs/model-assets.json",
        ]
    )
    source_hashes = {str(p.relative_to(REPO)): digest(p) for p in direct_inputs}
    metadata = json.loads(Path(__file__).with_name("sources.json").read_text())
    metadata.update(
        bounds=inventory["bounds"],
        crs=inventory["crs"],
        origin=inventory["origin"],
        raw_osm_sha256=inventory["sha256"],
        local_street_art_sha256={
            str(p.relative_to(DATA)): digest(p)
            for p in sorted((DATA / "art/street-pass").glob("*.jpg"))
        },
        tree_source_files=json.loads(
            (DATA / "art/street-pass/tree-source/source.json").read_text()
        ),
        staged_input_sha256=source_hashes,
        feature_counts=Counter(f["kind"] for f in inventory["features"]),
    )
    (output / "sources.json").write_text(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    record()

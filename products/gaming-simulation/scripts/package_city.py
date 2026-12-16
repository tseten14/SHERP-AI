"""Create a private, relocatable Apple Silicon Free Roam folder from a completed city bake.

python3 scripts/package_city.py --data "$D/profiles/full-city" --output "$D/builds/Ann Arbor" --zip
"""

import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile

PRODUCT = Path(__file__).resolve().parents[1]
SCENE = "free_roam/game.tscn"
APP = Path("tools/Godot.app")
EXECUTABLE = APP / "Contents/MacOS/Godot"
INSTALL = """#!/bin/zsh -f
set -eu
umask 077
cd "${0:A:h}"
profiles="$HOME/Library/Application Support/SherpAI/Gaming Simulation/profiles"
target="$profiles/downloaded"
if [[ -e "$target" || -L "$target" ]]; then
    echo "A downloaded game is already installed. No files changed."
    exit 0
fi
echo "Checking the private Ann Arbor package…"
/usr/bin/shasum -a 256 --check --quiet SHA256SUMS
/usr/bin/codesign --verify --deep --strict -R='anchor apple generic and certificate leaf[subject.OU] = "6K46PWY5DM"' tools/Godot.app
/bin/mkdir -p "$profiles"
stage=$(/usr/bin/mktemp -d "$profiles/.install-XXXXXXXX")
/usr/bin/ditto data "$stage"
/usr/bin/ditto tools "$stage/tools"
echo "Ann Arbor" > "$stage/.installed"
/bin/mv -n "$stage" "$target"
echo "Installed. Restart local SherpAI, open Gaming Simulation and select Play here."
"""
PLAY = """#!/bin/zsh -f
set -eu
cd "${0:A:h}"
export SHERPAI_GAME_DATA="$PWD/data"
exec /usr/bin/sandbox-exec -f "$PWD/offline.sb" "$PWD/tools/Godot.app/Contents/MacOS/Godot" \\
    --path "$PWD/native" res://free_roam/game.tscn -- --graphics=auto
"""
NOTICES = """extends SceneTree
func _initialize():
    var out = FileAccess.open("res://Godot-notices.json", FileAccess.WRITE)
    if out == null:
        quit(1)
        return
    var terms = {"Godot": Engine.get_license_text(), "version": Engine.get_version_info(),
        "components": Engine.get_copyright_info(), "licenses": Engine.get_license_info()}
    out.store_string(JSON.stringify(terms, "  "))
    out.close()
    quit()
"""
GUIDE = """Ann Arbor · Gaming Simulation
Private local installation for Apple Silicon macOS. Keep this entire folder together.
If using the archive, expand it first. Double-click Install in SherpAI.command once
to copy the game to this Mac's private game folder. Restart local SherpAI and
choose Gaming Simulation, then Play here. A prepared Mac can skip installation.
To drive without SherpAI, double-click Play Ann Arbor.command in Finder.
The game opens in Godot on Metal with automatic graphics. Press Esc for the pause menu.
In the Liberty candidate, choose Main & Liberty · Clear or Wet dusk to restart the block.
Drive north through the light with W A S D. C cycles the camera and F cycles weather.
No website, authoring tools, model weights or internet connection are required to play.

For a local integrity check, run /usr/bin/shasum -a 256 --check --quiet SHA256SUMS
from this folder in Terminal. Checksums detect corruption, not publisher identity.
F1 displays map and artwork credits. Detailed sources accompany data/ann-arbor/credits.
Godot and component notices are in Godot-notices.json.

Keep the package on this personal US installation. Redistribution is not cleared.
Godot resources in the verified city pack may retain absolute staging paths,
including the local macOS account folder. Never publish the pack or archive.
The municipal inventories have unresolved sharing rights. The cabinet includes
Tencent Hunyuan3D Mini output with territorial limits including on display.
https://huggingface.co/tencent/Hunyuan3D-2mini/blob/f90a0f7df7d5e6f71109cf333f6a95a0ae3194a6/LICENSE
Geography © OpenStreetMap contributors. ODbL 1.0. https://www.openstreetmap.org/copyright
Elevation USGS 3DEP. Imagery USDA NAIP. Street trees City of Ann Arbor.
"""
ROAM = {
    "roads.json",
    "walker.scn",
    "hiker.scn",
    "pedestrian.scn",
    *(
        f"{model}{lod}.scn"
        for model in ("sedan-detail", "suv", "pickup")
        for lod in ("", "-far")
    ),
    *(
        name + ".wav"
        for name in ("motor", "horn", "wind", "rain", "shift", "impact", "tire")
    ),
}
CELL = re.compile(r"-?\d+_-?\d+")


def checksum(path, *, check_paths=False):
    with path.open("rb") as file:
        digest = hashlib.sha256()
        tail = b""
        while block := file.read(1024 * 1024):
            digest.update(block)
            if check_paths:
                window = tail + block
                if any(
                    token in window
                    for token in (
                        b"/Users/",
                        b"/var/folders/",
                        b"/private/tmp/",
                        b"/home/",
                    )
                ):
                    raise ValueError(f"Local filesystem path in {path.name}")
                tail = window[-16:]
        return digest.hexdigest()


def source_file(source, relative):
    path = source / relative
    if path.resolve() != path or not path.is_relative_to(source) or not path.is_file():
        raise ValueError(f"Missing or unsafe build input: {relative}")
    return path


def copy_file(source, relative, dest, expected=None):
    path = source_file(source, relative)
    target = dest / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(path, target)
    if expected and checksum(target) != expected:
        raise ValueError(f"Checksum mismatch: {relative}")
    return target


def city_credits(city, dest):
    """Retain attribution and fingerprints without shipping raw datasets or build paths."""
    for name in (
        "NAIP_2024.txt",
        "SOURCES.md",
        "campus-facades-license.txt",
        "mobility-sources.json",
        "sources.json",
    ):
        copy_file(city, "credits/" + name, dest)
    manifest = city / "raw/city-rasters/manifest.json"
    if not manifest.exists():
        # An installed profile already contains the filtered provenance records.
        for name in ("city-map-sources.json", "city-raster-sources.json"):
            if (city / "credits" / name).is_file():
                copy_file(city, "credits/" + name, dest)
        return
    raster = json.loads(manifest.read_text())
    notes = {
        k: raster[k]
        for k in ("attribution", "naip_primary_scenes", "naip_catalog_checked")
    }
    notes["boundary"] = raster["extent"]["source"]
    (dest / "credits/city-raster-sources.json").write_text(json.dumps(notes, indent=2))
    inventory = json.loads((city / "inventory.json").read_text())
    if inventory["boundary_sha256"] != raster["extent"]["boundary_sha256"]:
        raise ValueError("Raster and vector boundaries differ")
    # These are the source layers used by city_sources, not every layer in the archive.
    archive = {
        k: inventory[k]
        for k in ("sha256", "boundary_sha256", "pilot_sha256", "buffer_m")
    }
    archive["source"] = Path(inventory["source"]).name
    archive["attribution"] = [
        "© OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright",
        "City of Ann Arbor, Street Trees. https://data.a2gov.org/city-of-ann-arbor/street-trees",
        "City of Ann Arbor, BaseMapTopoMercator building heights and EnerGov parcel context (local evaluation only).",
        "USGS 3DEP Washtenaw 2016 survey estimates, USDA NAIP 2022 and 2024 roof samples.",
        "Downtown landmark relief and procedural surfaces are original approximations. No street-view media included.",
        "City of Ann Arbor, Park Amenities. https://data.a2gov.org/city-of-ann-arbor/park-amenities",
    ]
    archive["scope"] = (
        "Private local use only. Municipal inventory redistribution rights unresolved."
    )
    if (
        archive["sha256"]
        == "9742132ba08d2ffe59f08ddb0255843ae3fff71f122dd4c790455a5d96e3375a"
    ):
        archive["osm_timestamp"] = "2026-12-06T21:21:20Z"
    (dest / "credits/city-map-sources.json").write_text(
        json.dumps(archive, indent=2, ensure_ascii=False)
    )


def validate_catalog(world, roam):
    pack = world["cityPack"]
    directory = roam["directory"]
    if (
        world["version"] != 1
        or roam["version"] != 1
        or world["crs"] != "EPSG:32617"
        or not re.fullmatch(r"city-[0-9a-f]{64}\.pck", pack)
        or pack != roam["cityPack"]
        or not re.fullmatch(r"roam-[a-zA-Z0-9_-]+", directory)
        or not world["chunks"]
        or not all(CELL.fullmatch(key) for key in world["chunks"])
    ):
        raise ValueError("Expected a matched Ann Arbor city and Free Roam bake")
    nav = roam["navigation"]
    if not nav or len(set(nav)) != len(nav) or not set(nav) <= world["chunks"].keys():
        raise ValueError("Invalid navigation tiles")
    expected = ROAM | {key + ".res" for key in nav}
    if expected != roam["sha256"].keys():
        raise ValueError("Incomplete or unexpected gameplay file list")
    for name, sha in roam["sha256"].items():
        if not re.fullmatch("[0-9a-f]{64}", sha):
            raise ValueError(f"Invalid digest for {name}")


def city_files(city, dest):
    def catalog(name):
        return json.loads(copy_file(city, name, dest).read_text())

    world = catalog("world.json")
    roam = catalog("free-roam.json")
    validate_catalog(world, roam)
    pack = world["cityPack"]
    directory = roam["directory"]
    copy_file(city, "native/" + pack, dest, pack[5:-4])
    for name, sha in roam["sha256"].items():
        copy_file(city, f"{directory}/{name}", dest, sha)
    for name in ("views.json", "route.json", "network.json", "furniture.json", "landmarks.json"):
        copy_file(city, name, dest)
    city_credits(city, dest)
    return len(world["chunks"])


def project(dest):
    """Copy referenced scripts and shaders only. Exclude editors, import caches and bakes."""
    source = PRODUCT / "native"
    settings = copy_file(source, "project.godot", dest)
    settings.write_text(
        settings.read_text().replace("res://fixture.tscn", "res://" + SCENE)
    )
    pending = {
        SCENE,
        *("ann_arbor/" + p.name for p in (source / "ann_arbor").glob("*.gdshader")),
    }
    visited = set()
    while pending:
        name = pending.pop()
        visited.add(name)
        content = copy_file(source, name, dest).read_text()
        pending.update(
            set(re.findall(r'"res://([\w./-]+\.(?:gd|gdshader|gdshaderinc|tscn))"', content))
            - visited
        )


def munger_files(profile, root):
    """Include just the requested frontage and its external shader dependency."""
    source = profile.expanduser().resolve(strict=True)
    world = Path("ann-arbor/world.json")
    pack = json.loads((root / "data" / world).read_text())["cityPack"]
    if json.loads(source_file(source, world).read_text()).get("cityPack") != pack:
        raise ValueError("Munger profile and packaged city must use the same pack")
    scene = copy_file(source, "prototypes/munger-v1.scn", root / "data")
    with scene.open("rb") as handle:
        if handle.read(4) != b"RSCC":
            raise ValueError("Expected a compressed Munger scene")
    # The binary scene references this resource outside the GDScript import graph.
    copy_file(PRODUCT / "native", "free_roam/munger_finish.gdshader", root / "native")
    (root / "data/ann-arbor/credits/munger.txt").write_text(
        "540 Thompson Street, Ann Arbor. Original, approximate reconstruction.\n"
        "Footprint © OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/way/382245086\n"
        "Roof elevations derived from USGS 3DEP, Washtenaw County.\n"
        "Architectural reference https://www.hartmancox.com/munger-graduate-residences-residential\n"
        "No reference photography included. Private local use only.\n"
    )


def engine(data, root):
    # Authoring profiles may share the same signed tools directory via a symlink.
    src = (data / APP).resolve(strict=True)
    if any(p.is_symlink() for p in src.rglob("*")):
        raise ValueError("Expected the self-contained arm64 Godot application")
    shutil.copytree(src, root / APP, copy_function=shutil.copy)
    subprocess.run(
        [
            "/usr/bin/codesign",
            "--verify",
            "--deep",
            "--strict",
            '-R=anchor apple generic and certificate leaf[subject.OU] = "6K46PWY5DM"',
            root / APP,
        ],
        check=True,
    )
    # Ask the signed engine for notices matching the exact components it contains.
    script = root / "native/notices.gd"
    script.write_text(NOTICES)
    subprocess.run(
        [
            "/usr/bin/sandbox-exec",
            "-f",
            root / "offline.sb",
            root / EXECUTABLE,
            "--headless",
            "--audio-driver",
            "Dummy",
            "--log-file",
            root / "notice.log",
            "--path",
            root / "native",
            "--script",
            "res://notices.gd",
        ],
        check=True,
        timeout=45,
    )
    script.unlink()
    (root / "native/Godot-notices.json").rename(root / "Godot-notices.json")
    (root / "notice.log").unlink(missing_ok=True)
    notices = json.loads((root / "Godot-notices.json").read_text())
    if not all(notices.values()):
        raise ValueError("Incomplete engine notices")


def package(data, output, archive=False, munger_profile=None):
    data = data.resolve(strict=True)
    output = output.expanduser().resolve()
    if any(
        output.is_relative_to(p)
        for p in (PRODUCT.parents[1], data / "ann-arbor", data / "tools")
    ):
        raise ValueError("Choose a separate build folder outside Git")
    bundle = output.with_name(output.name + ".zip")
    sums = bundle.with_name(bundle.name + ".sha256")
    if output.exists() or (archive and (bundle.exists() or sums.exists())):
        raise FileExistsError("Choose a fresh output name to preserve existing builds")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        root = Path(tmp) / output.name
        cells = city_files(
            (data / "ann-arbor").resolve(strict=True), root / "data/ann-arbor"
        )
        if (data / ".liberty").is_file() or (
            data / "ann-arbor/native/staging/liberty.scn"
        ).is_file():
            (root / "data/.liberty").touch()
        fixture = (data / "fixture-v1").resolve()
        if (fixture / "catalog.json").is_file():
            for name in ("engine.wav", "catalog.json", *(
                f"chunks/17N_500000_{4600000 + 32 * i}.scn" for i in range(12)
            )):
                copy_file(fixture, name, root / "data/fixture-v1")
        project(root / "native")
        if munger_profile is not None:
            munger_files(munger_profile, root)
        shutil.copyfile(PRODUCT / "tests/offline.sb", root / "offline.sb")
        engine(data, root)
        (root / "Read me.txt").write_text(GUIDE)
        launcher = root / "Play Ann Arbor.command"
        launcher.write_text(PLAY)
        launcher.chmod(0o755)
        installer = root / "Install in SherpAI.command"
        installer.write_text(INSTALL)
        installer.chmod(0o755)
        hashes = []
        total = 0
        for path in sorted(root.rglob("*")):
            if path.is_file():
                relative = path.relative_to(root)
                # Keep the signed engine and content-addressed PCK byte-identical.
                # Godot embeds the original save paths as metadata in some textures.
                inspect = not relative.is_relative_to(APP) and path.suffix != ".pck"
                digest = checksum(path, check_paths=inspect)
                hashes.append(f"{digest}  {relative}\n")
                total += path.stat().st_size
        (root / "SHA256SUMS").write_text("".join(hashes))
        if archive:
            zip_path = Path(tmp) / bundle.name
            with ZipFile(zip_path, "x", ZIP_DEFLATED, compresslevel=3) as z:
                for path in sorted(root.rglob("*")):
                    if path.is_file():
                        z.write(path, path.relative_to(tmp))
            with ZipFile(zip_path) as z:
                if z.testzip() is not None:
                    raise ValueError("ZIP integrity check failed")
            zip_path.rename(bundle)
            sums.write_text(f"{checksum(bundle)}  {bundle.name}\n")
        root.rename(output)
        print(
            f"Packaged {cells} cells and {len(hashes)} files ({total:,} bytes before SHA256SUMS) in {output}"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument(
        "--munger-profile",
        type=Path,
        help="Also package the baked Munger frontage from this matching private profile",
    )
    parser.add_argument(
        "--zip",
        dest="archive",
        action="store_true",
        help="Write a private sibling ZIP and SHA-256 digest",
    )
    package(**vars(parser.parse_args()))

"""Check embedded glTF material inputs and UV bindings used by the native bake."""

import json
import os
import struct
from collections import Counter
from pathlib import Path

DEFAULT_DATA = Path.home() / "Library/Application Support/SherpAI/Gaming Simulation"


def read_header(path):
    with path.open("rb") as source:
        magic, version, _ = struct.unpack("<4sII", source.read(12))
        size, chunk = struct.unpack("<I4s", source.read(8))
        if (magic, version, chunk) != (b"glTF", 2, b"JSON"):
            raise ValueError(f"Invalid GLB header in {path.name}")
        return json.loads(source.read(size))


def inspect(paths):
    roles = Counter()
    alpha = Counter()
    material_names = set()
    failures = []
    for path in paths:
        doc = read_header(path)
        materials = doc.get("materials", [])
        for mesh in doc.get("meshes", []):
            for primitive in mesh["primitives"]:
                if "material" not in primitive:
                    continue
                mat = materials[primitive["material"]]
                name = mat.get("name", "unnamed")
                material_names.add(name)
                pbr = mat.get("pbrMetallicRoughness", {})
                alpha[mat.get("alphaMode", "OPAQUE")] += 1
                for prop in ("metallicFactor", "roughnessFactor"):
                    if not 0 <= pbr.get(prop, 1) <= 1:
                        failures.append(f"{path.name} {name} {prop}")
                slots = {**pbr, **mat}
                for role in ("baseColor", "metallicRoughness", "normal", "occlusion", "emissive"):
                    info = slots.get(role + "Texture")
                    if info is None:
                        continue
                    roles[role] += 1
                    texture = doc["textures"][info["index"]]
                    image = doc["images"][texture["source"]]
                    uv = f"TEXCOORD_{info.get('texCoord', 0)}"
                    if "bufferView" not in image or uv not in primitive["attributes"]:
                        failures.append(f"{path.name} {name} {role} requires embedded image and {uv}")
    return dict(files=len(paths), distinct_names=len(material_names), texture_bindings=roles,
                alpha_mode_bindings=alpha, failures=failures)


if __name__ == "__main__":
    city = Path(os.environ.get("SHERPAI_GAME_DATA", DEFAULT_DATA)) / "ann-arbor"
    world = json.loads((city / "world.json").read_text())
    catalog = json.loads((city / "free-roam.json").read_text())
    paths = [city / "optimized" / f"{key}{lod}.glb" for key in world["chunks"] for lod in ("", "-far")]
    for folder in ("road-detail", "art/street-pass", "characters", catalog["directory"]):
        paths.extend(sorted((city / folder).glob("*.glb")))
    paths.append(city / "props/cabinet.glb")
    result = inspect(paths)
    print(json.dumps(result, indent=2))
    raise SystemExit(bool(result["failures"]))

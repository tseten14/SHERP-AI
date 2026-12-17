"""Validate local, embedded GLB inputs before native packing. Use --check to detect drift."""

import argparse
import hashlib
import io
import json
import math
from pathlib import Path
import re
import struct
import tempfile

import numpy as np
from PIL import Image
from scipy.spatial.transform import Rotation

from geography import DATA, REPO, BOUNDS, ORIGIN, CLIP, digest

PUBLIC = REPO / "apps/web/public/realworld"
HERE = Path(__file__).parent
# Strict import profile for the local bake, deliberately narrower than general glTF.
MAX_BYTES = 64 * 1024**2
ATTRIBUTES = {
    "POSITION": 3,
    "NORMAL": 3,
    "TANGENT": 4,
    "TEXCOORD_0": 2,
    "WEIGHTS_0": 4,
    "JOINTS_0": 4,
}
COMPONENT = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
EXTENSIONS = {
    "KHR_materials_clearcoat",
    "KHR_materials_transmission",
    "KHR_materials_ior",
    "KHR_materials_emissive_strength",
    "KHR_texture_transform",
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def local(root, name):
    path = root / name
    require(
        path.resolve() == path
        and path.is_relative_to(root)
        and not Path(name).is_absolute(),
        f"Unsafe path {name}",
    )
    return path


def read(path):
    return json.loads(path.read_text())


def ref(items, i):
    require(type(i) is int and 0 <= i < len(items), f"Invalid reference {i}")
    return items[i]


def finite(value):
    if isinstance(value, dict):
        require("uri" not in value, "External or inline URI")
        require(set(value.get("extensions", {})) <= EXTENSIONS, "Unknown extension")
        for item in value.values():
            finite(item)
    elif isinstance(value, list):
        for item in value:
            finite(item)
    elif isinstance(value, float):
        require(math.isfinite(value), "Nonfinite number")


def image_size(blob, mime):
    with Image.open(io.BytesIO(blob), formats=["JPEG", "PNG"]) as image:
        require(
            image.format == {"image/jpeg": "JPEG", "image/png": "PNG"}[mime],
            "Image type mismatch",
        )
        require(
            max(image.size) <= 4096 and not getattr(image, "is_animated", False),
            "Texture outside budget",
        )
        image.load()
        return image.size


def inspect(path, image_cache=None):
    require(
        path.suffix == ".glb" and 28 <= path.stat().st_size <= MAX_BYTES,
        "GLB size or type",
    )
    raw = path.read_bytes()
    magic, version, total, length, kind = struct.unpack_from("<4sIII4s", raw)
    require(
        (magic, version, total, kind) == (b"glTF", 2, len(raw), b"JSON")
        and length % 4 == 0
        and length <= 8 * 1024**2
        and length + 28 <= total,
        "GLB header",
    )
    doc = json.loads(raw[20 : 20 + length])
    finite(doc)
    require(
        doc["asset"]["version"] == "2.0"
        and set(doc.get("extensionsRequired", []) + doc.get("extensionsUsed", []))
        <= EXTENSIONS,
        "glTF version or extension",
    )
    size, tag = struct.unpack_from("<I4s", raw, 20 + length)
    binary = memoryview(raw)[28 + length :]
    (buffer,) = doc["buffers"]
    limit = buffer["byteLength"]
    require(
        tag == b"BIN\x00"
        and size == len(binary)
        and size % 4 == 0
        and 0 <= size - limit <= 3,
        "GLB binary length",
    )
    views = []
    for view in doc["bufferViews"]:
        start, n = view.get("byteOffset", 0), view["byteLength"]
        require(
            view["buffer"] == 0 and start >= 0 and n > 0 and start + n <= limit,
            "Buffer bounds",
        )
        views.append(binary[start : start + n])
    arrays = []
    logical_bytes = 0
    for a in doc["accessors"]:
        i = a["bufferView"]
        buf = ref(views, i)
        dtype = np.dtype(COMPONENT[a["componentType"]])
        width, count = WIDTH[a["type"]], a["count"]
        offset = a.get("byteOffset", 0)
        stride = doc["bufferViews"][i].get("byteStride", width * dtype.itemsize)
        require(
            "sparse" not in a
            and offset >= 0
            and count > 0
            and offset % dtype.itemsize == 0
            and width * dtype.itemsize <= stride <= 252
            and stride % dtype.itemsize == 0
            and offset + stride * (count - 1) + width * dtype.itemsize <= len(buf),
            "Accessor bounds or layout",
        )
        logical_bytes += count * width * dtype.itemsize
        require(logical_bytes <= MAX_BYTES * 2, "Accessor budget exceeded")
        array = np.ndarray((count, width), dtype, buf, offset, (stride, dtype.itemsize))
        require(np.isfinite(array).all(), "Nonfinite accessor data")
        for name, op in [("min", np.min), ("max", np.max)]:
            if name in a:
                require(
                    len(a[name]) == width
                    and np.allclose(op(array, axis=0), a[name], atol=1e-5),
                    "Accessor extrema mismatch",
                )
        arrays.append(array)

    # Cache dimensions by verified digest only. Retaining shared texture bytes
    # across hundreds of cells would inflate peak memory during preparation.
    if image_cache is None:
        image_cache = {}
    sizes = []
    for item in doc.get("images", []):
        blob = ref(views, item["bufferView"])
        key = hashlib.sha256(blob).digest(), item["mimeType"]
        if key not in image_cache:
            image_cache[key] = image_size(bytes(blob), item["mimeType"])
        sizes.append(image_cache[key])
    textures = doc.get("textures", [])
    for tex in textures:
        ref(sizes, tex["source"])
        if "sampler" in tex:
            ref(doc["samplers"], tex["sampler"])

    def bindings(obj):
        for name, value in obj.items():
            if name.endswith("Texture"):
                ref(textures, value["index"])
                uv = (
                    value.get("extensions", {})
                    .get("KHR_texture_transform", {})
                    .get("texCoord", value.get("texCoord", 0))
                )
                yield "TEXCOORD_" + str(uv)
            elif isinstance(value, dict):
                yield from bindings(value)

    materials = doc["materials"]
    required = []
    for mat in materials:
        pbr = mat.get("pbrMetallicRoughness", {})
        color = pbr.get("baseColorFactor", [1] * 4)
        require(
            len(color) == 4
            and all(
                0 <= v <= 1
                for v in [
                    *color,
                    pbr.get("roughnessFactor", 1),
                    pbr.get("metallicFactor", 1),
                ]
            )
            and mat.get("alphaMode", "OPAQUE") in ("MASK", "OPAQUE", "BLEND"),
            "Invalid PBR factors",
        )
        for extension in mat.get("extensions", {}).values():
            for key in (
                "clearcoatFactor",
                "clearcoatRoughnessFactor",
                "transmissionFactor",
            ):
                require(0 <= extension.get(key, 0) <= 1, "Invalid extension factor")
        required.append(set(bindings(mat)))
    nodes = doc["nodes"]
    for skin in doc.get("skins", []):
        for joint in skin["joints"]:
            ref(nodes, joint)
        require(
            ref(arrays, skin["inverseBindMatrices"]).shape == (len(skin["joints"]), 16),
            "Invalid bind matrices",
        )
    for clip in doc.get("animations", []):
        for channel in clip["channels"]:
            ref(nodes, channel["target"]["node"])
            sampler = ref(clip["samplers"], channel["sampler"])
            times = ref(arrays, sampler["input"])
            output = ref(arrays, sampler["output"])
            require(
                times.shape == (len(output), 1)
                and output.shape[1]
                == {"translation": 3, "rotation": 4, "scale": 3}[
                    channel["target"]["path"]
                ]
                and np.all(np.diff(times[:, 0]) > 0),
                "Invalid clip timing",
            )

    seen = set()
    used_meshes = set()
    minimum = np.full(3, np.inf)
    maximum = -minimum
    triangles = 0

    def visit(i, parent, depth=0):
        nonlocal triangles
        node = ref(nodes, i)
        require(
            depth <= 128 and i not in seen and "matrix" not in node,
            "Repeated node or unsupported transform",
        )
        seen.add(i)
        for field, length in (("translation", 3), ("scale", 3), ("rotation", 4)):
            require(
                field not in node or len(node[field]) == length, "Malformed transform"
            )
        transform = np.eye(4)
        transform[:3, :3] = Rotation.from_quat(
            node.get("rotation", [0, 0, 0, 1])
        ).as_matrix() * node.get("scale", [1] * 3)
        transform[:3, 3] = node.get("translation", [0] * 3)
        transform = parent @ transform
        for child in node.get("children", []):
            visit(child, transform, depth + 1)
        if "mesh" not in node:
            return
        used_meshes.add(node["mesh"])
        for prim in ref(doc["meshes"], node["mesh"])["primitives"]:
            attrs = {k: ref(arrays, j) for k, j in prim["attributes"].items()}
            pos = attrs["POSITION"]
            idx = ref(arrays, prim["indices"])
            require(
                prim.get("mode", 4) == 4
                and pos.shape[1] == 3
                and pos.dtype.kind == "f"
                and idx.dtype.kind == "u"
                and idx.shape[1] == 1
                and len(idx) % 3 == 0
                and idx.max() < len(pos),
                "Triangle indices or positions",
            )
            require(
                all(
                    arr.shape == (len(pos), ATTRIBUTES.get(name))
                    for name, arr in attrs.items()
                )
                and ref(required, prim["material"]) <= attrs.keys(),
                "Material UV or attribute mismatch",
            )
            if "skin" in node:
                joints = ref(doc["skins"], node["skin"])["joints"]
                require(
                    attrs["JOINTS_0"].dtype.kind == "u"
                    and attrs["JOINTS_0"].max() < len(joints)
                    and attrs["WEIGHTS_0"].min() >= 0
                    and np.allclose(attrs["WEIGHTS_0"].sum(axis=1), 1, atol=0.002),
                    "Skin weights",
                )
            triangles += len(idx) // 3
            points = pos @ transform[:3, :3].T + transform[:3, 3]
            np.minimum(minimum, points.min(axis=0), out=minimum)
            np.maximum(maximum, points.max(axis=0), out=maximum)

    for index in ref(doc["scenes"], doc.get("scene", 0))["nodes"]:
        visit(index, np.eye(4))
    require(
        len(doc["scenes"]) == 1
        and len(used_meshes) == len(doc["meshes"])
        and len(seen) == len(nodes)
        and triangles
        and np.max(np.abs([minimum, maximum])) <= 4096,
        "Invalid scene bounds or unreachable nodes",
    )
    sha = hashlib.sha256(raw).hexdigest()
    return dict(
        sha256=sha,
        version=sha[:16],
        bytes=total,
        triangles=triangles,
        bounds_m=[minimum.tolist(), maximum.tolist()],
        dimensions_m=(maximum - minimum).tolist(),
        textures_px=sizes,
        texture_sources=[t["source"] for t in textures],
        materials=materials,
    )


def verify_sources(city):
    """Bind this build to declared, staged inputs. Never follow a source record URL."""
    records = read(local(city, "credits/sources.json"))
    require(
        records["sources"] == read(HERE / "sources.json")["sources"],
        "Unrecognized source inventory",
    )
    require(
        records["tree_source_files"] == read(HERE / "tree-files.json"),
        "Unrecognized tree sources",
    )
    for name, item in records["tree_source_files"].items():
        path = local(city, "art/street-pass/tree-source/" + name)
        require(
            path.stat().st_size == item["size"]
            and hashlib.md5(path.read_bytes()).hexdigest() == item["md5"],
            f"Tree checksum {name}",
        )
    for root, table, required in [
        (
            REPO,
            records["staged_input_sha256"],
            [
                "apps/web/public/realworld/studio/manifest.json",
                "products/simulation/gaming-simulation/docs/model-assets.json",
                "apps/web/map-data/ann-arbor.mbtiles",
            ],
        ),
        (
            city,
            records["local_street_art_sha256"],
            [
                f"art/street-pass/{i}.jpg"
                for i in ("bank", "cafe", "cream", "office", "red", "shop")
            ],
        ),
        (city, {"raw/osm.xml": records["raw_osm_sha256"]}, ["raw/osm.xml"]),
    ]:
        require(set(required) <= table.keys(), "Missing input hashes")
        for name, sha in table.items():
            require(digest(local(root, name)) == sha, f"Source checksum {name}")
    require(
        tuple(records["bounds"]) == BOUNDS
        and records["crs"] == "EPSG:32617"
        and math.dist(records["origin"], ORIGIN) < 0.001,
        "Wrong geographic source extent",
    )
    mobility = read(local(city, "credits/mobility-sources.json"))
    require(
        mobility == read(PUBLIC / "mobility/sources.json"), "Unknown mobility source"
    )
    return records, mobility


# Each asset references one of these shared provenance records. Spatial confidence
# describes the placement evidence, independently of file integrity.
CC0 = "CC0-1.0"
GROUPS = {
    "cell": (
        "credits/sources.json",
        "Mixed ODbL, public domain, CC BY-SA 2.0, CC0, original art and municipal terms unresolved",
        "Surveyed and mapped inputs with inferred roofs and procedural facades",
        "build.py → optimize.mjs",
    ),
    "road": (
        "OpenStreetMap contributors and USGS 3DEP",
        "ODbL-1.0 and US public domain",
        "Mapped centerlines, modeled widths and curb offsets",
        "road_detail.py",
    ),
    "tree": (
        "Poly Haven Tree Small 02",
        CC0 + " mesh, municipal placement rights unresolved",
        "Illustrative species at inventory points",
        "tree_crown.py → tree_lod.mjs",
    ),
    "parked": ("Tevy", CC0, "Illustrative parking occupancy", "parked_cars.mjs"),
    "street": (
        "SherpAI street studio",
        "Original project work, redistribution unconfirmed",
        "Mapped positions, illustrative geometry",
        "build_street_studio.py",
    ),
    "character": (
        "Tevy",
        CC0,
        "Simulated actor",
        "asset_library.py → Blender deformation checks",
    ),
    "cabinet": (
        "Original Blender render and Hunyuan3D Mini f90a0f7d",
        "Tencent community terms. Exclude EU, UK and South Korea including output display",
        "AI approximation, inferred placement, no observed geometry",
        "cabinet.py → model_probe.py → asset_library.py",
    ),
    "flagship": (
        "Tevy",
        CC0 + " base, authored finish",
        "Simulated vehicle",
        "flagship.py → Blender MCP",
    ),
    "vehicle": (
        "Tevy",
        CC0 + " base, authored finish",
        "Simulated vehicle",
        "roam_models.mjs → meshoptimizer",
    ),
}


def finishes(city, chunks):
    """Bind optional offline detail layers to exactly the same source cells."""
    result = {}

    def texture(path):
        size = path.stat().st_size
        require(0 < size < MAX_BYTES, "Texture file size")
        blob = path.read_bytes()
        mime = {".jpg": "image/jpeg", ".png": "image/png"}[path.suffix]
        return dict(
            bytes=size,
            dimensions_px=image_size(blob, mime),
            sha256=hashlib.sha256(blob).hexdigest(),
        )

    for filename, method in [
        ("facade-detail.json", "facade_detail.py"),
        ("street-finish/cells.json", "street_finish.py"),
    ]:
        path = local(city, filename)
        if not path.exists():
            continue
        require(path.stat().st_size <= MAX_BYTES, "Detail manifest size")
        cells = read(path)
        require(cells.keys() == chunks.keys(), "Incomplete surface coverage")
        layer = dict(
            sha256=digest(path),
            creation_method=method,
            geographic_confidence="Procedural details inferred from source cells",
            source_group="cell",
            textures={},
        )
        result[filename] = layer
        for key, details in cells.items():
            require(
                details["sha256"] == chunks[key]["sha256"], f"Stale {filename} in {key}"
            )
            if method == "facade_detail.py":
                for box in details["boxes"]:
                    require(
                        len(box) == 8
                        and all(math.isfinite(x) for x in box[:7])
                        and min(box[4:7]) > 0
                        and re.fullmatch("[0-9a-fA-F]{6}", box[7]),
                        "Invalid facade detail",
                    )
            else:
                finite(details)
                if details["surface"]:
                    name = f"street-finish/{key}.png"
                    layer["textures"][name] = texture(local(city, name))
                    require(
                        layer["textures"][name]["dimensions_px"] == (1024, 1024),
                        "Surface size",
                    )
        if method == "street_finish.py":
            for name in ["street-finish/fractures.png", "materials/asphalt_albedo.png"]:
                layer["textures"][name] = texture(local(city, name))
            name = "art/phase1/material/asphalt_04_rough_1k.jpg"
            path = local(city.parent, name)
            expected = read(HERE.parent / "assets.json")["files"]["roughness"]
            require(
                path.stat().st_size == expected["size"]
                and hashlib.md5(path.read_bytes()).hexdigest() == expected["md5"],
                "Asphalt checksum",
            )
            layer["textures"]["$SHERPAI_GAME_DATA/" + name] = texture(path)
    return result


def registry(city, directory=None):
    records, mobility = verify_sources(city)
    world = read(local(city, "world-build.json"))
    optimized = read(local(city, "optimization.json"))
    require(
        world["crs"] == records["crs"]
        and world["origin"] == records["origin"]
        and world["cell"] == 160,
        "Incompatible cell coordinates",
    )
    require(
        world["chunks"] and world["chunks"].keys() == optimized.keys(),
        "Cell set mismatch",
    )
    west, south, east, north = CLIP.bounds
    expected = {
        f"{i}_{j}"
        for i in range(math.floor(west / 160), math.ceil(east / 160))
        for j in range(math.floor(south / 160), math.ceil(north / 160))
    }
    require(optimized.keys() == expected, "Incomplete geographic cell coverage")
    assets = {}
    image_cache = {}

    def add(group, name, lods, collision="No mesh collider", geo=None, model=None):
        key = f"{group}/{name}"
        require(key not in assets, "Duplicate ID")
        item = dict(
            category=group,
            creation_method=GROUPS[group][3].split(" → ")[0],
            geography=geo,
            verified_observation=False,
            collision=collision,
            lods={},
        )
        if model:
            item["model_source"] = mobility[model]
            root = local(PUBLIC, f"mobility/{model}")
            gltf = local(root, "model.gltf")
            item["staged_gltf_sha256"] = digest(gltf)
            item["staged_inputs"] = {}
            doc = read(gltf)
            for entry in doc["buffers"] + doc["images"]:
                path = local(root, entry["uri"])
                size = path.stat().st_size
                require(
                    0 < size <= MAX_BYTES and size == entry.get("byteLength", size),
                    "Source file size",
                )
                item["staged_inputs"][entry["uri"]] = digest(path)
        for level, path in lods.items():
            base = PUBLIC if group == "street" else city
            file = local(base, path)
            try:
                details = inspect(file, image_cache)
                limit = 320 if group in {"cell", "road"} else 32
                require(
                    0 < max(details["dimensions_m"]) <= limit, "Implausible asset scale"
                )
            except (
                KeyError,
                ValueError,
                TypeError,
                OSError,
                IndexError,
                struct.error,
            ) as error:
                raise ValueError(f"Invalid {path}: {error}") from error
            item["lods"][level] = dict(
                file=path,
                root="realworld" if group == "street" else "ann-arbor",
                **details,
            )
        item["sha256"] = hashlib.sha256(
            json.dumps(
                {level: v["sha256"] for level, v in item["lods"].items()},
                sort_keys=True,
            ).encode()
        ).hexdigest()
        item["version"] = item["sha256"][:16]
        assets[key] = item
        return item

    for key, cell in sorted(world["chunks"].items()):
        require(
            re.fullmatch(r"-?\d+_-?\d+", key) and cell["file"] == f"{key}.glb",
            "Unsafe cell key",
        )
        origin = [int(v) * world["cell"] for v in key.split("_")]
        require(origin == cell["origin"], "Cell origin mismatch")
        geo = dict(
            cell=key,
            southwest_m=[a + b for a, b in zip(ORIGIN, origin)],
            side_m=world["cell"],
        )
        stats = optimized[key]
        source = local(city, "chunks/" + cell["file"])
        require(
            source.stat().st_size == cell["bytes"] == stats["sourceBytes"]
            and digest(source) == cell["sha256"],
            f"Source chunk mismatch {key}",
        )
        item = add(
            "cell",
            key,
            {"near": f"optimized/{key}.glb", "far": f"optimized/{key}-far.glb"},
            "Near static triangle surfaces excluding paint, lawn, tree wells and canopy",
            geo,
        )
        item["source_sha256"] = cell["sha256"]
        for lod, kind in [("near", "original"), ("far", "far")]:
            info = item["lods"][lod]
            require(
                info["bytes"] == stats[lod + "Bytes"]
                and info["triangles"] == stats[kind + "Triangles"],
                f"Optimization mismatch {key}/{lod}",
            )
        road = f"road-detail/{key}.glb"
        if local(city, road).exists():
            add("road", key, {"near": road}, "Static curb triangles", geo)

    prefix = "art/street-pass/"
    add(
        "tree",
        "street-tree",
        {"near": prefix + "street-tree.glb", "middle": prefix + "street-tree-mid.glb"},
    )
    for name in ("hatchback", "sedan"):
        add(
            "parked",
            name,
            {"near": prefix + name + ".glb"},
            model="sedan-detail" if name == "sedan" else name,
        )
    studio = read(PUBLIC / "studio/manifest.json")["assets"]
    for name in (
        "bench",
        "waste_basket",
        "fire_hydrant",
        "parking_meter",
        "street_lamp",
    ):
        src = studio[name]
        info = add("street", name, {"near": "studio/" + src["file"]})["lods"]["near"]
        require(
            all(info[k] == src[k] for k in ("sha256", "bytes", "triangles")),
            f"Studio asset mismatch {name}",
        )
    library = read(local(city, "library-report.json"))
    for name in ("hiker", "walker", "pedestrian"):
        item = add("character", name, {"native": f"characters/{name}.glb"}, model=name)
        require(
            item["staged_gltf_sha256"] == library[name]["source_sha256"]
            and library[name]["invalid_weights"] == 0,
            "Unverified character source",
        )
    cabinet = add("cabinet", "signal", {"near": "props/cabinet.glb"})
    require(
        cabinet["lods"]["near"]["triangles"] == library["cabinet"]["triangles"],
        "Cabinet mismatch",
    )
    flagship = read(local(city, "art/flagship.json"))["asset"]
    require(
        re.fullmatch(r"art/flagship-[a-zA-Z0-9_-]+/flagship\.glb", flagship),
        "Invalid flagship",
    )
    add("flagship", "sedan", {"authored": flagship}, model="sedan-detail")
    if directory is None and local(city, "free-roam.json").exists():
        directory = local(city, read(local(city, "free-roam.json"))["directory"])
    if directory is not None:
        require(
            directory.parent == city and re.fullmatch(r"roam-[\w-]+", directory.name),
            "Invalid vehicle folder",
        )
        for name in ("sedan-detail", "suv", "pickup"):
            add(
                "vehicle",
                name,
                {
                    "near": f"{directory.name}/{name}.glb",
                    "far": f"{directory.name}/{name}-far.glb",
                },
                "Player chassis box and four suspension rays",
                model=name,
            )
    groups = {
        k: dict(
            source=s,
            license=lic,
            geographic_confidence=confidence,
            processing_history=history.split(" → "),
        )
        for k, (s, lic, confidence, history) in GROUPS.items()
    }
    return dict(
        schema=1,
        access="Private local US installation only. Redistribution not cleared.",
        crs=world["crs"],
        bounds_lonlat=BOUNDS,
        dimensions="glTF bind pose XYZ metres",
        sources_sha256=digest(city / "credits/sources.json"),
        groups=groups,
        detail_layers=finishes(city, world["chunks"]),
        assets=assets,
    )


def publish(directory=None, *, check=False):
    city = DATA.resolve()
    require(not city.is_relative_to(REPO), "Registry must stay outside Git")
    payload = json.dumps(
        registry(city, directory),
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    ).encode()
    target = local(city, "asset-registry.json")
    if check:
        require(target.read_bytes() == payload, "Asset registry drift")
    else:
        with tempfile.NamedTemporaryFile(dir=city, delete=False) as handle:
            handle.write(payload)
        Path(handle.name).replace(target)
    print("Validated asset registry", hashlib.sha256(payload).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Compare against published registry without changing files",
    )
    publish(check=parser.parse_args().check)

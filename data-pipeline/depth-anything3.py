"""Offline Depth Anything 3 export for a street-level photo set.

Default checkpoint is depth-anything/DA3-BASE (Apache 2.0). The optional metric
checkpoint is depth-anything/DA3METRIC-LARGE (Apache 2.0). Larger DA3 models are
CC BY-NC and are not selected here.

Install the model package only when running inference:

    pip install torch torchvision
    pip install "git+https://github.com/ByteDance-Seed/Depth-Anything-3.git"

The web simulation never imports this module. Re-running the same images and
settings reuses the cache directory.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image

BASE_MODEL = "depth-anything/DA3-BASE"
METRIC_MODEL = "depth-anything/DA3METRIC-LARGE"


def metric_depth(net_output: np.ndarray, focal_px: float) -> np.ndarray:
    """Official DA3METRIC-LARGE scale: focal * output / 300, in metres."""
    if focal_px <= 0:
        raise ValueError("Focal length must be positive.")
    return np.asarray(net_output, np.float32) * (float(focal_px) / 300.0)


def confident(confidence: np.ndarray, minimum: float) -> np.ndarray:
    return np.asarray(confidence) >= minimum


def confidence_summary(confidence: np.ndarray) -> dict[str, float]:
    """Describe the measured confidence distribution. The filter follows it."""
    values = np.asarray(confidence, np.float32)
    values = values[np.isfinite(values)]
    if values.size == 0:
        raise ValueError("Confidence has no finite values.")
    low, mid, high = np.percentile(values, [10, 50, 90])
    return {
        "min": float(values.min()),
        "p10": float(low),
        "median": float(mid),
        "p90": float(high),
        "max": float(values.max()),
    }


def adaptive_minimum(confidence: np.ndarray, floor: float = 0.4) -> float:
    """Keep the lower tail only when it is actually below the rest of the map."""
    summary = confidence_summary(confidence)
    if summary["p10"] <= floor:
        return floor
    # The whole map is above the floor, so a fixed 0.5 cutoff would be arbitrary.
    return float(summary["p10"])


def separation_meters(first: tuple[float, float], second: tuple[float, float]) -> float:
    """Distance between two WGS84 points, in metres. Order is latitude, longitude."""
    lat1, lon1 = first
    lat2, lon2 = second
    mean = np.radians((lat1 + lat2) / 2)
    north = (lat2 - lat1) * 111_320
    east = (lon2 - lon1) * 111_320 * float(np.cos(mean))
    return float(np.hypot(north, east))


def views_can_overlap(
    locations: list[tuple[float, float]], maximum_meters: float = 25
) -> bool:
    """True only when every consecutive pair is close enough to share the scene."""
    if len(locations) < 2:
        return False
    return all(
        separation_meters(left, right) <= maximum_meters
        for left, right in zip(locations, locations[1:])
    )


def remove_depth_outliers(points: np.ndarray, deviations: float = 3.5) -> np.ndarray:
    """Drop points whose depth is far from the robust centre of the cloud."""
    points = np.asarray(points, np.float32)
    if len(points) < 8:
        return points
    depth = points[:, 2]
    centre = np.median(depth)
    spread = np.median(np.abs(depth - centre)) * 1.4826
    if spread <= 1e-6:
        return points
    return points[np.abs(depth - centre) <= deviations * spread]


def voxel_downsample(points: np.ndarray, size: float) -> np.ndarray:
    """Keep one point per voxel. The voxel size is in the same units as the cloud."""
    points = np.asarray(points, np.float32)
    if len(points) == 0 or size <= 0:
        return points
    keys = np.floor(points / size).astype(np.int64)
    _, index = np.unique(keys, axis=0, return_index=True)
    return points[np.sort(index)]


def estimate_normals(points: np.ndarray) -> np.ndarray:
    """Estimate a normal from each point and its two nearest later neighbours."""
    points = np.asarray(points, np.float32)
    normals = np.zeros_like(points)
    if len(points) < 3:
        return normals
    for index in range(len(points) - 2):
        edge_a = points[index + 1] - points[index]
        edge_b = points[index + 2] - points[index]
        normal = np.cross(edge_a, edge_b)
        length = float(np.linalg.norm(normal))
        normals[index] = normal / length if length > 1e-8 else 0
    normals[-2:] = normals[-3] if len(points) > 2 else 0
    return normals


def fuse_clouds(clouds: list[np.ndarray]) -> np.ndarray:
    """Join camera clouds that have already been placed in one coordinate frame."""
    usable = [np.asarray(cloud, np.float32) for cloud in clouds if len(cloud)]
    if not usable:
        return np.zeros((0, 3), np.float32)
    return np.concatenate(usable, axis=0)


def apply_exclusion(confidence: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Drop pixels marked by an external mask, such as a SAM 3 vehicle label."""
    confidence = np.asarray(confidence, np.float32).copy()
    labels = np.asarray(mask)
    if labels.ndim == 3:
        labels = labels.max(axis=2)
    if labels.shape[:2] != confidence.shape[:2]:
        labels = np.asarray(
            Image.fromarray(labels.astype(np.uint8)).resize(
                (confidence.shape[1], confidence.shape[0]), Image.Resampling.NEAREST
            )
        )
    confidence[labels > 0] = 0
    return confidence


def camera_points(
    depth: np.ndarray,
    intrinsics: np.ndarray,
    confidence: np.ndarray,
    minimum: float,
) -> tuple[np.ndarray, np.ndarray]:
    """Return camera-frame points and their (row, column) indices."""
    depth = np.asarray(depth, np.float32)
    confidence = np.asarray(confidence, np.float32)
    if depth.shape != confidence.shape:
        raise ValueError("Depth and confidence shapes differ.")
    fx, fy = float(intrinsics[0, 0]), float(intrinsics[1, 1])
    cx, cy = float(intrinsics[0, 2]), float(intrinsics[1, 2])
    if fx == 0 or fy == 0:
        raise ValueError("Camera intrinsics are incomplete.")
    rows, cols = np.nonzero(confident(confidence, minimum) & np.isfinite(depth))
    z = depth[rows, cols]
    keep = z > 0
    rows, cols, z = rows[keep], cols[keep], z[keep]
    x = (cols.astype(np.float32) - cx) * z / fx
    y = (rows.astype(np.float32) - cy) * z / fy
    return np.stack([x, y, z], axis=1), np.stack([rows, cols], axis=1)


def world_points(points: np.ndarray, extrinsic: np.ndarray) -> np.ndarray:
    """Apply an OpenCV world-to-camera 3x4 extrinsic."""
    rotation = np.asarray(extrinsic[:, :3], np.float32)
    translation = np.asarray(extrinsic[:, 3], np.float32)
    return (points - translation) @ rotation


def ground_mesh(
    depth: np.ndarray,
    intrinsics: np.ndarray,
    confidence: np.ndarray,
    minimum: float,
    stride: int = 4,
) -> tuple[np.ndarray, np.ndarray]:
    """Subsample a depth map into a triangle mesh, skipping weak samples."""
    depth = np.asarray(depth, np.float32)
    confidence = np.asarray(confidence, np.float32)
    height, width = depth.shape
    fx, fy = float(intrinsics[0, 0]), float(intrinsics[1, 1])
    cx, cy = float(intrinsics[0, 2]), float(intrinsics[1, 2])
    rows = list(range(0, height, stride))
    cols = list(range(0, width, stride))
    index = {rc: i for i, rc in enumerate((r, c) for r in rows for c in cols)}
    positions: list[list[float]] = []
    for row in rows:
        for col in cols:
            z = float(depth[row, col])
            if z > 0 and confidence[row, col] >= minimum and np.isfinite(z):
                positions.append(
                    [(col - cx) * z / fx, (row - cy) * z / fy, z]
                )
            else:
                positions.append([np.nan, np.nan, np.nan])
    triangles: list[int] = []
    for row in rows[:-1]:
        for col in cols[:-1]:
            corners = [
                (row, col),
                (row, col + stride),
                (row + stride, col),
                (row + stride, col + stride),
            ]
            if any(not np.isfinite(positions[index[c]][0]) for c in corners):
                continue
            a, b, c, d = (index[corner] for corner in corners)
            triangles.extend([a, c, b, c, d, b])
    return (
        np.asarray(positions, np.float32),
        np.asarray(triangles, np.uint32),
    )


def write_npz(path: Path, **arrays: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path, **arrays)


def write_depth_preview(path: Path, depth: np.ndarray) -> None:
    finite = np.asarray(depth, np.float32)
    finite = np.where(np.isfinite(finite) & (finite > 0), finite, 0)
    peak = float(finite.max()) if finite.size else 0
    scaled = np.zeros(finite.shape, np.uint16) if peak <= 0 else np.rint(
        np.clip(finite / peak, 0, 1) * 65535
    ).astype(np.uint16)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(scaled).save(path)


def write_ply(path: Path, points: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    body = "\n".join(
        f"{x:.5f} {y:.5f} {z:.5f}" for x, y, z in np.asarray(points, np.float32)
    )
    path.write_text(
        "ply\nformat ascii 1.0\n"
        f"element vertex {len(points)}\n"
        "property float x\nproperty float y\nproperty float z\n"
        "end_header\n" + body + ("\n" if len(points) else ""),
        encoding="utf-8",
    )


def write_glb(path: Path, positions: np.ndarray, indices: np.ndarray) -> None:
    """Write a position-only triangle mesh. Empty geometry is refused."""
    positions = np.ascontiguousarray(positions, np.float32)
    indices = np.ascontiguousarray(indices, np.uint32)
    if positions.ndim != 2 or positions.shape[1] != 3 or len(indices) < 3:
        raise ValueError("A GLB needs a triangle mesh.")
    finite = np.isfinite(positions).all(axis=1)
    if not finite.all():
        raise ValueError("Mesh positions must be finite.")
    vertex_blob = positions.tobytes()
    index_blob = indices.tobytes()
    # Align each buffer view to 4 bytes.
    index_pad = (4 - (len(vertex_blob) % 4)) % 4
    blob = vertex_blob + b"\0" * index_pad + index_blob
    gltf = {
        "asset": {"version": "2.0", "generator": "sherpai-depth-anything3"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [
            {
                "primitives": [
                    {
                        "attributes": {"POSITION": 0},
                        "indices": 1,
                        "mode": 4,
                    }
                ]
            }
        ],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": int(len(positions)),
                "type": "VEC3",
                "min": positions.min(axis=0).tolist(),
                "max": positions.max(axis=0).tolist(),
            },
            {
                "bufferView": 1,
                "componentType": 5125,
                "count": int(len(indices)),
                "type": "SCALAR",
            },
        ],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": len(vertex_blob)},
            {
                "buffer": 0,
                "byteOffset": len(vertex_blob) + index_pad,
                "byteLength": len(index_blob),
            },
        ],
        "buffers": [{"byteLength": len(blob)}],
    }
    json_blob = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_blob) % 4)) % 4
    json_blob += b" " * json_pad
    header = struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(json_blob) + 8 + len(blob))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(
        header
        + struct.pack("<I4s", len(json_blob), b"JSON")
        + json_blob
        + struct.pack("<I4s", len(blob), b"BIN\0")
        + blob
    )


def cache_id(paths: list[Path], model: str, metric: bool, minimum: float) -> str:
    digest = hashlib.sha256()
    digest.update(model.encode())
    digest.update(b"\0metric" if metric else b"\0relative")
    digest.update(f"{minimum:.4f}".encode())
    for path in paths:
        digest.update(path.name.encode())
        digest.update(path.read_bytes())
    return digest.hexdigest()[:16]


def export_view(
    directory: Path,
    depth: np.ndarray,
    confidence: np.ndarray,
    intrinsics: np.ndarray,
    extrinsic: np.ndarray | None,
    minimum: float,
    stride: int,
) -> dict[str, int]:
    points, pixels = camera_points(depth, intrinsics, confidence, minimum)
    if extrinsic is not None and len(points):
        points = world_points(points, extrinsic)
    positions, indices = ground_mesh(depth, intrinsics, confidence, minimum, stride)
    if len(indices) >= 3:
        used = np.unique(indices)
        remap = {int(old): new for new, old in enumerate(used)}
        positions = positions[used]
        indices = np.asarray([remap[int(i)] for i in indices], np.uint32)
        if extrinsic is not None:
            positions = world_points(positions, extrinsic)
    write_npz(
        directory / "depth.npz",
        depth=np.asarray(depth, np.float32),
        confidence=np.asarray(confidence, np.float32),
        intrinsics=np.asarray(intrinsics, np.float32),
        extrinsic=np.asarray(
            extrinsic if extrinsic is not None else np.zeros((3, 4)), np.float32
        ),
        points=points,
    )
    write_depth_preview(directory / "depth.png", depth)
    write_ply(directory / "points.ply", points)
    mesh_written = False
    if len(indices) >= 3:
        write_glb(directory / "ground.glb", positions, indices)
        mesh_written = True
    return {
        "points": int(len(points)),
        "triangles": int(len(indices) // 3),
        "mesh": int(mesh_written),
        "pixels": int(len(pixels)),
    }


def pick_device() -> str:
    import torch

    if torch.cuda.is_available():
        return "cuda"
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def load_model(model_id: str, device: str):
    try:
        from depth_anything_3.api import DepthAnything3
    except ModuleNotFoundError as error:
        raise SystemExit(
            "Depth Anything 3 is not installed for this interpreter. "
            "Use data-pipeline/.venv-da3/bin/python. The package requires Python 3.13 or older."
        ) from error

    try:
        model = DepthAnything3.from_pretrained(model_id)
        return model.to(device=device), device
    except Exception:
        if device == "cpu":
            raise
        model = DepthAnything3.from_pretrained(model_id)
        return model.to(device="cpu"), "cpu"


def infer_images(paths: list[Path], metric: bool) -> dict:
    model_id = METRIC_MODEL if metric else BASE_MODEL
    device = pick_device()
    model, device = load_model(model_id, device)
    prediction = model.inference([str(path) for path in paths])
    depth = np.asarray(prediction.depth, np.float32)
    confidence = np.asarray(
        getattr(prediction, "conf", np.ones_like(depth)), np.float32
    )
    intrinsics = np.asarray(prediction.intrinsics, np.float32)
    extrinsics = np.asarray(prediction.extrinsics, np.float32)
    if metric:
        for index in range(len(depth)):
            focal = float((intrinsics[index, 0, 0] + intrinsics[index, 1, 1]) / 2)
            depth[index] = metric_depth(depth[index], focal)
    return {
        "model": model_id,
        "device": device,
        "depth": depth,
        "confidence": confidence,
        "intrinsics": intrinsics,
        "extrinsics": extrinsics,
    }


def images_in(source: Path) -> list[Path]:
    if source.is_file():
        return [source]
    paths = [
        path
        for path in sorted(source.iterdir())
        if path.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
    ]
    if not paths:
        raise FileError(f"No images in {source}")
    return paths


class FileError(RuntimeError):
    pass


def process(
    source: Path,
    output: Path,
    minimum: float,
    metric: bool,
    stride: int,
    masks: Path | None = None,
) -> Path:
    paths = images_in(source)
    model_id = METRIC_MODEL if metric else BASE_MODEL
    folder = output / cache_id(paths, model_id, metric, minimum)
    marker = folder / "manifest.json"
    if marker.exists():
        return folder
    result = infer_images(paths, metric)
    folder.mkdir(parents=True, exist_ok=True)
    counts = []
    for index, path in enumerate(paths):
        confidence = result["confidence"][index]
        mask_path = masks / f"{path.stem}.png" if masks else None
        if mask_path and mask_path.exists():
            confidence = apply_exclusion(confidence, np.asarray(Image.open(mask_path)))
        view = folder / f"{index:03d}-{path.stem}"
        counts.append(
            export_view(
                view,
                result["depth"][index],
                confidence,
                result["intrinsics"][index],
                result["extrinsics"][index],
                minimum,
                stride,
            )
        )
    marker.write_text(
        json.dumps(
            {
                "model": result["model"],
                "license": "Apache-2.0",
                "device": result["device"],
                "metric": metric,
                "minConfidence": minimum,
                "images": [path.name for path in paths],
                "surveyGrade": False,
                "views": counts,
            },
            indent=2,
        )
        + "\n"
    )
    return folder


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Image file or directory")
    parser.add_argument("output", type=Path, help="Cache root")
    parser.add_argument("--min-confidence", type=float, default=0.5)
    parser.add_argument("--metric", action="store_true")
    parser.add_argument("--stride", type=int, default=4)
    parser.add_argument(
        "--masks",
        type=Path,
        help="Optional SAM 3 masks named like each photo; nonzero pixels are excluded",
    )
    args = parser.parse_args()
    folder = process(
        args.source,
        args.output,
        args.min_confidence,
        args.metric,
        args.stride,
        args.masks,
    )
    print(folder)


if __name__ == "__main__":
    main()

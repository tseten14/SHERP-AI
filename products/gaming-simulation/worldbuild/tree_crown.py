"""Reduce individual photographed leaves while keeping their 3D poses and original UVs."""

import json
import sys
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components


def load_leaves(directory, medium=False):
    doc = json.loads((directory / "tree.gltf").read_text())
    primitive = next(
        p
        for p in doc["meshes"][0]["primitives"]
        if doc["materials"][p["material"]]["name"].endswith("_leaves")
    )

    def data(index, width):
        a = doc["accessors"][index]
        v = doc["bufferViews"][a["bufferView"]]
        dtype = {5125: "<u4", 5126: "<f4"}[a["componentType"]]
        return np.fromfile(
            directory / doc["buffers"][v["buffer"]]["uri"],
            dtype,
            count=a["count"] * width,
            offset=v.get("byteOffset", 0) + a.get("byteOffset", 0),
        ).reshape(-1, width)

    attr = primitive["attributes"]
    positions = data(attr["POSITION"], 3)
    normals = data(attr["NORMAL"], 3)
    uv = data(attr["TEXCOORD_0"], 2)
    indices = data(primitive["indices"], 1).reshape(-1, 3)
    graph = coo_matrix(
        (
            np.ones(indices.size, dtype="B"),
            (indices.ravel(), np.roll(indices, 1, axis=1).ravel()),
        ),
        shape=(len(positions), len(positions)),
    )
    _, labels = connected_components(graph, directed=False)
    counts = np.bincount(labels)
    ordered = np.argsort(labels, kind="stable")
    start = np.r_[0, np.cumsum(counts)]
    rng = np.random.default_rng(721)
    # Preserve large blades; the smallest connected components are twigs and buds.
    candidates = np.flatnonzero(counts >= 117)
    leaves = rng.choice(
        candidates, min(1050 if medium else 4200, len(candidates)), replace=False
    )
    scale = 2.65 if medium else 1.58
    angles = np.arange(6) * np.pi / 3
    directions = np.stack((np.cos(angles), np.sin(angles)))
    parts = []
    for leaf in leaves:
        ids = ordered[start[leaf] : start[leaf + 1]]
        center = positions[ids].mean(axis=0)
        local = positions[ids] - center
        _, _, axes = np.linalg.svd(local, full_matrices=False)
        hull = np.argmax((local @ axes[:2].T) @ directions, axis=0)
        corners = list(dict.fromkeys(hull))
        if len(corners) < 3:
            continue
        face = np.array(
            [
                k
                for j in range(1, len(corners) - 1)
                for k in (corners[0], corners[j], corners[j + 1])
            ]
        )
        selected = ids[face]
        triangles = (center + local[face] * scale).reshape(-1, 3, 3)
        n = np.cross(
            triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0]
        )
        backwards = (
            np.sum(n * normals[selected].reshape(-1, 3, 3).mean(axis=1), axis=1) < 0
        )
        face = face.reshape(-1, 3)
        face[backwards] = face[backwards, ::-1]
        selected = ids[face.ravel()]
        parts.append(
            np.column_stack(
                (
                    center + (positions[selected] - center) * scale,
                    normals[selected],
                    uv[selected],
                )
            )
        )
    return np.concatenate(parts).astype("<f4")


if __name__ == "__main__":
    sys.stdout.buffer.write(
        load_leaves(Path(sys.argv[1]), "--medium" in sys.argv).tobytes()
    )

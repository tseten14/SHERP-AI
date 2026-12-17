"""Project paint onto the triangles that the player sees, including grade changes."""

import numpy as np
from shapely import STRtree, polygons
from shapely.geometry import Polygon
from shapely.geometry.polygon import orient

PAINT_LIFT_M = 0.004


def conform_paint(batch, road):
    if not batch.faces or not len(road):
        return
    road = np.asarray(road)
    road_xz = road[:, :, [0, 2]]
    footprint = polygons(road_xz)
    tree = STRtree(footprint)
    original = np.asarray(batch.vertices)[batch.faces]
    road_indices = tree.query(polygons(original[:, :, [0, 2]]), predicate="intersects")
    projected = type(batch)()
    for paint_i, road_i in zip(*road_indices):
        road_tri = road[road_i]
        paint_tri = original[paint_i]
        part = footprint[road_i].intersection(Polygon(paint_tri[:, [0, 2]]))
        if part.area < 1e-6:
            continue
        # Intersecting two triangles gives a convex polygon, so a fan stays inside both.
        pts = np.array(orient(part, sign=-1).exterior.coords)[:-1]
        a, b, c = road_xz[road_i]
        gradients = np.linalg.solve(
            np.array([b - a, c - a]), road_tri[1:, 1] - road_tri[0, 1]
        )
        height = road_tri[0, 1] + (pts - a) @ gradients + PAINT_LIFT_M
        vertices = np.stack((pts[:, 0], height, pts[:, 1]), axis=1)
        # Preserve the original continuous UV mapping across every split.
        pa, pb, pc = paint_tri[:, [0, 2]]
        uv = np.asarray([batch.uv[j] for j in batch.faces[paint_i]])
        uv_gradients = np.linalg.solve(np.array([pb - pa, pc - pa]), uv[1:] - uv[0])
        mapped_uv = uv[0] + (pts - pa) @ uv_gradients
        for index in range(1, len(pts) - 1):
            ids = [0, index, index + 1]
            # GLB serializes local coordinates as float32. A grazing clip can
            # otherwise round to a small triangle outside its supporting face.
            tri = pts[ids].astype(np.float32).astype(float)
            e, f = tri[1:] - tri[0]
            if abs(e[0] * f[1] - e[1] * f[0]) < 4e-6:
                continue
            projected.face(vertices[ids], mapped_uv[ids])
    batch.vertices, batch.faces, batch.uv = (
        projected.vertices,
        projected.faces,
        projected.uv,
    )

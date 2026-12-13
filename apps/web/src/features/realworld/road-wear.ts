import { roadLift } from "./ground-mesh";
import type { RenderMesh } from "./mesh-upload";
import { surfaceAt, type SurfaceGrid } from "./terrain";

type Face = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  mesh: RenderMesh;
  vertices: number[];
};

// A separating edge means the faces are disjoint or merely touch. Allow for
// submillimetre rounding of Float32 vertices along tile and DEM boundaries.
function separated(a: Face, b: Face) {
  const p = a.mesh.positions,
    q = b.mesh.positions;
  for (let i = 0; i < 3; i++) {
    const j = a.vertices[i] * 3,
      k = a.vertices[(i + 1) % 3] * 3;
    const x = p[j],
      z = p[j + 2],
      dx = p[k] - x,
      dz = p[k + 2] - z;
    const third = a.vertices[(i + 2) % 3] * 3;
    const sign = Math.sign(dx * (p[third + 2] - z) - dz * (p[third] - x));
    const epsilon = 0.001 * Math.sqrt(dx * dx + dz * dz);
    let inside = false;
    for (const index of b.vertices) {
      const distance = dx * (q[index * 3 + 2] - z) - dz * (q[index * 3] - x);
      if (sign * distance > epsilon) {
        inside = true;
        break;
      }
    }
    if (!inside) return true;
  }
  return false;
}

/** Intersecting strips share one asphalt plane but carry different wheel tracks.
 * Fade the tracks at overlaps once in the worker, including in saved scenes. */
export function settleRoadWear(meshes: RenderMesh[], grid: SurfaceGrid) {
  // drapeTriangle already splits the pavement on terrain cell boundaries.
  // Group by centroid, so adjacent tiles meet without indexing the whole city.
  const cells: Face[][] = [];
  const scale = grid.steps / (2 * grid.size);
  function onRoad(p: Float32Array, i: number) {
    const rise = p[i + 1] - surfaceAt(grid, p[i], p[i + 2]);
    return Math.abs(rise - roadLift) < 0.001;
  }
  for (const mesh of meshes) {
    if (mesh.kind !== "road" || !mesh.uvs.length) continue;
    const { positions: p, indices } = mesh;
    const count = indices?.length ?? p.length / 3;
    for (let i = 0; i < count; i += 3) {
      const vertices = indices
        ? [indices[i], indices[i + 1], indices[i + 2]]
        : [i, i + 1, i + 2];
      const a = vertices[0] * 3,
        b = vertices[1] * 3,
        c = vertices[2] * 3;
      // Exclude bridge decks, lower junction infill and elevated footways.
      if (!onRoad(p, a) || !onRoad(p, b) || !onRoad(p, c)) continue;
      const column = Math.floor((grid.size + (p[a] + p[b] + p[c]) / 3) * scale);
      const row = Math.floor(
        (grid.size + (p[a + 2] + p[b + 2] + p[c + 2]) / 3) * scale,
      );
      const cell = (cells[row * grid.steps + column] ??= []);
      cell.push({
        minX: Math.min(p[a], p[b], p[c]),
        minY: Math.min(p[a + 2], p[b + 2], p[c + 2]),
        maxX: Math.max(p[a], p[b], p[c]),
        maxY: Math.max(p[a + 2], p[b + 2], p[c + 2]),
        mesh,
        vertices,
      });
    }
  }
  // Normals, tile boundaries and UV seams can split a vertex. Apply the same
  // weight to all copies so the neighbouring triangles interpolate smoothly.
  // Pack millimetres into two 24-bit coordinates (maximum radius 5 km).
  const key = (mesh: RenderMesh, i: number) =>
    Math.round(mesh.positions[3 * i] * 1000) * 2 ** 24 +
    Math.round(mesh.positions[3 * i + 2] * 1000);
  const clear = new Set<number>();
  for (const faces of cells) {
    if (!faces || faces.length < 2) continue;
    for (let i = 0; i < faces.length; i++) {
      const a = faces[i];
      for (let j = 0; j < i; j++) {
        const b = faces[j];
        if (
          a.minX >= b.maxX ||
          b.minX >= a.maxX ||
          a.minY >= b.maxY ||
          b.minY >= a.maxY ||
          (!a.mesh.uvs[a.vertices[0] * 2 + 1] &&
            !b.mesh.uvs[b.vertices[0] * 2 + 1]) ||
          separated(a, b) ||
          separated(b, a)
        )
          continue;
        for (const v of a.vertices) clear.add(key(a.mesh, v));
        for (const v of b.vertices) clear.add(key(b.mesh, v));
      }
    }
  }
  if (!clear.size) return;
  for (const faces of cells) {
    if (!faces) continue;
    for (const { mesh, vertices } of faces)
      for (const i of vertices)
        if (mesh.uvs[2 * i + 1] && clear.has(key(mesh, i)))
          mesh.uvs[2 * i + 1] = 0;
  }
}

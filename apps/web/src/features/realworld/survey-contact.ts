import RBush from "rbush";
type Vertex = [x: number, z: number, drop: number];
type Face = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  vertices: Vertex[];
};

function clip(polygon: Vertex[], axis: 0 | 1, edge: number, sign: number) {
  const result: Vertex[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    const da = (a[axis] - edge) * sign,
      db = (b[axis] - edge) * sign;
    if (da >= 0) result.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const f = da / (da - db);
      result.push([
        a[0] + f * (b[0] - a[0]),
        a[1] + f * (b[1] - a[1]),
        a[2] + f * (b[2] - a[2]),
      ]);
    }
  }
  return result;
}

/** Test the exact triangles used for display. The axis-aligned contact patch
 * encloses the actor disk and therefore conservatively includes its corners. */
export class SurveyContact {
  private readonly index = new RBush<Face>();
  constructor(triangles: Float32Array) {
    const faces: Face[] = [];
    for (let i = 0; i < triangles.length; i += 9) {
      const vertices: Vertex[] = [];
      for (let j = i; j < i + 9; j += 3)
        vertices.push([triangles[j], triangles[j + 1], triangles[j + 2]]);
      const xs = vertices.map((p) => p[0]),
        zs = vertices.map((p) => p[1]);
      faces.push({
        minX: Math.min(...xs),
        minY: Math.min(...zs),
        maxX: Math.max(...xs),
        maxY: Math.max(...zs),
        vertices,
      });
    }
    this.index.load(faces);
  }
  minimumDrop(x: number, z: number, radius: number) {
    const r = Math.max(radius, 0.001);
    const box = { minX: x - r, minY: z - r, maxX: x + r, maxY: z + r };
    let drop = Infinity;
    for (const face of this.index.search(box)) {
      let poly = clip(face.vertices, 0, box.minX, 1);
      poly = clip(poly, 0, box.maxX, -1);
      poly = clip(poly, 1, box.minY, 1);
      for (const vertex of clip(poly, 1, box.maxY, -1))
        drop = Math.min(drop, vertex[2]);
    }
    return Number.isFinite(drop) ? drop : 0;
  }
}

import RBush from "rbush";
import type { Collider } from "./geometry";

export const scanRange = 40;
export const beamCount = 96;
type Edge = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  ax: number;
  az: number;
  dx: number;
  dz: number;
  bottom: number;
  top: number;
};
const bearings = Array.from({ length: beamCount }, (_, i) => {
  const angle = (i / beamCount) * Math.PI * 2;
  return { x: Math.sin(angle), z: Math.cos(angle) };
});

/** Ideal horizontal single-return scanner against mapped building envelope walls.
 * Glass, foliage, roof slopes, reflectance and measurement noise are absent.
 */
export class RangeScanner {
  private readonly edges = new RBush<Edge>();
  constructor(shapes: Collider[]) {
    const edges: Edge[] = [];
    for (const { rings, bottom, top } of shapes) {
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          const [ax, az] = ring[i],
            [bx, bz] = ring[(i + 1) % ring.length];
          const dx = bx - ax,
            dz = bz - az;
          if (Math.hypot(dx, dz) < 0.0001) continue;
          edges.push({
            minX: Math.min(ax, bx),
            maxX: Math.max(ax, bx),
            minY: Math.min(az, bz),
            maxY: Math.max(az, bz),
            ax,
            az,
            dx,
            dz,
            bottom,
            top,
          });
        }
      }
    }
    this.edges.load(edges);
  }
  scan(x: number, y: number, z: number, output: Float32Array) {
    const candidates = this.edges
      .search({
        minX: x - scanRange,
        minY: z - scanRange,
        maxX: x + scanRange,
        maxY: z + scanRange,
      })
      .filter((edge) => y >= edge.bottom && y <= edge.top);
    let count = 0;
    for (const beam of bearings) {
      let distance = Infinity;
      for (const { ax, az, dx, dz } of candidates) {
        const det = beam.x * dz - beam.z * dx;
        if (Math.abs(det) < 1e-8) continue;
        const px = ax - x,
          pz = az - z;
        const range = (px * dz - pz * dx) / det,
          u = (px * beam.z - pz * beam.x) / det;
        if (
          range >= 0 &&
          range <= scanRange &&
          u >= 0 &&
          u <= 1 &&
          range < distance
        )
          distance = range;
      }
      if (Number.isFinite(distance)) {
        output[count++] = x + beam.x * distance;
        output[count++] = y;
        output[count++] = z + beam.z * distance;
      }
    }
    return count / 3;
  }
}

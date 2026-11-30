import * as THREE from "three";
import { clamp, type Coord } from "./geo";
import { orthoWindow } from "./orthophoto";
import { surfaceAt, type SurfaceGrid } from "./terrain";

const samples = 192;
type Window = ReturnType<typeof orthoWindow>;

function elevation(heights: Int16Array, window: Window, x: number, z: number) {
  const [u, v] = window.uv(x, z);
  // USGS samples cell centres in north-to-south row order. The orthophoto UV starts in the south.
  const px = clamp(u * samples - 0.5, 0, samples - 1),
    py = clamp((1 - v) * samples - 0.5, 0, samples - 1);
  const ix = Math.min(samples - 2, Math.floor(px)),
    iy = Math.min(samples - 2, Math.floor(py));
  const i = iy * samples + ix,
    fx = px - ix,
    fy = py - iy;
  return (
    0.1 *
    ((heights[i] * (1 - fx) + heights[i + 1] * fx) * (1 - fy) +
      (heights[i + samples] * (1 - fx) + heights[i + samples + 1] * fx) * fy)
  );
}

// Both the visual horizon and its building foundations use the same blended DEM.
function contextFloor(heights: Int16Array, w: Window, active: SurfaceGrid) {
  const datum = elevation(heights, w, 0, 0);
  return (x: number, z: number) => {
    const edgeX = clamp(x, -active.size, active.size),
      edgeZ = clamp(z, -active.size, active.size);
    const outside = Math.hypot(x - edgeX, z - edgeZ);
    if (outside === 0) return surfaceAt(active, x, z);
    const y = elevation(heights, w, x, z) - datum;
    if (outside >= 100) return y;
    const t = outside / 100;
    return (
      y +
      (surfaceAt(active, edgeX, edgeZ) -
        (elevation(heights, w, edgeX, edgeZ) - datum)) *
        (1 - t * t * (3 - 2 * t))
    );
  };
}

// Include the active DEM's exact boundary vertices, including when its extent crosses the photo edge.
function axis(lo: number, hi: number, grid: SurfaceGrid) {
  const points = new Set([lo, hi]);
  for (let i = 0; i <= grid.steps; i++) {
    const v = -grid.size + i * ((2 * grid.size) / grid.steps);
    if (v > lo && v < hi) points.add(v);
  }
  for (let v = lo + 40; v < hi; v += 40)
    if (Math.abs(v) > grid.size) points.add(v);
  return [...points].sort((a, b) => a - b);
}

export function terrainContextMesh(
  center: Coord,
  active: SurfaceGrid,
  heights: Int16Array,
) {
  if (heights.length !== samples * samples)
    throw Error("Unexpected relief grid dimensions");
  const w = orthoWindow(center),
    xs = axis(w.sw[0], w.ne[0], active),
    zs = axis(w.ne[1], w.sw[1], active);
  const floor = contextFloor(heights, w, active);
  const positions: number[] = [],
    indices: number[] = [];
  const color = new THREE.Color("#4a5038"),
    colors: number[] = [];
  const radius = active.size;
  for (const z of zs)
    for (const x of xs) {
      positions.push(x, floor(x, z), z);
      colors.push(color.r, color.g, color.b);
    }
  for (let row = 0; row < zs.length - 1; row++)
    for (let col = 0; col < xs.length - 1; col++) {
      if (
        Math.abs((xs[col] + xs[col + 1]) / 2) < radius &&
        Math.abs((zs[row] + zs[row + 1]) / 2) < radius
      )
        continue;
      const a = row * xs.length + col,
        b = a + 1,
        c = a + xs.length,
        d = c + 1;
      indices.push(a, c, b, c, d, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Historical terrain beyond the active simulation. Kept out of the actor, navigation and picking systems. */
export class TerrainContext {
  readonly mesh: THREE.Mesh;
  private heights?: Int16Array;
  private center?: Coord;
  private grid?: SurfaceGrid;
  private receiveFloor?: (floor?: (x: number, z: number) => number) => void;
  private loading?: AbortController;
  private enabled = true;
  private inside = false;

  constructor(
    material: THREE.Material,
    private redraw: () => void,
  ) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.name = "Ann Arbor terrain context";
    this.mesh.visible = false;
  }

  setWindow(
    center: Coord,
    grid: SurfaceGrid,
    onFloor?: (floor?: (x: number, z: number) => number) => void,
  ) {
    this.receiveFloor = onFloor;
    this.receiveFloor?.();
    this.center = center;
    this.grid = grid;
    const { sw, ne } = orthoWindow(center);
    this.inside =
      sw[0] < 0 &&
      ne[0] > 0 &&
      ne[1] < 0 &&
      sw[1] > 0 &&
      (sw[0] < -grid.size ||
        ne[0] > grid.size ||
        ne[1] < -grid.size ||
        sw[1] > grid.size);
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.BufferGeometry();
    this.setImagery(this.enabled);
  }

  setImagery(enabled: boolean) {
    this.enabled = enabled;
    this.mesh.visible = enabled && this.inside;
    if (!this.mesh.visible || !this.center || !this.grid) return;
    if (this.heights) {
      if (!this.mesh.geometry.index) {
        this.mesh.geometry.dispose();
        this.receiveFloor?.(
          contextFloor(this.heights, orthoWindow(this.center), this.grid),
        );
        this.mesh.geometry = terrainContextMesh(
          this.center,
          this.grid,
          this.heights,
        );
      }
      return;
    }
    if (this.loading) return;
    const controller = new AbortController();
    this.loading = controller;
    void fetch("/realworld/ann-arbor-relief.bin", { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        if (
          controller.signal.aborted ||
          buf.byteLength !== samples * samples * 2
        )
          return;
        this.heights = new Int16Array(buf);
        this.setImagery(this.enabled);
        this.redraw();
      })
      .catch(() => {})
      .finally(() => {
        this.loading = undefined;
      });
  }

  dispose() {
    this.loading?.abort();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

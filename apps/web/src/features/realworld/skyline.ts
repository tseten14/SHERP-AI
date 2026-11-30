import * as THREE from "three";
import { frame, type Coord } from "./geo";

type Shell = [xy: number[], rings: number[][], roof: number[]];
type Footprint = [
  id: string,
  base: number,
  height: number,
  basis: string,
  ...shells: Shell[],
];
type Manifest = {
  version: number;
  bounds: number[];
  step: number;
  scale: number;
  tiles: Record<string, string>;
};
type Region = {
  center: Coord;
  radius: number;
  activeIds: Set<string>;
  ground: (x: number, z: number) => number;
};
const path = "/realworld/skyline-v1/";
const tileLimit = 28;
const maxCached = 42;

// Each full footprint has a single owner chunk. The detailed scene owns both
// physics and nearby appearance. These progressively loaded meshes are visual only.
export function skylineGeometry(
  footprints: Footprint[],
  origin: Coord,
  scale: number,
  region: Region,
) {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const local = frame(region.center);
  const roof = new THREE.Color("#777a74"),
    wall = new THREE.Color("#a49c90");
  let count = 0;
  for (const [id, base, height, , ...shells] of footprints) {
    if (region.activeIds.has(id)) continue;
    const previousIndexCount = indices.length;
    for (const [xy, rings, triangles] of shells) {
      const points: [number, number][] = [];
      let sumX = 0,
        sumZ = 0;
      for (let i = 0; i < xy.length; i += 2) {
        const p = local.toLocal([
          origin[0] + xy[i] / scale,
          origin[1] + xy[i + 1] / scale,
        ]);
        points.push(p);
        sumX += p[0];
        sumZ += p[1];
      }
      if (!points.length) continue;
      if (
        points.every(
          ([x, z]) =>
            Math.abs(x) <= region.radius && Math.abs(z) <= region.radius,
        )
      )
        continue;
      const y = region.ground(sumX / points.length, sumZ / points.length);
      const first = positions.length / 3;
      for (const [x, z] of points) {
        positions.push(x, y + height, z);
        colors.push(roof.r, roof.g, roof.b);
      }
      for (const i of triangles) indices.push(first + i);
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          const [ax, az] = points[ring[i]],
            [bx, bz] = points[ring[(i + 1) % ring.length]];
          const n = positions.length / 3;
          positions.push(
            ax,
            region.ground(ax, az) + base - 0.25,
            az,
            bx,
            region.ground(bx, bz) + base - 0.25,
            bz,
            bx,
            y + height,
            bz,
            ax,
            y + height,
            az,
          );
          for (let j = 0; j < 4; j++) colors.push(wall.r, wall.g, wall.b);
          indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
        }
      }
    }
    if (indices.length > previousIndexCount) count++;
  }
  if (!positions.length) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.userData.buildings = count;
  return geometry;
}

export class Skyline {
  readonly group = new THREE.Group();
  private material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private manifest?: Manifest;
  private region?: Region;
  private cache = new Map<string, Footprint[]>();
  private pending = new Map<string, AbortController>();
  private retry = new Map<string, number>();
  private desired: string[] = [];
  private built = new Set<string>();
  private enabled = false;
  private range = 0;
  private closed = false;

  setWindow(region: Region | undefined) {
    this.region = region;
    this.reselect();
  }
  configure(enabled: boolean, range: number) {
    if (this.enabled === enabled && this.range === range) return;
    this.enabled = enabled;
    this.range = range;
    this.reselect();
  }
  get status() {
    return {
      loaded: this.group.children.length,
      pending: this.pending.size,
      cached: this.cache.size,
      buildings: this.group.children.reduce(
        (s, m) => s + (m as THREE.Mesh).geometry.userData.buildings,
        0,
      ),
    };
  }
  private clearMeshes() {
    for (const mesh of this.group.children)
      (mesh as THREE.Mesh).geometry.dispose();
    this.group.clear();
    this.built.clear();
  }
  private reselect() {
    this.clearMeshes();
    this.desired = [];
    if (this.enabled && this.region && this.manifest) {
      const { bounds, step, tiles } = this.manifest;
      const project = frame(this.region.center);
      const candidates = Object.keys(tiles)
        .map((key) => {
          const [col, row] = key.split("-").map(Number);
          const at: Coord = [
            bounds[0] + (col + 0.5) * step,
            bounds[1] + (row + 0.5) * step,
          ];
          return { key, distance: Math.hypot(...project.toLocal(at)) };
        })
        .filter(
          (item) => item.distance <= this.range + this.region!.radius + 400,
        );
      this.desired = candidates
        .sort((a, b) => a.distance - b.distance)
        .slice(0, tileLimit)
        .map((i) => i.key);
    }
    for (const [key, controller] of this.pending)
      if (
        !(key === "manifest"
          ? this.enabled && this.region
          : this.desired.includes(key))
      )
        controller.abort();
  }
  private request(key: string, filename: string) {
    if (
      this.closed ||
      this.pending.has(key) ||
      (this.retry.get(key) ?? 0) > performance.now()
    )
      return;
    const controller = new AbortController();
    this.pending.set(key, controller);
    void fetch(path + filename, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error(String(response.status));
        const data = await response.json();
        if (controller.signal.aborted || this.closed) return;
        if (key === "manifest") {
          if (data.version !== 1 || !data.tiles)
            throw Error("Unsupported skyline package");
          this.manifest = data;
          this.reselect();
        } else {
          if (!Array.isArray(data)) throw Error("Invalid skyline chunk");
          this.cache.set(key, data);
          if (this.cache.size > maxCached) {
            const unused = [...this.cache.keys()].find(
              (k) => !this.desired.includes(k),
            );
            if (unused) this.cache.delete(unused);
          }
        }
        this.retry.delete(key);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          this.retry.set(key, performance.now() + 30_000);
      })
      .finally(() => this.pending.delete(key));
  }
  advance() {
    if (!this.enabled || !this.region || this.closed) return;
    if (!this.manifest) {
      this.request("manifest", "manifest.json");
      return;
    }
    let didBuild = false;
    for (const key of this.desired) {
      if (this.built.has(key)) continue;
      const rows = this.cache.get(key);
      if (!rows) {
        if (this.pending.size < 3) this.request(key, this.manifest.tiles[key]);
      } else if (!didBuild) {
        const [col, row] = key.split("-").map(Number);
        const { bounds, step, scale } = this.manifest;
        const geometry = skylineGeometry(
          rows,
          [bounds[0] + col * step, bounds[1] + row * step],
          scale,
          this.region,
        );
        if (geometry) this.group.add(new THREE.Mesh(geometry, this.material));
        this.built.add(key);
        didBuild = true;
      }
    }
  }
  dispose() {
    this.closed = true;
    for (const controller of this.pending.values()) controller.abort();
    this.clearMeshes();
    this.cache.clear();
    this.material.dispose();
    this.group.removeFromParent();
  }
}

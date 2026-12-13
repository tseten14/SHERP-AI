import * as THREE from "three";
import { Style, type Front } from "./facade-layout";
import type { RenderMesh } from "./mesh-upload";
import { uploadInstances } from "./instance-upload";

// Detail stays on the render side. Collision, entrances and the measured
// roof profile are never rebuilt from these decorative surfaces.
const cell = 96;
const capacity = 12000;
const stone = new THREE.Color("#d3c4a9");
const zinc = new THREE.Color("#56626b");
const limestone = new THREE.Color("#a99881");
const steel = new THREE.Color("#29353e");
const concrete = new THREE.Color("#aaa796");
const cream = new THREE.Color("#e5ded0");
const clay = new THREE.Color("#8b523b");

type Door = { x: number; y: number; z: number; width: number; height: number };
const glazing = new THREE.Color("#344953");

export class FacadeRelief {
  readonly mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ roughness: 0.79 }),
    capacity,
  );
  private cells = new Map<string, Front[]>();
  private doors = new Map<string, Door[]>();
  private matrix = new THREE.Matrix4();
  private lastX = Infinity;
  private lastZ = Infinity;

  constructor() {
    this.mesh.count = 0;
    this.mesh.name = "Architectural relief";
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Allocate the colour attribute before warm-up, including in empty scenes.
    this.mesh.setColorAt(0, stone);
  }
  // MappedEntrances emits an outer frame, infill and handle in that order.
  // Use the first quad of each set to protect the existing opening. This
  // also works for the indexed buffers in the downloaded scenes.
  setWorld(meshes: RenderMesh[]) {
    this.doors.clear();
    for (const { kind, indices, positions: p } of meshes) {
      if (kind !== "entrance") continue;
      const count = indices?.length ?? p.length / 3;
      for (let k = 0; k + 17 < count; k += 18) {
        const a = 3 * (indices?.[k] ?? k),
          b = 3 * (indices?.[k + 1] ?? k + 1),
          c = 3 * (indices?.[k + 2] ?? k + 2);
        const x = (p[a] + p[b]) / 2,
          z = (p[a + 2] + p[b + 2]) / 2,
          y = p[a + 1];
        const key = Math.floor(x / cell) + "/" + Math.floor(z / cell);
        let list = this.doors.get(key);
        if (!list) this.doors.set(key, (list = []));
        list.push({
          x,
          z,
          y,
          width: Math.hypot(p[b] - p[a], p[b + 2] - p[a + 2]),
          height: p[c + 1] - y,
        });
      }
    }
    this.cells.clear();
    this.mesh.count = 0;
    this.lastX = Infinity;
  }
  add = (face: Front) => {
    const { x, z, width, dx, dz } = face;
    const n = Math.ceil(width / cell);
    let previous = "";
    for (let i = 0; i <= n; i++) {
      const key =
        Math.floor((x + (dx * width * i) / n) / cell) +
        "/" +
        Math.floor((z + (dz * width * i) / n) / cell);
      if (key === previous) continue;
      previous = key;
      let list = this.cells.get(key);
      if (!list) this.cells.set(key, (list = []));
      list.push(face);
    }
    this.lastX = Infinity;
  };
  update(x: number, z: number) {
    if (!this.mesh.visible || (x - this.lastX) ** 2 + (z - this.lastZ) ** 2 < 9)
      return;
    this.lastX = x;
    this.lastZ = z;
    const near: Front[] = [];
    const seen = new Set<Front>();
    const cx = Math.floor(x / cell),
      cz = Math.floor(z / cell);
    for (let i = cx - 2; i <= cx + 2; i++)
      for (let j = cz - 2; j <= cz + 2; j++) {
        const faces = this.cells.get(i + "/" + j);
        if (!faces) continue;
        for (const f of faces) {
          if (seen.has(f)) continue;
          const rx = x - f.x,
            rz = z - f.z;
          const offset = rz * f.dx - rx * f.dz;
          if (offset < -5 || offset > 125) continue;
          const t = Math.max(0, Math.min(f.width, rx * f.dx + rz * f.dz));
          if ((rx - f.dx * t) ** 2 + (rz - f.dz * t) ** 2 > 125 ** 2) continue;
          seen.add(f);
          near.push(f);
        }
      }
    this.mesh.count = 0;
    for (const face of near) this.decorate(face, x, z);
    uploadInstances(this.mesh);
  }
  private decorate(f: Front, eyeX: number, eyeZ: number) {
    const { dx, dz, width: w, height: h, bays, floors, style: s } = f;
    const deck = s === Style.Deck,
      glass = s === Style.Curtain,
      home = s === Style.Siding;
    const panel = s === Style.Panel;
    const trim = glass || panel ? zinc : deck ? concrete : home ? cream : stone;
    const box = (
      u: number,
      v: number,
      width: number,
      height: number,
      depth: number,
      color: THREE.Color,
      out = depth * 0.4,
    ) => {
      if (this.mesh.count >= capacity) return;
      const m = this.matrix.set(
        dx * width,
        0,
        -dz * depth,
        f.x + dx * u - dz * out,
        0,
        height,
        0,
        f.y + v,
        dz * width,
        0,
        dx * depth,
        f.z + dz * u + dx * out,
        0,
        0,
        0,
        1,
      );
      const i = this.mesh.count++;
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, color);
    };
    const doors: { center: number; half: number }[] = [];
    const centerX = Math.floor((f.x + (dx * w) / 2) / cell),
      centerZ = Math.floor((f.z + (dz * w) / 2) / cell);
    const range = Math.ceil(w / (2 * cell));
    for (let i = centerX - range; i <= centerX + range; i++)
      for (let j = centerZ - range; j <= centerZ + range; j++) {
        const list = this.doors.get(i + "/" + j);
        if (!list) continue;
        for (const door of list) {
          const u = (door.x - f.x) * dx + (door.z - f.z) * dz;
          const offset = (door.z - f.z) * dx - (door.x - f.x) * dz;
          const base = door.y - f.y;
          if (
            Math.abs(offset - 0.035) > 0.015 ||
            u < 0 ||
            u >= w ||
            Math.abs(base) > 3
          )
            continue;
          const half = door.width / 2;
          doors.push({ center: u, half });
          const top = base + door.height;
          for (const side of [-1, 1]) {
            box(
              u + side * half,
              base + door.height / 2,
              0.095,
              door.height,
              0.18,
              steel,
            );
            box(
              u + side * half * 0.45,
              base + door.height * 0.57,
              half * 0.77,
              door.height * 0.65,
              0.04,
              glazing,
              0.08,
            );
          }
          box(u, top, door.width + 0.16, 0.15, 0.21, steel);
          box(u + half * 0.69, base + 1.02, 0.042, 0.44, 0.046, cream, 0.13);
          if (h > top + 0.32) {
            box(u, top + 0.18, door.width + 0.56, 0.12, 0.68, steel);
            box(u, top + 0.24, door.width + 0.59, 0.045, 0.71, zinc);
          }
        }
      }
    const obstructs = (u: number, half: number) =>
      doors.some((d) => Math.abs(u - d.center) < d.half + half + 0.1);
    if (f.flat || deck) {
      box(w / 2, h - 0.09, w, 0.17, home ? 0.32 : 0.24, trim);
      if (!glass && !home && !deck && s !== Style.Utility) {
        box(w / 2, h - 0.27, w, 0.09, 0.12, limestone);
        box(w / 2, h - 0.17, w, 0.045, 0.26, steel);
      }
    }
    if (!floors || s === Style.Utility || s === Style.Metal) return;
    const bay = w / bays,
      step = f.floorHeight;
    if (step > 6) return;
    if (
      deck ||
      glass ||
      panel ||
      s === Style.Munger ||
      s === Style.Collegiate
    ) {
      const stride = deck || glass ? 1 : s === Style.Munger ? 3 : 4;
      for (let i = 0; i <= bays; i += stride) {
        const half = deck ? 0.21 : glass ? 0.032 : panel ? 0.08 : 0.15;
        const u = Math.max(half, Math.min(w - half, i * bay));
        const start = obstructs(u, half) ? step : -0.65;
        if (start >= h) continue;
        box(
          u,
          (h + start) / 2,
          half * 2,
          h - start,
          deck ? 0.28 : glass ? 0.16 : 0.135,
          s === Style.Collegiate ? clay : trim,
        );
      }
    }
    for (let k = 1; k < floors; k++) {
      if (deck) {
        box(w / 2, k * step, w, 0.24, 0.24, concrete);
        box(w / 2, k * step + 0.96, w, 0.045, 0.095, steel);
        box(w / 2, k * step + 0.77, w, 0.025, 0.07, steel);
      } else if (panel || glass || (k === 1 && !home)) {
        box(w / 2, k * step, w, glass ? 0.1 : 0.16, glass ? 0.15 : 0.2, trim);
      }
    }
    if (deck || glass || panel) return;
    for (let b = 0; b < bays; b++) {
      const u = (b + 0.5) * bay;
      if ((f.x + dx * u - eyeX) ** 2 + (f.z + dz * u - eyeZ) ** 2 > 84 ** 2)
        continue;
      for (let k = 0; k < Math.min(12, floors); k++) {
        if (!k && (s === Style.Shop || obstructs(u, bay * 0.4))) continue;
        const wide = s === Style.Apartment || s === Style.Munger;
        const slim = s === Style.Stone || home;
        const sill = (k + (wide ? 0.19 : slim ? 0.245 : 0.22)) * step;
        box(
          u,
          sill - 0.047,
          bay * (wide ? 0.8 : slim ? 0.53 : 0.65),
          0.095,
          0.19,
          trim,
        );
        if (s === Style.Apartment && k && b % 3 === 1 && bay > 2.3) {
          const span = bay * 0.78,
            base = k * step + 0.05;
          box(u, base, span, 0.14, 0.68, concrete);
          for (let n = 0; n <= 7; n++)
            box(
              u + span * (n / 7 - 0.5),
              base + 0.54,
              0.027,
              1.02,
              0.028,
              steel,
              0.57,
            );
          box(u, base + 1.04, span + 0.04, 0.046, 0.06, steel, 0.57);
        }
      }
    }
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

import * as THREE from "three";
import { sample, type Journey } from "@/components/navigation/routes";
import type { Coord, XY } from "./geo";

type Point = [number, number, number];
type ActorKind = "vehicle" | "pedestrian" | "drone";
const bodies: Record<ActorKind, Point> = {
  vehicle: [1.96, 1.58, 4.6],
  pedestrian: [0.64, 1.78, 0.64],
  drone: [0.68, 0.38, 0.68],
};
const tints = {
  vehicle: new THREE.Color("#73e5de"),
  pedestrian: new THREE.Color("#ffbb68"),
  drone: new THREE.Color("#d5f094"),
};
const edgePairs = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

/** Simulation truth, with a two-second constant-heading projection for moving actors. */
export class PerceptionOverlay {
  private readonly positions = new Float32Array(192 * 26 * 3);
  private readonly colors = new Float32Array(this.positions.length);
  private readonly geometry = new THREE.BufferGeometry();
  readonly lines = new THREE.LineSegments(
    this.geometry,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    }),
  );
  private cursor = 0;
  private pathVertices = 0;

  // Reuse the line buffer for the real lane path out to the stopping line.
  // The footprint follows the route in local metres, including curves.
  corridor(route: Journey | undefined, travel: number, reach: number, width: number,
    local: (at: Coord) => XY, ground: (x: number, z: number, yaw: number) => number) {
    this.pathVertices = 0;
    if (!route) return;
    const length = route.offsets.at(-1)!;
    const span = Math.min(length - travel, reach, 100);
    if (span < 0.1) return;
    const count = Math.ceil(span / 2);
    const vertex = (x: number, y: number, z: number) => {
      const i = this.pathVertices;
      this.positions[i] = x;
      this.positions[i + 1] = y;
      this.positions[i + 2] = z;
      this.colors[i] = 0.97;
      this.colors[i + 1] = 0.6;
      this.colors[i + 2] = 0.13;
      this.pathVertices += 3;
    };
    let ax = 0, az = 0, bx = 0, bz = 0, height = 0;
    for (let i = 0; i <= count; i++) {
      const p = sample(route, (travel + span * i / count) / length);
      const [x, z] = local(p.at);
      const yaw = p.bearing * Math.PI / 180;
      const dx = Math.cos(yaw) * width / 2, dz = Math.sin(yaw) * width / 2;
      const y = ground(x, z, yaw) + 0.14;
      if (i) {
        vertex(ax, height, az); vertex(x - dx, y, z - dz);
        vertex(bx, height, bz); vertex(x + dx, y, z + dz);
      }
      ax = x - dx; az = z - dz; bx = x + dx; bz = z + dz; height = y;
    }
    vertex(ax, height, az); vertex(bx, height, bz);
  }
  constructor() {
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.positions, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(this.colors, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.geometry.setDrawRange(0, 0);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.lines.renderOrder = 2;
  }
  begin() {
    this.cursor = this.pathVertices;
  }
  actor = (
    kind: ActorKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    speed: number,
    shape?: readonly number[],
  ) => {
    if (this.cursor + 78 > this.positions.length) return;
    const w = shape?.[1] ?? bodies[kind][0];
    const h = shape?.[2] ?? bodies[kind][1];
    const l = shape?.[0] ?? bodies[kind][2];
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      color = tints[kind];
    const vertex = (right: number, up: number, forward: number) => {
      this.positions[this.cursor] = x + right * c - forward * s;
      this.positions[this.cursor + 1] = y + up;
      this.positions[this.cursor + 2] = z - right * s - forward * c;
      this.colors[this.cursor++] = color.r;
      this.colors[this.cursor++] = color.g;
      this.colors[this.cursor++] = color.b;
    };
    for (const pair of edgePairs) {
      for (const ix of pair) {
        const side = ix % 4;
        vertex(
          (side === 0 || side === 3 ? -1 : 1) * w * 0.5,
          ix >= 4 ? h : 0.1,
          (side < 2 ? -1 : 1) * l * 0.5,
        );
      }
    }
    if (Math.abs(speed) > 0.2) {
      vertex(0, 0.18, l * 0.5);
      vertex(0, 0.18, l * 0.5 + speed * 2);
    }
  };
  end() {
    for (const key of ["position", "color"]) {
      const attribute = this.geometry.getAttribute(
        key,
      ) as THREE.BufferAttribute & {
        clearUpdateRanges(): void;
        addUpdateRange(start: number, count: number): void;
      };
      attribute.clearUpdateRanges();
      if (this.cursor) attribute.addUpdateRange(0, this.cursor);
      attribute.needsUpdate = Boolean(this.cursor);
    }
    this.geometry.setDrawRange(0, this.cursor / 3);
  }
}

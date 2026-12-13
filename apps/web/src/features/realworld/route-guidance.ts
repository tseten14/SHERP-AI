import {
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
} from "three";
import { sample, type Journey } from "@/components/navigation/routes";
import type { Coord, XY } from "./geo";

const spacing = 9;
const maxArrows = 5;
const radians = Math.PI / 180;

/** A short string of pavement cues that follows the live route through turns. */
export class RouteGuidance {
  private readonly geometry = new BufferGeometry().setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        -0.72, 0, 0.53, 0, 0, -0.79, 0, 0, -0.24, -0.72, 0, 0.53, 0, 0, -0.24,
        -0.43, 0, 0.53, 0.72, 0, 0.53, 0, 0, -0.24, 0, 0, -0.79, 0.72, 0, 0.53,
        0.43, 0, 0.53, 0, 0, -0.24,
      ],
      3,
    ),
  );
  private readonly material = new MeshBasicMaterial({
    color: "#9fe8ff",
    side: DoubleSide,
    toneMapped: false,
  });
  private readonly transform = new Object3D();
  readonly mesh = new InstancedMesh(this.geometry, this.material, maxArrows);
  private route?: Journey;
  private local?: (at: Coord) => XY;
  private first = -1;
  private end = Infinity;

  constructor() {
    this.mesh.name = "Simulated route guidance";
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  }

  update(
    route: Journey | undefined,
    distance: number,
    toLocal: (at: Coord) => XY,
    contains: (x: number, z: number) => boolean,
    ground: (x: number, z: number, yaw: number) => number,
    end = Infinity,
  ) {
    if (!route) {
      this.mesh.count = 0;
      this.first = -1;
      return;
    }
    const first = Math.ceil((distance + 7) / spacing);
    if (route === this.route && toLocal === this.local && first === this.first && end === this.end)
      return;
    this.route = route;
    this.local = toLocal;
    this.first = first;
    this.end = end;
    const length = route.offsets.at(-1) ?? 0;
    let count = 0;
    for (let i = 0; i < maxArrows; i++) {
      const at = (first + i) * spacing;
      if (at >= Math.min(length - 1, end)) break;
      const point = sample(route, at / length);
      const [x, z] = toLocal(point.at);
      if (!contains(x, z)) break;
      const yaw = point.bearing * radians;
      this.transform.position.set(x, ground(x, z, yaw) + 0.18, z);
      this.transform.rotation.y = -yaw;
      this.transform.updateMatrix();
      this.mesh.setMatrixAt(count++, this.transform.matrix);
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

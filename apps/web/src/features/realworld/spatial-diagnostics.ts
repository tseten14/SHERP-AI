import * as THREE from "three";
import type { World } from "./world.worker";
import { surfaceAt } from "./terrain";

export const validationLayers = [
  "Off",
  "Building collision outlines",
  "Road centerlines",
  "Surveyed bridge profiles",
  "Terrain grid",
] as const;
export type ValidationLayer = (typeof validationLayers)[number];

export function validationLines(world: World, layer: ValidationLayer) {
  if (layer === "Off") return;
  const vertices: number[] = [];
  const ground = (x: number, z: number) => surfaceAt(world.grid, x, z);
  if (layer === "Building collision outlines") {
    for (const co of world.colliders)
      for (const ring of co.rings)
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            b = ring[(i + 1) % ring.length];
          vertices.push(a[0], co.top + 0.1, a[1], b[0], co.top + 0.1, b[1]);
        }
  } else if (layer === "Terrain grid") {
    const { size, steps } = world.grid,
      step = (2 * size) / steps;
    for (let j = 0; j <= steps; j++)
      for (let i = 0; i <= steps; i++) {
        const x = -size + i * step,
          z = -size + j * step;
        const from = [x, ground(x, z) + 0.18, z];
        if (i < steps)
          vertices.push(...from, x + step, ground(x + step, z) + 0.18, z);
        if (j < steps)
          vertices.push(...from, x, ground(x, z + step) + 0.18, z + step);
      }
  } else {
    for (const road of world.roads) {
      if (
        !road.drive ||
        (layer === "Surveyed bridge profiles" && !road.deckProfile)
      )
        continue;
      for (let i = 1; i < road.points.length; i++) {
        for (const n of [i - 1, i]) {
          const [x, z] = road.points[n];
          vertices.push(
            x,
            ground(x, z) + (road.deckProfile?.[n] ?? 0) + 0.23,
            z,
          );
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  const material = new THREE.LineBasicMaterial({
    color: layer === "Surveyed bridge profiles" ? "#ffb452" : "#73e5e1",
    depthTest: false,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.name = "Spatial validation";
  lines.renderOrder = 100;
  return {
    lines,
    dispose() {
      lines.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

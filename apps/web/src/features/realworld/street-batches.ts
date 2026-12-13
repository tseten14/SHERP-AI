import * as THREE from "three";
import type { RenderMesh } from "./mesh-upload";

// The runtime includes BatchedMesh. The project's older Three declarations
// predate it, so describe only the public methods used here.
interface StreetBatch extends THREE.Mesh {
  boundingSphere: THREE.Sphere | null;
  sortObjects: boolean;
  addGeometry(geometry: THREE.BufferGeometry): number;
  addInstance(geometryId: number): number;
  setVisibleAt(instanceId: number, visible: boolean): void;
  getVisibleAt(instanceId: number): boolean;
  dispose(): void;
}
const { BatchedMesh } = THREE as unknown as {
  BatchedMesh: new (
    count: number,
    vertices: number,
    indices: number,
    material: THREE.Material,
  ) => StreetBatch;
};

type Plan = {
  count: number;
  vertices: number;
  indices: number;
  mesh?: StreetBatch;
};

// Hundreds of street fixtures share a finish but must hide independently
// when their close-up models appear. Keep per-fixture bounds and visibility
// while letting WebGL submit the visible instances together.
export function planStreetBatches(entries: RenderMesh[]) {
  const groups = new Map<string, Plan>();
  const plans = new Map<RenderMesh, Plan>();
  for (const entry of entries) {
    if (
      !entry.detailKey ||
      (entry.kind !== "furniture" && entry.kind !== "transit")
    )
      continue;
    const key = [
      entry.kind,
      !!entry.indices,
      !!entry.uvs.length,
      !!entry.depth.length,
    ].join("/");
    let plan = groups.get(key);
    if (!plan) {
      plan = { count: 0, vertices: 0, indices: 0 };
      groups.set(key, plan);
    }
    plan.count++;
    plan.vertices += entry.positions.length / 3;
    plan.indices += entry.indices?.length ?? 0;
    plans.set(entry, plan);
  }
  return plans;
}

export function addStreetFixture(
  plan: Plan,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
) {
  const batch = (plan.mesh ??= new BatchedMesh(
    plan.count,
    plan.vertices,
    plan.indices,
    material,
  ));
  batch.sortObjects = false;
  const id = batch.addInstance(batch.addGeometry(geometry));
  batch.boundingSphere = null;
  return {
    batch,
    set visible(visible: boolean) {
      batch.setVisibleAt(id, visible);
    },
  };
}

export function isStreetBatch(object: THREE.Object3D): object is StreetBatch {
  return object instanceof BatchedMesh;
}

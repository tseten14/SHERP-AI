import type { InstancedMesh } from "three";

/** Upload the populated prefix of an instanced draw instead of its pool capacity. */
export function uploadInstances(mesh: InstancedMesh) {
  if (!mesh.count) return;
  for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
    if (!attribute) continue;
    const packed = attribute as typeof attribute & {
      clearUpdateRanges(): void;
      addUpdateRange(start: number, count: number): void;
    };
    packed.clearUpdateRanges();
    packed.addUpdateRange(0, packed.itemSize * mesh.count);
    packed.needsUpdate = true;
  }
}

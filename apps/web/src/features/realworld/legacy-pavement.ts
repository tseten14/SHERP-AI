import type { World } from "./world.worker";
import { StreetFootprint } from "./street-footprint";
import { pavedJunctions } from "./street-junctions";
import { prepareRenderMesh, type RenderMesh } from "./mesh-upload";
import { surfaceAt } from "./terrain";
import type { Point3 } from "./ground-mesh";

// Saved detail2 packs contain welded triangles, not the original feature set.
// Only repair raised paving with constant per-face paint. Ground-level concrete
// roads, bridge structures, UVs and the serialized traffic graph stay intact.
export function trimSavedPavement(world: World) {
  if (world.pavementVersion >= 2) return;
  const grade = (x: number, z: number) => surfaceAt(world.grid, x, z);
  const foundations = world.colliders.filter(
    ({ bottom, rings }) => bottom < grade(...rings[0][0]),
  );
  const footprint = new StreetFootprint(
    world.roads,
    pavedJunctions(world.roads),
    foundations,
  );
  const result: RenderMesh[] = [];
  for (const mesh of world.meshes) {
    if (
      !["concrete", "path", "pavers", "brick-paving", "gravel"].includes(
        mesh.kind,
      ) ||
      mesh.depth.length ||
      mesh.uvs.length ||
      mesh.detailKey
    ) {
      result.push(mesh);
      continue;
    }
    const { positions, colors, indices } = mesh;
    const vertex = (i: number) => (indices ? indices[i] : i) * 3;
    const point = (i: number): Point3 => {
      const k = vertex(i);
      return [positions[k], positions[k + 1], positions[k + 2]];
    };
    let changed = false;
    const cement: number[] = [],
      paint: number[] = [];
    const xyz: number[] = [],
      rgb: number[] = [];
    const length = indices?.length ?? positions.length / 3;
    for (let i = 0; i < length; i += 3) {
      const a = point(i),
        b = point(i + 1),
        c = point(i + 2);
      const k = vertex(i);
      const emit = (p: Point3, q: Point3, r: Point3) => {
        xyz.push(...p, ...q, ...r);
        for (let j = 0; j < 3; j++)
          rgb.push(colors[k], colors[k + 1], colors[k + 2]);
        if (p !== a || q !== b || r !== c) changed = true;
      };
      const rise = a[1] - grade(a[0], a[2]);
      if (
        mesh.kind === "concrete" &&
        Math.abs(rise - 0.075) < 0.001 &&
        [b, c].every(([x, y, z]) => Math.abs(y - grade(x, z) - 0.075) < 0.001)
      ) {
        cement.push(...a, ...b, ...c);
        for (let j = 0; j < 3; j++)
          paint.push(colors[k], colors[k + 1], colors[k + 2]);
        changed = true;
        continue;
      }
      if (
        rise < 0.105 ||
        rise > 0.155 ||
        [b, c].some(([x, y, z]) => Math.abs(y - grade(x, z) - rise) > 0.001)
      ) {
        emit(a, b, c);
        continue;
      }
      const size = xyz.length;
      footprint.clip(a, b, c, emit);
      if (xyz.length === size) changed = true;
    }
    if (cement.length)
      result.push(
        prepareRenderMesh({
          kind: "road-concrete",
          positions: Float32Array.from(cement),
          colors: Float32Array.from(paint),
          uvs: new Float32Array(),
          depth: new Float32Array(),
        }),
      );
    if (!changed) result.push(mesh);
    else if (xyz.length)
      result.push(
        prepareRenderMesh({
          kind: mesh.kind,
          positions: Float32Array.from(xyz),
          colors: Float32Array.from(rgb),
          uvs: mesh.uvs,
          depth: mesh.depth,
        }),
      );
  }
  world.meshes = result;
  world.trees = world.trees.filter(([x, z]) => !footprint.occupied(x, z));
  world.counts.trees = world.trees.length;
  world.pavementVersion = 2;
}

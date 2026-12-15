import { test, expect } from "@playwright/test";
import { Matrix4 } from "three";
import {
  buildingStyle,
  stableNumber,
  Style,
  fitFacades,
  facadeInventory,
  type Front,
} from "../../src/features/realworld/facade-layout";
import { FacadeRelief } from "../../src/features/realworld/facade-relief";
import {
  batchStaticMeshes,
  prepareRenderMesh,
} from "../../src/features/realworld/mesh-upload";
import type { SceneObject } from "../../src/features/realworld/scene-object";

const id = "osm/way/97181956";
const feature = {
  id,
  name: "Church St. Structure",
  category: "building",
  attributes: { building: "yes" },
  group: "buildings",
};

test("architectural details use known building IDs, materials and mapped use", () => {
  expect(buildingStyle(feature)).toBe(Style.Deck);
  expect(buildingStyle({ ...feature, id: "osm/way/249659008" })).toBe(
    Style.Curtain,
  );
  expect(buildingStyle({ ...feature, id: "osm/way/154203635" })).toBe(
    Style.Collegiate,
  );
  expect(buildingStyle({ ...feature, id: "osm/way/382245086" })).toBe(
    Style.Munger,
  );
  const home = {
    ...feature,
    id: "example",
    name: "House",
    attributes: { building: "house", "building:material": "wood" },
  };
  expect(buildingStyle(home)).toBe(Style.Siding);
  expect(buildingStyle({ ...home, attributes: { building: "garage" } })).toBe(
    Style.Utility,
  );
  const styles = facadeInventory([feature as SceneObject]);
  for (const shift of [-1, 1])
    expect(styles.get(Math.fround((shift + stableNumber(id)) * 1.6e-6))).toBe(
      Style.Deck,
    );
});

function surface(length: number) {
  const positions = [],
    uvs = [];
  for (let segment = 0; segment < 2; segment++) {
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const x = ((segment + u) * length) / 2;
      positions.push(x, v ? 9.2 : -1, 0);
      uvs.push(x / 3.1, (v ? 9.2 : -1) / 3);
    }
  }
  return prepareRenderMesh({
    kind: "walls",
    positions: Float32Array.from(positions),
    uvs: Float32Array.from(uvs),
    colors: new Float32Array(positions.length),
    depth: new Float32Array(positions.length / 3).fill(
      (1 + stableNumber(id)) * 1.6e-6,
    ),
  });
}

test("whole bays span a subdivided wall, stop at the next corner and leave narrow returns blank", () => {
  const [mesh] = batchStaticMeshes(
    [surface(18), surface(9), surface(0.7)],
    true,
  );
  const positions = mesh.positions.slice(),
    uvs = mesh.uvs.slice();
  const fronts: Front[] = [];
  const values = fitFacades(
    mesh,
    facadeInventory([feature as SceneObject]),
    (f) => fronts.push(f),
  );
  expect(fronts).toHaveLength(2);
  expect(fronts.map((f) => f.width)).toEqual([18, 9]);
  expect(fronts[0].style).toBe(Style.Deck);
  expect(values[4]).toBeCloseTo(fronts[0].bays / 2);
  expect(values[7 * 4]).toEqual(fronts[0].bays);
  expect(values[12 * 4]).toEqual(0);
  expect(values[24 * 4 + 3]).toEqual(0);
  expect(fronts[0].floors).toBe(3);
  expect(mesh.positions).toEqual(positions);
  expect(mesh.uvs).toEqual(uvs);
});

test("a mapped door interrupts the ground sill and the detail pool clears at handoff", () => {
  const relief = new FacadeRelief();
  const quad = [
    2.5, 0, 0.035, 3.5, 0, 0.035, 3.5, 2, 0.035, 2.5, 0, 0.035, 3.5, 2, 0.035,
    2.5, 2, 0.035,
  ];
  const door = prepareRenderMesh({
    kind: "entrance",
    positions: Float32Array.from([...quad, ...quad, ...quad]),
    uvs: new Float32Array(),
    depth: new Float32Array(),
    colors: new Float32Array(54),
  });
  relief.setWorld([door]);
  relief.add({
    x: 0,
    z: 0,
    y: 0,
    width: 6,
    dx: 1,
    dz: 0,
    height: 9,
    style: Style.Brick,
    floors: 3,
    floorHeight: 3,
    flat: true,
    bays: 1,
  });
  relief.update(3, 10);
  const matrix = new Matrix4();
  const sills: number[] = [];
  for (let i = 0; i < relief.mesh.count; i++) {
    relief.mesh.getMatrixAt(i, matrix);
    if (Math.abs(matrix.elements[5] - 0.095) < 0.0001)
      sills.push(matrix.elements[13]);
  }
  expect(sills).toHaveLength(2);
  expect(Math.min(...sills)).toBeGreaterThan(3);
  relief.update(1000, 1000);
  expect(relief.mesh.count).toBe(0);
  relief.update(3, 10);
  expect(relief.mesh.count).toBeGreaterThan(0);
  relief.setWorld([]);
  expect(relief.mesh.count).toBe(0);
  relief.dispose();
});

test("short foundations span the exact DEM diagonal without moving upper floors", async () => {
  const { foundationDrop } =
    await import("../../src/features/realworld/terrain");
  const grid = { size: 10, steps: 1, heights: Float32Array.of(8, 0, 0, 8) };
  for (const direction of [1, -1]) {
    expect(
      foundationDrop(
        grid,
        [-4 * direction, -4 * direction],
        [4 * direction, 4 * direction],
        2,
        2,
      ),
    ).toBeCloseTo(2.08);
  }
  expect(foundationDrop(grid, [0, -2], [1, -2], -1, -1)).toBe(0);
});

test("a foundation crossing the scene edge only samples the finite height grid", async () => {
  const { foundationDrop } =
    await import("../../src/features/realworld/terrain");
  let reads = 0;
  const grid = {
    size: 10,
    steps: 2,
    get heights() {
      reads++;
      return Float32Array.of(3, 3, 3, 0, 3, 3, 3, 3, 3);
    },
  };
  expect(foundationDrop(grid, [-10000, 0], [5, 0], 2, 2)).toBeCloseTo(2.08);
  expect(reads).toBeLessThanOrEqual(8);
});

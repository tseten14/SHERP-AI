import { expect, test } from "@playwright/test";
import { prepareRenderMesh } from "../../src/features/realworld/mesh-upload";
import { settleRoadWear } from "../../src/features/realworld/road-wear";
import { roadLift } from "../../src/features/realworld/ground-mesh";
import type { XY } from "../../src/features/realworld/geo";

const grid = { size: 20, steps: 1, heights: Float32Array.of(0, 4, 0, 4) };

function triangle(points: XY[], lift = roadLift) {
  return prepareRenderMesh({
    kind: "road",
    positions: Float32Array.from(
      points.flatMap(([x, z]) => [x, 2 + x * 0.1 + lift, z]),
    ),
    colors: new Float32Array(9),
    depth: new Float32Array(),
    uvs: Float32Array.of(0, 1, 1, 1, 2, 1),
  });
}

test("overlapping asphalt strips agree at crossings across tile and UV seams", () => {
  const main = triangle([
    [-8, -1],
    [8, -1],
    [0, 1],
  ]);
  const side = triangle([
    [-1, -8],
    [1, -8],
    [0, 8],
  ]);
  side.indices = Uint16Array.of(2, 1, 0);
  const adjacent = triangle([
    [-8, -1],
    [-12, -1],
    [-12, 1],
  ]);
  const positions = main.positions.slice();
  settleRoadWear([main, side, adjacent], grid);
  expect(main.positions).toEqual(positions);
  expect([...main.uvs]).toEqual([0, 0, 1, 0, 2, 0]);
  expect(side.uvs).toEqual(main.uvs);
  expect([...adjacent.uvs]).toEqual([0, 0, 1, 1, 2, 1]);
});

test("shared edges, bridge decks and lower junction infill preserve lane detail", () => {
  const left = triangle([
    [0, 0],
    [8, 0],
    [0, 8],
  ]);
  const right = triangle([
    [8, 8],
    [8, 0],
    [0, 8],
  ]);
  const bridge = triangle(
    [
      [0, 0],
      [8, 0],
      [0, 8],
    ],
    5,
  );
  const fill = triangle(
    [
      [0, 0],
      [8, 0],
      [0, 8],
    ],
    0.056,
  );
  const meshes = [left, right, bridge, fill];
  settleRoadWear(meshes, grid);
  for (const mesh of meshes) expect([...mesh.uvs]).toEqual([0, 1, 1, 1, 2, 1]);
});

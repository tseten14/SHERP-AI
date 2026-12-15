import { expect, test } from "@playwright/test";
import { prepareRenderMesh } from "../../src/features/realworld/mesh-upload";
import { settleRoadWear } from "../../src/features/realworld/road-wear";
import { roadLift } from "../../src/features/realworld/ground-mesh";
import type { XY } from "../../src/features/realworld/geo";
import { geometry, type Road } from "../../src/features/realworld/geometry";
import { campus, frame } from "../../src/features/realworld/geo";
import { pavedJunctions } from "../../src/features/realworld/street-junctions";
import { StreetFootprint } from "../../src/features/realworld/street-footprint";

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

test("a turn keeps the wear coordinate centered between each pair of mitered edges", () => {
  const project = frame(campus);
  const result = geometry(
    campus,
    100,
    [
      {
        type: "Feature",
        properties: {
          class: "ground",
          subclass: "secondary",
          drive: true,
          tags: { lanes: "2", width: "8" },
        },
        geometry: {
          type: "LineString",
          coordinates: [project.toGeo(-36, 0), campus, project.toGeo(0, 30)],
        },
      },
    ],
    () => 0,
  );
  const edges = [];
  for (const { positions: p, uvs } of result.meshes.filter(
    (m) => m.kind === "road",
  ))
    for (let i = 0; i < p.length; i += 3)
      if (p[i] < -10 && uvs[(2 * i) / 3 + 1]) {
        expect(uvs[(2 * i) / 3]).toBeCloseTo(1 - p[i + 2] / 4, 4);
        edges.push(p[i + 2]);
      }
  expect(edges.length).toBeGreaterThan(3);
});

test("curb returns remove only the two inside corners at a connected T", () => {
  const roads: Road[] = [
    {
      drive: true,
      width: 8,
      points: [
        [-20, 0],
        [0, 0],
        [20, 0],
      ],
    },
    {
      drive: true,
      width: 8,
      points: [
        [0, 0],
        [0, 20],
      ],
    },
  ];
  const original = structuredClone(roads);
  const arcs: XY[][] = [];
  const mask = new StreetFootprint(
    roads,
    pavedJunctions(roads, undefined, true, arcs),
    [],
  );
  expect(arcs).toHaveLength(2);
  for (const x of [-1, 1]) {
    expect(mask.occupied(4.2 * x, 4.2)).toBe(true);
    expect(mask.occupied(6 * x, 6)).toBe(false);
    expect(mask.occupied(4.2 * x, -4.2)).toBe(false);
  }
  expect(roads).toEqual(original);
  roads[1].bridge = true;
  expect(pavedJunctions(roads, undefined, true, [])).toHaveLength(0);
});

test("the Main Street divider and both directions use the matched lane split", async () => {
  const { laneGeometry } =
    await import("../../src/features/realworld/ambient-lanes");
  const { mappedSplit } =
    await import("../../src/features/realworld/directional-lanes");
  const id = "osm/way/441448224",
    start: [number, number] = [-83.7486026, 42.2795872],
    end = [-83.7486183, 42.2792752];
  expect(mappedSplit(id, [end, start], 3)).toBeUndefined();
  expect(mappedSplit(id, [start, end], 5)).toBeUndefined();
  const scene = geometry(
    start,
    100,
    [
      {
        type: "Feature",
        properties: {
          id,
          class: "ground",
          subclass: "secondary",
          drive: true,
          tags: { lanes: "3" },
        },
        geometry: { type: "LineString", coordinates: [start, end] },
      },
    ],
    () => 0,
  );
  const road = scene.roads[0];
  expect(road).toMatchObject({ forwardLanes: 1, backwardLanes: 2 });
  const a = laneGeometry(road, false),
    b = laneGeometry(road, true);
  expect(a.outside).toBeCloseTo(road.width! / 3);
  expect(b.outside - b.width).toBeCloseTo(0);
  const paint = scene.meshes.filter((m) => m.kind === "marking");
  expect(
    paint.some((m) => m.colors.some((v, i) => i % 3 === 2 && v < 0.15)),
  ).toBe(true);
});

test("a single live direction count overrides the archived split for both traffic and paint", async () => {
  const { laneGeometry } =
    await import("../../src/features/realworld/ambient-lanes");
  const start: XY = [-83.7486026, 42.2795872];
  const end: XY = [-83.7486183, 42.2792752];
  function scene(tags: Record<string, string>) {
    return geometry(
      start,
      100,
      [
        {
          type: "Feature",
          properties: {
            id: "osm/way/441448224",
            class: "ground",
            subclass: "secondary",
            drive: true,
            tags: { lanes: "3", ...tags },
          },
          geometry: { type: "LineString", coordinates: [start, end] },
        },
      ],
      () => 0,
    );
  }

  const explicit = scene({ "lanes:forward": "2", "lanes:backward": "1" });
  const markings = (world: typeof explicit) =>
    world.meshes.filter((mesh) => mesh.kind === "marking");
  expect(markings(explicit).length).toBeGreaterThan(0);
  for (const partial of [
    scene({ "lanes:forward": "2" }),
    scene({ "lanes:backward": "1" }),
  ]) {
    expect(partial.roads[0]).toMatchObject({
      forwardLanes: 2,
      backwardLanes: 1,
    });
    for (const reverse of [true, false]) {
      expect(laneGeometry(partial.roads[0], reverse)).toEqual(
        laneGeometry(explicit.roads[0], reverse),
      );
    }
    expect(markings(partial)).toEqual(markings(explicit));
  }
  const shared = scene({ "lanes:forward": "1", "lanes:both_ways": "1" });
  expect(laneGeometry(shared.roads[0], true).count).toBe(1);
  expect(scene({ oneway: "yes" }).roads[0].backwardLanes).toBeUndefined();
  const invalid = scene({ "lanes:forward": "2", "lanes:backward": "2" });
  expect(invalid.roads[0].forwardLanes).toBeUndefined();
  expect(invalid.roads[0].backwardLanes).toBeUndefined();
});

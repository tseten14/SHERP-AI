import { expect, test } from "@playwright/test";
import { DataTexture, Matrix4, PerspectiveCamera, Vector3 } from "three";
import {
  frame,
  campus,
  type WorldFeature,
} from "../../src/features/realworld/geo";
import { terrainContextMesh } from "../../src/features/realworld/terrain-context";
import { surfaceAt } from "../../src/features/realworld/terrain";
import { geometry } from "../../src/features/realworld/geometry";
import { TreeLayer } from "../../src/features/realworld/vegetation";
import { foliageSlices } from "../../src/features/realworld/foliage-slices";

test("sliced tree views have bounded UVs and use measured crown dimensions", () => {
  for (const detail of [false, true]) {
    const g = foliageSlices(detail);
    const axes = g.getAttribute("sliceAxis");
    expect(new Set(axes.array)).toEqual(new Set([0, 1, 2]));
    expect(axes.count / 3).toBe(detail ? 40 : 6);
    if (detail) {
      // A single front/side panel touches the ground through the mapped stem.
      const p = g.getAttribute("position");
      for (const axis of [0, 1]) {
        const foot = Array.from({ length: axes.count }, (_, i) => i).filter(
          (i) => axes.getX(i) === axis && p.getY(i) === -0.5,
        );
        expect(foot).toHaveLength(3);
        for (const i of foot)
          expect(axis === 0 ? p.getZ(i) : p.getX(i)).toBeCloseTo(0, 6);
      }
    }
    expect(
      Array.from(g.getAttribute("uv").array).every((x) => x >= 0 && x <= 1),
    ).toBe(true);
    g.dispose();
  }
  const layer = new TreeLayer([[0, -12, 5]], () => 3),
    photo = new DataTexture();
  layer.configure(photo, () => ({ diameter: 8, height: 12 }));
  const cam = new PerspectiveCamera(60, 1, 0.1, 100);
  cam.position.set(0, 6, 0);
  cam.lookAt(0, 5, -12);
  cam.updateProjectionMatrix();
  layer.update(cam, 35, 90, 0);
  expect(layer.nearCanopies.count).toBe(1);
  expect(layer.trunks.count).toBe(0);
  const m = new Matrix4();
  layer.nearCanopies.getMatrixAt(0, m);
  expect(new Vector3().setFromMatrixPosition(m).y).toBeCloseTo(9, 5);
  expect(new Vector3().setFromMatrixScale(m).y).toBeCloseTo(12 / 0.94, 4);
  layer.configure(null);
  layer.update(cam, 35, 90, 100);
  expect(layer.trunks.count).toBe(1);
  layer.dispose();
  photo.dispose();
});

test("house illustration keeps the height envelope and respects explicit flat roofs", () => {
  const project = frame(campus);
  const building: WorldFeature = {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [12, 0],
          [12, 9],
          [0, 9],
          [0, 0],
        ].map(([x, z]) => project.toGeo(x, z)),
      ],
    },
    properties: {
      id: "test-house",
      height_m: 8,
      class: "buildings",
      subclass: "house",
      tags: {},
    },
  };
  function roofHeights() {
    const s = geometry(campus, 100, [building], () => 10);
    expect(s.colliders[0].top).toBe(18);
    expect(s.meshes.some((m) => m.kind === "walls-house")).toBe(true);
    const m = s.meshes.find((m) => m.kind === "roofs")!;
    return new Set(Array.from(m.positions).filter((_, i) => i % 3 === 1));
  }
  expect(roofHeights().size).toBeGreaterThan(1);
  building.properties.tags = { "roof:shape": "flat" };
  expect(roofHeights()).toEqual(new Set([18]));
});

test("mapped pedestrian crossings retain connectivity and only paint supported markings", () => {
  const project = frame(campus);
  const way: WorldFeature = {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [project.toGeo(-7, 0), project.toGeo(7, 0)],
    },
    properties: { class: "ground", subclass: "crossing", tags: {} },
  };
  const first = geometry(campus, 100, [way], () => 10);
  expect(first.roads[0].kind).toBe("crossing");
  expect(first.meshes.some((m) => m.kind === "traffic")).toBe(false);
  way.properties.tags = { "crossing:markings": "zebra" };
  expect(
    geometry(campus, 100, [way], () => 10).meshes.some(
      (m) => m.kind === "traffic",
    ),
  ).toBe(true);
});

test("a mapped brick plaza follows its footprint, courtyard and terrain", () => {
  const local = frame(campus);
  const ring = (points: number[][]) =>
    points.map(([x, z]) => local.toGeo(x, z));
  const plaza: WorldFeature = {
    type: "Feature",
    properties: {
      class: "ground",
      subclass: "pedestrian",
      tags: { surface: "brick" },
    },
    geometry: {
      type: "Polygon",
      coordinates: [
        ring([
          [-20, -12],
          [20, -12],
          [20, 12],
          [-20, 12],
          [-20, -12],
        ]),
        ring([
          [-3, -2],
          [-3, 2],
          [3, 2],
          [3, -2],
          [-3, -2],
        ]),
      ],
    },
  };
  const world = geometry(campus, 100, [plaza], (x, z) => x * 0.05 + z * 0.02);
  let area = 0;
  for (const mesh of world.meshes.filter((m) => m.kind === "brick-paving")) {
    const p = mesh.positions;
    for (let i = 0; i < p.length; i += 9) {
      area +=
        Math.abs(
          (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]) -
            (p[i + 6] - p[i]) * (p[i + 5] - p[i + 2]),
        ) / 2;
      const x = (p[i] + p[i + 3] + p[i + 6]) / 3,
        z = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
      expect(Math.abs(x) < 3 && Math.abs(z) < 2).toBe(false);
      expect(p[i + 1]).toBeCloseTo(0.135 + 0.05 * p[i] + 0.02 * p[i + 2], 4);
    }
  }
  expect(area).toBeCloseTo(40 * 24 - 6 * 4, 2);
  expect(world.roads).toHaveLength(0);
});

test("lane material coordinates stay aligned through terrain clipping and skip unknown lane counts", () => {
  const local = frame(campus);
  const road = (z: number, lanes?: string): WorldFeature => ({
    type: "Feature",
    properties: {
      class: "ground",
      subclass: "residential",
      drive: true,
      tags: lanes ? { lanes, width: "8" } : { width: "8" },
    },
    geometry: {
      type: "LineString",
      coordinates: [local.toGeo(-20, z), local.toGeo(20, z)],
    },
  });
  const world = geometry(campus, 100, [road(-20, "2"), road(20)], () => 0);
  for (const mesh of world.meshes.filter((m) => m.kind === "road")) {
    expect(mesh.uvs.length).toBe((mesh.positions.length / 3) * 2);
    for (let i = 0; i < mesh.uvs.length; i += 2) {
      const z = mesh.positions[(i / 2) * 3 + 2];
      expect(mesh.uvs[i + 1]).toBe(z < 0 ? 1 : 0);
      if (z < 0) expect(mesh.uvs[i]).toBeCloseTo((-16 - z) / 4, 4);
    }
  }
});

test("surrounding terrain meets every active grid edge without drawing underneath it", () => {
  const heights = new Float32Array(25);
  const grid = { size: 100, steps: 4, heights };
  for (let i = 0; i < heights.length; i++)
    heights[i] = (i % 5) * 2 + Math.floor(i / 5) * 3;
  const context = terrainContextMesh(
    campus,
    grid,
    new Int16Array(192 * 192).fill(2500),
  );
  const indices = context.getIndex()!,
    position = context.getAttribute("position");
  const boundary = new Set<string>();
  for (let i = 0; i < indices.count; i += 3) {
    let cx = 0,
      cz = 0;
    for (let j = 0; j < 3; j++) {
      const k = indices.getX(i + j),
        x = position.getX(k),
        z = position.getZ(k);
      cx += x / 3;
      cz += z / 3;
      if (Math.max(Math.abs(x), Math.abs(z)) === 100) {
        expect(position.getY(k)).toBeCloseTo(surfaceAt(grid, x, z), 5);
        boundary.add([x, z].join());
      }
    }
    expect(Math.abs(cx) < 100 && Math.abs(cz) < 100).toBe(false);
  }
  expect(boundary.size).toBe(16);
  context.dispose();
});

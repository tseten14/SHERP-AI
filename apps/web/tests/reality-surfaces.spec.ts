import { expect, test } from "@playwright/test";
import { DataTexture, Matrix4, PerspectiveCamera, Vector3 } from "three";
import {
  frame,
  campus,
  type WorldFeature,
} from "../src/features/realworld/geo";
import { geometry } from "../src/features/realworld/geometry";
import { TreeLayer } from "../src/features/realworld/vegetation";
import { foliageSlices } from "../src/features/realworld/foliage-slices";

test("sliced tree views have bounded UVs and use measured crown dimensions", () => {
  for (const detail of [false, true]) {
    const g = foliageSlices(detail);
    const axes = g.getAttribute("sliceAxis");
    expect(new Set(axes.array)).toEqual(new Set([0, 1, 2]));
    expect(axes.count / 3).toBe(detail ? 36 : 6);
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

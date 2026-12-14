import { TreeLayer } from "../../src/features/realworld/vegetation";
import { Matrix4, PerspectiveCamera, Texture, Vector3 } from "three";
import { elevationPixel } from "../../src/features/realworld/terrain";
import { turnArrows } from "../../src/features/realworld/lane-guidance";
import { expect, test } from "@playwright/test";
import {
  campus,
  frame,
  type Coord,
  type WorldFeature,
} from "../../src/features/realworld/geo";
import { geometry, type Collider } from "../../src/features/realworld/geometry";
import { daylight } from "../../src/features/realworld/environment";
import { beamCount, RangeScanner } from "../../src/features/realworld/range-scan";
import { orthoBounds, orthoWindow } from "../../src/features/realworld/orthophoto";
import { FollowCamera } from "../../src/features/realworld/follow-camera";
import { RouteGuidance } from "../../src/features/realworld/route-guidance";

test("street guidance follows a right turn and updates after a scene rebase", () => {
  const view = frame(campus);
  const points: [number, number][] = [[0, 0], [0, -18], [28, -18]];
  const route = {
    points: points.map(([x, z]) => view.toGeo(x, z)),
    offsets: [0, 18, 46],
    turns: [],
    seconds: 10,
    km: 0.046,
  };
  const cues = new RouteGuidance();
  const contains = () => true;
  const ground = () => 2;
  const matrix = new Matrix4();
  const position = new Vector3();
  try {
    cues.update(route, 0, view.toLocal, contains, ground);
    expect(cues.mesh.count).toBe(4);
    cues.mesh.getMatrixAt(0, matrix);
    position.setFromMatrixPosition(matrix);
    expect(position.z).toBeCloseTo(-9);
    cues.mesh.getMatrixAt(2, matrix);
    position.setFromMatrixPosition(matrix);
    expect(position.x).toBeCloseTo(9);
    expect(position.z).toBeCloseTo(-18);
    expect(new Vector3(0, 0, -1).transformDirection(matrix).x).toBeCloseTo(1);
    const shifted = frame(view.toGeo(8, 0));
    cues.update(route, 0, shifted.toLocal, contains, ground);
    cues.mesh.getMatrixAt(2, matrix);
    expect(position.setFromMatrixPosition(matrix).x).toBeCloseTo(1);
    cues.update(route, 46, shifted.toLocal, contains, ground);
    expect(cues.mesh.count).toBe(0);
  } finally {
    cues.dispose();
  }
});

test("Michigan Theater relief tracks only the mapped Liberty frontage", () => {
  const west: Coord = [-83.741800189, 42.279471907];
  const east: Coord = [-83.741573542, 42.279466946];
  const center: Coord = [-83.7417, 42.27945];
  const building: WorldFeature = {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [[west, east, [east[0], 42.27965], [west[0], 42.27965], west]],
    },
    properties: {
      id: "osm/way/154202627",
      class: "buildings",
      subclass: "retail",
      height_m: 8.5,
    },
  };
  const street: WorldFeature = {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [[-83.74193, 42.279374], [-83.74136, 42.279358]],
    },
    properties: {
      id: "osm/way/936995560",
      class: "ground",
      subclass: "tertiary",
      drive: true,
      tags: { lanes: "2" },
    },
  };
  const world = geometry(center, 100, [building, street], () => 0);
  const detail = world.meshes.filter(
    (mesh) => mesh.kind === "landmark-architecture",
  );
  expect(detail).toHaveLength(1);
  const positions = detail[0].positions;
  expect(positions.length / 9).toBeLessThan(400);
  const normal = frame(center);
  const [wx, wz] = normal.toLocal(west);
  const [ex, ez] = normal.toLocal(east);
  for (let i = 0; i < positions.length; i += 3) {
    expect(
      (ex - wx) * (positions[i + 2] - wz) -
        (ez - wz) * (positions[i] - wx),
    ).toBeGreaterThan(0);
  }
  const plain = geometry(
    center,
    100,
    [
      { ...building, properties: { ...building.properties, id: "osm/way/123" } },
      street,
    ],
    () => 0,
  );
  expect(
    plain.meshes.some((mesh) => mesh.kind === "landmark-architecture"),
  ).toBe(false);
  const pavedVertices = (meshes: typeof world.meshes) =>
    meshes
      .filter((mesh) => mesh.kind === "concrete")
      .reduce((count, mesh) => count + mesh.positions.length / 3, 0);
  expect(pavedVertices(world.meshes)).toBeGreaterThan(pavedVertices(plain.meshes));
  expect(world.colliders[0].rings).toEqual(plain.colliders[0].rings);
});

test("Chase settles consistently across display rates and keeps its framing during acceleration", () => {
  function settled(hz: number, cinematic: boolean) {
    const camera = new FollowCamera();
    const eye = new Vector3(), look = new Vector3();
    camera.target(0, 0, 0, 0, 0, 1 / hz, false, cinematic, eye, look);
    let fov = 46;
    for (let i = 0; i < hz * 2; i++)
      fov = camera.target(0, 0, 0, Math.PI / 2, 24, 1 / hz, true, cinematic, eye, look);
    return { fov, eye, look };
  }
  const baseline = settled(60, false);
  for (const hz of [30, 120]) {
    expect(settled(hz, false).eye.distanceTo(baseline.eye)).toBeLessThan(1e-6);
    expect(settled(hz, false).look.distanceTo(baseline.look)).toBeLessThan(1e-6);
  }
  expect(baseline.fov).toBeLessThanOrEqual(48.5);
  expect(settled(60, true).fov).toBeGreaterThan(baseline.fov);
});

test("Munger's material variant uses the same footprint, height and collision as the mapped building", () => {
  const local = frame(campus);
  const points: [number, number][] = [[0, 0], [24, 0], [24, 12], [0, 12], [0, 0]];
  const feature: WorldFeature = {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [points.map(([x, z]) => local.toGeo(x, z))],
    },
    properties: { id: "osm/way/382245086", class: "buildings", subclass: "residential", height_m: 22.4 },
  };
  const upgraded = geometry(campus, 100, [feature], () => 10);
  const generic = geometry(campus, 100, [{
    ...feature,
    properties: { ...feature.properties, id: "unrelated-building" },
  }], () => 10);
  expect(upgraded.meshes.some((mesh) => mesh.kind === "walls-munger")).toBe(true);
  expect(upgraded.colliders[0].rings).toEqual(generic.colliders[0].rings);
  expect(upgraded.colliders[0].top).toBeCloseTo(generic.colliders[0].top);
});

test("ideal range scan returns nearest mapped wall at sensor height, including courtyards", () => {
  const slab = (a: number, b: number, top = 8): Collider => ({
    rings: [
      [
        [a, -5],
        [b, -5],
        [b, 5],
        [a, 5],
      ],
    ],
    bottom: 0,
    top,
  });
  const map = new RangeScanner([
    slab(10, 20),
    slab(24, 28),
    slab(45, 48),
    slab(-7, -2, 1),
  ]);
  const points = new Float32Array(beamCount * 3);
  const n = map.scan(0, 2, 0, points);
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n * 3; i += 3) {
    expect(points[i]).toBeCloseTo(10, 4);
    expect(points[i + 1]).toBe(2);
    expect(Math.abs(points[i + 2])).toBeLessThanOrEqual(5);
  }
  expect(map.scan(0, 15, 0, points)).toBe(0);
  const block = slab(-6, 6);
  block.rings.push([
    [-2, -2],
    [2, -2],
    [2, 2],
    [-2, 2],
  ]);
  expect(new RangeScanner([block]).scan(0, 2, 0, points)).toBe(beamCount);
  expect(Math.max(...Array.from(points).map(Math.abs))).toBeCloseTo(2);
});

test("road markings respect lane count, one-way flow and unknown bridge clearance", () => {
  const project = frame(campus);
  const road: WorldFeature = {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [-32, -25, -18.5, 9, 32].map((z) => project.toGeo(0, z)),
    },
    properties: {
      class: "ground",
      subclass: "secondary",
      drive: true,
      tags: { oneway: "-1", lanes: "3", width: "9", bridge: "yes", layer: "1" },
    },
  };
  const scene = geometry(campus, 100, [road], () => 8);
  expect(scene.roads[0]).toMatchObject({
    lanes: 3,
    oneway: -1,
    deck: 0,
    bridge: true,
    width: 9,
    layer: 1,
  });
  const paint = scene.meshes.filter((mesh) => mesh.kind === "marking");
  expect(paint.length).toBeGreaterThan(0);
  for (const { positions } of paint)
    for (let i = 0; i < positions.length; i += 3) {
      expect(Math.abs(positions[i])).toBeCloseTo(1.5, 0);
      expect(positions[i + 1]).toBeCloseTo(8.097);
      const phase = ((positions[i + 2] + 32) % 9 + 9) % 9;
      expect(phase <= 3.001 || phase >= 8.999).toBe(true);
    }
  road.properties.tags = {
    ...(road.properties.tags as Record<string, string>),
    lane_markings: "no",
  };
  expect(
    geometry(campus, 100, [road], () => 8).meshes.some(
      (m) => m.kind === "marking",
    ),
  ).toBe(false);
  road.properties.tags = { lanes: "2" };
  const local = geometry(campus, 100, [road], () => 8);
  expect(local.roads[0]).toMatchObject({ lanes: 2, oneway: 0 });
  expect(local.meshes.some((mesh) => mesh.kind === "road")).toBe(true);
  const centerline = local.meshes.filter((mesh) => mesh.kind === "marking");
  expect(centerline.length).toBeGreaterThan(0);
  for (const { positions } of centerline)
    for (let i = 0; i < positions.length; i += 3) {
      expect(Math.abs(positions[i])).toBeLessThan(0.09);
      expect(positions[i + 1]).toBeCloseTo(8.097);
    }
});

test("orthophoto placement stays registered after a geographic origin shift", () => {
  const [w, s, e, n] = orthoBounds;
  for (const center of [campus, frame(campus).toGeo(950, 1200)]) {
    const local = frame(center);
    const window = orthoWindow(center);
    for (const u of [0, 0.25, 0.5, 0.73, 1])
      for (const v of [0, 0.18, 0.5, 0.91, 1]) {
        const [x, z] = local.toLocal([w + (e - w) * u, s + (n - s) * v]);
        const sample = window.uv(x, z);
        expect(sample[0]).toBeCloseTo(u, 3);
        expect(sample[1]).toBeCloseTo(v, 3);
      }
  }
  expect(daylight(12).illumination).toBe(1);
  expect(daylight(0).illumination).toBe(0);
  expect(daylight(8).direction.x).toBeGreaterThan(0);
  expect(daylight(16).direction.x).toBeLessThan(0);
});

test("turn arrows follow the downstream mapped endpoint and railways do not spawn road traffic", () => {
  const line: [number, number][] = [
    [0, 0],
    [0, -40],
  ];
  const forward = turnArrows(line, { "turn:lanes": "left|right" }, 7, 2, 1);
  const reverse = turnArrows(line, { "turn:lanes": "left|right" }, 7, 2, -1);
  expect(forward.length).toBe(6);
  expect(forward.flat().every(([, z]) => z < -28 && z > -36)).toBe(true);
  expect(reverse.flat().every(([, z]) => z < -4 && z > -12)).toBe(true);
  expect(
    turnArrows(line, { "turn:lanes": "left|right" }, 7, 3, 1),
  ).toHaveLength(0);
  expect(
    turnArrows(line, { "turn:lanes": "left|right" }, 7, 2, 0),
  ).toHaveLength(0);
  const local = frame(campus);
  const rail: WorldFeature = {
    type: "Feature",
    properties: {
      class: "ground",
      subclass: "railway",
      tags: { gauge: "1435" },
    },
    geometry: {
      type: "LineString",
      coordinates: line.map(([x, z]) => local.toGeo(x, z)),
    },
  };
  const scene = geometry(campus, 100, [rail], () => 10);
  expect(scene.roads).toHaveLength(0);
  expect(
    scene.meshes.some(
      (mesh) => mesh.kind === "transit" && mesh.positions.length > 0,
    ),
  ).toBe(true);
});

test("DEM samples wrap the antimeridian and stay inside the first and last polar tiles", () => {
  const limit = 85.05112878;
  expect(elevationPixel([180, limit], 15)).toEqual({
    tile: [15, 0, 0],
    index: 0,
  });
  expect(elevationPixel([-180, -limit], 15)).toEqual({
    tile: [15, 0, 32767],
    index: 255 * 256,
  });
});

test("vegetation culls hidden cells and packs differently detailed trees at mapped coordinates", () => {
  const trees = new TreeLayer(
    [
      [0, -15, 8],
      [0, -85, 11],
      [205, -12, 9],
    ],
    () => 2,
  );
  try {
    const camera = new PerspectiveCamera(60, 1, 0.1, 180);
    camera.position.set(0, 3, 0);
    camera.lookAt(0, 3, -1);
    camera.updateProjectionMatrix();
    trees.update(camera, 30, 150, 0);
    expect(trees.nearCanopies.count).toBe(1);
    expect(trees.trunks.count).toBe(1);
    expect(trees.farCanopies.count).toBe(1);
    const matrix = new Matrix4(),
      position = new Vector3();
    trees.farCanopies.getMatrixAt(0, matrix);
    position.setFromMatrixPosition(matrix);
    expect(position.x).toBe(0);
    expect(position.z).toBe(-85);
    expect(trees.farCanopies.geometry.getAttribute("position").count / 3).toBe(
      11,
    );
    expect(trees.nearCanopies.geometry.getAttribute("position").count / 3).toBe(
      60,
    );
    const version = trees.farCanopies.instanceMatrix.version;
    trees.update(camera, 30, 150, 1000);
    expect(trees.farCanopies.instanceMatrix.version).toBe(version);
    trees.update(camera, 0, 150, 1100);
    expect(trees.farCanopies.count).toBe(2);
    expect(trees.trunks.count).toBe(0);
    const upload = trees.farCanopies.instanceMatrix.version;
    camera.fov += 0.5;
    camera.updateProjectionMatrix();
    trees.update(camera, 30, 150, 1120);
    expect(trees.farCanopies.instanceMatrix.version).toBe(upload);
    expect(trees.nearCanopies.count).toBe(0);
    camera.far = 300;
    camera.updateProjectionMatrix();
    camera.lookAt(205, 3, -12);
    trees.update(camera, 30, 300, 1300);
    expect(trees.farCanopies.count).toBe(1);
    trees.farCanopies.getMatrixAt(0, matrix);
    expect(position.setFromMatrixPosition(matrix).x).toBe(205);
  } finally {
    trees.dispose();
  }
});

test("street-level foliage can use textured crowns beside lightweight distant trees", () => {
  const trees = new TreeLayer([[0, -15, 8], [0, -85, 11]], () => 0);
  const atlas = new Texture();
  try {
    const camera = new PerspectiveCamera(60, 1, 0.1, 180);
    camera.position.set(0, 3, 0);
    camera.lookAt(0, 3, -1);
    trees.configure(atlas, undefined, false);
    trees.update(camera, 30, 150, 0);
    expect(trees.nearCanopies.count).toBe(1);
    expect(trees.nearCanopies.geometry.getAttribute("sliceAxis")).toBeDefined();
    expect(trees.farCanopies.count).toBe(1);
    expect(trees.farCanopies.geometry.getAttribute("sliceAxis")).toBeUndefined();
    expect(trees.trunks.count).toBe(0);
  } finally {
    trees.dispose();
    atlas.dispose();
  }
});

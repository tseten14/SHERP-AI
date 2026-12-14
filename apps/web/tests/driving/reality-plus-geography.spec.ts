import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { archiveWorldFeatures } from "../../src/lib/map/archive-world";
import {
  frame,
  type Coord,
  type WorldFeature,
} from "../../src/features/realworld/geo";
import { geometry } from "../../src/features/realworld/geometry";
import { sceneObjects } from "../../src/features/realworld/scene-object";
import { MappedFrontages } from "../../src/features/realworld/mapped-frontages";
import { burtonHeight } from "../../src/features/realworld/campus-landmarks";
import {
  withBuildingEvidence,
  surfaceHeightBasis,
  type EvidenceAtlas,
} from "../../src/features/realworld/building-evidence";

const center: Coord = [-83.7415, 42.2788];
const atlas: EvidenceAtlas = JSON.parse(
  readFileSync(
    resolve("public/realworld/capture/building-evidence.json"),
    "utf8",
  ),
);
const raw = () => {
  const db = new DatabaseSync(resolve("map-data/ann-arbor.mbtiles"), {
    readOnly: true,
  });
  try {
    return archiveWorldFeatures(
      db,
      frame(center).bounds(700),
      22000,
    ).features.filter((f) => f.properties.class === "buildings");
  } finally {
    db.close();
  }
};

test("archive roof samples reach mesh and inspection, preserving explicit heights and rejecting moved footprints", () => {
  const source = raw(),
    features = withBuildingEvidence(source, atlas);
  const painted = features.filter((f) => f.properties.roofSample),
    measured = features.filter(
      (f) => f.properties.height_basis === surfaceHeightBasis,
    );
  expect(painted.length).toBeGreaterThan(150);
  expect(measured.length).toBeGreaterThan(15);
  const heights = new Map(
    source.map((f) => [f.properties.id, f.properties.height_m]),
  );
  for (const f of features.filter(
    (f) => f.properties.height_basis === "OSM height",
  ))
    expect(f.properties.height_m).toBe(heights.get(f.properties.id));
  const b = measured[0],
    p = b.properties;
  const mesh = geometry(center, 1000, [b], () => 0);
  expect(mesh.colliders[0].top).toEqual(p.height_m);
  const inspector = sceneObjects([b], center, 1000, () => 0)[0];
  expect(inspector.attributes["Sampled roof colour"]).toContain(
    p.roofSample!.hex,
  );
  expect(inspector.attributes["Interior LiDAR grid cells"]).toBe(
    String(p.heightSampleCells),
  );
  const original = source.find((f) => f.properties.id === p.id)!;
  const shifted: WorldFeature = {
    ...original,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [10, 10],
          [10.1, 10],
          [10, 10.1],
          [10, 10],
        ],
      ],
    },
  };
  expect(withBuildingEvidence([shifted], atlas)[0]).toBe(shifted);
  const explicit: WorldFeature = {
    ...original,
    properties: {
      ...original.properties,
      tags: { "roof:colour": "#123456" },
      height_m: 42,
      height_basis: "OSM height",
    },
  };
  const keep = withBuildingEvidence([explicit], atlas)[0].properties;
  expect(keep.roofSample).toBeUndefined();
  expect(keep.height_m).toBe(42);
  console.info("Archived 700 m check", {
    buildings: source.length,
    painted: painted.length,
    measured: measured.length,
  });
});

test("registered campus landmarks have their published envelope, open belfry and measured roof surfaces", () => {
  const selected = withBuildingEvidence(raw(), atlas);
  const tower = selected.find(
    (f) => f.properties.landmark === "Burton Memorial Tower",
  )!;
  expect(tower.properties.height_m).toBeCloseTo(58.5216);
  const towerMesh = geometry(center, 1000, [tower], () => 0);
  expect(towerMesh.colliders[0].top).toBe(burtonHeight);
  expect(towerMesh.meshes.some((m) => m.kind.startsWith("walls"))).toBe(false);
  const towerVertices = towerMesh.meshes.filter(
    (m) => m.kind === "landmark-architecture",
  );
  expect(towerVertices.length).toBeGreaterThan(0);
  expect(towerVertices.every((m) => m.positions.every(Number.isFinite))).toBe(
    true,
  );
  const photo = towerMesh.meshes.find((m) => m.kind === "landmark-photo")!;
  expect(photo.uvs.length).toBe((photo.positions.length * 2) / 3);
  expect(photo.uvs.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)).toBe(
    true,
  );
  const angell = selected.find((f) => f.properties.landmark === "Angell Hall")!;
  const hillIds = [
    "osm/way/984790871",
    "osm/way/984790872",
    "osm/way/984790886",
  ];
  const hillParts = selected.filter((f) =>
    hillIds.includes(f.properties.id ?? ""),
  );
  const campus = geometry(center, 1000, [angell, ...hillParts], () => 0);
  const roofs = campus.colliders.map((c) => c.roofField);
  expect(roofs.map((r) => r?.sourceId).sort()).toEqual([
    "osm/way/300676078",
    ...hillIds,
  ]);
  expect(
    campus.meshes.some(
      (m) => m.kind === "landmark-architecture" && m.positions.length > 1000,
    ),
  ).toBe(true);
  expect(roofs[0]?.samples).toBe(1469);
  expect(withBuildingEvidence([tower], undefined)[0].properties.height_m).toBe(
    burtonHeight,
  );
});

test("storefront orientation and street validation exclude rear walls and unrelated roads", () => {
  const road: WorldFeature = {
    type: "Feature",
    properties: { name: "South Main Street", drive: true },
    geometry: {
      type: "LineString",
      coordinates: [
        [-90, 12],
        [90, 12],
      ],
    },
  };
  const facades = new MappedFrontages([road], (c) => c);
  expect(facades.fronts([-6, 0], [6, 0], "South Main Street")).toBe(true);
  expect(facades.fronts([6, 0], [-6, 0], "South Main Street")).toBe(false);
  expect(facades.fronts([-6, 0], [6, 0], "East Liberty Street")).toBe(false);
  expect(facades.fronts([0, -6], [0, 6])).toBe(false);
  expect(facades.fronts([-6, -45], [6, -45])).toBe(false);
});

import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { archiveWorldFeatures } from "../../src/lib/map/archive-world";
import { bridgeReferencePoints } from "../../src/lib/map/bridge-inventory";
import {
  frame,
  campus,
  type WorldFeature,
  type XY,
} from "../../src/features/realworld/geo";
import {
  sceneObjects,
  nearestSceneObject,
} from "../../src/features/realworld/scene-object";
import { sceneTileInventory } from "../../src/features/realworld/sources";
import { normalizeInventory } from "../../src/features/realworld/validate-inventory";

test("released archive yields source geometry, dated objects and a balanced feature budget", () => {
  const db = new DatabaseSync(resolve("map-data/ann-arbor.mbtiles"), {
    readOnly: true,
  });
  try {
    const bounds = frame(campus).bounds(250);
    const result = archiveWorldFeatures(db, bounds, 22000);
    expect(result.truncated).toBe(false);
    expect(result.sourceDates.osm).toMatch(/^\d{4}-\d{2}-\d{2}/);
    const rows = result.features;
    expect(
      rows.some(
        (f) =>
          f.properties.subclass === "entrance" && f.geometry.type === "Point",
      ),
    ).toBe(true);
    expect(
      rows.some(
        (f) =>
          f.properties.subclass === "sidewalk" &&
          f.geometry.type.includes("LineString"),
      ),
    ).toBe(true);
    expect(
      rows.some(
        (f) =>
          f.properties.class === "buildings" &&
          f.geometry.type.includes("Polygon"),
      ),
    ).toBe(true);
    expect(new Set(rows.map((f) => f.properties.id)).size).toBe(rows.length);
    expect(normalizeInventory(rows)).toHaveLength(rows.length);
    const small = archiveWorldFeatures(db, bounds, 650);
    expect(small.truncated).toBe(true);
    expect(small.features).toHaveLength(650);
    expect(small.features.some((f) => f.properties.subclass === "tree")).toBe(
      true,
    );
    expect(
      small.features.filter((f) => f.properties.class === "buildings"),
    ).toHaveLength(
      rows.filter((f) => f.properties.class === "buildings").length,
    );
  } finally {
    db.close();
  }
});

test("inspection respects holes, long lines, mesh kinds and source identities", () => {
  const grid = frame(campus);
  const polygon = (ring: XY[]) => ring.map(([x, z]) => grid.toGeo(x, z));
  const house: WorldFeature = {
    type: "Feature",
    properties: {
      id: "osm/b",
      source: "osm",
      class: "buildings",
      subclass: "house",
    },
    geometry: {
      type: "Polygon",
      coordinates: [
        polygon([
          [-50, -20],
          [50, -20],
          [50, 20],
          [-50, 20],
          [-50, -20],
        ]),
        polygon([
          [-8, -8],
          [-8, 8],
          [8, 8],
          [8, -8],
          [-8, -8],
        ]),
      ],
    },
  };
  const road: WorldFeature = {
    type: "Feature",
    properties: {
      id: "osm/r",
      source: "osm",
      class: "ground",
      subclass: "residential",
      drive: true,
    },
    geometry: {
      type: "LineString",
      coordinates: polygon([
        [-80, 0],
        [80, 0],
      ]),
    },
  };
  const marker: WorldFeature = {
    type: "Feature",
    properties: {
      id: "city/1",
      source: "ann_arbor_parks",
      class: "furniture",
      subclass: "drinking_water",
    },
    geometry: { type: "Point", coordinates: grid.toGeo(0, 0) },
  };
  const invalid = {
    ...marker,
    geometry: { type: "Point", coordinates: [200, 42] },
  } as WorldFeature;
  const rows = normalizeInventory([house, road, marker, marker, invalid]);
  expect(rows).toHaveLength(3);
  const objects = sceneObjects(rows, campus, 100, () => 5, {
    osm: "2026-11-22",
  });
  const point = nearestSceneObject(objects, 0, 0, 2, "furniture");
  expect(point?.id).toBe("city/1");
  expect(point?.sourceDate).toBeNull();
  expect(nearestSceneObject(objects, 0, 0, 1, "walls")).toBeUndefined();
  expect(nearestSceneObject(objects, 43, 15, 1, "roofs")?.sourceDate).toBe(
    "2026-11-22",
  );
  expect(nearestSceneObject(objects, 76, 0, 1, "road")?.id).toBe("osm/r");
});

test("federal bridge locations remain uniquely identified reference points", () => {
  const rows = bridgeReferencePoints([-83.835, 42.205, -83.645, 42.345]);
  expect(rows.length).toBeGreaterThan(80);
  expect(new Set(rows.map((row) => row.properties.id)).size).toBe(rows.length);
  expect(bridgeReferencePoints([0, 0, 1, 1])).toEqual([]);
  const overpass = rows.find(
    (row) => row.properties.id === "fhwa_nbi/26/000000000010832",
  );
  expect(overpass?.geometry).toEqual({
    type: "Point",
    coordinates: [-83.78428056, 42.27262222],
  });
  expect(overpass?.properties.name).toBe("LIBERTY RD");
});

test("a feature spanning the dateline remains inspectable at the correct geographic anchor", () => {
  const center: [number, number] = [179.99999, 0];
  const row: WorldFeature = {
    type: "Feature",
    properties: {
      id: "tile/a",
      source: "openfreemap",
      class: "buildings",
      subclass: "retail",
    },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [179.9997, -0.0002],
          [-179.9997, -0.0002],
          [-179.9997, 0.0002],
          [179.9997, 0.0002],
          [179.9997, -0.0002],
        ],
      ],
    },
  };
  const quality = { rejected: 0, duplicates: 0 };
  const [object] = sceneObjects(
    normalizeInventory([row], quality),
    center,
    100,
    () => 0,
  );
  expect(quality).toEqual({ rejected: 0, duplicates: 0 });
  expect(Math.abs(object.at[0])).toBeCloseTo(180, 4);
  expect(Math.abs(object.x)).toBeLessThan(4);
  expect(nearestSceneObject([object], 0, 0, 1, "roofs")?.id).toBe(
    row.properties.id,
  );
});

test("malformed geometry is rejected, legacy booleans and scalar tags are normalized", () => {
  const feature: WorldFeature = {
    type: "Feature",
    properties: { id: "osm/1", source: "osm", class: "ground" },
    geometry: { type: "Point", coordinates: campus },
  };
  const legacy = {
    ...feature,
    properties: {
      ...feature.properties,
      name: 55,
      drive: "false",
      outline_only: 0,
      tags: '"old text"',
    },
  };
  const malformed = {
    ...feature,
    geometry: { type: "MultiPolygon", coordinates: "invalid" },
  };
  const zeroArea = {
    ...feature,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [1, 1],
          [2, 2],
          [3, 3],
          [1, 1],
        ],
      ],
    },
  };
  const invalidTags = {
    ...feature,
    properties: { ...feature.properties, id: "osm/2", tags: { lanes: 2 } },
  };
  const quality = { rejected: 0, duplicates: 0 };
  const [one, two] = normalizeInventory(
    [legacy, legacy, malformed, zeroArea, invalidTags] as WorldFeature[],
    quality,
  );
  expect(quality).toEqual({ rejected: 2, duplicates: 1 });
  expect(one.properties).toMatchObject({
    name: "",
    drive: false,
    outline_only: false,
    tags: {},
  });
  expect(two.properties.tags).toEqual({ lanes: "2" });
});

test("global tile fragments produce one complete footprint, including across the dateline", () => {
  const polygon = (left: number, right: number): WorldFeature => ({
    type: "Feature",
    properties: {
      id: "building/77",
      source: "openfreemap",
      class: "buildings",
    },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [left, 0.01],
          [right, 0.01],
          [right, 0.03],
          [left, 0.03],
          [left, 0.01],
        ],
      ],
    },
  });
  const marker: WorldFeature = {
    type: "Feature",
    properties: { id: "poi/3", source: "openfreemap", class: "places" },
    geometry: { type: "Point", coordinates: [179.9999, 0.02] },
  };
  const otherMarker = {
    ...marker,
    geometry: { type: "Point" as const, coordinates: [-180.0001, 0.02] },
  };
  const q = { duplicates: 0, rejected: 0 };
  const rows = sceneTileInventory(
    [
      {
        bounds: [179, 0, 180, 1],
        features: [polygon(179.9998, 180.00002), marker],
      },
      {
        bounds: [-180, 0, -179, 1],
        features: [polygon(-180.00002, -179.9998), otherMarker],
      },
    ],
    [179.9997, 0, 180.0003, 0.1],
    q,
  );
  expect(rows).toHaveLength(2);
  expect(q).toEqual({ duplicates: 1, rejected: 0 });
  const [object] = sceneObjects(rows, [180, 0.02], 2000, () => 0);
  expect(object.maxX - object.minX).toBeGreaterThan(44);
  expect(object.maxX - object.minX).toBeLessThan(45);
  expect(nearestSceneObject([object], 18, 0, 0.5, "building")?.id).toBe(
    "building/77",
  );
});

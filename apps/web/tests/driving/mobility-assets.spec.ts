import { expect, test } from "@playwright/test";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { Color, Frustum, InstancedMesh, Matrix4 } from "three";
import { fleet, defaultPopulation } from "../../src/features/realworld/population";
import { AmbientTraffic } from "../../src/features/realworld/ambient-traffic";
import type { World } from "../../src/features/realworld/world.worker";
import catalog from "../../public/realworld/tripo/catalog.json";
import trim from "../../src/features/realworld/sedan-rear-v1.json";
import recipes from "../../public/realworld/tripo/recipes.json";
import { campus, frame, type WorldFeature } from "../../src/features/realworld/geo";
import { geometry } from "../../src/features/realworld/geometry";

test("the detailed sedan's rear trim stays on the exterior across panel seams", () => {
  expect(trim.faces).toHaveLength(120);
  // The rear panel is behind z = -2.30 m in the glTF's local coordinates.
  // Keep neighboring samples on the same surface, even at the bumper bend.
  for (const [a, b, c] of trim.faces) {
    const depths = [a, b, c].map((index) => trim.points[index][2]);
    expect(Math.max(...depths) - Math.min(...depths)).toBeLessThan(0.06);
    expect(Math.max(...depths)).toBeLessThan(-2.3);
  }
});

const base = path.join(__dirname, "../../public/realworld/mobility");
test("every fleet class has a local articulated model and a bounded distance mesh", async () => {
  const sources = JSON.parse(
    await readFile(path.join(base, "sources.json"), "utf8"),
  );
  const far = JSON.parse(
    await readFile(path.join(base, "distance.gltf"), "utf8"),
  );
  expect(far.meshes.map((m: { name: string }) => m.name).sort()).toEqual(
    Object.keys(fleet).sort(),
  );
  for (const m of far.meshes) {
    expect(m.primitives).toHaveLength(1);
    expect(
      far.accessors[m.primitives[0].indices].count / 3,
    ).toBeLessThanOrEqual(640);
  }
  for (const model of [
    ...Object.keys(fleet),
    "sedan-detail",
    "pedestrian",
    "walker",
    "hiker",
  ]) {
    const dir = path.join(base, model),
      g = JSON.parse(await readFile(path.join(dir, "model.gltf"), "utf8"));
    expect(sources[model].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(g.extensionsRequired ?? []).not.toContain("KHR_texture_basisu");
    expect(g.extensionsRequired ?? []).not.toContain("EXT_meshopt_compression");
    for (const resource of [...g.buffers, ...g.images]) {
      expect(resource.uri).toMatch(/^[\w.-]+$/);
      expect((await stat(path.join(dir, resource.uri))).size).toBeGreaterThan(
        0,
      );
    }
    if (sources[model].rigged) {
      expect(g.skins[0].joints.length).toBeGreaterThan(30);
      expect(g.animations.map((a: { name: string }) => a.name)).toEqual(
        expect.arrayContaining(["idle", "walk"]),
      );
    } else {
      const wheels = g.nodes.filter((n: { name: string }) =>
        /^(trailer_)?wheel_/.test(n.name),
      );
      expect(wheels.length).toBeGreaterThanOrEqual(
        model === "motorcycle" ? 2 : 4,
      );
      for (const w of wheels)
        expect(w.translation.every(Number.isFinite)).toBe(true);
    }
  }
});

test("Higgsfield street GLBs keep their byte budget and use mapped terrain contact", async () => {
  const slots = ["fire_hydrant", "street_lamp", "bench", "bus_stop"] as const;
  const local = frame(campus);
  const features = slots.map((slot, index): WorldFeature => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: local.toGeo(index * 12, 8) },
    properties: {
      id: slot,
      class: slot === "bus_stop" ? "transit" : "furniture",
      subclass: slot,
      tags: { direction: "90" },
    },
  }));
  const placed = geometry(campus, 50, features, () => 10);
  for (const [index, slot] of slots.entries()) {
    const asset = catalog.assets[slot];
    const bytes = await readFile(path.join(base, "../tripo", asset.file));
    expect(asset.source_provider).toBe("higgsfield");
    expect(bytes.byteLength).toBe(asset.bytes);
    expect(asset.bytes).toBeLessThanOrEqual(recipes.assets[slot].max_bytes);
    expect(asset.triangles).toBeLessThanOrEqual(recipes.assets[slot].max_triangles);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
    if (process.env.NEXT_PUBLIC_REALWORLD_GENERATED_ASSETS !== "0") {
      const point = Object.values(placed.tripo).flat().find((p) => p.slot === slot);
      expect(point?.x).toBeCloseTo(index * 12);
      expect(point?.z).toBeCloseTo(8);
      expect(point?.y).toBe(10);
      expect(point?.layer).toBe(slot === "bus_stop" ? "transit" : "furniture");
      if (slot === "bench" || slot === "bus_stop")
        expect(point?.yaw).toBeCloseTo(Math.PI / 2);
    }
  }
  expect(placed.streetCounts.furniture).toBe(3);
  expect(placed.streetCounts.transit).toBe(1);
});
test("scenario signal lamps keep their phase when population is disabled, enabled, and streamed", () => {
  const world = {
    roads: [],
    objects: [
      {
        geometryType: "Point",
        category: "traffic signals",
        x: 0,
        z: 0,
        height: 0,
      },
    ],
    parkingAreas: [],
    colliders: [],
    barriers: [],
    center: [-83.74, 42.28],
  } as unknown as World;
  const first = new AmbientTraffic(world);
  function colors(lights: AmbientTraffic) {
    lights.refresh();
    const signal = lights.group.getObjectByName(
      "Scenario signal aspects",
    ) as InstancedMesh;
    const c = new Color();
    return [0, 1].map((i) => {
      signal.getColorAt(i, c);
      return c.getHexString();
    });
  }
  try {
    first.setPopulation({ ...defaultPopulation, enabled: false }, 12);
    const initial = colors(first);
    const lamps = first.group.getObjectByName("Scenario signal aspects") as InstancedMesh;
    const outside = new Frustum().setFromProjectionMatrix(new Matrix4());
    const inside = new Frustum().setFromProjectionMatrix(new Matrix4().makeScale(0.1, 0.1, 0.1));
    const refresh = (frustum: Frustum) => first.refresh(1, 0, 0, 0, false, frustum);
    refresh(outside);
    expect(lamps.count).toBe(0);
    refresh(inside);
    expect(lamps.count).toBe(4);
    const version = lamps.instanceMatrix.version;
    refresh(inside);
    expect(lamps.instanceMatrix.version).toBe(version);
    refresh(outside);
    for (let i = 0; i < 25 * 60; i++) first.step(1 / 60);
    const changed = colors(first);
    expect(changed).toEqual([...initial].reverse());
    const actorModels = first.group.getObjectByName("Authored street actors");
    first.streamWorld({ ...world, center: [-83.73, 42.28] }, defaultPopulation, 12);
    first.step(1 / 60);
    expect(colors(first)).toEqual(changed);
    expect(first.group.getObjectByName("Authored street actors")).toBe(actorModels);
    expect(first.counts).toEqual({
      vehicles: 0,
      parked: 0,
      historical: 0,
      pedestrians: 0,
    });
  } finally {
    first.dispose();
  }
});

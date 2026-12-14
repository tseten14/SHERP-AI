import { expect, test } from "@playwright/test";
import { Vector3 } from "three";
import { streetModel } from "../../src/features/realworld/street-models";
import { MappedLighting } from "../../src/features/realworld/mapped-lighting";
import type { World } from "../../src/features/realworld/world.worker";
import type { PointLight } from "three";

test("fixture triangles face outward and follow their mapped origin", () => {
  const base: [number, number, number] = [35, 7, -18];
  for (const kind of [
    "bench",
    "fire_hydrant",
    "waste_basket",
    "bicycle_parking",
    "outdoor_seating",
    "parking_meter",
    "manhole",
    "flagpole",
  ]) {
    let count = 0;
    const ok = streetModel(kind, base, (a, b, c) => {
      const ab = new Vector3(...b).sub(new Vector3(...a)),
        ac = new Vector3(...c).sub(new Vector3(...a));
      expect(ab.cross(ac).length()).toBeGreaterThan(0);
      for (const [x, y, z] of [a, b, c]) {
        expect(Math.abs(x - base[0])).toBeLessThan(1.1);
        expect(Math.abs(z - base[2])).toBeLessThan(1.1);
        expect(y).toBeGreaterThanOrEqual(base[1]);
      }
      if (kind === "manhole" && a[1] === b[1] && a[1] === c[1])
        expect(ab.y).toBeGreaterThan(0);
      count++;
    });
    expect(ok).toBe(true);
    expect(count).toBeGreaterThan(10);
  }
});

test("night lighting uses only mapped light poles and stays off outside Reality View", () => {
  const lamps = new MappedLighting();
  const world = {
    objects: [
      {
        id: "lamp",
        category: "street lamp",
        geometryType: "Point",
        x: 5,
        z: 7,
      },
      { id: "bench", category: "bench", geometryType: "Point", x: 2, z: 2 },
    ],
    grid: { steps: 1, size: 50, heights: new Float32Array(4) },
  } as unknown as World;
  lamps.setWorld(world);
  const eye = new Vector3(5, 4, 7);
  lamps.update(eye, 14, true);
  expect(lamps.group.visible).toBe(false);
  lamps.update(eye, 23, true);
  expect(lamps.group.visible).toBe(true);
  const lit = lamps.group.children.filter(
    (c) => (c as PointLight).intensity > 0,
  );
  expect(lit).toHaveLength(1);
  expect(lit[0].position.x).toBeCloseTo(5.59);
  lamps.update(eye, 23, false);
  expect(lamps.group.visible).toBe(false);
  lamps.dispose();
});

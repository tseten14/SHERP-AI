import { expect, test } from "@playwright/test";
import {
  campus,
  frame,
  type WorldFeature,
  type XY,
} from "../../src/features/realworld/geo";
import { pavedJunctions } from "../../src/features/realworld/street-junctions";
import { geometry } from "../../src/features/realworld/geometry";
import { SimulationClock } from "../../src/features/realworld/simulation-clock";
import { TrafficNetwork } from "../../src/features/realworld/traffic-network";
import { signalAspect } from "../../src/features/realworld/traffic-signals";
import {
  offsetLine,
  StreetFootprint,
} from "../../src/features/realworld/street-footprint";
import { orthoBounds } from "../../src/features/realworld/orthophoto";
import { captureBounds } from "../../src/features/realworld/capture-coverage";
import { rasterProjection } from "../../src/features/realworld/raster-projection";
import { trimSavedPavement } from "../../src/features/realworld/legacy-pavement";
import { prepareRenderMesh } from "../../src/features/realworld/mesh-upload";
import type { World } from "../../src/features/realworld/world.worker";

test("1×, 2×, 4× and 8× reach identical car, pedestrian and light states at equal simulation time", () => {
  function run(rate: number, hz: number) {
    const clock = new SimulationClock();
    const network = new TrafficNetwork(
      [
        {
          drive: true,
          oneway: 1,
          points: [
            [0, 0],
            [0, -600],
          ],
        },
        {
          drive: false,
          kind: "footway",
          points: [
            [12, 0],
            [12, -600],
          ],
        },
      ],
      [],
    );
    network.setDensity(1);
    expect(network.actors.some((a) => a.kind === "pedestrian")).toBe(true);
    expect(network.actors.some((a) => a.edge.drive)).toBe(true);
    let ticks = 0;
    const phases = new Set<string>();
    for (let frame = 0; frame < (24 * hz) / rate; frame++)
      clock.advance(
        1 / hz,
        (dt) => {
          if (dt !== 1 / 60) throw Error("Changed physics step");
          network.step(dt);
          phases.add(signalAspect(network.seconds, 1, 0));
          ticks++;
        },
        rate,
      );
    expect(ticks).toBe(1440);
    expect([...phases]).toEqual(["green", "amber", "red"]);
    return network.actors.map(({ x, z, speed }) => [x, z, speed]);
  }
  const reference = run(1, 60);
  for (const hz of [5, 30, 144])
    for (const rate of [2, 4, 8]) expect(run(rate, hz)).toEqual(reference);
});

test("changing speed preserves a fractional tick and bounds tab-stall catch-up", () => {
  const clock = new SimulationClock();
  let ticks = 0;
  const tick = () => ticks++;
  expect(clock.advance(1 / 120, tick, 1)).toBeCloseTo(0.5);
  clock.advance(1 / 120, tick, 8);
  clock.advance(1 / 120, tick, 4);
  clock.advance(1 / 120, tick, 1);
  expect(ticks).toBe(7);
  clock.advance(200, tick, 8);
  expect(ticks).toBe(103);
});

test("offsets on an uneven bend preserve perpendicular width on both legs", () => {
  const line: XY[] = [
    [0, 0],
    [40, 0],
    [40, 5],
  ];
  for (const distance of [-3, 3]) {
    const [x, z] = offsetLine(line, distance)[1];
    expect(x).toBeCloseTo(40 - distance, 9);
    expect(z).toBeCloseTo(distance, 9);
  }
});

const local = frame(campus);
function line(points: XY[], drive: boolean): WorldFeature {
  return {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: points.map((p) => local.toGeo(...p)),
    },
    properties: {
      class: "ground",
      subclass: drive ? "residential" : "sidewalk",
      drive,
      tags: drive ? { width: "8", lanes: "2" } : { width: "2" },
    },
  };
}
test("sidewalk triangles and paint leave the intersection clear on sloping terrain in either inventory order", () => {
  const street = line(
    [
      [-32, 0],
      [0, 0],
      [32, 0],
    ],
    true,
  );
  const branch = line(
    [
      [0, 0],
      [0, 32],
    ],
    true,
  );
  const path = line(
    [
      [-15, -12],
      [15, 12],
    ],
    false,
  );
  for (const features of [
    [path, street, branch],
    [street, branch, path],
  ]) {
    const world = geometry(
      campus,
      100,
      features,
      (x, z) => 0.08 * x + 0.04 * z,
    );
    const pavement = world.meshes.filter((m) => m.kind === "concrete");
    expect(pavement.length).toBeGreaterThan(0);
    for (const { positions: p } of pavement)
      for (let i = 0; i < p.length; i += 9) {
        const x = (p[i] + p[i + 3] + p[i + 6]) / 3,
          z = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
        expect(Math.abs(z)).toBeGreaterThanOrEqual(3.999);
        if (z > 0) expect(Math.abs(x)).toBeGreaterThanOrEqual(3.999);
      }
    for (const m of world.meshes.filter((m) => m.kind === "marking"))
      for (let i = 0; i < m.positions.length; i += 3)
        expect(Math.hypot(m.positions[i], m.positions[i + 2])).toBeGreaterThan(
          4,
        );
    expect(world.roads.find((r) => !r.drive)?.points).toHaveLength(2);
  }
});

test("ground footprints preserve courtyards and do not cut paths under a flyover", () => {
  const index = new StreetFootprint(
    [
      {
        drive: true,
        layer: 1,
        bridge: true,
        points: [
          [-20, 0],
          [20, 0],
        ],
      },
    ],
    [],
    [
      {
        bottom: 0,
        top: 12,
        rings: [
          [
            [-9, -9],
            [9, -9],
            [9, 9],
            [-9, 9],
          ],
          [
            [-2, -2],
            [-2, 2],
            [2, 2],
            [2, -2],
          ],
        ],
      },
    ],
  );
  expect(index.occupied(0, 0)).toBe(false);
  expect(index.occupied(5, 0)).toBe(true);
  expect(index.occupied(12, 0)).toBe(false);
});

test("old offline paving is trimmed once without changing the original driving graph", () => {
  const built = geometry(
    campus,
    100,
    [
      line(
        [
          [-20, 0],
          [20, 0],
        ],
        true,
      ),
    ],
    () => 0,
  );
  const path = geometry(
    campus,
    100,
    [
      line(
        [
          [0, -10],
          [0, 10],
        ],
        false,
      ),
    ],
    () => 0,
  );
  const world = {
    ...built,
    pavementVersion: 1,
    meshes: path.meshes.map(prepareRenderMesh),
  } as World;
  trimSavedPavement(world);
  const saved = world.meshes;
  const pavement = saved.filter((m) => m.kind === "concrete");
  expect(pavement.length).toBeGreaterThan(0);
  for (const mesh of pavement)
    for (let i = 2; i < mesh.positions.length; i += 3)
      expect(Math.abs(mesh.positions[i])).toBeGreaterThanOrEqual(3.999);
  trimSavedPavement(world);
  expect(world.meshes).toBe(saved);
  expect(world.roads).toBe(built.roads);
});

test("both aerial grids remain registered to within 1 cm after a 2 km origin change", () => {
  for (const bounds of [orthoBounds, captureBounds])
    for (const center of [campus, local.toGeo(1500, 1300)]) {
      const [w, s, e, n] = bounds;
      const origin = frame(center);
      const projection = rasterProjection(center, bounds);
      for (const u of [0, 0.25, 0.75, 1])
        for (const v of [0, 0.3, 0.9, 1]) {
          const [x, z] = origin.toLocal([w + (e - w) * u, s + (n - s) * v]);
          const [a, b] = projection.uv(x, z);
          expect(Math.hypot((a - u) * 3800, (b - v) * 3800)).toBeLessThan(0.01);
        }
    }
});

test("concrete carriageways retain their width and the far curb of a T junction", () => {
  const main = line(
    [
      [-20, 0],
      [0, 0],
      [20, 0],
    ],
    true,
  );
  main.properties.tags = { surface: "concrete", width: "26 ft", lanes: "2" };
  const world = geometry(
    campus,
    100,
    [
      main,
      line(
        [
          [0, 0],
          [0, 20],
        ],
        true,
      ),
    ],
    () => 0,
  );
  expect(world.roads[0].width).toBeCloseTo(26 * 0.3048);
  expect(world.meshes.some((m) => m.kind === "road-concrete")).toBe(true);
  const curb = world.meshes.filter((m) => m.kind === "concrete");
  let farEdge = false;
  for (const { positions: p } of curb)
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i]) > 3.9) continue;
      expect(p[i + 2]).toBeLessThan(-3.95);
      farEdge = true;
    }
  expect(farEdge).toBe(true);
});

test("fresh Balanced sessions enable aerial imagery and fetch the campus detail once", async ({
  page,
}) => {
  // Preserve Balanced graphics while bounding the software-rendered canvas.
  test.setTimeout(100_000);
  await page.setViewportSize({ width: 920, height: 560 });
  await page.addInitScript(() =>
    localStorage.setItem("sherpai.realworld.graphics", "Balanced"),
  );
  const assets = [
    "/realworld/ann-arbor-naip-2024.webp",
    "/realworld/capture/naip-2024.webp",
    "/realworld/ground-cover-2024.webp",
  ];
  const photos: string[] = [];
  page.on("response", (r) => {
    const path = new URL(r.url()).pathname;
    if (/^\/realworld\/.*(naip|ground-cover).*\.webp$/.test(path))
      photos.push(r.ok() ? path : path + " " + r.status());
  });
  await page.goto("/maps/realworld-simulation");
  await page
    .locator("canvas.rw-world[data-ready=true]")
    .waitFor({ timeout: 30000 });
  await page.getByText("Layers & graphics", { exact: true }).click();
  const toggle = page.getByRole("checkbox", { name: /2024 aerial imagery/ });
  await expect(toggle).toBeChecked();
  await expect.poll(() => photos.slice().sort()).toEqual(assets);
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(toggle).toBeChecked();
  expect(photos.slice().sort()).toEqual(assets);
});

test("a change of lane count tapers within the narrower approach without moving either road", () => {
  const openings = new Map();
  const [ring] = pavedJunctions(
    [
      {
        drive: true,
        width: 12,
        points: [
          [-45, 0],
          [0, 0],
        ],
      },
      {
        drive: true,
        width: 8,
        points: [
          [0, 0],
          [10, 0],
        ],
      },
    ],
    openings,
    true,
  );
  expect(ring).toEqual(
    expect.arrayContaining([
      [0, -6],
      [0, 6],
      [10, 4],
      [10, -4],
    ]),
  );
  expect(openings.size).toBe(0);
});

test("the through road tapers past a ramp fork without widening the slip lane", () => {
  const [ring] = pavedJunctions(
    [
      {
        drive: true,
        kind: "secondary_link",
        width: 4,
        points: [
          [0, 0],
          [10, 40],
        ],
      },
      {
        drive: true,
        kind: "secondary",
        width: 10.55,
        points: [
          [0, 0],
          [0, -30],
        ],
      },
      {
        drive: true,
        kind: "secondary",
        width: 7.3,
        points: [
          [0, 0],
          [0, 30],
        ],
      },
    ],
    new Map(),
    true,
  );
  expect(Math.max(...ring.map((p) => p[1]))).toBeCloseTo(13);
  expect(Math.max(...ring.map((p) => p[0]))).toBeCloseTo(5.275);
});

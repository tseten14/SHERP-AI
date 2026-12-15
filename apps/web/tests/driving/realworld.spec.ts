import { chooseSceneRadius } from "../fixtures/scene-radius";
import { expect, test } from "@playwright/test";
import {
  campus,
  frame,
  tileBounds,
  tilesFor,
  type WorldFeature,
} from "../../src/features/realworld/geo";
import {
  drapeTriangle,
  type Point3,
} from "../../src/features/realworld/ground-mesh";
import { geometry } from "../../src/features/realworld/geometry";
import { batchStaticMeshes, prepareRenderMesh } from "../../src/features/realworld/mesh-upload";
import { Physics, roadSpawn } from "../../src/features/realworld/physics";
import { depotRailServiceWay } from "../../src/features/realworld/street-inventory";
import { roof } from "../../src/features/realworld/roof";
import {
  clipRoute,
  nextWindow,
  uploadRank,
} from "../../src/features/realworld/streaming";
import { leadStopScenario } from "../../src/features/realworld/traffic-scenario";
import { surfaceAt } from "../../src/features/realworld/terrain";
import { distance, type Journey } from "../../src/components/navigation/routes";

test("Depot Street stays driveable beside rendered rail service gravel", () => {
  const center = [-83.7442535, 42.2884283] as const;
  const projection = frame([...center]);
  const road = (id: string, z: number, surface: string, subclass: string): WorldFeature => ({
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [projection.toGeo(-45, z), projection.toGeo(45, z)],
    },
    properties: { id, class: "ground", subclass, drive: true, tags: { surface, lanes: "2" } },
  });
  const scene = geometry([...center], 100, [
    road(depotRailServiceWay, 0, "gravel", "service"),
    road("osm/way/213222778", 30, "asphalt", "secondary"),
  ], () => 0);
  expect(scene.meshes.some((mesh) => mesh.kind === "gravel")).toBe(true);
  expect(scene.meshes.some((mesh) => mesh.kind === "marking")).toBe(true);
  expect(scene.roads.find((entry) => entry.id === depotRailServiceWay)).toMatchObject({
    drive: false,
    ambientClosed: true,
  });
  expect(roadSpawn(scene.roads, [0, 0], true).at[1]).toBeCloseTo(30);
});

test("worker batching preserves surface attributes, local bounds and independently toggled meshes", () => {
  const triangle = (x: number) => prepareRenderMesh({
    kind: "walls",
    positions: Float32Array.of(x, 0, 1, x + 1, 0, 1, x, 2, 1),
    colors: new Float32Array(9).fill(x / 255),
    depth: new Float32Array(3).fill(x * 1e-6),
    uvs: Float32Array.of(0, 0, 1, 0, 0, 1),
  });
  const left = triangle(5);
  const right = { ...triangle(205), indices: Uint32Array.of(2, 0, 1) };
  const separate = [
    { ...left, detailKey: "replacement" },
    { ...left, kind: "walls-civic" as const },
    { ...left, uvs: new Float32Array() },
    triangle(1000),
  ];
  const result = batchStaticMeshes([left, right, ...separate]);
  expect(result).toHaveLength(5);
  for (const mesh of separate) expect(result).toContain(mesh);
  const joined = result.find((mesh) => mesh.indices?.length === 6)!;
  expect(Array.from(joined.indices!)).toEqual([0, 1, 2, 5, 3, 4]);
  for (const key of ["positions", "colors", "normals", "depth", "uvs"] as const)
    expect([...joined[key]]).toEqual([...left[key], ...right[key]]);
  const [x, y, z, radius] = joined.bounds;
  for (let i = 0; i < joined.positions.length; i += 3)
    expect(Math.hypot(x - joined.positions[i], y - joined.positions[i+1], z - joined.positions[i+2])).toBeLessThanOrEqual(radius + 1e-6);

  const large = batchStaticMeshes(Array(601).fill(left))[0];
  expect(batchStaticMeshes([large, right])).toHaveLength(2);
  const saved = batchStaticMeshes([large, right, ...separate], true);
  expect(saved).toHaveLength(5);
  for (const mesh of separate) expect(saved).toContain(mesh);
  const combined = saved.find((mesh) => mesh.indices?.length === 1806)!;
  expect([...combined.indices!.slice(-3)]).toEqual([1805, 1803, 1804]);
  expect([...combined.uvs.slice(-6)]).toEqual([...right.uvs]);
});

test("worker mesh indices preserve triangle order and surface seams", () => {
  // Two sides share an edge, while the third also changes UV and building depth.
  const positions = [
    0, 0, 0, 1, 0, 0, 0, 1, 0,
    0, 0, 0, 0, 1, 0, 0, 0, 1,
    0, 0, 0, 1, 0, 0, 0, 1, 0,
  ];
  const uvs = [0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0.5, 0, 1, 0, 0, 1];
  const depth = [0, 0, 0, 0, 0, 0, 0, 0.25, 0];
  const repeat = (values: number[]) =>
    Float32Array.from(Array.from({ length: 16 }, () => values).flat());
  const mesh = {
    kind: "walls-urban" as const,
    positions: repeat(positions),
    colors: repeat(positions.map(() => 0.5)),
    uvs: repeat(uvs),
    depth: repeat(depth),
  };
  const result = prepareRenderMesh(mesh);
  const indices = Array.from(result.indices ?? []);
  expect(result.positions.length / 3).toBe(8);
  expect(indices).toHaveLength(mesh.positions.length / 3);
  expect(indices.flatMap((i) => Array.from(result.positions.slice(i * 3, i * 3 + 3))))
    .toEqual(Array.from(mesh.positions));
  expect(indices.flatMap((i) => Array.from(result.uvs.slice(i * 2, i * 2 + 2))))
    .toEqual(Array.from(mesh.uvs));
  expect(indices.map((i) => result.depth[i])).toEqual(Array.from(mesh.depth));
  expect(result.normals.slice(0, 3)).toEqual(Float32Array.of(0, 0, 1));
  expect(result.normals.slice(indices[3] * 3, (indices[3] + 1) * 3))
    .toEqual(Float32Array.of(1, 0, 0));
});

test("a scripted lead stop preserves route order and the minimum following separation", () => {
  expect(leadStopScenario(30, 10)).toBeNull();
  const schedule = leadStopScenario(150, 44)!;
  let last = 0,
    stopped = false;
  for (let t = 0; t <= schedule.duration; t += 0.05) {
    const result = schedule.at(t);
    expect(result.progress).toBeGreaterThanOrEqual(last);
    if (result.gap !== null)
      expect(result.gap).toBeGreaterThanOrEqual(9 - 1e-6);
    if (result.leadPhase === "Stopped" && result.speed === 0) {
      expect(result.gap).toBeCloseTo(9);
      stopped = true;
    }
    last = result.progress;
  }
  expect(stopped).toBe(true);
  expect(schedule.at(schedule.duration)).toMatchObject({
    progress: 1,
    leadProgress: null,
  });
});

test("metric coordinates, tile coverage, terrain triangles, pitched roofs and courtyard collision", () => {
  const projection = frame(campus);
  const at = projection.toGeo(105, -230);
  expect(projection.toLocal(at)[0]).toBeCloseTo(105, 5);
  expect(projection.toLocal(at)[1]).toBeCloseTo(-230, 5);
  const tiles = tilesFor(projection.bounds(500), 15);
  expect(
    tiles.some((tile) => {
      const [w, s, e, n] = tileBounds(tile);
      return (
        campus[0] >= w && campus[0] <= e && campus[1] >= s && campus[1] <= n
      );
    }),
  ).toBe(true);
  expect(
    tilesFor([179.99, -0.01, 180.01, 0.01], 14).some((t) => t[1] === 0),
  ).toBe(true);
  const grid = {
    size: 10,
    steps: 1,
    heights: new Float32Array([0, 10, 20, 40]),
  };
  expect(surfaceAt(grid, 0, 0)).toBe(15);
  expect(surfaceAt(grid, 10, 10)).toBe(40);
  const profile = roof(
    [
      [0, 0],
      [20, 0],
      [20, 10],
      [0, 10],
    ],
    "gabled",
    12,
    2,
  );
  expect(profile.faces).toHaveLength(2);
  expect(profile.at([4, 5])).toBeCloseTo(2);
  expect(profile.at([4, 0])).toBeCloseTo(0);
  const physics = new Physics([
    {
      rings: [
        [
          [0, 0],
          [20, 0],
          [20, 20],
          [0, 20],
        ],
        [
          [8, 8],
          [12, 8],
          [12, 12],
          [8, 12],
        ],
      ],
      bottom: 0,
      top: 8,
    },
  ]);
  expect(physics.blocked(4, 4, 0, 1.8, 0.4)).toBe(true);
  expect(physics.blocked(10, 10, 0, 1.8, 0.4)).toBe(false);
  expect(physics.blocked(8.1, 10, 0, 1.8, 0.4)).toBe(true);
  expect(physics.blocked(4, 4, 8.2, 9.5, 0.4)).toBe(false);
});

test("bounded Ann Arbor API serves mapped footprints and roads", async ({
  request,
}) => {
  const base = "/api/realworld/world?center=" + campus.join(",");
  expect((await request.get(base + "&radius=99999")).status()).toBe(400);
  expect(
    (
      await request.get("/api/realworld/world?center=12,14&radius=100")
    ).status(),
  ).toBe(404);
  expect(
    (await request.get("/api/realworld/tiles/dem/15/65536/0")).status(),
  ).toBe(400);
  const response = await request.get(base + "&radius=250");
  expect(response.ok()).toBe(true);
  const data = await response.json();
  expect(
    data.features.some(
      (f: { properties: { class: string }; geometry: { type: string } }) =>
        f.properties.class === "buildings" && /Polygon/.test(f.geometry.type),
    ),
  ).toBe(true);
  expect(
    data.features.some(
      (f: { properties: { drive?: boolean }; geometry: { type: string } }) =>
        f.properties.drive && /LineString/.test(f.geometry.type),
    ),
  ).toBe(true);
});

test("draped pavement follows both faces of a terrain cell without holes", () => {
  const grid = { size: 1, steps: 1, heights: new Float32Array([0, 0, 0, 2]) };
  const tris: Point3[][] = [];
  drapeTriangle(
    grid,
    [-0.8, 0, -0.5],
    [0.7, 0, -0.3],
    [0.3, 0, 0.9],
    0.12,
    (...points) => tris.push(points),
  );
  expect(tris.length).toBeGreaterThan(1);
  let area = 0;
  for (const [a, b, c] of tris) {
    const centroid = a.map((v, index) => (v + b[index] + c[index]) / 3);
    expect(centroid[1]).toBeCloseTo(
      surfaceAt(grid, centroid[0], centroid[2]) + 0.12,
    );
    area +=
      Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) /
      2;
  }
  expect(area).toBeCloseTo(0.94);
});

test("mapped street detail renders in separate layers and deduplicates point objects", () => {
  const local = frame(campus);
  const inside = local.toGeo(12, 15);
  const bench: WorldFeature = {
    type: "Feature",
    geometry: { type: "Point", coordinates: inside },
    properties: { id: "bench", class: "furniture", subclass: "bench" },
  };
  const stop: WorldFeature = {
    ...bench,
    properties: { id: "bus", class: "transit", subclass: "bus_stop" },
  };
  const wall: WorldFeature = {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [local.toGeo(-150, 40), local.toGeo(150, 40)],
    },
    properties: { id: "wall", class: "barriers", subclass: "wall" },
  };
  const { streetCounts, meshes } = geometry(
    campus,
    100,
    [bench, bench, stop, wall],
    () => 0,
  );
  expect(streetCounts).toMatchObject({ furniture: 1, transit: 1, barriers: 1 });
  for (const kind of ["furniture", "transit", "barriers"]) {
    expect(
      meshes.some((mesh) => mesh.kind === kind && mesh.positions.length > 0),
    ).toBe(true);
  }
});

test("driving workspace loads independently and supports route playback", async ({
  page,
}) => {
  // Software WebGL can spend several seconds per interaction across the
  // full trip, camera changes and workspace round trip. Keep per-step limits.
  test.setTimeout(310_000);
  await page.setViewportSize({ width: 980, height: 700 });
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(e.message));
  const pathname = "/maps/realworld-simulation";
  let worldRequests = 0;
  let reconstructionRequests = 0;
  await page.route("**/realworld/da3-pilot/semantic.png", (route) =>
    route.fulfill({ status: 404 }),
  );
  page.on("request", (req) => {
    if (req.url().includes("/api/realworld/world")) worldRequests++;
    if (req.url().includes("/realworld/da3-pilot/semantic.png"))
      reconstructionRequests++;
  });
  await page.goto("/");
  expect(worldRequests).toBe(0);
  await page.goto("/map");
  await expect(page).toHaveURL("/map");
  await page.getByText("Workspaces", { exact: true }).click();
  await page
    .getByRole("navigation", { name: "Project workspace" })
    .getByRole("link", { name: "Driving Simulation" })
    .click();
  await expect(page).toHaveURL(pathname);
  const world = page
    .getByRole("img", { name: "Interactive 3D world" })
    .or(page.locator("canvas.rw-world"));
  await expect(world).toHaveAttribute("data-ready", "true", { timeout: 30000 });
  await expect(world).toHaveAttribute("data-guidance-arrows", "0");
  const profile = page.getByRole("combobox", { name: "Rendering profile" });
  await expect(profile).toHaveValue("Balanced");
  await expect(page.getByLabel("Actor detail")).toHaveValue("adaptive");
  expect(worldRequests).toBeGreaterThan(0);
  expect(reconstructionRequests).toBe(0);
  await expect(world).toHaveAttribute("data-scene-radius", "2000");
  // Use a smaller scene for the routing and navigation checks.
  await profile.selectOption("Low");
  await chooseSceneRadius(page, 250);
  await expect(page.getByRole("combobox", { name: "Reconstruction view" }))
    .toHaveCount(0);
  const settings = page.getByText("Layers & graphics", { exact: true });
  await settings.click();
  await expect(page.getByRole("combobox", { name: "Reconstruction view" }))
    .toHaveValue("semantic");
  await expect.poll(() => reconstructionRequests).toBeGreaterThan(0);
  await expect(page.getByText("This installation has no saved reconstruction preview.")).toBeVisible();
  const depthPilot = page.getByRole("checkbox", {
    name: /Experimental depth reconstruction/,
  });
  await expect(depthPilot).not.toBeChecked();
  const fixtures = page.getByRole("checkbox", { name: "Street furniture" });
  await expect(fixtures).toBeChecked();
  await fixtures.uncheck();
  await expect(fixtures).not.toBeChecked();
  await fixtures.check();
  await settings.click();

  await expect(
    page
      .getByText(/buildings$/, { exact: false })
      .filter({ has: page.locator("strong") })
      .first(),
  ).toBeVisible();

  for (const name of ["Car", "Truck", "Drone", "Overview", "Navigate"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Player vehicle" })).toBeVisible();
  const cameraControl = page.getByTitle("Change camera (C)");
  await expect(cameraControl).toHaveText("Chase");

  // Mapped South State Street centreline alongside Michigan Union.
  const points: Journey["points"] = [
    [-83.7407296, 42.2765008],
    [-83.7406967, 42.2751201],
  ];
  const length = distance(points[0], points[1]);
  const journey: Journey = {
    points,
    offsets: [0, length],
    turns: [
      {
        begin_shape_index: 0,
        instruction: "Head south on South State Street.",
        time: 44,
      },
      {
        begin_shape_index: 1,
        instruction: "Arrive at Michigan Union.",
        time: 0,
      },
    ],
    seconds: 44,
    km: length / 1000,
  };
  await page.route("**/api/map/route?*", (route) =>
    route.fulfill({ json: { routes: [journey] } }),
  );
  await expect(cameraControl).toHaveText("Chase");
  await page.getByLabel("Origin", { exact: true }).fill("Munger");
  await page.getByRole("button", { name: "Search origin" }).click();
  await page
    .getByRole("button", { name: "Munger Graduate Residences", exact: true })
    .click();
  await page.getByLabel("Destination", { exact: true }).fill("Michigan Union");
  await page.getByRole("button", { name: "Search destination" }).click();
  await page
    .getByRole("button", { name: "Michigan Union", exact: true })
    .click();
  const swap = page.getByRole("button", { name: "Swap origin and destination" });
  await swap.click();
  await expect(page.getByLabel("Origin", { exact: true })).toHaveAttribute(
    "placeholder", "Michigan Union",
  );
  await expect(page.getByLabel("Destination", { exact: true })).toHaveAttribute(
    "placeholder", "Munger Graduate Residences",
  );
  await swap.click();
  await page.getByRole("button", { name: "Calculate route" }).click();
  await page.getByRole("button", { name: "Hide panel" }).click();
  await expect(page.getByRole("button", { name: "Start route" })).toBeInViewport();
  await expect(page.getByRole("progressbar", { name: "Distance completed" })).toBeVisible();
  await page.getByRole("button", { name: "Show panel" }).click();
  await page.getByLabel("Playback speed").selectOption("1");
  await page.getByRole("button", { name: "Start route" }).click();
  await expect(world).toHaveAttribute("data-guidance-arrows", /^[1-5]$/);
  await expect
    .poll(() =>
      page
        .getByLabel("Route progress")
        .evaluate((el) => (el as HTMLInputElement).valueAsNumber),
    )
    .toBeGreaterThan(0);
  const timeline = page.getByRole("slider", { name: "Route progress" });
  const beforeLook = Number(await timeline.inputValue());
  const viewport = await world.boundingBox();
  expect(viewport).not.toBeNull();
  const dragX = viewport!.x + viewport!.width * 0.55;
  const dragY = viewport!.y + viewport!.height * 0.45;
  await page.mouse.move(dragX, dragY);
  await page.mouse.down();
  await page.mouse.move(dragX + 120, dragY + 40, { steps: 4 });
  await expect(world).toHaveAttribute("data-dragging", "true");
  await page.mouse.up();
  await expect(world).not.toHaveAttribute("data-dragging", "true");
  await expect(cameraControl).toHaveText("Chase");
  await expect.poll(async () => Number(await timeline.inputValue())).toBeGreaterThan(beforeLook);
  await world.press("r");
  await expect(page.getByRole("button", { name: "Start route" })).toBeVisible();
  await expect(timeline).toHaveValue("0");
  await page.getByRole("button", { name: "Start route" }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await timeline.focus();
  await timeline.press("Home");
  await expect(timeline).toHaveValue("0");
  await timeline.press("ArrowRight");
  await expect(timeline).toHaveValue("0.001");
  // Seek back from a known positive clock, including when the range still
  // shows zero between HUD snapshots. Check the engine via the play button.
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await timeline.press("Home");
  await expect(page.getByRole("button", { name: "Start route" })).toBeVisible();
  await expect(timeline).toHaveValue("0");
  await cameraControl.click();
  await expect(cameraControl).toHaveText("Overhead");
  await cameraControl.click();
  await expect(cameraControl).toHaveText("Driver view");
  await cameraControl.click();
  await expect(cameraControl).toHaveText("Chase");
  await page.getByRole("button", { name: "Switch to heading up" }).click();
  const scenario = page.getByRole("combobox", { name: "Traffic scenario" });
  await scenario.selectOption("lead-stop");
  const traffic = page.getByRole("group", {
    name: "Simulated traffic scenario",
  });
  await expect(traffic).toContainText("30.0 m center-to-center");
  await timeline.focus();
  await timeline.press("Home");
  for (let part = 0; part < 4; part++) await timeline.press("PageUp");
  await expect(traffic).toContainText("9.0 m center-to-center");
  await expect(traffic).toContainText("Stopped");
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Restart", exact: true }).click();
  await expect(traffic).toContainText("30.0 m center-to-center");

  const requestsBeforeSwitching = worldRequests;
  await page.getByRole("link", { name: "Original map" }).click();
  await expect(page).toHaveURL("/map");
  await expect(
    page.getByRole("navigation", { name: "Map modes" }),
  ).toBeVisible();
  await expect(world).toBeHidden();
  const inputAccepted = await page.evaluate(() =>
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyW",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(inputAccepted).toBe(true);
  const modes = page.getByRole("navigation", { name: "Map modes" });
  await expect(
    modes.getByRole("button", { name: "Explore", exact: true }),
  ).toBeVisible();
  await page.getByText("Workspaces", { exact: true }).click();
  const destinations = page.getByRole("navigation", {
    name: "Project workspace",
  });
  const drivingLink = destinations.getByRole("link", {
    name: "Driving Simulation",
    exact: true,
  });
  await expect(drivingLink).toHaveAttribute("href", pathname);
  await expect(drivingLink).not.toHaveAttribute("target", "_blank");
  await drivingLink.click();
  await expect(world).toHaveAttribute("data-ready", "true");
  await expect(world).toHaveAttribute("data-scene-radius", "250");
  await expect(
    page.getByRole("button", { name: "Use Explore location" }),
  ).toBeVisible();
  expect(worldRequests).toBe(requestsBeforeSwitching);
  expect(failures).toEqual([]);
});

test("the route waits behind a stopped bus and resumes when the road clears", async ({ page }) => {
  test.setTimeout(65000);
  const points: Journey["points"] = [
    [-83.7407296, 42.2765008],
    [-83.7406967, 42.2751201],
  ];
  const length = distance(points[0], points[1]);
  await page.route("**/api/realworld/world?*", (request) =>
    request.fulfill({ json: {
      source: "ann-arbor-archive",
      truncated: false,
      features: [{
        type: "Feature",
        properties: {
          id: "fixture-state-street", source: "fixture", class: "ground",
          subclass: "primary", drive: true, tags: { oneway: "yes" },
        },
        geometry: { type: "LineString", coordinates: points },
      }],
    } }),
  );
  await page.route("**/realworld/elevation-v1/**", (request) => request.abort());
  await page.route("**/api/realworld/tiles/dem/**", (request) => request.abort());
  await page.route("**/api/map/route?*", (request) =>
    request.fulfill({ json: { routes: [{
      points, offsets: [0, length], seconds: 22, km: length / 1000,
      turns: [{ begin_shape_index: 0, instruction: "Head south on South State Street.", time: 22 }],
    }] } }),
  );
  await page.route("**/api/realworld/transit", (request) => {
    const now = Date.now();
    return request.fulfill({ json: {
      source: "U-M Magic Bus", status: "available", fetchedAt: now, staleCount: 0,
      vehicles: [{
        id: "stopped-bus", route: "test", position: [-83.740711505, 42.275741415],
        heading: 179, speedMps: 0, observedAt: now,
      }],
    } });
  });

  await page.goto("/maps/realworld-simulation");
  const population = page.getByLabel("Ambient population");
  await expect(population).toHaveAttribute("data-observed", "1", { timeout: 35000 });
  await page.getByRole("button", { name: "Calculate route" }).click();
  await page.getByLabel("Playback speed").selectOption("4");
  await page.getByRole("button", { name: "Start route" }).click();
  await expect(page.getByText("Yielding to traffic.", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Route obstructed/)).toHaveCount(0);
  await page.getByRole("button", { name: "Traffic & Pedestrians", exact: true }).click();
  await expect(page.getByText("Arrived", { exact: true })).toBeVisible({ timeout: 15000 });
});

test("coincident building parts render with consistent outward faces and depth", () => {
  const frameAt = frame(campus);
  const ring = [
    [10, 10],
    [20, 10],
    [20, 20],
    [10, 20],
    [10, 10],
  ].map(([x, z]) => frameAt.toGeo(x, z));
  const outline: WorldFeature = {
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [ring] },
    properties: { id: "shell", class: "buildings", height_m: 10 },
  };
  const part: WorldFeature = {
    ...outline,
    geometry: { type: "Polygon", coordinates: [[...ring].reverse()] },
    properties: {
      id: "part",
      class: "buildings",
      height_m: 10,
      tags: { "building:part": "yes" },
    },
  };
  const { meshes } = geometry(campus, 100, [outline, part], () => 0);
  const walls = meshes.find((mesh) => mesh.kind === "walls")!;
  const roofs = meshes.find((mesh) => mesh.kind === "roofs")!;
  for (const mesh of [walls, roofs]) {
    expect(mesh.depth.length).toBe(mesh.positions.length / 3);
    const midpoint = mesh.depth.length / 2;
    expect(mesh.depth[0]).toBeGreaterThan(0);
    expect(mesh.depth[midpoint]).toBeLessThan(0);
  }
  for (let i = 0; i < walls.positions.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = walls.positions.slice(
      i,
      i + 9,
    );
    const normalX = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const normalZ = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    expect(normalX * (ax - 15) + normalZ * (az - 15)).toBeGreaterThan(0);
  }
});

test("window planning anticipates travel and clips disconnected route sections", () => {
  expect(nextWindow([0, 0], [45, 0], 100)).toBeUndefined();
  expect(nextWindow([62, 0], [40, 0], 100)).toBeUndefined();
  expect(nextWindow([-103, 0], [220, 0], 250)).toBeUndefined();
  expect(nextWindow([-56, 0], [220, 0], 250)).toBeUndefined();
  expect(nextWindow([-53, 0], [220, 0], 250)).toEqual([52, 0]);
  expect(nextWindow([48, 0], [75, 0], 100)).toEqual([90, 0]);
  expect(nextWindow([41, 0], [50, 0], 100)).toEqual([83, 0]);
  expect(uploadRank("walls", 270, 0, 190)).toBeLessThan(150);
  expect(uploadRank("terrain", 30, 0)).toBeLessThan(uploadRank("road", 30, 0));
  expect(uploadRank("road", 30, 0)).toBeLessThan(uploadRank("walls", 30, 0));
  expect(
    clipRoute(
      [
        [-150, 0],
        [150, 0],
        [150, 50],
        [-150, 50],
      ],
      100,
    ),
  ).toEqual([
    [
      [-100, 0],
      [100, 0],
    ],
    [
      [100, 50],
      [-100, 50],
    ],
  ]);
});

for (const scenario of ["solo", "lead-stop"] as const)
  test(
    scenario +
      " playback loads an off-scene origin and crosses scene windows without resetting",
    async ({ page }) => {
      test.setTimeout(310_000);
      await page.setViewportSize({ width: 1000, height: 660 });
      await page.addInitScript(() => {
        localStorage.setItem("sherpai.realworld.graphics", "Low");
      });
      // East Liberty Street from South Main to South State. A straight line
      // across these blocks would run through storefronts and should stop.
      const points: Journey["points"] = [
        [-83.7486026, 42.2795872],
        [-83.7473533, 42.2795404],
        [-83.745146, 42.2794791],
        [-83.7440528, 42.279437],
        [-83.740814, 42.2793445],
      ];
      const offsets = [0];
      for (let i = 1; i < points.length; i++)
        offsets.push(offsets[i - 1] + distance(points[i - 1], points[i]));
      const path: Journey = {
        points,
        offsets,
        seconds: 38,
        km: offsets[offsets.length - 1] / 1000,
        turns: [
          {
            begin_shape_index: 0,
            instruction: "Head east on East Liberty Street.",
            time: 38,
          },
        ],
      };
      await page.route("**/api/map/route?*", (route) =>
        route.fulfill({ json: { routes: [path] } }),
      );
      await page.goto("/maps/realworld-simulation");
      const canvas = page.locator(".rw-world");
      await chooseSceneRadius(page, 250);
      await expect(
        page.getByText("Loading geographic layers…", { exact: true }),
      ).toBeHidden();
      for (const [label, point] of [
        ["Origin", points[0]],
        ["Destination", points[points.length - 1]],
      ] as const) {
        const at = point.join(",");
        const input = page.getByLabel(label, { exact: true });
        await input.fill(at);
        await input.press("Enter");
        await page.getByRole("button", { name: at, exact: true }).click();
      }
      await page.getByRole("button", { name: "Calculate route" }).click();
      await expect(canvas).toHaveAttribute(
        "data-scene-center",
        points[0].join(","),
      );
      if (scenario === "lead-stop")
        await page.getByLabel("Traffic scenario").selectOption(scenario);
      await page.getByLabel("Playback speed").selectOption("8");
      await page.getByRole("button", { name: "Start route" }).click();
      const center = new Set<string>();
      let previous = 0;
      let previousSeconds = 0;
      let lastAdvance: { simulated: number; wall: number } | undefined;
      const progress = page.getByLabel("Route progress");
      await expect
        .poll(
          async () => {
            const sample = await progress.evaluate((el: HTMLInputElement) => {
              const data = document.querySelector<HTMLCanvasElement>("canvas.rw-world")?.dataset;
              return {
                value: el.valueAsNumber,
                center: data?.sceneCenter,
                at: data?.coordinates,
                simulated: Number(data?.simulationSeconds),
              };
            });
            if (sample.center) center.add(sample.center);
            const { value, simulated } = sample;
            expect(value).toBeGreaterThanOrEqual(previous);
            expect(
              simulated,
              "The simulation clock advances across streamed scenes",
            ).toBeGreaterThanOrEqual(previousSeconds);
            const wall = performance.now();
            if (!lastAdvance || value > previous) lastAdvance = { simulated, wall };
            expect(
              simulated - lastAdvance.simulated,
              `Route remained at ${value} through two simulated signal cycles at ${sample.at} ` +
                `(${Math.round((wall - lastAdvance.wall) / 1000)} wall seconds, scene ${sample.center}).`,
            ).toBeLessThan(105);
            previous = value;
            previousSeconds = simulated;
            return { arrived: value === 1, streamed: center.size >= 2 };
          },
          // Count signal cycles in physics time. The whole trip has a
          // separate wall-clock budget to catch a stopped renderer.
          { timeout: 260_000, intervals: [250] },
        )
        .toEqual({ arrived: true, streamed: true });
      await expect(page.getByText("Arrived", { exact: true })).toBeVisible();
      if (scenario === "lead-stop")
        await expect(page.locator(".rw-following")).toContainText("Left route");
    },
  );

test("a mapped wall stops route time at 8× without being labelled traffic", async ({
  page,
}) => {
  test.setTimeout(60000);
  const local = frame([-83.743153, 42.27467]);
  const points = [local.toGeo(0, 0), local.toGeo(0, -150)];
  await page.route("**/api/realworld/world?*", (request) =>
    request.fulfill({
      json: {
        source: "ann-arbor-archive",
        truncated: false,
        features: [
          {
            type: "Feature",
            properties: {
              id: "fixture-road",
              source: "fixture",
              class: "ground",
              subclass: "secondary",
              drive: true,
            },
            geometry: { type: "LineString", coordinates: points },
          },
          {
            type: "Feature",
            properties: {
              id: "fixture-wall",
              source: "fixture",
              class: "barriers",
              subclass: "wall",
            },
            geometry: {
              type: "LineString",
              coordinates: [local.toGeo(-6, -55), local.toGeo(6, -55)],
            },
          },
        ],
      },
    }),
  );
  await page.route("**/api/map/route?*", (request) =>
    request.fulfill({
      json: {
        routes: [
          { points, offsets: [0, 150], km: 0.15, seconds: 12, turns: [] },
        ],
      },
    }),
  );
  await page.goto("/maps/realworld-simulation");
  await page.getByRole("button", { name: "Traffic & Pedestrians" }).click();
  await page
    .getByRole("button", { name: "Calculate route" })
    .click({ timeout: 30000 });
  await page.getByLabel("Playback speed").selectOption("8");
  await page.getByRole("button", { name: "Start route" }).click();
  await expect(page.locator(".rw-next")).toContainText("Blocked", {
    timeout: 15000,
  });
  await expect(page.locator(".rw-meters strong").first()).toHaveText("0");
  const progress = page.getByLabel("Route progress");
  const stopped = await progress.inputValue();
  expect(Number(stopped)).toBeGreaterThan(0);
  expect(Number(stopped)).toBeLessThan(0.5);
  await page.waitForTimeout(700);
  expect(await progress.inputValue()).toBe(stopped);
  await expect(
    page.getByText("Yielding to traffic.", { exact: true }),
  ).toHaveCount(0);
});

test("a simulated pedestrian crosses the reserved route and the car resumes at 8×", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 920, height: 560 });
  const local = frame([-83.743153, 42.27467]);
  const points = [local.toGeo(0, 0), local.toGeo(0, -120)];
  // One 34 m walking link. The deterministic population seed starts a
  // pedestrian 11.93 m along it. Allow several metres of approach so the
  // walker is still crossing when the accelerating vehicle reaches it.
  // Both now advance eight simulated seconds per wall second.
  await page.route("**/api/realworld/world?*", (request) =>
    request.fulfill({
      json: {
        source: "ann-arbor-archive",
        truncated: false,
        features: [
          {
            type: "Feature",
            properties: {
              id: "walk87",
              source: "fixture",
              class: "ground",
              subclass: "crossing",
              tags: { "crossing:markings": "zebra" },
            },
            geometry: {
              type: "LineString",
              coordinates: [local.toGeo(-15.5, -10), local.toGeo(18.5, -10)],
            },
          },
        ],
      },
    }),
  );
  await page.route("**/api/realworld/transit", (request) => request.abort());
  await page.route("**/api/realworld/tiles/dem/**", (request) =>
    request.abort(),
  );
  await page.route("**/api/map/route?*", (request) =>
    request.fulfill({
      json: {
        routes: [
          { points, offsets: [0, 120], km: 0.12, seconds: 12, turns: [] },
        ],
      },
    }),
  );
  await page.goto("/maps/realworld-simulation");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Pause simulation").click();
  // Traffic moves while the page loads. Reset the walker while paused so
  // slow renderers start the same crossing as fast ones.
  const population = button("Traffic & Pedestrians");
  const counts = page.getByLabel("Ambient population");
  await population.click();
  await expect(counts).toHaveAttribute("data-pedestrians", "0");
  await population.click();
  await expect(counts).toHaveAttribute("data-pedestrians", "1");
  await button("Calculate route").click({ timeout: 30000 });
  await page.getByLabel("Playback speed").selectOption("8");
  await button("Start route").click();
  // At 8× the entire yield can occur before Playwright returns from click().
  // Start polling before resuming so even a single guidance frame counts.
  await Promise.all([
    page.waitForFunction(
      () => document.querySelector(".rw-next")?.textContent?.includes("Yielding"),
      undefined,
      { polling: "raf", timeout: 20_000 },
    ),
    button("Resume simulation").click(),
  ]);
  await expect(page.locator(".rw-next")).toContainText("Destination reached", {
    timeout: 18000,
  });
  await expect(page.getByLabel("Route progress")).toHaveValue("1");
  await expect(button("Start route")).toBeVisible();
});

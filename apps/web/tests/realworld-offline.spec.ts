import { test, expect } from "@playwright/test";
import {
  decodeDetail,
  detailCenter,
  detailRadius,
  encodeDetail,
} from "../src/features/realworld/detail-scene";
import { OfflineNetwork } from "../src/features/realworld/offline-network";
import type { Coord } from "../src/features/realworld/geo";
import { geometry } from "../src/features/realworld/geometry";
import { prepareRenderMesh } from "../src/features/realworld/mesh-upload";
import { TrafficNetwork } from "../src/features/realworld/traffic-network";
import type { World } from "../src/features/realworld/world.worker";

test("downloaded scene retains GPU buffers and the traffic graph", async () => {
  const world = {
    center: detailCenter,
    radius: detailRadius,
    originElevation: 260,
    grid: {
      size: detailRadius,
      steps: 1,
      heights: Float32Array.of(0, 1.5, 1, 2),
    },
    meshes: [
      {
        positions: Float32Array.of(0, 1.5, 2, 1, 2, 2, 2, 1.5, 2),
        indices: Uint16Array.of(0, 1, 2),
        normals: new Float32Array(9),
        colors: new Float32Array(9),
        depth: new Float32Array(0),
        uvs: new Float32Array(0),
        bounds: [1, 1.5, 2, 2],
      },
    ],
    trafficLayout: {
      outgoing: new Map([["junction", [{ to: "next" }]]]),
      goals: new Map([["next", "shop"]]),
      junctions: new Set(["junction"]),
    },
  } as unknown as World;
  const decoded = await decodeDetail(await encodeDetail(world));
  expect(decoded.grid.heights).toEqual(world.grid.heights);
  expect(decoded.meshes[0].positions).toEqual(world.meshes[0].positions);
  expect(decoded.meshes[0].indices).toEqual(world.meshes[0].indices);
  expect(decoded.trafficLayout.outgoing).toEqual(world.trafficLayout.outgoing);
  expect(decoded.trafficLayout.goals).toEqual(world.trafficLayout.goals);
  expect(decoded.trafficLayout.junctions).toEqual(
    world.trafficLayout.junctions,
  );
});

test("local routing respects direction and rejects out-of-pack and disconnected endpoints", () => {
  const a: Coord = [-83.747, 42.279],
    b: Coord = [-83.741, 42.279],
    c: Coord = [-83.741, 42.275];
  const network = new OfflineNetwork([
    ["Liberty", 1, [a, b]],
    ["State", 0, [b, c]],
    [
      "Other",
      0,
      [
        [-83.76, 42.26],
        [-83.76, 42.27],
      ],
    ],
  ]);
  expect(network.route(a, c).turns[0].instruction).toBe(
    "Turn right onto State",
  );
  expect(() => network.route(c, a)).toThrow("No connected");
  expect(() => network.route(a, [-83.76, 42.26])).toThrow("No connected");
  expect(() => network.route(a, [-83.64, 42.26])).toThrow("Outside");
});

test("Ann Arbor Offline uses a saved scene and repairs damaged street data", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 960, height: 600 });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  // A small, valid pack keeps this independent of laptop-specific files.
  const built = geometry(detailCenter, detailRadius, [], () => 0);
  const file = await encodeDetail({
    ...built,
    meshes: built.meshes.map(prepareRenderMesh),
    trafficLayout: new TrafficNetwork([], []).layout(),
    objects: [],
    center: detailCenter,
    radius: detailRadius,
    source: "ann-arbor-archive",
    originElevation: 250,
    quality: { rejected: 0, duplicates: 0 },
    truncated: false,
    missing: 0,
    acquireMs: 0,
    meshMs: 0,
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/maps/realworld-simulation");
  const modes = page.getByRole("region", { name: "Driving map source" });
  await expect(modes.getByRole("button")).toHaveCount(2);
  const blocked: string[] = [];
  await page.route("**/*", (request) => {
    const url = new URL(request.request().url());
    if (
      url.origin !== new URL(baseURL!).origin ||
      /api\/(map\/route|realworld\/(transit|tiles|world))/.test(url.pathname)
    ) {
      blocked.push(url.pathname);
      return request.abort();
    }
    return request.continue();
  });
  await page.route("**/api/realworld/offline?detail", async (route) =>
    route.fulfill({
      body: Buffer.from(await file.arrayBuffer()),
      contentType: "application/gzip",
    }),
  );
  await button("Ann Arbor Offline").click();
  await expect(page).toHaveURL(/driving=offline/);
  await expect(button("Ann Arbor Offline")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("[data-prepared-ready]")).toHaveAttribute(
    "data-prepared-ready",
    "true",
    { timeout: 45000 },
  );
  await expect(button("Calculate route")).toBeEnabled({ timeout: 35000 });
  for (const [name, coord] of [
    ["Origin", "-83.7486026,42.2795872"],
    ["Destination", "-83.7406986,42.2751609"],
  ]) {
    const field = page.getByLabel(name, { exact: true });
    await field.fill(coord);
    await field.press("Enter");
    await button(coord).click();
  }
  await button("Calculate route").click();
  await expect(page.locator(".rw-next")).toContainText("South State Street", {
    timeout: 15000,
  });
  await page.getByLabel("Playback speed").selectOption("8");
  await button("Start route").click();
  await expect(page.locator(".rw-next")).toContainText("Destination reached", {
    timeout: 150_000,
  });
  expect(blocked).toEqual([]);
  await page.evaluate(async () => {
    const cache = await caches.open("sherpai-driving-streets-v1");
    const [key] = await cache.keys();
    await cache.put(key, new Response("bad"));
  });
  await page.reload();
  await expect(button("Calculate route")).toBeEnabled({ timeout: 45000 });
  expect(blocked).toEqual([]);
  await button("Online").click();
  await expect(button("Online")).toHaveAttribute("aria-pressed", "true");
});

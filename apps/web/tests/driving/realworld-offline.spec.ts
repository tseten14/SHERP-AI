import { test, expect } from "@playwright/test";
import {
  decodeDetail,
  detailCacheName,
  detailCenter,
  detailEndpoint,
  detailFile,
  detailRadius,
  detailRevision,
  detailUrl,
  encodeDetail,
  insideDetail,
  type DetailRadius,
} from "../../src/features/realworld/detail-scene";
import { restoreCrossingControls } from "../../src/features/realworld/legacy-crossings";
import {
  OfflineNetwork,
  type Street,
} from "../../src/features/realworld/offline-network";
import restrictions from "../../src/features/realworld/turn-rules.json";
import type { Coord } from "../../src/features/realworld/geo";
import { geometry } from "../../src/features/realworld/geometry";
import { prepareRenderMesh } from "../../src/features/realworld/mesh-upload";
import { TrafficNetwork } from "../../src/features/realworld/traffic-network";
import type { World } from "../../src/features/realworld/world.worker";

function detailFixture(radius: DetailRadius = detailRadius) {
  return {
    center: detailCenter,
    radius,
    originElevation: 260,
    grid: {
      size: radius,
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
}

test("downloaded scene retains GPU buffers and the traffic graph", async () => {
  const world = detailFixture();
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

test("saved geometry must match the active street archive", async () => {
  const world = detailFixture();
  const legacy = await encodeDetail(world);
  const archive = "a".repeat(64);
  await expect(decodeDetail(legacy, undefined, 2000, archive)).rejects.toThrow("release");
  world.offlineArchiveSha256 = archive;
  const updated = await encodeDetail(world);
  const restored = await decodeDetail(updated, undefined, 2000, archive);
  expect(restored.offlineArchiveSha256).toBe(archive);
  await expect(decodeDetail(updated, undefined, 2000, "b".repeat(64))).rejects.toThrow("release");
});

test("2 km and 5 km saves have separate files, caches and route boundaries", async () => {
  expect(detailUrl(2000)).toBe("/api/realworld/offline?detail");
  expect(detailUrl(5000)).toBe("/api/realworld/offline?detail&radius=5000");
  expect(detailFile(2000)).toBe("ann-arbor-reality-plus-2km.scene.gz");
  expect(detailFile(5000)).toBe("ann-arbor-reality-plus-5km.scene.gz");
  const eisenhower: Coord = [-83.7405708, 42.2448655];
  expect(insideDetail(eisenhower, 2000)).toBe(false);
  expect(insideDetail(eisenhower, 5000)).toBe(true);
  expect(insideDetail([-83.74, 42.22], 5000)).toBe(false);

  const world = detailFixture(5000);
  const file = await encodeDetail(world);
  expect((await decodeDetail(file, undefined, 5000)).grid.size).toBe(5000);
  await expect(decodeDetail(file)).rejects.toThrow("2 km");
  world.grid.size = 2000;
  await expect(decodeDetail(await encodeDetail(world), undefined, 5000))
    .rejects.toThrow("5 km");
});

test("the 5 km download accepts only the saved Ann Arbor origin and supported radii", async ({
  request,
}) => {
  const invalid = await request.head(detailEndpoint + "&radius=3500");
  expect(invalid.status()).toBe(400);
  const world = "/api/realworld/world?radius=5000&center=";
  expect((await request.get(world + "-83.74,42.28&detail=1")).status()).toBe(400);
  expect((await request.get(world + "12,14")).status()).toBe(404);
});

test("legacy Reality+ restores explicit controls in both copies of walking edges", async () => {
  const world = detailFixture();
  world.source = "local-postgis";
  const signal = "osm/way/1067986450";
  const uncontrolled = "osm/way/1411195604";
  world.roads = [signal, uncontrolled, "unknown"].map((id, index) => ({
    id,
    drive: false,
    kind: "crossing",
    points: [
      [index * 15, 0],
      [index * 15, 9],
    ],
  }));
  const lights = [{ category: "traffic_signals", x: 15, z: 0 }];
  world.trafficLayout = new TrafficNetwork(world.roads, lights).layout();
  delete world.trafficLayout.crossingSignalsBound;
  const decoded = await decodeDetail(await encodeDetail(world));
  const layout = decoded.trafficLayout;
  const states = (edges: typeof layout.edges) =>
    [signal, uncontrolled].map((id) =>
      edges.filter((edge) => edge.source === id).map((edge) => edge.signal),
    );
  expect(states(layout.edges)).toEqual([
    [false, false],
    [true, true],
  ]);
  restoreCrossingControls(decoded, "other-revision");
  expect(decoded.roads[0].crossingSignal).toBeUndefined();
  restoreCrossingControls(decoded, detailRevision);
  expect(decoded.roads.map((road) => road.crossingSignal)).toEqual([
    true,
    false,
    undefined,
  ]);
  const network = new TrafficNetwork(
    decoded.roads,
    lights,
    [],
    [],
    undefined,
    layout,
  );
  const expected = [
    [true, true],
    [false, false],
  ];
  expect(states(network.edges)).toEqual(expected);
  expect(states([...network.layout().outgoing.values()].flat())).toEqual(
    expected,
  );
  decoded.roads[0].crossingSignal = false;
  restoreCrossingControls(decoded, detailRevision);
  expect(decoded.roads[0].crossingSignal).toBe(false);
  decoded.trafficLayout = network.layout();
  delete decoded.roads[0].crossingSignal;
  restoreCrossingControls(decoded, detailRevision);
  expect(decoded.roads[0].crossingSignal).toBeUndefined();
});

test("offline compression preserves sliced arrays across chunks and cancels obsolete bakes", async () => {
  const world = detailFixture();
  const heights = new Float32Array(301 ** 2 + 2);
  heights[0] = -42;
  heights[heights.length - 2] = 128.75;
  world.grid.steps = 300;
  world.grid.heights = heights.subarray(1, -1);
  const saved = await decodeDetail(await encodeDetail(world));
  expect(saved.grid.heights.length).toBe(301 ** 2);
  expect(saved.grid.heights[0]).toBe(0);
  expect(saved.grid.heights.at(-1)).toBe(128.75);
  expect(saved.meshes[0].positions).toEqual(world.meshes[0].positions);
  const controller = new AbortController();
  const pending = encodeDetail(world, controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow();
});

test("downloaded scene rejects damaged buffers and supports cancellation", async () => {
  const file = await encodeDetail(detailFixture());
  const bytes = new Uint8Array(
    await new Response(
      file.stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
  const gzip = (archive: Blob) =>
    new Response(
      archive.stream().pipeThrough(new CompressionStream("gzip")),
    ).blob();

  const short = await gzip(new Blob([bytes.subarray(0, -1)]));
  await expect(decodeDetail(short)).rejects.toThrow(
    "Incomplete scene geometry",
  );

  const extra = await gzip(new Blob([bytes, Uint8Array.of(1)]));
  await expect(decodeDetail(extra)).rejects.toThrow("Unexpected data");

  await expect(decodeDetail(file.slice(0, -4))).rejects.toThrow();

  const controller = new AbortController();
  const pending = decodeDetail(file, controller.signal);
  controller.abort();
  await expect(pending).rejects.toHaveProperty("name", "AbortError");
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

test("the saved street file respects the Washtenaw to Geddes no-left turn", async ({
  request,
}) => {
  const response = await request.get("/api/realworld/offline?streets");
  expect(response.ok()).toBe(true);
  const streets: Street[] = await response.json();
  const network = new OfflineNetwork(streets, restrictions.ways);
  const from: Coord = [-83.733479, 42.2775262];
  const via: Coord = [-83.7334774, 42.2774252];
  const to: Coord = [-83.7333008, 42.2774283];
  const route = network.route(from, to);
  expect(route.points[0]).toEqual(from);
  expect(route.points.at(-1)).toEqual(to);
  expect(route.points.slice(0, 3)).not.toEqual([from, via, to]);
  expect(route.km).toBeGreaterThan(0.1);
  expect(route.km).toBeLessThan(0.4);
  expect(network.route(from, via).points).toEqual([from, via]);
  expect(network.route(via, to).points).toEqual([via, to]);
});

test("a longer legal approach remains searchable and cannot reverse around a turn ban", () => {
  const start: Coord = [-83.743, 42.28];
  const via: Coord = [-83.742, 42.28];
  const end: Coord = [-83.742, 42.281];
  const detour: Coord = [-83.743, 42.279];
  const deadEnd: Coord = [-83.74199, 42.28];
  const streets: Street[] = [
    ["Direct", 1, [start, via], "direct"],
    ["Exit", 1, [via, end], "exit"],
    ["Dead end", 0, [via, deadEnd], "stub"],
    ["Alternate", 1, [start, detour, via], "alternate"],
  ];
  for (const [target, kind] of [
    ["exit", "no_left_turn"],
    ["stub", "only_straight_on"],
  ]) {
    const network = new OfflineNetwork(streets, {
      direct: [[...via, target, kind, "bus"]],
    });
    expect(network.route(start, end).points).toEqual([start, detour, via, end]);
  }
  const exempt = new OfflineNetwork(streets, {
    direct: [[...via, "exit", "no_left_turn", "motorcar"]],
  });
  expect(exempt.route(start, end).points).toEqual([start, via, end]);
});

test("same-way U-turn rules permit continuing and apply only at their own junction", () => {
  const a: Coord = [-83.743, 42.28],
    b: Coord = [-83.742, 42.28],
    c: Coord = [-83.741, 42.28];
  const network = new OfflineNetwork([["Main", 0, [a, b, c], "main"]], {
    main: [[...b, "main", "no_u_turn", ""]],
  });
  expect(network.route(a, c).points).toEqual([a, b, c]);
  expect(network.route(c, a).points).toEqual([c, b, a]);
});

test("offline snapping searches across grid boundaries and preserves equal-distance ties", () => {
  const from: Coord = [-83.75501, 42.28099];
  const nearest: Coord = [-83.75499, 42.28101];
  const sameCell: Coord = [-83.7553, 42.2807];
  const destination: Coord = [-83.75, 42.283];
  const acrossBoundary = new OfflineNetwork([
    ["Local", 0, [sameCell, destination]],
    ["Next cell", 0, [nearest, destination]],
  ]);
  expect(acrossBoundary.route(from, destination).points).toEqual([
    nearest,
    destination,
  ]);
  expect(() => acrossBoundary.route([-83.745, 42.283], destination)).toThrow(
    "within 125 m",
  );

  const center: Coord = [-83.751, 42.28];
  const east: Coord = [-83.7505, 42.28];
  const west: Coord = [-83.7515, 42.28];
  const tied = new OfflineNetwork([
    ["First", 0, [east, destination]],
    ["Second", 0, [west, destination]],
  ]);
  expect(tied.route(center, destination).points[0]).toEqual(east);
});

test("offline A* updates queued candidates and keeps the original equal-cost route", () => {
  const origin: Coord = [-83.75, 42.28];
  const destination: Coord = [-83.74, 42.28];
  const detour: Coord = [-83.743, 42.28];
  const better: Coord = [-83.747, 42.2801];
  const junction: Coord = [-83.744, 42.28];
  const alternative: Coord = [-83.745, 42.281];
  const network = new OfflineNetwork([
    ["Detour", 1, [origin, detour, junction, destination]],
    ["Shorter", 1, [origin, better, junction]],
    ["Alternative", 1, [origin, alternative, destination]],
  ]);
  expect(network.route(origin, destination).points).toEqual([
    origin,
    better,
    junction,
    destination,
  ]);

  const north: Coord = [-83.75, 42.29];
  const east: Coord = [-83.749, 42.285];
  const west: Coord = [-83.751, 42.285];
  const tied = new OfflineNetwork([
    ["East", 1, [origin, east, north]],
    ["West", 1, [origin, west, north]],
  ]);
  expect(tied.route(origin, north).points).toEqual([origin, east, north]);
});

// Small valid packs keep browser checks independent of laptop-specific files.
async function sampleScene(radius: DetailRadius) {
  const built = geometry(detailCenter, radius, [], () => 0);
  return encodeDetail({
    ...built,
    meshes: built.meshes.map(prepareRenderMesh),
    trafficLayout: new TrafficNetwork([], []).layout(),
    objects: [],
    center: detailCenter,
    radius,
    source: "ann-arbor-archive",
    originElevation: 250,
    quality: { rejected: 0, duplicates: 0 },
    truncated: false,
    missing: 0,
    acquireMs: 0,
    meshMs: 0,
  });
}

test("Ann Arbor Offline drives from saved data and repairs damaged caches", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 960, height: 600 });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  const file = await sampleScene(2000);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const blocked: string[] = [];
  let verifyNetwork = true;
  await page.route("**/*", (request) => {
    const url = new URL(request.request().url());
    if (
      verifyNetwork &&
      (url.origin !== new URL(baseURL!).origin ||
        /api\/(map\/route|realworld\/(transit|tiles|world))/.test(url.pathname))
    ) {
      blocked.push(url.pathname);
      return request.abort();
    }
    return request.continue();
  });
  let detailRequests = 0;
  await page.route("**/api/realworld/offline?detail", async (route) => {
    detailRequests++;
    await route.fulfill({
      body: Buffer.from(await file.arrayBuffer()),
      contentType: "application/gzip",
    });
  });
  // Start on the offline URL with blocking already active so the network
  // assertion covers the whole offline session, including initial boot.
  await page.goto("/maps/realworld-simulation?driving=offline");
  const modes = page.getByRole("region", { name: "Driving map source" });
  await expect(modes.getByRole("button")).toHaveCount(2);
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
  await expect(page.getByLabel("Actor detail")).toHaveValue("full");
  await expect(page.getByLabel("Rendering profile")).toHaveValue("Reality+");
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
  expect(detailRequests).toBe(1);
  await page.evaluate(
    async ({ detailCacheName, detailEndpoint }) => {
      const streets = await caches.open("sherpai-driving-streets-v1");
      const [key] = await streets.keys();
      await streets.put(key, new Response("bad"));
      const scene = await caches.open(detailCacheName);
      await scene.put(detailEndpoint, new Response("bad"));
    },
    { detailCacheName, detailEndpoint },
  );
  await page.reload();
  await expect(page.locator("[data-prepared-ready]")).toHaveAttribute(
    "data-prepared-ready",
    "true",
    { timeout: 45000 },
  );
  await expect(button("Calculate route")).toBeEnabled({ timeout: 45000 });
  expect(detailRequests).toBe(2);
  expect(blocked).toEqual([]);

  const large = await sampleScene(5000);
  await page.route("**" + detailUrl(5000), async (route) => {
    await route.fulfill({
      body: Buffer.from(await large.arrayBuffer()),
      contentType: "application/gzip",
    });
  });
  const radius = page.getByLabel("Scene radius");
  await expect(radius).toHaveValue("2000");
  await radius.selectOption("5000");
  await expect(page).toHaveURL(/radius=5000/);
  await expect(page.locator(".rw-world")).toHaveAttribute(
    "data-scene-radius", "5000", { timeout: 45000 },
  );
  await expect(button("Calculate route")).toBeEnabled({ timeout: 45000 });
  await radius.selectOption("2000");
  await expect(page).not.toHaveURL(/radius=5000/);
  await expect(page.locator(".rw-world")).toHaveAttribute(
    "data-scene-radius", "2000", { timeout: 45000 },
  );
  expect(detailRequests).toBe(3);
  expect(blocked).toEqual([]);

  verifyNetwork = false;
  await button("Online").click();
  await expect(button("Online")).toHaveAttribute("aria-pressed", "true");
  // A browser can reject access synchronously even on a secure origin.
  await page.evaluate(() => {
    Object.defineProperty(window, "caches", {
      get() {
        throw new DOMException("Storage unavailable", "SecurityError");
      },
    });
  });
  await button("Ann Arbor Offline").click();
  await expect(page).toHaveURL(/driving=offline/);
  verifyNetwork = true;
  await expect(button("Ann Arbor Offline")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("[data-prepared-ready]")).toHaveAttribute(
    "data-prepared-ready",
    "true",
    { timeout: 45000 },
  );
  await expect(button("Calculate route")).toBeEnabled({ timeout: 45000 });
  await expect(modes.getByRole("status")).toHaveCount(0);
  expect(blocked).toEqual([]);
});

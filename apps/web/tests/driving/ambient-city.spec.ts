import { queryObjects } from "node:v8";
import { chooseSceneRadius } from "../fixtures/scene-radius";
import { expect, test } from "@playwright/test";
import { defaultPopulation, fleet } from "../../src/features/realworld/population";
import { TrafficNetwork } from "../../src/features/realworld/traffic-network";
import { allowedTurn, positionInLane } from "../../src/features/realworld/ambient-lanes";
import {
  crossesClosure,
  localAdvisories,
} from "../../src/features/realworld/traffic-advisories";
import { frame, type Coord, type WorldFeature, type XY } from "../../src/features/realworld/geo";
import { geometry } from "../../src/features/realworld/geometry";
import { ObservedTraffic } from "../../src/features/realworld/observed-traffic";
import { loadedSemitrailer, sedan } from "../../src/features/realworld/player-vehicle";
import { RouteJunctionQueue, routeJunctions } from "../../src/features/realworld/route-junctions";
import { routeTrafficBlocker } from "../../src/features/realworld/route-traffic";
import {
  intersectsTraffic,
  bodyDistanceSq,
  bodySeparation,
  playbackCorridor,
} from "../../src/features/realworld/mobility-contact";

test("worker-prepared traffic keeps graph references and the seeded simulation", () => {
  const roads = [
    {
      id: "main",
      drive: true,
      width: 8,
      points: [[-200, 0], [0, 0], [200, 0]],
    },
    {
      id: "cross",
      drive: true,
      width: 8,
      points: [[0, -200], [0, 0], [0, 200]],
    },
  ] satisfies ConstructorParameters<typeof TrafficNetwork>[0];
  const local = new TrafficNetwork(roads, []);
  const layout = structuredClone(local.layout());
  const streamed = new TrafficNetwork(roads, [], [], [], undefined, layout);
  for (const edge of streamed.edges)
    expect(layout.outgoing.get(edge.from)?.includes(edge)).toBe(true);
  for (const traffic of [local, streamed]) {
    traffic.setPopulation(defaultPopulation, 14);
    for (let i = 0; i < 120; i++) traffic.step(1 / 60);
  }
  expect(streamed.actors).toEqual(local.actors);
});

test("a lane change requires rear clearance and traverses the adjacent lane progressively", () => {
  const n = new TrafficNetwork(
    [
      {
        id: "test",
        drive: true,
        lanes: 2,
        oneway: 1,
        width: 6.4,
        points: [
          [-300, 0],
          [300, 0],
        ],
      },
    ],
    [],
  );
  n.setPopulation({ ...defaultPopulation, parking: 0 }, 14);
  const [car, leader, blocker] = n.actors;
  const arrange = (
    actor: typeof car,
    x: number,
    lane: number,
    speed: number,
  ) => {
    Object.assign(actor, {
      model: "sedan",
      along: x + 300,
      x,
      z: 1.6 - lane * 3.2,
      laneOffset: 1.6 - lane * 3.2,
      laneIndex: lane,
      laneGoal: lane,
      speed,
      parked: false,
    });
  };
  n.actors.splice(3);
  arrange(car, -90, 0, 7);
  arrange(leader, -72, 0, 0);
  arrange(blocker, -96, 1, 9);
  n.step(1 / 60);
  expect(car.laneGoal).toBe(0);
  n.actors.pop();
  car.nextLaneCheck = 0;
  n.step(1 / 60);
  expect(car.laneGoal).toBe(1);
  expect(car.indicator).toBe(-1);
  let previous = car.z;
  for (let i = 0; i < 200; i++) {
    n.step(1 / 60);
    expect(Math.abs(car.z - previous)).toBeLessThan(0.045);
    previous = car.z;
  }
  expect(car.z).toBeCloseTo(-1.6, 1);
});

test("a signed restriction only applies at the surveyed node and to the relevant class", () => {
  const n = new TrafficNetwork(
    [
      {
        drive: true,
        oneway: 1,
        id: "approach",
        points: [
          [0, 0],
          [50, 0],
        ],
        rules: [
          {
            at: [50, 0],
            to: "left",
            restriction: "no_left_turn",
            except: "psv",
          },
        ],
      },
      {
        drive: true,
        oneway: 1,
        id: "left",
        points: [
          [50, 0],
          [50, -60],
        ],
      },
      {
        drive: true,
        oneway: 1,
        id: "through",
        points: [
          [50, 0],
          [95, 0],
        ],
      },
    ],
    [],
  );
  const [e, l, f] = n.edges;
  expect(allowedTurn(e, l, "sedan")).toBe(false);
  expect(allowedTurn(e, l, "bus")).toBe(true);
  expect(allowedTurn(e, f, "sedan")).toBe(true);
});

test("the dated Willard through closure preserves the west leg of the same mapped way", () => {
  const center: Coord = [-83.7345686, 42.2737671],
    local = frame(center),
    e = local.toLocal([-83.7331148, 42.273783]),
    w = local.toLocal([-83.73576, 42.273757]);
  const active = localAdvisories(
    center,
    Date.parse("2026-11-29T12:00:00Z"),
  ).get("Willard Street");
  expect(crossesClosure([0, 0], e, active)).toBe(true);
  expect(crossesClosure(w, [0, 0], active)).toBe(false);
  expect(
    localAdvisories(center, Date.parse("2027-06-15T11:00:00Z")).has(
      "Willard Street",
    ),
  ).toBe(false);
});

test("stale bus observations release the full bus collision body", () => {
  const track = new ObservedTraffic(),
    origin: Coord = [-83.74, 42.28],
    now = Date.UTC(2026, 10, 29, 18);
  track.setWindow(origin, 500);
  track.receive({
    source: "U-M Magic Bus",
    status: "available",
    staleCount: 0,
    fetchedAt: now,
    vehicles: [
      {
        id: "test-fleet",
        route: "fixture",
        position: origin,
        heading: 0,
        observedAt: now,
        speedMps: null,
      },
    ],
  });
  expect(
    intersectsTraffic(
      track.sample(now, [0, 0], 300, 1),
      0,
      -4.7,
      0,
      2,
      0.3,
      () => 0,
    ),
  ).toBe(true);
  expect(track.sample(now + 91000, [0, 0], 300, 1)).toHaveLength(0);
});

test("a fresh scene populates, survives camera and toggle cycles, and falls back when transit is unavailable", async ({
  page,
}) => {
  // Keep the inspector beside the scene to limit software rendering work
  // across all five disable/enable cycles.
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 920, height: 560 });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.route("**/api/realworld/transit", (route) =>
    route.fulfill({ status: 503, body: "unavailable" }),
  );
  await page.goto("/maps/realworld-simulation");
  await chooseSceneRadius(page, 250);
  const toggle = page.getByRole("button", {
      name: "Traffic & Pedestrians",
      exact: true,
    }),
    status = page.getByLabel("Ambient population");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const count = (name: string) =>
    status.getAttribute("data-" + name).then(Number);
  const population = () =>
    status.evaluate((element: HTMLElement) => ({
      vehicles: Number(element.dataset.vehicles),
      pedestrians: Number(element.dataset.pedestrians),
      parked: Number(element.dataset.parked),
    }));
  await expect
    .poll(() => count("vehicles"), { timeout: 35000 })
    .toBeGreaterThan(0);
  await expect.poll(() => count("pedestrians")).toBeGreaterThan(0);
  await expect.poll(() => count("parked")).toBeGreaterThan(0);
  await expect.poll(() => count("observed")).toBe(0);
  await page
    .getByRole("button", { name: "Pause simulation", exact: true })
    .click();
  const { vehicles, pedestrians } = await population();
  for (let i = 0; i < 5; i++) {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect.poll(population).toEqual({ vehicles: 0, pedestrians: 0, parked: 0 });
    await toggle.click();
    await expect.poll(population).toMatchObject({ vehicles, pedestrians });
  }
  await page.getByText("Population settings", { exact: true }).click();
  await page.getByLabel("Vehicle limit", { exact: true }).fill("4");
  await expect.poll(() => count("vehicles")).toBeLessThanOrEqual(4);
  await page
    .getByRole("combobox", { name: "Pedestrians", exact: true })
    .selectOption("0");
  await expect.poll(() => count("pedestrians")).toBe(0);
  expect(problems).toEqual([]);
});

test("an authorized-feed fixture occupies one visible bus slot and clears on toggle", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  await page.route("**/api/realworld/transit", (route) => {
    const now = Date.now();
    return route.fulfill({
      json: {
        source: "U-M Magic Bus",
        status: "available",
        fetchedAt: now,
        staleCount: 0,
        vehicles: [
          {
            id: "fixture-campus-bus",
            route: "test",
            position: [-83.7386, 42.2761],
            heading: 90,
            speedMps: 5,
            observedAt: now,
          },
        ],
      },
    });
  });
  await page.goto("/maps/realworld-simulation");
  await chooseSceneRadius(page, 500);
  const status = page.getByLabel("Ambient population");
  await expect(status).toHaveAttribute("data-observed", "1", {
    timeout: 35000,
  });
  await expect(status).toContainText("Mixed");
  expect(
    Number(await status.getAttribute("data-vehicles")),
  ).toBeLessThanOrEqual(defaultPopulation.maxVehicles);
  await page.getByText("Data & performance", { exact: true }).click();
  await expect(page.getByLabel("Population data source")).toContainText(
    "1 observed",
  );
  await page
    .getByRole("button", { name: "Traffic & Pedestrians", exact: true })
    .click();
  await expect(status).toHaveAttribute("data-observed", "0");
  await expect(status).toHaveAttribute("data-vehicles", "0");
});

test("playback reserves its lane against parking and preserves moving traffic", () => {
  const roads: ConstructorParameters<typeof TrafficNetwork>[0] = [
    {
      id: "route",
      drive: true,
      kind: "primary",
      aadt: 26000,
      lanes: 1,
      oneway: 1,
      points: [
        [-100, 0],
        [100, 0],
      ],
    },
    {
      id: "adjacent",
      drive: true,
      kind: "primary",
      aadt: 26000,
      lanes: 1,
      oneway: 1,
      points: [
        [-100, 6],
        [100, 6],
      ],
    },
    {
      id: "overpass",
      drive: true,
      kind: "primary",
      aadt: 26000,
      deck: 8,
      layer: 1,
      lanes: 1,
      oneway: 1,
      points: [
        [0, -100],
        [0, 100],
      ],
    },
  ];
  const layout = new TrafficNetwork(roads, []).layout();
  layout.sites = [
    {
      id: "in-route",
      x: -60,
      z: 0,
      dx: 1,
      dz: 0,
      deck: 0,
      source: "tagged curb",
    },
    {
      id: "beside-route",
      x: 0,
      z: 14,
      dx: 1,
      dz: 0,
      deck: 0,
      source: "parking area",
    },
    {
      id: "above-route",
      x: 60,
      z: 0,
      dx: 1,
      dz: 0,
      deck: 8,
      source: "parking area",
    },
  ];
  const network = new TrafficNetwork(roads, [], [], [], undefined, layout);
  const populate = () =>
    network.setPopulation(
      { ...defaultPopulation, parking: 3, pedestrians: 0, vehicles: 1 },
      14,
    );
  const parking = () =>
    new Set(network.actors.filter((a) => a.stall).map((a) => a.edge.sequence));
  const movingOnRoute = () =>
    network.actors.some((a) => !a.parked && a.edge.source === "route");
  populate();
  expect(parking()).toEqual(
    new Set(["in-route", "beside-route", "above-route"]),
  );
  expect(movingOnRoute()).toBe(true);
  network.reservePlayback(
    playbackCorridor([
      [
        [-110, 0],
        [110, 0],
      ],
    ]),
  );
  populate();
  expect(parking()).toEqual(new Set(["beside-route", "above-route"]));
  expect(movingOnRoute()).toBe(true);
  network.reservePlayback();
  network.setPopulation({ ...defaultPopulation, enabled: false }, 14);
  populate();
  expect(parking().has("in-route")).toBe(true);
});

test("semitrailer playback reserves extra width without blocking another deck", () => {
  const route: XY[][] = [[[-20, 0], [20, 0]]];
  const car = playbackCorridor(route)!;
  const truck = playbackCorridor(route, loadedSemitrailer)!;

  expect(car.blocked(0, 2, 0, 1, 0.3)).toBe(false);
  expect(truck.blocked(0, 2, 0, 1, 0.3)).toBe(true);
  expect(truck.blocked(0, 3, 0, 1, 0.3)).toBe(false);
  expect(truck.blocked(0, 2, 8, 9, 0.3)).toBe(false);
});

test("a scene handoff avoids initial overlaps and keeps traffic ahead", () => {
  const roads: ConstructorParameters<typeof TrafficNetwork>[0] = [
    {
      id: "through",
      drive: true,
      kind: "primary",
      aadt: 26000,
      lanes: 1,
      oneway: 1,
      points: [
        [-240, 0],
        [240, 0],
      ],
    },
  ];
  const population = { ...defaultPopulation, parking: 0, pedestrians: 0 };
  const earlier = new TrafficNetwork(roads, []);
  earlier.setPopulation(population, 14);
  const occupied = earlier.actors[Math.floor(earlier.actors.length / 2)];
  expect(occupied).toBeDefined();
  const ego = {
    x: occupied.x,
    z: occupied.z,
    yaw: occupied.yaw,
    radius: 0.91,
    halfSegment: 1.365,
    deck: 0,
  };
  const next = new TrafficNetwork(roads, []);
  next.setPopulation(population, 14, 0, 0, ego);
  next.continueFrom(earlier, (x, z) => [x, z], ego);

  expect(
    next.actors.every(
      (actor) =>
        bodySeparation(
          { ...actor, radius: 0.91, halfSegment: 1.365, deck: 0 },
          ego,
        ) >= 0,
    ),
  ).toBe(true);
  expect(next.actors.some((actor) => actor.x > ego.x + 10)).toBe(true);
  expect(next.actors.some((actor) => actor.id === occupied.id)).toBe(false);
});

test("crossing vehicles resolve a low-speed standoff without contact", () => {
  const roads: ConstructorParameters<typeof TrafficNetwork>[0] = [
    { id: "east", drive: true, lanes: 1, oneway: 1, points: [[-100, 0], [100, 0]] },
    { id: "south", drive: true, lanes: 1, oneway: 1, points: [[0, -100], [0, 100]] },
  ];
  const network = new TrafficNetwork(roads, []);
  network.setDensity(1);
  const east = network.actors.find((actor) => actor.edge.source === "east" && actor.edge.drive)!;
  const south = network.actors.find((actor) => actor.edge.source === "south" && actor.edge.drive)!;
  const configure = (actor: typeof east, x: number, z: number, yaw: number) =>
    Object.assign(actor, {
      model: "motorcycle",
      speed: 0,
      along: 98,
      laneOffset: 0,
      x,
      z,
      yaw,
    });
  configure(east, -2, 0, Math.PI / 2);
  configure(south, 0, -2, Math.PI);
  network.actors.splice(0, network.actors.length, east, south);
  const body = (actor: typeof east) => ({
    ...actor, radius: 0.41, halfSegment: 0.675, deck: 0,
  });
  for (let step = 0; step < 360; step++) {
    network.step(1 / 60);
    expect(bodySeparation(body(east), body(south))).toBeGreaterThanOrEqual(0);
  }
  expect(east.x).toBeGreaterThan(4);
  expect(south.z).toBeGreaterThan(4);
});

test("a turning car enters the nearest receiving lane", () => {
  for (const side of [-1, 1]) {
    const network = new TrafficNetwork([
      { id: "incoming", drive: true, lanes: 1, oneway: 1, points: [[-100, 0], [0, 0]] },
      { id: "outgoing", drive: true, lanes: 3, oneway: 1, points: [[0, 0], [0, side * 100]] },
    ], []);
    network.setDensity(1);
    const car = network.actors.find((actor) => actor.edge.source === "incoming" && actor.edge.drive)!;
    network.actors.splice(0, network.actors.length, car);
    for (let step = 0; step < 1_200 && car.edge.source === "incoming"; step++)
      network.step(1 / 60);
    expect(car.edge.source).toBe("outgoing");
    expect(car.laneIndex).toBe(side === -1 ? 2 : 0);
  }
});

test("opposing pickups keep their lanes across unavailable service turns", () => {
  const initial = new TrafficNetwork(
    [
      {
        id: "street",
        kind: "tertiary",
        drive: true,
        lanes: 2,
        width: 6.4,
        points: [[-60, 0], [0, 0], [9.5, 0], [69.5, 0]],
      },
      ...[0, 9.5].map(
        (x): ConstructorParameters<typeof TrafficNetwork>[0][number] => ({
          id: `drive-${x}`,
          kind: "service",
          drive: true,
          width: 4.9,
          points: [[x, 0], [x, -30]],
        }),
      ),
    ],
    [],
  );
  const layout = initial.layout();
  const atService = (x: number) => x === 0 || x === 9.5;
  for (const edge of layout.edges) {
    if (edge.source !== "street") continue;
    if (atService(edge.a[0])) {
      expect(Math.abs(edge.entrance![1])).toBeCloseTo(1);
      edge.entrance = [0, 0];
    }
    if (atService(edge.b[0])) {
      expect(Math.abs(edge.exit![1])).toBeCloseTo(1);
      edge.exit = [0, 0];
    }
  }
  const unrelatedJoin = layout.edges.find(
    (edge) => edge.source === "street" && edge.a[0] === -60,
  )?.entrance;
  // A saved scene can deserialize outgoing edges as separate objects.
  // Initial spawns use layout.edges, subsequent turns use layout.outgoing.
  layout.outgoing = new Map(
    [...layout.outgoing].map(([key, edges]) => [key, edges.map(edge => ({ ...edge }))]),
  );
  const network = new TrafficNetwork([], [], [], [], undefined, layout);
  network.setDensity(2);
  const [east, west] = network.actors;
  const eastApproach = network.edges.find((edge) => edge.a[0] === -60 && edge.b[0] === 0)!;
  expect(eastApproach.entrance).toBe(unrelatedJoin);
  const westApproach = network.edges.find((edge) => edge.a[0] === 69.5 && edge.b[0] === 9.5)!;
  expect(network.edges.filter((edge) => edge.kind === "service")).toHaveLength(4);
  Object.assign(east, {
    edge: eastApproach,
    along: 48,
    x: -12,
    z: 1.6,
    speed: 4,
    yaw: Math.PI / 2,
    model: "pickup",
  });
  Object.assign(west, {
    edge: westApproach,
    along: 48,
    x: 21.5,
    z: -1.6,
    speed: 4,
    yaw: -Math.PI / 2,
    model: "pickup",
  });
  network.actors.splice(0, network.actors.length, east, west);
  for (let tick = 0; tick < 720 && (east.x < 9.5 || west.x > 0); tick++) {
    network.step(1 / 60);
    expect(east.z).toBeGreaterThan(1.5);
    expect(west.z).toBeLessThan(-1.5);
    expect(
      bodySeparation(
        { ...east, radius: 1, halfSegment: 1.775, deck: 0 },
        { ...west, radius: 1, halfSegment: 1.775, deck: 0 },
        0.35,
      ),
    ).toBeGreaterThan(0);
  }
  expect(east.x).toBeGreaterThanOrEqual(9.5);
  expect(west.x).toBeLessThanOrEqual(0);
});

test("parallel lanes remain separate at the I-94 exit near State Street", () => {
  // Rounded local geometry at the split. The outer lane becomes the ramp.
  for (const start of [4, 8, 15]) {
    const network = new TrafficNetwork([
      { id: "approach", kind: "motorway", drive: true, oneway: 1, lanes: 3, width: 10.5, points: [[-39, -4.5], [0, 0]] },
      { id: "main", kind: "motorway", drive: true, oneway: 1, lanes: 2, width: 7, points: [[0, 0], [63, 4]] },
      { id: "ramp", kind: "motorway_link", drive: true, oneway: 1, lanes: 1, width: 4, points: [[0, 0], [55, 10.75]] },
    ], []);
    network.setDensity(1);
    const edge = network.edges.find((e) => e.source === "approach")!;
    const cars = [0, 1, 2].map((laneIndex) => {
      const laneOffset = 3.2 * (1 - laneIndex);
      return {
        ...network.actors[0], id: laneIndex + 1, model: "sedan" as const, edge,
        x: -edge.dx * start - edge.dz * laneOffset,
        z: -edge.dz * start + edge.dx * laneOffset,
        yaw: Math.atan2(edge.dx, -edge.dz), along: edge.length - start,
        speed: 0, parked: false, stall: false,
        laneOffset, laneIndex, laneGoal: laneIndex,
      };
    });
    network.actors.splice(0, network.actors.length, ...cars);
    let clearance = Infinity;
    for (let i = 0; i < 1200 && cars.some((car) => car.x < 15); i++) {
      network.step(1 / 60);
      const bodies = cars.map(({ x, z, yaw }) => ({ x, z, yaw, radius: 0.91, halfSegment: 1.365, deck: 0 }));
      for (let j = 0; j < bodies.length; j++)
        for (let k = 0; k < j; k++)
          clearance = Math.min(clearance, bodySeparation(bodies[j], bodies[k]));
    }
    expect(clearance).toBeGreaterThan(0);
    expect(cars.map((car) => car.edge.source)).toEqual(["ramp", "main", "main"]);
    for (const car of cars) expect(car.x).toBeGreaterThanOrEqual(15);
  }
});

test("a vehicle can yield backward without crossing the contact margin", () => {
  const network = new TrafficNetwork([
    { id: "east", drive: true, lanes: 1, oneway: 1, points: [[-100, 0], [100, 0]] },
    { id: "north", drive: true, lanes: 1, oneway: 1, points: [[0, 100], [0, -100]] },
  ], []);
  network.setDensity(1);
  const truck = network.actors.find((actor) => actor.edge.source === "east" && actor.edge.drive)!;
  const van = network.actors.find((actor) => actor.edge.source === "north" && actor.edge.drive)!;
  Object.assign(truck, { model: "truck", x: -7, z: 0, yaw: Math.PI / 2, along: 93, laneOffset: 0 });
  Object.assign(van, { model: "van", x: 0, z: -3.2, yaw: 0, along: 103.2, parked: true });
  network.actors.splice(0, network.actors.length, truck, van);
  let furthest = truck.x,
    backedUp = false;
  for (let step = 0; step < 720; step++) {
    network.step(1 / 60);
    furthest = Math.max(furthest, truck.x);
    backedUp ||= truck.x < furthest - 0.1;
    expect(bodySeparation(
      { ...truck, radius: 1.225, halfSegment: 2.55, deck: 0 },
      { ...van, radius: 1.02, halfSegment: 1.805, deck: 0 },
    )).toBeGreaterThan(0);
  }
  expect(backedUp).toBe(true);
  network.actors.splice(1, 1);
  for (let step = 0; step < 360; step++) network.step(1 / 60);
  expect(truck.x).toBeGreaterThan(4);
});

test("the opposing left turn at Thompson retreats, then lets the player pass", () => {
  const node: XY = [-28.808959, -2.773026];
  const east: XY = [-20.74170, -2.428654];
  const approachRoad = {
    id: "Liberty", kind: "tertiary", drive: true, lanes: 2,
    points: [[-95, -5.4], node, east, [56, 0.84]] as XY[],
  };
  const network = new TrafficNetwork(
    [approachRoad, {
      id: "Thompson", drive: true, lanes: 2,
      points: [node, [-28.677011, 4.913621], [-27.38, 80]],
    }],
    [{ x: node[0], z: node[1], category: "traffic_signals" }],
  );
  const approach = network.edges.find((edge) => edge.a === east && edge.b === node)!;
  const turn = network.edges.find((edge) => edge.a === node && edge.source === "Thompson")!;
  expect(approach.signal).toBe(true);
  network.setDensity(1);
  const car = network.actors[0];
  Object.assign(car, {
    edge: approach,
    planned: { from: approach, to: turn },
    along: 7.105439,
    x: -27.830765,
    z: -2.963817,
    yaw: -1.892916,
    speed: 0,
    model: "sedan",
  });
  network.actors.splice(1);
  const yaw = Math.atan2(-approach.dx, approach.dz);
  const x = -31.80846, z = -1.073536;
  const local = frame([-83.74290075, 42.27939034]);
  const at = (metres: number) => local.toGeo(x + Math.sin(yaw) * metres, z - Math.cos(yaw) * metres);
  const route = { points: [at(0), at(20)], offsets: [0, 20], seconds: 10, km: 0.02, turns: [] };
  const terrain = () => 0;
  const space = { blocked: () => false, contains: () => true, ground: terrain };
  let moved = 0;
  let speed = 0;
  let retreat = 0;
  for (let tick = 0; tick < 12 * 60; tick++) {
    const [px, pz] = local.toLocal(at(moved));
    const pose = { x: px, z: pz, y: 0, yaw };
    const blocker = routeTrafficBlocker({
      route, distance: moved, lookAhead: 15, pose, trailerYaw: yaw, vehicle: sedan,
      toLocal: local.toLocal, actors: network.actors, space, terrain,
    });
    speed = blocker - moved > 2.1 && moved < 20 ? 2.5 : 0;
    const step = Math.min(20 - moved, speed / 60);
    moved += step;
    const [nextX, nextZ] = local.toLocal(at(moved));
    const ego = { ...pose, x: nextX, z: nextZ, stationary: step === 0, deck: 0, radius: 0.91, halfSegment: 1.365 };
    network.step(1 / 60, ego);
    expect(bodySeparation({ ...car, deck: 0, radius: 0.91, halfSegment: 1.365 }, ego)).toBeGreaterThan(0);
    if (car.edge === approach) retreat = Math.max(retreat, 7.105439 - car.along);
    if (moved >= 20 && car.edge.source === "Thompson") break;
  }
  expect(retreat).toBeGreaterThan(0.7);
  expect(retreat).toBeLessThanOrEqual(1.41);
  expect(moved).toBeCloseTo(20);
  expect(car.edge.source).toBe("Thompson");
});

test("cross traffic waits until the entering vehicle has cleared the junction", () => {
  const network = new TrafficNetwork(
    [
      {
        id: "east",
        drive: true,
        oneway: 1,
        points: [[-80, 0], [0, 0], [80, 0]],
      },
      {
        id: "south",
        drive: true,
        oneway: 1,
        points: [[0, -80], [0, 0], [0, 80]],
      },
    ],
    [],
  );
  network.setDensity(2);
  const [leading, crossing, parked] = network.actors;
  const east = network.edges.find((edge) => edge.a[0] === -80)!;
  const eastExit = network.edges.find((edge) => edge.b[0] === 80)!;
  const south = network.edges.find((edge) => edge.a[1] === -80)!;
  const southExit = network.edges.find((edge) => edge.b[1] === 80)!;
  Object.assign(leading, {
    edge: east,
    planned: { from: east, to: eastExit },
    along: 78.9,
    x: -1.1,
    z: 0,
    yaw: Math.PI / 2,
    model: "sedan",
    speed: 2,
  });
  Object.assign(crossing, {
    edge: south,
    planned: { from: south, to: southExit },
    along: 73.6,
    x: 0,
    z: -6.4,
    yaw: Math.PI,
    model: "sedan",
    speed: 0,
  });
  Object.assign(parked, {
    edge: eastExit,
    along: 8.8,
    x: 8.8,
    z: 0,
    yaw: Math.PI / 2,
    model: "sedan",
    speed: 0,
    parked: true,
    stall: true,
  });
  network.actors.splice(0, network.actors.length, leading, crossing, parked);

  for (let tick = 0; tick < 8 * 60; tick++) network.step(1 / 60);

  expect(leading.edge).toBe(eastExit);
  expect(leading.x).toBeGreaterThan(0);
  expect(leading.x).toBeLessThan(4);
  expect(crossing.z).toBeLessThan(-5.9);

  network.actors.splice(2, 1);
  for (let tick = 0; tick < 8 * 60; tick++) network.step(1 / 60);

  expect(leading.x).toBeGreaterThan(10);
  expect(crossing.edge).toBe(southExit);
  expect(crossing.z).toBeGreaterThan(5);
});

test("a vehicle leaves turning room before a short junction approach", () => {
  const prepared = new TrafficNetwork(
    [
      { drive: true, oneway: 1, points: [[-80, 0], [0, 0]] },
      { drive: true, oneway: 1, points: [[80, 0], [4.3, 0], [0, 0]] },
      { drive: true, oneway: 1, points: [[0, 0], [0, -60]] },
      { drive: true, oneway: 1, points: [[0, 60], [0, 0]] },
    ],
    [],
  );
  const layout = prepared.layout();
  // A saved pack can deserialize adjacency edges as separate references.
  layout.outgoing = new Map(
    [...layout.outgoing].map(([node, edges]) => [node, edges.map((edge) => ({ ...edge }))]),
  );
  const network = new TrafficNetwork([], [], [], [], undefined, layout);
  network.setDensity(2);
  const [turning, opposing] = network.actors;
  const east = network.edges.find((edge) => edge.a[0] === -80)!;
  const west = network.edges.find((edge) => edge.a[0] === 80)!;
  const connector = layout.outgoing.get(west.to)![0];
  const north = layout.outgoing.get(east.to)!.find((edge) => edge.b[1] === -60)!;
  Object.assign(turning, {
    edge: east,
    planned: { from: east, to: north },
    along: 75.7,
    x: -4.3,
    z: 0,
    yaw: Math.PI / 2,
    model: "pickup",
    speed: 2.8,
  });
  Object.assign(opposing, {
    edge: west,
    planned: { from: west, to: connector },
    along: 72,
    x: 8,
    z: 0,
    yaw: -Math.PI / 2,
    model: "sedan",
    speed: 3.2,
  });
  network.actors.splice(0, network.actors.length, turning, opposing);

  for (let tick = 0; tick < 8 * 60 && turning.z > -6; tick++) {
    network.step(1 / 60);
    expect(opposing.x).toBeGreaterThan(6);
  }
  expect(turning.z).toBeLessThanOrEqual(-6);

  for (let tick = 0; tick < 8 * 60; tick++) network.step(1 / 60);
  expect(opposing.edge).toBe(north);
  expect(opposing.z).toBeLessThan(-5);
});

test("a red light keeps traffic back from a short approach before anyone reserves the junction", () => {
  const network = new TrafficNetwork(
    [
      { drive: true, oneway: 1, points: [[80, 0], [4.3, 0], [0, 0], [-80, 0]] },
      { drive: true, oneway: 1, points: [[0, -60], [0, 0], [0, 60]] },
    ],
    [{ x: 0, z: 0, category: "traffic_signals" }],
  );
  network.setDensity(1);
  network.setSeconds(24);
  const [opposing] = network.actors;
  const west = network.edges.find((edge) => edge.a[0] === 80)!;
  const connector = network.edges.find((edge) => edge.a[0] === 4.3)!;
  expect(west.signal).toBe(false);
  expect(connector.signal).toBe(true);
  Object.assign(opposing, {
    edge: west,
    planned: { from: west, to: connector },
    along: 72,
    x: 8,
    z: 0,
    yaw: -Math.PI / 2,
    model: "pickup",
    speed: 3.2,
  });
  network.actors.splice(1);

  for (let tick = 0; tick < 4 * 60; tick++) network.step(1 / 60);
  expect(opposing.edge).toBe(west);
  expect(opposing.x).toBeGreaterThan(6.7);
  expect(opposing.speed).toBe(0);

  network.setSeconds(0);
  for (let tick = 0; tick < 8 * 60; tick++) network.step(1 / 60);
  expect(opposing.edge).not.toBe(connector);
  expect(opposing.x).toBeLessThan(4.3);
});

for (const scenario of ["late green", "queued approach", "shared exit"] as const) {
  test(`Fifth and Liberty traffic clears a ${scenario}`, () => {
    const turnAlreadyBlocked = scenario !== "late green";
    const sharedExit = scenario === "shared exit";
    // The last mapped segments are about nine metres long at this junction.
    const location = frame([-83.74561153797077, 42.279474742589876]);
    const junction: Coord = [-83.7461233, 42.2795071];
    const [x, z] = location.toLocal(junction);
    const road = (id: string, points: Coord[], oneway?: 1) => ({
      id,
      drive: true,
      lanes: 2,
      width: 7.3,
      oneway,
      points: points.map(location.toLocal),
    });
    const network = new TrafficNetwork(
      [
        road("liberty-west", [
          [-83.746747, 42.2795239],
          [-83.7463684, 42.2795136],
          [-83.7463534, 42.2795132],
          [-83.7462421, 42.2795102],
          junction,
        ]),
        road("liberty-east", [
          junction,
          [-83.7460293, 42.2795046],
          [-83.745146, 42.2794791],
        ]),
        road(
          "fifth-north",
          [[-83.7461012, 42.2798801], [-83.7461181, 42.2795888], junction],
          1,
        ),
        road(
          "fifth-south",
          [
            junction,
            [-83.7461285, 42.2794297],
            [-83.7461384, 42.2792916],
            [-83.7461495, 42.2790425],
          ],
          1,
        ),
      ],
      [{ x, z, category: "traffic_signals" }],
    );
    network.setDensity(1);
    network.setSeconds(turnAlreadyBlocked ? 24 : 41.5);
    const [eastbound, southbound] = network.actors;
    const edge = (source: string, enters: boolean) =>
      network.edges.find((candidate) => {
        const [edgeX, edgeZ] = enters ? candidate.b : candidate.a;
        return (
          candidate.source === source && Math.hypot(edgeX - x, edgeZ - z) < 0.1
        );
      })!;
    const place = (
      actor: typeof eastbound,
      entry: ReturnType<typeof edge>,
      exit: ReturnType<typeof edge>,
      along: number,
      model: "hatchback" | "suv" | "pickup" | "sedan",
      laneIndex: number,
      speed: number,
    ) => {
      const lane = entry.lane!;
      Object.assign(actor, {
        edge: entry,
        planned: { from: entry, to: exit },
        along,
        model,
        speed,
        yaw: Math.atan2(entry.dx, -entry.dz),
        parked: false,
        laneGoal: laneIndex,
        laneIndex,
        laneOffset: lane.outside - laneIndex * lane.width,
      });
      positionInLane(actor);
    };
    place(
      eastbound,
      edge("liberty-west", true),
      edge("fifth-south", false),
      sharedExit ? 8.8 : turnAlreadyBlocked ? 6.2 : 1,
      sharedExit ? "pickup" : "hatchback",
      0,
      turnAlreadyBlocked ? 0 : 4,
    );
    place(
      southbound,
      edge("fifth-north", true),
      edge(scenario === "queued approach" ? "liberty-west" : "fifth-south", false),
      sharedExit ? 5.6 : 1.3,
      sharedExit ? "sedan" : "suv",
      sharedExit ? 0 : 1,
      sharedExit ? 0 : 4,
    );
    network.actors.splice(2);

    const body = (actor: typeof eastbound) => {
      const [length, width] = fleet[actor.model!];
      return {
        x: actor.x,
        z: actor.z,
        yaw: actor.yaw,
        deck: 0,
        radius: width / 2,
        halfSegment: (length - width) / 2,
      };
    };
    let separation = Infinity;
    const cleared = new Set<number>();
    for (let tick = 0; tick < 48 * 60 && cleared.size < 2; tick++) {
      network.step(1 / 60);
      separation = Math.min(
        separation,
        bodySeparation(body(eastbound), body(southbound)),
      );
      for (const actor of network.actors)
        if (actor.distance > 16 && Math.hypot(actor.x - x, actor.z - z) > 16)
          cleared.add(actor.id);
    }
    expect(separation).toBeGreaterThanOrEqual(0);
    expect(cleared.size).toBe(2);
  });
}

test("a mapped signal controls the junction without stopping a turn at the next crossing", () => {
  const roads: ConstructorParameters<typeof TrafficNetwork>[0] = [
    { drive: true, oneway: 1, points: [[-80, 0], [0, 0], [80, 0]] },
    { drive: true, oneway: 1, points: [[0, -80], [0, 0], [0, 7.7], [0, 80]] },
    { drive: false, kind: "crossing", points: [[-4, 7.7], [0, 7.7], [4, 7.7]] },
  ];
  const signals = [{ x: 0, z: 0, category: "traffic_signals" }];
  const fresh = new TrafficNetwork(roads, signals);
  const archived = fresh.layout();
  delete archived.trafficLightsBound;
  // Older pack JSON holds separate edges in its list and adjacency map.
  archived.edges = archived.edges.map((edge) => ({
    ...edge,
    signal: edge.signal || (edge.drive && edge.b[1] === 7.7),
  }));
  archived.outgoing = new Map(
    [...archived.outgoing].map(([node, edges]) => [
      node,
      edges.map((edge) => ({
        ...edge,
        signal: edge.signal || (edge.drive && edge.b[1] === 7.7),
      })),
    ]),
  );
  const restored = new TrafficNetwork([], signals, [], [], undefined, archived);

  for (const network of [fresh, restored]) {
    const east = network.edges.find((edge) => edge.a[0] === -80)!;
    const south = network.layout().outgoing.get(east.to)!.find((edge) => edge.b[1] === 7.7)!;
    expect(east.signal).toBe(true);
    expect(south.signal).toBe(false);
    expect(network.edges.find((edge) => edge.crossing)?.signal).toBe(true);
    network.setDensity(1);
    const car = network.actors[0];
    Object.assign(car, {
      edge: east,
      planned: { from: east, to: south },
      along: 75,
      x: -5,
      z: 0,
      yaw: Math.PI / 2,
      speed: 3,
    });
    network.actors.splice(1);
    for (let tick = 0; tick < 6 * 60; tick++) network.step(1 / 60);
    expect(car.z).toBeGreaterThan(12);
  }
});

test("opposing pickups retain their through lanes at a T junction with a stop sign", () => {
  const prepared = new TrafficNetwork(
    [
      { id: "west", drive: true, lanes: 2, points: [[-60, 0], [-11.5, 0], [0, 0]] },
      { id: "east", drive: true, lanes: 2, points: [[0, 0], [9.45, 0], [60, 0]] },
      { id: "south", drive: true, lanes: 2, points: [[0, 0], [0, 8.95], [0, 60]] },
    ],
    [{ x: 0, z: 0, category: "stop" }],
  );
  const layout = prepared.layout();
  layout.outgoing = new Map(
    [...layout.outgoing].map(([node, edges]) => [node, edges.map((edge) => ({ ...edge }))]),
  );
  const network = new TrafficNetwork([], [], [], [], undefined, layout);
  network.setDensity(2);
  const [east, west] = network.actors;
  const eastApproach = network.edges.find((edge) => edge.a[0] === -11.5 && edge.b[0] === 0)!;
  const westApproach = network.edges.find((edge) => edge.a[0] === 9.45 && edge.b[0] === 0)!;
  const exits = layout.outgoing.get(eastApproach.to)!;
  const eastExit = exits.find((edge) => edge.b[0] === 9.45)!;
  const westExit = exits.find((edge) => edge.b[0] === -11.5)!;
  Object.assign(east, {
    edge: eastApproach,
    planned: { from: eastApproach, to: eastExit },
    along: 8.1,
    x: -3.4,
    z: 1.6,
    speed: 2,
    yaw: Math.PI / 2,
    model: "pickup",
  });
  Object.assign(west, {
    edge: westApproach,
    planned: { from: westApproach, to: westExit },
    along: 6.05,
    x: 3.4,
    z: -1.6,
    speed: 2,
    yaw: -Math.PI / 2,
    model: "pickup",
  });
  network.actors.splice(0, network.actors.length, east, west);
  for (let tick = 0; tick < 480 && (east.x < 9 || west.x > -9); tick++) {
    network.step(1 / 60);
    expect(east.z).toBeGreaterThan(1.5);
    expect(west.z).toBeLessThan(-1.5);
    expect(bodySeparation(
      { ...east, radius: 1, halfSegment: 1.775, deck: 0 },
      { ...west, radius: 1, halfSegment: 1.775, deck: 0 },
      0.35,
    )).toBeGreaterThan(0);
  }
  expect(east.x).toBeGreaterThanOrEqual(9);
  expect(west.x).toBeLessThanOrEqual(-9);

  const southExit = exits.find((edge) => edge.b[1] === 8.95)!;
  Object.assign(east, {
    edge: eastApproach,
    planned: { from: eastApproach, to: eastExit },
    laneEntrance: undefined,
    stopServed: undefined,
    stopSeconds: 0,
    along: 7.6,
    x: -3.9,
    z: 1.6,
    speed: 0,
    yaw: Math.PI / 2,
  });
  Object.assign(west, {
    edge: westApproach,
    planned: { from: westApproach, to: southExit },
    laneEntrance: undefined,
    stopServed: undefined,
    stopSeconds: 0,
    along: 8.22,
    x: 1.23,
    z: -1.6,
    speed: 0,
    yaw: -Math.PI / 2,
  });
  network.setSeconds(0);
  for (let tick = 0; tick < 720 && (east.x < 9 || west.z < 12); tick++) {
    network.step(1 / 60);
    if (west.edge === westApproach) expect(west.z).toBeLessThan(-1.5);
    if (west.edge === southExit) expect(east.x).toBeGreaterThan(4);
    expect(bodySeparation(
      { ...east, radius: 1, halfSegment: 1.775, deck: 0 },
      { ...west, radius: 1, halfSegment: 1.775, deck: 0 },
      0.35,
    )).toBeGreaterThan(0);
  }
  expect(east.x).toBeGreaterThanOrEqual(9);
  expect(west.z).toBeGreaterThanOrEqual(12);
});

function setupFifthCrossing(positions: readonly [direction: number, along: number][]) {
  const network = new TrafficNetwork(
    [
      { id: "crossing", drive: false, kind: "crossing", width: 2.6, points: [[2.27245, 4.76656], [2.60441, -6.03474]] },
      { drive: false, kind: "footway", points: [[20, 0], [20, 10], [20, 20], [20, 30]] },
    ],
    [],
  );
  network.setDensity(2);
  network.actors.splice(positions.length);
  for (const [index, walker] of network.actors.entries()) {
    const [direction, along] = positions[index];
    const crossing = network.edges.find((edge) => edge.source === "crossing" && edge.dz * direction > 0)!;
    Object.assign(walker, {
      edge: crossing,
      along,
      x: crossing.a[0] + crossing.dx * along,
      z: crossing.a[1] + crossing.dz * along,
      yaw: Math.atan2(crossing.dx, -crossing.dz),
      speed: 0,
      crossingCommitted: true,
    });
  }
  const sedan = { x: 0, z: 0, yaw: 1.60831, radius: 0.91, halfSegment: 1.365, deck: 0 };
  return { network, sedan };
}

test("walkers wait at both curbs while a pickup straddles an unsignalled crossing", () => {
  const network = new TrafficNetwork([
    { id: "walk", drive: false, kind: "crossing", crossingSignal: false, points: [[0, -9], [0, 9]] },
    { id: "street", drive: true, lanes: 2, width: 6.4, points: [[-50, 0], [50, 0]] },
  ], []);
  network.setDensity(2);
  const [template] = network.actors.splice(0);
  const street = network.edges.find((edge) => edge.dx === 1)!;
  const pickup = { ...template, id: 1, kind: "car" as const, model: "pickup" as const,
    edge: street, x: 0, z: 1.6, yaw: Math.PI / 2, speed: 0, along: 50, parked: true };
  const walkers = network.edges.filter((edge) => edge.crossing).map((edge, index) => ({
    ...template, id: 2 + index, edge, kind: "pedestrian" as const, model: undefined,
    along: 0, x: edge.a[0], z: edge.a[1], speed: 0, yaw: Math.atan2(0, -edge.dz),
    parked: false, crossingCommitted: false,
  }));
  expect(walkers).toHaveLength(2);
  network.actors.push(pickup, ...walkers);
  for (let tick = 0; tick < 120; tick++) network.step(1 / 60);
  expect(walkers.every((walker) => walker.along === 0)).toBe(true);
  network.actors.splice(0, 1);
  for (let tick = 0; tick < 120; tick++) network.step(1 / 60);
  expect(walkers.every((walker) => walker.along > 1)).toBe(true);
});

test("mapped crossing signals apply beyond the vehicle signal snap radius", () => {
  const center: Coord = [-83.7440528, 42.279437];
  const projection = frame(center);
  const features: WorldFeature[] = [
    {
      type: "Feature",
      properties: { id: "signalized", class: "ground", subclass: "crossing", tags: { crossing: "traffic_signals" } },
      geometry: {
        type: "LineString",
        coordinates: [projection.toGeo(-10, -8), projection.toGeo(-10, 9)],
      },
    },
    {
      type: "Feature",
      properties: { id: "uncontrolled", class: "ground", subclass: "crossing", tags: { "crossing:signals": "no" } },
      geometry: {
        type: "LineString",
        coordinates: [projection.toGeo(-4, -1), projection.toGeo(-4, 5)],
      },
    },
  ];
  const { roads } = geometry(center, 250, features, () => 0, false);
  const controls = [{ x: 0, z: 0, category: "traffic_signals" }];
  const fresh = new TrafficNetwork(roads, controls);
  const layout = fresh.layout();
  delete layout.crossingSignalsBound;
  layout.edges = layout.edges.map((edge) => ({ ...edge, signal: !edge.signal }));
  layout.outgoing = new Map([...layout.outgoing].map(([node, edges]) => [
    node,
    edges.map((edge) => ({ ...edge, signal: !edge.signal })),
  ]));
  const restored = new TrafficNetwork(roads, controls, [], [], undefined, layout);
  for (const network of [fresh, restored]) {
    const graphEdges = [...network.layout().outgoing.values()].flat();
    expect(network.edges.filter((edge) => edge.source === "signalized").map((edge) => edge.signal)).toEqual([true, true]);
    expect(graphEdges.filter((edge) => edge.source === "uncontrolled").map((edge) => edge.signal)).toEqual([false, false]);
    network.setDensity(1);
    const crossing = network.edges.find((edge) => edge.source === "signalized" && edge.dz > 0)!;
    const walker = network.actors[0];
    Object.assign(walker, {
      edge: crossing,
      along: 0.1,
      x: crossing.a[0],
      z: crossing.a[1] + 0.1,
      speed: 0,
      crossingCommitted: false,
    });
    network.actors.splice(1);
    for (let tick = 0; tick < 2 * 60; tick++) network.step(1 / 60);
    expect(walker.along).toBeCloseTo(0.1);
    network.setSeconds(24);
    for (let tick = 0; tick < 2 * 60; tick++) network.step(1 / 60);
    expect(walker.along).toBeGreaterThan(1);
  }
});

test("a committed crossing queue can pass a stopped sedan inside the mapped crossing", () => {
  const { network, sedan } = setupFifthCrossing([[-1, 3.27523], [-1, 2.60523], [-1, 1.93523]]);
  const first = network.actors[0];
  for (let tick = 0; tick < 2 * 60; tick++) network.step(1 / 60, sedan);
  expect(first.z).toBeGreaterThan(1.4);

  for (let tick = 0; tick < 12 * 60; tick++) {
    network.step(1 / 60, { ...sedan, stationary: true });
    for (const walker of network.actors) {
      expect(bodyDistanceSq(walker.x, walker.z, sedan)).toBeGreaterThan((sedan.radius + 0.3) ** 2);
      expect(Math.abs(walker.walkDetour ?? 0)).toBeLessThanOrEqual(0.35);
    }
  }
  expect(network.actors).toHaveLength(3);
  expect(network.actors.every((walker) => walker.z < -2.5 && Math.abs(walker.walkDetour ?? 0) < 0.01)).toBe(true);
});

test("opposing pedestrians can pass each other while clearing a stopped sedan", () => {
  const { network, sedan } = setupFifthCrossing([[-1, 3.32464], [1, 4.64322]]);
  const [north, south] = network.actors;
  let cleared = false;
  let widest = 0;
  for (let tick = 0; tick < 12 * 60; tick++) {
    network.step(1 / 60, { ...sedan, stationary: true });
    for (const walker of network.actors) {
      expect(bodyDistanceSq(walker.x, walker.z, sedan)).toBeGreaterThan((sedan.radius + 0.3) ** 2);
      widest = Math.max(widest, Math.abs(walker.walkDetour ?? 0));
    }
    expect(Math.hypot(north.x - south.x, north.z - south.z)).toBeGreaterThan(0.6);
    cleared = north.z < -2.5 && south.z > 2.5 &&
      network.actors.every((walker) => Math.abs(walker.walkDetour ?? 0) < 0.01);
    if (cleared) break;
  }
  expect(cleared).toBe(true);
  expect(widest).toBeGreaterThan(0.8);
  expect(widest).toBeLessThanOrEqual(1);
});
test("Madison van clears the Thompson lane taper beside a stopped player", () => {
  const node: XY = [0.84969, 53.14001];
  const north: XY = [0.816691, 45.06459];
  const network = new TrafficNetwork([
    { id: "Thompson", drive: true, lanes: 2, width: 6.4,
      points: [[1.3529, 61.9152], node, north, [-1.6086, -101.9813]] },
    { id: "Madison", drive: true, lanes: 2, points: [[-97, 53], node, [97, 53]] },
  ], []);
  network.setDensity(1);
  const exit = network.edges.find(e => e.a === node && e.b === north)!;
  const onward = network.edges.find(e => e.a === north && e.b[1] < 0)!;
  const van = network.actors[0];
  Object.assign(van, {
    edge: exit, planned: { from: exit, to: onward }, model: "van",
    x: 1.370348, z: 51.586653, along: 1.551216, laneOffset: 1.6,
    yaw: 0.436426, speed: 0, parked: false,
  });
  network.actors.splice(1);
  const ego = { x: -0.769009, z: 48.567442, yaw: 3.137521, stationary: true,
    radius: 0.91, halfSegment: 1.365, deck: 0 };
  // With the opposite car encroaching, the lane is genuinely blocked.
  for (let i = 0; i < 120; i++) network.step(1 / 60, { ...ego, x: 0.55 });
  expect(van.z).toBeCloseTo(51.586653, 4);
  let minimum = Infinity;
  for (let i = 0; i < 360; i++) {
    network.step(1 / 60, ego);
    minimum = Math.min(minimum, bodySeparation(
      { ...van, radius: 1.02, halfSegment: 1.805, deck: 0 }, ego, 0.15));
  }
  expect(minimum).toBeGreaterThan(0);
  expect(van.z).toBeLessThan(ego.z - 4);
});

test("a queued vehicle makes space for a blocked turn only with a clear rear path", () => {
  const node: XY = [0.84969, 53.14001];
  const south: XY = [1.35291, 61.91522];
  const east: XY = [10.10553, 53.78426];
  const network = new TrafficNetwork([
    { id: "Thompson", drive: true, lanes: 2, width: 6.4, points: [[2, 100], south, node, [0, -100]] },
    { id: "Madison", drive: true, lanes: 2, width: 6.4, points: [[-97, 53], node, east, [97, 53]] },
  ], []);
  network.setDensity(1);
  const approach = network.edges.find(e => e.a === south && e.b === node)!;
  const exit = network.edges.find(e => e.a === node && e.b === east)!;
  const [suv, rear] = network.actors;
  Object.assign(suv, {
    edge: approach, planned: { from: approach, to: exit }, model: "suv",
    x: 2.431837, z: 56.451695, along: 5.392793, laneOffset: 1.6,
    yaw: -0.233765, speed: 0, parked: false,
  });
  const ego = { x: -0.57876, z: 53.45625, yaw: 2.596138, stationary: true,
    radius: 0.91, halfSegment: 1.365, deck: 0, blockedBy: suv };
  Object.assign(rear, {
    edge: approach, model: "sedan", x: 2.43, z: 61.7, yaw: 0, speed: 0, parked: true,
  });
  network.actors.splice(2);
  const start = suv.along;
  for (let i = 0; i < 6 * 60; i++) {
    network.step(1 / 60, ego);
    expect(bodySeparation(
      { ...suv, radius: 0.97, halfSegment: 1.43, deck: 0 },
      { ...rear, radius: 0.91, halfSegment: 1.365, deck: 0 },
    )).toBeGreaterThan(0);
  }
  expect(suv.along).toBeGreaterThan(start - 0.5);
  // Once the following car can move, the whole queue has to leave room
  // for the SUV to get behind the line on this short segment.
  const feeder = network.edges.find(e => e.b === south)!;
  Object.assign(rear, {
    edge: feeder, along: feeder.length - 0.2, x: 2.96, z: 62.09,
    laneOffset: 1.6, parked: false, stall: false, planned: { from: feeder, to: approach },
  });
  let minimum = Infinity;
  for (let i = 0; i < 6 * 60; i++) {
    network.step(1 / 60, ego);
    minimum = Math.min(minimum, bodySeparation(
      { ...suv, radius: 0.97, halfSegment: 1.43, deck: 0 },
      { ...rear, radius: 0.91, halfSegment: 1.365, deck: 0 },
    ));
  }
  expect(minimum).toBeGreaterThan(0);
  expect(rear.z).toBeGreaterThan(63);
  expect(approach.length - suv.along).toBeGreaterThanOrEqual(6.39);
  for (let i = 0; i < 10 * 60; i++) network.step(1 / 60);
  expect(suv.x).toBeGreaterThan(east[0]);
  expect(rear.z).toBeLessThan(62);
});

test("traffic arriving after playback starts respects an occupied stop", () => {
  const network = new TrafficNetwork([
    { id: "main", drive: true, lanes: 2, points: [[-40, 0], [0, 0], [50, 0]] },
    { id: "side", drive: true, lanes: 2, points: [[0, 0], [0, 50]] },
  ], [{ x: 0, z: 0, category: "stop" }]);
  const stops = routeJunctions([[-20, 1.6], [20, 1.6]], [0, 40], network.layout(), 2.3);
  const queue = new RouteJunctionQueue(stops);
  const junctionRequest = queue.request(stops[0].distance, 0, 1.2)!;
  const ego = { x: -6.3, z: 1.6, yaw: Math.PI / 2, radius: 0.9, halfSegment: 1.4, deck: 0 };
  network.setDensity(2);
  const [car] = network.actors.splice(0);
  network.step(1 / 60, { ...ego, junctionRequest });
  expect(queue.limit(junctionRequest)).toBe(Infinity);
  const edge = network.edges.find(e => e.a[1] === 50)!;
  const to = network.edges.find(e => e.b[0] === -40)!;
  Object.assign(car, {
    edge, planned: { from: edge, to }, model: "sedan", x: 1.6, z: 6.3,
    along: 43.7, yaw: 0, speed: 0, parked: false, stall: false,
  });
  network.actors.push(car);
  for (let i = 0; i < 240; i++) network.step(1 / 60, { ...ego, x: -4 });
  expect(car.z).toBeGreaterThan(6.2);
  for (let i = 0; i < 420; i++) network.step(1 / 60, { ...ego, x: 14 });
  expect(car.x).toBeLessThan(-5);
});

test("opposing queues clear both sides of a divided street without locking each other out", () => {
  const network = new TrafficNetwork([
    { id: "through", drive: true, lanes: 2, width: 6.4, points: [[-70, 0], [0, 0], [10, 0], [80, 0]] },
    { id: "near", drive: true, lanes: 2, points: [[0, -60], [0, 0]] },
    { id: "far", drive: true, lanes: 2, points: [[10, 0], [10, 60]] },
  ], []);
  network.setDensity(2);
  const [east, west] = network.actors;
  network.actors.splice(2);
  for (const [car, direction] of [[east, 1], [west, -1]] as const) {
    const edge = network.edges.find(e => e.dx === direction && e.length === 70 && (e.b[0] === 0 || e.b[0] === 10))!;
    const to = network.edges.find(e => e.from === edge.to && e.dx === direction)!;
    Object.assign(car, {
      edge, planned: { from: edge, to }, model: "sedan", along: edge.length - 8,
      x: edge.b[0] - direction * 8, z: direction * 1.6, yaw: direction * Math.PI / 2,
      speed: 3, laneOffset: 1.6, parked: false, stall: false,
    });
  }
  for (let i = 0; i < 18 * 60; i++) {
    for (const car of [east, west]) {
      if (car.edge.length !== 10) continue;
      const to = network.edges.find(e => e.from === car.edge.to && e.dx === car.edge.dx)!;
      car.planned = { from: car.edge, to };
    }
    network.step(1 / 60);
  }
  expect(east.x).toBeGreaterThan(15);
  expect(west.x).toBeLessThan(-5);
});

test("South University keeps the cross street open and serves the first car to stop", () => {
  const network = new TrafficNetwork([
    { id: "west", kind: "tertiary", drive: true, lanes: 2, points: [[-60, 0], [-11.52, 0], [0, 0]] },
    { id: "east", kind: "tertiary", drive: true, lanes: 2, points: [[0, 0], [9.45, 0], [60, 0]] },
    { id: "south", kind: "residential", drive: true, lanes: 2, points: [[0, 0], [0, 8.95], [0, 60]] },
  ], [{ x: 0, z: 0, category: "stop" }]);
  network.setDensity(2);
  const cars = network.actors.slice(0, 3);
  network.actors.splice(3);
  const arrivals = ["south", "west", "east"];
  const exits = ["west", "east", "south"];
  const stopped = new Set<number>();
  const entered: number[] = [];
  for (const [i, car] of cars.entries()) {
    const edge = network.edges.find((e) => e.source === arrivals[i] && !e.b[0] && !e.b[1])!;
    const to = network.edges.find((e) => e.source === exits[i] && !e.a[0] && !e.a[1])!;
    const d = 6.3 + i;
    Object.assign(car, {
      edge, id: 3 - i, model: "sedan", along: edge.length - d, speed: 0,
      yaw: Math.atan2(edge.dx, -edge.dz), planned: { from: edge, to },
      laneIndex: 0, laneGoal: 0, laneOffset: 1.6, parked: false, stall: false,
      x: -d * edge.dx - 1.6 * edge.dz, z: -d * edge.dz + 1.6 * edge.dx,
    });
  }
  let leastGap = Infinity;
  for (let tick = 0; tick < 20 * 60 && entered.length < 3; tick++) {
    network.step(1 / 60);
    for (const [i, car] of cars.entries()) {
      if (car.edge.source !== arrivals[i]) {
        if (!entered.includes(i)) entered.push(i);
      } else if (car.stopServed !== car.edge) {
        const front = car.edge.length - car.along - 4.55 / 2;
        leastGap = Math.min(leastGap, front);
        if (car.stopSeconds) stopped.add(i);
      }
    }
  }
  expect(leastGap).toBeGreaterThanOrEqual(3.9);
  expect(stopped.size).toBe(3);
  expect(entered).toEqual([0, 1, 2]);
});

test("a stopped queue beyond a junction holds the next car behind the stop line", () => {
  const network = new TrafficNetwork([
    { id: "main", drive: true, lanes: 2, points: [[-40, 0], [0, 0], [50, 0]] },
    { id: "side", drive: true, lanes: 2, points: [[0, 0], [0, 50]] },
  ], [{ x: 0, z: 0, category: "stop" }]);
  network.setDensity(2);
  const [car, queue] = network.actors;
  const edge = network.edges.find((e) => e.a[0] === -40)!;
  const to = network.edges.find((e) => e.b[0] === 50)!;
  Object.assign(car, {
    edge, planned: { from: edge, to }, model: "sedan", x: -10, z: 1.6, along: 30,
    yaw: Math.PI / 2, speed: 3, parked: false, stall: false,
  });
  Object.assign(queue, {
    edge: to, model: "sedan", x: 8.4, z: 1.6, along: 8.4,
    yaw: Math.PI / 2, speed: 0, parked: true, stall: true,
  });
  network.actors.splice(0, network.actors.length, car, queue);
  for (let i = 0; i < 360; i++) network.step(1 / 60);
  expect(car.x).toBeLessThanOrEqual(-6.2);
  network.actors.splice(1);
  for (let i = 0; i < 360; i++) network.step(1 / 60);
  expect(car.x).toBeGreaterThan(8);
});

test("route playback stops on its own approach and shares the stop with cross traffic", () => {
  const network = new TrafficNetwork([
    { id: "main", drive: true, lanes: 2, points: [[-40, 0], [0, 0], [50, 0]] },
    { id: "side", drive: true, lanes: 2, points: [[0, 0], [0, 50]] },
  ], [{ x: 0, z: 0, category: "stop" }]);
  const layout = network.layout();
  const stops = routeJunctions([[-20, 1.6], [20, 1.6]], [0, 40], layout, 2.3);
  expect(stops).toHaveLength(1);
  expect(stops[0].distance).toBeCloseTo(13.7);
  expect(routeJunctions([[-20, -1.6], [20, -1.6]], [0, 40], layout, 2.3)).toHaveLength(0);
  const queue = new RouteJunctionQueue(stops);
  const d = stops[0].distance;
  expect(queue.request(d - 4, 0, 5)).toBeUndefined();
  expect(queue.request(d, 1, 2)).toBeUndefined();
  expect(queue.request(d, 0, 0.8)).toBeUndefined();
  expect(queue.limit()).toBe(d);

  network.setDensity(2);
  const [car] = network.actors;
  network.actors.splice(1);
  const edge = network.edges.find((e) => e.a[1] === 50)!;
  const to = network.edges.find((e) => e.b[0] === -40)!;
  Object.assign(car, {
    edge, planned: { from: edge, to }, model: "sedan", x: 1.6, z: 6.3, along: 43.7,
    yaw: 0, speed: 0, parked: false, stall: false,
  });
  // The side street stopped before our car. It owns the turn until its tail clears.
  for (let i = 0; i < 61; i++) network.step(1 / 60);
  const ego = { x: -6.3, z: 1.6, yaw: Math.PI / 2, radius: 0.9, halfSegment: 1.4, deck: 0, stationary: true };
  const request = queue.request(d, 0, 0.15)!;
  network.step(1 / 60, { ...ego, junctionRequest: request });
  expect(request.held).toBe(true);
  expect(queue.limit(request)).toBe(d);
  let admitted = false;
  for (let i = 0; i < 600; i++) {
    const junctionRequest = queue.request(d, 0, 1 / 60)!;
    network.step(1 / 60, { ...ego, junctionRequest });
    if (queue.limit(junctionRequest) === Infinity) {
      admitted = true;
      break;
    }
  }
  expect(admitted).toBe(true);
  expect(car.x).toBeLessThan(-5);
  queue.seek(0);
  expect(queue.limit()).toBe(d);
  queue.seek(d + 1);
  expect(queue.limit()).toBe(Infinity);
});

test("a right turn follows a rounded path on the inside of the South University corner", () => {
  const network = new TrafficNetwork([
    { id: "main", drive: true, lanes: 2, points: [[-60, 0], [-11.52, 0], [0, 0], [60, 0]] },
    { id: "side", drive: true, lanes: 2, points: [[0, 0], [0, 8.95], [0, 60]] },
  ], [{ x: 0, z: 0, category: "stop" }]);
  network.setDensity(2);
  const [car] = network.actors;
  network.actors.splice(1);
  const edge = network.edges.find((e) => e.a[0] === -11.52 && e.b[0] === 0)!;
  const to = network.edges.find((e) => e.b[1] === 8.95 && e.a[1] === 0)!;
  Object.assign(car, {
    edge, planned: { from: edge, to }, model: "sedan", x: -7.5, z: 1.6, along: edge.length - 7.5,
    yaw: Math.PI / 2, speed: 0, laneOffset: 1.6, parked: false, stall: false,
  });
  let midpoint: XY | undefined;
  for (let tick = 0; tick < 600 && car.z < 7; tick++) {
    network.step(1 / 60);
    expect(car.x).toBeLessThan(-1.5);
    expect(car.z).toBeGreaterThan(1.5);
    if (!midpoint && car.edge === to) midpoint = [car.x, car.z];
  }
  expect(midpoint?.[0]).toBeLessThan(-1.8);
  expect(midpoint?.[1]).toBeGreaterThan(1.8);
  expect(car.z).toBeGreaterThanOrEqual(7);
});

test("uncontrolled approaches give a moving route car and cross traffic one shared turn", () => {
  const network = new TrafficNetwork([
    { id: "main", kind: "primary", drive: true, lanes: 2, points: [[-40, 0], [0, 0], [50, 0]] },
    { id: "side", drive: true, lanes: 2, points: [[0, 0], [0, 50]] },
  ], []);
  const queue = new RouteJunctionQueue(routeJunctions([[-20, 1.6], [20, 1.6]], [0, 40], network.layout(), 2.3));
  network.setDensity(2);
  const [car] = network.actors;
  network.actors.splice(1);
  const edge = network.edges.find((e) => e.a[1] === 50)!;
  const to = network.edges.find((e) => e.b[0] === -40)!;
  Object.assign(car, {
    edge, planned: { from: edge, to }, model: "sedan", x: 1.6, z: 10, along: 40,
    yaw: 0, speed: 3, parked: false, stall: false,
  });
  const blocked = queue.request(10, 6, 1 / 60, 22)!;
  expect(blocked.held).toBe(true);
  expect(queue.limit(blocked, 10)).toBeCloseTo(13.7);
  for (let tick = 0; tick < 120; tick++) {
    const distance = 10 + tick / 10;
    const junctionRequest = queue.request(distance, 6, 1 / 60);
    network.step(1 / 60, {
      x: distance - 20, z: 1.6, yaw: Math.PI / 2, radius: 0.9, halfSegment: 1.4, deck: 0, junctionRequest,
    });
    expect(queue.limit(junctionRequest, distance)).toBe(Infinity);
  }
  expect(car.z).toBeGreaterThan(6.2);
  for (let i = 0; i < 360; i++) network.step(1 / 60);
  expect(car.x).toBeLessThan(-5);
});

test("traffic keeps the current neighborhood without retaining earlier grids", () => {
  const network = new TrafficNetwork(
    [{ id: "street", drive: true, width: 8, points: [[-300, 0], [300, 0]] }],
    [],
  );
  network.setDensity(2);
  const seed = network.actors[0];
  expect(seed).toBeDefined();
  while (network.actors.length < 25)
    network.actors.push({ ...seed, id: network.actors.length });

  // A unique prototype lets V8 count only the actors in this test after GC.
  // Replace one member to invalidate the index without ticking gameplay.
  class TrackedActor {}
  for (let i = 0; i < 100; i++) {
    network.actors[0] = Object.assign(new TrackedActor(), seed, { x: i * 100 });
    network["neighborhoods"]();
  }
  const current = network["neighborhoods"]()!;
  expect(current.local[0]).toContain(network.actors[0]);
  expect(network["neighborhoods"]()).toBe(current);
  // Allow one temporary reference on the test runner's stack.
  expect(queryObjects(TrackedActor, { format: "count" })).toBeLessThanOrEqual(2);
  expect(network["neighborhoods"]()).toBe(current);
});

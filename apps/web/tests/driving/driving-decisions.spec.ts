import { expect, test } from "@playwright/test";
import { approachSpeed, classify, grip, stoppingDistance } from "../../src/features/realworld/driving-decisions";
import { positionInLane } from "../../src/features/realworld/ambient-lanes";
import { frame } from "../../src/features/realworld/geo";
import type { MobileActor } from "../../src/features/realworld/mobility-contact";
import { OfflineNetwork, type Street } from "../../src/features/realworld/offline-network";
import { sedan } from "../../src/features/realworld/player-vehicle";
import { routeTrafficBlocker } from "../../src/features/realworld/route-traffic";
import { TrafficNetwork } from "../../src/features/realworld/traffic-network";
import { RouteJunctionQueue, routeJunctions } from "../../src/features/realworld/route-junctions";

test("route playback matches the signal facing its own lane", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, points: [[-50, 0], [0, 0], [50, 0]] },
    { drive: true, lanes: 2, points: [[0, -50], [0, 0], [0, 50]] },
  ], [{ x: 0, z: 0, category: "traffic_signals" }]);
  const stops = routeJunctions([[-30, 1.6], [20, 1.6]], [0, 50], network.layout(), 2.3);
  expect(stops).toHaveLength(1);
  const queue = new RouteJunctionQueue(stops);
  expect(queue.nextDistance).toBeCloseTo(23.7);
  const held = (t: number, distance: number, blocker = Infinity) =>
    queue.request(distance, 6, 1 / 60, blocker, t)?.held;
  expect(held(30, 10)).toBe(true);
  expect(held(19, 10)).toBe(true);
  expect(held(19, 22)).toBe(false);
  expect(held(5, 10, 32)).toBe(true);
  expect(held(5, 10)).toBe(false);
});

test("seeded platoons brake for a stopped lead car at different population sizes", () => {
  // One road per ten vehicles. Measure only physics, excluding setup and assertions.
  for (const count of process.env.DRIVE_LOAD ? [10, 50, 100, 250, 500, 1000] : [50]) {
    const network = new TrafficNetwork(Array.from({ length: count / 10 }, (_, i) => ({
      drive: true, lanes: 2, points: [[0, i * 20], [500, i * 20]] as [number, number][],
    })), []);
    network.setDensity(2);
    const [template] = network.actors.splice(0);
    const roads = network.edges.filter(e => e.dx === 1);
    for (let i = 0; i < count; i++) {
      const edge = roads[Math.floor(i / 10)], x = 230 - 20 * (i % 10);
      network.actors.push({ ...template, id: i + 1, edge, model: "sedan", x, z: edge.a[1] + 1.6,
        yaw: Math.PI / 2, along: x, speed: i % 10 ? 11 : 0, laneOffset: 1.6,
        parked: i % 10 === 0, stall: false });
    }
    const times: number[] = [];
    let gap = Infinity, total = 0, emergency = 0, samples = 0;
    for (let tick = 0; tick < 420; tick++) {
      const start = performance.now();
      network.step(1 / 60);
      if (tick >= 60) times.push(performance.now() - start);
      for (let i = 1; i < count; i++) {
        if (i % 10 === 0) continue;
        const car = network.actors[i];
        const clearance = network.actors[i - 1].x - car.x - 4.55;
        gap = Math.min(gap, clearance);
        total += clearance;
        if ((car.acceleration ?? 0) < -5.01) emergency++;
        samples++;
      }
    }
    times.sort((a, b) => a - b);
    if (process.env.DRIVE_LOAD) console.log("Platoon", count, ...[times[180], times[342], gap, total / samples, emergency].map(n => n.toFixed(3)));
    expect(gap).toBeGreaterThan(0);
    expect(network.actors[1].speed).toBeLessThan(0.2);
  }
});

test("slippery roads and heavy vehicles need a longer braking horizon", () => {
  for (const speed of [0, 2, 10, 25]) {
    for (const brake of [3.5, 2.4, 2.4 * grip("snow")])
      expect(approachSpeed(stoppingDistance(speed, brake), brake)).toBeCloseTo(speed, 8);
  }
  expect(stoppingDistance(12, 2.4)).toBeGreaterThan(stoppingDistance(12, 3.5));
  expect(stoppingDistance(12, 3.5 * grip("rain"))).toBeGreaterThan(stoppingDistance(12, 3.5));
});

test("forecast crossing pedestrians, bikes and merging vehicles only on our deck and trajectory", () => {
  const local = frame([-83.74, 42.275]);
  const actor: MobileActor = { kind: "pedestrian", speed: 1.8, yaw: -Math.PI / 2,
    x: 3.5, z: -18, edge: { deck: 0 } };
  const sense = (...actors: MobileActor[]) => routeTrafficBlocker({
    route: { points: [local.toGeo(0, 0), local.toGeo(0, -100)], offsets: [0, 100],
      km: 0.1, seconds: 10, turns: [] },
    pose: { x: 0, y: 0, z: 0, yaw: 0 }, trailerYaw: 0, speed: 10, vehicle: sedan,
    actors, toLocal: local.toLocal, distance: 0, lookAhead: 40,
    terrain: () => 0, space: { contains: () => true, blocked: () => false, ground: () => 0 },
  });
  expect(sense(actor)).toBeLessThan(18);
  expect(sense({ ...actor, yaw: 0 })).toBe(Infinity);
  expect(sense({ ...actor, yaw: Math.PI / 2 })).toBe(Infinity);
  expect(sense({ ...actor, edge: { deck: 5 } })).toBe(Infinity);
  expect(sense({ ...actor, x: 0, speed: 0 }, actor)).toBeLessThan(18);
  const bike: MobileActor = { ...actor, category: "cyclist", dimensions: [1.8, 0.65, 1.7], x: 7, speed: 4 };
  expect(classify(bike)).toBe("cyclist");
  expect(sense(bike)).toBeLessThan(18);
  expect(sense({ ...actor, kind: "car", model: "suv", speed: 4, yaw: -0.4 })).toBeLessThan(18);
  expect(sense({ ...actor, kind: "car", model: "bus", parked: true, x: 0, speed: 0, yaw: 0 })).toBeLessThan(12);
  expect(sense()).toBe(Infinity);
});

test("road closure excludes a whole edge, preserves one-way rules and expires with the trip", () => {
  const { toGeo } = frame([-83.74, 42.275]);
  const a = toGeo(0, 0), b = toGeo(100, 0), c = toGeo(200, 0);
  const d = toGeo(150, 60), closure = toGeo(150, 0);
  const main: Street = ["Main", 1, [a, b, c]];
  const graph = new OfflineNetwork([main, ["Alternate", 1, [b, d, c]]]);
  expect(graph.route(a, c, closure).points).toEqual([a, b, d, c]);
  expect(graph.route(a, c).points).toEqual([a, b, c]);
  expect(() => new OfflineNetwork([main, ["Reverse", 1, [c, d, b]]]).route(a, c, closure))
    .toThrow(/No connected/);
});

test("a driver blocking the curb yields space to a walker even at 5 FPS", () => {
  const network = new TrafficNetwork([
    { drive: true, id: "street", lanes: 2, points: [[-60, 0], [60, 0]] },
    { drive: false, id: "walk", kind: "crossing", points: [[2.42, -15], [2.42, 15]] },
  ], []);
  network.setDensity(2);
  const [template] = network.actors.splice(0);
  const street = network.edges.find(e => e.dx === 1)!;
  const footway = network.edges.find(e => e.dz === 1 && !e.drive)!;
  const car = { ...template, id: 1, edge: street, along: 60, model: "sedan" as const,
    x: 0, z: 1.6, yaw: Math.PI / 2, speed: 0, parked: false, stall: false, laneOffset: 1.6 };
  const walker = { ...template, id: 2, edge: footway, along: 15.5, model: undefined,
    kind: "pedestrian" as const, x: 2.42, z: 0.5, yaw: Math.PI, speed: 1.4,
    crossingCommitted: true, parked: false, stall: false };
  network.actors.push(car, walker);
  let minX = 0, minGap = Infinity;
  for (let i = 0; i < 48; i++) {
    network.step(0.2);
    minX = Math.min(minX, car.x);
    minGap = Math.min(minGap, Math.hypot(Math.max(0, Math.abs(walker.x - car.x) - 1.365),
      walker.z - car.z) - 1.21);
  }
  expect(minGap).toBeGreaterThan(0);
  expect(minX).toBeLessThan(-0.5);
  expect(walker.z).toBeGreaterThan(5);
  expect(car.x).toBeGreaterThan(1);
});

test("a walker caught beside the front door can finish crossing while a queue makes space", () => {
  const network = new TrafficNetwork([
    { drive: true, id: "street", lanes: 2, width: 6.4, points: [[-60, 0], [60, 0]] },
    { drive: false, id: "walk", kind: "crossing", points: [[0.6, -15], [0.6, 15]] },
  ], []);
  network.setDensity(2);
  const [template] = network.actors.splice(0);
  const street = network.edges.find(e => e.dx === 1)!;
  const footway = network.edges.find(e => e.dz === 1 && !e.drive)!;
  const car = { ...template, id: 1, edge: street, along: 60, model: "sedan" as const,
    x: 0, z: 1.6, yaw: Math.PI / 2, speed: 0, parked: false, stall: false, laneOffset: 1.6 };
  const follower = { ...car, id: 3, along: 54, x: -6 };
  const walker = { ...template, id: 2, edge: footway, along: 15.36, model: undefined,
    kind: "pedestrian" as const, x: 0.6, z: 0.36, yaw: Math.PI, speed: 0,
    crossingCommitted: true, parked: false, stall: false };
  network.actors.push(car, follower, walker);
  let minGap = Infinity;
  for (let i = 0; i < 90; i++) {
    network.step(0.2);
    minGap = Math.min(minGap, car.x - follower.x - 4.55,
      Math.hypot(Math.max(0, Math.abs(walker.x - car.x) - 1.365), walker.z - car.z) - 1.21);
  }
  expect(minGap).toBeGreaterThan(0);
  expect(walker.z).toBeGreaterThan(5);
  expect(car.x).toBeGreaterThan(1);
});

test("opposite queues on a short link release their original boxes without cutting across lanes", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[-80, 0], [0, 0], [13.68, 0], [90, 0]] },
    { drive: true, lanes: 2, points: [[0, -50], [0, 0], [0, 50]] },
    { drive: true, lanes: 2, points: [[13.68, -50], [13.68, 0], [13.68, 50]] },
  ], []);
  network.setDensity(2);
  const [truck, sedan] = network.actors;
  network.actors.splice(2);
  for (const [car, direction, along, model] of [[truck, 1, 5.905, "truck"], [sedan, -1, 7.405, "sedan"]] as const) {
    const edge = network.edges.find(e => e.dx === direction && e.length === 13.68)!;
    const to = network.edges.find(e => e.from === edge.to && e.dx === direction)!;
    Object.assign(car, {
      edge, planned: { from: edge, to }, model, along, x: edge.a[0] + direction * along,
      z: direction * 1.6, yaw: direction * Math.PI / 2, speed: 0,
      laneOffset: 1.6, parked: false, stall: false,
    });
    // Simulate the live state at the instant both drivers need the other box.
    network["reservations"].set(edge.from, { id: car.id, until: 0.1, crossing: edge.a });
  }
  let separation = Infinity;
  for (let tick = 0; tick < 12 * 60; tick++) {
    network.step(1 / 60);
    separation = Math.min(separation, truck.z - sedan.z);
  }
  expect(separation).toBeGreaterThan(2.5);
  expect(sedan.x).toBeLessThan(-5);
  expect(truck.x).toBeGreaterThan(20);
});

test("a higher-priority driver with a blocked exit lets cross traffic claim the free box", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, points: [[-40, 0], [0, 0], [10, 0], [50, 0]] },
    { drive: true, lanes: 2, points: [[0, -40], [0, 0], [0, 40]] },
    { drive: true, lanes: 2, points: [[10, -40], [10, 0], [10, 40]] },
  ], []);
  network.setDensity(2);
  const [blocked, through] = network.actors;
  network.actors.splice(2);
  const entry = network.edges.find(e => e.a[0] === -40)!;
  const link = network.edges.find(e => e.from === entry.to && e.dx === 1)!;
  const side = network.edges.find(e => e.to === entry.to && e.dz === 1)!;
  const exit = network.edges.find(e => e.from === entry.to && e.dz === 1)!;
  for (const [actor, edge, to, priority] of [[blocked, entry, link, 3], [through, side, exit, 1]] as const) {
    edge.priority = priority;
    Object.assign(actor, { edge, model: "sedan", along: edge.length - 6.275,
      laneOffset: 1.6, yaw: Math.atan2(edge.dx, -edge.dz), speed: 0, parked: false,
      stall: false, planned: { from: edge, to } });
    network["position"](actor);
  }
  const claims = network["reservations"];
  claims.set(link.to, { id: 999, until: 4 });
  network.step(1 / 60);
  expect(claims.get(entry.to)?.id).toBe(through.id);
  expect(claims.get(link.to)?.id).toBe(999);
});

test("streaming a new local origin preserves the active turn but drops absent claimants", () => {
  function scene(offset: number) {
    const network = new TrafficNetwork([
      { drive: true, lanes: 2, points: [[offset - 80, 0], [offset, 0], [offset + 80, 0]] },
      { drive: true, lanes: 2, points: [[offset, -80], [offset, 0], [offset, 80]] },
    ], []);
    network.setDensity(2);
    return network;
  }
  const prior = scene(0), next = scene(30);
  const car = prior.actors[0];
  prior.actors.splice(1);
  const edge = prior.edges.find(e => e.a[0] === 0 && e.dx === 1)!;
  Object.assign(car, { edge, along: 1, x: 1, z: 1.6, laneOffset: 1.6, speed: 0,
    yaw: Math.PI / 2, parked: false, stall: false,
    givingWay: { x: 4, z: 5, until: 5, target: 0.5 } });
  prior["reservations"].set(edge.from, { id: car.id, until: 2, crossing: edge.a });
  prior["reservations"].set(edge.to, { id: 999, until: 3, crossing: edge.b });
  next.continueFrom(prior, (x, z) => [x + 30, z]);
  const moved = next.actors.find(a => a.id === car.id)!;
  expect(next["reservations"].size).toBe(1);
  expect(next["reservations"].get(moved.edge.from)).toEqual({ id: car.id, until: 2, crossing: [30, 0] });
  expect(moved.givingWay?.x).toBe(34);
  expect(car.givingWay?.x).toBe(4);
});

test("a narrow median shares both conflict points with a turning player", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, points: [[0, -50], [0, 0], [0, 1.95], [0, 50]] },
    { drive: true, lanes: 1, oneway: true, points: [[40, 0], [0, 0], [-40, 0]] },
    { drive: true, lanes: 1, oneway: true, points: [[-40, 1.95], [0, 1.95], [40, 1.95]] },
  ], []);
  const link = network.edges.find(e => e.dz < 0 && e.length === 1.95)!;
  const junctionRequest = { node: link.from, point: link.a, distance: 0, front: 2.3,
    stop: false, priority: 2, held: false, score: 1 };
  const ego = { x: -6, z: 1.95, yaw: Math.PI / 2, radius: 0.9, halfSegment: 1.4, deck: 0, junctionRequest };
  const claims = network["reservations"];
  claims.set(link.to, { id: 100, until: 0.2 });
  network.step(1 / 60, ego);
  expect(junctionRequest.held).toBe(true);
  expect(claims.has(link.from)).toBe(false);
  network.step(0.3, ego);
  expect(junctionRequest.held).toBe(false);
  expect(claims.get(link.from)?.id).toBe(-1);
  expect(claims.get(link.to)?.id).toBe(-1);
});

test("a truck does not swerve across the queue on a two-metre connector", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[0, -50], [0, 0], [0, 2], [0, 50]] },
  ], []);
  const edge = network.edges.find(e => e.dz === 1 && e.length === 2)!;
  const truck = { id: 1, edge, x: 0, z: 0, speed: 2, along: 0, stall: false };
  for (const along of [0, 0.5, 1, 1.5, 2]) {
    truck.along = along;
    positionInLane(truck, [0, 0], [-1, 0]);
    expect(truck.x).toBeCloseTo(-0.8 * along);
    expect(truck.z).toBeCloseTo(along);
  }
});

test("a turning truck can clear the next stop queue across a divided street", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[0, -50], [0, 0], [0, 1.95], [0, 50]] },
    { drive: true, oneway: true, lanes: 1, points: [[40, 0], [0, 0], [-40, 0]] },
    { drive: true, oneway: true, lanes: 1, points: [[-40, 1.95], [0, 1.95], [40, 1.95]] },
  ], []);
  network.setDensity(2);
  const [truck, suv] = network.actors;
  network.actors.splice(2);
  const edge = network.edges.find(e => e.dz === 1 && e.length === 1.95)!;
  const onward = network.edges.find(e => e.from === edge.to && e.dz === 1)!;
  const queue = network.edges.find(e => e.dx === 1 && e.to === edge.to)!;
  Object.assign(truck, { edge, model: "truck", along: 0, x: 0, z: 0, yaw: -Math.PI / 2,
    laneOffset: 1.6, speed: 2, parked: false, stall: false, laneEntrance: undefined,
    planned: { from: edge, to: onward } });
  Object.assign(suv, { edge: queue, model: "suv", along: queue.length - 6.8, x: -6.8, z: 1.95,
    laneOffset: 0, speed: 0, yaw: Math.PI / 2, parked: true, stall: false });
  network["reservations"].set(edge.to, { id: truck.id, until: 4 });
  for (let i = 0; i < 6 * 60; i++) {
    network.step(1 / 60);
    if (truck.edge === edge) expect(Math.abs(truck.x)).toBeLessThan(0.7);
  }
  expect(truck.z).toBeGreaterThan(10);
});

test("a red light queues before the near crosswalk on both sides of a saved-scene reload", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[-80, 0], [0, 0], [80, 0]] },
    { drive: true, lanes: 2, points: [[0, -50], [0, 0], [0, 50]] },
    { drive: false, kind: "crossing", width: 2.6, points: [[-8, -7], [-8, 7]] },
  ], [{ x: 0, z: 0, category: "traffic_signals" }]);
  for (const streets of [network, new TrafficNetwork([], [], [], [], undefined, network.layout())]) {
    const stops = routeJunctions([[-30, 1.6], [20, 1.6]], [0, 50], streets.layout(), 2.275);
    const queue = new RouteJunctionQueue(stops);
    expect(queue.nextDistance + 2.275).toBeLessThan(22 - 1.3);
    streets.setDensity(2);
    streets.setSeconds(26);
    const car = streets.actors[0];
    streets.actors.splice(1);
    const edge = streets.edges.find(e => e.drive && e.dx === 1 && e.a[0] === -80)!;
    Object.assign(car, { edge, model: "sedan", x: -30, z: 1.6, yaw: Math.PI / 2,
      along: 50, laneOffset: 1.6, speed: 8, parked: false, stall: false });
    for (let i = 0; i < 60; i++) streets.step(0.2);
    expect(car.x + 2.275).toBeLessThan(-9.3);
    expect(car.x).toBeCloseTo(queue.nextDistance - 30, 1);
    expect(car.speed).toBeLessThan(0.1);
  }
});

test("a right turn into a short two-way exit stays on the near side of the centreline", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[-40, 0], [0, 0], [6.02, 0], [40, 0]] },
    { drive: true, lanes: 2, width: 6.4, points: [[0, -40], [0, 0], [0, 9.2], [0, 40]] },
  ], []);
  network.setDensity(2);
  const [pickup] = network.actors;
  network.actors.splice(1);
  const entry = network.edges.find(e => e.a[1] === 9.2 && e.dz === -1)!;
  const exit = network.edges.find(e => e.a[0] === 0 && e.b[0] === 6.02)!;
  Object.assign(pickup, { edge: entry, model: "pickup", along: entry.length - 3,
    speed: 2, laneOffset: 1.6, yaw: 0, parked: false, stall: false, planned: { from: entry, to: exit } });
  network["position"](pickup);
  network["reservations"].set(entry.to, { id: pickup.id, until: 5 });
  for (let i = 0; i < 240; i++) {
    network.step(1 / 60);
    expect(pickup.z).toBeGreaterThan(1.4);
  }
  expect(pickup.x).toBeGreaterThan(6);
});

test("a van joining the main road at a shallow angle retains its receiving lane beside an opposing queue", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[-40, 0], [0, 0], [6, -0.3], [40, -1.7]] },
    { drive: true, lanes: 2, width: 6.4, points: [[-3.9, -3.2], [0, 0], [0, 30]] },
  ], []);
  network.setDensity(2);
  const [van, queue] = network.actors;
  network.actors.splice(2);
  const feeder = network.edges.find(e => e.a[0] === -3.9)!;
  const exit = network.edges.find(e => e.a[0] === 0 && e.b[0] === 6)!;
  const west = network.edges.find(e => e.from === exit.to && e.to === exit.from)!;
  Object.assign(van, { edge: exit, model: "van", along: 0.15, speed: 1, laneOffset: 1.6,
    previousApproach: feeder, laneEntrance: network["junctionLaneJoint"](feeder, exit),
    yaw: Math.atan2(feeder.dx, -feeder.dz), parked: false, stall: false,
    planned: { from: exit, to: network.edges.find(e => e.from === exit.to && e.b[0] === 40) } });
  Object.assign(queue, { edge: west, model: "sedan", along: west.length - 3.2, laneOffset: 1.6,
    speed: 0, parked: true, stall: false, yaw: -Math.PI / 2,
    planned: { from: west, to: network.edges.find(e => e.from === exit.from && e.b[0] === -40) } });
  for (const actor of network.actors) network["position"](actor);
  network["reservations"].set(feeder.to, { id: van.id, until: 4 });
  for (let i = 0; i < 6 * 60; i++) {
    network.step(1 / 60);
    if (van.edge === exit) expect(van.z - queue.z).toBeGreaterThan(2.5);
  }
  expect(van.x).toBeGreaterThan(7);
});

test("a pickup one segment before an angled junction leaves the through car room", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[30, 0], [0, 0], [-14.6, 0.3], [-60, 1]] },
    { drive: true, lanes: 2, width: 6.4, points: [[-20, -20], [-6.1, -6.1], [-3.9, -3.2], [0, 0], [0, 40]] },
  ], []);
  network.setDensity(2);
  const [owner, pickup] = network.actors;
  network.actors.splice(2);
  const west = network.edges.find(e => e.a[0] === 0 && e.b[0] === -14.6)!;
  const feeder = network.edges.find(e => e.a[0] === -6.1 && e.b[0] === -3.9)!;
  const next = network.edges.find(e => e.from === feeder.to && e.to === west.from)!;
  Object.assign(owner, { edge: west, model: "sedan", along: 1.8, x: -1.83, z: -1.56,
    laneEntrance: { normal: [0, -1] }, laneOffset: 1.6, yaw: -Math.PI / 2,
    speed: 0, parked: false, stall: false, planned: undefined });
  Object.assign(pickup, { edge: feeder,
    previousApproach: network.edges.find(e => e.a[0] === -20 && e.to === feeder.from), model: "pickup", along: feeder.length - 1.5,
    x: -6.08, z: -3.43, yaw: 2.5, laneOffset: 1.6, speed: 0,
    parked: false, stall: false, planned: { from: feeder, to: next } });
  network["reservations"].set(west.from, { id: owner.id, until: 1, crossing: west.a });
  let least = pickup.along;
  for (let i = 0; i < 12 * 60; i++) {
    network.step(1 / 60);
    if (pickup.edge === feeder) least = Math.min(least, pickup.along);
  }
  expect(least).toBeLessThan(feeder.length - 1.9);
  expect(owner.x).toBeLessThan(-10);
});

test("a queued van can make space on its own incoming lane across a shape vertex", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[30, 0], [0, 0], [-14.6, 0.3], [-60, 1]] },
    { drive: true, lanes: 2, width: 6.4, points: [[-9, -40], [-7.7, -10.4], [-7.4, -8.6], [-6.1, -6.1], [-3.9, -3.2], [0, 0], [0, 40]] },
  ], []);
  network.setDensity(2);
  const [owner, pickup, van] = network.actors;
  network.actors.splice(3);
  const west = network.edges.find(e => e.a[0] === 0 && e.b[0] === -14.6)!;
  const lane = network.edges.filter(e => e.dz > 0.4 && e.a[0] < 0);
  const [prior, stem, bend, feeder, next] = lane;
  for (const [car, edge, along, model] of [
    [owner, west, 1.8, "sedan"], [pickup, feeder, 1.3, "pickup"], [van, stem, 0, "van"],
  ] as const) {
    Object.assign(car, { edge, model, along, laneOffset: 1.6, yaw: Math.atan2(edge.dx, -edge.dz),
      speed: 0, parked: false, stall: false, planned: undefined });
  }
  pickup.previousApproach = bend;
  pickup.planned = { from: feeder, to: next };
  van.previousApproach = prior;
  van.planned = { from: stem, to: bend };
  for (const car of network.actors) network["position"](car);
  network["reservations"].set(west.from, { id: owner.id, until: 1, crossing: west.a });
  const start = van.z;
  let retreat = 0;
  for (let i = 0; i < 16 * 60; i++) {
    network.step(1 / 60);
    retreat = Math.max(retreat, start - van.z);
  }
  expect(retreat).toBeGreaterThan(0.1);
  expect(owner.x).toBeLessThan(-10);
});

test("pedestrians wait at the curb when a stopped pickup spans a signalized crossing", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, width: 6.4, points: [[-60, 0], [60, 0]] },
    { drive: false, kind: "crossing", crossingSignal: true, points: [[0, -9], [0, 9]] },
  ], []);
  network.setDensity(2);
  network.setSeconds(24);
  const [template] = network.actors.splice(0);
  const street = network.edges.find(e => e.dx === 1)!;
  const footway = network.edges.find(e => e.dz === 1 && !e.drive)!;
  const pickup = { ...template, edge: street, id: 1, model: "pickup" as const, speed: 0,
    along: 60, x: 0, z: 1.6, yaw: Math.PI / 2, parked: true };
  const walker = { ...template, edge: footway, id: 2, kind: "pedestrian" as const, model: undefined,
    along: 0, speed: 0, x: 0, z: -9, yaw: Math.PI, parked: false, crossingCommitted: false };
  network.actors.push(pickup, walker);
  for (let i = 0; i < 15; i++) network.step(0.2);
  expect(walker.along).toBe(0);
  network.actors.shift();
  for (let i = 0; i < 25; i++) network.step(0.2);
  expect(walker.along).toBeGreaterThan(4);
});

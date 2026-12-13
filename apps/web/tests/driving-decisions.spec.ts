import { expect, test } from "@playwright/test";
import { TrafficNetwork } from "../src/features/realworld/traffic-network";
import { RouteJunctionQueue, routeJunctions } from "../src/features/realworld/route-junctions";

test("route playback matches the signal facing its own lane", () => {
  const network = new TrafficNetwork([
    { drive: true, lanes: 2, points: [[-50, 0], [0, 0], [50, 0]] },
    { drive: true, lanes: 2, points: [[0, -50], [0, 0], [0, 50]] },
  ], [{ x: 0, z: 0, category: "traffic_signals" }]);
  const stops = routeJunctions([[-30, 1.6], [20, 1.6]], [0, 50], network.layout(), 2.3);
  expect(stops).toHaveLength(1);
  expect(new RouteJunctionQueue(stops).nextDistance).toBeCloseTo(23.7);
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

import { test, expect } from "@playwright/test";
import type { ParkingArea, Road } from "../../src/features/realworld/geometry";
import { TrafficNetwork } from "../../src/features/realworld/traffic-network";
import {
  parkingSites,
  expandSidewalks,
} from "../../src/features/realworld/population-sites";
import { defaultPopulation, seed } from "../../src/features/realworld/population";
import {
  PopulationIndex,
  type PopulationCandidate,
} from "../../src/features/realworld/population-index";
import { Physics } from "../../src/features/realworld/physics";

const physics = new Physics([]);
const roads: Road[] = Array.from({ length: 10 }, (_, i) => ({
  id: "street" + i,
  drive: true,
  kind: i % 2 ? "primary" : "residential",
  lanes: 2,
  width: 9.5,
  sidewalk: "both",
  aadt: i % 2 ? 12500 : undefined,
  points: [
    [-160, i * 18],
    [0, i * 18],
    [160, i * 18],
  ],
}));
const setup = (hour: number) => {
  const n = new TrafficNetwork(roads, []);
  n.setPopulation({ ...defaultPopulation, radius: 330 }, hour);
  return n;
};

test("local traffic sampling matches a full scan across cell boundaries and long approaches", () => {
  const network = new TrafficNetwork(
    [
      ...roads,
      {
        drive: true,
        id: "long",
        points: [
          [-1200, -40],
          [1300, -40],
        ],
      },
      {
        drive: true,
        id: "remote",
        points: [
          [4000, 0],
          [4300, 0],
        ],
      },
    ],
    [],
  );
  const sites = [-421, -420, -100, 0, 100, 420, 421, 4000].map((x) => ({
    id: "stall" + x,
    x,
    z: 0,
    dx: 1,
    dz: 0,
    deck: 0,
    source: "tagged curb" as const,
  }));
  const { edges } = network;
  const index = new PopulationIndex(edges, sites, () => true);
  for (const [x, z, radius] of [
    [0, 0, 420],
    [-100, -40, 100],
    [150, 40, 700],
  ]) {
    const nearby = index.nearby(x, z, radius);
    expect(nearby.edges.length).toBeLessThan(edges.length);
    expect(nearby.sites).toEqual(
      sites
        .filter((s) => Math.hypot(s.x - x, s.z - z) <= radius)
        .sort((a, b) => seed(a.id) - seed(b.id)),
    );
    const actual: PopulationCandidate[] = [],
      expected: PopulationCandidate[] = [];
    for (const id of nearby.edges) index.addSlots(id, x, z, radius, 1, actual);
    for (const edge of edges) {
      if (edge.length < (edge.drive ? 4 : 2)) continue;
      const count = Math.max(
        1,
        Math.min(24, Math.floor(edge.length / (edge.drive ? 25 : 15))),
      );
      for (let slot = 0; slot < count; slot++) {
        const token = edge.sequence + "/" + slot;
        const along =
          (edge.length * (slot + 0.25 + 0.5 * seed(token + "s"))) / count;
        const distance = Math.hypot(
          edge.a[0] + edge.dx * along - x,
          edge.a[1] + edge.dz * along - z,
        );
        if (distance > radius) continue;
        const weight = 1 / (1 + 4 * (distance / radius) ** 2);
        const score = -Math.log(0.0001 + 0.9999 * seed(token + "d")) / weight;
        expected.push({ edge, slot, along, distance, score });
      }
    }
    expect(actual.some((c) => c.edge.source === "long")).toBe(true);
    expect(actual).toEqual(expected);
  }
});

test("cached neighbors follow cell crossings and replacements even when the actor count stays fixed", () => {
  const network = setup(12);
  expect(network.actors.length).toBeGreaterThan(24);
  const first = network.actors[0];
  const index = network["neighborhoods"]()!;
  expect(index.at(first.x, first.z)).toContain(first);
  first.x += 160;
  const moved = network["neighborhoods"]()!;
  expect(moved.at(first.x - 160, first.z)).not.toContain(first);
  expect(moved.local[0]).toContain(first);
  const replacement = { ...first };
  network.actors[0] = replacement;
  const current = network["neighborhoods"]()!;
  expect(current.local[0]).toContain(replacement);
  expect(current.local[0]).not.toContain(first);
  expect(network["neighborhoods"]()).toBe(current);
});

test("regional demand respects scenario caps, activity profile and mapped density", () => {
  const noon = setup(12),
    night = setup(2),
    replica = setup(12);
  expect(noon.summary.moving).toBeGreaterThan(night.summary.moving);
  expect(noon.summary.people).toBeGreaterThan(night.summary.people);
  expect(noon.summary.matchedRoads).toBe(5);
  expect(noon.summary.classes.length).toBeGreaterThan(3);
  expect(noon.actors.map((a) => [a.x, a.z, a.model])).toEqual(
    replica.actors.map((a) => [a.x, a.z, a.model]),
  );
  noon.setPopulation(
    { ...defaultPopulation, maxVehicles: 4, maxPeople: 3 },
    12,
  );
  expect(noon.summary.moving + noon.summary.parked).toBeLessThanOrEqual(4);
  expect(noon.summary.people).toBeLessThanOrEqual(3);
  noon.setPopulation({ ...defaultPopulation }, 12, 9000, 5000);
  expect(noon.actors).toHaveLength(0);
  noon.setPopulation({ ...defaultPopulation, enabled: false }, 12);
  noon.step(0.5);
  expect(noon.seconds).toBeCloseTo(0.5);
});

test("parking bodies clear holes, access aisles and unmarked or undersized curbs", () => {
  const area: ParkingArea = {
    id: "lot",
    rings: [
      [
        [0, 0],
        [100, 0],
        [100, 70],
        [0, 70],
      ],
      [
        [30, 20],
        [60, 20],
        [60, 50],
        [30, 50],
      ],
    ],
  };
  const aisle: Road = {
    id: "aisle",
    drive: true,
    kind: "service",
    width: 6,
    points: [
      [12, 0],
      [12, 70],
    ],
  };
  const curb: Road = {
    id: "curb",
    drive: true,
    kind: "tertiary",
    width: 10,
    lanes: 2,
    parkingSide: "right",
    points: [
      [-150, 0],
      [-60, 0],
    ],
  };
  const result = parkingSites(
    [area],
    [
      aisle,
      curb,
      {
        ...curb,
        id: "absent",
        parkingSide: undefined,
        points: [
          [-150, 24],
          [-60, 24],
        ],
      },
      {
        ...curb,
        id: "narrow",
        width: 5,
        points: [
          [-150, 46],
          [-60, 46],
        ],
      },
    ],
    physics,
  );
  expect(result.some((s) => s.source === "tagged curb")).toBe(true);
  expect(result.some((s) => s.source === "parking area")).toBe(true);
  expect(
    result.some((s) => s.id.startsWith("narrow") || s.id.startsWith("absent")),
  ).toBe(false);
  for (const p of result.filter((s) => s.source === "parking area")) {
    expect(p.x).toBeGreaterThan(1.2);
    expect(p.z).toBeGreaterThan(2.9);
    expect(Math.abs(p.x - 12)).toBeGreaterThanOrEqual(5.9);
    expect(p.x > 28.7 && p.x < 61.3 && p.z > 17.1 && p.z < 52.9).toBe(false);
  }
  const n = new TrafficNetwork([aisle, curb], [], [area]);
  n.setPopulation({ ...defaultPopulation, vehicles: 0, pedestrians: 0 }, 12);
  expect(n.summary.parked).toBeGreaterThan(0);
  const poses = n.actors.map((a) => [a.x, a.z, a.yaw]);
  for (let i = 0; i < 30; i++) n.step(0.1);
  expect(n.actors.map((a) => [a.x, a.z, a.yaw])).toEqual(poses);
});

test("tagged sidewalks respect actual mapped sidewalks, barriers, closures and freeway restrictions", () => {
  const street: Road = {
    id: "s",
    drive: true,
    points: [
      [0, 0],
      [65, 0],
    ],
    sidewalk: "both",
    width: 7,
    kind: "residential",
  };
  const existing: Road = {
    drive: false,
    kind: "footway",
    points: [
      [0, 4.7],
      [65, 4.7],
    ],
  };
  const derived = expandSidewalks([street, existing], physics);
  expect(derived).toHaveLength(1);
  expect(derived[0].points[0][1]).toBeLessThan(0);
  expect(
    expandSidewalks(
      [
        { ...street, kind: "motorway" },
        { ...street, ambientClosed: true },
      ],
      physics,
    ),
  ).toHaveLength(0);
  const wall = new Physics([
    {
      rings: [
        [
          [8, -10],
          [14, -10],
          [14, 10],
          [8, 10],
        ],
      ],
      bottom: 0,
      top: 20,
    },
  ]);
  expect(expandSidewalks([street], wall)).toHaveLength(0);
  const n = new TrafficNetwork([{ ...street, ambientClosed: true }], []);
  expect(n.edges).toHaveLength(0);
});

test("pedestrians use connected paths to mapped destinations and dwell on arrival", () => {
  const walk: Road = {
    id: "walk",
    drive: false,
    kind: "footway",
    points: [
      [0, 0],
      [20, 0],
      [40, 0],
      [60, 0],
      [80, 0],
      [100, 0],
      [120, 0],
    ],
  };
  const n = new TrafficNetwork(
    [walk],
    [
      { x: 1, z: 0, category: "entrance" },
      { x: 119, z: 1, category: "library" },
    ],
  );
  n.setPopulation(
    { ...defaultPopulation, vehicles: 0, pedestrians: 2, maxPeople: 1 },
    12,
  );
  const person = n.actors[0];
  expect(person.destination).toMatch(/library|entrance/);
  let dwelled = false;
  for (let i = 0; i < 1900; i++) {
    n.step(0.1);
    if ((person.walk?.dwell ?? 0) > 0) {
      dwelled = true;
      break;
    }
  }
  expect(dwelled).toBe(true);
  expect([0, 120]).toContain(Math.round(person.x));
});

test("fixed tick poses and persistent identifiers survive frame rate and stream origin changes", () => {
  const a = setup(12),
    b = setup(12);
  for (let i = 0; i < 60; i++) a.step(1 / 60);
  for (let i = 0; i < 144; i++) b.step(1 / 144);
  expect(a.actors.map((v) => [v.id, v.x, v.z, v.priorX, v.priorZ])).toEqual(
    b.actors.map((v) => [v.id, v.x, v.z, v.priorX, v.priorZ]),
  );
  const shifted = new TrafficNetwork(
    roads.map((r) => ({
      ...r,
      points: r.points.map(([x, z]) => [x - 32, z + 4]),
    })),
    [],
  );
  shifted.setPopulation({ ...defaultPopulation, radius: 330 }, 12, -32, 4);
  shifted.continueFrom(a, (x, z) => [x - 32, z + 4]);
  const first = shifted.actors.find((v) => v.id === a.actors[0].id)!;
  expect(first.x).toBeCloseTo(a.actors[0].x - 32, 6);
  expect(first.priorZ).toBeCloseTo(a.actors[0].priorZ + 4, 6);
});

test("a mapped stop requires a complete dwell and releases the queued vehicle", () => {
  const n = new TrafficNetwork(
    [
      {
        id: "road",
        drive: true,
        oneway: 1,
        points: [
          [0, 0],
          [60, 0],
          [130, 0],
        ],
      },
    ],
    [{ x: 60, z: 0, category: "stop sign" }],
  );
  n.setDensity(1);
  const a = n.actors.find((v) => v.edge.a[0] === 0)!;
  n.actors.splice(0, n.actors.length, a);
  let stopped = 0;
  for (let i = 0; i < 1800; i++) {
    n.step(1 / 60);
    if (a.x > 55 && a.x < 60 && a.speed < 0.1) stopped++;
  }
  expect(stopped).toBeGreaterThan(40);
  expect(a.x).toBeGreaterThan(95);
});

test("measured zero commercial counts, missing counts and passenger travel have distinct behaviour", () => {
  const n = new TrafficNetwork(
    roads.slice(0, 3).map((r, i) => ({
      ...r,
      kind: "primary",
      aadt: 1000,
      commercial: i === 0 ? 0 : i === 1 ? 120 : undefined,
    })),
    [],
  );
  for (const [index, expected] of [
    [0, 0],
    [1, 0.12],
    [2, 0.09],
  ])
    expect(
      n.edges.find((e) => e.source === "street" + index && e.drive)?.freight,
    ).toBe(expected);
  n.setSeconds(17.99);
  n.setPopulation({ ...defaultPopulation, enabled: false }, 12);
  n.step(0.2);
  expect(n.seconds).toBeCloseTo(18.19);
  n.setPopulation(defaultPopulation, 17);
  expect(n.summary.moving).toBeGreaterThan(0);
  n.setPopulation({ ...defaultPopulation, enabled: false }, 12);
  expect(n.actors).toHaveLength(0);
  n.setPopulation(
    { ...defaultPopulation, day: "weekend", vehicles: 2, pedestrians: 2 },
    12,
  );
  expect(n.actors.some((a) => a.kind === "car")).toBe(true);
});

test("walkers observe the pedestrian phase and clear a split crossing after entry", () => {
  const n = new TrafficNetwork(
    [
      {
        drive: false,
        kind: "crossing",
        points: [
          [0, 0],
          [0, 5],
          [0, 10],
          [0, 18],
        ],
      },
    ],
    [{ x: 0, z: 1, category: "traffic signals" }],
  );
  n.setDensity(1);
  const walker = n.actors[0];
  const edges = n.edges.filter((e) => e.b[1] > e.a[1]);
  Object.assign(walker, {
    edge: edges[0],
    along: 0,
    x: 0,
    z: 0,
    crossingCommitted: false,
    speed: 0,
    walk: { path: edges, index: 0, dwell: 0 },
  });
  n.actors.splice(0, n.actors.length, walker);
  n.setSeconds(0);
  for (let i = 0; i < 20; i++) n.step(0.1);
  expect(walker.z).toBe(0);
  n.setSeconds(24);
  for (let i = 0; i < 26; i++) n.step(0.1);
  expect(walker.z).toBeGreaterThan(1);
  expect(walker.crossingCommitted).toBe(true);
  n.setSeconds(1);
  for (let i = 0; i < 170; i++) n.step(0.1);
  expect(walker.z).toBeGreaterThan(14);
});

test("conflicting approaches queue at a junction and clear the shared conflict area", () => {
  const n = new TrafficNetwork(
    [
      {
        drive: true,
        oneway: 1,
        kind: "primary",
        points: [
          [-60, 0],
          [0, 0],
          [65, 0],
        ],
      },
      {
        drive: true,
        oneway: 1,
        kind: "tertiary",
        points: [
          [0, -60],
          [0, 0],
          [0, 65],
        ],
      },
    ],
    [],
  );
  n.setDensity(2);
  const [east, south] = [
    n.actors.find((a) => a.edge.a[0] === -60)!,
    n.actors.find((a) => a.edge.a[1] === -60)!,
  ];
  for (const a of [east, south])
    Object.assign(a, {
      along: 43,
      x: a.edge.a[0] + a.edge.dx * 43,
      z: a.edge.a[1] + a.edge.dz * 43,
      speed: 4,
    });
  n.actors.splice(0, n.actors.length, east, south);
  let simultaneous = false;
  for (let i = 0; i < 1300; i++) {
    n.step(1 / 60);
    if ([east, south].every((a) => Math.hypot(a.x, a.z) < 2.6))
      simultaneous = true;
  }
  expect(simultaneous).toBe(false);
  expect(east.distance).toBeGreaterThan(20);
  expect(south.distance).toBeGreaterThan(20);
});

test("completed trips retire and replacement identities enter from distant eligible roads", () => {
  const route: Road = {
    id: "road",
    drive: true,
    oneway: 1,
    points: [
      [-210, 0],
      [-140, 0],
      [-55, 0],
      [0, 0],
      [70, 0],
      [170, 0],
      [250, 0],
    ],
  };
  const n = new TrafficNetwork([route], []);
  n.setPopulation(
    { ...defaultPopulation, vehicles: 2, maxVehicles: 2, radius: 290 },
    12,
  );
  const ids = new Set(n.actors.map((a) => a.id));
  for (let i = 0; i < 1250; i++) n.step(0.1);
  expect(n.actors.some((a) => !ids.has(a.id))).toBe(true);
  expect(n.actors.some((a) => !a.parked && a.speed > 0)).toBe(true);
});

test("tagged curb candidates leave mapped driveways and crosswalks clear", () => {
  const curb: Road = {
    id: "curb",
    drive: true,
    kind: "tertiary",
    width: 10,
    lanes: 2,
    parkingSide: "right",
    points: [
      [0, 0],
      [140, 0],
    ],
  };
  const driveway: Road = {
    id: "access",
    drive: true,
    kind: "service",
    width: 4,
    points: [
      [33, 0],
      [33, 16],
    ],
  };
  const crosswalk: Road = {
    id: "walk",
    drive: false,
    kind: "crossing",
    width: 3,
    points: [
      [81, -9],
      [81, 10],
    ],
  };
  const candidates = parkingSites([], [curb, driveway, crosswalk], physics);
  expect(candidates.length).toBeGreaterThan(4);
  expect(
    candidates.every((s) => Math.abs(s.x - 33) > 4.5 && Math.abs(s.x - 81) > 4),
  ).toBe(true);
});

test("ambient actors stop before footprint penetration and use terrain-relative overhead clearance", () => {
  const road: Road = {
    id: "a",
    drive: true,
    kind: "residential",
    oneway: 1,
    points: [
      [-120, 0],
      [120, 0],
    ],
  };
  const obstacle = {
    rings: [
      [
        [41, -6],
        [54, -6],
        [54, 6],
        [41, 6],
      ],
    ] as [number, number][][],
    bottom: 9,
    top: 22,
  };
  const roadAt = (floor: number) => {
    const n = new TrafficNetwork([road], [], [], [obstacle], () => floor);
    n.setDensity(1);
    return n;
  };
  const under = roadAt(4),
    blocked = roadAt(10);
  for (let i = 0; i < 2000; i++) {
    under.step(1 / 60);
    blocked.step(1 / 60);
  }
  expect(under.actors[0].x).toBeGreaterThan(56);
  expect(blocked.actors[0].x).toBeGreaterThan(36);
  expect(blocked.actors[0].x).toBeLessThan(39);
  expect(blocked.actors[0].speed).toBe(0);
});

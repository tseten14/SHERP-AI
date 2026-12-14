import { expect, test } from "@playwright/test";
import { distance, sample } from "../../src/components/navigation/routes";
import { parkedMotion } from "../../src/components/navigation/vehicle/motion";
import { defaultTuning } from "../../src/components/navigation/vehicle/dynamics";
import { frame, type Coord, type XY } from "../../src/features/realworld/geo";
import { Physics, roadSpawn } from "../../src/features/realworld/physics";
import {
  FlightController,
  landingHeight,
  type FlightPose,
  type FlightSpace,
} from "../../src/features/realworld/flight";
import {
  driveStep,
  rideSurface,
} from "../../src/features/realworld/ground-vehicle";
import { SimulationClock } from "../../src/features/realworld/simulation-clock";
import {
  canRecycleEndedActor,
  TrafficNetwork,
} from "../../src/features/realworld/traffic-network";
import {
  intersectsTraffic,
  playbackCorridor,
} from "../../src/features/realworld/mobility-contact";
import { routeProfile } from "../../src/features/realworld/route-profile";
import {
  routeCrossings,
  routeTrafficAdvance,
  routeTrafficBlocker,
} from "../../src/features/realworld/route-traffic";
import { sedan } from "../../src/features/realworld/player-vehicle";

const start: FlightPose = { x: 0, y: 8, z: 0, yaw: 0 };
const empty: FlightSpace = {
  ground: () => 0,
  contains: () => true,
  blocked: () => false,
};
const hover = {
  forward: 0,
  right: 0,
  climb: 0,
  yaw: 0,
  speed: 26,
  climbSpeed: 11,
};
const forward = {
  throttle: 1,
  steering: 0,
  brake: false,
  limit: 14,
  signal: 0,
};

test("drone motion stays deterministic during a 10 km flight across render rates", () => {
  function fly(hz: number) {
    const flight = new FlightController();
    const clock = new SimulationClock();
    let pose = start;
    for (let frame = 0; frame < hz * 420; frame++) {
      const command = frame < hz * 415 ? { ...hover, forward: 1 } : hover;
      clock.advance(1 / hz, (dt) => {
        pose = flight.step(pose, command, empty, dt);
      });
    }
    return { pose, speed: Math.hypot(flight.vx, flight.vz) };
  }
  const reference = fly(60);
  expect(-reference.pose.z).toBeGreaterThan(10000);
  expect(reference.speed).toBe(0);
  for (const hz of [5, 12, 30, 144]) expect(fly(hz)).toEqual(reference);
});

test("drone has bounded reversal, simultaneous strafing and vertical control", () => {
  const f = new FlightController(),
    dt = 1 / 60;
  let p = start;
  for (let n = 0; n < 120; n++)
    p = f.step(p, { ...hover, forward: 1 }, empty, dt);
  const before = f.vz;
  p = f.step(p, { ...hover, forward: -1, climb: 1 }, empty, dt);
  expect(f.vz).toBeLessThan(0);
  expect(f.vz - before).toBeLessThanOrEqual(10 * dt + 1e-8);
  for (let n = 0; n < 120; n++)
    p = f.step(p, { ...hover, right: 1, climb: 1 }, empty, dt);
  expect(p.x).toBeGreaterThan(5);
  expect(p.y).toBeGreaterThan(start.y + 8);
  expect(Math.abs(f.roll)).toBeLessThanOrEqual(0.28);
});

test("roof landing, overhang collision, takeoff and a climb ceiling relative to terrain", () => {
  const physics = new Physics([
    {
      rings: [
        [
          [-2, -2],
          [2, -2],
          [2, 2],
          [-2, 2],
        ],
      ],
      bottom: 2,
      top: 9,
    },
  ]);
  const space = { ...empty, blocked: physics.blocked.bind(physics) };
  expect(physics.clearSpawnHeight(0, 0, 5)).toBe(10);
  expect(physics.clearSpawnHeight(0, 0, 1)).toBe(1);
  const flight = new FlightController();
  let pose = { ...start, y: 14 };
  flight.verticalMode = "landing";
  for (let n = 0; n < 600; n++) pose = flight.step(pose, hover, space, 1 / 60);
  expect(pose.y).toBeCloseTo(9 + landingHeight, 3);
  expect(flight.grounded).toBe(true);
  flight.takeoff(pose.y);
  for (let n = 0; n < 400; n++) pose = flight.step(pose, hover, space, 1 / 60);
  expect(pose.y).toBeCloseTo(17 + landingHeight, 0);
  let below = { ...start, y: 1 };
  const under = new FlightController();
  for (let n = 0; n < 120; n++)
    below = under.step(below, { ...hover, climb: 1 }, space, 1 / 60);
  expect(below.y).toBeCloseTo(1.84, 2);
  const alpine = { ...empty, ground: () => 1600 };
  let high = { ...start, y: 2019.9 };
  const climber = new FlightController();
  for (let n = 0; n < 200; n++)
    high = climber.step(high, { ...hover, climb: 1 }, alpine, 1 / 60);
  expect(high.y).toBe(2020);
  expect(climber.vy).toBe(0);
});

test("waypoint braking settles at destination and mapped walls stop flight", () => {
  let pose = start;
  const f = new FlightController();
  for (let n = 0; n < 700; n++)
    pose = f.step(pose, hover, empty, 1 / 60, [45, 20]);
  expect(Math.hypot(pose.x - 45, pose.z - 20)).toBeLessThan(0.2);
  expect(Math.hypot(f.vx, f.vz)).toBeLessThan(0.2);
  const physics = new Physics([
    {
      rings: [
        [
          [6, -10],
          [6.05, -10],
          [6.05, 10],
          [6, 10],
        ],
      ],
      bottom: 0,
      top: 12,
    },
  ]);
  const space = { ...empty, blocked: physics.blocked.bind(physics) };
  const blocked = new FlightController();
  pose = start;
  for (let n = 0; n < 350; n++)
    pose = blocked.step(pose, hover, space, 1 / 60, [45, 0]);
  expect(pose.x).toBeLessThanOrEqual(6 - 0.59);
  expect(blocked.contact).toBe(true);
  expect(blocked.vx).toBe(0);
});

test("manual vehicle stops its chassis and odometer at a thin wall and can reverse out", () => {
  const physics = new Physics([
    {
      rings: [
        [
          [6, -10],
          [6.04, -10],
          [6.04, 10],
          [6, 10],
        ],
      ],
      bottom: -2,
      top: 10,
    },
  ]);
  const space = { ...empty, blocked: physics.blocked.bind(physics) };
  let pose = { ...start, y: 0, yaw: Math.PI / 2 },
    motion = parkedMotion;
  for (let n = 0; n < 600; n++)
    ({ pose, motion } = driveStep(
      pose,
      motion,
      forward,
      defaultTuning,
      space,
      1 / 60,
    ));
  expect(pose.x).toBeLessThanOrEqual(6 - 1.3 - 0.98);
  expect(motion.speed).toBe(0);
  expect(motion.travel).toBeCloseTo(pose.x, 6);
  const hit = pose.x;
  for (let n = 0; n < 120; n++)
    ({ pose, motion } = driveStep(
      pose,
      motion,
      { ...forward, throttle: -1 },
      defaultTuning,
      space,
      1 / 60,
    ));
  expect(pose.x).toBeLessThan(hit - 3);
  expect(motion.speed).toBeLessThan(0);
});

test("vehicle follows cross slope and gradient; one-way spawn follows mapped direction", () => {
  const plane = (x: number, z: number) => 3 + x * 0.05 - z * 0.12;
  const s = rideSurface(2, 1, 0, plane);
  expect(s.height).toBeCloseTo(plane(2, 1));
  expect(Math.tan(s.pitch)).toBeCloseTo(0.12);
  expect(Math.tan(s.roll)).toBeCloseTo(0.05);
  const spawn = roadSpawn(
    [
      {
        points: [
          [0, 0],
          [0, -100],
        ],
        drive: true,
        width: 8,
        lanes: 2,
        oneway: -1,
      },
    ],
    [0, -50],
    true,
    true,
  );
  expect(Math.cos(spawn.yaw)).toBeCloseTo(-1);
  expect(spawn.at[0]).toBeCloseTo(-2);
});

test("routed vehicle accelerates, brakes into a mapped turn, and stops at destination", () => {
  const local = frame([-83.73, 42.27]);
  const points: Coord[] = [
    local.toGeo(0, 0),
    local.toGeo(0, -250),
    local.toGeo(5, -250),
    local.toGeo(250, -250),
  ];
  const route = routeProfile({
    points,
    offsets: [0, 250, 255, 500],
    seconds: 28,
    km: 0.5,
    turns: [],
  })!;
  expect(route.at(0)).toEqual({ speed: 0, progress: 0 });
  let prev = 0,
    corner = Infinity,
    fast = 0;
  for (let t = 0; t < route.duration; t += 0.02) {
    const { progress, speed } = route.at(t);
    expect(progress).toBeGreaterThanOrEqual(prev);
    prev = progress;
    if (Math.abs(progress - 0.5) < 0.004) corner = Math.min(corner, speed);
    fast = Math.max(speed, fast);
  }
  expect(corner).toBeLessThan(fast / 2);
  expect(route.at(route.duration)).toEqual({ speed: 0, progress: 1 });
});

test("ambient traffic brakes before the user vehicle and resumes after it moves", () => {
  const traffic = new TrafficNetwork(
    [
      {
        points: [
          [0, 0],
          [0, -120],
        ],
        drive: true,
        oneway: 1,
      },
    ],
    [],
  );
  traffic.setDensity(1);
  const car = traffic.actors[0];
  const ego = { x: 0, z: -72, deck: 0, yaw: 0, halfSegment: 1.3, radius: 0.98 };
  for (let i = 0; i < 20 * 60; i++) traffic.step(1 / 60, ego);
  expect(car.speed).toBeLessThan(0.01);
  expect(car.z).toBeGreaterThan(ego.z + 3.6);
  const stopped = car.z;
  for (let i = 0; i < 3 * 60; i++) traffic.step(1 / 60, { ...ego, x: 15 });
  expect(car.z).toBeLessThan(stopped - 5);
  expect(
    intersectsTraffic(traffic.actors, car.x, car.z, 0, 1.5, 0.4, () => 0),
  ).toBe(true);
  expect(
    intersectsTraffic(traffic.actors, car.x, car.z, 8, 9, 0.6, () => 0),
  ).toBe(false);
});

test("ended traffic stays visible near the player and recycles after it drives away", () => {
  const actor = { stall: false, endedAt: 0, x: 0, z: -12 };
  const ego = { x: 0, z: 0, deck: 0, yaw: 0, halfSegment: 1.3, radius: 0.98 };
  expect(canRecycleEndedActor(actor, 5, ego)).toBe(false);
  expect(canRecycleEndedActor(actor, 5, { ...ego, x: 40 })).toBe(true);
});

test("route playback brakes before stopped traffic, holds a gap, and resumes", () => {
  const local = frame([-83.73, 42.27]);
  const route = {
    points: [local.toGeo(0, 0), local.toGeo(0, -120)],
    offsets: [0, 120],
    seconds: 10,
    km: 0.12,
    turns: [],
  };
  const actor = {
    x: 0,
    z: -48,
    yaw: 0,
    kind: "car" as const,
    edge: { deck: 0 },
  };
  const probe = {
    route,
    distance: 0,
    lookAhead: 58,
    pose: { ...start, y: 0 },
    trailerYaw: 0,
    vehicle: sedan,
    toLocal: local.toLocal,
    space: empty,
    terrain: empty.ground,
  };
  const blocker = routeTrafficBlocker({ ...probe, actors: [actor] });
  expect(blocker).toBeGreaterThan(40);
  expect(blocker).toBeLessThan(48);
  const closest = routeTrafficBlocker({
    ...probe,
    actors: [actor, { ...actor, id: 2, z: -30 }],
  });
  expect(closest).toBeLessThan(blocker);
  expect(routeTrafficBlocker({ ...probe, actors: [{ ...actor, x: 4 }] })).toBe(
    Infinity,
  );
  expect(
    routeTrafficBlocker({
      ...probe,
      actors: [{ ...actor, edge: { deck: 7 } }],
    }),
  ).toBe(Infinity);
  const mappedWall = {
    ...empty,
    blocked: (_x: number, z: number) => z < -20 && z > -25,
  };
  const wallBlocker = routeTrafficBlocker({
    ...probe,
    actors: [],
    space: mappedWall,
  });
  expect(wallBlocker).toBeGreaterThan(10);
  expect(wallBlocker).toBeLessThan(21);

  const at = (clock: number) => ({ progress: clock / 10, speed: 12 });
  const dt = 1 / 60;
  let step = { clock: 0, speed: 12, yielding: false, recovering: false };
  for (let tick = 0; tick < 420; tick++) {
    step = routeTrafficAdvance({
      ...step,
      at,
      length: 120,
      deadline: step.clock + dt,
      blocker,
      dt,
      vehicle: sedan,
    });
  }
  expect(step.speed).toBe(0);
  expect(step.yielding).toBe(true);
  expect(step.clock * 12).toBeLessThanOrEqual(blocker - 2);
  expect(step.clock * 12).toBeGreaterThan(blocker - 3);
  const stopped = step.clock;
  for (let tick = 0; tick < 120; tick++) {
    const next = routeTrafficAdvance({
      ...step,
      at,
      length: 120,
      deadline: step.clock + dt,
      blocker: Infinity,
      dt,
      vehicle: sedan,
    });
    expect(next.speed - step.speed).toBeLessThanOrEqual(2.2 * dt + 0.0001);
    step = next;
  }
  expect(step.yielding).toBe(false);
  expect(step.clock).toBeGreaterThan(stopped);
  expect(step.speed).toBeGreaterThan(3);
});

test("East Liberty leaves the Division crosswalk clear behind a stopped pickup", () => {
  const local = frame([-83.74339721963383, 42.279408429968036]);
  const yaw = 1.622799539011167;
  const direction: XY = [Math.sin(yaw), -Math.cos(yaw)];
  const sceneOrigin: XY = [-104.86222827385495, -2.1810496464209423 - 40 * direction[1]];
  const length = 82;
  const point = (metres: number) => local.toGeo(
    sceneOrigin[0] + metres * direction[0],
    sceneOrigin[1] + metres * direction[1],
  );
  const route = { points: [point(0), point(length)], offsets: [0, length], seconds: length / 12, km: length / 1000, turns: [] };
  const crossing = {
    drive: false,
    kind: "crossing",
    width: 2.6,
    points: [[-64.1805724065342, 3.0887178857159725], [-63.62729577627646, -14.105195082116495]] as XY[],
  };
  const [interval] = routeCrossings(route.points.map(local.toLocal), route.offsets, [crossing]);
  expect(interval.start).toBeLessThan(40);
  expect(interval.end).toBeGreaterThan(40);
  const pickup = { x: -57.919233655336214, z: -2.00192614359479, yaw: 1.3062616436644352, model: "pickup" as const, kind: "car" as const, edge: { deck: 0 } };
  const at = (clock: number) => ({ progress: clock / route.seconds, speed: 12 });
  const poseAt = (metres: number) => {
    const [x, z] = local.toLocal(point(metres));
    return { x, z, y: 0, yaw };
  };
  const probe = (travelled: number) => ({
    route, distance: travelled, lookAhead: 35, pose: poseAt(travelled),
    trailerYaw: yaw, vehicle: sedan, toLocal: local.toLocal,
    space: empty, terrain: empty.ground, actors: [pickup],
  });
  const withoutClearance = routeTrafficBlocker(probe(25)) - 2;
  expect(withoutClearance + sedan.bodyLength / 2).toBeGreaterThan(interval.start);
  expect(withoutClearance - sedan.bodyLength / 2).toBeLessThan(interval.end);

  let step = { clock: 0, speed: 12, yielding: false, recovering: false };
  const advance = (stoppedPickup: boolean) => {
    const travelled = step.clock * 12;
    const blocker = routeTrafficBlocker({
      ...probe(travelled), crossings: [interval], actors: stoppedPickup ? [pickup] : [],
    });
    const dt = 8 / 60;
    step = routeTrafficAdvance({
      ...step, at, length, deadline: Math.min(route.seconds, step.clock + dt),
      blocker, dt, vehicle: sedan,
    });
  };
  for (let tick = 0; tick < 120; tick++) advance(true);
  expect(step.speed).toBe(0);
  expect(step.clock * 12 + sedan.bodyLength / 2).toBeLessThan(interval.start);

  const traffic = new TrafficNetwork([crossing], []);
  traffic.setDensity(1);
  const walker = traffic.actors[0];
  const initial = walker.along;
  const ego = { ...poseAt(step.clock * 12), radius: sedan.width / 2, halfSegment: (sedan.bodyLength - sedan.width) / 2, deck: 0, stationary: true };
  for (let tick = 0; tick < 6 * 60; tick++) traffic.step(1 / 60, ego);
  expect(walker.along).toBeGreaterThan(initial + 5);
  for (let tick = 0; tick < 120 && step.clock < route.seconds; tick++) advance(false);
  expect(step.clock).toBeCloseTo(route.seconds);

  const enteredAt = interval.start + 0.1;
  expect(routeTrafficBlocker({ ...probe(enteredAt), crossings: [interval] })).toBe(routeTrafficBlocker(probe(enteredAt)));
});

test("an approaching truck needs room for its trailer to clear the crosswalk", () => {
  const local = frame([-83.73, 42.27]);
  const points: XY[] = [[0, 0], [0, -90]];
  const route = { points: points.map(([x, z]) => local.toGeo(x, z)), offsets: [0, 90], seconds: 10, km: 0.09, turns: [] };
  const crossings = routeCrossings(points, route.offsets, [
    { drive: false, kind: "crossing", width: 2.6, points: [[-8, -35], [8, -35]] },
  ]);
  const probe = {
    route, crossings, distance: 24, lookAhead: 12,
    pose: { x: 0, y: 0, z: -24, yaw: 0 }, trailerYaw: 0,
    toLocal: local.toLocal, space: empty, terrain: empty.ground,
    actors: [{ x: 0, z: -55, yaw: 0, kind: "car" as const, edge: { deck: 0 } }],
  };
  const truck = routeTrafficBlocker({ ...probe, vehicle: loadedSemitrailer });
  expect(truck - 2 + loadedSemitrailer.bodyLength / 2).toBeLessThan(crossings[0].start);
  expect(routeTrafficBlocker({ ...probe, vehicle: sedan, lookAhead: 38 })).toBeGreaterThan(45);
  expect(routeTrafficBlocker({ ...probe, vehicle: loadedSemitrailer, actors: [] })).toBe(Infinity);
});

test("a fast ambient follower stops short of a stopped car and can drive on", () => {
  const traffic = new TrafficNetwork(
    [
      {
        points: [
          [0, 0],
          [0, -180],
        ],
        drive: true,
        oneway: 1,
      },
    ],
    [],
  );
  traffic.setDensity(2);
  const [follower] = traffic.actors;
  const lead = { ...follower, id: follower.id + 1 };
  traffic.actors.splice(1, traffic.actors.length - 1, lead);
  Object.assign(follower, {
    x: 0,
    z: -42,
    along: 42,
    yaw: 0,
    speed: 14,
    model: "sedan",
  });
  Object.assign(lead, {
    edge: follower.edge,
    x: 0,
    z: -49,
    along: 49,
    yaw: 0,
    speed: 0,
    parked: true,
    model: "sedan",
  });
  let minimumGap = Infinity;
  for (let i = 0; i < 180; i++) {
    traffic.step(1 / 60);
    minimumGap = Math.min(minimumGap, follower.z - lead.z);
  }
  expect(minimumGap).toBeGreaterThan(sedan.length);
  expect(follower.speed).toBeLessThan(0.1);
  const stopped = follower.z;
  Object.assign(lead, { along: 90, z: -90 });
  for (let i = 0; i < 180; i++) traffic.step(1 / 60);
  expect(follower.z).toBeLessThan(stopped - 3);
});

import { downtownLanes } from "../../src/features/realworld/downtown-lanes";
import { routeLanes, streamedLanes } from "../../src/features/realworld/route-lanes";
import { loadedSemitrailer } from "../../src/features/realworld/player-vehicle";

test("Liberty to State stays right through the turn without moving the input map", () => {
  const points: Coord[] = [
    [-83.742022, 42.279376],
    [-83.740814, 42.2793445],
    [-83.7407694, 42.2778427],
  ];
  const route = {
    points,
    offsets: [0, 99, 266],
    turns: [{ begin_shape_index: 1, instruction: "Turn right", time: 12 }],
    seconds: 30,
    km: 0.266,
  };
  const lane = downtownLanes(route);
  expect(lane.turns[0].begin_shape_index).toBe(4);
  const [x, z] = frame(points[1]).toLocal(lane.points[4]);
  expect(x).toBeLessThan(-1.3);
  expect(z).toBeGreaterThan(1.3);
  expect(points[1]).toEqual([-83.740814, 42.2793445]);
});

test("playback uses the outside lane on both sides of a right turn", () => {
  const center: Coord = [-83.733, 42.274];
  const local = frame(center);
  const roads = new TrafficNetwork([
    { drive: true, lanes: 4, width: 12, points: [[-80, 0], [0, 0]] },
    { drive: true, lanes: 2, width: 7, points: [[0, 0], [0, 80]] },
  ], []);
  const route = {
    points: [local.toGeo(-65, 0), center, local.toGeo(0, 65)],
    offsets: [0, 65, 130],
    turns: [{ begin_shape_index: 1, instruction: "Turn right", time: 7 }],
    seconds: 15,
    km: 0.13,
  };
  const result = routeLanes(route, center, roads.edges);
  const online = streamedLanes(route)(center, roads.edges);
  expect(online.offsets[online.turns[0].begin_shape_index]).toBe(65);
  expect(online.offsets.at(-1)).toBe(130);
  expect(online.offsets.every((d, i) => !i || d > online.offsets[i - 1])).toBe(true);
  const at = result.points.map(local.toLocal);
  expect(at[0][1]).toBeCloseTo(4.5);
  expect(at.at(-1)![0]).toBeCloseTo(-1.6);
  const [x, z] = at[result.turns[0].begin_shape_index];
  expect(x).toBeLessThan(-1);
  expect(z).toBeGreaterThan(2);
  expect(result.offsets.every((offset, i) => !i || offset > result.offsets[i - 1])).toBe(true);
});

test("streamed freeway playback acquires and retains right lanes across origin changes", () => {
  const center: Coord = [-83.784472, 42.272379];
  const local = frame(center);
  const route = {
    points: [center, local.toGeo(0, 240), local.toGeo(0, 480)],
    offsets: [0, 240, 480],
    turns: [{ begin_shape_index: 1, instruction: "Continue", time: 10 }],
    seconds: 20,
    km: 0.48,
  };
  const lanes = streamedLanes(route);
  const roads = new TrafficNetwork([
    { drive: true, oneway: 1, lanes: 2, width: 7, points: [[0, 0], [0, 240]] },
  ], []);
  // The departure road isn't loaded until the map leaves campus.
  const campus = lanes([-83.743153, 42.27467], roads.edges);
  expect(campus).toBe(route);
  const first = lanes(center, roads.edges);
  const x = (path: typeof first, progress: number) => local.toLocal(sample(path, progress).at)[0];
  expect(x(first, 0.25)).toBeCloseTo(-1.6);
  expect(x(first, 0.75)).toBeCloseTo(0);
  const next = lanes(route.points[1], roads.edges);
  expect(x(next, 0.25)).toBeCloseTo(-1.6);
  expect(x(next, 0.75)).toBeCloseTo(-1.6);
  expect(next.offsets.at(-1)).toBe(480);
  expect(next.offsets[next.turns[0].begin_shape_index]).toBe(240);
  expect(lanes(center, roads.edges)).toBe(next);
  expect(local.toLocal(route.points[0])).toEqual([0, 0]);
});

test("partially mapped Liberty playback stays right beyond the loaded streets", () => {
  const points: Coord[] = [
    [-83.7486026, 42.2795872],
    [-83.7473533, 42.2795404],
    [-83.745146, 42.2794791],
    [-83.7440528, 42.279437],
    [-83.740814, 42.2793445],
  ];
  const local = frame(points[0]);
  const firstSection: Coord[] = [
    points[0],
    points[1],
    [-83.7461233, 42.2795071],
  ];
  const roads = new TrafficNetwork(
    [
      {
        drive: true,
        lanes: 2,
        width: 7,
        points: firstSection.map(local.toLocal),
      },
    ],
    [],
  );
  const offsets = [0];
  for (let i = 1; i < points.length; i++)
    offsets.push(offsets[i - 1] + distance(points[i - 1], points[i]));
  const route = {
    points,
    offsets,
    seconds: 38,
    km: offsets.at(-1)! / 1000,
    turns: [
      {
        begin_shape_index: 0,
        instruction: "Head east on East Liberty Street.",
        time: 38,
      },
    ],
  };
  const result = routeLanes(route, points[0], roads.edges);
  for (const progress of [0.4, 0.48, 0.85]) {
    const original = sample(route, progress).at;
    const adjusted = sample(result, progress).at;
    const [, right] = frame(original).toLocal(adjusted);
    expect(right).toBeGreaterThan(1.3);
    expect(right).toBeLessThan(1.8);
  }
  // Reuse the oncoming pickup's pose from the blocked East Liberty playback.
  const handoff = frame([-83.74436861812455, 42.2794431508867]);
  const [pickupX, pickupZ] = local.toLocal(
    handoff.toGeo(-86.65289397777327, -6.470825293725089),
  );
  const approaching = sample(result, 0.4);
  const [x, z] = local.toLocal(approaching.at);
  const yaw = (approaching.bearing * Math.PI) / 180;
  expect(
    routeTrafficBlocker({
      route: result,
      distance: approaching.d,
      lookAhead: 12,
      pose: { x, y: 0, z, yaw },
      trailerYaw: yaw,
      vehicle: sedan,
      toLocal: local.toLocal,
      actors: [
        {
          x: pickupX,
          z: pickupZ,
          yaw: -1.5319260709692908,
          kind: "car",
          model: "pickup",
          edge: { deck: 0 },
        },
      ],
      space: empty,
      terrain: empty.ground,
    }),
  ).toBe(Infinity);
  expect(routeLanes(route, points[0], [])).toBe(route);

  const outside: Coord = [-83.738, 42.27925];
  const length = offsets.at(-1)! + distance(points.at(-1)!, outside);
  const extended = {
    ...route,
    points: [...points, outside],
    offsets: [...offsets, length],
    km: length / 1000,
  };
  const end = routeLanes(extended, points[0], roads.edges).points.at(-1)!;
  expect(distance(end, outside)).toBeLessThan(0.01);
});

test("crossing traffic can clear the saved driving lane while the ego waits", () => {
  const traffic = new TrafficNetwork([
    { drive: true, oneway: 1, points: [[-60, 0], [60, 0]] },
  ], []);
  traffic.setDensity(1);
  const actor = traffic.actors[0];
  Object.assign(actor, { x: -16, z: 0, along: 44, yaw: Math.PI / 2, speed: 5, model: "sedan" });
  traffic.reservePlayback(playbackCorridor([[[0, 60], [0, -60]]]));
  const ego = { x: 0, z: 9, deck: 0, yaw: 0, halfSegment: 1.3, radius: 0.98 };
  for (let i = 0; i < 240; i++) traffic.step(1 / 60, ego);
  expect(actor.x).toBeGreaterThan(4);
  expect(actor.parked).toBe(false);
});

test("narrow service drives stay in the road graph without seeding opposing traffic", () => {
  const traffic = new TrafficNetwork([
    { id: "drive", kind: "service", drive: true, width: 4.9, points: [[0, 0], [0, 100]] },
    { id: "street", kind: "secondary", drive: true, width: 7, points: [[-100, 0], [100, 0]] },
  ], []);
  traffic.setDensity(1);
  expect(traffic.edges.filter((edge) => edge.source === "drive")).toHaveLength(2);
  expect(traffic.actors.length).toBeGreaterThan(0);
  expect(traffic.actors.every((actor) => actor.edge.source === "street")).toBe(true);
});

for (const vehicle of [sedan, loadedSemitrailer]) {
  test(vehicle.id + " holds for a pedestrian at 8× then resumes", () => {
    const local = frame([-83.73, 42.27]);
    const route = {
      points: [local.toGeo(0, 0), local.toGeo(0, -120)],
      offsets: [0, 120],
      seconds: 10,
      km: 0.12,
      turns: [],
    };
    const at = (clock: number) => ({ progress: clock / 10, speed: 12 });
    let state = { clock: 0, speed: 12, yielding: false, recovering: false };
    for (let i = 0; i < 90; i++) {
      const distance = state.clock * 12;
      const blocker = routeTrafficBlocker({
        vehicle,
        route,
        distance,
        lookAhead: 55,
        space: empty,
        terrain: empty.ground,
        pose: { ...start, y: 0, z: -distance },
        trailerYaw: 0,
        toLocal: local.toLocal,
        actors: [
          {
            x: i < 75 ? 0 : 6,
            z: -35,
            kind: "pedestrian",
            yaw: 1.57,
            edge: { deck: 0 },
          },
        ],
      });
      const dt = 8 / 60;
      state = routeTrafficAdvance({
        ...state,
        at,
        length: 120,
        deadline: state.clock + dt,
        blocker,
        dt,
        vehicle,
      });
      if (i < 75) expect(state.clock * 12).toBeLessThan(33);
      if (i === 74) expect(state.speed).toBe(0);
    }
    expect(state.speed).toBeGreaterThan(0);
    expect(state.yielding).toBe(false);
  });
}

test("a walker can finish a marked crossing through the reserved route", () => {
  const network = new TrafficNetwork(
    [
      {
        drive: false,
        kind: "crossing",
        points: [
          [-8, 0],
          [8, 0],
        ],
      },
    ],
    [],
  );
  network.setDensity(1);
  const walker = network.actors[0];
  const direction = Math.sign(walker.edge.dx);
  network.reservePlayback(
    playbackCorridor([
      [
        [0, -30],
        [0, 30],
      ],
    ]),
  );
  for (let i = 0; i < 300; i++) network.step(1 / 60);
  expect(network.actors).toContain(walker);
  expect(direction * walker.x).toBeGreaterThan(2);
});

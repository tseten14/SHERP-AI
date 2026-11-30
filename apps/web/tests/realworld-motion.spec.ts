import { expect, test } from "@playwright/test";
import { parkedMotion } from "../src/components/navigation/vehicle/motion";
import { defaultTuning } from "../src/components/navigation/vehicle/dynamics";
import { frame, type Coord } from "../src/features/realworld/geo";
import { Physics, roadSpawn } from "../src/features/realworld/physics";
import {
  FlightController,
  landingHeight,
  type FlightPose,
  type FlightSpace,
} from "../src/features/realworld/flight";
import {
  driveStep,
  rideSurface,
} from "../src/features/realworld/ground-vehicle";
import { SimulationClock } from "../src/features/realworld/simulation-clock";
import { TrafficNetwork } from "../src/features/realworld/traffic-network";
import { intersectsTraffic } from "../src/features/realworld/mobility-contact";
import { routeProfile } from "../src/features/realworld/route-profile";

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

import { DatabaseSync } from "node:sqlite";
import { TrafficNetwork } from "../src/features/realworld/traffic-network";
import { FlightController } from "../src/features/realworld/flight";
import { frame, type Coord } from "../src/features/realworld/geo";
import { geometry } from "../src/features/realworld/geometry";
import { regionalSample } from "../src/features/realworld/regional-elevation";
import { surfaceAt } from "../src/features/realworld/terrain";
import { archiveWorldFeatures } from "../src/lib/map/archive-world";
import survey from "../src/features/realworld/bridge-surveys.json";
import elevationManifest from "../public/realworld/elevation-v1/manifest.json";
import { expect, test } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { defaultTuning } from "../src/components/navigation/vehicle/dynamics";
import { parkedMotion } from "../src/components/navigation/vehicle/motion";
import type { FlightSpace, FlightPose } from "../src/features/realworld/flight";
import {
  playerVehicles,
  playerProfile,
  gearLabel,
} from "../src/features/realworld/player-vehicle";
import {
  driveStep,
  rideSurface,
  trailerPose,
  vehicleFits,
  vehiclePathClear,
} from "../src/features/realworld/ground-vehicle";
import {
  DrivingSurface,
  edgeDeck,
} from "../src/features/realworld/driving-surface";
import type { PlayerClass } from "../src/features/realworld/player-vehicle";
import { fleet } from "../src/features/realworld/population";

const empty: FlightSpace = {
  ground: () => 0,
  contains: () => true,
  blocked: () => false,
};
const initial: FlightPose = { x: 0, y: 0, z: 0, yaw: 0 };
const go = { throttle: 1, steering: 0, brake: false, limit: 35, signal: 0 };
function drive(
  id: PlayerClass,
  seconds: number,
  command = go,
  dt = 1 / 60,
  initialSpeed = 0,
  grip = 0.9,
  space = empty,
) {
  const profile = playerProfile(id);
  let pose = { ...initial },
    motion = { ...parkedMotion, speed: initialSpeed },
    trailerYaw = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    ({ pose, motion, trailerYaw } = driveStep(
      pose,
      motion,
      command,
      defaultTuning,
      space,
      dt,
      profile,
      grip,
      trailerYaw,
    ));
  }
  return { pose, motion, trailerYaw };
}

test("each selectable class has its original local mesh, UV materials and authored wheel nodes", () => {
  const dirs = [
    path.resolve("public/realworld/mobility"),
    path.resolve("apps/web/public/realworld/mobility"),
  ];
  const dir = dirs.find((d) => existsSync(d))!;
  expect(playerVehicles).toHaveLength(14);
  for (const { id } of playerVehicles) {
    const asset = JSON.parse(
      readFileSync(path.join(dir, id, "model.gltf"), "utf8"),
    );
    expect(
      asset.nodes.some((n: { name: string }) => /^wheel_F/.test(n.name)),
      id,
    ).toBe(true);
    for (const item of [...asset.images, ...asset.buffers])
      expect(
        existsSync(path.join(dir, id, item.uri)),
        id + " " + item.uri,
      ).toBe(true);
    if (id === "box-truck") {
      expect(fleet).not.toHaveProperty(id);
      expect(
        asset.nodes.some((n: { name: string }) => n.name === "cargo_body"),
      ).toBe(true);
      const p = playerProfile(id);
      expect(p.trailer).toBeNull();
      expect(p.height).toBeGreaterThan(playerProfile("van").height);
      expect(drive(id, 6).motion.speed).toBeLessThan(
        drive("truck", 6).motion.speed,
      );
      const clearance: FlightSpace = {
        ...empty,
        blocked: (_x, _z, _low, high) => high > 3.4,
      };
      expect(vehicleFits(clearance, 0, 0, 0, p)).toBe(false);
      expect(vehicleFits(clearance, 0, 0, 0, playerProfile("truck"))).toBe(
        true,
      );
    }
    if (id === "semi") {
      expect(
        asset.nodes.find((n: { name: string }) => n.name === "trailer_body")
          .translation[2],
      ).toBeCloseTo(2.55);
      expect(
        asset.nodes.filter((n: { name: string }) =>
          n.name.startsWith("trailer_wheel_"),
        ),
      ).toHaveLength(6);
    }
  }
});

test("class acceleration, gear progression and emergency stopping differ at the same commands", () => {
  const light = drive("sedan", 6),
    heavy = drive("semi", 6),
    ev = drive("electric", 6);
  expect(light.motion.speed).toBeGreaterThan(heavy.motion.speed * 1.8);
  expect(gearLabel(playerProfile("sedan"), light.motion.speed)).toMatch(
    /^D[2-6]$/,
  );
  expect(gearLabel(playerProfile("electric"), ev.motion.speed)).toBe("D");
  const braking = { ...go, brake: true };
  const carStop = drive("sedan", 6, braking, 1 / 60, 16),
    truckStop = drive("semi", 6, braking, 1 / 60, 16),
    snow = drive("sedan", 8, braking, 1 / 60, 16, 0.36);
  expect(carStop.motion.speed).toBe(0);
  expect(truckStop.motion.speed).toBe(0);
  expect(truckStop.motion.travel).toBeGreaterThan(carStop.motion.travel * 1.4);
  expect(snow.motion.travel).toBeGreaterThan(carStop.motion.travel * 1.9);
  const reverse = drive("pickup", 4, { ...go, throttle: -1 }, 1 / 60, 1);
  expect(gearLabel(playerProfile("pickup"), reverse.motion.speed)).toBe("R");
  expect(reverse.pose.z).toBeGreaterThan(4);
  test.info().attach("mobility-calibration.json", {
    body: JSON.stringify({
      forwardSixSecondsMps: {
        sedan: light.motion.speed,
        semi: heavy.motion.speed,
        electric: ev.motion.speed,
      },
      stoppingFrom16MpsMetres: {
        sedanDry: carStop.motion.travel,
        semiDry: truckStop.motion.travel,
        sedanSnow: snow.motion.travel,
      },
    }),
    contentType: "application/json",
  });
});

test("wheel contact recovers grade and crossfall, mapped decks respect vertical continuity", () => {
  const terrain = (x: number, z: number) => 2 + 0.065 * x - 0.123 * z;
  const p = playerProfile("bus"),
    hits: number[][] = [];
  const plane = rideSurface(
    4,
    8,
    0,
    (x, z) => {
      hits.push([x, z]);
      return terrain(x, z);
    },
    p,
  );
  expect(hits).toHaveLength(4);
  expect(new Set(hits.map((q) => q.join(","))).size).toBe(4);
  expect(plane.height).toBeCloseTo(terrain(4, 8), 7);
  expect(Math.tan(plane.pitch)).toBeCloseTo(0.123, 7);
  expect(Math.tan(plane.roll)).toBeCloseTo(0.065, 7);
  const ix = new DrivingSurface([
    {
      drive: true,
      points: [
        [-50, 0],
        [50, 0],
      ],
      width: 8,
      deck: 6,
      bridge: true,
      surface: "asphalt",
    },
    {
      drive: true,
      points: [
        [0, -50],
        [0, 50],
      ],
      width: 7,
      surface: "gravel",
    },
  ]);
  expect(ix.sample(0, 0, 0, 0).height).toBe(0);
  expect(ix.sample(0, 0, 0, 6).height).toBe(6);
  expect(ix.sample(0, 0, 0, 0).surface).toBe("gravel");
  expect(ix.sample(0, 0, 0, 0).grip).toBeLessThan(ix.sample(0, 0, 0, 6).grip);
  expect(ix.sample(20, 20, 3, 3).surface).toBe("Terrain");
  const up = drive("sedan", 4, go, 1 / 60, 0, 0.9, {
    ...empty,
    ground: terrain,
  });
  expect(up.motion.speed).toBeLessThan(drive("sedan", 4).motion.speed);
});

test("tractor hitch off-tracks through a turn, straightens, and its trailer has independent clearance", () => {
  const p = playerProfile("semi"),
    result = drive("semi", 7, { ...go, steering: 0.72 });
  const angle = Math.atan2(
    Math.sin(result.pose.yaw - result.trailerYaw),
    Math.cos(result.pose.yaw - result.trailerYaw),
  );
  expect(Math.abs(angle)).toBeGreaterThan(0.1);
  let { pose, motion, trailerYaw } = result;
  for (let i = 0; i < 720; i++)
    ({ pose, motion, trailerYaw } = driveStep(
      pose,
      motion,
      go,
      defaultTuning,
      empty,
      1 / 60,
      p,
      0.9,
      trailerYaw,
    ));
  expect(Math.abs(Math.sin(pose.yaw - trailerYaw))).toBeLessThan(0.01);
  const trailer = trailerPose(p, 0, 0, 0, Math.PI / 3)!;
  const obstacle: FlightSpace = {
    ...empty,
    blocked: (x, z, _low, _high, r) =>
      Math.hypot(x - trailer.x, z - trailer.z) < r + 0.25,
  };
  expect(vehicleFits(obstacle, 0, 0, 0, playerProfile("sedan"))).toBe(true);
  expect(vehicleFits(obstacle, 0, 0, 0, p, 0)).toBe(true);
  expect(vehicleFits(obstacle, 0, 0, 0, p, trailer.yaw)).toBe(false);
  expect(vehiclePathClear(obstacle, initial, 0, 0, 0, p, 0, trailer.yaw)).toBe(
    false,
  );
  const coarse = drive("semi", 7, { ...go, steering: 0.72 }, 1 / 30);
  expect(
    Math.hypot(result.pose.x - coarse.pose.x, result.pose.z - coarse.pose.z),
  ).toBeLessThan(0.13);
  expect(Math.abs(result.trailerYaw - coarse.trailerYaw)).toBeLessThan(0.02);
});

test("an ambient vehicle stops behind the articulated trailer in a different lane from its tractor", () => {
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
  traffic.setDensity(1);
  const actor = traffic.actors[0],
    tail = { x: 0, z: -120, yaw: 0.4, radius: 1.25, halfSegment: 4.5, deck: 0 };
  const truck = {
    x: 8,
    z: -127,
    yaw: 1.1,
    halfSegment: 2.22,
    radius: 1.25,
    deck: 0,
    trailer: tail,
  };
  for (let i = 0; i < 45 * 60; i++) traffic.step(1 / 60, truck);
  expect(actor.speed).toBeLessThan(0.02);
  expect(actor.z).toBeGreaterThan(tail.z + 4.5);
  expect(actor.z).toBeLessThan(tail.z + 14);
});

test("all three Ann Arbor surveyed decks support wheels, traffic and drone landings at their measured running surface", () => {
  const db = new DatabaseSync(path.resolve("map-data/ann-arbor.mbtiles"), {
    readOnly: true,
  });
  const tiles = new Map<string, Buffer>();
  const sample = (x: number, y: number) => {
    const n = elevationManifest.chunk,
      k = Math.floor(x / n) + "-" + Math.floor(y / n);
    let tile = tiles.get(k);
    if (!tile) {
      tile = readFileSync(
        path.resolve(
          "public/realworld/elevation-v1",
          (elevationManifest.tiles as Record<string, string>)[k],
        ),
      );
      tiles.set(k, tile);
    }
    return tile.readInt16LE(2 * ((y % n) * n + (x % n))) / 10;
  };
  try {
    for (const [id, record] of Object.entries(survey.profiles)) {
      const [lon, lat] = record.points[Math.floor(record.points.length / 2)];
      const center: Coord = [lon, lat],
        local = frame(center),
        base = regionalSample(lon, lat, sample);
      const raw = archiveWorldFeatures(
        db,
        local.bounds(250),
        15000,
      ).features.filter((f) => f.properties.id === id);
      expect(raw.length, id).toBeGreaterThan(0);
      const world = geometry(
        center,
        250,
        raw,
        (x, z) => regionalSample(...local.toGeo(x, z), sample) - base,
      );
      const road = world.roads.find(
        (r) => r.id === id && r.deckProfile?.some((d) => d > 1.5),
      )!;
      expect(road, id).toBeDefined();
      const terrain = (x: number, z: number) => surfaceAt(world.grid, x, z);
      const atlas = new DrivingSurface(world.roads, terrain);
      const i = road.deckProfile!.indexOf(Math.max(...road.deckProfile!)),
        [x, z] = road.points[i],
        t = terrain(x, z);
      const elevated = t + road.deckProfile![i];
      const near = road.points[i === 0 ? 1 : i - 1],
        yaw = Math.atan2(x - near[0], near[1] - z);
      const support = (px: number, pz: number) =>
        atlas.sample(px, pz, terrain(px, pz), elevated).height;
      expect(support(x, z), id).toBeCloseTo(elevated, 5);
      expect(atlas.sample(x, z, t, undefined, yaw).height, id).toBeCloseTo(
        elevated,
        5,
      );
      const wheels = rideSurface(x, z, yaw, support, playerProfile("pickup"));
      expect(Math.abs(wheels.height - elevated), id).toBeLessThan(0.22);
      const network = new TrafficNetwork(world.roads, [], [], [], terrain);
      const e = network.edges.find(
        (e) => Math.hypot(e.a[0] - x, e.a[1] - z) < 0.01,
      )!;
      expect(e, id).toBeDefined();
      expect(edgeDeck(e, x, z), id).toBeCloseTo(elevated - t, 4);
      expect(
        atlas.intersectsDeck(x, z, t, elevated - 1.5, elevated - 0.6, 0.4),
        id,
      ).toBe(false);
      const f = new FlightController();
      f.verticalMode = "landing";
      const space: FlightSpace = {
        ground: terrain,
        contains: () => true,
        blocked: (px, pz, b, t, r) =>
          atlas.intersectsDeck(px, pz, terrain(px, pz), b, t, r),
      };
      let pose = { x, y: elevated + 2, z, yaw };
      for (let j = 0; j < 500; j++)
        pose = f.step(
          pose,
          { forward: 0, right: 0, climb: 0, yaw: 0, speed: 5, climbSpeed: 2 },
          space,
          1 / 60,
        );
      expect(f.grounded, id).toBe(true);
      expect(pose.y, id).toBeGreaterThanOrEqual(elevated + 0.145);
      expect(pose.y, id).toBeLessThan(elevated + 0.23);
      test.info().attach(id.replaceAll("/", "-") + ".json", {
        body: JSON.stringify({
          id,
          lon,
          lat,
          sampledMaxOffsetM: elevated - t,
          meanWheelSupportMinusDeckM: wheels.height - elevated,
          landedDroneCentreMinusDeckM: pose.y - elevated,
        }),
        contentType: "application/json",
      });
    }
  } finally {
    db.close();
  }
});

test("powered driving crosses a ramp, its flyover and the approach without snapping onto the crossing beneath", () => {
  const p = playerProfile("sedan");
  const atlas = new DrivingSurface(
    [
      {
        drive: true,
        bridge: true,
        width: 7,
        points: [
          [0, 50],
          [0, 40],
          [0, 10],
          [0, -10],
          [0, -40],
          [0, -50],
        ],
        deckProfile: [0, 0, 4, 4, 0, 0],
      },
      {
        drive: true,
        width: 6,
        points: [
          [-30, 0],
          [30, 0],
        ],
        surface: "asphalt",
      },
    ],
    () => 0,
  );
  function trip(start: FlightPose) {
    let pose = start,
      motion = { ...parkedMotion },
      peak = 0,
      bump = 0,
      contact = false;
    const space: FlightSpace = {
      contains: () => true,
      ground: (x, z) => atlas.sample(x, z, 0, pose.y).height,
      blocked: (x, z, low, high, r) =>
        atlas.intersectsDeck(x, z, 0, low + 0.35, high, r),
    };
    for (let i = 0; i < 1400; i++) {
      const old = pose.y;
      const next = driveStep(
        pose,
        motion,
        { ...go, limit: 8 },
        defaultTuning,
        space,
        1 / 60,
        p,
      );
      pose = next.pose;
      motion = next.motion;
      contact ||= next.contact;
      peak = Math.max(peak, pose.y);
      bump = Math.max(bump, Math.abs(old - pose.y));
    }
    return { pose, peak, bump, contact };
  }
  const over = trip({ x: 0, y: 0, z: 48, yaw: 0 }),
    under = trip({ x: -28, y: 0, z: 0, yaw: Math.PI / 2 });
  expect(over.contact).toBe(false);
  expect(over.peak).toBeCloseTo(4);
  expect(over.bump).toBeLessThan(0.025);
  expect(over.pose.z).toBeLessThan(-48);
  expect(under.contact).toBe(false);
  expect(under.peak).toBe(0);
  expect(under.pose.x).toBeGreaterThan(30);
});

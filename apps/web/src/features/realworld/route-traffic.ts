import { sample, type Journey } from "@/components/navigation/routes";
import RBush from "rbush";
import type { FlightPose, FlightSpace } from "./flight";
import type { Coord, XY } from "./geo";
import type { Road } from "./geometry";
import { followHitch, vehicleFits } from "./ground-vehicle";
import { intersectsTraffic, type MobileActor } from "./mobility-contact";
import type { PlayerProfile } from "./player-vehicle";

type Crossing = { start: number; end: number };

/** Locate the travelled intervals occupied by mapped crossings in this scene. */
export function routeCrossings(points: readonly XY[], offsets: readonly number[], roads: readonly Road[]) {
  const segments: {
    minX: number; minY: number; maxX: number; maxY: number;
    x: number; z: number; dx: number; dz: number; length: number; width: number;
  }[] = [];
  for (const road of roads) {
    if (road.drive || road.kind !== "crossing" || road.layer) continue;
    for (let i = 1; i < road.points.length; i++) {
      const [x, z] = road.points[i - 1], [endX, endZ] = road.points[i];
      const dx = endX - x, dz = endZ - z;
      segments.push({
        minX: Math.min(x, endX), minY: Math.min(z, endZ),
        maxX: Math.max(x, endX), maxY: Math.max(z, endZ),
        x, z, dx, dz, length: Math.hypot(dx, dz), width: road.width ?? 2.6,
      });
    }
  }
  const index = new RBush<(typeof segments)[number]>().load(segments);
  const intervals: Crossing[] = [];
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1], [endX, endZ] = points[i];
    const dx = endX - x, dz = endZ - z, length = Math.hypot(dx, dz);
    if (length < 0.01) continue;
    for (const edge of index.search({
      minX: Math.min(x, endX), minY: Math.min(z, endZ),
      maxX: Math.max(x, endX), maxY: Math.max(z, endZ),
    })) {
      const cross = dx * edge.dz - dz * edge.dx;
      const sine = Math.abs(cross) / (length * edge.length);
      if (!Number.isFinite(sine) || sine < 0.35) continue;
      const sx = edge.x - x, sz = edge.z - z;
      const along = (sx * edge.dz - sz * edge.dx) / cross;
      const across = (sx * dz - sz * dx) / cross;
      if (along < 0 || along > 1 || across < 0 || across > 1) continue;
      const distance = offsets[i - 1] + along * (offsets[i] - offsets[i - 1]);
      const half = edge.width / (2 * sine);
      intervals.push({ start: distance - half, end: distance + half });
    }
  }
  intervals.sort((a, b) => a.start - b.start);
  const merged: Crossing[] = [];
  for (const interval of intervals) {
    const previous = merged.at(-1);
    if (previous && interval.start <= previous.end) previous.end = Math.max(previous.end, interval.end);
    else merged.push(interval);
  }
  return merged;
}

type Probe = {
  mappedHit?: () => void;
  actorHit?: (actor: MobileActor) => void;
  route: Journey;
  distance: number;
  lookAhead: number;
  pose: FlightPose;
  trailerYaw: number;
  vehicle: PlayerProfile;
  toLocal: (at: Coord) => XY;
  actors: readonly MobileActor[];
  crossings?: readonly Crossing[];
  space: Pick<FlightSpace, "blocked" | "contains" | "ground">;
  terrain: FlightSpace["ground"];
};

/** Return the route distance where the vehicle's swept path first meets an obstacle. */
export function routeTrafficBlocker({
  route,
  distance,
  lookAhead,
  pose,
  trailerYaw,
  vehicle,
  toLocal,
  actors,
  crossings = [],
  space,
  terrain,
  mappedHit,
  actorHit,
}: Probe) {
  const front = vehicle.bodyLength / 2;
  const rear = vehicle.trailer
    ? Math.max(front, vehicle.trailer.hitchBack + vehicle.trailer.tail)
    : front;
  const crossingGap = 0.2;
  const approaching = Math.abs(pose.y - terrain(pose.x, pose.z)) < 2.4
    ? crossings.filter(({ start }) => start >= distance + front && start <= distance + lookAhead + front)
    : [];
  const probeDistance = approaching.reduce((limit, { end }) =>
    Math.max(limit, end + rear + crossingGap + trafficStopMargin), distance + lookAhead);
  const range = probeDistance - distance + vehicle.length + 9;
  const nearby = actors.filter(
    ({ x, z }) => Math.abs(x - pose.x) < range && Math.abs(z - pose.z) < range,
  );
  const obstacleSpace: FlightSpace = {
    ...space,
    // Keep this probe local to nearby traffic while preserving mapped obstacles.
    blocked: (x, z, low, high, radius) =>
      space.blocked(x, z, low, high, radius) ||
      intersectsTraffic(nearby, x, z, low, high, radius, terrain, actorHit),
  };
  const length = route.offsets.at(-1)!;
  const limit = Math.min(length, probeDistance);
  let prior = pose;
  let trailer = trailerYaw;
  for (let d = distance; d < limit;) {
    // Anchor probes to route distance so a stationary obstacle does not
    // appear to recede by up to a metre as the vehicle slows.
    d = Math.min(limit, Math.floor(d * 2 + 1) / 2);
    const point = sample(route, d / length);
    const [x, z] = toLocal(point.at);
    if (!space.contains(x, z)) break;
    const yaw = (point.bearing * Math.PI) / 180;
    trailer = followHitch(vehicle, prior, x, z, yaw, trailer);
    if (!vehicleFits(obstacleSpace, x, z, yaw, vehicle, trailer)) {
      if (mappedHit && !vehicleFits(space, x, z, yaw, vehicle, trailer))
        mappedHit();
      const stoppingPoint = d - trafficStopMargin;
      for (const crossing of approaching) {
        const stopBefore = crossing.start - front - crossingGap;
        if (stoppingPoint <= stopBefore) break;
        if (stoppingPoint < crossing.end + rear + crossingGap)
          return stopBefore + trafficStopMargin;
      }
      return d;
    }
    prior = { x, z, yaw, y: prior.y };
  }
  return Infinity;
}

export const trafficBraking = (vehicle: PlayerProfile) =>
  vehicle.trailer ? vehicle.brakes / 3 : 3.5;
export const trafficStopMargin = 2;

type Motion = (clock: number) => { progress: number; speed: number };
type Advance = {
  at: Motion;
  length: number;
  clock: number;
  deadline: number;
  blocker: number;
  speed: number;
  dt: number;
  recovering: boolean;
  vehicle: PlayerProfile;
};

/** Keep route and scenario clocks in sync while slowing, waiting or recovering. */
export function routeTrafficAdvance({
  at,
  length,
  clock,
  deadline,
  blocker,
  speed,
  dt,
  recovering,
  vehicle,
}: Advance) {
  const before = at(clock).progress * length;
  const next = at(deadline);
  const nominal = next.progress * length - before;
  const available = Math.max(0, blocker - before - trafficStopMargin);
  const braking = trafficBraking(vehicle);
  const ceiling = Math.sqrt(2 * braking * available);
  if (nominal <= 0)
    return {
      clock: deadline,
      speed: next.speed,
      yielding: false,
      recovering: false,
    };

  const desired = Math.max(next.speed, nominal / dt);
  const yielding = ceiling < desired || available < nominal;
  if (!yielding && !recovering)
    return {
      clock: deadline,
      speed: next.speed,
      yielding: false,
      recovering: false,
    };

  const target = Math.min(desired, ceiling);
  const acceleration = vehicle.trailer ? vehicle.power * 0.75 : 2.2;
  const limitedSpeed = Math.max(
    speed - braking * dt,
    Math.min(speed + acceleration * dt, target),
  );
  const allowed = Math.min(available, ((speed + limitedSpeed) * dt) / 2);
  if (nominal <= allowed)
    return {
      clock: deadline,
      speed: next.speed,
      yielding,
      recovering: yielding,
    };
  // Binary search quantizes the route clock. Settle sub-millimetre residuals.
  if (available < 0.001 || allowed <= 1e-6)
    return { clock, speed: 0, yielding, recovering: true };

  const goal = before + allowed;
  let low = clock;
  let high = deadline;
  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2;
    if (at(mid).progress * length <= goal) low = mid;
    else high = mid;
  }
  return {
    clock: low,
    speed: Math.min(limitedSpeed, (2 * allowed) / dt),
    yielding,
    recovering: true,
  };
}

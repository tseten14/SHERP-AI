import { sample, type Journey } from "@/components/navigation/routes";
import type { FlightPose, FlightSpace } from "./flight";
import type { Coord, XY } from "./geo";
import { followHitch, vehicleFits } from "./ground-vehicle";
import { intersectsTraffic, type MobileActor } from "./mobility-contact";
import type { PlayerProfile } from "./player-vehicle";

type Probe = {
  mappedHit?: () => void;
  route: Journey;
  distance: number;
  lookAhead: number;
  pose: FlightPose;
  trailerYaw: number;
  vehicle: PlayerProfile;
  toLocal: (at: Coord) => XY;
  actors: readonly MobileActor[];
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
  space,
  terrain,
  mappedHit,
}: Probe) {
  const range = lookAhead + vehicle.length + 9;
  const nearby = actors.filter(
    ({ x, z }) => Math.abs(x - pose.x) < range && Math.abs(z - pose.z) < range,
  );
  const obstacleSpace: FlightSpace = {
    ...space,
    // Keep this probe local to nearby traffic while preserving mapped obstacles.
    blocked: (x, z, low, high, radius) =>
      space.blocked(x, z, low, high, radius) ||
      intersectsTraffic(nearby, x, z, low, high, radius, terrain),
  };
  const length = route.offsets.at(-1)!;
  const limit = Math.min(length, distance + lookAhead);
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

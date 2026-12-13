import type { JunctionRequest } from "./route-junctions";
import { edgeDeck } from "./driving-surface";
import type { FleetClass } from "./population";
import { dimensions } from "./driving-decisions";
import type { Collider } from "./geometry";
import type { XY } from "./geo";
import { Physics } from "./physics";
import { sedan, type PlayerProfile } from "./player-vehicle";

export function playbackCorridor(paths: XY[][], vehicle: PlayerProfile = sedan) {
  // Allow lateral trailer off-tracking when placing synthetic traffic.
  const halfWidth = vehicle.trailer ? vehicle.width / 2 + 1 : 1.1;
  const shapes: Collider[] = [];
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1],
        [bx, bz] = path[i];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.01) continue;
      const dx = (bx - ax) / length,
        dz = (bz - az) / length;
      // Mirror the route vehicle's swept contact capsule, including the ends.
      const x0 = ax - dx * 1.3,
        z0 = az - dz * 1.3;
      const x1 = bx + dx * 1.3,
        z1 = bz + dz * 1.3;
      const nx = -dz * halfWidth,
        nz = dx * halfWidth;
      shapes.push({
        rings: [
          [
            [x0 + nx, z0 + nz],
            [x0 - nx, z0 - nz],
            [x1 - nx, z1 - nz],
            [x1 + nx, z1 + nz],
          ],
        ],
        bottom: 0.08,
        top: 1.65,
      });
    }
  }
  return shapes.length ? new Physics(shapes) : undefined;
}

/** A horizontal capsule in local metres. Deck is height above the sampled ground. */
export type MobileObstacle = {
  trailer?: MobileObstacle;
  stationary?: boolean;
  speed?: number;
  junctionRequest?: JunctionRequest;
  /** The first live body in a stopped player's swept route, for junction priority. */
  blockedBy?: MobileActor;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  halfSegment: number;
  deck: number;
};

export function bodyDistanceSq(x: number, z: number, body: MobileObstacle) {
  const sin = Math.sin(body.yaw),
    cos = Math.cos(body.yaw);
  const dx = x - body.x,
    dz = z - body.z;
  const along = Math.max(
    -body.halfSegment,
    Math.min(body.halfSegment, dx * sin - dz * cos),
  );
  return (dx - along * sin) ** 2 + (dz + along * cos) ** 2;
}

/** Squared centre-segment distance relative to the two inflated radii. */
export function bodySeparation(a: MobileObstacle, b: MobileObstacle, margin = 0) {
  const ax = Math.sin(a.yaw), az = -Math.cos(a.yaw);
  const bx = Math.sin(b.yaw), bz = -Math.cos(b.yaw);
  const cross = ax * bz - az * bx;
  const dx = b.x - a.x, dz = b.z - a.z;
  const radiiSq = (a.radius + b.radius + margin) ** 2;
  if (Math.abs(cross) > 1e-6 &&
      Math.abs((dx * bz - dz * bx) / cross) <= a.halfSegment &&
      Math.abs((dx * az - dz * ax) / cross) <= b.halfSegment)
    return -radiiSq;
  return Math.min(
    bodyDistanceSq(a.x + ax * a.halfSegment, a.z + az * a.halfSegment, b),
    bodyDistanceSq(a.x - ax * a.halfSegment, a.z - az * a.halfSegment, b),
    bodyDistanceSq(b.x + bx * b.halfSegment, b.z + bz * b.halfSegment, a),
    bodyDistanceSq(b.x - bx * b.halfSegment, b.z - bz * b.halfSegment, a),
  ) - radiiSq;
}

export type MobileActor = {
  x: number;
  z: number;
  yaw: number;
  kind: "car" | "van" | "pedestrian";
  speed?: number;
  parked?: boolean;
  elevation?: number;
  category?: "cyclist" | "emergency vehicle" | "roadblock" | "cone" | "construction";
  dimensions?: readonly [length: number, width: number, height: number];
  model?: FleetClass;
  edge: { deck: number };
};
export function intersectsTraffic(
  actors: readonly MobileActor[],
  x: number,
  z: number,
  bottom: number,
  top: number,
  radius: number,
  ground: (x: number, z: number) => number,
  hit?: (actor: MobileActor) => void,
) {
  for (const actor of actors) {
    const shape = dimensions(actor);
    const bodyRadius = Math.min(shape[0], shape[1]) / 2;
    const reach = Math.max(shape[1], shape[0]) / 2 + radius;
    if (Math.abs(actor.x - x) > reach || Math.abs(actor.z - z) > reach)
      continue;
    const deck = edgeDeck(actor.edge, actor.x, actor.z, ground);
    const base = ground(actor.x, actor.z) + deck;
    if (bottom >= base + shape[2] || top <= base) continue;
    const distance = bodyDistanceSq(x, z, {
      x: actor.x,
      z: actor.z,
      deck,
      radius: bodyRadius,
      yaw: actor.yaw + (shape[1] > shape[0] ? Math.PI / 2 : 0),
      halfSegment: Math.abs(shape[0] - shape[1]) / 2,
    });
    if (distance < (radius + bodyRadius) ** 2) {
      hit?.(actor);
      return true;
    }
  }
  return false;
}

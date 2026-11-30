import { clamp, type XY } from "./geo";

export type FlightPose = { x: number; y: number; z: number; yaw: number };
export type FlightCommand = {
  forward: number;
  right: number;
  climb: number;
  yaw: number;
  speed: number;
  climbSpeed: number;
};
export type FlightSpace = {
  ground: (x: number, z: number) => number;
  contains: (x: number, z: number) => boolean;
  blocked: (
    x: number,
    z: number,
    bottom: number,
    top: number,
    radius: number,
  ) => boolean;
};
export const landingHeight = 0.15;
const radius = 0.59;
const ceiling = 420;

function approach(current: number, target: number, delta: number) {
  return current + clamp(target - current, -delta, delta);
}

/** A velocity-commanded multicopter. Coordinates are metres east, up and south. */
export class FlightController {
  vx = 0;
  vy = 0;
  vz = 0;
  roll = 0;
  pitch = 0;
  contact = false;
  grounded = false;
  verticalMode: "manual" | "landing" | "takeoff" = "manual";
  private takeoffHeight = 0;

  takeoff(altitude: number) {
    this.takeoffHeight = altitude + 8;
    this.verticalMode = "takeoff";
  }

  step(
    pose: FlightPose,
    command: FlightCommand,
    space: FlightSpace,
    dt: number,
    waypoint?: XY,
  ): FlightPose {
    const dx = waypoint ? waypoint[0] - pose.x : 0;
    const dz = waypoint ? waypoint[1] - pose.z : 0;
    const remaining = Math.hypot(dx, dz);
    const yawError =
      remaining > 0.1
        ? Math.atan2(
            Math.sin(Math.atan2(dx, -dz) - pose.yaw),
            Math.cos(Math.atan2(dx, -dz) - pose.yaw),
          )
        : 0;
    const yaw =
      pose.yaw +
      (waypoint
        ? clamp(yawError, -dt * 1.6, dt * 1.6)
        : command.yaw * 1.6 * dt);
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const magnitude = Math.max(1, Math.hypot(command.forward, command.right));
    // Decrease approach speed inside the braking distance of a waypoint.
    const approachSpeed = Math.min(
      command.speed,
      remaining * 1.3,
      Math.sqrt(2 * 6 * remaining),
    );
    const targetX = waypoint
      ? (dx * approachSpeed) / (remaining || 1)
      : ((sin * command.forward + cos * command.right) * command.speed) /
        magnitude;
    const targetZ = waypoint
      ? (dz * approachSpeed) / (remaining || 1)
      : ((-cos * command.forward + sin * command.right) * command.speed) /
        magnitude;
    const delta = Math.hypot(targetX - this.vx, targetZ - this.vz);
    const gain = Math.min(1, (dt * 10) / (delta || 1));
    const oldX = this.vx,
      oldY = this.vy,
      oldZ = this.vz;
    this.vx += (targetX - this.vx) * gain;
    this.vz += (targetZ - this.vz) * gain;
    if (command.climb) this.verticalMode = "manual";
    let targetY = command.climb * command.climbSpeed;
    if (this.verticalMode === "landing")
      targetY = -clamp((pose.y - space.ground(pose.x, pose.z)) * 0.65, 0.25, 4);
    if (this.verticalMode === "takeoff") {
      targetY = clamp((this.takeoffHeight - pose.y) * 1.5, 0, 3);
      if (Math.abs(this.takeoffHeight - pose.y) < 0.08)
        this.verticalMode = "manual";
    }
    // Flying across a downslope can temporarily put the aircraft over its local
    // ceiling. Ease it back instead of teleporting it down the height change.
    const excess = pose.y - space.ground(pose.x, pose.z) - ceiling;
    if (excess > 0) targetY = Math.min(targetY, -Math.min(3, excess));
    this.vy = approach(this.vy, targetY, dt * 7);
    const accelRight = ((this.vx - oldX) * cos + (this.vz - oldZ) * sin) / dt;
    const accelForward = ((this.vx - oldX) * sin - (this.vz - oldZ) * cos) / dt;
    const attitudeGain = 1 - Math.exp(-5 * dt);
    this.roll +=
      (clamp(-accelRight * 0.03, -0.28, 0.28) - this.roll) * attitudeGain;
    this.pitch +=
      (clamp(-accelForward * 0.025, -0.24, 0.24) - this.pitch) * attitudeGain;

    let { x, y, z } = pose;
    const travelX = (oldX + this.vx) * 0.5 * dt;
    const travelY = (oldY + this.vy) * 0.5 * dt;
    const travelZ = (oldZ + this.vz) * 0.5 * dt;
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(travelX, travelY, travelZ) / 0.22),
    );
    this.contact = false;
    const clear = (px: number, py: number, pz: number) =>
      space.contains(px, pz) &&
      py >= space.ground(px, pz) + landingHeight - 1e-7 &&
      !space.blocked(px, pz, py - landingHeight, py + 0.16, radius);
    for (let i = 0; i < steps; i++) {
      const nx = x + travelX / steps,
        nz = z + travelZ / steps;
      if (clear(nx, y, nz)) {
        x = nx;
        z = nz;
      } else if (travelX || travelZ) {
        // Retain the tangential velocity along a wall.
        if (clear(nx, y, z)) x = nx;
        else this.vx = 0;
        if (clear(x, y, nz)) z = nz;
        else this.vz = 0;
        this.contact = true;
      }
      const ground = space.ground(x, z);
      const ny = clamp(
        y + travelY / steps,
        ground + landingHeight,
        Math.max(y, ground + ceiling),
      );
      if (clear(x, ny, z)) {
        y = ny;
      } else if (travelY) {
        // Resolve the contact altitude on roofs and on the underside of overhangs.
        let safe = y,
          blocked = ny;
        for (let j = 0; j < 10; j++) {
          const mid = (safe + blocked) / 2;
          if (clear(x, mid, z)) safe = mid;
          else blocked = mid;
        }
        y = safe;
        this.contact = true;
        this.vy = 0;
      }
      if (y >= ground + ceiling && this.vy > 0) this.vy = 0;
    }
    this.grounded = !clear(x, y - 0.02, z) && this.vy <= 0;
    if (this.grounded) {
      this.vy = 0;
      if (this.verticalMode === "landing") this.verticalMode = "manual";
    }
    // Report the actual motion after resolving contacts.
    if (this.contact) {
      if (Math.abs(x - pose.x) < 1e-8) this.vx = 0;
      if (Math.abs(z - pose.z) < 1e-8) this.vz = 0;
    }
    return { x, y, z, yaw };
  }
}

import RBush from "rbush";
import { Vector3 } from "three";
import { clamp } from "./geo";

const radians = Math.PI / 180;
const deltaAngle = (a: number, b: number) =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Stabilized gimbal mount. Distances are metres and speed is signed m/s. */
export class FollowCamera {
  private heading = 0;
  private speed = 0;
  private height = 4;
  private angle = 18;

  configure(height: number, angle: number) {
    if (Number.isFinite(height)) this.height = clamp(height, 2, 10);
    if (Number.isFinite(angle)) this.angle = clamp(angle, 10, 40);
  }

  target(
    x: number,
    y: number,
    z: number,
    yaw: number,
    speed: number,
    dt: number,
    tracking: boolean,
    cinematic: boolean,
    eye: Vector3,
    look: Vector3,
  ) {
    const gain = tracking ? -Math.expm1(-4.5 * dt) : 1;
    this.heading += deltaAngle(this.heading, yaw) * gain;
    this.speed += (speed - this.speed) * gain;
    const magnitude = Math.abs(this.speed);
    const height = this.height + Math.min(
      magnitude * (cinematic ? 0.06 : 0.025),
      cinematic ? 1.6 : 0.6,
    );
    const trail =
      (height - 1.0) / Math.tan(this.angle * radians) +
      Math.min(cinematic ? 4.5 : 1.4, magnitude * (cinematic ? 0.21 : 0.08));
    const shoulder = cinematic ? 0.57 * trail : 0;
    const sx = Math.sin(this.heading),
      cz = Math.cos(this.heading);
    eye.set(
      x - sx * trail + shoulder * cz,
      y + height,
      z + cz * trail + shoulder * sx,
    );
    const lead = 1.7 + clamp(this.speed * 0.34, -2.5, 6.5);
    look.set(x + sx * lead, y + 1.15, z - cz * lead);
    return 46 + Math.min(cinematic ? 9 : 2.5, magnitude * (cinematic ? 0.38 : 0.12));
  }
}

/** A camera adjustment relative to the active preset, independent of the vehicle pose. */
export class MouseLook {
  private yaw = 0;
  private pitch = 0;

  drag(dx: number, dy: number) {
    this.yaw = deltaAngle(0, this.yaw - dx * 0.005);
    this.pitch += dy * 0.005;
  }

  reset() {
    this.yaw = this.pitch = 0;
  }

  apply(eye: Vector3, look: Vector3, anchor: Vector3, driverView: boolean) {
    if (!this.yaw && !this.pitch) return false;
    // Orbit the vehicle in exterior views. Inside the car, keep the seat fixed.
    const pivot = driverView ? eye : anchor;
    const target = driverView ? look : eye;
    const x = target.x - pivot.x;
    const y = target.y - pivot.y;
    const z = target.z - pivot.z;
    const distance = Math.hypot(x, y, z);
    const heading = Math.atan2(x, z) + this.yaw;
    const elevation = Math.atan2(y, Math.hypot(x, z));
    const direction = driverView ? -1 : 1;
    const pitch = clamp(
      elevation + this.pitch * direction,
      driverView ? -1.35 : -0.15,
      driverView ? 1.35 : 1.54,
    );
    this.pitch = (pitch - elevation) * direction;
    const horizontal = distance * Math.cos(pitch);
    target.set(
      pivot.x + Math.sin(heading) * horizontal,
      pivot.y + Math.sin(pitch) * distance,
      pivot.z + Math.cos(heading) * horizontal,
    );
    if (!driverView) {
      look.lerp(
        anchor,
        Math.min(1, (Math.abs(this.yaw) + Math.abs(this.pitch)) * 2),
      );
    }
    return true;
  }
}

export type CameraClearance = (x: number, y: number, z: number) => boolean;

/** Clip the eye to the last clear point on the boom, including thin obstructions. */
export function constrainBoom(
  anchor: Vector3,
  eye: Vector3,
  clear: CameraClearance,
) {
  const length = anchor.distanceTo(eye);
  const samples = Math.max(1, Math.ceil(length / 0.3));
  const dx = eye.x - anchor.x,
    dy = eye.y - anchor.y,
    dz = eye.z - anchor.z;
  for (let i = 1; i <= samples; i++) {
    const t = i / samples;
    if (clear(anchor.x + dx * t, anchor.y + dy * t, anchor.z + dz * t))
      continue;
    let low = (i - 1) / samples,
      high = t;
    for (let j = 0; j < 4; j++) {
      const mid = (low + high) * 0.5;
      if (clear(anchor.x + dx * mid, anchor.y + dy * mid, anchor.z + dz * mid))
        low = mid;
      else high = mid;
    }
    eye.set(anchor.x + dx * low, anchor.y + dy * low, anchor.z + dz * low);
    return;
  }
}

type Trunk = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  x: number;
  z: number;
  bottom: number;
  top: number;
  radius: number;
};

/** Clip the viewing boom against the approximate lower trunk of a mapped tree.
 * The canopy material has open space between its branches, so crowns remain traversable. */
export class CameraTrunks {
  private readonly index = new RBush<Trunk>();
  constructor(
    trees: [number, number, number][],
    ground: (x: number, z: number) => number,
  ) {
    this.index.load(
      trees.map(([x, z, height]) => {
        const radius = 0.24 + height * 0.062,
          bottom = ground(x, z);
        return {
          minX: x - radius,
          maxX: x + radius,
          minY: z - radius,
          maxY: z + radius,
          x,
          z,
          radius,
          bottom,
          top: bottom + height * 0.7,
        };
      }),
    );
  }
  constrain(anchor: Vector3, eye: Vector3) {
    const dx = eye.x - anchor.x,
      dz = eye.z - anchor.z,
      dy = eye.y - anchor.y,
      span = dx * dx + dz * dz;
    let safe = 1;
    for (const t of this.index.search({
      minX: Math.min(anchor.x, eye.x),
      maxX: Math.max(anchor.x, eye.x),
      minY: Math.min(anchor.z, eye.z),
      maxY: Math.max(anchor.z, eye.z),
    })) {
      const ax = anchor.x - t.x,
        az = anchor.z - t.z;
      let enter = 0,
        leave = 1;
      if (span > 1e-8) {
        const dot = ax * dx + az * dz,
          discriminant =
            dot * dot - span * (ax * ax + az * az - t.radius * t.radius);
        if (discriminant < 0) continue;
        const root = Math.sqrt(discriminant);
        enter = Math.max(enter, (-dot - root) / span);
        leave = Math.min(leave, (-dot + root) / span);
      } else if (ax * ax + az * az > t.radius * t.radius) continue;
      if (Math.abs(dy) > 1e-6) {
        const a = (t.bottom - anchor.y) / dy,
          b = (t.top - anchor.y) / dy;
        enter = Math.max(enter, Math.min(a, b));
        leave = Math.min(leave, Math.max(a, b));
      } else if (anchor.y < t.bottom || anchor.y > t.top) continue;
      // When the subject starts beside a trunk the camera must be allowed to exit.
      if (enter > 0 && enter < leave)
        safe = Math.min(safe, Math.max(0, enter - 0.018));
    }
    if (safe < 1)
      eye.set(anchor.x + dx * safe, anchor.y + dy * safe, anchor.z + dz * safe);
  }
}

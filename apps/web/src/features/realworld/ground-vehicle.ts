import {
  defaultTuning,
  type updateVehicle,
} from "@/components/navigation/vehicle/dynamics";
import type { VehicleMotion } from "@/components/navigation/vehicle/motion";
import type { FlightPose, FlightSpace } from "./flight";
import { gearNumber, sedan, type PlayerProfile } from "./player-vehicle";

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
const toward = (a: number, b: number, d: number) => a + clamp(b - a, -d, d);
const angle = (a: number, b: number) =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Average four wheel elevations; grade and camber use opposite axle/side pairs. */
export function rideSurface(
  x: number,
  z: number,
  yaw: number,
  ground: FlightSpace["ground"],
  p: PlayerProfile = sedan,
) {
  const fx = (Math.sin(yaw) * p.wheelbase) / 2,
    fz = (-Math.cos(yaw) * p.wheelbase) / 2,
    rx = (Math.cos(yaw) * p.track) / 2,
    rz = (Math.sin(yaw) * p.track) / 2;
  const fr = ground(x + fx + rx, z + fz + rz),
    fl = ground(x + fx - rx, z + fz - rz),
    rr = ground(x - fx + rx, z - fz + rz),
    rl = ground(x - fx - rx, z - fz - rz);
  return {
    height: (fr + fl + rr + rl) / 4,
    pitch: Math.atan2(fr + fl - rr - rl, 2 * p.wheelbase),
    roll: Math.atan2(fr + rr - fl - rl, 2 * p.track),
  };
}

function capsuleFits(
  space: FlightSpace,
  x: number,
  z: number,
  yaw: number,
  length: number,
  width: number,
  height: number,
) {
  const radius = width / 2 + 0.045,
    half = Math.max(0, length / 2 + 0.035 - radius),
    count = Math.max(1, Math.ceil((2 * half) / (1.35 * radius)));
  for (let i = 0; i <= count; i++) {
    const d = half * ((2 * i) / count - 1),
      px = x + d * Math.sin(yaw),
      pz = z - d * Math.cos(yaw),
      ground = space.ground(px, pz);
    if (
      !space.contains(px, pz) ||
      space.blocked(px, pz, ground + 0.075, ground + height, radius)
    )
      return false;
  }
  return true;
}
export function trailerPose(
  p: PlayerProfile,
  x: number,
  z: number,
  yaw: number,
  trailerYaw: number,
) {
  if (!p.trailer) return null;
  const { hitchBack, nose, tail } = p.trailer,
    center = (tail - nose) / 2;
  return {
    x: x - hitchBack * Math.sin(yaw) - center * Math.sin(trailerYaw),
    z: z + hitchBack * Math.cos(yaw) + center * Math.cos(trailerYaw),
    yaw: trailerYaw,
    length: nose + tail,
  };
}
export function vehicleFits(
  space: FlightSpace,
  x: number,
  z: number,
  yaw: number,
  p: PlayerProfile = sedan,
  trailerYaw = yaw,
) {
  if (!capsuleFits(space, x, z, yaw, p.bodyLength, p.width, p.height))
    return false;
  const t = trailerPose(p, x, z, yaw, trailerYaw);
  return !t || capsuleFits(space, t.x, t.z, t.yaw, t.length, p.width, p.height);
}
/** Solve the no-side-slip trailer axle against the moving kingpin. */
export function followHitch(
  p: PlayerProfile,
  from: FlightPose,
  x: number,
  z: number,
  yaw: number,
  previous: number,
) {
  if (!p.trailer) return yaw;
  const { hitchBack, axle } = p.trailer;
  const dx = x - from.x - hitchBack * (Math.sin(yaw) - Math.sin(from.yaw)),
    dz = z - from.z + hitchBack * (Math.cos(yaw) - Math.cos(from.yaw));
  const a = Math.atan2(
    axle * Math.sin(previous) + dx,
    axle * Math.cos(previous) - dz,
  );
  return yaw + clamp(angle(yaw, a), -1.3, 1.3);
}
/** Sweep the two bodies independently, including the off-tracking rear axle. */
export function vehiclePathClear(
  space: FlightSpace,
  from: FlightPose,
  x: number,
  z: number,
  yaw: number,
  p: PlayerProfile = sedan,
  oldTrailer = from.yaw,
  trailer = yaw,
) {
  const turn = angle(from.yaw, yaw),
    swing = angle(oldTrailer, trailer);
  const steps = Math.max(
    1,
    Math.ceil(
      (Math.hypot(x - from.x, z - from.z) +
        (Math.abs(turn) * p.bodyLength) / 2 +
        Math.abs(swing) * (p.trailer?.tail ?? 0)) /
        0.45,
    ),
  );
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    if (
      !vehicleFits(
        space,
        from.x + (x - from.x) * f,
        from.z + (z - from.z) * f,
        from.yaw + turn * f,
        p,
        oldTrailer + swing * f,
      )
    )
      return false;
  }
  return true;
}

export function driveStep(
  pose: FlightPose,
  previous: VehicleMotion,
  command: Parameters<typeof updateVehicle>[2],
  tuning: typeof defaultTuning,
  space: FlightSpace,
  dt: number,
  p: PlayerProfile = sedan,
  grip = 0.9,
  oldTrailer = pose.yaw,
) {
  const old = previous.speed,
    magnitude = Math.abs(old),
    direction = Math.sign(command.throttle),
    brake = command.brake || direction * old < 0;
  const surface = rideSurface(pose.x, pose.z, pose.yaw, space.ground, p);
  const gradient = 9.81 * Math.sin(surface.pitch),
    // Hills slow the car a little. They do not cancel the throttle.
    grade = Math.max(-1.1, Math.min(1.1, gradient * 0.28)),
    traction = 9.81 * clamp(grip, 0.18, 1),
    gear = gearNumber(p, old);
  const power =
    (p.power *
      (tuning.acceleration / defaultTuning.acceleration) *
      (1 - (0.42 * (gear - 1)) / Math.max(1, p.speeds - 1))) /
    (1 + 0.008 * magnitude);
  const limit =
    direction < 0
      ? Math.min(4, p.topSpeed * 0.13)
      : Math.min(p.topSpeed, command.limit);
  // An idle brake holds at rest; a moving vehicle can coast downhill.
  let speed = old;
  if (brake)
    speed = toward(
      old,
      0,
      Math.max(
        0.18,
        Math.min(
          traction,
          (p.brakes * tuning.braking) / defaultTuning.braking,
        ) +
          Math.sign(old) * grade,
      ) * dt,
    );
  else if (direction)
    speed = toward(
      old,
      direction * limit,
      Math.max(power * 0.62, Math.min(traction, power) - direction * grade) *
        dt,
    );
  else if (magnitude > 0.001)
    speed = toward(old, 0, (0.4 + 0.0011 * old * old) * dt) - grade * dt;
  const steerTarget =
    (p.lock * command.steering) / (1 + 0.01 * Math.abs(speed));
  const steering = toward(
    previous.steering,
    steerTarget,
    tuning.steerRate * dt * (2.71 / p.wheelbase) ** 0.45,
  );
  const distance = ((speed + old) * dt) / 2;
  const motion = {
    speed,
    steering,
    travel: previous.travel + distance,
    time: previous.time + dt,
    acceleration: (speed - old) / dt,
    braking: brake,
    signal: command.signal,
  };
  if (Math.abs(distance) < 1e-10)
    return { pose, motion, contact: false, trailerYaw: oldTrailer };
  const curvature = clamp(
    Math.tan(steering) / p.wheelbase,
    -traction / Math.max(1, speed * speed),
    traction / Math.max(1, speed * speed),
  );
  const turn = distance * curvature,
    chord =
      Math.abs(turn) < 1e-7
        ? distance
        : (distance * Math.sin(turn / 2)) / (turn / 2);
  const x = pose.x + Math.sin(pose.yaw + turn / 2) * chord,
    z = pose.z - Math.cos(pose.yaw + turn / 2) * chord,
    yaw = pose.yaw + turn;
  const trailerYaw = followHitch(p, pose, x, z, yaw, oldTrailer);
  if (!vehiclePathClear(space, pose, x, z, yaw, p, oldTrailer, trailerYaw))
    return {
      pose,
      motion: {
        ...motion,
        speed: 0,
        travel: previous.travel,
        acceleration: -old / dt,
        braking: true,
      },
      contact: true,
      trailerYaw: oldTrailer,
    };
  return {
    pose: { x, z, y: rideSurface(x, z, yaw, space.ground, p).height, yaw },
    motion,
    contact: false,
    trailerYaw,
  };
}

/** Axle deck support and kingpin support on opposite sides of a crest can differ. */
export function trailerSurface(
  p: PlayerProfile,
  x: number,
  z: number,
  yaw: number,
  trailerYaw: number,
  ground: FlightSpace["ground"],
) {
  if (!p.trailer) return null;
  const { hitchBack, axle } = p.trailer;
  const hx = x - hitchBack * Math.sin(yaw),
    hz = z + hitchBack * Math.cos(yaw);
  const ax = hx - axle * Math.sin(trailerYaw),
    az = hz + axle * Math.cos(trailerYaw);
  const rx = (p.track / 2) * Math.cos(trailerYaw),
    rz = (p.track / 2) * Math.sin(trailerYaw);
  const left = ground(ax - rx, az - rz),
    right = ground(ax + rx, az + rz);
  return {
    yaw: trailerYaw,
    pitch: Math.atan2(ground(hx, hz) - (left + right) / 2, axle),
    roll: Math.atan2(right - left, p.track),
  };
}

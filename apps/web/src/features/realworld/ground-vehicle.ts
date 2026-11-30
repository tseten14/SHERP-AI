import {
  defaultTuning,
  updateVehicle,
} from "@/components/navigation/vehicle/dynamics";
import type { VehicleMotion } from "@/components/navigation/vehicle/motion";
import { wheelbase } from "@/components/navigation/vehicle/model";
import type { FlightPose, FlightSpace } from "./flight";

export function rideSurface(
  x: number,
  z: number,
  yaw: number,
  ground: FlightSpace["ground"],
) {
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw);
  const axle = wheelbase / 2,
    track = 0.8;
  const front = ground(x + sin * axle, z - cos * axle);
  const rear = ground(x - sin * axle, z + cos * axle);
  const right = ground(x + cos * track, z + sin * track);
  const left = ground(x - cos * track, z - sin * track);
  return {
    height: (front + rear + left + right) / 4,
    pitch: Math.atan2(front - rear, wheelbase),
    roll: Math.atan2(right - left, track * 2),
  };
}

export function vehicleFits(
  space: FlightSpace,
  x: number,
  z: number,
  yaw: number,
) {
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw);
  for (const offset of [-1.3, 0, 1.3]) {
    const px = x + sin * offset,
      pz = z - cos * offset,
      y = space.ground(px, pz);
    if (
      !space.contains(px, pz) ||
      space.blocked(px, pz, y + 0.08, y + 1.65, 0.98)
    )
      return false;
  }
  return true;
}

/** Sweep the vehicle, including its corners during changes of heading. */
export function vehiclePathClear(
  space: FlightSpace,
  from: FlightPose,
  x: number,
  z: number,
  yaw: number,
) {
  const turn = Math.atan2(Math.sin(yaw - from.yaw), Math.cos(yaw - from.yaw));
  const steps = Math.max(
    1,
    Math.ceil(
      (Math.hypot(x - from.x, z - from.z) + 2.3 * Math.abs(turn)) / 0.45,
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
) {
  const motion = updateVehicle(previous, dt, command, tuning);
  const distance = motion.travel - previous.travel;
  if (!distance) return { pose, motion, contact: false };
  const turn = (distance * Math.tan(motion.steering)) / wheelbase;
  const chord =
    Math.abs(turn) < 1e-7
      ? distance
      : (distance * Math.sin(turn / 2)) / (turn / 2);
  const x = pose.x + Math.sin(pose.yaw + turn / 2) * chord;
  const z = pose.z - Math.cos(pose.yaw + turn / 2) * chord;
  const yaw = pose.yaw + turn;
  if (!vehiclePathClear(space, pose, x, z, yaw)) {
    return {
      pose,
      motion: {
        ...motion,
        speed: 0,
        travel: previous.travel,
        acceleration: -previous.speed / dt,
        braking: true,
      },
      contact: true,
    };
  }
  return {
    pose: { x, z, y: rideSurface(x, z, yaw, space.ground).height, yaw },
    motion,
    contact: false,
  };
}

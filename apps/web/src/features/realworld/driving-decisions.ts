import type { MobileActor } from "./mobility-contact";
import { fleet, type FleetClass } from "./population";

import type { Weather as RoadCondition } from "./environment";
export const grip = (weather: RoadCondition) =>
  weather === "snow" ? 0.55 : weather === "rain" ? 0.8 : 1;

export function heavy(model?: FleetClass) {
  return model === "semi" || model === "truck" || model === "bus" || model === "service";
}

// Simulation parameters, not certified braking distances. Invert the same
// quadratic for the approach speed so the controller and overlay agree.
export function stoppingDistance(speed: number, brake: number, reaction = 0.35) {
  return speed * reaction + speed * speed / (2 * brake);
}
export function approachSpeed(gap: number, brake: number, reaction = 0.35) {
  const lag = reaction * brake;
  return Math.sqrt(lag * lag + 2 * brake * Math.max(0, gap)) - lag;
}

export type Conflict = { gap: number; ttc: number; relative: number };
/**
 * Intersect longitudinal and lateral occupancy intervals in the driver's
 * frame. Constant velocity is only a short-range prediction. The actual
 * curved route sweep and full capsule contact tests remain authoritative.
 */
export function predictConflict(
  ahead: number, side: number, forward: number, lateral: number,
  speed: number, front: number, width: number,
  length: number, breadth: number, sin: number, cos: number,
): Conflict | undefined {
  const half = front + (length * Math.abs(cos) + breadth * Math.abs(sin)) / 2;
  const across = width / 2 + (length * Math.abs(sin) + breadth * Math.abs(cos)) / 2 + 0.25;
  const closing = speed - forward;
  if (ahead <= 0 || Math.abs(side) <= across || side * lateral >= 0 || closing <= 0) return;
  const entry = (Math.abs(side) - across) / Math.abs(lateral);
  const exit = (Math.abs(side) + across) / Math.abs(lateral);
  const earliest = Math.max(entry, (ahead - half) / closing);
  if (earliest > Math.min(2.5, exit, (ahead + half) / closing)) return;
  return { ttc: earliest, gap: Math.max(0, ahead - half + Math.min(0, forward) * entry), relative: closing };
}

export function dimensions(actor: MobileActor): readonly number[] {
  if (actor.dimensions) return actor.dimensions;
  if (actor.kind === "pedestrian") return pedestrian;
  return fleet[actor.model ?? (actor.kind === "van" ? "van" : "sedan")];
}
const pedestrian = [0.6, 0.6, 1.83] as const;

export function classify(actor: MobileActor) {
  return actor.category ?? (actor.kind === "pedestrian" ? "pedestrian" :
    actor.parked ? "parked vehicle" : actor.model ?? actor.kind);
}

export type Decision = {
  behavior: string;
  object?: string;
  signal?: "red" | "amber" | "green";
  target: number;
  braking: number;
  stopping: number;
  gap?: number;
  ttc?: number;
  relative?: number;
};


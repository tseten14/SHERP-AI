import { signalAspect } from "./traffic-signals";
import { stoppingDistance } from "./driving-decisions";
import RBush from "rbush";
import type { XY } from "./geo";
import type { TrafficLayout } from "./traffic-network";

// A stop node marks the crossing of road axes. The bumper belongs behind
// the near edge of the crossing road, not at the intersection of the axes.
export const stopSetback = 4;
export const stopDwell = 0.9;

/** Compare road class and expected arrival time in the same units for both drivers. */
export function approachScore(priority: number, remaining: number, speed: number) {
  return priority * 1.2 - remaining / Math.max(2, speed);
}

type Approach = {
  node: string;
  point: XY;
  setback?: number;
  distance: number;
  stop: boolean;
  priority: number;
  front: number;
  signal?: XY;
};

/** The network marks the request held if another vehicle has right of way. */
export type JunctionRequest = Approach & { score: number; held: boolean };

/** Match junctions to the direction and lane of this trip once per map window. */
export function routeJunctions(
  points: XY[], offsets: number[], layout: TrafficLayout, front: number,
) {
  const candidates = layout.edges.flatMap((e) => {
    if (!e.drive || e.level !== 0 || (!e.signal && !layout.junctions.has(e.to)))
      return [];
    const offset = (e.crosswalkSetback ?? stopSetback) + front;
    const x = e.b[0] - e.dx * offset - e.dz * e.offset;
    const z = e.b[1] - e.dz * offset + e.dx * e.offset;
    return [{ minX: x - 1.5, maxX: x + 1.5, minY: z - 1.5, maxY: z + 1.5, e, x, z }];
  });
  const index = new RBush<(typeof candidates)[number]>().load(candidates);
  const stops: Approach[] = [];
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1], [u, v] = points[i];
    const dx = u - x, dz = v - z, length = Math.hypot(dx, dz);
    if (length < 0.01) continue;
    for (const target of index.search({
      minX: Math.min(x, u), maxX: Math.max(x, u),
      minY: Math.min(z, v), maxY: Math.max(z, v),
    })) {
      const { e } = target;
      if (dx * e.dx + dz * e.dz < length * 0.85) continue;
      const ax = target.x - x, az = target.z - z;
      const t = (ax * dx + az * dz) / (length * length);
      if (t < 0 || t > 1 || Math.abs(ax * dz - az * dx) > length * 1.5) continue;
      const distance = offsets[i - 1] + t * (offsets[i] - offsets[i - 1]);
      stops.push({
        node: e.to, point: e.b, distance, front, setback: e.crosswalkSetback, stop: e.stop && !e.signal,
        signal: e.signal ? [e.dx, e.dz] : undefined,
        priority: e.roundabout ? 4 : e.yield ? 0 : e.priority,
      });
    }
  }
  // A target exactly on a shape vertex is projected onto both segments.
  stops.sort((a, b) => a.distance - b.distance);
  return stops.filter((stop, i) => !i || stop.node !== stops[i - 1].node ||
    stop.distance - stops[i - 1].distance >= 1);
}

/** The route clock freezes at a stop. Measure dwell with physics time instead. */
export class RouteJunctionQueue {
  private index = 0;
  private waited = 0;
  constructor(private readonly stops: Approach[] = []) {}

  seek(distance: number) {
    this.index = 0;
    this.waited = 0;
    while (this.stops[this.index]?.distance < distance - 0.1) this.index++;
  }

  get nextDistance() {
    return this.stops[this.index]?.distance ?? Infinity;
  }

  get atSign() {
    return this.stops[this.index]?.stop ?? false;
  }

  aspect(seconds: number) {
    const axis = this.stops[this.index]?.signal;
    return axis && signalAspect(seconds, axis[0], axis[1]);
  }

  request(distance: number, speed: number, dt: number, blocker = Infinity,
    seconds = 0, brake = 3.5): JunctionRequest | undefined {
    const stop = this.stops[this.index];
    if (!stop) return;
    const gap = stop.distance - distance;
    // Check the whole crossing plus room for the receiving vehicle. A car
    // waiting for its exit must not own the junction and block cross traffic.
    let held = blocker < stop.distance + 2 * stop.front + stopSetback + (stop.setback ?? stopSetback);
    const aspect = this.aspect(seconds);
    if (aspect === "red" || (aspect === "amber" && (speed < 0.1 || gap >= stoppingDistance(speed, brake))))
      held = true;
    if (stop.stop) {
      if (gap > 0.1 || speed > 0.1) return;
      this.waited += dt;
      if (this.waited < stopDwell) return;
      return { ...stop, score: this.waited, held };
    }
    // Match ambient traffic's arrival and braking horizon. A clear uncontrolled
    // junction requires no braking. Renew the claim until the car enters it.
    const remaining = gap + stop.front + (stop.setback ?? stopSetback);
    if (gap > Math.max(17, stoppingDistance(speed, brake)) && remaining > 17) return;
    return {
      ...stop, score: approachScore(stop.priority, remaining, speed),
      held,
    };
  }

  limit(request?: JunctionRequest, distance = 0) {
    if (request && !request.held) {
      if (!request.stop && request.distance > distance + 0.1) return Infinity;
      this.index++;
      this.waited = 0;
    }
    const next = this.stops[this.index];
    return next && (next.stop || request?.held) ? next.distance : Infinity;
  }
}

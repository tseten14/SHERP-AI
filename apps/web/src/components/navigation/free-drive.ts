import RBush from "rbush";
import {
  angleDelta,
  direction,
  lerpPosition,
  projectPoint,
  roadSegments,
  type RoadSegment,
} from "./drive-model";
import { distance, type Coord } from "./routes";
import type { Feature } from "geojson";
import { offsetMeters } from "./street-camera";
import {
  FixedClock,
  defaultTuning,
  mixMotion,
  updateVehicle,
  type VehicleTuning,
} from "./vehicle/dynamics";
import { parkedMotion, type VehicleMotion } from "./vehicle/motion";

type Edge = {
  segment: RoadSegment;
  start: Coord;
  end: Coord;
  metres: number;
  heading: number;
};
export type RoadPose = {
  at: Coord;
  bearing: number;
  speed: number;
  road: string;
  motion: VehicleMotion;
};

const wheelbase = 2.74;
const node = (p: Coord) => p.join(",");
export class RoadDrive {
  private graph = new Map<string, Edge[]>();
  private index = new RBush<RoadSegment>();
  private known = new Set<string>();
  private turnChoice = 0;
  private buffer = 0;
  private clock = new FixedClock();
  private motion = parkedMotion;
  private lateral = 0;
  private headingError = 0;
  private previousEdge?: Edge;
  private nextEdge?: Edge;
  private lastPose: RoadPose;
  private nextPose: RoadPose;
  private displayed: RoadPose;
  feedback = "";
  park() {
    this.motion = {
      ...parkedMotion,
      travel: this.motion.travel,
      time: this.motion.time,
    };
    this.turnChoice = 0;
    this.buffer = 0;
    this.headingError = 0;
    this.clock.reset();
    this.displayed = this.lastPose = this.nextPose = this.makePose();
  }
  private incoming = new Map<string, Edge[]>();
  private edge: Edge;
  private metres = 0;
  constructor(features: Feature[], at: Coord, heading: number, speed = 0) {
    this.extend(features);
    const near = this.nearest(at, heading);
    if (!near) throw Error("No drivable road is mapped near this point.");
    this.edge = near.edge;
    this.metres = near.fraction * this.edge.metres;
    this.motion = {
      ...parkedMotion,
      speed: Math.max(0, Math.min(this.edge.segment.limit, speed)),
    };
    this.displayed = this.lastPose = this.nextPose = this.makePose();
  }
  extend(features: Feature[]) {
    const roads = roadSegments(features).filter((s) => {
      const key = [s.a, s.b, s.oneway].join("/");
      if (this.known.has(key)) return false;
      this.known.add(key);
      return true;
    });
    this.index.load(roads);
    for (const segment of roads) {
      if (segment.oneway !== -1) this.add(segment, segment.a, segment.b);
      if (segment.oneway !== 1) this.add(segment, segment.b, segment.a);
    }
  }
  private add(segment: RoadSegment, start: Coord, end: Coord) {
    const key = node(start);
    const list = this.graph.get(key) ?? [];
    list.push({
      segment,
      start,
      end,
      metres: distance(start, end),
      heading: direction(start, end),
    });
    this.graph.set(key, list);
    const incoming = this.incoming.get(node(end)) ?? [];
    incoming.push(list[list.length - 1]);
    this.incoming.set(node(end), incoming);
  }
  private nearest(at: Coord, heading: number) {
    const span = 0.003;
    let best: { edge: Edge; fraction: number; score: number } | undefined;
    for (const s of this.index.search({
      minX: at[0] - span,
      minY: at[1] - span,
      maxX: at[0] + span,
      maxY: at[1] + span,
    })) {
      const forward = this.graph.get(node(s.a))?.find((e) => e.segment === s);
      const backward = this.graph.get(node(s.b))?.find((e) => e.segment === s);
      for (const edge of [forward, backward]) {
        if (!edge) continue;
        const hit = projectPoint(at, edge.start, edge.end);
        const score =
          hit.gap + Math.abs(angleDelta(heading, edge.heading)) * 0.035;
        if (hit.gap < 230 && (!best || score < best.score))
          best = { edge, fraction: hit.fraction, score };
      }
    }
    return best;
  }
  private continuation(turn: number, current = this.edge) {
    const edges = this.graph.get(node(current.end)) ?? [];
    const onward = edges.filter((e) => node(e.end) !== node(current.start));
    const choices = onward.length ? onward : edges;
    const heading = current.heading + turn * 70;
    return choices.reduce<Edge | undefined>(
      (best, edge) =>
        !best ||
        Math.abs(angleDelta(heading, edge.heading)) <
          Math.abs(angleDelta(heading, best.heading))
          ? edge
          : best,
      undefined,
    );
  }
  private turnSpan(a: Edge, b: Edge) {
    const turn = Math.abs(angleDelta(a.heading, b.heading));
    return turn > 4 && turn < 150
      ? Math.min(6, a.metres * 0.42, b.metres * 0.42)
      : 0;
  }

  private approachLimit(choice: number) {
    let limit = this.edge.segment.limit;
    let edge = this.edge;
    let remaining = this.edge.metres - this.metres;
    for (let i = 0; i < 8 && remaining < 55; i++) {
      const next =
        (edge === this.edge ? this.nextEdge : undefined) ??
        this.continuation(choice, edge);
      if (!next) return Math.min(limit, Math.sqrt(7 * remaining));
      limit = Math.min(
        limit,
        Math.sqrt(next.segment.limit ** 2 + 7 * remaining),
      );
      const turn = Math.abs(angleDelta(edge.heading, next.heading));
      if (turn > 12) {
        const span = this.turnSpan(edge, next);
        const speed = Math.min(
          9,
          Math.sqrt(
            (2.9 * Math.max(2, span)) /
              Math.tan((Math.min(turn, 145) * Math.PI) / 360),
          ),
        );
        limit = Math.min(
          limit,
          Math.sqrt(speed ** 2 + 7 * Math.max(0, remaining - span)),
        );
        break;
      }
      remaining += next.metres;
      edge = next;
    }
    return limit;
  }

  private tick(
    dt: number,
    throttle: number,
    turn: number,
    brake: boolean,
    tuning: VehicleTuning,
  ) {
    this.buffer = Math.max(0, this.buffer - dt);
    if (turn) {
      this.turnChoice = turn;
      this.buffer = 2;
    }
    const choice = this.buffer > 0 ? this.turnChoice : 0;
    const candidate = this.nextEdge ?? this.continuation(choice);
    const remaining = this.edge.metres - this.metres;
    if (candidate && remaining <= this.turnSpan(this.edge, candidate))
      this.nextEdge = candidate;
    const before = this.motion;
    this.motion = updateVehicle(
      before,
      dt,
      {
        throttle,
        steering: turn,
        brake,
        limit:
          throttle > 0 ? this.approachLimit(choice) : this.edge.segment.limit,
        signal: choice,
      },
      tuning,
    );

    const travelled = this.motion.travel - before.travel;
    const yawRate =
      (this.motion.speed * Math.tan(this.motion.steering)) / wheelbase;
    // Steering holds a turn. Releasing the wheel eases back toward the lane.
    const correcting = turn === 0;
    this.headingError = Math.max(
      -0.42,
      Math.min(
        0.42,
        this.headingError * Math.exp(-dt * (correcting ? 1.35 : 0.3)) +
          yawRate * dt,
      ),
    );
    this.lateral = Math.max(
      -2.6,
      Math.min(
        2.6,
        this.lateral * Math.exp(-dt * (correcting ? 0.8 : 0.18)) +
          travelled * Math.sin(this.headingError),
      ),
    );
    if (Math.abs(this.lateral) < 0.0003) this.lateral = 0;
    if (Math.abs(this.headingError) < 0.0003) this.headingError = 0;
    this.metres += travelled * Math.cos(this.headingError);
    while (this.metres < 0) {
      const choices = (this.incoming.get(node(this.edge.start)) ?? []).filter(
        (e) => node(e.start) !== node(this.edge.end),
      );
      const previous = choices.reduce<Edge | undefined>(
        (best, e) =>
          !best ||
          Math.abs(angleDelta(this.edge.heading, e.heading)) <
            Math.abs(angleDelta(this.edge.heading, best.heading))
            ? e
            : best,
        undefined,
      );
      if (!previous) {
        this.metres = 0;
        this.motion = { ...this.motion, speed: 0, travel: before.travel };
        break;
      }
      this.edge = previous;
      this.previousEdge = undefined;
      this.nextEdge = undefined;
      this.metres += previous.metres;
    }
    for (let i = 0; i < 12 && this.metres > this.edge.metres; i++) {
      const next = this.nextEdge ?? this.continuation(choice);
      if (
        next &&
        (this.graph.get(node(this.edge.end))?.length ?? 0) > 2 &&
        choice
      ) {
        if (choice * angleDelta(this.edge.heading, next.heading) < 20)
          this.feedback = "Turn unavailable · following street";
        this.buffer = 0;
      }
      if (!next) {
        this.metres = this.edge.metres;
        this.motion = { ...this.motion, speed: 0, travel: before.travel };
        break;
      }
      this.metres -= this.edge.metres;
      this.previousEdge = this.edge;
      this.edge = next;
      this.nextEdge = undefined;
    }
  }

  step(
    dt: number,
    throttle: number,
    turn: number,
    brake = false,
    rate = 1,
    tuning = defaultTuning,
  ) {
    this.feedback = "";
    const alpha = this.clock.advance(dt, rate, (step) => {
      this.lastPose = this.nextPose;
      this.tick(step, throttle, turn, brake, tuning);
      this.nextPose = this.makePose();
    });
    const a = this.lastPose;
    const b = this.nextPose;
    const motion = mixMotion(a.motion, b.motion, alpha);
    this.displayed = {
      at: lerpPosition(a.at, b.at, alpha),
      bearing: a.bearing + angleDelta(a.bearing, b.bearing) * alpha,
      speed: Math.abs(motion.speed),
      road: b.road,
      motion,
    };
    return this.displayed;
  }

  private makePose(): RoadPose {
    const edge = this.edge;
    let at = lerpPosition(
      edge.start,
      edge.end,
      Math.min(1, this.metres / edge.metres),
    );
    let bearing = edge.heading;
    const successor =
      this.nextEdge ?? this.continuation(this.buffer > 0 ? this.turnChoice : 0);
    const exitSpan = successor ? this.turnSpan(edge, successor) : 0;
    const enterSpan = this.previousEdge
      ? this.turnSpan(this.previousEdge, edge)
      : 0;
    const remaining = edge.metres - this.metres;
    let curve: { from: Edge; to: Edge; span: number; t: number } | undefined;
    if (successor && exitSpan > 0 && remaining < exitSpan)
      curve = {
        from: edge,
        to: successor,
        span: exitSpan,
        t: (1 - remaining / exitSpan) / 2,
      };
    else if (this.previousEdge && enterSpan > 0 && this.metres < enterSpan)
      curve = {
        from: this.previousEdge,
        to: edge,
        span: enterSpan,
        t: (1 + this.metres / enterSpan) / 2,
      };
    if (curve) {
      const { from, to, span, t } = curve;
      const start = lerpPosition(from.start, from.end, 1 - span / from.metres);
      const end = lerpPosition(to.start, to.end, span / to.metres);
      const a = lerpPosition(start, from.end, t);
      const b = lerpPosition(to.start, end, t);
      at = lerpPosition(a, b, t);
      bearing = direction(a, b);
    }
    if (this.lateral) at = offsetMeters(at, bearing + 90, this.lateral);
    return {
      at,
      bearing: bearing + (this.headingError * 180) / Math.PI,
      speed: Math.abs(this.motion.speed),
      road: edge.segment.name,
      motion: this.motion,
    };
  }
  pose() {
    return this.displayed;
  }
}

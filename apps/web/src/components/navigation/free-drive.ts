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

type Edge = {
  segment: RoadSegment;
  start: Coord;
  end: Coord;
  metres: number;
  heading: number;
};
const node = (p: Coord) => p.join(",");
export class RoadDrive {
  private graph = new Map<string, Edge[]>();
  private index = new RBush<RoadSegment>();
  private known = new Set<string>();
  private steering = 0;
  private buffer = 0;
  feedback = "";
  park() {
    this.velocity = 0;
    this.steering = 0;
    this.buffer = 0;
  }
  private incoming = new Map<string, Edge[]>();
  private edge: Edge;
  private metres = 0;
  private velocity = 0;
  constructor(features: Feature[], at: Coord, heading: number) {
    this.extend(features);
    const near = this.nearest(at, heading);
    if (!near) throw Error("No drivable road is mapped near this point.");
    this.edge = near.edge;
    this.metres = near.fraction * this.edge.metres;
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
  private continuation(turn: number) {
    const edges = this.graph.get(node(this.edge.end)) ?? [];
    const onward = edges.filter((e) => node(e.end) !== node(this.edge.start));
    const choices = onward.length ? onward : edges;
    const heading = this.edge.heading + turn * 70;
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
  step(dt: number, throttle: number, turn: number, brake = false) {
    this.feedback = "";
    this.buffer -= dt;
    if (turn) {
      this.steering = turn;
      this.buffer = 2;
    }
    const target = brake
      ? 0
      : throttle > 0
        ? Math.min(this.edge.segment.limit, 12)
        : throttle < 0
          ? -3
          : 0;
    const rate =
      brake || (throttle < 0 && this.velocity > 0) ? 9 : target === 0 ? 2 : 3;
    this.velocity += Math.max(
      -rate * dt,
      Math.min(rate * dt, target - this.velocity),
    );
    this.metres += this.velocity * dt;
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
        this.velocity = 0;
        break;
      }
      this.edge = previous;
      this.metres += previous.metres;
    }
    for (let i = 0; i < 12 && this.metres > this.edge.metres; i++) {
      const choice = this.buffer > 0 ? this.steering : 0;
      const next = this.continuation(choice);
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
        this.velocity = 0;
        break;
      }
      this.metres -= this.edge.metres;
      this.edge = next;
    }
    return this.pose();
  }
  pose() {
    return {
      at: lerpPosition(
        this.edge.start,
        this.edge.end,
        Math.min(1, this.metres / this.edge.metres),
      ),
      bearing: this.edge.heading,
      speed: Math.abs(this.velocity),
      road: this.edge.segment.name,
    };
  }
}

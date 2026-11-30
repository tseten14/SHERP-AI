import { bodyDistanceSq, type MobileObstacle } from "./mobility-contact";
import type { XY } from "./geo";
import type { Road } from "./geometry";

type Edge = {
  a: XY;
  b: XY;
  from: string;
  to: string;
  length: number;
  dx: number;
  dz: number;
  drive: boolean;
  crossing: boolean;
  offset: number;
  deck: number;
  level: number;
  speed: number;
  signal: boolean;
};
type Agent = {
  id: number;
  edge: Edge;
  along: number;
  distance: number;
  acceleration: number;
  turnRate: number;
  speed: number;
  x: number;
  z: number;
  yaw: number;
  kind: "car" | "van" | "pedestrian";
  parked: boolean;
  shuttle?: { path: Edge[]; index: number; dwell: number };
};
type Signal = { x: number; z: number; category: string };
export type TrafficDensity = 0 | 1 | 2;

const key = (p: XY, drive: boolean, level: number) =>
  [Math.round(p[0] * 10), Math.round(p[1] * 10), drive, level].join("/");
const bucket = (x: number, z: number) =>
  Math.floor(x / 16) + "/" + Math.floor(z / 16);

// Scenario timing, not a municipal signal plan. Three-second clearance separates phases.
export function signalAspect(seconds: number, dx: number, dz: number) {
  const offset = Math.abs(dx) > Math.abs(dz) ? 0 : 24;
  const phase = (seconds + offset) % 48;
  return phase < 18 ? "green" : phase < 21 ? "amber" : "red";
}

export class TrafficNetwork {
  readonly actors: Agent[] = [];
  readonly edges: Edge[] = [];
  private outgoing = new Map<string, Edge[]>();
  private elapsed = 0;
  private density: TrafficDensity = 0;
  private nextId = 0;
  private readonly shuttlePath: Edge[];
  constructor(roads: Road[], signals: Signal[]) {
    const controls = new Map<string, Signal[]>();
    for (const signal of signals) {
      if (!/traffic[_ ]signals?|traffic light/i.test(signal.category)) continue;
      const id = bucket(signal.x, signal.z);
      if (!controls.has(id)) controls.set(id, []);
      controls.get(id)!.push(signal);
    }
    function signalAt(x: number, z: number) {
      for (const i of [-16, 0, 16])
        for (const j of [-16, 0, 16])
          if (
            controls
              .get(bucket(x + i, z + j))
              ?.some((s) => Math.hypot(s.x - x, s.z - z) < 9)
          )
            return true;
      return false;
    }
    const seen = new Set<string>();
    for (const road of roads) {
      if (
        !road.drive &&
        !/footway|sidewalk|pedestrian|crossing|path/.test(road.kind ?? "")
      )
        continue;
      for (let i = 1; i < road.points.length; i++) {
        for (const reverse of [false, true]) {
          if (road.drive && road.oneway === (reverse ? 1 : -1)) continue;
          const a = road.points[reverse ? i : i - 1],
            b = road.points[reverse ? i - 1 : i];
          const from = key(a, road.drive, road.layer ?? 0),
            to = key(b, road.drive, road.layer ?? 0);
          const id = from + "|" + to,
            length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (length < 0.25 || seen.has(id)) continue;
          seen.add(id);
          const dx = (b[0] - a[0]) / length,
            dz = (b[1] - a[1]) / length;
          const edge: Edge = {
            a,
            b,
            from,
            to,
            length,
            dx,
            dz,
            drive: road.drive,
            crossing: road.kind === "crossing",
            offset:
              road.drive && (road.lanes ?? 0) >= 2
                ? Math.min(1.6, (road.width ?? 6) / 4)
                : 0,
            deck: road.deck ?? 0,
            level: road.layer ?? 0,
            signal: road.drive && signalAt(...b),
            speed: road.drive
              ? /motorway|trunk/.test(road.kind ?? "")
                ? 18
                : 8.5
              : 1.3,
          };
          this.edges.push(edge);
          if (!this.outgoing.has(from)) this.outgoing.set(from, []);
          this.outgoing.get(from)!.push(edge);
        }
      }
    }
    this.shuttlePath = this.planShuttle(signals);
  }
  // A scenario shuttle connects two mapped bus stops via directed road edges.
  // The service pattern and dwell time are synthetic, independent of GTFS schedules.
  private planShuttle(objects: Signal[]) {
    const origins = new Set<string>();
    const stops = objects
      .filter((o) => /^bus[ _]stop$/.test(o.category))
      .slice(0, 64);
    if (stops.length < 2) return [];
    for (const stop of stops) {
      let nearest: Edge | undefined,
        distance = 28;
      for (const e of this.edges) {
        if (!e.drive) continue;
        const d = Math.hypot(e.a[0] - stop.x, e.a[1] - stop.z);
        if (d < distance) {
          distance = d;
          nearest = e;
        }
      }
      if (nearest) origins.add(nearest.from);
    }
    for (const origin of Array.from(origins).slice(0, 8)) {
      const start = this.outgoing.get(origin)?.[0]?.a;
      if (!start) continue;
      const previous = new Map<string, Edge>();
      const queue = [origin];
      for (let i = 0; i < queue.length; i++) {
        for (const edge of this.outgoing.get(queue[i]) ?? []) {
          if (edge.to === origin || previous.has(edge.to)) continue;
          previous.set(edge.to, edge);
          queue.push(edge.to);
          if (
            origins.has(edge.to) &&
            Math.hypot(edge.b[0] - start[0], edge.b[1] - start[1]) >= 75
          ) {
            const path: Edge[] = [edge];
            while (path[0].from !== origin)
              path.unshift(previous.get(path[0].from)!);
            return path;
          }
        }
      }
    }
    return [];
  }
  get seconds() {
    return this.elapsed;
  }
  setDensity(density: TrafficDensity) {
    if (density === this.density) return;
    this.density = density;
    this.elapsed = 0;
    this.actors.length = 0;
    const used = new Set<string>();
    if (density && this.shuttlePath.length) {
      const first = this.shuttlePath[0];
      this.actors.push({
        id: 0,
        kind: "van",
        edge: first,
        along: 0,
        distance: 0,
        acceleration: 0,
        turnRate: 0,
        speed: 0,
        x: first.a[0],
        z: first.a[1],
        yaw: Math.atan2(first.dx, -first.dz),
        parked: false,
        shuttle: { path: this.shuttlePath, index: 0, dwell: 6 },
      });
      used.add([first.from, first.to].sort().join("|"));
    }
    for (const drive of [true, false]) {
      const count = density * (drive ? 14 : 10);
      let seeded = drive ? this.actors.length : 0;
      const eligible = this.edges.filter(
        (e) => e.drive === drive && e.length > (drive ? 14 : 4),
      );
      // Deterministic shuffle visits every candidate once, including sparse rural graphs.
      let seed = 7321;
      for (let i = eligible.length - 1; i > 0; i--) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const j = seed % (i + 1);
        [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
      }
      for (const e of eligible) {
        if (seeded === count) break;
        const k = [e.from, e.to].sort().join("|");
        if (used.has(k)) continue;
        const along = e.length * 0.4;
        const x = e.a[0] + e.dx * along,
          z = e.a[1] + e.dz * along;
        if (
          this.actors.some(
            (a) => Math.hypot(a.x - x, a.z - z) < (drive ? 9 : 2),
          )
        )
          continue;
        used.add(k);
        const id = this.actors.length;
        const actor: Agent = {
          id,
          edge: e,
          along,
          distance: 0,
          acceleration: 0,
          turnRate: 0,
          speed: 0,
          x,
          z,
          yaw: Math.atan2(e.dx, -e.dz),
          kind: drive ? (id % 5 === 2 ? "van" : "car") : "pedestrian",
          parked: false,
        };
        this.position(actor);
        this.actors.push(actor);
        seeded++;
      }
    }
  }
  /** Rebind agents on shared directed geometry when a streamed scene changes its local origin. */
  continueFrom(old: TrafficNetwork, rebase: (x: number, z: number) => XY) {
    if (!this.density || !old.actors.length) return;
    const seeded = this.actors.splice(0);
    const byEndpoints = new Map(
      this.edges.map((e) => [e.from + "|" + e.to, e]),
    );
    const matches = new Map<Edge, Edge | null>();
    const match = (before: Edge) => {
      if (matches.has(before)) return matches.get(before);
      const a = rebase(...before.a),
        b = rebase(...before.b);
      const result = byEndpoints.get(
        key(a, before.drive, before.level) +
          "|" +
          key(b, before.drive, before.level),
      );
      matches.set(before, result ?? null);
      return result;
    };
    this.nextId = Math.max(old.nextId, ...old.actors.map((a) => a.id + 1));
    this.elapsed = old.elapsed;
    for (const prior of old.actors) {
      const edge = match(prior.edge);
      if (!edge) continue;
      let shuttle: Agent["shuttle"];
      if (prior.shuttle) {
        const path = prior.shuttle.path.map(match);
        if (path.some((e) => !e)) continue;
        shuttle = { ...prior.shuttle, path: path as Edge[] };
      }
      const actor = {
        ...prior,
        edge,
        shuttle,
        along: Math.min(
          edge.length,
          (prior.along * edge.length) / prior.edge.length,
        ),
      };
      this.position(actor);
      this.actors.push(actor);
    }
    // Only seed newly admitted geometry. Repeatedly streaming the same street
    // must not spawn another set behind the actors that already moved along it.
    const sharedEdges = new Set(old.edges.map(match));
    const limits = { cars: this.density * 14, walkers: this.density * 10 };
    let cars = this.actors.filter((a) => a.edge.drive).length;
    let walkers = this.actors.length - cars;
    for (const actor of seeded) {
      if (sharedEdges.has(actor.edge)) continue;
      if (actor.edge.drive ? cars >= limits.cars : walkers >= limits.walkers)
        continue;
      if (actor.shuttle && this.actors.some((a) => a.shuttle)) continue;
      if (
        this.actors.some(
          (a) =>
            Math.abs(a.edge.deck - actor.edge.deck) < 1.5 &&
            Math.hypot(a.x - actor.x, a.z - actor.z) <
              (actor.edge.drive ? 9 : 2),
        )
      )
        continue;
      actor.id = this.nextId++;
      this.actors.push(actor);
      if (actor.edge.drive) cars++;
      else walkers++;
    }
  }

  private position(actor: Agent) {
    const e = actor.edge;
    // Fade the illustrative lane offset at shared nodes for continuity through turns.
    const offset =
      (actor.kind === "pedestrian" && !e.crossing ? 0.29 : e.offset) *
      Math.min(1, actor.along / 5, (e.length - actor.along) / 5);
    actor.x = e.a[0] + e.dx * actor.along - e.dz * offset;
    actor.z = e.a[1] + e.dz * actor.along + e.dx * offset;
  }
  step(dt: number, ego?: MobileObstacle) {
    if (!this.actors.length || dt <= 0) return;
    this.elapsed += dt;
    const targets = this.actors.map((actor) => {
      const e = actor.edge;
      if (actor.parked) return 0;
      if (actor.shuttle && actor.shuttle.dwell > 0) {
        actor.shuttle.dwell -= dt;
        return 0;
      }
      let clearance =
        actor.shuttle && actor.shuttle.index === actor.shuttle.path.length - 1
          ? Math.max(0, e.length - actor.along)
          : Infinity;
      if (
        e.drive &&
        e.signal &&
        e.length - actor.along > 2 &&
        signalAspect(this.elapsed, e.dx, e.dz) !== "green"
      )
        clearance = e.length - actor.along - 3;
      if (e.drive)
        for (const other of this.actors) {
          if (actor === other || Math.abs(e.deck - other.edge.deck) > 2)
            continue;
          const dx = other.x - actor.x,
            dz = other.z - actor.z,
            ahead = dx * e.dx + dz * e.dz;
          if (ahead <= 0 || ahead > 28 || Math.abs(dx * e.dz - dz * e.dx) > 2.4)
            continue;
          if (other.edge.drive || other.edge.crossing)
            clearance = Math.min(clearance, ahead - 5);
        }
      if (!e.drive) {
        for (const other of this.actors) {
          if (actor === other || Math.abs(e.deck - other.edge.deck) > 1.5)
            continue;
          const dx = other.x - actor.x,
            dz = other.z - actor.z;
          const ahead = dx * e.dx + dz * e.dz;
          if (other.kind === "pedestrian") {
            // Walkers going opposite ways keep to their side. Limit closing speed in queues.
            if (
              other.edge === e &&
              ahead > 0 &&
              ahead < 1.5 &&
              Math.abs(dx * e.dz - dz * e.dx) < 0.5
            )
              clearance = Math.min(clearance, Math.max(0, ahead - 0.65) * 0.35);
          } else if (
            e.crossing &&
            other.speed > 1.0 &&
            ahead > -1 &&
            ahead < 4 &&
            Math.abs(dx * e.dz - dz * e.dx) < 2.8
          )
            clearance = 0;
        }
      }
      if (ego && Math.abs(e.deck - ego.deck) < 2.4) {
        const dx = ego.x - actor.x,
          dz = ego.z - actor.z;
        const ahead = dx * e.dx + dz * e.dz;
        if (
          ahead >= 0 &&
          ahead < 32 &&
          Math.abs(dx * e.dz - dz * e.dx) < ego.radius + ego.halfSegment + 1.2
        )
          clearance = Math.min(
            clearance,
            ahead - ego.halfSegment - ego.radius - (e.drive ? 3 : 0.5),
          );
      }
      return Math.min(e.speed, Math.sqrt(2 * 3.5 * Math.max(0, clearance)));
    });
    this.actors.forEach((actor, i) => {
      const target = targets[i],
        accel = actor.edge.drive ? 2 : 1.3;
      const priorSpeed = actor.speed;
      actor.speed += Math.max(
        -5 * dt,
        Math.min(accel * dt, target - actor.speed),
      );
      const priorShuttleIndex = actor.shuttle?.index;
      const priorEdge = actor.edge,
        priorAlong = actor.along,
        priorX = actor.x,
        priorZ = actor.z;
      actor.along += actor.speed * dt;
      while (actor.along >= actor.edge.length) {
        const e = actor.edge;
        if (actor.shuttle) {
          const next = actor.shuttle.path[actor.shuttle.index + 1];
          if (!next) {
            actor.along = e.length;
            actor.speed = 0;
            actor.parked = true;
            break;
          }
          actor.shuttle.index++;
          actor.along -= e.length;
          actor.edge = next;
          continue;
        }
        const choices = (this.outgoing.get(e.to) ?? []).filter(
          (next) => next.to !== e.from,
        );
        if (!choices.length) {
          actor.along = e.length;
          actor.speed = 0;
          actor.parked = true;
          break;
        }
        actor.along -= e.length;
        actor.edge = choices[actor.id % choices.length];
      }
      this.position(actor);
      if (
        ego &&
        Math.abs(actor.edge.deck - ego.deck) < 2.4 &&
        Math.abs(actor.x - ego.x) < 8 &&
        Math.abs(actor.z - ego.z) < 8
      ) {
        const separation = bodyDistanceSq(actor.x, actor.z, ego);
        if (
          separation < (ego.radius + (actor.edge.drive ? 2.45 : 0.3)) ** 2 &&
          separation < bodyDistanceSq(priorX, priorZ, ego)
        ) {
          if (actor.shuttle && priorShuttleIndex !== undefined)
            actor.shuttle.index = priorShuttleIndex;
          actor.edge = priorEdge;
          actor.along = priorAlong;
          actor.x = priorX;
          actor.z = priorZ;
          actor.speed = 0;
          actor.parked = false;
        }
      }
      const goal = Math.atan2(actor.edge.dx, -actor.edge.dz);
      const delta = Math.atan2(
        Math.sin(goal - actor.yaw),
        Math.cos(goal - actor.yaw),
      );
      const turn = delta * (1 - Math.exp(-7 * dt));
      actor.turnRate = turn / dt;
      actor.acceleration = (actor.speed - priorSpeed) / dt;
      actor.distance += Math.hypot(actor.x - priorX, actor.z - priorZ);
      actor.yaw += turn;
    });
  }
}

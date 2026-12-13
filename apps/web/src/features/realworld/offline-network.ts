import { distance, type Journey } from "@/components/navigation/routes";
import { crossesClosure, localAdvisories, obstacleFilter } from "./traffic-advisories";
import { frame, type Coord } from "./geo";

export const coverage = [-83.835, 42.205, -83.645, 42.345] as const;
export function insidePack([x, y]: Coord) {
  return (
    x >= coverage[0] && x <= coverage[2] && y >= coverage[1] && y <= coverage[3]
  );
}
export type Street = [
  name: string,
  direction: number,
  points: Coord[],
  way?: string,
];
type Restrictions = Record<string, (string | number)[][]>;
type Edge = { to: number; name: string; metres: number };
type Candidate = { node: number; score: number; order: number };

function sooner(a: Candidate, b: Candidate) {
  return a.score < b.score || (a.score === b.score && a.order < b.order);
}

/** The first insertion breaks ties, matching the planner's original Set order. */
class RouteFrontier {
  private readonly heap: Candidate[] = [];
  private readonly positions: Int32Array;
  private order = 0;

  constructor(size: number) {
    this.positions = new Int32Array(size).fill(-1);
  }

  get size() {
    return this.heap.length;
  }

  addOrLower(node: number, score: number) {
    let index = this.positions[node];
    let entry = this.heap[index];
    if (entry) {
      entry.score = score;
    } else {
      index = this.heap.length;
      entry = { node, score, order: this.order++ };
      this.heap.push(entry);
    }
    while (index > 0) {
      const parentIndex = (index - 1) >>> 1;
      const parent = this.heap[parentIndex];
      if (!sooner(entry, parent)) break;
      this.heap[index] = parent;
      this.positions[parent.node] = index;
      index = parentIndex;
    }
    this.heap[index] = entry;
    this.positions[node] = index;
  }

  take() {
    const first = this.heap[0];
    const last = this.heap.pop()!;
    this.positions[first.node] = -1;
    if (!this.size) return first.node;
    let index = 0;
    while (index * 2 + 1 < this.size) {
      let childIndex = index * 2 + 1;
      if (
        childIndex + 1 < this.size &&
        sooner(this.heap[childIndex + 1], this.heap[childIndex])
      )
        childIndex += 1;
      const child = this.heap[childIndex];
      if (!sooner(child, last)) break;
      this.heap[index] = child;
      this.positions[child.node] = index;
      index = childIndex;
    }
    this.heap[index] = last;
    this.positions[last.node] = index;
    return first.node;
  }
}

const snapWindow = 0.002;
const column = (x: number) => Math.floor((x - coverage[0]) / snapWindow);
const row = (y: number) => Math.floor((y - coverage[1]) / snapWindow);
const columns = column(coverage[2]) + 1;

/** The simulator uses shared OSM vertices, never geometric line crossings. */
export class OfflineNetwork {
  private nodes: Coord[] = [];
  private edges: Edge[][] = [];
  private cells: (number[] | undefined)[] = [];
  private readonly vertices: number;
  constructor(streets: Street[], restrictions: Restrictions = {}) {
    // Only ways referenced by a relation have IDs in the compact street file.
    const ways = new Map<Edge, string>();
    const arrivals: { edge: Edge; from: number; source: string }[] = [];
    const connect = (from: number, edge: Edge, source?: string) => {
      this.edges[from].push(edge);
      if (!source) return;
      ways.set(edge, source);
      if (restrictions[source]) arrivals.push({ edge, from, source });
    };
    const ids = new Map<string, number>();
    const index = (p: Coord) => {
      const key = p.join(",");
      const id = ids.get(key);
      if (id !== undefined) return id;
      const node = this.nodes.length;
      ids.set(key, node);
      const cell = row(p[1]) * columns + column(p[0]);
      (this.cells[cell] ??= []).push(node);
      this.edges.push([]);
      this.nodes.push(p);
      return node;
    };
    for (const [name, direction, points, way] of streets) {
      for (let i = 1; i < points.length; i++) {
        const p = points[i - 1],
          q = points[i];
        if (!insidePack(p) || !insidePack(q)) continue;
        const a = index(p),
          b = index(q);
        if (a === b) continue;
        const metres = distance(p, q);
        if (direction >= 0) connect(a, { to: b, name, metres }, way);
        if (direction <= 0) connect(b, { to: a, name, metres }, way);
      }
    }
    if (!this.nodes.length) throw Error("No usable streets in this pack.");
    this.vertices = this.nodes.length;

    // A cheaper arrival from a restricted approach must not discard a legal
    // route through the same junction. Split only affected arrivals, keeping
    // their exact coordinates and sharing the original outgoing edge objects
    // so restrictions at consecutive junctions compose.
    for (const { edge, from, source } of arrivals) {
      const via = edge.to;
      const exits = this.edges[via];
      const rules = restrictions[source].filter(
        ([lon, lat, target, , except]) =>
          ids.get(lon + "," + lat) === via &&
          !/(^|;)(motorcar|motor_vehicle|vehicle)(;|$)/.test(String(except)) &&
          exits.some((exit) => ways.get(exit) === target),
      );
      if (!rules.length) continue;
      const allowed = exits.filter((exit) => {
        // A same-way no_u_turn still permits continuing along that way.
        if (this.nodes[exit.to] === this.nodes[from]) return false;
        return rules.every(([, , target, type]) => {
          if (target === source && type === "no_u_turn") return true;
          const matches = ways.get(exit) === target;
          return String(type).startsWith("only_") ? matches : !matches;
        });
      });
      if (allowed.length === exits.length) continue;
      edge.to = this.nodes.length;
      this.nodes.push(this.nodes[via]);
      this.edges.push(allowed);
    }
  }
  get size() {
    return this.vertices;
  }

  private snap(p: Coord) {
    if (!insidePack(p))
      throw Error(
        "Outside Ann Arbor coverage. Choose a point in the city or switch to Online.",
      );
    const local = frame(p);
    let best = 125,
      id = -1;
    const left = Math.max(0, column(p[0] - snapWindow));
    const right = Math.min(columns - 1, column(p[0] + snapWindow));
    const top = Math.max(0, row(p[1] - snapWindow));
    const bottom = Math.min(row(coverage[3]), row(p[1] + snapWindow));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const candidates = this.cells[y * columns + x];
        if (!candidates) continue;
        for (const i of candidates) {
          const q = this.nodes[i];
          if (
            Math.abs(q[0] - p[0]) > snapWindow ||
            Math.abs(q[1] - p[1]) > snapWindow
          )
            continue;
          const d = Math.hypot(...local.toLocal(q));
          if (d < best || (d === best && id >= 0 && i < id)) {
            best = d;
            id = i;
          }
        }
      }
    }
    if (id < 0)
      throw Error("Choose a location within 125 m of a mapped street vertex.");
    return id;
  }

  route(from: Coord, to: Coord, avoid?: Coord, now = Date.now()): Journey {
    const notices = localAdvisories(from, now);
    const blocked = avoid && obstacleFilter(avoid);
    const local = frame(from);
    const start = this.snap(from),
      end = this.snap(to);
    if (start === end)
      throw Error(
        "Both points snap to the same street vertex. Choose a longer route.",
      );
    const cost = new Float64Array(this.nodes.length).fill(Infinity);
    const prev = new Int32Array(this.nodes.length).fill(-1);
    const names: string[] = [];
    const open = new RouteFrontier(this.nodes.length);
    let goal = -1;
    cost[start] = 0;
    open.addOrLower(start, 0);
    while (open.size) {
      const at = open.take();
      if (this.nodes[at] === this.nodes[end]) {
        goal = at;
        break;
      }
      for (const edge of this.edges[at]) {
        const next = cost[at] + edge.metres,
          v = edge.to;
        if (next >= cost[v]) continue;
        const closure = notices.get(edge.name);
        if ((closure && crossesClosure(local.toLocal(this.nodes[at]), local.toLocal(this.nodes[v]), closure)) ||
            blocked?.(this.nodes[at], this.nodes[v])) continue;
        // Do not bypass a turn rule by reversing at the next shape point.
        if (this.nodes[prev[at]] === this.nodes[v]) continue;
        cost[v] = next;
        prev[v] = at;
        names[v] = edge.name;
        open.addOrLower(v, next + distance(this.nodes[v], this.nodes[end]));
      }
    }
    if (goal < 0)
      throw Error(
        "No connected local route. Pick another street or switch to Online.",
      );
    const path: number[] = [];
    for (let i = goal; i >= 0; i = prev[i]) path.push(i);
    path.reverse();
    const points = path.map((i) => this.nodes[i]),
      offsets = path.map((i) => cost[i]);
    const turns: Journey["turns"] = [];
    for (let i = 1; i < path.length - 1; i++) {
      const { toLocal } = frame(points[i]);
      const [a, b] = toLocal(points[i - 1]),
        [c, d] = toLocal(points[i + 1]);
      const angle = Math.atan2(b * c - a * d, -a * c - b * d);
      if (
        Math.abs(angle) < 0.65 ||
        (names[path[i]] && names[path[i]] === names[path[i + 1]])
      )
        continue;
      const name = names[path[i + 1]];
      turns.push({
        begin_shape_index: i,
        instruction:
          "Turn " +
          (angle > 0 ? "right" : "left") +
          (name ? " onto " + name : ""),
        time: 0,
      });
    }
    return {
      points,
      offsets,
      turns,
      seconds: cost[goal] / 10,
      km: cost[goal] / 1000,
    };
  }
}

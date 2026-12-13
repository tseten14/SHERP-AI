import { distance, type Journey } from "@/components/navigation/routes";
import { frame, type Coord } from "./geo";

export const coverage = [-83.835, 42.205, -83.645, 42.345] as const;
export function insidePack([x, y]: Coord) {
  return (
    x >= coverage[0] && x <= coverage[2] && y >= coverage[1] && y <= coverage[3]
  );
}
export type Street = [name: string, direction: number, points: Coord[]];
type Edge = { to: number; name: string; metres: number };

/** The simulator uses shared OSM vertices, never geometric line crossings. */
export class OfflineNetwork {
  private nodes: Coord[] = [];
  private edges: Edge[][] = [];
  constructor(streets: Street[]) {
    const ids = new Map<string, number>();
    const index = (p: Coord) => {
      const key = p.join(",");
      const id = ids.get(key);
      if (id !== undefined) return id;
      ids.set(key, this.nodes.length);
      this.edges.push([]);
      return this.nodes.push(p) - 1;
    };
    for (const [name, direction, points] of streets) {
      for (let i = 1; i < points.length; i++) {
        const p = points[i - 1],
          q = points[i];
        if (!insidePack(p) || !insidePack(q)) continue;
        const a = index(p),
          b = index(q);
        if (a === b) continue;
        const metres = distance(p, q);
        if (direction >= 0) this.edges[a].push({ to: b, name, metres });
        if (direction <= 0) this.edges[b].push({ to: a, name, metres });
      }
    }
    if (!this.nodes.length) throw Error("No usable streets in this pack.");
  }
  get size() {
    return this.nodes.length;
  }

  private snap(p: Coord) {
    if (!insidePack(p))
      throw Error(
        "Outside Ann Arbor coverage. Choose a point in the city or switch to Online.",
      );
    const local = frame(p);
    let best = 125,
      id = -1;
    this.nodes.forEach((q, i) => {
      if (Math.abs(q[0] - p[0]) > 0.002 || Math.abs(q[1] - p[1]) > 0.002)
        return;
      const d = Math.hypot(...local.toLocal(q));
      if (d < best) {
        best = d;
        id = i;
      }
    });
    if (id < 0)
      throw Error("Choose a location within 125 m of a mapped street vertex.");
    return id;
  }

  route(from: Coord, to: Coord): Journey {
    const start = this.snap(from),
      end = this.snap(to);
    if (start === end)
      throw Error(
        "Both points snap to the same street vertex. Choose a longer route.",
      );
    const cost = new Float64Array(this.size).fill(Infinity);
    const prev = new Int32Array(this.size).fill(-1);
    const names: string[] = [];
    const open = new Set([start]);
    const score = new Float64Array(this.size);
    cost[start] = 0;
    while (open.size) {
      let at = -1;
      for (const i of open) if (at === -1 || score[i] < score[at]) at = i;
      if (at === end) break;
      open.delete(at);
      for (const edge of this.edges[at]) {
        const next = cost[at] + edge.metres,
          v = edge.to;
        if (next >= cost[v]) continue;
        cost[v] = next;
        prev[v] = at;
        names[v] = edge.name;
        score[v] = next + distance(this.nodes[v], this.nodes[end]);
        open.add(v);
      }
    }
    if (prev[end] < 0)
      throw Error(
        "No connected local route. Pick another street or switch to Online.",
      );
    const path: number[] = [];
    for (let i = end; i >= 0; i = prev[i]) path.push(i);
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
      seconds: cost[end] / 10,
      km: cost[end] / 1000,
    };
  }
}

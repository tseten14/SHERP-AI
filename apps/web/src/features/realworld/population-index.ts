import RBush from "rbush";
import { seed } from "./population";
import type { ParkingSite } from "./population-sites";
import type { TrafficLayout } from "./traffic-network";

type Edge = TrafficLayout["edges"][number];
type Cell = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  edges: number[];
  sites: number[];
};

/** A network's road geometry and parking stalls are fixed for its lifetime.
 * Group short segments so even large downloads need only a few thousand
 * spatial records. Each segment belongs to one cell, whose bounds include
 * BOTH endpoints so a long road crossing the search area is never lost.
 */
export class PopulationIndex {
  private readonly cells = new RBush<Cell>();
  private readonly parkingRank: Float64Array;
  private readonly starts: Uint32Array;
  private readonly along: Float64Array;
  private readonly draws: Float64Array;

  constructor(
    private readonly edges: readonly Edge[],
    private readonly sites: readonly ParkingSite[],
    eligible: (edge: Edge) => boolean,
  ) {
    const groups = new Map<string, Cell>();
    function group(x: number, z: number, endX = x, endZ = z) {
      const key = Math.floor(x / 100) + "/" + Math.floor(z / 100);
      let cell = groups.get(key);
      if (!cell) {
        cell = { minX: x, minY: z, maxX: x, maxY: z, edges: [], sites: [] };
        groups.set(key, cell);
      }
      cell.minX = Math.min(cell.minX, x, endX);
      cell.minY = Math.min(cell.minY, z, endZ);
      cell.maxX = Math.max(cell.maxX, x, endX);
      cell.maxY = Math.max(cell.maxY, z, endZ);
      return cell;
    }

    // Bake only the deterministic parts of the sampling formula. Positions
    // and ranking draws stay double precision. Demand still uses the exact
    // current focus, radius and time of day.
    this.starts = new Uint32Array(edges.length + 1);
    let total = 0;
    edges.forEach((e, i) => {
      this.starts[i] = total;
      if (e.length < (e.drive ? 4 : 2) || !eligible(e)) return;
      group(e.a[0], e.a[1], e.b[0], e.b[1]).edges.push(i);
      total += Math.max(
        1,
        Math.min(24, Math.floor(e.length / (e.drive ? 25 : 15))),
      );
    });
    this.starts[edges.length] = total;
    this.along = new Float64Array(total);
    this.draws = new Float64Array(total);
    edges.forEach((e, i) => {
      const start = this.starts[i],
        count = this.starts[i + 1] - start;
      for (let j = 0; j < count; j++) {
        const token = e.sequence + "/" + j;
        this.along[start + j] =
          (e.length * (j + 0.25 + 0.5 * seed(token + "s"))) / count;
        this.draws[start + j] = -Math.log(0.0001 + 0.9999 * seed(token + "d"));
      }
    });
    this.parkingRank = new Float64Array(sites.length);
    sites.forEach((site, i) => {
      group(site.x, site.z).sites.push(i);
      this.parkingRank[i] = seed(site.id);
    });
    this.cells.load([...groups.values()]);
  }

  nearby(x: number, z: number, radius: number) {
    const edges: number[] = [],
      parking: number[] = [];
    for (const cell of this.cells.search({
      minX: x - radius,
      minY: z - radius,
      maxX: x + radius,
      maxY: z + radius,
    })) {
      for (const id of cell.edges) edges.push(id);
      for (const id of cell.sites) {
        const s = this.sites[id];
        if (Math.hypot(s.x - x, s.z - z) <= radius) parking.push(id);
      }
    }
    // Preserve summation order and stable ties from the original layout.
    edges.sort((a, b) => a - b);
    parking.sort((a, b) => this.parkingRank[a] - this.parkingRank[b] || a - b);
    return { edges, sites: parking.map((i) => this.sites[i]) };
  }

  addSlots(
    id: number,
    x: number,
    z: number,
    radius: number,
    demand: number,
    candidates: PopulationCandidate[],
  ) {
    const e = this.edges[id];
    const start = this.starts[id];
    for (let i = start; i < this.starts[id + 1]; i++) {
      const along = this.along[i];
      const distance = Math.hypot(
        e.a[0] + along * e.dx - x,
        e.a[1] + along * e.dz - z,
      );
      if (distance > radius) continue;
      const weight = demand / (1 + 4 * (distance / Math.max(1, radius)) ** 2);
      candidates.push({
        edge: e,
        along,
        distance,
        score: this.draws[i] / weight,
        slot: i - start,
      });
    }
  }
}

export type PopulationCandidate = {
  edge: Edge;
  along: number;
  distance: number;
  score: number;
  slot: number;
};

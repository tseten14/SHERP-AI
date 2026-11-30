import RBush from "rbush";
import { tagsOf, type Coord, type WorldFeature, type XY } from "./geo";

type Mount = { at: XY; along: XY; error: number };
type Entrance = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  mount?: Mount;
};
type Point3 = [number, number, number];
const tolerance = 0.8;

function dimension(
  tag: string | undefined,
  fallback: number,
  min: number,
  max: number,
) {
  const n = Number(tag?.trim().replace(/\s*m$/, ""));
  return n >= min && n <= max ? n : fallback;
}

/** Match ground-level entrance nodes to a facade. Dimensions and finish are
 * illustrative unless the entrance node supplies a physical width or height. */
export class MappedEntrances {
  private index: RBush<Entrance>;
  private nodes: Entrance[] = [];
  constructor(
    features: WorldFeature[],
    project: (p: Coord) => XY,
    radius: number,
  ) {
    const seen = new Set<string>();
    for (const f of features) {
      if (
        f.geometry.type !== "Point" ||
        f.properties.class !== "addresses" ||
        f.properties.subclass !== "entrance"
      )
        continue;
      const tags = tagsOf(f);
      if (
        tags.entrance === "no" ||
        tags.door === "no" ||
        (tags.level && !tags.level.split(";").includes("0"))
      )
        continue;
      const [lon, lat] = f.geometry.coordinates,
        [x, z] = project([lon, lat]);
      if (Math.max(Math.abs(x), Math.abs(z)) > radius) continue;
      const id = lon.toFixed(6) + "/" + lat.toFixed(6);
      if (seen.has(id)) continue;
      seen.add(id);
      this.nodes.push({
        minX: x,
        maxX: x,
        minY: z,
        maxY: z,
        width: dimension(tags.width, 1, 0.6, 3),
        height: dimension(tags.height, 2.12, 1.5, 4),
      });
    }
    this.index = new RBush<Entrance>().load(this.nodes);
  }
  match(
    previous: XY,
    a: XY,
    b: XY,
    next: XY,
    eaves: number,
    ground: (x: number, z: number) => number,
  ) {
    if (!this.nodes.length) return;
    const nearby = this.index.search({
      minX: Math.min(a[0], b[0]) - tolerance,
      maxX: Math.max(a[0], b[0]) + tolerance,
      minY: Math.min(a[1], b[1]) - tolerance,
      maxY: Math.max(a[1], b[1]) + tolerance,
    });
    if (!nearby.length) return;
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      length = Math.hypot(dx, dz);
    if (length < 0.02) return;
    const ux = dx / length,
      uz = dz / length;
    const continuation = (from: XY, to: XY) => {
      const x = to[0] - from[0],
        z = to[1] - from[1],
        d = Math.hypot(x, z);
      return d && (x * ux + z * uz) / d > 0.99 ? d : 0;
    };
    const before = continuation(previous, a),
      after = continuation(b, next);
    for (const node of nearby) {
      const along = (node.minX - a[0]) * ux + (node.minY - a[1]) * uz;
      if (
        along < -0.01 ||
        along > length + 0.01 ||
        along + before < node.width / 2 ||
        length - along + after < node.width / 2
      )
        continue;
      const x = a[0] + ux * along,
        z = a[1] + uz * along,
        error = Math.hypot(x - node.minX, z - node.minY);
      if (
        error > tolerance ||
        (node.mount && node.mount.error <= error) ||
        ground(x, z) + node.height + 0.08 > eaves
      )
        continue;
      node.mount = { at: [x, z], along: [ux, uz], error };
    }
  }

  emit(
    ground: (x: number, z: number) => number,
    quad: (a: Point3, b: Point3, c: Point3, d: Point3, color: string) => void,
  ) {
    let count = 0;
    for (const node of this.nodes) {
      if (!node.mount) continue;
      const {
        at: [x, z],
        along: [ux, uz],
      } = node.mount;
      const y = ground(x, z);
      const point = (u: number, v: number, offset: number): Point3 => [
        x + u * ux - offset * uz,
        y + v,
        z + u * uz + offset * ux,
      ];
      const rect = (
        l: number,
        r: number,
        b: number,
        t: number,
        offset: number,
        color: string,
      ) =>
        quad(
          point(l, b, offset),
          point(r, b, offset),
          point(r, t, offset),
          point(l, t, offset),
          color,
        );
      const w = node.width / 2,
        h = node.height;
      rect(-w - 0.055, w + 0.055, 0, h + 0.055, 0.035, "#444747");
      rect(-w, w, 0.025, h, 0.045, "#6b726f");
      rect(w - 0.17, w - 0.13, 0.88, 1.12, 0.055, "#abb1a9");
      count++;
    }
    return count;
  }
}

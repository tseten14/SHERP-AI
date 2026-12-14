import {
  clamp,
  frame,
  tagsOf,
  type Coord,
  type WorldFeature,
  type XY,
} from "../realworld/geo";
import { isAngellPortico } from "../realworld/campus-landmarks";
import { closest, inside } from "../realworld/physics";
import { area } from "../realworld/roof";
import type { Detail } from "./model";

export const length = (a: XY, b: XY = [0, 0]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);
export function extent(points: XY[]) {
  let left = Infinity,
    right = -Infinity,
    near = -Infinity,
    far = Infinity;
  for (const [x, z] of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    near = Math.max(near, z);
    far = Math.min(far, z);
  }
  return {
    left,
    right,
    near,
    far,
    width: right - left,
    depth: near - far,
    center: [(left + right) / 2, (near + far) / 2] as XY,
  };
}
export function edges(ring: XY[]) {
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length],
      size = length(a, b) || 1;
    return { a, b, size, dx: (b[0] - a[0]) / size, dz: (b[1] - a[1]) / size };
  });
}
export function contains(point: XY, rings: XY[][]) {
  return (
    inside(point, rings[0]) && !rings.some((r, i) => i > 0 && inside(point, r))
  );
}
export type Block = [left: number, far: number, right: number, near: number];

export function siteParts(detail: Detail) {
  if (detail.property.category === "Vacant land") return [];
  const projection = frame(detail.property.coordinate);
  return detail.buildings
    .flatMap(({ geometry, properties }) =>
      (geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.coordinates
      ).flatMap((polygon, index) => {
        const rings = polygon
          .map((ring, i) => {
            const pts = ring
              .slice(0, -1)
              .map((p) => projection.toLocal(p as XY));
            // A clockwise outer loop has exterior to the left in east/south coordinates.
            if (area(pts) > 0 === (i === 0)) pts.reverse();
            return pts;
          })
          .filter((ring, i) => !i || ring.length >= 3);
        if (!rings[0] || rings[0].length < 3) return [];
        const size =
          Math.abs(area(rings[0])) -
          rings.slice(1).reduce((s, r) => s + Math.abs(area(r)), 0);
        if (size < 3) return [];
        const bounds = extent(rings[0]);
        return [
          {
            ...properties,
            key: properties.id + "-" + index,
            rings,
            size,
            bounds,
            atAddress: contains([0, 0], rings),
          },
        ];
      }),
    )
    .sort(
      (a, b) => Number(b.atAddress) - Number(a.atAddress) || b.size - a.size,
    );
}
export type Part = ReturnType<typeof siteParts>[number];

function horizontal(rings: XY[][], z: number) {
  const cuts: number[] = [];
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i],
        [x2, z2] = ring[(i + 1) % ring.length];
      if (z1 > z !== z2 > z) cuts.push(x1 + ((x2 - x1) * (z - z1)) / (z2 - z1));
    }
  cuts.sort((a, b) => a - b);
  const spans: XY[] = [];
  for (let i = 1; i < cuts.length; i += 2) spans.push([cuts[i - 1], cuts[i]]);
  return spans;
}

// Keep the doorway and a continuous circulation route free. Clip partitions
// at the actual walls and courtyard edges, including concave buildings.
function layout(rings: XY[][], commercial: boolean, garage: boolean) {
  const cross = (z: number) =>
    horizontal(rings, z).find(([a, b]) => a < -0.4 && b > 0.4);
  const depthLimit = Math.max(0, -extent(rings[0]).far);
  let run = 0;
  for (let i = 0.1; i < Math.min(46, depthLimit); i += 0.16) {
    if (!cross(-i)) break;
    run = i;
  }
  const walls: Block[] = [],
    rooms: {
      name: string;
      start: number;
      end: number;
      left: number;
      right: number;
      at: XY;
    }[] = [];
  const count = garage
    ? 1
    : clamp(Math.floor(run / (commercial ? 6 : 3.45)), 1, 3);
  for (let i = 0; i < count; i++) {
    const start = (-i * run) / count,
      end = (-(i + 1) * run) / count;
    if (i)
      for (const [a, b] of horizontal(rings, start)) {
        if (a < -0.85)
          walls.push([a, start - 0.065, Math.min(b, -0.76), start + 0.065]);
        if (b > 0.85)
          walls.push([Math.max(0.76, a), start - 0.065, b, start + 0.065]);
      }
    let left = -6,
      right = 6;
    for (let z = start - 0.12; z > end + 0.08; z -= 0.11) {
      const [a, b] = cross(z) ?? [0, 0];
      left = Math.max(left, a);
      right = Math.min(right, b);
    }
    const name = (
      commercial
        ? ["Lobby", "Meeting space", "Office"]
        : ["Living area", "Kitchen", "Bedroom"]
    )[i];
    rooms.push({
      name: garage ? "Garage" : name,
      start,
      end,
      left,
      right,
      at: [0, start - Math.min(0.67, (run / count) * 0.42)],
    });
  }
  return { walls, rooms, run };
}

export function makeSite(part: Part, detail: Detail, features: WorldFeature[]) {
  const projection = frame(detail.property.coordinate);
  const toWorld = (p: number[]) => projection.toLocal(p as Coord);
  const center = part.bounds.center;
  const lanes: { points: XY[]; width: number; path: boolean }[] = [],
    entries: XY[] = [],
    trees: XY[] = [];
  let street: XY | undefined,
    best = Infinity;
  let tags: Record<string, string> = {};
  const neighbors: { ring: XY[]; height: number; id: string }[] = [];
  for (const f of features) {
    const { geometry: g, properties: p } = f;
    if (g.type === "Point") {
      if (p.subclass === "tree") trees.push(toWorld(g.coordinates));
      if (p.subclass === "entrance" && tagsOf(f).entrance !== "no")
        entries.push(toWorld(g.coordinates));
    }
    if (
      p.class === "buildings" &&
      !p.outline_only &&
      !p.base_m &&
      (g.type === "Polygon" || g.type === "MultiPolygon")
    ) {
      for (const polygon of g.type === "Polygon"
        ? [g.coordinates]
        : g.coordinates) {
        const ring = polygon[0].slice(0, -1).map(toWorld);
        if (ring.length < 3) continue;
        const b = extent(ring);
        if (
          contains(b.center, part.rings) ||
          inside(center, ring) ||
          length(b.center, center) < 1
        ) {
          if (
            Math.abs(area(ring)) / part.size > 0.62 &&
            Math.abs(area(ring)) / part.size < 1.55
          )
            tags = tagsOf(f);
          continue;
        }
        if (
          length(b.center, center) > 105 ||
          ring.some((pt) => contains(pt, part.rings))
        )
          continue;
        neighbors.push({
          ring,
          height: clamp(Number(p.height_m) || 6, 2.5, 120),
          id: p.id || ring[0].join(),
        });
      }
    }
    const path = /^(sidewalk|footway|pedestrian|path|cycleway)$/.test(
      p.subclass ?? "",
    );
    if (
      (p.drive || path) &&
      (g.type === "LineString" || g.type === "MultiLineString")
    ) {
      const service = p.subclass === "service";
      const width = path
        ? 1.65
        : service
          ? 3.5
          : clamp((Number(p.lanes) || 2) * 3.35, 5.6, 22);
      for (const line of g.type === "LineString"
        ? [g.coordinates]
        : g.coordinates) {
        const points = line.map(toWorld);
        lanes.push({ points, width, path });
        if (path) continue;
        for (let i = 1; i < points.length; i++) {
          const pt = closest(center, points[i - 1], points[i]);
          const score = length(center, pt) + (service ? 22 : 0);
          if (score < best) {
            best = score;
            street = pt;
          }
        }
      }
    }
  }
  // Retain the other structures on the same lot even if the street archive
  // has no corresponding building. Replace coincident shapes only once.
  for (const other of siteParts(detail)) {
    if (other.key === part.key || length(other.bounds.center, center) > 105)
      continue;
    const index = neighbors.findIndex(
      (n) =>
        inside(other.bounds.center, n.ring) ||
        contains(extent(n.ring).center, other.rings),
    );
    const model = {
      id: other.id,
      ring: other.rings[0],
      height: other.height ?? (other.garage ? 3 : 6),
    };
    if (index < 0) neighbors.push(model);
    else neighbors[index] = model;
  }

  // Pick a street-facing segment with sufficient clearance for a doorway.
  // A mapped entrance within 90 cm of the municipal wall takes precedence.
  const candidates = edges(part.rings[0]).filter((e) => e.size > 1.35);
  const centerGeo = projection.toGeo(...center);
  const portico =
    /^(UM )?Angell Hall$/i.test(part.name ?? "") &&
    Math.abs(centerGeo[0] + 83.740055) < 0.00012 &&
    Math.abs(centerGeo[1] - 42.27677) < 0.0001
      ? candidates.find((e) => isAngellPortico(e.a, e.b, part.rings[0]))
      : undefined;
  if (!candidates.length) return null;
  let front = candidates[0],
    door: XY = front.a,
    bestScore = -Infinity;
  for (const edge of candidates) {
    const { a, b, dx, dz, size } = edge;
    const mid: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const facing = street
      ? ((street[1] - mid[1]) * dx - (street[0] - mid[0]) * dz) /
        Math.max(0.1, length(street, mid))
      : 0;
    const entrance = entries.find((pt) => length(closest(pt, a, b), pt) < 0.9);
    const offset =
      edge === portico
        ? 0.5
        : entrance
          ? clamp(
              length(a, closest(entrance, a, b)) / size,
              0.65 / size,
              1 - 0.65 / size,
            )
          : 0.5;
    const point: XY = [a[0] + dx * size * offset, a[1] + dz * size * offset];
    let depth = 0;
    for (const d of [0.35, 0.85, 1.4, 2.5, 4, 6, 8, 11, 16]) {
      if (!contains([point[0] + d * dz, point[1] - d * dx], part.rings)) break;
      depth = d;
    }
    const score =
      (edge === portico ? 300 : entrance ? 90 : 0) +
      facing * 16 +
      Math.min(size, 11) * 0.7 +
      depth * 0.47 -
      (depth < 1.4 ? 130 : 0);
    if (score > bestScore) {
      bestScore = score;
      front = edge;
      door = point;
    }
  }
  const { dx, dz } = front;
  const local = ([x, z]: XY): XY => [
    (x - door[0]) * dx + (z - door[1]) * dz,
    (z - door[1]) * dx - (x - door[0]) * dz,
  ];
  const rings = part.rings.map((r) => r.map(local)),
    bounds = extent(rings[0]);
  const p = detail.property;
  const use = tags.building || "";
  const garage = Boolean(part.garage || /^(garage|garages|carport)$/.test(use));
  const apartment =
    !garage &&
    !portico &&
    (["Apartment", "Multifamily", "Condominium"].includes(p.category ?? "") ||
      /apartments|condominium|dormitory/.test(use) ||
      (!p.category && use === "residential" && part.size > 410) ||
      /multiple family|apartment/i.test(p.use ?? "") ||
      (p.category === "Mixed-use" && /res-nonres/i.test(p.use ?? "")) ||
      /apartments|condominium/i.test(part.name ?? ""));
  const commercial =
    !apartment &&
    (!!portico ||
      p.category === "Commercial" ||
      /office|retail|school|commercial|university|hotel|church|hospital/.test(
        use,
      ) ||
      (p.category === null && part.size > 410));
  const levels = Number(tags["building:levels"]);
  const height = Math.max(
    2.65,
    part.height ??
      (levels > 0 && levels < 80 ? levels * 3.2 : commercial ? 10 : 6.4),
  );
  const pitched =
    tags["roof:shape"] !== "flat" &&
    !commercial &&
    height < 13 &&
    part.size < 325 &&
    height > 3.2;
  const rise = pitched
    ? Math.min(
        height * 0.36,
        Math.min(bounds.width, bounds.depth) * 0.32,
        height - 2.7,
      )
    : 0;
  const floors = clamp(
    Math.round(
      levels > 0
        ? levels
        : pitched &&
            p.recordedArea &&
            part.atAddress &&
            p.recordedArea * 0.092903 > part.size * 1.4 &&
            height - rise >= 5
          ? 2
          : (height - rise) / (commercial ? 3.55 : 3.05),
    ),
    1,
    Math.min(80, Math.floor((height - rise) / 2.5)),
  );
  const story = (height - rise) / floors;
  const eye = street ?? ([door[0] - dz * 12, door[1] + dx * 12] as XY);
  const [lon, lat] = projection.toGeo(...eye);
  const heading =
    ((Math.atan2(center[0] - eye[0], eye[1] - center[1]) * 180) / Math.PI +
      360) %
    360;
  return {
    part,
    rings,
    bounds,
    portico: !!portico,
    toGeo: (x: number, z: number) =>
      projection.toGeo(door[0] + x * dx - z * dz, door[1] + x * dz + z * dx),
    doorIndex: part.rings[0].indexOf(front.a),
    commercial,
    apartment,
    story,
    floors,
    height,
    rise,
    tags,
    garage,
    ...layout(rings, commercial, garage),
    trees: trees.map(local),
    lanes: lanes.map((l) => ({ ...l, points: l.points.map(local) })),
    neighbors: neighbors.map((n) => ({ ...n, ring: n.ring.map(local) })),
    street: street ? local(street) : undefined,
    streetURL:
      "https://www.google.com/maps/@?" +
      new URLSearchParams({
        api: "1",
        map_action: "pano",
        viewpoint: lat.toFixed(6) + "," + lon.toFixed(6),
        heading: heading.toFixed(1),
        pitch: "4",
      }).toString(),
  };
}
export type Site = NonNullable<ReturnType<typeof makeSite>>;

export function walkable(
  site: Pick<Site, "rings">,
  obstacles: Block[],
  pt: XY,
) {
  const [x, z] = pt,
    pad = 0.23;
  if (
    !contains(pt, site.rings) ||
    obstacles.some(
      ([a, b, c, d]) =>
        x > a - pad && x < c + pad && z > b - pad && z < d + pad,
    )
  )
    return false;
  for (const ring of site.rings)
    for (let i = 0; i < ring.length; i++)
      if (length(pt, closest(pt, ring[i], ring[(i + 1) % ring.length])) < pad)
        return false;
  return true;
}

import { distance, type Journey } from "@/components/navigation/routes";
import { frame, type Coord, type XY } from "./geo";

// OSM archive, 2026-11-23. Match only the Main–State stretch of Liberty
// and the southbound campus approach. Width is inferred, not lane survey data.
const local = frame([-83.740814, 42.2793445]);
const spine: Coord[] = [
  [-83.7486026, 42.2795872],
  [-83.7473533, 42.2795404],
  [-83.7461233, 42.2795071],
  [-83.7440528, 42.279437],
  [-83.742022, 42.279376],
  [-83.740814, 42.2793445],
  [-83.7407694, 42.2778427],
  [-83.7406986, 42.2751609],
];
const axis = spine.map(local.toLocal);
function onSpine([x, z]: XY) {
  return axis.some(([u, v], i) => {
    if (!i) return false;
    const [a, b] = axis[i - 1],
      dx = u - a,
      dz = v - b;
    const t = Math.max(
      0,
      Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz)),
    );
    return Math.hypot(x - a - t * dx, z - b - t * dz) < 1.05;
  });
}

function onSpineSegment(a: XY, b: XY) {
  return (
    onSpine(a) && onSpine(b) && onSpine([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
  );
}

// State widens south of North University. Ease into the outer lane over 32 m.
const lateralOffset = (z: number) =>
  1.55 + 1.7 * Math.max(0, Math.min(1, (z - 153) / 32));

export function downtownLaneOffset(from: Coord, to: Coord) {
  const a = local.toLocal(from);
  const b = local.toLocal(to);
  return onSpineSegment(a, b) ? lateralOffset((a[1] + b[1]) / 2) : undefined;
}

export function downtownLanes(route: Journey): Journey {
  if (
    !route.points.some(
      ([x, y]) => x > -83.749 && x < -83.74 && y > 42.275 && y < 42.28,
    )
  )
    return route;
  const xy = route.points.map(local.toLocal);
  const normals = xy.map(([x, z], i): XY | undefined => {
    if (!i || !onSpineSegment(xy[i - 1], [x, z])) return;
    const [a, b] = xy[i - 1],
      len = Math.hypot(x - a, z - b);
    if (len < 0.05) return;
    return [(b - z) / len, (x - a) / len];
  });
  if (!normals.some(Boolean)) return route;
  const shifted = route.points.map((p, i) => {
    const a = normals[i] ?? normals[i + 1],
      b = normals[i + 1] ?? a;
    if (!a || !b) return p;
    const [x, z] = xy[i];
    const scale = lateralOffset(z) / Math.max(1, 1 + a[0] * b[0] + a[1] * b[1]);
    return local.toGeo(x + (a[0] + b[0]) * scale, z + (a[1] + b[1]) * scale);
  });
  const points: Coord[] = [];
  const indices: number[] = [];
  shifted.forEach((p, i) => {
    const a = normals[i],
      b = normals[i + 1];
    indices.push(points.length);
    if (!a || !b || Math.abs(a[0] * b[0] + a[1] * b[1]) > 0.25) {
      points.push(p);
      return;
    }
    // Round the right-angle vertex inside the junction. Preserve both tangent
    // directions and the turn cue at the midpoint of the new arc.
    const reach = Math.min(
      5,
      0.45 * distance(shifted[i - 1], p),
      0.45 * distance(p, shifted[i + 1]),
    );
    if (reach < 2) {
      points.push(p);
      return;
    }
    indices[i] += 3;
    const [x, z] = local.toLocal(p);
    for (let j = 0; j <= 6; j++) {
      const t = j / 6,
        u = 1 - t;
      points.push(
        local.toGeo(
          x + reach * (t * t * b[1] - u * u * a[1]),
          z + reach * (u * u * a[0] - t * t * b[0]),
        ),
      );
    }
  });
  const turns = route.turns.map((turn) => ({
    ...turn,
    begin_shape_index: indices[turn.begin_shape_index],
  }));
  const offsets = [0];
  for (let i = 1; i < points.length; i++) {
    const span = distance(points[i - 1], points[i]);
    if (span < 0.05) return route;
    offsets.push(offsets[i - 1] + span);
  }
  return { ...route, points, offsets, turns, km: offsets.at(-1)! / 1000 };
}

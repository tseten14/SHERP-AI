import { ShapeUtils, Vector2 } from "three";
import { frame, type Coord, type XY } from "./geo";
import { area } from "./roof";
import records from "./landmark-survey.json";

/** Decimetres below the retained collision envelope, row-major north to south. */
export type SurveyField = {
  triangles: Float32Array;
  sourceId: string;
  ceiling: number;
  samples: number;
};
type HeightRaster = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  width: number;
  height: number;
  samples: Uint8Array;
};
type RecordEntry = (typeof records)[keyof typeof records];
const atlas: Record<string, RecordEntry> = records;
const sideLimit = 4;

export function roofDrop(field: HeightRaster, x: number, z: number) {
  const u = Math.min(field.width - 1, Math.max(0, (x - field.x) / field.dx));
  const v = Math.min(field.height - 1, Math.max(0, (z - field.z) / field.dz));
  const i = Math.floor(u),
    j = Math.floor(v),
    off = j * field.width + i;
  const iNext = Math.min(i + 1, field.width - 1) - i,
    jNext = (Math.min(j + 1, field.height - 1) - j) * field.width;
  const top =
    field.samples[off] +
    (u - i) * (field.samples[off + iNext] - field.samples[off]);
  const bottom =
    field.samples[off + jNext] +
    (u - i) * (field.samples[off + jNext + iNext] - field.samples[off + jNext]);
  return 0.1 * (top + (v - j) * (bottom - top));
}

const midpoint = (a: XY, b: XY): XY => [
  (a[0] + b[0]) * 0.5,
  (a[1] + b[1]) * 0.5,
];
const distance = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function edge(a: XY, b: XY) {
  const parts =
    2 ** Math.max(0, Math.ceil(Math.log2(distance(a, b) / sideLimit)));
  return Array.from({ length: parts + 1 }, (_, i): XY => [
    a[0] + ((b[0] - a[0]) * i) / parts,
    a[1] + ((b[1] - a[1]) * i) / parts,
  ]);
}

/** Fail closed when the footprint has moved, changed area or been split by a tile. */
function matchedRecord(id: string | undefined, outer: XY[], center: Coord) {
  if (!id || !Object.hasOwn(atlas, id)) return;
  const row = atlas[id],
    projection = frame(center);

  const [west, south, east, north] = row.footprint;
  const nw = projection.toLocal([west, north]),
    se = projection.toLocal([east, south]);
  const xs = outer.map((p) => p[0]),
    zs = outer.map((p) => p[1]);
  if (
    Math.abs(Math.min(...xs) - nw[0]) > 1 ||
    Math.abs(Math.max(...xs) - se[0]) > 1 ||
    Math.abs(Math.min(...zs) - nw[1]) > 1 ||
    Math.abs(Math.max(...zs) - se[1]) > 1
  )
    return;
  const expected =
    (row.area * (se[0] - nw[0]) * (se[1] - nw[1])) /
    ((east - west) * (north - south));
  if (Math.abs(Math.abs(area(outer)) / expected - 1) > 0.025) return;
  const archived = row.outline.map(([lon, lat]) =>
    projection.toLocal([lon, lat]),
  );
  function agrees(a: XY[], b: XY[]) {
    return a.every(([x, z]) =>
      b.some(([x1, z1], i) => {
        const [x2, z2] = b[(i + 1) % b.length],
          dx = x2 - x1,
          dz = z2 - z1;
        const t = Math.max(
          0,
          Math.min(
            1,
            ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1),
          ),
        );
        return (x - x1 - t * dx) ** 2 + (z - z1 - t * dz) ** 2 <= 1;
      }),
    );
  }
  if (!agrees(outer, archived) || !agrees(archived, outer)) return;
  return row;
}

export function measuredCeiling(
  id: string | undefined,
  outer: XY[],
  center: Coord,
) {
  return matchedRecord(id, outer, center)?.ceiling;
}
export function measuredRoof(
  id: string | undefined,
  outer: XY[],
  center: Coord,
  height: number,
) {
  const row = matchedRecord(id, outer, center);
  if (!row || Math.abs(row.ceiling - height) > 3.1 || height <= row.rise + 0.6)
    return;
  const projection = frame(center);
  const base = projection.toLocal([row.nw[0], row.nw[1]]),
    next = projection.toLocal([
      row.nw[0] + row.step[0],
      row.nw[1] - row.step[1],
    ]);
  const field: HeightRaster = {
    x: base[0],
    z: base[1],
    dx: next[0] - base[0],
    dz: next[1] - base[1],
    width: row.width,
    height: row.height,
    samples: Uint8Array.from(atob(row.samples), (s) => s.charCodeAt(0)),
  };
  const faces: XY[][] = [];
  function tessellate(a: XY, b: XY, c: XY) {
    const ab = distance(a, b),
      bc = distance(b, c),
      ca = distance(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest <= sideLimit) {
      faces.push([a, b, c]);
      return;
    }
    // Splitting the longest edge at its midpoint gives adjacent faces and
    // facade segments exactly the same sample locations at their shared edge.
    if (ab !== longest) {
      if (bc === longest) [a, b, c] = [b, c, a];
      else [a, b, c] = [c, a, b];
    }
    const mid = midpoint(a, b);
    tessellate(a, mid, c);
    tessellate(mid, b, c);
  }
  for (const [i, j, k] of ShapeUtils.triangulateShape(
    outer.map((p) => new Vector2(...p)),
    [],
  ))
    tessellate(outer[i], outer[j], outer[k]);
  const rise = Math.max(...field.samples) * 0.1;
  return {
    rise,
    field: {
      sourceId: id!,
      ceiling: height,
      samples: row.sourceCells,
      triangles: Float32Array.from(
        faces.flatMap((face) =>
          face.flatMap((p) => [p[0], p[1], roofDrop(field, ...p)]),
        ),
      ),
    },
    faces,
    at: (p: XY) => rise - roofDrop(field, ...p),
    split: () => null,
    edge,
  };
}

import { angellPortico } from "../realworld/campus-landmarks";
import { stableNumber } from "../realworld/facade-layout";
import { clamp, type XY } from "../realworld/geo";
import { area } from "../realworld/roof";
import { BuildingMesh, triangles, type XYZ } from "./building-mesh";
import { edges, extent, length, type Site } from "./site-plan";

const trim = "#f4f1e7",
  iron = "#293436",
  stone = "#e2dbd2";
export const base = 0.21;

// Split each roof triangle at the ridge. Splitting the whole outline in two
// would bridge notches on L and U plans and fill open courtyards.
function roofMesh(
  mesh: BuildingMesh,
  rings: XY[][],
  eave: number,
  rise: number,
  color: string,
) {
  const { center, width, depth } = extent(rings[0]);
  const axis = width < depth ? 0 : 1;
  const slope = (p: XY) => p[axis] - center[axis];
  const height = (p: XY) =>
    eave +
    rise *
      (1 - (Math.abs(slope(p)) * 2) / Math.max(0.01, Math.min(width, depth)));
  const vertex = (p: XY): XYZ => [p[0], height(p), p[1]];
  function split(a: XY, b: XY): XY[] {
    if (!rise || slope(a) * slope(b) >= 0) return [];
    const t = slope(a) / (slope(a) - slope(b));
    return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]];
  }
  for (const tri of triangles(rings)) {
    for (const side of rise ? [1, -1] : [0]) {
      const clipped = tri.flatMap((p, i) => [
        ...(slope(p) * side >= 0 ? [p] : []),
        ...split(p, tri[(i + 1) % 3]),
      ]);
      for (let i = 2; i < clipped.length; i++)
        mesh.triangle(
          vertex(clipped[0]),
          vertex(clipped[i - 1]),
          vertex(clipped[i]),
          color,
          rise ? "roof" : "concrete",
        );
    }
  }
  for (const ring of rings)
    for (const { a, b } of edges(ring)) {
      const segments = [a, ...split(a, b), b];
      for (let i = 1; i < segments.length; i++) {
        const p = segments[i - 1],
          q = segments[i],
          pTop = vertex(p),
          qTop = vertex(q);
        const pl: XYZ = [p[0], eave - 0.04, p[1]],
          ql: XYZ = [q[0], eave - 0.04, q[1]];
        mesh.triangle(pl, ql, pTop, stone, "paint", true);
        mesh.triangle(pTop, ql, qTop, stone, "paint", true);
        const lip: XYZ = [p[0], height(p) - 0.13, p[1]],
          lip2: XYZ = [q[0], height(q) - 0.13, q[1]];
        // Fascia projects beyond the cladding.
        const turn = Math.atan2(q[1] - p[1], q[0] - p[0]);
        if (Math.abs(height(p) - height(q)) < 0.03)
          mesh.box(
            (p[0] + q[0]) / 2,
            height(q) - 0.035,
            (p[1] + q[1]) / 2,
            length(p, q) + 0.19,
            0.18,
            0.36,
            iron,
            "paint",
            turn,
          );
        else {
          const out = ([x, y, z]: XYZ): XYZ => [
            x - Math.sin(turn) * 0.09,
            y,
            z + Math.cos(turn) * 0.09,
          ];
          mesh.triangle(out(pTop), out(qTop), out(lip), iron, "paint", true);
          mesh.triangle(out(lip), out(qTop), out(lip2), iron, "paint", true);
          mesh.triangle(pTop, qTop, out(pTop), color, "roof");
          mesh.triangle(out(pTop), qTop, out(qTop), color, "roof");
        }
      }
    }
}

export function architecture(site: Site, year: number | null) {
  const envelope = new BuildingMesh(),
    door = new BuildingMesh();
  const { rings, story, floors, commercial, rise, height, tags, part } = site;
  const seed = stableNumber(part.id + "/finish");
  const old = year !== null && year < 1965;
  const apartments = site.apartment && !rise && part.size > 100;
  const modern =
    apartments && !old && (year === null ? seed > 0.52 : year >= 1990);
  const material = site.portico ? "stone" : (tags["building:material"] ?? "");
  const brick =
    /brick/.test(material) ||
    (!material && (commercial || seed < (apartments ? 0.78 : 0.38)));
  const exterior = brick
    ? "brick"
    : /stone|concrete/.test(material)
      ? "stone"
      : "paint";
  const facade = /^#[0-9a-f]{6}$/i.test(tags["building:colour"])
    ? tags["building:colour"]
    : brick
      ? old
        ? "#ead5c7"
        : "#fcf6ef"
      : ["#b7c8c4", "#ddd3b9", "#c7c6bb", "#c1cbda", "#f0e6d4"][
          Math.floor(stableNumber(part.id + "/cladding") * 5)
        ];
  const accent = ["#305762", "#71392f", "#294b3b", "#304665"][
    Math.floor(stableNumber(part.id + "/door") * 4)
  ];
  const eave = height - rise;
  const detailed = part.size < 3500;
  let bays = 0;
  for (const [r, ring] of rings.entries())
    for (const [i, { a, dx, dz, size }] of edges(ring).entries()) {
      const angle = Math.atan2(dz, dx);
      function box(
        u: number,
        y: number,
        out: number,
        w: number,
        h: number,
        d: number,
        c: string,
        s: Parameters<BuildingMesh["box"]>[7] = "paint",
      ) {
        envelope.box(
          a[0] + dx * u - dz * out,
          y,
          a[1] + dz * u + dx * out,
          w,
          h,
          d,
          c,
          s,
          angle,
        );
      }
      box(
        size / 2,
        base / 2,
        0,
        size + 0.04,
        base,
        0.24,
        "#aaa39b",
        "concrete",
      );
      const entry = !r && i === site.doorIndex;
      const doorU = length(a);
      if (
        rise > 1.25 &&
        size > 2.9 &&
        site.bounds.width < site.bounds.depth &&
        Math.abs(dx) > 0.98
      ) {
        const at = (site.bounds.center[0] - a[0]) / dx;
        if (at > 0.48 && at < size - 0.48) {
          box(at, eave + rise * 0.48, 0.042, 0.64, 0.52, 0.115, trim);
          for (let k = -3; k <= 3; k++)
            box(
              at,
              eave + rise * 0.48 + k * 0.058,
              0.113,
              0.48,
              0.03,
              0.05,
              iron,
            );
        }
      }
      function wall(from: number, to: number, bottom: number, top: number) {
        const mid = (from + to) * 0.5,
          h = top - bottom,
          y = bottom + h / 2;
        if (h <= 0 || to <= from) return;
        const plinth =
          apartments &&
          !material &&
          !tags["building:colour"] &&
          bottom < base + story - 0.05 &&
          floors > 2;
        box(
          mid,
          y,
          0,
          to - from + 0.004,
          h,
          0.16,
          plinth ? "#ae9c87" : facade,
          plinth ? "concrete" : exterior,
        );
        box(
          mid,
          y,
          -0.085,
          to - from,
          h,
          0.025,
          commercial ? "#e7e6e3" : "#f6f2e9",
        );
        if (exterior === "paint" && rise && detailed) {
          for (let n = Math.ceil(bottom / 0.175) * 0.175; n < top; n += 0.175)
            box(mid, n, 0.085, to - from, 0.018, 0.019, "#908e84");
        }
      }
      if (size < 0.9 || (bays > 2000 && !entry)) {
        wall(0, size, base, eave);
        continue;
      }
      if (!commercial)
        box(0.01, (base + eave) / 2, 0.065, 0.13, eave - base, 0.14, trim);
      if (apartments) {
        box(size / 2, eave + 0.097, 0.03, size + 0.06, 0.214, 0.24, iron);
        box(
          size / 2,
          eave - 0.201,
          0.091,
          size,
          0.317,
          0.142,
          modern ? iron : stone,
        );
        box(size / 2, eave - 0.076, 0.185, size + 0.129, 0.113, 0.312, trim);
        if (size > 2.5)
          for (const x of [0.171, size - 0.171]) {
            box(
              x,
              eave * 0.5,
              0.108,
              0.279,
              eave,
              0.158,
              modern ? iron : stone,
            );
            box(
              x,
              eave * 0.5,
              0.193,
              0.093,
              eave,
              0.085,
              modern ? accent : trim,
            );
          }
      }
      for (let level = 0; level < floors; level++) {
        const ground = level * story + base,
          top = Math.min(eave, ground + story);
        box(size / 2, ground + 0.065, -0.105, size, 0.13, 0.065, trim);
        if (commercial || level === 0)
          box(size / 2, ground + 0.02, 0.063, size, 0.12, 0.16, stone);
        if (apartments && level > 0) {
          box(
            size / 2,
            ground - 0.032,
            0.097,
            size,
            0.164,
            0.147,
            level === 1 ? stone : iron,
          );
          box(
            size / 2,
            ground + 0.071,
            0.17,
            size,
            0.077,
            0.188,
            level === 1 ? trim : stone,
          );
        }
        const hasDoor = entry && level === 0;
        const holes: { u: number; w: number; door?: boolean }[] = [];
        if (hasDoor)
          holes.push({
            u: doorU,
            w: site.garage
              ? Math.min(4.75, doorU * 2 - 0.24, (size - doorU) * 2 - 0.24)
              : 1.14,
            door: true,
          });
        const win = (start: number, end: number) => {
          const span = end - start;
          if (site.garage || span < 1.3 || bays > 2000) return;
          const count = Math.min(
            42,
            Math.max(
              1,
              Math.round(span / (commercial ? 3.45 : old ? 2.55 : 3.05)),
            ),
          );
          const step = span / count;
          for (let j = 0; j < count; j++) {
            holes.push({
              u: start + step * (j + 0.5),
              w: Math.min(
                step - 0.46,
                commercial
                  ? 2.52
                  : apartments
                    ? modern
                      ? 2.29
                      : 1.78
                    : old
                      ? 1.06
                      : 1.48,
              ),
            });
            bays++;
          }
        };
        if (hasDoor) {
          win(0, doorU - 0.9);
          win(doorU + 0.9, size);
        } else win(0, size);
        holes.sort((a, b) => a.u - b.u);
        let start = 0;
        for (const [bay, { u, w, door: isDoor }] of holes.entries()) {
          const l = u - w / 2,
            r = u + w / 2;
          const balcony =
            apartments &&
            !isDoor &&
            level > 0 &&
            !r &&
            bay % 3 === 1 &&
            size > 6.9 &&
            w > 1.45 &&
            (!entry || Math.abs(u - doorU) > 2.76) &&
            bays < 650 &&
            site.tags.balcony !== "no";
          const sill =
            ground +
            (isDoor ? 0 : balcony ? 0.135 : commercial || modern ? 0.44 : 0.79);
          const lintel = Math.min(
            top - 0.16,
            ground +
              (isDoor ? 2.15 : commercial ? 2.65 : apartments ? 2.36 : 2.18),
          );
          const wh = lintel - sill,
            mid = (lintel + sill) / 2;
          wall(start, l, ground, top);
          wall(l, r, ground, sill);
          wall(l, r, lintel, top);
          start = r;
          const frame = commercial || apartments ? iron : trim;
          for (const x of [l, r])
            box(x, mid, 0, 0.097, wh + 0.14, 0.255, frame);
          box(u, lintel, 0, w + 0.2, 0.125, 0.29, frame);
          if (isDoor && site.garage) {
            door.box(0, mid, 0, w, wh, 0.12, iron);
            for (let k = 0; k < 5; k++)
              door.box(
                0,
                ground + (wh * (k + 0.5)) / 5,
                0.06,
                w - 0.045,
                wh / 5 - 0.023,
                0.07,
                trim,
              );
            door.box(0, ground + 0.89, 0.14, 0.24, 0.048, 0.07, iron);
            continue;
          }
          if (isDoor) {
            door.box(0, mid, 0, w - 0.04, wh, 0.09, accent);
            for (const x of [-0.234, 0.234]) {
              door.box(x, ground + 0.55, 0.048, 0.39, 0.76, 0.047, accent);
              door.box(
                x,
                ground + 1.51,
                0.048,
                0.38,
                0.78,
                0.03,
                "#79949e",
                "glass",
              );
            }
            door.box(
              0.414,
              ground + 1,
              0.123,
              0.055,
              0.28,
              0.07,
              "#c69e69",
              "brass",
            );
            box(
              u + 0.77,
              ground + 1.87,
              0.21,
              0.16,
              0.32,
              0.21,
              "#fff8db",
              "lamps",
            );
            for (const y of [ground + 1.68, ground + 2.05])
              box(u + 0.77, y, 0.21, 0.2, 0.077, 0.25, iron);
            if (site.portico) {
              const project = ([x, y, z]: XYZ): XYZ => [z, y, 3.16 - x];
              const { top } = angellPortico(
                [0, -size / 2],
                [0, size / 2],
                0,
                height,
                (a, b, c, color) =>
                  door.triangle(
                    project(a),
                    project(b),
                    project(c),
                    color,
                    "paint",
                    true,
                  ),
                (a, b, c, d, key) =>
                  door.photo(
                    project(a),
                    project(b),
                    project(c),
                    project(d),
                    key,
                  ),
              );
              door.photo(
                [-size / 2, top, 3.28],
                [size / 2, top, 3.28],
                [size / 2, height, 3.28],
                [-size / 2, height, 3.28],
                "frieze",
              );
              for (const sign of [-1, 1])
                door.box(
                  sign * (size / 2 - 0.16),
                  (top + height) / 2,
                  1.63,
                  0.36,
                  height - top,
                  3.22,
                  stone,
                  "stone",
                );
              door.box(0, height, 1.63, size + 0.19, 0.28, 3.48, stone);
              continue;
            }
            const awning = Math.min(old ? 2.62 : 3.15, size - 0.17);
            box(
              u,
              base - 0.06,
              0.79,
              awning,
              0.14,
              1.55,
              "#ece5d3",
              "concrete",
            );
            box(u, 0.065, 1.73, awning + 0.12, 0.13, 0.33, stone, "concrete");
            box(u, lintel + 0.23, 0.8, awning + 0.25, 0.16, 1.85, iron);
            box(u, lintel + 0.11, 0.75, awning + 0.12, 0.12, 1.72, trim);
            if (old && rise > 1.1 && eave > 3.2) {
              const peak = lintel + 0.32;
              const end: XYZ = [0, peak + 0.59, 1.8];
              const top: XYZ = [0, peak + 0.59, 0.03];
              for (const sign of [-1, 1]) {
                const edge: XYZ = [sign * (awning / 2 + 0.12), peak, 1.8];
                const inner: XYZ = [edge[0], peak, 0.03];
                envelope.triangle(edge, end, top, "#969697", "roof");
                envelope.triangle(edge, top, inner, "#969697", "roof");
                envelope.triangle(
                  edge,
                  end,
                  [0, peak, 1.8],
                  trim,
                  "paint",
                  true,
                );
              }
            }
            if (!commercial)
              for (const sign of [-1, 1]) {
                const at = u + sign * (awning / 2 - 0.15);
                box(at, ground + 1.1, 1.28, 0.14, 2.2, 0.14, trim);
                box(at, ground + 0.26, 1.28, 0.25, 0.55, 0.25, stone, "stone");
                box(at, ground + 0.55, 1.28, 0.3, 0.09, 0.3, trim);
              }
            continue;
          }
          if (balcony) {
            const half = Math.min(1.288, w * 0.5 + 0.326);
            box(
              u,
              ground + 0.017,
              0.641,
              half * 2 + 0.17,
              0.149,
              1.431,
              stone,
              "concrete",
            );
            box(u, ground + 1.078, 1.24, half * 2 + 0.05, 0.076, 0.084, iron);
            box(u, ground + 0.217, 1.24, half * 2, 0.049, 0.053, iron);
            for (const x of [u - half, u + half]) {
              box(x, ground + 1.078, 0.62, 0.067, 0.075, 1.24, iron);
              box(x, ground + 0.576, 1.24, 0.074, 1.023, 0.074, iron);
              box(
                x,
                ground + 0.542,
                0.637,
                0.037,
                0.893,
                1.164,
                "#689195",
                "glass",
              );
            }
            if (modern)
              box(
                u,
                ground + 0.646,
                1.24,
                half * 2,
                0.799,
                0.043,
                "#99c7cb",
                "glass",
              );
            else
              for (let k = 1; k < 14; k++)
                box(
                  u - half + (half * 2 * k) / 14,
                  ground + 0.644,
                  1.24,
                  0.031,
                  0.825,
                  0.034,
                  iron,
                );
            if (stableNumber(part.id + i + "balcony" + bay + level) > 0.45) {
              box(
                u + 0.574,
                ground + 0.337,
                0.997,
                0.711,
                0.416,
                0.31,
                "#98624b",
              );
              for (let k = 0; k < 4; k++)
                box(
                  u + 0.32 + k * 0.172,
                  ground + 0.602 + (k % 2) * 0.051,
                  0.992,
                  0.19,
                  0.246,
                  0.29,
                  k % 2 ? "#526640" : "#798550",
                );
            }
          }
          if (apartments && !balcony && detailed) {
            const roll = stableNumber(part.id + i + "/" + bay + "/" + level);
            if (roll > 0.27) {
              const drop = Math.min(wh * 0.56, 0.168 + roll * 0.682);
              box(
                u,
                lintel - drop * 0.5,
                -0.073,
                w - 0.077,
                drop,
                0.031,
                roll > 0.61 ? "#c4b396" : "#dadad0",
                "cloth",
              );
              box(u, lintel - drop, -0.079, w - 0.061, 0.031, 0.046, iron);
            }
          }
          box(u, mid, 0, w, wh, 0.016, "#7390a0", "glass");
          box(u, sill, 0, w + 0.26, 0.114, 0.36, trim);
          if (!detailed) continue;
          box(u, mid, 0, 0.045, wh, 0.064, frame);
          box(u, mid, 0, w, 0.051, 0.062, frame);
          if (old && !commercial) {
            box(u, mid + wh * 0.25, 0, w, 0.028, 0.055, frame);
            if (!brick && !level && l > 0.39 && r < size - 0.39)
              for (const sign of [-1, 1])
                box(
                  u + sign * (w / 2 + 0.215),
                  mid,
                  0.115,
                  0.264,
                  wh + 0.08,
                  0.062,
                  accent,
                );
          }
          if (
            !commercial &&
            !balcony &&
            (level === 0 || (apartments && bays < 230))
          ) {
            box(
              u,
              lintel + 0.1,
              -0.2,
              w + 0.39,
              0.046,
              0.046,
              "#9a794f",
              "brass",
            );
            for (const x of [l, r])
              for (let k = -2; k <= 2; k++)
                box(
                  x + k * 0.057,
                  mid - 0.13,
                  -0.2 + 0.027 * (k % 2),
                  0.065,
                  wh + 0.46,
                  0.055,
                  "#dcd2ba",
                  "cloth",
                );
          }
        }
        wall(start, size, ground, top);
      }
    }
  roofMesh(envelope, rings, eave, rise, rise ? "#99999c" : "#c3bcb3");
  return { envelope, door };
}

export function neighborhood(site: Site) {
  const mesh = new BuildingMesh();
  mesh.box(0, -0.075, 0, 620, 0.12, 620, "#b9cc82", "lawn");
  for (const { points, path, width } of site.lanes)
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1],
        [x2, z2] = points[i],
        len = length(points[i - 1], points[i]);
      const turn = Math.atan2(z2 - z, x2 - x);
      const y = path ? -0.006 : 0.008;
      mesh.box(
        (x + x2) / 2,
        y,
        (z + z2) / 2,
        len + 0.24,
        0.018,
        width,
        path ? "#ddd7ca" : "#b4b6b9",
        path ? "concrete" : "pavement",
        turn,
      );
    }
  const walk = clamp((site.street?.[1] ?? 5) - 3.4, 2, 18);
  mesh.box(0, 0.002, walk / 2, 1.37, 0.019, walk, "#ece4d4", "concrete");
  let budget = 1250;
  for (const n of site.neighbors
    .slice()
    .sort(
      (a, b) => length(extent(a.ring).center) - length(extent(b.ring).center),
    )) {
    const h = n.height,
      ring = n.ring.slice();
    const seed = stableNumber(n.id);
    if (area(ring) > 0) ring.reverse();
    const rise = h < 9 && h > 3 ? Math.min(h * 0.3, 2.35) : 0;
    const eave = h - rise;
    for (const { a, size, dx, dz } of edges(ring)) {
      const angle = Math.atan2(dz, dx);
      const brick = h > 9 || seed < 0.35;
      mesh.box(
        a[0] + (dx * size) / 2,
        eave / 2,
        a[1] + (dz * size) / 2,
        size + 0.06,
        eave,
        0.13,
        brick
          ? "#efdfd2"
          : ["#e2dac1", "#bacbce", "#e4e3dd"][Math.floor(seed * 3)],
        brick ? "brick" : "paint",
        angle,
      );
      if (size < 2 || !budget || length(a) > 65) continue;
      const floors = Math.max(1, Math.round(eave / 3.1)),
        count = Math.max(1, Math.floor(size / 2.6));
      for (let i = 0; i < count && budget; i++)
        for (let j = 0; j < floors && budget; j++) {
          const u = ((i + 0.5) * size) / count;
          const x = a[0] + dx * u,
            z = a[1] + dz * u,
            y = ((j + 0.51) * eave) / floors;
          mesh.box(
            x - dz * 0.08,
            y,
            z + dx * 0.08,
            1.34,
            1.49,
            0.09,
            trim,
            "paint",
            angle,
          );
          mesh.box(
            x - dz * 0.117,
            y,
            z + dx * 0.117,
            1.19,
            1.36,
            0.05,
            "#364855",
            "brass",
            angle,
          );
          if (length(a) < 37) {
            mesh.box(
              x - dz * 0.157,
              y,
              z + dx * 0.157,
              1.24,
              0.059,
              0.056,
              trim,
              "paint",
              angle,
            );
            mesh.box(
              x - dz * 0.157,
              y,
              z + dx * 0.157,
              0.051,
              1.39,
              0.057,
              trim,
              "paint",
              angle,
            );
          }
          budget--;
        }
    }
    roofMesh(mesh, [ring], eave, rise, "#999b9e");
  }
  return mesh;
}

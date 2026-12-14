import { clamp, type XY } from "../realworld/geo";
import { stableNumber } from "../realworld/facade-layout";
import { contains, edges, type Site, type Block } from "./site-plan";
import { BuildingMesh } from "./building-mesh";

type Location = { origin: XY; angle: number; width: number; depth: number };
export function toBuilding(plan: Location, [x, z]: XY): XY {
  const c = Math.cos(plan.angle),
    s = Math.sin(plan.angle);
  return [plan.origin[0] + c * x + s * z, plan.origin[1] - s * x + c * z];
}

// The window wall is a real exterior edge. Clip every other edge (including
// courtyard boundaries) to the proposed width. The nearest intersection
// limits depth even when a notch lies between two otherwise valid corners.
function fit(site: Site) {
  const options: Location[] = [];
  const perimeter = site.rings.flatMap(edges);
  for (const edge of edges(site.rings[0])
    .filter((e) => e.size >= 4.6)
    .sort((a, b) => b.size - a.size)
    .slice(0, 36)) {
    const { dx, dz, b, size } = edge;
    const local = ([x, z]: XY): XY => [
      (b[0] - x) * dx + (b[1] - z) * dz,
      (x - b[0]) * dz - (z - b[1]) * dx,
    ];
    const segments = perimeter.map(({ a, b }) => [local(a), local(b)]);
    for (const width of [
      ...new Set([Math.min(size - 0.36, 8.9), 7.3, 6.75, 5.75, 4.85, 4.21]),
    ]) {
      if (width > size - 0.3) continue;
      for (const ratio of [0.5, 0.04, 0.96]) {
        const left = 0.15 + (size - width - 0.3) * ratio,
          right = left + width;
        let depth = 8.7;
        for (const [[x, z], [u, v]] of segments) {
          if (
            Math.min(x, u) > right ||
            Math.max(x, u) < left ||
            Math.max(z, v) < 0.00001
          )
            continue;
          const from = u === x ? 0 : clamp((left - x) / (u - x), 0, 1),
            to = u === x ? 1 : clamp((right - x) / (u - x), 0, 1);
          const a = z + (v - z) * from,
            end = z + (v - z) * to;
          if (Math.max(a, end) > 0.00001)
            depth = Math.min(depth, Math.min(a, end) - 0.18);
        }
        if (depth < 5.9) continue;
        const origin: XY = [b[0] - dx * left, b[1] - dz * left];
        const candidate = { origin, angle: Math.atan2(dz, -dx), width, depth };
        if (contains(toBuilding(candidate, [width / 2, depth / 2]), site.rings))
          options.push(candidate);
      }
    }
  }
  // Keep different window exposures. Where the footprint permits, offer
  // a generous one-bedroom, a compact one-bedroom and a studio example.
  const result: Location[] = [];
  for (const target of [8.9, 7.3, 5.75]) {
    let best: Location | undefined;
    let score = -Infinity;
    for (const plan of options) {
      if (result.some((r) => Math.cos(r.angle - plan.angle) > 0.64)) continue;
      const value =
        target === 8.9
          ? plan.width * plan.depth
          : plan.depth - 3 * Math.abs(plan.width - target);
      if (value > score) {
        best = plan;
        score = value;
      }
    }
    if (best) result.push(best);
  }
  return result;
}

function arrange(location: Location) {
  const { width: w, depth: d } = location;
  const separate = w >= 6.7;
  const living = separate ? w - Math.min(3.55, w * 0.465) : w;
  const bath = separate ? living : w - 2.08;
  const split = d - 2.32;
  const walls: Block[] = [
    [0, 0, 0.1, d],
    [w - 0.1, 0, w, d],
    [0, d - 0.1, w, d],
  ];
  const rooms: { name: string; at: XY; yaw: number }[] = [
    {
      name: "Living room",
      at: [separate ? living - 0.78 : w * 0.54, split - 0.53],
      yaw: separate ? -0.53 : -0.22,
    },
    {
      name: "Kitchen",
      at: [
        separate ? Math.min(living - 0.63, 3.49) : bath + 0.46,
        d - (separate ? 3.46 : 2.83),
      ],
      yaw: -2.47,
    },
  ];
  if (separate) {
    walls.push(
      [living - 0.065, 0, living + 0.065, split - 1.35],
      [living - 0.065, split - 0.25, living + 0.065, split + 0.38],
      [living - 0.065, split + 1.43, living + 0.065, d],
    );
    walls.push([living, split - 0.06, w, split + 0.06]);
    rooms.push({
      name: "Bedroom",
      at: [living + 0.61, split - 0.54],
      yaw: 0.53,
    });
  } else {
    walls.push(
      [bath - 0.06, split, bath + 0.06, d],
      [bath, split - 0.06, bath + 0.25, split + 0.06],
      [bath + 1.26, split - 0.06, w, split + 0.06],
    );
    rooms.push({
      name: "Sleeping area",
      at: [w - 2.04, split - 0.41],
      yaw: 0.64,
    });
  }
  rooms.push({ name: "Bathroom", at: [bath + 0.52, split + 0.56], yaw: 2.38 });
  const ring: XY[] = [
    [0, 0],
    [w, 0],
    [w, d],
    [0, d],
  ];
  return {
    ...location,
    walls,
    rooms,
    rings: [ring],
    separate,
    split,
    living,
    bath,
  };
}

export function apartmentPlans(site: Site) {
  return site.apartment ? fit(site).map(arrange) : [];
}
export type Apartment = ReturnType<typeof arrange>;

export function apartmentInterior(plan: Apartment, site: Site) {
  const { width: w, depth: d, split, living, bath, separate } = plan;
  const mesh = new BuildingMesh(),
    box = mesh.box.bind(mesh);
  const blocks = [...plan.walls];
  const ceiling = Math.min(site.story - 0.235, 3.12);
  const linen = "#fbf6eb",
    ink = "#272c30",
    metal = "#bf9256",
    stone = "#eae6dc";
  const palettes = [
    ["#42595a", "#d7af83", "#af764b", "#b9c3b8"],
    ["#555745", "#d7a575", "#688383", "#e2c598"],
    ["#37475b", "#b38461", "#c3ad8d", "#8a9c9c"],
    ["#7a5642", "#e4c096", "#a9b4ac", "#487176"],
  ];
  const [paint, oak, accent, cloth] =
    palettes[
      Math.floor(stableNumber(site.part.id + plan.angle) * palettes.length)
    ];
  const block = (x: number, z: number, a: number, b: number) => {
    blocks.push([x - a / 2, z - b / 2, x + a / 2, z + b / 2]);
    box(x, 0.008, z, a + 0.06, 0.009, b + 0.06, "#20140a", "shade");
  };
  const lights: XY[] = [
    [living * 0.46, 1.95],
    [1.43, d - 1.45],
    [bath + (w - bath) / 2, d - 1.18],
  ];
  if (separate) lights.push([living + 1.35, 2.07]);
  box(w / 2, -0.06, d / 2, w, 0.12, d, "#ffe5c7", "wood");
  box(w / 2, ceiling + 0.05, d / 2, w, 0.1, d, linen, "ceiling");
  for (const [a, b, c, e] of plan.walls) {
    const x = (a + c) / 2,
      z = (b + e) / 2;
    box(x, ceiling / 2, z, c - a, ceiling, e - b, linen);
    box(x, 0.066, z, c - a + 0.03, 0.132, e - b + 0.03, "#eee2d3");
    box(x, ceiling - 0.046, z, c - a + 0.048, 0.092, e - b + 0.048, linen);
  }
  // Lintels and jambs above the two traversable openings.
  const trim = (x: number, z: number, cross: boolean) => {
    const h = Math.min(2.1, ceiling - 0.12);
    box(
      x,
      (ceiling + h) / 2,
      z,
      cross ? 1.1 : 0.15,
      ceiling - h,
      cross ? 0.15 : 1.1,
      linen,
    );
    for (const sign of [-0.515, 0.515])
      box(
        x + (cross ? sign : 0),
        h / 2,
        z + (cross ? 0 : sign),
        cross ? 0.055 : 0.175,
        h,
        cross ? 0.175 : 0.055,
        oak,
        "wood",
      );
  };
  if (separate) {
    trim(living, split - 0.8, false);
    trim(living, split + 0.905, false);
  } else trim(bath + 0.755, split, true);
  for (const [x, z] of lights) {
    box(x, ceiling - 0.028, z, 0.26, 0.05, 0.26, ink, "paint", 0, "round");
    box(
      x,
      ceiling - 0.056,
      z,
      0.21,
      0.026,
      0.21,
      "#ffefd3",
      "lamps",
      0,
      "round",
    );
  }
  function pendant(x: number, z: number) {
    box(x, ceiling - 0.22, z, 0.017, 0.44, 0.017, ink);
    box(x, ceiling - 0.425, z, 0.37, 0.29, 0.37, "#fff5e2", "lamps", 0, "oval");
    box(x, ceiling - 0.33, z, 0.34, 0.13, 0.34, metal, "brass", 0, "round");
  }
  function plant(x: number, z: number) {
    box(x, 0.225, z, 0.38, 0.45, 0.38, "#b78360", "concrete", 0, "round");
    box(x, 0.46, z, 0.36, 0.02, 0.36, "#453023", "paint", 0, "round");
    for (let i = 0; i < 14; i++) {
      const t = i * 2.4,
        r = 0.1 + (0.17 * (i % 3)) / 2;
      box(
        x + Math.cos(t) * r,
        0.73 + i * 0.037,
        z + Math.sin(t) * r,
        0.32,
        0.62,
        0.088,
        i % 2 ? "#658853" : "#365f3c",
        "paint",
        t,
        "oval",
      );
    }
    block(x, z, 0.44, 0.44);
  }
  // Woven rug, low upholstered seating and a round coffee table.
  const z = Math.min(2.22, split * 0.49);
  const lounge = separate ? living : w - 1.66;
  box(lounge * 0.49, 0.015, z, lounge - 0.64, 0.02, 2.35, "#d6bf9f", "cloth");
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++)
      box(
        lounge * 0.49,
        0.028,
        z + s * (1.08 - i * 0.048),
        lounge - 0.75,
        0.004,
        0.023,
        "#89694c",
      );
  block(0.76, z, 0.99, 2.05);
  box(0.76, 0.29, z, 0.95, 0.28, 2.04, cloth, "cloth", 0, 0.085);
  box(0.37, 0.64, z, 0.27, 0.74, 2.03, cloth, "cloth", 0, 0.107);
  for (const side of [-1, 1]) {
    box(
      0.86,
      0.495,
      z + side * 0.433,
      0.8,
      0.21,
      0.844,
      cloth,
      "cloth",
      0,
      0.073,
    );
    box(0.77, 0.539, z + side * 0.943, 1, 0.49, 0.18, cloth, "cloth", 0, 0.065);
    box(
      0.61,
      0.806,
      z + side * 0.567,
      0.21,
      0.48,
      0.49,
      side < 0 ? linen : accent,
      "cloth",
      side * 0.21,
      0.1,
    );
  }
  for (const x of [0.411, 1.112])
    for (const s of [-0.805, 0.805])
      box(x, 0.101, z + s, 0.066, 0.19, 0.066, ink);
  const tx = lounge > 4 ? 1.96 : 1.76;
  if (lounge > 2.91) {
    block(tx, z, 0.71, 0.71);
    box(tx, 0.19, z, 0.38, 0.38, 0.38, ink, "paint", 0, "round");
    box(tx, 0.412, z, 0.78, 0.065, 0.78, oak, "wood", 0, "round");
    box(tx - 0.04, 0.47, z, 0.23, 0.05, 0.32, paint, "paint", 0.18);
    box(
      tx + 0.19,
      0.526,
      z - 0.1,
      0.112,
      0.167,
      0.112,
      linen,
      "paint",
      0,
      "round",
    );
  }
  if (lounge > 3.1) plant(0.47, 0.57);
  pendant(lounge * 0.52, z);
  if (separate && lounge > 4.25 && split > 4.9) {
    // A reading nook, clear of the doors and the route to the kitchen.
    block(3.27, 1.07, 0.97, 0.92);
    for (const x of [-0.28, 0.28])
      for (const y of [-0.28, 0.28])
        box(
          3.27 + x - y * 0.31,
          0.071,
          1.07 + y + x * 0.31,
          0.055,
          0.14,
          0.055,
          ink,
        );
    box(3.27, 0.276, 1.07, 0.915, 0.375, 0.92, paint, "cloth", -0.31, 0.113);
    box(3.35, 0.761, 0.789, 0.893, 0.86, 0.197, paint, "cloth", -0.31, 0.089);
    box(3.27, 0.48, 1.14, 0.88, 0.154, 0.695, accent, "cloth", -0.31, 0.071);
    for (const k of [-1, 1])
      box(
        3.27 + k * 0.423,
        0.581,
        1.096 + k * 0.136,
        0.117,
        0.37,
        0.819,
        paint,
        "cloth",
        -0.31,
        0.057,
      );
    box(0.47, 0.24, z + 1.482, 0.49, 0.48, 0.49, oak, "wood", 0, 0.038);
    box(0.47, 0.65, z + 1.482, 0.04, 0.34, 0.04, metal, "brass");
    box(0.47, 0.87, z + 1.482, 0.37, 0.29, 0.37, linen, "lamps", 0, "round");
    block(0.47, z + 1.482, 0.49, 0.49);
  }
  // Framed geometric artwork and oak slats on the sofa wall.
  box(0.135, 1.58, z, 0.042, 0.94, 1.38, ink);
  box(0.163, 1.58, z, 0.022, 0.882, 1.323, linen);
  box(0.18, 1.52, z - 0.22, 0.016, 0.51, 0.6, paint);
  box(0.19, 1.67, z + 0.12, 0.021, 0.54, 0.54, accent, "paint", 0, "oval");
  for (let i = 0; i < 8; i++)
    box(
      0.145,
      ceiling / 2,
      0.24 + 0.074 * i,
      0.073,
      ceiling,
      0.041,
      oak,
      "wood",
    );
  if (separate) {
    const tvZ = Math.min(z, (split - 1.35) * 0.52);
    box(living - 0.119, 1.22, tvZ, 0.102, 0.89, 1.63, ink, "paint", 0, 0.032);
    box(living - 0.173, 1.22, tvZ, 0.015, 0.82, 1.55, "#293741", "brass");
    box(living - 0.245, 0.417, tvZ, 0.38, 0.31, 1.84, oak, "wood");
    block(living - 0.25, tvZ, 0.4, 1.84);
  }
  // Kitchen faces the windows. Keep the path to the washroom clear.
  const run = bath - 0.31;
  const count = Math.ceil(run / 0.61),
    span = run / count;
  for (let i = 0; i < count; i++) {
    const x = 0.16 + span * (i + 0.5);
    box(x, 0.45, d - 0.445, span - 0.008, 0.83, 0.662, paint);
    box(x, 0.471, d - 0.785, span - 0.024, 0.748, 0.033, i === 0 ? ink : paint);
    box(x, 0.752, d - 0.817, 0.24, 0.023, 0.033, metal, "brass");
    box(x, 1.863, d - 0.32, span - 0.012, 0.72, 0.411, oak, "wood");
    box(x, 1.584, d - 0.54, 0.18, 0.025, 0.036, metal, "brass");
  }
  block(0.16 + run / 2, d - 0.46, run, 0.71);
  box(0.16 + run / 2, 0.901, d - 0.46, run, 0.075, 0.733, linen, "marble");
  box(0.16 + run / 2, 1.215, d - 0.115, run, 0.606, 0.037, stone, "marble");
  box(0.16 + run / 2, 1.492, d - 0.454, run, 0.025, 0.043, linen, "lamps");
  box(0.532, 0.946, d - 0.476, 0.573, 0.018, 0.51, ink);
  for (const x of [0.39, 0.673])
    for (const offset of [0.337, 0.593])
      box(
        x,
        0.961,
        d - offset,
        0.187,
        0.012,
        0.187,
        "#616269",
        "brass",
        0,
        "round",
      );
  const sink = bath - 0.616;
  box(sink, 0.944, d - 0.496, 0.61, 0.014, 0.387, "#57615f", "brass");
  box(sink, 1.102, d - 0.262, 0.036, 0.33, 0.036, metal, "brass", 0, "round");
  box(sink, 1.265, d - 0.364, 0.036, 0.043, 0.216, metal, "brass");
  if (run > 3.08) {
    const fridge = 1.315;
    box(fridge, 1.095, d - 0.58, 0.734, 2.19, 0.91, "#929b99", "brass");
    box(fridge, 1.13, d - 1.04, 0.71, 0.022, 0.026, ink);
    box(fridge + 0.28, 1.42, d - 1.073, 0.032, 0.469, 0.048, ink, "brass");
  }
  if (split > 4.77 && run > 3.08) {
    block(1.16, d - 2.23, 1.92, 0.83);
    box(1.16, 0.456, d - 2.23, 1.8, 0.912, 0.73, oak, "wood");
    box(1.16, 0.953, d - 2.23, 1.92, 0.082, 0.83, linen, "marble");
    for (const x of [0.68, 1.62]) pendant(x, d - 2.23);
    box(0.81, 1.036, d - 2.23, 0.42, 0.078, 0.42, ink, "paint", 0, "oval");
    for (let i = 0; i < 4; i++)
      box(
        0.82 + Math.sin(i * 1.57) * 0.1,
        1.116,
        d - 2.23 + Math.cos(i * 1.57) * 0.1,
        0.14,
        0.146,
        0.14,
        i % 2 ? "#bb4941" : "#c89036",
        "paint",
        0,
        "oval",
      );
  }
  // Bed with an upholstered headboard, linen, reading lamps and pillows.
  const bw = separate ? 1.67 : 1.16,
    bx = w - bw / 2 - 0.26;
  block(bx, 1.535, bw, 2.14);
  box(bx, 0.27, 1.535, bw, 0.474, 2.14, oak, "wood", 0, 0.056);
  box(bx, 0.558, 1.535, bw, 0.26, 2.1, linen, "cloth", 0, 0.112);
  box(bx, 0.748, 1.958, bw + 0.034, 0.189, 1.304, cloth, "cloth", 0, 0.09);
  box(bx, 0.749, 0.471, bw + 0.05, 0.7, 0.12, paint, "cloth", 0, 0.05);
  for (const s of [-1, 1])
    box(
      bx + s * bw * 0.229,
      0.796,
      0.871,
      bw * 0.43,
      0.224,
      0.46,
      linen,
      "cloth",
      0,
      0.092,
    );
  if (separate) {
    block(bx - bw / 2 - 0.32, 0.814, 0.49, 0.52);
    box(bx - bw / 2 - 0.32, 0.317, 0.814, 0.49, 0.634, 0.52, oak, "wood");
    box(
      bx - bw / 2 - 0.32,
      0.89,
      0.814,
      0.28,
      0.41,
      0.28,
      linen,
      "lamps",
      0,
      "oval",
    );
  }
  if (separate && split > 4.2) {
    // Built-ins and woven runner at the foot of the bed.
    box(w - 1.18, 0.024, 3.213, 1.912, 0.036, 0.826, accent, "cloth");
    for (let i = 0; i < 3; i++) {
      const x = w - 0.412 - 0.587 * i;
      box(x, 1.097, split - 0.373, 0.583, 2.17, 0.598, oak, "wood");
      box(x, 1.104, split - 0.687, 0.554, 2.117, 0.044, linen);
      box(x - 0.2, 1.04, split - 0.724, 0.031, 0.314, 0.04, metal, "brass");
    }
    block(w - 0.995, split - 0.397, 1.787, 0.63);
    for (const q of [1.15, 2.2]) {
      box(w - 0.133, 1.571, q, 0.053, 0.937, 0.82, ink);
      box(w - 0.166, 1.571, q, 0.018, 0.88, 0.763, linen);
      box(
        w - 0.192,
        1.572,
        q,
        0.03,
        0.65,
        0.53,
        q < 2 ? paint : accent,
        "paint",
        0,
        "oval",
      );
    }
  }
  // Tile joints, floating vanity, faucet, WC, shower glass and rain head.
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 5; j++)
      box(
        bath + ((w - bath) * (i + 0.5)) / 5,
        0.016,
        split + ((d - split) * (j + 0.5)) / 5,
        (w - bath) / 5 - 0.007,
        0.025,
        (d - split) / 5 - 0.007,
        stone,
        "marble",
      );
  const vx = bath + 0.56;
  block(vx, d - 0.4, 0.85, 0.54);
  box(vx, 0.56, d - 0.398, 0.83, 0.56, 0.51, oak, "wood");
  box(vx, 0.89, d - 0.398, 0.85, 0.138, 0.54, linen, "paint", 0, 0.046);
  box(vx, 1.06, d - 0.22, 0.033, 0.27, 0.033, metal, "brass");
  box(vx, 1.56, d - 0.131, 0.752, 0.85, 0.045, "#a6bbbd", "brass", 0, 0.018);
  box(w - 0.54, 1, d - 1.21, 0.81, 1.94, 0.024, "#bedbda", "glass");
  block(w - 0.54, d - 0.712, 0.81, 1.011);
  box(w - 0.54, 0.066, d - 0.72, 0.821, 0.083, 1.026, linen);
  box(w - 0.54, 1.53, d - 0.183, 0.031, 1.03, 0.031, ink);
  box(w - 0.54, 2.037, d - 0.339, 0.038, 0.03, 0.326, ink);
  box(w - 0.54, 2.01, d - 0.501, 0.232, 0.03, 0.232, ink, "paint", 0, "round");
  block(w - 0.49, split + 0.505, 0.669, 0.42);
  box(
    w - 0.49,
    0.269,
    split + 0.505,
    0.669,
    0.51,
    0.42,
    linen,
    "paint",
    0,
    "oval",
  );
  box(
    w - 0.202,
    0.577,
    split + 0.505,
    0.176,
    0.61,
    0.441,
    linen,
    "paint",
    0,
    0.046,
  );
  box(vx, 1.152, d - 0.334, 0.034, 0.032, 0.24, metal, "brass");
  box(vx, 0.963, d - 0.436, 0.489, 0.011, 0.263, "#d4d6cc", "paint", 0, "oval");
  box(vx, 0.973, d - 0.436, 0.048, 0.013, 0.048, ink, "paint", 0, "round");
  box(w - 0.54, 0.145, d - 0.58, 0.092, 0.009, 0.092, ink);
  box(w - 0.541, 0.981, d - 0.156, 0.141, 0.153, 0.086, metal, "brass");
  box(vx, 2.064, d - 0.163, 0.827, 0.061, 0.102, linen, "lamps");
  box(
    w - 0.494,
    0.476,
    split + 0.505,
    0.532,
    0.082,
    0.411,
    linen,
    "paint",
    0,
    "oval",
  );
  box(
    w - 0.507,
    0.492,
    split + 0.505,
    0.366,
    0.063,
    0.289,
    "#c5c9c5",
    "paint",
    0,
    "oval",
  );
  return { mesh, blocks, lights, ceiling };
}

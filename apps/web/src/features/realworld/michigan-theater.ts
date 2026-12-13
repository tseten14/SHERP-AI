import type { Coord, XY } from "./geo";

const frontage: [Coord, Coord] = [
  [-83.741800189, 42.279471907],
  [-83.741573542, 42.279466946],
];
type Point = [number, number, number];
type Paint = (a: Point, b: Point, c: Point, color: string) => void;

const marqueeLetters: XY[][][] = [
  [
    [
      [0, 0],
      [0, 1],
      [0.5, 0.55],
      [1, 1],
      [1, 0],
    ],
  ],
  [
    [
      [0.5, 0],
      [0.5, 1],
    ],
  ],
  [
    [
      [1, 0.9],
      [0.72, 1],
      [0.18, 0.88],
      [0, 0.5],
      [0.18, 0.12],
      [0.72, 0],
      [1, 0.1],
    ],
  ],
  [
    [
      [0, 0],
      [0, 1],
    ],
    [
      [0, 0.52],
      [1, 0.52],
    ],
    [
      [1, 0],
      [1, 1],
    ],
  ],
  [
    [
      [0.5, 0],
      [0.5, 1],
    ],
  ],
  [
    [
      [1, 0.88],
      [0.7, 1],
      [0.18, 0.88],
      [0, 0.5],
      [0.18, 0.12],
      [0.7, 0],
      [1, 0.12],
      [1, 0.5],
      [0.56, 0.5],
    ],
  ],
  [
    [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ],
    [
      [0.23, 0.42],
      [0.77, 0.42],
    ],
  ],
  [
    [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ],
  ],
];

/** Match only the south-facing edge of the relevant Liberty Street footprint. */
export function isMichiganTheaterFrontage(
  id: string | undefined,
  a: XY,
  b: XY,
  project: (p: Coord) => XY,
) {
  if (id !== "osm/way/154202627") return false;
  const [west, east] = frontage.map(project);
  return (
    Math.hypot(a[0] - west[0], a[1] - west[1]) < 1 &&
    Math.hypot(b[0] - east[0], b[1] - east[1]) < 1
  );
}

/** The reference shows a paved apron from the theater wall to the mapped curb. */
export function michiganTheaterApron(
  west: XY,
  east: XY,
  centerline: XY[],
  width: number,
): XY[] | undefined {
  for (let i = 1; i < centerline.length; i++) {
    const start = centerline[i - 1];
    const end = centerline[i];
    const dx = end[0] - start[0];
    const dz = end[1] - start[1];
    const length = Math.hypot(dx, dz);
    if (length < 1) continue;
    const curb = ([x, z]: XY): XY | undefined => {
      const along = ((x - start[0]) * dx + (z - start[1]) * dz) / length;
      const distance = ((x - start[0]) * -dz + (z - start[1]) * dx) / length;
      const offset = Math.sign(distance) * (width / 2 + 0.12);
      if (
        along < 0 ||
        along > length ||
        Math.abs(distance) < Math.abs(offset) ||
        Math.abs(distance) > 18
      )
        return;
      return [
        start[0] + (dx * along - dz * offset) / length,
        start[1] + (dz * along + dx * offset) / length,
      ];
    };
    const curbWest = curb(west),
      curbEast = curb(east);
    if (curbWest && curbEast) return [west, east, curbEast, curbWest];
  }
}

/** Interpreted relief from 2024 photographs. The mapped wall still owns collision. */
export function michiganTheaterRelief(
  a: XY,
  b: XY,
  base: number,
  eaves: number,
  paint: Paint,
) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const width = Math.hypot(dx, dz);
  const height = eaves - base;
  if (height < 5 || width < 12) return;
  const unitX = dx / width;
  const unitZ = dz / width;
  const point = (u: number, v: number, depth: number): Point => [
    a[0] + dx * u - unitZ * depth,
    base + height * v,
    a[1] + dz * u + unitX * depth,
  ];
  const quad = (p: Point, q: Point, r: Point, s: Point, color: string) => {
    paint(p, q, r, color);
    paint(p, r, s, color);
  };
  const panel = (
    l: number,
    r: number,
    b: number,
    t: number,
    depth: number,
    color: string,
  ) =>
    quad(
      point(l, b, depth),
      point(r, b, depth),
      point(r, t, depth),
      point(l, t, depth),
      color,
    );
  const cream = "#bcb091";
  const glazing = "#263539";
  const bronze = "#907551";
  panel(0.01, 0.99, 0.31, 0.98, 0.07, "#9d8b69");
  panel(0.01, 0.99, 0.94, 0.98, 0.22, cream);
  for (let tooth = 0; tooth < 25; tooth++) {
    const u = 0.025 + tooth * 0.039;
    panel(u, u + 0.016, 0.922, 0.942, 0.23, bronze);
  }
  panel(0.02, 0.98, 0.33, 0.37, 0.18, cream);
  for (const pier of [0.032, 0.445, 0.885]) {
    panel(pier, pier + 0.028, 0.36, 0.94, 0.16, "#ae9b77");
    panel(pier, pier + 0.009, 0.37, 0.94, 0.18, cream);
  }
  for (const [left, right, color] of [
    [0.07, 0.41, "#9b8969"],
    [0.51, 0.85, "#617e87"],
  ] as const) {
    panel(left, right, 0.49, 0.87, 0.09, color);
    if (left > 0.5)
      for (let tile = 0; tile < 12; tile++) {
        const u = left + 0.016 + tile * 0.028;
        const v = tile % 2 ? 0.87 : 0.846;
        quad(
          point(u - 0.01, v, 0.102),
          point(u, v - 0.021, 0.102),
          point(u + 0.01, v, 0.102),
          point(u, v + 0.021, 0.102),
          tile % 3 ? "#4d688b" : "#8f916e",
        );
      }
    const pitch = (right - left) / 3;
    for (let bay = 0; bay < 3; bay++) {
      const center = left + pitch * (bay + 0.5);
      const radius = pitch * 0.43;
      panel(center - radius, center + radius, 0.46, 0.72, 0.12, glazing);
      panel(center - radius - 0.013, center - radius, 0.46, 0.72, 0.25, cream);
      panel(center + radius, center + radius + 0.013, 0.46, 0.72, 0.25, cream);
      panel(
        center - radius - 0.018,
        center + radius + 0.018,
        0.46,
        0.49,
        0.21,
        cream,
      );
      panel(center - 0.003, center + 0.003, 0.49, 0.72, 0.15, bronze);
      const arch = (theta: number, rim: boolean, depth: number) =>
        point(
          center + Math.cos(theta) * (radius + (rim ? 0.013 : 0)),
          0.72 + Math.sin(theta) * (rim ? 0.13 : 0.1),
          depth,
        );
      for (let part = 0; part < 8; part++) {
        const t = (part * Math.PI) / 8;
        const next = ((part + 1) * Math.PI) / 8;
        paint(
          point(center, 0.72, 0.12),
          arch(t, false, 0.12),
          arch(next, false, 0.12),
          glazing,
        );
        quad(
          arch(t, false, 0.25),
          arch(t, true, 0.25),
          arch(next, true, 0.25),
          arch(next, false, 0.25),
          cream,
        );
      }
    }
  }
  // Marquee and the projecting blade give the frontage a recognizable silhouette.
  panel(0.08, 0.45, 0.32, 0.47, 1.4, "#252d2b");
  panel(0.08, 0.45, 0.45, 0.48, 1.43, bronze);
  panel(0.08, 0.45, 0.31, 0.34, 1.43, bronze);
  for (const [i, glyph] of marqueeLetters.entries()) {
    const left = 0.146 + 0.03 * i;
    for (const stroke of glyph)
      for (let j = 1; j < stroke.length; j++) {
        const [x, y] = stroke[j - 1],
          [nx, ny] = stroke[j];
        const u = left + x * 0.018,
          v = 0.367 + y * 0.059;
        const nextU = left + nx * 0.018,
          nextV = 0.367 + ny * 0.059;
        const length = Math.hypot((nextU - u) * width, (nextV - v) * height);
        const du = -((nextV - v) * height * 0.034) / (length * width);
        const dv = ((nextU - u) * width * 0.034) / (length * height);
        quad(
          point(u - du, v - dv, 1.41),
          point(nextU - du, nextV - dv, 1.41),
          point(nextU + du, nextV + dv, 1.41),
          point(u + du, v + dv, 1.41),
          "#dbc689",
        );
      }
  }
  for (const u of [0.08, 0.45])
    quad(
      point(u, 0.32, 0.04),
      point(u, 0.32, 1.4),
      point(u, 0.47, 1.4),
      point(u, 0.47, 0.04),
      "#393a31",
    );
  for (const u of [0.19, 0.212]) {
    quad(
      point(u, 0.47, 0.11),
      point(u, 0.47, 1.29),
      point(u, 0.95, 1.29),
      point(u, 0.95, 0.11),
      "#263747",
    );
    quad(
      point(u, 0.47, 1.25),
      point(u, 0.47, 1.34),
      point(u, 0.95, 1.34),
      point(u, 0.95, 1.25),
      bronze,
    );
  }
  panel(0.19, 0.212, 0.47, 0.95, 1.34, bronze);
}

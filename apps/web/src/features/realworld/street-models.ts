type Point = [number, number, number];
type Paint = (a: Point, b: Point, c: Point, color: string) => void;

/** Batched illustrative fixtures. Positions come from mapped point features. */
export function streetModel(kind: string, [x, y, z]: Point, paint: Paint) {
  const box = (
    ox: number,
    floor: number,
    oz: number,
    width: number,
    height: number,
    depth: number,
    color: string,
  ) => {
    const points: Point[] = [];
    for (const h of [floor, floor + height]) {
      for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        points.push([
          x + ox + (sx * width) / 2,
          y + h,
          z + oz + (sz * depth) / 2,
        ]);
      }
    }
    for (const [a, b, c, d] of [
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ]) {
      paint(points[a], points[c], points[b], color);
      paint(points[a], points[d], points[c], color);
    }
  };
  // Ring sections support tapered castings, bent pipes, posts and collars.
  const tube = (
    a: Point,
    b: Point,
    r0: number,
    r1: number,
    color: string,
    sides = 8,
  ) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return;
    const axis = [dx / length, dy / length, dz / length];
    const h = Math.hypot(dx, dz);
    const u = h > 1e-6 ? [dz / h, 0, -dx / h] : [1, 0, 0];
    const v = [
      axis[1] * u[2],
      axis[2] * u[0] - axis[0] * u[2],
      -axis[1] * u[0],
    ];
    const ring = (c: Point, r: number) =>
      Array.from({ length: sides }, (_, i): Point => {
        const theta = i * ((2 * Math.PI) / sides),
          co = r * Math.cos(theta),
          si = r * Math.sin(theta);
        return [
          x + c[0] + u[0] * co + v[0] * si,
          y + c[1] + u[1] * co + v[1] * si,
          z + c[2] + u[2] * co + v[2] * si,
        ];
      });
    const lower = ring(a, r0),
      upper = ring(b, r1);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      paint(lower[i], lower[j], upper[j], color);
      paint(lower[i], upper[j], upper[i], color);
      paint([x + b[0], y + b[1], z + b[2]], upper[i], upper[j], color);
    }
  };
  const post = (
    bottom: number,
    top: number,
    r0: number,
    r1: number,
    color: string,
  ) => tube([0, bottom, 0], [0, top, 0], r0, r1, color);
  const metal = "#57686b",
    wood = "#a67b48",
    blue = "#4d8bb3";
  const pole = (h: number) => post(0, h, 0.065, 0.046, metal);
  if (kind === "bench" || kind === "picnic_table") {
    const picnic = kind === "picnic_table";
    const depth = picnic ? 0.76 : 0.44;
    for (let slat = 0; slat < 4; slat++) {
      box(
        0,
        picnic ? 0.73 : 0.46,
        ((slat - 1.5) * depth) / 4,
        1.65,
        0.05,
        depth / 4 - 0.012,
        slat % 2 ? wood : "#936e49",
      );
    }
    for (const side of [-1, 1]) {
      box(side * 0.62, 0, 0, 0.1, picnic ? 0.73 : 0.46, 0.38, metal);
      if (picnic) box(0, 0.44, side * 0.57, 1.65, 0.1, 0.23, wood);
    }
    if (!picnic) {
      for (const side of [-1, 1])
        tube(
          [side * 0.62, 0.44, 0.14],
          [side * 0.62, 0.91, 0.23],
          0.027,
          0.027,
          metal,
        );
      for (let slat = 0; slat < 3; slat++)
        box(
          0,
          0.63 + slat * 0.09,
          0.17 + slat * 0.023,
          1.65,
          0.077,
          0.047,
          wood,
        );
    }
  } else if (kind === "fire_hydrant") {
    post(0, 0.12, 0.21, 0.19, "#8b4739");
    post(0.12, 0.68, 0.135, 0.14, "#bd593a");
    post(0.67, 0.73, 0.17, 0.17, "#91422f");
    post(0.73, 0.83, 0.16, 0.065, "#be6649");
    post(0.83, 0.88, 0.055, 0.044, "#7d4d36");
    for (const side of [-1, 1]) {
      tube([0, 0.44, 0], [side * 0.21, 0.44, 0], 0.08, 0.079, "#a14f36");
      tube(
        [side * 0.2, 0.44, 0],
        [side * 0.247, 0.44, 0],
        0.088,
        0.078,
        "#92523a",
        6,
      );
    }
  } else if (kind === "waste_basket") {
    post(0.025, 0.72, 0.2, 0.24, "#354741");
    post(0.08, 0.13, 0.215, 0.22, "#46554e");
    post(0.68, 0.75, 0.25, 0.24, "#708079");
    post(0.752, 0.756, 0.172, 0.172, "#202926");
  } else if (kind === "bicycle_parking") {
    const bend: Point[] = [
      [-0.31, 0, 0],
      [-0.31, 0.62, 0],
      [-0.27, 0.75, 0],
      [-0.16, 0.83, 0],
      [0.16, 0.83, 0],
      [0.27, 0.75, 0],
      [0.31, 0.62, 0],
      [0.31, 0, 0],
    ];
    for (let i = 1; i < bend.length; i++)
      tube(bend[i - 1], bend[i], 0.032, 0.032, metal, 6);
  } else if (kind === "outdoor_seating") {
    post(0, 0.74, 0.078, 0.055, metal);
    post(0.74, 0.79, 0.46, 0.46, wood);
    for (const side of [-1, 1]) {
      tube([side * 0.66, 0, 0], [side * 0.66, 0.42, 0], 0.06, 0.05, metal);
      box(side * 0.66, 0.42, 0, 0.37, 0.055, 0.38, wood);
      box(side * 0.84, 0.48, 0, 0.045, 0.29, 0.38, wood);
    }
  } else if (kind === "parking_meter") {
    pole(1.05);
    box(0, 1.0, 0, 0.24, 0.38, 0.16, "#526369");
    box(0, 1.17, -0.082, 0.16, 0.11, 0.012, "#233837");
  } else if (kind === "manhole") {
    post(0.018, 0.027, 0.32, 0.32, "#50514b");
    for (let i = -2; i <= 2; i++)
      box(i * 0.075, 0.027, 0, 0.013, 0.005, 0.41, "#353830");
  } else if (kind === "flagpole") {
    post(0, 0.18, 0.16, 0.14, metal);
    post(0.18, 6.9, 0.065, 0.028, "#9da7aa");
  } else if (kind === "bus_stop") {
    pole(2.55);
    box(0, 2.2, 0, 0.42, 0.44, 0.12, blue);
    box(0, 2.28, -0.065, 0.29, 0.12, 0.02, "#e8eee7");
  } else if (kind === "street_lamp") {
    pole(5.8);
    box(0.29, 5.62, 0, 0.7, 0.09, 0.1, metal);
    box(0.59, 5.53, 0, 0.29, 0.15, 0.24, "#ebd9a6");
  } else if (kind === "traffic_signals") {
    pole(3.9);
    box(0, 3.0, 0, 0.29, 0.8, 0.22, "#333938");
    for (const [index, color] of ["#81594d", "#8e7b4d", "#577262"].entries())
      box(0, 3.55 - index * 0.23, -0.12, 0.13, 0.13, 0.025, color);
  } else if (kind === "stop" || kind === "give_way") {
    pole(2.15);
    const width = 0.27,
      height = 1.91;
    const ring: Point[] = Array.from(
      { length: kind === "stop" ? 8 : 3 },
      (_, i) => {
        const n = kind === "stop" ? 8 : 3;
        const angle = (Math.PI * 2 * (i + 0.5)) / n;
        return [
          x + width * Math.cos(angle),
          y + height + width * Math.sin(angle),
          z - 0.08,
        ];
      },
    );
    for (let i = 0; i < ring.length; i++)
      paint(
        [x, y + height, z - 0.08],
        ring[i],
        ring[(i + 1) % ring.length],
        "#c65045",
      );
  } else if (kind === "post_box") {
    for (const side of [-1, 1]) box(side * 0.18, 0, 0, 0.07, 0.47, 0.36, metal);
    box(0, 0.41, 0, 0.5, 0.68, 0.43, "#465d74");
    box(0, 1.08, 0.045, 0.5, 0.12, 0.35, "#526a81");
    box(0, 0.91, -0.22, 0.35, 0.05, 0.025, "#25323a");
  } else if (kind === "charging_station" || kind === "charge_point") {
    box(0, 0, 0, 0.43, 1.56, 0.29, "#cad5d2");
    box(0, 1.08, -0.15, 0.32, 0.3, 0.04, "#33494f");
    box(0.29, 0.45, -0.01, 0.06, 0.64, 0.07, "#344346");
    box(0.22, 0.42, -0.01, 0.18, 0.07, 0.07, "#344346");
  } else if (kind === "drinking_water") {
    box(0, 0, 0, 0.25, 0.79, 0.26, metal);
    box(0, 0.78, 0, 0.46, 0.11, 0.37, "#a6b6b8");
    box(0.16, 0.88, 0, 0.055, 0.08, 0.07, metal);
  } else if (kind === "traffic_sign") {
    pole(2.15);
    box(0, 1.64, 0, 0.48, 0.62, 0.045, "#a4ada9");
  } else if (kind === "bollard") {
    post(0, 0.84, 0.085, 0.075, metal);
    post(0.63, 0.73, 0.08, 0.08, "#d9bd65");
  } else if (kind === "pole") pole(6.2);
  else return false;
  return true;
}

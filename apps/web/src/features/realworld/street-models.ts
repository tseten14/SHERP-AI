type Point = [number, number, number];
type Paint = (a: Point, b: Point, c: Point, color: string) => void;

/** Low-poly shapes at mapped locations. Sizes and orientation are illustrative. */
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
      paint(points[a], points[b], points[c], color);
      paint(points[a], points[c], points[d], color);
    }
  };
  const metal = "#57686b",
    wood = "#a67b48",
    blue = "#4d8bb3";
  const pole = (h: number) => box(0, 0, 0, 0.11, h, 0.11, metal);
  if (kind === "bench" || kind === "picnic_table") {
    const picnic = kind === "picnic_table";
    box(0, picnic ? 0.73 : 0.46, 0, 1.65, 0.1, picnic ? 0.75 : 0.42, wood);
    for (const side of [-1, 1]) {
      box(side * 0.62, 0, 0, 0.1, picnic ? 0.73 : 0.46, 0.38, metal);
      if (picnic) box(0, 0.44, side * 0.57, 1.65, 0.1, 0.23, wood);
    }
    if (!picnic) box(0, 0.66, 0.16, 1.65, 0.28, 0.08, wood);
  } else if (kind === "fire_hydrant") {
    box(0, 0, 0, 0.28, 0.63, 0.29, "#d46c3d");
    box(0, 0.62, 0, 0.35, 0.13, 0.34, "#a94431");
    box(0, 0.3, 0, 0.49, 0.16, 0.15, "#d46c3d");
  } else if (kind === "waste_basket") {
    box(0, 0, 0, 0.46, 0.78, 0.43, "#3f5451");
    box(0, 0.78, 0, 0.51, 0.11, 0.48, "#718078");
  } else if (kind === "bicycle_parking") {
    for (const side of [-1, 1]) box(side * 0.28, 0, 0, 0.08, 0.83, 0.08, metal);
    box(0, 0.75, 0, 0.64, 0.08, 0.08, metal);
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
  } else if (kind === "bollard") {
    box(0, 0, 0, 0.14, 0.83, 0.14, metal);
    box(0, 0.64, 0, 0.145, 0.11, 0.145, "#d9bd65");
  } else if (kind === "pole") pole(6.2);
  else return false;
  return true;
}

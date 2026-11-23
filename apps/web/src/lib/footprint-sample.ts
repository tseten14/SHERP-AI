type Shape = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
};

export const sampleId = "studio-footprints-v1";
export const sampleBounds = { width: 640, height: 430 };

export const reference: readonly Shape[] = [
  { id: "R01", x: 105, y: 110, width: 25, height: 16, angle: -12 },
  { id: "R02", x: 149, y: 130, width: 28, height: 16, angle: -12 },
  { id: "R03", x: 187, y: 143, width: 24, height: 15, angle: -12 },
  { id: "R04", x: 170, y: 199, width: 21, height: 28, angle: -12 },
  { id: "R05", x: 220, y: 189, width: 27, height: 15, angle: 13 },
  { id: "R06", x: 265, y: 177, width: 31, height: 17, angle: 13 },
  { id: "R07", x: 307, y: 200, width: 30, height: 20, angle: 13 },
  { id: "R08", x: 358, y: 238, width: 27, height: 14, angle: 17 },
  { id: "R09", x: 398, y: 253, width: 20, height: 25, angle: 17 },
  { id: "R10", x: 373, y: 324, width: 32, height: 18, angle: 32 },
  { id: "R11", x: 488, y: 285, width: 24, height: 17, angle: 17 },
  { id: "R12", x: 521, y: 306, width: 21, height: 15, angle: 17 },
  { id: "R13", x: 491, y: 337, width: 28, height: 20, angle: 17 },
  { id: "R14", x: 546, y: 367, width: 24, height: 15, angle: 22 },
];

export const candidates = [
  {
    id: "C01",
    x: 339,
    y: 178,
    width: 27,
    height: 19,
    angle: 13,
    note: "The sample reference layer leaves this outline uncovered. Compare its position with the nearby reference shapes.",
  },
  {
    id: "C02",
    x: 444,
    y: 222,
    width: 28,
    height: 17,
    angle: 14,
    note: "This outline sits apart from the reference shapes. A live review would need current imagery to check what it represents.",
  },
  {
    id: "C03",
    x: 436,
    y: 311,
    width: 25,
    height: 18,
    angle: 32,
    note: "This outline is near a sketched track. A reviewer would check whether the observed shape is a roof or another surface.",
  },
] as const;

const ids = new Set<string>();
for (const shape of [...reference, ...candidates]) {
  const { id, x, y, width, height, angle } = shape;
  const radius = Math.hypot(width, height) / 2;
  if (
    !/^[RC]\d{2}$/.test(id) ||
    ids.has(id) ||
    ![x, y, width, height, angle].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    Math.abs(angle) > 180 ||
    x - radius < 0 ||
    x + radius > sampleBounds.width ||
    y - radius < 0 ||
    y + radius > sampleBounds.height
  ) {
    throw new Error("Invalid v1 footprint sample shape");
  }
  ids.add(id);
}

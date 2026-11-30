import type { XY } from "./geo";

/** Illustrative arrows for the explicit turn:lanes tag on a one-way approach.
 * Tag fields run left-to-right in the direction of travel. Unknown values and
 * two-way roads require directional mappings and do not receive arrows.
 */
export function turnArrows(
  line: XY[],
  tags: Record<string, string>,
  width: number,
  lanes: number,
  direction: number,
) {
  const groups = tags["turn:lanes"]?.split("|");
  const arrows: XY[][] = [];
  if (!direction || !groups || groups.length !== lanes || line.length < 2)
    return arrows;
  const points = direction > 0 ? line : [...line].reverse();
  // Place the display symbol 8 m before the downstream end of the mapped way.
  let remaining = 8;
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1],
      b = points[i];
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      len = Math.hypot(dx, dz);
    if (len < remaining || len < 0.01) {
      remaining -= len;
      continue;
    }
    const fx = dx / len,
      fz = dz / len;
    for (let lane = 0; lane < groups.length; lane++) {
      const offset = width * ((lane + 0.5) / lanes - 0.5);
      const transform = (r: number, f: number): XY => [
        b[0] + fx * (f - remaining) - fz * (r + offset),
        b[1] + fz * (f - remaining) + fx * (r + offset),
      ];
      for (const movement of groups[lane].split(";")) {
        if (!["left", "right", "through"].includes(movement)) continue;
        const side = movement === "left" ? -1 : movement === "right" ? 1 : 0;
        arrows.push([
          transform(-0.1, -1.5),
          transform(0.1, -1.5),
          transform(0.1, 0.55),
          transform(-0.1, 0.55),
        ]);
        if (side) {
          arrows.push([
            transform(0, 0.38),
            transform(side * 0.69, 0.38),
            transform(side * 0.69, 0.57),
            transform(0, 0.57),
          ]);
          arrows.push([
            transform(side * 0.53, 0.08),
            transform(side * 1.08, 0.48),
            transform(side * 0.53, 0.89),
          ]);
        } else {
          arrows.push([
            transform(-0.54, 0.35),
            transform(0.54, 0.35),
            transform(0, 1.38),
          ]);
        }
      }
    }
    break;
  }
  return arrows;
}

import type { XY } from "./geo";

/** Three seconds of planar bicycle motion at the current signed speed and steering angle. */
export function projectedPath(
  origin: XY,
  yaw: number,
  speed: number,
  steering: number,
  wheelbase: number,
): XY[] {
  if (Math.abs(speed) < 0.05) return [];
  const omega = (speed / wheelbase) * Math.tan(steering);
  const points: XY[] = [origin];
  for (let t = 0.25; t <= 3; t += 0.25) {
    const arc = omega * t;
    // The midpoint direction times the chord length also handles straight-line motion.
    const travel =
      Math.abs(arc) < 1e-8
        ? speed * t
        : (2 * speed * Math.sin(arc / 2)) / omega;
    points.push([
      origin[0] + travel * Math.sin(yaw + arc / 2),
      origin[1] - travel * Math.cos(yaw + arc / 2),
    ]);
  }
  return points;
}

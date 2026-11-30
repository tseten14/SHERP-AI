import type { Journey } from "@/components/navigation/routes";
import { clamp, frame } from "./geo";

/** A simulated centreline speed profile based on geometry and the routing ETA.
 * Acceleration and turn limits are scenario parameters, not observed traffic speeds. */
export function routeProfile(route: Journey) {
  const length = route.offsets.at(-1) ?? 0;
  if (!Number.isFinite(length) || length <= 0 || route.seconds <= 0)
    return null;
  const cruise = Math.min(30, (length / route.seconds) * 1.18);
  const acceleration = 2.2,
    braking = 3.5;
  const offsets = [0],
    limits = [0];
  const spacing = Math.max(12, length / 15000);
  for (let i = 1; i < route.points.length; i++) {
    const span = route.offsets[i] - offsets[offsets.length - 1];
    if (span < 1e-5) continue;
    const start = offsets[offsets.length - 1];
    const pieces = Math.max(2, Math.ceil(span / spacing));
    for (let n = 1; n <= pieces; n++) {
      offsets.push(start + (span * n) / pieces);
      limits.push(cruise);
    }
    if (i < route.points.length - 1) {
      const local = frame(route.points[i]);
      const [ax, az] = local.toLocal(route.points[i - 1]);
      const [bx, bz] = local.toLocal(route.points[i + 1]);
      const before = Math.hypot(ax, az),
        after = Math.hypot(bx, bz);
      if (before < 0.1 || after < 0.1) continue;
      const turn = Math.acos(
        clamp(-(ax * bx + az * bz) / (before * after), -1, 1),
      );
      if (turn > 0.03) {
        const radius = Math.min(before, after, 15) / (2 * Math.sin(turn / 2));
        limits[limits.length - 1] = Math.min(cruise, Math.sqrt(2.2 * radius));
      }
    }
  }
  limits[limits.length - 1] = 0;
  // Forward/backward limits allow the car to accelerate out of and brake into each corner.
  for (let i = 1; i < limits.length; i++)
    limits[i] = Math.min(
      limits[i],
      Math.sqrt(
        limits[i - 1] ** 2 + 2 * acceleration * (offsets[i] - offsets[i - 1]),
      ),
    );
  for (let i = limits.length - 2; i >= 0; i--)
    limits[i] = Math.min(
      limits[i],
      Math.sqrt(
        limits[i + 1] ** 2 + 2 * braking * (offsets[i + 1] - offsets[i]),
      ),
    );
  const times = [0];
  for (let i = 1; i < limits.length; i++)
    times.push(
      times[i - 1] +
        (2 * (offsets[i] - offsets[i - 1])) / (limits[i - 1] + limits[i]),
    );
  const duration = times[times.length - 1];
  function at(time: number) {
    if (time <= 0) return { progress: 0, speed: 0 };
    if (time >= duration) return { progress: 1, speed: 0 };
    let lo = 0,
      hi = times.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= time) lo = mid;
      else hi = mid;
    }
    const delta = time - times[lo];
    const speed =
      limits[lo] +
      ((limits[hi] - limits[lo]) * delta) / (times[hi] - times[lo]);
    return {
      progress: (offsets[lo] + (limits[lo] + speed) * 0.5 * delta) / length,
      speed,
    };
  }
  return { duration, at };
}

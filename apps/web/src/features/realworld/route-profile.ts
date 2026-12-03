import type { Journey } from "@/components/navigation/routes";
import { clamp, frame } from "./geo";
import { sedan, type PlayerProfile } from "./player-vehicle";

/** A simulated centreline speed profile based on geometry and the routing ETA.
 * Acceleration and turn limits are scenario parameters, not observed traffic speeds. */
export function routeProfile(route: Journey, vehicle: PlayerProfile = sedan) {
  const length = route.offsets.at(-1) ?? 0;
  if (!Number.isFinite(length) || length <= 0 || route.seconds <= 0)
    return null;
  const truck = vehicle.trailer !== null;
  const cruise = Math.min(
    truck ? vehicle.topSpeed : 30,
    (length / route.seconds) * 1.18,
  );
  const acceleration = truck ? vehicle.power * 0.75 : 2.2;
  const braking = truck ? vehicle.brakes / 3 : 3.5;
  const lateral = truck ? 1.05 : 2.2;
  const offsets = [0],
    limits = [0];
  const corners: { distance: number; speed: number }[] = [];
  const spacing = Math.max(truck ? 5 : 12, length / 15000);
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
        const limit = Math.min(cruise, Math.sqrt(lateral * radius));
        limits[limits.length - 1] = limit;
        if (truck && turn >= Math.PI / 5 && limit < cruise) {
          corners.push({
            distance: route.offsets[i],
            speed: Math.min(limit, 5),
          });
        }
      }
    }
  }
  if (vehicle.trailer) {
    // Hold the corner speed until the trailer, which turns inside the tractor,
    // has had room to clear the intersection.
    let first = 0;
    for (const corner of corners) {
      while (offsets[first] < corner.distance - vehicle.wheelbase) first++;
      const clear =
        corner.distance + vehicle.trailer.hitchBack + vehicle.trailer.tail;
      for (let i = first; i < offsets.length && offsets[i] <= clear; i++)
        limits[i] = Math.min(limits[i], corner.speed);
    }
  }
  limits[limits.length - 1] = 0;
  // Apply the vehicle's acceleration and braking limits on both sides of each corner.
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

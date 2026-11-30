import { frame, type Coord, type XY } from "./geo";

type Notice = {
  street: string;
  from: Coord;
  to: Coord;
  start: string;
  end: string;
};
/** Ann Arbor Engineering, checked 2026-11-29. These scheduled notices cover through vehicles. */
const notices: Notice[] = [
  {
    street: "Willard Street",
    from: [-83.7345686, 42.2737671],
    to: [-83.7331148, 42.273783],
    start: "2026-07-14T07:00:00-04:00",
    end: "2027-06-15T07:00:00-04:00",
  },
  {
    street: "South University Avenue",
    from: [-83.7346025, 42.2750121],
    to: [-83.7331327, 42.2750312],
    start: "2025-11-24T07:00:00-05:00",
    end: "2028-05-31T17:00:00-04:00",
  },
];
export function localAdvisories(origin: Coord, now: number) {
  const local = frame(origin);
  return new Map(
    notices
      .filter((n) => now >= Date.parse(n.start) && now < Date.parse(n.end))
      .map((n) => [
        n.street,
        { from: local.toLocal(n.from), to: local.toLocal(n.to) },
      ]),
  );
}
export type LocalClosure = { from: XY; to: XY };
export function crossesClosure(a: XY, b: XY, notice?: LocalClosure) {
  if (!notice) return false;
  const [x, z] = notice.from,
    dx = notice.to[0] - x,
    dz = notice.to[1] - z,
    length = Math.hypot(dx, dz);
  const project = ([px, pz]: XY) => ((px - x) * dx + (pz - z) * dz) / length;
  const center: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (Math.abs((center[0] - x) * dz - (center[1] - z) * dx) / length > 8)
    return false;
  const s = project(a),
    t = project(b);
  return Math.min(length, Math.max(s, t)) - Math.max(0, Math.min(s, t)) > 0.6;
}

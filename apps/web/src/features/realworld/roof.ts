// Roof planes and half-plane clipping adapted from OpenGeoWorld roofs.js (MIT).
import type { XY } from "./geo";

export function area(ring: XY[]) {
  return (
    ring.reduce((sum, a, i) => {
      const b = ring[(i + 1) % ring.length];
      return sum + a[0] * b[1] - a[1] * b[0];
    }, 0) / 2
  );
}

function convex(ring: XY[]) {
  let direction = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      c = ring[(i + 2) % ring.length];
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(turn) < 1e-5) continue;
    if (direction && Math.sign(turn) !== direction) return false;
    direction = Math.sign(turn);
  }
  return direction !== 0;
}

export function roof(
  ring: XY[],
  shape: string,
  height: number,
  requested: number,
) {
  const flat = { rise: 0, faces: [ring], at: () => 0, split: () => null };
  if (
    !["gabled", "skillion"].includes(shape) ||
    ring.length > 16 ||
    !convex(ring)
  )
    return flat;
  let longest = 0,
    axis: XY = [0, 1];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b[0] - a[0],
      dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len > longest) {
      longest = len;
      axis = [-dz / len, dx / len];
    }
  }
  const dot = (p: XY) => p[0] * axis[0] + p[1] * axis[1];
  const projection = ring.map(dot);
  const lo = Math.min(...projection),
    hi = Math.max(...projection),
    width = hi - lo;
  if (width < 2 || height < 3) return flat;
  const rise = Math.min(
    requested > 0 ? requested : width * 0.25,
    width * 0.7,
    height * 0.4,
    9,
  );
  if (shape === "skillion")
    return {
      rise,
      faces: [ring],
      at: (p: XY) => (rise * (dot(p) - lo)) / width,
      split: () => null,
    };
  const mid = (lo + hi) / 2;
  const split = (a: XY, b: XY): XY | null => {
    const x = dot(a) - mid,
      y = dot(b) - mid;
    if (x * y >= -1e-8) return null;
    const t = x / (x - y);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  const faces = [1, -1].map((side) =>
    ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const crossing = split(a, b);
      return [
        ...((dot(a) - mid) * side >= -1e-8 ? [a] : []),
        ...(crossing ? [crossing] : []),
      ];
    }),
  );
  return {
    rise,
    faces,
    at: (p: XY) =>
      rise * Math.max(0, 1 - Math.abs((dot(p) - mid) / (width / 2))),
    split,
  };
}

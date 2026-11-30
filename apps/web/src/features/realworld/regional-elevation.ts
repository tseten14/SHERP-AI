import manifest from "../../../public/realworld/elevation-v1/manifest.json";
import { clamp, frame, type Coord } from "./geo";

const size = manifest.size,
  side = manifest.chunk,
  [west, south, east, north] = manifest.bounds;
const filenames: Record<string, string> = manifest.tiles;
const tiles = new Map<string, Int16Array>();
function pixel(lon: number, lat: number): [number, number] {
  return [
    clamp(((lon - west) * size) / (east - west) - 0.5, 0, size - 1),
    clamp(((north - lat) * size) / (north - south) - 0.5, 0, size - 1),
  ];
}
export function regionalSample(
  lon: number,
  lat: number,
  read: (x: number, y: number) => number,
) {
  const [x, y] = pixel(lon, lat),
    ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy;
  const right = Math.min(size - 1, ix + 1),
    bottom = Math.min(size - 1, iy + 1);
  return (
    ((1 - fx) * read(ix, iy) + fx * read(right, iy)) * (1 - fy) +
    ((1 - fx) * read(ix, bottom) + fx * read(right, bottom)) * fy
  );
}
export async function regionalElevation(
  center: Coord,
  radius: number,
  signal: AbortSignal,
) {
  const local = frame(center),
    [w, s, e, n] = local.bounds(radius);
  if (w < west || e > east || s < south || n > north) return;
  const [x0, y0] = pixel(w, n),
    [x1, y1] = pixel(e, s);
  const reads: Promise<void>[] = [];
  for (
    let row = Math.floor(y0 / side);
    row <= Math.floor(Math.ceil(y1) / side);
    row++
  )
    for (
      let col = Math.floor(x0 / side);
      col <= Math.floor(Math.ceil(x1) / side);
      col++
    ) {
      const id = col + "-" + row;
      if (tiles.has(id)) continue;
      reads.push(
        (async () => {
          const r = await fetch("/realworld/elevation-v1/" + filenames[id], {
            signal,
          });
          if (!r.ok) throw Error("Regional elevation unavailable");
          const bytes = await r.arrayBuffer();
          if (bytes.byteLength !== side * side * 2)
            throw Error("Incomplete regional elevation");
          tiles.set(id, new Int16Array(bytes));
        })(),
      );
    }
  await Promise.all(reads);
  function read(x: number, y: number) {
    return (
      tiles.get(Math.floor(x / side) + "-" + Math.floor(y / side))![
        (y % side) * side + (x % side)
      ] / 10
    );
  }
  const origin = regionalSample(...center, read);
  return {
    origin,
    source: "USGS 3DEP" as const,
    at: (x: number, z: number) =>
      regionalSample(...local.toGeo(x, z), read) - origin,
  };
}

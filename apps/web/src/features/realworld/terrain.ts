// Terrarium decode and adjacent-tile interpolation adapted from OpenGeoWorld data.js (MIT).
import { regionalBounds, regionalElevation } from "./regional-elevation";
import { clamp, frame, tilePixel, tilesFor, type Coord, type Tile } from "./geo";

const pixels = 256;
const cache = new Map<string, Float32Array>();
const key = (x: number, y: number) => [x, y].join("/");

async function loadTile([z, x, y]: Tile, signal: AbortSignal) {
  const id = [z, x, y].join("/");
  const cached = cache.get(id);
  if (cached) return cached;
  const res = await fetch("/api/realworld/tiles/dem/" + id, { signal });
  if (!res.ok) throw Error("Elevation tile unavailable.");
  const bitmap = await createImageBitmap(await res.blob());
  try {
    const context = new OffscreenCanvas(pixels, pixels).getContext("2d", {
      willReadFrequently: true,
    })!;
    context.drawImage(bitmap, 0, 0);
    if (bitmap.width !== pixels || bitmap.height !== pixels)
      throw Error("Unexpected elevation tile dimensions.");
    const rgba = context.getImageData(0, 0, pixels, pixels).data;
    const heights = new Float32Array(pixels * pixels);
    for (let i = 0; i < heights.length; i++) {
      const j = i * 4;
      heights[i] =
        rgba[j + 3] === 0
          ? NaN
          : rgba[j] * 256 + rgba[j + 1] + rgba[j + 2] / 256 - 32768;
    }
    if (heights.some((value) => !Number.isFinite(value)))
      throw Error("Incomplete elevation tile.");
    if (cache.size >= 64) cache.delete(cache.keys().next().value!);
    cache.set(id, heights);
    return heights;
  } finally {
    bitmap.close();
  }
}

/** Normalize pixel indices independently of longitude wrapping and polar rounding. */
export function elevationPixel(at: Coord, zoom: number) {
  const [x, y] = tilePixel(...at, zoom);
  const size = 2 ** zoom * pixels;
  const px = ((Math.floor(x * pixels) % size) + size) % size;
  const py = Math.max(0, Math.min(size - 1, Math.floor(y * pixels)));
  return {
    tile: [zoom, Math.floor(px / pixels), Math.floor(py / pixels)] as Tile,
    index: (py % pixels) * pixels + (px % pixels),
  };
}

/** Nearest native Terrarium pixel. The stored DEM height is in metres. */
export async function pointElevation(at: Coord, signal: AbortSignal) {
  const { tile, index } = elevationPixel(at, 15);
  const heights = await loadTile(tile, signal);
  const height = heights[index];
  if (!Number.isFinite(height)) throw Error("Elevation pixel unavailable.");
  return height;
}

export async function elevation(
  center: Coord,
  radius: number,
  signal: AbortSignal,
  detailed = false,
) {
  const local = frame(center);
  // The bundled bare-earth grid is one continuous source inside its footprint.
  // Prefer it over remote tiles so adjacent windows do not change datum.
  const regional = await regionalElevation(center, radius, signal).catch(
    () => undefined,
  );
  if (signal.aborted) throw signal.reason ?? Error("Elevation request aborted.");
  if (regional) return regional;
  const fineTerrain = detailed
    ? regionalElevation(center, radius, signal, true).catch(() => undefined)
    : undefined;
  const bounds = local.bounds(radius + 20);
  let zoom = radius > 1000 ? 14 : 15;
  // The full Ann Arbor pack spans 42 tiles at zoom 14.
  const tileBudget = detailed && radius === 5000 ? 64 : 32;
  while (tilesFor(bounds, zoom).length > tileBudget) zoom--;
  const tiles = new Map<string, Float32Array>();
  const pending = tilesFor(bounds, zoom);
  const deadline = performance.now() + (detailed && radius === 5000 ? 45_000 : 14_000);
  for (let i = 0; i < pending.length; i += 8) {
    if (signal.aborted || performance.now() > deadline) break;
    await Promise.all(
      pending.slice(i, i + 8).map(async (tile) => {
        const dem = await loadTile(tile, signal).catch(() => null);
        if (dem) tiles.set(key(tile[1], tile[2]), dem);
      }),
    );
  }
  if (signal.aborted) throw signal.reason ?? Error("Elevation request aborted.");
  // A missing tile keeps its neighbors. Flat ground is only for a total miss.
  if (!tiles.size) {
    return {
      at: () => 0,
      origin: null,
      source: "Flat ground fallback" as const,
    };
  }
  const count = 2 ** zoom;
  const seed = tiles.values().next().value?.[0] ?? 0;
  const pixel = (x: number, y: number, fallback: number) => {
    const fx = Math.floor(x / pixels);
    const fy = Math.floor(y / pixels);
    return (
      tiles.get(key((fx + count) % count, fy))?.[
        (y - fy * pixels) * pixels + x - fx * pixels
      ] ?? fallback
    );
  };
  const read = (lon: number, lat: number) => {
    const [tx, ty] = tilePixel(lon, lat, zoom);
    const x = tx * pixels - 0.5,
      y = Math.max(0, Math.min(count * pixels - 1, ty * pixels - 0.5));
    const i = Math.floor(x),
      j = Math.floor(y);
    const a = pixel(i, j, seed),
      b = pixel(i + 1, j, a),
      c = pixel(i, j + 1, a),
      d = pixel(i + 1, j + 1, a);
    const fx = x - i,
      fy = y - j;
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
  const fine = await fineTerrain;
  const [west, south, east, north] = regionalBounds;
  const [left, top] = local.toLocal([west, north]);
  const [right, bottom] = local.toLocal([east, south]);
  const readGround = (x: number, z: number) => {
    const at = local.toGeo(x, z);
    const elevation = read(...at);
    if (!fine) return elevation;
    const edge = Math.min(x - left, right - x, z - top, bottom - z);
    const t = clamp(edge / 160, 0, 1);
    if (t === 0) return elevation;
    const blend = t * t * (3 - 2 * t);
    return elevation + (fine.sample(at) - elevation) * blend;
  };
  const origin = readGround(0, 0);
  const source =
    tiles.size === pending.length
      ? fine
        ? "USGS 3DEP with Terrain Tiles at the scene edges"
        : "Terrain Tiles elevation"
      : "Terrain Tiles elevation, partial";
  return {
    at: (x: number, z: number) => readGround(x, z) - origin,
    origin,
    source,
  };
}

export type SurfaceGrid = {
  size: number;
  steps: number;
  heights: Float32Array;
};

export function surfaceAt(
  { size, steps, heights }: SurfaceGrid,
  x: number,
  z: number,
) {
  const fx = Math.min(steps, Math.max(0, ((x / size + 1) * steps) / 2));
  const fz = Math.min(steps, Math.max(0, ((z / size + 1) * steps) / 2));
  const i = Math.min(steps - 1, Math.floor(fx)),
    j = Math.min(steps - 1, Math.floor(fz));
  const top = j * (steps + 1) + i;
  const u = fx - i,
    v = fz - j;
  const a = heights[top],
    b = heights[top + 1],
    c = heights[top + steps + 1],
    d = heights[top + steps + 2];
  return u + v <= 1
    ? a + (b - a) * u + (c - a) * v
    : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

/** A wall may cross a terrain trough even when shorter than one cell.
 * Grade minus the proposed footing is piecewise linear. Its lowest point
 * must be on a cell edge or diagonal (or at an already anchored endpoint).
 * Lower both buried corners equally without changing floor or roof datum. */
export function foundationDrop(
  grid: SurfaceGrid,
  a: [number, number],
  b: [number, number],
  lowA: number,
  lowB: number,
) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const scale = grid.steps / (2 * grid.size);
  let drop = 0;
  for (let axis = 0; axis < 3; axis++) {
    const from =
      axis === 0
        ? a[0] + grid.size
        : axis === 1
          ? a[1] + grid.size
          : a[0] + a[1] + 2 * grid.size;
    const delta = axis === 0 ? dx : axis === 1 ? dz : dx + dz;
    const start = from * scale,
      end = (from + delta) * scale;
    // Polygons may extend beyond a streamed window. surfaceAt clamps
    // there, so only the finite grid and its outer edges can change grade.
    const first = Math.max(0, Math.floor(Math.min(start, end)) + 1);
    const last = Math.min(
      axis === 2 ? 2 * grid.steps : grid.steps,
      Math.ceil(Math.max(start, end)) - 1,
    );
    for (let k = first; k <= last; k++) {
      const t = (k - start) / (end - start);
      const grade = surfaceAt(grid, a[0] + t * dx, a[1] + t * dz);
      drop = Math.max(drop, lowA + t * (lowB - lowA) + 0.08 - grade);
    }
  }
  return drop;
}

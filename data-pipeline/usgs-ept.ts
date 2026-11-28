import { readFile, mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const washtenawEpt =
  "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019";
export const pilotBounds = [-83.752, 42.272, -83.735, 42.284] as const;
export type Bounds = readonly [
  west: number,
  south: number,
  east: number,
  north: number,
];

export function mercator([lon, lat]: readonly number[]) {
  const radius = 6378137;
  return [
    (radius * lon * Math.PI) / 180,
    radius * Math.log(Math.tan(((90 + lat) * Math.PI) / 360)),
  ] as const;
}

async function download(cache: string, path: string) {
  const file = join(cache, path);
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const response = await fetch(washtenawEpt + "/" + path, {
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) throw Error(path + " HTTP " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(file + ".part", bytes);
  await rename(file + ".part", file);
  return bytes;
}

type Ept = { srs: { horizontal: string }; dataType: string; bounds: number[] };

export async function downloadLidar(cache: string, bounds: Bounds) {
  await Promise.all(
    ["ept-data", "ept-hierarchy"].map((path) =>
      mkdir(join(cache, path), { recursive: true }),
    ),
  );
  const catalog = JSON.parse(
    (await download(cache, "ept.json")).toString(),
  ) as Ept;
  if (catalog.srs.horizontal !== "3857" || catalog.dataType !== "laszip")
    throw Error("Unexpected Washtenaw EPT projection or encoding.");
  const [west, south] = mercator(bounds.slice(0, 2));
  const [east, north] = mercator(bounds.slice(2));
  // Include surrounding ground observations for buildings near the edge.
  const padding = 50;
  function overlaps(key: string) {
    const [depth, x, y] = key.split("-").map(Number);
    const width = (catalog.bounds[3] - catalog.bounds[0]) / 2 ** depth;
    const height = (catalog.bounds[4] - catalog.bounds[1]) / 2 ** depth;
    const left = catalog.bounds[0] + x * width;
    const bottom = catalog.bounds[1] + y * height;
    return (
      left <= east + padding &&
      left + width >= west - padding &&
      bottom <= north + padding &&
      bottom + height >= south - padding
    );
  }

  const nodes = new Map<string, number>();
  async function visit(page: string) {
    const data = await download(cache, "ept-hierarchy/" + page + ".json");
    const hierarchy = JSON.parse(data.toString()) as Record<string, number>;
    for (const [key, count] of Object.entries(hierarchy)) {
      if (!overlaps(key)) continue;
      if (count === -1) {
        if (key === page) throw Error("Cyclic EPT hierarchy: " + page);
        await visit(key);
      } else if (count > 0) {
        nodes.set(key, count);
      }
    }
  }
  await visit("0-0-0-0");
  const keys = [...nodes.keys()].sort();
  if (!keys.length) throw Error("No lidar coverage in the requested extent.");
  for (let first = 0; first < keys.length; first += 6) {
    await Promise.all(
      keys
        .slice(first, first + 6)
        .map((key) => download(cache, "ept-data/" + key + ".laz")),
    );
  }
  const inventory = keys.map((key) => ({ key, points: nodes.get(key)! }));
  await writeFile(
    join(cache, "nodes.json"),
    JSON.stringify({ bounds, inventory }, null, 2) + "\n",
  );
  return inventory;
}

if (import.meta.main) {
  const [, , cache] = process.argv;
  if (!cache)
    throw Error("Usage: node data-pipeline/usgs-ept.ts <cache directory>");
  const inventory = await downloadLidar(cache, pilotBounds);
  console.log("Cached " + inventory.length + " lidar nodes.");
}

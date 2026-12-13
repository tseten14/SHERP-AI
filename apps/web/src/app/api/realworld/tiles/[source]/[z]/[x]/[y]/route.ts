import {
  annArborBounds,
  tileBounds,
  type Tile,
} from "@/features/realworld/geo";
import { database } from "@/lib/map/city-store";

export const runtime = "nodejs";

const catalog = "https://tiles.openfreemap.org/planet";
const dem = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/";
const cacheControl = "public, max-age=3600, stale-while-revalidate=3600";

function cacheableTerrain(tile: Tile) {
  if (tile[0] !== 14 && tile[0] !== 15) return false;
  const [w, s, e, n] = tileBounds(tile);
  const [west, south, east, north] = annArborBounds;
  return w < east && e > west && s < north && n > south;
}

async function readTerrain(sql: NonNullable<typeof database>, tile: Tile) {
  const [z, x, y] = tile;
  const cached = await sql<{ png: Buffer }[]>`
    SELECT png FROM public.ann_arbor_terrain_tiles
    WHERE (z,x,y)=(${z},${x},${y})
  `.catch(() => null);
  if (cached?.[0]) return { png: cached[0].png, source: "postgis" };

  const response = await fetch(dem + tile.join("/") + ".png", {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return { status: response.status === 404 ? 404 : 503 };
  const png = Buffer.from(await response.arrayBuffer());
  if (
    png.length < 24 ||
    png.length > 524288 ||
    png.readUInt32BE(0) !== 0x89504e47 ||
    png.readUInt32BE(4) !== 0x0d0a1a0a ||
    png.toString("ascii", 12, 16) !== "IHDR" ||
    png.readUInt32BE(16) !== 256 ||
    png.readUInt32BE(20) !== 256
  )
    return { status: 503 };

  if (cached)
    await sql`
      INSERT INTO public.ann_arbor_terrain_tiles (z,x,y,png)
      VALUES (${z},${x},${y},${png}) ON CONFLICT DO NOTHING
    `.catch(() => {});
  return { png, source: "upstream" };
}

const terrainRequests = new Map<string, ReturnType<typeof readTerrain>>();

async function storedTerrain(sql: NonNullable<typeof database>, tile: Tile) {
  const key = tile.join("/");
  let pending = terrainRequests.get(key);
  if (!pending) {
    pending = readTerrain(sql, tile).finally(() => terrainRequests.delete(key));
    terrainRequests.set(key, pending);
  }
  const result = await pending;
  if (!result.png) return new Response(null, { status: result.status });
  return new Response(Uint8Array.from(result.png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": cacheControl,
      "X-Terrain-Source": result.source,
    },
  });
}

async function vectorUrl(z: string, x: string, y: string) {
  const response = await fetch(catalog, {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("Tile catalog unavailable.");
  const url: unknown = (await response.json()).tiles?.[0];
  if (
    typeof url !== "string" ||
    !/^https:\/\/tiles\.openfreemap\.org\/planet\/[A-Za-z0-9_-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(
      url,
    )
  )
    throw Error("Unexpected tile catalog.");
  return url.replace("{z}", z).replace("{x}", x).replace("{y}", y);
}

export async function GET(
  _: Request,
  {
    params,
  }: { params: Promise<{ source: string; z: string; x: string; y: string }> },
) {
  const { source, z, x, y } = await params;
  const zoom = Number(z);
  if (
    !/^(dem|vector)$/.test(source) ||
    ![z, x, y].every((part) => /^\d{1,5}$/.test(part)) ||
    (source === "vector" ? zoom !== 14 : zoom < 8 || zoom > 15) ||
    Number(x) >= 2 ** zoom ||
    Number(y) >= 2 ** zoom
  )
    return new Response(null, { status: 400 });
  try {
    const tile: Tile = [zoom, Number(x), Number(y)];
    if (source === "dem" && database && cacheableTerrain(tile))
      return await storedTerrain(database, tile);
    const url =
      source === "dem"
        ? dem + [z, x, y].join("/") + ".png"
        : await vectorUrl(z, x, y);
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok || !response.body)
      return new Response(null, {
        status: response.status === 404 ? 404 : 503,
      });
    return new Response(response.body, {
      headers: {
        "Content-Type":
          source === "dem" ? "image/png" : "application/vnd.mapbox-vector-tile",
        "Cache-Control": cacheControl,
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}

const catalog = "https://tiles.openfreemap.org/planet";
const dem = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/";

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
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=3600",
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}

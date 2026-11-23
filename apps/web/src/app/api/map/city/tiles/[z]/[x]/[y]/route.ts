import { cityTile } from "@/lib/map/city-store";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ z: string; x: string; y: string }> },
) {
  const values = await params;
  if (!Object.values(values).every((v) => /^\d{1,6}$/.test(v)))
    return new Response(null, { status: 400 });
  const z = Number(values.z),
    x = Number(values.x),
    y = Number(values.y);
  if (z < 13 || z > 16 || x >= 2 ** z || y >= 2 ** z)
    return new Response(null, { status: 400 });
  try {
    const data = await cityTile(z, x, y);
    return new Response(Uint8Array.from(data), {
      headers: {
        "Content-Type": "application/vnd.mapbox-vector-tile",
        "Cache-Control": "public, max-age=900, stale-while-revalidate=3600",
      },
    });
  } catch {
    return Response.json(
      { error: "City tiles are unavailable." },
      { status: 503 },
    );
  }
}

import { collection, layers, type Layer } from "@/features/real-estate/model";
import { mapLayer, parseBounds } from "@/lib/real-estate/city";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams,
    key = p.get("layer"),
    bounds = parseBounds(p.get("bounds"));
  if (!key || !Object.hasOwn(layers, key) || !bounds)
    return Response.json(
      { error: "Choose a supported layer and bounded Ann Arbor area." },
      { status: 400 },
    );
  try {
    return Response.json(await mapLayer(key as Layer, bounds), {
      headers: { "Cache-Control": "private, max-age=120" },
    });
  } catch {
    return Response.json(
      {
        state: "unavailable",
        source: null,
        truncated: false,
        data: collection(),
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

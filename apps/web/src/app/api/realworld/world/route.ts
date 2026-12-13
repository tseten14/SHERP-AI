import { archiveWorldFeatures } from "@/lib/map/archive-world";
import { readCityArchive } from "@/lib/map/city-store";
import { bridgeReferencePoints } from "@/lib/map/bridge-inventory";
import {
  annArbor,
  frame,
  radii,
  validCoord,
  type Radius,
} from "@/features/realworld/geo";
import { realWorldFeatures } from "@/lib/map/realworld-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const value = params.get("center")?.split(",");
  const center = value?.map(Number);
  const radius = Number(params.get("radius"));
  if (
    !value?.every((part) => part.trim()) ||
    !validCoord(center) ||
    !radii.includes(radius as Radius)
  )
    return Response.json(
      { error: "Choose a valid location and scene radius." },
      { status: 400 },
    );
  const bounds = frame(center).bounds(radius);
  if (!annArbor(bounds))
    return Response.json(
      { error: "This inventory serves Ann Arbor." },
      { status: 404 },
    );
  try {
    if (params.get("offline") === "1") {
      const result = archiveWorldFeatures(readCityArchive(), bounds, 22000);
      return Response.json({
        ...result,
        features: [...result.features, ...bridgeReferencePoints(bounds)],
      });
    }
    const world = await realWorldFeatures(bounds);
    return Response.json(world, {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  } catch {
    return Response.json(
      { error: "The local city inventory is unavailable." },
      { status: 503 },
    );
  }
}

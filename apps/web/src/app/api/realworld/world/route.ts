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
import { detailCenter, detailRadius } from "@/features/realworld/detail-scene";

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
  const detailed = params.get("detail") === "1";
  if (
    detailed &&
    (radius !== detailRadius ||
      center.some((part, index) => part !== detailCenter[index]))
  )
    return Response.json(
      { error: "The detailed download covers the central Ann Arbor scene." },
      { status: 400 },
    );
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
    const world = await realWorldFeatures(bounds, detailed ? 64000 : undefined);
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

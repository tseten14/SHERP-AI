import { archiveWorldFeatures } from "@/lib/map/archive-world";
import { database, readCityArchive } from "@/lib/map/city-store";
import { SceneCache } from "@/lib/map/scene-cache";
import { drivingArchive, hasDrivingUpdate } from "@/lib/map/driving-archive";
import { bridgeReferencePoints } from "@/lib/map/bridge-inventory";
import {
  annArbor,
  frame,
  radii,
  validCoord,
  type Radius,
} from "@/features/realworld/geo";
import { realWorldFeatures } from "@/lib/map/realworld-store";
import {
  detailCenter,
  isDetailRadius,
} from "@/features/realworld/detail-scene";

export const runtime = "nodejs";

const scenes = new SceneCache();
const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "private, no-store",
};

export async function GET(request: Request) {
  const { searchParams: params, hostname } = new URL(request.url);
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
      { status: 400, headers },
    );
  const bounds = frame(center).bounds(radius);
  const detailed = params.get("detail") === "1";
  if (
    detailed &&
    (!isDetailRadius(radius) ||
      center.some((part, index) => part !== detailCenter[index]))
  )
    return Response.json(
      { error: "The detailed download covers the central Ann Arbor scene." },
      { status: 400, headers },
    );
  if (!annArbor(bounds))
    return Response.json(
      { error: "This inventory serves Ann Arbor." },
      { status: 404, headers },
    );
  try {
    // Full-size preparation is local-only and restricted to the pack origin.
    // Keep the regular world endpoint's feature budget for arbitrary queries.
    const largeDetail = detailed && radius === 5000;
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
    if (largeDetail && !local)
      return new Response(null, { status: 404, headers });
    const saved = detailed && local && (largeDetail || hasDrivingUpdate);
    const offline = saved || params.get("offline") === "1";
    // The normal and offline paths reserve different feature budgets for bridges.
    const key =
      !detailed && (offline || !database)
        ? `${offline}:${center}:${radius}`
        : null;
    const hit = key && scenes.get(key);
    if (hit) return new Response(hit, { headers });
    let world;
    if (offline) {
      const archive = saved ? await drivingArchive() : undefined;
      const result = archiveWorldFeatures(
        archive?.db ?? readCityArchive(),
        bounds,
        largeDetail ? 250_000 : saved ? 64_000 : 22_000,
      );
      world = {
        ...result,
        offlineArchiveSha256: archive?.revision,
        features: [...result.features, ...bridgeReferencePoints(bounds)],
        sourceDates: {
          ...result.sourceDates,
          fhwa_nbi: "2025 annual inventory",
        },
      };
    } else {
      world = await realWorldFeatures(bounds, detailed ? 64000 : undefined);
    }
    return key
      ? new Response(scenes.encode(key, world), { headers })
      : Response.json(world, { headers });
  } catch {
    return Response.json(
      { error: "The local city inventory is unavailable." },
      { status: 503, headers },
    );
  }
}

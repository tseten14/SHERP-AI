import {
  cityCatalog,
  cityRoadAttributes,
  findCityObjects,
} from "@/lib/map/city-store";

import { releaseProvenance } from "@/lib/map/release-provenance";

const cache = { "Cache-Control": "private, max-age=300" };
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  try {
    const query = params.get("q")?.trim().toLowerCase();
    if (query) {
      if (query.length < 2 || query.length > 80)
        return Response.json(
          { error: "Enter 2–80 characters." },
          { status: 400, headers: noStore },
        );
      return Response.json(
        { features: await findCityObjects(query) },
        { headers: noStore },
      );
    }
    if (params.has("bbox")) {
      const raw = params.get("bbox")!.split(",");
      const [west, south, east, north] = raw.map(Number);
      if (
        raw.length !== 4 ||
        raw.some((v) => !v.trim() || !Number.isFinite(Number(v))) ||
        west < -83.96 ||
        east > -83.49 ||
        south < 42.09 ||
        north > 42.46 ||
        east <= west ||
        north <= south ||
        east - west > 0.3 ||
        north - south > 0.24
      )
        return Response.json(
          { error: "Choose a bounded Ann Arbor driving area." },
          { status: 400, headers: noStore },
        );
      const features = await cityRoadAttributes([west, south, east, north]);
      return Response.json(
        {
          features: features.slice(0, 8500),
          truncated: features.length > 8500,
        },
        { headers: cache },
      );
    }
    const catalog = await cityCatalog();
    if (!catalog) throw new Error("Missing catalog");
    return Response.json(
      { ...catalog, provenance: releaseProvenance(catalog) },
      { headers: cache },
    );
  } catch {
    return Response.json(
      { error: "Ann Arbor object data is unavailable." },
      { status: 503, headers: noStore },
    );
  }
}

import { defaultBounds, validId } from "@/features/real-estate/model";
import {
  cityProperty,
  directory,
  parseBounds,
  parseSearch,
  records,
} from "@/lib/real-estate/city";
import { imports } from "@/lib/real-estate/imports";
import { enquiryEnabled } from "@/lib/real-estate/enquiry";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams,
    id = p.get("id"),
    raw = p.get("q"),
    scope = p.get("collection"),
    page = p.get("page"),
    rect = p.get("bounds");
  if (
    (scope !== null &&
      ((scope !== "apartments" && scope !== "sale") ||
        id !== null ||
        raw !== null ||
        rect !== null)) ||
    (page !== null && (!scope || !/^\d{1,4}$/.test(page))) ||
    (id !== null && !validId(id)) ||
    (raw !== null && !parseSearch(raw)) ||
    (rect !== null && !parseBounds(rect)) ||
    (id && (raw || rect))
  )
    return Response.json(
      { error: "Choose a valid property, address or Ann Arbor map area." },
      { status: 400, headers },
    );
  try {
    const imported = await imports();
    if (id) {
      const detail = await cityProperty(id);
      if (!detail)
        return Response.json(
          { error: "Property record not found." },
          { status: 404, headers },
        );
      detail.property.listing = imported.listings.get(id) ?? null;
      return Response.json(
        {
          ...detail,
          buildingAddresses: detail.buildingAddresses?.map((item) => {
            const listing = imported.listings.get(item.id);
            return {
              ...item,
              forSale: listing?.kind === "sale" && listing.status === "active",
            };
          }),
          media: imported.media.get(id) ?? null,
        },
        { headers },
      );
    }
    const result = scope
      ? await directory(scope, Number(page), imported.listings)
      : await records(
          parseBounds(rect) ?? defaultBounds,
          raw ? parseSearch(raw) : null,
        );
    return Response.json(
      {
        ...result,
        records: result.records.map((p) => ({
          ...p,
          listing: imported.listings.get(p.id) ?? null,
        })),
        marketConnected: imported.marketConnected,
        enquiryEnabled: enquiryEnabled(),
      },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "City property records are temporarily unavailable." },
      { status: 503, headers },
    );
  }
}

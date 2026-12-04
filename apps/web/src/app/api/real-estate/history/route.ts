import { validId } from "@/features/real-estate/model";
import { historyFor } from "@/lib/real-estate/imports";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("ids") ?? "";
  const ids = raw.split(",");
  if (raw.length > 2000 || ids.length > 120 || !ids.every(validId))
    return Response.json(
      { error: "Choose up to 120 valid property records." },
      { status: 400, headers },
    );
  return Response.json(await historyFor(new Set(ids)), { headers });
}

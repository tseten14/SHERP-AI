import { createMagicBusReader } from "@/lib/map/magic-bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const readTransit = createMagicBusReader(
  process.env.UM_MAGIC_BUS_API_KEY,
  process.env.UM_MAGIC_BUS_ROUTES,
);

export async function GET() {
  const snapshot = await readTransit();
  return Response.json(snapshot, {
    status: snapshot.status === "unavailable" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}

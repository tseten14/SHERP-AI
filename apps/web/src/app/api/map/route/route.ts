import { indexRoute, type Coord } from "@/components/navigation/routes";
import {
  routeCosting,
  type RouteTravelMode,
  type RouteVehicle,
} from "@/lib/map-route-costing";
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  function point(key: string) {
    const raw = q.get(key)?.split(",");
    if (raw?.length !== 2 || raw.some((x) => !x.trim())) return;
    const [lon, lat] = raw.map(Number);
    if (lon >= -83.95 && lon <= -83.5 && lat >= 42.1 && lat <= 42.45)
      return [lon, lat] as Coord;
  }
  const a = point("from"),
    b = point("to"),
    travel = (q.get("mode") ?? "auto") as RouteTravelMode,
    vehicle = (q.get("vehicle") ?? "car") as RouteVehicle;
  if (!a || !b || !["auto", "bicycle", "pedestrian"].includes(travel))
    return Response.json(
      { error: "Choose two locations in the Ann Arbor area." },
      { status: 400 },
    );
  if (travel === "auto" && vehicle !== "car" && vehicle !== "truck")
    return Response.json(
      { error: "Driving routes need a car or truck profile." },
      { status: 400 },
    );
  const costing = routeCosting(travel, vehicle);
  try {
    const url = new URL(
      "route",
      (
        process.env.VALHALLA_URL ?? "https://valhalla1.openstreetmap.de"
      ).replace(/\/?$/, "/"),
    );
    url.searchParams.set(
      "json",
      JSON.stringify({
        locations: [a, b].map(([lon, lat]) => ({ lon, lat })),
        alternates: 1,
        units: "kilometers",
        ...costing,
      }),
    );
    const res = await fetch(url, {
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(14000)]),
      next: { revalidate: 3600 },
    });
    if (!res.ok) throw Error();
    const data = await res.json();
    const routes = [indexRoute(data.trip.legs[0])];
    if (Array.isArray(data.alternates)) {
      for (const alt of data.alternates) {
        try {
          routes.push(indexRoute(alt.trip.legs[0]));
        } catch {
          // A malformed alternative must not discard the validated primary route.
        }
      }
    }
    return Response.json(
      {
        routes,
        vehicle: travel === "auto" ? vehicle : undefined,
      },
      { headers: { "Cache-Control": "public, max-age=600" } },
    );
  } catch {
    return Response.json(
      {
        error:
          "Valhalla could not return a route. Check the endpoints or try again.",
      },
      { status: 503 },
    );
  }
}

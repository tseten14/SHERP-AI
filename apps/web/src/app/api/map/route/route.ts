import {
  distance,
  indexRoute,
  type Coord,
} from "@/components/navigation/routes";
import {
  routeCosting,
  truckSnapMetres,
  type RouteTravelMode,
  type RouteVehicle,
} from "@/lib/map-route-costing";

function truckRouteUnavailable() {
  return Response.json(
    {
      error:
        "No mapped truck route connects these locations. Choose a start or destination closer to a road that allows trucks.",
    },
    { status: 422 },
  );
}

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
    avoid = point("avoid"),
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
  if (q.has("avoid") && (!avoid || travel !== "auto"))
    return Response.json({ error: "Invalid driving exclusion." }, { status: 400 });
  const costing = routeCosting(travel, vehicle);
  const truck = costing.costing === "truck";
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
        locations: [a, b].map(([lon, lat]) =>
          truck
            ? {
                lon,
                lat,
                search_cutoff: truckSnapMetres,
                search_filter: { exclude_restricted: true },
              }
            : { lon, lat },
        ),
        ...(avoid && { exclude_locations: [{ lon: avoid[0], lat: avoid[1] }] }),
        alternates: truck ? 2 : 1,
        units: "kilometers",
        ...costing,
      }),
    );
    const res = await fetch(url, {
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(14000)]),
      cache: "no-store",
      redirect: "error",
    });
    const data = await res.json();
    if (!res.ok) {
      if (
        truck &&
        res.status === 400 &&
        [170, 171, 441, 442].includes(data?.error_code)
      )
        return truckRouteUnavailable();
      throw Error();
    }
    const candidates = [
      data,
      ...(Array.isArray(data?.alternates) ? data.alternates : []),
    ];
    const routes = [];
    for (const candidate of candidates) {
      try {
        routes.push(indexRoute(candidate.trip.legs[0]));
      } catch {
        // Other legs in the response can still be usable.
      }
    }
    if (!routes.length) throw Error("No valid route legs");
    const usable = truck
      ? routes.filter(
          (route) =>
            route.turns.every(
              (turn) =>
                turn.travel_type === undefined || turn.travel_type === "truck",
            ) &&
            distance(a, route.points[0]) <= truckSnapMetres &&
            distance(b, route.points.at(-1)!) <= truckSnapMetres,
        )
      : routes;
    if (!usable.length) return truckRouteUnavailable();
    return Response.json(
      {
        routes: usable,
        vehicle: travel === "auto" ? vehicle : undefined,
      },
      { headers: { "Cache-Control": "private, no-store" } },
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

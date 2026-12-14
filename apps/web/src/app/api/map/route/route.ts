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

const pathSearchMetres = 125;

function pathUnavailable() {
  return Response.json(
    {
      error:
        "No connected path found. Move a pin closer to a public path or entrance.",
    },
    { status: 422 },
  );
}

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
    return Response.json(
      { error: "Invalid driving exclusion." },
      { status: 400 },
    );
  const costing = routeCosting(travel, vehicle);
  const truck = costing.costing === "truck";
  try {
    const url = new URL(
      "route",
      (
        process.env.VALHALLA_URL ?? "https://valhalla1.openstreetmap.de"
      ).replace(/\/?$/, "/"),
    );
    // Share one deadline between the first lookup and any path retry.
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(14000)]);
    const endpoints = [a, b].map(([lon, lat]) => ({ lon, lat }));
    async function route(options: Record<string, unknown>) {
      const query = new URL(url);
      query.searchParams.set(
        "json",
        JSON.stringify({
          locations: endpoints.map((point) => ({ ...point, ...options })),
          ...(avoid && {
            exclude_locations: [{ lon: avoid[0], lat: avoid[1] }],
          }),
          alternates: truck ? 2 : 1,
          units: "kilometers",
          ...costing,
        }),
      );
      const res = await fetch(query, {
        signal,
        cache: "no-store",
        redirect: "error",
      });
      return { res, data: await res.json() };
    }
    let { res, data } = await route(
      truck
        ? {
            search_cutoff: truckSnapMetres,
            search_filter: { exclude_restricted: true },
          }
        : {},
    );
    // A stadium or campus pin can fall on a disconnected internal path.
    // Only widen the search after a no-path response, keeping the same mode.
    const retryPath =
      travel !== "auto" && res.status === 400 && data?.error_code === 442;
    if (retryPath) {
      ({ res, data } = await route({
        radius: pathSearchMetres,
        search_cutoff: pathSearchMetres,
      }));
    }
    if (!res.ok) {
      if (
        res.status === 400 &&
        [170, 171, 441, 442].includes(data?.error_code)
      ) {
        if (truck) return truckRouteUnavailable();
        if (travel !== "auto") return pathUnavailable();
      }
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
    const limit = truck ? truckSnapMetres : retryPath ? pathSearchMetres : null;
    const usable = routes.filter((journey) => {
      if (
        truck &&
        journey.turns.some(
          (turn) =>
            turn.travel_type !== undefined && turn.travel_type !== "truck",
        )
      )
        return false;
      return (
        limit === null ||
        (distance(a, journey.points[0]) <= limit &&
          distance(b, journey.points.at(-1)!) <= limit)
      );
    });
    if (!usable.length)
      return truck ? truckRouteUnavailable() : pathUnavailable();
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

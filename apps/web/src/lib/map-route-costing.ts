/** Valhalla costing for Ann Arbor route requests. */
export type RouteTravelMode = "auto" | "bicycle" | "pedestrian";
export type RouteVehicle = "car" | "truck";

export function routeCosting(
  travel: RouteTravelMode,
  vehicle: RouteVehicle,
): {
  costing: "auto" | "bicycle" | "pedestrian" | "truck";
  costing_options?: { truck: Record<string, number> };
} {
  if (travel === "bicycle") return { costing: "bicycle" };
  if (travel === "pedestrian") return { costing: "pedestrian" };
  if (vehicle === "truck") {
    return {
      costing: "truck",
      costing_options: {
        truck: {
          height: 4.2,
          length: 20.5,
          width: 2.6,
          weight: 36287,
        },
      },
    };
  }
  return { costing: "auto" };
}
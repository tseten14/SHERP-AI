/** Valhalla costing for Ann Arbor route requests. */
import { loadedSemitrailer } from "../features/realworld/player-vehicle";

export type RouteTravelMode = "auto" | "bicycle" | "pedestrian";
export type RouteVehicle = "car" | "truck";
export const truckSnapMetres = 100;

export function routeCosting(
  travel: RouteTravelMode,
  vehicle: RouteVehicle,
): {
  costing: "auto" | "bicycle" | "pedestrian" | "truck";
  costing_options?: { truck: Record<string, number | boolean> };
} {
  if (travel === "bicycle") return { costing: "bicycle" };
  if (travel === "pedestrian") return { costing: "pedestrian" };
  if (vehicle === "truck") {
    return {
      costing: "truck",
      costing_options: {
        truck: {
          height: loadedSemitrailer.height,
          length: loadedSemitrailer.length,
          width: loadedSemitrailer.width,
          weight: loadedSemitrailer.grossTonnes,
          axle_load: loadedSemitrailer.axleTonnes,
          axle_count: loadedSemitrailer.axles,
          top_speed: Math.round(loadedSemitrailer.topSpeed * 3.6),
          use_truck_route: 0.45,
          low_class_penalty: 45,
          low_class_factor: 1.8,
          maneuver_penalty: 12,
          exclude_unpaved: true,
        },
      },
    };
  }
  return { costing: "auto" };
}

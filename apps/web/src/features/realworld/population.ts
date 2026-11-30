import type { StreetUse } from "./street-activity";
export type FleetClass =
  | "sedan"
  | "suv"
  | "pickup"
  | "hatchback"
  | "sports"
  | "electric"
  | "van"
  | "truck"
  | "semi"
  | "bus"
  | "motorcycle"
  | "taxi"
  | "service";
export type Population = {
  enabled: boolean;
  vehicles: number;
  pedestrians: number;
  parking: number;
  radius: number;
  maxVehicles: number;
  maxPeople: number;
  day: "weekday" | "weekend";
  animation: "adaptive" | "full" | "economy";
};
export const defaultPopulation: Population = {
  enabled: true,
  vehicles: 1,
  pedestrians: 1,
  parking: 1,
  radius: 420,
  maxVehicles: 54,
  maxPeople: 48,
  day: "weekday",
  animation: "adaptive",
};
export const vehicleLimit = 96,
  peopleLimit = 80,
  parkingLimit = 32;
export const fleet: Record<
  FleetClass,
  [length: number, width: number, height: number, accel: number]
> = {
  sedan: [4.55, 1.82, 1.49, 2.2],
  suv: [4.8, 1.94, 1.79, 1.9],
  pickup: [5.55, 2, 1.88, 1.8],
  hatchback: [3.94, 1.75, 1.48, 2.05],
  sports: [4.4, 1.91, 1.24, 2.65],
  electric: [4.65, 1.86, 1.49, 2.55],
  van: [5.65, 2.04, 2.61, 1.55],
  truck: [7.55, 2.45, 3.25, 1.15],
  semi: [14.8, 2.55, 3.9, 0.84],
  bus: [10.7, 2.5, 3.09, 1.05],
  motorcycle: [2.17, 0.82, 1.36, 2.65],
  taxi: [4.67, 1.85, 1.52, 2.15],
  service: [5.82, 2.06, 2.19, 1.5],
};
export function seed(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++)
    h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  // Avalanche short suffixes so slot ranking, placement and class use independent draws.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function activity(hour: number, day: Population["day"]) {
  const night = hour < 6 || hour >= 22,
    rush =
      day === "weekday" &&
      ((hour >= 7 && hour < 10) || (hour >= 16 && hour < 19));
  return {
    drive: night ? 0.41 : rush ? 1.2 : day === "weekend" ? 0.78 : 1,
    walk: night ? 0.25 : rush ? 1.05 : day === "weekend" ? 0.85 : 1,
    park: night ? 0.73 : rush ? 0.85 : 1,
    night,
  };
}
export function vehicleClass(
  kind: string,
  freight: number,
  draw: number,
  urban: boolean,
  use?: StreetUse,
): FleetClass {
  const highway = /motorway|trunk/.test(kind),
    major = highway || /primary|secondary|tertiary/.test(kind);
  const heavy =
    major || use === "industrial" ? freight : Math.min(0.035, freight);
  if (draw < heavy) {
    const mix = draw / Math.max(heavy, 1e-6);
    if (highway && mix < 0.5) return "semi";
    if ((major || use === "industrial") && mix < 0.65) return "truck";
    return "van";
  }
  const r = (draw - heavy) / (1 - heavy);
  if (urban && major && (use === "campus" || use === "commercial") && r < 0.025)
    return "bus";
  if (urban && use === "commercial" && r < 0.06) return "taxi";
  if (r < 0.012) return "service";
  if (r < 0.028) return "motorcycle";
  if (r < 0.055) return "sports";
  if (r < 0.15) return "electric";
  if (r < 0.24) return "hatchback";
  if (r < (use === "residential" ? 0.44 : 0.39)) return "pickup";
  if (r < 0.68) return "suv";
  return "sedan";
}
export function parseSpeedLimit(raw?: string) {
  const m = raw?.trim().match(/^(\d+(?:\.\d+)?)\s*(mph|km\/h|kph)?$/i);
  if (!m) return undefined;
  const v = Number(m[1]) * (m[2]?.toLowerCase() === "mph" ? 0.44704 : 1 / 3.6);
  return v >= 1 && v <= 48 ? v : undefined;
}

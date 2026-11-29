export const streetLayers = {
  furniture: "Street furniture",
  transit: "Transit & bike racks",
  traffic: "Traffic controls & crossings",
  barriers: "Fences, walls & curbs",
  parking: "Parking lots",
} as const;

export type StreetLayer = keyof typeof streetLayers;

export const streetClasses = {
  furniture: [
    "bench",
    "waste_basket",
    "fire_hydrant",
    "street_lamp",
    "bollard",
    "picnic_table",
  ],
  recreation: ["picnic_table"],
  utilities: ["street_lamp", "pole"],
  transit: ["bus_stop", "bicycle_parking", "parking"],
  traffic: ["traffic_signals", "stop", "give_way"],
  barriers: ["fence", "wall", "retaining_wall", "kerb", "bollard"],
} as const;

export const streetKeys = Object.entries(streetClasses).flatMap(
  ([group, classes]) => classes.map((kind) => group + "/" + kind),
);

export function streetLayer(
  group: string,
  kind: string,
): StreetLayer | undefined {
  if (
    !(
      streetClasses[group as keyof typeof streetClasses] as
        readonly string[] | undefined
    )?.includes(kind)
  )
    return;
  if (group === "transit") return kind === "parking" ? "parking" : "transit";
  if (group === "traffic" || (group === "barriers" && kind !== "bollard"))
    return group;
  return "furniture";
}

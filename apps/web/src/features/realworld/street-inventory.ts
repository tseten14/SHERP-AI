export const streetLayers = {
  furniture: "Street furniture",
  transit: "Transit & bike racks",
  traffic: "Traffic controls & crossings",
  barriers: "Fences, walls & curbs",
  parking: "Parking lots",
} as const;

export type StreetLayer = keyof typeof streetLayers;

// Rail-side maintenance access beside Depot Street is rendered but excluded
// from public-street simulation and car starts.
export const depotRailServiceWay = "osm/way/1320755213";

export const streetClasses = {
  furniture: [
    "bench",
    "waste_basket",
    "fire_hydrant",
    "street_lamp",
    "bollard",
    "picnic_table",
    "drinking_water",
    "parking_meter",
    "post_box",
  ],
  recreation: ["picnic_table", "outdoor_seating"],
  utilities: ["street_lamp", "pole", "charge_point", "flagpole", "manhole"],
  transit: ["bus_stop", "bicycle_parking", "charging_station", "parking"],
  traffic: ["traffic_signals", "stop", "give_way", "traffic_sign"],
  barriers: [
    "fence",
    "wall",
    "retaining_wall",
    "kerb",
    "bollard",
    "guard_rail",
    "handrail",
  ],
} as const;

export const streetKeys = Object.entries(streetClasses).flatMap(
  ([group, classes]) => classes.map((kind) => group + "/" + kind),
);

// These mapped records support inspection even when an exact fixture model is unavailable.
export const inspectionKeys = [
  ...streetKeys,
  "addresses/entrance",
  "traffic/crossing",
  "traffic/island",
  "traffic/mini_roundabout",
  "traffic/hump",
  "traffic/bump",
  "transit/parking_entrance",
  "transit/stop_position",
  "transit/bus_station",
  "transit/platform",
  "transit/station",
  "furniture/phone",
];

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

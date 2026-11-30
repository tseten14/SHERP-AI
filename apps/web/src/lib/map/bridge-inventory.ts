import inventory from "../../../map-data/ann-arbor-bridges-2025.json";
import type { Bounds, WorldFeature } from "../../features/realworld/geo";

/** NBI points locate inventory records. Bridge decks and routes retain their mapped geometry. */
export function bridgeReferencePoints([
  west,
  south,
  east,
  north,
]: Bounds): WorldFeature[] {
  return inventory.records
    .filter(
      ({ at: [lon, lat] }) =>
        lon >= west && lon <= east && lat >= south && lat <= north,
    )
    .map((row) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: row.at },
      properties: {
        id: "fhwa_nbi/26/" + row.id,
        source: "fhwa_nbi",
        class: "transportation_inventory",
        subclass: row.kind,
        name: row.facility || row.kind,
        tags: {
          "Facility carried": row.facility,
          "Features crossed": row.crosses,
          "Structure length (m)": String(row.lengthM),
          "Location basis": "FHWA inventory reference point",
        },
      },
    }));
}

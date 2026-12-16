import { useState } from "react";
import type { Map as CityMap } from "maplibre-gl";
import { booleanIntersects } from "@turf/turf";
import type { Feature, Polygon } from "geojson";
import { cityHitLayers, cityClasses } from "./city-objects";

export default function InventoryCount({
  map,
  boundary,
}: {
  map: CityMap;
  boundary: Feature<Polygon>;
}) {
  const [rows, setRows] = useState<Record<string, number>>();
  function count() {
    const pixels = boundary.geometry.coordinates[0].map(([lon, lat]) =>
      map.project([lon, lat]),
    );
    const xs = pixels.map((p) => p.x),
      ys = pixels.map((p) => p.y);
    const candidates = map.queryRenderedFeatures(
      [
        [Math.min(...xs), Math.min(...ys)],
        [Math.max(...xs), Math.max(...ys)],
      ],
      {
        layers: cityHitLayers.filter((layer) => !!map.getLayer(layer)),
      },
    );
    // A feature can span several visible tiles. Count its ID only after a fragment intersects.
    const seen = new Set<string>();
    const counts: Record<string, number> = {};
    for (const item of candidates) {
      const { id, source, class: group } = item.properties;
      if (
        typeof id !== "string" ||
        source === "aggregate" ||
        seen.has(id) ||
        !Object.hasOwn(cityClasses, group)
      )
        continue;
      if (!booleanIntersects(item.geometry, boundary)) continue;
      seen.add(id);
      const label = cityClasses[group as keyof typeof cityClasses].label;
      counts[label] = (counts[label] ?? 0) + 1;
    }
    setRows(counts);
  }
  return (
    <div className="survey-count">
      <button onClick={count}>Count visible city objects</button>
      {rows && (
        <div role="status">
          <small>
            Last count from visible city layers intersecting this area. Coverage
            depends on loaded tiles and zoom.
          </small>
          {Object.keys(rows).length ? (
            <dl>
              {Object.entries(rows)
                .sort((a, b) => b[1] - a[1])
                .map(([label, total]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{total.toLocaleString()}</dd>
                  </div>
                ))}
            </dl>
          ) : (
            <p>No visible city objects intersected the area.</p>
          )}
        </div>
      )}
    </div>
  );
}

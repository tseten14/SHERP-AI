import { MapIcon } from "./explore-icons";
import { useEffect, useMemo, useState } from "react";
import type { GeoJSONSource, Map as CityMap } from "maplibre-gl";
import { booleanIntersects } from "@turf/turf";
import type { Feature, Polygon } from "geojson";
import { cityHitLayers, cityClasses } from "./city-objects";
import { pointElevation } from "@/features/realworld/terrain";
import type { Coord } from "./routes";
import { maxSurveyPoints, surveyGeometry, type SurveyMode } from "./survey";

type Props = {
  map: CityMap | null;
  coordinate: Coord | null;
  vertices: Coord[];
  mode: SurveyMode;
  changeMode: (mode: SurveyMode) => void;
  add: (at: Coord) => void;
  undo: () => void;
  clear: () => void;
};

function Elevation({ coordinate }: { coordinate: Coord }) {
  const [read, setRead] = useState(false);
  const [result, setResult] = useState("");
  useEffect(() => {
    if (!read) return;
    const controller = new AbortController();
    pointElevation(coordinate, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted)
          setResult(`${Math.round(value)} m · Terrarium DEM sample`);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setResult("Elevation tile unavailable.");
      });
    return () => controller.abort();
  }, [coordinate, read]);
  return read ? (
    <p role="status">{result || "Reading terrain elevation…"}</p>
  ) : (
    <button type="button" onClick={() => setRead(true)}>
      Sample ground elevation
    </button>
  );
}

function InventoryCount({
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

export function SurveyPanel({
  map,
  coordinate,
  vertices,
  mode,
  changeMode,
  add,
  undo,
  clear,
}: Props) {
  const { data, metres, squareMetres, invalid, boundary } = useMemo(
    () => surveyGeometry(vertices, mode),
    [vertices, mode],
  );
  useEffect(() => {
    if (!map || mode === "Inspect") return;
    map.addSource("survey", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: "survey-area",
      source: "survey",
      type: "fill",
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": "#dba34c", "fill-opacity": 0.23 },
    });
    map.addLayer({
      id: "survey-trace",
      source: "survey",
      type: "line",
      filter: ["!=", ["geometry-type"], "Point"],
      paint: { "line-color": "#593507", "line-width": 4 },
    });
    map.addLayer({
      id: "survey-line",
      source: "survey",
      type: "line",
      filter: ["!=", ["geometry-type"], "Point"],
      paint: { "line-color": "#ffca70", "line-width": 2 },
    });
    map.addLayer({
      id: "survey-vertices",
      source: "survey",
      type: "circle",
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-color": "#ffca70",
        "circle-radius": 4,
        "circle-stroke-color": "#38270e",
        "circle-stroke-width": 1.5,
      },
    });
    return () => {
      if (!map.getStyle()) return;
      for (const id of [
        "survey-vertices",
        "survey-line",
        "survey-trace",
        "survey-area",
      ])
        if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource("survey")) map.removeSource("survey");
    };
  }, [map, mode]);
  useEffect(() => {
    map?.getSource<GeoJSONSource>("survey")?.setData(data);
  }, [map, data, mode]);
  return (
    <details
      className="survey-tools"
      onToggle={(e) => {
        if (!e.currentTarget.open && mode !== "Inspect") changeMode("Inspect");
      }}
    >
      <summary><MapIcon name="measure"/>Measure and inspect</summary>
      <label>
        Map tool
        <select
          value={mode}
          onChange={(e) => changeMode(e.target.value as SurveyMode)}
        >
          <option>Inspect</option>
          <option>Distance</option>
          <option>Area</option>
        </select>
      </label>
      {mode === "Inspect" ? (
        coordinate ? (
          <>
            <p>
              WGS 84 · {coordinate[1].toFixed(5)}°, {coordinate[0].toFixed(5)}°
            </p>
            <Elevation key={coordinate.join(",")} coordinate={coordinate} />
          </>
        ) : (
          <p>Select a map position to inspect its coordinates and elevation.</p>
        )
      ) : (
        <>
          <p>
            Click vertices in order or add the map center. Measurements use a
            spherical earth model.
          </p>
          <div className="survey-actions">
            <button
              disabled={!map || vertices.length >= maxSurveyPoints}
              onClick={() => {
                if (map) add(map.getCenter().toArray() as Coord);
              }}
            >
              Add map center
            </button>
            <button disabled={!vertices.length} onClick={undo}>
              Undo point
            </button>
            <button disabled={!vertices.length} onClick={clear}>
              Clear vertices
            </button>
          </div>
          <output aria-live="polite">
            {vertices.length} vertices ·{" "}
            {mode === "Distance"
              ? `${Math.round(metres).toLocaleString()} m`
              : invalid
                ? "Invalid polygon. Undo overlapping or crossing edges."
                : squareMetres === null
                  ? "Add at least three vertices."
                  : `${Math.round(squareMetres).toLocaleString()} m² · ${Math.round(metres).toLocaleString()} m perimeter`}
          </output>
          {map && boundary && (
            <InventoryCount
              key={JSON.stringify(vertices)}
              map={map}
              boundary={boundary}
            />
          )}
          {vertices.length === maxSurveyPoints && (
            <small>Maximum 128 vertices per measurement.</small>
          )}
        </>
      )}
    </details>
  );
}

import { MapIcon } from "./explore-icons";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { GeoJSONSource, Map as CityMap } from "maplibre-gl";
import type { Coord } from "./routes";
import { maxSurveyPoints, surveyGeometry, type SurveyMode } from "./survey";

const InventoryCount = lazy(() => import("./inventory-count"));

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
    import("@/features/realworld/terrain")
      .then(({ pointElevation }) => pointElevation(coordinate, controller.signal))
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
            <Suspense fallback={<p role="status">Preparing the inventory count…</p>}>
              <InventoryCount
                key={JSON.stringify(vertices)}
                map={map}
                boundary={boundary}
              />
            </Suspense>
          )}
          {vertices.length === maxSurveyPoints && (
            <small>Maximum 128 vertices per measurement.</small>
          )}
        </>
      )}
    </details>
  );
}

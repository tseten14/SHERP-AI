import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as CityMap, MapMouseEvent } from "maplibre-gl";
import { drawing, imported, type Tool } from "./lab";
import { empty, update } from "./map-layers";
import type { Coord } from "./routes";
export function SpatialTools({
  map,
  active,
}: {
  map: CityMap | null;
  active: boolean;
}) {
  const [tool, setTool] = useState<Tool>("Inspect"),
    [points, setPoints] = useState<Coord[]>([]),
    [radius, setRadius] = useState(100),
    [imports, setImports] = useState(empty),
    [showImports, setShowImports] = useState(true);
  const [message, setMessage] = useState("");
  const upload = useRef(0);
  const lab = useMemo(
    () => drawing(points, tool, radius),
    [points, tool, radius],
  );
  useEffect(() => {
    update(map, "lab", active ? lab.data : empty);
    update(map, "imports", active && showImports ? imports : empty);
  }, [map, active, lab, imports, showImports]);
  useEffect(() => {
    if (!map || !active || tool === "Inspect") return;
    const click = (e: MapMouseEvent) => {
      const at: Coord = [e.lngLat.lng, e.lngLat.lat];
      setPoints((prev) =>
        tool === "Buffer" || (tool === "Bounds" && prev.length === 2)
          ? [at]
          : [...prev, at],
      );
    };
    map.on("click", click);
    return () => {
      map.off("click", click);
    };
  }, [map, active, tool]);
  return (
    <>
      <label>
        Spatial tool
        <select
          value={tool}
          onChange={(e) => {
            setPoints([]);
            setTool(e.target.value as Tool);
          }}
        >
          {["Inspect", "Distance", "Area", "Buffer", "Bounds"].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <small>Click the map to place vertices or inspect a feature.</small>
      {tool === "Buffer" && (
        <label>
          Radius (m)
          <input
            type="range"
            min="25"
            max="1000"
            value={radius}
            onChange={(e) => setRadius(+e.target.value)}
          />
          {radius}
        </label>
      )}
      <output>{lab.label}</output>
      <label>
        Import GeoJSON
        <input
          type="file"
          accept=".json,.geojson"
          onChange={async (e) => {
            const f = e.currentTarget.files?.[0];
            if (!f) return;
            e.currentTarget.value = "";
            const revision = ++upload.current;
            try {
              if (f.size > 2000000) throw Error();
              const d = imported(await f.text());
              if (revision !== upload.current) return;
              setImports(d);
              setShowImports(true);
              setMessage(d.features.length + " features imported");
            } catch {
              if (revision === upload.current)
                setMessage("Choose valid WGS84 GeoJSON under 2 MB.");
            }
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={showImports}
          onChange={(e) => setShowImports(e.target.checked)}
        />{" "}
        Imported layer
      </label>
      <button
        onClick={() => {
          upload.current += 1;
          setPoints([]);
          setImports(empty);
          setMessage("");
        }}
      >
        Clear lab
      </button>
      <small role="status">{message}</small>
    </>
  );
}

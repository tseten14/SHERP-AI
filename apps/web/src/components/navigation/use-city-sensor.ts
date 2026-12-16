import { useCallback, useEffect, useRef, useState } from "react";
import type { Map as CityMap, MapSourceDataEvent } from "maplibre-gl";
import type { LayerVisibility } from "./city-panel";
import {
  citySource,
  extraGroups,
  type CityProperties,
  type SensorObject,
} from "./city-objects";
import {
  appendDetections,
  type Detection,
  type DetectionEvent,
} from "./city-sensor";
import type { Coord } from "./routes";

function cityDataChanged(event: MapSourceDataEvent) {
  return (
    event.sourceId === citySource &&
    (event.sourceDataType === "content" || event.coord != null)
  );
}

function tileObjects(map: CityMap, shapes = false) {
  const records: SensorObject[] = [];
  const seen = new Set<string>();
  for (const f of map.querySourceFeatures(citySource, {
    sourceLayer: "objects",
    filter: shapes
      ? ["!=", ["get", "class"], "buildings"]
      : [
          "match",
          ["get", "subclass"],
          [
            "tree",
            "stop",
            "traffic_signals",
            "street_lamp",
            "bus_stop",
            "bench",
          ],
          true,
          false,
        ],
  })) {
    const props = f.properties as CityProperties;
    if (
      !props.id ||
      props.source === "aggregate" ||
      props.source === "cv" ||
      props.class === "buildings"
    )
      continue;
    const geom = f.geometry;
    if (geom.type !== "Point") {
      if (
        shapes &&
        extraGroups.some((g) => g === props.class) &&
        (geom.type === "LineString" ||
          geom.type === "MultiLineString" ||
          geom.type === "Polygon" ||
          geom.type === "MultiPolygon")
      ) {
        // A canonical way may have several tile fragments. Index each, deduplicate after distance testing.
        const first =
          geom.type === "LineString"
            ? geom.coordinates[0]
            : geom.type === "MultiPolygon"
              ? geom.coordinates[0]?.[0]?.[0]
              : geom.coordinates[0]?.[0];
        if (first)
          records.push({ ...props, at: first as Coord, geometry: geom });
      }
      continue;
    }
    if (seen.has(props.id)) continue;
    seen.add(f.properties.id);
    records.push({
      ...(f.properties as CityProperties),
      at: geom.coordinates as Coord,
    });
  }
  return records;
}
export function useCitySensor(map: CityMap | null, enabled: boolean) {
  const worker = useRef<Worker | null>(null),
    log = useRef<DetectionEvent[]>([]),
    seen = useRef(new Set<string>()),
    [counts, setCounts] = useState<Record<string, number>>({}),
    generation = useRef(0),
    last = useRef(-Infinity),
    lastPose = useRef<{
      at: Coord;
      heading: number;
      speed: number;
      record: boolean;
    } | null>(null),
    [reading, setReading] = useState<Detection[]>([]);
  useEffect(() => {
    if (!map || !enabled || !map.getSource(citySource)) return;
    const process = new Worker(
      new URL("./city-sensor.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.current = process;
    process.onmessage = ({
      data,
    }: {
      data: { run: number; reading: Detection[]; record: boolean; t: number };
    }) => {
      // A reset clears the log while the worker may still be sampling the
      // previous drive. Discard its replies before changing counts or the HUD.
      if (data.run !== generation.current) return;
      if (data.record) {
        const start = log.current.length;
        appendDetections(log.current, seen.current, data.reading, data.t);
        const fresh = log.current.slice(start);
        if (fresh.length)
          setCounts((old) => {
            const next = { ...old };
            for (const hit of fresh)
              next[hit.class] = (next[hit.class] ?? 0) + 1;
            return next;
          });
      }
      setReading(data.reading);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      process.postMessage({ type: "index", objects: tileObjects(map, true) });
      // Newly loaded tiles can change detections even for a stationary car.
      lastPose.current = null;
    };
    const sourcedata = (event: MapSourceDataEvent) => {
      if (!cityDataChanged(event)) return;
      clearTimeout(timer);
      timer = setTimeout(refresh, 130);
    };
    map.on("sourcedata", sourcedata);
    refresh();
    return () => {
      clearTimeout(timer);
      map.off("sourcedata", sourcedata);
      process.terminate();
      worker.current = null;
    };
  }, [map, enabled]);
  const sample = useCallback(
    (at: Coord, heading: number, speed: number, t: number, record = true) => {
      const now = performance.now();
      if (!worker.current || now - last.current < 160) return;
      const previous = lastPose.current;
      if (
        previous?.at[0] === at[0] &&
        previous.at[1] === at[1] &&
        previous.heading === heading &&
        previous.speed === speed &&
        previous.record === record
      )
        return;
      last.current = now;
      lastPose.current = { at, heading, speed, record };
      worker.current.postMessage({
        type: "sample",
        at,
        heading,
        speed,
        t,
        record,
        run: generation.current,
      });
    },
    [],
  );
  const reset = useCallback(() => {
    generation.current++;
    log.current = [];
    seen.current.clear();
    last.current = -Infinity;
    lastPose.current = null;
    setReading([]);
    setCounts({});
  }, []);
  return { reading, counts, sample, log, reset };
}

export function useCityModels(
  map: CityMap | null,
  visible: LayerVisibility,
  dark: boolean,
  buildings: boolean,
) {
  useEffect(() => {
    if (!map || !map.getSource(citySource)) return;
    let model:
      ReturnType<typeof import("./city-models").cityModels> | undefined;
    let lastBounds = "";
    let creating = false;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function refresh() {
      if (!map || closed || !map.getSource(citySource)) return;
      const zoom = map.getZoom();
      if (zoom < 16) {
        if (model && zoom < 15.5) {
          map.removeLayer(model.layer.id);
          model = undefined;
        } else model?.set([]);
        return;
      }
      if (!model && !creating) {
        creating = true;
        void import("./city-models")
          .then(({ cityModels }) => {
            if (closed || !map.getSource(citySource) || map.getZoom() < 16)
              return;
            model = cityModels(dark, buildings);
            map.addLayer(model.layer, "city-trees-low");
            refresh();
          })
          .catch(() => {
            model = undefined;
          })
          .finally(() => {
            creating = false;
          });
      }
      if (!model) return;
      const bounds = map.getBounds();
      const center = map.getCenter();
      const objects = tileObjects(map).filter(
        (p) =>
          visible[p.class] &&
          (zoom >= 18 || p.subclass === "tree") &&
          bounds.contains(p.at),
      );
      const nearest = (p: SensorObject) =>
        (p.at[0] - center.lng) ** 2 * 0.55 + (p.at[1] - center.lat) ** 2;
      objects.sort((a, b) => nearest(a) - nearest(b));
      let trees = 0;
      model.set(
        objects
          .filter((object) => object.subclass !== "tree" || trees++ < 3000)
          .slice(0, 4000),
      );
      map.triggerRepaint();
    }
    const queue = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        refresh();
      }, 185);
    };
    const source = (event: MapSourceDataEvent) => {
      if (cityDataChanged(event)) queue();
    };
    map.on("zoom", queue);
    const moved = () => {
      const c = map.getCenter();
      const key = [
        c.lng.toFixed(3),
        c.lat.toFixed(3),
        Math.round(map.getBearing() / 20),
        map.getZoom().toFixed(1),
      ].join(",");
      if (key !== lastBounds) {
        lastBounds = key;
        queue();
      }
    };
    map.on("moveend", moved);
    map.on("sourcedata", source);
    refresh();
    return () => {
      closed = true;
      clearTimeout(timer);
      map.off("zoom", queue);
      map.off("moveend", moved);
      map.off("sourcedata", source);
      if (model && map.getLayer(model.layer.id))
        map.removeLayer(model.layer.id);
    };
  }, [map, visible, dark, buildings]);
}

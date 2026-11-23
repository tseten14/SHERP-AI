import { useEffect, useRef } from "react";
import type { FeatureCollection } from "geojson";
import type { GeoJSONSource, Map } from "maplibre-gl";
import { analysisLayers } from "./map-layers";
import { LngLatBounds } from "maplibre-gl";
import type { Coord } from "./routes";

export const blank: FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};
export function useOverlay(
  map: Map | null,
  data: FeatureCollection,
  id = "analysis",
) {
  useEffect(() => {
    if (!map?.getLayer("paper")) return;
    analysisLayers(map);
    const source = map.getSource<GeoJSONSource>(id);
    source?.setData(data);
  }, [map, data, id]);
  useEffect(
    () => () => {
      (map?.getSource(id) as GeoJSONSource | undefined)?.setData(blank);
    },
    [map, id],
  );
}
export function overview(map: Map | null, points: Coord[]) {
  const bounds = new LngLatBounds();
  points.forEach((p) => bounds.extend(p));
  if (points.length)
    map?.fitBounds(bounds, {
      padding: 65,
      maxZoom: 17,
      pitch: 0,
      duration: 450,
    });
}
export function useAnalysisRequest() {
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  return {
    cancel: () => request.current?.abort(),
    async send(input: object) {
      request.current?.abort();
      const ctrl = new AbortController();
      request.current = ctrl;
      try {
        const res = await fetch("/api/map/analysis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
          signal: ctrl.signal,
        });
        const result = await res.json();
        ctrl.signal.throwIfAborted();
        if (!res.ok) throw Error(result.error);
        return result;
      } catch (error) {
        ctrl.signal.throwIfAborted();
        throw error;
      } finally {
        if (request.current === ctrl) request.current = null;
      }
    },
  };
}
export function failure(e: unknown) {
  if (e instanceof Error)
    return e.name === "AbortError" ? null : e.message;
  return "The map request failed. Try again.";
}

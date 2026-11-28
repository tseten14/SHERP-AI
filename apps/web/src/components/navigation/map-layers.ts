import type { FeatureCollection } from "geojson";
import type { GeoJSONSource, Map as CityMap } from "maplibre-gl";
export const empty: FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};
export function update(
  map: CityMap | null,
  id: string,
  data: FeatureCollection,
) {
  if (!map?.getLayer("paper")) return;
  if (data.features.length && !map.getSource(id)) addOverlay(map, id);
  map.getSource<GeoJSONSource>(id)?.setData(data);
}
export function controls(map: CityMap) {
  if (map.getSource("selected")) return;
  map.addSource("selected", { type: "geojson", data: empty });
  map.addLayer({
    id: "selected-outline",
    type: "line",
    source: "selected",
    paint: { "line-color": "#0c8884", "line-width": 4 },
  });
}
export function analysisLayers(map: CityMap) {
  if (map.getSource("analysis")) return;
  map.addSource("cursor", { type: "geojson", data: empty });
  map.addLayer({
    id: "cursor-dot",
    type: "circle",
    source: "cursor",
    paint: {
      "circle-radius": ["get", "radius"],
      "circle-color": ["get", "color"],
      "circle-stroke-width": 1,
      "circle-stroke-color": "white",
    },
  });
  map.addSource("analysis", { type: "geojson", data: empty });
  map.addLayer({
    id: "analysis-lines",
    type: "line",
    source: "analysis",
    filter: ["==", ["geometry-type"], "LineString"],
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["coalesce", ["get", "width"], 4],
    },
  });
  map.addLayer({
    id: "analysis-points",
    type: "circle",
    source: "analysis",
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-color": ["get", "color"],
      "circle-radius": ["get", "radius"],
      "circle-stroke-width": 1,
      "circle-stroke-color": "#fff",
    },
  });
  map.addLayer({
    id: "analysis-labels",
    type: "symbol",
    source: "analysis",
    filter: ["has", "label"],
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-allow-overlap": true,
    },
    paint: { "text-color": "#fff" },
  });
}
function addOverlay(map: CityMap, id: string) {
  map.addSource(id, {
    type: "geojson",
    data: empty,
    lineMetrics: id === "path",
  });
  if (id === "turn-guide") {
    map.addLayer({
      id: "turn-arrow-casing",
      type: "line",
      source: id,
      filter: ["==", ["get", "kind"], "shaft"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#153928", "line-width": 10 },
    });
    map.addLayer({
      id: "turn-arrow",
      type: "line",
      source: id,
      filter: ["==", ["get", "kind"], "shaft"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#ddfa62", "line-width": 7 },
    });
    map.addLayer({
      id: "turn-tip",
      type: "fill",
      source: id,
      filter: ["==", ["get", "kind"], "tip"],
      paint: { "fill-color": "#ddfa62", "fill-outline-color": "#153928" },
    });
    map.addLayer({
      id: "turn-street",
      type: "symbol",
      source: id,
      filter: ["==", ["get", "kind"], "label"],
      layout: {
        "text-field": ["get", "street"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 16,
        "text-anchor": "left",
        "text-offset": [0.2, 0],
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: {
        "text-color": "#143623",
        "text-halo-color": "#f9ffdf",
        "text-halo-width": 2.5,
      },
    });
    return;
  }
  if (id === "sensed") {
    map.addLayer({
      id: "sensed-ring",
      type: "circle",
      source: id,
      paint: {
        "circle-radius": 9,
        "circle-color": "#eaffc2",
        "circle-opacity": 0.16,
        "circle-stroke-color": "#1c896d",
        "circle-stroke-width": 1.3,
      },
    });
    map.addLayer({
      id: "sensed-label",
      type: "symbol",
      source: id,
      minzoom: 17,
      layout: {
        "text-field": ["get", "label"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
        "text-offset": [0, -1.4],
      },
      paint: {
        "text-color": "#0d4337",
        "text-halo-color": "#fffef6",
        "text-halo-width": 1.3,
      },
    });
    return;
  }
  if (id === "path")
    map.addLayer({
      id: "route-casing",
      type: "line",
      source: id,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#133948", "line-width": 9 },
    });
  if (id === "lab" || id === "imports")
    map.addLayer({
      id: id + "-fill",
      type: "fill",
      source: id,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": "#d3a236", "fill-opacity": 0.36 },
    });
  if (id !== "ends")
    map.addLayer({
      id: id + "-line",
      type: "line",
      source: id,
      filter: ["!=", ["geometry-type"], "Point"],
      paint: {
        "line-color": id === "path" ? "#315ac7" : "#9d5422",
        "line-width": id === "path" ? 6 : 3,
      },
    });
  if (id !== "path")
    map.addLayer({
      id: id + "-point",
      type: "circle",
      source: id,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-color": "#e89436",
        "circle-radius": 6,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#15271e",
      },
    });
}

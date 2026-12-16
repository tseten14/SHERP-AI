"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
  LayerSpecification,
  Map as LibreMap,
} from "maplibre-gl";
import type { FeatureCollection, Geometry, Position } from "geojson";
import { citySource } from "@/components/navigation/city-objects";
import { cityStyle } from "@/components/navigation/style";

const colors = {
  original: "#1484d8",
  observation: "#7928cf",
  changes: "#e18408",
  processed: "#087c66",
};
const changeColors = {
  added: "#008261",
  removed: "#ce3b61",
  modified: "#bd5c16",
};
type LayerId = keyof typeof colors;
const layerIds = Object.keys(colors) as LayerId[];
export type MapLayer = {
  id: LayerId;
  data: FeatureCollection;
  visible: boolean;
};
export type MapSelection = Partial<Record<LayerId, string>>;
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
const isSelected: maplibregl.ExpressionSpecification = [
  "boolean",
  ["feature-state", "selected"],
  false,
];

function overlayLayers(id: LayerId): LayerSpecification[] {
  const color: string | maplibregl.ExpressionSpecification =
    id === "changes"
      ? [
          "match",
          ["get", "change_type"],
          "added",
          changeColors.added,
          "removed",
          changeColors.removed,
          "modified",
          changeColors.modified,
          colors[id],
        ]
      : colors[id];
  return [
    {
      id: `${id}-fill`,
      type: "fill",
      source: id,
      paint: {
        "fill-color": color,
        "fill-opacity": ["case", isSelected, 0.4, 0.25],
      },
    },
    {
      id: `${id}-line`,
      type: "line",
      source: id,
      filter: ["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]],
      paint: {
        "line-color": color,
        "line-width": ["case", isSelected, 6, id === "changes" ? 4 : 2.5],
        "line-opacity": 0.95,
      },
    },
    {
      id: `${id}-point`,
      type: "circle",
      source: id,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-radius": ["case", isSelected, 7, 5],
        "circle-color": color,
        "circle-stroke-width": 1.2,
        "circle-stroke-color": "#fff",
      },
    },
  ];
}
const styledOverlays = layerIds.flatMap(overlayLayers);
const overlayLayerIds = styledOverlays.map(({ id }) => id);

function extend(
  bounds: maplibregl.LngLatBounds,
  positions: Position | Position[] | Position[][] | Position[][][],
) {
  if (typeof positions[0] === "number") {
    const [lng, lat] = positions as Position;
    bounds.extend([lng, lat]);
  } else {
    for (const entry of positions as Position[][]) extend(bounds, entry);
  }
}

function extendGeometry(bounds: maplibregl.LngLatBounds, geometry: Geometry) {
  if (geometry.type === "GeometryCollection")
    geometry.geometries.forEach((item) => extendGeometry(bounds, item));
  else extend(bounds, geometry.coordinates);
}

export default function FeatureMap({
  layers,
  label,
  focus,
  focusRequest,
  selection,
  cityContext,
  onIdentify,
  onProposal,
  onBounds,
}: {
  layers: MapLayer[];
  label: string;
  focus?: Geometry;
  focusRequest?: number;
  selection?: MapSelection;
  cityContext?: boolean;
  onIdentify?: (id: string) => void;
  onProposal?: (id: string) => void;
  onBounds?: (bounds: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rendered, setRendered] = useState(false);
  const awaitingOverlay = useRef(false);
  const applied = useRef(new Map<string, MapLayer>());
  const selected = useRef<MapSelection>({});
  useEffect(() => {
    if (!host.current) return;
    let view: LibreMap;
    try {
      maplibregl.setWorkerUrl("/map-runtime/worker.mjs");
      const style = cityStyle();
      for (const id of layerIds)
        style.sources[id] = { type: "geojson", data: empty };
      style.layers.push(...styledOverlays);
      view = new maplibregl.Map({
        container: host.current,
        style,
        center: [-83.743, 42.281],
        zoom: 13,
        maxZoom: 22,
        fadeDuration: 0,
      });
    } catch {
      queueMicrotask(() => setFailed(true));
      return;
    }
    map.current = view;
    view.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    view.addControl(
      new maplibregl.ScaleControl({ unit: "metric" }),
      "bottom-left",
    );
    // Style initialization precedes remote source readiness. Overlay sources are local.
    function styleReady() {
      if (!layerIds.every((id) => view.getSource(id))) return;
      view.off("styledata", styleReady);
      setReady(true);
    }
    view.on("styledata", styleReady);
    styleReady();
    view.on("render", () => {
      if (
        awaitingOverlay.current &&
        view.queryRenderedFeatures({ layers: overlayLayerIds }).length > 0
      ) {
        awaitingOverlay.current = false;
        setRendered(true);
      }
    });
    const observer = new ResizeObserver(() => view.resize());
    observer.observe(host.current);
    const cache = applied.current;
    return () => {
      observer.disconnect();
      view.remove();
      map.current = null;
      cache.clear();
      selected.current = {};
    };
  }, []);

  useEffect(() => {
    const view = map.current;
    if (!view || !ready || (!onIdentify && !onProposal && !onBounds)) return;
    function moved() {
      const bounds = view!.getBounds();
      onBounds?.(
        [
          Math.max(-180, bounds.getWest()),
          Math.max(-90, bounds.getSouth()),
          Math.min(180, bounds.getEast()),
          Math.min(90, bounds.getNorth()),
        ]
          .map((n) => n.toFixed(7))
          .join(","),
      );
    }
    const click = (event: maplibregl.MapMouseEvent) => {
      if (onProposal) {
        const { x, y } = event.point;
        // A small hit area makes narrow change lines selectable by touch.
        const change = view.queryRenderedFeatures(
          [
            [x - 5, y - 5],
            [x + 5, y + 5],
          ],
          {
            layers: ["changes-fill", "changes-line", "changes-point"],
          },
        )[0];
        if (change?.properties.proposal_id)
          onProposal(String(change.properties.proposal_id));
        return;
      }
      const match = view.queryRenderedFeatures(event.point, {
        layers: ["original-fill", "original-line", "original-point"],
      })[0];
      if (match?.properties.id != null)
        onIdentify?.(String(match.properties.id));
    };
    moved();
    view.on("moveend", moved);
    view.on("click", click);
    return () => {
      view.off("moveend", moved);
      view.off("click", click);
    };
  }, [ready, onIdentify, onProposal, onBounds]);

  useEffect(() => {
    const view = map.current;
    if (!ready || !view || cityContext === undefined) return;
    for (const layer of view.getStyle().layers) {
      const cityMarker =
        (layer.type === "circle" || layer.type === "symbol") &&
        layer.source === citySource;
      if (cityMarker || layer.id === "landmarks") {
        view.setLayoutProperty(
          layer.id,
          "visibility",
          cityContext ? "visible" : "none",
        );
      }
    }
  }, [cityContext, ready]);

  useEffect(() => {
    const view = map.current;
    if (!ready || !view) return;
    let inputsChanged = false;
    let displayChanged = false;
    // ETL steps share one map. Retire the old layer when the next step
    // omits it, including transitions to an empty validation result.
    for (const id of applied.current.keys()) {
      if (layers.some((layer) => layer.id === id)) continue;
      view.getSource<GeoJSONSource>(id)?.setData(empty);
      applied.current.delete(id);
      displayChanged = true;
    }
    for (const layer of layers) {
      const previous = applied.current.get(layer.id);
      if (previous?.data !== layer.data) {
        view.getSource<GeoJSONSource>(layer.id)?.setData(layer.data);
        if (layer.id !== "changes") inputsChanged = true;
        displayChanged = true;
      }
      if (previous?.visible !== layer.visible) {
        for (const style of ["fill", "line", "point"])
          view.setLayoutProperty(
            `${layer.id}-${style}`,
            "visibility",
            layer.visible ? "visible" : "none",
          );
        displayChanged = true;
      }
      applied.current.set(layer.id, layer);
    }
    if (displayChanged) {
      awaitingOverlay.current = layers.some(
        ({ visible, data }) => visible && data.features.length > 0,
      );
      if (awaitingOverlay.current) view.triggerRepaint();
    }
    if (inputsChanged) {
      const bounds = new maplibregl.LngLatBounds();
      for (const layer of layers) {
        for (const feature of layer.data.features)
          extendGeometry(bounds, feature.geometry);
      }
      if (!bounds.isEmpty())
        view.fitBounds(bounds, { padding: 44, maxZoom: 20, duration: 0 });
    }
  }, [layers, ready]);

  useEffect(() => {
    const view = map.current;
    if (!ready || !view) return;
    for (const layer of layerIds) {
      const previous = selected.current[layer];
      const next = selection?.[layer];
      if (previous === next) continue;
      if (previous !== undefined) {
        view.removeFeatureState({ source: layer, id: previous }, "selected");
      }
      if (next !== undefined) {
        view.setFeatureState({ source: layer, id: next }, { selected: true });
      }
    }
    selected.current = selection ?? {};
  }, [ready, selection]);

  useEffect(() => {
    const view = map.current;
    if (!ready || !focus || !view) return;
    const bounds = new maplibregl.LngLatBounds();
    extendGeometry(bounds, focus);
    if (!bounds.isEmpty())
      view.fitBounds(bounds, { maxZoom: 20, padding: 48, duration: 0 });
  }, [focus, focusRequest, ready]);

  return (
    <div className="mapping-map-frame">
      <div
        className="mapping-canvas"
        ref={host}
        role="region"
        aria-label={label}
        data-overlay-rendered={rendered}
      />
      {failed && (
        <p className="mapping-map-warning" role="alert">
          WebGL is unavailable. Feature details remain available below.
        </p>
      )}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as ml from "maplibre-gl";
import type { Feature, FeatureCollection, LineString } from "geojson";
import { propertyIndex } from "./filters";
import { cityStyle } from "@/components/navigation/style";
import {
  currency,
  cityBounds,
  defaultBounds,
  collection,
  downtown,
  layers,
  workspacePlaces,
  type Bounds,
  type Detail,
  type Layer,
  type LayerData,
  type Property,
  type TourPoint,
} from "./model";

export type View = "2D" | "3D" | "Property" | "Aerial";
const layerKeys = Object.keys(layers) as Layer[];
const pickLayers = [
  "re-points",
  "re-building-3d",
  "re-building-fill",
  "re-parcels-fill",
];
const empty = collection();
function canvasStyle(): ml.StyleSpecification {
  const style = cityStyle();
  style.layers = style.layers.filter((layer) =>
    [
      "paper",
      "landcover",
      "landuse",
      "park",
      "water",
      "waterway",
      "road-case",
      "roads",
      "names",
      "places",
      "landmarks",
    ].includes(layer.id),
  );
  style.sources = {
    city: style.sources.city,
    terrain: {
      type: "raster-dem",
      tiles: [location.origin + "/api/realworld/tiles/dem/{z}/{x}/{y}"],
      minzoom: 8,
      maxzoom: 15,
      tileSize: 256,
      encoding: "terrarium",
      attribution: "Elevation · AWS Open Data terrain tiles",
    },
  };
  const paper = style.layers.find((layer) => layer.id === "paper");
  if (paper?.type === "background")
    paper.paint = { "background-color": "#e8eadf" };
  style.light = {
    anchor: "viewport",
    color: "#fff8e9",
    intensity: 0.48,
    position: [1.4, 215, 39],
  };
  return style;
}
function register(map: ml.Map) {
  for (const key of layerKeys)
    map.addSource("re-" + key, {
      type: "geojson",
      data: empty,
      maxzoom: 17,
      tolerance: 0.3,
      attribution:
        key === "transit"
          ? "SHERP-AI archive · © OpenStreetMap contributors"
          : "City of Ann Arbor public GIS",
    });
  for (const key of layerKeys.filter(
    (key) => key !== "buildings" && key !== "permits",
  )) {
    const source = "re-" + key,
      color = layers[key].color;
    if (key === "transit") {
      map.addLayer(
        {
          id: source + "-circle",
          source,
          type: "circle",
          paint: {
            "circle-radius": 4,
            "circle-color": color,
            "circle-stroke-width": 1.5,
            "circle-stroke-color": "#fff",
          },
        },
        "names",
      );
    } else {
      if (key !== "cycling")
        map.addLayer(
          {
            id: source + "-fill",
            source,
            type: "fill",
            paint: {
              "fill-color": color,
              "fill-opacity": key === "parcels" ? 0.035 : 0.18,
            },
          },
          "names",
        );
      map.addLayer(
        {
          id: source + "-line",
          source,
          type: "line",
          paint: {
            "line-color": color,
            "line-width": key === "cycling" ? 2 : 1,
            "line-opacity": 0.72,
          },
        },
        "names",
      );
    }
  }
  map.addSource("re-selected", { type: "geojson", data: empty });
  map.addSource("re-route", { type: "geojson", data: empty });
  map.addSource("re-records", { type: "geojson", data: empty });
  map.addSource("re-district-labels", {
    type: "geojson",
    data: collection(
      workspacePlaces.map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: p.coordinate },
        properties: { name: p.name },
      })),
    ),
  });
  map.addLayer(
    {
      id: "re-selected-fill",
      source: "re-selected",
      type: "fill",
      filter: ["==", ["get", "role"], "parcel"],
      paint: { "fill-color": "#e9ad57", "fill-opacity": 0.22 },
    },
    "names",
  );
  map.addLayer(
    {
      id: "re-selected-line",
      source: "re-selected",
      type: "line",
      filter: ["==", ["get", "role"], "parcel"],
      paint: {
        "line-color": "#b26418",
        "line-width": 3,
        "line-dasharray": [2, 1],
      },
    },
    "names",
  );
  map.addLayer(
    {
      id: "re-building-shadow",
      type: "fill",
      source: "re-buildings",
      paint: {
        "fill-color": "#273931",
        "fill-opacity": 0.16,
        "fill-translate": [
          "interpolate",
          ["linear"],
          ["zoom"],
          13,
          ["literal", [1, 1]],
          18,
          ["literal", [9, 7]],
          20,
          ["literal", [25, 19]],
        ],
      },
    },
    "names",
  );
  map.addLayer(
    {
      id: "re-building-fill",
      source: "re-buildings",
      type: "fill",
      paint: {
        "fill-color": "#899897",
        "fill-opacity": 0.6,
        "fill-outline-color": "#617677",
      },
    },
    "names",
  );
  map.addLayer(
    {
      id: "re-building-3d",
      source: "re-buildings",
      type: "fill-extrusion",
      filter: [">", ["coalesce", ["get", "height"], 0], 0],
      paint: {
        "fill-extrusion-height": ["get", "height"],
        "fill-extrusion-color": [
          "step",
          ["get", "height"],
          "#bbb6ab",
          4,
          "#e1d2bc",
          6,
          "#c5cfd4",
          8,
          "#e6d5c4",
          11,
          "#d6b3a2",
          17,
          "#c4ced2",
          30,
          "#a5bcc9",
        ],
        "fill-extrusion-opacity": 1,
        "fill-extrusion-vertical-gradient": true,
      },
    },
    "names",
  );
  map.addLayer({
    id: "re-selected-building",
    source: "re-selected",
    type: "line",
    filter: ["==", ["get", "role"], "building"],
    paint: { "line-color": "#006658", "line-width": 3 },
  });
  map.addLayer({
    id: "re-hover",
    source: "re-buildings",
    type: "line",
    filter: ["==", ["get", "id"], ""],
    paint: { "line-color": "#007467", "line-width": 2.5 },
  });
  map.addLayer({
    id: "re-route-line",
    source: "re-route",
    type: "line",
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#2879a6", "line-width": 4, "line-opacity": 0.9 },
  });
  map.addLayer({
    id: "re-districts",
    source: "re-district-labels",
    type: "symbol",
    minzoom: 11,
    maxzoom: 17,
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-offset": [0, 0.4],
    },
    paint: {
      "text-color": "#40564d",
      "text-halo-color": "#f7faf5",
      "text-halo-width": 1.7,
    },
  });
  map.addLayer({
    id: "re-points",
    source: "re-records",
    type: "circle",
    paint: {
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        12,
        ["case", ["boolean", ["get", "selected"], false], 8, 2],
        16,
        ["case", ["boolean", ["get", "selected"], false], 8, 5],
      ],
      "circle-color": [
        "case",
        ["boolean", ["get", "selected"], false],
        "#db994e",
        ["has", "priceWeight"],
        [
          "interpolate",
          ["linear"],
          ["to-number", ["get", "priceWeight"]],
          0,
          "#689abe",
          1,
          "#552368",
        ],
        ["boolean", ["get", "listed"], false],
        "#276d83",
        "#00675d",
      ],
      "circle-stroke-color": "#f8faf5",
      "circle-stroke-width": 1.4,
    },
  });
}
function rect(map: ml.Map): Bounds {
  const c = map.getCenter(),
    b = map.getBounds();
  const x = Math.min(0.019, Math.max(0.003, (b.getEast() - b.getWest()) / 2));
  const y = Math.min(
    0.014,
    Math.max(0.0025, (b.getNorth() - b.getSouth()) / 2),
  );
  const snap = (n: number) => Math.round(n * 10000) / 10000;
  return [
    Math.max(cityBounds[0], snap(c.lng - x)),
    Math.max(cityBounds[1], snap(c.lat - y)),
    Math.min(cityBounds[2], snap(c.lng + x)),
    Math.min(cityBounds[3], snap(c.lat + y)),
  ];
}
const setData = (m: ml.Map, key: string, data: FeatureCollection) =>
  m.getSource<ml.GeoJSONSource>(key)?.setData(data);
const visibility = (m: ml.Map, id: string, value: boolean) => {
  if (m.getLayer(id))
    m.setLayoutProperty(id, "visibility", value ? "visible" : "none");
};

type Props = {
  inert: boolean;
  active: boolean;
  view: View;
  terrain: boolean;
  layerData: Partial<Record<Layer, LayerData>>;
  visible: Set<Layer>;
  records: Property[];
  tourMap?: TourPoint[];
  market: { kind: "sale" | "rent"; min: number; max: number } | null;
  detail: Detail | null;
  route: Feature<LineString> | null;
  selected: string | null;
  onBounds: (b: Bounds) => void;
  onPick: (id: string) => void;
  onReady: () => void;
  onExit: (from: ml.CameraOptions) => void;
  command: {
    action:
      "reset" | "orbit-left" | "orbit-right" | "return" | "place" | "exterior";
    coordinate?: [number, number];
    camera?: ml.CameraOptions;
  } | null;
};
export default function EstateMap(props: Props) {
  const container = useRef<HTMLDivElement>(null),
    ref = useRef<ml.Map | null>(null),
    current = useRef(props),
    readyRef = useRef(false);
  const lookup = useMemo(() => propertyIndex(props.records), [props.records]);
  const directory = useMemo(
    () => new Map(props.tourMap?.map((item) => [item.buildingId, item])),
    [props.tourMap],
  );
  const tours = useRef(directory);
  const index = useRef(lookup);
  const previousView = useRef<View | null>(null);
  const loadedLayers = useRef(new Map<Layer, FeatureCollection>());
  const [ready, setReady] = useState(false),
    [error, setError] = useState(false),
    [tip, setTip] = useState<{
      x: number;
      y: number;
      title: string;
      sub: string;
    } | null>(null);
  useEffect(() => {
    current.current = props;
    tours.current = directory;
    index.current = lookup;
  }, [props, lookup, directory]);
  useEffect(() => {
    if (!container.current) return;
    let map: ml.Map;
    try {
      ml.setWorkerUrl("/map-runtime/worker.mjs");
      map = new ml.Map({
        container: container.current,
        style: canvasStyle(),
        center: downtown,
        zoom: 15.3,
        maxZoom: 20,
        minZoom: 11,
        pitch: 49,
        maxPitch: 68,
        maxBounds: [
          [cityBounds[0] - 0.008, cityBounds[1] - 0.008],
          [cityBounds[2] + 0.008, cityBounds[3] + 0.008],
        ],
        attributionControl: { compact: true },
        canvasContextAttributes: { antialias: true },
      });
    } catch {
      queueMicrotask(() => {
        setError(true);
        current.current.onBounds(defaultBounds);
      });
      return;
    }
    ref.current = map;
    // Camera bounds are available before tiles load. Avoid querying an
    // arbitrary rectangle first and reordering the list when the map loads.
    const initial = rect(map);
    queueMicrotask(() => {
      if (ref.current === map)
        current.current.onBounds(
          initial[0] < initial[2] && initial[1] < initial[3]
            ? initial
            : defaultBounds,
        );
    });
    map
      .getCanvas()
      .setAttribute("aria-label", "Interactive Ann Arbor property map");
    map.addControl(
      new ml.NavigationControl({ visualizePitch: true }),
      "bottom-right",
    );
    map.addControl(
      new ml.ScaleControl({ unit: "imperial", maxWidth: 96 }),
      "bottom-left",
    );
    const motion = () => {
      if (current.current.active && readyRef.current) {
        const b = rect(map);
        if (b[0] < b[2] && b[1] < b[3]) current.current.onBounds(b);
      }
    };
    map.once("load", () => {
      register(map);
      readyRef.current = true;
      setReady(true);
      current.current.onReady();
      motion();
    });
    map.on("moveend", motion);
    function propertyFor(hit: ml.MapGeoJSONFeature) {
      return index.current(
        hit.properties.id,
        hit.properties.parcelId ?? hit.properties.pin,
      );
    }
    map.on("click", (e) => {
      if (!readyRef.current) return;
      const hit = map.queryRenderedFeatures(e.point, { layers: pickLayers })[0];
      if (hit && typeof hit.properties.id === "string")
        current.current.onPick(
          tours.current.get(hit.properties.id)?.id ??
            propertyFor(hit)?.id ??
            hit.properties.id,
        );
    });
    let highlighted = "";
    map.on("mousemove", (e) => {
      if (!readyRef.current) return;
      const hit = map.queryRenderedFeatures(e.point, { layers: pickLayers })[0];
      const id = hit?.properties.id ?? "";
      map.getCanvas().style.cursor = id ? "pointer" : "";
      const footprint =
        hit?.layer.id === "re-points"
          ? (map.queryRenderedFeatures(e.point, {
              layers: ["re-building-3d", "re-building-fill"],
            })[0]?.properties.id ?? "")
          : id;
      if (footprint !== highlighted) {
        highlighted = footprint;
        map.setFilter("re-hover", ["==", ["get", "id"], footprint]);
      }
      if (hit && id) {
        const record = propertyFor(hit);
        const listing = record?.listing;
        const price = listing?.price != null ? currency(listing.price) : null;
        setTip({
          x: e.point.x,
          y: e.point.y,
          title:
            tours.current.get(id)?.name ||
            record?.address ||
            record?.name ||
            hit.properties.name ||
            "Mapped property",
          sub: [record?.category, price, listing?.status, "Select to explore"]
            .filter(Boolean)
            .join(" · "),
        });
      } else setTip(null);
    });
    map.getCanvas().addEventListener("mouseleave", () => {
      setTip(null);
      if (readyRef.current)
        map.setFilter("re-hover", ["==", ["get", "id"], ""]);
      highlighted = "";
    });
    const resize = new ResizeObserver(() => {
      if (current.current.active) map.resize();
    });
    resize.observe(container.current);
    return () => {
      resize.disconnect();
      readyRef.current = false;
      ref.current = null;
      map.remove();
    };
  }, []);
  useEffect(() => {
    if (props.active) ref.current?.resize();
    else ref.current?.stop();
  }, [props.active]);
  useEffect(() => {
    const map = ref.current;
    if (!map || !ready) return;
    for (const key of layerKeys) {
      const next = props.visible.has(key)
        ? (props.layerData[key]?.data ?? empty)
        : empty;
      if (loadedLayers.current.get(key) !== next) {
        setData(map, "re-" + key, next);
        loadedLayers.current.set(key, next);
      }
    }
    visibility(
      map,
      "re-building-3d",
      props.visible.has("buildings") &&
        (props.view === "3D" || props.view === "Property"),
    );
    visibility(
      map,
      "re-building-fill",
      props.visible.has("buildings") && props.view !== "Aerial",
    );
    visibility(
      map,
      "re-building-shadow",
      props.visible.has("buildings") &&
        (props.view === "3D" || props.view === "Property"),
    );
    if (props.view === "Aerial" && !map.getSource("orthophoto")) {
      map.addSource("orthophoto", {
        type: "image",
        url: "/realworld/ann-arbor-naip-2024.webp",
        coordinates: [
          [-83.767, 42.294],
          [-83.721, 42.294],
          [-83.721, 42.26],
          [-83.767, 42.26],
        ],
      });
      map.addLayer(
        {
          id: "re-aerial",
          type: "raster",
          source: "orthophoto",
          paint: { "raster-opacity": 0.96 },
        },
        "road-case",
      );
    }
    visibility(map, "re-aerial", props.view === "Aerial");
    visibility(map, "re-districts", props.view !== "Property");
    const useTerrain =
      props.terrain && (props.view === "3D" || props.view === "Property");
    if (Boolean(map.getTerrain()) !== useTerrain)
      map.setTerrain(
        useTerrain ? { source: "terrain", exaggeration: 1 } : null,
      );
    map.setPaintProperty(
      "roads",
      "line-opacity",
      props.view === "Aerial" ? 0.38 : 1,
    );
  }, [props.layerData, props.visible, props.view, props.terrain, ready]);
  useEffect(() => {
    const map = ref.current;
    if (!map || !ready) return;
    if (props.tourMap) {
      setData(
        map,
        "re-records",
        collection(
          props.tourMap.map((p) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: p.coordinate },
            properties: {
              id: p.id,
              name: p.name,
              selected: props.selected === p.id,
            },
          })),
        ),
      );
      return;
    }
    setData(
      map,
      "re-records",
      collection(
        props.records.map((p) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: p.coordinate },
          properties: {
            id: p.id,
            listed: p.listing?.status === "active",
            selected: p.id === props.selected,
            ...(props.market &&
              p.listing?.kind === props.market.kind &&
              p.listing.status === "active" &&
              p.listing.price !== null && {
                priceWeight:
                  props.market.min === props.market.max
                    ? 0.5
                    : (p.listing.price - props.market.min) /
                      (props.market.max - props.market.min),
              }),
          },
        })),
      ),
    );
  }, [props.records, props.tourMap, props.market, props.selected, ready]);
  useEffect(() => {
    const map = ref.current;
    if (!map || !ready) return;
    const features: Feature[] = [];
    if (props.detail?.parcel)
      features.push({ ...props.detail.parcel, properties: { role: "parcel" } });
    for (const b of props.detail?.buildings ?? [])
      features.push({ ...b, properties: { role: "building" } });
    setData(map, "re-selected", collection(features));
  }, [props.detail, ready]);
  useEffect(() => {
    const map = ref.current;
    if (!map || !ready) return;
    setData(map, "re-route", props.route ? collection([props.route]) : empty);
  }, [props.route, ready]);
  const view = props.view,
    selected = props.detail?.property;
  useEffect(() => {
    const map = ref.current;
    if (!map || !ready) return;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 900;
    const pitch =
      view === "2D" || view === "Aerial" ? 0 : view === "Property" ? 58 : 49;
    if (view === "Property" && selected) {
      if (previousView.current !== "Property")
        current.current.onExit({
          center: map.getCenter(),
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
        });
      previousView.current = view;
      map.easeTo({ center: selected.coordinate, zoom: 18.4, pitch, duration });
    } else if (previousView.current !== view) {
      previousView.current = view;
      map.easeTo({ pitch, duration });
    }
  }, [view, selected, ready]);
  useEffect(() => {
    const m = ref.current,
      c = props.command;
    if (!m || !ready || !c) return;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 750;
    if (c.action === "reset")
      m.easeTo({ center: downtown, zoom: 15.3, bearing: 0, duration });
    if (c.action === "return" && c.camera) m.easeTo({ ...c.camera, duration });
    if ((c.action === "place" || c.action === "exterior") && c.coordinate)
      m.easeTo({
        center: c.coordinate,
        zoom: c.action === "exterior" ? 18.4 : 15.8,
        ...(c.action === "exterior" && { pitch: 58 }),
        duration,
      });
    if (c.action === "orbit-left" || c.action === "orbit-right")
      m.easeTo({
        bearing: m.getBearing() + (c.action === "orbit-left" ? -35 : 35),
        duration,
      });
  }, [props.command, ready]);
  return (
    <div className="re-map-surface" inert={props.inert}>
      <div ref={container} className="re-map-canvas" data-map-ready={ready} />
      {error && (
        <p className="re-map-error" role="status">
          The map needs WebGL. Property search and records are still available.
        </p>
      )}
      {tip && (
        <div
          className="re-map-tip"
          style={{ left: tip.x, top: tip.y }}
          aria-hidden="true"
        >
          <strong>{tip.title}</strong>
          <span>{tip.sub}</span>
        </div>
      )}
    </div>
  );
}

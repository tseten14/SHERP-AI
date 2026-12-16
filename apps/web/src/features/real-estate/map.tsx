"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as ml from "maplibre-gl";
import type { Feature, FeatureCollection, LineString } from "geojson";
import { propertyIndex } from "./filters";
import {
  applyBasemap,
  exploreStyle,
  setRelief,
} from "@/components/navigation/explore-style";
import { cityIcons, cityLayerIds } from "@/components/navigation/city-objects";
import { exploreBadges } from "@/components/navigation/explore-icons";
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
  "re-clusters",
  "re-labels",
  "re-points",
  "re-building-3d",
  "re-building-fill",
  "re-parcels-fill",
];
const empty = collection();
function canvasStyle(): ml.StyleSpecification {
  const style = exploreStyle();
  // Keep Explore's streets, landscape, typography and light. Only the City
  // survey may supply real estate walls. Never stack OSM guesses on top.
  const context = new Set([
    ...cityLayerIds.ground,
    "city-wood",
    "city-parking",
    "grove",
  ]);
  for (const layer of style.layers) {
    if (
      (layer.id.startsWith("city-") && !context.has(layer.id)) ||
      [
        "building-footprints",
        "buildings",
        "wing-footprints",
        "campus-names",
        "wings",
      ].includes(layer.id)
    )
      layer.layout = { ...layer.layout, visibility: "none" };
  }
  style.sources.terrain = {
    type: "raster-dem",
    tiles: [location.origin + "/api/realworld/tiles/dem/{z}/{x}/{y}"],
    minzoom: 8,
    maxzoom: 15,
    tileSize: 256,
    encoding: "terrarium",
    attribution: "Elevation · AWS Open Data terrain tiles",
  };
  return style;
}
function register(map: ml.Map) {
  cityIcons(map);
  exploreBadges(map);
  setRelief(map, "Light", false, 0, true, false);
  for (const key of layerKeys)
    map.addSource("re-" + key, {
      type: "geojson",
      data: empty,
      ...(key === "buildings" && { promoteId: "id" }),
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
  map.addSource("re-records", {
    type: "geojson",
    data: empty,
    cluster: true,
    clusterMaxZoom: 14,
    clusterRadius: 38,
  });
  map.addLayer({
    id: "re-clusters",
    type: "circle",
    source: "re-records",
    filter: ["has", "point_count"],
    paint: {
      "circle-color": "#184e67",
      "circle-radius": ["step", ["get", "point_count"], 15, 100, 19, 1000, 23],
      "circle-stroke-width": 2,
      "circle-stroke-color": "#ffffff",
    },
  });
  map.addLayer({
    id: "re-count",
    type: "symbol",
    source: "re-records",
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-allow-overlap": true,
    },
    paint: { "text-color": "#ffffff" },
  });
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
  for (const [low, high, offset] of [
    [0, 12, 5],
    [12, 26, 10],
    [26, 10000, 18],
  ])
    map.addLayer(
      {
        id: "re-building-shadow-" + low,
        filter: [
          "all",
          [">=", ["get", "height"], low],
          ["<", ["get", "height"], high],
        ],
        type: "fill",
        source: "re-buildings",
        paint: {
          "fill-color": "#273931",
          "fill-opacity": 0.16,
          "fill-translate-anchor": "map",
          "fill-translate": [
            "interpolate",
            ["exponential", 2],
            ["zoom"],
            14,
            ["literal", [offset * 0.25, offset * 0.13]],
            20,
            ["literal", [offset * 16, offset * 8.32]],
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
        "fill-color": [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          "#49afcf",
          "#b7c9dc",
        ],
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
          "case",
          ["boolean", ["feature-state", "selected"], false],
          "#4398bd",
          ["boolean", ["feature-state", "hover"], false],
          "#8fd3ed",
          [
            "interpolate",
            ["linear"],
            ["get", "height"],
            3,
            "#f5f5fa",
            16,
            "#e4e9f1",
            45,
            "#b1c7df",
          ],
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
    maxzoom: 15,
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-offset": [0, 1.15],
    },
    paint: {
      "text-color": "#40564d",
      "text-halo-color": "#f7faf5",
      "text-halo-width": 1.7,
    },
  });
  map.addLayer({
    id: "re-points",
    filter: ["!", ["has", "point_count"]],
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
  map.addLayer({
    id: "re-labels",
    type: "symbol",
    source: "re-records",
    minzoom: 14,
    filter: ["!", ["has", "point_count"]],
    layout: {
      "text-field": [
        "step",
        ["zoom"],
        ["get", "offer"],
        16,
        ["get", "label"],
        18,
        ["get", "full"],
      ],
      "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11, 18, 14],
      "symbol-sort-key": [
        "case",
        ["==", ["get", "selected"], true],
        0,
        ["==", ["get", "listed"], true],
        1,
        2,
      ],
      "text-variable-anchor": ["bottom", "top", "left", "right"],
      "text-radial-offset": 0.8,
      "text-padding": 5,
      "text-max-width": 13,
    },
    paint: {
      "text-color": "#123d56",
      "text-halo-color": "#ffffff",
      "text-halo-width": 2,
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
  const lastPitch = useRef(49);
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
        maxPitch: 80,
        maxTileCacheZoomLevels: 8,
        cancelPendingTileRequestsWhileZooming: false,
        fadeDuration: 0,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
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
    if (["localhost", "127.0.0.1"].includes(location.hostname))
      window.dispatchEvent(
        new CustomEvent("estate-map-benchmark", { detail: { map } }),
      );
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
      if (
        current.current.active &&
        !current.current.inert &&
        readyRef.current
      ) {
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
      if (hit?.layer.id === "re-clusters" && hit.geometry.type === "Point") {
        const point = hit.geometry.coordinates as [number, number];
        const source = map.getSource<ml.GeoJSONSource>("re-records");
        void source
          ?.getClusterExpansionZoom(hit.properties.cluster_id)
          .then((zoom) => {
            if (ref.current === map && source === map.getSource("re-records"))
              map.easeTo({ center: point, zoom, duration: 280 });
          })
          .catch(() => {}); // A new viewport may have replaced this cluster.
        return;
      }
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
      const hits = map.queryRenderedFeatures(e.point, { layers: pickLayers });
      const hit = hits[0];
      const id = hit?.properties.id ?? "";
      map.getCanvas().style.cursor =
        id || hit?.properties.cluster ? "pointer" : "";
      const footprint =
        hits.find(
          (f) =>
            f.layer.id === "re-building-fill" ||
            f.layer.id === "re-building-3d",
        )?.properties.id ?? "";
      if (footprint !== highlighted) {
        if (highlighted)
          map.removeFeatureState(
            { source: "re-buildings", id: highlighted },
            "hover",
          );
        if (footprint)
          map.setFeatureState(
            { source: "re-buildings", id: footprint },
            { hover: true },
          );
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
      if (highlighted)
        map.removeFeatureState(
          { source: "re-buildings", id: highlighted },
          "hover",
        );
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
    for (const low of [0, 12, 26])
      visibility(
        map,
        "re-building-shadow-" + low,
        props.visible.has("buildings") &&
          (props.view === "3D" || props.view === "Property"),
      );
    visibility(map, "re-districts", props.view !== "Property");
    const useTerrain =
      props.terrain && (props.view === "3D" || props.view === "Property");
    if (Boolean(map.getTerrain()) !== useTerrain)
      map.setTerrain(
        useTerrain ? { source: "terrain", exaggeration: 1 } : null,
      );
  }, [props.layerData, props.visible, props.view, props.terrain, ready]);
  const aerial = props.view === "Aerial";
  useEffect(() => {
    if (ready && ref.current)
      applyBasemap(ref.current, aerial ? "Satellite" : "Light");
  }, [ready, aerial]);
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
              label: p.name,
              full: p.name,
              offer: "",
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
        props.records.map((p): Feature => {
          const listing = p.listing;
          const offer = listing
            ? [
                listing.status === "active" && listing.price !== null
                  ? currency(listing.price) +
                    (listing.kind === "rent" ? "/mo" : "")
                  : "",
                listing.status === "active"
                  ? listing.kind === "sale"
                    ? "For sale"
                    : "For rent"
                  : listing.status,
              ]
                .filter(Boolean)
                .join(" · ")
            : "";
          return {
            type: "Feature",
            geometry: { type: "Point", coordinates: p.coordinate },
            properties: {
              id: p.id,
              offer,
              label: offer || p.name || "",
              full: [p.name || p.address, offer].filter(Boolean).join("\n"),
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
          };
        }),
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
    const ids = props.detail?.buildings.map((b) => b.properties.id) ?? [];
    for (const id of ids)
      map.setFeatureState({ source: "re-buildings", id }, { selected: true });
    return () => {
      if (ref.current === map)
        for (const id of ids)
          map.removeFeatureState({ source: "re-buildings", id }, "selected");
    };
  }, [props.detail, ready]);
  useEffect(() => {
    const map = ref.current;
    if (!map || !ready) return;
    setData(map, "re-route", props.route ? collection([props.route]) : empty);
  }, [props.route, ready]);
  const view = props.view,
    selected = props.detail?.property.id;
  const x = props.detail?.property.coordinate[0],
    y = props.detail?.property.coordinate[1];
  useEffect(() => {
    const map = ref.current;
    if (!map || !ready) return;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 420;
    if (previousView.current === "3D" && view !== "3D")
      lastPitch.current = map.getPitch();
    const pitch =
      view === "2D" || view === "Aerial"
        ? 0
        : view === "Property"
          ? 58
          : lastPitch.current;
    if (view === "Property") {
      if (!selected || x === undefined || y === undefined) return;
      if (previousView.current !== "Property")
        current.current.onExit({
          center: map.getCenter(),
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
        });
      previousView.current = view;
      map.flyTo({
        center: [x, y],
        zoom: 18.4,
        pitch,
        duration: duration ? 700 : 0,
        curve: 1.18,
      });
    } else if (previousView.current !== view) {
      previousView.current = view;
      map.easeTo({ pitch, duration });
    }
  }, [view, selected, x, y, ready]);
  useEffect(() => {
    const m = ref.current,
      c = props.command;
    if (!m || !ready || !c) return;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 380;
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

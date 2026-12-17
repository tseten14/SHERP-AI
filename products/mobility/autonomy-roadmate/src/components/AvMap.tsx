import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { AvRoute, LatLng } from "@/lib/av";

export type Layer = "confidence" | "freshness";
export type Basemap = "streets" | "night" | "satellite";
const TILES: Record<Basemap, { url: string; attribution: string; className: string }> = {
  streets: {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "© OpenStreetMap · routing OSRM",
    className: "",
  },
  night: {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "© OpenStreetMap · routing OSRM",
    className: "tiles-light",
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Imagery © Esri · routing OSRM",
    className: "tiles-light",
  },
};
const css = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
// Leaflet treats strings as HTML. Provider and saved route names are plain text.
const caption = (text: string) => {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
};
const confidenceColor = (value: number) =>
  value >= 0.85 ? "--conf-high" : value >= 0.6 ? "--conf-mid" : "--conf-low";
const freshnessColor = (hours: number) =>
  hours <= 24 ? "--conf-high" : hours <= 96 ? "--conf-mid" : "--conf-low";

export default function AvMap({
  routes,
  pair,
  selectedId,
  layer,
  showHazards,
  from,
  to,
  onSelectRoute,
  onSelectSegment,
  reports,
  picking,
  onPick,
  focusPoint,
  recenter,
  basemap = "streets",
}: {
  routes: AvRoute[];
  pair: { left: string; right: string } | null;
  selectedId: string | null;
  layer: Layer;
  showHazards: boolean;
  from: LatLng;
  to: LatLng;
  onSelectRoute: (id: string) => void;
  onSelectSegment: (id: string) => void;
  reports: { id: string; kind: string; detail: string; latitude: number; longitude: number }[];
  picking: boolean;
  onPick: (point: LatLng) => void;
  focusPoint: LatLng | null;
  recenter: number;
  basemap?: Basemap;
}) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const lastFrame = useRef<{ from: LatLng; to: LatLng; key: string } | null>(null);
  const initialCenter = useRef(from);
  const routeLayers = useRef(new Map<string, L.LayerGroup>());
  const endpointGroup = useRef<L.LayerGroup | null>(null);
  const reportGroup = useRef<L.LayerGroup | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const picker = useRef({ picking, onPick });
  picker.current = { picking, onPick };

  useEffect(() => {
    if (!element.current || map.current) return;
    const layers = routeLayers.current;
    const instance = L.map(element.current, { zoomControl: false, preferCanvas: false }).setView(
      initialCenter.current,
      13,
    );
    map.current = instance;
    L.control.zoom({ position: "bottomright" }).addTo(instance);
    tiles.current = L.tileLayer(TILES.streets.url, {
      maxZoom: 19,
      attribution: TILES.streets.attribution,
      updateWhenIdle: true,
      keepBuffer: 3,
    }).addTo(instance);
    endpointGroup.current = L.layerGroup().addTo(instance);
    reportGroup.current = L.layerGroup().addTo(instance);
    instance.on("click", (event: L.LeafletMouseEvent) => {
      if (picker.current.picking) picker.current.onPick([event.latlng.lat, event.latlng.lng]);
    });
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      instance.remove();
      map.current = null;
      layers.clear();
      lastFrame.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = tiles.current,
      instance = map.current;
    if (!layer || !instance) return;
    const tile = TILES[basemap];
    instance.attributionControl.removeAttribution(layer.getAttribution?.() ?? "");
    layer.setUrl(tile.url);
    layer.options.attribution = tile.attribution;
    instance.attributionControl.addAttribution(tile.attribution);
    element.current?.setAttribute("data-basemap", basemap);
  }, [basemap]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const activeIds = new Set(routes.map((route) => route.id));
    routeLayers.current.forEach((group, id) => {
      if (!activeIds.has(id)) {
        group.remove();
        routeLayers.current.delete(id);
      }
    });
    // Draw the dashed comparison last so shared stretches show both choices.
    const visible = pair
      ? [pair.left, pair.right].flatMap((id) => routes.filter((r) => r.id === id))
      : routes;
    if (pair) routeLayers.current.forEach((group) => group.remove());
    visible.forEach((route) => {
      routeLayers.current.get(route.id)?.remove();
      const group = L.layerGroup();
      const selected = route.id === selectedId;
      if (pair) {
        const first = route.id === pair.left;
        if (first)
          L.polyline(route.coords, {
            color: "white",
            weight: 12,
            opacity: 0.9,
            interactive: false,
          }).addTo(group);
        L.polyline(route.coords, {
          className: "route-path choice-path",
          color: css(first ? "--choice-left" : "--choice-right"),
          weight: first ? 8 : 5,
          ...(first ? {} : { dashArray: "11 7" }),
        })
          .bindTooltip(
            caption(`Route ${route.id} · ${(route.modeledEtaMin ?? route.etaMin).toFixed(1)} min`),
            { sticky: true },
          )
          .on("click", () => onSelectRoute(route.id))
          .addTo(group);
      } else if (!selected) {
        L.polyline(route.coords, {
          className: "route-halo",
          color: css("--route-halo"),
          weight: 9,
          opacity: route.excluded ? 0.2 : 0.92,
        }).addTo(group);
        const line = L.polyline(route.coords, {
          className: "route-path route-path-muted",
          color: css("--route-muted"),
          weight: 4.5,
          opacity: route.excluded ? 0.28 : 0.9,
        });
        line
          .on("click", () => onSelectRoute(route.id))
          .bindTooltip(caption(`${route.label} · ${Math.round(route.suitability * 100)}/100`), {
            sticky: true,
          });
        line.addTo(group);
      } else {
        L.polyline(route.coords, {
          className: "route-halo",
          color: css("--route-halo"),
          weight: 12,
          opacity: 0.95,
        }).addTo(group);
        route.segments.forEach((segment) => {
          const token =
            layer === "confidence"
              ? confidenceColor(segment.confidence)
              : freshnessColor(segment.freshnessHrs);
          const line = L.polyline(segment.coords, {
            className: "route-path route-path-active",
            color: css(token),
            weight: 7,
            opacity: route.excluded ? 0.35 : 1,
            dashArray:
              segment.flags.includes("missing") || segment.source === "Inferred"
                ? "9 8"
                : undefined,
          });
          line
            .on("click", () => onSelectSegment(segment.id))
            .bindTooltip(
              caption(
                `${segment.name} · ${Math.round(segment.confidence * 100)}% confidence · ${segment.source} · sample`,
              ),
              { sticky: true },
            );
          line.addTo(group);
          const activeLow =
            layer === "confidence" ? segment.confidence < 0.6 : segment.freshnessHrs > 96;
          if (activeLow) {
            const center = segment.coords[Math.floor(segment.coords.length / 2)];
            if (center)
              L.circle(center, {
                className: "quality-zone",
                radius: 130,
                color: css("--conf-low"),
                weight: 1,
                dashArray: "4 5",
                fillOpacity: 0.07,
              }).addTo(group);
          }
        });
        if (showHazards)
          route.hazards.forEach((hazard) => {
            const marker = L.marker(hazard.at, {
              icon: L.divIcon({
                className: "",
                html: '<div class="hazard-marker"><span>!</span></div>',
                iconSize: [28, 30],
                iconAnchor: [14, 26],
              }),
            });
            marker
              .bindTooltip(
                caption(
                  `${hazard.kind} · simulated sample · ${Math.round(hazard.confidence * 100)}% confidence`,
                ),
              )
              .addTo(group);
          });
      }
      group.addTo(instance);
      routeLayers.current.set(route.id, group);
    });
  }, [routes, pair, selectedId, layer, showHazards, onSelectRoute, onSelectSegment]);

  useEffect(() => {
    const group = endpointGroup.current;
    if (!group) return;
    group.clearLayers();
    L.marker(from, {
      icon: L.divIcon({
        className: "",
        html: '<div class="endpoint-marker origin-marker"><span>↗</span></div>',
        iconSize: [30, 34],
        iconAnchor: [15, 30],
      }),
    }).addTo(group);
    L.marker(to, {
      icon: L.divIcon({
        className: "",
        html: '<div class="endpoint-marker destination-marker"><span>⚑</span></div>',
        iconSize: [30, 34],
        iconAnchor: [15, 30],
      }),
    }).addTo(group);
  }, [from, to]);

  useEffect(() => {
    const group = reportGroup.current;
    if (!group) return;
    group.clearLayers();
    reports.forEach((report) => {
      const tooltip = document.createElement("div");
      tooltip.textContent = `${report.kind} · private unverified report: ${report.detail}`;
      L.marker([report.latitude, report.longitude], {
        icon: L.divIcon({
          className: "",
          html: '<div class="report-marker"><span>R</span></div>',
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      })
        .bindTooltip(tooltip)
        .addTo(group);
    });
  }, [reports]);

  // Fit only on a new trip, a different pair, or an explicit recenter.
  // Changing a trial setting should preserve zoom and pan.
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const key = [recenter, routes.length, pair?.left, pair?.right].join(":");
    if (
      lastFrame.current?.key === key &&
      lastFrame.current.from === from &&
      lastFrame.current.to === to
    )
      return;
    lastFrame.current = { from, to, key };
    const visible = pair ? routes.filter((r) => r.id === pair.left || r.id === pair.right) : routes;
    const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const compact = instance.getSize().y < 450;
    if (visible.length)
      instance.flyToBounds(L.latLngBounds(visible.flatMap((route) => route.coords)), {
        paddingTopLeft: compact ? [28, 90] : [72, 100],
        paddingBottomRight: compact ? [28, 68] : [72, 125],
        duration: 0.5,
        animate,
      });
    else instance.setView(from, 13);
  }, [routes, pair, from, to, recenter]);
  useEffect(() => {
    if (focusPoint)
      map.current?.flyTo(focusPoint, 16, {
        duration: 0.7,
        animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
  }, [focusPoint]);

  return (
    <div
      ref={element}
      className={`h-full w-full ${picking ? "map-picking" : ""}`}
      role="application"
      aria-label="Interactive route assessment map"
    />
  );
}

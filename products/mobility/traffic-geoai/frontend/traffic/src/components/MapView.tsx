import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { maplibreGL } from "@maplibre/maplibre-gl-leaflet";
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "leaflet.heat"; // Import the heatmap plugin
import { POIMarker, RouteData, RoadSegment } from "@/lib/api/traffic";
import { roadGroup, roadGroups } from "@/lib/road-groups";
import { filterPoisWithinRadiusMiles } from "@/lib/geo";

setWorkerUrl(workerUrl);

/** The API decodes OSRM routes in latitude/longitude order. */
function normalizeRouteLatLngs(coords: [number, number][] | undefined): L.LatLngExpression[] {
  return coords?.every(
    (pair) =>
      Array.isArray(pair) &&
      pair.length === 2 &&
      Number.isFinite(pair[0]) &&
      Math.abs(pair[0]) <= 90 &&
      Number.isFinite(pair[1]) &&
      Math.abs(pair[1]) <= 180,
  )
    ? coords
    : [];
}

interface MapViewProps {
  center: [number, number];
  radiusMiles: number;
  onMapClick?: (lat: number, lon: number) => void;
  routes?: RouteData[] | null;
  selectedRoad?: RoadSegment;
  roads?: RoadSegment[];
  selectedIndex: number;
  onRouteClick: (index: number) => void;
  onRoadClick: (id: string) => void;
  fit: number;
  collapsed: boolean;
  poiMarkers?: POIMarker[];
  isRouteMode?: boolean;
  destination?: [number, number];
  poiDisplayMode?: "heatmap" | "points";
}

export function MapView({
  center,
  radiusMiles,
  onMapClick,
  routes,
  selectedRoad,
  roads,
  selectedIndex,
  onRouteClick,
  onRoadClick,
  fit,
  collapsed,
  poiMarkers,
  isRouteMode,
  destination,
  poiDisplayMode = "heatmap",
}: MapViewProps) {
  const initialCenter = useRef(center);
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const clickRef = useRef(onMapClick);
  useEffect(() => {
    clickRef.current = onMapClick;
  }, [onMapClick]);
  const actions = useRef({ onRouteClick, onRoadClick });
  useEffect(() => {
    actions.current = { onRouteClick, onRoadClick };
  });

  const poisForMap = useMemo(() => {
    if (!poiMarkers?.length) return poiMarkers ?? [];
    if (isRouteMode) return poiMarkers;
    return filterPoisWithinRadiusMiles(poiMarkers, center[0], center[1], radiusMiles);
  }, [poiMarkers, isRouteMode, center, radiusMiles]);

  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      center: initialCenter.current,
      zoom: 11,
      zoomControl: false,
      maxZoom: 20,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.scale({ imperial: true, metric: false, position: "bottomleft" }).addTo(map);
    maplibreGL({
      style: "https://tiles.openfreemap.org/styles/liberty",
      interactive: false,
    }).addTo(map);

    // Separate panes keep road search and point filters from changing route order.
    for (const [pane, order] of [
      ["roads", "410"],
      ["routes", "420"],
      ["selection", "430"],
      ["places", "440"],
    ] as const) {
      map.createPane(pane).style.zIndex = order;
    }

    map.on("click", (e: L.LeafletMouseEvent) => {
      clickRef.current?.(e.latlng.lat, e.latlng.wrap().lng);
    });

    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Only a changed analysis extent, explicit selection or recenter should move the camera.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const focused = normalizeRouteLatLngs(routes?.[selectedIndex]?.coordinates);
    const area = L.latLng(center).toBounds(radiusMiles * 2 * 1609.34);
    const bounds = selectedRoad
      ? L.latLngBounds(selectedRoad.coordinates)
      : isRouteMode && focused.length > 1
        ? L.latLngBounds(focused)
        : isRouteMode && destination
          ? L.latLngBounds([center, destination])
          : area;
    if (!bounds.isValid()) return;
    const reframe = () => {
      map.invalidateSize({ animate: false, pan: false });
      const extra = !collapsed && window.innerWidth > 760 ? 360 : 0;
      const margin = Math.min(80, Math.floor(map.getSize().y / 4));
      map.fitBounds(bounds, {
        paddingTopLeft: [extra + 28, margin],
        paddingBottomRight: [50, margin],
        animate: false,
        maxZoom: 18,
      });
    };
    const observer = new ResizeObserver(reframe);
    observer.observe(map.getContainer());
    reframe();
    return () => observer.disconnect();
  }, [center, radiusMiles, isRouteMode, destination, routes, selectedIndex, selectedRoad, fit, collapsed]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    function pin(at: [number, number], title: string, letter: string) {
      const icon = L.divIcon({
        className: "traffic-pin",
        html: '<span class="pin-' + letter + '">' + letter + "</span>",
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      L.marker(at, { icon, keyboard: false, interactive: false, title }).addTo(group);
    }
    pin(center, "Analysis origin", isRouteMode ? "A" : "");
    if (!isRouteMode) {
      L.circle(center, {
        radius: radiusMiles * 1609.34,
        color: "#1263cf",
        weight: 2,
        dashArray: "7 5",
        fillOpacity: 0.075,
        interactive: false,
      }).addTo(group);
    } else if (destination) {
      pin(destination, "Route destination", "B");
    }
    return () => {
      group.remove();
    };
  }, [center, radiusMiles, isRouteMode, destination]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !roads?.length) return;
    const group = L.layerGroup().addTo(map);
    for (const road of roads) {
      const category = roadGroup(road.highway);
      const path = L.polyline(road.coordinates, {
        pane: "roads",
        color: roadGroups[category],
        weight: category === "Arterials" ? 5 : 4,
        opacity: 0.8,
        bubblingMouseEvents: false,
      }).addTo(group);
      const name = document.createElement("span");
      name.textContent = (road.name || "Unnamed way") + " · " + road.highway.replace(/_/g, " ");
      path.bindTooltip(name, { sticky: true });
      path.on("click", () => actions.current.onRoadClick(String(road.id)));
    }
    return () => {
      group.remove();
    };
  }, [roads]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedRoad) return;
    const group = L.layerGroup().addTo(map);
    for (const [color, weight] of [
      ["#fff", 11],
      ["#a41262", 7],
    ] as const) {
      L.polyline(selectedRoad.coordinates, { pane: "selection", color, weight, interactive: false }).addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [selectedRoad]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !routes?.length) return;
    const group = L.layerGroup().addTo(map);
    const order = routes
      .map((_, i) => i)
      .filter((i) => i !== selectedIndex)
      .concat(selectedIndex);
    for (const index of order) {
      const coords = normalizeRouteLatLngs(routes[index]?.coordinates);
      if (coords.length < 2) continue;
      const active = index === selectedIndex;
      if (active && destination) {
        // The routing engine snaps to streets. Show the gap to the requested pins.
        for (const [pin, end] of [
          [center, coords[0]],
          [destination, coords[coords.length - 1]],
        ] as const) {
          if (L.latLng(pin).distanceTo(end) > 12)
            L.polyline([pin, end], {
              pane: "routes",
              color: "#444a62",
              weight: 2,
              dashArray: "2 6",
              interactive: false,
            }).addTo(group);
        }
      }
      if (active)
        L.polyline(coords, {
          pane: "routes",
          weight: 10,
          color: "white",
          interactive: false,
        }).addTo(group);
      L.polyline(coords, {
        pane: "routes",
        weight: active ? 6 : 5,
        color: active ? "#1064dc" : "#5c5479",
        opacity: active ? 1 : 0.85,
        dashArray: active ? undefined : "10 6",
        bubblingMouseEvents: false,
      })
        .bindTooltip(index ? "Alternative " + index : "Primary route")
        .on("click", () => actions.current.onRouteClick(index))
        .addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [routes, selectedIndex, center, destination]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !poisForMap?.length) return;
    if (poiDisplayMode === "heatmap") {
      const heat = L.heatLayer(
        poisForMap.map((p) => [p.lat, p.lon, 1] as [number, number, number]),
        {
          radius: 24,
          blur: 24,
          minOpacity: 0.28,
          maxZoom: 18,
          max: 1.2,
          gradient: { 0.25: "#fffbeb", 0.45: "#fde68a", 0.6: "#fb923c", 0.78: "#f97316", 1: "#b91c1c" },
        },
      ).addTo(map);
      return () => {
        heat.remove();
      };
    }
    const group = L.layerGroup().addTo(map);
    for (const poi of poisForMap) {
      const signal = poi.type === "signal";
      const bus = poi.type === "bus_stop";
      L.circleMarker([poi.lat, poi.lon], {
        pane: "places",
        radius: 6,
        color: "white",
        weight: 2,
        fillOpacity: 1,
        fillColor: signal ? "#d75f03" : bus ? "#146cda" : "#7643ca",
        bubblingMouseEvents: false,
      })
        .bindPopup(signal ? "Traffic signal" : bus ? "Bus stop" : "Rail station")
        .addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [poisForMap, poiDisplayMode]);

  return <div ref={mapRef} aria-label="Traffic infrastructure map" className="h-full w-full" />;
}

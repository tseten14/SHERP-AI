/* Keep the atlas camera and terrain alive while source filters change. */
import { useEffect, useRef, useState } from "react";
import type { Map as GLMap } from "maplibre-gl";
import { Layers, Scan, RotateCcw, Minus, Plus, Compass, Orbit, Pause } from "lucide-react";
import type { MapSourcePoint } from "@/lib/api";
import { EMISSIONS_MAP_STATE_VIEWS, type EmissionsMapView } from "@/lib/emissions-map-geography";
import { amount, createBeacons, label, type BeaconState } from "./beacons";
import { imagerySources } from "./basemap";
import "maplibre-gl/dist/maplibre-gl.css";

interface SceneProps extends BeaconState {
  geography: EmissionsMapView;
  onState: (id: string) => void;
  onSelect: (point: MapSourcePoint | null) => void;
  collapsed: boolean;
}

function offset(map: GLMap, collapsed: boolean): [number, number] {
  return [map.getContainer().clientWidth > 760 && !collapsed ? 144 : 0, 8];
}

function frame(map: GLMap, geography: EmissionsMapView, collapsed: boolean, pitch: number, duration: number, full = false) {
  const [x, y] = offset(map, collapsed);
  const bounds: EmissionsMapView["bounds"] = geography.id === "USA" && !full ? [-125, 24, -66, 50] : geography.bounds;
  const camera = map.cameraForBounds(bounds, {
    padding: { top: 80, bottom: 100, left: 30 + x * 2, right: 52 },
  });
  if (!camera) return;
  // Symmetric fit first, then shift the center into the unobstructed area.
  const center = map.cameraForBounds(bounds)?.center;
  map.easeTo({ center, zoom: camera.zoom, pitch, bearing: pitch ? -9 : 0, offset: [x, y], duration });
}

export function AtlasScene(props: SceneProps) {
  const { geography, collapsed, selected, points, highlight } = props;
  const current = useRef(props);
  const container = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<GLMap | null>(null);
  const lights = useRef<ReturnType<typeof createBeacons> | null>(null);
  const [orbiting, setOrbiting] = useState(false);
  const [stateName, setStateName] = useState("");
  const [pitched, setPitched] = useState(true);
  const [imagery, setImagery] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [tip, setTip] = useState<{ point: MapSourcePoint; x: number; y: number } | null>(null);

  useEffect(() => { current.current = props; });
  useEffect(() => {
    let disposed = false;
    const el = container.current!;
    const resize = new ResizeObserver(() => mapRef.current?.resize());
    import("@/lib/maplibre").then(gl => {
      if (disposed) return;
      const map = new gl.Map({
        container: el, minZoom: 1, maxZoom: 14, maxPitch: 70,
        attributionControl: { compact: true },
        pixelRatio: Math.min(window.devicePixelRatio, 1.5),
        style: {
          version: 8,
          sources: {
            ...imagerySources(),
            boundaries: { type: "geojson", data: geography.boundary },
          },
          layers: [
            { id: "ocean", type: "background", paint: { "background-color": "#081e34" } },
            { id: "imagery", type: "raster", source: "satellite", paint: {
              "raster-saturation": -0.52, "raster-opacity": 0.65, "raster-brightness-max": 0.76,
            } },
            { id: "land", type: "fill", source: "boundaries", paint: {
              "fill-color": "#35617d", "fill-opacity": 0.25,
            } },
            { id: "borders", type: "line", source: "boundaries", paint: {
              "line-color": "#c3e5f9", "line-opacity": 0.54, "line-width": 0.9,
            } },
          ],
        },
      });
      mapRef.current = map;
      frame(map, geography, current.current.collapsed, 48, 0);
      resize.observe(el);
      const beacons = createBeacons(map, overlay.current!, gl.MercatorCoordinate);
      lights.current = beacons;
      beacons.update(current.current);
      map.once("style.load", () => {
        map.addLayer(beacons.layer);
        map.setTerrain({ source: "terrain", exaggeration: 1.4 });
      });
      map.on("pitchend", () => setPitched(map.getPitch() >= 2));
      function clearHover() {
        setTip(null);
        setStateName("");
        map.getCanvas().style.cursor = "";
      }
      function stateAt(point: [number, number]) {
        if (geography.id !== "USA" || current.current.selected || !map.getLayer("land")) return;
        const id = map.queryRenderedFeatures(point, { layers: ["land"] })[0]?.properties?.id;
        return EMISSIONS_MAP_STATE_VIEWS.find(view => view.id === id);
      }
      map.on("movestart", clearHover);
      map.on("mouseout", clearHover);
      map.on("mousemove", e => {
        if (map.isMoving()) return;
        const point = beacons.pick(e.point);
        const state = !point && stateAt([e.point.x, e.point.y]);
        setStateName(state?.name ?? "");
        map.getCanvas().style.cursor = point || state ? "pointer" : "";
        setTip(prev => point === prev?.point ? prev : point ? {
          point, x: Math.max(8, Math.min(e.point.x + 14, el.clientWidth - 246)), y: Math.max(8, e.point.y - 104),
        } : null);
      });
      map.on("click", e => {
        const point = beacons.pick(e.point);
        current.current.onSelect(point);
        const state = !point && stateAt([e.point.x, e.point.y]);
        if (state) current.current.onState(state.id);
      });
    }).catch(() => { if (!disposed) setUnavailable(true); });
    return () => {
      disposed = true;
      resize.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      lights.current = null;
    };
  }, [geography]);

  useEffect(() => {
    lights.current?.update({ points, selected, highlight });
    setTip(null);
  }, [points, selected, highlight]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!selected) return;
    map.flyTo({
      center: [selected.lng, selected.lat], zoom: Math.max(selected.is_asset ? 12 : 9, map.getZoom()),
      pitch: map.getPitch() ? 57 : 0, offset: offset(map, current.current.collapsed), duration: 1500,
    });
  }, [selected]);

  useEffect(() => {
    if (orbiting && !selected) mapRef.current?.stop();
  }, [orbiting, selected]);

  function orbit() {
    const map = mapRef.current;
    if (!map || !selected) return;
    map.stop();
    if (orbiting) return;
    setOrbiting(true);
    map.once("moveend", () => setOrbiting(false));
    map.rotateTo(map.getBearing() + 150, {
      around: [selected.lng, selected.lat], duration: 14000, easing: t => t, essential: true,
    });
  }

  function reset(full = false) {
    props.onSelect(null);
    if (mapRef.current) frame(mapRef.current, geography, collapsed, pitched ? 48 : 0, 750, full);
  }

  return <>
    <div className="atlas-map" ref={container} role="region" aria-label={geography.name + " emissions map"} />
    <canvas className="atlas-beacons" aria-hidden ref={overlay} />
    {unavailable && <div className="atlas-notice" role="alert">Map unavailable. Check WebGL support or explore the source list.</div>}
    {stateName && <span className="atlas-state">{stateName}</span>}
    {tip && !selected && <div className="atlas-tooltip" style={{ left: tip.x, top: tip.y }}>
      <strong>{tip.point.name || "Unnamed source"}</strong>
      <span>{label(tip.point.sector)} · {amount(tip.point.mtco2e)} CO₂e</span>
    </div>}
    <div className="atlas-tools atlas-glass" role="group" aria-label="Map view">
      <button title="Reset view" aria-label="Reset view" onClick={() => reset()}><RotateCcw /></button>
      {geography.id === "USA" && <button title="Include Alaska and Hawaii" aria-label="Include Alaska and Hawaii" onClick={() => reset(true)}><Scan /></button>}
      <button title="Satellite imagery" aria-label="Satellite imagery" aria-pressed={imagery}
        onClick={() => {
          const map = mapRef.current;
          if (!map?.getLayer("imagery")) return;
          map.setLayoutProperty("imagery", "visibility", imagery ? "none" : "visible");
          setImagery(!imagery);
        }}><Layers /></button>
      <button title={pitched ? "Switch to 2D" : "Switch to 3D"} aria-label="3D view" aria-pressed={pitched} onClick={() =>
        mapRef.current?.easeTo({ pitch: pitched ? 0 : 48, bearing: pitched ? 0 : -9, duration: 650 })}>
        {pitched ? "3D" : "2D"}
      </button>
    </div>
    <div className="atlas-zoom atlas-glass">
      {selected && pitched && <button title={orbiting ? "Stop orbit" : "Orbit source"}
        aria-label={orbiting ? "Stop orbit" : "Orbit source"} aria-pressed={orbiting}
        onClick={orbit}>{orbiting ? <Pause /> : <Orbit />}</button>}
      <button title="Zoom in" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus /></button>
      <button title="Zoom out" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus /></button>
      <button title="Face north" aria-label="Face north" onClick={() => mapRef.current?.resetNorth()}><Compass /></button>
    </div>
  </>;
}

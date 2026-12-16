"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import "@/app/(workspace)/map/map.css";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import { type Map as CityMap } from "maplibre-gl";
import { featureCollection, lineString, point } from "@turf/turf";
import { controls, empty, update } from "./map-layers";
import {
  usePublishWorkspaceGeography,
  useWorkspacePath,
} from "@/components/workspace/context";
import { ViewBookmark } from "./view-bookmark";
import { SurveyPanel } from "./survey-panel";
import { maxSurveyPoints, type SurveyMode } from "./survey";
import { outsideLocalBuildings } from "./style";
import { applyBasemap, exploreStyle, setRelief } from "./explore-style";
import { MapIcon, exploreBadges } from "./explore-icons";
import type { VehicleLayer } from "./car";

import { places, sample, type Place, type Journey, type Coord } from "./routes";
import { JourneyPlayback } from "./journey-playback";
import { chaseCamera, chaseFrame, turnDirection } from "./chase-camera";
import { turnGuide } from "./turn-guidance";
import { streetCamera } from "./street-camera";
import {
  cityHitLayers,
  cityIcons,
  cityLayerIds,
  groups,
  type CityProperties,
} from "./city-objects";
import { CityLayers, CityObjectDetails, visibleCityLayers } from "./city-panel";
import {
  angleDelta,
  buildDriveProfile,
  drivingFeatures,
  profileDistance,
  profileTime,
  type DriveProfile,
} from "./drive-model";
import { FixedClock } from "./vehicle/dynamics";
import { parkedMotion, type VehicleMotion } from "./vehicle/motion";
import {
  VehicleOptions,
  readVehicleSettings,
  saveVehicleSettings,
  type VehicleSettings,
} from "./vehicle/settings";
import { useCityModels, useCitySensor } from "./use-city-sensor";
import type { DetectionEvent } from "./city-sensor";
import { CVVerification } from "./cv-verification";
import { DetectionHUD, TripSummary } from "./detection-hud";
import { RouteInset } from "./route-inset";
import { Search } from "./search";
import { Directions, type DirectionsHandle } from "./directions/panel";
import { actors, initialLayers } from "./actors";
import { PerceptionPanel } from "./perception-panel";
type Mode = "Explore" | "Drive" | "Autonomous";
const initialBasemap = "Streets";

function resizeMap(map: CityMap) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (map.getPixelRatio() !== ratio) map.setPixelRatio(ratio);
  else map.resize();
}

function TourStatus({ route, progress }: { route: Journey; progress: number }) {
  const next = route.stopFractions?.filter((f) => f <= progress).length ?? 0,
    stops = route.deliveries ?? [];
  return (
    <div>
      <b>
        {next} of {stops.length} stops completed
      </b>
      {stops[next] && <p>Next · {stops[next].name}</p>}
    </div>
  );
}
export default function NavigationApp() {
  const activePath = useWorkspacePath();
  const setGeography = usePublishWorkspaceGeography();
  const active = activePath === "/map";
  const [mode, setMode] = useState<Mode>("Explore");
  const [surveyMode, setSurveyMode] = useState<SurveyMode>("Inspect");
  const directions = useRef<DirectionsHandle>(null);
  const [vertices, setVertices] = useState<Coord[]>([]);
  const [coordinate, setCoordinate] = useState<Coord | null>(null);
  const [buildingOpacity, setBuildingOpacity] = useState(100);
  const [terrain, setTerrain] = useState(false);
  function addVertex(at: Coord) {
    setVertices((current) => {
      const last = current.at(-1);
      if (
        current.length >= maxSurveyPoints ||
        (last?.[0] === at[0] && last[1] === at[1])
      )
        return current;
      return [...current, at];
    });
  }
  const handleMapTool = useEffectEvent((event: maplibregl.MapMouseEvent) => {
    if (mode !== "Explore") return false;
    if (surveyMode === "Inspect" && directions.current?.click(event)) return true;
    const at: Coord = [event.lngLat.lng, event.lngLat.lat];
    setCoordinate(at);
    if (surveyMode === "Inspect") return false;
    addVertex(at);
    return true;
  });
  const host = useRef<HTMLDivElement>(null),
    shell = useRef<HTMLDivElement>(null),
    map = useRef<CityMap | null>(null),
    benchmarkPose = useRef<ReturnType<typeof sample> | null>(null),
    car = useRef<VehicleLayer | null>(null);
  const [loadedStyle, setLoadedStyle] = useState<{ map: CityMap } | null>(null),
    [message, setMessage] = useState("Loading Ann Arbor…"),
    [style, setStyle] = useState(initialBasemap),
    [three, setThree] = useState(false),
    [panel, setPanel] = useState(true);
  const ready = loadedStyle?.map ?? null;
  const [origin] = useState<Place>(places[1]),
    [dest] = useState<Place>(places[2]),
    [routes] = useState<Journey[]>([]),
    [idx, setIdx] = useState(0);
  const [tour] = useState<Journey | null>(null);
  const driving = mode === "Drive" || mode === "Autonomous";
  const route = driving && tour ? tour : routes[idx];
  const [vehicleSettings, setVehicleSettings] = useState(readVehicleSettings);
  function tuneVehicle(settings: VehicleSettings) {
    saveVehicleSettings(settings);
    setVehicleSettings(settings);
    if (car.current?.setPaint(settings.paint)) map.current?.triggerRepaint();
  }
  const currentPaint = useEffectEvent(() => vehicleSettings.paint);
  const vehicleActive = driving;
  const resizeForMode = useEffectEvent((map: CityMap) => {
    if (active) resizeMap(map);
  });
  const publishView = useEffectEvent((map: CityMap) => {
    if (!active || vehicleActive) return;
    setGeography({
      center: map.getCenter().toArray() as Coord,
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
    });
  });
  const [visibleCity, setVisibleCity] = useState(visibleCityLayers);
  const [object, setObject] = useState<CityProperties | null>(null);
  const [attributes, setAttributes] = useState<{
    route: Journey;
    profile: DriveProfile | null;
  } | null>(null);
  const profile = attributes?.route === route ? attributes?.profile : null;
  const clock = useRef(0),
    elapsed = useRef(0),
    activeProfile = useRef<DriveProfile | null>(null);
  const completedStops = useRef(new Set<number>());
  const [holding, setHolding] = useState(false);
  const [trip, setTrip] = useState<{
    events: DetectionEvent[];
    seconds: number;
    stops: number;
  } | null>(null);
  const sensor = useCitySensor(ready, active && vehicleActive);
  const models = three && !terrain;
  useCityModels(
    models ? ready : null,
    visibleCity,
    style === "Dark",
    visibleCity.buildings && buildingOpacity === 100,
  );
  useEffect(() => {
    if (ready)
      setRelief(
        ready,
        style,
        three,
        visibleCity.buildings ? buildingOpacity / 100 : 0,
        visibleCity.greenery,
        models,
      );
  }, [ready, style, three, visibleCity, buildingOpacity, models]);
  useEffect(() => {
    update(
      ready,
      "sensed",
      vehicleActive
        ? featureCollection(
            sensor.reading
              .filter((hit) => hit.distance > 6)
              .slice(0, 8)
              .map((hit) =>
                point(hit.at, {
                  label:
                    hit.class === "traffic" || hit.class === "places"
                      ? hit.name || hit.subclass.replaceAll("_", " ")
                      : "",
                }),
              ),
          )
        : empty,
    );
  }, [ready, vehicleActive, sensor.reading]);
  const routeMotion = useRef(parkedMotion);

  useEffect(() => {
    if (!driving || !route) return;
    const ctrl = new AbortController();
    drivingFeatures(route.points, ctrl.signal)
      .then((features) => {
        if (!ctrl.signal.aborted)
          setAttributes({ route, profile: buildDriveProfile(route, features) });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setAttributes({ route, profile: null });
      });
    return () => ctrl.abort();
  }, [route, driving]);

  useEffect(() => {
    if (!ready) return;
    const photo = style === "Satellite";
    const show = (layer: string, enabled: boolean) => {
      ready.setLayoutProperty(
        layer,
        "visibility",
        enabled ? "visible" : "none",
      );
    };
    // Keep the same inventory on both sides of the pitch transition. Generalized
    // count markers and street fixtures otherwise obscure whole blocks at city scale.
    for (const group of groups) {
      for (const id of cityLayerIds[group]) {
        const detail =
          id.endsWith("-symbol") ||
          ["city-furniture", "city-traffic", "city-transit"].includes(id);
        const enabled =
          id === "city-buildings"
            ? three && !driving
            : id === "city-building-footprints"
              ? !three && !photo
              : id === "city-trees" ||
                  id === "city-places" ||
                  id.endsWith("-low")
                ? false
                : detail
                  ? three
                  : true;
        show(id, visibleCity[group] && enabled);
        if (detail)
          ready.setLayerZoomRange(
            id,
            id === "city-addresses-symbol" ? 19.5 : 18.6,
            24,
          );
      }
    }
    show("campus-names", visibleCity.buildings);
    show("wings", visibleCity.buildings && three);
    show("wing-footprints", visibleCity.buildings && !three && !photo);
    show("city-cv-review", visibleCity.cv && three);
    ready.setFilter("buildings", driving ? null : outsideLocalBuildings);
    show("buildings", visibleCity.buildings && three);
    show("building-footprints", visibleCity.buildings && !three && !photo);
  }, [ready, visibleCity, three, driving, style]);
  useEffect(() => {
    if (!ready) return;
    const opacity = buildingOpacity / 100;
    for (const id of ["buildings", "city-buildings", "wings"]) {
      ready.setPaintProperty(id, "fill-extrusion-opacity", opacity);
      ready.setPaintProperty(id, "fill-extrusion-vertical-gradient", true);
    }
    for (const id of [
      "building-footprints",
      "city-building-footprints",
      "wing-footprints",
    ])
      ready.setPaintProperty(id, "fill-opacity", opacity);
  }, [ready, buildingOpacity]);
  useEffect(() => {
    if (!ready) return;
    if (!terrain || mode !== "Explore") {
      if (ready.getTerrain()) ready.setTerrain(null);
      return;
    }
    if (!ready.getSource("elevation-dem"))
      ready.addSource("elevation-dem", {
        type: "raster-dem",
        encoding: "terrarium",
        tileSize: 256,
        minzoom: 8,
        maxzoom: 15,
        tiles: [
          window.location.origin + "/api/realworld/tiles/dem/{z}/{x}/{y}",
        ],
        attribution:
          "Elevation: <a href='https://registry.opendata.aws/terrain-tiles/'>Terrain Tiles on AWS</a>",
      });
    ready.setTerrain({ source: "elevation-dem", exaggeration: 1 });
  }, [ready, terrain, mode]);
  const [carReady, setCarReady] = useState(false);
  useEffect(() => {
    const m = loadedStyle?.map;
    if (!m || m !== map.current || !vehicleActive || car.current) return;
    let cancelled = false;
    import("./car")
      .then(({ vehicle }) => {
        if (cancelled || m !== map.current || !m.getLayer("paper")) return;
        const model = vehicle();
        model.setPaint(currentPaint());
        m.addLayer(model.layer);
        car.current = model;
        setCarReady(true);
      })
      .catch(() => {
        if (!cancelled)
          setMessage(
            "Vehicle renderer could not load. Reopen navigation to retry.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [loadedStyle, vehicleActive, mode]);
  const [layers, setLayers] = useState(initialLayers);
  const fraction = useRef(0),
    [progress, setProgress] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1),
    [routeSpeed, setRouteSpeed] = useState(0),
    [camera, setCamera] = useState("Chase"),
    [pitch, setPitch] = useState<number>(chaseCamera.pitch),
    [zoom, setZoom] = useState<number>(chaseCamera.zoom);
  const zoomLift = useRef<{ zoom: number; lift: number } | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [pin, setPin] = useState<Place | null>(null);
  useEffect(() => {
    if (!ready || !pin || surveyMode !== "Inspect") return;
    const element = document.createElement("div");
    element.className = "explore-pin";
    element.title = pin.name;
    const marker = new maplibregl.Marker({ element, anchor: "bottom" })
      .setLngLat(pin.at)
      .addTo(ready);
    return () => {
      marker.remove();
    };
  }, [ready, pin, surveyMode]);
  const [inspect, setInspect] = useState(""),
    [hover, setHover] = useState("");

  function choose(p: Place) {
    if (directions.current?.pick(p)) return;
    if (surveyMode === "Inspect") setToolsOpen(false);
    setPin(p);
    setCoordinate(p.at);
    setObject(null);
    setInspect(p.name);
    update(map.current, "selected", empty);
    map.current?.flyTo({
      center: p.at,
      zoom: three ? 17.5 : 17,
      duration: 340,
    });
  }
  const canInspect = useEffectEvent(() => mode === "Explore");
  const canHover = useEffectEvent(
    () => active && panel && mode === "Explore" && !inspect && !object,
  );
  const click = useEffectEvent((name: string) => {
    setPin(null);
    setInspect(name);
    if (name) setPanel(true);
  });
  useEffect(() => {
    if (!host.current) return;
    let m: CityMap;
    try {
      maplibregl.setWorkerUrl("/map-runtime/worker.mjs");
      m = new maplibregl.Map({
        container: host.current,
        attributionControl: { compact: true },
        style: exploreStyle(initialBasemap),
        canvasContextAttributes: { antialias: true },
        center: places[0].at,
        zoom: 16,
        pitch: 0,
        bearing: 0,
        maxBounds: [
          [-84, 42.05],
          [-83.45, 42.5],
        ],
        maxPitch: 85,
        maxTileCacheZoomLevels: 8,
        cancelPendingTileRequestsWhileZooming: false,
        maxZoom: 24,
        fadeDuration: 0,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      });
    } catch {
      // A synchronous WebGL constructor failure must replace the loading state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMessage(
        "WebGL could not start. Enable hardware acceleration to open MAP.",
      );
      return;
    }
    map.current = m;
    // Detailed city pins only appear in close 3D views. Generate each icon
    // when a visible tile asks for it.
    m.setMissingStyleImageResolver((id) => {
      if (id.startsWith("city-icon-")) cityIcons(m, id);
    });
    if (["localhost", "127.0.0.1"].includes(window.location.hostname))
      window.dispatchEvent(
        new CustomEvent("map-drive-benchmark", {
          detail: { map: m, pose: () => benchmarkPose.current },
        }),
      );
    m.addControl(
      new maplibregl.ScaleControl({ unit: "metric", maxWidth: 100 }),
      "bottom-left",
    );
    m.addControl(new maplibregl.NavigationControl(), "bottom-right");
    if (shell.current)
      m.addControl(
        new maplibregl.FullscreenControl({ container: shell.current }),
        "bottom-right",
      );
    m.on("moveend", () => publishView(m));
    m.on("pitch", () => {
      const pitch = m.getPitch();
      m.getContainer().style.setProperty(
        "--distance-haze",
        String(Math.min(1, Math.max(0, (pitch - 35) / 32))),
      );
    });
    m.on("pitchend", () => {
      if (canInspect()) setThree(m.getPitch() > 0);
    });
    m.on("error", (event) => {
      console.warn(
        "Map resource",
        String(event.error.message).split("?")[0].slice(0, 220),
      );
      setMessage(
        "A map resource is unavailable. Check your connection or switch styles.",
      );
    });
    m.on("webglcontextlost", () => {
      car.current = null;
      setCarReady(false);
      setLoadedStyle(null);
      setMessage("Restoring the map renderer…");
    });
    // Restore eager badges and controls before publishing the new style.
    m.on("style.load", () => {
      controls(m);
      exploreBadges(m);
      publishView(m);
      setLoadedStyle({ map: m });
      setMessage("");
    });
    function info(x: number, y: number, select = false) {
      if (!m.getLayer("roads")) return "";
      const f = m.queryRenderedFeatures([x, y], {
        layers: [
          "landmarks",
          "buildings",
          "building-footprints",
          "names",
          "roads",
        ],
      })[0];
      if (select)
        update(
          m,
          "selected",
          f
            ? featureCollection([
                { type: "Feature", geometry: f.geometry, properties: {} },
              ])
            : empty,
        );
      if (!f) return "";
      return [
        f.properties.name || f.sourceLayer,
        f.properties.class,
        f.properties.render_height
          ? f.properties.render_height + " m (render height)"
          : "",
        f.properties.oneway ? "one-way " + f.properties.oneway : "",
      ]
        .filter(Boolean)
        .join(" · ");
    }
    m.on("click", (e) => {
      // A pin or survey vertex consumes the click before the feature inspector runs.
      if (handleMapTool(e)) return;
      const layers = cityHitLayers.filter((id) => m.getLayer(id));
      const hits = m.queryRenderedFeatures(e.point, { layers });
      const hit = hits.find((f) => f.properties.name) ?? hits[0];
      const result = info(e.point.x, e.point.y, canInspect() && !hit);
      if (hit)
        update(
          m,
          "selected",
          featureCollection([
            { type: "Feature", geometry: hit.geometry, properties: {} },
          ]),
        );
      if (hit) setPanel(true);
      setObject(
        hit?.properties?.id && hit.properties.source !== "aggregate"
          ? (hit.properties as CityProperties)
          : null,
      );
      click(hit?.properties?.name || result);
    });
    let lastHover = 0;
    m.on("mousemove", (e) => {
      const now = performance.now();
      if (!m.isMoving() && canHover() && now - lastHover > 100) {
        lastHover = now;
        setHover(info(e.point.x, e.point.y));
      }
    });
    m.on("mouseout", () => setHover(""));
    const ro = new ResizeObserver(() => resizeForMode(m));
    ro.observe(host.current);
    return () => {
      ro.disconnect();
      map.current = null;
      car.current = null;
      setLoadedStyle(null);
      setCarReady(false);
      m.remove();
    };
  }, []);
  useEffect(() => {
    if (ready && active) resizeMap(ready);
    if (ready && !active) ready.stop();
  }, [ready, active]);
  const installedBasemap = useRef<{
    loaded: typeof loadedStyle;
    style: string;
  } | null>(null);
  useEffect(() => {
    const m = loadedStyle?.map;
    if (!m || m !== map.current || !m.getLayer("paper")) return;
    const previous = installedBasemap.current;
    // The initial style already has the Streets palette. Reapply only after a
    // selection change or when a selected palette needs restoring after reload.
    if ((previous?.loaded === loadedStyle ? previous.style : initialBasemap) !== style)
      applyBasemap(m, style);
    installedBasemap.current = { loaded: loadedStyle, style };
  }, [style, loadedStyle]);
  useEffect(() => {
    const m = loadedStyle?.map;
    if (!m || m !== map.current) return;
    update(
      m,
      "path",
      route && mode !== "Explore"
        ? featureCollection([lineString(route.points)])
        : empty,
    );
    update(
      m,
      "ends",
      driving && tour
        ? featureCollection([point(tour.points[0])])
        : driving
          ? featureCollection([point(origin.at), point(dest.at)])
          : empty,
    );
  }, [route, origin, dest, mode, loadedStyle, driving, tour]);
  useEffect(() => {
    if (mode !== "Explore") update(map.current, "selected", empty);
  }, [mode]);
  const activeGuide = driving && route ? turnGuide(route, progress) : undefined;
  const guideKey = activeGuide?.id;
  const drawGuide = useEffectEvent((m: CityMap) =>
    update(m, "turn-guide", activeGuide?.data ?? empty),
  );
  useEffect(() => {
    if (loadedStyle?.map === map.current && loadedStyle?.map)
      drawGuide(loadedStyle.map);
  }, [loadedStyle, route, guideKey]);

  useEffect(() => {
    const m = loadedStyle?.map;
    if (!m || m !== map.current || !m.getLayer("path-line")) return;
    const total = route?.offsets.at(-1) ?? 0;
    // Allow for hood length plus progress quantization between React updates.
    const ahead = Math.max(
      0.00001,
      Math.min(0.99999, progress + (total ? (4.5 + 2 * speed) / total : 0)),
    );
    for (const [id, color] of [
      ["path-line", "#1679db"],
      ["route-casing", "#133948"],
    ]) {
      m.setPaintProperty(
        id,
        "line-gradient",
        !driving
          ? undefined
          : progress >= 1
            ? ["rgba", 0, 0, 0, 0]
            : ["step", ["line-progress"], "rgba(0,0,0,0)", ahead, color],
      );
    }
  }, [loadedStyle, driving, route, progress, speed]);
  function vehicleCamera(
    pos: { at: Coord; bearing: number; motion?: VehicleMotion },
    dt: number,
    snap: boolean,
    framing?: ReturnType<typeof chaseFrame>,
  ) {
    const m = map.current;
    if (!m?.getLayer("paper")) return;
    const eye = camera === "Hood";
    const changed = car.current?.set(pos.at, pos.bearing, !eye, pos.motion, dt);
    if (camera === "Orbit") {
      if (changed) m.triggerRepaint();
      return;
    }
    const currentBearing = m.getBearing();
    const heading =
      camera === "Top-down" ? 0 : (framing?.heading ?? pos.bearing);
    const headingLag = vehicleSettings.tuning.cameraLag;
    const headingCap = chaseCamera.maxHeadingStep;
    const headingStep =
      angleDelta(currentBearing, heading) *
      (snap ? 1 : 1 - Math.exp(-dt / headingLag));
    const bearing =
      currentBearing +
      (snap
        ? headingStep
        : Math.max(-headingCap, Math.min(headingCap, headingStep)));
    const ease = snap ? 1 : 1 - Math.exp(-dt / chaseCamera.framingDampingMs);
    const targetPitch = camera === "Top-down" ? 0 : (framing?.pitch ?? pitch);
    const targetZoom = framing?.zoom ?? zoom;
    const targetLead =
      m.getCanvas().clientHeight *
      (framing?.lead ?? chaseCamera.leadScreenFraction);
    const currentLead = m.getPadding().top ?? 0;
    const view = eye
      ? {
          ...streetCamera(m, pos.at, bearing),
          padding: { top: 0, left: 0, right: 0, bottom: 0 },
        }
      : {
          center: pos.at,
          bearing,
          pitch: m.getPitch() + (targetPitch - m.getPitch()) * ease,
          zoom: m.getZoom() + (targetZoom - m.getZoom()) * ease,
          padding: {
            top: currentLead + (targetLead - currentLead) * ease,
            left: 0,
            right: 0,
            bottom: 0,
          },
        };
    const center = m.getCenter();
    const at = maplibregl.LngLat.convert(view.center ?? pos.at);
    // Allow sub-centimetre projection noise when a parked camera has settled.
    if (
      !snap &&
      Math.abs(center.lng - at.lng) < 1e-8 &&
      Math.abs(center.lat - at.lat) < 1e-8 &&
      Math.abs(angleDelta(currentBearing, heading)) < 0.01 &&
      Math.abs(
        m.getPitch() - (eye ? (view.pitch ?? m.getPitch()) : targetPitch),
      ) < 0.01 &&
      Math.abs(m.getZoom() - (eye ? (view.zoom ?? m.getZoom()) : targetZoom)) <
        0.001 &&
      Math.abs(currentLead - (eye ? 0 : targetLead)) < 0.25
    ) {
      if (changed) m.triggerRepaint();
      return;
    }
    m.jumpTo(view);
  }
  function move(
    r: Journey,
    p: number,
    dt: number,
    snap: boolean,
    speedMps = 0,
    record = false,
  ) {
    const pos = sample(r, p);
    const previous = routeMotion.current;
    const routeTurn = r.turns[pos.next];
    const toTurn = routeTurn
      ? r.offsets[routeTurn.begin_shape_index] - pos.d
      : Infinity;
    const direction = toTurn <= 46 ? turnDirection(routeTurn) : undefined;
    const frameTime = Math.max(1 / 120, (dt * speed) / 1000);
    const yaw =
      benchmarkPose.current && !snap
        ? angleDelta(benchmarkPose.current.bearing, pos.bearing)
        : 0;
    const advance = Math.max(0.01, pos.d - previous.travel);
    routeMotion.current = {
      speed: speedMps,
      acceleration: snap
        ? 0
        : Math.max(-8, Math.min(5, (speedMps - previous.speed) / frameTime)),
      steering: snap
        ? 0
        : Math.max(
            -0.5,
            Math.min(0.5, Math.atan((2.74 * yaw * Math.PI) / (180 * advance))),
          ),
      travel: pos.d,
      time: elapsed.current,
      signal: direction === "left" ? -1 : direction === "right" ? 1 : 0,
      braking: speedMps === 0 && !snap,
    };
    benchmarkPose.current = pos;
    vehicleCamera(
      { ...pos, motion: routeMotion.current },
      dt,
      snap,
      camera === "Chase" ? chaseFrame(r, pos, pitch, zoom) : undefined,
    );
    if (car.current) {
      car.current.sensors.group.visible = mode === "Autonomous";
      if (mode === "Autonomous") {
        car.current.sensors.update(actors(r, p), layers);
        if (camera === "Orbit") map.current?.triggerRepaint();
      }
    }
    sensor.sample(pos.at, pos.bearing, speedMps, elapsed.current, record);
  }
  const frame = useEffectEvent(move);
  useEffect(() => {
    if (!active) return;
    if (!loadedStyle || loadedStyle.map !== map.current || !driving || !route) {
      car.current?.set(null);
      map.current?.triggerRepaint();
      return;
    }
    const programmed = profile ?? null;
    if (activeProfile.current !== programmed) {
      activeProfile.current = programmed;
      clock.current = programmed
        ? profileTime(programmed, fraction.current)
        : route.seconds * fraction.current;
    }
    frame(route, fraction.current, 0, true);
    if (!playing) return;
    const routeClock = new FixedClock();
    let previousTime = clock.current;
    let last = performance.now(),
      raf = 0,
      tick = 0;
    function step(now: number) {
      const dt = Math.min(120, now - last);
      last = now;
      const alpha = routeClock.advance(dt / 1000, speed, (step) => {
        previousTime = clock.current;
        clock.current += step;
        elapsed.current += step;
      });
      const drawTime = previousTime + (clock.current - previousTime) * alpha;
      const state = programmed
        ? profileDistance(programmed, drawTime)
        : {
            fraction: Math.min(1, drawTime / route.seconds),
            holding: false,
            metresPerSecond: route.offsets.at(-1)! / route.seconds,
          };
      if (state.holding)
        completedStops.current.add(Math.round(state.fraction * 1000000));
      const stop = route.stopFractions?.find(
        (f) => f > fraction.current && f <= state.fraction && f < 1,
      );
      fraction.current = stop ?? state.fraction;
      frame(
        route,
        fraction.current,
        dt,
        false,
        state.fraction >= 1 ? 0 : state.metresPerSecond,
        true,
      );
      if (now - tick > 180 || fraction.current === 1 || stop !== undefined) {
        tick = now;
        setProgress(fraction.current);
        setHolding(state.holding);
        setRouteSpeed(
          stop !== undefined || fraction.current >= 1
            ? 0
            : state.metresPerSecond,
        );
      }
      if (stop !== undefined) {
        clock.current = programmed
          ? profileTime(programmed, stop)
          : route.seconds * stop;
        setPlaying(false);
        return;
      }
      if (fraction.current < 1) raf = requestAnimationFrame(step);
      else {
        setPlaying(false);
        const events = [...sensor.log.current];
        const stops = completedStops.current.size;
        setTrip({
          events,
          seconds: elapsed.current,
          stops,
        });
        void fetch("/api/map/city/runs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: crypto.randomUUID(),
            distance: route.offsets.at(-1),
            seconds: elapsed.current,
            stops,
            events: events.slice(0, 5000).map((e) => ({
              id: e.id,
              classification: e.class,
              time: e.t,
              distance: e.distance,
              side: e.side,
            })),
          }),
        }).catch(() => {});
      }
    }
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [
    active,
    route,
    playing,
    speed,
    mode,
    driving,
    camera,
    zoom,
    pitch,
    loadedStyle,
    layers,
    carReady,
    profile,
    sensor.log,
  ]);

  const views = useRef<Partial<Record<Mode, maplibregl.JumpToOptions>>>({});
  function switchMode(next: Mode) {
    const current = map.current;
    if (current)
      views.current[mode] = {
        center: current.getCenter(),
        zoom: current.getZoom(),
        bearing: current.getBearing(),
        pitch: current.getPitch(),
        padding: current.getPadding(),
      };
    setPlaying(false);
    setMode(next);
    setSurveyMode("Inspect");
    setObject(null);
    setPanel(true);
    const m = map.current;
    m?.setPadding({ top: 0, bottom: 0, right: 0, left: 0 });
  }
  function fit(r: Journey) {
    const bounds = new maplibregl.LngLatBounds();
    for (const p of r.points) bounds.extend(p);
    map.current?.fitBounds(bounds, {
      padding: 55,
      pitch: 0,
      maxZoom: 17,
      duration: 300,
    });
  }

  function resetDrive() {
    completedStops.current.clear();
    elapsed.current = 0;
    clock.current = 0;
    setTrip(null);
    sensor.reset();
    setHolding(false);
  }
  useEffect(() => {
    if (!ready || !vehicleActive || camera === "Orbit") return;
    ready.dragPan.disable();
    ready.dragRotate.disable();
    return () => {
      ready.dragPan.enable();
      ready.dragRotate.enable();
    };
  }, [ready, vehicleActive, camera]);
  function switchCamera(value: string) {
    if (value === "Orbit") {
      const at = route ? sample(route, fraction.current).at : undefined;
      if (at)
        map.current?.easeTo({
          center: at,
          pitch: 55,
          zoom: 18.5,
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          duration: 200,
        });
    }
    setCamera(value);
  }
  function seek(journey: Journey, value: number) {
    fraction.current = value;
    clock.current = profile
      ? profileTime(profile, value)
      : journey.seconds * value;
    setProgress(value);
    setHolding(false);
    if (value === 1) setPlaying(false);
    move(journey, value, 0, true);
  }
  return (
    <section className="nav-app" ref={shell}>
      <div className="nav-body">
        <div
          className="nav-map"
          data-basemap={style}
          ref={host}
          aria-label="Interactive map of Ann Arbor"
        />

        {!panel && (
          <button
            className="explore-show"
            aria-controls="map-inspector"
            aria-expanded={false}
            aria-label="Show panel"
            title="Show panel"
            onClick={() => setPanel(true)}
          >
            <MapIcon name="search" />
          </button>
        )}
        <aside
          id="map-inspector"
          aria-labelledby="map-inspector-title"
          className="nav-panel"
          data-tools={toolsOpen}
          style={panel ? undefined : { display: "none" }}
        >
          <div className="explore-heading">
            <h2 id="map-inspector-title">
              {mode === "Explore" ? "Ann Arbor" : driving ? "On route" : mode}
            </h2>
            <nav aria-label="Map modes">
              <button
                type="button"
                aria-label="Explore"
                title="Explore Ann Arbor"
                onClick={() =>
                  shell.current
                    ?.querySelector<HTMLInputElement>(".nav-search input")
                    ?.focus()
                }
              >
                <MapIcon name="explore" />
              </button>
              <button
                type="button"
                aria-label="Hide panel"
                title="Hide panel"
                aria-expanded={panel}
                aria-controls="map-inspector"
                onClick={() => {
                  directions.current?.cancelPick();
                  setPanel(false);
                }}
              >
                <MapIcon name="panel" />
              </button>
            </nav>
          </div>
          {mode === "Explore" && (
            <Search map={ready} label="Find a place" onPick={choose} />
          )}
          {object && (
            <CityObjectDetails
              object={object}
              close={() => {
                setObject(null);
                setInspect("");
                update(ready, "selected", empty);
              }}
            />
          )}
          <button
            className="explore-tools-toggle"
            aria-expanded={toolsOpen}
            onClick={() => {
              directions.current?.cancelPick();
              setToolsOpen((open) => !open);
            }}
          >
            {toolsOpen ? "Hide map tools" : "Map tools"}
            <MapIcon name="layers" />
          </button>
          {mode === "Explore" && (
            <details className="campus-shortcuts">
              <summary>
                <MapIcon name="campus" />
                Campus shortcuts
              </summary>
              <div className="nav-shortcuts">
                {places.map((p) => (
                  <button
                    key={p.name}
                    onClick={(e) => {
                      choose(p);
                      const menu = e.currentTarget.closest("details");
                      if (menu) menu.open = false;
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </details>
          )}
          {mode === "Explore" && (
            <Directions
              ref={directions}
              style={loadedStyle}
              active={active}
              measuring={surveyMode !== "Inspect"}
              pin={pin}
              onPickMode={() => setSurveyMode("Inspect")}
            />
          )}
          {(mode === "Drive" || mode === "Autonomous") && route && (
            <>
              <JourneyPlayback
                route={route}
                progress={progress}
                playing={playing}
                seek={(value) => seek(route, value)}
                toggle={() => {
                  if (fraction.current >= 1) {
                    resetDrive();
                    seek(route, 0);
                  }
                  setPlaying(!playing);
                }}
                restart={() => {
                  resetDrive();
                  seek(route, 0);
                  setPlaying(true);
                }}
              />
              <output aria-label="Vehicle speed">
                {playing ? Math.round(routeSpeed * 2.23694) : 0} mph
              </output>
              <label>
                Speed
                <select
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                >
                  {[0.5, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => (
                    <option key={v} value={v}>
                      {v}×
                    </option>
                  ))}
                </select>
              </label>
              <button
                aria-pressed={speed === 8}
                onClick={() => setSpeed(speed === 8 ? 1 : 8)}
              >
                Fast preview
              </button>
              <VehicleOptions value={vehicleSettings} change={tuneVehicle} />
              <label>
                Camera
                <select
                  value={camera}
                  onChange={(e) => switchCamera(e.target.value)}
                >
                  {["Chase", "Hood", "Orbit", "Top-down"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              {attributes?.route === route && attributes.profile === null && (
                <small>
                  Using the routing estimate while mapped road controls are
                  unavailable.
                </small>
              )}
              {!tour && routes.length > 1 && (
                <details>
                  <summary>Alternate routes</summary>
                  <label>
                    Restart on route
                    <select
                      value={idx}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setIdx(n);
                        seek(routes[n], 0);
                      }}
                    >
                      {routes.map((r, i) => (
                        <option key={i} value={i}>
                          {i + 1} · {r.km.toFixed(2)} km ·{" "}
                          {Math.ceil(r.seconds / 60)} min
                        </option>
                      ))}
                    </select>
                  </label>
                </details>
              )}
              {tour?.deliveries && (
                <TourStatus route={tour} progress={progress} />
              )}
              <details>
                <summary>Camera settings</summary>
                <label>
                  Follow zoom
                  <input
                    type="range"
                    min="15"
                    max="21"
                    value={zoom}
                    onChange={(e) => setZoom(+e.target.value)}
                  />
                </label>
                <label>
                  Follow pitch
                  <input
                    type="range"
                    min="15"
                    max="80"
                    value={pitch}
                    onChange={(e) => setPitch(+e.target.value)}
                  />
                </label>
              </details>
              <label className="inline-control">
                <input
                  type="checkbox"
                  checked={mode === "Autonomous"}
                  onChange={(e) =>
                    setMode(e.target.checked ? "Autonomous" : "Drive")
                  }
                />
                Synthetic perception
              </label>
              {mode === "Autonomous" && (
                <PerceptionPanel
                  route={route}
                  progress={progress}
                  layers={layers}
                  change={setLayers}
                />
              )}
              <button
                onClick={() => {
                  switchMode("Explore");
                  fit(route);
                }}
              >
                Exit Navigation
              </button>
            </>
          )}
          {driving && route && (
            <CVVerification
              key={route.points[0].join(",") + route.points.at(-1)?.join(",")}
              route={route}
              progress={progress}
            />
          )}
          {trip && driving && route && (
            <TripSummary
              events={trip.events}
              distance={route.offsets.at(-1) ?? 0}
              seconds={trip.seconds}
              stops={trip.stops}
            />
          )}
          {mode === "Explore" && (
            <>
              <SurveyPanel
                map={ready}
                coordinate={coordinate}
                vertices={vertices}
                mode={surveyMode}
                changeMode={(next) => {
                  directions.current?.cancelPick();
                  setSurveyMode(next);
                }}
                add={addVertex}
                undo={() => setVertices((v) => v.slice(0, -1))}
                clear={() => setVertices([])}
              />
              <CityLayers
                visible={visibleCity}
                change={setVisibleCity}
                opacity={buildingOpacity}
                onOpacity={setBuildingOpacity}
                terrain={terrain}
                onTerrain={setTerrain}
              />
            </>
          )}
          {mode === "Explore" && (
            <>
              <ViewBookmark map={ready} onPitch={setThree} />
              {!object && (inspect || hover) && (
                <output className="explore-selection">
                  {inspect || hover}
                  {inspect && (
                    <button
                      aria-label="Clear selection"
                      onClick={() => {
                        setInspect("");
                        setPin(null);
                        update(ready, "selected", empty);
                      }}
                    >
                      ×
                    </button>
                  )}
                </output>
              )}
            </>
          )}
        </aside>
        {vehicleActive && panel && (
          <DetectionHUD
            reading={sensor.reading}
            counts={sensor.counts}
            holding={holding}
          />
        )}
        <div className="nav-style">
          <button
            className="explore-reset"
            aria-label="Reset camera"
            title="Reset camera"
            onClick={() => {
              if (driving) {
                setThree(true);
                setCamera("Chase");
                setZoom(chaseCamera.zoom);
                setPitch(chaseCamera.pitch);
                if (camera === "Chase" && zoom === 19 && pitch === 66 && route)
                  move(route, fraction.current, 0, true);
              } else
                map.current?.easeTo({
                  center: places[0].at,
                  zoom: three ? 17.25 : 16,
                  pitch: three ? 60 : 0,
                  bearing: three ? -28 : 0,
                  duration: 320,
                });
            }}
          >
            <MapIcon name="reset" />
          </button>
          <label>
            <MapIcon name="layers" />
            <select
              aria-label="Basemap"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
            >
              {["Streets", "Dark", "Satellite"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <button
            className="explore-dimension"
            aria-label={three ? "Switch to 2D" : "Switch to 3D"}
            title={three ? "Switch to 2D" : "Switch to 3D"}
            onClick={() => {
              // Keep the buildings standing until the camera reaches plan view.
              if (!three || !ready || !ready.getPitch()) setThree(!three);
              if (driving) setCamera(three ? "Top-down" : "Chase");
              const current = map.current;
              if (current) {
                const zoom = current.getZoom();
                const lift =
                  zoom >= 14 && zoom < 17.25 ? Math.min(17.25 - zoom, 1.25) : 0;
                const previous = zoomLift.current;
                const undo =
                  previous && Math.abs(previous.zoom - zoom) < 0.01
                    ? previous.lift
                    : 0;
                zoomLift.current = three ? null : { zoom: zoom + lift, lift };
                current.easeTo({
                  pitch: three ? 0 : 60,
                  bearing: three ? 0 : current.getBearing() || -28,
                  zoom: three ? zoom - undo : zoom + lift,
                  duration: 380,
                });
              }
            }}
          >
            {three ? "2D" : "3D"}
          </button>
        </div>
        {three && !driving && <CameraTools map={ready} />}
        {activeGuide?.direction && !activeGuide.passed && (
          <div
            className="nav-maneuver-cue"
            aria-label={`Turn ${activeGuide.direction}`}
          >
            <span aria-hidden="true">
              {activeGuide.direction === "left" ? "↰" : "↱"}
            </span>
            {activeGuide.street && <strong>{activeGuide.street}</strong>}
            <small>
              {Math.max(0, Math.round(activeGuide.turnDistance ?? 0))} m
            </small>
          </div>
        )}
        {driving && route && ["Chase", "Hood", "Orbit"].includes(camera) && (
          <RouteInset route={route} progress={progress} />
        )}
        {message && (
          <div className="nav-notice" role="status">
            {message}
          </div>
        )}
      </div>
    </section>
  );
}

function CameraTools({ map }: { map: CityMap | null }) {
  const tilt = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!map) return;
    const sync = () => {
      if (tilt.current) tilt.current.value = String(Math.round(map.getPitch()));
    };
    sync();
    map.on("pitch", sync);
    return () => {
      map.off("pitch", sync);
    };
  }, [map]);
  return (
    <div className="explore-orbit" role="group" aria-label="3D camera">
      <button
        title="Rotate left"
        aria-label="Rotate left"
        onClick={() => map?.rotateTo(map.getBearing() - 30, { duration: 200 })}
      >
        <MapIcon name="left" />
      </button>
      <label title="Tilt map">
        <MapIcon name="tilt" />
        <input
          aria-label="Tilt map"
          ref={tilt}
          type="range"
          min="5"
          max="75"
          defaultValue="60"
          onChange={(e) => map?.setPitch(Number(e.target.value))}
        />
      </label>
      <button
        title="Rotate right"
        aria-label="Rotate right"
        onClick={() => map?.rotateTo(map.getBearing() + 30, { duration: 200 })}
      >
        <MapIcon name="right" />
      </button>
    </div>
  );
}

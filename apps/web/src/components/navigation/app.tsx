"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import { type Map as CityMap } from "maplibre-gl";
import { featureCollection, lineString, point } from "@turf/turf";
import { controls, empty, update } from "./map-layers";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useWorkspace } from "@/components/workspace/context";
import { SurveyPanel } from "./survey-panel";
import { maxSurveyPoints, type SurveyMode } from "./survey";
import { applyBasemap, cityStyle, outsideLocalBuildings } from "./style";
import type { vehicle } from "./car";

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
  projectPoint,
  type DriveProfile,
} from "./drive-model";
import { RoadDrive } from "./free-drive";
import { FixedClock } from "./vehicle/dynamics";
import { parkedMotion, type VehicleMotion } from "./vehicle/motion";
import {
  DriveRate,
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
const Matching = dynamic(() => import("./matching").then((m) => m.Matching));
const Optimization = dynamic(() =>
  import("./optimization").then((m) => m.Optimization),
);
import { actors, initialLayers } from "./actors";
import { PerceptionPanel } from "./perception-panel";
const SpatialTools = dynamic(() =>
  import("./spatial-tools").then((m) => m.SpatialTools),
);
import { Game, newSession } from "./game";
type Mode =
  | "Game Mode"
  | "Explore"
  | "Route"
  | "Drive"
  | "Street"
  | "Map Lab"
  | "Map Matching"
  | "Optimization"
  | "Autonomous";
const streetChasePitch = 58;
const streetPixelBudget = 1_600_000;

function resizeMap(map: CityMap, street: boolean) {
  let ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (street) {
    const container = map.getContainer();
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const budgetRatio = Math.sqrt(streetPixelBudget / (width * height));
    // MapLibre rounds each backing-store dimension to the nearest pixel.
    ratio = Math.min(
      ratio,
      Math.floor(width * budgetRatio) / width,
      Math.floor(height * budgetRatio) / height,
    );
  }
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
  const { activePath, setGeography } = useWorkspace();
  const active = activePath === "/map";
  const navigate = useSearchParams().get("mode") === "navigate";
  const [surveyMode, setSurveyMode] = useState<SurveyMode>("Inspect");
  const [vertices, setVertices] = useState<Coord[]>([]);
  const [coordinate, setCoordinate] = useState<Coord | null>(null);
  const [buildingOpacity, setBuildingOpacity] = useState(92);
  const [terrain, setTerrain] = useState(false);
  function addVertex(at: Coord) {
    setVertices(current => {
      const last = current.at(-1);
      if (current.length >= maxSurveyPoints || (last?.[0] === at[0] && last[1] === at[1])) return current;
      return [...current, at];
    });
  }
  const measure = useEffectEvent((at: Coord) => {
    if (mode !== "Explore") return false;
    setCoordinate(at);
    if (surveyMode === "Inspect") return false;
    addVertex(at);
    return true;
  });
  const host = useRef<HTMLDivElement>(null),
    shell = useRef<HTMLDivElement>(null),
    map = useRef<CityMap | null>(null),
    benchmarkPose = useRef<ReturnType<typeof sample> | null>(null),
    car = useRef<ReturnType<typeof vehicle> | null>(null);
  const [loadedStyle, setLoadedStyle] = useState<{ map: CityMap } | null>(null),
    [message, setMessage] = useState("Loading Ann Arbor…"),
    [mode, setMode] = useState<Mode>(navigate ? "Route" : "Explore"),
    [style, setStyle] = useState("Streets"),
    [three, setThree] = useState(true),
    [panel, setPanel] = useState(true);
  const ready = loadedStyle?.map ?? null;
  const [origin, setOrigin] = useState<Place>(places[1]),
    [dest, setDest] = useState<Place>(places[2]),
    [target, setTarget] = useState("Destination"),
    [cost, setCost] = useState("auto"),
    [routes, setRoutes] = useState<Journey[]>([]),
    [idx, setIdx] = useState(0),
    [busy, setBusy] = useState(false);
  const [coordinateText, setCoordinateText] = useState("");
  const [tour, setTour] = useState<Journey | null>(null);
  const [visited, setVisited] = useState({
    gis: false,
    optimization: false,
    matching: false,
  });
  const driving = mode === "Drive" || mode === "Autonomous";
  const route = driving && tour ? tour : routes[idx];
  const [gameSession] = useState(newSession),
    [gameStart, setGameStart] = useState<Coord | null>(null);
  const gameThree = useRef(true);
  const priorMode = useRef<Mode>("Explore");
  const gameView = useRef<maplibregl.JumpToOptions | null>(null);
  const [vehicleSettings, setVehicleSettings] = useState(readVehicleSettings);
  const [manualRate, setManualRate] = useState(1);
  function tuneVehicle(settings: VehicleSettings) {
    saveVehicleSettings(settings);
    setVehicleSettings(settings);
    if (car.current?.setPaint(settings.paint)) map.current?.triggerRepaint();
  }
  const currentPaint = useEffectEvent(() => vehicleSettings.paint);
  const street = mode === "Street";
  const vehicleActive = driving || street;
  const resizeForMode = useEffectEvent((map: CityMap) => {
    if (active) resizeMap(map, street);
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
  useCityModels(three ? ready : null, visibleCity);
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
  const roadDrive = useRef<RoadDrive | null>(null),
    freeOrigin = useRef<Coord | null>(null),
    previousCamera = useRef<{
      view: maplibregl.EaseToOptions;
      three: boolean;
    } | null>(null),
    [freeReturn, setFreeReturn] = useState<Mode>("Explore"),
    freeCamera = useRef("Chase"),
    freeResume = useRef(false),
    manualInput = useRef(false),
    freeSeed = useRef({ heading: 0, speed: 0 }),
    routeMotion = useRef(parkedMotion),
    keys = useRef(new Set<string>()),
    pedals = useRef(new Map<number, string>()),
    [freeStart, setFreeStart] = useState<Coord | null>(null),
    [freeReadout, setFreeReadout] = useState(
      "Finding the nearest mapped road…",
    );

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
    if (ready.getLayer("city-cv-review"))
      ready.setLayoutProperty(
        "city-cv-review",
        "visibility",
        visibleCity.cv ? "visible" : "none",
      );
    for (const group of groups)
      for (const layer of cityLayerIds[group]) {
        const showGeometry = group !== "buildings" || (!driving && (layer === "city-building-footprints" ? !three : three));
        if (ready.getLayer(layer))
          ready.setLayoutProperty(
            layer,
            "visibility",
            visibleCity[group] && showGeometry
              ? "visible"
              : "none",
          );
      }
    ready.setFilter("buildings", driving ? null : outsideLocalBuildings);
    ready.setLayoutProperty(
      "buildings",
      "visibility",
      three && visibleCity.buildings ? "visible" : "none",
    );
    ready.setPaintProperty(
      "buildings",
      "fill-extrusion-opacity",
      driving ? 1 : buildingOpacity / 100,
    );
    ready.setLayoutProperty("building-footprints", "visibility", visibleCity.buildings && !three ? "visible" : "none");
    ready.setPaintProperty("building-footprints", "fill-opacity", buildingOpacity / 100);
    ready.setPaintProperty("city-building-footprints", "fill-opacity", buildingOpacity / 100);
    ready.setPaintProperty("city-buildings", "fill-extrusion-opacity", buildingOpacity / 100);
  }, [ready, visibleCity, three, driving, buildingOpacity]);
  useEffect(() => {
    if (!ready) return;
    if (!terrain || mode !== "Explore") {
      if (ready.getTerrain()) ready.setTerrain(null);
      return;
    }
    if (!ready.getSource("elevation-dem")) ready.addSource("elevation-dem", {
      type: "raster-dem", encoding: "terrarium", tileSize: 256, minzoom: 8, maxzoom: 15,
      tiles: [window.location.origin + "/api/realworld/tiles/dem/{z}/{x}/{y}"],
      attribution: "Elevation: <a href='https://registry.opendata.aws/terrain-tiles/'>Terrain Tiles on AWS</a>",
    });
    ready.setTerrain({source:"elevation-dem", exaggeration:1});
  }, [ready, terrain, mode]);
  const [carReady, setCarReady] = useState(false);
  useEffect(() => {
    const m = loadedStyle?.map;
    if (
      !m ||
      m !== map.current ||
      (!vehicleActive && mode !== "Game Mode") ||
      car.current
    )
      return;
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
  const [startPerception, setStartPerception] = useState(false);
  const [layers, setLayers] = useState(initialLayers);
  const request = useRef<AbortController | null>(null),
    fraction = useRef(0),
    [progress, setProgress] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1),
    [routeSpeed, setRouteSpeed] = useState(0),
    [camera, setCamera] = useState("Chase"),
    [pitch, setPitch] = useState<number>(chaseCamera.pitch),
    [zoom, setZoom] = useState<number>(chaseCamera.zoom);
  const selected = useRef<Coord | null>(null);
  const [inspect, setInspect] = useState(""),
    [hover, setHover] = useState("");

  function stopRoute() {
    request.current?.abort();
    setBusy(false);
    setRoutes([]);
    setIdx(0);
    setPlaying(false);
    fraction.current = 0;
    setProgress(0);
    setMessage("");
  }
  function choose(p: Place) {
    selected.current = p.at;
    setCoordinate(p.at);
    if (mode === "Route") {
      stopRoute();
      (target === "Origin" ? setOrigin : setDest)(p);
    }
    map.current?.flyTo({ center: p.at, zoom: 16, duration: 650 });
  }
  const canInspect = useEffectEvent(
    () => mode === "Explore" || mode === "Map Lab",
  );
  const click = useEffectEvent((at: Coord, name: string) => {
    selected.current = at;
    setInspect(
      mode === "Map Lab"
        ? [at[1].toFixed(5), at[0].toFixed(5), name].filter(Boolean).join(" · ")
        : name,
    );
    if (mode === "Route") {
      stopRoute();
      (target === "Origin" ? setOrigin : setDest)({
        at,
        name: name || at.map((x) => x.toFixed(4)).join(", "),
      });
    }
    if (mode === "Street") setFreeStart(at);
  });
  useEffect(() => {
    if (!host.current) return;
    let m: CityMap;
    try {
      maplibregl.setWorkerUrl("/map-runtime/worker.mjs");
      m = new maplibregl.Map({
        container: host.current,
        attributionControl: { compact: true },
        style: cityStyle(),
        center: places[0].at,
        zoom: 16,
        pitch: 53,
        bearing: -22,
        maxBounds: [
          [-84, 42.05],
          [-83.45, 42.5],
        ],
        maxPitch: 85,
        maxTileCacheZoomLevels: 8,
        cancelPendingTileRequestsWhileZooming: false,
        maxZoom: 24,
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
    m.on("style.load", () => {
      controls(m);
      cityIcons(m);
      publishView(m);
      setLoadedStyle({ map: m });
      setMessage("");
    });
    function info(x: number, y: number, select = false) {
      if (!m.getLayer("roads")) return "";
      const f = m.queryRenderedFeatures([x, y], {
        layers: ["buildings", "building-footprints", "names", "roads"],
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
      if (measure([e.lngLat.lng, e.lngLat.lat])) return;
      const layers = cityHitLayers.filter((id) => m.getLayer(id));
      const hit = layers.length
        ? m.queryRenderedFeatures(e.point, { layers })[0]
        : null;
      setObject(
        hit?.properties?.id && hit.properties.source !== "aggregate"
          ? (hit.properties as CityProperties)
          : null,
      );
      click(
        [e.lngLat.lng, e.lngLat.lat],
        hit?.properties?.name || info(e.point.x, e.point.y, canInspect()),
      );
    });
    let lastHover = 0;
    m.on("mousemove", (e) => {
      if (canInspect() && performance.now() - lastHover > 100) {
        lastHover = performance.now();
        setHover(info(e.point.x, e.point.y));
      }
    });
    const ro = new ResizeObserver(() => resizeForMode(m));
    ro.observe(host.current);
    return () => {
      ro.disconnect();
      request.current?.abort();
      map.current = null;
      car.current = null;
      setLoadedStyle(null);
      setCarReady(false);
      m.remove();
    };
  }, []);
  useEffect(() => {
    if (ready && active) resizeMap(ready, street);
    if (ready && !active) ready.stop();
  }, [ready, street, active]);
  useEffect(() => {
    const m = loadedStyle?.map;
    if (!m || m !== map.current || !m.getLayer("paper")) return;
    applyBasemap(m, style);
  }, [style, three, loadedStyle]);
  useEffect(() => {
    const m = loadedStyle?.map;
    if (!m || m !== map.current) return;
    update(
      m,
      "path",
      route && mode !== "Map Matching" && mode !== "Optimization"
        ? featureCollection([lineString(route.points)])
        : empty,
    );
    update(
      m,
      "ends",
      driving && tour
        ? featureCollection([point(tour.points[0])])
        : mode === "Route" || driving
          ? featureCollection([point(origin.at), point(dest.at)])
          : empty,
    );
  }, [route, origin, dest, mode, loadedStyle, driving, tour]);
  useEffect(() => {
    if (mode !== "Explore" && mode !== "Map Lab")
      update(map.current, "selected", empty);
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
    const headingStep =
      angleDelta(currentBearing, heading) *
      (snap ? 1 : 1 - Math.exp(-dt / vehicleSettings.tuning.cameraLag));
    const bearing =
      currentBearing +
      (snap
        ? headingStep
        : Math.max(
            -chaseCamera.maxHeadingStep,
            Math.min(chaseCamera.maxHeadingStep, headingStep),
          ));
    const ease = snap ? 1 : 1 - Math.exp(-dt / chaseCamera.framingDampingMs);
    const targetPitch =
      camera === "Top-down"
        ? 0
        : (framing?.pitch ?? (street ? streetChasePitch : pitch));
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
      if (mode !== "Street" && mode !== "Game Mode") car.current?.set(null);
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
  const lastNavigation = useRef<Mode>("Route");
  function switchMode(next: Mode) {
    if (["Drive", "Autonomous", "Route", "Optimization"].includes(mode))
      lastNavigation.current = mode;
    const current = map.current;
    if (current && mode !== "Game Mode")
      views.current[mode] = {
        center: current.getCenter(),
        zoom: current.getZoom(),
        bearing: current.getBearing(),
        pitch: current.getPitch(),
        padding: current.getPadding(),
      };
    if (next === "Game Mode" && map.current) {
      const m = map.current;
      gameThree.current = three;
      setThree(true);
      setGameStart(mode === "Explore" ? selected.current : null);
      priorMode.current = mode;
      gameView.current = {
        center: m.getCenter(),
        zoom: m.getZoom(),
        bearing: m.getBearing(),
        pitch: m.getPitch(),
        padding: m.getPadding(),
      };
    }
    setPlaying(false);
    setMode(next);
    setSurveyMode("Inspect");
    setObject(null);
    if (
      next === "Map Lab" ||
      next === "Map Matching" ||
      next === "Optimization"
    )
      setVisited((v) => ({
        ...v,
        [next === "Map Lab"
          ? "gis"
          : next === "Optimization"
            ? "optimization"
            : "matching"]: true,
      }));
    setPanel(true);
    const m = map.current;
    if (m && mode === "Street" && previousCamera.current) {
      m.easeTo({ ...previousCamera.current.view, duration: 450 });
      setThree(previousCamera.current.three);
      previousCamera.current = null;
    } else if (mode === "Game Mode" && gameView.current) {
      setThree(gameThree.current);
      m?.jumpTo(
        views.current[next] ??
          (next === priorMode.current
            ? gameView.current
            : {
                center: places[0].at,
                zoom: 16,
                bearing: -22,
                pitch: 53,
                padding: { top: 0, right: 0, left: 0, bottom: 0 },
              }),
      );
      car.current?.set(null);
    } else m?.setPadding({ top: 0, bottom: 0, right: 0, left: 0 });
  }
  function fit(r: Journey) {
    const bounds = new maplibregl.LngLatBounds();
    for (const p of r.points) bounds.extend(p);
    map.current?.fitBounds(bounds, {
      padding: 55,
      pitch: 0,
      maxZoom: 17,
      duration: 550,
    });
  }
  async function calculate() {
    stopRoute();
    const ctrl = new AbortController();
    request.current = ctrl;
    setBusy(true);
    try {
      const res = await fetch(
        "/api/map/route?" +
          new URLSearchParams({
            from: origin.at.join(","),
            to: dest.at.join(","),
            mode: cost,
          }),
        { signal: ctrl.signal },
      );
      const d = await res.json();
      if (!res.ok) throw Error(d.error);
      if (ctrl.signal.aborted) return;
      setRoutes(d.routes);
      fit(d.routes[0]);
      setMessage("");
    } catch (e) {
      if (!ctrl.signal.aborted)
        setMessage(e instanceof Error ? e.message : "Routing unavailable");
    } finally {
      if (request.current === ctrl) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  const primary =
    mode === "Game Mode"
      ? "Game Mode"
      : mode === "Explore" || mode === "Street"
        ? "Explore"
        : mode === "Map Lab" || mode === "Map Matching"
          ? "Labs"
          : "Navigate";
  const syncMode = useEffectEvent(() => {
    if (!active) return;
    if (navigate && primary !== "Navigate") switchMode(lastNavigation.current);
    if (!navigate && primary === "Navigate") switchMode("Explore");
  });
  useEffect(() => {
    syncMode();
  }, [active, navigate]);

  function resetDrive() {
    completedStops.current.clear();
    elapsed.current = 0;
    clock.current = 0;
    setTrip(null);
    sensor.reset();
    setHolding(false);
  }
  function startDrive(selectedTour: Journey | null, perception: boolean) {
    setTour(selectedTour);
    fraction.current = 0;
    setProgress(0);
    resetDrive();
    setCamera("Chase");
    setPitch(chaseCamera.pitch);
    setZoom(chaseCamera.zoom);
    setThree(true);
    switchMode(perception ? "Autonomous" : "Drive");
    setPlaying(true);
  }
  function startFree() {
    const m = map.current;
    if (!m) return;
    const center = m.getCenter();
    previousCamera.current = {
      view: {
        center,
        zoom: m.getZoom(),
        bearing: m.getBearing(),
        pitch: m.getPitch(),
        padding: m.getPadding(),
      },
      three,
    };
    setFreeReturn(mode);
    freeCamera.current = camera;
    freeResume.current = driving && playing;
    manualInput.current = false;
    freeSeed.current = {
      heading: driving
        ? (benchmarkPose.current?.bearing ?? m.getBearing())
        : m.getBearing(),
      speed: driving && playing ? routeMotion.current.speed : 0,
    };
    freeOrigin.current =
      driving && route
        ? sample(route, fraction.current).at
        : (selected.current ?? [center.lng, center.lat]);
    setFreeStart(freeOrigin.current);
    setFreeReadout("Finding the nearest mapped road…");
    setCamera("Chase");
    setPitch(chaseCamera.pitch);
    setZoom(chaseCamera.zoom);
    setThree(true);
    if (!driving) {
      elapsed.current = 0;
      sensor.reset();
    }
    switchMode("Street");
  }
  function returnFromFree() {
    const returning = freeReturn;
    const position = roadDrive.current?.pose().at;
    const journey = tour ?? routes[idx];
    setCamera(freeCamera.current);
    switchMode(returning);
    // Road snapping may displace the car before the driver supplies input.
    // Returning immediately restores the saved route position in that case.
    if (
      journey &&
      (returning === "Drive" || returning === "Autonomous") &&
      !manualInput.current
    ) {
      seek(journey, fraction.current);
      setPlaying(freeResume.current && fraction.current < 1);
      return;
    }
    if (
      (returning === "Drive" || returning === "Autonomous") &&
      journey &&
      position
    ) {
      let near = 12;
      let progress: number | undefined;
      for (let i = 1; i < journey.points.length; i++) {
        const hit = projectPoint(
          position,
          journey.points[i - 1],
          journey.points[i],
        );
        if (hit.gap >= near) continue;
        near = hit.gap;
        const distance =
          journey.offsets[i - 1] +
          hit.fraction * (journey.offsets[i] - journey.offsets[i - 1]);
        progress = distance / journey.offsets.at(-1)!;
      }
      if (progress !== undefined) {
        seek(journey, progress);
        setPlaying(freeResume.current && progress < 1);
      } else {
        setMessage("Route paused · the manual drive left the planned route.");
      }
    }
  }
  const freeFrame = useEffectEvent((dt: number, snap: boolean) => {
    const drive = roadDrive.current;
    if (!drive) return;
    const movement = keys.current;
    const touch = pedals.current.size ? [...pedals.current.values()] : [];
    const held = (key: string) => movement.has(key) || touch.includes(key);
    const accelerate = held("w") || held("arrowup");
    const reverse = held("s") || held("arrowdown");
    const turn =
      Number(held("d") || held("arrowright")) -
      Number(held("a") || held("arrowleft"));
    if (accelerate || reverse || turn || held(" ")) manualInput.current = true;
    const pose = drive.step(
      dt / 1000,
      Number(accelerate) - Number(reverse),
      turn,
      held(" "),
      manualRate,
      vehicleSettings.tuning,
    );
    vehicleCamera(pose, dt, snap);
    if (car.current) car.current.sensors.group.visible = false;
    if (freeReturn === "Explore") elapsed.current = pose.motion.time;
    sensor.sample(
      pose.at,
      pose.bearing,
      pose.speed,
      elapsed.current,
      freeReturn === "Explore",
    );
    return pose;
  });
  const snapStreet = useEffectEvent(() => { if (active) freeFrame(0, true); });
  useEffect(() => {
    if (mode !== "Street" || !loadedStyle || !freeStart) return;
    const ctrl = new AbortController();
    drivingFeatures([freeStart], ctrl.signal, 0.013)
      .then((features) => {
        if (ctrl.signal.aborted) return;
        roadDrive.current = new RoadDrive(
          features,
          freeStart,
          freeSeed.current.heading,
          freeSeed.current.speed,
        );
        snapStreet();
      })
      .catch((error) => {
        if (!ctrl.signal.aborted)
          setFreeReadout(
            error instanceof Error
              ? error.message
              : "No mapped road is available.",
          );
      });
    return () => {
      ctrl.abort();
      roadDrive.current = null;
    };
  }, [mode, loadedStyle, freeStart]);
  useEffect(() => {
    if (!active || mode !== "Street" || !loadedStyle || !freeStart) return;
    const current = loadedStyle.map;
    let raf = 0,
      last: number | undefined,
      previousReport = 0;
    function step(now: number) {
      const dt = last === undefined ? 0 : Math.min(80, now - last);
      last = now;
      const pose = freeFrame(dt, false);
      if (pose && now - previousReport > 250) {
        previousReport = now;
        setFreeReadout(
          pose.road + " · " + Math.round(pose.speed * 3.6) + " km/h",
        );
      }
      raf = requestAnimationFrame(step);
    }
    raf = requestAnimationFrame(step);
    const textInput = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      !!target.closest("input,select,textarea");
    const valid = new Set([
      "w",
      "a",
      "s",
      "d",
      "arrowup",
      "arrowleft",
      "arrowdown",
      "arrowright",
      " ",
    ]);
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (
        !valid.has(key) ||
        textInput(e.target) ||
        (key === " " &&
          e.target instanceof HTMLElement &&
          !!e.target.closest("button")) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      e.preventDefault();
      keys.current.add(key);
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const clear = () => {
      keys.current.clear();
      pedals.current.clear();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    current.keyboard.disable();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      current.keyboard.enable();
      clear();
    };
  }, [active, mode, loadedStyle, freeStart]);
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
      const at =
        mode === "Street"
          ? roadDrive.current?.pose().at
          : route
            ? sample(route, fraction.current).at
            : undefined;
      if (at)
        map.current?.easeTo({
          center: at,
          pitch: 55,
          zoom: 18.5,
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          duration: 350,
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
      <header className="nav-bar">
        <h1>Map</h1>
        <nav aria-label="Map modes">
          {(["Explore", "Navigate", "Game Mode", "Labs"] as const).map((x) => (
            <button
              key={x}
              aria-pressed={primary === x}
              onClick={() => {
                if (primary === x) {
                  setPanel(true);
                  return;
                }
                if (x === "Explore" || x === "Navigate") {
                  const url = new URL(window.location.href);
                  if (x === "Navigate") url.searchParams.set("mode", "navigate");
                  else url.searchParams.delete("mode");
                  window.history.pushState(null, "", url);
                }
                switchMode(
                  x === "Game Mode"
                    ? "Game Mode"
                    : x === "Navigate"
                      ? mode === "Game Mode" &&
                        [
                          "Autonomous",
                          "Drive",
                          "Route",
                          "Optimization",
                        ].includes(priorMode.current)
                        ? priorMode.current
                        : lastNavigation.current
                      : x === "Labs"
                        ? "Map Matching"
                        : "Explore",
                );
              }}
            >
              {x}
            </button>
          ))}
        </nav>
        <button
          onClick={() => setPanel(!panel)}
          aria-controls="map-inspector"
          aria-expanded={panel}
        >
          {panel ? "Hide panel" : "Show panel"}
        </button>
      </header>
      <div className="nav-body">
        <div
          className="nav-map"
          ref={host}
          aria-label="Interactive map of Ann Arbor"
        />

        {mode === "Game Mode" && ready && (
          <Game
            map={ready}
            session={gameSession}
            start={gameStart}
            show={panel}
            rate={manualRate}
            changeRate={setManualRate}
            settings={vehicleSettings}
            changeSettings={tuneVehicle}
            draw={(at, bearing, motion, dt) => {
              if (car.current?.set(at, bearing, true, motion, dt))
                ready.triggerRepaint();
              if (car.current) car.current.sensors.group.visible = false;
            }}
          />
        )}
        <aside
          id="map-inspector"
          aria-labelledby="map-inspector-title"
          className="nav-panel"
          style={
            panel && mode !== "Game Mode" ? undefined : { display: "none" }
          }
        >
          {primary === "Labs" && (
            <div className="context-tabs">
              <button
                aria-pressed={mode === "Map Matching"}
                onClick={() => switchMode("Map Matching")}
              >
                GPS matching
              </button>
              <button
                aria-pressed={mode === "Map Lab"}
                onClick={() => switchMode("Map Lab")}
              >
                Spatial tools
              </button>
            </div>
          )}
          {mode === "Street" && (
            <button onClick={returnFromFree}>
              {freeReturn === "Drive" || freeReturn === "Autonomous"
                ? "Return to route"
                : "Return to map"}
            </button>
          )}
          {mode === "Optimization" && (
            <button onClick={() => switchMode("Route")}>Back to route</button>
          )}
          <h2 id="map-inspector-title">
            {mode === "Explore"
              ? "Ann Arbor"
              : mode === "Route"
                ? "Plan a route"
                : driving
                  ? "On route"
                  : mode}
          </h2>
          {mode === "Explore" && (
            <Search label="Find a place" onPick={choose} />
          )}
          {(mode === "Explore" || mode === "Route") && (
            <>
              {mode === "Route" && (
                <>
                  <div className="endpoint-picker">
                    {(
                      [
                        ["Origin", origin],
                        ["Destination", dest],
                      ] as const
                    ).map(([key, place]) => (
                      <button
                        key={key}
                        aria-pressed={target === key}
                        onClick={() => setTarget(key)}
                      >
                        <small>{key === "Origin" ? "From" : "To"}</small>
                        {place.name}
                      </button>
                    ))}
                  </div>
                  <small>Search, choose a shortcut or click the map.</small>
                </>
              )}
              {mode === "Route" && (
                <>
                  <Search label="Find endpoint" onPick={choose} />
                  <form
                    className="nav-coordinate-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fields = coordinateText
                        .split(",")
                        .map((s) => s.trim());
                      const [lat, lon] = fields.map(Number);
                      if (
                        fields.length !== 2 ||
                        fields.some((value) => !value) ||
                        !(
                          lat >= 42.1 &&
                          lat <= 42.45 &&
                          lon >= -83.95 &&
                          lon <= -83.5
                        )
                      ) {
                        setMessage(
                          "Enter Ann Arbor latitude and longitude, separated by a comma.",
                        );
                        return;
                      }
                      choose({
                        name: lat.toFixed(5) + ", " + lon.toFixed(5),
                        at: [lon, lat],
                      });
                      setCoordinateText("");
                    }}
                  >
                    <label>
                      Coordinates
                      <input
                        value={coordinateText}
                        onChange={(e) => setCoordinateText(e.target.value)}
                        placeholder="Latitude, longitude"
                        required
                      />
                    </label>
                    <button>Set {target.toLowerCase()}</button>
                  </form>
                </>
              )}
              <details>
                <summary>Campus shortcuts</summary>
                <div className="nav-shortcuts">
                  {places.map((p) => (
                    <button key={p.name} onClick={() => choose(p)}>
                      {p.name}
                    </button>
                  ))}
                </div>
              </details>
            </>
          )}
          {mode === "Explore" && (
            <button onClick={startFree}>3D ground view</button>
          )}
          {mode === "Route" && (
            <>
              <button
                onClick={() => {
                  stopRoute();
                  setOrigin(dest);
                  setDest(origin);
                }}
              >
                Swap endpoints
              </button>
              <label>
                Travel mode
                <select
                  value={cost}
                  onChange={(e) => {
                    stopRoute();
                    setCost(e.target.value);
                  }}
                >
                  <option value="auto">Driving</option>
                  <option value="pedestrian">Walking</option>
                  <option value="bicycle">Cycling</option>
                </select>
              </label>
              <button
                className="nav-primary"
                disabled={busy || !ready}
                onClick={calculate}
              >
                {busy ? "Calculating…" : "Calculate route"}
              </button>
              {route && (
                <>
                  <label>
                    Route options
                    <select
                      value={idx}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setIdx(n);
                        fit(routes[n]);
                        fraction.current = 0;
                        setProgress(0);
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
                  <button
                    className="nav-primary"
                    onClick={() => {
                      startDrive(null, startPerception);
                    }}
                  >
                    Start 3D Navigation
                  </button>
                  <label className="inline-control">
                    <input
                      type="checkbox"
                      checked={startPerception}
                      onChange={(e) => setStartPerception(e.target.checked)}
                    />
                    Start with synthetic perception
                  </label>
                  <button onClick={() => switchMode("Optimization")}>
                    Add stops &amp; optimize
                  </button>
                  <details>
                    <summary>Turn-by-turn directions</summary>
                    <ol>
                      {route.turns.map((t, i) => (
                        <li key={i}>{t.instruction}</li>
                      ))}
                    </ol>
                  </details>
                </>
              )}
            </>
          )}
          {visited.matching && (
            <div className="nav-tool" hidden={mode !== "Map Matching"}>
              <Matching
                map={mode === "Map Matching" ? ready : null}
                route={route}
                busy={busy}
                calculate={calculate}
              />
            </div>
          )}
          {visited.optimization && (
            <div className="nav-tool" hidden={mode !== "Optimization"}>
              <Optimization
                key={[...origin.at, ...dest.at].join(",")}
                origin={origin}
                destination={dest}
                map={mode === "Optimization" ? ready : null}
                drive={(r) => startDrive(r, false)}
              />
            </div>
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
              <button onClick={startFree}>Take manual control</button>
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
                  switchMode(tour ? "Optimization" : "Route");
                  fit(route);
                }}
              >
                Exit Navigation
              </button>
            </>
          )}
          {mode === "Street" && (
            <>
              <small>
                Road-snapped free drive · WASD or arrows · Space to brake
              </small>
              <output>{freeReadout}</output>
              <DriveRate value={manualRate} change={setManualRate} />
              <VehicleOptions value={vehicleSettings} change={tuneVehicle} />
              <label>
                Camera
                <select
                  value={camera}
                  onChange={(e) => switchCamera(e.target.value)}
                >
                  {["Chase", "Hood", "Orbit"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <div
                className="context-tabs"
                aria-label="Manual driving controls"
              >
                {[
                  ["Steer left", "a", "←"],
                  ["Reverse", "s", "Reverse"],
                  ["Brake", " ", "Brake"],
                  ["Drive", "w", "Drive"],
                  ["Steer right", "d", "→"],
                ].map(([label, key, text]) => (
                  <button
                    key={label}
                    aria-label={label}
                    style={{ touchAction: "none" }}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      pedals.current.set(e.pointerId, key);
                    }}
                    onLostPointerCapture={(e) => {
                      pedals.current.delete(e.pointerId);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === " " || e.key === "Enter")
                        keys.current.add(key);
                    }}
                    onKeyUp={() => {
                      keys.current.delete(key);
                    }}
                    onBlur={() => {
                      keys.current.delete(key);
                    }}
                  >
                    {text}
                  </button>
                ))}
              </div>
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
          {(mode === "Explore" || mode === "Map Lab") && (
            <>
              {mode === "Explore" && <SurveyPanel map={ready} coordinate={coordinate} vertices={vertices} mode={surveyMode}
                changeMode={setSurveyMode} add={addVertex} undo={() => setVertices(v => v.slice(0,-1))} clear={() => setVertices([])} />}
              <CityLayers visible={visibleCity} change={setVisibleCity} opacity={buildingOpacity} onOpacity={setBuildingOpacity} terrain={terrain} onTerrain={setTerrain} />
            </>
          )}
          {object && (
            <CityObjectDetails object={object} close={() => setObject(null)} />
          )}
          {visited.gis && (
            <div className="nav-tool" hidden={mode !== "Map Lab"}>
              <SpatialTools map={ready} active={mode === "Map Lab"} />
            </div>
          )}
          {(mode === "Explore" || mode === "Map Lab") && (
            <output>
              {inspect || hover || "Select a map object to inspect it."}
            </output>
          )}
        </aside>
        {vehicleActive && panel && (
          <DetectionHUD
            reading={sensor.reading}
            counts={sensor.counts}
            holding={holding}
          />
        )}
        <div
          className="nav-style"
          style={mode === "Game Mode" ? { display: "none" } : undefined}
        >
          <button
            onClick={() => {
              setThree(true);
              if (driving) {
                setCamera("Chase");
                setZoom(chaseCamera.zoom);
                setPitch(chaseCamera.pitch);
                if (camera === "Chase" && zoom === 19 && pitch === 66 && route)
                  move(route, fraction.current, 0, true);
              } else if (mode === "Street" && map.current) {
                const at = places[0].at;
                setFreeStart(at);
                setCamera("Chase");
              } else
                map.current?.easeTo({
                  center: places[0].at,
                  zoom: 16,
                  pitch: 53,
                  bearing: -22,
                  duration: 600,
                });
            }}
          >
            Reset camera
          </button>
          <label>
            Basemap
            <select value={style} onChange={(e) => setStyle(e.target.value)}>
              {["Streets", "Dark", "Satellite"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <button
            onClick={() => {
              setThree(!three);
              if (driving) setCamera(three ? "Top-down" : "Chase");
              if (mode === "Street" && three) returnFromFree();
              map.current?.easeTo({ pitch: three ? 0 : 53 });
            }}
          >
            {three ? "Switch to 2D" : "Switch to 3D"}
          </button>
        </div>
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

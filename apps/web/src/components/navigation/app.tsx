"use client";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import * as maplibregl from "maplibre-gl";
import { type Map as CityMap } from "maplibre-gl";
import { featureCollection, lineString, point } from "@turf/turf";
import { controls, empty, update } from "./map-layers";
import dynamic from "next/dynamic";
import { cityStyle } from "./style";
import type { vehicle } from "./car";

import { places, sample, type Place, type Journey, type Coord } from "./routes";
import { JourneyPlayback } from "./journey-playback";
import {
  offsetMeters,
  streetCamera,
  type StreetContext,
} from "./street-camera";
import { RouteInset } from "./route-inset";
import { Search } from "./search";
const Street = dynamic(() => import("./street").then((m) => m.Street));
const Matching = dynamic(() => import("./matching").then((m) => m.Matching));
const Optimization = dynamic(() =>
  import("./optimization").then((m) => m.Optimization),
);
import { actors, initialLayers } from "./actors";
import { PerceptionPanel } from "./perception-panel";
const SpatialTools = dynamic(() =>
  import("./spatial-tools").then((m) => m.SpatialTools),
);
type Mode =
  | "Explore"
  | "Route"
  | "Drive"
  | "Street"
  | "Map Lab"
  | "Map Matching"
  | "Optimization"
  | "Autonomous";
function TourStatus({
  route,
  progress,
  open,
}: {
  route: Journey;
  progress: number;
  open: (context: StreetContext) => void;
}) {
  const next = route.stopFractions?.filter((f) => f <= progress).length ?? 0,
    stops = route.deliveries ?? [];
  return (
    <div>
      <b>
        {next} of {stops.length} stops completed
      </b>
      {stops[next] && (
        <p>
          Next · {stops[next].name}{" "}
          <button
            onClick={() =>
              open({ at: stops[next].at, label: stops[next].name })
            }
          >
            Photos near stop
          </button>
        </p>
      )}
    </div>
  );
}
export default function NavigationApp() {
  const host = useRef<HTMLDivElement>(null),
    shell = useRef<HTMLDivElement>(null),
    map = useRef<CityMap | null>(null),
    car = useRef<ReturnType<typeof vehicle> | null>(null);
  const [loadedStyle, setLoadedStyle] = useState<{ map: CityMap } | null>(null),
    [message, setMessage] = useState("Loading Ann Arbor…"),
    [mode, setMode] = useState<Mode>("Explore"),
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
  const [tour, setTour] = useState<Journey | null>(null);
  const [visited, setVisited] = useState({
    gis: false,
    optimization: false,
    matching: false,
  });
  const driving = mode === "Drive" || mode === "Autonomous";
  const route = driving && tour ? tour : routes[idx];
  const [carReady, setCarReady] = useState(false);
  useEffect(() => {
    const m = loadedStyle?.map;
    if (!m || m !== map.current || !driving || car.current) return;
    let cancelled = false;
    import("./car")
      .then(({ vehicle }) => {
        if (cancelled || m !== map.current || !m.getLayer("paper")) return;
        const model = vehicle();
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
  }, [loadedStyle, driving]);
  const [startPerception, setStartPerception] = useState(false);
  const [layers, setLayers] = useState(initialLayers);
  const request = useRef<AbortController | null>(null),
    fraction = useRef(0),
    [progress, setProgress] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1),
    [camera, setCamera] = useState("Overhead"),
    [pitch, setPitch] = useState(58),
    [zoom, setZoom] = useState(19);
  const [photo, setPhoto] = useState<StreetContext | null>(null),
    [photoVisible, setPhotoVisible] = useState(false),
    [expanded, setExpanded] = useState(false);
  const photoPose = useRef({ at: places[0].at, heading: 0 }),
    selected = useRef<Coord | null>(null),
    look = useRef(0);
  const recordPose = useCallback((at: Coord, heading: number) => {
    photoPose.current = { at, heading };
  }, []);
  const groundReturn = useRef<Mode>("Explore");
  function openPhoto(context: StreetContext) {
    setPlaying(false);
    const heading = photo
      ? photoPose.current.heading
      : (map.current?.getBearing() ?? 0);
    recordPose(context.at, heading);
    setPhotoVisible(false);
    setPhoto({ ...context, heading });
    setExpanded(false);
  }
  function exitPhoto(ground = false) {
    const { at, heading } = photoPose.current;
    setPhoto(null);
    if (ground && driving) {
      setCamera("Driver View");
      return;
    }
    if (ground) {
      if (mode !== "Street") groundReturn.current = mode;
      switchMode("Street");
      setStreetCenter(at);
      if (map.current)
        map.current.jumpTo(streetCamera(map.current, at, heading));
      return;
    }
    if (driving) setCamera("Free");
    if (mode === "Street") switchMode(groundReturn.current);
    map.current?.easeTo({
      center: at,
      bearing: heading,
      pitch: 50,
      zoom: 17,
      duration: 420,
    });
  }
  const [inspect, setInspect] = useState(""),
    [hover, setHover] = useState(""),
    [streetCenter, setStreetCenter] = useState<Coord>(places[0].at);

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
    if (mode === "Route") {
      stopRoute();
      (target === "Origin" ? setOrigin : setDest)(p);
    }
    map.current?.flyTo({ center: p.at, zoom: 16, duration: 650 });
    if (mode === "Street") setStreetCenter(p.at);
  }
  const photoFromMarker = useEffectEvent(openPhoto);
  const canInspect = useEffectEvent(
    () => mode === "Explore" || mode === "Map Lab",
  );
  const click = useEffectEvent((at: Coord, name: string) => {
    if (photo) {
      openPhoto({ at });
      return;
    }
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
    if (mode === "Street" && map.current) {
      setStreetCenter(at);
      map.current.jumpTo(
        streetCamera(map.current, at, map.current.getBearing()),
      );
    }
  });
  useEffect(() => {
    if (!host.current) return;
    let m: CityMap;
    try {
      maplibregl.setWorkerUrl("/map-runtime/worker.mjs");
      m = new maplibregl.Map({
        container: host.current,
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
    m.addControl(new maplibregl.NavigationControl(), "bottom-right");
    if (shell.current)
      m.addControl(
        new maplibregl.FullscreenControl({ container: shell.current }),
        "bottom-right",
      );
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
      setLoadedStyle({ map: m });
      setMessage("");
    });
    function info(x: number, y: number, select = false) {
      if (!m.getLayer("roads")) return "";
      const f = m.queryRenderedFeatures([x, y], {
        layers: ["buildings", "names", "roads"],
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
      const f = m.getLayer("photos-point")
        ? m.queryRenderedFeatures(e.point, { layers: ["photos-point"] })[0]
        : null;
      if (f?.geometry.type === "Point") {
        photoFromMarker({
          at: f.geometry.coordinates as Coord,
          id: String(f.properties.id),
        });
        return;
      }
      click(
        [e.lngLat.lng, e.lngLat.lat],
        info(e.point.x, e.point.y, canInspect()),
      );
    });
    let lastHover = 0;
    m.on("mousemove", (e) => {
      if (canInspect() && performance.now() - lastHover > 100) {
        lastHover = performance.now();
        setHover(info(e.point.x, e.point.y));
      }
    });
    const ro = new ResizeObserver(() => m.resize());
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
    const m = loadedStyle?.map;
    if (!m || m !== map.current || !m.getLayer("paper")) return;
    const dark = style === "Dark";
    m.setPaintProperty(
      "paper",
      "background-color",
      dark ? "#202c30" : "#e6e5d9",
    );
    m.setPaintProperty("roads", "line-color", dark ? "#738181" : "#fafaf3");
    m.setPaintProperty(
      "buildings",
      "fill-extrusion-color",
      dark ? "#596868" : "#bdbaaa",
    );
    m.setPaintProperty("names", "text-color", dark ? "#f6f9f5" : "#273a39");
    m.setPaintProperty(
      "names",
      "text-halo-color",
      dark ? "#293831" : "#fffdf6",
    );
    m.setPaintProperty("park", "fill-color", dark ? "#31483c" : "#b1cea9");
    m.setLayoutProperty(
      "satellite",
      "visibility",
      style === "Satellite" ? "visible" : "none",
    );
    m.setPaintProperty(
      "roads",
      "line-opacity",
      style === "Satellite" ? 0.4 : 1,
    );
    m.setLayoutProperty("buildings", "visibility", three ? "visible" : "none");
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
  const markers = useCallback(
    (p: { id: string; at: Coord }[]) =>
      update(
        map.current,
        "photos",
        featureCollection(p.map((x) => point(x.at, { id: x.id }))),
      ),
    [],
  );
  useEffect(() => {
    if (!photo) markers([]);
    if (mode !== "Explore" && mode !== "Map Lab")
      update(map.current, "selected", empty);
  }, [mode, markers, photo]);
  const percent = Math.round(progress * 10000) / 100;
  useEffect(() => {
    const m = loadedStyle?.map;
    if (m && m === map.current && m.getLayer("path-line"))
      m.setPaintProperty(
        "path-line",
        "line-gradient",
        driving
          ? [
              "step",
              ["line-progress"],
              "#a5bdbb",
              Math.max(0.00001, percent / 100),
              "#1679db",
            ]
          : undefined,
      );
  }, [loadedStyle, driving, percent]);
  function move(r: Journey, p: number, dt: number, snap: boolean) {
    const m = map.current;
    if (!m?.getLayer("paper")) return;
    const pos = sample(r, p);
    car.current?.set(
      pos.at,
      pos.bearing,
      camera !== "Driver View" && camera !== "Free Look",
    );
    if (car.current) {
      car.current.sensors.group.visible = mode === "Autonomous";
      if (mode === "Autonomous")
        car.current.sensors.update(actors(r, p), layers);
    }
    m.triggerRepaint();
    if (["Driver View", "Behind Car", "Free Look"].includes(camera)) {
      const goal = pos.bearing + (camera === "Free Look" ? look.current : 0);
      const delta = ((goal - m.getBearing() + 540) % 360) - 180;
      const bearing =
        m.getBearing() + delta * (snap ? 1 : 1 - Math.exp(-dt / 160));
      m.jumpTo({
        ...streetCamera(m, pos.at, bearing, camera === "Behind Car"),
        padding: { top: 0, bottom: 0, left: 0, right: 0 },
      });
      return;
    }
    if (camera !== "Free") {
      const heading = camera === "Top-down" ? 0 : pos.bearing;
      const delta = ((heading - m.getBearing() + 540) % 360) - 180;
      m.jumpTo({
        center: pos.at,
        bearing: m.getBearing() + delta * (snap ? 1 : 1 - Math.exp(-dt / 250)),
        pitch: camera === "Top-down" ? 0 : pitch,
        zoom,
        padding: {
          top: Math.round(m.getCanvas().clientHeight * 0.18),
          right: 0,
          bottom: 0,
          left: 0,
        },
      });
    }
  }
  const frame = useEffectEvent(move);
  useEffect(() => {
    if (
      !loadedStyle ||
      loadedStyle.map !== map.current ||
      photo ||
      (mode !== "Drive" && mode !== "Autonomous") ||
      !route
    ) {
      car.current?.set(null);
      map.current?.triggerRepaint();
      return;
    }
    frame(route, fraction.current, 0, true);
    if (!playing) return;
    let last = performance.now(),
      raf = 0,
      tick = 0;
    function step(now: number) {
      const dt = now - last;
      last = now;
      const previous = fraction.current;
      fraction.current = Math.min(
        1,
        fraction.current + (dt * speed) / (route.seconds * 1000),
      );
      const stop = route.stopFractions?.find(
        (f) => f > previous && f <= fraction.current && f < 1,
      );
      if (stop !== undefined) {
        fraction.current = stop;
        frame(route, stop, dt, false);
        setProgress(stop);
        setPlaying(false);
        return;
      }
      frame(route, fraction.current, dt, false);
      if (now - tick > 180 || fraction.current === 1) {
        tick = now;
        setProgress(fraction.current);
      }
      if (fraction.current < 1) raf = requestAnimationFrame(step);
      else setPlaying(false);
    }
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [
    route,
    playing,
    speed,
    mode,
    camera,
    zoom,
    pitch,
    loadedStyle,
    layers,
    carReady,
    photo,
  ]);
  function switchMode(next: Mode) {
    setPlaying(false);
    setPhoto(null);
    setMode(next);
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
    map.current?.setPadding({ top: 0, bottom: 0, right: 0, left: 0 });
    if (next === "Street" && map.current) {
      const p = map.current.getCenter();
      const at: Coord = selected.current ?? [p.lng, p.lat];
      setThree(true);
      setStreetCenter(at);
      map.current.jumpTo(streetCamera(map.current, at, map.current.getBearing()));
    } else if (mode === "Street")
      map.current?.easeTo({ pitch: three ? 53 : 0, zoom: 16 });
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
    mode === "Explore" || mode === "Street"
      ? "Explore"
      : mode === "Map Lab" || mode === "Map Matching"
        ? "Labs"
        : "Navigate";
  function startDrive(selectedTour: Journey | null, perception: boolean) {
    setTour(selectedTour);
    fraction.current = 0;
    setProgress(0);
    if (selectedTour) setCamera("Behind Car");
    switchMode(perception ? "Autonomous" : "Drive");
    setPlaying(true);
  }
  function groundStep(meters: number) {
    const m = map.current;
    if (!m) return;
    const at = offsetMeters(streetCenter, m.getBearing(), meters);
    setStreetCenter(at);
    m.jumpTo(streetCamera(m, at, m.getBearing()));
  }
  const dragLook = useEffectEvent((delta: number) => {
    const m = map.current;
    if (!m) return;
    if (mode === "Street")
      m.jumpTo(streetCamera(m, streetCenter, m.getBearing() + delta));
    else if (route) {
      look.current = (look.current + delta) % 360;
      move(route, fraction.current, 0, true);
    }
  });
  useEffect(() => {
    if (
      !ready ||
      ready !== map.current ||
      photo ||
      (mode !== "Street" && (!driving || camera !== "Free Look"))
    )
      return;
    const canvas = ready.getCanvas();
    let last: number | null = null;
    const down = (e: PointerEvent) => {
      last = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    };
    const mouse = (e: PointerEvent) => {
      if (last !== null) {
        dragLook((e.clientX - last) * 0.35);
        last = e.clientX;
      }
    };
    const end = () => {
      last = null;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        e.stopImmediatePropagation();
        dragLook(e.key === "ArrowLeft" ? -10 : 10);
      }
    };
    ready.dragPan.disable();
    ready.dragRotate.disable();
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", mouse);
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("lostpointercapture", end);
    canvas.addEventListener("keydown", key, true);
    return () => {
      ready.dragPan.enable();
      ready.dragRotate.enable();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", mouse);
      canvas.removeEventListener("pointerup", end);
      canvas.removeEventListener("pointercancel", end);
      canvas.removeEventListener("lostpointercapture", end);
      canvas.removeEventListener("keydown", key, true);
    };
  }, [ready, mode, driving, camera, photo]);
  function seek(journey: Journey, value: number) {
    fraction.current = value;
    setProgress(value);
    if (value === 1) setPlaying(false);
    move(journey, value, 0, true);
  }
  return (
    <section className="nav-app" ref={shell}>
      <header className="nav-bar">
        <h1>MAP</h1>
        <nav aria-label="Map modes">
          {(["Explore", "Navigate", "Labs"] as const).map((x) => (
            <button
              key={x}
              aria-pressed={primary === x}
              onClick={() => {
                if (primary === x) {
                  setPanel(true);
                  return;
                }
                switchMode(
                  x === "Navigate"
                    ? "Route"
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
        <button onClick={() => setPanel(!panel)} aria-expanded={panel}>
          {panel ? "Hide panel" : "Show panel"}
        </button>
      </header>
      <div
        className={
          "nav-body" +
          (photo ? " street-open" : "") +
          (photo && photoVisible ? " showing-photo" : "") +
          (photo && photoVisible && expanded ? " expanded-mini" : "")
        }
      >
        <div
          className="nav-map"
          ref={host}
          aria-label="Interactive map of Ann Arbor"
        />

        {mode === "Explore" && panel && (
          <div className="floating-search">
            <Search label="Find a place" onPick={choose} />
          </div>
        )}
        <aside
          className="nav-panel"
          style={panel ? undefined : { display: "none" }}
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
            <button onClick={() => switchMode(groundReturn.current)}>
              Return to map
            </button>
          )}
          {mode === "Optimization" && (
            <button onClick={() => switchMode("Route")}>Back to route</button>
          )}
          <h2>
            {mode === "Explore"
              ? "Ann Arbor"
              : mode === "Route"
                ? "Plan a route"
                : driving
                  ? "On route"
                  : mode}
          </h2>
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
                <Search label="Find endpoint" onPick={choose} />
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
            <button
              onClick={() => {
                const c = map.current?.getCenter();
                openPhoto({
                  at: selected.current ?? (c ? [c.lng, c.lat] : places[0].at),
                });
              }}
            >
              Street view
            </button>
          )}
          {mode==="Explore"&&<button onClick={()=>{groundReturn.current="Explore";switchMode("Street")}}>3D ground view</button>}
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
                inspectingPhoto={!!photo}
                photo={(raw, matched) =>
                  openPhoto({
                    at: matched,
                    matched,
                    raw,
                    label: "GPS observation and matched road",
                  })
                }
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
                inspectingPhoto={!!photo}
                photo={(p) => openPhoto({ at: p.at, label: p.name })}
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
                  if (fraction.current >= 1) seek(route, 0);
                  setPlaying(!playing);
                }}
                restart={() => {
                  seek(route, 0);
                  setPlaying(true);
                }}
              />
              <label>
                Speed
                <select
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                >
                  {[0.5, 1, 2, 5].map((v) => (
                    <option key={v} value={v}>
                      {v}×
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Camera
                <select
                  value={camera}
                  onChange={(e) => setCamera(e.target.value)}
                >
                  {[
                    "Overhead",
                    "Driver View",
                    "Behind Car",
                    "Free Look",
                    "Top-down",
                    "Free",
                  ].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <button
                onClick={() =>
                  openPhoto({
                    at: sample(route, fraction.current).at,
                    label: "Along your route",
                  })
                }
              >
                Street photos here
              </button>
              {camera === "Free Look" && (
                <button
                  onClick={() => {
                    look.current = 0;
                    move(route, fraction.current, 0, true);
                  }}
                >
                  Recenter view
                </button>
              )}
              {!tour&&routes.length>1&&<details><summary>Alternate routes</summary><label>Restart on route<select value={idx} onChange={e=>{const n=Number(e.target.value);setIdx(n);seek(routes[n],0);}}>{routes.map((r,i)=><option key={i} value={i}>{i+1} · {r.km.toFixed(2)} km · {Math.ceil(r.seconds/60)} min</option>)}</select></label></details>}
              {tour?.deliveries && (
                <TourStatus route={tour} progress={progress} open={openPhoto} />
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
              <small>3D ground simulation · drag to look around</small>
              <button onClick={() => groundStep(8)}>Move forward</button>
              <button onClick={() => groundStep(-8)}>Move back</button>
              <button onClick={() => openPhoto({ at: streetCenter })}>
                Photo Street View
              </button>
            </>
          )}
          {visited.gis && (
            <div className="nav-tool" hidden={mode !== "Map Lab"}>
              <SpatialTools map={ready} active={mode === "Map Lab"} />
            </div>
          )}
          {(mode === "Explore" || mode === "Map Lab") && (
            <output>
              {inspect || hover || "Select a building or road to inspect it."}
            </output>
          )}
        </aside>
        <div className="nav-style">
          <button
            onClick={() => {
              setThree(true);
              if (driving) {
                setCamera("Overhead");
                setZoom(19);
                setPitch(56);
                if (camera === "Overhead" && zoom === 19 && pitch === 56 && route)
                  move(route, fraction.current, 0, true);
              } else if (mode === "Street" && map.current) {
                const at = places[0].at;
                setStreetCenter(at);
                map.current.jumpTo(streetCamera(map.current, at, -22));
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
              if (driving) setCamera(three ? "Top-down" : "Overhead");
              if (mode === "Street" && three) switchMode(groundReturn.current);
              map.current?.easeTo({ pitch: three ? 0 : 53 });
            }}
          >
            {three ? "Switch to 2D" : "Switch to 3D"}
          </button>
        </div>
        {photo && (
          <Street
            key={photo.at.join(",") + (photo.id ?? "")}
            context={photo}
            map={ready}
            route={mode==="Map Matching"||mode==="Optimization"?undefined:route}
            onMarkers={markers}
            onPose={recordPose}
            onPhotoVisible={setPhotoVisible}
            onDirections={()=>{const at=photoPose.current.at;stopRoute();setDest({name:"Street View location",at});switchMode("Route");map.current?.easeTo({center:at,pitch:45,zoom:16});}}
            onExit={() => exitPhoto()}
            onGround={() => exitPhoto(true)}
            expand={() => setExpanded((v) => !v)}
            expanded={expanded}
          />
        )}
        {driving &&
          route &&
          !photo &&
          ["Behind Car", "Driver View", "Free Look"].includes(camera) && (
            <RouteInset route={route} progress={progress} />
          )}
        {message && !photo && (
          <div className="nav-notice" role="status">
            {message}
          </div>
        )}
      </div>
    </section>
  );
}

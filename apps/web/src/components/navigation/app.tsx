"use client";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import * as maplibregl from "maplibre-gl";
import { type GeoJSONSource, type Map as CityMap } from "maplibre-gl";
import { featureCollection, lineString, point } from "@turf/turf";
import type { FeatureCollection } from "geojson";
import { cityStyle } from "./style";
import { vehicle } from "./car";
import { drawing, imported, type Tool } from "./lab";
import { places, sample, type Place, type Journey, type Coord } from "./routes";
import { Search } from "./search";
import { Street } from "./street";
import { Matching } from "./matching";
import { Optimization } from "./optimization";
import { actors, initialLayers } from "./perception";
const modes = [
  "Explore",
  "Route",
  "Drive",
  "Street",
  "Map Lab",
  "Map Matching",
  "Optimization",
  "Autonomous",
] as const;
type Mode = (typeof modes)[number];
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
function update(map: CityMap | null, id: string, data: FeatureCollection) {
  (map?.getSource(id) as GeoJSONSource | undefined)?.setData(data);
}
function controls(map: CityMap) {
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
  for (const id of ["path", "lab", "imports", "photos", "ends"]) {
    map.addSource(id, { type: "geojson", data: empty });
    if (id === "lab" || id === "imports")
      map.addLayer({
        id: id + "-fill",
        type: "fill",
        source: id,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#d3a236", "fill-opacity": 0.36 },
      });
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
    map.addLayer({
      id: id + "-point",
      type: "circle",
      source: id,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-color": id === "photos" ? "#168969" : "#e89436",
        "circle-radius": 6,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#15271e",
      },
    });
  }
}
export default function NavigationApp() {
  const host = useRef<HTMLDivElement>(null),
    shell = useRef<HTMLDivElement>(null),
    map = useRef<CityMap | null>(null),
    car = useRef<ReturnType<typeof vehicle> | null>(null);
  const [ready, setReady] = useState<CityMap | null>(null),
    [message, setMessage] = useState("Loading Ann Arbor…"),
    [mode, setMode] = useState<Mode>("Explore"),
    [style, setStyle] = useState("Streets"),
    [three, setThree] = useState(true),
    [panel, setPanel] = useState(true);
  const [origin, setOrigin] = useState<Place>(places[1]),
    [dest, setDest] = useState<Place>(places[2]),
    [target, setTarget] = useState("Destination"),
    [cost, setCost] = useState("auto"),
    [routes, setRoutes] = useState<Journey[]>([]),
    [idx, setIdx] = useState(0),
    [busy, setBusy] = useState(false);
  const route = routes[idx];
  const [layers, setLayers] = useState(initialLayers);
  const request = useRef<AbortController | null>(null),
    fraction = useRef(0),
    [progress, setProgress] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1),
    [camera, setCamera] = useState("Follow"),
    [pitch, setPitch] = useState(58),
    [zoom, setZoom] = useState(18);
  const [tool, setTool] = useState<Tool>("Inspect"),
    [points, setPoints] = useState<Coord[]>([]),
    [radius, setRadius] = useState(100),
    [imports, setImports] = useState(empty),
    [showImports, setShowImports] = useState(true),
    [inspect, setInspect] = useState(""),
    [hover, setHover] = useState(""),
    [streetCenter, setStreetCenter] = useState<Coord>(places[0].at);
  const lab = drawing(points, tool, radius);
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
    if (mode === "Route") {
      stopRoute();
      (target === "Origin" ? setOrigin : setDest)(p);
    }
    map.current?.flyTo({ center: p.at, zoom: 16, duration: 650 });
    if (mode === "Street") setStreetCenter(p.at);
  }
  const click = useEffectEvent((at: Coord, name: string) => {
    setInspect(
      at[1].toFixed(5) + ", " + at[0].toFixed(5) + (name ? " · " + name : ""),
    );
    if (mode === "Route") {
      stopRoute();
      (target === "Origin" ? setOrigin : setDest)({
        at,
        name: name || at.map((x) => x.toFixed(4)).join(", "),
      });
    }
    if (mode === "Map Lab" && tool !== "Inspect")
      setPoints((p) =>
        tool === "Buffer"
          ? [at]
          : tool === "Bounds" && p.length === 2
            ? [at]
            : [...p, at],
      );
    if (mode === "Street") setStreetCenter(at);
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
    m.on("load", () => {
      controls(m);
      car.current = vehicle();
      m.addLayer(car.current.layer);
      setReady(m);
      setMessage("");
    });
    function info(x: number, y: number) {
      if (!m.getLayer("roads")) return "";
      const f = m.queryRenderedFeatures([x, y], {
        layers: ["buildings", "names", "roads"],
      })[0];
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
    m.on("click", (e) =>
      click([e.lngLat.lng, e.lngLat.lat], info(e.point.x, e.point.y)),
    );
    m.on("mousemove", (e) => setHover(info(e.point.x, e.point.y)));
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(host.current);
    return () => {
      ro.disconnect();
      request.current?.abort();
      m.remove();
      map.current = null;
      car.current = null;
    };
  }, []);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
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
  }, [style, three, ready]);
  useEffect(() => {
    update(
      map.current,
      "path",
      route && mode !== "Map Matching" && mode !== "Optimization"
        ? featureCollection([lineString(route.points)])
        : empty,
    );
    update(
      map.current,
      "ends",
      mode === "Route" || mode === "Drive"
        ? featureCollection([point(origin.at), point(dest.at)])
        : empty,
    );
  }, [route, origin, dest, mode, ready]);
  useEffect(() => {
    update(map.current, "lab", drawing(points, tool, radius).data);
  }, [points, tool, radius, ready]);
  useEffect(() => {
    update(map.current, "imports", showImports ? imports : empty);
  }, [imports, showImports, ready]);
  const markers = useCallback(
    (p: { id: string; at: Coord }[]) =>
      update(
        map.current,
        "photos",
        featureCollection(p.map((x) => point(x.at))),
      ),
    [],
  );
  useEffect(() => {
    if (mode !== "Street") markers([]);
  }, [mode, markers]);
  function move(r: Journey, p: number, dt: number, snap: boolean) {
    const m = map.current;
    if (!m) return;
    const pos = sample(r, p);
    car.current?.set(pos.at, pos.bearing);
    if (car.current) {
      car.current.sensors.group.visible = mode === "Autonomous";
      if (mode === "Autonomous")
        car.current.sensors.update(actors(r, p), layers);
    }
    m.triggerRepaint();
    if (camera !== "Free") {
      const heading = camera === "Top-down" ? 0 : pos.bearing;
      const delta = ((heading - m.getBearing() + 540) % 360) - 180;
      m.jumpTo({
        center: pos.at,
        bearing: m.getBearing() + delta * (snap ? 1 : 1 - Math.exp(-dt / 250)),
        pitch: camera === "Top-down" ? 0 : pitch,
        zoom,
        padding: {
          top: 0,
          right: 0,
          bottom: Math.round(m.getCanvas().clientHeight * 0.2),
          left: 0,
        },
      });
    }
  }
  const frame = useEffectEvent(move);
  useEffect(() => {
    if ((mode !== "Drive" && mode !== "Autonomous") || !route) {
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
      fraction.current = Math.min(
        1,
        fraction.current + (dt * speed) / (route.seconds * 1000),
      );
      frame(route, fraction.current, dt, false);
      if (now - tick > 100 || fraction.current === 1) {
        tick = now;
        setProgress(fraction.current);
      }
      if (fraction.current < 1) raf = requestAnimationFrame(step);
      else setPlaying(false);
    }
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [route, playing, speed, mode, camera, zoom, pitch, ready, layers]);
  function switchMode(next: Mode) {
    if (next === "Drive" && !route) next = "Route";
    setPlaying(false);
    setMode(next);
    if (next === "Autonomous") setCamera("Top-down");
    setPanel(true);
    map.current?.setPadding({ top: 0, bottom: 0, right: 0, left: 0 });
    if (next === "Street" && map.current) {
      const p = map.current.getCenter();
      setStreetCenter([p.lng, p.lat]);
      map.current.easeTo({ zoom: 19, pitch: 80 });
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
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }
  const pos = route ? sample(route, progress) : null,
    next = route && pos && pos.next >= 0 ? route.turns[pos.next] : undefined;
  return (
    <section className="nav-app" ref={shell}>
      <header className="nav-bar">
        <h1>MAP</h1>
        <nav aria-label="Map modes">
          {modes.map((x) => (
            <button
              key={x}
              aria-pressed={mode === x}
              onClick={() => switchMode(x)}
            >
              {x}
            </button>
          ))}
        </nav>
        <button onClick={() => setPanel(!panel)} aria-expanded={panel}>
          {panel ? "Hide panel" : "Show panel"}
        </button>
      </header>
      <div className="nav-body">
        <div
          className="nav-map"
          ref={host}
          aria-label="Interactive map of Ann Arbor"
        />

        <aside
          className="nav-panel"
          style={panel ? undefined : { display: "none" }}
        >
          <h2>
            {mode === "Explore"
              ? "Ann Arbor"
              : mode === "Route"
                ? "Plan a route"
                : mode === "Drive"
                  ? "Simulated journey"
                  : mode}
          </h2>
          {(mode === "Explore" || mode === "Route") && (
            <>
              {mode === "Route" && (
                <>
                  <label>
                    Set endpoint
                    <select
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    >
                      <option>Origin</option>
                      <option>Destination</option>
                    </select>
                  </label>
                  <small>Search, choose a shortcut or click the map.</small>
                </>
              )}
              <Search
                label={mode === "Explore" ? "Find a place" : "Find endpoint"}
                onPick={choose}
              />
              <details open={mode === "Explore"}>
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
          {mode === "Route" && (
            <>
              <p>
                <b>From</b> {origin.name}
                <br />
                <b>To</b> {dest.name}
              </p>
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
                      switchMode("Drive");
                      setPlaying(true);
                    }}
                  >
                    Start Simulation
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
          {mode === "Map Matching" && (
            <Matching
              map={ready}
              route={route}
              busy={busy}
              calculate={calculate}
            />
          )}
          <div className="nav-tool" hidden={mode !== "Optimization"}>
            <Optimization
              map={mode === "Optimization" ? ready : null}
              drive={(r, depot) => {
                stopRoute();
                setRoutes([r]);
                setOrigin(depot);
                setDest(depot);
                switchMode("Drive");
                setPlaying(true);
              }}
            />
          </div>
          {mode === "Autonomous" && (
            <>
              <small>
                Synthetic perception scene · 48 m range. Objects and LiDAR-style
                points are generated from route geometry.
              </small>
              {!route && (
                <button disabled={busy || !ready} onClick={calculate}>
                  {busy ? "Loading route…" : "Load driving route"}
                </button>
              )}
              {Object.entries(layers).map(([key, on]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) =>
                      setLayers({ ...layers, [key]: e.target.checked })
                    }
                  />{" "}
                  {key === "points"
                    ? "Simulated LiDAR returns"
                    : key === "objects"
                      ? "Object models"
                      : "Sensor coverage"}
                </label>
              ))}
              {route && pos && (
                <details open>
                  <summary>Scene telemetry</summary>
                  <small>
                    Ego {pos.at[1].toFixed(5)}, {pos.at[0].toFixed(5)} · heading{" "}
                    {Math.round((pos.bearing + 360) % 360)}°
                  </small>
                  {actors(route, progress).map((a, i) => (
                    <p key={i}>
                      <b>{a.name}</b> · {a.range.toFixed(1)} m ·{" "}
                      {Math.round(a.bearing)}° · {a.speed.toFixed(1)} m/s
                      <br />
                      <small>
                        {a.at[1].toFixed(5)}, {a.at[0].toFixed(5)}
                      </small>
                    </p>
                  ))}
                </details>
              )}
            </>
          )}
          {(mode === "Drive" || mode === "Autonomous") && route && pos && (
            <>
              <small>Simulated playback · Valhalla estimate</small>
              <h3>{next?.instruction ?? "Arrived at destination"}</h3>
              <p>
                {route.turns[
                  pos.next < 0
                    ? route.turns.length - 1
                    : Math.max(0, pos.next - 1)
                ].street_names?.join(" / ") || "Unnamed road"}
                {next &&
                  " · " +
                    Math.round(route.offsets[next.begin_shape_index] - pos.d) +
                    " m to maneuver"}
              </p>
              <b>
                {((route.offsets.at(-1)! - pos.d) / 1000).toFixed(2)} km
                remaining · {Math.ceil(((1 - progress) * route.seconds) / 60)}{" "}
                min
              </b>
              <label>
                Route progress · {Math.round(progress * 100)}%
                <input
                  type="range"
                  min="0"
                  max="1000"
                  value={Math.round(progress * 1000)}
                  onChange={(e) => {
                    fraction.current = Number(e.target.value) / 1000;
                    setProgress(fraction.current);
                    move(route, fraction.current, 0, true);
                  }}
                />
              </label>
              <div>
                <button
                  onClick={() => {
                    if (fraction.current >= 1) fraction.current = 0;
                    setPlaying(!playing);
                  }}
                >
                  {playing ? "Pause" : "Resume"}
                </button>{" "}
                <button
                  onClick={() => {
                    fraction.current = 0;
                    setProgress(0);
                    move(route, 0, 0, true);
                    setPlaying(true);
                  }}
                >
                  Restart
                </button>
              </div>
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
                  {["Follow", "Top-down", "Free"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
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
              <button
                onClick={() => {
                  switchMode("Route");
                  fit(route);
                }}
              >
                Exit Navigation
              </button>
            </>
          )}
          {mode === "Street" && (
            <Street
              key={streetCenter.join(",")}
              center={streetCenter}
              onMarkers={markers}
            />
          )}
          {mode === "Map Lab" && (
            <>
              <label>
                Spatial tool
                <select
                  value={tool}
                  onChange={(e) => {
                    setPoints([]);
                    setTool(e.target.value as Tool);
                  }}
                >
                  {["Inspect", "Distance", "Area", "Buffer", "Bounds"].map(
                    (t) => (
                      <option key={t}>{t}</option>
                    ),
                  )}
                </select>
              </label>
              <small>
                Click the map to place vertices or inspect a feature.
              </small>
              {tool === "Buffer" && (
                <label>
                  Radius (m)
                  <input
                    type="range"
                    min="25"
                    max="1000"
                    value={radius}
                    onChange={(e) => setRadius(+e.target.value)}
                  />
                  {radius}
                </label>
              )}
              <output>{lab.label}</output>
              <label>
                Import GeoJSON
                <input
                  type="file"
                  accept=".json,.geojson"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      if (f.size > 2000000) throw Error();
                      const d = imported(await f.text());
                      setImports(d);
                      setShowImports(true);
                      setMessage(d.features.length + " features imported");
                    } catch {
                      setMessage("Choose valid WGS84 GeoJSON under 2 MB.");
                    }
                    e.target.value = "";
                  }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showImports}
                  onChange={(e) => setShowImports(e.target.checked)}
                />{" "}
                Imported layer
              </label>
              <button
                onClick={() => {
                  setPoints([]);
                  setImports(empty);
                  setInspect("");
                  setMessage("");
                }}
              >
                Clear lab
              </button>
            </>
          )}
          {(mode === "Explore" || mode === "Map Lab") && (
            <output>
              {inspect || hover || "Select a building or road to inspect it."}
            </output>
          )}
        </aside>
        <div className="nav-style">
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
              map.current?.easeTo({ pitch: three ? 0 : 53 });
            }}
          >
            {three ? "Switch to 2D" : "Switch to 3D"}
          </button>
        </div>
        {message && (
          <div className="nav-notice" role="status">
            {message}
          </div>
        )}
      </div>
    </section>
  );
}

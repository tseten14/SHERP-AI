import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useWorkspace } from "@/components/workspace/context";
import type {
  Map as CityMap,
  GeoJSONSource,
  MapSourceDataEvent,
} from "maplibre-gl";
import { circle, point, featureCollection } from "@turf/turf";
import { cityClasses, citySource } from "./city-objects";
import { tileObjects } from "./use-city-sensor";
import { GAME_RADIUS, type Detection } from "./city-sensor";
import { RoadDrive } from "./free-drive";
import type { VehicleMotion } from "./vehicle/motion";
import {
  DriveRate,
  VehicleOptions,
  type VehicleSettings,
} from "./vehicle/settings";
import { angleDelta, drivingFeatures } from "./drive-model";
import { distance, places, type Coord } from "./routes";
import { CityObjectDetails } from "./city-panel";
import { download, csv } from "./detection-hud";

type RecordHit = Detection & { collected: string };
export function newSession() {
  return {
    pose: null as { at: Coord; bearing: number } | null,
    metres: 0,
    items: new Map<string, RecordHit>(),
  };
}
const empty = featureCollection([]);
const controls: Record<string, string> = {
  ArrowUp: "up",
  w: "up",
  ArrowDown: "down",
  s: "down",
  ArrowLeft: "left",
  a: "left",
  ArrowRight: "right",
  d: "right",
  " ": "brake",
};
const title = (r: Detection) => r.name || r.subclass.replaceAll("_", " ");
const sourceName = (s: string) =>
  ({
    ann_arbor_trees: "City of Ann Arbor tree inventory",
    ann_arbor_parks: "City park inventory",
    osm: "OpenStreetMap",
    overture: "Overture Maps Places",
    fema_nfhl: "FEMA National Flood Hazard Layer",
    epa_frs: "US EPA Facility Registry Service",
  })[s] ?? s;
export function Game({
  map,
  session,
  start,
  show,
  rate,
  changeRate,
  settings,
  changeSettings,
  draw,
}: {
  map: CityMap;
  session: ReturnType<typeof newSession>;
  start: Coord | null;
  show: boolean;
  rate: number;
  changeRate: (rate: number) => void;
  settings: VehicleSettings;
  changeSettings: (settings: VehicleSettings) => void;
  draw: (at: Coord, bearing: number, motion: VehicleMotion, dt: number) => void;
}) {
  const { activePath } = useWorkspace();
  const active = activePath === "/map";
  const canRun = useEffectEvent(() => active);
  const changeActivity = useRef<((enabled: boolean) => void) | undefined>(undefined);
  useEffect(() => { changeActivity.current?.(active); }, [active]);
  const [scan, setScan] = useState(false),
    [log, setLog] = useState(false),
    [selection, select] = useState<RecordHit | null>(null),
    [notice, say] = useState(""),
    [readout, report] = useState("Finding a drivable street…"),
    [version, restart] = useState(0),
    [count, setCount] = useState(session.items.size);
  const on = useRef(false),
    epoch = useRef(0),
    held = useRef(new Map<string, string>()),
    inspecting = useRef(false),
    drive = useRef<RoadDrive | null>(null);
  const paint = useEffectEvent(draw);
  const advance = useEffectEvent(
    (car: RoadDrive, dt: number, input: Set<string>) =>
      car.step(
        dt,
        Number(input.has("up")) - Number(input.has("down")),
        Number(input.has("right")) - Number(input.has("left")),
        input.has("brake"),
        rate,
        settings.tuning,
      ),
  );
  const cameraLag = useEffectEvent(() => settings.tuning.cameraLag);
  const boot = useEffectEvent(
    () => session.pose ?? { at: start ?? places[3].at, bearing: 0 },
  );
  const toggle = () => {
    on.current = !on.current;
    epoch.current++;
    setScan(on.current);
    say(on.current ? "Loading nearby objects" : "");
    if (!on.current)
      for (const id of ["game-circle", "game-hit"])
        map.getSource<GeoJSONSource>(id)?.setData(empty);
  };
  const toggleKey = useEffectEvent(toggle);
  function recenter() {
    inspecting.current = false;
    select(null);
    setLog(false);
    map.getSource<GeoJSONSource>("game-selected")?.setData(empty);
    map.stop();
    if (session.pose)
      map.jumpTo({
        center: session.pose.at,
        bearing: session.pose.bearing,
        zoom: 19,
        pitch: 66,
        padding: {
          top: Math.round(map.getCanvas().clientHeight * 0.32),
          left: 0,
          right: 0,
          bottom: 0,
        },
      });
  }
  useEffect(() => {
    const ctrl = new AbortController(),
      worker = new Worker(new URL("./city-sensor.worker.ts", import.meta.url), {
        type: "module",
      });
    let frame = 0,
      indexTimer: ReturnType<typeof setTimeout> | undefined,
      stamp = 0,
      last = performance.now(),
      feedbackUntil = 0,
      flashUntil = 0,
      refreshing = false,
      retry = 0,
      anchor: Coord,
      displayHeading = 0;
    for (const id of ["game-circle", "game-hit", "game-selected"])
      map.addSource(id, { type: "geojson", data: empty });
    map.addLayer(
      {
        id: "game-fill",
        type: "fill",
        source: "game-circle",
        paint: { "fill-color": "#1a997a", "fill-opacity": 0.12 },
      },
      "city-buildings",
    );
    map.addLayer(
      {
        id: "game-outline",
        type: "line",
        source: "game-circle",
        paint: { "line-color": "#11775c", "line-width": 2 },
      },
      "city-buildings",
    );
    for (const id of ["game-hit", "game-selected"])
      map.addLayer({
        id,
        type: "circle",
        source: id,
        paint: {
          "circle-color": "#dded62",
          "circle-radius": 9,
          "circle-stroke-color": "#185842",
          "circle-stroke-width": 2,
        },
      });
    let dirty = true,
      revision = 0,
      lastSample = "",
      lastCircle = "";
    function index() {
      if (!canRun() || !on.current) return;
      dirty = false;
      revision++;
      worker.postMessage({
        type: "index",
        objects: tileObjects(map, true),
      });
    }
    function updated(e: MapSourceDataEvent) {
      if (e.sourceId !== citySource || e.sourceDataType !== "content") return;
      dirty = true;
      if (on.current && !indexTimer)
        indexTimer = setTimeout(() => {
          indexTimer = undefined;
          index();
        }, 100);
    }
    map.on("sourcedata", updated);
    index();
    worker.onmessage = ({
      data,
    }: {
      data: { run: number; reading: Detection[] };
    }) => {
      if (ctrl.signal.aborted || !canRun() || !on.current || data.run !== epoch.current)
        return;
      const hits = data.reading,
        fresh = hits.filter((h) => !session.items.has(h.id));
      if (fresh.length) {
        for (const h of fresh)
          session.items.set(h.id, {
            ...h,
            collected: new Date().toISOString(),
          });
        map
          .getSource<GeoJSONSource>("game-hit")
          ?.setData(featureCollection(fresh.map((h) => point(h.at))));
        setCount(session.items.size);
        flashUntil = performance.now() + 950;
        feedbackUntil = performance.now() + 1700;
        const categories = new Set(fresh.map((h) => h.subclass));
        say(
          "Collected " +
            fresh.length +
            " " +
            (categories.size === 1
              ? fresh[0].subclass.replaceAll("_", " ") +
                (fresh.length > 1 ? "s" : "")
              : "objects"),
        );
      } else if (performance.now() > feedbackUntil)
        say(
          !map.isSourceLoaded(citySource)
            ? "Loading nearby objects"
            : hits.length
              ? "Already in collection"
              : "No objects in range",
        );
    };
    function clear() {
      held.current.clear();
      drive.current?.park();
    }
    function down(e: KeyboardEvent) {
      if (
        !canRun() ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.target instanceof HTMLInputElement
      )
        return;
      if (e.key.toLowerCase() === "g" && !e.repeat) {
        e.preventDefault();
        toggleKey();
        return;
      }
      if (!controls[e.key] || inspecting.current) return;
      e.preventDefault();
      held.current.set(e.code, controls[e.key]);
    }
    function up(e: KeyboardEvent) {
      held.current.delete(e.code);
    }
    const visibility = () => {
      if (document.hidden) clear();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", visibility);
    map.keyboard.disable();
    const span = 0.003;
    async function load(at: Coord, heading: number, initial: boolean) {
      refreshing = true;
      try {
        const roads = await drivingFeatures([at], ctrl.signal, span);
        if (ctrl.signal.aborted) return;
        if (initial) drive.current = new RoadDrive(roads, at, heading);
        else drive.current?.extend(roads);
        anchor = at;
      } catch {
        if (ctrl.signal.aborted) return;
        if (initial && at !== places[3].at) {
          await load(places[3].at, 0, true);
          return;
        }
        report("Road coverage unavailable");
        retry = performance.now() + 2000;
      } finally {
        refreshing = false;
      }
    }
    async function run() {
      const initial = boot();
      displayHeading = initial.bearing;
      await load(initial.at, initial.bearing, true);
      if (ctrl.signal.aborted || !drive.current) return;
      displayHeading = drive.current.pose().bearing;
      function step(now: number) {
        const car = drive.current;
        if (!car) return;
        const dt = Math.min(0.12, (now - last) / 1000);
        last = now;
        const keys = new Set(held.current.values()),
          old = car.pose(),
          pose = advance(car, dt, keys);
        session.metres += distance(old.at, pose.at);
        displayHeading +=
          angleDelta(displayHeading, pose.bearing) *
          (1 - Math.exp((-dt * 1000) / cameraLag()));
        session.pose = pose;
        paint(pose.at, pose.bearing, pose.motion, dt * 1000);
        if (
          !inspecting.current &&
          (stamp === 0 ||
            distance([map.getCenter().lng, map.getCenter().lat], pose.at) >
              0.015 ||
            Math.abs(angleDelta(map.getBearing(), displayHeading)) > 0.04 ||
            map.getPitch() !== 66)
        )
          map.jumpTo({
            center: pose.at,
            bearing: displayHeading,
            pitch: 66,
            zoom: 19,
            padding: {
              top: Math.round(map.getCanvas().clientHeight * 0.32),
              bottom: 0,
              left: 0,
              right: 0,
            },
          });
        if (
          !refreshing &&
          now > retry &&
          (Math.abs(pose.at[0] - anchor[0]) > span * 0.5 ||
            Math.abs(pose.at[1] - anchor[1]) > span * 0.5)
        )
          void load(pose.at, pose.bearing, false);
        if (car.feedback) {
          say(car.feedback);
          feedbackUntil = now + 1500;
        }
        if (now - stamp > 100) {
          stamp = now;
          report(pose.road + " · " + Math.round(pose.speed * 2.23694) + " mph");
          if (on.current && !inspecting.current) {
            if (dirty) index();
            const circleKey = [epoch.current, ...pose.at].join("/");
            const sampleKey =
              circleKey + "/" + revision + "/" + map.isSourceLoaded(citySource);
            if (circleKey !== lastCircle) {
              lastCircle = circleKey;
              map
                .getSource<GeoJSONSource>("game-circle")
                ?.setData(
                  circle(pose.at, GAME_RADIUS, { units: "meters", steps: 64 }),
                );
            }
            if (sampleKey !== lastSample) {
              lastSample = sampleKey;
              worker.postMessage({
                type: "sample",
                shape: "circle",
                at: pose.at,
                heading: pose.bearing,
                speed: pose.speed,
                t: now,
                run: epoch.current,
              });
            }
          }
          if (flashUntil && now > flashUntil) {
            map.getSource<GeoJSONSource>("game-hit")?.setData(empty);
            flashUntil = 0;
          }
        }
        frame = requestAnimationFrame(step);
      }
      changeActivity.current = (enabled) => {
        cancelAnimationFrame(frame);
        clear();
        if (enabled) {
          last = performance.now();
          dirty = true;
          frame = requestAnimationFrame(step);
        }
      };
      changeActivity.current(canRun());
    }
    void run();
    return () => {
      ctrl.abort();
      changeActivity.current = undefined;
      cancelAnimationFrame(frame);
      clearTimeout(indexTimer);
      worker.terminate();
      on.current = false;
      clear();
      drive.current = null;
      map.off("sourcedata", updated);
      map.keyboard.enable();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", visibility);
      for (const id of [
        "game-fill",
        "game-outline",
        "game-hit",
        "game-selected",
      ])
        if (map.getLayer(id)) map.removeLayer(id);
      for (const id of ["game-circle", "game-hit", "game-selected"])
        if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, session, version]);
  const records = log ? [...session.items.values()] : [];
  function exportLog(format: string) {
    const properties = records.map((r) => ({
      ...r,
      source_refs:
        r.source_refs ??
        JSON.stringify([{ source: r.source, source_id: r.source_id }]),
    }));
    const fields = [
      "id",
      "name",
      "class",
      "subclass",
      "at",
      "source",
      "source_refs",
      "collected",
      "distance",
      "confidence",
      "verified",
    ] as const;
    download(
      format === "csv"
        ? [
            fields.join(","),
            ...properties.map((r) => fields.map((f) => csv(r[f])).join(",")),
          ].join("\n")
        : JSON.stringify(
            featureCollection(properties.map((r) => point(r.at, r))),
          ),
      "ann-arbor-collection." + format,
      format === "csv" ? "text/csv" : "application/geo+json",
    );
  }
  return (
    <>
      {show && (
        <aside className="game-panel">
          <strong>{readout}</strong>
          <small>
            {Math.round(session.metres)} m driven · Map-data scanner · 20 m
          </small>
          <div>
            <button aria-pressed={scan} onClick={toggle}>
              Scanner {scan ? "on" : "off"}
            </button>{" "}
            <button
              onClick={() => {
                if (log) recenter();
                else {
                  setLog(true);
                  drive.current?.park();
                  held.current.clear();
                }
              }}
            >
              Collection ({count})
            </button>
          </div>
          {notice && <small role="status">{notice}</small>}
          {log ? (
            <>
              <p>
                {Object.entries(
                  records.reduce<Record<string, number>>((a, r) => {
                    a[r.class] = (a[r.class] ?? 0) + 1;
                    return a;
                  }, {}),
                )
                  .map(
                    ([k, v]) =>
                      cityClasses[k as keyof typeof cityClasses].label +
                      " " +
                      v,
                  )
                  .join(" · ") || "No encounters yet."}
              </p>
              <div className="game-list">
                {records.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      select(r);
                      inspecting.current = true;
                      drive.current?.park();
                      held.current.clear();
                      map.easeTo({
                        center: r.at,
                        padding: { top: 0, bottom: 0, left: 0, right: 0 },
                        duration: 300,
                      });
                      map
                        .getSource<GeoJSONSource>("game-selected")
                        ?.setData(point(r.at));
                    }}
                  >
                    {title(r)} · {sourceName(r.source)}
                  </button>
                ))}
              </div>
              {selection && (
                <>
                  <CityObjectDetails object={selection} close={recenter} />
                  <small>
                    {selection.at.join(", ")} · {selection.distance.toFixed(1)}{" "}
                    m at capture ·{" "}
                    {new Date(selection.collected).toLocaleTimeString()}
                  </small>
                </>
              )}
              <button onClick={() => exportLog("csv")}>CSV</button>{" "}
              <button onClick={() => exportLog("geojson")}>GeoJSON</button>
            </>
          ) : (
            <>
              <small>
                Arrows or WASD to drive · Space to brake · G to scan
              </small>
              <DriveRate value={rate} change={changeRate} />
              <VehicleOptions value={settings} change={changeSettings} />
            </>
          )}
          <div>
            <button onClick={recenter}>Recenter car</button>{" "}
            <button
              onClick={() => {
                recenter();
                Object.assign(session, newSession());
                setCount(0);
                setScan(false);
                say("");
                restart((v) => v + 1);
              }}
            >
              New game
            </button>
          </div>
        </aside>
      )}
      <div className="game-pedals">
        {[
          ["left", "←"],
          ["right", "→"],
          ["down", "↓"],
          ["up", "↑"],
          ["brake", "Brake"],
        ].map(([key, label]) => (
          <button
            key={key}
            aria-label={key}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              held.current.set(String(e.pointerId), key);
            }}
            onLostPointerCapture={(e) =>
              held.current.delete(String(e.pointerId))
            }
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

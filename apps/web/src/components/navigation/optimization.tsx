import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Map as CityMap } from "maplibre-gl";
import { point, lineString } from "@turf/turf";
import type { Feature, FeatureCollection } from "geojson";
import { Search } from "./search";
import { type Journey, type Place } from "./routes";
import {
  useOverlay,
  overview,
  useAnalysisRequest,
  failure,
} from "./analysis-map";
import type { Delivery } from "./solver";
type Stop = Place & Delivery;
type Result = {
  original: Journey[];
  optimized: Journey[];
  orders: number[][];
  baselineSeconds: number | null;
  seconds: number;
};
const stop = (p: Place): Stop => ({
  ...p,
  demand: 1,
  earliest: 0,
  latest: 1440,
});
export function Optimization({
  map,
  origin,
  destination,
  drive,
  photo,
  inspectingPhoto,
}: {
  map: CityMap | null;
  origin: Place;
  destination: Place;
  inspectingPhoto: boolean;
  photo: (at: Place) => void;
  drive: (r: Journey) => void;
}) {
  const [stops, setStops] = useState<Stop[]>(() =>
      [origin, destination].map(stop),
    ),
    [fleet, setFleet] = useState(1),
    [cap, setCap] = useState(10),
    [advanced, setAdvanced] = useState(false),
    [result, setResult] = useState<Result | null>(null),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const req = useAnalysisRequest(),
    drag = useRef(0);
  function reset() {
    req.cancel();
    setResult(null);
    setBusy(false);
    setStatus("");
  }
  function change(next: Stop[]) {
    reset();
    setStops(next);
  }
  function add(p: Place) {
    if (stops.length >= 7) {
      setStatus("Limit: depot plus six stops.");
      return;
    }
    change([...stops, stop(p)]);
  }
  const addMapStop = useEffectEvent((at: Place["at"]) =>
    add({ name: "Map stop " + stops.length, at }),
  );
  useEffect(() => {
    if (!map || inspectingPhoto) return;
    const click = (e: { lngLat: { lng: number; lat: number } }) =>
      addMapStop([e.lngLat.lng, e.lngLat.lat]);
    map.on("click", click);
    return () => {
      map.off("click", click);
    };
  }, [map, inspectingPhoto]);
  function move(i: number, j: number) {
    if (j < 0 || j >= stops.length) return;
    const copy = [...stops];
    copy.splice(j, 0, copy.splice(i, 1)[0]);
    change(copy);
  }
  const data = useMemo<FeatureCollection>(() => {
    const features: Feature[] = [];
    result?.original.forEach((r) =>
      features.push(lineString(r.points, { color: "#cb783d", width: 8 })),
    );
    result?.optimized.forEach((r, i) =>
      features.push(
        lineString(r.points, { color: i ? "#8144a3" : "#116f82", width: 4 }),
      ),
    );
    stops.forEach((p, i) =>
      features.push(
        point(p.at, {
          color: i ? "#397c78" : "#bb652c",
          label: String(i),
          radius: 10,
        }),
      ),
    );
    return { type: "FeatureCollection", features };
  }, [stops, result]);
  useOverlay(map, data);
  const km = (rs: Journey[]) => rs.reduce((s, r) => s + r.km, 0);
  const minutes = (rs: Journey[]) =>
    Math.round(rs.reduce((s, r) => s + r.seconds, 0) / 60);
  return (
    <>
      <small>
        Return to depot. Click the map or search to add up to six deliveries.
        The first stop is the depot.
      </small>
      <Search label="Find a stop" onPick={add} />
      <ol className="stop-list" start={0}>
        {stops.map((p, i) => (
          <li
            key={i}
            draggable
            onDragStart={() => {
              drag.current = i;
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => move(drag.current, i)}
          >
            <b>{i ? p.name : "Depot · " + p.name}</b>
            <button
              onClick={() => photo(p)}
              aria-label={"Photos near " + p.name}
            >
              Photos
            </button>
            <div>
              <button
                aria-label={"Move " + p.name + " up"}
                disabled={!i}
                onClick={() => move(i, i - 1)}
              >
                ↑
              </button>
              <button
                aria-label={"Move " + p.name + " down"}
                disabled={i === stops.length - 1}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </button>
              <button
                aria-label={"Remove " + p.name}
                onClick={() => change(stops.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            </div>
            {advanced &&
              i > 0 &&
              (["demand", "earliest", "latest"] as const).map((k) => (
                <label key={k}>
                  {k === "demand"
                    ? "Load units"
                    : k === "earliest"
                      ? "Opens (min)"
                      : "Closes (min)"}
                  <input
                    type="number"
                    min={0}
                    max={k === "demand" ? 999 : 1440}
                    value={p[k]}
                    onChange={(e) =>
                      change(
                        stops.map((s, j) =>
                          j === i ? { ...s, [k]: +e.target.value } : s,
                        ),
                      )
                    }
                  />
                </label>
              ))}
          </li>
        ))}
      </ol>
      <label>
        <input
          type="checkbox"
          checked={advanced}
          onChange={(e) => {
            reset();
            setAdvanced(e.target.checked);
          }}
        />{" "}
        Advanced fleet constraints
      </label>
      {advanced && (
        <>
          <label>
            Vehicles
            <select
              value={fleet}
              onChange={(e) => {
                reset();
                setFleet(+e.target.value);
              }}
            >
              <option>1</option>
              <option>2</option>
            </select>
          </label>
          <label>
            Capacity per vehicle
            <input
              type="number"
              min={1}
              max={999}
              value={cap}
              onChange={(e) => {
                reset();
                setCap(+e.target.value);
              }}
            />
          </label>
          <small>
            Windows use minutes since departure. Vehicles leave together with
            zero service time.
          </small>
        </>
      )}
      <button
        className="nav-primary"
        disabled={busy || stops.length < 3}
        onClick={async () => {
          setBusy(true);
          setStatus("");
          try {
            const r: Result = await req.send({
              task: "optimize",
              points: stops.map((s) => s.at),
              jobs: advanced ? stops : stops.map((p) => stop(p)),
              fleet: advanced ? fleet : 1,
              capacity: advanced ? cap : 999,
            });
            setResult(r);
            overview(
              map,
              [...r.original, ...r.optimized].flatMap((j) => j.points),
            );
          } catch (e) {
            const message = failure(e);
            if (message === null) return;
            setStatus(message);
          }
          setBusy(false);
        }}
      >
        {busy ? "Solving…" : "Optimize route"}
      </button>
      {result && (
        <>
          <h3>Estimated fleet totals</h3>
          <p>
            Original · {km(result.original).toFixed(2)} km ·{" "}
            {minutes(result.original)} min driving
          </p>
          <p>
            Optimized · {km(result.optimized).toFixed(2)} km ·{" "}
            {minutes(result.optimized)} min driving
          </p>
          <output>
            {result.baselineSeconds === null
              ? "Original order violates constraints."
              : ((1 - result.seconds / result.baselineSeconds) * 100).toFixed(
                  1,
                ) +
                "% saved · " +
                Math.round(result.baselineSeconds - result.seconds) +
                " seconds including waits."}
          </output>
          <small>
            Exact minimum total tour time for this directed Valhalla matrix.
            Orange shows the original order.
          </small>
          {result.orders.map((order, i) => (
            <div key={i}>
              Vehicle {i + 1} ·{" "}
              {[0, ...order, 0].map((i) => stops[i].name).join(" → ")}{" "}
              <button
                onClick={() =>
                  drive({
                    ...result.optimized[i],
                    deliveries: order.map((index) => stops[index]),
                  })
                }
              >
                Animate tour {i + 1}
              </button>
            </div>
          ))}
        </>
      )}
      <small role="status">{status}</small>
    </>
  );
}

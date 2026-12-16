import {
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import type { Map as CityMap, MapMouseEvent } from "maplibre-gl";
import { MapIcon } from "../explore-icons";
import { localPoint, Search } from "../search";
import { distance, type Journey, type Place } from "../routes";
import {
  distanceText,
  durationText,
  fetchDirections,
  routeName,
  type DirectionMode,
} from "./requests";
import {
  directionAt,
  fitDirections,
  labelRoutes,
  renderDirections,
} from "./layers";
import "./panel.css";

const modes = ["car", "truck", "walk", "cycle"] as const;
const labels = { car: "Car", truck: "Truck", walk: "Walk", cycle: "Cycle" };
const endpoints = ["from", "to"] as const;
type Endpoint = (typeof endpoints)[number];
type Stop = { query: string; place: Place | null };
type Stops = Record<Endpoint, Stop>;
type Result = { routes: Journey[]; error?: string };
const emptyStop: Stop = { query: "", place: null };
const emptyRoutes: Journey[] = [];

export type DirectionsHandle = {
  click: (event: MapMouseEvent) => boolean;
  pick: (place: Place) => boolean;
  cancelPick: () => void;
};

function stop(place: Place): Stop {
  return { query: place.name, place };
}

function placementError(from: Place | null, to: Place | null) {
  if ((from && !localPoint(from.at)) || (to && !localPoint(to.at)))
    return "Pick locations in the Ann Arbor area.";
  if (!from || !to) return "";
  if (distance(from.at, to.at) < 1) return "Choose a different destination.";
  return "";
}

function routeGap(route: Journey, from: Place, to: Place) {
  const start = distance(route.points[0], from.at);
  const end = distance(route.points.at(-1)!, to.at);
  const feet = (m: number) => Math.round(m / 0.3048) + " ft";
  return [
    start >= 20 && "Starts " + feet(start) + " from your pin.",
    end >= 20 && "Ends " + feet(end) + " from your destination.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function Directions({
  ref,
  style,
  active,
  measuring,
  pin,
  onPickMode,
}: {
  ref: Ref<DirectionsHandle>;
  style: { map: CityMap } | null;
  active: boolean;
  measuring: boolean;
  pin: Place | null;
  onPickMode: () => void;
}) {
  const map = style?.map ?? null;
  const [open, setOpen] = useState(false);
  const [stops, setStops] = useState<Stops>({ from: emptyStop, to: emptyStop });
  const [picking, setPicking] = useState<Endpoint | null>(null);
  const [mode, setMode] = useState<DirectionMode>("car");
  const [choices, setChoices] = useState<
    Partial<Record<DirectionMode, number>>
  >({});
  const setSelected = useCallback(
    (index: number) => {
      setChoices((prev) => ({ ...prev, [mode]: index }));
    },
    [mode],
  );
  const [results, setResults] = useState<
    Partial<Record<DirectionMode, Result>>
  >({});
  const pending = useRef<AbortController | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const from = stops.from.place,
    to = stops.to.place;
  const invalid = placementError(from, to);
  const ready = !!from && !!to && !invalid;
  const result = results[mode];
  const routes = result?.routes ?? emptyRoutes;
  const selected = routes.length
    ? Math.min(choices[mode] ?? 0, routes.length - 1)
    : 0;
  const route = routes[selected];
  const gap = route && from && to ? routeGap(route, from, to) : "";

  function request(
    start: Place,
    end: Place,
    travel: DirectionMode,
    signal: AbortSignal,
  ) {
    function receive(value: Result) {
      if (!signal.aborted) setResults((prev) => ({ ...prev, [travel]: value }));
    }
    fetchDirections(start, end, travel, signal).then(
      (routes) => receive({ routes }),
      (error) => receive({ routes: [], error: error.message }),
    );
  }

  // Keep completed comparisons when the panel closes or Explore is hidden.
  // Reading the latest results here avoids restarting siblings as each mode finishes.
  const resume = useEffectEvent(
    (start: Place, end: Place, signal: AbortSignal) => {
      for (const travel of modes)
        if (!results[travel]) request(start, end, travel, signal);
    },
  );

  useEffect(() => {
    if (!active || !open || !from || !to || invalid) return;
    const controller = new AbortController();
    pending.current = controller;
    resume(from, to, controller.signal);
    return () => controller.abort();
  }, [active, open, from, to, invalid]);

  // Only confirmed places trigger routing. Edits immediately invalidate all
  // four estimates, including any late responses for the previous pair.
  function change(next: Stops) {
    setPicking(null);
    if (ready && next.from.place === from && next.to.place === to) return;
    pending.current?.abort();
    setStops(next);
    setChoices({});
    setResults({});
  }

  function pick(place: Place) {
    if (!picking || !open) return false;
    change({ ...stops, [picking]: stop(place) });
    return true;
  }

  useImperativeHandle(ref, () => ({
    pick,
    cancelPick: () => setPicking(null),
    click(event) {
      if (!open || !map) return false;
      const { lat, lng } = event.lngLat;
      if (
        pick({
          name: lat.toFixed(5) + "°, " + lng.toFixed(5) + "°",
          at: [lng, lat],
        })
      )
        return true;
      if (!routes.length) return false;
      const index = directionAt(map, event.point);
      if (index === null || !routes[index]) return false;
      setSelected(index);
      return true;
    },
  }));

  useEffect(() => {
    if (!style) return;
    renderDirections(
      style.map,
      open ? from : null,
      open ? to : null,
      open ? routes : emptyRoutes,
      selected,
      mode === "walk",
    );
  }, [style, open, from, to, routes, mode, selected]);

  useEffect(() => {
    if (!style || !active || !open || !routes.length) return;
    const id = requestAnimationFrame(() =>
      fitDirections(style.map, routes, from, to),
    );
    return () => cancelAnimationFrame(id);
  }, [style, active, open, routes, from, to]);

  useEffect(() => {
    if (style && active && open && !measuring && !picking && routes.length)
      return labelRoutes(style.map, routes, selected, setSelected);
  }, [style, active, open, measuring, picking, routes, selected, setSelected]);

  // Keep the route choices visible inside the scrollable phone sheet.
  useEffect(() => {
    const content = body.current;
    const panel = content?.closest("aside");
    if (!active || !open || !panel || !content) return;
    const last = content.querySelector(".direction-options") ?? content;
    const excess =
      last.getBoundingClientRect().bottom -
      panel.getBoundingClientRect().bottom +
      10;
    if (excess > 0) {
      const top =
        content.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      panel.scrollTop += Math.max(0, top - (ready ? 8 : 54));
    }
  }, [active, open, ready, result, picking]);

  useEffect(() => {
    if (!picking || !active || !map) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicking(null);
    };
    const canvas = map.getCanvas();
    canvas.classList.add("directions-pick");
    document.addEventListener("keydown", cancel);
    return () => {
      canvas.classList.remove("directions-pick");
      document.removeEventListener("keydown", cancel);
    };
  }, [picking, active, map]);

  return (
    <details
      className="directions"
      onToggle={(event) => {
        const expanded = event.currentTarget.open;
        setOpen(expanded);
        setPicking(null);
        if (expanded && pin && !stops.from.query && !stops.to.query)
          change({ from: emptyStop, to: stop(pin) });
      }}
    >
      <summary>
        <MapIcon name="navigation" />
        Navigation
      </summary>
      {open && (
        <div ref={body} className="direction-body">
          <div className="direction-stops">
            {endpoints.map((side) => {
              const start = side === "from";
              const label = start ? "Starting point" : "Destination";
              const action = start
                ? "Pick start on map"
                : "Pick destination on map";
              return (
                <div className="direction-stop" key={side}>
                  <Search
                    label={label}
                    map={map}
                    endpoint={{
                      value: stops[side].query,
                      placeholder: start ? "From" : "To",
                      onEdit: (query) =>
                        change({ ...stops, [side]: { query, place: null } }),
                    }}
                    onPick={(place) =>
                      change({ ...stops, [side]: stop(place) })
                    }
                  />
                  <button
                    className="direction-pin"
                    disabled={!map}
                    title={action}
                    aria-label={action}
                    aria-pressed={picking === side}
                    onClick={() => {
                      onPickMode();
                      setPicking(picking === side ? null : side);
                    }}
                  >
                    <MapIcon name="pin" />
                  </button>
                </div>
              );
            })}
            <button
              className="direction-swap"
              title="Swap start and destination"
              aria-label="Swap start and destination"
              disabled={!stops.from.query && !stops.to.query}
              onClick={() => change({ from: stops.to, to: stops.from })}
            >
              <MapIcon name="swap" />
            </button>
          </div>
          <div
            className="direction-modes"
            role="group"
            aria-label="Travel mode"
          >
            {modes.map((travel) => {
              const best = results[travel]?.routes[0];
              return (
                <button
                  key={travel}
                  aria-pressed={travel === mode}
                  onClick={() => {
                    setMode(travel);
                    setPicking(null);
                  }}
                >
                  <MapIcon name={travel} />
                  {labels[travel]}
                  {ready && (
                    <span>
                      {best
                        ? durationText(best.seconds)
                        : results[travel]
                          ? "—"
                          : "…"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div role="status" className="direction-status">
            {picking ? (
              <>
                Tap the map to set{" "}
                {picking === "from" ? "your start" : "your destination"}.
                <button onClick={() => setPicking(null)}>Cancel</button>
              </>
            ) : (
              invalid ||
              (!ready
                ? "Search or use the pins to pick on the map."
                : !result
                  ? "Finding routes…"
                  : result.error ||
                    (routes.length === 1
                      ? "1 route"
                      : routes.length + " routes") + " · Estimated times")
            )}
          </div>
          {!picking && result?.error && (
            <button
              className="direction-retry"
              onClick={() => {
                if (!from || !to) return;
                if (!pending.current || pending.current.signal.aborted)
                  pending.current = new AbortController();
                setResults((prev) => ({ ...prev, [mode]: undefined }));
                request(from, to, mode, pending.current.signal);
              }}
            >
              Retry {labels[mode].toLowerCase()} routes
            </button>
          )}
          {route && !picking && (
            <>
              <div
                className="direction-options"
                role="group"
                aria-label="Route choices"
              >
                {routes.map((option, i) => (
                  <button
                    key={i}
                    aria-pressed={i === selected}
                    onClick={() => setSelected(i)}
                  >
                    <span className="direction-duration">
                      {durationText(option.seconds)}
                    </span>
                    <span className="direction-via">
                      {routeName(option) || "Route " + (i + 1)}
                    </span>
                    <span className="direction-distance">
                      {distanceText(option)}
                      {routes.length > 1 &&
                        option.seconds === routes[0].seconds &&
                        (routes[1].seconds === option.seconds
                          ? " · Tied fastest"
                          : " · Fastest")}
                    </span>
                    {i === selected && <MapIcon name="check" />}
                  </button>
                ))}
              </div>
              {gap && <small>{gap} Time excludes this distance.</small>}
              <details className="direction-steps" key={mode + selected}>
                <summary>Step-by-step directions</summary>
                <ol>
                  {route.turns.map((turn, i) => (
                    <li key={i}>{turn.instruction}</li>
                  ))}
                </ol>
              </details>
            </>
          )}
          {(stops.from.query || stops.to.query) && !picking && (
            <div className="direction-actions">
              {route && map && (
                <button onClick={() => fitDirections(map, routes, from, to)}>
                  <MapIcon name="fit" />
                  Fit routes
                </button>
              )}
              <button
                onClick={() => change({ from: emptyStop, to: emptyStop })}
              >
                Clear route
              </button>
            </div>
          )}
        </div>
      )}
    </details>
  );
}

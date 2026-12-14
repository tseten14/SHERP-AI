import type { Map as CityMap } from "maplibre-gl";
import { MapIcon } from "./explore-icons";
import { useEffect, useRef, useState } from "react";
import { places, type Coord, type Place } from "./routes";

export function localPoint(at: unknown): at is Coord {
  return (
    Array.isArray(at) &&
    at.length === 2 &&
    at.every(Number.isFinite) &&
    at[0] >= -83.95 &&
    at[0] <= -83.5 &&
    at[1] >= 42.1 &&
    at[1] <= 42.45
  );
}
function nearbyBuildings(map: CityMap | null, query: string) {
  const hits = new Map<string, Place>();
  if (!map?.getSource("campus")) return [];
  for (const feature of map.querySourceFeatures("campus", {
    filter: ["==", ["geometry-type"], "Point"],
  })) {
    const { name, id } = feature.properties;
    if (
      feature.geometry.type === "Point" &&
      localPoint(feature.geometry.coordinates) &&
      typeof name === "string" &&
      name.toLowerCase().includes(query)
    )
      hits.set(id, { name, at: feature.geometry.coordinates });
  }
  return [...hits.values()].slice(0, 8);
}

export function Search({
  map = null,
  label,
  onPick,
  endpoint,
}: {
  map?: CityMap | null;
  label: string;
  onPick: (p: Place) => void;
  endpoint?: {
    value: string;
    placeholder: string;
    onEdit: (value: string) => void;
  };
}) {
  const [q, setQ] = useState(""),
    [hits, setHits] = useState<Place[]>([]),
    [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    cache = useRef(new Map<string, Place[]>());
  function cancel() {
    clearTimeout(timer.current);
    pending.current?.abort();
  }
  function dismiss() {
    cancel();
    setHits([]);
    setMessage("");
  }
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      pending.current?.abort();
    },
    [],
  );
  async function search(value: string) {
    cancel();
    const query = value.trim().toLowerCase();
    if (!query) return;
    const coordinate = /^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/.exec(
      query,
    );
    if (coordinate) {
      const pair = [Number(coordinate[1]), Number(coordinate[2])];
      const at = localPoint(pair) ? pair : [pair[1], pair[0]];
      if (localPoint(at)) {
        setHits([
          { name: at[1].toFixed(5) + "°, " + at[0].toFixed(5) + "°", at },
        ]);
        setMessage("");
      } else {
        setHits([]);
        setMessage("Coordinates are outside the Ann Arbor search area.");
      }
      return;
    }
    const known = places.filter((p) => p.name.toLowerCase().includes(query));
    if (!known.length) known.push(...nearbyBuildings(map, query));
    const cached = known.length ? known : cache.current.get(query);
    if (cached) {
      setHits(cached);
      setMessage(cached.length ? "" : "No local matches.");
      return;
    }
    const ctrl = new AbortController();
    pending.current = ctrl;
    setMessage("Searching…");
    try {
      const city = await fetch(
        "/api/map/city?" + new URLSearchParams({ q: query }),
        {
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(2500)]),
        },
      )
        .then(async (res) => (res.ok ? (await res.json()).features : []))
        .catch(() => []);
      ctrl.signal.throwIfAborted();
      const cityHits: Place[] = (Array.isArray(city) ? city : []).flatMap(
        (entry: {
          geometry: { type: string; coordinates: Place["at"] };
          properties: { name?: string; subclass: string };
        }) =>
          entry?.geometry?.type === "Point" &&
          localPoint(entry.geometry.coordinates)
            ? [
                {
                  name:
                    entry.properties?.name ||
                    entry.properties?.subclass?.replaceAll("_", " ") ||
                    "Mapped location",
                  at: entry.geometry.coordinates,
                },
              ]
            : [],
      );
      if (cityHits.length) {
        if (cache.current.size >= 30) cache.current.clear();
        cache.current.set(query, cityHits.slice(0, 8));
        setHits(cityHits.slice(0, 8));
        setMessage("");
        return;
      }
      // Only send a query to Photon when campus and city records did not resolve it.
      const url = new URL("https://photon.komoot.io/api/");
      url.search = new URLSearchParams({
        q: query,
        bbox: "-83.95,42.1,-83.5,42.45",
        limit: "5",
      }).toString();
      const res = await fetch(url, {
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(8000)]),
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      ctrl.signal.throwIfAborted();
      const found: Place[] = (
        Array.isArray(data.features) ? data.features : []
      ).flatMap(
        (f: {
          geometry: { coordinates: Place["at"] };
          properties: Record<string, string>;
        }) =>
          localPoint(f?.geometry?.coordinates)
            ? [
                {
                  name:
                    [
                      f.properties?.name,
                      f.properties?.housenumber,
                      f.properties?.street,
                    ]
                      .filter(Boolean)
                      .join(" ") || value,
                  at: f.geometry.coordinates,
                },
              ]
            : [],
      );
      if (cache.current.size >= 30) cache.current.clear();
      cache.current.set(query, found);
      setHits(found);
      setMessage(found.length ? "" : "No local matches.");
    } catch {
      if (!ctrl.signal.aborted)
        setMessage(
          "Search unavailable. Pick the map or use a campus shortcut.",
        );
    }
  }
  return (
    <form
      className="nav-search"
      onBlur={(event) => {
        if (endpoint && !event.currentTarget.contains(event.relatedTarget))
          dismiss();
      }}
      onKeyDown={(event) => {
        const field = event.currentTarget.querySelector("input");
        if (event.key === "Escape") {
          field?.focus();
          dismiss();
          return;
        }
        if (!hits.length || !["ArrowDown", "ArrowUp"].includes(event.key))
          return;
        const options = [
          field,
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
            'button[type="button"]',
          ),
        ];
        const index = options.findIndex((item) => item === event.target);
        event.preventDefault();
        options[
          (index + (event.key === "ArrowUp" ? -1 : 1) + options.length) %
            options.length
        ]?.focus();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void search(endpoint?.value ?? q);
      }}
    >
      <label>
        <span>{label}</span>
        <input
          value={endpoint?.value ?? q}
          placeholder={endpoint?.placeholder ?? "Place, address or coordinates"}
          onFocus={(e) => {
            if (!endpoint) return;
            e.target.select();
            if (!endpoint.value) setHits(places);
          }}
          onChange={(e) => {
            dismiss();
            const value = e.target.value;
            if (endpoint) endpoint.onEdit(value);
            else setQ(value);
            if (value.trim().length >= 3)
              timer.current = setTimeout(() => void search(value), 400);
          }}
          required
          maxLength={150}
        />
      </label>
      {!endpoint && (
        <button type="submit" aria-label="Search" title="Search">
          <MapIcon name="search" />
        </button>
      )}
      {message && <small role="status">{message}</small>}
      {!!hits.length && (
        <small role="status">
          {hits.length} {hits.length === 1 ? "match" : "matches"} · Use ↑ or ↓
          to choose
        </small>
      )}
      {hits.map((p, i) => (
        <button
          type="button"
          key={i}
          onMouseDown={(event) => {
            // Keep the list open until the selection commits, including in
            // browsers where clicking a button does not focus it.
            if (endpoint) event.preventDefault();
          }}
          onClick={(event) => {
            if (endpoint) event.currentTarget.form?.querySelector("input")?.blur();
            dismiss();
            onPick(p);
            setQ("");
          }}
        >
          {p.name}
        </button>
      ))}
    </form>
  );
}

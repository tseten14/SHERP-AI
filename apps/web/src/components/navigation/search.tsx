import { useEffect, useRef, useState } from "react";
import { places, type Coord, type Place } from "./routes";

function localPoint(at: unknown): at is Coord {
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
export function Search({
  label,
  onPick,
}: {
  label: string;
  onPick: (p: Place) => void;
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
      onKeyDown={(event) => {
        const field = event.currentTarget.querySelector("input");
        if (event.key === "Escape") {
          cancel();
          setHits([]);
          setMessage("");
          field?.focus();
          return;
        }
        if (!hits.length || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
        const options = [field, ...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[type="button"]')];
        const index = options.findIndex(item => item === event.target);
        event.preventDefault();
        options[(index + (event.key === "ArrowUp" ? -1 : 1) + options.length) % options.length]?.focus();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void search(q);
      }}
    >
      <label>
        <span>{label}</span>
        <input
          value={q}
          placeholder="Place, address or coordinates"
          onChange={(e) => {
            cancel();
            const value = e.target.value;
            setQ(value);
            setHits([]);
            setMessage("");
            if (value.trim().length >= 3)
              timer.current = setTimeout(() => void search(value), 400);
          }}
          required
          maxLength={150}
        />
      </label>
      <button>Search</button>
      {message && <small role="status">{message}</small>}
      {!!hits.length && <small role="status">{hits.length} {hits.length === 1 ? "match" : "matches"} · Use ↑ or ↓ to choose</small>}
      {hits.map((p, i) => (
        <button
          type="button"
          key={i}
          onClick={() => {
            cancel();
            onPick(p);
            setQ("");
            setHits([]);
            setMessage("");
          }}
        >
          {p.name}
        </button>
      ))}
    </form>
  );
}

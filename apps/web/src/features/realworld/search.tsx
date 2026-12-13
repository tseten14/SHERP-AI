import { useEffect, useId, useRef, useState } from "react";
import { places, type Place } from "@/components/navigation/routes";
import { validCoord } from "./geo";
import { defaultRoutePlaces } from "./places";

const remembered = new Map<string, Place[]>();
const commonPlaces = [...defaultRoutePlaces, ...places];

async function find(
  query: string,
  signal: AbortSignal,
  offline: boolean,
): Promise<Place[]> {
  const parts = query.split(",").map((part) => part.trim());
  const numeric = parts.map(Number);
  if (parts.every(Boolean) && validCoord(numeric))
    return [{ name: query, at: numeric }];
  const normalized = query.toLowerCase();
  const known = commonPlaces.filter((place) =>
    place.name.toLowerCase().includes(normalized),
  );
  if (known.length) return known;
  if (offline) return [];
  const cached = remembered.get(normalized);
  if (cached) return cached;
  const params = new URLSearchParams({
    q: query,
    limit: "6",
    lon: "-83.74",
    lat: "42.28",
  });
  const response = await fetch("https://photon.komoot.io/api/?" + params, {
    signal,
  });
  if (!response.ok) throw Error("Location search is unavailable.");
  const body = await response.json();
  const items = (
    body.features as Array<{
      geometry: { coordinates: unknown };
      properties: Record<string, string>;
    }>
  ).flatMap(({ geometry, properties: p }) => {
    const at = geometry.coordinates;
    if (!validCoord(at)) return [];
    const title = p.name || [p.housenumber, p.street].filter(Boolean).join(" ");
    return [
      {
        at,
        name:
          [
            ...new Set([title, p.city, p.state, p.country].filter(Boolean)),
          ].join(", ") || query,
      },
    ];
  });
  if (remembered.size >= 30) remembered.delete(remembered.keys().next().value!);
  remembered.set(normalized, items);
  return items;
}

export function LocationSearch({
  offline = false,
  label,
  onPick,
  placeholder = "City, address, or lon, lat",
}: {
  offline?: boolean;
  label: string;
  onPick: (p: Place) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState(""),
    [results, setResults] = useState<Place[]>([]),
    [status, setStatus] = useState("");
  const pending = useRef<AbortController | null>(null);
  const inputId = useId();
  useEffect(() => () => pending.current?.abort(), []);
  async function search() {
    const q = text.trim();
    if (q.length < 2) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setStatus("Searching…");
    setResults([]);
    try {
      const places = await find(
        q,
        AbortSignal.any([controller.signal, AbortSignal.timeout(8500)]),
        offline,
      );
      if (controller.signal.aborted) return;
      setResults(places);
      setStatus(
        places.length
          ? ""
          : offline
            ? "Use a preset, coordinates or the minimap."
            : "No locations found.",
      );
    } catch {
      if (!controller.signal.aborted)
        setStatus(
          "Search unavailable. Enter longitude, latitude to select a location directly.",
        );
    }
  }
  return (
    <form
      className="rw-search"
      onSubmit={(e) => {
        e.preventDefault();
        void search();
      }}
    >
      <label htmlFor={inputId}>{label}</label>
      <span className="rw-input-row">
        <input
          id={inputId}
          value={text}
          maxLength={140}
          placeholder={placeholder}
          required
          onChange={(e) => {
            pending.current?.abort();
            setText(e.target.value);
            setResults([]);
            setStatus("");
          }}
        />
        <button
          type="submit"
          aria-label={"Search " + label.toLowerCase()}
          title="Search"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.65" fill="none">
            <circle cx="6.5" cy="6.5" r="4.75" />
            <path d="m10 10 4.5 4.5" />
          </svg>
        </button>
      </span>
      {status && <small role="status">{status}</small>}
      {results.length > 0 && (
        <ul className="rw-results">
          {results.map((p) => (
            <li key={p.at.join(",")}>
              <button
                type="button"
                onClick={() => {
                  setResults([]);
                  setText(p.name);
                  onPick(p);
                }}
              >
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

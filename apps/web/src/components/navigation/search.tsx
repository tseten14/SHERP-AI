import { useEffect, useRef, useState } from "react";
import { places, type Place } from "./routes";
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
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  return (
    <form
      className="nav-search"
      onSubmit={async (e) => {
        e.preventDefault();
        pending.current?.abort();
        const ctrl = new AbortController();
        pending.current = ctrl;
        const query = q.trim();
        if (!query) return;
        const local = places.filter((p) =>
          p.name.toLowerCase().includes(query.toLowerCase()),
        );
        setHits(local);
        if (local.length) {
          setMessage("");
          return;
        }
        setMessage("Searching…");
        try {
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
          if (ctrl.signal.aborted) return;
          const found: Place[] = data.features.map(
            (f: {
              geometry: { coordinates: Place["at"] };
              properties: Record<string, string>;
            }) => ({
              name:
                [
                  f.properties.name,
                  f.properties.housenumber,
                  f.properties.street,
                ]
                  .filter(Boolean)
                  .join(" ") || query,
              at: f.geometry.coordinates,
            }),
          );
          setHits(found);
          setMessage(found.length ? "" : "No local matches.");
        } catch {
          if (!ctrl.signal.aborted)
            setMessage(
              "Place search unavailable. Use a shortcut or pick the map.",
            );
        }
      }}
    >
      <label>
        {label}
        <input
          value={q}
          placeholder="Address or place"
          onChange={(e) => {
            pending.current?.abort();
            setQ(e.target.value);
            setHits([]);
            setMessage("");
          }}
          required
          maxLength={150}
        />
      </label>
      <button>Search</button>
      {message && <small role="status">{message}</small>}
      {hits.map((p, i) => (
        <button
          type="button"
          key={i}
          onClick={() => {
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

import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Search, Loader2, MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { searchPlaces } from "@/lib/platform.functions";
import type { LatLng } from "@/lib/av";

export type Place = { label: string; point: LatLng };
export function PlaceSearch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Place;
  onChange: (place: Place) => void;
}) {
  const search = useServerFn(searchPlaces);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const [recent, setRecent] = useState<Place[]>([]);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    try {
      setRecent(JSON.parse(localStorage.getItem("geoai-recent-places") ?? "[]") as Place[]);
    } catch {
      setRecent([]);
    }
  }, []);
  function pick(place: Place) {
    onChange(place);
    setQuery("");
    setResults([]);
    setFocused(false);
    const next = [place, ...recent.filter((item) => item.label !== place.label)].slice(0, 8);
    setRecent(next);
    try {
      localStorage.setItem("geoai-recent-places", JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  }
  const showRecent =
    focused &&
    results.length === 0 &&
    !error &&
    (query === "" || query === value.label) &&
    recent.length > 0;
  useEffect(() => {
    if (query.trim().length < 3 || query === value.label) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      const id = ++request.current;
      setBusy(true);
      setError("");
      try {
        const found = await search({ data: { query } });
        if (id === request.current) {
          setResults(found);
          if (!found.length) setError("No matching places found.");
        }
      } catch (cause) {
        if (id === request.current)
          setError(cause instanceof Error ? cause.message : "Search failed");
      } finally {
        if (id === request.current) setBusy(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query, value.label]);
  return (
    <div className="place-search">
      <label className="place-label" htmlFor={`place-${label}`}>
        {label}
      </label>
      <div className="place-input-row">
        <MapPin className="size-4 shrink-0 text-primary" />
        <input
          id={`place-${label}`}
          value={query || value.label}
          onFocus={() => {
            setFocused(true);
            if (!query) setQuery(value.label);
          }}
          onBlur={() => window.setTimeout(() => setFocused(false), 150)}
          onChange={(event) => setQuery(event.target.value)}
          className="place-input"
          autoComplete="off"
        />
        {busy ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : query ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={`Clear ${label}`}
            onClick={() => {
              setQuery("");
              setResults([]);
            }}
          >
            <X />
          </Button>
        ) : (
          <Search className="size-4 text-muted-foreground" />
        )}
      </div>
      {(results.length > 0 || error) && (
        <div className="place-results" aria-live="polite">
          {results.map((place) => (
            <Button
              key={place.label}
              variant="ghost"
              className="place-result"
              onClick={() => pick(place)}
            >
              {place.label}
            </Button>
          ))}
          {error && (
            <p className="place-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      {showRecent && (
        <div className="place-results">
          <p className="recent-label">Recent places</p>
          {recent.map((place) => (
            <Button
              key={place.label}
              variant="ghost"
              className="place-result"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(place)}
            >
              {place.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { point, lineString } from "@turf/turf";
import type { Feature, FeatureCollection } from "geojson";
import type { Map } from "maplibre-gl";
import { distance, sample, type Journey, type Coord } from "./routes";
import {
  useOverlay,
  overview,
  useAnalysisRequest,
  failure,
} from "./analysis-map";
type Match = {
  segments: Coord[][];
  observations: (Coord | null)[];
  ambiguous: boolean[];
  alternative: Coord[];
  gaps: number;
};
function parseTrack(text: string): Coord[] {
  let coords;
  if (text.trimStart().startsWith("<")) {
    const xml = new DOMParser().parseFromString(text, "application/xml");
    if (
      xml.querySelector("parsererror") ||
      xml.querySelectorAll("trkseg").length > 1
    )
      throw Error("Choose a single GPX track segment.");
    coords = Array.from(xml.querySelectorAll("trkpt, rtept")).map((p) => [
      parseFloat(p.getAttribute("lon") ?? ""),
      parseFloat(p.getAttribute("lat") ?? ""),
    ]);
  } else {
    const g = JSON.parse(text);
    const shapes =
      g.type === "FeatureCollection"
        ? g.features.map((f: { geometry: unknown }) => f.geometry)
        : [g.geometry ?? g];
    if (
      shapes.length === 1 &&
      ["LineString", "MultiPoint"].includes(shapes[0].type)
    )
      coords = shapes[0].coordinates;
    else if (shapes.every((s: { type: string }) => s.type === "Point"))
      coords = shapes.map((s: { coordinates: Coord }) => s.coordinates);
  }
  if (
    !Array.isArray(coords) ||
    coords.length < 2 ||
    coords.length > 250 ||
    !coords.every(
      (p) =>
        Array.isArray(p) &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1]) &&
        p[0] >= -83.95 &&
        p[0] <= -83.5 &&
        p[1] >= 42.1 &&
        p[1] <= 42.45,
    )
  )
    throw Error("Choose 2–250 ordered Ann Arbor points in GPX or GeoJSON.");
  return coords.map((p) => [p[0], p[1]]);
}
export function Matching({
  map,
  route,
  calculate,
  photo,
  inspectingPhoto,
  busy,
}: {
  map: Map | null;
  route?: Journey;
  inspectingPhoto: boolean;
  photo: (raw: Coord, matched: Coord) => void;
  calculate: () => void;
  busy: boolean;
}) {
  const [raw, setRaw] = useState<Coord[]>([]),
    [ref, setRef] = useState<Coord[]>([]),
    [noise, setNoise] = useState(12),
    [interval, setIntervalValue] = useState(60),
    [match, setMatch] = useState<Match | null>(null),
    [status, setStatus] = useState(""),
    [index, seek] = useState(0),
    [play, setPlay] = useState(false),
    [speed, setSpeed] = useState(2),
    [showRaw, setShowRaw] = useState(true),
    [showMatched, setShowMatched] = useState(true),
    [pending, setPending] = useState(false);
  const req = useAnalysisRequest();
  const upload = useRef(0);
  function load(points: Coord[], reference: Coord[]) {
    req.cancel();
    setPending(false);
    setMatch(null);
    setRaw(points);
    setRef(reference);
    setStatus("");
    seek(0);
    setPlay(false);
    overview(map, points);
  }
  function generate() {
    if (!route) return;
    upload.current += 1;
    const length = route.offsets.at(-1)!;
    const count = Math.ceil(length / interval) + 1;
    if (count > 250) {
      setStatus("Increase sampling distance to stay under 250 observations.");
      return;
    }
    const reference = Array.from(
      { length: count },
      (_, i) => sample(route, Math.min(1, (i * interval) / length)).at,
    );
    let seed = 137;
    const random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    load(
      reference.map(([x, y]) => {
        const theta = random() * 2 * Math.PI,
          r = noise * Math.sqrt(random());
        return [
          x + (r * Math.cos(theta)) / (111320 * Math.cos((y * Math.PI) / 180)),
          y + (r * Math.sin(theta)) / 111320,
        ];
      }),
      reference,
    );
  }
  useEffect(() => {
    if (!play || !map || inspectingPhoto) return;
    const timer = window.setTimeout(() => {
      seek(Math.min(index + 1, raw.length - 1));
      if (index + 1 >= raw.length - 1) setPlay(false);
    }, 700 / speed);
    return () => clearTimeout(timer);
  }, [index, play, raw.length, speed, map, inspectingPhoto]);

  const data = useMemo<FeatureCollection>(() => {
    const features: Feature[] = [];
    if (showRaw && raw.length > 1)
      features.push(lineString(raw, { color: "#b45620" }));
    if (
      showMatched &&
      match?.alternative.length &&
      match.ambiguous.some(Boolean) &&
      !match.gaps
    )
      features.push(lineString(match.alternative, { color: "#9063b8" }));
    if (showMatched)
      match?.segments.forEach((s) =>
        features.push(lineString(s, { color: "#08796a" })),
      );
    if (showRaw)
      raw.forEach((p, i) =>
        features.push(
          point(p, {
            color:
              match && !match.observations[i]
                ? "#cf2541"
                : match?.ambiguous[i]
                  ? "#9762c4"
                  : "#dc8749",
            radius: 3,
          }),
        ),
      );
    if (showRaw && match)
      raw.slice(1).forEach((p, i) => {
        if (!match.observations[i] || !match.observations[i + 1])
          features.push(
            lineString([raw[i], p], { color: "#cf2541", width: 4 }),
          );
      });
    return { type: "FeatureCollection", features };
  }, [raw, match, showRaw, showMatched]);
  useOverlay(map, data);
  const cursor = useMemo<FeatureCollection>(() => {
    const features: Feature[] = [];
    if (showRaw && raw[index])
      features.push(point(raw[index], { color: "#b45620", radius: 8 }));
    const corrected = match?.observations[index];
    if (showMatched && corrected)
      features.push(point(corrected, { color: "#078975", radius: 6 }));
    return { type: "FeatureCollection", features };
  }, [raw, match, index, showRaw, showMatched]);
  useOverlay(map, cursor, "cursor");
  const paired = ref.flatMap((p, i) =>
    match?.observations[i]
      ? [
          {
            raw: distance(raw[i], p),
            matched: distance(match.observations[i]!, p),
          },
        ]
      : [],
  );
  const offsets = useMemo(
    () =>
      match?.observations.flatMap((p, i) => (p ? [distance(raw[i], p)] : [])) ??
      [],
    [raw, match],
  );
  const mean = (key: "raw" | "matched") =>
    (paired.reduce((s, p) => s + p[key], 0) / paired.length).toFixed(1);
  return (
    <>
      <small>
        Upload a track or generate a sample, then match the points to roads.
      </small>
      <label>
        Upload GPX or GeoJSON
        <input
          type="file"
          accept=".gpx,.geojson,.json"
          onChange={async (e) => {
            const f = e.currentTarget.files?.[0];
            if (!f) return;
            e.currentTarget.value = "";
            const revision = ++upload.current;
            try {
              if (f.size > 1e6) throw Error("Maximum file size is 1 MB.");
              const text = await f.text();
              if (revision === upload.current) load(parseTrack(text), []);
            } catch (err) {
              if (revision === upload.current)
                setStatus(failure(err) ?? "");
            }
          }}
        />
      </label>
      <details open={!raw.length}>
        <summary>Synthetic observations</summary>
        <label>
          Noise radius · {noise} m
          <input
            type="range"
            min="0"
            max="60"
            value={noise}
            onChange={(e) => setNoise(+e.target.value)}
          />
        </label>
        <label>
          Sample every {interval} m
          <input
            type="range"
            min="25"
            max="150"
            value={interval}
            onChange={(e) => setIntervalValue(+e.target.value)}
          />
        </label>
        <button disabled={busy} onClick={route ? generate : calculate}>
          {route
            ? "Generate observations"
            : busy
              ? "Loading route…"
              : "Load reference route"}
        </button>
      </details>
      {!!raw.length && (
        <>
          <small>
            {raw.length} observations. Matching sends coordinates to the
            configured Valhalla service.
          </small>
          <button
            className="nav-primary"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              setStatus("");
              try {
                setMatch(await req.send({ task: "match", points: raw }));
              } catch (e) {
                const message = failure(e);
                if (message === null) return;
                setStatus(message);
              }
              setPending(false);
            }}
          >
            {pending ? "Matching…" : "Match to roads"}
          </button>
          <label>
            Observation {index + 1} of {raw.length}
            <input
              type="range"
              min="0"
              max={raw.length - 1}
              value={index}
              onChange={(e) => seek(+e.target.value)}
            />
          </label>
          <button
            onClick={() => {
              if (index === raw.length - 1) seek(0);
              setPlay(!play);
            }}
          >
            {play ? "Pause observations" : "Play observations"}
          </button>
          <label>
            Playback speed
            <select value={speed} onChange={(e) => setSpeed(+e.target.value)}>
              {[1, 2, 5].map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {match && (
        <>
          <label className="inline-control">
            <input
              type="checkbox"
              checked={showRaw}
              onChange={(e) => setShowRaw(e.target.checked)}
            />
            Raw observations
          </label>
          <label className="inline-control">
            <input
              type="checkbox"
              checked={showMatched}
              onChange={(e) => setShowMatched(e.target.checked)}
            />
            Matched roads
          </label>
          {offsets.length > 0 && (
            <b>
              Mean snap displacement ·{" "}
              {(offsets.reduce((a, b) => a + b, 0) / offsets.length).toFixed(1)}{" "}
              m
            </b>
          )}
          <details>
            <summary>Match details</summary>
            <p>
              Orange observations · green matched path · red unmatched · purple
              alternate
            </p>
            <output>
              {match.observations.filter((p) => !p).length} unmatched ·{" "}
              {match.ambiguous.filter(Boolean).length} alternate positions over
              8 m apart · {match.gaps} graph breaks
            </output>
          </details>
          {paired.length > 0 && (
            <p>
              Mean error against synthetic reference ({paired.length} pairs):
              raw {mean("raw")} m · matched {mean("matched")} m.
            </p>
          )}
        </>
      )}
      {match?.observations[index] && (
        <button onClick={() => photo(raw[index], match.observations[index]!)}>
          Street photos at observation {index + 1}
        </button>
      )}
      <small role="status">{status}</small>
    </>
  );
}

import { cityClasses } from "./city-objects";
import type { Detection, DetectionEvent } from "./city-sensor";

export function makeReport(events: DetectionEvent[]) {
  const counts: Record<string, number> = {};
  for (const event of events)
    counts[event.class] = (counts[event.class] ?? 0) + 1;
  return {
    counts,
    shops: events
      .filter((e) => e.class === "places" && e.name)
      .map((e) => e.name!),
  };
}
export function download(data: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const csv = (value: unknown) =>
  '"' +
  String(value ?? "")
    .replace(/^[=+@\-]/, "'$&")
    .replaceAll('"', '""') +
  '"';
export function TripSummary({
  events,
  distance,
  seconds,
  stops,
}: {
  events: DetectionEvent[];
  distance: number;
  seconds: number;
  stops: number;
}) {
  const { counts, shops } = makeReport(events);
  return (
    <details open className="trip-summary">
      <summary>Trip summary</summary>
      <p>
        {(distance / 1000).toFixed(2)} km · {Math.round(seconds)} simulated
        seconds · {stops} mapped stops
      </p>
      {Object.entries(counts).map(([key, value]) => (
        <small key={key}>
          {cityClasses[key as keyof typeof cityClasses]?.label}: {value}
        </small>
      ))}
      {shops.length > 0 && <p>Places passed · {shops.join(" → ")}</p>}
      <div className="context-tabs">
        <button
          onClick={() =>
            download(
              JSON.stringify({
                type: "FeatureCollection",
                features: events.map((event) => {
                  const { at, ...properties } = event;
                  return {
                    type: "Feature",
                    geometry: { type: "Point", coordinates: at },
                    properties,
                  };
                }),
              }),
              "ann-arbor-drive.geojson",
              "application/geo+json",
            )
          }
        >
          GeoJSON
        </button>
        <button
          onClick={() =>
            download(
              [
                "time_s,object_id,class,name,distance_m,bearing_deg,side,source,confidence",
                ...events.map((e) =>
                  [
                    e.t.toFixed(2),
                    e.id,
                    e.class,
                    e.name,
                    e.distance.toFixed(1),
                    e.bearing.toFixed(1),
                    e.side,
                    e.source,
                    e.confidence,
                  ]
                    .map(csv)
                    .join(","),
                ),
              ].join("\n"),
              "ann-arbor-drive.csv",
              "text/csv",
            )
          }
        >
          CSV
        </button>
      </div>
    </details>
  );
}
export function DetectionHUD({
  reading,
  holding,
  counts,
}: {
  reading: Detection[];
  holding: boolean;
  counts: Record<string, number>;
}) {
  return (
    <section className="city-detections" aria-label="Simulated detection">
      <h3>Simulated detection</h3>
      <small>Map data · 60 m forward · 20 m around</small>
      {holding && <b role="status">Stopped at mapped traffic control</b>}
      <p>
        {Object.keys(counts).length > 0 && <b>Trip totals · </b>}
        {Object.entries(counts)
          .map(
            ([key, value]) =>
              `${cityClasses[key as keyof typeof cityClasses]?.label} ${value}`,
          )
          .join(" · ") || "Scanning nearby map objects…"}
      </p>
      <ul>
        {[
          ...reading.filter((e) => e.class === "traffic"),
          ...reading.filter((e) => e.class !== "traffic"),
        ]
          .slice(0, 4)
          .map((hit) => (
            <li key={hit.id}>
              <b>{hit.name || hit.subclass.replaceAll("_", " ")}</b>
              <small>
                {Math.round(hit.distance)} m {hit.side} ·{" "}
                {hit.eta !== null ? `${Math.round(hit.eta)} s · ` : ""}
                {hit.source === "osm"
                  ? "OSM"
                  : hit.source === "ann_arbor_trees"
                    ? "City tree inventory"
                    : hit.source}
                {typeof hit.confidence === "number"
                  ? ` · ${Math.round(hit.confidence * 100)}%`
                  : ""}
              </small>
            </li>
          ))}
      </ul>
    </section>
  );
}

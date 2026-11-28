import { useEffect, useState } from "react";
import {
  cityClasses,
  groups,
  type CityClass,
  type CityProperties,
} from "./city-objects";

export type LayerVisibility = Record<CityClass | "cv", boolean>;
export const visibleCityLayers = Object.fromEntries(
  [...groups, "cv"].map((group) => [group, group !== "flood"]),
) as LayerVisibility;
export function CityLayers({
  visible,
  change,
}: {
  visible: LayerVisibility;
  change: (next: LayerVisibility) => void;
}) {
  const [counts, setCounts] = useState<Partial<Record<CityClass, number>>>({});
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/map/city", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.counts) setCounts(data.counts);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return (
    <details className="city-layers">
      <summary>City layers</summary>
      <label className="inline-control">
        <input
          type="checkbox"
          checked={visible.cv}
          onChange={(e) => change({ ...visible, cv: e.target.checked })}
        />
        <span className="city-key" style={{ background: "#ac4a86" }} />
        CV review candidates
      </label>
      {groups.map((key) => (
        <label key={key} className="inline-control">
          <input
            type="checkbox"
            checked={visible[key]}
            onChange={(e) => change({ ...visible, [key]: e.target.checked })}
          />
          <span
            className="city-key"
            style={{ background: cityClasses[key].color }}
          />
          {cityClasses[key].label}
          {counts[key] !== undefined && (
            <small>{counts[key]?.toLocaleString()}</small>
          )}
        </label>
      ))}
    </details>
  );
}
const label = (text: string) =>
  text.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
const sources: Record<string, string> = {
  osm: "OpenStreetMap",
  ann_arbor_parks: "City of Ann Arbor park amenities",
  ann_arbor_trees: "City of Ann Arbor tree inventory",
  overture: "Overture Maps Places",
  fema_nfhl: "FEMA National Flood Hazard Layer",
  epa_frs: "US EPA Facility Registry Service",
  cv: "Imagery CV",
  mapillary: "Mapillary",
};
export function CityObjectDetails({
  object,
  close,
}: {
  object: CityProperties;
  close: () => void;
}) {
  let tags: Record<string, string> = {};
  let refs: { source: string; source_id: string }[] = [];
  try {
    tags = JSON.parse(object.tags ?? "{}");
  } catch {}
  try {
    refs = JSON.parse(object.source_refs ?? "[]");
  } catch {}
  if (!refs.length)
    refs.push({ source: object.source, source_id: object.source_id });
  const address = [
    tags["addr:housenumber"],
    tags["addr:street"],
    tags["addr:city"],
  ]
    .filter(Boolean)
    .join(" ");
  const website = tags.website || tags["contact:website"];
  return (
    <section className="city-object-detail" aria-label="Selected city object">
      <div className="city-object-heading">
        <h3>{object.name || label(object.subclass)}</h3>
        <button onClick={close} aria-label="Clear selected object">
          ×
        </button>
      </div>
      <p>
        {label(object.subclass)} · {cityClasses[object.class]?.label}
      </p>
      <dl>
        {[
          ["Address", address || tags.address],
          ["Flood zone subtype", tags.subtype],
          ["Map source citation", tags.source_citation],
          ["Release", tags.release],
          ["Operating status", tags.operating_status],
          ["Location method", tags.location_method],
          ["Reported accuracy", tags.accuracy_m && tags.accuracy_m + " m"],
          ["Source updated", tags.updated],
          ["Object ID", object.id],
          ["Hours", tags.opening_hours],
          ["Phone", tags.phone || tags["contact:phone"]],
          ["Species", tags.species],
          [
            "Trunk diameter",
            tags.diameter &&
              tags.diameter +
                (object.source === "ann_arbor_trees" ? " in" : ""),
          ],
          ["Height basis", object.height_basis],
          ["Speed limit", tags.maxspeed],
          ["Brand", object.brand],
        ]
          .filter(([, value]) => value)
          .map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        <div>
          <dt>Source</dt>
          <dd>
            {refs.map((ref) =>
              ref.source === "osm" &&
              /^(node|way|relation)\/\d+$/.test(ref.source_id) ? (
                <a
                  key={ref.source + ref.source_id}
                  href={"https://www.openstreetmap.org/" + ref.source_id}
                  target="_blank"
                  rel="noreferrer"
                >
                  OpenStreetMap {ref.source_id}
                </a>
              ) : (
                <span key={ref.source + ref.source_id}>
                  {sources[ref.source] ?? ref.source} · {ref.source_id}
                </span>
              ),
            )}
          </dd>
        </div>
        <div>
          <dt>Review</dt>
          <dd>
            {object.verified === true || Number(object.verified) === 1
              ? "Verified"
              : "Unverified"}
          </dd>
        </div>
        <div>
          <dt>Confidence</dt>
          <dd>
            {typeof object.confidence === "number"
              ? Math.round(100 * object.confidence) + "%"
              : "Unspecified"}
          </dd>
        </div>
      </dl>
      {website && /^https?:\/\//i.test(website) && (
        <a href={website} target="_blank" rel="noreferrer">
          Website
        </a>
      )}
    </section>
  );
}

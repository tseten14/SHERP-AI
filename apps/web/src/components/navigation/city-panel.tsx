import { MapIcon } from "./explore-icons";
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

const mapSources: Record<string, [name: string, terms: string, url: string]> = {
  naip: ["USDA NAIP 2024 · central Ann Arbor", "US public domain", "/realworld/NAIP_2024.txt"],
  usgs_3dep: [
    "USGS 3DEP Washtenaw lidar",
    "US public domain",
    "https://www.usgs.gov/3d-elevation-program",
  ],
  openfreemap: [
    "OpenFreeMap and OpenMapTiles",
    "Basemap attribution",
    "https://openfreemap.org/",
  ],
  osm: [
    "OpenStreetMap contributors",
    "ODbL 1.0",
    "https://www.openstreetmap.org/copyright",
  ],
  ann_arbor_trees: [
    "City of Ann Arbor street trees",
    "City dataset terms",
    "https://data.a2gov.org/@city-of-ann-arbor/street-trees",
  ],
  ann_arbor_parks: [
    "City of Ann Arbor park amenities",
    "City dataset terms",
    "https://data.a2gov.org/@city-of-ann-arbor/park-amenities",
  ],
  epa_frs: [
    "US EPA Facility Registry Service",
    "US government data",
    "https://www.epa.gov/frs",
  ],
  fema_nfhl: [
    "FEMA National Flood Hazard Layer",
    "US government data",
    "https://www.fema.gov/flood-maps/national-flood-hazard-layer",
  ],
  overture: [
    "Overture Maps Places and contributors",
    "Contributor licenses",
    "/map-licenses/credits.html",
  ],
  mapillary: [
    "Mapillary map features",
    "Map data terms",
    "https://help.mapillary.com/hc/en-us/articles/4407521157138-Downloading-map-data-via-the-Mapillary-web-app",
  ],
};

export function CityLayers({
  visible,
  change, opacity, onOpacity, terrain, onTerrain,
}: {
  opacity: number;
  onOpacity: (value: number) => void;
  terrain: boolean;
  onTerrain: (value: boolean) => void;
  visible: LayerVisibility;
  change: (next: LayerVisibility) => void;
}) {
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const match = (label: string) => label.toLowerCase().includes(query.trim().toLowerCase());
  const matching = groups.filter(key => match(cityClasses[key].label));
  const showCv = match("CV review candidates");
  const showTerrain = match("Terrain elevation");
  const [catalog, setCatalog] = useState<{
    counts?: Partial<Record<CityClass, number>>;
    sources?: string[];
  } | null>(null);
  useEffect(() => {
    // Counts and provenance are only needed inside these two disclosures.
    if (!attempt) return;
    const controller = new AbortController();
    fetch("/api/map/city", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || typeof data !== "object") throw Error("Missing catalog");
        if (!controller.signal.aborted) setCatalog({
            counts: data.counts,
            sources: Array.isArray(data.sources)
              ? data.sources.filter(
                  (source: unknown) => typeof source === "string",
                )
              : undefined,
          });
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  function openCatalog() {
    if (!attempt) setAttempt(1);
  }
  const status = failed ? (
    <div role="alert">Layer counts and sources unavailable.{" "}
      <button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry catalog</button>
    </div>
  ) : !catalog && <small role="status">Loading layer metadata…</small>;
  const counts = catalog?.counts ?? {};
  const sourceIds = new Set([
    "openfreemap",
    "osm",
    "usgs_3dep",
    "naip",
    ...(catalog?.sources ?? []),
  ]);
  return (
    <>
      <details className="city-layers" onToggle={openCatalog}>
        <summary><MapIcon name="layers"/>City layers</summary>
        <div className="layer-toolbar">
          <input type="search" aria-label="Filter city layers" placeholder="Filter layers" value={query} onChange={e => setQuery(e.target.value)} />
          <button onClick={() => {
            setQuery("");
            change(visibleCityLayers);
            onOpacity(100);
            onTerrain(false);
          }}>Reset layers</button>
        </div>
        {status}
        {showCv && <label className="inline-control">
          <input
            type="checkbox"
            checked={visible.cv}
            onChange={(e) => change({ ...visible, cv: e.target.checked })}
          />
          <span className="city-key" style={{ background: "#ac4a86" }} />
          CV review candidates
        </label>}
        {showTerrain && <label className="inline-control">
          <input type="checkbox" checked={terrain} onChange={e => onTerrain(e.target.checked)} />Terrain elevation · 1×
        </label>}
        {matching.includes("buildings") && <label className="layer-opacity">Building opacity
          <input type="range" min="0" max="100" step="1" value={opacity} disabled={!visible.buildings} onChange={e => onOpacity(Number(e.target.value))} />
          <output>{opacity}%</output>
        </label>}
        {!showCv && !showTerrain && !matching.length && <p role="status">No matching city layers.</p>}
        {matching.map((key) => (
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
      <details onToggle={openCatalog}>
        <summary><MapIcon name="info"/>Map data sources</summary>
        {status}
        <a href="/api/map/city" download="sherpai-city-source-catalog.json">
          Download source and release metadata (JSON)
        </a>
        <ul>
          {[...sourceIds].map((source) => {
            if (!Object.hasOwn(mapSources, source))
              return <li key={source}>{source}</li>;
            const entry = mapSources[source];
            const [name, terms, url] = entry;
            return (
              <li key={source}>
                <a href={url}>{name}</a> · {terms}
              </li>
            );
          })}
        </ul>
      </details>
    </>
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
          ["Mapped height", typeof object.height_m === "number" ? object.height_m.toFixed(1)+" m" : undefined],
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

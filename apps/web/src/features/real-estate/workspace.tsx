"use client";
import { toggleSurfaceFullscreen } from "./fullscreen";
import "maplibre-gl/dist/maplibre-gl.css";
import dynamic from "next/dynamic";
import { StudioIcon } from "@/components/studio-icon";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { Feature, LineString } from "geojson";
import type { CameraOptions } from "maplibre-gl";
import EstateMap, { type View } from "./map";
import {
  Analytics,
  Comparison,
  copyShare,
  PropertyCard,
  PropertyDetails,
  SourceLink,
} from "./panels";
import { filterRecords, initialFilters, type Filters } from "./filters";
import {
  categories,
  currency,
  estatePath,
  layers,
  number,
  validId,
  workspacePlaces,
  type Bounds,
  type Detail,
  type Layer,
  type LayerData,
  type Nearby,
  type RecordResponse,
} from "./model";
import "./workspace.css";
import "./property-scene.css";

const PropertyScene = dynamic(() => import("./property-scene"), {
  ssr: false,
  loading: () => (
    <div className="re-opening" role="status">
      Preparing the 3D model…
    </div>
  ),
});

const keys = Object.keys(layers) as Layer[];
const initialVisible = new Set<Layer>(["buildings", "parcels"]);
const modes: View[] = ["2D", "3D", "Property", "Aerial"];
const tabs = ["Discover", "Saved", "Compare", "Market"] as const;
const key = "sherpai.real-estate.favorites.v1";
type Tab = (typeof tabs)[number];
type Command = Parameters<typeof EstateMap>[0]["command"];
function fromAddress() {
  const p = new URLSearchParams(location.search);
  const selected = p.get("property");
  return {
    selected: validId(selected) ? selected : null,
    compare: [
      ...new Set((p.get("compare") ?? "").split(",").filter(validId)),
    ].slice(0, 4),
  };
}
function readFavorites() {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(data)
      ? [...new Set(data.filter(validId))].slice(0, 60)
      : [];
  } catch {
    return [];
  }
}
async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  const result = await response.json();
  if (!response.ok)
    throw Error(result.error ?? "The data source is unavailable.");
  return result;
}
const label: Record<Tab, string> = {
  Discover: "Discover",
  Saved: "Saved",
  Compare: "Compare",
  Market: "Market",
};
const modesLabel: Record<View, string> = {
  "2D": "2D",
  "3D": "3D",
  Property: "Property",
  Aerial: "Aerial",
};
function Disclosure({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function dismiss(event: Event) {
      if (panel.current?.open && !panel.current.contains(event.target as Node))
        panel.current.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, []);
  return (
    <details
      className={className}
      ref={panel}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.stopPropagation();
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary>{title}</summary>
      {children}
    </details>
  );
}

function FilterBar({
  value,
  onChange,
  market,
}: {
  value: Filters;
  onChange: (f: Filters) => void;
  market: boolean;
}) {
  const count = Object.entries(value).filter(
    ([name, field]) =>
      name !== "sort" &&
      field &&
      (market || ["year", "lot", "area", "category"].includes(name)),
  ).length;
  const clear = () => onChange({ ...initialFilters, sort: value.sort });
  const set = <K extends keyof Filters>(field: K, next: Filters[K]) =>
    onChange({ ...value, [field]: next });
  const numeric = (
    field: Extract<
      keyof Filters,
      | "minPrice"
      | "maxPrice"
      | "bedrooms"
      | "bathrooms"
      | "area"
      | "lot"
      | "year"
    >,
    title: string,
    min = 0,
  ) => (
    <label key={field}>
      {title}
      <input
        type="number"
        min={min}
        step={field === "bathrooms" ? 0.5 : 1}
        inputMode="decimal"
        value={value[field]}
        onChange={(e) => set(field, e.target.value)}
      />
    </label>
  );
  return (
    <div className="re-filters">
      <label className="re-category">
        <span>Property type</span>
        <select
          value={value.category}
          onChange={(e) =>
            set("category", e.target.value as Filters["category"])
          }
        >
          <option value="">All types</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <Disclosure title="Filters">
        <div className="re-filter-form">
          {numeric("area", "Minimum building sq ft")}
          {numeric("lot", "Minimum lot sq ft")}
          {numeric("year", "Built in or after", 1700)}
          {market && (
            <>
              <label>
                Listing type
                <select
                  value={value.kind}
                  onChange={(e) =>
                    set("kind", e.target.value as Filters["kind"])
                  }
                >
                  <option value="">Any</option>
                  <option value="sale">For sale</option>
                  <option value="rent">For rent</option>
                </select>
              </label>
              <label>
                Listing status
                <select
                  value={value.status}
                  onChange={(e) =>
                    set("status", e.target.value as Filters["status"])
                  }
                >
                  <option value="">Any</option>
                  <option value="active">Active</option>
                  <option value="pending">Pending</option>
                  <option value="closed">Closed</option>
                </select>
              </label>
              {numeric("minPrice", "Minimum price")}
              {numeric("maxPrice", "Maximum price")}
              {numeric("bedrooms", "Minimum bedrooms")}
              {numeric("bathrooms", "Minimum bathrooms")}
            </>
          )}
          <button type="button" onClick={() => onChange(initialFilters)}>
            Reset filters
          </button>
        </div>
      </Disclosure>
      <label className="re-sort">
        <span>Sort</span>
        <select
          value={value.sort}
          onChange={(e) => set("sort", e.target.value as Filters["sort"])}
        >
          <option value="address">Address</option>
          <option value="area">Area, largest</option>
          <option value="year">Year, newest</option>
          {market && <option value="price">Price, lowest</option>}
        </select>
      </label>
      {count > 0 && (
        <div className="re-filter-state">
          <span>
            {count} active {count === 1 ? "filter" : "filters"}
          </span>
          <button type="button" onClick={clear}>
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}
function LayerPicker({
  visible,
  data,
  terrain,
  onToggle,
  onTerrain,
}: {
  visible: Set<Layer>;
  data: Partial<Record<Layer, LayerData>>;
  terrain: boolean;
  onToggle: (layer: Layer) => void;
  onTerrain: () => void;
}) {
  return (
    <Disclosure title="Layers" className="re-layer-picker">
      <div className="re-layer-sheet">
        <h2 className="studio-heading">
          <StudioIcon name="layers" tone="mint" />
          Map layers
        </h2>
        {keys.map((k) => {
          const layer = data[k];
          return (
            <div className="re-layer" key={k}>
              <label>
                <input
                  type="checkbox"
                  checked={visible.has(k)}
                  onChange={() => onToggle(k)}
                />
                <i style={{ background: layers[k].color }} />
                {layers[k].label}
              </label>
              {visible.has(k) && (
                <div className="re-layer-source">
                  {layer?.state === "available" && layer.source ? (
                    <>
                      <SourceLink item={layer.source} />
                      {layer.truncated && (
                        <small>Zoom in to see the rest of this layer.</small>
                      )}
                    </>
                  ) : (
                    <small>
                      {layer || k === "permits"
                        ? "Source unavailable"
                        : "Loading source…"}
                    </small>
                  )}
                </div>
              )}
            </div>
          );
        })}
        <div className="re-layer">
          <label>
            <input type="checkbox" checked={terrain} onChange={onTerrain} />
            Terrain elevation
          </label>
          <small>Terrarium DEM · applies in 3D modes</small>
        </div>
        <p className="re-note">
          Aerial imagery · USDA NAIP 2024 · central Ann Arbor coverage
        </p>
      </div>
    </Disclosure>
  );
}
export default function RealEstate({ active }: { active: boolean }) {
  const [bounds, setBounds] = useState<Bounds | null>(null),
    [view, setView] = useState<View>("3D"),
    [terrain, setTerrain] = useState(false),
    [tab, setTab] = useState<Tab>("Discover");
  const [visible, setVisible] = useState(initialVisible),
    [layerData, setLayers] = useState<Partial<Record<Layer, LayerData>>>({});
  const [results, setResults] = useState<RecordResponse | null>(null),
    [loading, setLoading] = useState(true),
    [searchError, setSearchError] = useState("");
  const [draft, setDraft] = useState(""),
    [submitted, setSubmitted] = useState(""),
    [filters, setFilters] = useState(initialFilters),
    [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<string | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [detailError, setDetailError] = useState(""),
    [detailRetry, setDetailRetry] = useState(0);
  const [saved, setSaved] = useState<string[]>([]),
    [compare, setCompare] = useState<string[]>([]),
    [stored, setStored] = useState<Record<string, Detail>>({});
  const [viewCommand, setCommand] = useState<Command>(null),
    [route, setRoute] = useState<Feature<LineString> | null>(null),
    [routeText, setRouteText] = useState("");
  const [status, setStatus] = useState(""),
    [ready, setReady] = useState(false);
  const [arrived, setArrived] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const previous = useRef<CameraOptions | null>(null),
    browsingView = useRef<Exclude<View, "Property">>("3D"),
    routeAbort = useRef<AbortController | null>(null);
  const incoming = useRef(false);
  function selectProperty(id: string | null) {
    if (id !== selected) setArrived(null);
    setInside(false);
    routeAbort.current?.abort();
    routeAbort.current = null;
    setRoute(null);
    setRouteText("");
    setDetailError("");
    setDetail(id ? (stored[id] ?? null) : null);
    setSelected(id);
    setView(id ? "Property" : browsingView.current);
    if (!id && previous.current) {
      setCommand({ action: "return", camera: previous.current });
      previous.current = null;
    }
  }
  const readAddress = useEffectEvent(() => {
    const initial = fromAddress();
    selectProperty(initial.selected);
    setCompare(initial.compare);
    setTab((current) =>
      initial.compare.length
        ? "Compare"
        : current === "Compare"
          ? "Discover"
          : current,
    );
  });
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const read = () => readAddress();
    queueMicrotask(() => {
      if (cancelled) return;
      setSaved(readFavorites());
      read();
      incoming.current = true;
    });
    window.addEventListener("popstate", read);
    return () => {
      cancelled = true;
      incoming.current = false;
      routeAbort.current?.abort();
      window.removeEventListener("popstate", read);
    };
  }, [active]);
  const [marketKind, setMarketKind] = useState<"sale" | "rent">("sale");
  const [directory, setDirectory] = useState<"apartments" | "sale" | null>(
    null,
  );
  const [page, setPage] = useState(0);
  const [tourMap, setTourMap] = useState<RecordResponse["tourMap"]>();
  function browse(next: typeof directory) {
    setFilters(initialFilters);
    setDraft("");
    setSubmitted("");
    setPage(0);
    if (next !== directory) setTourMap(undefined);
    setDirectory(next);
    if (next !== directory || submitted || page !== 0) setResults(null);
  }
  const box = bounds?.join(",") ?? "";
  const scope = directory || submitted || box;
  useEffect(() => {
    if (!active || !scope) return;
    const stop = new AbortController();
    queueMicrotask(() => {
      if (!stop.signal.aborted) {
        setLoading(true);
        setSearchError("");
      }
    });
    const params = new URLSearchParams(
      directory
        ? { collection: directory, page: String(page) }
        : submitted
          ? { q: submitted }
          : { bounds: scope },
    );
    void json<RecordResponse>(
      `/api/real-estate/properties?${params}`,
      stop.signal,
    )
      .then((result) => {
        if (!stop.signal.aborted) {
          // Only page zero carries the citywide pins. Paging the cards keeps that map.
          if (directory === "apartments" && !page) setTourMap(result.tourMap);
          setResults(result);
        }
      })
      .catch((e) => {
        if (!stop.signal.aborted) {
          setResults(null);
          setSearchError(e.message);
        }
      })
      .finally(() => {
        if (!stop.signal.aborted) setLoading(false);
      });
    return () => stop.abort();
  }, [active, scope, submitted, retry, directory, page]);
  // A visibility change only starts or stops requests for affected layers.
  // Keep the other in-flight requests for this viewport intact.
  const requests = useRef(new Map<Layer, AbortController>());
  useEffect(() => {
    const layers = requests.current;
    return () => {
      for (const request of layers.values()) request.abort();
      layers.clear();
    };
  }, [active, box, retry]);
  useEffect(() => {
    if (!active || !box) return;
    const requestsByLayer = requests.current;
    for (const [name, stop] of requestsByLayer) {
      if (visible.has(name)) continue;
      stop.abort();
      requestsByLayer.delete(name);
    }
    for (const name of visible) {
      if (requestsByLayer.has(name)) continue;
      const stop = new AbortController();
      requestsByLayer.set(name, stop);
      const params = new URLSearchParams({ layer: name, bounds: box });
      void json<LayerData>(`/api/real-estate/layer?${params}`, stop.signal)
        .then((result) => {
          if (!stop.signal.aborted)
            setLayers((old) => ({ ...old, [name]: result }));
        })
        .catch(() => {
          if (!stop.signal.aborted)
            setLayers((old) => ({
              ...old,
              [name]: {
                state: "unavailable",
                source: null,
                truncated: false,
                data: { type: "FeatureCollection", features: [] },
              },
            }));
        });
    }
  }, [box, visible, active, retry]);
  useEffect(() => {
    if (!active || !selected) return;
    const stop = new AbortController();
    void json<Detail>(`/api/real-estate/properties?id=${selected}`, stop.signal)
      .then((result) => {
        if (!stop.signal.aborted) {
          setDetail(result);
          setStored((old) => ({ ...old, [selected]: result }));
        }
      })
      .catch((e) => {
        if (!stop.signal.aborted) setDetailError(e.message);
      });
    return () => stop.abort();
  }, [selected, active, detailRetry]);
  useEffect(() => {
    if (!active || (tab !== "Compare" && tab !== "Saved")) return;
    const ids = (tab === "Compare" ? compare : saved)
      .slice(0, 60)
      .filter((id) => !stored[id]);
    if (!ids.length) return;
    const stop = new AbortController();
    void (async () => {
      const loaded: Record<string, Detail> = {};
      for (let i = 0; i < ids.length; i += 4) {
        const values = await Promise.allSettled(
          ids
            .slice(i, i + 4)
            .map((id) =>
              json<Detail>(`/api/real-estate/properties?id=${id}`, stop.signal),
            ),
        );
        if (stop.signal.aborted) return;
        for (const v of values)
          if (v.status === "fulfilled") loaded[v.value.property.id] = v.value;
      }
      if (!stop.signal.aborted && Object.keys(loaded).length)
        setStored((old) => ({ ...old, ...loaded }));
    })();
    return () => stop.abort();
  }, [active, tab, compare, saved, stored]);
  const matches = useMemo(
    () =>
      filterRecords(
        results?.records ?? [],
        filters,
        results?.marketConnected ?? false,
      ),
    [results, filters],
  );
  const market = useMemo(() => {
    if (tab !== "Market") return null;
    const prices = matches.flatMap((p) =>
      p.listing?.status === "active" &&
      p.listing.kind === marketKind &&
      p.listing.price !== null
        ? [p.listing.price]
        : [],
    );
    return prices.length
      ? { kind: marketKind, min: Math.min(...prices), max: Math.max(...prices) }
      : null;
  }, [tab, matches, marketKind]);
  const savedRows = useMemo(() => {
    if (tab !== "Saved" || !saved.length) return [];
    const records = new Map(
      results?.records.map((record) => [record.id, record]),
    );
    return saved.flatMap((id) => stored[id]?.property ?? records.get(id) ?? []);
  }, [saved, stored, results, tab]);
  function updateLink(property: string | null, items: string[], push = false) {
    if (!incoming.current) return;
    const p = new URLSearchParams();
    if (property) p.set("property", property);
    if (items.length) p.set("compare", items.join(","));
    const path = estatePath + (p.size ? `?${p}` : "");
    if (location.pathname + location.search !== path)
      window.history[push ? "pushState" : "replaceState"](null, "", path);
  }
  function share(property: string | null, items: string[] = []) {
    void copyShare(property, items)
      .then(() => setStatus("Link copied."))
      .catch(() =>
        setStatus("The shareable address is in your browser’s address bar."),
      );
  }
  function pick(id: string) {
    if (!validId(id)) return;
    selectProperty(id);
    updateLink(id, compare, true);
  }
  function close() {
    selectProperty(null);
    updateLink(null, compare, true);
  }
  function chooseView(mode: View) {
    setInside(false);
    if (mode !== "Property") setArrived(null);
    if (mode !== "Property") {
      browsingView.current = mode;
      previous.current = null;
    }
    setView(mode);
  }
  function save(id: string) {
    const next = saved.includes(id)
      ? saved.filter((key) => key !== id)
      : [...saved, id].slice(-60);
    setSaved(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      setStatus("Saved for this session.");
    }
  }
  function toggleCompare(id: string) {
    if (!compare.includes(id) && compare.length === 4) {
      setStatus("Compare up to four properties at a time.");
      return;
    }
    const next = compare.includes(id)
      ? compare.filter((other) => other !== id)
      : [...compare, id];
    setCompare(next);
    updateLink(selected, next);
  }
  function goRoute(place: Nearby, mode: string) {
    if (!detail) return;
    chooseView("2D");
    routeAbort.current?.abort();
    const stop = new AbortController();
    routeAbort.current = stop;
    setRoute(null);
    setRouteText("Requesting a mapped route…");
    const params = new URLSearchParams({
      from: detail.property.coordinate.join(","),
      to: place.coordinate.join(","),
      mode,
    });
    void json<{
      routes: { points: number[][]; km: number; seconds: number }[];
    }>(`/api/map/route?${params}`, stop.signal)
      .then((data) => {
        if (stop.signal.aborted) return;
        const r = data.routes[0];
        if (
          !r ||
          !Number.isFinite(r.km) ||
          !Number.isFinite(r.seconds) ||
          r.points.length < 2
        )
          throw Error("No route");
        setRoute({
          type: "Feature",
          geometry: { type: "LineString", coordinates: r.points },
          properties: {},
        });
        setRouteText(
          `${place.name} · ${number(r.km)} km · ${Math.max(1, Math.round(r.seconds / 60))} min by the mapped network`,
        );
      })
      .catch(() => {
        if (!stop.signal.aborted)
          setRouteText("A mapped route is unavailable for this destination.");
      });
  }
  function toggleLayer(name: Layer) {
    setVisible((old) => {
      const next = new Set(old);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next = draft.trim();
    if (next.length === 1) {
      setStatus("Enter at least two characters.");
      return;
    }
    setStatus("");
    if (selected) close();
    setTab("Discover");
    setDirectory(null);
    setPage(0);
    if (next === submitted) setRetry((n) => n + 1);
    setSubmitted(next);
  }
  const records = tab === "Saved" ? savedRows : matches;
  const destination = view === "Property" ? detail?.property.id : undefined;
  useEffect(() => {
    if (!destination) return;
    const timer = setTimeout(
      () => setArrived(destination),
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1200,
    );
    return () => clearTimeout(timer);
  }, [destination]);
  const model =
    active &&
    view === "Property" &&
    detail &&
    (inside || arrived === detail.property.id) &&
    detail.buildings.length > 0 &&
    detail.property.category !== "Vacant land"
      ? detail
      : null;
  return (
    <section
      className="re-workspace"
      aria-label="Ann Arbor Real Estate Explorer"
      data-ready={ready}
    >
      <header className="re-toolbar">
        <div className="re-brand">
          <span>Ann Arbor, MI</span>
          <h1>Real Estate Explorer</h1>
        </div>
        <form className="re-search" onSubmit={search}>
          <label className="re-sr" htmlFor="re-search">
            Address or property name
          </label>
          <input
            id="re-search"
            minLength={2}
            maxLength={80}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Address or property name"
            type="search"
          />
          <button type="submit" aria-label="Search" title="Search">
            <StudioIcon name="search" />
          </button>
        </form>
        <div className="re-toolbar-tools">
          <label className="re-place">
            <span className="re-sr">Go to area</span>
            <select
              aria-label="Go to area"
              value=""
              onChange={(e) => {
                const place = workspacePlaces.find(
                  (p) => p.name === e.target.value,
                );
                if (place) {
                  if (selected) close();
                  if (directory) browse(null);
                  setCommand({ action: "place", coordinate: place.coordinate });
                }
              }}
            >
              <option value="" disabled>
                Go to area
              </option>
              {workspacePlaces.map((p) => (
                <option key={p.name}>{p.name}</option>
              ))}
            </select>
          </label>
          <LayerPicker
            visible={visible}
            data={layerData}
            terrain={terrain}
            onToggle={toggleLayer}
            onTerrain={() => setTerrain(!terrain)}
          />
        </div>
      </header>
      <div
        className="re-body"
        data-model={!!model}
        data-inside={!!model && inside}
      >
        <aside className="re-discovery" aria-label="Property discovery">
          <nav className="re-tabs" aria-label="Real estate tools">
            {tabs.map((t) => (
              <button
                type="button"
                key={t}
                aria-current={tab === t ? "page" : undefined}
                onClick={() => setTab(t)}
              >
                {label[t]}
                {t === "Saved" && saved.length > 0
                  ? ` ${saved.length}`
                  : t === "Compare" && compare.length > 0
                    ? ` ${compare.length}`
                    : ""}
              </button>
            ))}
          </nav>
          {(tab === "Discover" || tab === "Saved") && (
            <>
              <div className="re-discovery-heading">
                <h2 className="studio-heading">
                  <StudioIcon name="buildings" tone="violet" />
                  {tab === "Saved"
                    ? "Saved properties"
                    : directory === "apartments"
                      ? "Apartments & condos"
                      : directory === "sale"
                        ? "For sale in Ann Arbor"
                        : submitted
                          ? "Search results"
                          : "Properties in this area"}
                </h2>
                <p role="status">
                  {tab === "Saved"
                    ? `${saved.length} saved on this browser`
                    : loading
                      ? "Loading city records…"
                      : directory && results?.total !== undefined
                        ? `${number(results.total)} ${directory === "sale" ? "active sale records" : "mapped buildings across Ann Arbor"}`
                        : `${matches.length} ${matches.length === 1 ? "record" : "records"}${results?.partial ? " shown" : ""}`}
                </p>
              </div>
              {tab === "Discover" && (
                <div
                  role="group"
                  aria-label="Property collection"
                  className="re-collection"
                >
                  <button
                    type="button"
                    aria-pressed={!directory}
                    onClick={() => browse(null)}
                  >
                    Map area
                  </button>
                  <button
                    type="button"
                    aria-pressed={directory === "apartments"}
                    onClick={() => browse("apartments")}
                  >
                    Apartments & condos
                  </button>
                  {(results?.marketConnected || directory === "sale") && (
                    <button
                      type="button"
                      aria-pressed={directory === "sale"}
                      onClick={() => browse("sale")}
                    >
                      For sale
                    </button>
                  )}
                </div>
              )}
              {tab === "Discover" && !directory && (
                <FilterBar
                  value={filters}
                  onChange={setFilters}
                  market={results?.marketConnected ?? false}
                />
              )}
              <div
                key={directory ? directory + page : "browse"}
                className="re-record-list"
                aria-busy={tab === "Discover" && loading}
              >
                {tab === "Discover" && searchError && (
                  <div role="alert" className="re-empty">
                    <p>{searchError}</p>
                    <button
                      type="button"
                      onClick={() => setRetry((n) => n + 1)}
                    >
                      Retry records
                    </button>
                  </div>
                )}
                {tab === "Discover" &&
                  !searchError &&
                  !loading &&
                  !records.length && (
                    <p className="re-empty">
                      {directory === "sale"
                        ? "No matching active sale records were returned."
                        : directory
                          ? "No matching apartment buildings on this page."
                          : "No public records match this view. Change filters or move the map."}
                    </p>
                  )}
                {tab === "Saved" && !saved.length && (
                  <p className="re-empty">
                    Save properties from the list or the map.
                  </p>
                )}
                {tab === "Saved" && saved.length > savedRows.length && (
                  <p className="re-note">
                    Some saved records could not be loaded yet.
                  </p>
                )}
                {records.map((p) => (
                  <PropertyCard
                    key={p.id}
                    item={p}
                    selected={selected === p.id}
                    saved={saved.includes(p.id)}
                    compared={compare.includes(p.id)}
                    onPick={() => pick(p.id)}
                    onSave={() => save(p.id)}
                    onCompare={() => toggleCompare(p.id)}
                  />
                ))}
              </div>
              {tab === "Discover" &&
                directory &&
                (page > 0 || results?.partial) && (
                  <div className="re-pager">
                    <button
                      type="button"
                      disabled={loading || !page}
                      onClick={() => {
                        setResults(null);
                        setPage(page - 1);
                      }}
                    >
                      Previous
                    </button>
                    <span>Page {page + 1}</span>
                    <button
                      type="button"
                      disabled={loading || !results?.partial}
                      onClick={() => {
                        setResults(null);
                        setPage(page + 1);
                      }}
                    >
                      Next
                    </button>
                  </div>
                )}
              {tab === "Discover" && (
                <p className="re-data-note">
                  {directory === "apartments" &&
                    (results?.mapped === false
                      ? "City parcels. Footprints vary. "
                      : "Select any pin for a 3D tour. ")}
                  {results?.marketConnected
                    ? "City property records and authorized listings"
                    : "City property records · Live listings not connected"}
                </p>
              )}
            </>
          )}
          {tab === "Compare" && (
            <>
              <Comparison
                items={compare.flatMap((id) => stored[id] ?? [])}
                onRemove={toggleCompare}
                onShare={() => share(null, compare)}
              />
              {compare.some((id) => !stored[id]) && (
                <p className="re-empty">
                  Some comparison records could not be loaded yet.
                </p>
              )}
            </>
          )}
          {tab === "Market" && (
            <Analytics
              records={records}
              connected={results?.marketConnected ?? false}
              kind={marketKind}
              onKind={setMarketKind}
            />
          )}
        </aside>
        <div className="re-map-wrap">
          <EstateMap
            active={active}
            inert={!!model}
            view={view}
            terrain={terrain}
            visible={visible}
            layerData={layerData}
            records={records}
            tourMap={
              directory === "apartments" && tab === "Discover"
                ? tourMap
                : undefined
            }
            market={market}
            detail={detail}
            route={route}
            selected={selected}
            onReady={() => setReady(true)}
            onBounds={(area) =>
              setBounds((old) => (old?.join() === area.join() ? old : area))
            }
            onPick={pick}
            onExit={(camera) => {
              previous.current = camera;
            }}
            command={viewCommand}
          />
          {view === "Property" &&
            !model &&
            detail &&
            detail.buildings.length > 0 &&
            detail.property.category !== "Vacant land" && (
              <button
                className="re-skip"
                type="button"
                onClick={() => setArrived(detail.property.id)}
              >
                Skip flight
              </button>
            )}
          {model && (
            <PropertyScene
              key={model.property.id}
              detail={model}
              command={viewCommand}
              inside={inside}
              onInside={setInside}
              onMap={() => chooseView("2D")}
            />
          )}
          <div className="re-map-toolbar" hidden={!!model && inside}>
            <div className="re-modes" role="group" aria-label="Map mode">
              {modes.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={mode === view}
                  disabled={mode === "Property" && !selected}
                  onClick={() => chooseView(mode)}
                >
                  {modesLabel[mode]}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="re-expand"
              aria-label="Toggle map fullscreen"
              onClick={(e) => {
                void toggleSurfaceFullscreen(
                  e.currentTarget.closest(".re-map-wrap"),
                ).catch(() => setStatus("Full screen unavailable."));
              }}
            >
              ⛶
            </button>
            {!model && (
              <button
                type="button"
                className="re-reset"
                onClick={() => setCommand({ action: "reset" })}
                aria-label="Reset view to downtown"
              >
                ⌖
              </button>
            )}
            {(submitted || directory) && !model && (
              <button
                className="re-area"
                type="button"
                onClick={() => {
                  browse(null);
                }}
              >
                Search this area
              </button>
            )}
            {view === "Property" && (
              <div
                className="re-modes"
                role="group"
                aria-label="Exterior camera"
              >
                <button
                  type="button"
                  aria-label="Orbit left"
                  onClick={() => setCommand({ action: "orbit-left" })}
                >
                  ↶
                </button>
                <button
                  type="button"
                  aria-label="Orbit right"
                  onClick={() => setCommand({ action: "orbit-right" })}
                >
                  ↷
                </button>
                <button type="button" onClick={close}>
                  Back to map
                </button>
              </div>
            )}
          </div>
          {market && !model && (
            <p className="re-price-legend">
              <strong>Active {market.kind} asking prices</strong>
              <span>
                <i />
                {currency(market.min)}
                {market.max !== market.min ? ` to ${currency(market.max)}` : ""}
              </span>
            </p>
          )}
          {view === "Aerial" && (
            <p className="re-aerial-credit">USDA NAIP · Ann Arbor 2024</p>
          )}
          {!model &&
            view !== "Aerial" &&
            ["buildings", "parcels"].some(
              (k) =>
                visible.has(k as Layer) &&
                layerData[k as Layer]?.state === "unavailable",
            ) && (
              <p className="re-map-warning" role="status">
                Some city layers are unavailable.{" "}
                <button type="button" onClick={() => setRetry((n) => n + 1)}>
                  Retry
                </button>
              </p>
            )}
        </div>
        {selected &&
          (detail ? (
            <PropertyDetails
              key={selected}
              detail={detail}
              onAddress={pick}
              enquiry={results?.enquiryEnabled ?? false}
              escape={close}
              onEnter={() => {
                setView("Property");
                setInside(true);
              }}
              onExterior={() => {
                setInside(false);
                setView("Property");
                setCommand({
                  action: "exterior",
                  coordinate: detail.property.coordinate,
                });
              }}
              onRoute={goRoute}
              routeText={routeText}
              onSave={() => save(selected)}
              saved={saved.includes(selected)}
              onCompare={() => toggleCompare(selected)}
              compared={compare.includes(selected)}
              onShare={() => share(selected)}
            />
          ) : (
            <section
              className="re-detail re-detail-loading"
              aria-label="Selected property"
            >
              <button
                type="button"
                className="re-close"
                onClick={close}
                aria-label="Close property details"
              >
                ×
              </button>
              <p role={detailError ? "alert" : "status"}>
                {detailError || "Opening property record…"}
              </p>
              {detailError && (
                <button
                  type="button"
                  onClick={() => {
                    setDetailError("");
                    setDetailRetry((n) => n + 1);
                  }}
                >
                  Retry property
                </button>
              )}
            </section>
          ))}
      </div>
      {status && (
        <div className="re-feedback" role="status">
          {status}
          <button
            type="button"
            onClick={() => setStatus("")}
            aria-label="Dismiss message"
          >
            ×
          </button>
        </div>
      )}
    </section>
  );
}

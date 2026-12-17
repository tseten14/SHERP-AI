/* Coordinate source selection, playback and sector filters for the full-screen atlas. */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, CircleHelp, PanelLeftClose, PanelLeftOpen, Pause, Play, X } from "lucide-react";
import { emissionsApi, type EmissionsMapResponse, type MapSourcePoint } from "@/lib/api";
import {
  EMISSIONS_MAP_VIEWS, EMISSIONS_MAP_STATE_VIEWS, type EmissionsMapCountryId, type EmissionsMapView,
} from "@/lib/emissions-map-geography";
import { AtlasScene } from "./AtlasScene";
import { amount, label, netEmissions, sectorLight, type BeaconState } from "./beacons";
import "./atlas.css";

interface AtlasProps extends BeaconState {
  geography: EmissionsMapView;
  countryId: EmissionsMapCountryId;
  stateId: string;
  onCountry: (id: EmissionsMapCountryId) => void;
  onState: (id: string) => void;
  year: number;
  years: number[];
  onYear: (year: number) => void;
  data?: EmissionsMapResponse;
  failed: boolean;
  retry: () => void;
  inventory?: number | null;
  hidden: Set<string>;
  toggleSector: (key: string) => void;
  onHighlight: (key: string) => void;
  reset: () => void;
  onSelect: (point: MapSourcePoint | null) => void;
  areaMt: number | null;
}

export function EmissionsAtlas(props: AtlasProps) {
  const { countryId, geography, stateId, onState, year, years, onYear, data, points, hidden,
    highlight, selected, onSelect, areaMt, inventory } = props;
  const [collapsed, setCollapsed] = useState(() => window.innerWidth <= 760);
  const [tab, setTab] = useState("Sectors");
  const [playing, setPlaying] = useState(false);
  const [search, setSearch] = useState("");
  const next = years[(years.indexOf(year) + 1) % years.length];
  // Keep the current frame visible until the following year has arrived.
  const upcoming = useQuery({
    queryKey: ["emissions", "map", geography.id, next],
    queryFn: ({ signal }) => emissionsApi.map({ gadmId: geography.id }, next, signal),
    enabled: playing && !!data,
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });
  useEffect(() => {
    if (!playing || !data) return;
    if (upcoming.isError && !upcoming.isFetching) { setPlaying(false); return; }
    if (!upcoming.data) return;
    const timer = setTimeout(() => onYear(next), 2100);
    return () => clearTimeout(timer);
  }, [playing, data, upcoming.data, upcoming.isError, upcoming.isFetching, next, onYear]);

  function select(point: MapSourcePoint | null) {
    onSelect(point);
    if (point) {
      setPlaying(false);
      if (window.innerWidth <= 760) setCollapsed(true);
    }
  }

  const ranked = useMemo(() => [...points].sort((a, b) =>
    (b.mtco2e ?? -Infinity) - (a.mtco2e ?? -Infinity)), [points]);
  const term = search.trim().toLowerCase();
  const results = term ? ranked.filter(p => label([p.name, p.subsector, p.sector].join(" ")).toLowerCase().includes(term)) : ranked;
  const position = selected ? ranked.indexOf(selected) : -1;
  const sectors = data?.sectors ?? [];
  const active = sectors.filter(s => !hidden.has(s.sector));
  const total = hidden.size ? netEmissions(points) : data?.total_mtco2e;
  const shares = total != null && total > 0 && active.every(s => s.mtco2e != null && s.mtco2e >= 0);
  const status = data ? points.length.toLocaleString() + " of " + (data.point_count ?? data.points.length).toLocaleString() + " records" :
    props.failed ? "Map data unavailable" : "Loading " + year + " sources…";

  return <section className="atlas" aria-label="Emissions atlas" onKeyDown={e => {
    if (e.key === "Escape") { select(null); setPlaying(false); }
  }}>
    <AtlasScene {...props} onSelect={select} collapsed={collapsed} />
    <aside className="atlas-panel atlas-glass" data-collapsed={collapsed}>
      <header>
        <h1>{collapsed ? geography.name : "Emissions"}</h1>
        <button aria-label={collapsed ? "Show map panel" : "Hide map panel"} aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}</button>
      </header>
      {!collapsed && <>
        <div className="atlas-place">
          <select aria-label="Country" value={countryId} onChange={e => {
            const view = EMISSIONS_MAP_VIEWS.find(v => v.id === e.target.value);
            if (view) props.onCountry(view.id);
          }}>
            {EMISSIONS_MAP_VIEWS.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          {countryId === "USA" && <select aria-label="U.S. state" value={stateId} onChange={e => onState(e.target.value)}>
            <option value="">All states</option>
            {EMISSIONS_MAP_STATE_VIEWS.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>}
        </div>
        <div className="atlas-total" aria-live="polite">
          <span>{year} · Net CO₂e {data?.truncated ? "in sample" : "in mapped records"}</span>
          <strong>{data ? amount(total ?? null) : "—"}</strong>
          <div>{status}
            {(hidden.size > 0 || highlight) && <button onClick={props.reset}>Reset filters</button>}
          </div>
          {shares && <div className="atlas-strip" aria-hidden>
            {active.map(s => <i key={s.sector} style={{ flexGrow: s.mtco2e!, background: sectorLight(s.sector) }} />)}
          </div>}
          {stateId && <div>Statewide net CO₂e <b>{inventory === undefined ? "Loading…" : amount(inventory)}</b></div>}
        </div>
        <div className="atlas-tabs">
          {["Sectors", "Sources", "About"].map(t => <button key={t} aria-pressed={tab === t}
            onClick={() => setTab(t)}>{t === "About" && <CircleHelp size={15} />}{t}</button>)}
        </div>
        {tab === "Sectors" && <>
          <div className="atlas-list">
            {sectors.map(({ sector, mtco2e }) =>
              <div key={sector} className="atlas-sector">
                <input type="checkbox" aria-label={"Show " + label(sector)} checked={!hidden.has(sector)}
                  onChange={() => props.toggleSector(sector)} />
                <button aria-pressed={highlight === sector} disabled={hidden.has(sector)}
                  onClick={() => props.onHighlight(sector)} title={label(sector) + " · " + amount(mtco2e) + " CO₂e"}>
                  <i style={{ background: sectorLight(sector) }} />
                  <span>{label(sector)}</span>
                  <b>{shares && !hidden.has(sector) ? ((mtco2e! / total!) * 100).toFixed(1) + "%" : amount(mtco2e)}</b>
                </button>
              </div>)}
          </div>
          <footer>Choose a sector to highlight it. Select a light to inspect the source.
            {geography.id === "USA" && " Select a state to zoom in."}</footer>
        </>}
        {tab === "Sources" && <>
          <input className="atlas-search" type="search" aria-label="Find a source" placeholder="Find a source or sector"
            value={search} onChange={e => setSearch(e.target.value)} />
          <div className="atlas-list">
            {!results.length && <p>No matching sources</p>}
            {results.map((point, i) => <button className="atlas-source" key={i}
              aria-pressed={selected === point} onClick={() => select(point)}>
              <i style={{ background: sectorLight(point.sector) }} />
              <span>{point.name || "Unnamed source"}<small>{label(point.sector)}</small></span>
              <b>{amount(point.mtco2e)}</b>
            </button>)}
          </div>
        </>}
        {tab === "About" && <div className="atlas-info">
          <b>Reading the map</b>
          <p>Taller lights indicate larger annual emissions. Height in 3D and radius in 2D use a logarithmic scale that stays fixed across years. Rings mark net removals, squares mark missing estimates and dots at ground level mark zero.</p>
          <p>Drag to pan. Right-drag or use two fingers to tilt and rotate. Select 3D to switch to a flat map.</p>
          <b>Coverage and sources</b>
          {data?.truncated && <p>{data.sample_limit_per_sector ? "Up to " + data.sample_limit_per_sector + " top records per sector." : "Only a sample of records is shown."} The sample can change each year. Totals cover enabled sectors across the selected area, including points outside the screen.</p>}
          <p>Records include facilities and estimates for larger areas. Mt, kt and t are millions, thousands and tonnes of CO₂ equivalent using 100-year global warming potential.</p>
          {!!data?.missing_coordinates && <p>{data.missing_coordinates} records without coordinates excluded.</p>}
          {!!data?.missing_emissions && <p>{data.missing_emissions} missing estimates. Affected totals are unavailable.</p>}
          <p><a href="https://climatetrace.org/data" target="_blank" rel="noreferrer">Climate TRACE (CC BY 4.0)</a> · Boundaries from {countryId === "USA" ? "U.S. Census Bureau (2025)" : "geoBoundaries (CC BY 4.0)"}</p>
        </div>}
      </>}
    </aside>
    {!data && <div className="atlas-notice" role="status">{status} {props.failed && <button onClick={props.retry}>Retry</button>}</div>}
    {data && !points.length && <div className="atlas-notice" role="status">
      {hidden.size ? <button onClick={props.reset}>Show all sectors</button> : "No mapped records for this year"}
    </div>}
    {selected && <article className="atlas-detail atlas-glass">
      <header><span><i style={{ background: sectorLight(selected.sector) }} />{label(selected.sector)}</span>
        <button aria-label="Close source" onClick={() => select(null)}><X /></button></header>
      <h2>{selected.name || "Unnamed source"}</h2>
      <p>{selected.is_asset ? "Facility" : selected.source_kind === "unknown" ? "Mapped record" : "Area estimate"}
        {selected.subsector && " · " + label(selected.subsector)}</p>
      <strong>{amount(selected.mtco2e)} CO₂e · {year}</strong>
      <small>{selected.lat.toFixed(4)}°, {selected.lng.toFixed(4)}°</small>
      {areaMt != null && <p>District total · {amount(areaMt)} CO₂e</p>}
      <div>
        <button aria-label="Previous source" disabled={position <= 0} onClick={() => select(ranked[position - 1])}><ChevronLeft /></button>
        <span>{position + 1} of {ranked.length} sources</span>
        <button aria-label="Next source" disabled={position >= ranked.length - 1} onClick={() => select(ranked[position + 1])}><ChevronRight /></button>
      </div>
    </article>}
    <div className="atlas-time atlas-glass" role="group" aria-label="Map year">
      {upcoming.isError && !playing && <span role="alert">Could not load {next}. Select the year to retry.</span>}
      {playing && !upcoming.data && <span role="status">Loading {next}…</span>}
      <button disabled={!data} aria-label={playing ? "Pause timeline" : "Play timeline"}
        onClick={() => { onSelect(null); setPlaying(!playing); }}>
        {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      {years.map(y => <button key={y} aria-pressed={y === year}
        onClick={() => { setPlaying(false); onYear(y); }}>{y}</button>)}
    </div>
  </section>;
}

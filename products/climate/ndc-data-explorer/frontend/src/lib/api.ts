/**
 * HTTP client for the Uganda NDC Express API (`server.js`, `/api/v1/*`).
 *
 * Dev: leave `VITE_API_BASE_URL` unset — Vite proxies `/api` → `API_PORT` (8787).
 * Prod: same-origin `/api/v1` unless `VITE_API_BASE_URL` points at a separate API host.
 *
 * Emissions: dashboard, timeseries, progress, districts, sources, map, predictions,
 * spatial-confidence, trackability. Catalog + ingest helpers are also defined here.
 *
 * @see docs/dev/architecture.md
 */

import type { IndicatorPanelEntry } from "./emissions-integration";
import { readJson } from "./api-request";
import { defaultInventoryRange } from "../../../shared/inventoryYears.js";
import emissionsMapStates from "../../../shared/emissionsMapStates.json";
import { ALL_TRACE_SLUGS } from "../../../config/ndcTargets.js";
import type {
  PolicyCatalogDocumentResponse,
  PolicyPassageCorpusMetaResponse,
  PolicyPassageDocument,
  PolicyPassagesListResponse,
  PolicyPassagesSearchResponse,
  PolicyDocumentsCuratedResponse,
  PolicyDocumentsListResponse,
  PolicyDocumentsMetaResponse,
  PolicyTopicsResponse,
  McfProjectsMetaResponse,
  McfProjectsSearchResponse,
} from "./policy-documents";
import type { ZodType } from "zod";
import {
  safeParseOrLog,
  emissionsDashboardSchema,
  indicatorPanelResponseSchema,
  ingestScanReportSchema,
} from "./schemas";

/** Same-origin in dev (Vite proxy) and production; override with VITE_API_BASE_URL. */
export function resolveApiHost(): string {
  const env = import.meta.env.VITE_API_BASE_URL?.trim();
  if (import.meta.env.DEV) {
    return env || import.meta.env.BASE_URL.replace(/\/$/, "");
  }
  if (env && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(env)) {
    return env.replace(/\/$/, "");
  }
  return import.meta.env.BASE_URL.replace(/\/$/, "");
}

const BASE = resolveApiHost();

/**
 * How import requests prove they are allowed.
 *
 * They no longer carry a key. The write passphrase used to be read from
 * VITE_INGEST_API_KEY and attached here, which meant Vite compiled its value
 * into the JavaScript served to every visitor — the secret guarding the import
 * endpoints was printed in the page source for anyone who looked.
 *
 * Instead the operator unlocks the session once (see operator-session.ts) and
 * the server sets a cookie the browser attaches automatically. `credentials`
 * below is what tells fetch to send it. The passphrase itself never reaches the
 * browser, so there is nothing in the bundle left to steal.
 */
const withCredentials: Pick<RequestInit, "credentials"> = { credentials: "include" };

async function getJSON<T>(path: string, init: RequestInit = {}, timeoutMs?: number): Promise<T> {
  return readJson<T>(`${BASE}${path}`, init, timeoutMs ?? 30_000);
}

async function getJSONValidated<T>(path: string, schema: ZodType<T>, label: string, init: RequestInit = {}): Promise<T> {
  const raw = await getJSON<unknown>(path, init);
  const parsed = safeParseOrLog(schema, raw, label);
  if (!parsed.ok) {
    throw new Error(`Invalid API response (${label})`);
  }
  return parsed.data;
}

async function postJSON<T>(
  path: string,
  body: unknown,
  headers: HeadersInit = {},
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    ...init,
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    const detail =
      payload && typeof payload === "object" && "error" in payload
        ? String(payload.error)
        : `${res.status} ${res.statusText}`;
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

async function putJSON<T>(
  path: string,
  body: unknown,
  headers: HeadersInit = {},
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    ...init,
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    const detail =
      payload && typeof payload === "object" && "error" in payload
        ? String(payload.error)
        : `${res.status} ${res.statusText}`;
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

async function deleteJSON<T = { ok: boolean }>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: "DELETE", ...init });
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    const detail =
      payload && typeof payload === "object" && "error" in payload
        ? String(payload.error)
        : `${res.status} ${res.statusText}`;
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export type NdcSectorKey = "afolu" | "energy" | "transport" | "ippu" | "agriculture" | "waste";
export type SectorStatus = "on_track" | "at_risk" | "mixed" | "off_track" | "unknown";

export interface SectorSummaryEntry {
  latest_year: number | null;
  latest_value: number | null;
  status: SectorStatus;
  progress_pct: number | null;
}

export interface TimeseriesPoint {
  year: number;
  value: number | null;
}

export interface TimeseriesResponse {
  sector: NdcSectorKey;
  unit: "MtCO2e";
  data_source: string;
  data_license: string;
  geography: "national" | "district";
  gadm_id?: string;
  district_name?: string | null;
  district_unavailable?: boolean;
  timeseries: TimeseriesPoint[];
}

export interface DistrictListEntry {
  name: string;
  gadm_id: string;
}

export interface DistrictsResponse {
  national: { gadm_id: string; name: string };
  districts: DistrictListEntry[];
  data_source: string;
  note: string;
}

export interface EmissionsSource {
  id: number | string | null;
  name: string | null;
  sector: string | null;
  subsector: string | null;
  source_type: string | null;
  asset_type: string | null;
  is_asset: boolean;
  centroid: { lat: number | null; lng: number | null } | null;
  emissions_tco2e: number | null;
  emissions_mtco2e: number | null;
  year: number | string | null;
}

export interface EmissionsSourcesResponse {
  year: number;
  gadm_id: string;
  limit: number;
  offset: number;
  count: number;
  sources: EmissionsSource[];
  geography: "national" | "district";
  district_name: string | null;
  data_source: string;
  data_license: string;
  note: string;
  from_cache?: boolean;
}

export interface TrackabilityVariable {
  id: string;
  label: string;
  description: string;
  measurement_type: string;
  unit: string;
  trackable: boolean;
  sector_slugs: string[];
  note: string | null;
}

export interface CountryTargetEntry {
  sector: string;
  variable_id: string | null;
  label: string;
  baseline_year: number;
  baseline: number;
  target_year: number;
  target: number;
  unit: string;
  condition: string;
  reduction_pct: number | null;
  climate_trace_trackable: boolean;
  climate_trace_slugs: string[];
}

export interface TrackabilityResponse {
  country: string;
  country_name: string;
  gadm_id: string;
  targets: CountryTargetEntry[];
  variables: TrackabilityVariable[];
  available_countries: string[];
  data_source: string;
  note: string;
}

export interface SpatialConfidenceSector {
  sector: string;
  total_mtco2e: number | null;
  located_mtco2e: number | null;
  distributed_mtco2e: number | null;
  certain_pct: number | null;
  difference_mtco2e?: number | null;
}

export interface SpatialConfidenceResponse {
  gadm_id: string;
  year: number;
  aggregate_mtco2e: number | null;
  located_mtco2e: number | null;
  distributed_mtco2e: number | null;
  certain_pct: number | null;
  uncertain_pct: number | null;
  located_source_count: number;
  located_aggregation_count: number;
  truncated: boolean;
  difference_mtco2e?: number | null;
  missing_coordinates?: number;
  missing_emissions?: number;
  sectors: SpatialConfidenceSector[];
  geography: "national" | "district";
  district_name: string | null;
  data_source: string;
  data_license: string;
  methodology: string;
  methodology_url: string;
  from_cache?: boolean;
}

export interface MapSourcePoint {
  key?: string;
  source_kind?: "asset" | "administrative" | "unknown";
  source_type?: string | null;
  source_url?: string;
  emissions_tco2e?: number | null;
  id: number | string | null;
  name: string | null;
  sector: string;
  subsector: string | null;
  is_asset: boolean;
  lat: number;
  lng: number;
  mtco2e: number | null;
}

export interface MapSectorTotal {
  sector: string;
  mtco2e: number | null;
}

export interface EmissionsMapResponse {
  gadm_id: string;
  year: number;
  point_count: number;
  asset_count: number;
  total_mtco2e: number | null;
  truncated: boolean;
  sample_limit_per_sector?: number | null;
  missing_coordinates?: number;
  missing_emissions?: number;
  sectors: MapSectorTotal[];
  points: MapSourcePoint[];
  geography: "national" | "district" | "state";
  district_name: string | null;
  state_name?: string;
  data_source: string;
  data_license: string;
  note: string;
  from_cache?: boolean;
}

export interface StateMapInventory {
  gadm_id: string;
  state_name: string;
  year: number;
  total_mtco2e: number | null;
}

export type TranslatorGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon;

export interface TranslatorCoverage {
  fetched_rows: number;
  duplicate_rows: number;
  missing_coordinates: number;
  missing_emissions: number;
  complete_pagination: boolean;
}
export interface TranslatorPeriod { year: number; complete_year: boolean; label: string }
export interface TranslatorProvider {
  id: string;
  name: string;
  spatial_method: "point_filter" | "raster_zonal_statistics" | "polygon_intersection" | "district_lookup" | "national_context";
  metric: string;
  units: string;
  gas: string;
  api_version: string;
  api_url: string;
  api_dataset_release: string | null;
  published_release: { version: string; published_at: string; data_through: string; verified_at: string; url: string };
  license: string;
  license_url: string;
}
export interface TranslatorBoundary { source: string; year: number; version: string; license: string; url: string; source_url: string; note: string }
export interface TranslatorMetadata { years: number[]; default_year: number; providers: TranslatorProvider[]; boundary: TranslatorBoundary }
export interface TranslatorSources { year: number; points: MapSourcePoint[]; coverage: TranslatorCoverage; retrieved_at: string; period: TranslatorPeriod }

export interface ClimateTracePublishedRelease { version: string; published_at: string; data_through: string; verified_at: string; url: string }
export interface ClassificationCategory { code: string; label: string; subsector: string; scope: string; coverage: "partial" }
export interface ClassificationCatalog {
  geography: "UGA"; unit: "MtCO2e"; gas: string; year_min: number;
  latest_complete_year: number; latest_available_year: number;
  categories: ClassificationCategory[];
  provenance: { source: string; api_version: string; api_url: string; published_release: ClimateTracePublishedRelease; api_dataset_release: null };
}
export interface ClassificationSeries {
  category: ClassificationCategory; geography: "UGA"; unit: "MtCO2e"; gas: string;
  since: number; to: number;
  series: Array<{ year: number; value_mtco2e: number | null; status: "available" | "no_data" | "upstream_error"; complete_year: boolean; source_url: string | null }>;
  retrieved_at: string;
  provenance: ClassificationCatalog["provenance"];
}
export interface TranslatorReconciliation {
  year: number; gas: string; unit: "MtCO2e"; boundary_count: number;
  national_aggregate_mtco2e: number; mapped_district_rollup_mtco2e: number;
  difference_mtco2e: number | null; assigned_source_count: number;
  unmatched_source_count: number; multiple_boundary_source_count: number;
  missing_emissions_count: number; excluded_missing_coordinates: number;
  districts: Array<{ id: string; name: string; source_count: number; missing_emissions_count: number; known_mtco2e: number }>;
  retrieved_at: string; boundary_provenance: TranslatorBoundary;
  provenance: { source: string; api_version: string; published_release: ClimateTracePublishedRelease; api_dataset_release: null };
  note: string;
}

export interface PolygonInsightsResponse {
  schema_version: string;
  selection_name: string;
  period: TranslatorPeriod;
  boundary_provenance: TranslatorBoundary;
  coverage: TranslatorCoverage;
  missing_emissions_count: number;
  unknown_source_count: number;
  asset_total_mtco2e: number | null;
  administrative_total_mtco2e: number | null;
  unknown_total_mtco2e: number | null;
  filters: { sectors: string[] | null };
  indicators: Array<{ provider_id: string; metric: string; value: number | null; units: string; spatial_method: TranslatorProvider["spatial_method"]; period: TranslatorPeriod; coverage: TranslatorCoverage }>;
  geometry: TranslatorGeometry;
  year: number;
  area_km2: number;
  intersected_districts: Array<{ name: string; boundary_id: string; overlap_pct: number; overlap_km2: number }>;
  mapped_total_mtco2e: number | null;
  source_count: number;
  asset_count: number;
  administrative_source_count: number;
  sectors: Array<{ sector: string; mtco2e: number | null; source_count: number; share_pct: number | null; missing_emissions_count: number }>;
  top_sources: MapSourcePoint[];
  sources: MapSourcePoint[];
  trend: Array<{ year: number; mapped_total_mtco2e: number | null; source_count: number | null; complete_year: boolean; status: "available" | "missing_emissions" | "unavailable"; retrieved_at: string | null }>;
  spatial_confidence: { scope: "mapped_sources_only"; complete_inventory: false; explanation: string };
  provenance: TranslatorProvider & { source: string; dataset_year: number; retrieved_at: string };
}

/** Geography selector for emissions queries. Omit for national (UGA). */
export interface GeographyOpts {
  /** Climate TRACE GADM id, e.g. "UGA.16_1". */
  gadmId?: string;
  /** District display name, e.g. "Kampala" (resolved server-side). */
  district?: string;
}

export interface ProgressResponse {
  progress_comparable?: boolean;
  sector: NdcSectorKey;
  unit: "MtCO2e";
  label: string;
  condition: string;
  baseline_year: number;
  baseline_value: number | null;
  target_year: number;
  target_value: number | null;
  latest_year: number | null;
  latest_value: number | null;
  progress_pct: number | null;
  status: SectorStatus;
  data_source: string;
  methodology?: "ndc_baseline_vs_trace_observed" | "ndc_bau_cap_vs_trace_observed";
  progress_method?: "bau_cap" | "baseline_reduction" | null;
  bau_2030?: number | null;
  scope_note?: string | null;
  trace_yoy_pct?: number | null;
  baseline_vs_trace_delta_mt?: number | null;
  missing_slugs?: string[];
}

export interface SlugBreakdownBySector {
  reference_year: number;
  slugs: string[];
  values_mt: Record<string, number | null>;
  missing_slugs: string[];
}

export interface EmissionsReconciliation {
  reference_year: number;
  country_total_mt: number | null;
  sector_sum_mt: number | null;
  ui_sector_sum_mt: number | null;
  delta_mt: number | null;
  unmapped_slugs: string[];
  missing_slugs: string[];
  slug_breakdown: Record<string, number | null>;
  note?: string;
}

export interface EmissionsCoverage {
  methodology: string;
  sector_scope_notes: Record<string, string>;
  unmapped_slugs: string[];
}

export interface EmissionsDashboard {
  total_timeseries?: TimeseriesPoint[];
  since: number;
  to: number;
  inventory_year: number;
  /** Climate TRACE gas used for this payload (default co2e_100yr). */
  gas?: string;
  on_track: number;
  off_track: number;
  mixed: number;
  impl_gaps: number | null;
  mrv_gaps: number | null;
  global_rank: number | null;
  total_co2e_mtco2e: number | null;
  yoy_change_mtco2e: number | null;
  data_stale: boolean;
  from_cache: boolean;
  data_source: string;
  api_docs_url: string;
  geography?: "national" | "district";
  gadm_id?: string;
  district_name?: string | null;
  target_scope?: "national" | "district";
  timeseries: Partial<Record<NdcSectorKey, TimeseriesPoint[]>>;
  progress: Partial<Record<NdcSectorKey, ProgressResponse>>;
  sectors: Partial<Record<NdcSectorKey, SectorSummaryEntry>>;
  slug_breakdown_by_sector?: Partial<Record<NdcSectorKey, SlugBreakdownBySector>>;
  reconciliation?: EmissionsReconciliation;
  coverage?: EmissionsCoverage;
}

export interface EmissionsSummary {
  on_track: number;
  off_track: number;
  mixed: number;
  impl_gaps: number | null;
  mrv_gaps: number | null;
  global_rank: number | null;
  total_co2e_mtco2e: number | null;
  yoy_change_mtco2e: number | null;
  data_stale: boolean;
  from_cache: boolean;
  data_source?: string;
  api_docs_url?: string;
  sectors: Partial<Record<NdcSectorKey, SectorSummaryEntry>>;
  reconciliation?: EmissionsReconciliation;
}

export type PredictionStatus =
  | "on_track"
  | "at_risk"
  | "off_track"
  | "unknown"
  | "insufficient_data";

export interface PredictionForecastPoint {
  year: number;
  yhat: number | null;
  lower: number | null;
  upper: number | null;
}

export interface SectorPrediction {
  label: string;
  unit: string;
  history: { year: number; value: number | null }[];
  forecast: PredictionForecastPoint[];
  predicted_value: number | null;
  predicted_lower?: number | null;
  predicted_upper?: number | null;
  target_value: number | null;
  baseline_value: number | null;
  bau_2030?: number | null;
  condition?: string | null;
  reduction_below_bau_pct?: number | null;
  gap: number | null;
  gap_pct: number | null;
  status: PredictionStatus;
  model: string | null;
  r2: number | null;
  n_points: number;
  note: string | null;
  comparison_available?: boolean;
  comparison_note?: string | null;
}

export interface PredictionsResponse {
  ok: boolean;
  engine: string;
  target_year: number;
  predictions: Partial<Record<NdcSectorKey, SectorPrediction>>;
  summary: {
    on_track: number;
    at_risk: number;
    off_track: number;
    unknown: number;
    insufficient_data: number;
    total_predicted: number | null;
    total_target: number | null;
    total_gap: number | null;
  };
  geography: "national" | "district";
  gadm_id: string;
  district_name: string | null;
  observed_from: number;
  observed_to: number;
  data_source: string;
  methodology: string;
  target_scope: string;
  from_cache: boolean;
}

function applyGeography(q: URLSearchParams, opts?: GeographyOpts) {
  if (opts?.gadmId) q.set("gadm_id", opts.gadmId);
  else if (opts?.district) q.set("district", opts.district);
}

/** Used when the SherpAI API is down. Climate TRACE allows browser reads. */
async function mapFromClimateTrace(gadmId: string, year: number, signal?: AbortSignal): Promise<EmissionsMapResponse> {
  const pages = await Promise.all(ALL_TRACE_SLUGS.map(async (sector) => {
    const url = new URL("https://api.climatetrace.org/v7/sources");
    url.searchParams.set("year", String(year));
    url.searchParams.set("gas", "co2e_100yr");
    url.searchParams.set("gadmId", gadmId);
    url.searchParams.set("sectors", sector);
    url.searchParams.set("limit", "100");
    const response = await fetch(url, { signal });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data.filter((row) => row?.sector === sector) : [];
  }));
  const points: MapSourcePoint[] = [];
  const bySector = new Map<string, number | null>();
  let missingEmissions = 0;
  for (const row of pages.flat()) {
    const lat = row?.centroid?.latitude;
    const lng = row?.centroid?.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const tonnes = row.emissionsQuantity;
    const mtco2e = typeof tonnes === "number" && Number.isFinite(tonnes) ? tonnes / 1_000_000 : null;
    const sector = String(row.sector);
    if (mtco2e == null) missingEmissions += 1;
    const sectorTotal = bySector.get(sector);
    bySector.set(sector, mtco2e == null || sectorTotal === null ? null : (sectorTotal ?? 0) + mtco2e);
    points.push({
      id: row.id ?? null,
      name: row.name ?? null,
      sector,
      subsector: row.subsector ?? null,
      is_asset: row.sourceType != null && row.sourceType !== "gadm-aggregation",
      lat,
      lng,
      mtco2e,
    });
  }
  if (!points.length) throw new Error("Climate TRACE returned no mapped sources");
  const sectors = [...bySector.entries()]
    .map(([sector, mtco2e]) => ({ sector, mtco2e }))
    .sort((a, b) => (b.mtco2e ?? 0) - (a.mtco2e ?? 0));
  const state = emissionsMapStates.find(({ id }) => id === gadmId);
  return {
    gadm_id: gadmId,
    year,
    point_count: points.length,
    asset_count: points.filter((point) => point.is_asset).length,
    total_mtco2e: missingEmissions ? null : sectors.reduce((sum, sector) => sum + (sector.mtco2e ?? 0), 0),
    missing_emissions: missingEmissions,
    truncated: true,
    sample_limit_per_sector: 100,
    sectors,
    points,
    geography: state ? "state" : "national",
    district_name: null,
    ...(state && { state_name: state.name }),
    data_source: "Climate TRACE",
    data_license: "Creative Commons 4.0",
    note: "Loaded directly from Climate TRACE because the map API was unavailable.",
  };
}

export const emissionsApi = {
  dashboard: (since?: number, to?: number, opts?: GeographyOpts, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    if (since != null) q.set("since", String(since));
    if (to != null) q.set("to", String(to));
    applyGeography(q, opts);
    const qs = q.toString();
    return getJSONValidated<EmissionsDashboard>(
      `/api/v1/emissions/dashboard${qs ? `?${qs}` : ""}`,
      emissionsDashboardSchema,
      "emissions.dashboard",
      { signal },
    );
  },
  districts: () => getJSON<DistrictsResponse>("/api/v1/emissions/districts"),
  trackability: (country?: string) =>
    getJSON<TrackabilityResponse>(
      `/api/v1/emissions/trackability${country ? `?country=${encodeURIComponent(country)}` : ""}`,
    ),
  sources: (opts?: GeographyOpts, params?: { year?: number; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    applyGeography(q, opts);
    if (params?.year != null) q.set("year", String(params.year));
    if (params?.limit != null) q.set("limit", String(params.limit));
    if (params?.offset != null) q.set("offset", String(params.offset));
    const qs = q.toString();
    return getJSON<EmissionsSourcesResponse>(`/api/v1/emissions/sources${qs ? `?${qs}` : ""}`);
  },
  predictions: (opts?: GeographyOpts) => {
    const q = new URLSearchParams();
    applyGeography(q, opts);
    const qs = q.toString();
    return getJSON<PredictionsResponse>(`/api/v1/emissions/predictions${qs ? `?${qs}` : ""}`);
  },
  spatialConfidence: (opts?: GeographyOpts, year?: number) => {
    const q = new URLSearchParams();
    applyGeography(q, opts);
    if (year != null) q.set("year", String(year));
    const qs = q.toString();
    return getJSON<SpatialConfidenceResponse>(`/api/v1/emissions/spatial-confidence${qs ? `?${qs}` : ""}`);
  },
  map: async (opts?: GeographyOpts, year?: number, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    applyGeography(q, opts);
    if (year != null) q.set("year", String(year));
    const qs = q.toString();
    try {
      return await getJSON<EmissionsMapResponse>(`/api/v1/emissions/map${qs ? `?${qs}` : ""}`, { signal }, 90_000);
    } catch (error) {
      if (!opts?.gadmId || year == null) throw error;
      return mapFromClimateTrace(opts.gadmId, year, signal);
    }
  },
  stateMapInventory: (gadmId: string, year: number, signal?: AbortSignal) => {
    const q = new URLSearchParams({ gadm_id: gadmId, year: String(year) });
    return getJSON<StateMapInventory>(`/api/v1/emissions/map/state-inventory?${q}`, { signal });
  },
  translatorMetadata: (signal?: AbortSignal) => getJSON<TranslatorMetadata>("/api/v1/emissions/translator/metadata", { signal }),
  translatorDistricts: (signal?: AbortSignal) => getJSON<GeoJSON.FeatureCollection<TranslatorGeometry>>("/api/v1/emissions/translator/districts", { signal }),
  translatorSources: (year: number, signal?: AbortSignal) => getJSON<TranslatorSources>(`/api/v1/emissions/translator/sources?year=${year}`, { signal }),
  translatorReconciliation: (year: number, signal?: AbortSignal) => getJSON<TranslatorReconciliation>(`/api/v1/emissions/translator/reconciliation?year=${year}`, { signal }),
  classificationCatalog: (signal?: AbortSignal) => getJSON<ClassificationCatalog>("/api/v1/emissions/classification/catalog", { signal }),
  classificationSeries: (code: string, since: number, to: number, signal?: AbortSignal) => {
    const q = new URLSearchParams({ code, since: String(since), to: String(to) });
    return getJSON<ClassificationSeries>(`/api/v1/emissions/classification/series?${q}`, { signal });
  },
  polygonInsights: (body: { geometry?: TranslatorGeometry; year: number; sectors?: string[]; selection_kind?: "custom" | "district"; district_id?: string }, signal?: AbortSignal) =>
    postJSON<PolygonInsightsResponse>("/api/v1/emissions/polygon-insights", body, {}, { signal }),
  summary: () => getJSON<EmissionsSummary>("/api/v1/emissions/summary"),
  timeseries: (sector: NdcSectorKey, since?: number, to?: number, opts?: GeographyOpts) => {
    const q = new URLSearchParams({ sector });
    if (since != null) q.set("since", String(since));
    if (to != null) q.set("to", String(to));
    applyGeography(q, opts);
    return getJSON<TimeseriesResponse>(`/api/v1/emissions/timeseries?${q}`);
  },
  progress: (sector: NdcSectorKey, since?: number, to?: number, opts?: GeographyOpts) => {
    const q = new URLSearchParams({ sector });
    if (since != null) q.set("since", String(since));
    if (to != null) q.set("to", String(to));
    applyGeography(q, opts);
    return getJSON<ProgressResponse>(`/api/v1/emissions/progress?${q}`);
  },
  provenance: () => getJSON<Record<string, unknown>>("/api/v1/provenance"),
  climateTraceHealth: () =>
    getJSON<{ status: string; latency_ms?: number; http_status?: number; last_checked: string }>(
      "/api/v1/health/climatetrace",
    ),
};

export interface IndicatorPanelResponse {
  since: number;
  to: number;
  targets: Record<string, IndicatorPanelEntry>;
  data_source: string;
}

export interface CatalogActivityRow {
  id: string;
  target_id: string;
  sort_order: number;
  body: Record<string, unknown>;
}

export interface CatalogMitigationRow {
  id: string;
  target_id: string;
  sector_id: string;
  sort_order: number;
  body: Record<string, unknown>;
}

export interface IngestHealthResponse {
  ok: boolean;
  analysis: {
    tabular_engine: "pandas" | "javascript_fallback";
    python3: boolean;
    pandas_version?: string | null;
    install_hint?: string | null;
  };
}

export type IngestDatasetKind = "indicator_progress" | "activity_outputs" | "district_values";

export interface IngestImportPayload {
  filename: string;
  kind: IngestDatasetKind;
  mapping: Record<string, string>;
  rows: Record<string, unknown>[];
  status: "Draft" | "Published";
}

export interface IngestImportResponse {
  import_id: string;
  status: "Draft" | "Published";
  kind: IngestDatasetKind;
  rows_total: number;
  rows_ok: number;
  errors: Array<{ row: number; message: string }>;
  persisted: boolean;
}

export type IngestFileType = "pdf" | "csv" | "json";
export type IngestJobStatus = "pending" | "processing" | "complete" | "failed";
export type InferredColumnType = "number" | "date" | "text";
export type ObservationField = "year" | "value" | "source" | "target_id";

export interface IngestParseWarning {
  message: string;
  rowNumbers?: number[];
}

export interface IngestPdfInsights {
  pages: number;
  chars: number;
  parseEngine: string;
  about: Record<string, unknown>;
  analysis: Record<string, unknown>;
  recommendations: string[];
}

export interface IngestUploadResponse {
  jobId: string;
  fileType: IngestFileType;
  rowCount: number;
  headers: string[];
  inferredTypes: Record<string, InferredColumnType>;
  columnMapping: Partial<Record<ObservationField, string | null>>;
  pipelineDefaults?: PipelineFilterOptions;
  fileKind?: "policy_catalog" | "indicator";
  preview: Record<string, unknown>[];
  warnings: IngestParseWarning[];
  pdfInsights?: IngestPdfInsights;
}

export interface PipelineFilterOptions {
  ugandaOnly?: boolean;
  dropDuplicates?: boolean;
  latestYearOnly?: boolean;
  /** Catalog files without amounts: each row counts as 1 */
  documentCountMode?: boolean;
}

export interface PipelineStep {
  id: string;
  label: string;
  rowsBefore: number;
  rowsAfter: number;
  removed: number;
  detail?: string;
}

export interface ConflictCheckItem {
  targetId: string;
  label: string;
  year: number;
  existingStatus: "ingested" | "validated" | "mixed";
}

export interface ConflictCheck {
  hasConflicts: boolean;
  count: number;
  items: ConflictCheckItem[];
}

export type IngestExecutionMode = "append" | "overwrite";

export interface PipelineScanResponse {
  jobId: string;
  status: "cleaned";
  rowsInput: number;
  rowsOutput: number;
  steps: PipelineStep[];
  cleanedRows: Record<string, unknown>[];
  preview: Record<string, unknown>[];
  issues: Array<{ row: number; message: string }>;
  geographyColumn: string | null;
  engine: "javascript" | "pyspark";
  filtersApplied: PipelineFilterOptions;
  conflictCheck?: ConflictCheck;
}

export interface IngestConfirmPayload {
  jobId: string;
  finalColumnMapping: Partial<Record<ObservationField, string | null>>;
  pipelineFilters?: PipelineFilterOptions;
  executionMode?: IngestExecutionMode;
}

export interface IngestConfirmResponse {
  jobId: string;
  status: IngestJobStatus;
  rowsImported: number;
  rowsSkipped: number;
  skippedConflicts?: number;
  executionMode?: IngestExecutionMode;
  errors: Array<{ row: number; message: string }>;
  persisted: boolean;
  persistenceMode?: "postgres" | "fallback" | "disabled";
  storage?: string | null;
  targetKeys?: string[];
  yearRange?: { min: number; max: number } | null;
  dashboardHint?: string | null;
  auditFile?: string;
}

/** Thrown by confirmImport when the server requires an explicit Append/Overwrite choice. */
export class IngestConflictError extends Error {
  conflictCheck: ConflictCheck;
  constructor(conflictCheck: ConflictCheck) {
    super("Existing data found — choose append or overwrite.");
    this.name = "IngestConflictError";
    this.conflictCheck = conflictCheck;
  }
}

export interface PersistenceObservationRow {
  id: string;
  target_id: string;
  year: number;
  value: number;
  source: string;
  as_of: string;
  is_estimated: boolean;
  is_validated: boolean;
  qaqc_status: string;
  created_at: string;
}

export const persistenceApi = {
  targetObservations: (targetId: string) =>
    getJSON<{ target_id: string; observations: PersistenceObservationRow[]; count: number }>(
      `/api/v1/targets/${encodeURIComponent(targetId)}/observations`,
    ),
};

export interface IngestJobRow {
  id: string;
  filename: string;
  file_type: IngestFileType;
  status: IngestJobStatus;
  row_count: number | null;
  error_message: string | null;
  created_by: string;
  created_at: string;
  completed_at: string | null;
}

async function postFormData<T>(
  path: string,
  formData: FormData,
  headers: HeadersInit = {},
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: "POST", body: formData, headers, ...init });
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    const detail =
      payload && typeof payload === "object" && "error" in payload
        ? String(payload.error)
        : `${res.status} ${res.statusText}`;
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const ingestApi = {
  health: () => getJSON<IngestHealthResponse>("/api/v1/ingest/health"),
  importRows: (payload: IngestImportPayload) =>
    postJSON<IngestImportResponse>("/api/v1/ingest/files/import", payload, {}, withCredentials),
  uploadFile: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return postFormData<IngestUploadResponse>("/api/v1/ingest/upload", fd, {}, withCredentials);
  },
  pipelineScan: async (payload: {
    jobId: string;
    columnMapping: Partial<Record<ObservationField, string | null>>;
    filters?: PipelineFilterOptions;
  }) => {
    for (const path of ["/api/v1/ingest/clean", "/api/v1/ingest/pipeline/scan"]) {
      const res = await fetch(`${BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        ...withCredentials,
      });
      if (res.ok) return res.json() as Promise<PipelineScanResponse>;
      if (res.status !== 404) {
        const body = await res.json().catch(() => null);
        throw new Error(
          body && typeof body === "object" && "error" in body
            ? String(body.error)
            : `${res.status} ${res.statusText}`,
        );
      }
    }
    throw new Error("Clean endpoint not available — restart the API server (npm run start:api)");
  },
  confirmImport: async (payload: IngestConfirmPayload) => {
    const res = await fetch(`${BASE}/api/v1/ingest/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      ...withCredentials,
    });
    if (res.status === 409) {
      const body = await res.json().catch(() => null);
      if (body?.conflictCheck) throw new IngestConflictError(body.conflictCheck);
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const detail =
        body && typeof body === "object" && "error" in body
          ? String(body.error)
          : `${res.status} ${res.statusText}`;
      throw new Error(detail);
    }
    return res.json() as Promise<IngestConfirmResponse>;
  },
  // The job list names every imported file, so the server now requires operator
  // authority for it too — hence the credentials.
  listJobs: (limit = 10) =>
    getJSON<{ jobs: IngestJobRow[]; count: number }>(
      `/api/v1/ingest/jobs?limit=${limit}`,
      withCredentials,
    ),
};

export const cockpitApi = {
  indicatorPanel: (since = defaultInventoryRange().since, to = defaultInventoryRange().to, signal?: AbortSignal) =>
    getJSONValidated<IndicatorPanelResponse>(
      `/api/v1/indicators/panel?since=${since}&to=${to}`,
      indicatorPanelResponseSchema,
      "indicators.panel",
      { signal },
    ),
  catalogActivities: () => getJSON<{ activities: CatalogActivityRow[]; data_source: string }>("/api/v1/catalog/activities"),
  catalogMitigationOptions: () =>
    getJSON<{ options: CatalogMitigationRow[]; data_source: string }>("/api/v1/catalog/mitigation-options"),
};

export interface PolicyCaseSummary {
  id: string;
  title: string;
  country: string;
  sector: string;
  intervention_type: string;
  summary: string;
}

export interface PolicyCaseIndexResponse {
  version: string;
  description: string;
  source: string;
  cases: PolicyCaseSummary[];
  data_source: string;
}

export interface TefElement {
  id: string;
  label: string;
  intervention_type: string;
}

export interface PolicyImpactForecastRequest {
  objective: string;
  intervention: { type: string; label?: string };
  parameters: { scale: number; timeline_years: number; sector: string };
  context?: { country: string };
}

export interface PolicyImpactOutcome {
  category: string;
  direction: string;
  description: string;
  magnitude?: { value: number; unit: string; low?: number; high?: number };
  confidence: number;
  provenance: string;
  case_ids: string[];
}

export interface PolicyImpactForecastResponse {
  impacts: PolicyImpactOutcome[];
  trade_offs: Array<{
    id: string;
    positive_effect: string;
    negative_effect: string;
    affected_groups: string[];
    severity?: string;
    confidence: number;
    provenance?: string;
    case_ids?: string[];
  }>;
  pathway_diagram: { nodes: Array<{ id: string; kind: string; label: string }>; edges: Array<{ from: string; to: string }> };
  matched_cases: Array<{
    id: string;
    title: string;
    match_score: number;
    country: string;
    sector_score?: number;
    intervention_score?: number;
    region_score?: number;
    scale_score?: number;
  }>;
  overall_confidence: number;
  disclaimers: string[];
  data_source: string;
}

export const policyImpactApi = {
  listCases: () => getJSON<PolicyCaseIndexResponse>("/api/v1/policy-cases"),
  getCase: (id: string) => getJSON<{ case: Record<string, unknown>; data_source: string }>(`/api/v1/policy-cases/${id}`),
  forecast: (body: PolicyImpactForecastRequest) =>
    postJSON<PolicyImpactForecastResponse>("/api/v1/policy-impact/forecast", body),
  tefElements: (sector?: string) => {
    const qs = sector ? `?sector=${encodeURIComponent(sector)}` : "";
    return getJSON<{ sector: string; elements: TefElement[]; data_source: string }>(
      `/api/v1/policy-impact/tef-elements${qs}`,
    );
  },
};

export const documentsApi = {
  meta: () => getJSON<PolicyDocumentsMetaResponse>("/api/v1/documents/meta"),
  list: (params?: { category?: string; source?: string; q?: string; limit?: number; offset?: number }) => {
    const sp = new URLSearchParams();
    if (params?.category) sp.set("category", params.category);
    if (params?.source) sp.set("source", params.source);
    if (params?.q) sp.set("q", params.q);
    if (params?.limit != null) sp.set("limit", String(params.limit));
    if (params?.offset != null) sp.set("offset", String(params.offset));
    const qs = sp.toString();
    return getJSON<PolicyDocumentsListResponse>(`/api/v1/documents${qs ? `?${qs}` : ""}`);
  },
  curated: (sectorId: string, context: "dashboard" | "finance" = "dashboard") =>
    getJSON<PolicyDocumentsCuratedResponse>(
      `/api/v1/documents/curated?sectorId=${encodeURIComponent(sectorId)}&context=${context}`,
    ),
  passageCorpusMeta: () =>
    getJSON<PolicyPassageCorpusMetaResponse>("/api/v1/documents/passage-corpus/meta"),
  getCatalogDocument: (catalogId: string) =>
    getJSON<PolicyCatalogDocumentResponse>(
      `/api/v1/documents/catalog/${encodeURIComponent(catalogId)}`,
    ),
  getPassageDocument: (cprDocumentId: string) =>
    getJSON<PolicyPassageDocument>(
      `/api/v1/documents/${encodeURIComponent(cprDocumentId)}`,
    ),
  listPassages: (
    cprDocumentId: string,
    params?: { q?: string; topicId?: string; limit?: number; offset?: number },
  ) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set("q", params.q);
    if (params?.topicId) sp.set("topicId", params.topicId);
    if (params?.limit != null) sp.set("limit", String(params.limit));
    if (params?.offset != null) sp.set("offset", String(params.offset));
    const qs = sp.toString();
    return getJSON<PolicyPassagesListResponse>(
      `/api/v1/documents/${encodeURIComponent(cprDocumentId)}/passages${qs ? `?${qs}` : ""}`,
    );
  },
  listTopics: (documentId?: string) => {
    const qs = documentId ? `?documentId=${encodeURIComponent(documentId)}` : "";
    return getJSON<PolicyTopicsResponse>(`/api/v1/documents/topics${qs}`);
  },
  searchPassages: (params?: { q?: string; topicId?: string; limit?: number; offset?: number }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set("q", params.q);
    if (params?.topicId) sp.set("topicId", params.topicId);
    if (params?.limit != null) sp.set("limit", String(params.limit));
    if (params?.offset != null) sp.set("offset", String(params.offset));
    const qs = sp.toString();
    return getJSON<PolicyPassagesSearchResponse>(
      `/api/v1/documents/passages/search${qs ? `?${qs}` : ""}`,
    );
  },
  mcfMeta: () => getJSON<McfProjectsMetaResponse>("/api/v1/documents/mcf/meta"),
  searchMcfProjects: (params?: {
    q?: string;
    funder?: string;
    sector?: string;
    minAmount?: number;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set("q", params.q);
    if (params?.funder) sp.set("funder", params.funder);
    if (params?.sector) sp.set("sector", params.sector);
    if (params?.minAmount != null) sp.set("minAmount", String(params.minAmount));
    if (params?.limit != null) sp.set("limit", String(params.limit));
    if (params?.offset != null) sp.set("offset", String(params.offset));
    const qs = sp.toString();
    return getJSON<McfProjectsSearchResponse>(
      `/api/v1/documents/mcf/search${qs ? `?${qs}` : ""}`,
    );
  },
};

/* ── Marketplace ─────────────────────────────────────────────────────── */

import type { DealPitch } from "@/data/mwp-marketplace-data";

export const marketplaceApi = {
  listDeals: () => getJSON<{ deals: DealPitch[]; count: number }>("/api/v1/marketplace/deals"),
  getDeal: (id: string) => getJSON<{ deal: DealPitch }>(`/api/v1/marketplace/deals/${id}`),
  createDeal: (data: Partial<DealPitch>) =>
    postJSON<{ deal: DealPitch }>("/api/v1/marketplace/deals", data, {}, withCredentials),
  updateDeal: (id: string, data: Partial<DealPitch>) =>
    putJSON<{ deal: DealPitch }>(`/api/v1/marketplace/deals/${id}`, data, {}, withCredentials),
  deleteDeal: (id: string) =>
    deleteJSON(`/api/v1/marketplace/deals/${id}`, withCredentials),
};

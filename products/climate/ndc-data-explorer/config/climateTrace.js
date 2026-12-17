/**
 * Climate TRACE HTTP API (v7).
 * Docs: https://api.climatetrace.org/v7/docs/index.html
 */

import {
  climateTraceEmissionsResponseSchema,
  climateTraceRankingsResponseSchema,
  climateTraceSourcesResponseSchema,
} from "../shared/schemas/climateTrace.schema.js";
import { safeParseOrLog } from "../shared/validate.js";
import { toMtco2eFromTonnes } from "../shared/emissionsUnits.js";
import { latestInventoryYear } from "../shared/inventoryYears.js";
export { INVENTORY_YEAR_MIN, latestInventoryYear, defaultInventoryRange } from "../shared/inventoryYears.js";

export const CLIMATE_TRACE_API_VERSION = "v7";
export const CLIMATE_TRACE_BASE_URL = `https://api.climatetrace.org/${CLIMATE_TRACE_API_VERSION}`;
export const CLIMATE_TRACE_DOCS_URL = `${CLIMATE_TRACE_BASE_URL}/docs/index.html`;
export const CLIMATE_TRACE_GADM_UGANDA = "UGA";
export const CLIMATE_TRACE_GAS = "co2e_100yr";
export const CLIMATE_TRACE_SOURCE_TAG = `climatetrace_api_${CLIMATE_TRACE_API_VERSION}`;
/** Published release checked against https://climatetrace.org/data on 2026-11-02.
 * The API response does not attest to this release number. */
export const TRACE_RELEASE = {
  version: "5.12.0",
  published_at: "2026-10-29",
  data_through: "2026-08",
  verified_at: "2026-11-02",
  url: "https://climatetrace.org/data",
};

/** v7 aggregate emissions are reported in tonnes (co2e_100yr). */
export function toMtco2e(tonnes) {
  return toMtco2eFromTonnes(tonnes);
}

export function climateTraceUrl(path, params = {}) {
  const base = path.startsWith("http") ? path : `${CLIMATE_TRACE_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/** How long to wait for Climate TRACE before giving up on a request. */
const UPSTREAM_TIMEOUT_MS = Number(process.env.CLIMATE_TRACE_TIMEOUT_MS ?? 15_000);
/** Largest upstream response accepted, as a guard against a runaway payload. */
const UPSTREAM_MAX_BYTES = 25 * 1024 * 1024;

/**
 * Fetch from Climate TRACE with a deadline and a size ceiling.
 *
 * These calls had neither. A request to a service that accepts the connection
 * and then never answers would hang until the platform killed the whole
 * function — so one slow upstream could exhaust every available request slot
 * and take the dashboard down with it. An explicit deadline turns that into a
 * single failed request that the caller can retry.
 *
 * The URL is deliberately kept out of the thrown message: it is built from
 * internal configuration and ends up in logs and error paths.
 */
export async function fetchUpstream(url, label) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: "follow" });
    if (!res.ok) {
      throw new Error(`Climate TRACE ${label} error: ${res.status}`);
    }
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > UPSTREAM_MAX_BYTES) {
      throw new Error(`Climate TRACE ${label} response too large`);
    }
    return await res.json();
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`Climate TRACE ${label} timed out after ${UPSTREAM_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Annual national (or gadm) total for one Climate TRACE sector slug.
 * GET /v7/sources/emissions
 */
export async function fetchSectorEmissionsForYear(year, sectorSlug, gadmId = CLIMATE_TRACE_GADM_UGANDA) {
  const url = climateTraceUrl("/sources/emissions", {
    year,
    gas: CLIMATE_TRACE_GAS,
    gadmId,
    sectors: sectorSlug,
  });
  const data = await fetchUpstream(url, "emissions");
  const parsed = safeParseOrLog(climateTraceEmissionsResponseSchema, data, "climateTrace.emissions");
  if (!parsed.ok) {
    throw new Error("Climate TRACE emissions response failed schema validation");
  }
  const summary =
    parsed.data?.totals?.summaries?.find((s) => s.gas === CLIMATE_TRACE_GAS);
  if (parsed.data?.totals?.summaries?.length && !summary) throw new Error("Climate TRACE returned the wrong gas");
  const tonnes = summary?.emissionsQuantity;
  if (tonnes == null) return null;
  return { year, tonnes, mtco2e: toMtco2e(tonnes), location: parsed.data?.location ?? null };
}

/** A leaf classification mapping must use `subsectors`, not `sectors`.
 * The latter can return an unfiltered country total for a subsector slug. */
export async function fetchSubsectorEmissionsForYear(year, subsectorSlug, gadmId = CLIMATE_TRACE_GADM_UGANDA) {
  const url = climateTraceUrl("/sources/emissions", {
    year, gas: CLIMATE_TRACE_GAS, gadmId, subsectors: subsectorSlug,
  });
  const data = await fetchUpstream(url, "subsector emissions");
  const parsed = climateTraceEmissionsResponseSchema.safeParse(data);
  if (!parsed.success) throw new Error("Climate TRACE subsector response failed schema validation");
  const summaries = parsed.data.totals?.summaries ?? [];
  const summary = summaries.find((item) => item.gas === CLIMATE_TRACE_GAS);
  if (summaries.length && !summary) throw new Error("Climate TRACE subsector response has an unexpected gas");
  const tonnes = summary?.emissionsQuantity;
  if (tonnes == null) return null;
  if (!Number.isFinite(tonnes)) throw new Error("Climate TRACE subsector response has invalid emissions");
  return { year, tonnes, mtco2e: tonnes / 1_000_000, source_url: url };
}

/**
 * Full aggregate emissions for a location and year, including the per-sector
 * breakdown. GET /v7/sources/emissions returns the COMPLETE aggregate product:
 * spatially-certain (located asset/area) emissions PLUS the country's
 * spatially-uncertain emissions (SUEs) distributed to this admin area via
 * proxies (population, nightlights, land use). At GADM0 this equals the "best"
 * country estimate (matches /rankings); at GADM1/2 the SUEs are proxy-allocated.
 * See Climate TRACE "Disaggregation of Spatially Uncertain Emissions".
 */
export async function fetchLocationEmissions(year, gadmId = CLIMATE_TRACE_GADM_UGANDA) {
  const url = climateTraceUrl("/sources/emissions", { year, gas: CLIMATE_TRACE_GAS, gadmId });
  const data = await fetchUpstream(url, "emissions");
  const parsed = safeParseOrLog(climateTraceEmissionsResponseSchema, data, "climateTrace.emissions");
  if (!parsed.ok) throw new Error("Climate TRACE emissions response failed schema validation");

  const totalSummary =
    parsed.data?.totals?.summaries?.find((s) => s.gas === CLIMATE_TRACE_GAS);
  if (parsed.data?.totals?.summaries?.length && !totalSummary) throw new Error("Climate TRACE returned the wrong gas");
  const bySector = {};
  for (const s of parsed.data?.sectors?.summaries ?? []) {
    if (s.gas !== CLIMATE_TRACE_GAS) continue;
    if (s.sector == null) continue;
    if (s.emissionsQuantity == null || bySector[s.sector] === null) bySector[s.sector] = null;
    else bySector[s.sector] = (bySector[s.sector] ?? 0) + s.emissionsQuantity;
  }
  return {
    year,
    gadm_id: gadmId,
    total_tonnes: totalSummary?.emissionsQuantity ?? null,
    by_sector: bySector,
  };
}

/** Maximum sources requested per page from the Climate TRACE sources endpoint. */
export const SOURCES_MAX_LIMIT = 200;

/**
 * Asset / source-level emissions rows for a location and year.
 * GET /v7/sources (returns a flat array sorted by emissionsQuantity desc).
 * Mixes individual assets (e.g. power stations) and GADM aggregations
 * (forestry, buildings, agriculture, roads). Supports limit/offset pagination.
 */
export async function fetchSources({
  year = latestInventoryYear(),
  gadmId = CLIMATE_TRACE_GADM_UGANDA,
  sectors = "",
  subsectors = "",
  limit = 50,
  offset = 0,
} = {}) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), SOURCES_MAX_LIMIT);
  const safeOffset = Math.max(0, Number(offset) || 0);
  const url = climateTraceUrl("/sources", {
    year,
    gas: CLIMATE_TRACE_GAS,
    gadmId,
    sectors,
    subsectors,
    limit: safeLimit,
    offset: safeOffset,
  });
  const data = await fetchUpstream(url, "sources");
  // Sector-filtered requests can return HTTP 200 with null when there are no
  // matching source records. Preserve validation for unfiltered inventories.
  const parsed = safeParseOrLog(climateTraceSourcesResponseSchema, sectors && data === null ? [] : data, "climateTrace.sources");
  if (!parsed.ok) {
    throw new Error("Climate TRACE sources response failed schema validation");
  }
  for (const row of parsed.data) {
    if (Number(row.year) !== Number(year) || row.gas !== CLIMATE_TRACE_GAS || row.country !== gadmId.split(".")[0]) {
      throw new Error("Climate TRACE sources returned a different year, gas, or country");
    }
    if (row.id == null) throw new Error("Climate TRACE source identifier is missing");
  }
  const sources = parsed.data.map((s) => ({
    id: s.id ?? null,
    name: s.name ?? null,
    sector: s.sector ?? null,
    subsector: s.subsector ?? null,
    source_type: s.sourceType ?? null,
    asset_type: s.assetType || null,
    is_asset: s.sourceType != null && s.sourceType !== "gadm-aggregation",
    centroid: s.centroid
      ? { lat: s.centroid.latitude ?? null, lng: s.centroid.longitude ?? null }
      : null,
    emissions_tco2e: s.emissionsQuantity ?? null,
    // Preserve source precision; rounding thousands of rows changes their sum.
    emissions_mtco2e: s.emissionsQuantity == null ? null : s.emissionsQuantity / 1_000_000,
    year: s.year ?? year,
  }));
  return { year, gadm_id: gadmId, limit: safeLimit, offset: safeOffset, count: sources.length, sources };
}

/**
 * Uganda row from country rankings for a calendar year.
 * GET /v7/rankings/countries
 */
export async function fetchUgandaCountryRanking(year) {
  const url = climateTraceUrl("/rankings/countries", {
    gas: CLIMATE_TRACE_GAS,
    start: String(year),
    end: String(year),
  });
  const data = await fetchUpstream(url, "rankings");
  const parsed = safeParseOrLog(climateTraceRankingsResponseSchema, data, "climateTrace.rankings");
  if (!parsed.ok) {
    throw new Error("Climate TRACE rankings response failed schema validation");
  }
  const uga = parsed.data?.rankings?.find((r) => r.country === CLIMATE_TRACE_GADM_UGANDA);
  if (!uga) throw new Error("Uganda (UGA) not found in rankings response");
  return uga;
}

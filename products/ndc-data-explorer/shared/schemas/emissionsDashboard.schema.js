/**
 * The expected shape of the emissions dashboard data.
 *
 * Describes the payload the dashboard screen is built from — the yearly figures,
 * the progress calculation, the per-sector summaries and the reconciliation
 * check. The API validates against this before responding, so the screen can
 * never be handed a half-formed payload and draw a misleading chart from it.
 */
import { z } from "zod";

const sectorStatusSchema = z.enum(["on_track", "at_risk", "mixed", "off_track", "unknown"]);

export const timeseriesPointSchema = z.object({
  year: z.number(),
  value: z.number().nullable(),
});

export const progressResponseSchema = z.object({
  sector: z.string(),
  progress_comparable: z.boolean().optional(),
  unit: z.string().optional(),
  label: z.string().optional(),
  condition: z.string().optional(),
  baseline_year: z.number(),
  baseline_value: z.number().nullable(),
  target_year: z.number(),
  target_value: z.number().nullable(),
  latest_year: z.number().nullable(),
  latest_value: z.number().nullable(),
  progress_pct: z.number().nullable(),
  status: sectorStatusSchema,
  data_source: z.string().optional(),
  methodology: z.string().optional(),
  scope_note: z.string().nullable().optional(),
  trace_yoy_pct: z.number().nullable().optional(),
  baseline_vs_trace_delta_mt: z.number().nullable().optional(),
  missing_slugs: z.array(z.string()).optional(),
});

export const sectorSummarySchema = z.object({
  latest_year: z.number().nullable(),
  latest_value: z.number().nullable(),
  status: sectorStatusSchema,
  progress_pct: z.number().nullable(),
});

export const reconciliationSchema = z.object({
  reference_year: z.number(),
  country_total_mt: z.number().nullable(),
  sector_sum_mt: z.number().nullable(),
  ui_sector_sum_mt: z.number().nullable(),
  delta_mt: z.number().nullable(),
  unmapped_slugs: z.array(z.string()).optional(),
  missing_slugs: z.array(z.string()).optional(),
  slug_breakdown: z.record(z.string(), z.number().nullable()).optional(),
  note: z.string().optional(),
});

export const emissionsDashboardSchema = z.object({
  since: z.number(),
  to: z.number(),
  inventory_year: z.number(),
  gas: z.string().optional(),
  geography: z.enum(["national", "district"]).optional(),
  gadm_id: z.string().optional(),
  district_name: z.string().nullable().optional(),
  target_scope: z.enum(["national", "district"]).optional(),
  on_track: z.number(),
  off_track: z.number(),
  mixed: z.number(),
  impl_gaps: z.number().nullable().optional(),
  mrv_gaps: z.number().nullable().optional(),
  global_rank: z.number().nullable(),
  total_co2e_mtco2e: z.number().nullable(),
  yoy_change_mtco2e: z.number().nullable(),
  data_stale: z.boolean(),
  from_cache: z.boolean(),
  data_source: z.string(),
  api_docs_url: z.string().optional(),
  total_timeseries: z.array(timeseriesPointSchema).optional(),
  timeseries: z.record(z.string(), z.array(timeseriesPointSchema)),
  progress: z.record(z.string(), progressResponseSchema),
  sectors: z.record(z.string(), sectorSummarySchema),
  slug_breakdown_by_sector: z.record(z.string(), z.unknown()).optional(),
  reconciliation: reconciliationSchema.optional(),
  coverage: z.record(z.string(), z.unknown()).optional(),
});

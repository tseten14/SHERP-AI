/**
 * The expected shape of the indicator panel data.
 *
 * Defines what an indicator entry must contain — its latest value, its units and
 * its quality-review status — so the cockpit screens always receive complete
 * records.
 */
import { z } from "zod";

export const indicatorPanelMetaSchema = z.object({
  targetId: z.string(),
  baselineYear: z.number(),
  baselineValue: z.number().nullable(),
  targetYear: z.number(),
  targetValue: z.number().nullable(),
  unit: z.string(),
  dataProviders: z.array(z.string()),
  sourceType: z.string(),
  mrvOwnerMinistry: z.string(),
  qaqcStatus: z.string(),
  isValidated: z.boolean(),
  lastUpdated: z.string(),
  note: z.string().optional(),
  sourceUrl: z.string().url().optional(),
  variableId: z.string().optional(),
  isDemo: z.boolean().optional(),
});

export const indicatorPanelEntrySchema = z.object({
  meta: indicatorPanelMetaSchema,
  timeseries: z.array(
    z.object({
      year: z.number(),
      value: z.number().nullable(),
    }),
  ),
});

export const indicatorPanelResponseSchema = z.object({
  since: z.number(),
  to: z.number(),
  targets: z.record(z.string(), indicatorPanelEntrySchema),
  data_source: z.string(),
});

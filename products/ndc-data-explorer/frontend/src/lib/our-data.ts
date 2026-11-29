/**
 * The list of information the app could use later.
 *
 * Names and likely holders come from the acquisition workbook. A row is
 * "We have this" only when this app already uses that information.
 * Nothing here is a measurement.
 */
import catalogue from "@/data/our-data-catalogue.json";

export const DATA_GROUPS = [
  "Climate and nature",
  "Economy",
  "People",
  "Roads, power and services",
  "Money and government plans",
] as const;

export type DataGroup = (typeof DATA_GROUPS)[number];

/** Sources this app already shows. Everything else stays "Not yet". */
export const HAVE_DATA_IDS = new Set([
  2, // facility emissions — independent estimate
  3, // district emissions — independent estimate
  7, // forest cover — international statistic the dashboard can request
  121, // electricity access — international statistic the dashboard can request
  201, // the country's climate promise
  209, // reports people type in
  215, // the published funding records, not a full finance ledger
]);

export interface DataItem {
  id: number;
  group: DataGroup;
  name: string;
  holder: string;
  have: boolean;
}

export function ourData(): DataItem[] {
  return (catalogue as { id: number; group: DataGroup; name: string; holder: string }[]).map((row) => ({
    ...row,
    have: HAVE_DATA_IDS.has(row.id),
  }));
}

export function dataMatches(item: DataItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return `${item.name} ${item.holder} ${item.group}`.toLowerCase().includes(needle);
}

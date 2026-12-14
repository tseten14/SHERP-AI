import inventory from "../../../map-data/ann-arbor-bridges-2025.json";
import example from "../../../map-data/bridge-cleanup-example.json";
import { csvText } from "./download";
import type { SourcePreview } from "./geodata-preview";

// Keep the reference inventory intact for the map. The CSV contains both
// exact repeats and rows that match only after cleaning, as in sample_ingestion.py.
export const crossings = inventory.records;
const edits: Record<
  string,
  Partial<(typeof crossings)[number]>
> = example.edits;
const rows = [
  ...crossings.map((record) => ({ ...record, ...edits[record.id] })),
  ...crossings.filter(({ id }) => example.repeat.includes(id)),
];
export const exampleRowCount = rows.length;
export const exampleSource: SourcePreview = {
  name: "ann-arbor-fhwa-nbi-2025-raw.csv",
  format: "csv",
  crs: "OGC:CRS84",
  text: csvText([
    [
      "id",
      "feature_type",
      "longitude",
      "latitude",
      "facility",
      "crosses",
      "length_m",
    ],
    ...rows.map(({ id, kind, at, facility, crosses, lengthM }) => [
      id,
      kind,
      ...at,
      facility,
      crosses,
      lengthM,
    ]),
  ]),
};

export const exampleRequest = {
  dataset_id: "ann-arbor-fhwa-nbi-2025",
  format: exampleSource.format,
  clean_csv: true,
  description: example.description,
  purpose: "observation",
  content: exampleSource.text,
  source_crs: exampleSource.crs,
  provenance: {
    source: inventory.publisher + " National Bridge Inventory",
    source_url: inventory.source,
    license: inventory.license,
    source_version: inventory.year + " / sha256:" + inventory.sha256,
  },
};

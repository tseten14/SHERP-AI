import inventory from "../../../map-data/ann-arbor-bridges-2025.json";
import type { SourcePreview } from "./geodata-preview";

// Use the same historical records and CSV contract as scripts/sample_ingestion.py.
function field(value: string | number) {
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export const crossings = inventory.records;
export const exampleSource: SourcePreview = {
  name: "ann-arbor-fhwa-nbi-2025.csv",
  format: "csv",
  crs: "OGC:CRS84",
  text: [
    "id,feature_type,longitude,latitude,facility,crosses,length_m",
    ...crossings.map(({ id, kind, at, facility, crosses, lengthM }) =>
      [id, kind, ...at, facility, crosses, lengthM].map(field).join(","),
    ),
    "",
  ].join("\r\n"),
};

export const exampleRequest = {
  dataset_id: "ann-arbor-fhwa-nbi-2025",
  format: exampleSource.format,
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

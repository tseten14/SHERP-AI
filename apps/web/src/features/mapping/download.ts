import type { Feature } from "./data";
import { readCsv } from "./geodata-preview";

export function csvText(rows: (string | number)[][]) {
  const field = (value: string | number) => {
    const text = String(value);
    return /[",\n\r]/.test(text)
      ? '"' + text.replaceAll('"', '""') + '"'
      : text;
  };
  return rows.map((row) => row.map(field).join(",")).join("\r\n") + "\r\n";
}

export function downloadCsv(filename: string, text: string) {
  downloadFile(filename, text, "text/csv;charset=utf-8");
}

export function downloadCleanCsv(
  dataset: string,
  features: Feature[],
  source: string,
) {
  const [header] = readCsv(source.replace(/^\uFEFF/, ""), 1);
  const attributes = header.filter(
    (key) =>
      !["id", "feature_type", "x", "y", "longitude", "latitude"].includes(key),
  );
  // Never turn user-supplied text into spreadsheet formulas. GeoJSON can
  // represent those values verbatim without changing the dataset.
  function textCell(value: string) {
    if (/^\s*[=+@-]/.test(value) && !/^[+-]\d+(\.\d+)?$/.test(value))
      throw new Error(
        "A CSV cell could run as a spreadsheet formula. Download clean GeoJSON to preserve its value safely.",
      );
    return value;
  }
  const rows = features.map(({ id, feature_type, geometry, properties }) => {
    if (geometry.type !== "Point")
      throw new Error("CSV export requires points.");
    return [
      textCell(id),
      feature_type,
      ...geometry.coordinates,
      ...attributes.map((key) => textCell(String(properties[key]))),
    ];
  });
  downloadCsv(
    dataset + "-clean.csv",
    csvText([
      [
        "id",
        "feature_type",
        "longitude",
        "latitude",
        ...attributes.map(textCell),
      ],
      ...rows,
    ]),
  );
}

export function downloadFeatures(filename: string, features: Feature[]) {
  downloadGeoJson(filename, {
    type: "FeatureCollection",
    features: features.map(({ id, feature_type, geometry, properties }) => ({
      type: "Feature",
      id,
      geometry,
      properties: { ...properties, feature_type },
    })),
  });
}

/** Trigger a local download without sending map geometry to another service. */
export function downloadGeoJson(filename: string, payload: unknown) {
  downloadJson(filename, payload, "application/geo+json");
}

export function downloadJson(
  filename: string,
  payload: unknown,
  type = "application/json",
) {
  downloadFile(filename, JSON.stringify(payload, null, 2), type);
}

function downloadFile(filename: string, text: string, type: string) {
  const file = new Blob([text], { type });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import type { FeatureCollection, Geometry } from "geojson";

export type SourcePreview = {
  name: string;
  format: string;
  text: string;
  crs: string;
};

export function readCsv(text: string, limit = 2001) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false;
  for (let i = 0; i < text.length && rows.length < limit; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (char === "," || char === "\r" || char === "\n")) {
      row.push(field);
      field = "";
      if (char === ",") continue;
      if (char === "\r" && text[i + 1] === "\n") i++;
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else field += char;
  }
  if (!quoted && (row.length || field)) rows.push([...row, field]);
  return rows;
}

function project(value: unknown, mercator: boolean) {
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    !value.every(Number.isFinite)
  )
    return;
  const [x, y] = value as number[];
  const lon = mercator ? (x * 180) / (Math.PI * 6378137) : x;
  const lat = mercator
    ? (Math.atan(Math.sinh(y / 6378137)) * 180) / Math.PI
    : y;
  if (Math.abs(lon) <= 180 && Math.abs(lat) <= 90)
    return [lon, lat, ...value.slice(2)];
}

function geometry(value: unknown, mercator: boolean): Geometry | undefined {
  if (
    !value ||
    typeof value !== "object" ||
    !("type" in value) ||
    !("coordinates" in value)
  )
    return;
  const depths = {
    Point: 0,
    MultiPoint: 1,
    LineString: 1,
    MultiLineString: 2,
    Polygon: 2,
    MultiPolygon: 3,
  };
  const type = value.type as keyof typeof depths;
  if (!Object.hasOwn(depths, type)) return;
  function positions(coordinates: unknown, depth: number): unknown {
    if (!depth) return project(coordinates, mercator);
    if (!Array.isArray(coordinates) || !coordinates.length) return;
    const items = coordinates.map((item) => positions(item, depth - 1));
    return items.every(Boolean) ? items : undefined;
  }
  const coordinates = positions(value.coordinates, depths[type]);
  if (coordinates) return { type, coordinates } as Geometry;
}

// The browser plots up to 2,000 input rows and skips unsupported geometry.
// Use the service validation report for counts and publication decisions.
export function sourceFeatures(source?: SourcePreview): FeatureCollection {
  const collection: FeatureCollection = {
    type: "FeatureCollection",
    features: [],
  };
  if (!source) return collection;
  const text = source.text.replace(/^\uFEFF/, "");
  try {
    let crs = source.crs;
    let rows: unknown[];
    if (source.format === "csv") {
      const [header = [], ...data] = readCsv(text);
      const geographic =
        header.includes("longitude") && header.includes("latitude");
      if (!geographic && !crs) return collection;
      const x = header.indexOf(geographic ? "longitude" : "x");
      const y = header.indexOf(geographic ? "latitude" : "y");
      rows = data.flatMap((row) =>
        row[x]?.trim() && row[y]?.trim()
          ? [{ type: "Point", coordinates: [Number(row[x]), Number(row[y])] }]
          : [],
      );
    } else {
      const value = JSON.parse(text);
      if (value?.type !== "FeatureCollection" || !Array.isArray(value.features))
        return collection;
      crs ||=
        typeof value.crs?.properties?.name === "string"
          ? value.crs.properties.name
          : "";
      rows = value.features
        .slice(0, 2000)
        .map((feature: { geometry?: unknown } | null) => feature?.geometry);
    }
    const declared = crs.trim().toUpperCase();
    const mercator =
      declared === "EPSG:3857" || declared === "URN:OGC:DEF:CRS:EPSG::3857";
    if (
      declared &&
      !mercator &&
      ![
        "EPSG:4326",
        "CRS84",
        "OGC:CRS84",
        "URN:OGC:DEF:CRS:OGC:1.3:CRS84",
        "URN:OGC:DEF:CRS:EPSG::4326",
      ].includes(declared)
    )
      return collection;
    collection.features = rows.flatMap((row, id) => {
      const shape = geometry(row, mercator);
      return shape
        ? [{ type: "Feature", id, geometry: shape, properties: {} }]
        : [];
    });
  } catch {
    // Invalid inputs are explained by the ETL validation report.
  }
  return collection;
}

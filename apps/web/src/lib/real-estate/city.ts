import "server-only";
import type { Feature, Geometry, MultiPolygon, Point, Polygon } from "geojson";
import {
  bbox,
  booleanIntersects,
  booleanPointInPolygon,
  distance,
  pointOnFeature,
} from "@turf/turf";
import {
  cityBounds,
  collection,
  type Bounds,
  type Building,
  type Category,
  type Coordinate,
  type Layer,
  type Listing,
  type LayerData,
  type Nearby,
  type Property,
  type Source,
} from "@/features/real-estate/model";
import { housingCandidates, snapshotFeed, snapshotSource } from "./snapshot";
import { realWorldFeatures } from "@/lib/map/realworld-store";

const base =
  "https://a2maps.a2gov.org/a2arcgis/rest/services/CachedBasemaps/BaseMapTopoMercator/MapServer/";
const planning =
  "https://a2mapseg.a2gov.org/a2arcgis/rest/services/Energov/AnnArborEnerGov/MapServer/";
const portal = "https://data.a2gov.org/city-of-ann-arbor/";
const parcelPortal = portal + "parcel-viewer-map";
const feeds = {
  address: [
    base + 4,
    "OBJECTID,SITUS_ADR,PackedPin,LASTUPDATE",
    "City of Ann Arbor address points",
    portal + "address-points",
    "2026-11-29",
  ],
  buildings: [
    base + 5,
    "OBJECTID,Bldg_Name,ABG_BLD_HG,PackedPin,Updated",
    "City of Ann Arbor building footprints",
    "https://data.a2gov.org/@city-of-ann-arbor/building-footprints",
    "2026-08-31",
  ],
  parcels: [
    planning + 13,
    "OBJECTID,PIN,Condo,APARTMENT,totalacres,yearbuilt,residentialArea,commercialArea,LANDUSE",
    "City of Ann Arbor parcel inventory",
    parcelPortal,
    null,
  ],
  zoning: [
    "https://services1.arcgis.com/7k5pwykhBf04bSfy/ArcGIS/rest/services/Zoning_Districts/FeatureServer/4",
    "OBJECTID,ZONINGCLAS",
    "City of Ann Arbor zoning districts",
    portal + "zoning-districts",
    "2026-11-29",
  ],
  flood: [
    planning + 17,
    "OBJECTID",
    "City of Ann Arbor floodplain overlay zoning",
    portal + "ann-arbor-floodplain-map",
    null,
  ],
  historic: [
    planning + 18,
    "OBJECTID,FullName",
    "City of Ann Arbor historic districts",
    portal + "historic-districts",
    null,
  ],
  landUse: [
    planning + 20,
    "OBJECTID,LANDUSE",
    "City of Ann Arbor land use",
    portal + "land-use",
    null,
  ],
  parks: [
    base + 8,
    "OBJECTID,NAME",
    "City of Ann Arbor park properties",
    "https://www.a2gov.org/parks-and-recreation/parks-and-places/",
    null,
  ],
  cycling: [
    base + 7,
    "OBJECTID,Site_Name",
    "City of Ann Arbor trails",
    "https://www.a2gov.org/parks-and-recreation/parks-and-places/",
    null,
  ],
} as const;
type Feed = keyof typeof feeds;
type Row = Feature<Geometry, Record<string, unknown>>;
type Query = {
  bounds?: Bounds;
  id?: number;
  ids?: number[];
  housingPage?: number;
  search?: string;
  vacant?: boolean;
  parcelIds?: string[];
  limit: number;
  geometry?: boolean;
  precision?: number;
  order?: string;
  timeout?: number;
};
export const bounded = (n: number, low: number, high: number) =>
  n >= low && n <= high;
export function parseBounds(value: string | null): Bounds | null {
  if (!value || !/^-?\d+(?:\.\d+)?,[\d.,-]+$/.test(value)) return null;
  const points = value.split(",").map(Number);
  if (points.length !== 4 || points.some((n) => !Number.isFinite(n)))
    return null;
  const [w, s, e, n] = points;
  return w >= cityBounds[0] &&
    s >= cityBounds[1] &&
    e <= cityBounds[2] &&
    n <= cityBounds[3] &&
    e > w &&
    n > s &&
    e - w <= 0.04 &&
    n - s <= 0.03
    ? [w, s, e, n]
    : null;
}
export function parseSearch(value: string) {
  const trimmed = value.trim().toUpperCase().replace(/\s+/g, " ");
  return /^[A-Z0-9][A-Z0-9 .#&'-]{1,79}$/.test(trimmed) ? trimmed : null;
}
const literal = (value: string) => value.replaceAll("'", "''");
function text(value: unknown, size = 140) {
  return typeof value === "string"
    ? value
        .trim()
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .slice(0, size) || null
    : null;
}
function positive(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}
export function pin(value: unknown) {
  const s = text(value)?.replaceAll("-", "");
  return s && /^\d{12,16}$/.test(s) ? s : null;
}
function date(value: unknown) {
  return typeof value === "number" && value > 0 && value < 4_000_000_000_000
    ? new Date(value).toISOString().slice(0, 10)
    : null;
}
export function category(p: Record<string, unknown>): Category | null {
  const use = (text(p.LANDUSE) || "").toLowerCase();
  if (use.includes("vacant")) return "Vacant land";
  if (p.Condo === "Y" || use.includes("condomin")) return "Condominium";
  if (use.includes("mixed")) return "Mixed-use";
  if (use.includes("townhouse") || use.includes("town house"))
    return "Townhouse";
  if (p.APARTMENT === "YES" || /apartment/.test(use)) return "Apartment";
  if (/two.family|duplex/.test(use)) return "Duplex";
  if (/multi(?:ple)?[ -]?family|three.family|four.family/.test(use))
    return "Multifamily";
  if (/single.family/.test(use)) return "Single-family";
  if (/commercial|office|retail/.test(use)) return "Commercial";
  return null;
}
function validPosition(p: unknown): p is Coordinate {
  return (
    Array.isArray(p) &&
    p.length >= 2 &&
    typeof p[0] === "number" &&
    typeof p[1] === "number" &&
    bounded(p[0], -84.05, -83.45) &&
    bounded(p[1], 42, 42.56)
  );
}
function validGeometry(g: Geometry | undefined): g is Geometry {
  if (
    !g ||
    ![
      "Point",
      "Polygon",
      "MultiPolygon",
      "LineString",
      "MultiLineString",
    ].includes(g.type) ||
    !("coordinates" in g)
  )
    return false;
  let vertices = 0;
  function check(p: unknown, depth: number): boolean {
    if (validPosition(p)) return ++vertices <= 150_000;
    return (
      depth < 4 &&
      Array.isArray(p) &&
      p.length > 0 &&
      p.every((part) => check(part, depth + 1))
    );
  }
  if (!check(g.coordinates, 0)) return false;
  const polygons =
    g.type === "Polygon"
      ? [g.coordinates]
      : g.type === "MultiPolygon"
        ? g.coordinates
        : [];
  return polygons.every((rings) =>
    rings.every(
      (ring) =>
        ring.length >= 4 &&
        ring[0][0] === ring.at(-1)?.[0] &&
        ring[0][1] === ring.at(-1)?.[1],
    ),
  );
}
export function citySource(key: Feed, updatedAt?: string | null): Source {
  const [, , name, url, updated] = feeds[key];
  const saved = snapshotSource(key);
  return {
    name,
    url,
    retrievedAt: saved?.retrievedAt ?? new Date().toISOString(),
    updatedAt: updatedAt ?? saved?.updatedAt ?? updated,
    license:
      saved?.license ?? "Public city GIS access. Catalog license unspecified.",
    verification: "Public record",
  };
}
async function readFeed(url: URL, timeout = 8000) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    redirect: "error",
    next: { revalidate: 300 },
  });
  if (!response.ok || !response.body) throw Error("City GIS unavailable");
  const maximum = 7 * 1024 * 1024;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0,
    result = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        await reader.cancel();
        throw Error("City GIS response exceeds limit");
      }
      result += decoder.decode(value, { stream: true });
    }
    return JSON.parse(result + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}
export async function queryCity(key: Feed, options: Query) {
  const [endpoint, fields] = feeds[key];
  const url = new URL(endpoint + "/query");
  let where = "1=1";
  if (options.vacant) where = "UPPER(LANDUSE) LIKE '%VACANT%'";
  if (options.id) where = `OBJECTID = ${options.id}`;
  if (options.ids) where = `OBJECTID IN (${options.ids.join(",")})`;
  if (options.housingPage !== undefined)
    where =
      "(APARTMENT='YES' OR UPPER(LANDUSE) LIKE '%MULTIPLE FAMILY%' OR (Condo='Y' AND LANDUSE IN ('Two Family','Single Family','Res-NonRes Mixed Use'))) AND UPPER(LANDUSE) NOT LIKE '%VACANT%'";
  if (options.search)
    where = `${key === "address" ? "SITUS_ADR" : "UPPER(Bldg_Name)"} LIKE '${key === "address" && /^\d/.test(options.search) ? "" : "%"}${literal(options.search).replaceAll(" ", "%")}%'`;
  if (options.parcelIds)
    where = `PIN IN (${options.parcelIds.map((p) => `'${p.replace(/^(\d{2})(\d{2})(\d{2})(\d{3})(\d+)$/, "$1-$2-$3-$4-$5")}'`).join(",")})`;
  url.search = new URLSearchParams({
    f: options.geometry === false ? "json" : "geojson",
    where,
    outFields: fields,
    outSR: "4326",
    returnGeometry: String(options.geometry !== false),
    geometryPrecision: String(options.precision ?? 6),
    resultRecordCount: String(options.limit + 1),
    ...(options.order && { orderByFields: options.order }),
  }).toString();
  if (options.housingPage !== undefined)
    url.searchParams.set(
      "resultOffset",
      String(options.housingPage * options.limit),
    );
  if (options.bounds) {
    url.searchParams.set("geometry", options.bounds.join(","));
    url.searchParams.set("geometryType", "esriGeometryEnvelope");
    url.searchParams.set("inSR", "4326");
    url.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  }
  // An empty snapshot result is authoritative. Only a missing feed or the
  // live parcel directory should fall through to the City service.
  const data =
    (options.housingPage === undefined ? snapshotFeed(key, options) : null) ??
    (await readFeed(url, options.timeout));
  if (!Array.isArray(data.features) || data.error)
    throw Error("City GIS response invalid");
  const rows: Row[] = [];
  const indexed: Record<string, unknown>[] = [];
  for (const row of data.features.slice(0, options.limit)) {
    if (
      options.geometry === false &&
      row.attributes &&
      typeof row.attributes === "object"
    )
      indexed.push(row.attributes);
    else if (
      row.type === "Feature" &&
      row.properties &&
      typeof row.properties === "object" &&
      validGeometry(row.geometry)
    )
      rows.push(row);
  }
  return {
    rows,
    indexed,
    truncated:
      data.features.length > options.limit ||
      data.exceededTransferLimit === true ||
      data.properties?.exceededTransferLimit === true,
  };
}
function building(row: Row): Building | null {
  if (row.geometry.type !== "Polygon" && row.geometry.type !== "MultiPolygon")
    return null;
  const p = row.properties;
  const id = positive(p.OBJECTID);
  if (!id || !Number.isInteger(id)) return null;
  const height = positive(p.ABG_BLD_HG);
  return {
    type: "Feature",
    id: `b-${id}`,
    geometry: row.geometry,
    properties: {
      id: `b-${id}`,
      name: text(p.Bldg_Name),
      ...(text(p.PackedPin)?.toLowerCase() === "garage" && { garage: true }),
      height:
        height && height > 2 && height < 1000
          ? +(height * 0.3048).toFixed(1)
          : null,
      parcelId: pin(p.PackedPin),
    },
  };
}
function record(
  row: Row,
  parcel?: Record<string, unknown>,
  name?: string | null,
): Property | null {
  const p = row.properties;
  const key = positive(p.OBJECTID);
  const isAddress = row.geometry.type === "Point";
  const isParcel = !isAddress && Object.hasOwn(p, "PIN");
  if (isParcel) parcel = p;
  if (!key || !Number.isInteger(key)) return null;
  const address = text(p.SITUS_ADR);
  if (isAddress && !address) return null;
  const coordinate = (
    isAddress
      ? (row.geometry as Point).coordinates
      : pointOnFeature(row).geometry.coordinates
  ).slice(0, 2) as Coordinate;
  if (!validPosition(coordinate)) return null;
  const year = positive(parcel?.yearbuilt);
  const acres = positive(parcel?.totalacres);
  return {
    id: `${isAddress ? "a" : isParcel ? "p" : "b"}-${key}`,
    address,
    name: name ?? text(p.Bldg_Name),
    coordinate,
    parcelId: pin(parcel?.PIN) ?? pin(p.PackedPin),
    category: parcel ? category(parcel) : null,
    use: text(parcel?.LANDUSE),
    lotSqft: acres ? Math.round(acres * 43560) : null,
    recordedArea:
      positive(parcel?.residentialArea) ?? positive(parcel?.commercialArea),
    year:
      year &&
      Number.isInteger(year) &&
      bounded(year, 1700, new Date().getUTCFullYear() + 1)
        ? year
        : null,
    source: citySource(
      isAddress ? "address" : isParcel ? "parcels" : "buildings",
      date(isAddress ? p.LASTUPDATE : p.Updated),
    ),
    ...(parcel && { parcelSource: citySource("parcels") }),
    listing: null,
  };
}
export async function records(bounds: Bounds, search: string | null) {
  const queries = await Promise.allSettled([
    queryCity("address", {
      bounds: search ? undefined : bounds,
      search: search || undefined,
      limit: search ? 45 : 64,
      timeout: 13000,
    }),
    search && !/^\d/.test(search)
      ? queryCity("buildings", { search, limit: 20, timeout: 8500 })
      : Promise.resolve(null),
    search
      ? Promise.resolve(null)
      : queryCity("parcels", {
          bounds,
          vacant: true,
          limit: 18,
          timeout: 5200,
        }),
  ]);
  const addresses = queries[0].status === "fulfilled" ? queries[0].value : null;
  const buildings = queries[1].status === "fulfilled" ? queries[1].value : null;
  const parcels = queries[2].status === "fulfilled" ? queries[2].value : null;
  if (!addresses && !buildings && !parcels)
    throw Error("Property search unavailable");
  const rows = [
    ...(addresses?.rows ?? []),
    ...(buildings?.rows ?? []),
    ...(parcels?.rows ?? []),
  ];
  const pins = [
    ...new Set(rows.flatMap((r) => pin(r.properties.PackedPin) || [])),
  ];
  const parts = await Promise.all(
    Array.from({ length: Math.ceil(pins.length / 30) }, (_, i) =>
      parcelsFor(pins.slice(i * 30, i * 30 + 30), false, 3100).catch(
        () => null,
      ),
    ),
  );
  const indexed = new Map(
    parts.flatMap(
      (part) => part?.indexed.map((r) => [pin(r.PIN), r] as const) ?? [],
    ),
  );
  return {
    records: rows.flatMap(
      (row) => record(row, indexed.get(pin(row.properties.PackedPin))) || [],
    ),
    partial:
      !addresses ||
      Boolean(
        addresses.truncated ||
        buildings?.truncated ||
        parcels?.truncated ||
        parts.some((part) => !part),
      ),
  };
}
function parcelsFor(pins: string[], geometry: boolean, timeout?: number) {
  if (pins.length === 0)
    return Promise.resolve({
      rows: [] as Row[],
      indexed: [] as Record<string, unknown>[],
      truncated: false,
    });
  return queryCity("parcels", {
    parcelIds: pins,
    limit: Math.min(240, pins.length * 2),
    geometry,
    timeout,
  });
}
function polygon(row: Row | undefined): Feature<Polygon | MultiPolygon> | null {
  return row &&
    (row.geometry.type === "Polygon" || row.geometry.type === "MultiPolygon")
    ? { type: "Feature", geometry: row.geometry, properties: {} }
    : null;
}
async function resolveParcel(coord: Coordinate, linked: string | null) {
  // Query the address footprint and the record identifier together. Keep an exact
  // municipal link when present and abstain when several unlinked parcels overlap.
  const local = await queryCity("parcels", {
    bounds: smallBox(coord, 0.00035),
    limit: 40,
  }).catch(() => null);
  const exact = local?.rows.find(
    (r) => linked && pin(r.properties.PIN) === linked,
  );
  if (exact) return exact;
  const contained =
    local?.rows.filter((r) => {
      const shape = polygon(r);
      return shape && booleanPointInPolygon(coord, shape);
    }) ?? [];
  if (contained.length === 1 && !local?.truncated) return contained[0];
  return linked
    ? (await parcelsFor([linked], true).catch(() => null))?.rows.find(
        (r) => pin(r.properties.PIN) === linked,
      )
    : undefined;
}
export const smallBox = ([x, y]: Coordinate, amount = 0.0012): Bounds => [
  x - amount,
  y - amount,
  x + amount,
  y + amount,
];

// A city building may have no PackedPin, even when the address point is
// inside its outline. The viewport list is capped and cannot resolve this.
async function siteAddress(
  site: NonNullable<ReturnType<typeof polygon>>,
  parcelId: string | null,
) {
  const bounds = bbox(site).slice(0, 4) as Bounds;
  if (!parseBounds(bounds.join(","))) return;
  const result = await queryCity("address", {
    bounds,
    limit: 80,
    timeout: 3200,
  });
  if (result.truncated) return;
  const matches = result.rows.filter((row) => {
    const linked = pin(row.properties.PackedPin);
    return (
      row.geometry.type === "Point" &&
      (!linked || !parcelId || linked === parcelId) &&
      booleanPointInPolygon(row.geometry, site)
    );
  });
  if (matches.length === 1)
    return {
      address: text(matches[0].properties.SITUS_ADR),
      parcel: pin(matches[0].properties.PackedPin),
    };
}
export async function cityProperty(id: string) {
  const feed = id.startsWith("a-")
    ? "address"
    : id.startsWith("p-")
      ? "parcels"
      : "buildings";
  const selected = (
    await queryCity(feed, { id: Number(id.slice(2)), limit: 1 })
  ).rows[0];
  if (!selected) return null;
  const initial = record(selected);
  if (
    !initial ||
    !bounded(initial.coordinate[0], cityBounds[0], cityBounds[2]) ||
    !bounded(initial.coordinate[1], cityBounds[1], cityBounds[3])
  )
    return null;
  const coord = initial.coordinate;
  const source = citySource("parcels");
  const site = polygon(selected);
  const [local, district, flood, surroundings, address] = await Promise.all([
    Promise.all([
      feed === "parcels"
        ? Promise.resolve(selected)
        : resolveParcel(coord, initial.parcelId),
      (feed !== "buildings"
        ? queryCity("buildings", {
            bounds: smallBox(coord, 0.00055),
            limit: 45,
          })
        : Promise.resolve({ rows: [selected] })
      ).catch(() => null),
    ]),
    queryCity("zoning", { bounds: smallBox(coord, 0.001), limit: 40 }).catch(
      () => null,
    ),
    queryCity("flood", { bounds: smallBox(coord, 0.001), limit: 20 }).catch(
      () => null,
    ),
    nearby(coord).catch(() => []),
    site ? siteAddress(site, initial.parcelId).catch(() => null) : null,
  ]);
  const rawParcel = local[0];
  const parcel = polygon(rawParcel);
  const footprints = (local[1]?.rows ?? []).flatMap(
    (row) => building(row) ?? [],
  );
  const relevant = footprints
    .filter(
      (b) =>
        feed === "buildings" ||
        (initial.parcelId && b.properties.parcelId === initial.parcelId) ||
        (parcel && booleanPointInPolygon(pointOnFeature(b), parcel)) ||
        booleanPointInPolygon(coord, b),
    )
    .sort(
      (a, b) =>
        Number(booleanPointInPolygon(coord, b)) -
        Number(booleanPointInPolygon(coord, a)),
    );
  const property = record(
    selected,
    rawParcel?.properties,
    relevant.find((b) => b.properties.name)?.properties.name,
  );
  if (!property) return null;
  if (
    address &&
    (!property.parcelId ||
      !address.parcel ||
      address.parcel === property.parcelId)
  )
    property.address = address.address;
  const overlaps = (r: Row) => {
    const feature = polygon(r);
    return (
      feature &&
      (parcel
        ? booleanIntersects(feature, parcel)
        : booleanPointInPolygon(coord, feature))
    );
  };
  const zoning = district
    ? [
        ...new Set(
          district.rows
            .filter(overlaps)
            .flatMap((r) => text(r.properties.ZONINGCLAS) || []),
        ),
      ]
    : null;
  const floodStatus = flood?.rows.some(overlaps)
    ? ("intersects" as const)
    : flood && !flood.truncated
      ? ("clear" as const)
      : ("unknown" as const);
  return {
    property,
    parcel,
    buildings: relevant.slice(0, 24),
    buildingAddresses:
      feed === "address" &&
      relevant.length &&
      property.category !== "Single-family"
        ? apartmentBuildings()?.find(
            (item) =>
              item.buildingId === relevant[0].properties.id &&
              item.addresses.some((address) => address.id === id),
          )?.addresses
        : undefined,
    surroundings,
    zoning,
    flood: floodStatus,
    sources: [
      property.source,
      ...(site && property.address ? [citySource("address")] : []),
      ...(rawParcel ? [source] : []),
      ...(relevant.length ? [citySource("buildings")] : []),
      ...(district ? [citySource("zoning")] : []),
      ...(flood ? [citySource("flood")] : []),
    ],
  };
}

const contextSource = (updatedAt: string | null): Source => ({
  name: "SHERP-AI Ann Arbor inventory · OpenStreetMap and published contributors",
  url: "/map-licenses/credits.html",
  retrievedAt: new Date().toISOString(),
  updatedAt,
  license: "See inventory and source attribution.",
  verification: "Public record",
});
const groups: [RegExp, string][] = [
  [/bus_stop|station|platform|tram_stop/, "Transit"],
  [/park|playground|recreation|pitch/, "Park & recreation"],
  [/supermarket|grocery/, "Grocery"],
  [/restaurant|cafe|fast_food/, "Food & drink"],
  [/shop|mall|retail/, "Shopping"],
  [/hospital|clinic|doctors|pharmacy/, "Healthcare"],
  [/library/, "Library"],
  [/university|college/, "University"],
  [/cycleway|bicycle/, "Cycling"],
  [/primary|secondary|motorway/, "Major road"],
];
async function nearby(coord: Coordinate): Promise<Nearby[]> {
  const inventory = await realWorldFeatures(smallBox(coord, 0.013));
  const source = contextSource(
    "osm" in inventory.sourceDates ? (inventory.sourceDates.osm ?? null) : null,
  );
  const result: Nearby[] = [];
  const seen = new Set<string>();
  for (const f of inventory.features) {
    const props = f.properties;
    const name = text(props.name);
    const kind = groups.find(([rule]) => rule.test(props.subclass ?? ""))?.[1];
    if (!name || !kind || !validGeometry(f.geometry) || seen.has(name + kind))
      continue;
    seen.add(name + kind);
    const at = (
      f.geometry.type === "Point"
        ? f.geometry.coordinates
        : pointOnFeature(f as Feature).geometry.coordinates
    ).slice(0, 2) as Coordinate;
    const meters = Math.round(distance(coord, at, { units: "meters" }));
    if (meters <= 1500)
      result.push({
        id: `${kind}/${name}`,
        name,
        kind,
        meters,
        coordinate: at,
        source,
      });
  }
  return result
    .sort((a, b) => a.meters - b.meters)
    .filter(
      (item, i, all) =>
        all.slice(0, i).filter((previous) => previous.kind === item.kind)
          .length < 2,
    )
    .slice(0, 14);
}
export async function mapLayer(key: Layer, bounds: Bounds): Promise<LayerData> {
  if (key === "permits")
    return {
      state: "unavailable",
      source: null,
      truncated: false,
      data: collection(),
    };
  if (key === "transit") {
    const inventory = await realWorldFeatures(bounds);
    const source = contextSource(
      "osm" in inventory.sourceDates
        ? (inventory.sourceDates.osm ?? null)
        : null,
    );
    const data = inventory.features.flatMap((f): Feature[] =>
      f.geometry?.type === "Point" &&
      /bus_stop|platform|station/.test(f.properties.subclass ?? "") &&
      validPosition(f.geometry.coordinates)
        ? [
            {
              type: "Feature",
              geometry: f.geometry,
              properties: { name: text(f.properties.name) },
            },
          ]
        : [],
    );
    return {
      state: "available",
      source,
      truncated: inventory.truncated,
      data: collection(data),
    };
  }
  const { rows, truncated } = await queryCity(key, {
    bounds,
    limit: key === "buildings" || key === "parcels" ? 1300 : 220,
  });
  const features = rows.flatMap((row): Feature[] => {
    if (key === "buildings") {
      const feature = building(row);
      return feature ? [feature] : [];
    }
    const p = row.properties;
    return [
      {
        type: "Feature",
        id: typeof p.OBJECTID === "number" ? p.OBJECTID : undefined,
        geometry: row.geometry,
        properties: {
          name: text(
            p.ZONINGCLAS ?? p.FullName ?? p.LANDUSE ?? p.NAME ?? p.Site_Name,
          ),
          ...(key === "parcels" && { pin: pin(p.PIN), id: `p-${p.OBJECTID}` }),
        },
      },
    ];
  });
  return {
    state: "available",
    source: citySource(key),
    truncated,
    data: collection(features),
  };
}

const pageSize = 40;
type Residence = {
  buildingId: string;
  address: Row;
  parcel: Record<string, unknown>;
  name: string | null;
  addresses: { id: string; address: string }[];
};
const housingIndex = new WeakMap<object, Residence[]>();

// Group by physical building, never by parcel. Several apartment buildings
// may share a single lot, and a tower may have hundreds of unit PINs.
function apartmentBuildings() {
  const snapshot = housingCandidates();
  if (!snapshot) return null;
  const cached = housingIndex.get(snapshot.key);
  if (cached) return cached;
  const groups = new Map<number, Residence>();
  const collator = new Intl.Collator("en", { numeric: true });
  for (const {
    address,
    point,
    building,
    footprint,
    parcel,
  } of snapshot.candidates()) {
    if (
      !text(address.SITUS_ADR) ||
      !positive(building.OBJECTID) ||
      /^garage/i.test(building.PackedPin ?? "") ||
      !/multiple family|apartment|two family|single family|res-nonres mixed/i.test(
        parcel.LANDUSE ?? "",
      ) ||
      /vacant/i.test(parcel.LANDUSE) ||
      point.type !== "Point" ||
      !validPosition(point.coordinates) ||
      !bounded(point.coordinates[0], cityBounds[0], cityBounds[2]) ||
      !bounded(point.coordinates[1], cityBounds[1], cityBounds[3]) ||
      !["Polygon", "MultiPolygon"].includes(footprint.type) ||
      !booleanPointInPolygon(point, footprint)
    )
      continue;
    const existing = groups.get(building.OBJECTID);
    const addresses = existing?.addresses ?? [];
    addresses.push({
      id: "a-" + address.OBJECTID,
      address: text(address.SITUS_ADR)!,
    });
    if (existing) {
      if (
        collator.compare(
          address.SITUS_ADR,
          String(existing.address.properties.SITUS_ADR),
        ) >= 0
      )
        continue;
    }
    groups.set(building.OBJECTID, {
      buildingId: "b-" + building.OBJECTID,
      address: { type: "Feature", properties: address, geometry: point },
      parcel,
      name: text(building.Bldg_Name),
      addresses,
    });
  }
  const group = [...groups.values()].sort((a, b) =>
    collator.compare(
      String(a.address.properties.SITUS_ADR),
      String(b.address.properties.SITUS_ADR),
    ),
  );
  for (const item of group)
    item.addresses.sort((a, b) => collator.compare(a.address, b.address));
  housingIndex.set(snapshot.key, group);
  return group;
}

export async function directory(
  scope: "apartments" | "sale",
  page: number,
  listings: ReadonlyMap<string, Listing>,
) {
  const offset = page * pageSize;
  if (scope === "sale") {
    // Match only the provider's exact record key, including individual units.
    const all = [...listings]
      .filter(([, l]) => l?.kind === "sale" && l.status === "active")
      .map(([id]) => id)
      .sort();
    const keys = all.slice(offset, offset + pageSize);
    const result = await Promise.all(
      (["address", "buildings", "parcels"] as const).map(async (feed, i) => {
        const ids = keys
          .filter((id) => id.startsWith(["a-", "b-", "p-"][i]))
          .map((id) => Number(id.slice(2)));
        if (!ids.length) return [];
        const { rows } = await queryCity(feed, { ids, limit: ids.length });
        return rows.flatMap((row) => record(row) ?? []);
      }),
    );
    const records = result.flat().filter((p) => keys.includes(p.id));
    return {
      records,
      partial: offset + pageSize < all.length,
      total: all.length,
    };
  }
  const local = apartmentBuildings();
  if (local) {
    const records = local.slice(offset, offset + pageSize).flatMap((item) => {
      const p = record(item.address, item.parcel, item.name);
      return p ? [{ ...p, tourAddressCount: item.addresses.length }] : [];
    });
    return {
      records,
      ...(page === 0 && {
        tourMap: local.map(({ address, buildingId, name }) => ({
          id: "a-" + address.properties.OBJECTID,
          buildingId,
          name: text(address.properties.SITUS_ADR) ?? name,
          coordinate: (address.geometry as Point).coordinates.slice(0, 2),
        })),
      }),
      total: local.length,
      mapped: true,
      partial: offset + pageSize < local.length,
    };
  }
  // Without a complete spatial snapshot, page the residential parcels directly.
  // The provider does not guarantee a usable footprint for every parcel.
  const { rows, truncated } = await queryCity("parcels", {
    housingPage: page,
    order: "OBJECTID ASC",
    limit: pageSize,
    timeout: 13000,
  });
  return {
    records: rows.flatMap((row) => record(row) ?? []),
    partial: truncated,
    mapped: false,
  };
}

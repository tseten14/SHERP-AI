import type {
  Feature,
  FeatureCollection,
  Geometry,
  MultiPolygon,
  Polygon,
} from "geojson";

export const estatePath = "/maps/real-estate";
export const cityBounds = [-83.836, 42.21, -83.665, 42.337] as const;
export const downtown: Coordinate = [-83.745, 42.281];
export const defaultBounds: Bounds = [-83.754, 42.274, -83.735, 42.29];
export type Coordinate = [number, number];
export type Bounds = [number, number, number, number];
export const categories = [
  "Single-family",
  "Condominium",
  "Apartment",
  "Townhouse",
  "Duplex",
  "Multifamily",
  "Commercial",
  "Mixed-use",
  "Vacant land",
] as const;
export type Category = (typeof categories)[number];
export type Source = {
  name: string;
  url: string;
  retrievedAt: string;
  updatedAt: string | null;
  license: string;
  verification: "Public record" | "Authorized import";
};
export type Listing = {
  kind: "sale" | "rent";
  status: "active" | "pending" | "closed";
  price: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  area: number | null;
  taxes: number | null;
  hoa: number | null;
  listedAt: string | null;
  source: Source;
};
export type Room = {
  id: string;
  name: string;
  image: string;
  panorama: boolean;
  description?: string;
  hotspots?: { room: string; yaw: number; pitch: number }[];
};
export type Tour = {
  rooms: Room[];
  floorPlan?: string;
};
export type Media = Tour & {
  allowVisualization?: boolean;
  videos?: { url: string; caption: string; kind: "interior" | "exterior" }[];
  photos: { url: string; caption: string; kind: "photo" | "concept" }[];
  units: (Tour & { id: string; name: string; floor?: string })[];
  source: Source;
};
export type Property = {
  id: string;
  address: string | null;
  name: string | null;
  coordinate: Coordinate;
  parcelId: string | null;
  category: Category | null;
  use: string | null;
  lotSqft: number | null;
  recordedArea: number | null;
  year: number | null;
  source: Source;
  parcelSource?: Source;
  listing: Listing | null;
  tourAddressCount?: number;
};
export type Building = Feature<
  Polygon | MultiPolygon,
  {
    id: string;
    height: number | null;
    garage?: boolean;
    name: string | null;
    parcelId: string | null;
  }
>;
export const layers = {
  buildings: { label: "Buildings", color: "#81918e" },
  parcels: { label: "Parcels", color: "#9e714a" },
  zoning: { label: "Zoning districts", color: "#9478bc" },
  flood: { label: "Floodplain overlay", color: "#3c9fce" },
  historic: { label: "Historic districts", color: "#c3826a" },
  landUse: { label: "Land use", color: "#a8a64d" },
  parks: { label: "Parks", color: "#589260" },
  transit: { label: "Transit stops", color: "#326da9" },
  cycling: { label: "Trails and bikeways", color: "#be862d" },
  permits: { label: "Development permits", color: "#994c65" },
} as const;
export type Layer = keyof typeof layers;
export type LayerData = {
  state: "available" | "unavailable";
  source: Source | null;
  truncated: boolean;
  data: FeatureCollection;
};
export type Nearby = {
  id: string;
  name: string;
  kind: string;
  meters: number;
  coordinate: Coordinate;
  source: Source;
};
export type Detail = {
  buildingAddresses?: { id: string; address: string; forSale: boolean }[];
  property: Property;
  parcel: Feature<Polygon | MultiPolygon> | null;
  buildings: Building[];
  media: Media | null;
  surroundings: Nearby[];
  zoning: string[] | null;
  flood: "intersects" | "clear" | "unknown";
  sources: Source[];
};
export type TourPoint = {
  id: string;
  buildingId: string;
  name: string;
  coordinate: Coordinate;
};
export type RecordResponse = {
  tourMap?: TourPoint[];
  records: Property[];
  marketConnected: boolean;
  enquiryEnabled: boolean;
  partial: boolean;
  total?: number;
  mapped?: boolean;
};
export const collection = (
  features: Feature<Geometry>[] = [],
): FeatureCollection => ({ type: "FeatureCollection", features });
export const propertyTitle = (p: Property) =>
  p.address ||
  p.name ||
  (p.id.startsWith("p-")
    ? `Parcel ${p.parcelId ?? p.id.slice(2)}`
    : "Mapped building");
export const validId = (value: unknown): value is string =>
  typeof value === "string" && /^(?:a|b|p)-[1-9]\d{0,11}$/.test(value);
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
export const currency = (n: number) => dollars.format(n);
export const number = (n: number) => decimal.format(n);
export const workspacePlaces: { name: string; coordinate: Coordinate }[] = [
  { name: "Downtown", coordinate: downtown },
  { name: "Central Campus", coordinate: [-83.7382, 42.2769] },
  { name: "North Campus", coordinate: [-83.7152, 42.2918] },
  { name: "Kerrytown", coordinate: [-83.7474, 42.2851] },
  { name: "Old West Side", coordinate: [-83.7587, 42.2768] },
  { name: "Burns Park", coordinate: [-83.7303, 42.266] },
  { name: "Northside", coordinate: [-83.7336, 42.2988] },
  { name: "South University", coordinate: [-83.7356, 42.2752] },
  { name: "Lower Town", coordinate: [-83.7386, 42.2938] },
  { name: "Huron River", coordinate: [-83.7272, 42.2897] },
];

export type MarketHistory = {
  connected: boolean;
  samples: number;
  months: { month: string; sales: number; median: number }[];
  sources: Source[];
};

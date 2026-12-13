import type { Category, Property } from "./model";
export type Filters = {
  category: "" | Category;
  kind: "" | "sale" | "rent";
  status: "" | "active" | "pending" | "closed";
  minPrice: string;
  maxPrice: string;
  bedrooms: string;
  bathrooms: string;
  area: string;
  lot: string;
  year: string;
  sort: "address" | "price" | "area" | "year";
};
export const initialFilters: Filters = {
  category: "",
  kind: "",
  status: "",
  minPrice: "",
  maxPrice: "",
  bedrooms: "",
  bathrooms: "",
  area: "",
  lot: "",
  year: "",
  sort: "address",
};
const addressCollator = new Intl.Collator(undefined, { numeric: true });
export const displayArea = (p: Property) => p.listing?.area ?? p.recordedArea;
const minimum = (actual: number | null, input: string) =>
  !input || (actual !== null && actual >= Number(input));
export function filterRecords(
  records: Property[],
  options: Filters,
  market: boolean,
) {
  return records
    .filter((p) => {
      const l = p.listing;
      return (
        (!options.category || options.category === p.category) &&
        minimum(displayArea(p), options.area) &&
        minimum(p.lotSqft, options.lot) &&
        minimum(p.year, options.year) &&
        (!market ||
          ((!options.kind || l?.kind === options.kind) &&
            (!options.status || l?.status === options.status) &&
            minimum(l?.price ?? null, options.minPrice) &&
            (!options.maxPrice ||
              (l?.price != null && l.price <= Number(options.maxPrice))) &&
            minimum(l?.bedrooms ?? null, options.bedrooms) &&
            minimum(l?.bathrooms ?? null, options.bathrooms)))
      );
    })
    .sort((a, b) => {
      let diff = 0;
      if (options.sort === "price" && market)
        diff = (a.listing?.price ?? Infinity) - (b.listing?.price ?? Infinity);
      if (options.sort === "area")
        diff = (displayArea(b) ?? -1) - (displayArea(a) ?? -1);
      if (options.sort === "year") diff = (b.year ?? 0) - (a.year ?? 0);
      return (
        diff ||
        Number(!a.address) - Number(!b.address) ||
        addressCollator.compare(
          a.address ?? a.name ?? "",
          b.address ?? b.name ?? "",
        )
      );
    });
}

/** A parcel may have multiple addresses. Only auto-select unambiguous matches. */
export function propertyIndex(records: Property[]) {
  const direct = new Map<string, Property>();
  const parcels = new Map<string, Property | undefined>();
  for (const record of records) {
    direct.set(record.id, record);
    if (record.address && record.parcelId)
      parcels.set(
        record.parcelId,
        parcels.has(record.parcelId) ? undefined : record,
      );
  }
  return (id: string, parcelId?: string) =>
    direct.get(id) ?? (parcelId ? parcels.get(parcelId) : undefined);
}

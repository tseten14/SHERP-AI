export const MODIS_LAYER = "MODIS_Terra_CorrectedReflectance_TrueColor";
export const FIRST_MODIS_DATE = "2000-02-24";
export const MODIS_PRODUCT_URL = "https://gis.earthdata.nasa.gov/portal/home/item.html?id=780c03ffe3dc42e8bb03ca3b07bb283e";

export function utcDate(daysAgo = 0) {
  const time = new Date();
  time.setUTCDate(time.getUTCDate() - daysAgo);
  return time.toISOString().slice(0, 10);
}

export function validComparisonDates(before: string, after: string) {
  const valid = (date: string) => {
    const time = Date.parse(date);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(time) &&
      new Date(time).toISOString().startsWith(date) && date >= FIRST_MODIS_DATE && date <= utcDate();
  };
  return valid(before) && valid(after) && before < after;
}

export function datedTileUrl(date: string, z: number, x: number, y: number) {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${MODIS_LAYER}/default/${date}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpeg`;
}

/** GIBS reports the actual composite date even when a request resolves to a neighboring date. */
export async function fetchDatedTile(date: string, z: number, x: number, y: number, signal: AbortSignal) {
  const response = await fetch(datedTileUrl(date, z, x, y), { signal });
  if (!response.ok || response.headers.get("layer-time-actual")?.slice(0, 10) !== date) {
    throw new Error("Requested imagery date unavailable");
  }
  return createImageBitmap(await response.blob());
}

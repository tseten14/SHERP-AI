import snapshot from "./ann-arbor-mod11a2.json";

export { snapshot };
export type Layer = "first" | "second" | "difference";
export type Composite = (typeof snapshot.composites)[number];

export function temperature(
  raw: number,
  qa: number,
  includeOther = false,
): number | null {
  if (
    !Number.isInteger(raw) ||
    raw < 7500 ||
    raw > 65535 ||
    !Number.isInteger(qa) ||
    qa < 0 ||
    qa > 255
  )
    return null;
  const production = qa & 3;
  const dataQuality = (qa >> 2) & 3;
  if (
    production > 1 ||
    (!includeOther && (production !== 0 || dataQuality !== 0))
  )
    return null;
  return raw * 0.02 - 273.15;
}

export function readCell(
  first: Composite,
  second: Composite,
  index: number,
  includeOther: boolean,
) {
  const a = temperature(
    first.LST_Day_1km[index],
    first.QC_Day[index],
    includeOther,
  );
  const b = temperature(
    second.LST_Day_1km[index],
    second.QC_Day[index],
    includeOther,
  );
  return {
    first: a,
    second: b,
    difference: a === null || b === null ? null : b - a,
  };
}

export function cellCenter(index: number) {
  const { cellsize, xllcorner, yllcorner, sphereRadius, nrows, ncols } =
    snapshot.grid;
  const x = xllcorner + ((index % ncols) + 0.5) * cellsize;
  const y = yllcorner + (nrows - Math.floor(index / ncols) - 0.5) * cellsize;
  const phi = y / sphereRadius;
  return {
    lat: (phi * 180) / Math.PI,
    lon: ((x / (sphereRadius * Math.cos(phi))) * 180) / Math.PI,
  };
}

export function qualityLabel(qa: number) {
  const production = [
    "Good retrieval",
    "Other-quality retrieval",
    "Cloud-affected, missing",
    "Missing",
  ][qa & 3];
  const error = ["≤1 K", "≤2 K", "≤3 K", ">3 K"][qa >> 6];
  return (qa & 3) > 1 ? production : production + " · LST error class " + error;
}

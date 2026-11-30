import type { Coord, Properties, WorldFeature } from "./geo";
import { frame, tagsOf } from "./geo";
import { burtonHeight, identifyLandmark } from "./campus-landmarks";
import { measuredCeiling } from "./measured-roof";

type EvidenceRow = [
  number,
  number,
  number,
  number,
  number,
  string,
  number,
  number?,
  number?,
];
export type EvidenceAtlas = Record<string, EvidenceRow>;
export const surfaceHeightBasis =
  "Estimated from 2016 USGS LiDAR roof surface (90th percentile)";
const footprintSquareMetres = 82488 * 111087;
const coverage = [-83.767, 42.26, -83.721, 42.294];
let loading: Promise<EvidenceAtlas | undefined> | undefined;

export async function loadBuildingEvidence(center: Coord, radius: number) {
  const [w, s, e, n] = frame(center).bounds(radius);
  if (w > coverage[2] || e < coverage[0] || s > coverage[3] || n < coverage[1])
    return;
  loading ??= fetch("/realworld/capture/building-evidence.json", {
    signal: AbortSignal.timeout(3500),
  })
    .then(async (r) => {
      if (!r.ok) throw Error("Roof evidence unavailable");
      return (await r.json()) as EvidenceAtlas;
    })
    .catch(() => {
      loading = undefined;
      return undefined;
    });
  return loading;
}

function footprintMatches(rings: number[][][], row: EvidenceRow) {
  const x0 = rings[0][0]?.[0],
    y0 = rings[0][0]?.[1];
  if (!Number.isFinite(x0) || !Number.isFinite(y0)) return false;
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity,
    area = 0;
  for (const [i, ring] of rings.entries()) {
    let signed = 0;
    for (let j = 0; j < ring.length; j++) {
      const [x, y] = ring[j],
        [nx, ny] = ring[(j + 1) % ring.length];
      signed += (x - x0) * (ny - y0) - (y - y0) * (nx - x0);
      west = Math.min(west, x);
      south = Math.min(south, y);
      east = Math.max(east, x);
      north = Math.max(north, y);
    }
    area += (i ? -1 : 1) * Math.abs(signed) * 0.5;
  }
  const bounds = [west, south, east, north];
  return (
    bounds.every(
      (v, i) => Math.abs(v * 1e5 - row[i as 0 | 1 | 2 | 3]) <= 1.35,
    ) && Math.abs((area * footprintSquareMetres) / row[4] - 1) < 0.04
  );
}

/** Keep the public outline and survey attributes independent. A changed outline,
 * disconnected multipolygon or missing capture continues with its original data. */
export function withBuildingEvidence(
  features: WorldFeature[],
  atlas?: EvidenceAtlas,
) {
  return features.map((feature) => {
    const landmark = identifyLandmark(feature);
    const f: WorldFeature = landmark
      ? {
          ...feature,
          properties: {
            ...feature.properties,
            landmark,
            ...(landmark === "Burton Memorial Tower"
              ? {
                  height_m: burtonHeight,
                  height_basis:
                    "Published U-M Regents exterior height (192 ft)",
                }
              : {}),
          },
        }
      : feature;
    const p = f.properties,
      row = p.id && atlas?.[p.id];
    if (!row || p.class !== "buildings" || p.outline_only || p.base_m) return f;
    const g = f.geometry,
      rings =
        g.type === "Polygon"
          ? g.coordinates
          : g.type === "MultiPolygon" && g.coordinates.length === 1
            ? g.coordinates[0]
            : undefined;
    if (!rings?.length || !footprintMatches(rings, row)) return f;
    const properties: Properties = { ...p },
      tags = tagsOf(f);
    if (!tags["roof:colour"]) {
      properties.roofSample = { hex: "#" + row[5], pixels: row[6] };
    }
    // A dedicated reconstructed landmark surface or a published height takes priority.
    if (
      row[7] !== undefined &&
      row[8] !== undefined &&
      p.height_basis === "Estimated from footprint area"
    ) {
      const center = rings[0][0] as Coord;
      const local = frame(center).toLocal;
      const hasProfile =
        rings.length === 1 &&
        measuredCeiling(
          p.id,
          rings[0].slice(0, -1).map((at) => local(at as Coord)),
          center,
        ) !== undefined;
      if (!hasProfile) {
        properties.height_m = row[7];
        properties.height_basis = surfaceHeightBasis;
        properties.heightSampleCells = row[8];
      }
    }
    return { ...f, properties };
  });
}

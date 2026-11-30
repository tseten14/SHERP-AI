import RBush from "rbush";
import { featureAnchor } from "./feature-anchor";
import { booleanPointInPolygon } from "@turf/turf";
import type { Geometry, Position } from "geojson";
import { frame, tagsOf, type Coord, type WorldFeature, type XY } from "./geo";
import { streetLayer } from "./street-inventory";

export type SceneObject = {
  id: string;
  name: string;
  category: string;
  group: string;
  source: string;
  sourceId: string;
  sourceDate: string | null;
  license: string;
  status: string;
  at: Coord;
  x: number;
  z: number;
  height: number;
  geometryType: Geometry["type"];
  attributes: Record<string, string>;
  surface: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Local metres, grouped by polygon then ring, or by linear part. */
  parts?: XY[][][];
};

const publishers: Record<string, [string, string]> = {
  fhwa_nbi: [
    "Federal Highway Administration · National Bridge Inventory",
    "U.S. Government public domain",
  ],
  osm: ["OpenStreetMap contributors", "ODbL 1.0"],
  openfreemap: [
    "OpenFreeMap · OpenStreetMap contributors",
    "ODbL 1.0 data · CC BY 4.0 schema",
  ],
  ann_arbor_parks: [
    "City of Ann Arbor park amenities",
    "License unspecified in city catalog",
  ],
  ann_arbor_trees: [
    "City of Ann Arbor street trees",
    "License unspecified in city catalog",
  ],
  epa_frs: ["US EPA Facility Registry Service", "See EPA source metadata"],
  overture: ["Overture Maps Foundation", "See contributor licenses"],
};

function mappedSurface(group: string, kind: string, drive: boolean) {
  if (group === "buildings") return "building";
  if (kind === "tree") return "tree";
  const detail = streetLayer(group, kind);
  if (detail) return detail;
  if (/^(water|riverbank|reservoir)$/.test(kind)) return "water";
  if (kind === "crossing") return "traffic";
  if (drive) return "road";
  if (/sidewalk|footway|path|pedestrian|cycleway|steps|track/.test(kind))
    return "path";
  if (
    /park|garden|grass|wood|forest|meadow|pitch|scrub|cemetery/.test(kind) &&
    kind !== "parking"
  )
    return "park";
  return "inventory";
}

const physicalTags = [
  "Facility carried",
  "Features crossed",
  "Structure length (m)",
  "Location basis",
  "addr:housenumber",
  "addr:street",
  "entrance",
  "ref",
  "operator",
  "wheelchair",
  "surface",
  "lanes",
  "maxspeed",
  "oneway",
  "bridge",
  "tunnel",
  "turn:lanes",
  "building",
  "building:levels",
  "building:material",
  "roof:shape",
  "height",
  "traffic_sign",
  "crossing:markings",
  "shelter",
  "species",
  "genus",
  "access",
];

type SourceReference = {
  source?: string;
  source_id?: string;
  license?: string;
  dataset?: string;
  release?: string;
};

function sourceReferences(raw: unknown): SourceReference[] {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(value)
    ? value.filter((ref) => ref && typeof ref === "object")
    : [];
}

function components(geometry: Geometry): Position[][][] {
  switch (geometry.type) {
    case "LineString":
      return [[geometry.coordinates]];
    case "MultiLineString":
      return geometry.coordinates.map((line) => [line]);
    case "Polygon":
      return [geometry.coordinates];
    case "MultiPolygon":
      return geometry.coordinates;
    default:
      return [];
  }
}

/** Build the inspectable inventory on the same worker that constructs the scene. */
export function sceneObjects(
  features: WorldFeature[],
  center: Coord,
  radius: number,
  ground: (x: number, z: number) => number,
  sourceDates: Record<string, string> = {},
  roofSurveys: ReadonlyMap<
    string,
    { ceiling: number; samples: number }
  > = new Map(),
) {
  const local = frame(center).toLocal;
  const objects: SceneObject[] = [];
  for (const feature of features) {
    const { geometry, properties: p } = feature;
    if (!p.id || !geometry || p.outline_only) continue;
    const group = p.class ?? "unclassified";
    const kind = p.subclass || group;
    const isPoint = geometry.type === "Point";
    const parts = isPoint
      ? undefined
      : components(geometry).map((part) =>
          part.map((ring) => ring.map((at) => local([at[0], at[1]]))),
        );
    if (!isPoint && !parts?.length) continue;
    const at = featureAnchor(geometry);
    const [x, z] = local(at);
    let minX = x,
      maxX = x,
      minY = z,
      maxY = z;
    if (parts)
      for (const polygon of parts)
        for (const line of polygon)
          for (const [px, pz] of line) {
            minX = Math.min(px, minX);
            maxX = Math.max(px, maxX);
            minY = Math.min(pz, minY);
            maxY = Math.max(pz, maxY);
          }
    if (minX > radius || maxX < -radius || minY > radius || maxY < -radius)
      continue;
    const tags = tagsOf(feature);
    const attributes: Record<string, string> = {};
    for (const key of physicalTags)
      if (tags[key]) attributes[key] = String(tags[key]);
    if (p.height_m != null && Number.isFinite(Number(p.height_m)))
      attributes["Height (m)"] = String(p.height_m);
    if (p.height_basis) attributes["Height basis"] = p.height_basis;
    if (p.landmark)
      attributes["Facade photograph"] =
        "w_lemay · CC BY-SA 2.0 · perspective-corrected and cropped";
    if (p.landmark)
      attributes["Architectural model"] =
        p.landmark === "Burton Memorial Tower"
          ? "Four-sided clock and open carillon. Bentley Historical Library / U-M Regents. Details and clock hands illustrated."
          : "State Street portico with eight Doric columns. Bentley Historical Library. Dimensions and materials illustrated.";
    if (p.roofSample)
      attributes["Sampled roof colour"] =
        p.roofSample.hex +
        " · median of " +
        p.roofSample.pixels +
        " USDA NAIP 2022 pixels; estimated surface appearance";
    if (p.heightSampleCells)
      attributes["Interior LiDAR grid cells"] = String(p.heightSampleCells);
    const survey = roofSurveys.get(p.id);
    if (survey) {
      attributes["Rendered roof"] =
        "USGS 3DEP / NRCS 2016 Washtenaw survey, footprint-constrained surface reconstruction";
      attributes["Rendered ceiling above building reference (m)"] =
        survey.ceiling.toFixed(1);
      attributes["Interior LiDAR grid cells"] = String(survey.samples);
    }
    const category =
      group === "buildings" && kind === "yes"
        ? "building"
        : kind.replaceAll("_", " ");
    const sourceId = p.source ?? "unknown";
    const [source, defaultLicense] = publishers[sourceId] ?? [
      sourceId,
      "See source metadata",
    ];
    const detail = p as typeof p & {
      source_refs?: unknown;
      confidence?: number;
    };
    const refs = sourceReferences(detail.source_refs);
    const credits = refs
      .map((ref) =>
        [ref.source, ref.dataset, ref.source_id].filter(Boolean).join("/"),
      )
      .filter(Boolean);
    if (credits.length > 1) attributes["Source records"] = credits.join(", ");
    if (detail.confidence != null && Number.isFinite(detail.confidence))
      attributes["Publisher confidence"] = String(detail.confidence);
    const licenses = [
      ...new Set(
        refs.flatMap((ref) =>
          typeof ref.license === "string" ? [ref.license] : [],
        ),
      ),
    ];
    const license = licenses.length ? licenses.join(", ") : defaultLicense;
    const release = refs.find(
      (ref) => ref.source === sourceId && ref.release,
    )?.release;
    objects.push({
      id: p.id,
      name: p.name?.trim() || category,
      category,
      group,
      sourceId,
      source,
      sourceDate: sourceDates[sourceId] ?? release ?? null,
      license,
      status: [
        "ann_arbor_trees",
        "ann_arbor_parks",
        "epa_frs",
        "fhwa_nbi",
      ].includes(sourceId)
        ? "Published inventory"
        : "Mapped feature",
      at,
      x,
      z,
      height: ground(x, z),
      geometryType: geometry.type,
      attributes,
      parts,
      surface: mappedSurface(group, kind, Boolean(p.drive)),
      minX,
      maxX,
      minY,
      maxY,
    });
  }
  return objects;
}

function distanceToShape(object: SceneObject, x: number, z: number) {
  if (!object.parts) return Math.hypot(x - object.x, z - object.z);
  let best = Infinity;
  for (const part of object.parts) {
    if (
      object.geometryType.includes("Polygon") &&
      booleanPointInPolygon([x, z], { type: "Polygon", coordinates: part })
    )
      return 0;
    for (const line of part)
      for (let i = 1; i < line.length; i++) {
        const [ax, az] = line[i - 1],
          [bx, bz] = line[i];
        const dx = bx - ax,
          dz = bz - az;
        const t = Math.max(
          0,
          Math.min(
            1,
            ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1),
          ),
        );
        best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
      }
  }
  return best;
}

const indexes = new WeakMap<SceneObject[], RBush<SceneObject>>();

export function nearestSceneObject(
  objects: SceneObject[],
  x: number,
  z: number,
  maxDistance: number,
  surfaceKind?: string,
): SceneObject | undefined {
  if (![x, z, maxDistance].every(Number.isFinite) || maxDistance < 0) return;
  let index = indexes.get(objects);
  if (!index) {
    index = new RBush<SceneObject>().load(objects);
    indexes.set(objects, index);
  }
  const surface = /^(walls|roofs|facade|landmark-|entrance)/.test(
    surfaceKind ?? "",
  )
    ? "building"
    : surfaceKind === "marking"
      ? "road"
      : surfaceKind === "trees"
        ? "tree"
        : surfaceKind;
  let nearest: SceneObject | undefined;
  let best = maxDistance;
  for (const item of index.search({
    minX: x - maxDistance,
    minY: z - maxDistance,
    maxX: x + maxDistance,
    maxY: z + maxDistance,
  })) {
    if (surface && surface !== "terrain" && surface !== item.surface) continue;
    const distance = distanceToShape(item, x, z);
    if (distance > best) continue;
    if (distance === best && nearest) {
      // A click inside two nested footprints selects the more specific footprint.
      const area = (item.maxX - item.minX) * (item.maxY - item.minY);
      const oldArea =
        (nearest.maxX - nearest.minX) * (nearest.maxY - nearest.minY);
      if (area > oldArea || (area === oldArea && item.id >= nearest.id))
        continue;
    }
    nearest = item;
    best = distance;
  }
  return nearest;
}

import { assemble, type Fragment } from "./tile-fragments";
import { bbox, coordEach } from "@turf/turf";
import {
  normalizeInventory,
  type InventoryQuality,
} from "./validate-inventory";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import {
  annArbor,
  wrap,
  frame,
  tileBounds,
  tilesFor,
  type Bounds,
  type Coord,
  type Radius,
  type WorldFeature,
} from "./geo";

export type Source = "local-postgis" | "ann-arbor-archive" | "openfreemap";
export type Inventory = {
  offlineArchiveSha256?: string;
  features: WorldFeature[];
  source: Source;
  truncated: boolean;
  missing?: number;
  sourceDates?: Record<string, string>;
  quality?: InventoryQuality;
};

const tileCache = new Map<string, WorldFeature[]>();

const pointClasses: Record<string, string> = {
  bus_stop: "transit",
  bicycle_parking: "transit",
  charging_station: "transit",
  bench: "furniture",
  drinking_water: "furniture",
  post_box: "furniture",
  street_lamp: "furniture",
  traffic_signals: "traffic",
  stop: "traffic",
  entrance: "addresses",
};

export function decodeWorldTile(
  bytes: Uint8Array,
  z: number,
  x: number,
  y: number,
) {
  const tile = new VectorTile(new PbfReader(bytes));
  const features: WorldFeature[] = [];
  const seam = tileBounds([z, x, y]);
  const layers = {
    building: "buildings",
    transportation: "ground",
    landcover: "greenery",
    park: "greenery",
    water: "ground",
    poi: "places",
    landuse: "ground",
  } as const;
  for (const [name, group] of Object.entries(layers)) {
    const layer = tile.layers[name];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        props = f.properties;
      const baseClass = String(props.class ?? "");
      let subclass = String(props.subclass || baseClass || name);
      if (name === "park" || name === "water") subclass = name;
      if (name === "building" && Number(props.hide_3d)) continue;
      if (name === "poi" ? f.type !== 1 : f.type === 1) continue;
      if (
        name === "landuse" &&
        ![
          "cemetery",
          "grass",
          "garden",
          "meadow",
          "orchard",
          "farmland",
        ].includes(baseClass)
      )
        continue;
      if (
        name === "transportation" &&
        (f.type !== 2 ||
          props.indoor ||
          ["ferry", "aerialway"].includes(baseClass))
      )
        continue;
      if (
        name === "landcover" &&
        ![
          "grass",
          "wood",
          "scrub",
          "wetland",
          "farmland",
          "sand",
          "rock",
        ].includes(baseClass)
      )
        continue;
      if (name === "transportation" && ["rail", "transit"].includes(baseClass))
        subclass = "railway";
      const geometry = f.toGeoJSON(x, y, z).geometry;
      const id =
        f.id != null
          ? [name, f.id].join("/")
          : [name, "anonymous", i, z, x, y].join("/");
      const tags: Record<string, string> = {};
      for (const key of [
        "surface",
        "service",
        "access",
        "ref",
        "name",
        "lanes",
        "maxspeed",
        "bicycle",
        "foot",
        "building:levels",
      ]) {
        if (props[key] != null && props[key] !== "")
          tags[key] = String(props[key]);
      }
      if (baseClass === "shop") tags.shop = subclass;
      if (name === "transportation") tags.highway = subclass;
      if (props.brunnel === "bridge") tags.bridge = "yes";
      if (props.brunnel === "tunnel") tags.tunnel = "yes";
      if (props.oneway != null)
        tags.oneway =
          Number(props.oneway) === 1
            ? "yes"
            : Number(props.oneway) === -1
              ? "-1"
              : "no";
      if (props.colour) tags["building:colour"] = String(props.colour);
      const drive =
        name === "transportation" &&
        [
          "motorway",
          "trunk",
          "primary",
          "secondary",
          "tertiary",
          "minor",
          "service",
          "residential",
          "living_street",
          "unclassified",
        ].includes(baseClass) &&
        !["no", "private"].includes(String(props.access)) &&
        ![
          "footway",
          "pedestrian",
          "cycleway",
          "steps",
          "construction",
        ].includes(subclass);
      features.push({
        type: "Feature",
        geometry,
        bbox: bbox(geometry),
        properties: {
          id,
          source: "openfreemap",
          class: name === "poi" ? (pointClasses[subclass] ?? group) : group,
          subclass,
          name: String(props.name || props["name:en"] || ""),
          drive,
          tags,
          height_m: Number(props.render_height) || undefined,
          base_m: Number(props.render_min_height) || undefined,
          height_basis:
            name === "building" && props.render_height != null
              ? "OpenMapTiles render height"
              : undefined,
          seamBounds: name === "building" ? seam : undefined,
        },
      });
    }
  }
  return features;
}

async function vectorTile(
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
) {
  const key = "/api/realworld/tiles/vector/" + [z, x, y].join("/");
  const cached = tileCache.get(key);
  if (cached) return cached;
  const response = await fetch(key, { signal });
  if (!response.ok) throw Error("Tile request failed.");
  const features = decodeWorldTile(
    new Uint8Array(await response.arrayBuffer()),
    z,
    x,
    y,
  );
  if (tileCache.size >= 18) tileCache.delete(tileCache.keys().next().value!);
  tileCache.set(key, features);
  return features;
}

/** Group buffered fragments by provider identity before clipping objects to a scene.
 * Shift the two dateline edge tiles into one continuous interval while stitching. */
export function sceneTileInventory(
  tiles: { bounds: Bounds; features: WorldFeature[] }[],
  bounds: Bounds,
  quality: InventoryQuality,
) {
  const center = (bounds[0] + bounds[2]) / 2;
  const groups = new Map<string, Fragment[]>();
  for (const { bounds: native, features } of tiles) {
    const shift =
      360 * Math.round((center - (native[0] + native[2]) / 2) / 360);
    const tile: Bounds = [
      native[0] + shift,
      native[1],
      native[2] + shift,
      native[3],
    ];
    for (const feature of features) {
      const [w, s, e, n] = feature.bbox ?? bbox(feature);
      if (
        w + shift > bounds[2] ||
        e + shift < bounds[0] ||
        s > bounds[3] ||
        n < bounds[1]
      )
        continue;
      const id = feature.properties.id;
      if (!id) {
        quality.rejected++;
        continue;
      }
      let record = feature;
      if (shift) {
        const shape = structuredClone(feature.geometry);
        coordEach(shape, (p) => {
          p[0] += shift;
        });
        record = { ...feature, bbox: undefined, geometry: shape };
      }
      const group = groups.get(id) ?? [];
      group.push({
        record,
        tile,
        complete:
          w > native[0] && e < native[2] && s > native[1] && n < native[3],
      });
      groups.set(id, group);
    }
  }
  const result: WorldFeature[] = [];
  for (const parts of groups.values()) {
    try {
      const merged = assemble(parts);
      let geometry = merged.geometry;
      if (Math.abs(center) > 179) {
        geometry = structuredClone(geometry);
        coordEach(geometry, (p) => {
          if (Math.abs(p[0]) > 180) p[0] = wrap(p[0]);
        });
      }
      if (parts.length > 1 && geometry.type === "Point")
        quality.duplicates += parts.length - 1;
      result.push({ ...merged, bbox: undefined, geometry });
    } catch {
      quality.rejected++;
    }
  }
  return normalizeInventory(result, quality);
}

async function fromTiles(
  bounds: Bounds,
  signal: AbortSignal,
): Promise<Inventory> {
  const tiles = tilesFor(bounds, 14);
  if (tiles.length > 64)
    throw Error("Choose a smaller radius at this latitude.");
  const outcome = [];
  for (let i = 0; i < tiles.length; i += 8) {
    outcome.push(
      ...(await Promise.allSettled(
        tiles.slice(i, i + 8).map(([z, x, y]) => vectorTile(z, x, y, signal)),
      )),
    );
    signal.throwIfAborted();
  }
  const available = outcome.flatMap((item, index) =>
    item.status === "fulfilled"
      ? [{ bounds: tileBounds(tiles[index]), features: item.value }]
      : [],
  );
  if (!available.length) throw Error("OpenFreeMap tiles could not be loaded.");
  const quality = { rejected: 0, duplicates: 0 };
  const features = sceneTileInventory(available, bounds, quality);
  return {
    features,
    source: "openfreemap",
    quality,
    truncated: false,
    missing: tiles.length - available.length,
  };
}

export async function inventory(
  center: Coord,
  radius: Radius,
  signal: AbortSignal,
  offline = false,
  detailed = false,
): Promise<Inventory> {
  const bounds = frame(center).bounds(radius);
  if (annArbor(bounds)) {
    const local = await fetch(
      "/api/realworld/world?" +
        new URLSearchParams({
          ...(offline ? { offline: "1" } : {}),
          ...(detailed ? { detail: "1" } : {}),
          center: center.join(","),
          radius: String(radius),
        }),
      { signal },
    )
      .then(async (res) => (res.ok ? ((await res.json()) as Inventory) : null))
      .catch(() => null);
    signal.throwIfAborted();
    if (
      local &&
      ["ann-arbor-archive", "local-postgis"].includes(local.source) &&
      Array.isArray(local.features) &&
      local.features.length
    ) {
      const quality = {
        rejected: Math.max(0, Number(local.quality?.rejected) || 0),
        duplicates: Math.max(0, Number(local.quality?.duplicates) || 0),
      };
      const features = normalizeInventory(local.features, quality);
      if (features.length) return { ...local, features, quality };
    }
  }
  if (offline || detailed)
    throw Error("Local map unavailable. Check the pack or return to Online.");
  return fromTiles(bounds, signal);
}

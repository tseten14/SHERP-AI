import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import {
  annArbor,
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
  features: WorldFeature[];
  source: Source;
  truncated: boolean;
  missing?: number;
};

const tileCache = new Map<string, WorldFeature[]>();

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
  const tile = new VectorTile(
    new PbfReader(new Uint8Array(await response.arrayBuffer())),
  );
  const features: WorldFeature[] = [];
  const seam = tileBounds([z, x, y]);
  for (const [name, cls] of Object.entries({
    building: "buildings",
    transportation: "ground",
    landcover: "greenery",
    park: "greenery",
    water: "ground",
  })) {
    const layer = tile.layers[name];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const props = f.properties;
      if (name === "building" && Number(props.hide_3d)) continue;
      const subclass =
        name === "water"
          ? "water"
          : name === "park"
            ? "park"
            : String(props.subclass || props.class || "");
      if (
        name === "transportation" &&
        (f.type !== 2 ||
          ["rail", "transit", "ferry", "aerialway"].includes(
            String(props.class),
          ) ||
          props.indoor)
      )
        continue;
      if (
        f.type === 1 ||
        (name === "landcover" &&
          !["grass", "wood", "scrub"].includes(String(props.class)))
      )
        continue;
      const item = f.toGeoJSON(x, y, z);
      features.push({
        ...item,
        properties: {
          id: [name, f.id ?? i, x, y].join("/"),
          source: "openfreemap",
          class: cls,
          subclass,
          drive:
            name === "transportation" &&
            !["path", "track", "raceway"].includes(String(props.class)),
          tags: {
            bridge: props.brunnel === "bridge" ? "yes" : "",
            tunnel: props.brunnel === "tunnel" ? "yes" : "",
            highway: String(props.class ?? ""),
            "building:colour": String(props.colour ?? ""),
          },
          height_m: Number(props.render_height) || undefined,
          base_m: Number(props.render_min_height) || undefined,
          height_basis: "OpenMapTiles render height",
          seamBounds: name === "building" ? seam : undefined,
        },
      });
    }
  }
  if (tileCache.size >= 18) tileCache.delete(tileCache.keys().next().value!);
  tileCache.set(key, features);
  return features;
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
  const available = outcome.flatMap((item) =>
    item.status === "fulfilled" ? [item.value] : [],
  );
  if (!available.length) throw Error("OpenFreeMap tiles could not be loaded.");
  const features = available.flat();
  return {
    features,
    source: "openfreemap",
    truncated: false,
    missing: tiles.length - available.length,
  };
}

export async function inventory(
  center: Coord,
  radius: Radius,
  signal: AbortSignal,
): Promise<Inventory> {
  const bounds = frame(center).bounds(radius);
  if (annArbor(bounds)) {
    const local = await fetch(
      "/api/realworld/world?" +
        new URLSearchParams({
          center: center.join(","),
          radius: String(radius),
        }),
      { signal },
    )
      .then(async (res) => (res.ok ? ((await res.json()) as Inventory) : null))
      .catch(() => null);
    signal.throwIfAborted();
    if (local?.features.length) return local;
  }
  return fromTiles(bounds, signal);
}

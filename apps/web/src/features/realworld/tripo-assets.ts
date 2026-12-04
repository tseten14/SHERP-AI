import catalog from "../../../public/realworld/tripo/catalog.json";
import recipes from "../../../public/realworld/tripo/recipes.json";
import studioCatalog from "../../../public/realworld/studio/manifest.json";
import finishes from "../../../public/realworld/higgsfield/manifest.json";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { StreetLayer } from "./street-inventory";

type StudioSlot = keyof typeof studioCatalog.assets;
export type TripoSlot = keyof typeof recipes.assets | StudioSlot;
type Entry = {
  file: string;
  bytes: number;
  triangles: number;
  primitives: number;
  feature_id?: string;
};
type StreetAsset = Entry & { dimensions_m: number[] };

export const tripoRecipes = recipes.assets;
export const enhancedAssetsEnabled =
  process.env.NEXT_PUBLIC_REALWORLD_GENERATED_ASSETS !== "0";
const approved = new Map<string, Entry>();
const studio = new Map<string, StreetAsset>();
if (enhancedAssetsEnabled && catalog.schema_version === 1) {
  for (const [id, budget] of Object.entries(tripoRecipes)) {
    const asset = (catalog.assets as Record<string, Entry | undefined>)[id];
    if (
      asset &&
      new RegExp("^" + id + "-[a-f0-9]{20}\\.glb$").test(asset.file) &&
      asset.bytes > 0 &&
      asset.bytes <= budget.max_bytes &&
      asset.triangles > 0 &&
      asset.triangles <= budget.max_triangles &&
      asset.primitives > 0 &&
      asset.primitives <= budget.max_primitives
    )
      approved.set(id, asset);
  }
}
if (enhancedAssetsEnabled && studioCatalog.schema_version === 1) {
  for (const [id, asset] of Object.entries(studioCatalog.assets)) {
    if (
      new RegExp("^" + id + "-[a-f0-9]{20}\\.glb$").test(asset.file) &&
      asset.bytes > 0 &&
      asset.bytes <= 96 * 1024 &&
      asset.triangles > 0 &&
      asset.triangles <= 800 &&
      asset.primitives > 0 &&
      asset.primitives <= 2 &&
      asset.dimensions_m.length === 3 &&
      asset.dimensions_m.every((size) => Number.isFinite(size) && size > 0)
    )
      studio.set(id, asset);
  }
}

export function tripoAsset(id: string) {
  return studio.get(id) ?? approved.get(id);
}

export function staticTripoSlot(
  kind: string,
): { slot: TripoSlot; dimensions: number[] } | undefined {
  const authored = studio.get(kind);
  if (authored)
    return { slot: kind as StudioSlot, dimensions: authored.dimensions_m };
  if (
    kind === "stop" ||
    kind === "street_lamp" ||
    kind === "fire_hydrant" ||
    kind === "bench" ||
    kind === "bus_stop"
  )
    return approved.has(kind)
      ? { slot: kind, dimensions: tripoRecipes[kind].dimensions_m }
      : undefined;
}

export type TripoPlacement = {
  slot: TripoSlot;
  layer: StreetLayer | "buildings";
  x: number;
  y: number;
  z: number;
  dimensions: [number, number, number];
  yaw: number;
  up?: [number, number, number];
};

async function loadAsset(
  asset: Entry,
  folder: "studio" | "tripo" | "higgsfield",
): Promise<GLTF> {
  const [response, { GLTFLoader }] = await Promise.all([
    fetch("/realworld/" + folder + "/" + asset.file, {
      cache: "force-cache",
      signal: AbortSignal.timeout(12000),
    }),
    import("three/examples/jsm/loaders/GLTFLoader.js"),
  ]);
  if (!response.ok) throw Error("Street GLB could not load");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== asset.bytes) throw Error("Street GLB size changed");
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(bytes, "", resolve, reject);
  });
}

export async function loadTripo(slot: TripoSlot): Promise<GLTF> {
  const authored = studio.get(slot);
  if (authored && slot === "bench" && finishes.schema_version === 1) {
    const { bench } = finishes;
    if (
      /^cedar-bench-[a-f0-9]{20}\.glb$/.test(bench.file) &&
      bench.bytes > 0 &&
      bench.bytes <= 96 * 1024 &&
      bench.triangles === authored.triangles &&
      bench.primitives === authored.primitives
    )
      return loadAsset(bench, "higgsfield").catch(() =>
        loadAsset(authored, "studio"),
      );
  }
  if (authored) return loadAsset(authored, "studio");
  const asset = approved.get(slot);
  if (!asset) throw Error("Street asset is unavailable");
  return loadAsset(asset, "tripo");
}

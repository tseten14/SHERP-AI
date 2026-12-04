import catalog from "../../../public/realworld/tripo/catalog.json";
import recipes from "../../../public/realworld/tripo/recipes.json";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { StreetLayer } from "./street-inventory";

export type TripoSlot = keyof typeof recipes.assets;
type Entry = {
  file: string;
  bytes: number;
  triangles: number;
  primitives: number;
  feature_id?: string;
};

export const tripoRecipes = recipes.assets;
export const enhancedAssetsEnabled =
  process.env.NEXT_PUBLIC_REALWORLD_GENERATED_ASSETS !== "0";
const approved = new Map<string, Entry>();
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

export function tripoAsset(id: string) {
  return approved.get(id);
}

export function staticTripoSlot(kind: string) {
  if (
    kind === "stop" ||
    kind === "street_lamp" ||
    kind === "fire_hydrant" ||
    kind === "bench" ||
    kind === "bus_stop"
  )
    return tripoAsset(kind) ? kind : undefined;
}

export type TripoPlacement = {
  slot: TripoSlot;
  layer: StreetLayer | "buildings";
  x: number;
  y: number;
  z: number;
  dimensions: [number, number, number];
  yaw: number;
};

export async function loadTripo(slot: TripoSlot): Promise<GLTF> {
  const asset = tripoAsset(slot);
  if (!asset) throw Error("Street asset is unavailable");
  const [response, { GLTFLoader }] = await Promise.all([
    fetch("/realworld/tripo/" + asset.file, {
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

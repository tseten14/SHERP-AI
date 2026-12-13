import type { RenderMesh } from "./mesh-upload";
import type { SceneObject } from "./scene-object";

// The original wall buffers already carry the FNV seed in their depth bias.
// Reuse it to associate a wall with its inventory, including old offline packs.
export function stableNumber(s: string) {
  let n = 2166136261;
  for (let i = 0; i < s.length; i++)
    n = Math.imul(n ^ s.charCodeAt(i), 16777619);
  return (n >>> 0) / 4294967296;
}

export enum Style {
  Brick,
  Stone,
  Collegiate,
  Curtain,
  Deck,
  Siding,
  Apartment,
  Metal,
  Shop,
  Munger,
  Buff,
  Panel,
  Utility,
  Arcade,
}

type Building = Pick<SceneObject, "id" | "category" | "name" | "attributes">;

// These are visual interpretations, never evidence about a building's use.
export function buildingStyle(o: Building, seed = stableNumber(o.id)) {
  const material = o.attributes["building:material"]?.toLowerCase() ?? "";
  const use = o.attributes.building || o.category;
  if (o.id === "osm/way/382245086") return Style.Munger;
  if (
    o.id === "osm/way/97181956" ||
    use === "parking" ||
    /\b(parking\s+(structure|deck|garage)|(?:lot\s+\w+|thompson|glen|ann|catherine|pitcher|M\d+|P\d+)\s+structure)\b/i.test(
      o.name,
    )
  )
    return Style.Deck;
  if (
    o.id === "osm/way/249659008" ||
    o.id === "osm/way/372110885" ||
    /glass/.test(material)
  )
    return Style.Curtain;
  if (o.id === "osm/way/154203635" || o.id === "osm/way/99883661")
    return Style.Collegiate;
  if (
    /stone|granite|marble/.test(material) ||
    /^(church|chapel|cathedral|tower)$/.test(use)
  )
    return Style.Stone;
  if (/^(garage|garages|shed|carport|roof|hut|service)$/.test(use))
    return Style.Utility;
  if (
    /metal|sheet|steel/.test(material) ||
    /^(industrial|factory|hangar|warehouse)$/.test(use)
  )
    return Style.Metal;
  if (/wood|timber|vinyl|siding/.test(material)) return Style.Siding;
  if (/concrete|cement|panel/.test(material)) return Style.Panel;
  if (/brick/.test(material)) return Style.Brick;
  if (/^(house|detached|bungalow|semidetached_house)$/.test(use))
    return seed < 0.18 ? Style.Brick : Style.Siding;
  if (/^(university|school|college|dormitory)$/.test(use))
    return seed < 0.65 ? Style.Collegiate : Style.Buff;
  if (/^(office|commercial|construction|hotel)$/.test(use))
    return seed < 0.42 ? Style.Curtain : Style.Panel;
  if (/^(residential|apartments)$/.test(use))
    return seed < 0.65 ? Style.Apartment : Style.Buff;
  if (/^(retail|supermarket|kiosk)$/.test(use)) return Style.Shop;
  if (use === "yes" || use === "building") {
    const height = Number(o.attributes["Height (m)"]);
    if (height < 3.4) return Style.Utility;
    if (height > 21) return seed < 0.5 ? Style.Panel : Style.Curtain;
    if (height < 8 && seed < 0.29) return Style.Siding;
    if (seed < 0.21) return Style.Arcade;
    if (seed < 0.41) return Style.Buff;
    if (seed < 0.56) return Style.Panel;
    if (seed < 0.68) return Style.Apartment;
  }
  return Style.Brick;
}

export function facadeInventory(objects: SceneObject[]) {
  const styles = new Map<number, Style>();
  for (const o of objects) {
    if (o.group !== "buildings") continue;
    const seed = stableNumber(o.id);
    const style = buildingStyle(o, seed);
    for (const offset of [-1, 1])
      styles.set(Math.fround((offset + seed) * 1.6e-6), style);
  }
  return styles;
}

export type Front = {
  x: number;
  z: number;
  y: number;
  dx: number;
  dz: number;
  width: number;
  height: number;
  bays: number;
  floors: number;
  floorHeight: number;
  style: Style;
  flat: boolean;
};

const spacing = [
  2.86, 3.45, 2.65, 1.72, 6.4, 3.5, 3.3, 4.6, 3.55, 3.2, 3.1, 3.75, 4, 3.04,
];
const defaults: Partial<Record<RenderMesh["kind"], Style>> = {
  "walls-stone": Style.Stone,
  "walls-house": Style.Siding,
  "walls-civic": Style.Collegiate,
  "walls-munger": Style.Munger,
  "walls-urban": Style.Curtain,
  "walls-industrial": Style.Metal,
};

// Each wall starts at U=0. Consecutive triangle pairs also include subdivisions
// for slopes and roof samples. Fit across the entire wall, never each triangle.
export function fitFacades(
  mesh: RenderMesh,
  styles: Map<number, Style>,
  add: (face: Front) => void,
) {
  const { indices, positions: p, uvs: uv, depth } = mesh;
  const count = indices?.length ?? p.length / 3;
  const data = new Float32Array((4 * p.length) / 3);
  const at = (i: number) => (indices ? indices[i] : i);
  for (let begin = 0, end = 0; begin + 5 < count; begin = end) {
    const a = at(begin),
      t = at(begin + 2);
    const bias = depth[a];
    const style =
      mesh.kind === "walls-retail"
        ? Style.Shop
        : (styles.get(bias) ?? defaults[mesh.kind] ?? Style.Brick);
    let lo = uv[2 * t + 1],
      hi = lo;
    end = begin;
    do {
      const top = uv[2 * at(end + 4) + 1];
      lo = Math.min(lo, top);
      hi = Math.max(hi, top);
      end += 6;
    } while (end + 5 < count && uv[2 * at(end)] > 0 && depth[at(end)] === bias);
    const b = at(end - 5);
    const x = p[3 * a],
      z = p[3 * a + 2],
      vx = p[3 * b] - x,
      vz = p[3 * b + 2] - z;
    const width = Math.hypot(vx, vz);
    const span = uv[b * 2];
    const step =
      (p[3 * t + 1] - p[3 * a + 1]) / (uv[2 * t + 1] - uv[2 * a + 1]);
    if (!(span > 0 && width > 0 && step > 0 && Number.isFinite(step) && lo > 0))
      continue;
    const seed = bias * 625000 - Math.floor(bias * 625000);
    const pitch = spacing[style] * (0.91 + 0.18 * seed);
    const bays = width < 1.48 ? 0 : Math.max(1, Math.round(width / pitch));
    const flat = hi - lo < 0.035;
    const floors = Math.max(1, Math.round(lo));
    const scale = flat || style === Style.Deck ? floors / lo : 1;
    for (let k = begin; k < end; k++) {
      const i = at(k);
      data[4 * i] = (uv[2 * i] * bays) / span;
      data[4 * i + 1] = uv[2 * i + 1] * scale;
      data[4 * i + 2] = style;
      data[4 * i + 3] = bays ? lo * scale : 0;
    }
    if (bays && !mesh.detailKey && width >= 2 && step * lo >= 2.3) {
      add({
        x,
        z,
        y: p[3 * a + 1] - uv[2 * a + 1] * step,
        dx: vx / width,
        dz: vz / width,
        width,
        height: lo * step,
        bays,
        floors: flat || style === Style.Deck ? floors : Math.floor(lo),
        floorHeight: step / scale,
        style,
        flat,
      });
    }
  }
  return data;
}

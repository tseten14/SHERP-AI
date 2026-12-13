import type { Place } from "@/components/navigation/routes";
import { featureAnchor } from "./feature-anchor";
import { tagsOf, type Coord, type WorldFeature, type XY } from "./geo";

export const defaultRoutePlaces = [
  {
    // Thompson Street frontage, clear of the East Madison intersection.
    at: [-83.743153, 42.27467],
    name: "Munger Graduate Residences",
  },
  {
    at: [-83.73279, 42.27817],
    name: "Hadley Family Recreation & Well-Being Center",
  },
] satisfies [Place, Place];

export type PlaceKind =
  "building" | "landmark" | "food" | "cafe" | "shop" | "place" | "street";
export type ScenePlace = {
  id: string;
  recordId?: string;
  name: string;
  category: string;
  kind: PlaceKind;
  address: string;
  source: string;
  at: Coord;
  x: number;
  z: number;
  height: number;
  rank: number;
};

export const symbols: Record<PlaceKind, string> = {
  building: "▥",
  landmark: "◆",
  food: "♨",
  cafe: "☕",
  shop: "▣",
  place: "•",
  street: "",
};
const normalized = (name: string) =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function scenePlaces(
  rows: WorldFeature[],
  local: (coord: Coord) => XY,
  ground: (x: number, z: number) => number,
  radius: number,
) {
  const candidates: ScenePlace[] = [];
  for (const row of rows) {
    const p = row.properties,
      shape = row.geometry;
    if (!shape || !p.name?.trim()) continue;
    const tags = tagsOf(row);
    const kind = p.subclass ?? "place";
    const street =
      p.class === "ground" && p.drive && shape.type === "LineString";
    const building = p.class === "buildings";
    if (!street && !building && p.class !== "places" && p.class !== "heritage")
      continue;
    if (
      street &&
      !/^(primary|secondary|tertiary|residential|unclassified|living_street)/.test(
        kind,
      )
    )
      continue;
    const at = featureAnchor(shape);
    const [x, z] = local(at);
    if (Math.max(Math.abs(x), Math.abs(z)) > radius) continue;
    const landmark =
      /museum|theatre|attraction|monument|memorial|library|gallery|townhall|park|university|tower|historic/.test(
        kind,
      );
    const type: PlaceKind = street
      ? "street"
      : building
        ? "building"
        : landmark || p.class === "heritage"
          ? "landmark"
          : /^(cafe|coffee_shop)$/.test(kind)
            ? "cafe"
            : /restaurant|fast_food|bar|pub|ice_cream|food_court/.test(kind)
              ? "food"
              : "shop" in tags ||
                  /bakery|supermarket|clothes|books|convenience|mall|gift|retail|florist|hairdresser/.test(
                    kind,
                  )
                ? "shop"
                : "place";
    const address =
      tags["addr:street"] && tags["addr:housenumber"]
        ? tags["addr:housenumber"] + " " + tags["addr:street"]
        : "";
    candidates.push({
      id: [p.id ?? p.name, p.class, at.join(",")].join("/"),
      recordId: p.id,
      name: p.name.trim(),
      kind: type,
      category: kind.replaceAll("_", " "),
      address,
      source: p.source ?? "unknown",
      at,
      x,
      z,
      height:
        ground(x, z) +
        (building ? (Number(p.height_m) || 5) + 1.8 : street ? 0.9 : 2.6),
      rank:
        (street
          ? 32
          : building
            ? landmark
              ? 52
              : 36
            : landmark
              ? 50
              : type === "place"
                ? 14
                : 28) + (address ? 2 : 0),
    });
  }
  candidates.sort((a, b) => b.rank - a.rank);
  const groups = new Map<string, ScenePlace[]>();
  const placed = [];
  for (const item of candidates) {
    const key =
      (item.kind === "street" ? "street/" : "") + normalized(item.name);
    const same = groups.get(key) ?? [];
    const match = same.find((other) => {
      if (
        item.recordId &&
        item.recordId === other.recordId &&
        item.source === other.source
      )
        return true;
      if (
        (item.kind === "building") !== (other.kind === "building") &&
        (!item.address ||
          !other.address ||
          normalized(item.address) !== normalized(other.address))
      )
        return false;
      if (item.kind === "street")
        return Math.hypot(item.x - other.x, item.z - other.z) < 220;
      if (
        item.address &&
        other.address &&
        normalized(item.address) !== normalized(other.address)
      )
        return false;
      return Math.hypot(item.x - other.x, item.z - other.z) < 18;
    });
    if (match) {
      match.address ||= item.address;
      if (
        match.kind === "building" &&
        ["food", "cafe", "shop", "landmark"].includes(item.kind)
      ) {
        match.kind = item.kind;
        match.category = item.category;
      }
      continue;
    }
    same.push(item);
    groups.set(key, same);
    placed.push(item);
  }
  return placed;
}

export type ScreenPlace = {
  item: ScenePlace;
  x: number;
  y: number;
  distance: number;
};
type Rect = { l: number; t: number; r: number; b: number };

export const labelHalfHeight = 16;
export function labelHalfWidth(item: ScenePlace) {
  return Math.min(98, item.name.length * 3.65 + 15);
}

export function declutter(
  items: ScreenPlace[],
  width: number,
  height: number,
  limit: number,
  blocked: Rect[] = [],
  route: (XY | null)[] = [],
) {
  const occupied = [...blocked];
  const result: ScreenPlace[] = [];
  for (const label of items) {
    const half = labelHalfWidth(label.item);
    const box = {
      l: label.x - half,
      r: label.x + half,
      t: label.y - labelHalfHeight,
      b: label.y + labelHalfHeight,
    };
    if (box.l < 0 || box.t < 0 || box.r > width || box.b > height) continue;
    if (
      occupied.some(
        (r) => box.l < r.r && box.r > r.l && box.t < r.b && box.b > r.t,
      )
    )
      continue;
    if (
      route.some((to, i) => {
        const from = route[i - 1];
        return (
          !!from &&
          !!to &&
          Math.min(from[0], to[0]) < box.r &&
          Math.max(from[0], to[0]) > box.l &&
          Math.min(from[1], to[1]) < box.b &&
          Math.max(from[1], to[1]) > box.t
        );
      })
    )
      continue;
    result.push(label);
    occupied.push(box);
    if (result.length >= limit) break;
  }
  return result;
}

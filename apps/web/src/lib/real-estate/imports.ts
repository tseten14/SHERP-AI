import "server-only";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import {
  validId,
  type Listing,
  type Media,
  type MarketHistory,
  type Room,
  type Source,
  type Tour,
} from "@/features/real-estate/model";

type Transaction = {
  propertyId: string;
  month: string;
  price: number;
  source: Source;
};

type Import = {
  listings: Map<string, Listing>;
  media: Map<string, Media>;
  marketConnected: boolean;
  transactions: Transaction[];
};
const empty = (): Import => ({
  listings: new Map(),
  media: new Map(),
  marketConnected: false,
  transactions: [],
});
const safeText = (value: unknown, n: number) =>
  typeof value === "string" && value.trim().length <= n
    ? value.trim() || null
    : null;
const safeNumber = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max
    ? value
    : null;
const safeDate = (value: unknown) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value.slice(0, 10)
    ? value
    : null;
const image = (value: unknown) =>
  typeof value === "string" &&
  /^\/real-estate-media\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}\.(?:jpg|jpeg|png|webp)$/.test(
    value,
  )
    ? value
    : null;
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function source(value: unknown, authorized: unknown): Source | null {
  if (authorized !== true) return null;
  const p = object(value),
    name = safeText(p.name, 100),
    url = safeText(p.url, 600),
    retrievedAt = safeDate(p.retrievedAt),
    license = safeText(p.license, 240);
  if (!name || !url || !retrievedAt || !license) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) return null;
  } catch {
    return null;
  }
  return {
    name,
    url,
    retrievedAt,
    license,
    updatedAt: safeDate(p.updatedAt),
    verification: "Authorized import",
  };
}
function tourAssets(p: Record<string, unknown>): Tour {
  const rooms: Room[] = [],
    ids = new Set<string>();
  for (const raw of Array.isArray(p.rooms) ? p.rooms.slice(0, 24) : []) {
    const room = object(raw),
      id = safeText(room.id, 48),
      name = safeText(room.name, 100),
      url = image(room.image);
    if (
      !id ||
      !/^[a-z0-9_-]+$/i.test(id) ||
      ids.has(id) ||
      !name ||
      !url ||
      room.kind !== "photo"
    )
      continue;
    ids.add(id);
    const hotspots: NonNullable<Room["hotspots"]> = [];
    for (const raw of Array.isArray(room.hotspots)
      ? room.hotspots.slice(0, 12)
      : []) {
      const spot = object(raw),
        roomId = safeText(spot.room, 48),
        yaw = safeNumber(spot.yaw, -180, 180),
        pitch = safeNumber(spot.pitch, -85, 85);
      if (roomId && yaw !== null && pitch !== null)
        hotspots.push({ room: roomId, yaw, pitch });
    }
    rooms.push({
      id,
      name,
      image: url,
      panorama: room.panorama === true,
      description: safeText(room.description, 500) ?? undefined,
      hotspots,
    });
  }
  for (const room of rooms)
    room.hotspots = room.hotspots?.filter(
      (spot) => ids.has(spot.room) && spot.room !== room.id,
    );
  const floorPlan = image(p.floorPlan) ?? undefined;
  return { rooms, floorPlan };
}

function extract(value: unknown): Import {
  const root = object(value),
    result = empty();
  if (root.schemaVersion !== 1) return result;
  const markets = Array.isArray(root.listings)
    ? root.listings.slice(0, 10000)
    : [];
  for (const record of markets) {
    const p = object(record),
      s = source(p.source, p.authorized);
    if (
      !s ||
      !validId(p.propertyId) ||
      (p.kind !== "sale" && p.kind !== "rent") ||
      (p.status !== "active" && p.status !== "pending" && p.status !== "closed")
    )
      continue;
    if (result.listings.has(p.propertyId)) continue;
    result.listings.set(p.propertyId, {
      kind: p.kind,
      status: p.status,
      price: safeNumber(p.price, 1, 1e10),
      bedrooms: safeNumber(p.bedrooms, 0, 100),
      bathrooms: safeNumber(p.bathrooms, 0, 100),
      area: safeNumber(p.area, 1, 1e7),
      taxes: safeNumber(p.taxes, 0, 1e8),
      hoa: safeNumber(p.hoa, 0, 1e6),
      listedAt: safeDate(p.listedAt),
      source: s,
    });
  }
  result.marketConnected = result.listings.size > 0;
  const transactionIds = new Set<string>();
  for (const record of Array.isArray(root.transactions)
    ? root.transactions.slice(0, 40000)
    : []) {
    const item = object(record),
      provider = source(item.source, item.authorized);
    const eventId = safeText(item.id, 160),
      sold = safeDate(item.soldAt),
      price = safeNumber(item.price, 1, 1e10);
    if (
      !provider ||
      !eventId ||
      !sold ||
      price === null ||
      !validId(item.propertyId) ||
      item.kind !== "closed-sale" ||
      Date.parse(sold) >
        Date.parse(
          provider.retrievedAt.length === 10
            ? provider.retrievedAt + "T23:59:59.999Z"
            : provider.retrievedAt,
        )
    )
      continue;
    const identity = provider.url + "\0" + eventId;
    if (transactionIds.has(identity)) continue;
    transactionIds.add(identity);
    result.transactions.push({
      propertyId: item.propertyId,
      month: sold.slice(0, 7),
      price,
      source: provider,
    });
  }

  for (const record of Array.isArray(root.media)
    ? root.media.slice(0, 5000)
    : []) {
    const p = object(record),
      s = source(p.source, p.authorized);
    if (!s || !validId(p.propertyId) || result.media.has(p.propertyId))
      continue;
    const photos: Media["photos"] = [];
    for (const raw of Array.isArray(p.photos) ? p.photos.slice(0, 24) : []) {
      const photo = object(raw),
        url = image(photo.url),
        caption = safeText(photo.caption, 160);
      if (
        url &&
        caption &&
        (photo.kind === "photo" || photo.kind === "concept")
      )
        photos.push({ url, caption, kind: photo.kind });
    }
    const videos: NonNullable<Media["videos"]> = [];
    for (const raw of Array.isArray(p.videos) ? p.videos.slice(0, 8) : []) {
      const video = object(raw),
        caption = safeText(video.caption, 160);
      if (
        caption &&
        (video.kind === "exterior" || video.kind === "interior") &&
        typeof video.url === "string" &&
        /^\/real-estate-media\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}\.(?:mp4|webm)$/.test(
          video.url,
        )
      )
        videos.push({ url: video.url, kind: video.kind, caption });
    }
    const tour = tourAssets(p);
    const units: Media["units"] = [];
    const seen = new Set<string>();
    for (const value of Array.isArray(p.units) ? p.units.slice(0, 16) : []) {
      const unit = object(value);
      const id = safeText(unit.id, 48);
      const name = safeText(unit.name, 100);
      if (!id || !/^[a-z0-9_-]+$/i.test(id) || !name || seen.has(id)) continue;
      const assets = tourAssets(unit);
      if (!assets.floorPlan && !assets.rooms.length) continue;
      seen.add(id);
      units.push({
        id,
        name,
        floor: safeText(unit.floor, 32) ?? undefined,
        ...assets,
      });
    }
    if (
      videos.length ||
      photos.length ||
      tour.rooms.length ||
      tour.floorPlan ||
      units.length
    )
      result.media.set(p.propertyId, {
        photos,
        videos,
        allowVisualization: p.allowVisualization === true,
        ...tour,
        units,
        source: s,
      });
  }
  return result;
}
let saved: { path: string; modified: number; value: Import } | undefined;
export async function imports() {
  const path = process.env.SHERPAI_REAL_ESTATE_IMPORT;
  if (!path || !isAbsolute(path)) return empty();
  try {
    const file = await stat(path);
    if (!file.isFile() || file.size > 10_000_000) return empty();
    if (saved?.path === path && saved.modified === file.mtimeMs)
      return saved.value;
    const value = extract(JSON.parse(await readFile(path, "utf8")));
    saved = { path, modified: file.mtimeMs, value };
    return value;
  } catch {
    return empty();
  }
}

// "connected" describes the whole transaction feed. An area with no matching
// sales can still have a connected feed. Leave unsampled months out of medians.
export async function historyFor(ids: Set<string>): Promise<MarketHistory> {
  const { transactions } = await imports();
  const prices = new Map<string, number[]>();
  const sources = new Map<string, Source>();
  let samples = 0;
  for (const sale of transactions) {
    if (!ids.has(sale.propertyId)) continue;
    const existing = prices.get(sale.month);
    if (existing) existing.push(sale.price);
    else prices.set(sale.month, [sale.price]);
    sources.set(sale.source.url, sale.source);
    samples++;
  }
  const months = [...prices.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, amounts]) => {
      amounts.sort((a, b) => a - b);
      const middle = Math.floor(amounts.length / 2);
      const median =
        amounts.length % 2
          ? amounts[middle]
          : (amounts[middle - 1] + amounts[middle]) / 2;
      return { month, sales: amounts.length, median };
    });
  return {
    connected: transactions.length > 0,
    samples,
    months,
    sources: [...sources.values()],
  };
}

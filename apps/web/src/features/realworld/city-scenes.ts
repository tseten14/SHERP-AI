import { coverage } from "./offline-network";
import { clamp, type Coord } from "./geo";
import type { World } from "./world.worker";

// Revision covers both the source archive and generated mesh/layout format.
// Bump for any geometry, inventory, terrain or collision format change.
const revision = "47367b58ca079b91-scene1";
const side = 20;
export const cells = side * side;
const [west, south, east, north] = coverage;
const dx = (east - west) / side,
  dy = (north - south) / side;
export function cellAt([lon, lat]: Coord) {
  return (
    clamp(Math.floor((lon - west) / dx), 0, side - 1) +
    side * clamp(Math.floor((lat - south) / dy), 0, side - 1)
  );
}
export function cellCenter(id: number): Coord {
  return [
    west + ((id % side) + 0.5) * dx,
    south + (Math.floor(id / side) + 0.5) * dy,
  ];
}

let connection: Promise<IDBDatabase> | undefined;
function database() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("sherpai-driving-scenes", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("windows");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}
async function record<T>(key: string, data?: T): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "windows",
      data === undefined ? "readonly" : "readwrite",
    );
    const store = tx.objectStore("windows");
    const request = data === undefined ? store.get(key) : store.put(data, key);
    tx.oncomplete = () => resolve(data ?? request.result);
    tx.onabort = () => reject(tx.error);
  });
}
type Index = { size: number; digest: string; truncated: boolean };
type Entry = { world: World; index: Index };
const key = (id: number) => revision + "/" + id;
async function fingerprint(world: World): Promise<Index> {
  const buffers = [
    world.grid.heights,
    ...world.meshes.flatMap((m) => [
      m.positions,
      m.uvs,
      m.normals,
      m.depth,
      m.colors,
      ...(m.indices ? [m.indices] : []),
    ]),
  ];
  const size = buffers.reduce((n, b) => n + b.byteLength, 0);
  const packed = new Uint8Array(size);
  let offset = 0;
  for (const b of buffers) {
    packed.set(new Uint8Array(b.buffer, b.byteOffset, b.byteLength), offset);
    offset += b.byteLength;
  }
  const digest = await crypto.subtle.digest("SHA-256", packed);
  return {
    size,
    digest: Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join(""),
    truncated: world.truncated,
  };
}
async function valid(id: number, entry: Entry) {
  const { world, index } = entry;
  return (
    world.radius === 1000 &&
    cellAt(world.center) === id &&
    world.source === "ann-arbor-archive" &&
    world.trafficLayout &&
    world.barriers &&
    (await fingerprint(world)).digest === index.digest
  );
}
export async function stage(id: number, world: World) {
  const index = await fingerprint(world);
  await record(key(id), { world, index });
  return index;
}
export async function resume(id: number) {
  const item = await record<Entry>(key(id));
  if (item && (await valid(id, item).catch(() => false))) return item.index;
}
export async function activate(rows: Index[]) {
  if (rows.length !== cells) throw Error("City preparation incomplete.");
  await record(revision, rows);
}
export async function hasPreparedIndex() {
  const list = await record<Index[]>(revision);
  return (
    list?.length === cells &&
    list.every((row) => row?.size > 0 && row.digest?.length === 64)
  );
}
export async function readScene(center: Coord) {
  const id = cellAt(center);
  const list = await record<Index[]>(revision);
  if (list?.length === cells) {
    const item = await record<Entry>(key(id));
    if (
      item &&
      item.index?.digest === list[id]?.digest &&
      (await valid(id, item).catch(() => false))
    )
      return item.world;
  }
  throw Error(
    "Prepared area unavailable. Rebuild city scenes or use local streaming.",
  );
}

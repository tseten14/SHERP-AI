import { coverage } from "./offline-network";
import { clamp, type Coord } from "./geo";
import type { World } from "./world.worker";

// Revision covers both the source archive and generated mesh/layout format.
// Bump for any geometry, inventory, terrain or collision format change.
const revision = "47367b58ca079b91-scene1";
const side = 20;
const cells = side * side;
const [west, south, east, north] = coverage;
const dx = (east - west) / side,
  dy = (north - south) / side;
export function cellAt([lon, lat]: Coord) {
  return (
    clamp(Math.floor((lon - west) / dx), 0, side - 1) +
    side * clamp(Math.floor((lat - south) / dy), 0, side - 1)
  );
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
async function record<T>(key: string): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("windows", "readonly");
    const request = tx.objectStore("windows").get(key);
    tx.oncomplete = () => resolve(request.result);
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
    "This older scene is missing. Switch to Online, then select Ann Arbor Offline.",
  );
}

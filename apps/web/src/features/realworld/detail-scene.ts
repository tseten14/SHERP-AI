import { frame, type Coord } from "./geo";
import { defaultRoutePlaces } from "./places";
import type { World } from "./world.worker";

export const detailRadius = 2000;
export const detailCenter = defaultRoutePlaces[0].at;
export const detailFile = "ann-arbor-reality-plus-2km.scene.gz";
export const detailEndpoint = "/api/realworld/offline?detail";
const revision = "47367b58ca079b91-detail2";
const arrays = { Float32Array, Uint16Array, Uint32Array };
const projection = frame(detailCenter);

function validGeometry(world: World) {
  if (
    world.grid.size !== detailRadius ||
    !(world.grid.heights instanceof Float32Array) ||
    world.grid.heights.length !== (world.grid.steps + 1) ** 2 ||
    !world.grid.heights.every(Number.isFinite)
  )
    return false;
  return world.meshes.every((mesh) => {
    const vertices = mesh.positions.length / 3;
    return (
      Number.isInteger(vertices) &&
      vertices > 0 &&
      mesh.normals.length === mesh.positions.length &&
      mesh.colors.length === mesh.positions.length &&
      (!mesh.uvs.length || mesh.uvs.length === vertices * 2) &&
      (!mesh.depth.length || mesh.depth.length === vertices) &&
      mesh.bounds.every(Number.isFinite) &&
      (!mesh.indices ||
        (mesh.indices.length % 3 === 0 &&
          mesh.indices.every((index) => index < vertices)))
    );
  });
}

export function insideDetail(at: Coord) {
  const [x, z] = projection.toLocal(at);
  return Math.max(Math.abs(x), Math.abs(z)) <= detailRadius - 40;
}

export async function encodeDetail(world: World) {
  const buffers: BlobPart[] = [];
  let offset = 0;
  const data = JSON.stringify({ revision, world }, (_key, value: unknown) => {
    if (value instanceof Map) return { entries: [...value], collection: "map" };
    if (value instanceof Set) return { entries: [...value], collection: "set" };
    if (
      !(value instanceof Float32Array) &&
      !(value instanceof Uint16Array) &&
      !(value instanceof Uint32Array)
    )
      return value;
    const marker = {
      array: value.constructor.name,
      offset,
      length: value.byteLength,
    };
    buffers.push(
      new Uint8Array(
        value.buffer as ArrayBuffer,
        value.byteOffset,
        value.byteLength,
      ),
    );
    offset += value.byteLength;
    return marker;
  });
  const metadata = new TextEncoder().encode(data);
  const header = new ArrayBuffer(4);
  new DataView(header).setUint32(0, metadata.length);
  return new Response(
    new Blob([header, metadata, ...buffers])
      .stream()
      .pipeThrough(new CompressionStream("gzip")),
  ).blob();
}

export async function decodeDetail(file: Blob) {
  const buffer = await new Response(
    file.stream().pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  const size = new DataView(buffer).getUint32(0);
  const payload = 4 + size;
  if (payload > buffer.byteLength) throw Error("Incomplete scene metadata.");
  const { revision: version, world } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 4, size)),
    (_key, value) => {
      if (value?.collection === "map") return new Map(value.entries);
      if (value?.collection === "set") return new Set(value.entries);
      if (!value || !Object.hasOwn(arrays, value.array)) return value;
      const start = payload + value.offset;
      const end = start + value.length;
      if (start < payload || end > buffer.byteLength || end < start)
        throw Error("Incomplete scene geometry.");
      const ArrayType = arrays[value.array as keyof typeof arrays];
      return new ArrayType(buffer.slice(start, end));
    },
  ) as { revision: string; world: World };
  if (
    version !== revision ||
    world.radius !== detailRadius ||
    world.center.some((value, index) => value !== detailCenter[index]) ||
    !world.meshes.length ||
    !(world.trafficLayout?.outgoing instanceof Map) ||
    !Number.isFinite(world.originElevation) ||
    world.truncated ||
    !validGeometry(world)
  )
    throw Error("The 2 km scene is incomplete or from another version.");
  return world;
}

export async function detailCache() {
  return caches.open("sherpai-driving-" + revision);
}

export async function readDetail() {
  const cache = await detailCache().catch(() => undefined);
  const local = await cache?.match(detailEndpoint).catch(() => undefined);
  if (local) {
    try {
      return await decodeDetail(await local.blob());
    } catch {
      await cache?.delete(detailEndpoint).catch(() => {});
    }
  }
  try {
    const file = await fetch(detailEndpoint);
    if (file.ok) return await decodeDetail(await file.blob());
  } catch {
    /* A damaged or older laptop copy can be replaced from the source panel. */
  }
  throw Error("The saved 2 km scene is missing or needs an update.");
}

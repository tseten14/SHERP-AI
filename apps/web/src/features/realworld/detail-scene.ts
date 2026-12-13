import { frame, type Coord, type Radius } from "./geo";
import { defaultRoutePlaces } from "./places";
import type { World } from "./world.worker";

export const detailRadius = 2000;
export const detailRadii = [detailRadius, 5000] as const;
export type DetailRadius = (typeof detailRadii)[number];
export function isDetailRadius(radius: number): radius is DetailRadius {
  return detailRadii.some((value) => value === radius);
}
export const detailCenter = defaultRoutePlaces[0].at;
export function detailFile(radius: DetailRadius) {
  return `ann-arbor-reality-plus-${radius / 1000}km.scene.gz`;
}
export const detailEndpoint = "/api/realworld/offline?detail";
// Keep the original URL so existing 2 km caches still work.
export function detailUrl(radius: DetailRadius) {
  return radius === detailRadius
    ? detailEndpoint
    : detailEndpoint + "&radius=" + radius;
}
// The original scene format predates the explicit archive field. Its cache
// key is also used when restoring crossing controls from older downloads.
const legacyArchive = "47367b58ca079b91297e2db258665e85b125cea396f90f8da69bcc9d2ccd380d";
const revision = legacyArchive.slice(0, 16) + "-detail2";
export const detailCacheName = "sherpai-driving-" + revision;
export { revision as detailRevision };
const arrays = { Float32Array, Uint16Array, Uint32Array };
const projection = frame(detailCenter);
// Bound allocations before decoding untrusted sizes. The 5 km release uses
// 441 MiB of metadata and 728 MiB of geometry. Keep smaller pack limits intact.
const limits = {
  2000: { metadata: 256, geometry: 512 },
  5000: { metadata: 480, geometry: 896 },
} as const;
const MiB = 1024 ** 2;

function validGeometry(world: World) {
  if (
    world.grid.size !== world.radius ||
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

export function insideDetail(at: Coord, radius: Radius = detailRadius) {
  const [x, z] = projection.toLocal(at);
  return Math.max(Math.abs(x), Math.abs(z)) <= radius - 40;
}

// WebKit can fail to stream a large multipart Blob. Pack on demand into
// bounded chunks, preserving the byte offsets of even empty mesh attributes.
function sceneBytes(parts: Uint8Array<ArrayBuffer>[]) {
  let index = 0,
    offset = 0;
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const chunk = new Uint8Array(256 * 1024);
      let used = 0;
      while (index < parts.length && used < chunk.length) {
        const part = parts[index];
        const n = Math.min(part.length - offset, chunk.length - used);
        chunk.set(part.subarray(offset, offset + n), used);
        used += n;
        offset += n;
        if (offset === part.length) {
          index++;
          offset = 0;
        }
      }
      if (used) controller.enqueue(chunk.subarray(0, used));
      if (index === parts.length) controller.close();
    },
  });
}

export async function encodeDetail(world: World, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const buffers: Uint8Array<ArrayBuffer>[] = [];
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
  const bytes = sceneBytes([new Uint8Array(header), metadata, ...buffers]);
  return new Response(
    bytes.pipeThrough(new CompressionStream("gzip"), { signal }),
  ).blob();
}

function decodeMetadata(bytes: Uint8Array, radius: DetailRadius, archive?: string) {
  const targets: Uint8Array[] = [];
  let offset = 0;
  const { revision: version, world } = JSON.parse(
    new TextDecoder().decode(bytes),
  ) as { revision: string; world: World };
  if (
    version !== revision ||
    world.radius !== radius ||
    world.grid.size !== radius ||
    (archive && (world.offlineArchiveSha256 ?? legacyArchive) !== archive)
  )
    throw Error(
      `The saved scene does not match the requested ${radius / 1000} km release.`,
    );

  // Parsing without a reviver keeps primitives on the native parser's fast path.
  // Restore the format's object markers in serialized order.
  function restore(value: object): unknown {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const entry: unknown = value[i];
        if (entry && typeof entry === "object") value[i] = restore(entry);
      }
      return value;
    }
    const marker = value as Record<string, unknown>;
    if (
      typeof marker.array === "string" &&
      Object.hasOwn(arrays, marker.array)
    ) {
      const ArrayType = arrays[marker.array as keyof typeof arrays];
      const width = ArrayType.BYTES_PER_ELEMENT;
      const length = marker.length;
      if (
        marker.offset !== offset ||
        typeof length !== "number" ||
        !Number.isSafeInteger(length) ||
        length < 0 ||
        length % width !== 0 ||
        offset + length > limits[radius].geometry * MiB
      )
        throw Error("Incomplete scene geometry.");
      offset += length;
      const array = new ArrayType(length / width);
      if (length) targets.push(new Uint8Array(array.buffer));
      return array;
    }
    for (const key of Object.keys(marker)) {
      const entry = marker[key];
      if (entry && typeof entry === "object") marker[key] = restore(entry);
    }
    if (marker.collection === "map")
      return new Map(marker.entries as [unknown, unknown][]);
    if (marker.collection === "set")
      return new Set(marker.entries as unknown[]);
    return marker;
  }

  return { world: restore(world) as World, targets };
}

async function decodeDetailStream(
  stream: ReadableStream<BufferSource>,
  radius: DetailRadius,
  signal?: AbortSignal,
  archive?: string,
) {
  signal?.throwIfAborted();
  const reader = stream
    .pipeThrough(new DecompressionStream("gzip"), { signal })
    .getReader();
  let chunk: Uint8Array | undefined;
  let cursor = 0;
  async function copy(target: Uint8Array, problem: string) {
    let written = 0;
    while (written < target.length) {
      if (!chunk || cursor === chunk.length) {
        const next = await reader.read();
        if (next.done) throw Error(problem);
        chunk = next.value;
        cursor = 0;
      }
      const length = Math.min(target.length - written, chunk.length - cursor);
      target.set(chunk.subarray(cursor, cursor + length), written);
      written += length;
      cursor += length;
    }
  }

  try {
    const header = new Uint8Array(4);
    await copy(header, "Incomplete scene metadata.");
    const size = new DataView(header.buffer).getUint32(0);
    if (size > limits[radius].metadata * MiB)
      throw Error("Scene metadata is too large.");
    const metadata = new Uint8Array(size);
    await copy(metadata, "Incomplete scene metadata.");
    const { world, targets } = decodeMetadata(metadata, radius, archive);

    // Fill the original layout's buffers directly. Each remains individually
    // transferable to the renderer without making another scene-sized copy.
    for (const target of targets)
      await copy(target, "Incomplete scene geometry.");
    // Reaching EOF also lets the gzip decoder validate its checksum.
    for (;;) {
      if (chunk && cursor < chunk.length)
        throw Error("Unexpected data after scene geometry.");
      const next = await reader.read();
      if (next.done) break;
      chunk = next.value;
      cursor = 0;
    }
    if (
      world.center.length !== detailCenter.length ||
      world.center.some((value, index) => value !== detailCenter[index]) ||
      !world.meshes.length ||
      !(world.trafficLayout?.outgoing instanceof Map) ||
      !Number.isFinite(world.originElevation) ||
      world.truncated ||
      !validGeometry(world)
    )
      throw Error(
        `The ${radius / 1000} km scene is incomplete or from another version.`,
      );
    return world;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function decodeDetail(
  file: Blob,
  signal?: AbortSignal,
  radius: DetailRadius = detailRadius,
  archive?: string,
) {
  return decodeDetailStream(file.stream(), radius, signal, archive);
}

export async function detailCache() {
  return caches.open(detailCacheName);
}

export async function readDetail(radius: DetailRadius, signal?: AbortSignal) {
  const endpoint = detailUrl(radius);
  signal?.throwIfAborted();
  // Prefer a newly installed laptop scene over an earlier browser build.
  // A missing file still supplies the current street archive revision.
  let archive: string | undefined;
  try {
    const file = await fetch(endpoint, { signal });
    archive = file.headers.get("X-Driving-Archive") ?? undefined;
    if (file.ok && file.body)
      return await decodeDetailStream(file.body, radius, signal, archive);
  } catch {
    signal?.throwIfAborted();
  }
  const cache = await detailCache().catch(() => undefined);
  const local = await cache?.match(endpoint).catch(() => undefined);
  if (local?.body) {
    try {
      return await decodeDetailStream(local.body, radius, signal, archive);
    } catch {
      signal?.throwIfAborted();
      await cache?.delete(endpoint).catch(() => {});
    }
  }
  throw Error(
    `The saved ${radius / 1000} km scene is missing or needs an update.`,
  );
}

import { BufferAttribute, BufferGeometry } from "three";
import type { MeshData } from "./geometry";

export type RenderMesh = MeshData & {
  normals: Float32Array;
  bounds: [x: number, y: number, z: number, radius: number];
  indices?: Uint16Array | Uint32Array;
};

// As in World Simulation, weld only vertices with identical attributes. Keeping
// the original normals, UVs and depth preserves hard edges and material seams.
export function prepareRenderMesh(mesh: MeshData): RenderMesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const { center, radius } = geometry.boundingSphere!;
  const normals = geometry.attributes.normal.array as Float32Array;
  const base: RenderMesh = {
    ...mesh,
    normals,
    bounds: [center.x, center.y, center.z, radius],
  };
  const count = mesh.positions.length / 3;
  if (count < 96) return base;

  const attributes = [
    mesh.positions,
    mesh.colors,
    normals,
    mesh.uvs,
    mesh.depth,
  ];
  const sizes = attributes.map((array) => array.length / count);
  if (sizes.some((size) => !Number.isInteger(size))) return base;
  const views = attributes.map(
    (array) => new Uint32Array(array.buffer, array.byteOffset, array.length),
  );
  let capacity = 1;
  while (capacity < count * 2) capacity *= 2;
  const mask = capacity - 1;
  const table = new Uint32Array(capacity);
  const source = new Uint32Array(count);
  const indices = new Uint32Array(count);
  let unique = 0;
  function sameVertex(a: number, b: number) {
    for (let attribute = 0; attribute < views.length; attribute++) {
      const size = sizes[attribute];
      const values = views[attribute];
      for (let k = 0; k < size; k++)
        if (values[a * size + k] !== values[b * size + k]) return false;
    }
    return true;
  }
  for (let vertex = 0; vertex < count; vertex++) {
    let hash = 2166136261;
    for (let attribute = 0; attribute < views.length; attribute++) {
      const size = sizes[attribute];
      const values = views[attribute];
      for (let k = 0; k < size; k++)
        hash = Math.imul(hash ^ values[vertex * size + k], 16777619);
    }
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (table[slot] && !sameVertex(vertex, source[table[slot] - 1]))
      slot = (slot + 1) & mask;
    if (!table[slot]) {
      source[unique] = vertex;
      table[slot] = ++unique;
    }
    indices[vertex] = table[slot] - 1;
  }

  const stride = sizes.reduce((sum, size) => sum + size, 0) * 4;
  // WebGL 2 reserves the highest index for primitive restart.
  const Index = unique <= 65_535 ? Uint16Array : Uint32Array;
  if (unique * stride + count * Index.BYTES_PER_ELEMENT >= count * stride)
    return base;
  const [positions, colors, packedNormals, uvs, depth] = attributes.map(
    (values, attribute) => {
      const size = sizes[attribute];
      const packed = new Float32Array(unique * size);
      for (let i = 0; i < unique; i++)
        for (let k = 0; k < size; k++)
          packed[i * size + k] = values[source[i] * size + k];
      return packed;
    },
  );
  return {
    ...base,
    positions,
    colors,
    normals: packedNormals,
    uvs,
    depth,
    indices: new Index(indices),
  };
}

// Preserve independent layer toggles, asset replacements and transparent sorting.
// In large saved scenes group neighboring 180 m tiles before transfer.
// Keep long features separate so they retain their own frustum tests.
export function batchStaticMeshes(meshes: RenderMesh[], saved = false): RenderMesh[] {
  const span = saved ? 540 : 400;
  const maxVertices = saved ? 24_000 : 1800;
  const cells = new Map<string, RenderMesh[]>();
  const output: RenderMesh[] = [];
  for (const mesh of meshes) {
    const [x, , z, radius] = mesh.bounds;
    if (
      mesh.detailKey ||
      mesh.kind === "water" ||
      mesh.kind.startsWith("landmark") ||
      mesh.positions.length > 3 * maxVertices ||
      radius > 190
    ) {
      output.push(mesh);
      continue;
    }
    const key = [
      mesh.kind,
      Math.floor(x / span),
      Math.floor(z / span),
      !!mesh.uvs.length,
      !!mesh.depth.length,
    ].join("/");
    let batch = cells.get(key);
    if (!batch) cells.set(key, (batch = []));
    batch.push(mesh);
  }
  for (const batch of cells.values()) {
    output.push(batch.length === 1 ? batch[0] : joinMeshes(batch));
  }
  return output;
}

function joinMeshes(batch: RenderMesh[]): RenderMesh {
  const count = batch.reduce((sum, mesh) => sum + mesh.positions.length / 3, 0);
  const Index = count <= 65535 ? Uint16Array : Uint32Array;
  const indices = new Index(
    batch.reduce(
      (sum, mesh) => sum + (mesh.indices?.length ?? mesh.positions.length / 3),
      0,
    ),
  );
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(batch[0].uvs.length ? count * 2 : 0);
  const depth = new Float32Array(batch[0].depth.length ? count : 0);
  let vertex = 0,
    index = 0;
  for (const mesh of batch) {
    positions.set(mesh.positions, vertex * 3);
    colors.set(mesh.colors, vertex * 3);
    normals.set(mesh.normals, vertex * 3);
    if (uvs.length) uvs.set(mesh.uvs, vertex * 2);
    if (depth.length) depth.set(mesh.depth, vertex);
    const size = mesh.positions.length / 3;
    if (mesh.indices) {
      for (const i of mesh.indices) indices[index++] = vertex + i;
    } else {
      for (let i = 0; i < size; i++) indices[index++] = vertex + i;
    }
    vertex += size;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.computeBoundingSphere();
  const { center, radius } = geometry.boundingSphere!;
  return {
    kind: batch[0].kind,
    positions,
    colors,
    normals,
    uvs,
    depth,
    indices,
    bounds: [center.x, center.y, center.z, radius],
  };
}

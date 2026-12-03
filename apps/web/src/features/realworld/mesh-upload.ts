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

  const attributes = [mesh.positions, mesh.colors, normals, mesh.uvs, mesh.depth];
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

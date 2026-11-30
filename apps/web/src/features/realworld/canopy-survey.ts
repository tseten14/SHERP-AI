import { Physics } from "./physics";
import type { Collider } from "./geometry";
import type { captureWindow } from "./capture-coverage";

export type CanopyJob = {
  window: ReturnType<typeof captureWindow>;
  trees: [x: number, z: number, height: number, base: number][];
  buildings: Collider[];
};
export type CanopyMesh = {
  positions: Float32Array;
  colors: Uint8Array;
  anchors: Uint32Array;
  dimensions: Float32Array;
};

export function reconstructCanopy(
  bytes: ArrayBuffer,
  { window, trees, buildings }: CanopyJob,
): CanopyMesh {
  if (bytes.byteLength % 9 !== 0) throw Error("Incomplete survey return");
  const buckets = new Map<number, number[]>();
  // The crop occupies less than a kilometre; hashing x and z in the crop frame
  // makes bucket keys independent of a moving simulator origin.
  const key = (i: number, j: number) => j * 2048 + i;
  for (let i = 0; i < trees.length; i++) {
    const [x, z] = trees[i];
    if (
      x < window.x - 7 ||
      z < window.z - 7 ||
      x > window.x + window.width + 7 ||
      z > window.z + window.depth + 7
    )
      continue;
    const id = key(
      Math.floor((x - window.x) / 8),
      Math.floor((z - window.z) / 8),
    );
    const list = buckets.get(id);
    if (list) list.push(i);
    else buckets.set(id, [i]);
  }
  const geometry = new Physics(buildings);
  const input = new DataView(bytes);
  const count = bytes.byteLength / 9;
  const owners = new Int32Array(count).fill(-1);
  const widths = new Float32Array(trees.length);
  const support = new Uint32Array(trees.length);
  const roofMin = new Float32Array(trees.length).fill(Infinity);
  const roofMax = new Float32Array(trees.length);
  for (let n = 0; n < count; n++) {
    const offset = n * 9;
    const x = window.x + (input.getUint16(offset, true) / 65535) * window.width;
    const z =
      window.z + (input.getUint16(offset + 2, true) / 65535) * window.depth;
    const column = Math.floor((x - window.x) / 8),
      row = Math.floor((z - window.z) / 8);
    let match = -1,
      best = Infinity;
    for (let j = row - 1; j <= row + 1; j++)
      for (let i = column - 1; i <= column + 1; i++) {
        const candidates = buckets.get(key(i, j));
        if (!candidates) continue;
        for (const id of candidates) {
          const [tx, tz, h] = trees[id];
          const d = (x - tx) ** 2 + (z - tz) ** 2;
          if (d < Math.min(7, Math.max(3.2, h * 0.55)) ** 2 && d < best) {
            best = d;
            match = id;
          }
        }
      }
    if (match < 0 || geometry.blocked(x, z, -Infinity, Infinity, 0)) continue;
    const h = input.getUint16(offset + 4, true) / 100;
    widths[match] = Math.max(widths[match], 2 * Math.sqrt(best));
    owners[n] = match;
    support[match]++;
    roofMin[match] = Math.min(roofMin[match], h);
    roofMax[match] = Math.max(roofMax[match], h);
  }
  const anchors: number[] = [];
  let total = 0;
  for (let i = 0; i < support.length; i++) {
    if (support[i] >= 24 && roofMax[i] - roofMin[i] > 1.8) {
      anchors.push(i);
      total += support[i];
    } else support[i] = 0;
  }
  const positions = new Float32Array(total * 3),
    colors = new Uint8Array(total * 3);
  let written = 0;
  for (let n = 0; n < count; n++) {
    const id = owners[n];
    if (id < 0 || !support[id]) continue;
    const offset = n * 9,
      p = written++ * 3;
    positions[p] =
      window.x + (input.getUint16(offset, true) / 65535) * window.width;
    positions[p + 1] = trees[id][3] + input.getUint16(offset + 4, true) / 100;
    positions[p + 2] =
      window.z + (input.getUint16(offset + 2, true) / 65535) * window.depth;
    // Vertically modulate the airborne photograph to approximate self-shadow.
    const h =
      (positions[p + 1] - trees[id][3] - roofMin[id]) /
      (roofMax[id] - roofMin[id]);
    const shade = 0.62 + 0.38 * h;
    for (let ch = 0; ch < 3; ch++) {
      const s = input.getUint8(offset + 6 + ch) / 255;
      const linear = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      colors[p + ch] = Math.round(255 * shade * linear);
    }
  }
  const dimensions = Float32Array.from(
    anchors.flatMap((i) => [roofMax[i], widths[i]]),
  );
  return { positions, colors, anchors: Uint32Array.from(anchors), dimensions };
}

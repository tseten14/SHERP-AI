import snapshot from "./directional-lanes.json";

// OpenStreetMap contributors, ODbL. See docs/realworld-driving/dec15.md.
// [way version, start lon/lat, end lon/lat, forward lanes, total lanes].
// Never apply a historical direction split to a reversed or edited way.
const ways: Record<string, number[]> = snapshot;
export function mappedSplit(
  id: string | undefined,
  line: number[][],
  total: number,
) {
  if (!id?.startsWith("osm/way/") || line.length < 2) return;
  const row = ways[id.slice(8)];
  if (!row || row[6] !== total) return;
  const a = line[0],
    b = line[line.length - 1];
  if (
    Math.abs(a[0] - row[1]) + Math.abs(a[1] - row[2]) > 1e-6 ||
    Math.abs(b[0] - row[3]) + Math.abs(b[1] - row[4]) > 1e-6
  )
    return;
  return row[5];
}

function count(value: string | undefined) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 12 ? n : undefined;
}

// Normalize once, before producing the lane paint and the traffic graph.
// Only infer the opposite direction when every lane belongs to one side.
export function directionalLanes(
  tags: Record<string, string>,
  total: number | undefined,
  twoWay: boolean,
  id: string | undefined,
  line: number[][],
) {
  const forward = count(tags["lanes:forward"]);
  const backward = count(tags["lanes:backward"]);
  if (!twoWay || !total || Number(tags["lanes:both_ways"] ?? 0) !== 0)
    return { forward, backward };

  if (tags["lanes:forward"] == null && tags["lanes:backward"] == null) {
    const split = mappedSplit(id, line, total);
    return { forward: split, backward: split && total - split };
  }
  if (
    (forward && forward >= total) ||
    (backward && backward >= total) ||
    (forward && backward && forward + backward !== total)
  )
    return { forward: undefined, backward: undefined };
  return {
    forward: forward ?? (backward && total - backward),
    backward: backward ?? (forward && total - forward),
  };
}

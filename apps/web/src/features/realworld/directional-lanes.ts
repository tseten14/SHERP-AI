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

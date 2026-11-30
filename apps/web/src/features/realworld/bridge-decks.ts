import survey from "./bridge-surveys.json";
import { clamp, type Coord, type XY } from "./geo";
import { closest } from "./physics";

type Profile = { points: number[][]; anchors: number[][] };
const profiles: Record<string, Profile> = survey.profiles;
export function supportedDeckWidth(
  id: string | undefined,
  carriageway: number,
) {
  const entry = id && survey.profiles[id as keyof typeof survey.profiles];
  return Math.max(carriageway, entry ? entry.supportedWidthM : 0);
}

export function bridgeDeck(
  id: string | undefined,
  project: (at: Coord) => XY,
  floor: (x: number, z: number) => number,
  radius: number,
  road: XY[],
) {
  const record = id && profiles[id];
  if (!record) return;
  const controls = record.anchors
    .flatMap(([lon, lat, h]) => {
      const [x, z] = project([lon, lat]);
      return Math.max(Math.abs(x), Math.abs(z)) < radius
        ? [floor(x, z) - h]
        : [];
    })
    .sort((a, b) => a - b);
  if (controls.length < 4) return;
  const median = controls[Math.floor(controls.length / 2)];
  // When the ground ties disagree too much, the datums or the active DEM do not support a deck.
  if (
    controls[Math.floor(0.75 * controls.length)] -
      controls[Math.floor(0.25 * controls.length)] >
    2.5
  )
    return;
  const stations = record.points.map(([lon, lat, h]) => ({
    at: project([lon, lat]),
    y: h + median,
  }));
  const lengths = [0];
  for (let i = 1; i < stations.length; i++)
    lengths.push(
      lengths[i - 1] +
        Math.hypot(
          stations[i].at[0] - stations[i - 1].at[0],
          stations[i].at[1] - stations[i - 1].at[1],
        ),
    );
  function stationAt(at: XY) {
    let nearest = Infinity,
      along = 0,
      y = 0;
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i - 1],
        b = stations[i],
        p = closest(at, a.at, b.at);
      const error = Math.hypot(at[0] - p[0], at[1] - p[1]);
      if (error >= nearest) continue;
      const d = Math.hypot(p[0] - a.at[0], p[1] - a.at[1]),
        t = d / (lengths[i] - lengths[i - 1] || 1);
      nearest = error;
      along = lengths[i - 1] + d;
      y = a.y + (b.y - a.y) * t;
    }
    return { error: nearest, along, y };
  }
  // A stable source ID may outlive a moved or replaced road geometry.
  if (road.some((p) => stationAt(p).error > 1.8)) return;
  return (at: XY) => {
    const { along, y } = stationAt(at);
    const ground = floor(...at);
    const edge = clamp(Math.min(along, lengths.at(-1)! - along) / 8, 0, 1);
    // The surveyed span tapers into the mapped approach where the two terrain models meet.
    return ground + Math.max(0, y - ground) * edge * edge * (3 - 2 * edge);
  };
}

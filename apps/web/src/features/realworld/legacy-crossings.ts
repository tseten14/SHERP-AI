import snapshot from "./legacy-crossings.json";
import type { World } from "./world.worker";

const controls = new Map<string, boolean>();
/**
 * Older detail2 downloads retained way IDs but lost explicit crossing controls.
 * Repair the in-memory roads before TrafficNetwork binds both copies of each
 * walking edge. Leave the original pack intact for other app versions.
 */
export function restoreCrossingControls(world: World, revision: string) {
  if (
    revision !== snapshot.revision ||
    world.trafficLayout.crossingSignalsBound ||
    world.source === "openfreemap"
  )
    return;
  if (!controls.size) {
    for (const id of snapshot.controlled) controls.set("osm/way/" + id, true);
    for (const id of snapshot.uncontrolled)
      controls.set("osm/way/" + id, false);
  }
  for (const road of world.roads) {
    if (
      road.kind !== "crossing" ||
      !road.id ||
      road.crossingSignal !== undefined
    )
      continue;
    const signal = controls.get(road.id);
    if (signal !== undefined) road.crossingSignal = signal;
  }
}

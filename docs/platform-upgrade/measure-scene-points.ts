// Run from repository root using the existing NDC tsx binary.
import { DatabaseSync } from "node:sqlite";
import { performance } from "node:perf_hooks";
import { archiveScenePoints } from "../../apps/web/src/lib/map/archive-scene-points";
import {
  streetClasses,
  streetLayer,
} from "../../apps/web/src/features/realworld/street-inventory";
import type {
  Bounds,
  WorldFeature,
} from "../../apps/web/src/features/realworld/geo";

const path = "apps/web/map-data/ann-arbor.mbtiles";
const db = new DatabaseSync(path, { readOnly: true });
const bounds: Bounds = [-83.741, 42.274, -83.735, 42.28];
const [w, s, e, n] = bounds;
const classes = ["places", "heritage", ...Object.keys(streetClasses)];
const query = db.prepare(
  "SELECT feature FROM objects WHERE class IN (" +
    classes.map(() => "?").join(",") +
    ")",
);
function baseline() {
  return query
    .all(...classes)
    .map((row) => JSON.parse(String(row.feature)) as WorldFeature)
    .filter(
      ({ properties: p, geometry: g }) =>
        (p.class === "places" ||
          p.class === "heritage" ||
          streetLayer(p.class ?? "", p.subclass ?? "")) &&
        g.type === "Point" &&
        g.coordinates[0] >= w &&
        g.coordinates[0] <= e &&
        g.coordinates[1] >= s &&
        g.coordinates[1] <= n,
    );
}
function measure(run: () => WorldFeature[]) {
  const start = performance.now(),
    result = run();
  return {
    ms: Number((performance.now() - start).toFixed(2)),
    count: result.length,
    trees: result.filter((f) => f.properties.subclass === "tree").length,
  };
}
const before = Array.from({ length: 6 }, () => measure(baseline));
const after = Array.from({ length: 6 }, () =>
  measure(() => archiveScenePoints(db, bounds, 22001)),
);
console.log(JSON.stringify({ bounds, before, after }, null, 2));
db.close();

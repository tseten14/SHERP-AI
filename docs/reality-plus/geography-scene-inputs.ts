// Offline QA export. Use the normal archive, mesh and terrain code at the scene poses.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { frame, type Coord } from "../../apps/web/src/features/realworld/geo";
import { geometry } from "../../apps/web/src/features/realworld/geometry";
import { regionalSample } from "../../apps/web/src/features/realworld/regional-elevation";
import { surfaceAt } from "../../apps/web/src/features/realworld/terrain";
import { archiveWorldFeatures } from "../../apps/web/src/lib/map/archive-world";

const [archive, publicPath, output] = process.argv.slice(2);
if (!output)
  throw Error(
    "Pass archive path, regional elevation-v1 directory and temporary output JSON path",
  );
const regional = JSON.parse(
  readFileSync(path.join(publicPath, "manifest.json"), "utf8"),
);
const tiles = new Map<string, Buffer>();
for (const [key, file] of Object.entries(regional.tiles))
  tiles.set(key, readFileSync(path.join(publicPath, file as string)));
function metre(ix: number, iy: number) {
  const side = regional.chunk;
  return (
    tiles
      .get(Math.floor(ix / side) + "-" + Math.floor(iy / side))!
      .readInt16LE(2 * ((iy % side) * side + (ix % side))) / 10
  );
}
const sites: [string, Coord][] = [
  ["downtown", [-83.74852, 42.27952]],
  ["campus", [-83.73825, 42.27695]],
  ["residential", [-83.7328, 42.2677]],
  ["highway", [-83.69011667, 42.32261111]],
  ["fuller-bridge", [-83.72536389, 42.28710833]],
  ["briarwood-parking", [-83.74814, 42.24133]],
];
const db = new DatabaseSync(archive, { readOnly: true }),
  radius = 500;
try {
  const results = sites.map(([site, center]) => {
    const projection = frame(center),
      bounds = projection.bounds(radius);
    const inputs = archiveWorldFeatures(db, bounds, 22000),
      names = new Map(),
      byPosition = new Map<string, string[][]>();
    for (const { properties: p, geometry: g } of inputs.features) {
      names.set(p.id, p.name);
      if (
        p.subclass !== "tree" ||
        g.type !== "Point" ||
        /vacant|stump|removed|dead/i.test(p.name ?? "")
      )
        continue;
      const key = projection.toLocal(g.coordinates as Coord).join(",");
      const group = byPosition.get(key) ?? [];
      group.push([p.id!, p.name ?? "", p.source ?? ""]);
      byPosition.set(key, group);
    }
    const [w, s, e, n] = regional.bounds,
      isRegional =
        bounds[0] >= w && bounds[1] >= s && bounds[2] <= e && bounds[3] <= n;
    const elev = (x: number, z: number) =>
      regionalSample(...projection.toGeo(x, z), metre);
    const origin = isRegional ? elev(0, 0) : 0;
    const world = geometry(
      center,
      radius,
      inputs.features,
      isRegional ? (x, z) => elev(x, z) - origin : () => 0,
    );
    const roads = world.roads
      .filter((r) => r.drive)
      .map((r) => [
        r.id,
        names.get(r.id) ?? "",
        r.points.map((p) => projection.toGeo(...p)),
      ]);
    const trees = world.trees.map(([x, z]) => {
      const p = byPosition.get([x, z].join(","))?.shift();
      if (!p) throw Error("Rendered tree has no source position");
      return [...p, ...projection.toGeo(x, z)];
    });
    const terrain = [];
    if (isRegional)
      for (let z = -480; z <= 480; z += 20)
        for (let x = -480; x <= 480; x += 20) {
          terrain.push([
            ...projection.toGeo(x, z),
            origin + surfaceAt(world.grid, x, z),
          ]);
        }
    return {
      site,
      center,
      radius,
      bounds,
      regionAvailable: isRegional,
      untruncated: !inputs.truncated,
      roads,
      trees,
      terrain,
    };
  });
  writeFileSync(output, JSON.stringify(results));
} finally {
  db.close();
}

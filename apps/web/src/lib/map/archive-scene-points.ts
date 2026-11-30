import type { DatabaseSync } from "node:sqlite";
import type { Bounds, WorldFeature } from "../../features/realworld/geo";
import { inspectionKeys } from "../../features/realworld/street-inventory";

const indexed = new WeakSet<DatabaseSync>();

/** Older read-only releases index roads and ground, but omit point inventories. */
export function archiveScenePoints(
  db: DatabaseSync,
  bounds: Bounds,
  limit: number,
) {
  if (
    !indexed.has(db) &&
    db
      .prepare("SELECT 1 FROM sqlite_temp_master WHERE name='world_points_v2'")
      .get()
  )
    indexed.add(db);
  if (!indexed.has(db)) {
    db.exec("SAVEPOINT scene_index");
    try {
      db.exec(
        "CREATE VIRTUAL TABLE temp.world_points_v2 USING rtree(id, west, east, south, north)",
      );
      db.prepare(
        `INSERT INTO temp.world_points_v2
        SELECT rowid, x, x, y, y FROM (
          SELECT rowid, json_extract(feature, '$.geometry.coordinates[0]') AS x,
            json_extract(feature, '$.geometry.coordinates[1]') AS y
          FROM objects WHERE (class IN ('places','heritage') OR (class || '/' || subclass)
            IN (${[...inspectionKeys, "greenery/tree"].map(() => "?").join(",")}))
            AND CASE WHEN json_valid(feature) THEN
              json_extract(feature, '$.geometry.type') = 'Point'
              AND json_type(feature, '$.geometry.coordinates[0]') IN ('integer','real')
              AND json_type(feature, '$.geometry.coordinates[1]') IN ('integer','real')
            ELSE 0 END
        )`,
      ).run(...inspectionKeys, "greenery/tree");
      db.exec("RELEASE scene_index");
      indexed.add(db);
    } catch (error) {
      db.exec("ROLLBACK TO scene_index; RELEASE scene_index");
      throw error;
    }
  }
  const [west, south, east, north] = bounds;
  // R-tree bounds are rounded outwards. Recheck the exact coordinate at edges.
  return db
    .prepare(
      `SELECT o.feature FROM temp.world_points_v2 b JOIN objects o ON o.rowid=b.id
    WHERE b.west <= ? AND b.east >= ? AND b.south <= ? AND b.north >= ?
      AND json_extract(o.feature,'$.geometry.coordinates[0]') BETWEEN ? AND ?
      AND json_extract(o.feature,'$.geometry.coordinates[1]') BETWEEN ? AND ?
    ORDER BY (o.subclass='tree'), o.id LIMIT ?`,
    )
    .all(east, west, north, south, west, east, south, north, limit)
    .map((row) => JSON.parse(String(row.feature)) as WorldFeature);
}

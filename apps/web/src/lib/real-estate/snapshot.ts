import "server-only";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { lstatSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { Bounds } from "@/features/real-estate/model";

type Options = {
  bounds?: Bounds;
  id?: number;
  search?: string;
  vacant?: boolean;
  parcelIds?: string[];
  limit: number;
  geometry?: boolean;
  order?: string;
};
let cached: { path: string; mtime: number; db: DatabaseSync } | undefined;
function snapshot() {
  const path = process.env.SHERPAI_REAL_ESTATE_CITY_SNAPSHOT;
  if (!path || !isAbsolute(path)) return null;
  const file = lstatSync(path);
  if (!file.isFile())
    throw Error("City snapshot must be a regular SQLite file.");
  if (cached?.path === path && cached.mtime === file.mtimeMs) return cached.db;
  const db = new DatabaseSync(path, { readOnly: true });
  if (db.prepare("PRAGMA user_version").get()?.user_version !== 1) {
    db.close();
    throw Error("Unsupported city snapshot.");
  }
  cached?.db.close();
  cached = { path, mtime: file.mtimeMs, db };
  return db;
}
export function snapshotFeed(feed: string, opts: Options) {
  const db = snapshot();
  if (!db?.prepare("SELECT id FROM sources WHERE id=?").get(feed)) return null;
  const condition = ["f.feed=?"],
    args: SQLInputValue[] = [feed];
  if (opts.id) {
    condition.push("f.object_id=?");
    args.push(opts.id);
  }
  if (opts.search) {
    condition.push("f.lookup LIKE ? ESCAPE '!' ");
    args.push("%" + opts.search.split(" ").join("%") + "%");
  }
  if (opts.vacant)
    condition.push(
      "UPPER(json_extract(f.attributes, '$.LANDUSE')) LIKE '%VACANT%'",
    );
  if (opts.parcelIds) {
    condition.push(
      "f.parcel_key IN (" + opts.parcelIds.map(() => "?").join(",") + ")",
    );
    args.push(...opts.parcelIds);
  }
  if (opts.bounds) {
    const [w, s, e, n] = opts.bounds;
    condition.push("b.max_x>=? AND b.max_y>=? AND b.min_x<=? AND b.min_y<=?");
    args.push(w, s, e, n);
  }
  args.push(opts.limit + 1);
  const join = opts.bounds ? "JOIN bounds b ON b.id=f.id" : "";
  const order = opts.order ? "f.lookup, f.object_id" : "f.object_id";
  const features = db
    .prepare(
      `SELECT f.attributes, f.geometry FROM features f ${join} WHERE ${condition.join(" AND ")} ORDER BY ${order} LIMIT ?`,
    )
    .all(...args);
  return {
    features: features.map((row) =>
      opts.geometry === false
        ? { attributes: JSON.parse(String(row.attributes)) }
        : {
            type: "Feature",
            properties: JSON.parse(String(row.attributes)),
            geometry: JSON.parse(String(row.geometry)),
          },
    ),
  };
}
export function snapshotSource(feed: string) {
  const row = snapshot()
    ?.prepare("SELECT retrieved, updated, license FROM sources WHERE id=?")
    .get(feed);
  return row
    ? {
        retrievedAt: String(row.retrieved),
        updatedAt: row.updated ? String(row.updated) : null,
        license: String(row.license),
      }
    : null;
}

import "server-only";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { existsSync, lstatSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { Bounds } from "@/features/real-estate/model";

type Options = {
  bounds?: Bounds;
  id?: number;
  ids?: number[];
  search?: string;
  vacant?: boolean;
  parcelIds?: string[];
  limit: number;
  geometry?: boolean;
  order?: string;
};
let cached: { path: string; mtime: number; db: DatabaseSync } | undefined;
function snapshot() {
  const local = resolve(process.cwd(), "../../.local-db/estate-city.sqlite");
  const path =
    process.env.SHERPAI_REAL_ESTATE_CITY_SNAPSHOT ??
    (process.env.NODE_ENV === "development" && existsSync(local)
      ? local
      : undefined);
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
  if (opts.ids) {
    condition.push(
      "f.object_id IN (" + opts.ids.map(() => "?").join(",") + ")",
    );
    args.push(...opts.ids);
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
  // Start spatial queries at the R-tree. Otherwise SQLite may walk every
  // object in the feed in ID order and check each bounding box separately.
  const from = opts.bounds
    ? "bounds b CROSS JOIN features f ON f.id=b.id"
    : "features f";
  const order = opts.order ? "f.lookup, f.object_id" : "f.object_id";
  const features = db
    .prepare(
      `SELECT f.attributes, f.geometry FROM ${from} WHERE ${condition.join(" AND ")} ORDER BY ${order} LIMIT ?`,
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

// A public address can refer to a unit, a parcel or a whole building. The
// spatial join produces candidates only. The caller checks polygon containment.
export function housingCandidates() {
  const db = snapshot();
  if (
    !db ||
    db
      .prepare(
        "SELECT id FROM sources WHERE id IN ('address','buildings','parcels')",
      )
      .all().length !== 3
  )
    return null;
  function* candidates() {
    const query = db!.prepare(`
      SELECT a.attributes as address,a.geometry as point,p.attributes as parcel,
             f.attributes as building,f.geometry as footprint
      FROM features p JOIN features a ON a.feed='address' AND a.parcel_key=p.parcel_key
      JOIN bounds pt ON pt.id=a.id
      CROSS JOIN bounds b
      CROSS JOIN features f
      WHERE p.feed='parcels' AND p.parcel_key <> ''
        AND (json_extract(p.attributes,'$.LANDUSE') LIKE '%Multiple Family%'
          OR json_extract(p.attributes,'$.LANDUSE') LIKE '%Apartment%'
          OR json_extract(p.attributes,'$.APARTMENT')='YES'
          OR json_extract(p.attributes,'$.Condo')='Y')
        AND b.min_x<=pt.max_x AND b.max_x>=pt.min_x AND b.min_y<=pt.max_y AND b.max_y>=pt.min_y
        AND f.id=b.id AND f.feed='buildings'`);
    for (const r of query.iterate())
      yield {
        address: JSON.parse(String(r.address)),
        point: JSON.parse(String(r.point)),
        parcel: JSON.parse(String(r.parcel)),
        building: JSON.parse(String(r.building)),
        footprint: JSON.parse(String(r.footprint)),
      };
  }
  return { key: db, candidates };
}

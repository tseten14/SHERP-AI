import "server-only";

import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import {
  tilesFor,
  type Bounds,
  type WorldFeature,
} from "@/features/realworld/geo";
import { bbox } from "@turf/turf";
import {
  streetClasses,
  streetKeys,
  streetLayer,
} from "@/features/realworld/street-inventory";
import { cityTile, database, readCityArchive } from "./city-store";

const limit = 22000;

export async function realWorldFeatures(bounds: Bounds) {
  const [west, south, east, north] = bounds;
  if (database) {
    const rows = await database<{ feature: WorldFeature }[]>`
      SELECT jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(geom)::jsonb,
        'properties', properties || jsonb_build_object('id', id, 'source', source,
        'class', class, 'subclass', subclass, 'name', name, 'tags', tags)) AS feature
      FROM map_objects_render
      WHERE geom && ST_MakeEnvelope(${west},${south},${east},${north},4326)
      AND (
        (class='buildings' AND (name <> '' OR (properties->>'outline_only') IS DISTINCT FROM 'true'))
        OR class IN ('ground', 'greenery', 'places', 'heritage')
        OR (class || '/' || subclass) = ANY(${streetKeys}::text[])
      )
      ORDER BY CASE WHEN subclass='tree' THEN 1 ELSE 0 END, id
      LIMIT ${limit + 1}
    `;
    return {
      features: rows.slice(0, limit).map((row) => row.feature),
      truncated: rows.length > limit,
      source: "local-postgis" as const,
    };
  }
  const rows = readCityArchive()
    .prepare(
      `
    SELECT o.feature FROM object_bounds b JOIN objects o ON o.rowid=b.id
    WHERE b.minx <= ? AND b.maxx >= ? AND b.miny <= ? AND b.maxy >= ?
      AND (
        o.class IN ('ground','greenery')
      )
    ORDER BY CASE WHEN o.subclass='tree' THEN 1 ELSE 0 END, o.id LIMIT ?
  `,
    )
    .all(east, west, north, south, limit + 1);
  const features = rows
    .slice(0, limit)
    .map((row) => JSON.parse(String(row.feature)) as WorldFeature);
  // The archive R-tree indexes driving and ground records. Place points live in
  // the raw object catalog and carry their richer tags in zoom-16 tiles.
  const groups = ["places", "heritage", ...Object.keys(streetClasses)];
  const placeRows = readCityArchive()
    .prepare(
      "SELECT feature FROM objects WHERE class IN (" +
        groups.map(() => "?").join(",") +
        ")",
    )
    .all(...groups);
  const points = placeRows
    .map((row) => JSON.parse(String(row.feature)) as WorldFeature)
    .filter(
      ({ geometry, properties }) =>
        (properties.class === "places" ||
          properties.class === "heritage" ||
          streetLayer(properties.class ?? "", properties.subclass ?? "")) &&
        geometry.type === "Point" &&
        geometry.coordinates[0] >= west &&
        geometry.coordinates[0] <= east &&
        geometry.coordinates[1] >= south &&
        geometry.coordinates[1] <= north,
    );
  const details = new Map<string, { size: number; record: WorldFeature }>();
  for (const point of points) {
    const { class: group, subclass, id } = point.properties;
    if (id && streetLayer(group ?? "", subclass ?? ""))
      details.set(id, { size: 0, record: point });
    else features.push(point);
  }
  const byId = new Map(
    features
      .filter((f) => f.properties.class === "places")
      .map((f) => [f.properties.id, f]),
  );
  const buildings = new Map<string, { area: number; record: WorldFeature }>();
  for (const [z, x, y] of tilesFor(bounds, 16)) {
    const bytes = await cityTile(z, x, y);
    if (!bytes.length) continue;
    const tile = new VectorTile(new PbfReader(bytes)).layers.objects;
    if (!tile) continue;
    for (let i = 0; i < tile.length; i++) {
      const item = tile.feature(i);
      const props = item.properties as WorldFeature["properties"];
      if (!props.id) continue;
      if (props.class === "places") {
        const original = byId.get(props.id);
        if (original && !original.properties.tags)
          original.properties.tags = props.tags;
      }
      if (streetLayer(props.class ?? "", props.subclass ?? "")) {
        if (item.type === 1) continue;
        const record: WorldFeature = {
          ...item.toGeoJSON(x, y, z),
          properties: props,
        };
        const [w, s, e, n] = bbox(record);
        if (w > east || e < west || s > north || n < south) continue;
        const size = e - w + (n - s);
        if ((details.get(props.id)?.size ?? -1) < size)
          details.set(props.id, { size, record });
      }
      if (props.class !== "buildings" || item.type !== 3) continue;
      const area = Math.abs(
        item.loadGeometry().reduce(
          (total, ring) =>
            total +
            ring.reduce((sum, p, j) => {
              const q = ring[(j + 1) % ring.length];
              return sum + p.x * q.y - p.y * q.x;
            }, 0),
          0,
        ),
      );
      const previous = buildings.get(props.id);
      if (!previous || previous.area < area)
        buildings.set(props.id, {
          area,
          record: { ...item.toGeoJSON(x, y, z), properties: props },
        });
    }
  }
  return {
    features: features.concat(
      [...buildings.values()].map(({ record }) => record),
      [...details.values()].map(({ record }) => record),
    ),
    truncated: rows.length > limit,
    source: "ann-arbor-archive" as const,
  };
}

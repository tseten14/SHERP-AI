CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS map_objects (
  id text PRIMARY KEY,
  source text NOT NULL,
  source_id text NOT NULL,
  class text NOT NULL,
  subclass text NOT NULL,
  name text NOT NULL DEFAULT '',
  brand text NOT NULL DEFAULT '',
  tags jsonb NOT NULL DEFAULT '{}',
  source_refs jsonb NOT NULL DEFAULT '[]',
  geom geometry(Geometry,4326) NOT NULL,
  properties jsonb NOT NULL DEFAULT '{}',
  heading real,
  confidence real CHECK (confidence BETWEEN 0 AND 1),
  verified boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS map_objects_geom ON map_objects USING gist (geom);
CREATE INDEX IF NOT EXISTS map_objects_class ON map_objects (class, subclass);
CREATE INDEX IF NOT EXISTS map_objects_mercator ON map_objects USING gist (ST_Transform(geom,3857));

CREATE INDEX IF NOT EXISTS map_objects_geography ON map_objects USING gist ((geom::geography));

CREATE TABLE IF NOT EXISTS map_catalog (
  id integer PRIMARY KEY CHECK (id=1),
  manifest jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS ann_arbor_terrain_tiles (
  z integer NOT NULL CHECK (z IN (14, 15)),
  x integer NOT NULL CHECK (x >= 0 AND x < (1 << z)),
  y integer NOT NULL CHECK (y >= 0 AND y < (1 << z)),
  png bytea NOT NULL CHECK (octet_length(png) BETWEEN 24 AND 524288),
  PRIMARY KEY (z, x, y)
);
CREATE TABLE IF NOT EXISTS drive_runs (
  id uuid PRIMARY KEY,
  distance_m double precision NOT NULL CHECK (distance_m >= 0),
  elapsed_s double precision NOT NULL CHECK (elapsed_s >= 0),
  stops integer NOT NULL CHECK (stops >= 0),
  completed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS drive_detections (
  run_id uuid NOT NULL REFERENCES drive_runs(id) ON DELETE CASCADE,
  ordinal integer NOT NULL,
  t double precision NOT NULL,
  object_id text NOT NULL,
  class text NOT NULL,
  distance double precision NOT NULL,
  side text NOT NULL CHECK (side IN ('left','ahead','right')),
  PRIMARY KEY (run_id, ordinal)
);

DO $render$
BEGIN
  IF to_regclass('public.map_objects_render') IS NULL THEN
    CREATE VIEW public.map_objects_render WITH (security_invoker=true) AS
      SELECT * FROM public.map_objects;
  END IF;
END
$render$;

CREATE OR REPLACE FUNCTION city_objects_mvt(z int, x int, y int) RETURNS bytea
LANGUAGE sql STABLE PARALLEL SAFE AS $body$
  WITH bounds AS (SELECT ST_TileEnvelope(z,x,y) AS tile),
  layer AS (
    SELECT id, source, source_id, class, subclass, name, brand, verified, heading, confidence,
      tags::text AS tags, source_refs::text AS source_refs,
      properties->>'height_basis' AS height_basis,
      (properties->>'height_m')::real AS height_m, (properties->>'base_m')::real AS base_m,
      (properties->>'lanes')::int AS lanes, tags->>'oneway' AS oneway,
      ST_AsMVTGeom(ST_Transform(geom,3857),tile,4096,64,true) AS geom
    FROM map_objects_render, bounds
    WHERE ST_Transform(geom,3857) && ST_Expand(tile, (ST_XMax(tile)-ST_XMin(tile))/64)
      AND COALESCE((properties->>'outline_only')::boolean,false)=false
      AND NOT (
        class = 'buildings'
        AND COALESCE(tags->>'building:part', 'no') NOT IN ('no', '')
        AND COALESCE((properties->>'base_m')::real, 0) <= 0
      )
      AND (z>=15 OR class='buildings')
  ), clusters AS (
    SELECT class, 'cluster' AS subclass, 'aggregate' AS source, count(*)::int AS point_count,
       ST_AsMVTGeom(ST_Transform(ST_Centroid(ST_Collect(geom)),3857),tile,4096,64,true) AS geom
    FROM map_objects, bounds
    WHERE z<15 AND GeometryType(geom)='POINT' AND ST_Transform(geom,3857) && tile
    GROUP BY tile,class,floor(ST_X(geom)/.004),floor(ST_Y(geom)/.004)
  )
  , features AS (
    SELECT l.*, NULL::int AS point_count FROM layer l
    UNION ALL
    SELECT NULL, c.source, NULL, c.class, c.subclass, NULL, NULL, NULL, NULL, NULL,
      NULL, NULL, NULL, NULL, NULL, NULL, NULL, c.geom, c.point_count FROM clusters c
  )
  SELECT ST_AsMVT(features,'objects',4096,'geom') FROM features WHERE geom IS NOT NULL;
$body$;

CREATE TABLE IF NOT EXISTS cv_observations (
  image_id text NOT NULL,
  detector_index integer NOT NULL,
  object_id text NOT NULL,
  result text NOT NULL CHECK (result IN ('confirmed_in_imagery','needs_review')),
  confidence real NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (image_id,detector_index)
);

CREATE TABLE IF NOT EXISTS cv_image_checks (
  image_id text NOT NULL, object_id text NOT NULL,
  result text NOT NULL CHECK (result IN ('confirmed','not_seen')),
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (image_id,object_id)
);

CREATE OR REPLACE VIEW cv_review_queue AS
SELECT id, subclass, confidence, geom, source_refs, updated_at
FROM map_objects WHERE source='cv' AND NOT verified;

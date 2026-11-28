CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS ann_arbor;
REVOKE ALL ON SCHEMA ann_arbor FROM PUBLIC;
SET search_path = pg_catalog, extensions, public;

CREATE TABLE IF NOT EXISTS ann_arbor.releases (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  manifest jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS ann_arbor.active_release (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision text NOT NULL REFERENCES ann_arbor.releases(id)
);

DO $catalog$
DECLARE
  layer text;
  tile_sources text[] := '{}';
BEGIN
  FOREACH layer IN ARRAY ARRAY[
    'buildings','building_parts','roads','lanes','sidewalks','crossings',
    'signals','signs','street_lights','poles','hydrants','trees','poi_shops',
    'transit_stops','parks','water','parking','barriers','terrain_meta','sam3_footprints'
  ]
  LOOP
    EXECUTE format('CREATE TABLE IF NOT EXISTS ann_arbor.%I (
      revision text NOT NULL REFERENCES ann_arbor.releases(id),
      id text NOT NULL,
      source text NOT NULL,
      source_id text NOT NULL,
      license text NOT NULL,
      confidence real NOT NULL CHECK (confidence BETWEEN 0 AND 1),
      fetched_at timestamptz NOT NULL,
      geom geometry(Geometry,4326) NOT NULL CHECK (NOT ST_IsEmpty(geom) AND ST_IsValid(geom)),
      properties jsonb NOT NULL DEFAULT ''{}'',
      provenance jsonb NOT NULL DEFAULT ''{}'',
      PRIMARY KEY (revision, id),
      UNIQUE (revision, source, source_id)
    )', layer);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON ann_arbor.%I USING gist (geom)',
      layer || '_geom_idx', layer);
    IF layer NOT IN ('terrain_meta', 'sam3_footprints') THEN
      tile_sources := array_append(tile_sources,
        format('SELECT revision, id, source, source_id, geom, properties FROM ann_arbor.%I', layer));
    END IF;
  END LOOP;
  EXECUTE 'CREATE OR REPLACE VIEW ann_arbor.tile_inventory WITH (security_invoker=true) AS '
    || array_to_string(tile_sources, ' UNION ALL ');
END
$catalog$;

-- Serve the height cohort as its own tiles. Other map layers keep their current source.
CREATE OR REPLACE FUNCTION ann_arbor.building_tiles(z integer, x integer, y integer)
RETURNS bytea
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, extensions, public
AS $tiles$
  WITH tile AS (
    SELECT ST_TileEnvelope(z, x, y) AS bounds
    WHERE z BETWEEN 13 AND 19 AND x >= 0 AND y >= 0
      AND x < power(2, z) AND y < power(2, z)
  ), combined AS (
    SELECT revision, id, source, source_id, geom, properties FROM ann_arbor.buildings
    UNION ALL
    SELECT revision, id, source, source_id, geom, properties FROM ann_arbor.building_parts
  ), features AS (
    SELECT f.id, f.source, f.source_id,
      'buildings' AS class, f.properties->>'subclass' AS subclass,
      f.properties->>'name' AS name,
      (f.properties->>'height_m')::real AS height_m,
      (f.properties->>'base_m')::real AS base_m,
      f.properties->>'height_basis' AS height_basis,
      ST_AsMVTGeom(ST_Transform(f.geom, 3857), t.bounds, 4096, 64, true) AS geom
    FROM ann_arbor.active_release a
    JOIN combined f ON f.revision = a.revision
    CROSS JOIN tile t
    WHERE f.geom && ST_Transform(ST_Expand(t.bounds, (ST_XMax(t.bounds) - ST_XMin(t.bounds)) / 64), 4326)
  )
  SELECT ST_AsMVT(features, 'objects', 4096, 'geom') FROM features WHERE geom IS NOT NULL;
$tiles$;

REVOKE ALL ON FUNCTION ann_arbor.building_tiles(integer, integer, integer) FROM PUBLIC;

CREATE OR REPLACE FUNCTION ann_arbor.inventory_tiles(z integer, x integer, y integer)
RETURNS bytea
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, extensions, public
AS $tiles$
  WITH tile AS (
    SELECT ST_TileEnvelope(z, x, y) AS bounds
    WHERE z BETWEEN 15 AND 19 AND x >= 0 AND y >= 0
      AND x < power(2, z) AND y < power(2, z)
  ), features AS (
    SELECT f.id, f.source, f.source_id,
      f.properties->>'class' AS class,
      f.properties->>'subclass' AS subclass,
      f.properties->>'name' AS name,
      f.properties->>'brand' AS brand,
      f.properties->>'tags' AS tags,
      f.properties->>'source_refs' AS source_refs,
      f.properties->>'oneway' AS oneway,
      (f.properties->>'lanes')::integer AS lanes,
      (f.properties->>'drive')::boolean AS drive,
      (f.properties->>'height_m')::real AS height_m,
      (f.properties->>'base_m')::real AS base_m,
      f.properties->>'height_basis' AS height_basis,
      ST_AsMVTGeom(ST_Transform(f.geom, 3857), t.bounds, 4096, 64, true) AS geom
    FROM ann_arbor.active_release a
    JOIN ann_arbor.tile_inventory f ON f.revision = a.revision
    CROSS JOIN tile t
    WHERE f.geom && ST_Transform(ST_Expand(t.bounds, (ST_XMax(t.bounds) - ST_XMin(t.bounds)) / 64), 4326)
  )
  SELECT ST_AsMVT(features, 'objects', 4096, 'geom') FROM features WHERE geom IS NOT NULL;
$tiles$;

REVOKE ALL ON FUNCTION ann_arbor.inventory_tiles(integer, integer, integer) FROM PUBLIC;

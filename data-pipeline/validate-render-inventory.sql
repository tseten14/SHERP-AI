-- Run on the local read-only serving inventory with psql -XqAt -f.
BEGIN READ ONLY;
WITH layers AS (
  SELECT class,
    count(*) AS features,
    count(*) - count(DISTINCT id) AS duplicate_ids,
    count(*) FILTER (WHERE geom IS NULL OR ST_IsEmpty(geom)) AS missing_geometry,
    count(*) FILTER (WHERE NOT ST_IsValid(geom, 0)) AS invalid_geometry,
    count(*) FILTER (WHERE ST_SRID(geom) <> 4326) AS unexpected_srid,
    count(*) FILTER (WHERE source IS NULL OR source = '') AS missing_source
  FROM public.map_objects_render GROUP BY class
), building_heights AS (
  SELECT coalesce(nullif(properties->>'height_basis',''), 'unspecified') AS basis,
    count(*) AS features FROM public.map_objects_render WHERE class='buildings' GROUP BY 1
)
SELECT jsonb_pretty(jsonb_build_object(
  'inventory', 'local-postgis', 'scope', 'All served rows. GEOS geometry validity, source identity and SRID. No external survey comparison.',
  'layers', (SELECT jsonb_agg(to_jsonb(layers) ORDER BY class) FROM layers),
  'buildingHeightBasis', (SELECT jsonb_object_agg(basis,features) FROM building_heights)
));
ROLLBACK;

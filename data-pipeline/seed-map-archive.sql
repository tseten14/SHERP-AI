WITH parsed AS MATERIALIZED (
  SELECT kind, feature::jsonb AS feature FROM archive_features
), parts AS MATERIALIZED (
  SELECT kind, feature->'properties' AS p,
    ST_MakeValid(ST_GeomFromGeoJSON(feature->'geometry')) AS geom
  FROM parsed
  WHERE feature->'properties'->>'id' IS NOT NULL
    AND jsonb_typeof(feature->'geometry') = 'object'
), grouped AS (
  SELECT p->>'id' AS id,
    min(p::text) FILTER (WHERE kind=1)::jsonb AS tile_properties,
    min(p::text) FILTER (WHERE kind=0)::jsonb AS archive_properties,
    ST_CollectionExtract(ST_UnaryUnion(ST_Collect(geom ORDER BY ST_AsBinary(geom)) FILTER (WHERE kind=1))) AS tile_geom,
    (array_agg(geom) FILTER (WHERE kind=0))[1] AS archive_geom
  FROM parts
  GROUP BY p->>'id'
), combined AS (
  SELECT id, COALESCE(tile_properties, '{}'::jsonb) || COALESCE(archive_properties, '{}'::jsonb) AS p,
    CASE WHEN archive_properties->>'drive' IN ('true','1') AND archive_geom IS NOT NULL
      THEN archive_geom
      ELSE COALESCE(tile_geom, archive_geom) END AS geom
  FROM grouped
), normalized AS (
  SELECT id, p, geom, p->>'source' AS source,
    CASE jsonb_typeof(p->'tags') WHEN 'object' THEN p->'tags'
      WHEN 'string' THEN (p->>'tags')::jsonb ELSE '{}'::jsonb END AS tags,
    CASE jsonb_typeof(p->'source_refs') WHEN 'array' THEN p->'source_refs'
      WHEN 'string' THEN (p->>'source_refs')::jsonb ELSE '[]'::jsonb END AS refs
  FROM combined
  WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
)
INSERT INTO public.map_objects (id, source, source_id, class, subclass, name, brand,
  tags, source_refs, geom, properties, heading, confidence, verified)
SELECT id, source, COALESCE(p->>'source_id', substr(id,length(source)+2)),
  p->>'class', p->>'subclass', COALESCE(p->>'name',''), COALESCE(p->>'brand',''),
  tags, refs, ST_SetSRID(geom,4326),
  p || jsonb_build_object(
    'tags',tags::text,
    'source_refs',refs::text,
    'source_id',COALESCE(p->>'source_id',substr(id,length(source)+2)),
    'drive',COALESCE(p->>'drive' IN ('true','1'),false)
  ),
  (p->>'heading')::real,
  (p->>'confidence')::real,
  COALESCE(p->>'verified' IN ('true','1'),false)
FROM normalized
ON CONFLICT (id) DO NOTHING;

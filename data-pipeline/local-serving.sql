CREATE OR REPLACE VIEW ann_arbor.local_release WITH (security_invoker=true) AS
SELECT r.id, r.manifest
FROM ann_arbor.active_release a
JOIN ann_arbor.releases r ON r.id=a.revision
JOIN public.map_catalog c ON c.id=1 AND c.manifest->>'archive_sha256'=r.manifest->>'archive_sha256';

CREATE OR REPLACE VIEW public.map_objects_render WITH (security_invoker=true) AS
SELECT o.id, o.source, o.source_id, o.class, o.subclass, o.name, o.brand, o.tags, o.source_refs, o.geom,
  CASE WHEN b.id IS NULL THEN o.properties
    ELSE o.properties || jsonb_build_object(
      'height_m', b.properties->'height_m',
      'height_basis', b.properties->'height_basis'
    )
  END AS properties,
  o.heading, o.confidence, o.verified, o.updated_at
FROM public.map_objects o
LEFT JOIN ann_arbor.buildings b ON o.class='buildings' AND b.id=o.id
  AND b.revision=(SELECT id FROM ann_arbor.local_release)
  AND b.properties->>'height_basis'='Estimated from USGS lidar';

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sherp_map_app') THEN
    CREATE ROLE sherp_map_app LOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sherp_map_tiles') THEN
    CREATE ROLE sherp_map_tiles LOGIN;
  END IF;
END
$roles$;

REVOKE EXECUTE ON FUNCTION public.city_objects_mvt(integer,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.city_objects_mvt(integer,integer,integer) TO sherp_map_app;
GRANT SELECT ON public.map_objects, public.map_catalog, public.map_objects_render TO sherp_map_app;
GRANT SELECT, INSERT ON public.ann_arbor_terrain_tiles TO sherp_map_app;
GRANT INSERT ON public.map_objects, public.cv_observations, public.drive_detections TO sherp_map_app;
GRANT INSERT, SELECT (id) ON public.drive_runs TO sherp_map_app;
GRANT INSERT, SELECT (image_id,object_id,result), UPDATE (result) ON public.cv_image_checks TO sherp_map_app;
GRANT USAGE ON SCHEMA ann_arbor TO sherp_map_app;
GRANT SELECT (revision) ON ann_arbor.active_release TO sherp_map_app;
GRANT SELECT (id, manifest) ON ann_arbor.releases, ann_arbor.local_release TO sherp_map_app;
GRANT SELECT (id, revision, properties) ON ann_arbor.buildings TO sherp_map_app;

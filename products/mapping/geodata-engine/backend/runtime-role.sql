-- Usage: psql ... -v runtime_role=sherp_geodata_app -f runtime-role.sql
GRANT USAGE ON SCHEMA geodata TO :"runtime_role";
GRANT SELECT ON ALL TABLES IN SCHEMA geodata TO :"runtime_role";
GRANT INSERT ON geodata.datasets, geodata.feature_sets, geodata.features, geodata.maps,
  geodata.map_versions, geodata.observations, geodata.ingestions, geodata.proposals TO :"runtime_role";
GRANT UPDATE (head_version_id) ON geodata.maps TO :"runtime_role";
GRANT UPDATE (review_status, reviewed_at, reviewed_by, result_version_id)
  ON geodata.proposals TO :"runtime_role";
GRANT INSERT ON geodata.validations TO :"runtime_role";

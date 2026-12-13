CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS geodata;

CREATE TABLE IF NOT EXISTS geodata.schema_version (
  version integer PRIMARY KEY CHECK (version = 1)
);
INSERT INTO geodata.schema_version VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS geodata.datasets (
  dataset_id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS geodata.feature_sets (
  set_id text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS geodata.features (
  set_id text NOT NULL REFERENCES geodata.feature_sets(set_id),
  feature_id text NOT NULL,
  feature_type text NOT NULL,
  geometry jsonb NOT NULL,
  geom geometry(Geometry,4326) GENERATED ALWAYS AS (ST_SetSRID(ST_GeomFromGeoJSON(geometry), 4326)) STORED
    NOT NULL CHECK (NOT ST_IsEmpty(geom) AND ST_IsValid(geom)),
  properties jsonb NOT NULL,
  PRIMARY KEY (set_id, feature_id)
);
CREATE INDEX IF NOT EXISTS geodata_features_geom ON geodata.features USING gist (geom);
CREATE INDEX IF NOT EXISTS geodata_features_type ON geodata.features (set_id, feature_type, feature_id);

CREATE TABLE IF NOT EXISTS geodata.maps (
  map_id text PRIMARY KEY,
  head_version_id text
);

CREATE TABLE IF NOT EXISTS geodata.map_versions (
  version_id text PRIMARY KEY REFERENCES geodata.feature_sets(set_id),
  map_id text NOT NULL REFERENCES geodata.maps(map_id),
  parent_version_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  coverage double precision[],
  coverage_basis text NOT NULL CHECK (coverage_basis IN ('source_declared', 'feature_extent')),
  feature_count integer NOT NULL CHECK (feature_count >= 0),
  provenance jsonb NOT NULL,
  operation text NOT NULL CHECK (operation IN ('ingestion', 'proposal', 'rollback')),
  ingestion_id text UNIQUE,
  proposal_id text UNIQUE,
  restored_from_version_id text,
  UNIQUE (map_id, version_id),
  FOREIGN KEY (map_id, parent_version_id) REFERENCES geodata.map_versions(map_id, version_id),
  FOREIGN KEY (map_id, restored_from_version_id) REFERENCES geodata.map_versions(map_id, version_id)
);
CREATE INDEX IF NOT EXISTS geodata_versions_map ON geodata.map_versions (map_id, created_at DESC, version_id DESC);

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'geodata.maps'::regclass AND conname = 'geodata_map_head'
  ) THEN
    ALTER TABLE geodata.maps ADD CONSTRAINT geodata_map_head
      FOREIGN KEY (map_id, head_version_id) REFERENCES geodata.map_versions(map_id, version_id);
  END IF;
END
$constraints$;

CREATE TABLE IF NOT EXISTS geodata.observations (
  observation_id text PRIMARY KEY REFERENCES geodata.feature_sets(set_id),
  source text NOT NULL,
  captured_at timestamptz,
  coverage double precision[],
  feature_count integer NOT NULL CHECK (feature_count >= 0),
  provenance jsonb NOT NULL,
  quality jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS geodata.ingestions (
  id text PRIMARY KEY,
  dataset_id text NOT NULL REFERENCES geodata.datasets(dataset_id),
  format text NOT NULL CHECK (format IN ('geojson', 'csv')),
  purpose text NOT NULL CHECK (purpose IN ('map', 'observation')),
  status text NOT NULL CHECK (status IN ('completed', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  source_crs text,
  provenance jsonb NOT NULL,
  sha256 text NOT NULL,
  map_id text,
  version_id text REFERENCES geodata.map_versions(version_id),
  observation_id text REFERENCES geodata.observations(observation_id),
  quality jsonb NOT NULL,
  actor text NOT NULL,
  CHECK (
    (status = 'failed' AND version_id IS NULL AND observation_id IS NULL)
    OR (status = 'completed' AND purpose = 'map' AND version_id IS NOT NULL AND observation_id IS NULL)
    OR (status = 'completed' AND purpose = 'observation' AND version_id IS NULL AND observation_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS geodata_ingestions_dataset ON geodata.ingestions (dataset_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS geodata.proposals (
  proposal_id text PRIMARY KEY,
  map_id text NOT NULL,
  map_version_id text NOT NULL,
  observation_id text NOT NULL REFERENCES geodata.observations(observation_id),
  feature_id text NOT NULL,
  payload jsonb NOT NULL,
  review_status text NOT NULL CHECK (review_status IN ('pending_review', 'accepted', 'rejected', 'flagged')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text,
  result_version_id text,
  FOREIGN KEY (map_id, map_version_id) REFERENCES geodata.map_versions(map_id, version_id),
  FOREIGN KEY (map_id, result_version_id) REFERENCES geodata.map_versions(map_id, version_id),
  CHECK ((review_status = 'accepted') = (result_version_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS geodata_proposals_map ON geodata.proposals (map_id, created_at DESC, proposal_id DESC);
CREATE INDEX IF NOT EXISTS geodata_proposals_status ON geodata.proposals (review_status, created_at DESC, proposal_id DESC);

-- Immutable review inputs and normalized output. Only summaries leave the service.
CREATE TABLE IF NOT EXISTS geodata.validations (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  ingestion_id text NOT NULL,
  request jsonb NOT NULL,
  features jsonb NOT NULL,
  summary jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS validation_history ON geodata.validations(created_at DESC, id DESC);

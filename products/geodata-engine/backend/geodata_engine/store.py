"""Durable GeoData catalog and append-only PostGIS map revisions."""

from contextlib import contextmanager
from time import perf_counter
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from sherpai_mapping_contracts import (
    ChangeProposal,
    MapFeature,
    MapSnapshot,
    ObservationPackage,
)

from .ingestion import (
    IngestionRequest,
    Processed,
    contains_bounds,
    ensure_json_values,
    ingestion_fingerprint,
    normalize_geometry,
    process,
)


class StoreError(ValueError):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code


FEATURE = """
    feature_id AS id, feature_type, geometry, properties
"""
INGESTION = """
    id, dataset_id, format, purpose, status, created_at, source_crs,
    sha256, map_id, version_id, observation_id, quality
"""


def _found(row, code, message):
    if row is None:
        raise StoreError(404, code, message)
    return row


def _page(conn, query, parameters, order, limit, offset):
    total = conn.execute(
        f"SELECT count(*) AS count FROM ({query}) AS matched", parameters
    ).fetchone()["count"]
    items = conn.execute(
        f"{query} ORDER BY {order} LIMIT %s OFFSET %s",
        (*parameters, limit, offset),
    ).fetchall()
    return {"items": items, "limit": limit, "offset": offset, "total": total}


def _new_version():
    return f"v_{uuid4().hex}"


def _proposal(row):
    return ChangeProposal.model_validate(
        {**row["payload"], "review_status": row["review_status"]}
    )


class PostgisStore:
    def __init__(self, dsn):
        self.dsn = dsn

    def connect(self):
        if not self.dsn:
            raise StoreError(
                503, "storage_unconfigured", "Configure the GeoData PostGIS connection."
            )
        return psycopg.connect(
            self.dsn,
            connect_timeout=4,
            row_factory=dict_row,
            options="-c statement_timeout=8000 -c lock_timeout=6000",
        )

    @contextmanager
    def read(self):
        with self.connect() as conn:
            conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            yield conn

    def health(self):
        with self.read() as conn:
            row = conn.execute(
                "SELECT version AS schema_version, postgis_lib_version() AS postgis FROM geodata.schema_version",
            ).fetchone()
        if row is None:
            raise StoreError(
                503, "schema_unavailable", "GeoData schema is uninitialized."
            )
        return {"status": "ready", "storage": "postgresql-postgis", **row}

    def _map(self, conn, map_id, *, lock=False):
        query = "SELECT head_version_id FROM geodata.maps WHERE map_id = %s"
        if lock:
            query += " FOR UPDATE"
        row = conn.execute(query, (map_id,)).fetchone()
        return _found(row, "map_not_found", "Map not found.")

    def _version(self, conn, map_id, version_id):
        if version_id is None:
            version_id = self._map(conn, map_id)["head_version_id"]
        row = conn.execute(
            "SELECT * FROM geodata.map_versions WHERE map_id = %s AND version_id = %s",
            (map_id, version_id),
        ).fetchone()
        return _found(row, "version_not_found", "Map version not found.")

    def _add_feature_set(self, conn, set_id, features):
        conn.execute("INSERT INTO geodata.feature_sets (set_id) VALUES (%s)", (set_id,))
        if features:
            # Stream adapted values in the publication transaction. PostgreSQL
            # still generates and validates each spatial column before commit.
            with (
                conn.cursor() as cursor,
                cursor.copy(
                    "COPY geodata.features (set_id, feature_id, feature_type, geometry, properties) FROM STDIN"
                ) as stream,
            ):
                for feature in features:
                    stream.write_row(
                        (
                            set_id,
                            feature.id,
                            feature.feature_type,
                            Jsonb(feature.geometry.model_dump(mode="json")),
                            Jsonb(feature.properties),
                        )
                    )

    def _extent(self, conn, set_id):
        row = conn.execute(
            """
            SELECT count, CASE WHEN count = 0 THEN NULL ELSE
                ARRAY[ST_XMin(bounds), ST_YMin(bounds), ST_XMax(bounds), ST_YMax(bounds)]
              END AS coverage
            FROM (SELECT count(*) AS count, ST_Extent(geom) AS bounds FROM geodata.features WHERE set_id = %s) AS aggregate
            """,
            (set_id,),
        ).fetchone()
        return row["count"], row["coverage"]

    def _copy_feature_set(self, conn, source_id, version_id, excluding=None):
        conn.execute(
            "INSERT INTO geodata.feature_sets (set_id) VALUES (%s)", (version_id,)
        )
        conn.execute(
            """
            INSERT INTO geodata.features (set_id, feature_id, feature_type, geometry, properties)
            SELECT %s, feature_id, feature_type, geometry, properties FROM geodata.features
            WHERE set_id = %s AND feature_id IS DISTINCT FROM %s
            """,
            (version_id, source_id, excluding),
        )

    def _publish(
        self,
        conn,
        *,
        map_id,
        version_id,
        parent,
        provenance,
        operation,
        ingestion_id=None,
        proposal_id=None,
        restored_from=None,
        declared_coverage=None,
    ):
        count, bounds = self._extent(conn, version_id)
        coverage_basis = (
            "source_declared" if declared_coverage is not None else "feature_extent"
        )
        row = conn.execute(
            """
            INSERT INTO geodata.map_versions (
              version_id, map_id, parent_version_id, coverage, coverage_basis, feature_count, provenance,
              operation, ingestion_id, proposal_id, restored_from_version_id
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *
            """,
            (
                version_id,
                map_id,
                parent,
                declared_coverage or bounds,
                coverage_basis,
                count,
                Jsonb(provenance),
                operation,
                ingestion_id,
                proposal_id,
                restored_from,
            ),
        ).fetchone()
        conn.execute(
            "UPDATE geodata.maps SET head_version_id = %s WHERE map_id = %s",
            (version_id, map_id),
        )
        return row

    def ingestion(self, ingestion_id):
        with self.read() as conn:
            row = conn.execute(
                f"SELECT {INGESTION} FROM geodata.ingestions WHERE id = %s",
                (ingestion_id,),
            ).fetchone()
        return _found(row, "ingestion_not_found", "Ingestion not found.")

    def validate(self, request, actor):
        fingerprint, checksum = ingestion_fingerprint(request)
        run_id = "val_" + uuid4().hex
        batch = process(request, report_unavailable=True)
        features = [feature.model_dump(mode="json") for feature in batch.features]
        summary = dict(
            id=run_id,
            dataset_id=request.dataset_id,
            map_id=request.map_id,
            expected_version_id=request.expected_version_id,
            purpose=request.purpose,
            provenance=request.provenance.model_dump(mode="json"),
            sha256=checksum,
            status="failed" if batch.error_count else "ready",
            fingerprint=fingerprint,
            source_crs=batch.source_crs,
            geometry_types=sorted({f["geometry"]["type"] for f in features}),
            quality=batch.report(),
        )
        payload = request.model_dump(mode="json", exclude_unset=True)
        with self.connect() as conn:
            conn.execute(
                """INSERT INTO geodata.validations
                (id, actor, ingestion_id, request, features, summary)
                VALUES (%s,%s,%s,%s,%s,%s)""",
                (
                    run_id,
                    actor,
                    fingerprint,
                    Jsonb(payload),
                    Jsonb(dict(items=features, rows=batch.source_rows)),
                    Jsonb(summary),
                ),
            )
        return dict(summary, preview=features[:25], rows=batch.source_rows[:25])

    def validations(self, limit, offset):
        with self.read() as conn:
            return _page(
                conn,
                """SELECT v.id,v.created_at,v.summary,
                i.version_id,i.observation_id FROM geodata.validations v
                LEFT JOIN geodata.ingestions i ON i.id=v.ingestion_id""",
                (),
                "created_at DESC, id DESC",
                limit,
                offset,
            )

    def _reviewed(self, run_id, fingerprint, actor):
        with self.read() as conn:
            row = _found(
                conn.execute(
                    """SELECT * FROM geodata.validations
                WHERE id=%s AND actor=%s""",
                    (run_id, actor),
                ).fetchone(),
                "unknown_validation",
                "Review unavailable for this operator.",
            )
        request = IngestionRequest.model_validate(row["request"])
        summary = row["summary"]
        if (
            summary["status"] != "ready"
            or fingerprint != row["ingestion_id"]
            or ingestion_fingerprint(request)[0] != fingerprint
        ):
            raise StoreError(
                409, "invalid_review", "Validate the source and review it again."
            )
        return request, summary, row["features"]["items"]

    def export(self, run_id, fingerprint, actor):
        """Return all cleaned rows from the same immutable review as confirmation."""
        _, _, items = self._reviewed(run_id, fingerprint, actor)
        return {"features": items}

    def confirm(self, run_id, fingerprint, actor):
        request, summary, items = self._reviewed(run_id, fingerprint, actor)
        quality = summary["quality"]
        batch = Processed(
            source_crs=summary["source_crs"],
            features=[MapFeature.model_validate(item) for item in items],
            metrics=dict(quality["metrics"], validation_id=run_id),
            **{
                key: quality[key]
                for key in (
                    "input_count",
                    "duplicate_count",
                    "issue_count",
                    "issues",
                    "repaired_count",
                )
            },
        )
        return self.ingest(request, actor, batch)

    def ingest(self, request, actor, processed=None):
        ingestion_id, checksum = ingestion_fingerprint(request)
        with self.read() as conn:
            committed = conn.execute(
                f"SELECT {INGESTION} FROM geodata.ingestions WHERE id = %s",
                (ingestion_id,),
            ).fetchone()
        if committed is not None:
            return committed
        if processed is None:
            processed = process(request)
        provenance = request.provenance.model_dump(mode="json")
        version_id = observation_id = None
        with self.connect() as conn:
            # A concurrent retry may have committed during validation. Check
            # again under the fingerprint lock before creating a new version.
            conn.execute(
                "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (ingestion_id,)
            )
            existing = conn.execute(
                f"SELECT {INGESTION} FROM geodata.ingestions WHERE id = %s",
                (ingestion_id,),
            ).fetchone()
            if existing is not None:
                return existing
            load_start = perf_counter()
            conn.execute(
                "INSERT INTO geodata.datasets (dataset_id) VALUES (%s) ON CONFLICT DO NOTHING",
                (request.dataset_id,),
            )
            if not processed.error_count and request.purpose == "map":
                conn.execute(
                    "INSERT INTO geodata.maps (map_id) VALUES (%s) ON CONFLICT DO NOTHING",
                    (request.map_id,),
                )
                parent = self._map(conn, request.map_id, lock=True)["head_version_id"]
                if parent != request.expected_version_id:
                    raise StoreError(
                        409,
                        "stale_map_version",
                        "Refresh the map and supply its current version ID.",
                    )
                version_id = _new_version()
                self._add_feature_set(conn, version_id, processed.features)
                self._publish(
                    conn,
                    map_id=request.map_id,
                    version_id=version_id,
                    parent=parent,
                    provenance=provenance,
                    operation="ingestion",
                    ingestion_id=ingestion_id,
                    declared_coverage=list(request.coverage)
                    if request.coverage is not None
                    else None,
                )
            elif not processed.error_count:
                observation_id = f"obs_{uuid4().hex}"
                self._add_feature_set(conn, observation_id, processed.features)
                count, bounds = self._extent(conn, observation_id)
                quality = {
                    **request.quality.model_dump(mode="json", exclude_none=True),
                    "coverage_basis": "source_declared"
                    if request.coverage is not None
                    else "feature_extent",
                    "registration_basis": "source_reported"
                    if request.quality.registration_error_m is not None
                    else None,
                    "ingestion_report_id": ingestion_id,
                }
                conn.execute(
                    """
                    INSERT INTO geodata.observations (
                      observation_id, source, captured_at, coverage, feature_count, provenance, quality
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        observation_id,
                        request.provenance.source,
                        request.captured_at,
                        list(request.coverage)
                        if request.coverage is not None
                        else bounds,
                        count,
                        Jsonb(provenance),
                        Jsonb(quality),
                    ),
                )
            if not processed.error_count:
                processed.metrics["load_ms"] = round(
                    (perf_counter() - load_start) * 1000
                )
            return conn.execute(
                f"""
                INSERT INTO geodata.ingestions (
                  id, dataset_id, format, purpose, status, source_crs, provenance,
                  sha256, map_id, version_id, observation_id, quality, actor
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING {INGESTION}
                """,
                (
                    ingestion_id,
                    request.dataset_id,
                    request.format,
                    request.purpose,
                    "failed" if processed.error_count else "completed",
                    processed.source_crs,
                    Jsonb(provenance),
                    checksum,
                    request.map_id,
                    version_id,
                    observation_id,
                    Jsonb(processed.report()),
                    actor,
                ),
            ).fetchone()

    def datasets(self, limit, offset):
        with self.read() as conn:
            return _page(
                conn,
                """
                SELECT d.dataset_id, d.created_at, i.format, i.purpose, i.provenance,
                  i.id AS last_ingestion_id, i.created_at AS last_ingestion_at
                FROM geodata.datasets AS d
                JOIN LATERAL (
                  SELECT id, created_at, format, purpose, provenance FROM geodata.ingestions
                  WHERE dataset_id = d.dataset_id ORDER BY created_at DESC, id DESC LIMIT 1
                ) AS i ON true
                """,
                (),
                "last_ingestion_at DESC, dataset_id",
                limit,
                offset,
            )

    def ingestions(self, limit, offset):
        with self.read() as conn:
            return _page(
                conn,
                f"SELECT {INGESTION} FROM geodata.ingestions",
                (),
                "created_at DESC, id DESC",
                limit,
                offset,
            )

    def reports(self, limit, offset):
        with self.read() as conn:
            return _page(
                conn,
                "SELECT id AS ingestion_id, dataset_id, created_at, status, quality FROM geodata.ingestions",
                (),
                "created_at DESC, ingestion_id DESC",
                limit,
                offset,
            )

    def maps(self, limit, offset):
        with self.read() as conn:
            return _page(
                conn,
                """
                SELECT m.map_id, v.version_id, v.coverage, v.feature_count, v.created_at AS updated_at, v.provenance
                FROM geodata.maps AS m JOIN geodata.map_versions AS v ON v.version_id = m.head_version_id
                """,
                (),
                "updated_at DESC, map_id",
                limit,
                offset,
            )

    def versions(self, map_id, limit, offset):
        with self.read() as conn:
            self._map(conn, map_id)
            return _page(
                conn,
                "SELECT * FROM geodata.map_versions WHERE map_id = %s",
                (map_id,),
                "created_at DESC, version_id DESC",
                limit,
                offset,
            )

    def _package_features(self, conn, set_id):
        return conn.execute(
            f"SELECT {FEATURE} FROM geodata.features WHERE set_id = %s ORDER BY feature_id",
            (set_id,),
        ).fetchall()

    def snapshot(self, map_id, version_id):
        with self.read() as conn:
            version = self._version(conn, map_id, version_id)
            return MapSnapshot(
                map_id=map_id,
                version_id=version["version_id"],
                coverage=version["coverage"],
                provenance=version["provenance"],
                features=self._package_features(conn, version["version_id"]),
            )

    def features(
        self, map_id, version_id, bounds, feature_type, limit, offset, feature_id=None
    ):
        with self.read() as conn:
            version = self._version(conn, map_id, version_id)
            query = f"SELECT {FEATURE} FROM geodata.features WHERE set_id = %s"
            parameters = [version["version_id"]]
            if feature_id is not None:
                query += " AND feature_id = %s"
                parameters.append(feature_id)
            if feature_type is not None:
                query += " AND feature_type = %s"
                parameters.append(feature_type)
            if bounds is not None:
                query += (
                    " AND ST_Intersects(geom, ST_MakeEnvelope(%s, %s, %s, %s, 4326))"
                )
                parameters.extend(bounds)
            return _page(conn, query, parameters, "id", limit, offset)

    def observations(self, limit, offset):
        with self.read() as conn:
            return _page(
                conn,
                """
                SELECT observation_id, source, captured_at, coverage, feature_count, provenance, created_at
                FROM geodata.observations
                """,
                (),
                "created_at DESC, observation_id DESC",
                limit,
                offset,
            )

    def observation(self, observation_id):
        with self.read() as conn:
            row = _found(
                conn.execute(
                    "SELECT * FROM geodata.observations WHERE observation_id = %s",
                    (observation_id,),
                ).fetchone(),
                "observation_not_found",
                "Observation not found.",
            )
            return ObservationPackage(
                observation_id=observation_id,
                source=row["source"],
                captured_at=row["captured_at"],
                coverage=row["coverage"],
                provenance=row["provenance"],
                quality=row["quality"],
                features=self._package_features(conn, observation_id),
            )

    def compare(
        self, map_id, before_id, after_id, limit, offset, *, include_geometry=False
    ):
        feature_set = """
            SELECT feature_id, feature_type, geom, geometry, properties FROM geodata.features WHERE set_id = %s
        """
        with self.read() as conn:
            self._version(conn, map_id, before_id)
            self._version(conn, map_id, after_id)
            geometry = (
                ", coalesce(b.geometry,a.geometry) AS geometry"
                if include_geometry
                else ""
            )
            query = f"""
                WITH compared AS MATERIALIZED (
                    SELECT coalesce(a.feature_id,b.feature_id) AS feature_id {geometry},
                    CASE WHEN a.feature_id IS NULL THEN 'added'
                         WHEN b.feature_id IS NULL THEN 'removed'
                         WHEN a.feature_type <> b.feature_type OR a.properties <> b.properties THEN 'modified'
                         WHEN a.geometry = b.geometry THEN 'unchanged'
                         WHEN GeometryType(a.geom) <> GeometryType(b.geom)
                           OR NOT ST_Equals(a.geom,b.geom)
                           OR (GeometryType(a.geom) IN ('LINESTRING','MULTILINESTRING')
                               AND ARRAY(SELECT ST_AsBinary(ST_SimplifyPreserveTopology(d.geom,0))
                                         FROM ST_Dump(a.geom) d ORDER BY 1)
                                <> ARRAY(SELECT ST_AsBinary(ST_SimplifyPreserveTopology(d.geom,0))
                                         FROM ST_Dump(b.geom) d ORDER BY 1))
                         THEN 'modified' ELSE 'unchanged' END AS change_type
                    FROM ({feature_set}) a FULL JOIN ({feature_set}) b USING (feature_id)
                ), totals AS (
                    SELECT change_type, count(*) AS n FROM compared GROUP BY change_type
                ), page AS (
                    SELECT * FROM compared WHERE change_type <> 'unchanged'
                    ORDER BY feature_id LIMIT %s OFFSET %s
                )
                SELECT coalesce((SELECT jsonb_object_agg(change_type, n) FROM totals), '{{}}') AS counts,
                       coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY feature_id) FROM page), '[]') AS items
            """
            # Counts and page share one comparison. Exact geometry matches skip spatial work.
            result = conn.execute(
                query, (before_id, after_id, limit, offset)
            ).fetchone()
            counts = dict.fromkeys(("added", "removed", "modified", "unchanged"), 0)
            counts.update(result["counts"])
            return dict(
                items=result["items"],
                counts=counts,
                total=sum(counts.values()) - counts["unchanged"],
                limit=limit,
                offset=offset,
            )

    def history(self, map_id, feature_id, limit, offset):
        with self.read() as conn:
            self._map(conn, map_id)
            return _page(
                conn,
                f"""
                SELECT v.version_id, v.created_at, v.operation, {FEATURE}
                FROM geodata.map_versions AS v JOIN geodata.features AS f ON f.set_id = v.version_id
                WHERE v.map_id = %s AND f.feature_id = %s
                """,
                (map_id, feature_id),
                "created_at DESC, version_id DESC",
                limit,
                offset,
            )

    def rollback(self, map_id, target, expected):
        with self.connect() as conn:
            head = self._map(conn, map_id, lock=True)["head_version_id"]
            current = self._version(conn, map_id, head)
            if (
                current["operation"] == "rollback"
                and current["restored_from_version_id"] == target
                and current["parent_version_id"] == expected
            ):
                return current
            if head != expected:
                raise StoreError(
                    409, "stale_map_version", "The map has a different current version."
                )
            prior = self._version(conn, map_id, target)
            if target == head:
                raise StoreError(
                    409,
                    "rollback_current_version",
                    "Select a historical version to restore.",
                )
            version_id = _new_version()
            self._copy_feature_set(conn, target, version_id)
            return self._publish(
                conn,
                map_id=map_id,
                version_id=version_id,
                parent=head,
                provenance=prior["provenance"],
                operation="rollback",
                restored_from=target,
                declared_coverage=prior["coverage"]
                if prior["coverage_basis"] == "source_declared"
                else None,
            )

    def proposals(self, map_id, map_version_id, observation_id, status, limit, offset):
        with self.read() as conn:
            query = "SELECT proposal_id, created_at, payload, review_status FROM geodata.proposals WHERE true"
            parameters = []
            if map_id is not None:
                query += " AND map_id = %s"
                parameters.append(map_id)
            if map_version_id is not None:
                query += " AND map_version_id = %s"
                parameters.append(map_version_id)
            if observation_id is not None:
                query += " AND observation_id = %s"
                parameters.append(observation_id)
            if status is not None:
                query += " AND review_status = %s"
                parameters.append(status)
            page = _page(
                conn,
                query,
                parameters,
                "created_at DESC, proposal_id DESC",
                limit,
                offset,
            )
            return {**page, "items": [_proposal(row) for row in page["items"]]}

    def _validate_candidate(self, conn, proposal, bounds):
        version = self._version(conn, proposal.map_id, proposal.map_version_id)
        if version["coverage_basis"] == "source_declared" and not contains_bounds(
            version["coverage"], bounds
        ):
            raise StoreError(
                409,
                "coverage_mismatch",
                "The proposal geometry is outside the declared map coverage.",
            )
        if (
            conn.execute(
                "SELECT 1 FROM geodata.observations WHERE observation_id = %s",
                (proposal.observation_id,),
            ).fetchone()
            is None
        ):
            raise StoreError(
                404,
                "observation_not_found",
                "The proposal references an unknown observation.",
            )
        source = conn.execute(
            f"SELECT {FEATURE} FROM geodata.features WHERE set_id = %s AND feature_id = %s",
            (proposal.map_version_id, proposal.feature_id),
        ).fetchone()
        if (source is None) != (proposal.change_type == "added"):
            raise StoreError(
                409,
                "feature_state_conflict",
                "The proposal conflicts with the base feature ID.",
            )
        if source is not None and source["feature_type"] != proposal.feature_type:
            raise StoreError(
                409,
                "feature_type_conflict",
                "The proposal feature type differs from the base feature.",
            )
        if proposal.change_type == "removed" and source[
            "geometry"
        ] != proposal.geometry.model_dump(mode="json"):
            raise StoreError(
                409,
                "feature_geometry_conflict",
                "A removal must reference the geometry of the base feature.",
            )

    def stage(self, proposals):
        ordered = sorted(proposals, key=lambda proposal: proposal.proposal_id)
        if len({proposal.proposal_id for proposal in ordered}) != len(ordered):
            raise StoreError(
                422,
                "duplicate_proposal_id",
                "Proposal IDs must be unique within each submission.",
            )
        staged = {}
        with self.connect() as conn:
            for proposal in ordered:
                if proposal.review_status != "pending_review":
                    raise StoreError(
                        422,
                        "invalid_review_status",
                        "New proposals must be pending_review.",
                    )
                _, bounds, _ = normalize_geometry(
                    proposal.geometry.model_dump(mode="json")
                )
                conn.execute(
                    "SELECT pg_advisory_xact_lock(hashtextextended(%s, 1))",
                    (proposal.proposal_id,),
                )
                payload = proposal.model_dump(mode="json")
                ensure_json_values(payload)
                existing = conn.execute(
                    "SELECT payload, review_status FROM geodata.proposals WHERE proposal_id = %s",
                    (proposal.proposal_id,),
                ).fetchone()
                if existing is not None:
                    if existing["payload"] != payload:
                        raise StoreError(
                            409,
                            "proposal_id_conflict",
                            "This proposal ID is already in use.",
                        )
                    staged[proposal.proposal_id] = _proposal(existing)
                    continue
                self._validate_candidate(conn, proposal, bounds)
                conn.execute(
                    """
                    INSERT INTO geodata.proposals (
                      proposal_id, map_id, map_version_id, observation_id, feature_id, payload, review_status
                    ) VALUES (%s, %s, %s, %s, %s, %s, 'pending_review')
                    """,
                    (
                        proposal.proposal_id,
                        proposal.map_id,
                        proposal.map_version_id,
                        proposal.observation_id,
                        proposal.feature_id,
                        Jsonb(payload),
                    ),
                )
                staged[proposal.proposal_id] = proposal
        return [staged[proposal.proposal_id] for proposal in proposals]

    def review(self, proposal_id, decision, actor):
        with self.connect() as conn:
            row = _found(
                conn.execute(
                    "SELECT * FROM geodata.proposals WHERE proposal_id = %s FOR UPDATE",
                    (proposal_id,),
                ).fetchone(),
                "proposal_not_found",
                "Proposal not found.",
            )
            current_status = row["review_status"]
            if decision == current_status:
                return {
                    "proposal": _proposal(row),
                    "version_id": row["result_version_id"],
                }
            if current_status in {"accepted", "rejected"}:
                raise StoreError(
                    409,
                    "proposal_already_reviewed",
                    "The proposal already has a final decision.",
                )
            proposal = _proposal(row)
            version_id = (
                self._apply_proposal(conn, proposal) if decision == "accepted" else None
            )
            updated = conn.execute(
                """
                UPDATE geodata.proposals SET review_status = %s, reviewed_at = now(), reviewed_by = %s,
                  result_version_id = %s WHERE proposal_id = %s RETURNING payload, review_status
                """,
                (decision, actor, version_id, proposal_id),
            ).fetchone()
            return {"proposal": _proposal(updated), "version_id": version_id}

    def _apply_proposal(self, conn, proposal):
        head = self._map(conn, proposal.map_id, lock=True)["head_version_id"]
        if head != proposal.map_version_id:
            raise StoreError(
                409,
                "stale_map_version",
                "Run inference against the current map before accepting this proposal.",
            )
        parent = self._version(conn, proposal.map_id, head)
        version_id = _new_version()
        self._copy_feature_set(conn, head, version_id, excluding=proposal.feature_id)
        if proposal.change_type != "removed":
            original = conn.execute(
                "SELECT properties FROM geodata.features WHERE set_id = %s AND feature_id = %s",
                (head, proposal.feature_id),
            ).fetchone()
            properties = dict(original["properties"]) if original is not None else {}
            properties.update(
                mapdiff_proposal_id=proposal.proposal_id,
                mapdiff_observation_id=proposal.observation_id,
                mapdiff_model_version=proposal.model_version,
            )
            conn.execute(
                """
                INSERT INTO geodata.features (set_id, feature_id, feature_type, geometry, properties)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    version_id,
                    proposal.feature_id,
                    proposal.feature_type,
                    Jsonb(proposal.geometry.model_dump(mode="json")),
                    Jsonb(properties),
                ),
            )
        self._publish(
            conn,
            map_id=proposal.map_id,
            version_id=version_id,
            parent=head,
            provenance=parent["provenance"],
            operation="proposal",
            proposal_id=proposal.proposal_id,
            declared_coverage=parent["coverage"]
            if parent["coverage_basis"] == "source_declared"
            else None,
        )
        return version_id

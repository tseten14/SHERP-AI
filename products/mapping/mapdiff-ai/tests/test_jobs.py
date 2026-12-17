from contextlib import closing
import sqlite3

import pytest
from fastapi import HTTPException

from mapdiff_ai.jobs import JOB_RETENTION_SECONDS, PredictionJobs


@pytest.fixture
def queue(tmp_path):
    jobs = PredictionJobs(tmp_path / "jobs.sqlite3", lambda payload: payload)
    # Inspect the persistent queue without a worker racing the test assertions.
    jobs.close()
    return jobs


def test_idle_claim_allows_concurrent_writer(queue, monkeypatch):
    connect = queue._connect

    def without_retries():
        connection = connect()
        connection.execute("PRAGMA busy_timeout = 0")
        return connection

    monkeypatch.setattr(queue, "_connect", without_retries)
    with closing(sqlite3.connect(queue.path)) as other, other:
        other.execute("BEGIN IMMEDIATE")
        assert queue._claim() is None


def test_expiry_keeps_recent_results_and_active_jobs(queue, monkeypatch):
    monkeypatch.setattr("mapdiff_ai.jobs.time", lambda: JOB_RETENTION_SECONDS + 100)
    with closing(sqlite3.connect(queue.path)) as database, database:
        database.executemany(
            """INSERT INTO mapdiff_jobs (job_id, request_json, status, created_at, updated_at)
               VALUES (?, '{}', ?, ?, ?)""",
            [
                ("old-result", "succeeded", 0, 99),
                ("recent-result", "failed", 0, 100),
                ("old-active", "queued", 0, 99),
            ],
        )

    new = queue.enqueue({"map_id": "map-1"})
    assert queue.enqueue({"map_id": "map-1"})["job_id"] == new["job_id"]
    assert queue.get("recent-result")["status"] == "failed"
    assert queue.get("old-active")["status"] == "queued"
    with pytest.raises(HTTPException) as removed:
        queue.get("old-result")
    assert removed.value.status_code == 404

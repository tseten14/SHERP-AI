"""Persistent local queue for predictions that can outlive HTTP requests."""

from collections.abc import Callable
from contextlib import closing
import json
import logging
from pathlib import Path
import sqlite3
from threading import Event, Thread
from time import time
from uuid import uuid4

from fastapi import HTTPException

logger = logging.getLogger(__name__)
JOB_LEASE_SECONDS = 300
MAX_ACTIVE_JOBS = 20
JOB_RETENTION_SECONDS = 7 * 24 * 3600


class PredictionJobs:
    def __init__(self, database_path: Path, handler: Callable[[dict], dict]) -> None:
        self.path = database_path
        self.handler = handler
        self.stop = Event()
        self.wake = Event()
        self.thread = Thread(target=self._work, name="mapdiff-prediction-worker", daemon=True)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self._connect()) as database, database:
            database.execute("PRAGMA journal_mode = WAL")
            database.execute("""
                CREATE TABLE IF NOT EXISTS mapdiff_jobs (
                    job_id TEXT PRIMARY KEY,
                    request_json TEXT NOT NULL,
                    status TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL,
                    lease_until REAL,
                    lease_token TEXT,
                    result_json TEXT,
                    error_json TEXT
                )
            """)
            database.execute("""
                CREATE INDEX IF NOT EXISTS mapdiff_jobs_status ON mapdiff_jobs (status, created_at)
            """)
            database.execute("""
                CREATE INDEX IF NOT EXISTS mapdiff_jobs_expiry ON mapdiff_jobs (updated_at)
                WHERE status IN ('succeeded', 'failed')
            """)
        self.thread.start()

    def _connect(self) -> sqlite3.Connection:
        database = sqlite3.connect(self.path, timeout=10)
        database.row_factory = sqlite3.Row
        return database

    @staticmethod
    def _job(row: sqlite3.Row) -> dict:
        return {
            "job_id": row["job_id"], "status": row["status"],
            "request": json.loads(row["request_json"]), "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "result": json.loads(row["result_json"]) if row["result_json"] else None,
            "error": json.loads(row["error_json"]) if row["error_json"] else None,
        }

    def enqueue(self, request: dict) -> dict:
        request_json = json.dumps(request, sort_keys=True, separators=(",", ":"))
        timestamp = time()
        with closing(self._connect()) as database, database:
            database.execute("BEGIN IMMEDIATE")
            duplicate = database.execute(
                "SELECT * FROM mapdiff_jobs WHERE request_json = ? AND status IN ('queued', 'running')",
                (request_json,),
            ).fetchone()
            if duplicate is not None:
                return self._job(duplicate)
            active = database.execute(
                "SELECT COUNT(*) FROM mapdiff_jobs WHERE status IN ('queued', 'running')",
            ).fetchone()[0]
            if active >= MAX_ACTIVE_JOBS:
                raise HTTPException(429, "MapDiff prediction queue is full")
            # SQLite can otherwise favor the status index and visit every terminal job.
            database.execute(
                "DELETE FROM mapdiff_jobs INDEXED BY mapdiff_jobs_expiry "
                "WHERE updated_at < ? AND status IN ('succeeded', 'failed')",
                (timestamp - JOB_RETENTION_SECONDS,),
            )
            job_id = f"mapdiff-job-{uuid4().hex}"
            database.execute(
                "INSERT INTO mapdiff_jobs (job_id, request_json, status, created_at, updated_at) "
                "VALUES (?, ?, 'queued', ?, ?)",
                (job_id, request_json, timestamp, timestamp),
            )
            job = database.execute("SELECT * FROM mapdiff_jobs WHERE job_id = ?", (job_id,)).fetchone()
        self.wake.set()
        return self._job(job)

    def get(self, job_id: str) -> dict:
        with closing(self._connect()) as database:
            row = database.execute("SELECT * FROM mapdiff_jobs WHERE job_id = ?", (job_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "MapDiff prediction job was not found")
        return self._job(row)

    def _claim(self) -> sqlite3.Row | None:
        timestamp = time()
        with closing(self._connect()) as database, database:
            # An idle poll is a read. Recheck the candidate in the atomic update
            # because another worker can claim it before this connection writes.
            candidate = database.execute("""
                SELECT job_id FROM mapdiff_jobs
                WHERE status = 'queued' OR (status = 'running' AND lease_until < ?)
                ORDER BY created_at, job_id LIMIT 1
            """, (timestamp,)).fetchone()
            if candidate is None:
                return None
            return database.execute("""
                UPDATE mapdiff_jobs
                SET status = 'running', updated_at = ?, lease_until = ?, lease_token = ?
                WHERE job_id = ? AND (status = 'queued' OR (status = 'running' AND lease_until < ?))
                RETURNING job_id, request_json, lease_token
            """, (timestamp, timestamp + JOB_LEASE_SECONDS, uuid4().hex, candidate["job_id"], timestamp)).fetchone()

    def _work(self) -> None:
        while not self.stop.is_set():
            try:
                job = self._claim()
                if job is None:
                    self.wake.wait(timeout=0.5)
                    self.wake.clear()
                    continue
                result, error, status = self._execute(job)
                with closing(self._connect()) as database, database:
                    database.execute("""
                        UPDATE mapdiff_jobs SET status = ?, updated_at = ?, lease_until = NULL,
                            lease_token = NULL, result_json = ?, error_json = ?
                        WHERE job_id = ? AND lease_token = ?
                    """, (status, time(), result, error, job["job_id"], job["lease_token"]))
            except sqlite3.Error:
                logger.exception("MapDiff could not access its local job database")
                self.stop.wait(timeout=2)

    def _execute(self, job: sqlite3.Row) -> tuple[str | None, str | None, str]:
        try:
            result = self.handler(json.loads(job["request_json"]))
            return json.dumps(result, allow_nan=False), None, "succeeded"
        except HTTPException as exc:
            return None, json.dumps({"status_code": exc.status_code, "detail": exc.detail}), "failed"
        except Exception:
            # A malformed response or unexpected inference error must fail the job, not stop later work.
            logger.exception("Unexpected error executing MapDiff job")
            return None, json.dumps({"status_code": 500, "detail": "Unexpected prediction failure"}), "failed"

    def close(self) -> None:
        self.stop.set()
        self.wake.set()
        self.thread.join(timeout=5)

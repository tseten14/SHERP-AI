# In plain language: Checks db errors behavior, including regressions that should not return after a change.
"""Tests for db.friendly_db_error and DATABASE_URL startup warnings."""
from __future__ import annotations

import db


def test_friendly_db_error_collapses_password_auth_spam():
    raw = (
        "connection failed: connection to server at \"15.156.188.226\", port 5432 "
        'failed: FATAL:  password authentication failed for user "postgres"\n'
        "Multiple connection attempts failed. All failures were:\n"
        "- host: 'aws-0-ca-central-1.pooler.supabase.com', port: 5432\n"
        '  FATAL:  password authentication failed for user "postgres"\n'
        "- host: '15.156.180.136', port: 5432\n"
        '  FATAL:  password authentication failed for user "postgres"'
    )
    msg = db.friendly_db_error(RuntimeError(raw))
    assert "password authentication failed" in msg.lower()
    assert "SUPABASE_DB_URL" in msg
    assert "15.156.188.226" not in msg
    assert "Multiple connection attempts" not in msg


def test_friendly_db_error_connection_refused():
    msg = db.friendly_db_error(RuntimeError('connection to server at "127.0.0.1" failed: Connection refused'))
    assert "connection refused" in msg.lower()


def test_friendly_db_error_supabase_tenant_not_found():
    raw = (
        'connection failed: connection to server at "15.156.188.226", port 5432 '
        "failed: FATAL:  (ENOTFOUND) tenant/user postgres.abcdefghijklmnop not found\n"
        "Multiple connection attempts failed. All failures were:\n"
        "- host: 'aws-0-ca-central-1.pooler.supabase.com', port: 5432\n"
        "  FATAL:  (ENOTFOUND) tenant/user postgres.abcdefghijklmnop not found"
    )
    msg = db.friendly_db_error(RuntimeError(raw))
    assert "tenant not found" in msg.lower() or "project/tenant not found" in msg.lower()
    assert "15.156.188.226" not in msg
    assert "paused" in msg
    # A local copy forks the shared data; the fix for a paused project is restoring it.
    assert "local" not in msg.lower()
    assert "127.0.0.1" not in msg


def test_database_url_startup_warning_pooler_plain_postgres():
    warn = db.database_url_startup_warning(
        "postgresql://postgres:secret@aws-0-ca-central-1.pooler.supabase.com:5432/postgres"
    )
    assert warn is not None
    assert "postgres.<project-ref>" in warn


def test_database_url_startup_warning_ok_pooler_ref_user():
    warn = db.database_url_startup_warning(
        "postgresql://postgres.abcdefghijklmnop:secret@aws-0-ca-central-1.pooler.supabase.com:5432/postgres"
    )
    assert warn is None


def test_database_url_startup_warning_missing():
    warn = db.database_url_startup_warning("")
    assert warn is not None
    assert "SUPABASE_DB_URL is not set" in warn

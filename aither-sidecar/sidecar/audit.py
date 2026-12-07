"""Hash-chained SQLite audit log + CustomAuditEvents + AitherSecurity AuditLogger."""

from __future__ import annotations

import hashlib
import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sidecar.config import Settings
from sidecar.db import get_sync_conn


GENESIS_HASH = "0" * 64


def _canonical(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def digest_record(prev_hash: str, body: dict[str, Any]) -> str:
    return hashlib.sha256(prev_hash.encode("ascii") + b"\x00" + _canonical(body)).hexdigest()


class AuditService:
    """Serialized hash-chained audit service backed by SQLite + AitherOS CustomAuditEvents."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        from lib.security.AitherSecurity import (
            AuditLogger,
            SecurityEvent,
            SecurityEventType,
        )
        from lib.security.CustomAuditEvents import init_audit_store

        self._event_store = init_audit_store(
            data_dir=settings.aither_library_dir,
            signing_key=settings.audit_signing_key,
        )
        self._sec_logger = AuditLogger(log_dir=settings.audit_chain_dir)
        self._SecurityEvent = SecurityEvent
        self._SecurityEventType = SecurityEventType

    @property
    def event_store(self) -> Any:
        return self._event_store

    def record(
        self,
        *,
        action: str,
        category: str = "security",
        severity: str = "info",
        actor_id: str | None = None,
        target_type: str = "",
        target_id: str = "",
        outcome: str = "success",
        ip_hash: str = "",
        metadata: dict[str, Any] | None = None,
    ) -> str:
        event_id = f"evt_{uuid.uuid4().hex}"
        ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
        meta = dict(metadata or {})
        meta_json = json.dumps(meta, sort_keys=True, separators=(",", ":"), ensure_ascii=False)

        conn = get_sync_conn(self._settings.db_path)
        try:
            conn.execute("BEGIN IMMEDIATE;")
            try:
                row = conn.execute(
                    "SELECT entry_hash FROM audit_log ORDER BY id DESC LIMIT 1;"
                ).fetchone()
                prev_hash = row["entry_hash"] if row else GENESIS_HASH

                effective_actor_id = actor_id
                if effective_actor_id is not None:
                    exists = conn.execute(
                        "SELECT 1 FROM users WHERE id = ?;", (effective_actor_id,)
                    ).fetchone()
                    if not exists:
                        meta["actor_ref"] = effective_actor_id
                        meta_json = json.dumps(meta, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                        effective_actor_id = None

                body = {
                    "event_id": event_id,
                    "timestamp": ts,
                    "category": category,
                    "severity": severity,
                    "action": action,
                    "actor_id": effective_actor_id,
                    "target_type": target_type,
                    "target_id": target_id,
                    "outcome": outcome,
                    "ip_hash": ip_hash,
                    "metadata_json": meta_json,
                }
                entry_hash = digest_record(prev_hash, body)
                conn.execute(
                    """
                    INSERT INTO audit_log (
                        event_id, timestamp, category, severity, action,
                        actor_id, target_type, target_id, outcome, ip_hash,
                        metadata_json, prev_hash, entry_hash
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    """,
                    (
                        event_id,
                        ts,
                        category,
                        severity,
                        action,
                        effective_actor_id,
                        target_type,
                        target_id,
                        outcome,
                        ip_hash,
                        meta_json,
                        prev_hash,
                        entry_hash,
                    ),
                )
                conn.execute("COMMIT;")
            except Exception:
                conn.execute("ROLLBACK;")
                raise
        finally:
            conn.close()

        self._event_store.log_event(
            action=action,
            category=category,
            severity=severity,
            outcome=outcome,
            actor_id=actor_id,
            resource_type=target_type or None,
            resource_id=target_id or None,
            ip_address=ip_hash or None,
            metadata=meta,
            tags=["openaw-sidecar"],
        )

        sec_type = (
            self._SecurityEventType.AUTH_SUCCESS
            if outcome == "success"
            else self._SecurityEventType.AUTH_FAILURE
        )
        self._sec_logger.log(
            self._SecurityEvent(
                event_type=sec_type,
                user_id=actor_id,
                source_ip=ip_hash or "127.0.0.1",
                target_resource=f"{target_type}:{target_id}" if target_type else action,
                success=(outcome == "success"),
                details={"action": action, **meta},
            )
        )
        return event_id


def verify_audit_chain(db_path_or_conn: Path | sqlite3.Connection) -> tuple[bool, int, str | None]:
    """Verify hash-chain integrity across every row in audit_log."""
    close_after = False
    if isinstance(db_path_or_conn, Path):
        conn = get_sync_conn(db_path_or_conn)
        close_after = True
    else:
        conn = db_path_or_conn

    try:
        rows = conn.execute(
            """
            SELECT id, event_id, timestamp, category, severity, action,
                   actor_id, target_type, target_id, outcome, ip_hash,
                   metadata_json, prev_hash, entry_hash
            FROM audit_log
            ORDER BY id ASC;
            """
        ).fetchall()
        expected_prev = GENESIS_HASH
        count = 0
        for row in rows:
            count += 1
            if row["prev_hash"] != expected_prev:
                return False, count, f"prev_hash mismatch at row id={row['id']}"
            body = {
                "event_id": row["event_id"],
                "timestamp": row["timestamp"],
                "category": row["category"],
                "severity": row["severity"],
                "action": row["action"],
                "actor_id": row["actor_id"],
                "target_type": row["target_type"],
                "target_id": row["target_id"],
                "outcome": row["outcome"],
                "ip_hash": row["ip_hash"],
                "metadata_json": row["metadata_json"],
            }
            expected_entry = digest_record(expected_prev, body)
            if row["entry_hash"] != expected_entry:
                return False, count, f"entry_hash mismatch at row id={row['id']}"
            expected_prev = row["entry_hash"]
        return True, count, None
    finally:
        if close_after:
            conn.close()

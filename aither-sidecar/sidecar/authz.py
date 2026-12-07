"""AitherRBAC, DirectoryStore, awbac Policy, and local auth custody."""

from __future__ import annotations

import asyncio
import concurrent.futures
import hashlib
import json
import secrets
import sqlite3
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import HTTPException, Request

from sidecar.config import Settings
from sidecar.db import get_sync_conn
from sidecar.security import (
    _RESERVED_USERNAMES,
    SIDECAR_SESSION_COOKIE,
    get_configured_site_admin_logins,
    hash_ip,
    parse_all_cookie_values,
    sanitize_plain_text,
    username_variants,
    validate_email,
    validate_password_complexity,
    validate_username,
    verify_password_strict,
)


_BLOCKED_RESERVED_LOGINS = frozenset({"demo", "david", "wizzense", "root", "admin", "system", "public", "aither"})


@dataclass(frozen=True)
class Principal:
    user_id: str
    username: str
    email: str
    display_name: str
    role: str
    is_active: bool
    banned_at: str | None
    auth_type: Literal["cookie", "bearer"]
    session_id: str | None = None
    scopes: tuple[str, ...] = ("*",)


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def init_directory_store(settings: Settings) -> Any:
    """Initialize DirectoryStore in SQLite mode with background maintenance disabled."""
    from lib.directory.DirectoryStore import DirectoryStore

    DirectoryStore._background_maintenance = False
    return DirectoryStore(db_path=settings.directory_db_path)


def init_rbac(settings: Settings) -> Any:
    """Initialize AitherRBAC in sovereign SQLite mode with default accounts locked."""
    import lib.agents.AitherSecretsClient as _secrets_mod
    import lib.security.AitherRBAC as _rbac_mod

    _secrets_mod._SECRETS_SERVICE_AVAILABLE = False
    _secrets_mod._SECRETS_CHECK_TIME = float("inf")
    _rbac_mod._get_secret = None

    _rbac_mod.SQLITE_DB_PATH = settings.rbac_db_path
    _rbac_mod.ADMIN_PASSWORD_FILE = settings.data_dir / ".rbac_admin_unused"
    _rbac_mod.RBAC_DATA_DIR = settings.rbac_meta_dir
    _rbac_mod.USERS_FILE = settings.rbac_meta_dir / "users.json"
    _rbac_mod.GROUPS_FILE = settings.rbac_meta_dir / "groups.json"
    _rbac_mod.ROLES_FILE = settings.rbac_meta_dir / "roles.json"
    _rbac_mod.AUDIT_FILE = settings.rbac_meta_dir / "audit.log"
    settings.rbac_meta_dir.mkdir(parents=True, exist_ok=True)

    existing_backend = getattr(_rbac_mod, "_sqlite_backend", None)
    if existing_backend is not None and Path(existing_backend._db_path) != settings.rbac_db_path:
        try:
            existing_backend.close()
        except Exception:
            pass
        _rbac_mod._sqlite_backend = None
        _rbac_mod._manager = None
        _rbac_mod._DEFAULT_USERS_CACHE = None

    _rbac_mod._DEFAULT_ADMIN_PASSWORD = settings.admin_password
    _rbac_mod._ADMIN_PASSWORD_HASH = "!LOCKED!"
    _rbac_mod._ADMIN_PASSWORD_SOURCE = "memory"

    rbac = _rbac_mod.get_rbac_manager()

    for acct_id in ("demo", "david", "wizzense", "root", "admin"):
        user = rbac.get_user(acct_id)
        if user is not None:
            user.is_active = False
            user.password_hash = "!LOCKED!"
            user.api_key_hash = ""
            if getattr(rbac, "_sqlite_backend", None) is not None:
                rbac._sqlite_backend.save_user(user)

    return rbac


def build_awbac_policy() -> Any:
    """Build awbac segment-aware RBAC Policy covering all 4 pillars + media + aither."""
    from awbac import Policy

    policy = Policy()
    policy.role(
        "member",
        grants=[
            "auth:me:read",
            "auth:key:manage",
            "auth:session:logout",
            "auth:account:deactivate",
            "social:friend:*",
            "social:post:*",
            "social:feed:*",
            "social:group:*",
            "social:dm:*",
            "social:notification:*",
            "pro:profile:*",
            "pro:work:*",
            "pro:education:*",
            "pro:cert:*",
            "pro:connection:*",
            "pro:endorsement:*",
            "pro:job:*",
            "pro:application:*",
            "spaces:doc:*",
            "communities:post:*",
            "media:file:read",
            "media:file:create",
            "media:file:write",
            "aionyn:service:read",
            "aionyn:service:manage",
            "aither:catalog:read",
            "aither:catalog:manage",
            "aither:status:read",
            "aither:permit:verify",
            "oidc:authorize",
        ],
    )
    policy.role(
        "moderator",
        grants=[
            "communities:mod:*",
            "social:mod:*",
            "reports:resolve",
        ],
        inherits=["member"],
    )
    policy.role(
        "admin",
        grants=[
            "admin:**",
            "auth:**",
            "aionyn:**",
            "oidc:**",
            "aither:**",
            "media:**",
            "social:**",
            "pro:**",
            "spaces:**",
            "communities:**",
        ],
        inherits=["moderator"],
    )
    return policy


def check_awbac_permission(app_state: Any, user_id: str, role: str, permission: str) -> Any:
    from awbac import Decision

    policy = build_awbac_policy()
    policy.assign(user_id, role or "member")
    decision = policy.check(user_id, permission)
    if not decision.allowed:
        return decision

    rbac = getattr(app_state, "rbac", None)
    if rbac is not None:
        rbac_user = rbac.get_user(user_id)
        if rbac_user is not None and not rbac_user.is_active:
            return Decision(False, "user is inactive in AitherRBAC")

    return decision


async def revoke_user_oidc_grants(app_state: Any, user_id: str) -> None:
    import time

    bridge = getattr(app_state, "bridge", None)
    if bridge is None:
        return
    oidc = getattr(bridge, "oidc_provider", None)
    if oidc is not None:
        now_ts = time.time()
        rev_cids: list[str] = []
        for cid in list(getattr(oidc, "_clients", {}).keys()):
            rev_cids.append(cid)
            try:
                await oidc.revoke_grant(user_id, cid)
            except Exception:
                pass
        settings = getattr(app_state, "settings", None)
        if settings is not None and getattr(settings, "db_path", None) is not None and rev_cids:
            try:
                conn = get_sync_conn(settings.db_path)
                try:
                    conn.execute("BEGIN IMMEDIATE;")
                    for cid in rev_cids:
                        conn.execute(
                            """
                            INSERT INTO oidc_revocations (kind, target_id, user_id, revoked_at)
                            VALUES ('user_grant', ?, ?, ?)
                            ON CONFLICT(kind, target_id) DO UPDATE SET revoked_at = excluded.revoked_at;
                            """,
                            (f"{user_id}:{cid}", user_id, now_ts),
                        )
                    conn.execute("COMMIT;")
                finally:
                    conn.close()
            except Exception:
                pass
        store = getattr(oidc, "_store", None)
        fb = getattr(store, "_fallback", None) if store is not None else None
        if fb is not None:
            with fb._lock:
                dead_keys: list[str] = []
                for k, (raw_val, _exp) in fb._store.items():
                    if k.startswith(("auth:oidc:at:", "auth:oidc:code:", "auth:oidc:id_jti:", "auth:aionyn:entitlement:")):
                        try:
                            parsed = json.loads(raw_val)
                            if parsed.get("user_id") == user_id:
                                dead_keys.append(k)
                        except Exception:
                            pass
                for k in dead_keys:
                    fb._store.pop(k, None)


def revoke_user_oidc_grants_sync(app_state: Any, user_id: str) -> None:
    try:
        asyncio.get_running_loop()
        in_loop = True
    except RuntimeError:
        in_loop = False

    if not in_loop:
        asyncio.run(revoke_user_oidc_grants(app_state, user_id))
        return

    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        pool.submit(asyncio.run, revoke_user_oidc_grants(app_state, user_id)).result(timeout=5.0)


def _issue_session(
    app_state: Any,
    *,
    user_id: str,
    username: str,
    auth_method: str,
    client_ip: str,
) -> tuple[str, str]:
    settings: Settings = app_state.settings
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    session_id = f"ses_{uuid.uuid4().hex}"
    csrf_secret = secrets.token_urlsafe(24)
    ip_h = hash_ip(client_ip, settings.secret_key)
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    expires_at = (now_dt + timedelta(seconds=settings.session_ttl_seconds)).strftime(
        "%Y-%m-%dT%H:%M:%S.%fZ"
    )

    conn = get_sync_conn(settings.db_path)
    try:
        conn.execute("BEGIN IMMEDIATE;")
        conn.execute(
            """
            INSERT INTO sessions (id, user_id, token_hash, csrf_secret, ip_hash, expires_at)
            VALUES (?, ?, ?, ?, ?, ?);
            """,
            (session_id, user_id, token_hash, csrf_secret, ip_h, expires_at),
        )
        conn.execute("COMMIT;")
    finally:
        conn.close()

    app_state.directory_store.store_session(
        token_hash=token_hash,
        user_id=user_id,
        username=username,
        user_type="human",
        tenant_id="sovereign",
        tenant_slug="sovereign",
        created_at=now_iso,
        expires_at=expires_at,
        auth_method=auth_method,
    )
    bridge = getattr(app_state, "bridge", None)
    if bridge is not None and getattr(bridge, "session_manager", None) is not None:
        bridge.session_manager.create_session(
            identity_id=user_id,
            session_id=session_id,
            metadata={"auth_method": auth_method},
        )

    return raw_token, csrf_secret


def register_local_user(
    app_state: Any,
    *,
    username: str,
    email: str,
    password: str,
    display_name: str = "",
    client_ip: str = "127.0.0.1",
    issue_session: bool = True,
) -> tuple[dict[str, Any], str | None, str | None]:
    settings: Settings = app_state.settings
    try:
        clean_username = validate_username(
            username,
            extra_reserved=getattr(settings, "site_admin_logins", None),
        )
        clean_email = validate_email(email)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    pw_errors = validate_password_complexity(password)
    if pw_errors:
        raise HTTPException(status_code=422, detail="; ".join(pw_errors))

    from lib.security.AitherRBAC import PasswordPolicy, RBACManager, UserType

    rbac_errors = PasswordPolicy(min_length=12, max_length=72).validate(password)
    if rbac_errors:
        raise HTTPException(status_code=422, detail="; ".join(rbac_errors))

    clean_display = sanitize_plain_text(display_name, max_length=80) or clean_username
    password_hash = RBACManager.hash_password(password)
    user_id = f"usr_{uuid.uuid4().hex}"
    now_iso = _now_iso()

    conn = get_sync_conn(settings.db_path)
    try:
        conn.execute("BEGIN IMMEDIATE;")
        try:
            conflict = conn.execute(
                "SELECT id FROM users WHERE username = ? OR email = ?;",
                (clean_username, clean_email),
            ).fetchone()
            if conflict is not None:
                raise HTTPException(status_code=409, detail="Username or email already exists")

            conn.execute(
                """
                INSERT INTO users (
                    id, username, email, display_name, password_hash, role, is_active, created_at
                ) VALUES (?, ?, ?, ?, ?, 'member', 1, ?);
                """,
                (user_id, clean_username, clean_email, clean_display, password_hash, now_iso),
            )
            conn.execute("COMMIT;")
        except HTTPException:
            conn.execute("ROLLBACK;")
            raise
        except Exception as exc:
            conn.execute("ROLLBACK;")
            raise HTTPException(status_code=500, detail=f"Registration failed: {exc}") from exc

        row = conn.execute("SELECT * FROM users WHERE id = ?;", (user_id,)).fetchone()
    finally:
        conn.close()

    try:
        app_state.rbac.create_user(
            username=clean_username,
            display_name=clean_display,
            user_type=UserType.HUMAN,
            email=clean_email,
            roles=["registered"],
            password_hash=password_hash,
            user_id=user_id,
            actor="self-register",
        )
    except Exception:
        pass

    raw_session: str | None = None
    csrf_secret: str | None = None
    if issue_session:
        raw_session, csrf_secret = _issue_session(
            app_state,
            user_id=user_id,
            username=clean_username,
            auth_method="password",
            client_ip=client_ip,
        )

    app_state.audit.record(
        action="user.register",
        category="auth",
        severity="info",
        actor_id=user_id,
        target_type="user",
        target_id=user_id,
        outcome="success",
        ip_hash=hash_ip(client_ip, settings.secret_key),
        metadata={"username": clean_username},
    )
    return {
        "user_id": row["id"],
        "username": row["username"],
        "email": row["email"],
        "display_name": row["display_name"],
        "role": row["role"],
        "is_active": bool(row["is_active"]),
    }, raw_session, csrf_secret


def authenticate_local_user(
    app_state: Any,
    *,
    username: str,
    password: str,
    client_ip: str = "127.0.0.1",
    issue_session: bool = True,
) -> tuple[dict[str, Any], str | None, str | None]:
    settings: Settings = app_state.settings
    login_key = (username or "").strip().lower()
    ip_h = hash_ip(client_ip, settings.secret_key)

    blocked_logins = (
        _BLOCKED_RESERVED_LOGINS
        | _RESERVED_USERNAMES
        | get_configured_site_admin_logins(getattr(settings, "site_admin_logins", None))
    )
    if username_variants(login_key) & blocked_logins:
        app_state.audit.record(
            action="user.login.blocked_reserved",
            category="auth",
            severity="warning",
            actor_id=None,
            target_type="user",
            target_id=login_key,
            outcome="denied",
            ip_hash=ip_h,
        )
        raise HTTPException(status_code=403, detail="Account is locked")

    dir_store = app_state.directory_store
    if dir_store.count_failed_attempts(login_key, window_seconds=900) >= 5:
        raise HTTPException(status_code=423, detail="Account temporarily locked due to failed login attempts")
    if dir_store.count_failed_attempts_by_ip(ip_h, window_seconds=3600) >= 20:
        raise HTTPException(status_code=429, detail="Too many failed login attempts from this IP")

    conn = get_sync_conn(settings.db_path)
    try:
        user_row = conn.execute(
            "SELECT * FROM users WHERE username = ? OR email = ?;",
            (login_key, login_key),
        ).fetchone()
    finally:
        conn.close()

    if user_row is None or not verify_password_strict(password, user_row["password_hash"]):
        dir_store.record_login_attempt(login_key, ip_hash=ip_h, success=False)
        app_state.audit.record(
            action="user.login.failed",
            category="auth",
            severity="warning",
            actor_id=user_row["id"] if user_row is not None else None,
            target_type="user",
            target_id=login_key,
            outcome="failure",
            ip_hash=ip_h,
        )
        raise HTTPException(status_code=401, detail="Invalid username or password")

    if int(user_row["is_active"]) != 1 or user_row["banned_at"] is not None:
        raise HTTPException(status_code=403, detail="Account is deactivated or banned")

    rbac_user = app_state.rbac.get_user(user_row["id"]) or app_state.rbac.get_user(user_row["username"])
    if rbac_user is not None and not rbac_user.is_active:
        raise HTTPException(status_code=403, detail="Account is locked in AitherRBAC")

    dir_store.clear_login_attempts(login_key)
    dir_store.record_login_attempt(login_key, ip_hash=ip_h, success=True)

    raw_session: str | None = None
    csrf_secret: str | None = None
    if issue_session:
        raw_session, csrf_secret = _issue_session(
            app_state,
            user_id=user_row["id"],
            username=user_row["username"],
            auth_method="password",
            client_ip=client_ip,
        )

    app_state.audit.record(
        action="user.login",
        category="auth",
        severity="info",
        actor_id=user_row["id"],
        target_type="user",
        target_id=user_row["id"],
        outcome="success",
        ip_hash=ip_h,
    )
    return {
        "user_id": user_row["id"],
        "username": user_row["username"],
        "email": user_row["email"],
        "display_name": user_row["display_name"],
        "role": user_row["role"],
        "is_active": bool(user_row["is_active"]),
    }, raw_session, csrf_secret


def delete_local_user(
    app_state: Any,
    *,
    username: str = "",
    user_id: str = "",
    email: str = "",
) -> dict[str, Any]:
    """Delete a local user from sidecar SQLite, DirectoryStore, OIDC grants, and AitherRBAC."""
    settings: Settings = app_state.settings
    clean_uid = (user_id or "").strip()
    clean_uname = (username or "").strip().lower()
    clean_email = (email or "").strip().lower()
    if not clean_uid and not clean_uname and not clean_email:
        raise HTTPException(status_code=400, detail="username, user_id, or email is required")

    conn = get_sync_conn(settings.db_path)
    user_row = None
    sess_rows: list[Any] = []
    try:
        if clean_uid:
            user_row = conn.execute("SELECT * FROM users WHERE id = ? LIMIT 1;", (clean_uid,)).fetchone()
        if user_row is None and clean_uname:
            user_row = conn.execute("SELECT * FROM users WHERE username = ? LIMIT 1;", (clean_uname,)).fetchone()
        if user_row is None and clean_email:
            user_row = conn.execute("SELECT * FROM users WHERE email = ? LIMIT 1;", (clean_email,)).fetchone()

        uid = str(user_row["id"]) if user_row is not None else clean_uid
        uname = str(user_row["username"]) if user_row is not None else clean_uname
        uemail = str(user_row["email"] or "") if user_row is not None else clean_email

        rbac = getattr(app_state, "rbac", None)
        rbac_user = None
        if rbac is not None:
            if uid:
                rbac_user = rbac.get_user(uid)
            if rbac_user is None and uname:
                rbac_user = rbac.get_user_by_username(uname)
            if rbac_user is None and uemail:
                rbac_user = rbac.get_user_by_email(uemail) if hasattr(rbac, "get_user_by_email") else None

        if user_row is None and rbac_user is None:
            raise HTTPException(status_code=404, detail="User not found")

        if rbac_user is not None:
            if getattr(rbac_user, "is_system", False):
                raise HTTPException(status_code=400, detail="Cannot delete system user")
            try:
                rbac.delete_user(rbac_user.id, actor="admin-delete")
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

        if user_row is not None:
            conn.execute("BEGIN IMMEDIATE;")
            try:
                sess_rows = conn.execute(
                    "SELECT id, token_hash FROM sessions WHERE user_id = ?;",
                    (uid,),
                ).fetchall()
                conn.execute("DELETE FROM sessions WHERE user_id = ?;", (uid,))
                conn.execute("DELETE FROM users WHERE id = ?;", (uid,))
                conn.execute("COMMIT;")
            except Exception as exc:
                conn.execute("ROLLBACK;")
                raise HTTPException(status_code=500, detail=f"Failed to delete sidecar user: {exc}") from exc
    finally:
        conn.close()

    dir_store = getattr(app_state, "directory_store", None)
    if dir_store is not None:
        for target_uid in {x for x in (uid, getattr(rbac_user, "id", "")) if x}:
            try:
                dir_store.delete_sessions_for_user(target_uid)
            except Exception:
                pass
        for s_row in sess_rows:
            try:
                dir_store.delete_session(s_row["token_hash"])
            except Exception:
                pass
        for attempt_key in {x.lower() for x in (uname, uemail, clean_uname, clean_email) if x}:
            try:
                dir_store.clear_login_attempts(attempt_key)
            except Exception:
                pass

    bridge = getattr(app_state, "bridge", None)
    if bridge is not None and getattr(bridge, "session_manager", None) is not None and uid:
        for s_row in sess_rows:
            try:
                bridge.session_manager.revoke_session(uid, s_row["id"])
            except Exception:
                pass

    for target_uid in {x for x in (uid, getattr(rbac_user, "id", "")) if x}:
        try:
            revoke_user_oidc_grants_sync(app_state, target_uid)
        except Exception:
            pass

    app_state.audit.record(
        action="user.delete",
        category="auth",
        severity="info",
        actor_id=None,
        target_type="user",
        target_id=uid or getattr(rbac_user, "id", uname),
        outcome="success",
        metadata={"username": uname or getattr(rbac_user, "username", "")},
    )
    return {
        "ok": True,
        "deleted": True,
        "user_id": uid or getattr(rbac_user, "id", ""),
        "username": uname or getattr(rbac_user, "username", ""),
    }


def verify_sidecar_session_token(app_state: Any, raw_token: str) -> Principal | None:
    if not raw_token:
        return None
    settings: Settings = app_state.settings
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    dir_session = app_state.directory_store.get_session(token_hash)
    if not dir_session:
        return None

    conn = get_sync_conn(settings.db_path)
    try:
        row = conn.execute(
            """
            SELECT s.id AS session_id, s.user_id, s.expires_at, s.revoked_at,
                   u.username, u.email, u.display_name, u.role, u.is_active, u.banned_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?;
            """,
            (token_hash,),
        ).fetchone()
    except sqlite3.Error:
        return None
    finally:
        conn.close()

    if row is None or row["revoked_at"] is not None:
        return None
    try:
        exp_dt = datetime.fromisoformat(row["expires_at"].replace("Z", "+00:00"))
        if exp_dt <= datetime.now(timezone.utc):
            return None
    except Exception:
        return None

    if row["user_id"] != dir_session.get("user_id"):
        return None
    if int(row["is_active"]) != 1 or row["banned_at"] is not None:
        return None

    return Principal(
        user_id=row["user_id"],
        username=row["username"],
        email=row["email"],
        display_name=row["display_name"],
        role=row["role"],
        is_active=True,
        banned_at=None,
        auth_type="cookie",
        session_id=row["session_id"],
        scopes=("*",),
    )


def revoke_sidecar_session(app_state: Any, raw_token: str) -> bool:
    if not raw_token:
        return False
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    now_iso = _now_iso()
    row = None
    conn = get_sync_conn(app_state.settings.db_path)
    try:
        conn.execute("BEGIN IMMEDIATE;")
        row = conn.execute(
            "SELECT id, user_id FROM sessions WHERE token_hash = ? AND revoked_at IS NULL;",
            (token_hash,),
        ).fetchone()
        cur = conn.execute(
            "UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL;",
            (now_iso, token_hash),
        )
        conn.execute("COMMIT;")
        changed = cur.rowcount > 0
    finally:
        conn.close()
    try:
        app_state.directory_store.delete_session(token_hash)
    except Exception:
        pass
    try:
        bridge = getattr(app_state, "bridge", None)
        if row is not None and bridge is not None and getattr(bridge, "session_manager", None) is not None:
            bridge.session_manager.revoke_session(row["user_id"], row["id"])
    except Exception:
        pass
    return changed


def resolve_request_principal(request: Request) -> Principal | None:
    cookie_header = request.headers.get("cookie", "")
    for raw_token in reversed(parse_all_cookie_values(cookie_header, SIDECAR_SESSION_COOKIE)):
        principal = verify_sidecar_session_token(request.app.state, raw_token)
        if principal is not None:
            return principal

    auth_header = request.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        raw = auth_header[7:].strip()
        principal = verify_sidecar_session_token(request.app.state, raw)
        if principal is not None:
            return principal
    return None

"""Privileged internal IPC endpoints (all gated by X-Aither-Sidecar-Secret)."""

from __future__ import annotations

import base64
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, Field

from sidecar.audit import verify_audit_chain
from sidecar.authz import (
    authenticate_local_user,
    check_awbac_permission,
    delete_local_user,
    register_local_user,
    revoke_sidecar_session,
    verify_sidecar_session_token,
)
from sidecar.media_validators import sanitize_original_filename, validate_media_upload
from sidecar.permits import (
    Denied,
    MemorySpend,
    PermitError,
    parse_keyset_issuers,
    verify_permit_strict,
)
from sidecar.security import require_internal_secret, validate_public_url


router = APIRouter(
    prefix="/internal",
    tags=["internal"],
    dependencies=[Depends(require_internal_secret)],
)


class InternalRegisterRequest(BaseModel):
    username: str
    email: str
    password: str
    display_name: str = ""
    client_ip: str = "127.0.0.1"
    issue_session: bool = False


class InternalLoginRequest(BaseModel):
    username: str
    password: str
    client_ip: str = "127.0.0.1"
    issue_session: bool = False


class InternalTokenRequest(BaseModel):
    token: str = Field(..., min_length=8)


class InternalTokenStatusRequest(BaseModel):
    token: str = ""
    jti: str = ""
    sub: str = ""
    aud: str = ""
    iat: int = 0


class InternalDeleteUserRequest(BaseModel):
    username: str = ""
    user_id: str = ""
    email: str = ""


class AionynActionRequest(BaseModel):
    user_id: str = Field(..., min_length=1)


class AuthzCheckRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    role: str = "member"
    permission: str = Field(..., min_length=1)


class PermitMintRequest(BaseModel):
    sub: str = Field(..., min_length=1)
    act_for: str = ""
    audience: str | None = None
    scope: list[str] = Field(default_factory=list)
    ttl_s: int = 300


class PermitVerifyRequest(BaseModel):
    token: str = Field(..., min_length=5)
    audience: str | None = None
    action: str | None = None
    amount: int | None = None
    currency: str | None = None
    keyset: dict[str, Any] | None = None


class ValidateUploadJsonRequest(BaseModel):
    filename: str
    content_type: str = ""
    data_b64: str


class ValidateUrlRequest(BaseModel):
    url: str
    allow_http: bool = False
    timeout: float = 5.0


class AuditRecordRequest(BaseModel):
    action: str = Field(..., min_length=1)
    category: str = "security"
    severity: str = "info"
    actor_id: str | None = None
    target_type: str = ""
    target_id: str = ""
    outcome: str = "success"
    ip_hash: str = ""
    metadata: dict[str, Any] = Field(default_factory=dict)


@router.post("/auth/register", status_code=201)
async def internal_register(payload: InternalRegisterRequest, request: Request) -> dict[str, Any]:
    user, raw_session, _ = register_local_user(
        request.app.state,
        username=payload.username,
        email=payload.email,
        password=payload.password,
        display_name=payload.display_name,
        client_ip=payload.client_ip,
        issue_session=payload.issue_session,
    )
    resp: dict[str, Any] = {"ok": True, "user": user, **user}
    if raw_session is not None:
        resp["session_token"] = raw_session
    return resp


@router.post("/auth/login")
async def internal_login(payload: InternalLoginRequest, request: Request) -> dict[str, Any]:
    user, raw_session, _ = authenticate_local_user(
        request.app.state,
        username=payload.username,
        password=payload.password,
        client_ip=payload.client_ip,
        issue_session=payload.issue_session,
    )
    resp: dict[str, Any] = {"ok": True, "user": user, **user}
    if raw_session is not None:
        resp["session_token"] = raw_session
    return resp


@router.post("/auth/verify-session")
async def internal_verify_session(payload: InternalTokenRequest, request: Request) -> dict[str, Any]:
    principal = verify_sidecar_session_token(request.app.state, payload.token)
    if principal is None:
        return {"valid": False}
    return {
        "valid": True,
        "user_id": principal.user_id,
        "username": principal.username,
        "email": principal.email,
        "display_name": principal.display_name,
        "role": principal.role,
    }


@router.post("/auth/logout")
async def internal_logout(payload: InternalTokenRequest, request: Request) -> dict[str, bool]:
    revoked = revoke_sidecar_session(request.app.state, payload.token)
    return {"revoked": revoked}


@router.post("/auth/token-status")
async def internal_auth_token_status(payload: InternalTokenStatusRequest, request: Request) -> dict[str, Any]:
    from lib.security.OIDCProvider import _NS_FAMILY_REVOKED, _NS_ID_JTI, _NS_JTI_REVOKED, _NS_TOKEN
    from sidecar.db import get_sync_conn
    from sidecar.oidc_router import _is_user_active_and_unbanned

    db_path = request.app.state.settings.db_path
    oidc = request.app.state.bridge.oidc_provider
    sub = str(payload.sub or "").strip()
    jti = str(payload.jti or "").strip()
    aud = str(payload.aud or "").strip()
    iat = int(payload.iat or 0)
    raw_token = str(payload.token or "").strip()

    if sub and not _is_user_active_and_unbanned(db_path, sub):
        return {"active": False, "revoked": True, "reason": "user_inactive"}

    conn = get_sync_conn(db_path)
    try:
        if jti:
            if await oidc._store.get(_NS_JTI_REVOKED, jti):
                return {"active": False, "revoked": True, "reason": "jti_revoked"}
            row_jti = conn.execute(
                "SELECT revoked_at FROM oidc_revocations WHERE kind = 'jti' AND target_id = ? LIMIT 1;",
                (jti,),
            ).fetchone()
            if row_jti is not None:
                return {"active": False, "revoked": True, "reason": "jti_revoked"}

            jti_meta = await oidc._store.get(_NS_ID_JTI, jti)
            if jti_meta:
                fam = str(jti_meta.get("family_id") or "")
                if fam:
                    if await oidc._store.get(_NS_FAMILY_REVOKED, fam):
                        return {"active": False, "revoked": True, "reason": "family_revoked"}
                    row_fam = conn.execute(
                        "SELECT revoked_at FROM oidc_revocations WHERE kind = 'family' AND target_id = ? LIMIT 1;",
                        (fam,),
                    ).fetchone()
                    if row_fam is not None:
                        return {"active": False, "revoked": True, "reason": "family_revoked"}
                if await oidc._grant_revoked_for(jti_meta):
                    return {"active": False, "revoked": True, "reason": "grant_revoked"}
                meta_uid = str(jti_meta.get("user_id") or "")
                if meta_uid and not _is_user_active_and_unbanned(db_path, meta_uid):
                    return {"active": False, "revoked": True, "reason": "user_inactive"}

        if sub and aud:
            if await oidc._grant_revoked_for({"user_id": sub, "client_id": aud, "created_at": iat}):
                return {"active": False, "revoked": True, "reason": "grant_revoked"}
            row_grant = conn.execute(
                "SELECT revoked_at FROM oidc_revocations WHERE kind = 'user_grant' AND target_id = ? LIMIT 1;",
                (f"{sub}:{aud}",),
            ).fetchone()
            if row_grant is not None and float(iat) <= float(row_grant["revoked_at"]):
                return {"active": False, "revoked": True, "reason": "grant_revoked"}

        if raw_token:
            token_data = await oidc._store.get(_NS_TOKEN, raw_token)
            if not token_data or token_data.get("type") == "refresh":
                return {"active": False, "revoked": True, "reason": "token_revoked_or_missing"}
            if await oidc._token_family_revoked(token_data) or await oidc._grant_revoked_for(token_data):
                return {"active": False, "revoked": True, "reason": "token_revoked"}
            fam = str(token_data.get("family_id") or "")
            if fam:
                row_fam2 = conn.execute(
                    "SELECT revoked_at FROM oidc_revocations WHERE kind = 'family' AND target_id = ? LIMIT 1;",
                    (fam,),
                ).fetchone()
                if row_fam2 is not None:
                    return {"active": False, "revoked": True, "reason": "family_revoked"}
            t_uid = str(token_data.get("user_id") or "")
            if t_uid and not _is_user_active_and_unbanned(db_path, t_uid):
                return {"active": False, "revoked": True, "reason": "user_inactive"}
    finally:
        conn.close()

    return {"active": True, "revoked": False, "reason": ""}


@router.post("/auth/delete-user")
async def internal_delete_user(payload: InternalDeleteUserRequest, request: Request) -> dict[str, Any]:
    return delete_local_user(
        request.app.state,
        username=payload.username,
        user_id=payload.user_id,
        email=payload.email,
    )


@router.delete("/auth/users/{username}")
async def internal_delete_user_by_path(username: str, request: Request) -> dict[str, Any]:
    return delete_local_user(request.app.state, username=username)


@router.get("/health")
async def internal_health(request: Request) -> dict[str, Any]:
    boot_nonce = str(getattr(request.app.state, "boot_nonce", "") or "")
    return {"status": "ok", "boot_nonce": boot_nonce}


@router.get("/aionyn/catalog")
async def internal_aionyn_catalog(
    request: Request,
    user_id: str = Query(..., min_length=1),
) -> dict[str, Any]:
    return await request.app.state.bridge.aionyn_catalog.view(user_id)


@router.post("/aionyn/services/{service_key}/activate")
async def internal_aionyn_activate(
    service_key: str,
    payload: AionynActionRequest,
    request: Request,
) -> dict[str, Any]:
    from lib.security.aionyn_catalog import AionynError

    try:
        return await request.app.state.bridge.aionyn_catalog.activate(payload.user_id, service_key)
    except AionynError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc


@router.post("/aionyn/services/{service_key}/deactivate")
async def internal_aionyn_deactivate(
    service_key: str,
    payload: AionynActionRequest,
    request: Request,
) -> dict[str, Any]:
    from lib.security.aionyn_catalog import AionynError

    try:
        return await request.app.state.bridge.aionyn_catalog.deactivate(payload.user_id, service_key)
    except AionynError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc


@router.post("/authz/check")
async def internal_authz_check(payload: AuthzCheckRequest, request: Request) -> dict[str, Any]:
    decision = check_awbac_permission(
        request.app.state,
        payload.user_id,
        payload.role,
        payload.permission,
    )
    return {"allowed": bool(decision.allowed), "reason": str(decision.reason or "")}


@router.post("/permits/mint")
async def internal_permits_mint(payload: PermitMintRequest, request: Request) -> dict[str, Any]:
    bridge = request.app.state.bridge
    settings = request.app.state.settings
    audience = payload.audience or settings.base_url
    try:
        token = bridge.awpermit_issuer.mint(
            sub=payload.sub,
            act_for=payload.act_for or payload.sub,
            aud=audience,
            scope=payload.scope,
            ttl_s=payload.ttl_s,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "token": token,
        "issuer": settings.base_url,
        "audience": audience,
        "keyset": bridge.awpermit_issuer.keyset(),
    }


@router.post("/permits/verify")
async def internal_permits_verify(payload: PermitVerifyRequest, request: Request) -> dict[str, Any]:
    bridge = request.app.state.bridge
    settings = request.app.state.settings
    audience = payload.audience or settings.base_url
    try:
        issuers = (
            parse_keyset_issuers(payload.keyset)
            if payload.keyset is not None
            else {settings.base_url: [bridge.awpermit_verify_key]}
        )
        permit = verify_permit_strict(
            payload.token,
            audience=audience,
            issuers=issuers,
            action=payload.action,
            amount=payload.amount,
            currency=payload.currency,
            spend=MemorySpend() if (payload.amount is not None) else None,
        )
    except PermitError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Denied as exc:
        raise HTTPException(status_code=403, detail=exc.reason) from exc

    return {
        "valid": True,
        "permit": {
            "iss": permit.iss,
            "kid": permit.kid,
            "sub": permit.sub,
            "act_for": permit.act_for,
            "aud": permit.aud,
            "scope": list(permit.scope),
            "iat": permit.iat,
            "exp": permit.exp,
            "nonce": permit.nonce,
        },
    }


@router.post("/security/validate-upload")
async def internal_validate_upload(
    request: Request,
    file: UploadFile | None = File(default=None),
) -> dict[str, Any]:
    ctype = (request.headers.get("content-type") or "").lower()
    if file is not None:
        raw = await file.read()
        filename = sanitize_original_filename(file.filename or "upload")
        declared_ct = file.content_type or ""
    elif "application/json" in ctype:
        body = ValidateUploadJsonRequest.model_validate(await request.json())
        try:
            raw = base64.b64decode(body.data_b64, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid base64 payload: {exc}") from exc
        filename = sanitize_original_filename(body.filename)
        declared_ct = body.content_type
    else:
        raise HTTPException(status_code=400, detail="Send multipart file or JSON data_b64")

    verdict = validate_media_upload(raw, filename, declared_ct)
    return {
        "valid": True,
        "ext": verdict.ext,
        "mime_type": verdict.mime_type,
        "size_bytes": verdict.size_bytes,
        "width": verdict.width,
        "height": verdict.height,
    }


@router.post("/security/validate-url")
async def internal_validate_url(payload: ValidateUrlRequest) -> dict[str, Any]:
    from lib.security.url_guard import URLValidationError

    try:
        verdict = validate_public_url(
            payload.url,
            allow_http=payload.allow_http,
            timeout=payload.timeout,
        )
    except URLValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": str(exc)}) from exc

    return {
        "valid": True,
        "scheme": verdict.scheme,
        "hostname": verdict.hostname,
        "resolved_ips": list(verdict.resolved_ips),
    }


@router.post("/audit/record")
async def internal_audit_record(payload: AuditRecordRequest, request: Request) -> dict[str, str]:
    event_id = request.app.state.audit.record(
        action=payload.action,
        category=payload.category,
        severity=payload.severity,
        actor_id=payload.actor_id,
        target_type=payload.target_type,
        target_id=payload.target_id,
        outcome=payload.outcome,
        ip_hash=payload.ip_hash,
        metadata=payload.metadata,
    )
    return {"event_id": event_id}


@router.get("/audit/verify")
async def internal_audit_verify(request: Request) -> dict[str, Any]:
    ok, count, err = verify_audit_chain(request.app.state.settings.db_path)
    return {"valid": ok, "count": count, "error": err}


@router.get("/audit/status")
async def internal_audit_status(request: Request) -> dict[str, Any]:
    return request.app.state.audit.event_store.get_status()


@router.get("/aither/status")
async def internal_aither_status(request: Request) -> dict[str, Any]:
    from lib.agent_packs import pack_surface
    from lib.core.DeploymentMode import get_mode
    from lib.core.edition_guard import edition_summary

    bridge = request.app.state.bridge
    surface = pack_surface.build_surface(force=True)
    edition = edition_summary(bridge.license_manager)
    session_stats = request.app.state.directory_store.session_stats()
    audit_status = request.app.state.audit.event_store.get_status()
    oidc_status = bridge.oidc_provider.get_status()
    rbac_summary = request.app.state.rbac.get_summary()

    return {
        "deployment_mode": get_mode().value,
        "pack_surface": {
            "packs": surface["packs"],
            "tools": len(surface["tools"]),
            "skills": len(surface["skills"]),
        },
        "edition": edition,
        "directory": session_stats,
        "audit": audit_status,
        "oidc": oidc_status,
        "rbac": rbac_summary,
    }

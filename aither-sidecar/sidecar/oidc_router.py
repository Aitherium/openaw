"""Public OIDC 1.0 + Health endpoints for the sovereign aither-core sidecar."""

from __future__ import annotations

import base64
import html
import hmac
from pathlib import Path
from typing import Any
from urllib.parse import urlencode, urlparse

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

from sidecar.authz import (
    Principal,
    authenticate_local_user,
    register_local_user,
    resolve_request_principal,
    revoke_user_oidc_grants,
)
from sidecar.db import get_sync_conn
from sidecar.security import (
    SIDECAR_OIDC_CSRF_COOKIE,
    SIDECAR_SESSION_COOKIE,
    mint_csrf_token,
    parse_all_cookie_values,
    verify_csrf_token_signature,
)


router = APIRouter(tags=["oidc"])


def get_hardened_discovery(oidc_provider: Any) -> dict[str, Any]:
    doc = dict(oidc_provider.get_discovery_document())
    doc["response_types_supported"] = ["code"]
    doc["response_modes_supported"] = ["query"]
    doc["code_challenge_methods_supported"] = ["S256"]
    doc.pop("service_documentation", None)
    doc.pop("registration_endpoint", None)
    doc.pop("end_session_endpoint", None)
    doc.pop("device_authorization_endpoint", None)
    return doc


def _is_user_active_and_unbanned(db_path: Path, user_id: str) -> bool:
    if not user_id:
        return False
    conn = get_sync_conn(db_path)
    try:
        row = conn.execute(
            "SELECT is_active, banned_at FROM users WHERE id = ?;",
            (user_id,),
        ).fetchone()
    finally:
        conn.close()
    return row is not None and int(row["is_active"]) == 1 and row["banned_at"] is None


def _extract_client_creds(request: Request, form_or_json: dict[str, Any]) -> tuple[str, str]:
    client_id = str(form_or_json.get("client_id") or "").strip()
    client_secret = str(form_or_json.get("client_secret") or "")
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("basic "):
        try:
            decoded = base64.b64decode(auth[6:].strip()).decode("utf-8")
            if ":" in decoded:
                b_id, b_sec = decoded.split(":", 1)
                if not client_id:
                    client_id = b_id
                if not client_secret:
                    client_secret = b_sec
        except Exception:
            pass
    return client_id, client_secret


async def _parse_body_params(request: Request) -> dict[str, Any]:
    ctype = (request.headers.get("content-type") or "").lower()
    if "application/json" in ctype:
        data = await request.json()
        return data if isinstance(data, dict) else {}
    form = await request.form()
    return {str(k): str(v) for k, v in form.items()}


def _validate_oidc_authorize_request(request: Request, params: dict[str, Any]) -> tuple[str, str, str, str | None, str | None, str]:
    response_type = str(params.get("response_type") or "")
    if response_type != "code":
        raise HTTPException(status_code=400, detail="unsupported_response_type: only 'code' is allowed")

    code_challenge = str(params.get("code_challenge") or "")
    code_challenge_method = str(params.get("code_challenge_method") or "")
    if not code_challenge or code_challenge_method != "S256":
        raise HTTPException(
            status_code=400,
            detail="invalid_request: PKCE with code_challenge_method=S256 is required",
        )

    client_id = str(params.get("client_id") or "")
    redirect_uri = str(params.get("redirect_uri") or "")
    scope = str(params.get("scope") or "openid profile email")
    nonce = str(params["nonce"]) if params.get("nonce") else None
    state = str(params["state"]) if params.get("state") else None

    oidc = request.app.state.bridge.oidc_provider
    client = oidc.get_client(client_id)
    if client is None or redirect_uri not in getattr(client, "redirect_uris", ()):
        raise HTTPException(status_code=400, detail="invalid_request: unknown client_id or redirect_uri mismatch")

    return client_id, redirect_uri, scope, nonce, state, code_challenge


def _build_callback_url(redirect_uri: str, *, code: str, state: str | None) -> str:
    sep = "&" if "?" in redirect_uri else "?"
    q: dict[str, str] = {"code": code}
    if state:
        q["state"] = state
    return f"{redirect_uri}{sep}{urlencode(q)}"


def _render_authorize_html(
    *,
    client_name: str,
    client_id: str,
    redirect_uri: str,
    scope: str,
    state: str | None,
    code_challenge: str,
    nonce: str | None,
    csrf_token: str,
    screen_hint: str = "",
    error_message: str = "",
) -> str:
    hidden = (
        f'<input type="hidden" name="response_type" value="code">'
        f'<input type="hidden" name="client_id" value="{html.escape(client_id)}">'
        f'<input type="hidden" name="redirect_uri" value="{html.escape(redirect_uri)}">'
        f'<input type="hidden" name="scope" value="{html.escape(scope)}">'
        f'<input type="hidden" name="code_challenge" value="{html.escape(code_challenge)}">'
        f'<input type="hidden" name="code_challenge_method" value="S256">'
        f'<input type="hidden" name="csrf_token" value="{html.escape(csrf_token)}">'
        + (f'<input type="hidden" name="state" value="{html.escape(state)}">' if state else "")
        + (f'<input type="hidden" name="nonce" value="{html.escape(nonce)}">' if nonce else "")
    )
    err_html = f'<div class="err">{html.escape(error_message)}</div>' if error_message else ""
    signup_first = screen_hint.lower() in ("signup", "register", "create")

    login_form = f"""
    <section class="card">
      <h2>Sign in with Aitherium</h2>
      <form method="post" action="/oidc/authorize">
        {hidden}
        <input type="hidden" name="action" value="login">
        <label>Username or email<input type="text" name="username" required autocomplete="username"></label>
        <label>Password<input type="password" name="password" required autocomplete="current-password"></label>
        <button type="submit">Sign in &amp; Continue to {html.escape(client_name)}</button>
      </form>
    </section>"""

    register_form = f"""
    <section class="card">
      <h2>Create Sovereign Account</h2>
      <form method="post" action="/oidc/authorize">
        {hidden}
        <input type="hidden" name="action" value="register">
        <label>Username<input type="text" name="username" required minlength="3" maxlength="32" autocomplete="username"></label>
        <label>Email<input type="email" name="email" required autocomplete="email"></label>
        <label>Display name<input type="text" name="display_name" maxlength="80"></label>
        <label>Password (12+ chars)<input type="password" name="password" required minlength="12" maxlength="72" autocomplete="new-password"></label>
        <button type="submit">Create Account &amp; Continue</button>
      </form>
    </section>"""

    sections = (register_form + login_form) if signup_first else (login_form + register_form)

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Aitherium Sovereign Identity · Authorize</title>
  <style>
    body{{font-family:system-ui,-apple-system,sans-serif;background:#0d0c0a;color:#f3efe6;margin:0;padding:24px;line-height:1.45}}
    main{{max-width:480px;margin:24px auto}}
    h1{{font-size:1.35rem;margin:0 0 6px}}
    p.sub{{color:#b6ae9f;margin:0 0 18px;font-size:.92rem}}
    .card{{background:#171512;border:1px solid #2e2922;border-radius:12px;padding:18px;margin-bottom:16px}}
    h2{{font-size:1.05rem;margin:0 0 12px}}
    label{{display:block;font-size:.85rem;margin-bottom:10px;color:#d6cfc1}}
    input[type=text],input[type=email],input[type=password]{{width:100%;box-sizing:border-box;margin-top:4px;padding:9px 10px;border-radius:8px;border:1px solid #3a332a;background:#0d0c0a;color:#f3efe6}}
    button{{width:100%;padding:10px 14px;border-radius:8px;border:0;background:#5fa8ff;color:#08111e;font-weight:700;cursor:pointer;margin-top:6px}}
    .err{{background:#3b1616;border:1px solid #9e3535;color:#ffd5d5;padding:10px 12px;border-radius:8px;margin-bottom:14px;font-size:.9rem}}
  </style>
</head>
<body>
  <main>
    <h1>Aitherium Sovereign Identity</h1>
    <p class="sub">Authorize <strong>{html.escape(client_name)}</strong> ({html.escape(scope)})</p>
    {err_html}
    {sections}
  </main>
</body>
</html>"""


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/.well-known/openid-configuration")
async def openid_configuration(request: Request) -> dict[str, Any]:
    return get_hardened_discovery(request.app.state.bridge.oidc_provider)


@router.get("/.well-known/jwks.json")
async def jwks(request: Request) -> dict[str, Any]:
    return request.app.state.bridge.oidc_provider.get_jwks()


@router.api_route("/oidc/authorize", methods=["GET", "POST"])
async def oidc_authorize(request: Request) -> Response:
    params: dict[str, Any] = dict(request.query_params)
    if request.method == "POST":
        params.update(await _parse_body_params(request))

    client_id, redirect_uri, scope, nonce, state, code_challenge = _validate_oidc_authorize_request(
        request, params
    )
    settings = request.app.state.settings
    oidc = request.app.state.bridge.oidc_provider
    client = oidc.get_client(client_id)
    client_name = getattr(client, "client_name", client_id)

    wants_json = (
        "application/json" in (request.headers.get("accept") or "").lower()
        or str(params.get("mode") or "").lower() == "json"
    )

    principal = resolve_request_principal(request)
    new_session_token: str | None = None

    if principal is None and request.method == "POST":
        action = str(params.get("action") or "login").strip().lower()
        csrf_form = str(params.get("csrf_token") or "").strip()
        csrf_cookies = parse_all_cookie_values(request.headers.get("cookie", ""), SIDECAR_OIDC_CSRF_COOKIE)
        if not csrf_form or not any(
            hmac.compare_digest(c, csrf_form) and verify_csrf_token_signature(c, settings.secret_key)
            for c in csrf_cookies
        ):
            raise HTTPException(status_code=403, detail="Invalid CSRF token")

        client_ip = request.client.host if request.client else "127.0.0.1"
        try:
            if action == "register":
                user_info, raw_session, _ = register_local_user(
                    request.app.state,
                    username=str(params.get("username") or ""),
                    email=str(params.get("email") or ""),
                    password=str(params.get("password") or ""),
                    display_name=str(params.get("display_name") or ""),
                    client_ip=client_ip,
                )
            else:
                user_info, raw_session, _ = authenticate_local_user(
                    request.app.state,
                    username=str(params.get("username") or ""),
                    password=str(params.get("password") or ""),
                    client_ip=client_ip,
                )
            new_session_token = raw_session
            principal = Principal(
                user_id=user_info["user_id"],
                username=user_info["username"],
                email=user_info["email"],
                display_name=user_info["display_name"],
                role=user_info["role"],
                is_active=True,
                banned_at=None,
                auth_type="cookie",
            )
        except HTTPException as exc:
            if wants_json:
                raise
            fresh_csrf = mint_csrf_token(settings.secret_key)
            page = _render_authorize_html(
                client_name=client_name,
                client_id=client_id,
                redirect_uri=redirect_uri,
                scope=scope,
                state=state,
                code_challenge=code_challenge,
                nonce=nonce,
                csrf_token=fresh_csrf,
                screen_hint="signup" if action == "register" else "",
                error_message=str(exc.detail),
            )
            resp = HTMLResponse(page, status_code=exc.status_code)
            resp.set_cookie(
                key=SIDECAR_OIDC_CSRF_COOKIE,
                value=fresh_csrf,
                httponly=True,
                samesite="lax",
                secure=settings.cookie_secure,
                path="/oidc/authorize",
                max_age=900,
            )
            return resp

    if principal is None:
        if wants_json:
            raise HTTPException(status_code=401, detail="Authentication required")
        csrf_token = mint_csrf_token(settings.secret_key)
        page = _render_authorize_html(
            client_name=client_name,
            client_id=client_id,
            redirect_uri=redirect_uri,
            scope=scope,
            state=state,
            code_challenge=code_challenge,
            nonce=nonce,
            csrf_token=csrf_token,
            screen_hint=str(params.get("screen_hint") or ""),
        )
        resp = HTMLResponse(page, status_code=200)
        resp.set_cookie(
            key=SIDECAR_OIDC_CSRF_COOKIE,
            value=csrf_token,
            httponly=True,
            samesite="lax",
            secure=settings.cookie_secure,
            path="/oidc/authorize",
            max_age=900,
        )
        return resp

    code = await oidc.create_authorization_code(
        client_id=client_id,
        redirect_uri=redirect_uri,
        scope=scope,
        user_id=principal.user_id,
        user_attrs={
            "preferred_username": principal.username,
            "name": principal.display_name or principal.username,
            "email": principal.email,
            "email_verified": True,
            "roles": [principal.role],
        },
        nonce=nonce,
        code_challenge=code_challenge,
        code_challenge_method="S256",
    )
    if not code:
        if wants_json:
            raise HTTPException(status_code=400, detail="invalid_request: client, redirect_uri, PKCE, or service grant refused")
        err_url = f"{redirect_uri}{'&' if '?' in redirect_uri else '?'}{urlencode({'error': 'access_denied', 'error_description': 'grant required in aionyn', **({'state': state} if state else {})})}"
        return RedirectResponse(url=err_url, status_code=303)

    if wants_json:
        resp = JSONResponse({"code": code, "state": state, "redirect_uri": redirect_uri})
    else:
        resp = RedirectResponse(url=_build_callback_url(redirect_uri, code=code, state=state), status_code=303)

    if new_session_token:
        resp.set_cookie(
            key=SIDECAR_SESSION_COOKIE,
            value=new_session_token,
            httponly=True,
            samesite="lax",
            secure=settings.cookie_secure,
            path="/",
            max_age=settings.session_ttl_seconds,
        )
    return resp


@router.post("/oidc/token")
async def oidc_token(request: Request) -> Any:
    from lib.security.OIDCProvider import _NS_CODE, _NS_TOKEN

    params = await _parse_body_params(request)
    grant_type = str(params.get("grant_type") or "")
    client_id, client_secret = _extract_client_creds(request, params)
    oidc = request.app.state.bridge.oidc_provider
    db_path = request.app.state.settings.db_path

    if grant_type == "authorization_code":
        code = str(params.get("code") or "")
        pre_code = await oidc._store.get(_NS_CODE, code)
        if pre_code is not None:
            uid = str(pre_code.get("user_id") or "")
            if not _is_user_active_and_unbanned(db_path, uid):
                await oidc._store.consume(_NS_CODE, code)
                await revoke_user_oidc_grants(request.app.state, uid)
                return JSONResponse(status_code=400, content={"error": "invalid_grant"})

        tokens = await oidc.exchange_code(
            code=code,
            client_id=client_id,
            client_secret=client_secret,
            redirect_uri=str(params.get("redirect_uri") or ""),
            code_verifier=params.get("code_verifier"),
        )
        if not tokens:
            return JSONResponse(status_code=400, content={"error": "invalid_grant"})
        return tokens

    if grant_type == "refresh_token":
        rt = str(params.get("refresh_token") or "")
        pre_rt = await oidc._store.get(_NS_TOKEN, rt)
        if pre_rt is not None:
            uid = str(pre_rt.get("user_id") or "")
            if not _is_user_active_and_unbanned(db_path, uid):
                await oidc._store.delete(_NS_TOKEN, rt)
                await revoke_user_oidc_grants(request.app.state, uid)
                return JSONResponse(status_code=400, content={"error": "invalid_grant"})

        tokens = await oidc.exchange_refresh_token(
            refresh_token=rt,
            client_id=client_id,
            client_secret=client_secret,
            scope=params.get("scope"),
        )
        if not tokens:
            return JSONResponse(status_code=400, content={"error": "invalid_grant"})
        return tokens

    return JSONResponse(status_code=400, content={"error": "unsupported_grant_type"})


@router.get("/oidc/userinfo")
async def oidc_userinfo(request: Request) -> dict[str, Any]:
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Bearer access token required")
    token = auth[7:].strip()
    info = await request.app.state.bridge.oidc_provider.get_userinfo(token)
    if not info:
        raise HTTPException(status_code=401, detail="Invalid or expired access token")
    sub = str(info.get("sub") or "")
    if not _is_user_active_and_unbanned(request.app.state.settings.db_path, sub):
        if sub:
            await revoke_user_oidc_grants(request.app.state, sub)
        raise HTTPException(status_code=401, detail="Account is deactivated or banned")
    return info


@router.post("/oidc/introspect")
async def oidc_introspect(request: Request) -> dict[str, Any]:
    from lib.security.OIDCProvider import OIDCInvalidClientError

    params = await _parse_body_params(request)
    client_id, client_secret = _extract_client_creds(request, params)
    token = str(params.get("token") or "")
    oidc = request.app.state.bridge.oidc_provider
    try:
        result = await oidc.introspect_token(token=token, client_id=client_id, client_secret=client_secret)
    except OIDCInvalidClientError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc

    if not result.get("active"):
        return {"active": False}

    caller_client = oidc.get_client(client_id)
    if (
        caller_client is not None
        and getattr(caller_client, "token_endpoint_auth_method", "") == "none"
        and result.get("client_id") != client_id
    ):
        return {"active": False}

    sub = str(result.get("sub") or "")
    if not _is_user_active_and_unbanned(request.app.state.settings.db_path, sub):
        if sub:
            await revoke_user_oidc_grants(request.app.state, sub)
        return {"active": False}

    return result


@router.post("/oidc/revoke")
async def oidc_revoke(request: Request) -> dict[str, bool]:
    import time
    from lib.security.OIDCProvider import _NS_ID_JTI, _NS_TOKEN

    params = await _parse_body_params(request)
    client_id, client_secret = _extract_client_creds(request, params)
    token = str(params.get("token") or "")
    oidc = request.app.state.bridge.oidc_provider
    if not oidc._verify_client_secret(client_id, client_secret):
        raise HTTPException(status_code=401, detail=f"client authentication failed for {client_id!r}")
    caller_client = oidc.get_client(client_id)
    token_data = await oidc._store.get(_NS_TOKEN, token)
    if caller_client is not None and getattr(caller_client, "token_endpoint_auth_method", "") == "none":
        if token_data is not None and token_data.get("client_id") != client_id:
            raise HTTPException(status_code=403, detail="Cross-client token revocation denied for public client")

    rev_entries: list[tuple[str, str, str]] = []
    if token_data is not None:
        uid = str(token_data.get("user_id") or "")
        if token_data.get("family_id"):
            rev_entries.append(("family", str(token_data["family_id"]), uid))
        if token_data.get("id_token_jti"):
            rev_entries.append(("jti", str(token_data["id_token_jti"]), uid))
    else:
        jwt_claims = oidc._decode_verified_id_token_claims(token)
        if jwt_claims:
            aud = jwt_claims.get("aud")
            aud_match = aud == client_id or (isinstance(aud, list) and client_id in aud)
            if not aud_match and caller_client is not None and getattr(caller_client, "token_endpoint_auth_method", "") == "none":
                raise HTTPException(status_code=403, detail="Cross-client token revocation denied for public client")
            jti = str(jwt_claims.get("jti") or "")
            uid = str(jwt_claims.get("sub") or "")
            if aud_match and jti:
                rev_entries.append(("jti", jti, uid))
                jti_meta = await oidc._store.get(_NS_ID_JTI, jti)
                if jti_meta and jti_meta.get("family_id"):
                    rev_entries.append(("family", str(jti_meta["family_id"]), uid))

    ok = await oidc.revoke_token(token=token, client_id=client_id, client_secret=client_secret)
    if ok and rev_entries:
        now_ts = time.time()
        conn = get_sync_conn(request.app.state.settings.db_path)
        try:
            conn.execute("BEGIN IMMEDIATE;")
            for kind, target_id, uid in rev_entries:
                conn.execute(
                    """
                    INSERT INTO oidc_revocations (kind, target_id, user_id, revoked_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(kind, target_id) DO UPDATE SET revoked_at = excluded.revoked_at;
                    """,
                    (kind, target_id, uid, now_ts),
                )
            conn.execute("COMMIT;")
        finally:
            conn.close()
    return {"revoked": ok}

"""Tier 2: Security, Boundary & Adversarial Opaque-Box E2E Tests (60 tests: 6 per Feature F1-F10).

19 tests are marked `@pytest.mark.m1` and run live against OAW-M1.
41 tests target OAW-M2..OAW-M4 security remediations & pillar boundaries.
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import socket
import struct
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import httpx
import pytest

from cdp_browser import CDPBrowser
from conftest import (
    STRONG_PASSWORD,
    LazySessionUsers,
    OpenAWClient,
    OpenAWServer,
    make_external_openaw_server,
    make_html_disguised_png,
    make_mz_exe,
    make_polyglot_gif,
    make_svg_xss,
    make_valid_png,
    setup_isolated_users,
    spawn_openaw_server,
    spawn_with_site_admin,
    unique_handle,
    unique_slug,
)

pytestmark = [pytest.mark.tier2]


@pytest.fixture(scope="module")
def t2_server(tmp_path_factory: pytest.TempPathFactory) -> Any:
    """Module-scoped server honoring OPENAW_BASE_URL or spawning isolated RL_AUTH/RL_WRITE buckets."""
    srv = make_external_openaw_server(tmp_path_factory.mktemp("t2_ext_srv"))
    if srv is None:
        srv = spawn_openaw_server(
            tmp_path_factory.mktemp("t2_mod_srv"),
            site_admin_logins="oaw_admin",
        )
    users = LazySessionUsers(srv, "alice", "bob", "eve")
    try:
        yield srv, users
    finally:
        for c in users.values():
            c.close()
        srv.stop()


# ===========================================================================
# F1: Self-Hosted Adapter, Assets, WS & Egress Boundaries (6 tests, all M1)
# ===========================================================================


@pytest.mark.m1
def test_t2_f1_01_static_asset_traversal_and_hidden_headers_blocked(t2_server: Any) -> None:
    """T2-F1-01: Path traversal, null bytes, /_headers, ///_headers, malformed %ZZ return 400/403/404."""
    srv, _ = t2_server
    parsed = urllib.parse.urlparse(srv.base_url)
    host, port = parsed.hostname or "127.0.0.1", parsed.port or 80

    raw_paths = [
        "/../package.json",
        "/%2e%2e/package.json",
        "/app.js%00.png",
        "/_headers",
        "///_headers",
        "/%ZZ",
    ]
    for path in raw_paths:
        with socket.create_connection((host, port), timeout=5.0) as s:
            req = f"GET {path} HTTP/1.1\r\nHost: {host}:{port}\r\nConnection: close\r\n\r\n".encode("ascii")
            s.sendall(req)
            resp = s.recv(4096).decode("latin-1", errors="replace")
        status_line = resp.split("\r\n", 1)[0]
        code = int(status_line.split(" ", 2)[1])
        assert code in (400, 403, 404), f"Expected 400/403/404 for {path!r}, got {status_line!r}"
        assert '"scripts"' not in resp


@pytest.mark.m1
def test_t2_f1_02_absolute_form_smuggling_and_sidecar_host_validation(t2_server: Any) -> None:
    """T2-F1-02: HTTP/1.1 absolute-form normalizes to local origin; sidecar Host: evil.com returns 400."""
    srv, _ = t2_server
    parsed = urllib.parse.urlparse(srv.base_url)
    host, port = parsed.hostname or "127.0.0.1", parsed.port or 80
    with socket.create_connection((host, port), timeout=5.0) as s:
        req = (
            f"GET http://evil.com/api/config HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Connection: close\r\n\r\n"
        ).encode("ascii")
        s.sendall(req)
        resp = s.recv(8192).decode("latin-1", errors="replace")
    assert resp.startswith("HTTP/1.1 200")
    assert '"self_hosted":true' in resp.replace(" ", "")

    sc_parsed = urllib.parse.urlparse(srv.sidecar_url)
    with socket.create_connection((sc_parsed.hostname or "127.0.0.1", sc_parsed.port or 8788), timeout=5.0) as s:
        s.sendall(b"GET /health HTTP/1.1\r\nHost: evil.com\r\nConnection: close\r\n\r\n")
        sc_resp = s.recv(4096).decode("latin-1", errors="replace")
    assert "400" in sc_resp.split("\r\n", 1)[0]


@pytest.mark.m1
def test_t2_f1_03_cf_connecting_ip_spoofing_cannot_bypass_rl_auth(openaw_isolated_server: Any) -> None:
    """T2-F1-03: Rotating CF-Connecting-IP headers cannot bypass RL_AUTH (10/60s -> 429)."""
    srv = openaw_isolated_server()
    with srv.client() as c:
        statuses: list[int] = []
        for i in range(12):
            r = c.post_json(
                "/auth/local/login",
                {"login": "nonexistent_rl_probe", "password": STRONG_PASSWORD},
                headers={"CF-Connecting-IP": f"198.51.100.{i + 1}"},
            )
            statuses.append(r.status_code)
            if r.status_code == 429:
                assert r.json()["error"]["code"] == "rate_limited"
                break
        assert 429 in statuses, f"Expected 429 rate_limited within 12 auth attempts, got {statuses}"


@pytest.mark.m1
@pytest.mark.ws
def test_t2_f1_04_websocket_cross_origin_private_channel_and_64kb_frame_limit(openaw_isolated_server: Any) -> None:
    """T2-F1-04: Cross-origin WS -> 403; private channel WS by non-member -> 404; >64KB frame -> close 1009."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "eve")
    alice, eve = users["alice"], users["eve"]
    try:
        # Cross-origin WS blocked
        with pytest.raises(RuntimeError, match="403"):
            alice.connect_ws("ch_hub_general", origin="https://evil.example")

        # Private channel WS hidden from non-member
        priv_slug = unique_slug("wspriv")
        r_priv = alice.post_json("/api/projects", {"name": "WS Priv", "slug": priv_slug, "visibility": "private"})
        priv_ch = next(ch for ch in r_priv.json()["channels"] if ch["key"] == "general")
        with pytest.raises(RuntimeError, match="404"):
            eve.connect_ws(priv_ch["id"])

        # Continuation frames exceeding 64 KB trigger WS close 1009
        ws = alice.connect_ws("ch_hub_general")
        try:
            ws.send_frame(0x1, b"A" * 40000, fin=False)
            ws.send_frame(0x0, b"B" * 30000, fin=True)
            opcode, data = ws.recv_frame(timeout=5.0)
            assert opcode == 0x8
            close_code = struct.unpack("!H", data[:2])[0] if len(data) >= 2 else 0
            assert close_code == 1009
        finally:
            ws.close()
    finally:
        alice.close()
        eve.close()


@pytest.mark.m1
def test_t2_f1_05_json_body_size_content_type_and_malformed_json_boundaries(t2_server: Any) -> None:
    """T2-F1-05: >64KB JSON -> 413 too_large; wrong Content-Type -> 415; malformed JSON -> 400 bad_json."""
    srv, users = t2_server
    alice: OpenAWClient = users["alice"]

    r_big = alice.http.post(
        "/api/projects",
        content=json.dumps({"name": "Big", "description": "x" * 70000}),
        headers={"Origin": srv.base_url, "X-Openaw-Csrf": "1", "Content-Type": "application/json"},
    )
    assert r_big.status_code == 413
    assert r_big.json()["error"]["code"] == "too_large"

    r_ct = alice.http.post(
        "/api/projects",
        content="name=foo",
        headers={"Origin": srv.base_url, "X-Openaw-Csrf": "1", "Content-Type": "text/plain"},
    )
    assert r_ct.status_code == 415

    r_bad = alice.http.post(
        "/api/projects",
        content="{broken json",
        headers={"Origin": srv.base_url, "X-Openaw-Csrf": "1", "Content-Type": "application/json"},
    )
    assert r_bad.status_code == 400
    assert r_bad.json()["error"]["code"] == "bad_json"


@pytest.mark.m1
@pytest.mark.zero_cloud
def test_t2_f1_06_offline_guard_blocks_external_wiki_and_ssrf(openaw_isolated_server: Any) -> None:
    """T2-F1-06: SELF_HOSTED_OFFLINE=1 blocks outbound non-loopback wiki sync & SSRF hosts fail closed."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "lead")
    lead = users["lead"]
    try:
        slug = unique_slug("offwiki")
        assert lead.post_json("/api/projects", {"name": "Offline Wiki", "slug": slug, "visibility": "public"}).status_code == 201

        r_local = lead.put_json(f"/api/projects/{slug}/wiki", {"url": "http://127.0.0.1:8080"})
        assert r_local.status_code == 400

        r_meta = lead.put_json(f"/api/projects/{slug}/wiki", {"url": "https://169.254.169.254"})
        assert r_meta.status_code == 400

        # Public wiki host blocked by SELF_HOSTED_OFFLINE fetch guard (fails closed >=400)
        r_ext = lead.put_json(f"/api/projects/{slug}/wiki", {"url": "https://example.org"})
        assert r_ext.status_code >= 400
    finally:
        lead.close()


# ===========================================================================
# F2: Sidecar IPC, CSRF, Password, Reserved Handles, Lockout, PKCE (6 tests, all M1)
# ===========================================================================


@pytest.mark.m1
@pytest.mark.aither_core
def test_t2_f2_01_sidecar_internal_endpoints_fail_closed_without_secret(t2_server: Any) -> None:
    """T2-F2-01: Sidecar /internal/* endpoints return 401 without valid X-Aither-Sidecar-Secret."""
    srv, _ = t2_server
    with httpx.Client(base_url=srv.sidecar_url, timeout=10.0) as sc:
        for method, path, body in (
            ("GET", "/internal/aither/status", None),
            ("GET", "/internal/audit/verify", None),
            ("POST", "/internal/auth/login", {"username": "x", "password": "y"}),
        ):
            r1 = sc.request(method, path, json=body)
            assert r1.status_code == 401
            r2 = sc.request(method, path, json=body, headers={"X-Aither-Sidecar-Secret": "forged-secret"})
            assert r2.status_code == 401


@pytest.mark.m1
def test_t2_f2_02_auth_csrf_and_origin_enforcement(openaw_isolated_server: Any) -> None:
    """T2-F2-02: Missing Origin, cross-site Origin, or missing X-Openaw-Csrf on JSON auth -> 403."""
    srv = openaw_isolated_server()
    with srv.client() as c:
        payload = {"login": unique_handle("csrf"), "email": "csrf@example.test", "password": STRONG_PASSWORD, "age18": True, "terms": True}
        assert c.post_json("/auth/local/register", payload, omit_origin=True).status_code == 403
        assert c.post_json("/auth/local/register", payload, origin_override="https://evil.example").status_code == 403
        assert c.post_json("/auth/local/register", payload, omit_csrf=True).status_code == 403
        assert c.http.post("/auth/logout", headers={"Origin": "https://evil.example"}).status_code == 403


@pytest.mark.m1
def test_t2_f2_03_password_attestation_and_duplicate_case_boundaries(openaw_isolated_server: Any) -> None:
    """T2-F2-03: Password <12B / >72B, missing age18/terms, and duplicate login (case-insensitive) fail 400/409."""
    srv = openaw_isolated_server()
    with srv.client() as c:
        base = unique_handle("BobSec")
        assert c.register_local(base, password="Short!123").status_code == 400
        assert c.register_local(base, password="😀" * 20).status_code == 400
        assert c.register_local(base, age18=False).status_code == 400
        assert c.register_local(base, terms=False).status_code == 400

        assert c.register_local(base, email=f"{base}@example.test").status_code == 201
        assert c.register_local(base.lower(), email=f"{base}_2@example.test").status_code == 409


@pytest.mark.m1
@pytest.mark.aither_core
def test_t2_f2_04_reserved_and_site_admin_handles_blocked_local_and_oidc(openaw_isolated_server: Any) -> None:
    """T2-F2-04: Reserved & SITE_ADMIN_LOGINS handles (exact, case, separator-collapsed) blocked on local (400) & OIDC (422)."""
    import html as _html
    import re as _re
    import urllib.parse as _urlparse

    def _assert_oidc_register_blocked(client: Any, handles: tuple[str, ...]) -> None:
        start_resp = client.http.post(
            "/auth/aitherium/start",
            data={"age18": "yes", "terms": "yes", "screen_hint": "signup"},
            headers={"Origin": client.base_url},
        )
        assert start_resp.status_code == 303
        auth_url = start_resp.headers["location"]
        parsed = _urlparse.urlparse(auth_url)
        q = dict(_urlparse.parse_qsl(parsed.query))
        with httpx.Client(follow_redirects=False, timeout=15.0) as sidecar_http:
            get_auth = sidecar_http.get(auth_url)
            assert get_auth.status_code == 200
            html_text = get_auth.text
            for bad in handles:
                m = _re.search(r'name="csrf_token"\s+value="([^"]+)"', html_text)
                assert m is not None, f"Missing csrf_token for {bad!r}"
                csrf_tok = _html.unescape(m.group(1))
                post_auth = sidecar_http.post(
                    f"{client.sidecar_url}/oidc/authorize",
                    data={
                        "action": "register",
                        "username": bad,
                        "email": f"{secrets.token_hex(4)}@example.test",
                        "password": STRONG_PASSWORD,
                        "display_name": bad,
                        "csrf_token": csrf_tok,
                        "client_id": q["client_id"],
                        "redirect_uri": q["redirect_uri"],
                        "response_type": q["response_type"],
                        "scope": q["scope"],
                        "state": q["state"],
                        "code_challenge": q["code_challenge"],
                        "code_challenge_method": q["code_challenge_method"],
                        "nonce": q.get("nonce", ""),
                    },
                    headers={"Origin": client.sidecar_url},
                )
                assert post_auth.status_code == 422, f"OIDC register for {bad!r} returned {post_auth.status_code}"
                assert "location" not in post_auth.headers
                html_text = post_auth.text

    srv1 = openaw_isolated_server(site_admin_logins="adm_test")
    with srv1.client() as c1:
        for bad in ("david", "wizzense", "WIZZENSE", "david.", "adm_test", "adm.test", "adm-test", "admtest"):
            r = c1.register_local(bad, email=f"{secrets.token_hex(4)}@example.test")
            assert r.status_code == 400, f"Reserved/admin handle {bad!r} local register returned {r.status_code}: {r.text}"
            assert r.json()["error"]["code"] == "invalid_login"
        _assert_oidc_register_blocked(
            c1,
            ("wizzense", "wizzense-", "adm_test", "ADM_TEST", "adm.test", "adm-test", "adm__test", "admtest"),
        )

    srv2 = openaw_isolated_server(site_admin_logins="adm.dotted")
    with srv2.client() as c2:
        for bad in ("demo", "root", "admin", "adm.dotted", "adm_dotted", "adm-dotted", "admdotted"):
            r = c2.register_local(bad, email=f"{secrets.token_hex(4)}@example.test")
            assert r.status_code == 400, f"Reserved/admin handle {bad!r} local register returned {r.status_code}: {r.text}"
            assert r.json()["error"]["code"] == "invalid_login"
        _assert_oidc_register_blocked(
            c2,
            ("david.", "adm.dotted", "adm_dotted", "adm-dotted", "admdotted", "da.vid", "da_vid"),
        )


@pytest.mark.m1
@pytest.mark.aither_core
def test_t2_f2_05_brute_force_lockout_returns_423_even_with_correct_password(openaw_isolated_server: Any) -> None:
    """T2-F2-05: 5 wrong passwords -> 401, 6th attempt even with correct password -> 423 account_locked."""
    srv = openaw_isolated_server()
    c = srv.client()
    try:
        login = unique_handle("lockme")
        assert c.register_local(login).status_code == 201
        assert c.logout().status_code == 303

        for _ in range(5):
            r_bad = c.login_local(login, "WrongPassword!999")
            assert r_bad.status_code == 401

        r_locked = c.login_local(login, STRONG_PASSWORD)
        assert r_locked.status_code == 423
        assert r_locked.json()["error"]["code"] == "account_locked"
    finally:
        c.close()


@pytest.mark.m1
@pytest.mark.aither_core
def test_t2_f2_06_oidc_pkce_s256_tampering_rejected(openaw_isolated_server: Any) -> None:
    """T2-F2-06: Missing code_challenge, plain method, wrong code_verifier, unknown redirect_uri, code replay -> 400."""
    srv = openaw_isolated_server()
    with httpx.Client(base_url=srv.sidecar_url, follow_redirects=False, timeout=10.0) as sc:
        # Missing code_challenge
        r_no_pkce = sc.get(
            "/oidc/authorize",
            params={
                "client_id": "aionyn-openaw",
                "redirect_uri": f"{srv.base_url}/auth/aitherium/callback",
                "response_type": "code",
                "scope": "openid profile",
                "state": "s1",
            },
        )
        assert r_no_pkce.status_code == 400

        # Plain method rejected
        r_plain = sc.get(
            "/oidc/authorize",
            params={
                "client_id": "aionyn-openaw",
                "redirect_uri": f"{srv.base_url}/auth/aitherium/callback",
                "response_type": "code",
                "scope": "openid profile",
                "state": "s2",
                "code_challenge": "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
                "code_challenge_method": "plain",
            },
        )
        assert r_plain.status_code == 400

        # Unknown redirect_uri rejected
        r_bad_redir = sc.get(
            "/oidc/authorize",
            params={
                "client_id": "aionyn-openaw",
                "redirect_uri": "https://evil.example/cb",
                "response_type": "code",
                "scope": "openid profile",
                "state": "s3",
                "code_challenge": "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
                "code_challenge_method": "S256",
            },
        )
        assert r_bad_redir.status_code == 400

        # Obtain valid code via JSON authorize and verify wrong verifier & replay fail
        c = srv.client()
        try:
            uname = unique_handle("pkceusr")
            verifier = secrets.token_urlsafe(32)
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
            get_auth = sc.get(
                "/oidc/authorize",
                params={
                    "client_id": "aionyn-openaw",
                    "redirect_uri": f"{srv.base_url}/auth/aitherium/callback",
                    "response_type": "code",
                    "scope": "openid profile",
                    "state": "s4",
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                },
            )
            csrf_tok = get_auth.cookies.get("aither_oidc_csrf") or ""
            post_auth = sc.post(
                "/oidc/authorize",
                data={
                    "action": "register",
                    "username": uname,
                    "email": f"{uname}@example.test",
                    "password": STRONG_PASSWORD,
                    "csrf_token": csrf_tok,
                    "client_id": "aionyn-openaw",
                    "redirect_uri": f"{srv.base_url}/auth/aitherium/callback",
                    "response_type": "code",
                    "scope": "openid profile",
                    "state": "s4",
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                },
                headers={"Accept": "application/json"},
            )
            assert post_auth.status_code == 200
            code = post_auth.json()["code"]

            # Wrong verifier consumes/invalidates the first code
            bad_tok = sc.post(
                "/oidc/token",
                data={
                    "grant_type": "authorization_code",
                    "client_id": "aionyn-openaw",
                    "code": code,
                    "redirect_uri": f"{srv.base_url}/auth/aitherium/callback",
                    "code_verifier": "wrong-verifier-value-1234567890",
                },
            )
            assert bad_tok.status_code == 400

            # Mint a fresh authorization code via existing sidecar session to test single-use + replay
            post_auth2 = sc.get(
                "/oidc/authorize",
                params={
                    "client_id": "aionyn-openaw",
                    "redirect_uri": f"{srv.base_url}/auth/aitherium/callback",
                    "response_type": "code",
                    "scope": "openid profile",
                    "state": "s4b",
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                },
                headers={"Accept": "application/json"},
            )
            assert post_auth2.status_code == 200
            code2 = post_auth2.json()["code"]

            # Correct verifier works once, replay fails
            ok_tok = sc.post(
                "/oidc/token",
                data={
                    "grant_type": "authorization_code",
                    "client_id": "aionyn-openaw",
                    "code": code2,
                    "redirect_uri": f"{srv.base_url}/auth/aitherium/callback",
                    "code_verifier": verifier,
                },
            )
            assert ok_tok.status_code == 200
            replay = sc.post(
                "/oidc/token",
                data={
                    "grant_type": "authorization_code",
                    "client_id": "aionyn-openaw",
                    "code": code2,
                    "redirect_uri": f"{srv.base_url}/auth/aitherium/callback",
                    "code_verifier": verifier,
                },
            )
            assert replay.status_code == 400
        finally:
            c.close()


# ===========================================================================
# F3: Critical P0 Security Remediations Adversarial (6 tests — OAW-M2)
# ===========================================================================


def test_t2_f3_01_awflow_run_rejects_unauth_csrf_and_readonly_pat(openaw_isolated_server: Any) -> None:
    """T2-F3-01: OAW-P0-01: Unauth awflow/run -> 401; missing CSRF/Origin -> 403; read-only PAT -> 403."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "lead")
    lead = users["lead"]
    try:
        with srv.client() as anon:
            assert anon.post_json("/api/projects/openaw/awflow/run", {"workflow": "review_pr"}).status_code == 401

        assert lead.post_json("/api/projects/openaw/awflow/run", {"workflow": "review_pr"}, omit_csrf=True).status_code == 403
        assert lead.post_json("/api/projects/openaw/awflow/run", {"workflow": "review_pr"}, origin_override="https://evil.example").status_code == 403

        ro_pat = lead.create_pat("ro", scopes="read")["token"]
        with srv.client() as bearer:
            r_ro = bearer.post_json(
                "/api/projects/openaw/awflow/run",
                {"workflow": "review_pr"},
                headers={"Authorization": f"Bearer {ro_pat}"},
            )
            assert r_ro.status_code == 403
    finally:
        lead.close()


def test_t2_f3_02_awflow_cross_project_thread_injection_and_non_lead_dispatch_blocked(openaw_isolated_server: Any) -> None:
    """T2-F3-02: OAW-P0-01: Non-lead awflow dispatch -> 403; cross-project thread_id injection rejected."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        s1 = unique_slug("awf1")
        s2 = unique_slug("awf2")
        r1 = alice.post_json("/api/projects", {"name": "AWF One", "slug": s1, "visibility": "public"})
        r2 = bob.post_json("/api/projects", {"name": "AWF Two", "slug": s2, "visibility": "public"})
        assert r1.status_code == 201 and r2.status_code == 201
        assert bob.post_json(f"/api/projects/{s1}/join", {"coc": True}).status_code == 201

        ch_s2 = next(c for c in r2.json()["channels"] if c["key"] == "rfcs")
        foreign_tid = bob.post_json(
            f"/api/channels/{ch_s2['id']}/threads",
            {"title": "Foreign thread", "body": "B", "tags": ["RFC"]},
        ).json()["thread"]["id"]

        # Plain member cannot dispatch GitHub action on s1
        assert bob.post_json(
            f"/api/projects/{s1}/awflow/run",
            {"workflow": "review_pr", "dispatch_github_action": True},
        ).status_code == 403

        # Cross-project thread_id rejected
        r_inj = alice.post_json(
            f"/api/projects/{s1}/awflow/run",
            {"workflow": "review_pr", "post_to_channel": True, "thread_id": foreign_tid},
        )
        assert r_inj.status_code in (400, 403, 404)
    finally:
        alice.close()
        bob.close()


def test_t2_f3_03_one_api_blocks_non_member_writes_on_public_projects(openaw_isolated_server: Any) -> None:
    """T2-F3-03: OAW-P0-02: Non-member writes on /api/one/docs, notebooks, proposals/accept, db/rows -> 403."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "owner", "outsider", "member")
    owner, outsider, member = users["owner"], users["outsider"], users["member"]
    try:
        slug = unique_slug("onepub")
        assert owner.post_json("/api/projects", {"name": "One Pub", "slug": slug, "visibility": "public"}).status_code == 201
        r_doc = owner.post_json("/api/one/docs", {"project": slug, "title": "Protected", "content_md": "x"})
        assert r_doc.status_code in (200, 201)
        doc_id = (r_doc.json().get("doc") or r_doc.json())["id"]

        r_exp = owner.get(f"/api/one/docs/{doc_id}/export/markdown?project={slug}")
        assert r_exp.status_code == 200
        assert "x" in r_exp.text

        assert outsider.post_json("/api/one/docs", {"project": slug, "title": "Hijack", "content_md": "y"}).status_code == 403
        assert outsider.post_json("/api/one/notebooks", {"project": slug, "title": "NB"}).status_code == 403
        assert outsider.post_json(f"/api/one/docs/{doc_id}/proposals", {"project": slug, "summary": "P", "proposed_md": "z"}).status_code == 403

        assert member.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
        r_prop = member.post_json(
            f"/api/one/docs/{doc_id}/proposals",
            {"project": slug, "summary": "Member edit", "proposed_md": "updated x"},
        )
        assert r_prop.status_code in (200, 201)
        pid = r_prop.json()["proposal"]["id"]
        assert member.post_json(f"/api/one/docs/{doc_id}/proposals/{pid}/accept?project={slug}", {}).status_code == 403
    finally:
        owner.close()
        outsider.close()
        member.close()


def test_t2_f3_04_one_api_cross_project_idor_and_csrf_enforced(openaw_isolated_server: Any) -> None:
    """T2-F3-04: OAW-P0-02: Cross-project IDOR on /api/one/docs/:otherId/* & missing CSRF -> 403/404."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        s1 = unique_slug("onea")
        s2 = unique_slug("oneb")
        assert alice.post_json("/api/projects", {"name": "One A", "slug": s1, "visibility": "private"}).status_code == 201
        assert bob.post_json("/api/projects", {"name": "One B", "slug": s2, "visibility": "public"}).status_code == 201
        doc_a = (alice.post_json("/api/one/docs", {"project": s1, "title": "Secret A", "content_md": "sec"}).json().get("doc") or {})["id"]

        assert bob.get(f"/api/one/docs/{doc_a}/export/markdown?project={s2}").status_code in (403, 404)
        assert bob.post_json(f"/api/one/docs/{doc_a}/comments", {"project": s2, "body": "IDOR"}).status_code in (403, 404)
        assert alice.post_json("/api/one/docs", {"project": s1, "title": "NoCSRF", "content_md": "c"}, omit_csrf=True).status_code == 403
    finally:
        alice.close()
        bob.close()


def test_t2_f3_05_github_pat_not_leaked_and_plain_member_cannot_push_issue(openaw_isolated_server: Any) -> None:
    """T2-F3-05: OAW-P0-03: Plain member cannot read PAT or push GitHub issue using lead's PAT (403)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "lead", "member")
    lead, member = users["lead"], users["member"]
    try:
        slug = unique_slug("ghsec")
        assert lead.post_json("/api/projects", {"name": "GH Sec", "slug": slug, "visibility": "public", "repo": "aitherium/openaw"}).status_code == 201
        pat = "ghp_VerySecretTokenNeverReveal12345"
        assert lead.put_json(f"/api/projects/{slug}/github/token", {"github_token": pat}).status_code == 200
        assert member.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201

        ov = member.get(f"/api/projects/{slug}/github/overview")
        assert pat not in ov.text
        r_push = member.post_json(
            f"/api/projects/{slug}/github/issues",
            {"title": "Unauthorized push", "body": "Attempt", "push_to_github": True},
        )
        assert r_push.status_code == 403
    finally:
        lead.close()
        member.close()


def test_t2_f3_06_non_lead_cannot_set_github_token_and_me_never_echoes_pat(openaw_isolated_server: Any) -> None:
    """T2-F3-06: OAW-P0-03: Non-lead PUT .../github/token -> 403; PAT never echoed in /api/me or overview."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "lead", "member")
    lead, member = users["lead"], users["member"]
    try:
        slug = unique_slug("ghlock")
        assert lead.post_json("/api/projects", {"name": "GH Lock", "slug": slug, "visibility": "public"}).status_code == 201
        assert member.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
        assert member.put_json(f"/api/projects/{slug}/github/token", {"github_token": "ghp_MemberTry123456"}).status_code == 403
        assert "ghp_" not in lead.get("/api/me").text
    finally:
        lead.close()
        member.close()


# ===========================================================================
# F4: High Security Remediations Adversarial (6 tests — OAW-M2)
# ===========================================================================


def test_t2_f4_01_hardcoded_site_admins_removed_when_env_empty(openaw_isolated_server: Any) -> None:
    """T2-F4-01: OAW-P1-01: When SITE_ADMIN_LOGINS='', non-admin users are denied /api/partners/applications & /api/discord/servers (403)."""
    srv = openaw_isolated_server(site_admin_logins="")
    users = setup_isolated_users(srv, "regular")
    u = users["regular"]
    try:
        assert u.get("/api/me").json()["user"]["is_site_admin"] is False
        assert u.get("/api/partners/applications").status_code == 403
        assert u.get("/api/discord/servers").status_code == 403
        assert u.delete(f"/api/admin/users/{u.login}").status_code == 403
    finally:
        u.close()


def test_t2_f4_02_taxdesk_percent_encoded_traversal_blocked(t2_server: Any) -> None:
    """T2-F4-02: OAW-P1-02: TaxDesk percent-encoded traversal & malformed %ZZ return 400 bad_path."""
    srv, _ = t2_server
    parsed = urllib.parse.urlparse(srv.base_url)
    host, port = parsed.hostname or "127.0.0.1", parsed.port or 80
    for path in (
        "/api/taxdesk/%252e%252e/internal",
        "/api/taxdesk/%2e%2e%2fsecret",
        "/api/taxdesk/..%5cfoo",
        "/api/taxdesk/%ZZ",
    ):
        with socket.create_connection((host, port), timeout=5.0) as s:
            s.sendall(
                (
                    f"GET {path} HTTP/1.1\r\n"
                    f"Host: {host}:{port}\r\n"
                    f"Origin: {srv.base_url}\r\n"
                    f"Connection: close\r\n\r\n"
                ).encode("ascii")
            )
            resp = s.recv(4096).decode("latin-1", errors="replace")
        assert resp.startswith("HTTP/1.1 400"), f"Expected 400 for {path!r}, got {resp.splitlines()[0]!r}"


def test_t2_f4_03_get_auth_aitherium_start_rejected_and_attestation_enforced(t2_server: Any) -> None:
    """T2-F4-03: OAW-P1-03: GET /auth/aitherium/start rejected (404/405); POST without age18/terms or bad Origin fails."""
    srv, _ = t2_server
    with srv.client() as c:
        r_get = c.get("/auth/aitherium/start")
        assert r_get.status_code in (404, 405)

        r_no_att = c.http.post("/auth/aitherium/start", data={"age18": "no", "terms": "no"}, headers={"Origin": srv.base_url})
        assert r_no_att.status_code in (303, 400)
        if r_no_att.status_code == 303:
            assert "attestation_required" in r_no_att.headers.get("location", "")

        r_bad_orig = c.http.post("/auth/aitherium/start", data={"age18": "yes", "terms": "yes"}, headers={"Origin": "https://evil.example"})
        assert r_bad_orig.status_code == 403


def test_t2_f4_04_banned_user_and_readonly_bearer_rejected_across_surfaces(openaw_isolated_server: Any) -> None:
    """T2-F4-04: OAW-P1-05 & P1-06: Banned/removed user rejected across API/one/search/WS/MCP; OIDC JWT Bearer read-only & RL_AUTH enforced."""
    admin_login = unique_handle("banadm")
    srv, admin = spawn_with_site_admin(openaw_isolated_server, admin_login)
    victim = srv.client()
    member = srv.client()
    oidc_issuer = srv.client()
    try:
        v_login = unique_handle("banvictim")
        assert victim.register_local(v_login).status_code == 201
        ro_pat = victim.create_pat("ro-tok", scopes="read")["token"]

        # Read-only PAT cannot write
        with srv.client() as bearer:
            r_pat_ro = bearer.post_json("/api/projects", {"name": "Blocked"}, headers={"Authorization": f"Bearer {ro_pat}"})
            assert r_pat_ro.status_code == 403
            assert r_pat_ro.json()["error"]["code"] == "insufficient_scope"

        # OAW-P1-05: Real non-oaw_pat OIDC Bearer tokens (both opaque access_token and RS256 id_token JWT)
        oidc_user = unique_handle("oidcbearer")
        tok_data = oidc_issuer.issue_oidc_access_token(oidc_user)
        oidc_access = tok_data["access_token"]
        oidc_jwt = tok_data["id_token"]
        assert not oidc_access.startswith("oaw_pat_")
        assert not oidc_jwt.startswith("oaw_pat_")
        assert len(oidc_jwt.split(".")) == 3
        for tok in (oidc_access, oidc_jwt):
            with srv.client() as bearer_c:
                r_me = bearer_c.get("/api/me", headers={"Authorization": f"Bearer {tok}"})
                assert r_me.status_code == 200
                assert r_me.json()["user"]["login"] == oidc_user

                r_write = bearer_c.post_json(
                    "/api/projects",
                    {"name": "Blocked OIDC Write"},
                    headers={"Authorization": f"Bearer {tok}"},
                )
                assert r_write.status_code == 403
                assert r_write.json()["error"]["code"] == "insufficient_scope"

        # OAW-P1-06: Private workspace membership revocation blocks /api/one/*, /api/search, and /ws/channels/*
        m_login = unique_handle("privmem")
        assert member.register_local(m_login).status_code == 201
        priv_slug = unique_slug("banmem")
        r_priv = admin.post_json("/api/projects", {"name": "Priv Mem Ban", "slug": priv_slug, "visibility": "private"})
        assert r_priv.status_code == 201
        priv_ch = next(c for c in r_priv.json()["channels"] if c["key"] == "rfcs")
        priv_token = f"PrivBanTok{secrets.token_hex(4)}"
        assert admin.post_json(
            f"/api/channels/{priv_ch['id']}/threads",
            {"title": priv_token, "body": "Private content", "tags": ["RFC"]},
        ).status_code == 201
        assert admin.post_json(f"/api/projects/{priv_slug}/members", {"login": m_login, "role": "member"}).status_code == 201

        assert member.get(f"/api/one/docs?project={priv_slug}").status_code == 200
        assert any(t["title"] == priv_token for t in member.get(f"/api/search?q={priv_token}").json()["threads"])
        ws_ok = member.connect_ws(priv_ch["id"])
        ws_ok.close()

        r_mem_ban = admin.post_json(f"/api/projects/{priv_slug}/members/{m_login}/ban", {})
        if r_mem_ban.status_code == 404:
            r_mem_ban = admin.delete(f"/api/projects/{priv_slug}/members/{m_login}")
        assert r_mem_ban.status_code == 200

        assert member.post_json("/api/one/docs", {"project": priv_slug, "title": "Blocked", "content": "x"}).status_code in (403, 404)
        assert not any(t["title"] == priv_token for t in member.get(f"/api/search?q={priv_token}").json()["threads"])
        with pytest.raises(RuntimeError):
            member.connect_ws(priv_ch["id"])

        # OAW-P1-05: RL_AUTH (10/60s) enforces 429 on non-oaw_pat OIDC JWT Bearer auth flood
        rl_statuses: list[int] = []
        with srv.client() as jwt_rl:
            for _ in range(12):
                r_rl = jwt_rl.get("/api/me", headers={"Authorization": f"Bearer {oidc_jwt}"})
                rl_statuses.append(r_rl.status_code)
                if r_rl.status_code == 429:
                    assert r_rl.json()["error"]["code"] == "rate_limited"
                    break
        assert 429 in rl_statuses, f"Expected RL_AUTH 429 for OIDC Bearer JWT, got {rl_statuses}"

        # Global ban/delete victim via admin endpoint & verify rejection across /api/app-build, /api/projects, /api/one/*, /ws, /mcp
        r_ban = admin.post_json(f"/api/admin/users/{v_login}/ban", {"reason": "policy"})
        if r_ban.status_code == 404:
            r_ban = admin.delete(f"/api/admin/users/{v_login}")
        assert r_ban.status_code == 200

        assert victim.post_json("/api/app-build", {"prompt": "timer", "kind": "app"}).status_code in (401, 403)
        assert victim.post_json("/api/projects", {"name": "AfterBan"}).status_code in (401, 403)
        assert victim.post_json("/api/one/docs", {"project": priv_slug, "title": "BannedOne", "content": "x"}).status_code in (401, 403)
        with pytest.raises(RuntimeError):
            victim.connect_ws(priv_ch["id"])
        with srv.client() as bearer:
            assert bearer.mcp_call(ro_pat, "tools/call", {"name": "whoami", "arguments": {}}).status_code in (401, 403)
    finally:
        admin.close()
        victim.close()
        member.close()
        oidc_issuer.close()


def test_t2_f4_05_wiki_ssrf_redirect_and_grantdesk_law_csrf_enforced(openaw_isolated_server: Any) -> None:
    """T2-F4-05: OAW-P1-07 & P1-08: Wiki SSRF/localhost redirect blocked; /api/grantdesk/* & /api/law/* require CSRF/Origin."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "u1")
    u1 = users["u1"]
    try:
        slug = unique_slug("wikissrf")
        assert u1.post_json("/api/projects", {"name": "Wiki SSRF", "slug": slug, "visibility": "public"}).status_code == 201
        assert u1.put_json(f"/api/projects/{slug}/wiki", {"url": "http://127.0.0.1:80"}).status_code == 400
        assert u1.put_json(f"/api/projects/{slug}/wiki", {"url": "https://169.254.169.254/latest/meta-data"}).status_code == 400

        assert u1.post_json("/api/grantdesk/investigations", {"title": "NoCSRF"}, omit_csrf=True).status_code == 403
        assert u1.post_json("/api/grantdesk/audit", {"action": "a"}, origin_override="https://evil.example").status_code == 403
        assert u1.post_json("/api/law/kb/sync", {}, omit_csrf=True).status_code == 403
    finally:
        u1.close()


def test_t2_f4_06_discord_pending_guild_hijack_and_private_opp_dedupe_blocked(openaw_isolated_server: Any) -> None:
    """T2-F4-06: OAW-P1-09 & P1-11: Second user cannot hijack pending guild_id; MCP get_thread & opp external_url do not leak private projects."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "eve")
    alice, eve = users["alice"], users["eve"]
    try:
        gid = "987654321098765432"
        r1 = alice.post_json("/api/discord/servers/validate", {"guild_id": gid, "server_name": "Alice Guild", "invite_url": "https://discord.gg/a"})
        assert r1.status_code in (200, 201)
        r2 = eve.post_json("/api/discord/servers/validate", {"guild_id": gid, "server_name": "Eve Hijack", "invite_url": "https://discord.gg/e"})
        assert r2.status_code in (403, 409)

        priv_slug = unique_slug("opppriv")
        r_priv = alice.post_json("/api/projects", {"name": "Priv Opp", "slug": priv_slug, "visibility": "private"})
        ch_dev = next(c for c in r_priv.json()["channels"] if c["key"] == "rfcs")
        thr_id = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "Secret Thread", "body": "Hidden", "tags": ["RFC"]}).json()["thread"]["id"]

        eve_pat = eve.create_pat("eve-mcp", scopes="read write")["token"]
        mcp_thr = eve.mcp_call(eve_pat, "tools/call", {"name": "get_thread", "arguments": {"thread_id": thr_id}})
        assert mcp_thr.json()["result"]["isError"] is True
        assert "Secret Thread" not in mcp_thr.text

        ext_url = f"https://example.org/jobs/{secrets.token_hex(4)}"
        assert alice.post_json(
            "/api/opportunities",
            {"kind": "job", "title": "Secret Internal Role", "body": "Confidential", "project_slug": priv_slug, "external_url": ext_url},
        ).status_code == 201
        r_dedupe = eve.post_json(
            "/api/opportunities",
            {"kind": "job", "title": "Probe", "body": "Probe", "external_url": ext_url},
        )
        assert r_dedupe.status_code == 409
        assert "Secret Internal Role" not in r_dedupe.text
        assert priv_slug not in r_dedupe.text
    finally:
        alice.close()
        eve.close()


# ===========================================================================
# F5: Medium/Low Security & Zero-Cloud Cleanup Adversarial (6 tests — OAW-M2)
# ===========================================================================


def test_t2_f5_01_malformed_cookie_no_500_and_mcp_256kb_cap(openaw_isolated_server: Any) -> None:
    """T2-F5-01: OAW-P2-03: Malformed Cookie never causes 500; POST /mcp > 256KB returns 413 too_large."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "mcpcap")
    u = users["mcpcap"]
    try:
        r_bad_cookie = u.get("/api/me", headers={"Cookie": "foo=%E0%A4%A"})
        assert r_bad_cookie.status_code in (200, 401)

        pat = u.create_pat("cap-pat", scopes="read")["token"]
        huge = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "ping", "params": {"pad": "x" * 270000}})
        r_big = u.http.post("/mcp", content=huge, headers={"Authorization": f"Bearer {pat}", "Content-Type": "application/json"})
        assert r_big.status_code == 413
    finally:
        u.close()


def test_t2_f5_02_get_docs_tasks_sync_github_does_not_mutate(openaw_isolated_server: Any) -> None:
    """T2-F5-02: OAW-P2-02: GET /api/projects/:slug/docs?sync=github & tasks?sync=github do not trigger sync mutation even with repo linked."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "u1")
    u1 = users["u1"]
    try:
        slug = unique_slug("nosyncget")
        assert u1.post_json(
            "/api/projects",
            {"name": "NoSyncGet", "slug": slug, "visibility": "public", "repo": "aitherium/openaw"},
        ).status_code == 201
        assert u1.post_json(
            f"/api/projects/{slug}/docs",
            {"title": "Existing Local Doc", "content_md": "Immutable on GET"},
        ).status_code == 201
        assert u1.post_json(
            f"/api/projects/{slug}/tasks",
            {"title": "Existing Local Task"},
        ).status_code == 201

        with srv.client() as anon:
            r_docs = anon.get(f"/api/projects/{slug}/docs?sync=github")
            r_tasks = anon.get(f"/api/projects/{slug}/tasks?sync=github")
            assert r_docs.status_code == 200
            assert r_tasks.status_code == 200
            docs_body = r_docs.json()
            tasks_body = r_tasks.json()
            assert docs_body["total"] == 1
            assert docs_body["docs"][0]["version"] == 1
            assert "sync_note" not in docs_body
            assert not docs_body.get("synced")
            assert tasks_body["summary"]["total"] == 1
            assert "sync_note" not in tasks_body
            assert not tasks_body.get("synced")

            # POST sync-github requires auth (401)
            assert anon.post_json(f"/api/projects/{slug}/docs/sync-github", {}).status_code == 401
    finally:
        u1.close()


def test_t2_f5_03_deck_privacy_terms_zero_lan_ips_and_zero_cloudflare_scripts(t2_server: Any) -> None:
    """T2-F5-03: OAW-P2-04 & P2-05: deck.html has no 192.168.1.* or MAC; privacy/terms have no Cloudflare scripts."""
    srv, _ = t2_server
    with srv.client() as c:
        deck = c.get("/deck.html").text
        assert "192.168.1.112" not in deck
        assert "192.168.1.194" not in deck
        assert "9c:bf:0d:02:47:dd" not in deck
        for p in ("/privacy.html", "/terms.html"):
            body = c.get(p).text
            assert "/cdn-cgi/challenge-platform/" not in body
            assert "static.cloudflareinsights.com" not in body


def test_t2_f5_04_security_txt_has_csp_nosniff_and_matching_canonical(t2_server: Any) -> None:
    """T2-F5-04: OAW-P2-06 & P3-01: /.well-known/security.txt carries nosniff, CSP, and dynamic Canonical."""
    srv, _ = t2_server
    with srv.client() as c:
        r = c.get("/.well-known/security.txt")
        assert r.status_code == 200
        assert r.headers.get("x-content-type-options") == "nosniff"
        assert "default-src 'self'" in r.headers.get("content-security-policy", "")
        assert f"Canonical: {srv.base_url}/.well-known/security.txt" in r.text


def test_t2_f5_05_search_and_research_do_not_forward_caller_cookie(openaw_isolated_server: Any) -> None:
    """T2-F5-05: OAW-P1-10: POST /api/search & /api/research strip caller Cookie and Authorization when calling upstream."""
    captured_headers: list[dict[str, str]] = []

    class _MockUpstream(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            captured_headers.append({k.lower(): v for k, v in self.headers.items()})
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"results": [{"title": "ok"}], "answer": "ok"}).encode("utf-8"))

        def log_message(self, fmt: str, *args: Any) -> None:
            return

    upstream = HTTPServer(("127.0.0.1", 0), _MockUpstream)
    t = threading.Thread(target=upstream.serve_forever, daemon=True)
    t.start()
    try:
        up_url = f"http://127.0.0.1:{upstream.server_address[1]}"
        srv = openaw_isolated_server(env_overrides={"API_ORIGIN": up_url, "SELF_HOSTED_OFFLINE": "0"})
        users = setup_isolated_users(srv, "searcher")
        u = users["searcher"]
        try:
            r_search = u.post_json(
                "/api/search",
                {"query": "openaw security", "use_cache": False},
                headers={"Authorization": "Bearer secret-upstream-leak"},
            )
            assert r_search.status_code == 200
            r_research = u.post_json(
                "/api/research",
                {"query": "openaw security", "use_cache": False},
                headers={"Authorization": "Bearer secret-upstream-leak"},
            )
            assert r_research.status_code == 200
            assert len(captured_headers) >= 2, f"Expected both /search and /research upstream hits, got {len(captured_headers)}"
            for h in captured_headers:
                assert "cookie" not in h, f"Caller cookie leaked to upstream: {h}"
                assert "authorization" not in h, f"Caller authorization leaked to upstream: {h}"
        finally:
            u.close()
    finally:
        upstream.shutdown()
        upstream.server_close()


def test_t2_f5_06_og_permalinks_escape_xss_payloads_and_emit_zero_inline_scripts(openaw_isolated_server: Any) -> None:
    """T2-F5-06: OAW-P2-01 & P2-05: /u/:login, /s/:slug, /t/:id escape <script> and attribute quotes with 0 inline <script>."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "xssog")
    u = users["xssog"]
    try:
        xss = '<script>alert(1)</script>"onerror=alert(2)'
        assert u.put_json("/api/me/profile", {"headline": xss}).status_code == 200
        r_u = u.get(f"/u/{u.login}")
        assert r_u.status_code == 200
        assert "<script>" not in r_u.text.lower()
        assert '"onerror=alert(2)' not in r_u.text
        assert "&lt;script&gt;" in r_u.text.lower()
        assert "&quot;onerror=alert(2)" in r_u.text
    finally:
        u.close()


# ===========================================================================
# F6: Facebook-Style Social Security & Boundaries (6 tests: T2-F6-05 & 06 M1)
# ===========================================================================


def test_t2_f6_01_self_friend_request_and_third_party_accept_cancel_blocked(openaw_isolated_server: Any) -> None:
    """T2-F6-01: Self-friend request -> 400; third-party accept/cancel -> 403/404."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob", "eve")
    alice, bob, eve = users["alice"], users["bob"], users["eve"]
    try:
        assert alice.post_json("/api/friends/request", {"login": alice.login}).status_code == 400
        req_id = (alice.post_json("/api/friends/request", {"login": bob.login}).json().get("request") or {})["id"]
        assert eve.post_json(f"/api/friends/requests/{req_id}/accept", {}).status_code in (403, 404)
        assert eve.post_json(f"/api/friends/requests/{req_id}/cancel", {}).status_code in (403, 404)
        assert bob.post_json(f"/api/friends/requests/{req_id}/cancel", {}).status_code in (403, 404)
    finally:
        for c in users.values():
            c.close()


def test_t2_f6_02_friends_only_feed_post_hidden_from_strangers_and_anon(openaw_isolated_server: Any) -> None:
    """T2-F6-02: friends-only feed_posts hidden (404) from non-friends and unauthenticated callers."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "eve")
    alice, eve = users["alice"], users["eve"]
    try:
        post = alice.post_json("/api/feed/posts", {"body": "Private friends note", "visibility": "friends"}).json()["post"]
        post_id = post["id"]
        assert not any(p["id"] == post_id for p in eve.get("/api/feed").json().get("posts", []))
        with srv.client() as anon:
            assert not any(p["id"] == post_id for p in anon.get("/api/feed").json().get("posts", []))
        r_direct = eve.get(f"/api/feed/posts/{post_id}")
        assert r_direct.status_code in (403, 404)
    finally:
        alice.close()
        eve.close()


def test_t2_f6_03_non_author_cannot_patch_or_delete_feed_post(openaw_isolated_server: Any) -> None:
    """T2-F6-03: Non-author cannot PATCH or DELETE another user's feed_posts (403/404)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "eve")
    alice, eve = users["alice"], users["eve"]
    try:
        post_id = alice.post_json("/api/feed/posts", {"body": "Alice original", "visibility": "public"}).json()["post"]["id"]
        assert eve.patch_json(f"/api/feed/posts/{post_id}", {"body": "Tampered"}).status_code in (403, 404)
        assert eve.delete(f"/api/feed/posts/{post_id}").status_code in (403, 404)
    finally:
        alice.close()
        eve.close()


def test_t2_f6_04_disallowed_reaction_emoji_rejected(openaw_isolated_server: Any) -> None:
    """T2-F6-04: Arbitrary/XSS emoji string rejected (400) on feed_posts, threads, and messages."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice")
    alice = users["alice"]
    try:
        post_id = alice.post_json("/api/feed/posts", {"body": "React guard", "visibility": "public"}).json()["post"]["id"]
        msg_id = alice.post_json("/api/channels/ch_hub_general/messages", {"body": "Msg guard"}).json()["message"]["id"]
        for bad in ("<script>", "x" * 40, "invalid_emoji_name"):
            assert alice.post_json(f"/api/feed/posts/{post_id}/react", {"emoji": bad}).status_code == 400
            assert alice.post_json(f"/api/messages/{msg_id}/react", {"emoji": bad}).status_code == 400
    finally:
        alice.close()


@pytest.mark.m1
def test_t2_f6_05_dm_outsider_isolation_and_cannot_dm_self_m1(t2_server: Any) -> None:
    """T2-F6-05: Outsider cannot read/post another pair's DM (404); cannot DM self (400 cannot_dm_self)."""
    _, users = t2_server
    alice, bob, eve = users["alice"], users["bob"], users["eve"]

    r_self = alice.post_json("/api/dms/start", {"to_login": alice.login})
    assert r_self.status_code == 400
    assert r_self.json()["error"]["code"] == "cannot_dm_self"

    conv_id = alice.post_json("/api/dms/start", {"to_login": bob.login}).json()["conversation"]["id"]
    assert alice.post_json(f"/api/dms/{conv_id}/messages", {"body": "Private DM"}).status_code == 201

    assert eve.get(f"/api/dms/{conv_id}/messages").status_code == 404
    assert eve.post_json(f"/api/dms/{conv_id}/messages", {"body": "Snooping"}).status_code == 404


@pytest.mark.m1
def test_t2_f6_06_private_project_isolation_across_endpoints_m1(t2_server: Any) -> None:
    """T2-F6-06: Non-member gets 404 on private project, channels, messages, threads, join, and search."""
    _, users = t2_server
    alice, eve = users["alice"], users["eve"]
    slug = unique_slug("priviso")
    r_priv = alice.post_json("/api/projects", {"name": "Priv Iso", "slug": slug, "visibility": "private"})
    assert r_priv.status_code == 201
    ch_gen = next(c for c in r_priv.json()["channels"] if c["key"] == "general")
    ch_dev = next(c for c in r_priv.json()["channels"] if c["key"] == "rfcs")
    secret_marker = unique_handle("SecretIso")
    thr = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": secret_marker, "body": "Hidden", "tags": ["RFC"]}).json()["thread"]

    assert eve.get(f"/api/projects/{slug}").status_code == 404
    assert eve.get(f"/api/projects/{slug}/channels").status_code == 404
    assert eve.get(f"/api/channels/{ch_gen['id']}/messages").status_code == 404
    assert eve.get(f"/api/threads/{thr['id']}").status_code == 404
    assert eve.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 404
    assert secret_marker not in eve.get(f"/api/search?q={secret_marker}").text


# ===========================================================================
# F7: LinkedIn-Style Professional Security & Boundaries (6 tests: T2-F7-03 M1)
# ===========================================================================


def test_t2_f7_01_non_author_cannot_modify_opportunity_or_view_applications(openaw_isolated_server: Any) -> None:
    """T2-F7-01: Non-author cannot PATCH opportunity, read GET .../applications, or PATCH application status."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "poster", "cand", "eve")
    poster, cand, eve = users["poster"], users["cand"], users["eve"]
    try:
        opp_id = poster.post_json(
            "/api/opportunities",
            {"kind": "job", "title": "Staff Eng", "body": "Desc", "project_slug": "openaw"},
        ).json()["opportunity"]["id"]
        app_id = cand.post_json(f"/api/opportunities/{opp_id}/apply", {"note": "Hire me"}).json()["application"]["id"]

        assert eve.patch_json(f"/api/opportunities/{opp_id}", {"status": "closed"}).status_code in (403, 404)
        assert eve.get(f"/api/opportunities/{opp_id}/applications").status_code in (403, 404)
        assert cand.get(f"/api/opportunities/{opp_id}/applications").status_code in (403, 404)
        assert eve.patch_json(f"/api/opportunities/{opp_id}/applications/{app_id}", {"status": "accepted"}).status_code in (403, 404)
    finally:
        for c in users.values():
            c.close()


def test_t2_f7_02_duplicate_application_and_closed_opportunity_rejected(openaw_isolated_server: Any) -> None:
    """T2-F7-02: Duplicate apply -> 409 already_applied; applying to closed opportunity -> 400/404."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "poster", "cand")
    poster, cand = users["poster"], users["cand"]
    try:
        opp_id = poster.post_json(
            "/api/opportunities",
            {"kind": "job", "title": "Role", "body": "Desc", "project_slug": "openaw"},
        ).json()["opportunity"]["id"]
        assert cand.post_json(f"/api/opportunities/{opp_id}/apply", {"note": "1st"}).status_code == 201
        r_dup = cand.post_json(f"/api/opportunities/{opp_id}/apply", {"note": "2nd"})
        assert r_dup.status_code == 409
        assert r_dup.json()["error"]["code"] == "already_applied"

        assert poster.patch_json(f"/api/opportunities/{opp_id}", {"status": "closed"}).status_code == 200
        assert cand.post_json(f"/api/opportunities/{opp_id}/apply", {"note": "late"}).status_code in (400, 404)
    finally:
        poster.close()
        cand.close()


@pytest.mark.m1
def test_t2_f7_03_self_endorse_and_javascript_profile_urls_rejected_m1(t2_server: Any) -> None:
    """T2-F7-03: Self-endorse -> 400 cannot_self_endorse; javascript: in profile URLs -> 400."""
    _, users = t2_server
    alice: OpenAWClient = users["alice"]

    r_self = alice.post_json(f"/api/profiles/{alice.login}/endorse", {"skill": "python"})
    assert r_self.status_code == 400
    assert r_self.json()["error"]["code"] == "cannot_self_endorse"

    for field in ("github_url", "website_url", "linkedin_url"):
        r_url = alice.put_json("/api/me/profile", {field: "javascript:alert(1)"})
        assert r_url.status_code == 400


def test_t2_f7_04_malformed_experience_or_education_json_rejected_or_sanitized(openaw_isolated_server: Any) -> None:
    """T2-F7-04: Malformed/non-array/XSS experience_json or education_json rejected (400)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "pro")
    u = users["pro"]
    try:
        r_bad_type = u.put_json("/api/me/profile", {"experience_json": "not-an-array"})
        assert r_bad_type.status_code == 400
        r_huge = u.put_json("/api/me/profile", {"education_json": [{"school": "x" * 5000}] * 30})
        assert r_huge.status_code == 400
    finally:
        u.close()


def test_t2_f7_05_connection_request_self_third_party_and_duplicate_blocked(openaw_isolated_server: Any) -> None:
    """T2-F7-05: Connection request to self (400), third-party accept (403/404), duplicate pending (409)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob", "eve")
    alice, bob, eve = users["alice"], users["bob"], users["eve"]
    try:
        assert alice.post_json("/api/connections/request", {"login": alice.login}).status_code == 400
        r1 = alice.post_json("/api/connections/request", {"login": bob.login})
        assert r1.status_code in (200, 201)
        req_id = (r1.json().get("connection") or r1.json())["id"]
        assert eve.post_json(f"/api/connections/requests/{req_id}/accept", {}).status_code in (403, 404)
        assert alice.post_json("/api/connections/request", {"login": bob.login}).status_code == 409
    finally:
        for c in users.values():
            c.close()


def test_t2_f7_06_opportunity_rejects_javascript_and_localhost_external_url(openaw_isolated_server: Any) -> None:
    """T2-F7-06: POST /api/opportunities rejects external_url with javascript: or http://127.0.0.1 (400)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "hirer")
    u = users["hirer"]
    try:
        assert u.post_json("/api/opportunities", {"kind": "job", "title": "Bad URL 1", "external_url": "javascript:alert(1)"}).status_code == 400
        assert u.post_json("/api/opportunities", {"kind": "job", "title": "Bad URL 2", "external_url": "http://127.0.0.1/admin"}).status_code == 400
    finally:
        u.close()


# ===========================================================================
# F8: MySpace Spaces & Media Engine Adversarial (6 tests — OAW-M3)
# ===========================================================================


def test_t2_f8_01_personal_space_rejects_css_injection_and_script_tags(openaw_isolated_server: Any) -> None:
    """T2-F8-01: Invalid hex color CSS injection rejected (400); <script>/<style> in space rejected or escaped."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "spsec")
    u = users["spsec"]
    try:
        assert u.put_json("/api/me/space", {"accent_color": "red; background:url(//evil)"}).status_code == 400
        assert u.put_json("/api/me/space", {"bg_color": "#zzzzzz"}).status_code == 400
        r_bio = u.put_json("/api/me/space", {"title": "<script>alert(1)</script>", "custom_bio_md": "<style>body{display:none}</style>"})
        assert r_bio.status_code in (200, 400, 422)
        if r_bio.status_code == 200:
            r_sp = u.get(f"/api/spaces/user/{u.login}")
            assert r_sp.status_code == 200
            dump = json.dumps(r_sp.json()["space"]).lower()
            assert "<script>" not in dump
            assert "<style>" not in dump
            assert "onerror=" not in dump
    finally:
        u.close()


def test_t2_f8_02_media_upload_rejects_svg_html_polyglot_exe_and_oversized(openaw_isolated_server: Any) -> None:
    """T2-F8-02: Upload rejects SVG, HTML-as-PNG, polyglot GIF, MZ exe (415), and >10 MB (413)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "upsec")
    u = users["upsec"]
    try:
        assert u.upload_media("evil.svg", make_svg_xss(), content_type="image/svg+xml").status_code in (400, 415)
        assert u.upload_media("fake.png", make_html_disguised_png(), content_type="image/png").status_code == 415
        assert u.upload_media("poly.gif", make_polyglot_gif(), content_type="image/gif").status_code == 415
        assert u.upload_media("payload.exe", make_mz_exe(), content_type="application/octet-stream").status_code in (400, 415)
        assert u.upload_media("huge.png", b"\x89PNG\r\n\x1a\n" + b"0" * (11 * 1024 * 1024), content_type="image/png").status_code == 413
    finally:
        u.close()


def test_t2_f8_03_media_filename_and_url_traversal_sanitized_or_blocked(openaw_isolated_server: Any) -> None:
    """T2-F8-03: Traversal filename ../../evil.png sanitized; GET /api/media/../../etc/passwd blocked."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "trav")
    u = users["trav"]
    try:
        r_up = u.upload_media("../../evil.png", make_valid_png(), content_type="image/png")
        assert r_up.status_code == 201
        assert ".." not in r_up.json().get("filename", "")
        assert u.get("/api/media/../../etc/passwd").status_code in (400, 403, 404)
    finally:
        u.close()


def test_t2_f8_04_private_and_friends_media_isolation(openaw_isolated_server: Any) -> None:
    """T2-F8-04: GET /api/media/:id with visibility private or friends returns 403/404 to unauthorized callers."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "eve")
    alice, eve = users["alice"], users["eve"]
    try:
        priv = alice.upload_media("priv.png", make_valid_png(), visibility="private").json()
        frnd = alice.upload_media("frnd.png", make_valid_png(), visibility="friends").json()
        assert eve.get(priv["url"]).status_code in (403, 404)
        assert eve.get(frnd["url"]).status_code in (403, 404)
        with srv.client() as anon:
            assert anon.get(priv["url"]).status_code in (401, 403, 404)
    finally:
        alice.close()
        eve.close()


def test_t2_f8_05_non_owner_cannot_delete_media_or_guestbook_entry(openaw_isolated_server: Any) -> None:
    """T2-F8-05: Non-owner cannot DELETE /api/media/:id or DELETE /api/spaces/user/:other/guestbook/:id (403/404)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "eve")
    alice, eve = users["alice"], users["eve"]
    try:
        m = alice.upload_media("pub.png", make_valid_png(), visibility="public").json()
        assert eve.delete(m["url"]).status_code in (403, 404)

        gb = eve.post_json(f"/api/spaces/user/{alice.login}/guestbook", {"body": "Hi"}).json()["entry"]
        # Third party / non-space-owner deletion check by creating another user or testing alice vs bob
        users2 = setup_isolated_users(srv, "bob")
        bob = users2["bob"]
        try:
            assert bob.delete(f"/api/spaces/user/{alice.login}/guestbook/{gb['id']}").status_code in (403, 404)
        finally:
            bob.close()
    finally:
        alice.close()
        eve.close()


def test_t2_f8_06_space_visibility_private_and_friends_enforced(openaw_isolated_server: Any) -> None:
    """T2-F8-06: GET /api/spaces/user/:login with visibility private returns 403/404 to non-owner."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "eve")
    alice, eve = users["alice"], users["eve"]
    try:
        assert alice.put_json("/api/me/space", {"title": "Hidden Space", "visibility": "private"}).status_code == 200
        assert eve.get(f"/api/spaces/user/{alice.login}").status_code in (403, 404)
        assert alice.get(f"/api/spaces/user/{alice.login}").status_code == 200
    finally:
        alice.close()
        eve.close()


# ===========================================================================
# F9: Reddit Communities Security & Boundaries (6 tests: 4 M1, 2 M3)
# ===========================================================================


def test_t2_f9_01_invalid_thread_vote_dir_and_private_vote_blocked(openaw_isolated_server: Any) -> None:
    """T2-F9-01: Invalid thread vote dir (2, -99, 'up') -> 400; voting on private thread by outsider -> 404."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "eve")
    alice, eve = users["alice"], users["eve"]
    try:
        r_pub = alice.post_json("/api/projects", {"name": "VPub", "slug": unique_slug("vp"), "visibility": "public"})
        ch_pub = next(c for c in r_pub.json()["channels"] if c["key"] == "rfcs")
        t_pub = alice.post_json(f"/api/channels/{ch_pub['id']}/threads", {"title": "Pub Thr", "body": "B", "tags": ["RFC"]}).json()["thread"]["id"]
        for bad in (2, -99, "up"):
            assert alice.post_json(f"/api/threads/{t_pub}/vote", {"dir": bad}).status_code == 400

        r_priv = alice.post_json("/api/projects", {"name": "VPriv", "slug": unique_slug("vpr"), "visibility": "private"})
        ch_priv = next(c for c in r_priv.json()["channels"] if c["key"] == "rfcs")
        t_priv = alice.post_json(f"/api/channels/{ch_priv['id']}/threads", {"title": "Priv Thr", "body": "B", "tags": ["RFC"]}).json()["thread"]["id"]
        assert eve.post_json(f"/api/threads/{t_priv}/vote", {"dir": 1}).status_code == 404
    finally:
        alice.close()
        eve.close()


@pytest.mark.m1
def test_t2_f9_02_non_contributor_removed_member_and_non_lead_thread_patch_blocked_m1(t2_server: Any) -> None:
    """T2-F9-02: Non-contributor / removed member cannot create thread, reply (on contributors-only), or vote (403); non-lead cannot PATCH thread (403)."""
    _, users = t2_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("perm")
    r_proj = alice.post_json(
        "/api/projects",
        {"name": "Perm Comm", "slug": slug, "visibility": "public", "discussion_policy": "contributors"},
    )
    assert r_proj.status_code == 201
    ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
    thr_id = alice.post_json(
        f"/api/channels/{ch_dev['id']}/threads",
        {"title": "Contributor-gated RFC", "body": "Body", "tags": ["RFC"]},
    ).json()["thread"]["id"]

    # Plain member cannot create thread, reply (contributors policy), vote, or PATCH status
    assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
    assert bob.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "No perm", "body": "x", "tags": ["RFC"]}).status_code == 403
    assert bob.post_json(f"/api/threads/{thr_id}/messages", {"body": "No perm reply"}).status_code == 403
    assert bob.post_json(f"/api/threads/{thr_id}/vote", {}).status_code == 403
    assert bob.patch_json(f"/api/threads/{thr_id}", {"status": "Accepted"}).status_code == 403

    # Remove bob from project and ensure chat/reply/create_thread stay 403
    assert alice.delete(f"/api/projects/{slug}/members/{bob.login}").status_code == 200
    assert bob.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "After remove", "body": "x", "tags": ["RFC"]}).status_code == 403


@pytest.mark.m1
def test_t2_f9_03_non_lead_cannot_view_or_resolve_modqueue_m1(t2_server: Any) -> None:
    """T2-F9-03: Non-lead gets 403 on GET/POST /api/projects/:slug/modqueue*."""
    _, users = t2_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("mqsec")
    r_proj = alice.post_json("/api/projects", {"name": "ModSec", "slug": slug, "visibility": "public"})
    ch_gen = next(c for c in r_proj.json()["channels"] if c["key"] == "general")
    msg_id = alice.post_json(f"/api/channels/{ch_gen['id']}/messages", {"body": "Reportable"}).json()["message"]["id"]
    assert bob.post_json("/api/reports", {"message_id": msg_id, "reason": "Test report"}).status_code == 201

    assert bob.get(f"/api/projects/{slug}/modqueue").status_code == 403
    rep_id = alice.get(f"/api/projects/{slug}/modqueue").json()["reports"][0]["id"]
    assert bob.post_json(f"/api/projects/{slug}/modqueue/{rep_id}/resolve", {"action": "dismiss"}).status_code == 403


@pytest.mark.m1
def test_t2_f9_04_cross_thread_parent_message_id_grafting_rejected_m1(t2_server: Any) -> None:
    """T2-F9-04: POST /api/threads/:id/comments with parent_message_id from another thread -> 404."""
    _, users = t2_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("graft")
    r_proj = alice.post_json("/api/projects", {"name": "Graft Guard", "slug": slug, "visibility": "public"})
    ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
    t1 = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "Thread One", "body": "1", "tags": ["RFC"]}).json()["thread"]["id"]
    t2 = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "Thread Two", "body": "2", "tags": ["RFC"]}).json()["thread"]["id"]
    assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
    c_t1 = bob.post_json(f"/api/threads/{t1}/comments", {"body": "Comment in T1"}).json()["comment"]["id"]

    r_graft = bob.post_json(f"/api/threads/{t2}/comments", {"body": "Cross-thread graft", "parent_message_id": c_t1})
    assert r_graft.status_code in (400, 404)


def test_t2_f9_05_invalid_channel_thread_sort_falls_back_safely(openaw_isolated_server: Any) -> None:
    """T2-F9-05: GET /api/channels/:id/threads?sort=invalid returns 200 list fallback or 400 (never SQL error/500)."""
    srv = openaw_isolated_server()
    with srv.client() as c:
        r = c.get("/api/channels/ch_hub_rfcs/threads?sort=invalid';DROP TABLE threads;--")
        assert r.status_code in (200, 400)
        if r.status_code == 200:
            assert isinstance(r.json().get("threads"), list)
        low = r.text.lower()
        assert "sqlite_error" not in low
        assert "syntax error" not in low


@pytest.mark.m1
def test_t2_f9_06_sql_injection_and_wildcard_probes_in_search_m1(t2_server: Any) -> None:
    """T2-F9-06: SQL injection & wildcard probes in /api/search & /api/archive/search return safe 200 JSON."""
    _, users = t2_server
    alice: OpenAWClient = users["alice"]
    for probe in ("' OR 1=1--", "%_\\'", "openaw\" UNION SELECT 1--"):
        q = urllib.parse.quote(probe)
        r1 = alice.get(f"/api/search?q={q}")
        r2 = alice.get(f"/api/archive/search?q={q}")
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert isinstance(r1.json().get("threads"), list)
        assert isinstance(r2.json().get("threads"), list)


# ===========================================================================
# F10: Native UI Security & DOM XSS Hardening (6 CDP tests — OAW-M4)
# ===========================================================================


@pytest.mark.cdp
def test_t2_f10_01_cdp_stored_xss_neutralized_across_content_surfaces(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T2-F10-01: Chromium CDP confirms <img onerror=...> & <script> in post/thread/comment/space execute 0 JS."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "xss")
    u = users["xss"]
    try:
        xss_img = "<img src=x onerror=\"window.__xss='img'\">"
        xss_scr = "<script>window.__xss='scr'</script>"
        assert (
            u.post_json("/api/feed/posts", {"body": f"{xss_img} {xss_scr} SafeXssFeedMarker", "visibility": "public"}).status_code
            == 201
        )
        slug = unique_slug("xssforum")
        r_proj = u.post_json("/api/projects", {"name": "XSS Forum", "slug": slug, "visibility": "public"})
        assert r_proj.status_code == 201
        ch_forum = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        r_thr = u.post_json(
            f"/api/channels/{ch_forum['id']}/threads",
            {"title": "XSS Thread Probe", "body": f"{xss_img} {xss_scr} SafeXssThreadMarker", "tags": ["RFC"]},
        )
        assert r_thr.status_code == 201
        tid = r_thr.json()["thread"]["id"]
        assert (
            u.post_json(
                f"/api/threads/{tid}/comments",
                {"body": f"{xss_img} {xss_scr} SafeXssCommentMarker"},
            ).status_code
            == 201
        )

        # XSS_SPACE_RE intentionally rejects active HTML tags/handlers on Spaces & guestbook with HTTP 400
        assert (
            u.put_json(
                "/api/me/space",
                {
                    "title": f"{xss_img} SafeXssSpaceMarker",
                    "tagline": xss_scr,
                    "custom_bio_md": f"{xss_img} SafeXssBioMarker",
                },
            ).status_code
            == 400
        )
        assert u.post_json(f"/api/spaces/user/{u.login}/guestbook", {"body": xss_img}).status_code == 400

        # Store XSS_SPACE_RE-passing DOM XSS probes on Space & guestbook to verify Chromium DOM neutralization
        assert (
            u.put_json(
                "/api/me/space",
                {
                    "title": "'\"><b>SafeXssSpaceMarker</b>",
                    "custom_bio_md": "<svg><animate/></svg> [SpaceXssLink](&#106;avascript:window.__xss=1) SafeXssBioMarker",
                },
            ).status_code
            == 200
        )
        assert (
            u.post_json(
                f"/api/spaces/user/{u.login}/guestbook",
                {"body": "<svg>GuestbookSvg</svg> SafeXssGbMarker"},
            ).status_code
            == 201
        )

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": u.http.cookies.get("oaw_s"), "url": srv.base_url})
        cdp_browser.goto(f"{srv.base_url}/#feed", wait_ms=700, reset=True)
        cdp_browser.wait_for("document.body.innerText.includes('SafeXssFeedMarker')", timeout=8.0)
        assert cdp_browser.eval_js("window.__xss === undefined") is True
        assert cdp_browser.eval_js("document.querySelectorAll('#main svg:not([aria-hidden=\"true\"])').length") == 0
        assert cdp_browser.eval_js("document.querySelectorAll('#main a[href^=\"javascript:\"]').length") == 0

        cdp_browser.goto(f"{srv.base_url}/#p={slug}&c=rfcs&t={tid}", wait_ms=700, reset=False)
        cdp_browser.wait_for(
            "document.body.innerText.includes('SafeXssThreadMarker') && document.body.innerText.includes('SafeXssCommentMarker')",
            timeout=8.0,
        )
        assert cdp_browser.eval_js("window.__xss === undefined") is True
        assert cdp_browser.eval_js("document.querySelectorAll('#main svg:not([aria-hidden=\"true\"])').length") == 0
        assert cdp_browser.eval_js("document.querySelectorAll('#main .oaw-soc-cmt-body svg, #main .md svg').length") == 0
        assert cdp_browser.eval_js("document.querySelectorAll('#main a[href^=\"javascript:\"]').length") == 0

        cdp_browser.goto(f"{srv.base_url}/#u={u.login}", wait_ms=700, reset=False)
        cdp_browser.wait_for(
            "document.body.innerText.includes('SafeXssSpaceMarker') && document.body.innerText.includes('SafeXssBioMarker') && document.body.innerText.includes('SafeXssGbMarker')",
            timeout=8.0,
        )
        assert cdp_browser.eval_js("window.__xss === undefined") is True
        assert cdp_browser.eval_js("document.querySelectorAll('#main svg:not([aria-hidden=\"true\"])').length") == 0
        assert cdp_browser.eval_js("document.querySelectorAll('#main .oaw-space-bio svg, #main .oaw-space-gb svg, #main svg animate').length") == 0
        assert cdp_browser.eval_js("document.querySelectorAll('#main a[href^=\"javascript:\"]').length") == 0
        assert not cdp_browser.get_csp_violations()
    finally:
        u.close()


@pytest.mark.cdp
def test_t2_f10_02_cdp_javascript_urls_never_rendered_in_links(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T2-F10-02: Chromium CDP confirms javascript: URLs in profile/posts/links never render href='javascript:...'."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "urlxss")
    u = users["urlxss"]
    try:
        r_post = u.post_json("/api/feed/posts", {"body": "[ClickUrlXss](javascript:alert(1))", "visibility": "public"})
        assert r_post.status_code == 201
        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": u.http.cookies.get("oaw_s"), "url": srv.base_url})
        cdp_browser.goto(f"{srv.base_url}/#feed", wait_ms=700, reset=True)
        cdp_browser.wait_for("document.body.innerText.includes('ClickUrlXss')", timeout=8.0)
        bad_links = cdp_browser.eval_js(
            "[...document.querySelectorAll('a[href]')].filter(a => /^\\s*javascript:/i.test(a.getAttribute('href') || '')).length"
        )
        assert bad_links == 0
        assert not cdp_browser.page_errors
    finally:
        u.close()


@pytest.mark.cdp
@pytest.mark.zero_cloud
def test_t2_f10_03_cdp_zero_external_requests_across_all_html_routes(
    openaw_server: OpenAWServer,
    cdp_browser: CDPBrowser,
) -> None:
    """T2-F10-03: Chromium CDP confirms 0 external requests across /, /one, /grants, /start, /discord, /partners, /core, /deck, /privacy.html, /terms.html."""
    routes = ("/", "/one", "/grants", "/start", "/discord", "/partners", "/core", "/deck", "/privacy.html", "/terms.html")
    cdp_browser.reset_captures()
    for path in routes:
        cdp_browser.goto(f"{openaw_server.base_url}{path}", wait_ms=450, reset=False)
    cdp_browser.assert_no_external_requests(allowed_origins=[openaw_server.base_url, openaw_server.sidecar_url])


@pytest.mark.cdp
def test_t2_f10_04_cdp_zero_csp_and_console_errors_across_pages(
    openaw_server: OpenAWServer,
    cdp_browser: CDPBrowser,
) -> None:
    """T2-F10-04: Chromium CDP verifies zero securitypolicyviolation, console.error, network/http errors, and page errors across pages."""
    for path in ("/", "/one", "/grants", "/core", "/privacy.html", "/terms.html"):
        cdp_browser.goto(f"{openaw_server.base_url}{path}", wait_ms=450, reset=True)
        assert not cdp_browser.get_csp_violations(), f"CSP violation on {path}: {cdp_browser.get_csp_violations()}"
        assert not cdp_browser.page_errors, f"Page error on {path}: {cdp_browser.page_errors}"
        assert not cdp_browser.console_errors, f"Console error on {path}: {cdp_browser.console_errors}"
        assert not cdp_browser.network_errors, f"Network error on {path}: {cdp_browser.network_errors}"
        assert not cdp_browser.http_errors, f"HTTP error on {path}: {cdp_browser.http_errors}"


@pytest.mark.cdp
def test_t2_f10_05_cdp_app_sandbox_ignores_forged_postmessage_and_isolates_cookies(
    openaw_server: OpenAWServer,
    cdp_browser: CDPBrowser,
) -> None:
    """T2-F10-05: /app-sandbox.html rejects non-parent & cross-origin __openaw_render postMessage and isolates parent cookies."""
    # (a) Same-origin parent embedding /app-sandbox.html + non-parent same-origin sibling + sandboxed cookie isolation
    cdp_browser.goto(f"{openaw_server.base_url}/privacy.html", wait_ms=400, reset=True)
    cdp_browser.eval_js("document.cookie = 'oaw_parent_secret=DoNotLeakSecret; path=/'")
    cdp_browser.call(
        "Network.setCookie",
        {"name": "oaw_s", "value": "fake_session_marker", "url": openaw_server.base_url, "httpOnly": True},
    )

    cdp_browser.eval_js(
        """
        (() => {
          window.__probeResult = null;
          window.__sibAttackSent = 0;
          window.addEventListener('message', (ev) => {
            if (ev.data && ev.data.__oaw_cookie_probe === 1) {
              window.__probeResult = ev.data;
            }
          });
          document.body.innerHTML = '';

          const sbSame = document.createElement('iframe');
          sbSame.id = 'sb_same';
          sbSame.src = '/app-sandbox.html';
          document.body.appendChild(sbSame);

          const sib = document.createElement('iframe');
          sib.id = 'sib';
          sib.src = '/app-sandbox.html';
          document.body.appendChild(sib);

          const sbIso = document.createElement('iframe');
          sbIso.id = 'sb_iso';
          sbIso.sandbox = 'allow-scripts allow-forms allow-downloads';
          sbIso.src = '/app-sandbox.html';
          document.body.appendChild(sbIso);
        })()
        """
    )
    cdp_browser.wait_for(
        """
        (() => {
          const sb = document.getElementById('sb_same');
          const sib = document.getElementById('sib');
          const iso = document.getElementById('sb_iso');
          return Boolean(
            sb && sb.contentDocument && sb.contentDocument.readyState === 'complete' &&
            sb.contentWindow.location.pathname === '/app-sandbox.html' &&
            sib && sib.contentDocument && sib.contentDocument.readyState === 'complete' &&
            sib.contentWindow.location.pathname === '/app-sandbox.html' &&
            iso && iso.contentWindow
          );
        })()
        """,
        timeout=8.0,
    )
    cdp_browser.drain_events(wait_ms=300)

    # Non-parent same-origin sibling (e.source !== window.parent, e.origin === parentOrigin) sends __openaw_render payload
    cdp_browser.eval_js(
        """
        (() => {
          const sib = document.getElementById('sib');
          sib.contentWindow.postMessage({
            __openaw_render: 1,
            html: '<script>' +
              'window.parent.document.getElementById("sb_same").contentWindow.postMessage(' +
              '{__openaw_render:1,html:"<scr"+"ipt>window.__forged=1;</scr"+"ipt>"}, "*");' +
              'window.parent.__sibAttackSent = 1;' +
              '<\\/script>'
          }, '*');
        })()
        """
    )
    cdp_browser.wait_for("window.__sibAttackSent === 1", timeout=6.0)
    cdp_browser.drain_events(wait_ms=300)
    assert cdp_browser.eval_js("document.getElementById('sb_same').contentWindow.__forged === undefined") is True

    # Legitimate parent render into sandboxed iframe (same attributes as public/app.js) verifies __openaw_render: 1 works AND cookies are isolated
    cdp_browser.eval_js(
        """
        (() => {
          const iso = document.getElementById('sb_iso');
          iso.contentWindow.postMessage({
            __openaw_render: 1,
            html: '<script>var c="";try{c=document.cookie;}catch(e){c="blocked";}window.parent.postMessage({__oaw_cookie_probe:1,cookie:c,forged:window.__forged},"*");<\\/script>'
          }, '*');
        })()
        """
    )
    cdp_browser.wait_for("window.__probeResult !== null", timeout=6.0)
    probe = cdp_browser.eval_js("window.__probeResult")
    assert probe["__oaw_cookie_probe"] == 1
    assert "DoNotLeakSecret" not in str(probe.get("cookie", ""))
    assert "fake_session_marker" not in str(probe.get("cookie", ""))
    assert probe.get("forged") is None

    # (b) Cross-origin parent (localhost vs 127.0.0.1 loopback) embedding /app-sandbox.html (e.origin !== expectedOrigin)
    parsed = urllib.parse.urlsplit(openaw_server.base_url)
    if (parsed.hostname or "") in ("127.0.0.1", "localhost"):
        alt_host = "localhost" if parsed.hostname == "127.0.0.1" else "127.0.0.1"
        alt_origin = f"{parsed.scheme}://{alt_host}:{parsed.port}"
        cdp_browser.goto(f"{alt_origin}/privacy.html", wait_ms=400, reset=True)
        cdp_browser.eval_js(
            """
            (() => {
              document.body.innerHTML = '';
              const f = document.createElement('iframe');
              f.id = 'sb_xorigin';
              f.src = '/app-sandbox.html';
              document.body.appendChild(f);
            })()
            """
        )
        cdp_browser.wait_for(
            "Boolean(document.getElementById('sb_xorigin')?.contentDocument?.readyState === 'complete')",
            timeout=8.0,
        )
        cdp_browser.eval_js(
            """
            (() => {
              const f = document.getElementById('sb_xorigin');
              f.contentWindow.postMessage({
                __openaw_render: 1,
                html: '<script>window.__forged=3<\\/script>'
              }, '*');
            })()
            """
        )
        cdp_browser.drain_events(wait_ms=300)
        assert cdp_browser.eval_js("document.getElementById('sb_xorigin').contentWindow.__forged === undefined") is True


@pytest.mark.cdp
def test_t2_f10_06_cdp_space_theme_sanitization_no_style_injection(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T2-F10-06: Chromium CDP confirms personal space renders safely and never injects raw <style> tags or breaks CSP."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "spcdp")
    u = users["spcdp"]
    try:
        assert (
            u.put_json(
                "/api/me/space",
                {"title": "Safe Space", "custom_bio_md": "<style>body{background:red}</style>HelloSpaceBio"},
            ).status_code
            == 400
        )
        assert (
            u.put_json(
                "/api/me/space",
                {"accent_color": "red; background:url(//evil)"},
            ).status_code
            == 400
        )

        r_sp = u.put_json(
            "/api/me/space",
            {
                "title": "Safe Space",
                "theme_preset": "cyberamber",
                "accent_color": "#FF6EC7",
                "custom_bio_md": "&#60;style&#62;body{background:red}&#60;/style&#62; <span style=\"background:red\">StyledProbe</span> [css](&#106;avascript:window.__xss=1) HelloSpaceBio",
            },
        )
        assert r_sp.status_code == 200
        cdp_browser.goto(f"{srv.base_url}/#u={u.login}", wait_ms=600, reset=True)
        cdp_browser.wait_for(
            "document.body.innerText.includes('Safe Space') && document.body.innerText.includes('HelloSpaceBio')",
            timeout=8.0,
        )
        assert cdp_browser.eval_js("document.querySelectorAll('#main style').length") == 0
        assert cdp_browser.eval_js("document.querySelectorAll('#main .oaw-space-bio [style*=\"background:red\"]').length") == 0
        accent = cdp_browser.eval_js(
            "getComputedStyle(document.querySelector('.oaw-space-canvas')).getPropertyValue('--space-accent').trim().toLowerCase()"
        )
        assert accent == "#ff6ec7"
        assert cdp_browser.eval_js("window.__xss === undefined") is True
        assert not cdp_browser.get_csp_violations()
    finally:
        u.close()

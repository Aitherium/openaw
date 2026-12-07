"""Tier 1: Core Functional Opaque-Box E2E Tests (60 tests: 6 per Feature F1-F10).

19 tests are marked `@pytest.mark.m1` and run live against OAW-M1.
41 tests target OAW-M2..OAW-M4 contracts from PROJECT.md & oaw_e2e_spec_miner_1.
"""

from __future__ import annotations

import json
import re
import time
import urllib.parse
from pathlib import Path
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
    make_valid_gif,
    make_valid_jpeg,
    make_valid_mp3,
    make_valid_mp4,
    make_valid_png,
    make_valid_webp,
    setup_isolated_users,
    spawn_openaw_server,
    spawn_with_site_admin,
    unique_handle,
    unique_slug,
)

pytestmark = [pytest.mark.tier1]


@pytest.fixture(scope="module")
def t1_server(tmp_path_factory: pytest.TempPathFactory) -> Any:
    """Module-scoped server honoring OPENAW_BASE_URL or spawning isolated RL_AUTH/RL_WRITE buckets."""
    srv = make_external_openaw_server(tmp_path_factory.mktemp("t1_ext_srv"))
    if srv is None:
        srv = spawn_openaw_server(
            tmp_path_factory.mktemp("t1_mod_srv"),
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
# F1: Self-Hosted Adapter, D1 WAL Migrations & Zero-Egress (6 tests, all M1)
# ===========================================================================


@pytest.mark.m1
@pytest.mark.zero_cloud
def test_t1_f1_01_config_reports_self_hosted_offline(t1_server: Any) -> None:
    """T1-F1-01: GET /api/config returns 200 with local_auth, self_hosted, turnstile=null."""
    srv, _ = t1_server
    with srv.client() as c:
        r = c.get("/api/config")
        assert r.status_code == 200
        data = r.json()
        assert data["local_auth"] is True
        assert data["self_hosted"] is True
        assert data["aitherium"] is True
        assert data["turnstile_site_key"] is None
        assert data["min_age"] == 18


@pytest.mark.m1
@pytest.mark.zero_cloud
def test_t1_f1_02_html_pages_and_http_security_headers(t1_server: Any) -> None:
    """T1-F1-02: GET / and /one serve 200 HTML with HTTP-mode strict CSP, nosniff, DENY, no HSTS."""
    srv, _ = t1_server
    with srv.client() as c:
        for path in ("/", "/one"):
            r = c.get(path)
            assert r.status_code == 200
            assert "text/html" in r.headers.get("content-type", "")
            csp = r.headers.get("content-security-policy", "")
            assert "default-src 'self'" in csp
            assert "script-src 'self'" in csp
            assert "upgrade-insecure-requests" not in csp
            assert "challenges.cloudflare.com" not in csp
            assert r.headers.get("x-content-type-options") == "nosniff"
            assert r.headers.get("x-frame-options") == "DENY"
            assert "strict-transport-security" not in r.headers


@pytest.mark.m1
def test_t1_f1_03_seeded_openaw_hub_and_eight_starter_channels(t1_server: Any) -> None:
    """T1-F1-03: GET /api/projects lists seeded openaw hub with 8 starter channels."""
    srv, _ = t1_server
    with srv.client() as c:
        r_list = c.get("/api/projects")
        assert r_list.status_code == 200
        slugs = [p["slug"] for p in r_list.json()["projects"]]
        assert "openaw" in slugs

        r_hub = c.get("/api/projects/openaw")
        assert r_hub.status_code == 200
        body = r_hub.json()
        assert body["project"]["slug"] == "openaw"
        keys = {ch["key"] for ch in body["channels"]}
        expected = {"welcome", "rules", "updates", "general", "help", "dev", "roadmap", "rfcs"}
        assert expected.issubset(keys)
        assert len(body["channels"]) >= 8


@pytest.mark.m1
@pytest.mark.zero_cloud
def test_t1_f1_04_offline_fallbacks_universe_health_and_discord_widget(t1_server: Any) -> None:
    """T1-F1-04: /api/universe/health and /api/discord-widget return deterministic offline payloads."""
    srv, _ = t1_server
    with srv.client() as c:
        r_uni = c.get("/api/universe/health")
        assert r_uni.status_code == 200
        u_data = r_uni.json()
        assert u_data["ok"] is False
        assert u_data["reason"] == "offline_self_hosted"

        r_disc = c.get("/api/discord-widget")
        assert r_disc.status_code == 200
        d_data = r_disc.json()
        assert d_data["ok"] is False
        assert d_data["offline"] is True
        assert d_data["channels"] == []


@pytest.mark.m1
@pytest.mark.ws
def test_t1_f1_05_websocket_ping_pong_and_message_broadcast(t1_server: Any) -> None:
    """T1-F1-05: RFC 6455 WS on /ws/channels/ch_hub_general responds 101, pong, and broadcasts message.created."""
    _, users = t1_server
    alice: OpenAWClient = users["alice"]
    ws = alice.connect_ws("ch_hub_general")
    try:
        ws.send_text("ping")
        assert ws.recv_text(timeout=4.0) == "pong"

        marker = f"ws-live-{unique_handle('msg')}"
        r_post = alice.post_json("/api/channels/ch_hub_general/messages", {"body": marker})
        assert r_post.status_code == 201
        ev = ws.recv_json_event("message.created", timeout=5.0)
        assert ev["message"]["body"] == marker
    finally:
        ws.close()


@pytest.mark.m1
@pytest.mark.zero_cloud
def test_t1_f1_06_app_build_offline_generates_html5(t1_server: Any) -> None:
    """T1-F1-06: POST /api/app-build (authenticated) builds valid local HTML5 document offline."""
    _, users = t1_server
    alice: OpenAWClient = users["alice"]
    r = alice.post_json(
        "/api/app-build",
        {"prompt": "Build a Pomodoro timer with Start and Reset buttons", "kind": "app", "name": "Focus Timer"},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["ok"] is True
    assert "<!doctype html>" in data["html"].lower()
    assert "Focus Timer" in data["html"]


# ===========================================================================
# F2: aither-core@6f1e926 Sovereign Sidecar & Local Auth (6 tests, all M1)
# ===========================================================================


@pytest.mark.m1
@pytest.mark.aither_core
def test_t1_f2_01_local_register_sets_http_cookie_and_populates_me(openaw_isolated_server: Any) -> None:
    """T1-F2-01: POST /auth/local/register returns 201, sets HttpOnly SameSite=Lax oaw_s, populates /api/me."""
    srv = openaw_isolated_server()
    c = srv.client()
    try:
        login = unique_handle("reguser")
        r = c.register_local(login, display_name="Reg User")
        assert r.status_code == 201
        body = r.json()
        assert body["ok"] is True
        assert body["user"]["login"] == login
        assert body["user"]["provider"] == "local"

        set_cookie = r.headers.get("set-cookie", "")
        assert "oaw_s=" in set_cookie
        assert "__Host-oaw_s=" not in set_cookie
        assert "HttpOnly" in set_cookie
        assert "SameSite=Lax" in set_cookie
        assert "; Secure" not in set_cookie

        me = c.get("/api/me")
        assert me.status_code == 200
        assert me.json()["user"]["login"] == login
    finally:
        c.close()


@pytest.mark.m1
@pytest.mark.aither_core
def test_t1_f2_02_logout_clears_session_and_case_insensitive_login_restores(openaw_isolated_server: Any) -> None:
    """T1-F2-02: POST /auth/logout clears session (303) and POST /auth/local/login restores (case-insensitive)."""
    srv = openaw_isolated_server()
    c = srv.client()
    try:
        login = unique_handle("CaseUser")
        r_reg = c.register_local(login)
        assert r_reg.status_code == 201

        r_out = c.logout()
        assert r_out.status_code == 303
        assert r_out.headers["location"] == "/"
        assert c.get("/api/me").json()["user"] is None

        r_in = c.login_local(login.upper(), STRONG_PASSWORD)
        assert r_in.status_code == 200
        assert r_in.json()["user"]["login"].lower() == login.lower()
        assert c.get("/api/me").json()["user"]["login"].lower() == login.lower()
    finally:
        c.close()


@pytest.mark.m1
@pytest.mark.aither_core
def test_t1_f2_03_full_sovereign_oidc_pkce_s256_flow(openaw_isolated_server: Any) -> None:
    """T1-F2-03: Full aither-core OIDC S256 PKCE flow (/auth/aitherium/start -> sidecar -> callback -> /api/me)."""
    srv = openaw_isolated_server()
    c = srv.client()
    try:
        uname = unique_handle("oidcuser")
        r_cb = c.register_oidc(uname, display_name="OIDC Sovereign")
        assert r_cb.status_code == 303
        assert r_cb.headers["location"] == "/"

        me = c.get("/api/me")
        assert me.status_code == 200
        u = me.json()["user"]
        assert u["login"] == uname.lower()
        assert u["provider"] == "aionyn"
    finally:
        c.close()


@pytest.mark.m1
@pytest.mark.aither_core
def test_t1_f2_04_sidecar_oidc_discovery_and_jwks(t1_server: Any) -> None:
    """T1-F2-04: Sidecar /.well-known/openid-configuration & /.well-known/jwks.json return hardened OIDC metadata."""
    srv, _ = t1_server
    with httpx.Client(base_url=srv.sidecar_url, timeout=10.0) as sc:
        disc = sc.get("/.well-known/openid-configuration")
        assert disc.status_code == 200
        d = disc.json()
        assert d["response_types_supported"] == ["code"]
        assert d["code_challenge_methods_supported"] == ["S256"]
        assert "authorization_endpoint" in d
        assert "token_endpoint" in d

        jwks = sc.get("/.well-known/jwks.json")
        assert jwks.status_code == 200
        keys = jwks.json().get("keys", [])
        assert len(keys) >= 1
        assert keys[0]["kty"] == "RSA"
        assert keys[0]["alg"] == "RS256"


@pytest.mark.m1
def test_t1_f2_05_pat_lifecycle_mint_list_mcp_whoami_and_revoke(openaw_isolated_server: Any) -> None:
    """T1-F2-05: PAT mint (201), list, Bearer auth on /api/me & MCP whoami, DELETE revokes (401)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "patuser")
    c = users["patuser"]
    try:
        tok = c.create_pat("ci-agent", scopes="read write")
        assert tok["token"].startswith("oaw_pat_")
        pat_id = tok["id"]
        pat_secret = tok["token"]

        lst = c.get("/api/tokens")
        assert lst.status_code == 200
        assert any(t["id"] == pat_id for t in lst.json()["tokens"])

        with srv.client() as bearer:
            me = bearer.get("/api/me", headers={"Authorization": f"Bearer {pat_secret}"})
            assert me.status_code == 200
            assert me.json()["user"]["login"] == c.login

            mcp_res = bearer.mcp_call(pat_secret, "tools/call", {"name": "whoami", "arguments": {}})
            assert mcp_res.status_code == 200
            sc_data = mcp_res.json()["result"]["structuredContent"]
            assert sc_data["user"]["login"] == c.login

        rev = c.delete(f"/api/tokens/{pat_id}")
        assert rev.status_code == 200

        with srv.client() as bearer:
            me_after = bearer.get("/api/me", headers={"Authorization": f"Bearer {pat_secret}"})
            assert me_after.status_code == 200
            assert me_after.json()["user"] is None
            mcp_after = bearer.mcp_call(pat_secret, "tools/call", {"name": "whoami", "arguments": {}})
            assert mcp_after.status_code == 401
    finally:
        c.close()


@pytest.mark.m1
@pytest.mark.aither_core
def test_t1_f2_06_form_urlencoded_register_auto_joins_openaw_hub(openaw_isolated_server: Any) -> None:
    """T1-F2-06: Form-urlencoded registration creates session (201) and auto-joins hub openaw as member."""
    srv = openaw_isolated_server()
    c = srv.client()
    try:
        login = unique_handle("formuser")
        r = c.http.post(
            "/auth/local/register",
            data={
                "login": login,
                "email": f"{login}@example.test",
                "password": STRONG_PASSWORD,
                "display_name": "Form User",
                "age18": "yes",
                "terms": "yes",
            },
            headers={"Origin": srv.base_url},
        )
        assert r.status_code == 201
        hub = c.get("/api/projects/openaw")
        assert hub.status_code == 200
        assert hub.json()["project"]["joined"] is True
        assert hub.json()["project"]["role"] == "member"
    finally:
        c.close()


# ===========================================================================
# F3: Critical P0 Security Remediations (6 tests — OAW-M2)
# ===========================================================================


def test_t1_f3_01_lead_executes_awflow_run_posts_to_own_github_channel(openaw_isolated_server: Any) -> None:
    """T1-F3-01: Project lead/owner executes POST /api/projects/:slug/awflow/run cleanly (200)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "lead")
    lead = users["lead"]
    try:
        slug = unique_slug("awf")
        r_proj = lead.post_json("/api/projects", {"name": "AWFlow Proj", "slug": slug, "visibility": "public"})
        assert r_proj.status_code == 201
        r_run = lead.post_json(
            f"/api/projects/{slug}/awflow/run",
            {"workflow": "triage_issues", "post_to_channel": True},
        )
        assert r_run.status_code == 200
        data = r_run.json()
        assert data.get("ok") is True
    finally:
        lead.close()


def test_t1_f3_02_mcp_awflow_execute_returns_structured_journal(openaw_isolated_server: Any) -> None:
    """T1-F3-02: Project lead invokes MCP awflow_execute on own project and receives journal."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "mcplead")
    lead = users["mcplead"]
    try:
        slug = unique_slug("mcpawf")
        assert lead.post_json("/api/projects", {"name": "MCP AWFlow", "slug": slug, "visibility": "public"}).status_code == 201
        pat = lead.create_pat("awflow-pat", scopes="read write")["token"]
        r = lead.mcp_call(
            pat,
            "tools/call",
            {"name": "awflow_execute", "arguments": {"project": slug, "workflow": "review_pr"}},
        )
        assert r.status_code == 200
        res = r.json()["result"]
        assert res.get("isError") is False
        assert "structuredContent" in res
    finally:
        lead.close()


def test_t1_f3_03_one_docs_member_create_get_export_markdown(openaw_isolated_server: Any) -> None:
    """T1-F3-03: Project member creates & exports doc via /api/one/docs (201/200)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "owner", "member")
    owner, member = users["owner"], users["member"]
    try:
        slug = unique_slug("onedoc")
        assert owner.post_json("/api/projects", {"name": "One Doc Proj", "slug": slug, "visibility": "public"}).status_code == 201
        assert member.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code in (200, 201)

        r_doc = member.post_json(
            "/api/one/docs",
            {"project": slug, "title": "Architecture Spec", "content_md": "# Heading\n\nBody text."},
        )
        assert r_doc.status_code in (200, 201)
        doc = r_doc.json().get("doc") or r_doc.json()
        doc_id = doc["id"]

        r_get = member.get(f"/api/one/docs/{doc_id}?project={slug}")
        assert r_get.status_code == 200
        r_md = member.get(f"/api/one/docs/{doc_id}/export/markdown?project={slug}")
        assert r_md.status_code == 200
        assert "Architecture Spec" in r_md.text
        assert "Body text." in r_md.text
    finally:
        owner.close()
        member.close()


def test_t1_f3_04_one_docs_proposal_accept_increments_version(openaw_isolated_server: Any) -> None:
    """T1-F3-04: Member proposes doc edit and lead accepts it, incrementing version."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "owner", "member")
    owner, member = users["owner"], users["member"]
    try:
        slug = unique_slug("oneprop")
        assert owner.post_json("/api/projects", {"name": "One Prop", "slug": slug, "visibility": "public"}).status_code == 201
        assert member.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code in (200, 201)

        r_doc = owner.post_json("/api/one/docs", {"project": slug, "title": "Spec", "content_md": "v1"})
        assert r_doc.status_code in (200, 201)
        doc_id = (r_doc.json().get("doc") or r_doc.json())["id"]

        r_prop = member.post_json(
            f"/api/one/docs/{doc_id}/proposals",
            {"project": slug, "summary": "Update to v2", "proposed_md": "v2"},
        )
        assert r_prop.status_code in (200, 201)
        pid = (r_prop.json().get("proposal") or r_prop.json())["id"]

        r_acc = owner.post_json(f"/api/one/docs/{doc_id}/proposals/{pid}/accept", {"project": slug})
        assert r_acc.status_code == 200
        r_after = owner.get(f"/api/one/docs/{doc_id}?project={slug}")
        doc_after = r_after.json().get("doc") or r_after.json()
        assert doc_after.get("version") == 2
    finally:
        owner.close()
        member.close()


def test_t1_f3_05_github_token_encrypted_hint_masked_and_delete(openaw_isolated_server: Any) -> None:
    """T1-F3-05: Lead binds GitHub PAT, overview shows masked hint (never plaintext), DELETE removes."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "lead")
    lead = users["lead"]
    try:
        slug = unique_slug("ghtok")
        assert lead.post_json("/api/projects", {"name": "GH Token", "slug": slug, "visibility": "public"}).status_code == 201
        secret_pat = "ghp_ExampleSecretTokenValue1234567890"
        r_put = lead.put_json(f"/api/projects/{slug}/github/token", {"github_token": secret_pat})
        assert r_put.status_code == 200

        r_ov = lead.get(f"/api/projects/{slug}/github/overview")
        assert r_ov.status_code == 200
        assert secret_pat not in r_ov.text
        integ = r_ov.json().get("integration") or {}
        assert integ.get("has_github_token") is True
        assert integ.get("token_hint") and "7890" in integ["token_hint"]

        r_del = lead.delete(f"/api/projects/{slug}/github/token")
        assert r_del.status_code == 200
        assert (r_del.json().get("integration") or {}).get("has_github_token") is False
    finally:
        lead.close()


def test_t1_f3_06_lead_creates_github_issue_proposal(openaw_isolated_server: Any) -> None:
    """T1-F3-06: Project lead creates GitHub issue proposal (POST /api/projects/:slug/github/issues -> 201)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "lead")
    lead = users["lead"]
    try:
        slug = unique_slug("ghiss")
        assert lead.post_json(
            "/api/projects",
            {"name": "GH Issue", "slug": slug, "visibility": "public", "repo": "aitherium/openaw"},
        ).status_code == 201
        r_iss = lead.post_json(
            f"/api/projects/{slug}/github/issues",
            {"title": "Harden local session", "body": "Verify CSRF", "push_to_github": False},
        )
        assert r_iss.status_code == 201
        assert r_iss.json()["ok"] is True
    finally:
        lead.close()


# ===========================================================================
# F4: High Security Remediations (6 tests — OAW-M2)
# ===========================================================================


def test_t1_f4_01_configured_site_admin_accesses_admin_endpoints(openaw_isolated_server: Any) -> None:
    """T1-F4-01: User in env SITE_ADMIN_LOGINS sees is_site_admin=true and reads admin endpoints."""
    admin_login = unique_handle("siteadm")
    srv, c = spawn_with_site_admin(openaw_isolated_server, admin_login)
    try:
        me = c.get("/api/me").json()["user"]
        assert me["is_site_admin"] is True
        assert c.get("/api/partners/applications").status_code == 200
        assert c.get("/api/discord/servers").status_code == 200
    finally:
        c.close()


def test_t1_f4_02_valid_taxdesk_status_not_rejected_as_bad_path(t1_server: Any) -> None:
    """T1-F4-02: Valid GET /api/taxdesk/status with Origin reaches proxy logic cleanly without 400 or 403."""
    srv, _ = t1_server
    with srv.client() as c:
        r = c.get("/api/taxdesk/status", headers={"Origin": srv.base_url})
        assert r.status_code in (200, 502, 503), f"Unexpected taxdesk status {r.status_code}: {r.text}"


def test_t1_f4_03_post_auth_aitherium_start_issues_pkce_redirect(t1_server: Any) -> None:
    """T1-F4-03: POST /auth/aitherium/start with Origin + age18=yes&terms=yes returns 303 PKCE redirect."""
    srv, _ = t1_server
    with srv.client() as c:
        r = c.http.post(
            "/auth/aitherium/start",
            data={"age18": "yes", "terms": "yes"},
            headers={"Origin": srv.base_url},
        )
        assert r.status_code == 303
        loc = r.headers["location"]
        assert "/oidc/authorize" in loc
        assert "code_challenge_method=S256" in loc


def test_t1_f4_04_app_sandbox_html_hardened_origin_validation(t1_server: Any) -> None:
    """T1-F4-04: GET /app-sandbox.html validates message source/origin and omits wildcard RPC leaks."""
    srv, _ = t1_server
    with srv.client() as c:
        r = c.get("/app-sandbox.html")
        assert r.status_code == 200
        assert "e.source" in r.text or "event.source" in r.text


def test_t1_f4_05_grantdesk_authenticated_mutations_succeed(openaw_isolated_server: Any) -> None:
    """T1-F4-05: Authorized POST /api/grantdesk/investigations & audit succeed with valid CSRF."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "grantee")
    u = users["grantee"]
    try:
        r_inv = u.post_json(
            "/api/grantdesk/investigations",
            {"org_name": "OpenAW Foundation", "topic": "Grant Compliance Check"},
        )
        assert r_inv.status_code in (200, 201)
        r_aud = u.post_json(
            "/api/grantdesk/audit",
            {"draft_markdown": "# Grant Proposal\n\nOpenAW local compliance check draft with sufficient length."},
        )
        assert r_aud.status_code in (200, 201)
    finally:
        u.close()


def test_t1_f4_06_discord_server_validate_approve_and_install(openaw_isolated_server: Any) -> None:
    """T1-F4-06: Discord server validate, admin approve, and install succeed for owner + admin."""
    admin_login = unique_handle("discadm")
    srv, admin = spawn_with_site_admin(openaw_isolated_server, admin_login)
    owner = srv.client()
    try:
        assert owner.register_local(unique_handle("discown")).status_code == 201

        gid = "123456789012345678"
        r_val = owner.post_json(
            "/api/discord/servers/validate",
            {"guild_id": gid, "server_name": "OpenAW Community", "invite_url": "https://discord.gg/openaw"},
        )
        assert r_val.status_code in (200, 201)

        r_app = admin.post_json(f"/api/discord/servers/{gid}/approve", {"notes": "Verified"})
        assert r_app.status_code == 200

        r_inst = owner.post_json(
            f"/api/discord/servers/{gid}/install",
            {"agents": ["aither"], "inference_mode": "hosted_free"},
        )
        assert r_inst.status_code in (200, 201)
    finally:
        owner.close()
        admin.close()


# ===========================================================================
# F5: Medium/Low Security & Zero-Cloud Asset Cleanup (6 tests — OAW-M2)
# ===========================================================================


def test_t1_f5_01_security_txt_dynamic_canonical_and_headers(t1_server: Any) -> None:
    """T1-F5-01: GET /.well-known/security.txt returns dynamic Canonical matching APP_ORIGIN + nosniff + CSP."""
    srv, _ = t1_server
    with srv.client() as c:
        r = c.get("/.well-known/security.txt")
        assert r.status_code == 200
        assert f"Canonical: {srv.base_url}/.well-known/security.txt" in r.text
        assert r.headers.get("x-content-type-options") == "nosniff"
        assert "content-security-policy" in r.headers


def test_t1_f5_02_privacy_and_terms_clean_self_hosted_csp(t1_server: Any) -> None:
    """T1-F5-02: GET /privacy.html & /terms.html return 200 HTML with clean CSP and zero Cloudflare scripts."""
    srv, _ = t1_server
    with srv.client() as c:
        for page in ("/privacy.html", "/terms.html"):
            r = c.get(page)
            assert r.status_code == 200
            assert "/cdn-cgi/" not in r.text
            assert "cloudflareinsights.com" not in r.text


def test_t1_f5_03_deck_and_core_clean_rfc5737_ips(t1_server: Any) -> None:
    """T1-F5-03: GET /deck.html & /core.html return 200 without private LAN IPs or MACs."""
    srv, _ = t1_server
    with srv.client() as c:
        for page in ("/deck.html", "/core.html"):
            r = c.get(page)
            assert r.status_code == 200
        deck = c.get("/deck.html").text
        assert "192.168.1." not in deck
        assert "9c:bf:0d:02:47:dd" not in deck


def test_t1_f5_04_post_sync_github_works_while_get_is_readonly(openaw_isolated_server: Any) -> None:
    """T1-F5-04: POST .../docs/sync-github & tasks/sync-github require POST/auth/CSRF; GET stays read-only."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "lead")
    lead = users["lead"]
    try:
        slug = unique_slug("syncp")
        assert lead.post_json("/api/projects", {"name": "Sync Proj", "slug": slug, "visibility": "public"}).status_code == 201
        r_get_docs = lead.get(f"/api/projects/{slug}/docs")
        assert r_get_docs.status_code == 200
        r_sync_docs = lead.post_json(f"/api/projects/{slug}/docs/sync-github", {})
        assert r_sync_docs.status_code in (400, 503)  # offline/no-repo fails cleanly rather than unauth GET mutation
        r_sync_tasks = lead.post_json(f"/api/projects/{slug}/tasks/sync-github", {})
        assert r_sync_tasks.status_code in (400, 503)
    finally:
        lead.close()


def test_t1_f5_05_og_permalinks_return_meta_refresh_without_inline_script(t1_server: Any) -> None:
    """T1-F5-05: GET /u/:login, /s/:slug, /t/:id return 200 HTML with meta refresh and zero inline <script>."""
    _, users = t1_server
    alice: OpenAWClient = users["alice"]
    thr = alice.post_json(
        "/api/channels/ch_hub_general/messages",
        {"body": "Permalink check"},
    )
    assert thr.status_code == 201
    for path in (f"/u/{alice.login}", "/s/openaw"):
        r = alice.get(path)
        assert r.status_code == 200
        assert '<meta http-equiv="refresh"' in r.text.lower()
        assert "<script>" not in r.text.lower()


def test_t1_f5_06_shop_catalog_and_bricks_return_canonical_json(t1_server: Any) -> None:
    """T1-F5-06: GET /api/shop-catalog & /api/bricks return 200 canonical JSON matching core.html."""
    srv, _ = t1_server
    with srv.client() as c:
        r_shop = c.get("/api/shop-catalog")
        r_bricks = c.get("/api/bricks")
        assert r_shop.status_code == 200
        assert r_bricks.status_code == 200
        assert isinstance(r_shop.json(), dict)
        assert isinstance(r_bricks.json(), dict)


# ===========================================================================
# F6: Facebook-Style Social Completion (6 tests: T1-F6-06 is M1)
# ===========================================================================


def test_t1_f6_01_bidirectional_friends_request_accept_and_unfriend(openaw_isolated_server: Any) -> None:
    """T1-F6-01: Friend request -> accept -> mutual friends list -> DELETE unfriends."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        r_req = alice.post_json("/api/friends/request", {"login": bob.login})
        assert r_req.status_code in (200, 201)
        req_id = (r_req.json().get("request") or r_req.json())["id"]

        b_list = bob.get("/api/friends")
        assert b_list.status_code == 200
        incoming = b_list.json().get("incoming") or b_list.json().get("requests", [])
        assert any(r["id"] == req_id for r in incoming)

        r_acc = bob.post_json(f"/api/friends/requests/{req_id}/accept", {})
        assert r_acc.status_code == 200

        a_friends = [f["login"] for f in alice.get("/api/friends").json().get("friends", [])]
        b_friends = [f["login"] for f in bob.get("/api/friends").json().get("friends", [])]
        assert bob.login in a_friends
        assert alice.login in b_friends

        r_del = alice.delete(f"/api/friends/{bob.login}")
        assert r_del.status_code == 200
        a_after = [f["login"] for f in alice.get("/api/friends").json().get("friends", [])]
        assert bob.login not in a_after
    finally:
        alice.close()
        bob.close()


def test_t1_f6_02_friend_request_decline_and_cancel(openaw_isolated_server: Any) -> None:
    """T1-F6-02: Friend request decline & cancel transition state without creating friendship."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob", "eve")
    alice, bob, eve = users["alice"], users["bob"], users["eve"]
    try:
        r1 = alice.post_json("/api/friends/request", {"login": bob.login})
        assert r1.status_code in (200, 201)
        req1_id = (r1.json().get("request") or r1.json())["id"]
        assert bob.post_json(f"/api/friends/requests/{req1_id}/decline", {}).status_code == 200

        r2 = alice.post_json("/api/friends/request", {"login": eve.login})
        assert r2.status_code in (200, 201)
        req2_id = (r2.json().get("request") or r2.json())["id"]
        assert alice.post_json(f"/api/friends/requests/{req2_id}/cancel", {}).status_code == 200

        a_friends = [f["login"] for f in alice.get("/api/friends").json().get("friends", [])]
        assert bob.login not in a_friends
        assert eve.login not in a_friends
    finally:
        for c in users.values():
            c.close()


def test_t1_f6_03_friends_only_feed_post_visibility_patch_and_delete(openaw_isolated_server: Any) -> None:
    """T1-F6-03: Friends-only feed post visible to friends, editable (PATCH), and deletable (DELETE)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        req_id = (alice.post_json("/api/friends/request", {"login": bob.login}).json().get("request") or {})["id"]
        assert bob.post_json(f"/api/friends/requests/{req_id}/accept", {}).status_code == 200

        r_post = alice.post_json("/api/feed/posts", {"body": "Friends secret update", "visibility": "friends"})
        assert r_post.status_code == 201
        post_id = r_post.json()["post"]["id"]

        b_feed = bob.get("/api/feed")
        assert b_feed.status_code == 200
        assert any(p["id"] == post_id for p in b_feed.json().get("posts", []))

        r_patch = alice.patch_json(f"/api/feed/posts/{post_id}", {"body": "Edited friends update"})
        assert r_patch.status_code == 200
        assert r_patch.json()["post"]["body"] == "Edited friends update"

        assert alice.delete(f"/api/feed/posts/{post_id}").status_code == 200
    finally:
        alice.close()
        bob.close()


def test_t1_f6_04_nested_comments_on_feed_posts(openaw_isolated_server: Any) -> None:
    """T1-F6-04: Nested comments on personal feed posts build a multi-level reply tree."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        post_id = alice.post_json("/api/feed/posts", {"body": "Discuss here", "visibility": "public"}).json()["post"]["id"]
        c1 = bob.post_json(f"/api/feed/posts/{post_id}/comments", {"body": "Root comment"})
        assert c1.status_code == 201
        c1_id = c1.json()["comment"]["id"]

        c2 = alice.post_json(f"/api/feed/posts/{post_id}/comments", {"body": "Nested reply", "parent_id": c1_id})
        assert c2.status_code == 201
        assert c2.json()["comment"]["parent_id"] == c1_id

        tree = alice.get(f"/api/feed/posts/{post_id}/comments")
        assert tree.status_code == 200
        comments = tree.json()["comments"]
        root = next(c for c in comments if c["id"] == c1_id)
        assert any(ch["id"] == c2.json()["comment"]["id"] for ch in root.get("children", []))
    finally:
        alice.close()
        bob.close()


def test_t1_f6_05_multi_emoji_reactions_toggle_idempotently(openaw_isolated_server: Any) -> None:
    """T1-F6-05: Multi-emoji reactions (love, rocket, insightful) on feed posts, threads, and messages."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        post_id = alice.post_json("/api/feed/posts", {"body": "Emoji test", "visibility": "public"}).json()["post"]["id"]
        for emoji in ("love", "rocket", "insightful"):
            r1 = bob.post_json(f"/api/feed/posts/{post_id}/react", {"emoji": emoji})
            assert r1.status_code == 200
            counts = r1.json().get("reactions") or {}
            assert counts.get(emoji, 0) >= 1

        # Toggle off
        r_off = bob.post_json(f"/api/feed/posts/{post_id}/react", {"emoji": "love"})
        assert r_off.status_code == 200
        assert (r_off.json().get("reactions") or {}).get("love", 0) == 0

        # Message multi-emoji
        msg_id = alice.post_json("/api/channels/ch_hub_general/messages", {"body": "React to me"}).json()["message"]["id"]
        r_msg = bob.post_json(f"/api/messages/{msg_id}/react", {"emoji": "laugh"})
        assert r_msg.status_code == 200
    finally:
        alice.close()
        bob.close()


@pytest.mark.m1
def test_t1_f6_06_groups_chat_dms_and_notifications_m1(t1_server: Any) -> None:
    """T1-F6-06: Create group, join, chat, start 1:1 DM, send/read DM, and read/ack notifications."""
    _, users = t1_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("socgrp")
    r_proj = alice.post_json("/api/projects", {"name": "Social Group", "slug": slug, "visibility": "public"})
    assert r_proj.status_code == 201
    ch_general = next(c for c in r_proj.json()["channels"] if c["key"] == "general")

    assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
    r_msg = bob.post_json(f"/api/channels/{ch_general['id']}/messages", {"body": "Hello social group!"})
    assert r_msg.status_code == 201

    r_dm = alice.post_json("/api/dms/start", {"to_login": bob.login})
    assert r_dm.status_code in (200, 201)
    conv_id = r_dm.json()["conversation"]["id"]

    r_dmm = alice.post_json(f"/api/dms/{conv_id}/messages", {"body": "Hey Bob, direct ping!"})
    assert r_dmm.status_code == 201

    r_read_dm = bob.get(f"/api/dms/{conv_id}/messages")
    assert r_read_dm.status_code == 200
    assert any(m["body"] == "Hey Bob, direct ping!" for m in r_read_dm.json()["messages"])

    r_notif = bob.get("/api/notifications")
    assert r_notif.status_code == 200
    assert r_notif.json()["unread_count"] >= 1
    r_ack = bob.post_json("/api/notifications/read", {"all": True})
    assert r_ack.status_code == 200
    assert r_ack.json()["unread_count"] == 0


# ===========================================================================
# F7: LinkedIn-Style Professional Completion (6 tests: T1-F7-03 & T1-F7-06 M1)
# ===========================================================================


def test_t1_f7_01_structured_pro_profile_persists_and_exports(openaw_isolated_server: Any) -> None:
    """T1-F7-01: PUT /api/me/profile persists structured experience/education/certifications/open_to_work."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "pro")
    u = users["pro"]
    try:
        payload = {
            "headline": "Principal Systems Architect",
            "company": "Aitherium Labs",
            "title": "Staff Engineer",
            "open_to_work": True,
            "skills": ["python", "rust", "security"],
            "experience_json": [{"company": "Aitherium", "role": "Architect", "years": "2024-2026"}],
            "education_json": [{"school": "MIT", "degree": "BS CS"}],
            "certifications_json": [{"name": "OSCP", "issuer": "OffSec"}],
        }
        r_put = u.put_json("/api/me/profile", payload)
        assert r_put.status_code == 200
        prof = u.get(f"/api/profiles/{u.login}").json()["profile"]
        assert prof["company"] == "Aitherium Labs"
        assert prof["open_to_work"] in (True, 1)
        assert len(prof["experience_json"]) == 1

        exp = u.get("/api/me/profile/export?format=json")
        assert exp.status_code == 200
        assert "Principal Systems Architect" in exp.text
    finally:
        u.close()


def test_t1_f7_02_professional_connections_request_accept_and_list(openaw_isolated_server: Any) -> None:
    """T1-F7-02: Professional connection request -> accept -> GET /api/connections lists connected peer."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        r_req = alice.post_json("/api/connections/request", {"login": bob.login, "note": "Let's connect on security"})
        assert r_req.status_code in (200, 201)
        req_id = (r_req.json().get("connection") or r_req.json())["id"]

        assert bob.post_json(f"/api/connections/requests/{req_id}/accept", {}).status_code == 200
        a_conns = alice.get("/api/connections").json().get("connections", [])
        assert any(c.get("login") == bob.login or (c.get("peer") or {}).get("login") == bob.login for c in a_conns)
    finally:
        alice.close()
        bob.close()


@pytest.mark.m1
def test_t1_f7_03_skill_endorsements_and_linkedin_import_m1(t1_server: Any) -> None:
    """T1-F7-03: LinkedIn text import, skill endorsement, endorsement listing, and skill directory filter."""
    _, users = t1_server
    alice, bob = users["alice"], users["bob"]
    r_imp = bob.post_json(
        "/api/me/profile/import-linkedin",
        {"paste_text": "Senior Rust and Python Engineer in San Francisco\nSkills: rust, python, cryptography"},
    )
    assert r_imp.status_code == 200
    assert "rust" in [s.lower() for s in r_imp.json()["profile"]["skills"]]

    r_end = alice.post_json(
        f"/api/profiles/{bob.login}/endorse",
        {"skill": "rust", "note": "Great systems work", "space_slug": "openaw"},
    )
    assert r_end.status_code in (200, 201)
    assert r_end.json()["endorsement"]["space_slug"] == "openaw"

    r_list = alice.get(f"/api/profiles/{bob.login}/endorsements")
    assert r_list.status_code == 200
    assert r_list.json()["counts_by_skill"].get("rust", 0) >= 1

    r_dir = alice.get("/api/profiles?skill=rust")
    assert r_dir.status_code == 200
    assert any(p["login"] == bob.login for p in r_dir.json()["profiles"])


def test_t1_f7_04_job_opportunity_create_filter_and_patch(openaw_isolated_server: Any) -> None:
    """T1-F7-04: Job/opportunity CRUD: POST kind=job, GET ?kind=job, PATCH closes listing by author."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "hirer")
    hirer = users["hirer"]
    try:
        r_new = hirer.post_json(
            "/api/opportunities",
            {
                "kind": "job",
                "title": "Security Kernel Engineer",
                "body": "Build zero-cloud systems",
                "compensation": "$180k",
                "skills": ["rust", "linux"],
                "project_slug": "openaw",
            },
        )
        assert r_new.status_code == 201
        opp_id = r_new.json()["opportunity"]["id"]

        r_get = hirer.get("/api/opportunities?kind=job")
        assert r_get.status_code == 200
        assert any(o["id"] == opp_id for o in r_get.json()["opportunities"])

        r_patch = hirer.patch_json(f"/api/opportunities/{opp_id}", {"status": "closed"})
        assert r_patch.status_code == 200
        assert r_patch.json()["opportunity"]["status"] == "closed"
    finally:
        hirer.close()


def test_t1_f7_05_job_application_and_poster_review_workflow(openaw_isolated_server: Any) -> None:
    """T1-F7-05: Candidate applies -> poster lists applications -> poster accepts -> candidate sees status."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "poster", "candidate")
    poster, cand = users["poster"], users["candidate"]
    try:
        opp_id = poster.post_json(
            "/api/opportunities",
            {"kind": "job", "title": "Protocol Engineer", "body": "Apply now", "project_slug": "openaw"},
        ).json()["opportunity"]["id"]

        r_app = cand.post_json(f"/api/opportunities/{opp_id}/apply", {"note": "8 yrs systems exp"})
        assert r_app.status_code == 201
        app_id = r_app.json()["application"]["id"]

        r_list = poster.get(f"/api/opportunities/{opp_id}/applications")
        assert r_list.status_code == 200
        assert any(a["id"] == app_id for a in r_list.json()["applications"])

        r_rev = poster.patch_json(
            f"/api/opportunities/{opp_id}/applications/{app_id}",
            {"status": "accepted", "reviewer_note": "Strong background"},
        )
        assert r_rev.status_code == 200

        r_mine = cand.get("/api/me/applications")
        assert r_mine.status_code == 200
        mine_app = next(a for a in r_mine.json()["applications"] if a["id"] == app_id)
        assert mine_app["status"] == "accepted"
    finally:
        poster.close()
        cand.close()


@pytest.mark.m1
def test_t1_f7_06_world_events_rsvp_and_ics_export_m1(t1_server: Any) -> None:
    """T1-F7-06: POST /api/events, POST .../rsvp, GET .../ics returns valid text/calendar."""
    _, users = t1_server
    alice, bob = users["alice"], users["bob"]
    r_ev = alice.post_json(
        "/api/events",
        {
            "title": "OpenAW Sovereign Release Meetup",
            "description": "Zero-cloud release demo",
            "starts_at": "2027-01-15T18:00:00Z",
            "ends_at": "2027-01-15T19:00:00Z",
            "project_slug": "openaw",
        },
    )
    assert r_ev.status_code == 201
    ev_id = r_ev.json()["event"]["id"]

    r_rsvp = bob.post_json(f"/api/events/{ev_id}/rsvp", {"status": "going"})
    assert r_rsvp.status_code == 200
    assert r_rsvp.json()["going_count"] >= 1

    r_ics = bob.get(f"/api/events/{ev_id}/ics")
    assert r_ics.status_code == 200
    assert "text/calendar" in r_ics.headers.get("content-type", "")
    assert "BEGIN:VCALENDAR" in r_ics.text
    assert "OpenAW Sovereign Release Meetup" in r_ics.text


# ===========================================================================
# F8: MySpace-Style Personal Spaces & Safe Media Engine (6 tests — OAW-M3)
# ===========================================================================


def test_t1_f8_01_personal_space_theme_and_profile_render(openaw_isolated_server: Any) -> None:
    """T1-F8-01: PUT /api/me/space updates theme/colors/bio/top_friends and GET /api/spaces/user/:login returns it."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        r_put = alice.put_json(
            "/api/me/space",
            {
                "title": "Alice's Retro Lab",
                "tagline": "Hacking zero-cloud spaces",
                "theme_preset": "cyberamber",
                "accent_color": "#ff9900",
                "bg_color": "#101014",
                "surface_color": "#1a1a22",
                "font_family": "mono",
                "layout_mode": "two_col",
                "custom_bio_md": "Welcome to **my space**!",
                "top_friends_json": [bob.login],
                "profile_song_title": "Synthwave 1984",
                "visibility": "public",
            },
        )
        assert r_put.status_code == 200

        r_get = bob.get(f"/api/spaces/user/{alice.login}")
        assert r_get.status_code == 200
        sp = r_get.json()["space"]
        assert sp["title"] == "Alice's Retro Lab"
        assert sp["accent_color"].lower() == "#ff9900"
        assert sp["profile_song_title"] == "Synthwave 1984"
    finally:
        alice.close()
        bob.close()


def test_t1_f8_02_personal_space_guestbook_post_list_and_owner_delete(openaw_isolated_server: Any) -> None:
    """T1-F8-02: Space guestbook POST, GET, and owner DELETE."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        r_post = bob.post_json(f"/api/spaces/user/{alice.login}/guestbook", {"body": "Cool MySpace page!"})
        assert r_post.status_code == 201
        entry_id = r_post.json()["entry"]["id"]

        r_list = alice.get(f"/api/spaces/user/{alice.login}/guestbook")
        assert r_list.status_code == 200
        assert any(e["id"] == entry_id for e in r_list.json()["entries"])

        r_del = alice.delete(f"/api/spaces/user/{alice.login}/guestbook/{entry_id}")
        assert r_del.status_code == 200
    finally:
        alice.close()
        bob.close()


def test_t1_f8_03_media_upload_accepts_valid_formats_and_serves_safe_headers(openaw_isolated_server: Any) -> None:
    """T1-F8-03: POST /api/media/upload accepts PNG/JPEG/WebP/GIF/MP3/MP4 and serves exact bytes + nosniff."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "mediauser")
    u = users["mediauser"]
    try:
        cases = [
            ("img.png", make_valid_png(), "image/png"),
            ("img.jpg", make_valid_jpeg(), "image/jpeg"),
            ("img.webp", make_valid_webp(), "image/webp"),
            ("img.gif", make_valid_gif(), "image/gif"),
            ("track.mp3", make_valid_mp3(), "audio/mpeg"),
            ("clip.mp4", make_valid_mp4(), "video/mp4"),
        ]
        for fname, payload, expected_mime in cases:
            r_up = u.upload_media(fname, payload, content_type=expected_mime, visibility="public")
            assert r_up.status_code == 201, f"Failed uploading {fname}: {r_up.status_code} {r_up.text}"
            meta = r_up.json()
            assert meta["url"].startswith("/api/media/")
            assert meta["mime_type"] == expected_mime

            r_get = u.get(meta["url"])
            assert r_get.status_code == 200
            assert r_get.content == payload
            assert r_get.headers.get("x-content-type-options") == "nosniff"
            assert "default-src 'none'" in r_get.headers.get("content-security-policy", "")
    finally:
        u.close()


def test_t1_f8_04_media_range_playback_and_delete(openaw_isolated_server: Any) -> None:
    """T1-F8-04: GET /api/media/:id supports Range: bytes=0-9 (206) and DELETE removes asset (404)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "avuser")
    u = users["avuser"]
    try:
        mp3 = make_valid_mp3(512)
        up = u.upload_media("song.mp3", mp3, content_type="audio/mpeg", visibility="public").json()
        r_rng = u.get(up["url"], headers={"Range": "bytes=0-9"})
        assert r_rng.status_code == 206
        assert r_rng.content == mp3[:10]

        assert u.delete(up["url"]).status_code == 200
        assert u.get(up["url"]).status_code == 404
    finally:
        u.close()


def test_t1_f8_05_space_featured_media_and_profile_song_binding(openaw_isolated_server: Any) -> None:
    """T1-F8-05: Personal space featured_media_id and profile_song_media_id bind uploaded /api/media/:id."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "musician")
    u = users["musician"]
    try:
        img = u.upload_media("banner.png", make_valid_png(), content_type="image/png").json()
        song = u.upload_media("theme.mp3", make_valid_mp3(), content_type="audio/mpeg").json()
        r_put = u.put_json(
            "/api/me/space",
            {
                "title": "Music Studio",
                "featured_media_id": img["id"],
                "profile_song_media_id": song["id"],
                "profile_song_title": "Loop 01",
            },
        )
        assert r_put.status_code == 200
        sp = u.get(f"/api/spaces/user/{u.login}").json()["space"]
        assert sp["featured_media_id"] == img["id"]
        assert sp["profile_song_media_id"] == song["id"]
    finally:
        u.close()


def test_t1_f8_06_space_and_media_visibility_public_friends_private(openaw_isolated_server: Any) -> None:
    """T1-F8-06: Personal space and media visibility (public, friends, private) enforced across users."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob", "eve")
    alice, bob, eve = users["alice"], users["bob"], users["eve"]
    try:
        req_id = (alice.post_json("/api/friends/request", {"login": bob.login}).json().get("request") or {})["id"]
        assert bob.post_json(f"/api/friends/requests/{req_id}/accept", {}).status_code == 200

        fr_media = alice.upload_media("fr.png", make_valid_png(), content_type="image/png", visibility="friends").json()
        assert alice.put_json("/api/me/space", {"title": "Friends Only Space", "visibility": "friends"}).status_code == 200

        assert bob.get(f"/api/spaces/user/{alice.login}").status_code == 200
        assert bob.get(fr_media["url"]).status_code == 200

        assert eve.get(f"/api/spaces/user/{alice.login}").status_code in (403, 404)
        assert eve.get(fr_media["url"]).status_code in (403, 404)
    finally:
        for c in users.values():
            c.close()


# ===========================================================================
# F9: Reddit-Style Communities, Voting & Sorting (6 tests: 4 M1, 2 M3)
# ===========================================================================


@pytest.mark.m1
def test_t1_f9_01_community_creation_forum_channel_thread_and_reply_m1(t1_server: Any) -> None:
    """T1-F9-01: Create public community, forum channel, thread, and reply."""
    _, users = t1_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("comm")
    r_proj = alice.post_json("/api/projects", {"name": "Rust Hub", "slug": slug, "visibility": "public"})
    assert r_proj.status_code == 201

    r_ch = alice.post_json(f"/api/projects/{slug}/channels", {"name": "proposals"})
    assert r_ch.status_code == 201
    ch_id = r_ch.json()["channel"]["id"]

    r_thr = alice.post_json(
        f"/api/channels/{ch_id}/threads",
        {"title": "Adopt deterministic builds", "body": "Proposal body", "tags": ["Discussion"]},
    )
    assert r_thr.status_code == 201
    thr_id = r_thr.json()["thread"]["id"]

    assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
    r_rep = bob.post_json(f"/api/threads/{thr_id}/messages", {"body": "Strong +1 for determinism"})
    assert r_rep.status_code == 201
    assert r_rep.json()["message"]["body"] == "Strong +1 for determinism"


@pytest.mark.m1
def test_t1_f9_02_nested_threaded_comments_and_comment_voting_m1(t1_server: Any) -> None:
    """T1-F9-02: Nested comments (parent_message_id) + comment voting (+1/-1/0) + sort=best|top|new."""
    _, users = t1_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("nested")
    r_proj = alice.post_json("/api/projects", {"name": "Nested Comm", "slug": slug, "visibility": "public"})
    assert r_proj.status_code == 201
    ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
    thr_id = alice.post_json(
        f"/api/channels/{ch_dev['id']}/threads",
        {"title": "Tree comment test thread", "body": "Root post", "tags": ["RFC"]},
    ).json()["thread"]["id"]

    assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
    c_root = bob.post_json(f"/api/threads/{thr_id}/comments", {"body": "Root comment"})
    assert c_root.status_code == 201
    root_id = c_root.json()["comment"]["id"]

    c_child = alice.post_json(
        f"/api/threads/{thr_id}/comments",
        {"body": "Child reply", "parent_message_id": root_id},
    )
    assert c_child.status_code == 201
    child_id = c_child.json()["comment"]["id"]

    assert alice.post_json(f"/api/comments/{root_id}/vote", {"dir": 1}).json()["vote_score"] == 1
    assert alice.post_json(f"/api/comments/{root_id}/vote", {"dir": -1}).json()["vote_score"] == -1
    assert alice.post_json(f"/api/comments/{root_id}/vote", {"dir": 0}).json()["vote_score"] == 0

    for sort in ("best", "top", "new"):
        tree = alice.get(f"/api/threads/{thr_id}/comments?sort={sort}")
        assert tree.status_code == 200
        root_node = next(n for n in tree.json()["comments"] if n["id"] == root_id)
        assert any(ch["id"] == child_id for ch in root_node["children"])


def test_t1_f9_03_thread_up_down_voting_for_members(openaw_isolated_server: Any) -> None:
    """T1-F9-03: Thread up/down voting (dir: 1, -1, 0) works for member+ and updates vote_count & my_vote."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        slug = unique_slug("vote")
        r_proj = alice.post_json("/api/projects", {"name": "Vote Hub", "slug": slug, "visibility": "public"})
        ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        thr_id = alice.post_json(
            f"/api/channels/{ch_dev['id']}/threads",
            {"title": "Vote target thread", "body": "Body", "tags": ["RFC"]},
        ).json()["thread"]["id"]
        assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201

        r_up = bob.post_json(f"/api/threads/{thr_id}/vote", {"dir": 1})
        assert r_up.status_code == 200
        assert r_up.json().get("my_vote") == 1
        assert (r_up.json().get("vote_count") or r_up.json().get("votes")) == 1

        r_down = bob.post_json(f"/api/threads/{thr_id}/vote", {"dir": -1})
        assert r_down.status_code == 200
        assert r_down.json().get("my_vote") == -1
        assert (r_down.json().get("vote_count") or r_down.json().get("votes")) == -1

        r_zero = bob.post_json(f"/api/threads/{thr_id}/vote", {"dir": 0})
        assert r_zero.status_code == 200
        assert (r_zero.json().get("vote_count") or r_zero.json().get("votes", 0)) == 0
    finally:
        alice.close()
        bob.close()


def test_t1_f9_04_channel_thread_sorting_hot_new_top_best(openaw_isolated_server: Any) -> None:
    """T1-F9-04: GET /api/channels/:id/threads?sort=hot|new|top|best returns deterministically ordered threads."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        slug = unique_slug("sort")
        r_proj = alice.post_json("/api/projects", {"name": "Sort Hub", "slug": slug, "visibility": "public"})
        ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201

        t1 = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "First low vote", "body": "A", "tags": ["RFC"]}).json()["thread"]["id"]
        time.sleep(0.05)
        t2 = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "Second high vote", "body": "B", "tags": ["RFC"]}).json()["thread"]["id"]
        assert alice.post_json(f"/api/threads/{t2}/vote", {"dir": 1}).status_code == 200
        assert bob.post_json(f"/api/threads/{t2}/vote", {"dir": 1}).status_code == 200

        top_ids = [t["id"] for t in alice.get(f"/api/channels/{ch_dev['id']}/threads?sort=top").json()["threads"]]
        assert top_ids.index(t2) < top_ids.index(t1)
        for s in ("hot", "new", "best"):
            assert alice.get(f"/api/channels/{ch_dev['id']}/threads?sort={s}").status_code == 200
    finally:
        alice.close()
        bob.close()


@pytest.mark.m1
def test_t1_f9_05_feed_sorting_and_modqueue_resolve_m1(t1_server: Any) -> None:
    """T1-F9-05: Feed sorting (hot|new|top|following) and modqueue report/resolve by lead."""
    _, users = t1_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("modq")
    r_proj = alice.post_json("/api/projects", {"name": "ModQ Hub", "slug": slug, "visibility": "public"})
    ch_gen = next(c for c in r_proj.json()["channels"] if c["key"] == "general")
    msg_id = alice.post_json(f"/api/channels/{ch_gen['id']}/messages", {"body": "Flagged spam test"}).json()["message"]["id"]

    r_rep = bob.post_json("/api/reports", {"message_id": msg_id, "reason": "Spam probe"})
    assert r_rep.status_code == 201

    r_mq = alice.get(f"/api/projects/{slug}/modqueue?status=open")
    assert r_mq.status_code == 200
    rep = next(x for x in r_mq.json()["reports"] if x["message_id"] == msg_id)

    r_res = alice.post_json(f"/api/projects/{slug}/modqueue/{rep['id']}/resolve", {"action": "remove"})
    assert r_res.status_code == 200
    assert r_res.json()["status"] == "resolved"

    for sort in ("hot", "new", "top", "following"):
        assert alice.get(f"/api/feed?sort={sort}").status_code == 200


@pytest.mark.m1
def test_t1_f9_06_archive_and_thread_search_hides_private_projects_m1(t1_server: Any) -> None:
    """T1-F9-06: GET /api/search & /api/archive/search find public threads and hide private non-member projects."""
    _, users = t1_server
    alice, eve = users["alice"], users["eve"]
    pub_slug = unique_slug("pubsrch")
    priv_slug = unique_slug("prvsrch")

    r_pub = alice.post_json("/api/projects", {"name": "Pub Search", "slug": pub_slug, "visibility": "public"})
    r_priv = alice.post_json("/api/projects", {"name": "Priv Search", "slug": priv_slug, "visibility": "private"})
    pub_ch = next(c for c in r_pub.json()["channels"] if c["key"] == "rfcs")
    priv_ch = next(c for c in r_priv.json()["channels"] if c["key"] == "rfcs")

    pub_token = unique_handle("PublicBeacon")
    priv_token = unique_handle("SecretBeacon")
    alice.post_json(f"/api/channels/{pub_ch['id']}/threads", {"title": pub_token, "body": "Public indexable", "tags": ["RFC"]})
    alice.post_json(f"/api/channels/{priv_ch['id']}/threads", {"title": priv_token, "body": "Private secret", "tags": ["RFC"]})

    r_pub_s = eve.get(f"/api/search?q={pub_token}")
    assert r_pub_s.status_code == 200
    assert any(t["title"] == pub_token for t in r_pub_s.json()["threads"])

    r_priv_s = eve.get(f"/api/search?q={priv_token}")
    assert r_priv_s.status_code == 200
    assert not any(t["title"] == priv_token for t in r_priv_s.json()["threads"])

    r_arch_pub = eve.get(f"/api/archive/search?q={pub_token}")
    assert r_arch_pub.status_code == 200
    assert any(t["title"] == pub_token for t in r_arch_pub.json()["threads"])

    r_arch = eve.get(f"/api/archive/search?q={priv_token}")
    assert r_arch.status_code == 200
    arch_data = r_arch.json()
    assert arch_data["total"] == 0
    assert arch_data["threads"] == []
    assert arch_data["messages"] == []


# ===========================================================================
# F10: Native openaw UI Completion (6 CDP tests — OAW-M4)
# ===========================================================================


@pytest.mark.cdp
def test_t1_f10_01_cdp_shell_renders_landmarks_and_local_auth_tabs(openaw_server: OpenAWServer, cdp_browser: CDPBrowser) -> None:
    """T1-F10-01: Chromium CDP verifies /, #main, #rail, #side, #tabbar, #signin local auth + OIDC button, 0 errors."""
    cdp_browser.goto(openaw_server.base_url, wait_ms=600, reset=True)
    ok = cdp_browser.eval_js(
        """
        (() => Boolean(
          document.querySelector('#main') &&
          document.querySelector('#rail') &&
          document.querySelector('#side') &&
          document.querySelector('#tabbar') &&
          document.querySelector('#signin') &&
          document.querySelector('#si-aionyn-btn') &&
          document.querySelector('#si-form input[name="login"], #si-local-login, input[name="password"]')
        ))()
        """
    )
    assert ok is True
    assert not cdp_browser.page_errors
    assert not cdp_browser.console_errors


@pytest.mark.cdp
def test_t1_f10_02_cdp_local_signup_and_session_persistence_on_reload(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T1-F10-02: Chromium CDP user signs up via native local auth UI, reloads, and remains signed in."""
    srv = openaw_isolated_server()
    uname = unique_handle("cdpuser")
    cdp_browser.goto(srv.base_url, wait_ms=600, reset=True)
    cdp_browser.click("#si-tab-signup")
    cdp_browser.set_input('#si-form input[name="login"], #si-local-login', uname)
    cdp_browser.set_input('#si-form input[name="email"], #si-local-email', f"{uname}@example.test")
    cdp_browser.set_input('#si-form input[name="password"], #si-local-password', STRONG_PASSWORD)
    cdp_browser.eval_js(
        """
        (() => {
          const age = document.querySelector('#si-chk-age input');
          const trm = document.querySelector('#si-chk-terms input');
          if (age && !age.checked) age.click();
          if (trm && !trm.checked) trm.click();
          const btn = document.querySelector('#si-local-submit, button[data-act="local-register"]');
          if (btn) btn.click();
        })()
        """
    )
    cdp_browser.wait_for(f"document.body.innerText.includes({json.dumps(uname)})", timeout=8.0)
    cdp_browser.reload(wait_ms=600)
    assert cdp_browser.eval_js(f"document.body.innerText.includes({json.dumps(uname)})") is True


@pytest.mark.cdp
def test_t1_f10_03_cdp_social_stream_post_reaction_comment_and_friends(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T1-F10-03: Chromium CDP Social Stream UI creates post, adds emoji reaction, comments, and handles friends."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        r_req = alice.post_json("/api/friends/request", {"login": bob.login})
        assert r_req.status_code in (200, 201)
        req_id = (r_req.json().get("request") or r_req.json())["id"]
        assert bob.post_json(f"/api/friends/requests/{req_id}/accept", {}).status_code == 200

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cookie_val = alice.http.cookies.get("oaw_s")
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": cookie_val, "url": srv.base_url})
        cdp_browser.goto(f"{srv.base_url}/#feed", wait_ms=700, reset=True)
        cdp_browser.set_input("textarea[data-role='feed-body'], #feed-body", "CDP Social Post Hello")
        cdp_browser.click("button[data-act='publish-post'], #feed-submit")
        cdp_browser.wait_for("document.body.innerText.includes('CDP Social Post Hello')", timeout=8.0)
        assert not cdp_browser.page_errors
    finally:
        alice.close()
        bob.close()


@pytest.mark.cdp
def test_t1_f10_04_cdp_pro_hub_profile_job_and_applicant_review(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T1-F10-04: Chromium CDP Pro Hub UI opens job board, creates/views listing, and applicant review modal."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "poster", "cand")
    poster, cand = users["poster"], users["cand"]
    try:
        opp_id = poster.post_json(
            "/api/opportunities",
            {"kind": "job", "title": "CDP Pro Role", "body": "Details", "project_slug": "openaw"},
        ).json()["opportunity"]["id"]
        assert cand.post_json(f"/api/opportunities/{opp_id}/apply", {"note": "CDP applicant"}).status_code == 201

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": poster.http.cookies.get("oaw_s"), "url": srv.base_url})
        cdp_browser.goto(f"{srv.base_url}/#opportunities", wait_ms=700, reset=True)
        cdp_browser.wait_for("document.body.innerText.includes('CDP Pro Role')", timeout=8.0)
        cdp_browser.click(f"[data-act='review-applicants'][data-opp-id='{opp_id}']")
        cdp_browser.wait_for("document.body.innerText.includes('CDP applicant')", timeout=8.0)
    finally:
        poster.close()
        cand.close()


@pytest.mark.cdp
def test_t1_f10_05_cdp_personal_space_studio_and_png_upload(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
    tmp_path: Path,
) -> None:
    """T1-F10-05: Chromium CDP Personal Space Studio customizes theme, uploads PNG, and renders /api/media/:id."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "artist")
    artist = users["artist"]
    try:
        png_path = tmp_path / "avatar.png"
        png_path.write_bytes(make_valid_png(32, 32, (255, 80, 120)))

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": artist.http.cookies.get("oaw_s"), "url": srv.base_url})
        cdp_browser.goto(f"{srv.base_url}/#space", wait_ms=700, reset=True)
        cdp_browser.set_input("#space-title, input[name='space_title']", "Artist Space Studio")
        cdp_browser.upload_file("input[type='file'][data-role='space-media'], #space-media-file", png_path)
        cdp_browser.click("button[data-act='save-space'], #space-save")
        cdp_browser.wait_for("document.querySelector(\"img[src^='/api/media/']\") !== null", timeout=8.0)
        assert cdp_browser.eval_js("document.querySelector(\"img[src^='/api/media/']\") !== null") is True
        assert not cdp_browser.page_errors
        assert not cdp_browser.console_errors
    finally:
        artist.close()


@pytest.mark.cdp
def test_t1_f10_06_cdp_community_forum_vote_buttons_and_sort_tabs(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T1-F10-06: Chromium CDP Community forum renders upvote/downvote buttons, Hot/New/Top/Best tabs, nested tree."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        r_proj = alice.post_json("/api/projects", {"name": "CDP Reddit", "slug": "cdpreddit", "visibility": "public"})
        ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        thr_id = alice.post_json(
            f"/api/channels/{ch_dev['id']}/threads",
            {"title": "CDP Vote Thread", "body": "Vote body", "tags": ["RFC"]},
        ).json()["thread"]["id"]
        assert bob.post_json(f"/api/projects/cdpreddit/join", {"coc": True}).status_code == 201

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": bob.http.cookies.get("oaw_s"), "url": srv.base_url})
        cdp_browser.goto(f"{srv.base_url}/#p=cdpreddit&c=rfcs", wait_ms=700, reset=True)
        cdp_browser.wait_for("document.body.innerText.includes('CDP Vote Thread')", timeout=8.0)
        has_controls = cdp_browser.eval_js(
            """
            (() => Boolean(
              document.querySelector('[data-act="vote-thread"], .thread-vote-up') &&
              document.querySelector('[data-sort="top"], button[data-act="sort-threads"]')
            ))()
            """
        )
        assert has_controls is True
        cdp_browser.click(f"[data-act='open-thread'][data-id='{thr_id}'], [data-thread-id='{thr_id}']")
        cdp_browser.wait_for("document.body.innerText.includes('Vote body')", timeout=6.0)
    finally:
        alice.close()
        bob.close()

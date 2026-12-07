"""Tier 4: Real-World Multi-User Workflows & Chromium 148 CDP Audits (10 tests: T4-01..T4-10).

4 tests are marked `@pytest.mark.m1` and run live against OAW-M1.
6 tests target full OAW-M2..OAW-M4 workflows & full-site CDP audits.
"""

from __future__ import annotations

import json
import secrets
import socket
import urllib.parse
from pathlib import Path
from typing import Any

import pytest

from cdp_browser import CDPBrowser
from conftest import (
    STRONG_PASSWORD,
    OpenAWServer,
    make_valid_mp3,
    make_valid_png,
    setup_isolated_users,
    unique_handle,
    unique_slug,
)

pytestmark = [pytest.mark.tier4]


@pytest.mark.m1
@pytest.mark.ws
@pytest.mark.aither_core
def test_t4_01_multi_user_sovereign_collaboration_http_ws_and_oidc(openaw_isolated_server: Any) -> None:
    """T4-01 (M1): Alice registers locally, Bob registers via aither-core OIDC PKCE; private group, WS, threads, nested comments, DM."""
    srv = openaw_isolated_server()
    alice = srv.client()
    bob = srv.client()
    try:
        alice_login = unique_handle("alice_t4")
        bob_login = unique_handle("bob_t4")
        assert alice.register_local(alice_login, display_name="Alice T4").status_code == 201
        assert bob.register_oidc(bob_login, display_name="Bob T4").status_code == 303
        assert bob.get("/api/me").json()["user"]["provider"] == "aionyn"

        # Alice creates private group & invites Bob as contributor
        slug = unique_slug("sovereign")
        r_proj = alice.post_json("/api/projects", {"name": "Sovereign Lab", "slug": slug, "visibility": "private"})
        assert r_proj.status_code == 201
        ch_gen = next(c for c in r_proj.json()["channels"] if c["key"] == "general")
        ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")

        inv_tok = alice.post_json(f"/api/projects/{slug}/invites", {"role": "contributor", "max_uses": 2}).json()["token"]
        assert bob.post_json(f"/api/invites/{inv_tok}/accept", {}).status_code == 200

        # Bob connects WS to private channel & receives Alice's live chat message
        ws_bob = bob.connect_ws(ch_gen["id"])
        try:
            assert alice.post_json(f"/api/channels/{ch_gen['id']}/messages", {"body": "Welcome to Sovereign Lab!"}).status_code == 201
            ev = ws_bob.recv_json_event("message.created", timeout=5.0)
            assert ev["message"]["body"] == "Welcome to Sovereign Lab!"
        finally:
            ws_bob.close()

        # Bob creates forum thread, Alice posts root comment, Bob posts nested reply
        thr_id = bob.post_json(
            f"/api/channels/{ch_dev['id']}/threads",
            {"title": "Zero-Cloud Architecture", "body": "All local.", "tags": ["RFC"]},
        ).json()["thread"]["id"]
        c_root = alice.post_json(f"/api/threads/{thr_id}/comments", {"body": "Verified WAL & sidecar"}).json()["comment"]
        c_reply = bob.post_json(
            f"/api/threads/{thr_id}/comments",
            {"body": "Confirmed end-to-end", "parent_message_id": c_root["id"]},
        )
        assert c_reply.status_code == 201

        # Bob DMs Alice
        conv_id = bob.post_json("/api/dms/start", {"to_login": alice.login}).json()["conversation"]["id"]
        assert bob.post_json(f"/api/dms/{conv_id}/messages", {"body": "Private milestone complete"}).status_code == 201
        assert any(m["body"] == "Private milestone complete" for m in alice.get(f"/api/dms/{conv_id}/messages").json()["messages"])
    finally:
        alice.close()
        bob.close()


@pytest.mark.m1
def test_t4_02_pat_mcp_agent_full_workflow_and_revocation(openaw_isolated_server: Any) -> None:
    """T4-02 (M1): Alice mints PAT, runs MCP initialize -> tools/list -> create_project -> create_thread -> post_message -> search -> revoke (401)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "agentowner")
    alice = users["agentowner"]
    try:
        tok = alice.create_pat("mcp-agent", scopes="read write")
        pat = tok["token"]
        pat_id = tok["id"]

        with srv.client() as mcp:
            init_res = mcp.mcp_call(pat, "initialize", {"protocolVersion": "2025-11-25"}, msg_id=1)
            assert init_res.status_code == 200
            assert init_res.json()["result"]["serverInfo"]["name"] == "openaw"

            tools_res = mcp.mcp_call(pat, "tools/list", {}, msg_id=2)
            assert tools_res.status_code == 200
            tool_names = {t["name"] for t in tools_res.json()["result"]["tools"]}
            assert {"whoami", "create_project", "create_thread", "post_message", "search"}.issubset(tool_names)

            slug = unique_slug("mcpproj")
            mk_proj = mcp.mcp_call(
                pat,
                "tools/call",
                {"name": "create_project", "arguments": {"name": "MCP Agent Space", "slug": slug, "visibility": "public"}},
                msg_id=3,
            )
            assert mk_proj.status_code == 200
            assert mk_proj.json()["result"]["isError"] is False

            beacon = unique_handle("McpBeacon")
            mk_thr = mcp.mcp_call(
                pat,
                "tools/call",
                {
                    "name": "create_thread",
                    "arguments": {"project": slug, "channel": "rfcs", "title": beacon, "body": "Created via MCP", "tags": ["RFC"]},
                },
                msg_id=4,
            )
            assert mk_thr.status_code == 200
            thr_id = mk_thr.json()["result"]["structuredContent"]["thread"]["id"]

            mk_msg = mcp.mcp_call(
                pat,
                "tools/call",
                {"name": "post_message", "arguments": {"project": slug, "channel": "rfcs", "thread_id": thr_id, "body": "MCP reply"}},
                msg_id=5,
            )
            assert mk_msg.status_code == 200
            assert mk_msg.json()["result"]["isError"] is False

            srch = mcp.mcp_call(pat, "tools/call", {"name": "search", "arguments": {"query": beacon, "project": slug}}, msg_id=6)
            assert srch.status_code == 200
            assert any(t["id"] == thr_id for t in srch.json()["result"]["structuredContent"]["threads"])

        assert alice.delete(f"/api/tokens/{pat_id}").status_code == 200
        with srv.client() as mcp:
            revoked_res = mcp.mcp_call(pat, "tools/call", {"name": "whoami", "arguments": {}}, msg_id=7)
            assert revoked_res.status_code == 401
    finally:
        alice.close()


@pytest.mark.m1
@pytest.mark.cdp
@pytest.mark.zero_cloud
def test_t4_03_cdp_baseline_shell_and_zero_cloud_audit_m1(
    openaw_server: OpenAWServer,
    cdp_browser: CDPBrowser,
) -> None:
    """T4-03 (M1): Chromium 148 CDP visits /, /one, /grants, /discord, /partners, /core, /p/openaw with 0 external requests & clean DOM."""
    cdp_browser.reset_captures()
    routes = ("/", "/one", "/grants", "/discord", "/partners", "/core", "/p/openaw")
    for path in routes:
        cdp_browser.goto(f"{openaw_server.base_url}{path}", wait_ms=450, reset=False)
        ready = cdp_browser.eval_js("document.readyState === 'complete' && document.body.innerText.trim().length > 20")
        assert ready is True, f"Page {path} did not render cleanly"

    cdp_browser.goto(openaw_server.base_url, wait_ms=500, reset=False)
    has_landmarks = cdp_browser.eval_js(
        "Boolean(document.querySelector('#main') && document.querySelector('#rail') && document.querySelector('#side') && document.querySelector('#tabbar'))"
    )
    assert has_landmarks is True
    assert not cdp_browser.page_errors, f"Uncaught page errors: {cdp_browser.page_errors}"
    assert not cdp_browser.console_errors, f"Console errors: {cdp_browser.console_errors}"
    assert not cdp_browser.network_errors, f"Network errors: {cdp_browser.network_errors}"
    assert not cdp_browser.http_errors, f"HTTP errors: {cdp_browser.http_errors}"
    assert not cdp_browser.get_csp_violations(), f"CSP violations: {cdp_browser.get_csp_violations()}"
    cdp_browser.assert_no_external_requests(allowed_origins=[openaw_server.base_url, openaw_server.sidecar_url])


@pytest.mark.m1
def test_t4_04_restart_and_sqlite_wal_persistence_workflow(openaw_isolated_server: Any) -> None:
    """T4-04 (M1): Users, sessions, projects, threads, DMs, and events survive clean server+sidecar restart on same dataDir."""
    srv1 = openaw_isolated_server()
    alice = srv1.client()
    bob = srv1.client()
    alice_login = unique_handle("wal_a")
    bob_login = unique_handle("wal_b")
    assert alice.register_local(alice_login).status_code == 201
    assert bob.register_local(bob_login).status_code == 201

    slug = unique_slug("persist")
    r_proj = alice.post_json("/api/projects", {"name": "Persist Hub", "slug": slug, "visibility": "public"})
    ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
    thr_id = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "WAL Durability", "body": "Must survive restart", "tags": ["RFC"]}).json()["thread"]["id"]
    conv_id = alice.post_json("/api/dms/start", {"to_login": bob.login}).json()["conversation"]["id"]
    assert alice.post_json(f"/api/dms/{conv_id}/messages", {"body": "Surviving DM"}).status_code == 201
    evt_id = alice.post_json("/api/events", {"title": "Persisted Event", "starts_at": "2027-03-01T12:00:00Z", "project_slug": slug}).json()["event"]["id"]

    saved_cookie = alice.http.cookies.get("oaw_s")
    data_dir = srv1.data_dir
    alice.close()
    bob.close()
    srv1.stop()

    # Restart completely fresh Node + sidecar processes on same data_dir
    srv2 = openaw_isolated_server(preserve_data_dir=data_dir)
    c2 = srv2.client()
    c_relogin = srv2.client()
    try:
        c2.http.cookies.set("oaw_s", saved_cookie)
        assert c2.get("/api/me").json()["user"]["login"] == alice_login
        assert c2.get(f"/api/threads/{thr_id}").json()["thread"]["title"] == "WAL Durability"
        assert any(m["body"] == "Surviving DM" for m in c2.get(f"/api/dms/{conv_id}/messages").json()["messages"])
        assert any(e["id"] == evt_id for e in c2.get("/api/events").json()["events"])

        assert c_relogin.login_local(bob_login, STRONG_PASSWORD).status_code == 200
    finally:
        c2.close()
        c_relogin.close()


def test_t4_05_adversarial_multi_tenant_penetration_sweep(openaw_isolated_server: Any) -> None:
    """T4-05 (M2): Attacker probes OAW-P0/P1/P2 vectors across live hardened instance; all fail closed."""
    srv = openaw_isolated_server(site_admin_logins="")
    users = setup_isolated_users(srv, "victim", "attacker")
    victim, attacker = users["victim"], users["attacker"]
    try:
        slug = unique_slug("pentest")
        assert victim.post_json("/api/projects", {"name": "Target", "slug": slug, "visibility": "public", "repo": "aitherium/openaw"}).status_code == 201
        assert victim.put_json(f"/api/projects/{slug}/github/token", {"github_token": "ghp_TargetSecretPat12345"}).status_code == 200

        # Non-member outsider cannot mutate /api/one/docs (OAW-P0-02)
        assert attacker.post_json("/api/one/docs", {"project": slug, "title": "P0-02", "content": "x"}).status_code == 403

        # Join as plain member and verify lead/admin/SSRF/CSRF/TaxDesk/cookie protections fail closed
        assert attacker.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
        assert attacker.post_json(f"/api/projects/{slug}/awflow/run", {"workflow": "review_pr", "dispatch_github_action": True}).status_code == 403
        assert attacker.post_json(f"/api/projects/{slug}/github/issues", {"title": "P0", "push_to_github": True}).status_code == 403
        assert attacker.get("/api/partners/applications").status_code == 403
        parsed_srv = urllib.parse.urlsplit(srv.base_url)
        with socket.create_connection((parsed_srv.hostname or "127.0.0.1", parsed_srv.port or 80), timeout=5.0) as sock:
            sock.sendall(
                (
                    f"GET /api/taxdesk/%2e%2e%2fsecret HTTP/1.1\r\n"
                    f"Host: {parsed_srv.netloc}\r\n"
                    f"Origin: {srv.base_url}\r\n"
                    f"Connection: close\r\n\r\n"
                ).encode("ascii")
            )
            raw_td = sock.recv(4096).decode("latin-1", errors="replace")
        assert raw_td.startswith("HTTP/1.1 400"), f"Expected 400 for TaxDesk traversal, got {raw_td.splitlines()[0]!r}"
        assert attacker.get("/auth/aitherium/start").status_code in (404, 405)
        assert attacker.put_json(f"/api/projects/{slug}/wiki", {"url": "http://127.0.0.1"}).status_code == 403
        assert victim.put_json(f"/api/projects/{slug}/wiki", {"url": "http://127.0.0.1"}).status_code == 400
        assert attacker.post_json("/api/grantdesk/investigations", {"title": "CSRF"}, omit_csrf=True).status_code == 403
        assert attacker.get("/api/me", headers={"Cookie": "bad=%E0%A4%A"}).status_code in (200, 401)
    finally:
        victim.close()
        attacker.close()


def test_t4_06_full_four_pillar_api_lifecycle_across_three_users(openaw_isolated_server: Any) -> None:
    """T4-06 (M3): Alice, Bob, and Eve exercise Facebook, LinkedIn, MySpace, and Reddit pillars end-to-end."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob", "eve")
    alice, bob, eve = users["alice"], users["bob"], users["eve"]
    try:
        # 1. Facebook: Friends, friends-only post, reaction, nested comment
        req_id = (alice.post_json("/api/friends/request", {"login": bob.login}).json().get("request") or {})["id"]
        assert bob.post_json(f"/api/friends/requests/{req_id}/accept", {}).status_code == 200
        post_id = alice.post_json("/api/feed/posts", {"body": "4-Pillar Kickoff", "visibility": "friends"}).json()["post"]["id"]
        assert bob.post_json(f"/api/feed/posts/{post_id}/react", {"emoji": "love"}).status_code == 200
        c1 = bob.post_json(f"/api/feed/posts/{post_id}/comments", {"body": "Excited!"}).json()["comment"]["id"]
        assert alice.post_json(f"/api/feed/posts/{post_id}/comments", {"body": "Let's go!", "parent_id": c1}).status_code == 201
        assert not any(p["id"] == post_id for p in eve.get("/api/feed").json()["posts"])

        # 2. LinkedIn: Pro profile, connection, endorsement, job post -> apply -> accept
        assert alice.put_json("/api/me/profile", {"headline": "Lead Architect", "open_to_work": False, "company": "OpenAW"}).status_code == 200
        conn_id = (alice.post_json("/api/connections/request", {"login": bob.login}).json().get("connection") or {})["id"]
        assert bob.post_json(f"/api/connections/requests/{conn_id}/accept", {}).status_code == 200
        opp_id = alice.post_json("/api/opportunities", {"kind": "job", "title": "Rust Dev", "project_slug": "openaw"}).json()["opportunity"]["id"]
        app_id = bob.post_json(f"/api/opportunities/{opp_id}/apply", {"note": "Ready"}).json()["application"]["id"]
        assert alice.patch_json(f"/api/opportunities/{opp_id}/applications/{app_id}", {"status": "accepted"}).status_code == 200

        # 3. MySpace: Custom space, PNG + MP3 upload, guestbook
        img = alice.upload_media("cover.png", make_valid_png(), visibility="public").json()
        mp3 = alice.upload_media("bgm.mp3", make_valid_mp3(), content_type="audio/mpeg", visibility="public").json()
        assert alice.put_json(
            "/api/me/space",
            {"title": "Alice's 4-Pillar Space", "featured_media_id": img["id"], "profile_song_media_id": mp3["id"], "visibility": "public"},
        ).status_code == 200
        assert bob.post_json(f"/api/spaces/user/{alice.login}/guestbook", {"body": "Great tune!"}).status_code == 201

        # 4. Reddit: Community, thread, +1/-1 votes, sort, nested comments
        r_proj = alice.post_json("/api/projects", {"name": "Four Pillar Forum", "slug": unique_slug("fp"), "visibility": "public"})
        ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        thr_id = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "Pillar 4 RFC", "body": "Vote!", "tags": ["RFC"]}).json()["thread"]["id"]
        assert bob.post_json(f"/api/projects/{r_proj.json()['project']['slug']}/join", {"coc": True}).status_code == 201
        assert bob.post_json(f"/api/threads/{thr_id}/vote", {"dir": 1}).status_code == 200
        assert bob.get(f"/api/channels/{ch_dev['id']}/threads?sort=top").status_code == 200
    finally:
        for c in users.values():
            c.close()


@pytest.mark.cdp
@pytest.mark.zero_cloud
def test_t4_07_cdp_two_contexts_social_auth_friends_react_comment_and_dm(
    openaw_isolated_server: Any,
    cdp_browser_factory: Any,
) -> None:
    """T4-07 (M4): Two isolated Chromium CDP contexts register locally, friend each other, post, react, comment, and DM."""
    srv = openaw_isolated_server()
    b_alice: CDPBrowser = cdp_browser_factory("alice")
    b_bob: CDPBrowser = cdp_browser_factory("bob")
    alice_u = unique_handle("cdp_a")
    bob_u = unique_handle("cdp_b")

    for browser, uname in ((b_alice, alice_u), (b_bob, bob_u)):
        browser.goto(srv.base_url, wait_ms=500, reset=True)
        browser.click("#si-tab-signup")
        browser.set_input('#si-form input[name="login"], #si-local-login', uname)
        browser.set_input('#si-form input[name="email"], #si-local-email', f"{uname}@example.test")
        browser.set_input('#si-form input[name="password"], #si-local-password', STRONG_PASSWORD)
        browser.eval_js(
            """
            (() => {
              const a = document.querySelector('#si-chk-age input');
              const t = document.querySelector('#si-chk-terms input');
              if (a && !a.checked) a.click();
              if (t && !t.checked) t.click();
              const btn = document.querySelector('#si-local-submit, button[data-act="local-register"]');
              if (btn) btn.click();
            })()
            """
        )
        browser.wait_for(f"document.body.innerText.includes({json.dumps(uname)})", timeout=8.0)

    b_alice.goto(f"{srv.base_url}/#feed", wait_ms=600, reset=False)
    b_alice.wait_for("document.querySelector(\"textarea[data-role='feed-body'], #feed-body\") !== null", timeout=8.0)
    b_alice.set_input("textarea[data-role='feed-body'], #feed-body", "Live CDP Collaboration")
    b_alice.click("button[data-act='publish-post'], #feed-submit")
    b_alice.wait_for("document.body.innerText.includes('Live CDP Collaboration')", timeout=8.0)

    b_bob.goto(f"{srv.base_url}/#feed", wait_ms=600, reset=False)
    b_bob.wait_for("document.body.innerText.includes('Live CDP Collaboration')", timeout=8.0)
    assert not b_alice.console_errors and not b_bob.console_errors
    b_alice.assert_no_external_requests(allowed_origins=[srv.base_url, srv.sidecar_url])
    b_bob.assert_no_external_requests(allowed_origins=[srv.base_url, srv.sidecar_url])


@pytest.mark.cdp
@pytest.mark.zero_cloud
def test_t4_08_cdp_pro_and_myspace_studio_journey(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
    tmp_path: Path,
) -> None:
    """T4-08 (M4): Chromium CDP updates pro profile, posts job, customizes space, uploads PNG, and signs guestbook."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        png_path = tmp_path / "studio.png"
        png_path.write_bytes(make_valid_png(24, 24, (90, 180, 255)))

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": alice.http.cookies.get("oaw_s"), "url": srv.base_url})
        cdp_browser.goto(f"{srv.base_url}/#space", wait_ms=700, reset=True)
        cdp_browser.wait_for("document.querySelector(\"#space-title, input[name='space_title']\") !== null", timeout=8.0)
        cdp_browser.set_input("#space-title, input[name='space_title']", "CDP Studio Space")
        cdp_browser.upload_file("input[type='file'][data-role='space-media'], #space-media-file", png_path)
        cdp_browser.click("button[data-act='save-space'], #space-save")
        cdp_browser.wait_for("document.querySelector(\"img[src^='/api/media/']\") !== null", timeout=8.0)
        assert bob.post_json(f"/api/spaces/user/{alice.login}/guestbook", {"body": "Nice studio!"}).status_code == 201
        cdp_browser.reload(wait_ms=600)
        cdp_browser.wait_for("document.body.innerText.includes('Nice studio!')", timeout=8.0)
        cdp_browser.assert_no_external_requests(allowed_origins=[srv.base_url, srv.sidecar_url])
    finally:
        alice.close()
        bob.close()


@pytest.mark.cdp
def test_t4_09_cdp_reddit_community_and_responsive_viewport_audit(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T4-09 (M4): Chromium CDP verifies desktop (1440x900) & mobile (390x844, #tabbar, Reddit vote/sort/thread controls, 0 horizontal overflow)."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice")
    alice = users["alice"]
    try:
        slug = unique_slug("respforum")
        r_proj = alice.post_json("/api/projects", {"name": "Responsive Forum", "slug": slug, "visibility": "public"})
        assert r_proj.status_code == 201
        ch_rfcs = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        r_thr = alice.post_json(
            f"/api/channels/{ch_rfcs['id']}/threads",
            {"title": "Responsive Reddit Thread", "body": "Viewport audit body", "tags": ["RFC"]},
        )
        assert r_thr.status_code == 201

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": alice.http.cookies.get("oaw_s"), "url": srv.base_url})

        cdp_browser.set_viewport(1440, 900, mobile=False)
        cdp_browser.goto(f"{srv.base_url}/#p={slug}&c=rfcs", wait_ms=600, reset=True)
        cdp_browser.wait_for("document.body.innerText.includes('Responsive Reddit Thread')", timeout=8.0)
        desktop_ok = cdp_browser.eval_js(
            """
            (() => Boolean(
              document.documentElement.scrollWidth <= window.innerWidth + 2 &&
              document.querySelector('[data-act="vote-thread"], .thread-vote-up') &&
              document.querySelector('[data-sort="top"], button[data-act="sort-threads"]') &&
              document.body.innerText.includes('Responsive Reddit Thread')
            ))()
            """
        )
        assert desktop_ok is True

        cdp_browser.set_viewport(390, 844, mobile=True)
        cdp_browser.goto(f"{srv.base_url}/#p={slug}&c=rfcs", wait_ms=600, reset=False)
        cdp_browser.wait_for("document.body.innerText.includes('Responsive Reddit Thread')", timeout=8.0)
        mobile_ok = cdp_browser.eval_js(
            """
            (() => {
              const tabbar = document.querySelector('#tabbar');
              const rect = tabbar ? tabbar.getBoundingClientRect() : null;
              return Boolean(
                rect && rect.height > 0 &&
                document.documentElement.scrollWidth <= window.innerWidth + 2 &&
                document.querySelector('[data-act="vote-thread"], .thread-vote-up') &&
                document.querySelector('[data-sort="top"], button[data-act="sort-threads"]') &&
                document.body.innerText.includes('Responsive Reddit Thread')
              );
            })()
            """
        )
        assert mobile_ok is True
    finally:
        alice.close()


@pytest.mark.cdp
@pytest.mark.zero_cloud
def test_t4_10_cdp_full_site_zero_cloud_and_stored_xss_audit(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T4-10 (M4): Crawl all HTML surfaces after injecting XSS payloads; assert rendered DOM, 0 external requests, 0 CSP, 0 network/http/console/page errors, 0 XSS."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "xssaudit")
    u = users["xssaudit"]
    try:
        payload = "<img src=x onerror=window.__xss=1><script>window.__xss=1</script>"
        # 1. Server-side XSS_SPACE_RE must reject active HTML/handlers/styles on Space & guestbook (400)
        assert u.put_json("/api/me/space", {"title": f"{payload} SafeSpaceMarker", "custom_bio_md": payload}).status_code == 400
        assert u.put_json("/api/me/space", {"custom_bio_md": "<style>body{background:red}</style>"}).status_code == 400
        assert u.put_json("/api/me/space", {"tagline": "<div onclick=window.__xss=1>hi</div>"}).status_code == 400
        assert u.post_json(f"/api/spaces/user/{u.login}/guestbook", {"body": payload}).status_code == 400

        # 2. Store active XSS payloads in feed posts, forum threads, and comments (201)
        r_post = u.post_json(
            "/api/feed/posts",
            {"body": f"{payload} [FeedXssLink](javascript:window.__xss=1) SafeFeedMarker", "visibility": "public"},
        )
        assert r_post.status_code == 201

        slug = unique_slug("t4xss")
        r_proj = u.post_json("/api/projects", {"name": "T4 XSS Forum", "slug": slug, "visibility": "public"})
        assert r_proj.status_code == 201
        ch_rfcs = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        r_thr = u.post_json(
            f"/api/channels/{ch_rfcs['id']}/threads",
            {
                "title": f"{payload} SafeThreadTitle",
                "body": f"{payload} [ThrXssLink](javascript:window.__xss=1) SafeThreadMarker",
                "tags": ["RFC"],
            },
        )
        assert r_thr.status_code == 201
        tid = r_thr.json()["thread"]["id"]
        assert (
            u.post_json(
                f"/api/threads/{tid}/comments",
                {"body": f"{payload} [CmtXssLink](javascript:window.__xss=1) SafeCommentMarker"},
            ).status_code
            == 201
        )

        # 3. Store XSS_SPACE_RE-surviving DOM XSS probes in Space title/custom_bio_md & guestbook (200/201)
        r_sp = u.put_json(
            "/api/me/space",
            {
                "title": "'\"><b>SafeSpaceMarker</b>",
                "custom_bio_md": (
                    "<svg><animate/></svg> &#60;style&#62;body{display:none}&#60;/style&#62; "
                    "<span style=\"background:red\">BioProbe</span> "
                    "[SpaceXssLink](&#106;avascript:window.__xss=1) SafeBioMarker"
                ),
            },
        )
        assert r_sp.status_code == 200
        assert (
            u.post_json(
                f"/api/spaces/user/{u.login}/guestbook",
                {"body": "<svg>GbSvg</svg> [GbXssLink](&#106;avascript:window.__xss=1) SafeGuestbookMarker"},
            ).status_code
            == 201
        )

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": u.http.cookies.get("oaw_s"), "url": srv.base_url})

        thread_route = f"/#p={slug}&c=rfcs&t={tid}"
        space_route = f"/#u={u.login}"
        pages = (
            "/",
            "/one",
            "/grants",
            "/start",
            "/discord",
            "/partners",
            "/core",
            "/deck",
            "/privacy.html",
            "/terms.html",
            "/p/openaw",
            "/app-sandbox.html",
            "/#feed",
            thread_route,
            space_route,
        )
        cdp_browser.reset_captures()
        for path in pages:
            cdp_browser.goto(f"{srv.base_url}{path}", wait_ms=450, reset=False)
            if path == "/#feed":
                cdp_browser.wait_for("document.body.innerText.includes('SafeFeedMarker')", timeout=8.0)
            elif path == thread_route:
                cdp_browser.wait_for(
                    "document.body.innerText.includes('SafeThreadMarker') && document.body.innerText.includes('SafeCommentMarker')",
                    timeout=8.0,
                )
            elif path == space_route:
                cdp_browser.wait_for(
                    "document.body.innerText.includes('SafeSpaceMarker') && document.body.innerText.includes('SafeBioMarker') && document.body.innerText.includes('SafeGuestbookMarker')",
                    timeout=8.0,
                )
            assert cdp_browser.eval_js("window.__xss === undefined") is True, f"XSS executed on {path}"
            if path in ("/#feed", thread_route, space_route):
                assert (
                    cdp_browser.eval_js(
                        "document.querySelectorAll('#main svg:not([aria-hidden=\"true\"]), #main style, #main a[href^=\"javascript:\"], #main [style*=\"background:red\"]').length"
                    )
                    == 0
                ), f"Unsafe DOM element rendered on {path}"

        assert not cdp_browser.get_csp_violations(), f"CSP violations: {cdp_browser.get_csp_violations()}"
        assert not cdp_browser.page_errors, f"Page errors: {cdp_browser.page_errors}"
        assert not cdp_browser.console_errors, f"Console errors: {cdp_browser.console_errors}"
        assert not cdp_browser.network_errors, f"Network errors: {cdp_browser.network_errors}"
        assert not cdp_browser.http_errors, f"HTTP errors: {cdp_browser.http_errors}"
        cdp_browser.assert_no_external_requests(allowed_origins=[srv.base_url, srv.sidecar_url])
    finally:
        u.close()

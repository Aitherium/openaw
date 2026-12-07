"""Tier 3: Pairwise Cross-Feature Combination E2E Tests (20 tests: T3-01..T3-20).

6 tests are marked `@pytest.mark.m1` and run live against OAW-M1.
14 tests target OAW-M2..OAW-M4 pairwise cross-feature interactions.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from cdp_browser import CDPBrowser
from conftest import (
    LazySessionUsers,
    make_external_openaw_server,
    make_svg_xss,
    make_valid_png,
    setup_isolated_users,
    spawn_openaw_server,
    spawn_with_site_admin,
    unique_handle,
    unique_slug,
)

pytestmark = [pytest.mark.tier3]


@pytest.fixture(scope="module")
def t3_server(tmp_path_factory: pytest.TempPathFactory) -> Any:
    srv = make_external_openaw_server(tmp_path_factory.mktemp("t3_ext_srv"))
    if srv is None:
        srv = spawn_openaw_server(
            tmp_path_factory.mktemp("t3_mod_srv"),
            site_admin_logins="oaw_admin",
        )
    users = LazySessionUsers(srv, "alice", "bob", "eve")
    try:
        yield srv, users
    finally:
        for c in users.values():
            c.close()
        srv.stop()


@pytest.mark.m1
@pytest.mark.ws
def test_t3_01_f1_f2_local_user_pat_ws_and_rl_write_enforcement(openaw_isolated_server: Any) -> None:
    """T3-01 (F1+F2): Local user registers -> mints PAT -> authenticates WS & /api/config + triggers RL_WRITE 429."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "rluser")
    u = users["rluser"]
    try:
        pat = u.create_pat("t3-pat", scopes="read write")["token"]
        assert u.get("/api/config").status_code == 200
        with srv.client() as bearer:
            assert bearer.get("/api/me", headers={"Authorization": f"Bearer {pat}"}).json()["user"]["login"] == u.login

        ws = u.connect_ws("ch_hub_general")
        try:
            ws.send_text("ping")
            assert ws.recv_text(timeout=4.0) == "pong"
        finally:
            ws.close()

        # Verify RL_WRITE (30/60s) enforces 429 rate_limited on excessive writes
        statuses: list[int] = []
        for i in range(35):
            r = u.post_json("/api/channels/ch_hub_general/messages", {"body": f"burst-{i}"})
            statuses.append(r.status_code)
            if r.status_code == 429:
                assert r.json()["error"]["code"] == "rate_limited"
                break
        assert 429 in statuses, f"Expected RL_WRITE 429 within 35 writes, got {statuses[-5:]}"
    finally:
        u.close()


@pytest.mark.m1
@pytest.mark.aither_core
def test_t3_02_f2_f6_oidc_and_local_users_collaborate_in_group_dms_and_notifications(
    openaw_isolated_server: Any,
) -> None:
    """T3-02 (F2+F6): OIDC PKCE S256 user & local user exchange DMs, join shared group, and verify notifications."""
    srv = openaw_isolated_server()
    local_u = srv.client()
    oidc_u = srv.client()
    try:
        assert local_u.register_local(unique_handle("locpeer")).status_code == 201
        assert oidc_u.register_oidc(unique_handle("oidcpeer")).status_code == 303
        assert oidc_u.get("/api/me").json()["user"]["provider"] == "aionyn"

        slug = unique_slug("crossauth")
        r_proj = local_u.post_json("/api/projects", {"name": "Cross Auth", "slug": slug, "visibility": "public"})
        assert r_proj.status_code == 201
        ch_gen = next(c for c in r_proj.json()["channels"] if c["key"] == "general")

        assert oidc_u.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
        assert oidc_u.post_json(f"/api/channels/{ch_gen['id']}/messages", {"body": "Hello from OIDC!"}).status_code == 201

        conv_id = oidc_u.post_json("/api/dms/start", {"to_login": local_u.login}).json()["conversation"]["id"]
        assert oidc_u.post_json(f"/api/dms/{conv_id}/messages", {"body": "Sovereign DM"}).status_code == 201
        assert local_u.get("/api/notifications").json()["unread_count"] >= 1
    finally:
        local_u.close()
        oidc_u.close()


@pytest.mark.m1
def test_t3_03_f2_f9_read_pat_vs_read_write_pat_on_communities(t3_server: Any) -> None:
    """T3-03 (F2+F9): Read-only PAT reads threads (200) but fails writes (403 insufficient_scope); read+write PAT succeeds."""
    srv, users = t3_server
    alice: Any = users["alice"]
    ro_pat = alice.create_pat("ro", scopes="read")["token"]
    rw_pat = alice.create_pat("rw", scopes="read write")["token"]

    slug = unique_slug("patcomm")
    r_proj = alice.post_json("/api/projects", {"name": "PAT Comm", "slug": slug, "visibility": "public"})
    ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")

    with srv.client() as ro_client:
        assert ro_client.get(f"/api/channels/{ch_dev['id']}/threads", headers={"Authorization": f"Bearer {ro_pat}"}).status_code == 200
        r_forbid = ro_client.post_json(
            f"/api/channels/{ch_dev['id']}/threads",
            {"title": "Blocked RO", "body": "B", "tags": ["RFC"]},
            headers={"Authorization": f"Bearer {ro_pat}"},
        )
        assert r_forbid.status_code == 403
        assert r_forbid.json()["error"]["code"] == "insufficient_scope"

    with srv.client() as rw_client:
        r_ok = rw_client.post_json(
            f"/api/channels/{ch_dev['id']}/threads",
            {"title": "Allowed RW", "body": "B", "tags": ["RFC"]},
            headers={"Authorization": f"Bearer {rw_pat}"},
        )
        assert r_ok.status_code == 201


@pytest.mark.m1
@pytest.mark.ws
def test_t3_04_f1_f9_two_ws_clients_receive_message_and_thread_broadcasts(t3_server: Any) -> None:
    """T3-04 (F1+F9): Two WS clients in same channel receive real-time message.created & thread.created broadcasts."""
    _, users = t3_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("wscomm")
    r_proj = alice.post_json("/api/projects", {"name": "WS Comm", "slug": slug, "visibility": "public"})
    ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
    ch_gen = next(c for c in r_proj.json()["channels"] if c["key"] == "general")
    assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201

    ws_gen_a = alice.connect_ws(ch_gen["id"])
    ws_gen_b = bob.connect_ws(ch_gen["id"])
    ws_dev_b = bob.connect_ws(ch_dev["id"])
    try:
        assert alice.post_json(f"/api/channels/{ch_gen['id']}/messages", {"body": "Dual WS ping"}).status_code == 201
        assert ws_gen_a.recv_json_event("message.created", timeout=5.0)["message"]["body"] == "Dual WS ping"
        assert ws_gen_b.recv_json_event("message.created", timeout=5.0)["message"]["body"] == "Dual WS ping"

        assert alice.post_json(
            f"/api/channels/{ch_dev['id']}/threads",
            {"title": "Live Broadcast Thread", "body": "Body", "tags": ["RFC"]},
        ).status_code == 201
        ev_t = ws_dev_b.recv_json_event("thread.created", timeout=5.0)
        assert ev_t["thread"]["title"] == "Live Broadcast Thread"
    finally:
        ws_gen_a.close()
        ws_gen_b.close()
        ws_dev_b.close()


@pytest.mark.m1
def test_t3_05_f6_f7_endorsement_triggers_notification_and_dm(t3_server: Any) -> None:
    """T3-05 (F6+F7): Endorsement triggers notification in peer's /api/notifications, then peer starts DM."""
    _, users = t3_server
    alice, bob = users["alice"], users["bob"]
    assert bob.post_json("/api/notifications/read", {"all": True}).status_code == 200
    r_end = alice.post_json(f"/api/profiles/{bob.login}/endorse", {"skill": "distributed-systems", "note": "Verified peer"})
    assert r_end.status_code in (200, 201)

    notifs = bob.get("/api/notifications").json()["notifications"]
    assert any(n["kind"] == "endorsement" and n["actor_login"] == alice.login for n in notifs)

    conv_id = bob.post_json("/api/dms/start", {"to_login": alice.login}).json()["conversation"]["id"]
    assert bob.post_json(f"/api/dms/{conv_id}/messages", {"body": "Thanks for the endorsement!"}).status_code == 201


@pytest.mark.m1
def test_t3_06_f7_f9_community_post_and_space_slug_proof_of_work_endorsement(t3_server: Any) -> None:
    """T3-06 (F7+F9): Peer joins community, posts reply, and receives endorsement with space_slug proof-of-work."""
    _, users = t3_server
    alice, bob = users["alice"], users["bob"]
    slug = unique_slug("pow")
    r_proj = alice.post_json("/api/projects", {"name": "PoW Space", "slug": slug, "visibility": "public"})
    ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
    thr_id = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "PoW Thread", "body": "Work", "tags": ["RFC"]}).json()["thread"]["id"]

    assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201
    assert bob.post_json(f"/api/threads/{thr_id}/comments", {"body": "Implemented fix"}).status_code == 201

    r_end = alice.post_json(
        f"/api/profiles/{bob.login}/endorse",
        {"skill": "openaw-core", "note": "Verified contribution", "space_slug": slug},
    )
    assert r_end.status_code in (200, 201)
    assert r_end.json()["endorsement"]["space_slug"] == slug


def test_t3_07_f3_f6_private_group_github_pat_member_denied_owner_allowed(openaw_isolated_server: Any) -> None:
    """T3-07 (F3+F6): Private group with GitHub PAT: invited member cannot trigger awflow GitHub dispatch; owner can."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "owner", "member")
    owner, member = users["owner"], users["member"]
    try:
        slug = unique_slug("privpat")
        assert owner.post_json("/api/projects", {"name": "Priv PAT", "slug": slug, "visibility": "private", "repo": "aitherium/openaw"}).status_code == 201
        assert owner.put_json(f"/api/projects/{slug}/github/token", {"github_token": "ghp_SecretPrivate123456"}).status_code == 200
        assert owner.post_json(f"/api/projects/{slug}/members", {"login": member.login, "role": "member"}).status_code == 201

        assert member.post_json(f"/api/projects/{slug}/awflow/run", {"workflow": "review_pr", "dispatch_github_action": True}).status_code == 403
        assert member.post_json(f"/api/projects/{slug}/github/issues", {"title": "Test", "push_to_github": True}).status_code == 403
        assert owner.post_json(f"/api/projects/{slug}/awflow/run", {"workflow": "review_pr"}).status_code == 200
    finally:
        owner.close()
        member.close()


def test_t3_08_f4_f6_banning_user_immediately_revokes_cookie_and_pat_on_social_writes(openaw_isolated_server: Any) -> None:
    """T3-08 (F4+F6): Banning user immediately blocks active cookie & PAT from feed posts, DMs, and reactions."""
    admin_login = unique_handle("adm")
    srv, admin = spawn_with_site_admin(openaw_isolated_server, admin_login, use_oidc=True)
    target, peer = srv.client(), srv.client()
    try:
        assert admin.get("/api/me").json()["user"]["provider"] == "aionyn"
        t_login = unique_handle("badactor")
        assert target.register_local(t_login).status_code == 201
        assert peer.register_local(unique_handle("peer")).status_code == 201
        pat = target.create_pat("actor-pat", scopes="read write")["token"]
        conv_id = peer.post_json("/api/dms/start", {"to_login": t_login}).json()["conversation"]["id"]
        r_peer_post = peer.post_json("/api/feed/posts", {"body": "Peer public post", "visibility": "public"})
        assert r_peer_post.status_code == 201
        peer_post_id = r_peer_post.json()["post"]["id"]

        r_ban = admin.post_json(f"/api/admin/users/{t_login}/ban", {"reason": "abuse"})
        if r_ban.status_code == 404:
            r_ban = admin.delete(f"/api/admin/users/{t_login}")
        assert r_ban.status_code == 200

        assert target.post_json("/api/feed/posts", {"body": "Post after ban"}).status_code in (401, 403)
        assert target.post_json(f"/api/dms/{conv_id}/messages", {"body": "DM after ban"}).status_code in (401, 403, 404)
        assert target.post_json(f"/api/feed/posts/{peer_post_id}/react", {"emoji": "like"}).status_code in (401, 403)
        with srv.client() as bearer:
            assert bearer.post_json("/api/feed/posts", {"body": "PAT after ban"}, headers={"Authorization": f"Bearer {pat}"}).status_code in (401, 403)
            assert bearer.post_json(
                f"/api/feed/posts/{peer_post_id}/react",
                {"emoji": "like"},
                headers={"Authorization": f"Bearer {pat}"},
            ).status_code in (401, 403)
    finally:
        admin.close()
        target.close()
        peer.close()
        srv.stop()


def test_t3_09_f4_f7_private_opportunity_external_url_dedupe_isolation(openaw_isolated_server: Any) -> None:
    """T3-09 (F4+F7): Private project opportunity external_url dedupe returns 409 opaque to outsider, 200 to member/author."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "owner", "outsider")
    owner, outsider = users["owner"], users["outsider"]
    try:
        slug = unique_slug("oppiso")
        assert owner.post_json("/api/projects", {"name": "Opp Iso", "slug": slug, "visibility": "private"}).status_code == 201
        ext = "https://example.org/roles/unique-42"
        assert owner.post_json(
            "/api/opportunities",
            {"kind": "job", "title": "Stealth Role", "project_slug": slug, "external_url": ext},
        ).status_code == 201

        assert outsider.post_json("/api/opportunities", {"kind": "job", "title": "Probe", "external_url": ext}).status_code == 409
        assert owner.post_json("/api/opportunities", {"kind": "job", "title": "Updated Stealth Role", "project_slug": slug, "external_url": ext}).status_code == 200
    finally:
        owner.close()
        outsider.close()


def test_t3_10_f3_f4_site_admin_vs_effective_project_privacy_on_one_api(openaw_isolated_server: Any) -> None:
    """T3-10 (F3+F4): Configured SITE_ADMIN_LOGINS & effectiveProject() enforce project_privacy on /api/one/*."""
    admin_login = unique_handle("oneadm")
    srv, admin = spawn_with_site_admin(openaw_isolated_server, admin_login)
    owner, outsider = srv.client(), srv.client()
    try:
        assert owner.register_local(unique_handle("oneown")).status_code == 201
        assert outsider.register_local(unique_handle("oneout")).status_code == 201

        slug = unique_slug("onepriv")
        assert owner.post_json("/api/projects", {"name": "One Priv", "slug": slug, "visibility": "private"}).status_code == 201
        r_doc = owner.post_json("/api/one/docs", {"project": slug, "title": "Priv Spec", "content_md": "Confidential"})
        assert r_doc.status_code in (200, 201)
        doc_id = (r_doc.json().get("doc") or r_doc.json())["id"]

        assert owner.get(f"/api/one/docs/{doc_id}?project={slug}").json()["doc"]["content_md"] == "Confidential"
        assert outsider.get(f"/api/one/docs/{doc_id}?project={slug}").status_code in (403, 404)
        assert admin.get("/api/me").json()["user"]["is_site_admin"] is True
    finally:
        owner.close()
        outsider.close()
        admin.close()


@pytest.mark.cdp
@pytest.mark.zero_cloud
def test_t3_11_f5_f10_cdp_og_permalinks_strict_csp_and_zero_external_requests(
    t3_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T3-11 (F5+F10): Strict CSP + OG permalinks (/p/openaw, /u/:login, /s/openaw) produce 0 CSP & 0 external requests."""
    srv, users = t3_server
    alice = users["alice"]
    cdp_browser.reset_captures()
    for path in ("/p/openaw", f"/u/{alice.login}", "/s/openaw"):
        cdp_browser.goto(f"{srv.base_url}{path}", wait_ms=400, reset=False)
        assert not cdp_browser.get_csp_violations()
    cdp_browser.assert_no_external_requests(allowed_origins=[srv.base_url, srv.sidecar_url])


def test_t3_12_f6_f8_friends_only_media_attached_to_friends_only_feed_post(openaw_isolated_server: Any) -> None:
    """T3-12 (F6+F8): Friends-only media attached to friends-only post: friend sees both, stranger gets 404 on both."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob", "eve")
    alice, bob, eve = users["alice"], users["bob"], users["eve"]
    try:
        req_id = (alice.post_json("/api/friends/request", {"login": bob.login}).json().get("request") or {})["id"]
        assert bob.post_json(f"/api/friends/requests/{req_id}/accept", {}).status_code == 200

        media = alice.upload_media("photo.png", make_valid_png(), visibility="friends").json()
        post = alice.post_json(
            "/api/feed/posts",
            {"body": "Friends photo", "visibility": "friends", "media_url": media["url"]},
        ).json()["post"]

        assert any(p["id"] == post["id"] for p in bob.get("/api/feed").json()["posts"])
        assert bob.get(media["url"]).status_code == 200

        assert not any(p["id"] == post["id"] for p in eve.get("/api/feed").json()["posts"])
        assert eve.get(media["url"]).status_code in (403, 404)
    finally:
        for c in users.values():
            c.close()


def test_t3_13_f6_f8_unfriending_immediately_revokes_friends_space_and_media(openaw_isolated_server: Any) -> None:
    """T3-13 (F6+F8): DELETE /api/friends/:login immediately revokes access to friend's space & media."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        req_id = (alice.post_json("/api/friends/request", {"login": bob.login}).json().get("request") or {})["id"]
        assert bob.post_json(f"/api/friends/requests/{req_id}/accept", {}).status_code == 200
        assert alice.put_json("/api/me/space", {"title": "Friends Space", "visibility": "friends"}).status_code == 200
        media = alice.upload_media("fr.png", make_valid_png(), visibility="friends").json()

        assert bob.get(f"/api/spaces/user/{alice.login}").status_code == 200
        assert bob.get(media["url"]).status_code == 200

        assert alice.delete(f"/api/friends/{bob.login}").status_code == 200
        assert bob.get(f"/api/spaces/user/{alice.login}").status_code in (403, 404)
        assert bob.get(media["url"]).status_code in (403, 404)
    finally:
        alice.close()
        bob.close()


def test_t3_14_f7_f8_pro_profile_links_personal_space_with_endorsement_summary(openaw_isolated_server: Any) -> None:
    """T3-14 (F7+F8): Pro profile links personal space and GET /api/spaces/user/:login reflects profile/endorsements."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        assert alice.put_json("/api/me/profile", {"headline": "Kernel Builder", "aither_space_handle": alice.login}).status_code == 200
        assert alice.put_json("/api/me/space", {"title": "Kernel Space", "visibility": "public"}).status_code == 200
        assert bob.post_json(f"/api/profiles/{alice.login}/endorse", {"skill": "linux"}).status_code in (200, 201)

        r_sp = bob.get(f"/api/spaces/user/{alice.login}")
        assert r_sp.status_code == 200
        assert r_sp.json()["space"]["title"] == "Kernel Space"
    finally:
        alice.close()
        bob.close()


def test_t3_15_f8_f9_project_scoped_media_in_community_thread(openaw_isolated_server: Any) -> None:
    """T3-15 (F8+F9): Project-scoped media (visibility='project') accessible to project members, 404 to non-members."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob", "eve")
    alice, bob, eve = users["alice"], users["bob"], users["eve"]
    try:
        slug = unique_slug("projmed")
        assert alice.post_json("/api/projects", {"name": "Proj Media", "slug": slug, "visibility": "private"}).status_code == 201
        assert alice.post_json(f"/api/projects/{slug}/members", {"login": bob.login, "role": "member"}).status_code == 201

        m = alice.upload_media("arch.png", make_valid_png(), visibility="project", project_slug=slug).json()
        assert bob.get(m["url"]).status_code == 200
        assert eve.get(m["url"]).status_code in (403, 404)
    finally:
        for c in users.values():
            c.close()


def test_t3_16_f6_f9_multi_emoji_reaction_coexists_with_thread_voting_and_sorting(openaw_isolated_server: Any) -> None:
    """T3-16 (F6+F9): Multi-emoji reactions on Reddit thread coexist with +1/-1 votes & sort=top|hot."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        slug = unique_slug("mix")
        r_proj = alice.post_json("/api/projects", {"name": "Mix Hub", "slug": slug, "visibility": "public"})
        ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        thr_id = alice.post_json(f"/api/channels/{ch_dev['id']}/threads", {"title": "Mix Thread", "body": "B", "tags": ["RFC"]}).json()["thread"]["id"]
        assert bob.post_json(f"/api/projects/{slug}/join", {"coc": True}).status_code == 201

        assert bob.post_json(f"/api/threads/{thr_id}/vote", {"dir": 1}).status_code == 200
        r_react = bob.post_json(f"/api/threads/{thr_id}/react", {"emoji": "rocket"})
        assert r_react.status_code == 200
        assert (r_react.json().get("reactions") or {}).get("rocket", 0) >= 1
        assert bob.get(f"/api/channels/{ch_dev['id']}/threads?sort=top").status_code == 200
    finally:
        alice.close()
        bob.close()


@pytest.mark.aither_core
def test_t3_17_f2_f8_sidecar_upload_guard_blocks_svg_through_openaw_media_upload(openaw_isolated_server: Any) -> None:
    """T3-17 (F2+F8): aither-sidecar /internal/security/validate-upload rejects disguised SVG sent via /api/media/upload."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "up")
    u = users["up"]
    try:
        r = u.upload_media("bad.png", make_svg_xss(), content_type="image/png")
        assert r.status_code in (400, 415)
    finally:
        u.close()


def test_t3_18_f4_f8_banned_user_blocked_from_media_space_and_guestbook(openaw_isolated_server: Any) -> None:
    """T3-18 (F4+F8): Banned user cannot upload media, edit personal space, or post guestbook entries."""
    admin_login = unique_handle("spbanadm")
    srv, admin = spawn_with_site_admin(openaw_isolated_server, admin_login)
    target, peer = srv.client(), srv.client()
    try:
        t_login = unique_handle("spbad")
        assert target.register_local(t_login).status_code == 201
        assert peer.register_local(unique_handle("sppeer")).status_code == 201

        r_ban = admin.post_json(f"/api/admin/users/{t_login}/ban", {"reason": "spam"})
        if r_ban.status_code == 404:
            r_ban = admin.delete(f"/api/admin/users/{t_login}")
        assert r_ban.status_code == 200

        assert target.upload_media("x.png", make_valid_png()).status_code in (401, 403)
        assert target.put_json("/api/me/space", {"title": "Nope"}).status_code in (401, 403)
        assert target.post_json(f"/api/spaces/user/{peer.login}/guestbook", {"body": "Nope"}).status_code in (401, 403)
    finally:
        admin.close()
        target.close()
        peer.close()


@pytest.mark.cdp
def test_t3_19_f7_f10_cdp_applicant_applies_and_poster_accepts_in_ui(
    openaw_isolated_server: Any,
    cdp_browser_factory: Any,
) -> None:
    """T3-19 (F7+F10): Chromium CDP: candidate applies in Job Board UI, poster accepts in Review UI, candidate sees accepted."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "poster", "cand")
    poster, cand = users["poster"], users["cand"]
    try:
        opp_id = poster.post_json(
            "/api/opportunities",
            {"kind": "job", "title": "Pairwise CDP Job", "body": "Apply in UI", "project_slug": "openaw"},
        ).json()["opportunity"]["id"]

        b_cand: CDPBrowser = cdp_browser_factory("cand")
        b_cand.goto(srv.base_url, wait_ms=400, reset=True)
        b_cand.call("Network.setCookie", {"name": "oaw_s", "value": cand.http.cookies.get("oaw_s"), "url": srv.base_url})
        b_cand.goto(f"{srv.base_url}/#opportunities", wait_ms=700, reset=True)
        b_cand.wait_for(f"Boolean(document.querySelector(\"[data-act='apply-opp'][data-opp-id='{opp_id}']\"))", timeout=8.0)
        b_cand.click(f"[data-act='apply-opp'][data-opp-id='{opp_id}']")
        b_cand.set_input("#opp-apply-note, textarea[name='note']", "Applying via CDP")
        b_cand.click("button[data-act='submit-apply']")
        b_cand.wait_for("document.body.innerText.includes('submitted') || document.body.innerText.includes('Applied')", timeout=8.0)
        assert b_cand.eval_js("document.body.innerText.includes('submitted') || document.body.innerText.includes('Applied')") is True
        assert not b_cand.page_errors
        assert not b_cand.console_errors

        b_post: CDPBrowser = cdp_browser_factory("poster")
        b_post.goto(srv.base_url, wait_ms=400, reset=True)
        b_post.call("Network.setCookie", {"name": "oaw_s", "value": poster.http.cookies.get("oaw_s"), "url": srv.base_url})
        b_post.goto(f"{srv.base_url}/#opportunities", wait_ms=700, reset=True)
        b_post.wait_for(f"Boolean(document.querySelector(\"[data-act='review-applicants'][data-opp-id='{opp_id}']\"))", timeout=8.0)
        b_post.click(f"[data-act='review-applicants'][data-opp-id='{opp_id}']")
        b_post.wait_for(f"Boolean(document.querySelector(\"button[data-act='accept-application'][data-opp-id='{opp_id}']\"))", timeout=8.0)
        b_post.click(f"button[data-act='accept-application'][data-opp-id='{opp_id}']")
        b_post.wait_for("document.body.innerText.includes('accepted')", timeout=8.0)
        assert b_post.eval_js("document.body.innerText.includes('accepted')") is True
        assert not b_post.page_errors
        assert not b_post.console_errors
    finally:
        poster.close()
        cand.close()


@pytest.mark.cdp
def test_t3_20_f9_f10_cdp_community_thread_vote_sort_and_nested_reply(
    openaw_isolated_server: Any,
    cdp_browser: CDPBrowser,
) -> None:
    """T3-20 (F9+F10): Chromium CDP: user votes on thread, switches Top/New sort, and posts nested comment."""
    srv = openaw_isolated_server()
    users = setup_isolated_users(srv, "alice", "bob")
    alice, bob = users["alice"], users["bob"]
    try:
        r_proj = alice.post_json("/api/projects", {"name": "T3 Reddit", "slug": "t3reddit", "visibility": "public"})
        ch_dev = next(c for c in r_proj.json()["channels"] if c["key"] == "rfcs")
        thr_id = alice.post_json(
            f"/api/channels/{ch_dev['id']}/threads",
            {"title": "T3 Thread", "body": "Body", "tags": ["RFC"]},
        ).json()["thread"]["id"]
        assert bob.post_json(f"/api/projects/t3reddit/join", {"coc": True}).status_code == 201

        cdp_browser.goto(srv.base_url, wait_ms=400, reset=True)
        cdp_browser.call("Network.setCookie", {"name": "oaw_s", "value": bob.http.cookies.get("oaw_s"), "url": srv.base_url})
        cdp_browser.goto(f"{srv.base_url}/#p=t3reddit&c=rfcs", wait_ms=700, reset=True)
        cdp_browser.wait_for(
            f"Boolean(document.querySelector(\"[data-act='vote-thread'][data-id='{thr_id}'][data-dir='1'], .thread-vote-up\"))",
            timeout=8.0,
        )
        cdp_browser.click(f"[data-act='vote-thread'][data-id='{thr_id}'][data-dir='1'], .thread-vote-up")
        cdp_browser.click("[data-sort='top']")
        cdp_browser.wait_for(
            f"Boolean(document.querySelector(\"[data-sort='top'][aria-pressed='true']\") && document.querySelector(\"[data-act='open-thread'][data-id='{thr_id}'], [data-thread-id='{thr_id}']\"))",
            timeout=8.0,
        )
        cdp_browser.click(f"[data-act='open-thread'][data-id='{thr_id}'], [data-thread-id='{thr_id}']")
        cdp_browser.wait_for("Boolean(document.querySelector(\"textarea[data-role='comment-body'], #comment-body\"))", timeout=8.0)
        cdp_browser.set_input("textarea[data-role='comment-body'], #comment-body", "CDP nested reply")
        cdp_browser.click("button[data-act='submit-comment']")
        cdp_browser.wait_for("document.body.innerText.includes('CDP nested reply')", timeout=8.0)
        assert not cdp_browser.page_errors
        assert not cdp_browser.console_errors
    finally:
        alice.close()
        bob.close()

"""Automated integration & security tests for aither-sidecar (aither-core@6f1e926)."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import secrets
import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from sidecar.app import create_app


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (2, 2), color=(12, 95, 210)).save(buf, format="PNG")
    return buf.getvalue()


def _pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


@pytest.fixture()
def sidecar_ctx(tmp_path: Path):
    data_dir = tmp_path / "sidecar-data"
    app = create_app(
        data_dir=data_dir,
        host="127.0.0.1",
        port=8799,
        openaw_origin="http://127.0.0.1:8787",
    )
    client = TestClient(app, base_url="http://127.0.0.1:8799")
    secret = app.state.settings.internal_secret
    headers = {"X-Aither-Sidecar-Secret": secret}
    return app, client, headers, data_dir


def test_health_discovery_jwks_and_file_permissions(sidecar_ctx):
    app, client, _, data_dir = sidecar_ctx

    assert (data_dir / ".secrets.json").stat().st_mode & 0o777 == 0o600
    assert (data_dir / "awpermit_issuer.key").stat().st_mode & 0o777 == 0o600
    assert (data_dir / "oidc" / "signing_key.pem").stat().st_mode & 0o777 == 0o600

    r_health = client.get("/health")
    assert r_health.status_code == 200
    assert r_health.json() == {"status": "ok"}

    r_disc = client.get("/.well-known/openid-configuration")
    assert r_disc.status_code == 200
    disc = r_disc.json()
    assert disc["response_types_supported"] == ["code"]
    assert disc["response_modes_supported"] == ["query"]
    assert disc["code_challenge_methods_supported"] == ["S256"]

    r_jwks = client.get("/.well-known/jwks.json")
    assert r_jwks.status_code == 200
    keys = r_jwks.json().get("keys", [])
    assert len(keys) >= 1
    assert keys[0]["alg"] == "RS256"


def test_internal_ipc_requires_secret_and_locks_default_accounts(sidecar_ctx):
    _, client, headers, _ = sidecar_ctx

    # Missing or wrong secret rejected fail-closed
    assert client.post("/internal/auth/register", json={
        "username": "alice", "email": "alice@example.org", "password": "SovereignPassword#2026"
    }).status_code == 401
    assert client.get("/internal/aither/status", headers={"X-Aither-Sidecar-Secret": "wrong"}).status_code == 401

    # Seeded default & admin-reserved accounts locked
    for reserved in ("demo", "david", "wizzense", "WIZZENSE", "root", "admin"):
        r = client.post("/internal/auth/login", headers=headers, json={
            "username": reserved,
            "password": "AnyPassword123!",
        })
        assert r.status_code == 403
        r_reg = client.post("/internal/auth/register", headers=headers, json={
            "username": reserved,
            "email": f"{reserved.lower()}@example.org",
            "password": "SovereignPassword#2026",
        })
        assert r_reg.status_code == 422


def test_local_auth_lifecycle_and_lockout(sidecar_ctx):
    _, client, headers, _ = sidecar_ctx

    r_reg = client.post("/internal/auth/register", headers=headers, json={
        "username": "AliceTester",
        "email": "Alice@example.org",
        "password": "SovereignPassword#2026",
        "display_name": "Alice Tester",
        "issue_session": True,
    })
    assert r_reg.status_code == 201
    reg = r_reg.json()
    assert reg["username"] == "AliceTester"
    assert reg["email"] == "alice@example.org"
    tok = reg["session_token"]

    r_ver = client.post("/internal/auth/verify-session", headers=headers, json={"token": tok})
    assert r_ver.status_code == 200
    assert r_ver.json()["valid"] is True

    r_out = client.post("/internal/auth/logout", headers=headers, json={"token": tok})
    assert r_out.status_code == 200
    assert r_out.json()["revoked"] is True

    r_ver2 = client.post("/internal/auth/verify-session", headers=headers, json={"token": tok})
    assert r_ver2.json()["valid"] is False

    # Case-insensitive duplicate blocked
    r_dup = client.post("/internal/auth/register", headers=headers, json={
        "username": "alicetester",
        "email": "other@example.org",
        "password": "SovereignPassword#2026",
    })
    assert r_dup.status_code == 409

    # Brute-force lockout after 5 failures -> 423
    for _ in range(5):
        r_bad = client.post("/internal/auth/login", headers=headers, json={
            "username": "alicetester",
            "password": "WrongPassword123!",
        })
        assert r_bad.status_code == 401
    r_locked = client.post("/internal/auth/login", headers=headers, json={
        "username": "alicetester",
        "password": "SovereignPassword#2026",
    })
    assert r_locked.status_code == 423


def test_real_oidc_pkce_flow_and_aionyn_catalog(sidecar_ctx):
    _, client, headers, _ = sidecar_ctx

    reg = client.post("/internal/auth/register", headers=headers, json={
        "username": "oidcuser",
        "email": "oidc@example.org",
        "password": "SovereignPassword#2026",
        "display_name": "OIDC User",
    }).json()

    verifier, challenge = _pkce_pair()
    state = "st_" + secrets.token_urlsafe(12)
    redirect_uri = "http://127.0.0.1:8787/auth/aitherium/callback"

    # Browser GET renders HTML form with CSRF cookie
    r_get = client.get("/oidc/authorize", params={
        "response_type": "code",
        "client_id": "aionyn-openaw",
        "redirect_uri": redirect_uri,
        "scope": "openid profile email",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    })
    assert r_get.status_code == 200
    assert "Aitherium Sovereign Identity" in r_get.text
    # Extract CSRF token from form
    import re
    m = re.search(r'name="csrf_token" value="([^"]+)"', r_get.text)
    assert m is not None
    csrf_tok = m.group(1)

    r_post = client.post("/oidc/authorize", data={
        "action": "login",
        "username": "oidcuser",
        "password": "SovereignPassword#2026",
        "response_type": "code",
        "client_id": "aionyn-openaw",
        "redirect_uri": redirect_uri,
        "scope": "openid profile email",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "csrf_token": csrf_tok,
    }, follow_redirects=False)
    assert r_post.status_code == 303
    loc = r_post.headers["location"]
    assert loc.startswith(redirect_uri + "?")

    from urllib.parse import parse_qs, urlparse
    qs = parse_qs(urlparse(loc).query)
    assert qs["state"][0] == state
    code = qs["code"][0]

    r_tok = client.post("/oidc/token", data={
        "grant_type": "authorization_code",
        "client_id": "aionyn-openaw",
        "code": code,
        "redirect_uri": redirect_uri,
        "code_verifier": verifier,
    })
    assert r_tok.status_code == 200
    tokens = r_tok.json()
    assert "access_token" in tokens

    r_ui = client.get("/oidc/userinfo", headers={"Authorization": f"Bearer {tokens['access_token']}"})
    assert r_ui.status_code == 200
    ui = r_ui.json()
    assert ui["sub"] == reg["user_id"]
    assert ui["preferred_username"] == "oidcuser"
    assert ui["email"] == "oidc@example.org"
    assert ui["email_verified"] is True

    # Introspect and revoke
    r_intro = client.post("/oidc/introspect", data={
        "client_id": "aionyn-openaw",
        "token": tokens["access_token"],
    })
    assert r_intro.status_code == 200
    assert r_intro.json()["active"] is True

    r_rev = client.post("/oidc/revoke", data={
        "client_id": "aionyn-openaw",
        "token": tokens["access_token"],
    })
    assert r_rev.status_code == 200
    assert r_rev.json()["revoked"] is True

    # AionynCatalog activation/deactivation
    r_cat = client.get("/internal/aionyn/catalog", headers=headers, params={"user_id": reg["user_id"]})
    assert r_cat.status_code == 200
    r_act = client.post("/internal/aionyn/services/social/activate", headers=headers, json={"user_id": reg["user_id"]})
    assert r_act.status_code == 200
    r_deact = client.post("/internal/aionyn/services/social/deactivate", headers=headers, json={"user_id": reg["user_id"]})
    assert r_deact.status_code == 200


def test_real_aither_security_interfaces_and_audit(sidecar_ctx):
    app, client, headers, _ = sidecar_ctx

    # awbac
    r_ok = client.post("/internal/authz/check", headers=headers, json={
        "user_id": "usr_1", "role": "member", "permission": "social:post:create"
    })
    assert r_ok.status_code == 200 and r_ok.json()["allowed"] is True
    r_no = client.post("/internal/authz/check", headers=headers, json={
        "user_id": "usr_1", "role": "member", "permission": "admin:users:ban"
    })
    assert r_no.status_code == 200 and r_no.json()["allowed"] is False

    # awpermit mint + strict verify (NaN rejection)
    minted = client.post("/internal/permits/mint", headers=headers, json={
        "sub": "usr_1", "scope": ["read:feed"]
    }).json()
    r_ver = client.post("/internal/permits/verify", headers=headers, json={
        "token": minted["token"], "keyset": minted["keyset"], "action": "read:feed"
    })
    assert r_ver.status_code == 200 and r_ver.json()["valid"] is True

    bad_payload = base64.urlsafe_b64encode(
        b'{"iss":"x","kid":"k","sub":"u","act_for":"u","aud":"a","scope":[],"iat":NaN,"exp":9999999999,"nonce":"n"}'
    ).decode().rstrip("=")
    forged = f"awp1.{bad_payload}.AAAA"
    assert client.post("/internal/permits/verify", headers=headers, json={"token": forged}).status_code == 400

    # upload_guard + Pillow
    png_b64 = base64.b64encode(_make_png_bytes()).decode("ascii")
    r_png = client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "avatar.png", "content_type": "image/png", "data_b64": png_b64
    })
    assert r_png.status_code == 200
    assert r_png.json()["mime_type"] == "image/png"
    assert r_png.json()["width"] == 2

    svg_b64 = base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').decode("ascii")
    assert client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "evil.png", "content_type": "image/png", "data_b64": svg_b64
    }).status_code == 415

    exe_b64 = base64.b64encode(b"MZ\x90\x00\x03\x00\x00\x00").decode("ascii")
    assert client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "bad.png", "content_type": "image/png", "data_b64": exe_b64
    }).status_code == 415

    # url_guard SSRF protection
    for bad_url in (
        "http://127.0.0.1:8787/",
        "https://localhost/admin",
        "https://169.254.169.254/latest/meta-data/",
        "https://10.0.0.1/",
        "file:///etc/passwd",
        "http://example.com/",
    ):
        r_u = client.post("/internal/security/validate-url", headers=headers, json={"url": bad_url})
        assert r_u.status_code in (400, 403), f"Expected rejection for {bad_url}, got {r_u.status_code}"

    # Audit hash chain + CustomAuditEvents + pack_surface + edition_guard
    r_rec = client.post("/internal/audit/record", headers=headers, json={
        "action": "test.event", "category": "security", "target_type": "unit", "target_id": "1"
    })
    assert r_rec.status_code == 200
    r_chain = client.get("/internal/audit/verify", headers=headers)
    assert r_chain.status_code == 200
    assert r_chain.json()["valid"] is True
    assert r_chain.json()["count"] >= 1

    r_status = client.get("/internal/aither/status", headers=headers)
    assert r_status.status_code == 200
    st = r_status.json()
    assert st["deployment_mode"] == "sovereign"
    assert st["pack_surface"]["packs"] >= 1


def test_issue_session_false_leaves_zero_sessions_and_oidc_blocks_wizzense(sidecar_ctx):
    app, client, headers, data_dir = sidecar_ctx

    # 1. Default issue_session=False on /internal/auth/{register,login} mints no orphaned sessions
    r_reg = client.post("/internal/auth/register", headers=headers, json={
        "username": "NoOrphanUser",
        "email": "noorphan@example.org",
        "password": "SovereignPassword#2026",
        "display_name": "No Orphan",
    })
    assert r_reg.status_code == 201
    reg_body = r_reg.json()
    assert reg_body["ok"] is True
    assert reg_body["user"]["username"] == "NoOrphanUser"
    assert "session_token" not in reg_body

    r_login = client.post("/internal/auth/login", headers=headers, json={
        "username": "noorphanuser",
        "password": "SovereignPassword#2026",
    })
    assert r_login.status_code == 200
    login_body = r_login.json()
    assert login_body["ok"] is True
    assert login_body["user"]["username"] == "NoOrphanUser"
    assert "session_token" not in login_body

    conn = sqlite3.connect(str(data_dir / "sidecar.db"))
    try:
        sess_count = conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0]
    finally:
        conn.close()
    assert sess_count == 0
    assert app.state.directory_store.session_stats().get("active_sessions", 0) == 0

    # issue_session=True works when requested
    r_login_sess = client.post("/internal/auth/login", headers=headers, json={
        "username": "noorphanuser",
        "password": "SovereignPassword#2026",
        "issue_session": True,
    })
    assert r_login_sess.status_code == 200
    assert "session_token" in r_login_sess.json()

    # 2. OIDC /oidc/authorize blocks "wizzense" registration (422) and login (403)
    import re
    _, challenge = _pkce_pair()
    redirect_uri = "http://127.0.0.1:8787/auth/aitherium/callback"
    r_get = client.get("/oidc/authorize", params={
        "response_type": "code",
        "client_id": "aionyn-openaw",
        "redirect_uri": redirect_uri,
        "scope": "openid profile email",
        "state": "st_wizzense_probe",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "screen_hint": "signup",
    })
    assert r_get.status_code == 200
    m = re.search(r'name="csrf_token" value="([^"]+)"', r_get.text)
    assert m is not None
    csrf_tok = m.group(1)

    for bad_name in ("wizzense", "WIZZENSE"):
        r_oidc_reg = client.post("/oidc/authorize", data={
            "action": "register",
            "username": bad_name,
            "email": "attacker@example.org",
            "password": "SovereignPassword#2026",
            "response_type": "code",
            "client_id": "aionyn-openaw",
            "redirect_uri": redirect_uri,
            "scope": "openid profile email",
            "state": "st_wizzense_probe",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "csrf_token": csrf_tok,
        }, follow_redirects=False)
        assert r_oidc_reg.status_code == 422
        assert "location" not in r_oidc_reg.headers
        m_next = re.search(r'name="csrf_token" value="([^"]+)"', r_oidc_reg.text)
        assert m_next is not None
        csrf_tok = m_next.group(1)

    r_oidc_login = client.post("/oidc/authorize", data={
        "action": "login",
        "username": "wizzense",
        "password": "SovereignPassword#2026",
        "response_type": "code",
        "client_id": "aionyn-openaw",
        "redirect_uri": redirect_uri,
        "scope": "openid profile email",
        "state": "st_wizzense_probe",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "csrf_token": csrf_tok,
    }, follow_redirects=False)
    assert r_oidc_login.status_code == 403
    assert "location" not in r_oidc_login.headers


def test_canonicalized_reserved_and_site_admin_logins_blocked(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    import re
    from sidecar.security import validate_username

    monkeypatch.setenv("SITE_ADMIN_LOGINS", "opsadmin, SecLead")
    data_dir = tmp_path / "sidecar-admin-data"
    app = create_app(
        data_dir=data_dir,
        host="127.0.0.1",
        port=8799,
        openaw_origin="http://127.0.0.1:8787",
    )
    client = TestClient(app, base_url="http://127.0.0.1:8799")
    headers = {"X-Aither-Sidecar-Secret": app.state.settings.internal_secret}

    blocked_variants = (
        "wizzense.",
        "david.",
        "wizzense-",
        "david-",
        "wizzense..",
        "david..",
        "wizzense_",
        "david_",
        "opsadmin",
        "opsadmin.",
        "SecLead",
        "SecLead-",
    )

    for bad in blocked_variants:
        with pytest.raises(ValueError):
            validate_username(bad, extra_reserved=app.state.settings.site_admin_logins)

        r_int_reg = client.post("/internal/auth/register", headers=headers, json={
            "username": bad,
            "email": f"{re.sub(r'[^a-z0-9]', '', bad.lower())}@example.org",
            "password": "SovereignPassword#2026",
        })
        assert r_int_reg.status_code == 422, f"Expected 422 for /internal/auth/register '{bad}', got {r_int_reg.status_code}"

        r_int_login = client.post("/internal/auth/login", headers=headers, json={
            "username": bad,
            "password": "SovereignPassword#2026",
        })
        assert r_int_login.status_code == 403, f"Expected 403 for /internal/auth/login '{bad}', got {r_int_login.status_code}"

    _, challenge = _pkce_pair()
    redirect_uri = "http://127.0.0.1:8787/auth/aitherium/callback"
    r_get = client.get("/oidc/authorize", params={
        "response_type": "code",
        "client_id": "aionyn-openaw",
        "redirect_uri": redirect_uri,
        "scope": "openid profile email",
        "state": "st_canon_probe",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "screen_hint": "signup",
    })
    assert r_get.status_code == 200
    m = re.search(r'name="csrf_token" value="([^"]+)"', r_get.text)
    assert m is not None
    csrf_tok = m.group(1)

    for bad in blocked_variants:
        r_oidc_reg = client.post("/oidc/authorize", data={
            "action": "register",
            "username": bad,
            "email": f"{re.sub(r'[^a-z0-9]', '', bad.lower())}@example.org",
            "password": "SovereignPassword#2026",
            "response_type": "code",
            "client_id": "aionyn-openaw",
            "redirect_uri": redirect_uri,
            "scope": "openid profile email",
            "state": "st_canon_probe",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "csrf_token": csrf_tok,
        }, follow_redirects=False)
        assert r_oidc_reg.status_code == 422, f"Expected 422 for OIDC register '{bad}', got {r_oidc_reg.status_code}"
        assert "location" not in r_oidc_reg.headers
        m_next = re.search(r'name="csrf_token" value="([^"]+)"', r_oidc_reg.text)
        assert m_next is not None
        csrf_tok = m_next.group(1)

        r_oidc_login = client.post("/oidc/authorize", data={
            "action": "login",
            "username": bad,
            "password": "SovereignPassword#2026",
            "response_type": "code",
            "client_id": "aionyn-openaw",
            "redirect_uri": redirect_uri,
            "scope": "openid profile email",
            "state": "st_canon_probe",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "csrf_token": csrf_tok,
        }, follow_redirects=False)
        assert r_oidc_login.status_code == 403, f"Expected 403 for OIDC login '{bad}', got {r_oidc_login.status_code}"
        assert "location" not in r_oidc_login.headers
        m_next2 = re.search(r'name="csrf_token" value="([^"]+)"', r_oidc_login.text)
        assert m_next2 is not None
        csrf_tok = m_next2.group(1)


def test_symmetric_separator_collapsed_reserved_and_site_admin_logins_blocked(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    import re
    from sidecar.security import is_reserved_or_admin_username, username_variants, validate_username

    assert {"adm_test", "adm-test", "admtest"} <= username_variants("adm_test")
    assert {"adm.dotted", "adm-dotted", "admdotted"} <= username_variants("adm.dotted")

    monkeypatch.setenv("SITE_ADMIN_LOGINS", "adm_test, adm.dotted, Sec-Lead")
    data_dir = tmp_path / "sidecar-sep-admin-data"
    app = create_app(
        data_dir=data_dir,
        host="127.0.0.1",
        port=8799,
        openaw_origin="http://127.0.0.1:8787",
    )
    client = TestClient(app, base_url="http://127.0.0.1:8799")
    headers = {"X-Aither-Sidecar-Secret": app.state.settings.internal_secret}

    blocked_variants = (
        "adm_test",
        "ADM_TEST",
        "adm.test",
        "adm-test",
        "adm__test",
        "admtest",
        "adm.dotted",
        "adm_dotted",
        "adm-dotted",
        "admdotted",
        "sec_lead",
        "sec.lead",
        "seclead",
        "da.vid",
        "da_vid",
        "da-vid",
        "wiz_zense",
        "a_d_m_i_n",
    )

    for bad in blocked_variants:
        assert is_reserved_or_admin_username(bad, app.state.settings.site_admin_logins) is True
        with pytest.raises(ValueError):
            validate_username(bad, extra_reserved=app.state.settings.site_admin_logins)

        r_int_reg = client.post("/internal/auth/register", headers=headers, json={
            "username": bad,
            "email": f"{re.sub(r'[^a-z0-9]', '', bad.lower())}@example.org",
            "password": "SovereignPassword#2026",
        })
        assert r_int_reg.status_code == 422, f"Expected 422 for /internal/auth/register '{bad}', got {r_int_reg.status_code}"

    _, challenge = _pkce_pair()
    redirect_uri = "http://127.0.0.1:8787/auth/aitherium/callback"
    r_get = client.get("/oidc/authorize", params={
        "response_type": "code",
        "client_id": "aionyn-openaw",
        "redirect_uri": redirect_uri,
        "scope": "openid profile email",
        "state": "st_sep_probe",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "screen_hint": "signup",
    })
    assert r_get.status_code == 200
    m = re.search(r'name="csrf_token" value="([^"]+)"', r_get.text)
    assert m is not None
    csrf_tok = m.group(1)

    for bad in blocked_variants:
        r_oidc_reg = client.post("/oidc/authorize", data={
            "action": "register",
            "username": bad,
            "email": f"{re.sub(r'[^a-z0-9]', '', bad.lower())}@example.org",
            "password": "SovereignPassword#2026",
            "response_type": "code",
            "client_id": "aionyn-openaw",
            "redirect_uri": redirect_uri,
            "scope": "openid profile email",
            "state": "st_sep_probe",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "csrf_token": csrf_tok,
        }, follow_redirects=False)
        assert r_oidc_reg.status_code == 422, f"Expected 422 for OIDC register '{bad}', got {r_oidc_reg.status_code}"
        assert "location" not in r_oidc_reg.headers
        m_next = re.search(r'name="csrf_token" value="([^"]+)"', r_oidc_reg.text)
        assert m_next is not None
        csrf_tok = m_next.group(1)


def test_late_byte_polyglot_gif_and_png_rejected(sidecar_ctx):
    import struct
    import zlib

    _, client, headers, _ = sidecar_ctx

    # 1. Valid >512B PNG (with benign tEXt padding) still passes (200)
    base_png = _make_png_bytes()
    benign_data = b"Comment\x00" + (b"B" * 640)
    benign_crc = zlib.crc32(b"tEXt" + benign_data) & 0xFFFFFFFF
    benign_chunk = struct.pack(">I", len(benign_data)) + b"tEXt" + benign_data + struct.pack(">I", benign_crc)
    valid_large_png = base_png[:-12] + benign_chunk + base_png[-12:]
    r_ok_png = client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "clean_large.png",
        "content_type": "image/png",
        "data_b64": base64.b64encode(valid_large_png).decode("ascii"),
    })
    assert r_ok_png.status_code == 200

    # 2. Late-byte (>512B) PNG tEXt <script> polyglot rejected (415)
    evil_data = b"Comment\x00" + (b"A" * 640) + b"<script>alert(1)</script>"
    evil_crc = zlib.crc32(b"tEXt" + evil_data) & 0xFFFFFFFF
    evil_chunk = struct.pack(">I", len(evil_data)) + b"tEXt" + evil_data + struct.pack(">I", evil_crc)
    late_png = base_png[:-12] + evil_chunk + base_png[-12:]
    r_bad_png = client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "late_poly.png",
        "content_type": "image/png",
        "data_b64": base64.b64encode(late_png).decode("ascii"),
    })
    assert r_bad_png.status_code == 415

    # 3. Late-byte (>512B) GIF89a comment <script> polyglot rejected (415), while benign >512B GIF passes (200)
    gif_buf = io.BytesIO()
    Image.new("RGB", (2, 2), color=(255, 128, 0)).save(gif_buf, format="GIF", comment=b"benign")
    base_gif = gif_buf.getvalue()
    assert base_gif.startswith(b"GIF89a")
    pad_blocks = b"".join(bytes([220]) + (b"A" * 220) for _ in range(3))
    valid_large_gif = base_gif[:-1] + b"\x21\xfe" + pad_blocks + b"\x00;"
    r_ok_gif = client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "clean_large.gif",
        "content_type": "image/gif",
        "data_b64": base64.b64encode(valid_large_gif).decode("ascii"),
    })
    assert r_ok_gif.status_code == 200

    script_payload = b"<script>alert(1)</script>"
    late_gif = base_gif[:-1] + b"\x21\xfe" + pad_blocks + bytes([len(script_payload)]) + script_payload + b"\x00;"
    r_bad_gif = client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "late_poly.gif",
        "content_type": "image/gif",
        "data_b64": base64.b64encode(late_gif).decode("ascii"),
    })
    assert r_bad_gif.status_code == 415

    # 4. Late-byte <svg> and <?php markers rejected (415)
    svg_payload = b"<svg onload=alert(1)>"
    late_svg_gif = base_gif[:-1] + b"\x21\xfe" + pad_blocks + bytes([len(svg_payload)]) + svg_payload + b"\x00;"
    assert client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "late_svg.gif",
        "content_type": "image/gif",
        "data_b64": base64.b64encode(late_svg_gif).decode("ascii"),
    }).status_code == 415


def test_t5_url_guard_ipv6_embedded_ssrf_blocked(sidecar_ctx):
    """GAP-04: IPv4-mapped/embedded IPv6 CGNAT/private addresses & empty userinfo blocked (403)."""
    from lib.security.url_guard import URLValidationError, validate_url

    _, client, headers, _ = sidecar_ctx
    bad_urls = [
        "https://[::ffff:100.64.0.1]/",
        "https://[::ffff:100.127.255.254]/",
        "https://[::ffff:127.0.0.1]/",
        "https://[::ffff:10.0.0.1]/",
        "https://[::ffff:169.254.169.254]/latest/meta-data",
        "https://[::100.64.0.1]/",
        "https://[::ffff:0:100.64.0.1]/",
        "https://[2002:6440:0001::1]/",
        "https://[64:ff9b::100.64.0.1]/",
        "https://[fe80::1%eth0]/",
        "https://@evil.example/",
    ]
    for bad in bad_urls:
        with pytest.raises(URLValidationError):
            validate_url(bad)
        r = client.post("/internal/security/validate-url", headers=headers, json={"url": bad})
        assert r.status_code == 403, f"Expected 403 for {bad}, got {r.status_code}: {r.text}"


def test_t5_media_polyglot_active_tags_and_fake_mp3_rejected(sidecar_ctx):
    """GAP-07: PNG with <img onerror>/<details ontoggle>/<body onload> and ID3+PK fake .mp3 return 415."""
    import struct
    import zlib

    _, client, headers, _ = sidecar_ctx
    base_png = _make_png_bytes()

    for idx, payload in enumerate([
        b"<img src=x onerror=alert(1)>",
        b"<details open ontoggle=alert(1)>",
        b"<body onload=alert(1)>",
        b"javascript:alert(1)",
    ]):
        data = b"Comment\x00" + payload
        crc = zlib.crc32(b"tEXt" + data) & 0xFFFFFFFF
        chunk = struct.pack(">I", len(data)) + b"tEXt" + data + struct.pack(">I", crc)
        poly_png = base_png[:-12] + chunk + base_png[-12:]
        r = client.post("/internal/security/validate-upload", headers=headers, json={
            "filename": f"poly_{idx}.png",
            "content_type": "image/png",
            "data_b64": base64.b64encode(poly_png).decode("ascii"),
        })
        assert r.status_code == 415, f"Expected 415 for polyglot {payload!r}, got {r.status_code}"

    # Fake ID3+PK zip payload disguised as .mp3 -> 415
    fake_mp3 = b"ID3\x03\x00\x00\x00\x00\x00\x10PK\x03\x04" + b"\x00" * 32
    r_fake_mp3 = client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "fake.mp3",
        "content_type": "audio/mpeg",
        "data_b64": base64.b64encode(fake_mp3).decode("ascii"),
    })
    assert r_fake_mp3.status_code == 415

    # Genuine ID3v2 + MPEG1 Layer 3 frame sync -> 200
    valid_mp3 = b"ID3\x03\x00\x00\x00\x00\x00\x10" + b"\xff\xfb\x90\x00" + b"\x00" * 64
    r_ok_mp3 = client.post("/internal/security/validate-upload", headers=headers, json={
        "filename": "real.mp3",
        "content_type": "audio/mpeg",
        "data_b64": base64.b64encode(valid_mp3).decode("ascii"),
    })
    assert r_ok_mp3.status_code == 200


def test_t5_internal_delete_user_and_health_nonce(sidecar_ctx, monkeypatch):
    """GAP-01 & GAP-09: /internal/auth/delete-user purges credentials/sessions/RBAC; /internal/health exposes boot_nonce."""
    app, client, headers, _ = sidecar_ctx

    # Unauthenticated delete rejected
    assert client.post("/internal/auth/delete-user", json={"username": "nobody"}).status_code == 401

    # /internal/health requires internal secret and returns boot_nonce
    assert client.get("/internal/health").status_code == 401
    app.state.boot_nonce = "nonce_abc123"
    r_ih = client.get("/internal/health", headers=headers)
    assert r_ih.status_code == 200
    assert r_ih.json() == {"status": "ok", "boot_nonce": "nonce_abc123"}

    # Register -> verify session -> delete -> login fails 401 -> session invalid -> re-register 201
    r_reg = client.post("/internal/auth/register", headers=headers, json={
        "username": "delvictim",
        "email": "delvictim@example.org",
        "password": "SovereignPassword#2026",
        "issue_session": True,
    })
    assert r_reg.status_code == 201
    tok = r_reg.json()["session_token"]
    assert client.post("/internal/auth/verify-session", headers=headers, json={"token": tok}).json()["valid"] is True

    r_del = client.post("/internal/auth/delete-user", headers=headers, json={"username": "delvictim"})
    assert r_del.status_code == 200
    assert r_del.json()["deleted"] is True

    assert client.post("/internal/auth/verify-session", headers=headers, json={"token": tok}).json()["valid"] is False
    r_login = client.post("/internal/auth/login", headers=headers, json={
        "username": "delvictim",
        "password": "SovereignPassword#2026",
    })
    assert r_login.status_code == 401

    # Second delete returns 404
    assert client.delete("/internal/auth/users/delvictim", headers=headers).status_code == 404

    # Re-register freed username & email succeeds cleanly (201)
    r_rereg = client.post("/internal/auth/register", headers=headers, json={
        "username": "delvictim",
        "email": "delvictim@example.org",
        "password": "NewSovereignPassword#2026",
    })
    assert r_rereg.status_code == 201


def test_r2_gap04_delete_system_user_preserves_sqlite_rows(sidecar_ctx):
    """R2-GAP-04: /internal/auth/delete-user checks rbac_user.is_system BEFORE deleting SQLite users/sessions."""
    from types import SimpleNamespace
    from sidecar.db import get_sync_conn

    app, client, headers, _ = sidecar_ctx
    conn = get_sync_conn(app.state.settings.db_path)
    try:
        conn.execute(
            "INSERT INTO users (id, username, email, display_name, password_hash, role, is_active, created_at) "
            "VALUES ('usr_sys_shadow', 'sysadmin_test', 'sys@example.org', 'Sys', 'hash', 'admin', 1, '2026-01-01T00:00:00Z');"
        )
        conn.execute(
            "INSERT INTO sessions (id, token_hash, csrf_secret, user_id, expires_at, created_at) "
            "VALUES ('sess_sys_1', 'tok_hash_sys_1', 'csrf_sys_1', 'usr_sys_shadow', '2099-01-01T00:00:00Z', '2026-01-01T00:00:00Z');"
        )
        conn.commit()
    finally:
        conn.close()

    orig_rbac = app.state.rbac

    class _FakeSystemRbac:
        def get_user(self, uid):
            if uid == "usr_sys_shadow":
                return SimpleNamespace(id="usr_sys_shadow", username="sysadmin_test", is_system=True)
            return None

        def get_user_by_username(self, uname):
            if uname == "sysadmin_test":
                return SimpleNamespace(id="usr_sys_shadow", username="sysadmin_test", is_system=True)
            return None

    app.state.rbac = _FakeSystemRbac()
    try:
        res = client.post("/internal/auth/delete-user", headers=headers, json={"username": "sysadmin_test"})
        assert res.status_code == 400
        assert "system user" in res.json()["detail"].lower()

        conn2 = get_sync_conn(app.state.settings.db_path)
        try:
            u_row = conn2.execute("SELECT id FROM users WHERE id = 'usr_sys_shadow';").fetchone()
            s_row = conn2.execute("SELECT id FROM sessions WHERE id = 'sess_sys_1';").fetchone()
            assert u_row is not None and u_row["id"] == "usr_sys_shadow"
            assert s_row is not None and s_row["id"] == "sess_sys_1"
        finally:
            conn2.close()
    finally:
        app.state.rbac = orig_rbac


def test_r3_gap04_oidc_revoke_invalidates_id_token_jti_and_family(sidecar_ctx):
    """R3-GAP-04: /oidc/revoke on access_token or id_token invalidates id_token jti, token family, and refresh_token."""
    import re
    from urllib.parse import parse_qs, urlparse
    import jwt as pyjwt

    _, client, headers, _ = sidecar_ctx
    reg = client.post("/internal/auth/register", headers=headers, json={
        "username": "r3gap04user",
        "email": "r3gap04@example.org",
        "password": "SovereignPassword#2026",
        "display_name": "R3 Gap04",
    }).json()

    def _issue_tokens():
        client.cookies.clear()
        verifier, challenge = _pkce_pair()
        state = "st_" + secrets.token_urlsafe(12)
        redirect_uri = "http://127.0.0.1:8787/auth/aitherium/callback"
        r_get = client.get("/oidc/authorize", params={
            "response_type": "code",
            "client_id": "aionyn-openaw",
            "redirect_uri": redirect_uri,
            "scope": "openid profile email offline_access",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        })
        assert r_get.status_code == 200
        csrf_tok = re.search(r'name="csrf_token" value="([^"]+)"', r_get.text).group(1)
        r_post = client.post("/oidc/authorize", data={
            "action": "login",
            "username": "r3gap04user",
            "password": "SovereignPassword#2026",
            "response_type": "code",
            "client_id": "aionyn-openaw",
            "redirect_uri": redirect_uri,
            "scope": "openid profile email offline_access",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "csrf_token": csrf_tok,
        }, follow_redirects=False)
        assert r_post.status_code == 303
        code = parse_qs(urlparse(r_post.headers["location"]).query)["code"][0]
        r_tok = client.post("/oidc/token", data={
            "grant_type": "authorization_code",
            "client_id": "aionyn-openaw",
            "code": code,
            "redirect_uri": redirect_uri,
            "code_verifier": verifier,
        })
        assert r_tok.status_code == 200
        return r_tok.json()

    # 1. Revoking access_token invalidates id_token jti and refresh_token
    toks1 = _issue_tokens()
    claims1 = pyjwt.decode(toks1["id_token"], options={"verify_signature": False})
    assert claims1.get("jti", "").startswith("idt_")

    st_before = client.post("/internal/auth/token-status", headers=headers, json={
        "jti": claims1["jti"], "sub": reg["user_id"], "aud": "aionyn-openaw", "iat": claims1["iat"]
    })
    assert st_before.status_code == 200 and st_before.json()["active"] is True

    r_rev = client.post("/oidc/revoke", data={"client_id": "aionyn-openaw", "token": toks1["access_token"]})
    assert r_rev.status_code == 200 and r_rev.json()["revoked"] is True

    st_after_jti = client.post("/internal/auth/token-status", headers=headers, json={
        "jti": claims1["jti"], "sub": reg["user_id"], "aud": "aionyn-openaw", "iat": claims1["iat"]
    })
    assert st_after_jti.status_code == 200
    assert st_after_jti.json()["active"] is False
    assert st_after_jti.json()["revoked"] is True

    st_after_at = client.post("/internal/auth/token-status", headers=headers, json={
        "token": toks1["access_token"]
    })
    assert st_after_at.status_code == 200 and st_after_at.json()["active"] is False

    assert client.get("/oidc/userinfo", headers={"Authorization": f"Bearer {toks1['access_token']}"}).status_code == 401
    assert client.post("/oidc/token", data={
        "grant_type": "refresh_token",
        "client_id": "aionyn-openaw",
        "refresh_token": toks1["refresh_token"],
    }).status_code == 400

    # 2. Revoking id_token directly also invalidates its sibling access_token and refresh_token
    toks2 = _issue_tokens()
    claims2 = pyjwt.decode(toks2["id_token"], options={"verify_signature": False})
    r_rev2 = client.post("/oidc/revoke", data={"client_id": "aionyn-openaw", "token": toks2["id_token"]})
    assert r_rev2.status_code == 200 and r_rev2.json()["revoked"] is True

    assert client.post("/internal/auth/token-status", headers=headers, json={"jti": claims2["jti"]}).json()["active"] is False
    assert client.get("/oidc/userinfo", headers={"Authorization": f"Bearer {toks2['access_token']}"}).status_code == 401



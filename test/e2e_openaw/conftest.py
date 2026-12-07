"""Opaque-box E2E test harness & fixtures for self-hosted Aitherium/openaw.

STRICT OPAQUE-BOX CONTRACT:
- ZERO imports from `src/` or `aither-sidecar/`.
- ZERO direct SQLite reads or writes (`openaw.sqlite` / sidecar DBs are opaque).
- All verification happens exclusively via live HTTP, RFC 6455 WebSocket, MCP JSON-RPC,
  and headless Chromium 148 CDP against `node src/local/server.js`.
"""

from __future__ import annotations

import atexit
import base64
import hashlib
import html
import io
import json
import os
import re
import secrets
import signal
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterator

import httpx
import pytest
from PIL import Image

from cdp_browser import CDPBrowser, cleanup_active_cdp_procs

REPO_ROOT = Path(__file__).resolve().parents[2]
SERVER_ENTRY = REPO_ROOT / "src" / "local" / "server.js"
SIDECAR_PYTHON = REPO_ROOT / "aither-sidecar" / ".venv" / "bin" / "python"

_READY_RE = re.compile(
    r"openAW local server listening on (https?://[^\s]+) \(sidecar: (https?://[^\s,]+), dataDir: ([^)]+)\)"
)
_WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
_CSRF_INPUT_RE = re.compile(r'name="csrf_token"\s+value="([^"]+)"')

STRONG_PASSWORD = "OpenAW-Test!2026#Secure"


# ---------------------------------------------------------------------------
# Media & Adversarial Payload Generators
# ---------------------------------------------------------------------------


def make_valid_png(width: int = 8, height: int = 8, color: tuple[int, int, int] = (32, 160, 240)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="PNG")
    return buf.getvalue()


def make_valid_jpeg(width: int = 8, height: int = 8, color: tuple[int, int, int] = (220, 90, 40)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="JPEG")
    return buf.getvalue()


def make_valid_webp(width: int = 8, height: int = 8, color: tuple[int, int, int] = (80, 200, 120)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="WEBP")
    return buf.getvalue()


def make_valid_gif(width: int = 8, height: int = 8, color: tuple[int, int, int] = (200, 200, 50)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="GIF")
    return buf.getvalue()


def make_valid_mp3(size_bytes: int = 256) -> bytes:
    # ID3v2.3 header followed by MPEG1 Layer 3 frame sync bytes
    header = b"ID3\x03\x00\x00\x00\x00\x00\x10"
    frame = b"\xff\xfb\x90\x00" + b"\x00" * max(0, size_bytes - len(header) - 4)
    return header + frame


def make_valid_mp4() -> bytes:
    # Minimal valid ISO BMFF ftyp box ('isom') + free box for Range/magic tests
    ftyp_payload = b"isom\x00\x00\x02\x00isomiso2mp41"
    ftyp = struct.pack("!I4s", 8 + len(ftyp_payload), b"ftyp") + ftyp_payload
    free_payload = b"\x00" * 64
    free_box = struct.pack("!I4s", 8 + len(free_payload), b"free") + free_payload
    return ftyp + free_box


def make_svg_xss() -> bytes:
    return b'<svg xmlns="http://www.w3.org/2000/svg" onload="window.__xss=1"><script>alert(1)</script></svg>'


def make_html_disguised_png() -> bytes:
    return b"<!doctype html><html><body><script>window.__xss=1</script></body></html>"


def make_polyglot_gif() -> bytes:
    return b"GIF89a<script>alert(1)</script>;" + make_valid_gif()[6:]


def make_mz_exe() -> bytes:
    return b"MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00" + b"\x00" * 128


# ---------------------------------------------------------------------------
# Pure-Stdlib RFC 6455 WebSocket Test Client
# ---------------------------------------------------------------------------


class RawWSClient:
    """Pure-stdlib RFC 6455 WebSocket client supporting Origin, Cookies, and fragmentation tests."""

    def __init__(
        self,
        ws_url: str,
        *,
        origin: str | None = None,
        cookie: str | None = None,
        timeout: float = 8.0,
    ) -> None:
        parsed = urllib.parse.urlparse(ws_url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or (443 if parsed.scheme == "wss" else 80)
        path = parsed.path or "/"
        if parsed.query:
            path += f"?{parsed.query}"

        self._sock = socket.create_connection((host, port), timeout=timeout)
        self._sock.settimeout(timeout)
        self._buf = bytearray()

        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        lines = [
            f"GET {path} HTTP/1.1",
            f"Host: {host}:{port}",
            "Upgrade: websocket",
            "Connection: Upgrade",
            f"Sec-WebSocket-Key: {ws_key}",
            "Sec-WebSocket-Version: 13",
        ]
        if origin is not None:
            lines.append(f"Origin: {origin}")
        if cookie:
            lines.append(f"Cookie: {cookie}")
        lines.append("")
        lines.append("")
        self._sock.sendall("\r\n".join(lines).encode("ascii"))

        raw_hdrs = self._read_until(b"\r\n\r\n")
        header_text = raw_hdrs.decode("latin-1")
        resp_lines = header_text.split("\r\n")
        status_line = resp_lines[0] if resp_lines else ""
        parts = status_line.split(" ", 2)
        self.status_code = int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else 0
        self.status_line = status_line
        if self.status_code != 101:
            self._sock.close()
            raise RuntimeError(f"WS upgrade rejected: {self.status_code} {status_line}")

        hdr_map: dict[str, str] = {}
        for line in resp_lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                hdr_map[k.strip().lower()] = v.strip()
        expected_accept = base64.b64encode(
            hashlib.sha1((ws_key + _WS_GUID).encode("ascii")).digest()
        ).decode("ascii")
        if hdr_map.get("sec-websocket-accept") != expected_accept:
            self._sock.close()
            raise RuntimeError("Invalid Sec-WebSocket-Accept")

    def _read_until(self, marker: bytes) -> bytes:
        while True:
            idx = self._buf.find(marker)
            if idx != -1:
                end = idx + len(marker)
                out = bytes(self._buf[:end])
                del self._buf[:end]
                return out
            chunk = self._sock.recv(65536)
            if not chunk:
                return bytes(self._buf)
            self._buf.extend(chunk)

    def _read_exact(self, n: int) -> bytes:
        while len(self._buf) < n:
            chunk = self._sock.recv(65536)
            if not chunk:
                raise EOFError("WebSocket closed")
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def send_frame(self, opcode: int, payload: bytes, *, fin: bool = True) -> None:
        mask_key = os.urandom(4)
        length = len(payload)
        first = (0x80 if fin else 0x00) | (opcode & 0x0F)
        header = bytearray([first])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask_key)
        masked = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))
        self._sock.sendall(bytes(header) + masked)

    def send_text(self, text: str) -> None:
        self.send_frame(0x1, text.encode("utf-8"), fin=True)

    def recv_frame(self, timeout: float | None = None) -> tuple[int, bytes]:
        if timeout is not None:
            self._sock.settimeout(timeout)
        fragments: list[bytes] = []
        first_opcode = 0x1
        while True:
            b1, b2 = self._read_exact(2)
            fin = bool(b1 & 0x80)
            opcode = b1 & 0x0F
            masked = bool(b2 & 0x80)
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]
            mask_key = self._read_exact(4) if masked else b""
            data = self._read_exact(length)
            if masked:
                data = bytes(b ^ mask_key[i % 4] for i, b in enumerate(data))
            if opcode == 0x9:  # ping -> pong
                self.send_frame(0xA, data, fin=True)
                continue
            if opcode == 0xA:
                continue
            if opcode == 0x8:
                return 0x8, data
            if opcode != 0x0:
                first_opcode = opcode
            fragments.append(data)
            if fin:
                return first_opcode, b"".join(fragments)

    def recv_text(self, timeout: float | None = None) -> str:
        opcode, data = self.recv_frame(timeout=timeout)
        if opcode == 0x8:
            code = struct.unpack("!H", data[:2])[0] if len(data) >= 2 else 1000
            raise EOFError(f"WebSocket closed with code {code}")
        return data.decode("utf-8")

    def recv_json_event(self, event_type: str | None = None, *, timeout: float = 5.0) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            remaining = max(0.1, deadline - time.monotonic())
            txt = self.recv_text(timeout=remaining)
            try:
                obj = json.loads(txt)
            except json.JSONDecodeError:
                continue
            if event_type is None or (isinstance(obj, dict) and obj.get("type") == event_type):
                return obj
        raise TimeoutError(f"Timed out waiting for WS event {event_type!r}")

    def close(self) -> None:
        try:
            self.send_frame(0x8, b"", fin=True)
        except OSError:
            pass
        try:
            self._sock.close()
        except OSError:
            pass


# ---------------------------------------------------------------------------
# Opaque-Box HTTP Client & PKCE / MCP Helpers
# ---------------------------------------------------------------------------


class OpenAWClient:
    """Cookie-jar HTTP client for opaque-box OpenAW API/auth interactions."""

    def __init__(self, base_url: str, sidecar_url: str = "") -> None:
        self.base_url = base_url.rstrip("/")
        self.sidecar_url = sidecar_url.rstrip("/")
        self.http = httpx.Client(base_url=self.base_url, follow_redirects=False, timeout=15.0)
        self.login: str | None = None
        self.password: str | None = None

    def __enter__(self) -> "OpenAWClient":
        return self

    def __exit__(self, *args: Any) -> None:
        self.close()

    def close(self) -> None:
        self.http.close()

    def session_cookie_header(self) -> str:
        val = self.http.cookies.get("oaw_s") or self.http.cookies.get("__Host-oaw_s") or ""
        if not val:
            return ""
        name = "__Host-oaw_s" if self.http.cookies.get("__Host-oaw_s") else "oaw_s"
        return f"{name}={val}"

    def _mutation_headers(
        self,
        *,
        origin: str | None = None,
        csrf: bool = True,
        extra: dict[str, str] | None = None,
    ) -> dict[str, str]:
        hdrs: dict[str, str] = {}
        if origin is not None:
            hdrs["Origin"] = origin
        else:
            hdrs["Origin"] = self.base_url
        if csrf:
            hdrs["X-Openaw-Csrf"] = "1"
        if extra:
            hdrs.update(extra)
        return hdrs

    def get(self, path: str, **kwargs: Any) -> httpx.Response:
        return self.http.get(path, **kwargs)

    def post_json(
        self,
        path: str,
        payload: Any = None,
        *,
        omit_origin: bool = False,
        omit_csrf: bool = False,
        origin_override: str | None = None,
        headers: dict[str, str] | None = None,
        **kwargs: Any,
    ) -> httpx.Response:
        hdrs = self._mutation_headers(
            origin=origin_override,
            csrf=not omit_csrf,
            extra=headers,
        )
        if omit_origin:
            hdrs.pop("Origin", None)
        return self.http.post(path, json=payload if payload is not None else {}, headers=hdrs, **kwargs)

    def put_json(
        self,
        path: str,
        payload: Any = None,
        *,
        omit_origin: bool = False,
        omit_csrf: bool = False,
        origin_override: str | None = None,
        headers: dict[str, str] | None = None,
        **kwargs: Any,
    ) -> httpx.Response:
        hdrs = self._mutation_headers(origin=origin_override, csrf=not omit_csrf, extra=headers)
        if omit_origin:
            hdrs.pop("Origin", None)
        return self.http.put(path, json=payload if payload is not None else {}, headers=hdrs, **kwargs)

    def patch_json(
        self,
        path: str,
        payload: Any = None,
        *,
        omit_origin: bool = False,
        omit_csrf: bool = False,
        origin_override: str | None = None,
        headers: dict[str, str] | None = None,
        **kwargs: Any,
    ) -> httpx.Response:
        hdrs = self._mutation_headers(origin=origin_override, csrf=not omit_csrf, extra=headers)
        if omit_origin:
            hdrs.pop("Origin", None)
        return self.http.patch(path, json=payload if payload is not None else {}, headers=hdrs, **kwargs)

    def delete(
        self,
        path: str,
        *,
        omit_origin: bool = False,
        omit_csrf: bool = False,
        origin_override: str | None = None,
        headers: dict[str, str] | None = None,
        **kwargs: Any,
    ) -> httpx.Response:
        hdrs = self._mutation_headers(origin=origin_override, csrf=not omit_csrf, extra=headers)
        if omit_origin:
            hdrs.pop("Origin", None)
        return self.http.delete(path, headers=hdrs, **kwargs)

    def upload_media(
        self,
        filename: str,
        content: bytes,
        *,
        content_type: str = "image/png",
        visibility: str = "public",
        project_slug: str | None = None,
        omit_origin: bool = False,
        omit_csrf: bool = False,
    ) -> httpx.Response:
        hdrs = self._mutation_headers(csrf=not omit_csrf)
        if omit_origin:
            hdrs.pop("Origin", None)
        data: dict[str, str] = {"visibility": visibility}
        if project_slug:
            data["project_slug"] = project_slug
        return self.http.post(
            "/api/media/upload",
            files={"file": (filename, content, content_type)},
            data=data,
            headers=hdrs,
        )

    def register_local(
        self,
        login: str,
        *,
        email: str | None = None,
        password: str = STRONG_PASSWORD,
        display_name: str | None = None,
        age18: bool = True,
        terms: bool = True,
    ) -> httpx.Response:
        resp = self.post_json(
            "/auth/local/register",
            {
                "login": login,
                "email": email or f"{login}@example.test",
                "password": password,
                "display_name": display_name or login.title(),
                "age18": age18,
                "terms": terms,
            },
        )
        if resp.status_code == 201:
            self.login = login
            self.password = password
        return resp

    def login_local(self, login: str, password: str = STRONG_PASSWORD) -> httpx.Response:
        resp = self.post_json("/auth/local/login", {"login": login, "password": password})
        if resp.status_code == 200:
            self.login = login
            self.password = password
        return resp

    def logout(self) -> httpx.Response:
        return self.http.post("/auth/logout", headers={"Origin": self.base_url})

    def register_oidc(
        self,
        username: str,
        *,
        email: str | None = None,
        password: str = STRONG_PASSWORD,
        display_name: str | None = None,
    ) -> httpx.Response:
        """Complete full OIDC PKCE S256 flow via /auth/aitherium/start -> sidecar -> /auth/aitherium/callback."""
        assert self.sidecar_url, "sidecar_url required for OIDC flow"
        start_resp = self.http.post(
            "/auth/aitherium/start",
            data={"age18": "yes", "terms": "yes", "screen_hint": "signup"},
            headers={"Origin": self.base_url},
        )
        assert start_resp.status_code == 303, f"Expected 303 from /auth/aitherium/start, got {start_resp.status_code}: {start_resp.text}"
        auth_url = start_resp.headers["location"]

        with httpx.Client(follow_redirects=False, timeout=15.0) as sidecar_http:
            get_auth = sidecar_http.get(auth_url)
            assert get_auth.status_code == 200, f"Sidecar authorize GET failed: {get_auth.status_code}"
            m = _CSRF_INPUT_RE.search(get_auth.text)
            assert m, "Missing csrf_token on sidecar /oidc/authorize HTML"
            csrf_tok = html.unescape(m.group(1))

            parsed = urllib.parse.urlparse(auth_url)
            q = dict(urllib.parse.parse_qsl(parsed.query))
            post_data = {
                "action": "register",
                "username": username,
                "email": email or f"{username}@example.test",
                "password": password,
                "display_name": display_name or username.title(),
                "csrf_token": csrf_tok,
                "client_id": q["client_id"],
                "redirect_uri": q["redirect_uri"],
                "response_type": q["response_type"],
                "scope": q["scope"],
                "state": q["state"],
                "code_challenge": q["code_challenge"],
                "code_challenge_method": q["code_challenge_method"],
                "nonce": q.get("nonce", ""),
            }
            post_auth = sidecar_http.post(
                f"{self.sidecar_url}/oidc/authorize",
                data=post_data,
                headers={"Origin": self.sidecar_url},
            )
            assert post_auth.status_code == 303, f"Sidecar authorize POST failed ({post_auth.status_code}): {post_auth.text}"
            cb_url = post_auth.headers["location"]

        cb_parsed = urllib.parse.urlparse(cb_url)
        cb_path = f"{cb_parsed.path}?{cb_parsed.query}" if cb_parsed.query else cb_parsed.path
        cb_resp = self.http.get(cb_path)
        if cb_resp.status_code == 303:
            self.login = username
            self.password = password
        return cb_resp

    def issue_oidc_access_token(
        self,
        username: str,
        *,
        email: str | None = None,
        password: str = STRONG_PASSWORD,
        display_name: str | None = None,
        scope: str = "openid profile email",
    ) -> dict[str, Any]:
        """Opaque-box PKCE S256 flow returning a real non-oaw_pat OIDC JWT access_token from sidecar."""
        assert self.sidecar_url, "sidecar_url required for OIDC token flow"
        start_resp = self.http.post(
            "/auth/aitherium/start",
            data={"age18": "yes", "terms": "yes", "screen_hint": "signup"},
            headers={"Origin": self.base_url},
        )
        assert start_resp.status_code == 303, f"Expected 303 from /auth/aitherium/start, got {start_resp.status_code}"
        auth_q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(start_resp.headers["location"]).query))
        client_id = auth_q["client_id"]
        redirect_uri = auth_q["redirect_uri"]

        verifier = secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
        state = secrets.token_urlsafe(16)

        with httpx.Client(follow_redirects=False, timeout=15.0) as sidecar_http:
            get_auth = sidecar_http.get(
                f"{self.sidecar_url}/oidc/authorize",
                params={
                    "response_type": "code",
                    "client_id": client_id,
                    "redirect_uri": redirect_uri,
                    "scope": scope,
                    "state": state,
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                },
            )
            assert get_auth.status_code == 200, f"Sidecar authorize GET failed: {get_auth.status_code}"
            m = _CSRF_INPUT_RE.search(get_auth.text)
            assert m, "Missing csrf_token on sidecar /oidc/authorize HTML"
            csrf_tok = html.unescape(m.group(1))

            post_auth = sidecar_http.post(
                f"{self.sidecar_url}/oidc/authorize",
                data={
                    "action": "register",
                    "username": username,
                    "email": email or f"{username}@example.test",
                    "password": password,
                    "display_name": display_name or username.title(),
                    "csrf_token": csrf_tok,
                    "client_id": client_id,
                    "redirect_uri": redirect_uri,
                    "response_type": "code",
                    "scope": scope,
                    "state": state,
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                },
                headers={"Origin": self.sidecar_url},
            )
            assert post_auth.status_code == 303, f"Sidecar authorize POST failed ({post_auth.status_code}): {post_auth.text}"
            cb_q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(post_auth.headers["location"]).query))
            code = cb_q["code"]

            tok_resp = sidecar_http.post(
                f"{self.sidecar_url}/oidc/token",
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "client_id": client_id,
                    "redirect_uri": redirect_uri,
                    "code_verifier": verifier,
                },
            )
            assert tok_resp.status_code == 200, f"Sidecar /oidc/token failed ({tok_resp.status_code}): {tok_resp.text}"
            return tok_resp.json()

    def create_pat(self, name: str = "e2e-pat", scopes: str = "read write") -> dict[str, Any]:
        r = self.post_json("/api/tokens", {"name": name, "scopes": scopes})
        assert r.status_code == 201, f"create_pat failed ({r.status_code}): {r.text}"
        return r.json()

    def mcp_call(
        self,
        pat: str,
        method: str,
        params: dict[str, Any] | None = None,
        *,
        msg_id: int | str = 1,
        headers: dict[str, str] | None = None,
    ) -> httpx.Response:
        hdrs = {"Authorization": f"Bearer {pat}"}
        if headers:
            hdrs.update(headers)
        body: dict[str, Any] = {"jsonrpc": "2.0", "id": msg_id, "method": method}
        if params is not None:
            body["params"] = params
        return self.http.post("/mcp", json=body, headers=hdrs)

    def connect_ws(self, channel_id: str, *, origin: str | None = None) -> RawWSClient:
        parsed = urllib.parse.urlparse(self.base_url)
        ws_scheme = "wss" if parsed.scheme == "https" else "ws"
        ws_url = f"{ws_scheme}://{parsed.netloc}/ws/channels/{channel_id}"
        return RawWSClient(
            ws_url,
            origin=origin if origin is not None else self.base_url,
            cookie=self.session_cookie_header(),
        )


# ---------------------------------------------------------------------------
# Ephemeral Server Process Manager & Signal-Safe Cleanup Registry
# ---------------------------------------------------------------------------

_CLEANUP_LOCK = threading.RLock()
_REGISTRY_LOCK = _CLEANUP_LOCK
_ACTIVE_SERVERS: list["OpenAWServer"] = []
_ACTIVE_BROWSERS: list[CDPBrowser] = []
_ACTIVE_PROCS: list[subprocess.Popen[bytes]] = []
_PREV_SIGINT_HANDLER: Any = None


def _terminate_proc(proc: subprocess.Popen[bytes] | None, *, timeout: float = 5.0) -> None:
    if proc is None or proc.poll() is not None:
        return
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except OSError:
        try:
            proc.terminate()
        except OSError:
            pass
    try:
        proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except OSError:
            try:
                proc.kill()
            except OSError:
                pass
        try:
            proc.wait(timeout=3.0)
        except Exception:
            pass
    except Exception:
        pass


def _cleanup_all_tracked() -> None:
    with _REGISTRY_LOCK:
        browsers = list(reversed(_ACTIVE_BROWSERS))
        servers = list(reversed(_ACTIVE_SERVERS))
        procs = list(reversed(_ACTIVE_PROCS))
        _ACTIVE_BROWSERS.clear()
        _ACTIVE_SERVERS.clear()
        _ACTIVE_PROCS.clear()
    for b in browsers:
        try:
            b.close()
        except Exception:
            pass
    for s in servers:
        try:
            s.stop()
        except Exception:
            pass
    for p in procs:
        try:
            _terminate_proc(p, timeout=5.0)
        except Exception:
            pass
    try:
        cleanup_active_cdp_procs()
    except Exception:
        pass


def _on_termination_signal(signum: int, frame: Any) -> None:
    _cleanup_all_tracked()
    if signum == signal.SIGINT and callable(_PREV_SIGINT_HANDLER) and _PREV_SIGINT_HANDLER is not _on_termination_signal:
        _PREV_SIGINT_HANDLER(signum, frame)
        return
    if signum == signal.SIGINT:
        raise KeyboardInterrupt
    raise SystemExit(128 + signum)


atexit.register(_cleanup_all_tracked)


def _install_signal_handlers() -> None:
    global _PREV_SIGINT_HANDLER
    try:
        signal.signal(signal.SIGTERM, _on_termination_signal)
        cur_int = signal.getsignal(signal.SIGINT)
        if cur_int is not _on_termination_signal:
            _PREV_SIGINT_HANDLER = cur_int
            signal.signal(signal.SIGINT, _on_termination_signal)
    except (ValueError, OSError):
        pass


_install_signal_handlers()


def pytest_configure(config: Any) -> None:  # noqa: ARG001
    _install_signal_handlers()


def pytest_sessionfinish(session: Any, exitstatus: int) -> None:  # noqa: ARG001
    _cleanup_all_tracked()


@dataclass
class OpenAWServer:
    base_url: str
    sidecar_url: str
    data_dir: Path
    db_path: Path
    media_dir: Path
    proc: subprocess.Popen[bytes] | None = None
    site_admin_logins: str = ""
    external: bool = False
    _log_lines: list[str] = field(default_factory=list)

    def client(self) -> OpenAWClient:
        return OpenAWClient(self.base_url, self.sidecar_url)

    def stop(self) -> None:
        with _REGISTRY_LOCK:
            if self in _ACTIVE_SERVERS:
                _ACTIVE_SERVERS.remove(self)
            proc = self.proc
            self.proc = None
            if proc is not None and proc in _ACTIVE_PROCS:
                _ACTIVE_PROCS.remove(proc)
        if self.external or proc is None:
            return
        _terminate_proc(proc, timeout=8.0)


def make_external_openaw_server(data_dir: Path) -> OpenAWServer | None:
    ext_url = os.environ.get("OPENAW_BASE_URL", "").strip().rstrip("/")
    if not ext_url:
        return None
    ext_sidecar = os.environ.get("AITHER_SIDECAR_URL", "").strip().rstrip("/")
    data_dir.mkdir(parents=True, exist_ok=True)
    return OpenAWServer(
        base_url=ext_url,
        sidecar_url=ext_sidecar,
        data_dir=data_dir,
        db_path=data_dir / "openaw.sqlite",
        media_dir=data_dir / "media",
        external=True,
    )


def _drain_lines(stream: Any, store: list[str]) -> None:
    try:
        while True:
            raw = stream.readline()
            if not raw:
                break
            store.append(raw.decode("utf-8", errors="replace"))
            if len(store) > 400:
                del store[:200]
    except Exception:
        pass


def spawn_openaw_server(
    base_dir: Path,
    *,
    site_admin_logins: str = "",
    env_overrides: dict[str, str] | None = None,
    preserve_data_dir: Path | None = None,
    timeout: float = 25.0,
) -> OpenAWServer:
    data_dir = preserve_data_dir or (base_dir / "openaw-data")
    data_dir.mkdir(parents=True, exist_ok=True)
    db_path = data_dir / "openaw.sqlite"
    media_dir = data_dir / "media"
    media_dir.mkdir(parents=True, exist_ok=True)

    env = os.environ.copy()
    env.update(
        {
            "OPENAW_HOST": "127.0.0.1",
            "OPENAW_PORT": "0",
            "AITHER_SIDECAR_PORT": "0",
            "OPENAW_DATA_DIR": str(data_dir),
            "OPENAW_DB_PATH": str(db_path),
            "MEDIA_DIR": str(media_dir),
            "AITHER_SIDECAR_PYTHON": str(SIDECAR_PYTHON),
            "SELF_HOSTED_OFFLINE": "1",
            "NOINDEX": "1",
            "SITE_ADMIN_LOGINS": site_admin_logins,
            "PYTHONDONTWRITEBYTECODE": "1",
        }
    )
    # Remove any inherited external overrides unless explicitly passed
    for k in ("OPENAW_BASE_URL", "AITHER_SIDECAR_URL", "APP_ORIGIN"):
        env.pop(k, None)
    if env_overrides:
        env.update(env_overrides)

    max_attempts = 2 if env.get("OPENAW_PORT") == "0" and env.get("AITHER_SIDECAR_PORT") == "0" else 1
    for attempt in range(max_attempts):
        with _REGISTRY_LOCK:
            proc = subprocess.Popen(
                ["node", str(SERVER_ENTRY)],
                cwd=str(REPO_ROOT),
                env=env,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                start_new_session=True,
            )
            _ACTIVE_PROCS.append(proc)
        log_lines: list[str] = []
        try:
            assert proc.stdout is not None
            assert proc.stderr is not None

            err_thread = threading.Thread(target=_drain_lines, args=(proc.stderr, log_lines), daemon=True)
            err_thread.start()

            origin = ""
            sidecar_url = ""
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                if proc.poll() is not None:
                    out_rest = proc.stdout.read().decode("utf-8", errors="replace")
                    raise RuntimeError(
                        f"openaw server exited early ({proc.returncode}):\nSTDOUT:\n{out_rest}\nSTDERR:\n{''.join(log_lines)}"
                    )
                line_bytes = proc.stdout.readline()
                if not line_bytes:
                    time.sleep(0.05)
                    continue
                line = line_bytes.decode("utf-8", errors="replace")
                log_lines.append(line)
                m = _READY_RE.search(line)
                if m:
                    origin = m.group(1).rstrip("/")
                    sidecar_url = m.group(2).rstrip("/")
                    break

            if not origin:
                raise TimeoutError(f"Timed out waiting for openaw ready line. Logs:\n{''.join(log_lines)}")

            out_thread = threading.Thread(target=_drain_lines, args=(proc.stdout, log_lines), daemon=True)
            out_thread.start()

            # Poll GET /api/config -> 200 and sidecar GET /health -> 200
            poll_deadline = time.monotonic() + 10.0
            cfg_ok = False
            sc_ok = False
            with httpx.Client(timeout=2.0) as probe:
                while time.monotonic() < poll_deadline:
                    if not cfg_ok:
                        try:
                            if probe.get(f"{origin}/api/config").status_code == 200:
                                cfg_ok = True
                        except Exception:
                            pass
                    if not sc_ok and sidecar_url:
                        try:
                            if probe.get(f"{sidecar_url}/health").status_code == 200:
                                sc_ok = True
                        except Exception:
                            pass
                    if cfg_ok and (sc_ok or not sidecar_url):
                        break
                    time.sleep(0.1)

            if not cfg_ok:
                raise RuntimeError(f"Server did not respond 200 on GET /api/config. Logs:\n{''.join(log_lines)}")
            break
        except BaseException as exc:
            with _REGISTRY_LOCK:
                if proc in _ACTIVE_PROCS:
                    _ACTIVE_PROCS.remove(proc)
            if proc.poll() is not None:
                try:
                    os.killpg(proc.pid, signal.SIGTERM)
                except OSError:
                    pass
            _terminate_proc(proc, timeout=5.0)
            if isinstance(exc, RuntimeError) and "EADDRINUSE" in str(exc) and attempt + 1 < max_attempts:
                time.sleep(0.1)
                continue
            raise

    srv = OpenAWServer(
        base_url=origin,
        sidecar_url=sidecar_url,
        data_dir=data_dir,
        db_path=db_path,
        media_dir=media_dir,
        proc=proc,
        site_admin_logins=site_admin_logins,
        external=False,
        _log_lines=log_lines,
    )
    with _CLEANUP_LOCK:
        _ACTIVE_SERVERS.append(srv)
    return srv


# ---------------------------------------------------------------------------
# Pytest Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture(scope="session")
def openaw_server(tmp_path_factory: pytest.TempPathFactory) -> Iterator[OpenAWServer]:
    ext_srv = make_external_openaw_server(tmp_path_factory.mktemp("external_target"))
    if ext_srv is not None:
        yield ext_srv
        return

    srv = spawn_openaw_server(
        tmp_path_factory.mktemp("openaw_session"),
        site_admin_logins="oaw_admin",
    )
    try:
        yield srv
    finally:
        srv.stop()


@pytest.fixture()
def openaw_isolated_server(tmp_path: Path) -> Iterator[Any]:
    """Factory fixture spawning fresh ephemeral openaw + sidecar instances with isolated RL buckets & DB."""
    spawned: list[OpenAWServer] = []

    def _factory(
        *,
        site_admin_logins: str = "",
        env_overrides: dict[str, str] | None = None,
        preserve_data_dir: Path | None = None,
    ) -> OpenAWServer:
        sub = tmp_path / f"srv_{len(spawned)}"
        srv = spawn_openaw_server(
            sub,
            site_admin_logins=site_admin_logins,
            env_overrides=env_overrides,
            preserve_data_dir=preserve_data_dir,
        )
        spawned.append(srv)
        return srv

    try:
        yield _factory
    finally:
        for srv in reversed(spawned):
            srv.stop()


@pytest.fixture(scope="session")
def session_users(openaw_server: OpenAWServer) -> Iterator[dict[str, OpenAWClient]]:
    """Pre-authenticated session users (alice, bob, eve) to avoid exhausting RL_AUTH (10/60s)."""
    suffix = secrets.token_hex(3)
    users: dict[str, OpenAWClient] = {}
    for role_name in ("alice", "bob", "eve"):
        c = openaw_server.client()
        login = f"{role_name}_{suffix}"
        r = c.register_local(login, display_name=f"{role_name.title()} E2E")
        assert r.status_code == 201, f"Failed to register session user {login}: {r.status_code} {r.text}"
        users[role_name] = c
    try:
        yield users
    finally:
        for c in users.values():
            c.close()


@pytest.fixture()
def cdp_browser(tmp_path: Path) -> Iterator[CDPBrowser]:
    browser = CDPBrowser(tmp_path / "cdp_profile")
    with _CLEANUP_LOCK:
        _ACTIVE_BROWSERS.append(browser)
    browser.start()
    try:
        yield browser
    finally:
        with _CLEANUP_LOCK:
            if browser in _ACTIVE_BROWSERS:
                _ACTIVE_BROWSERS.remove(browser)
        browser.close()


@pytest.fixture()
def cdp_browser_factory(tmp_path: Path) -> Iterator[Any]:
    browsers: list[CDPBrowser] = []

    def _make(name: str = "ctx") -> CDPBrowser:
        b = CDPBrowser(tmp_path / f"cdp_{name}_{len(browsers)}")
        with _CLEANUP_LOCK:
            _ACTIVE_BROWSERS.append(b)
        b.start()
        browsers.append(b)
        return b

    try:
        yield _make
    finally:
        for b in reversed(browsers):
            with _CLEANUP_LOCK:
                if b in _ACTIVE_BROWSERS:
                    _ACTIVE_BROWSERS.remove(b)
            b.close()


def unique_handle(prefix: str = "u") -> str:
    return f"{prefix}_{secrets.token_hex(4)}"


def unique_slug(prefix: str = "proj") -> str:
    return f"{prefix}-{secrets.token_hex(4)}"


class LazySessionUsers(dict):
    """Lazily register module-scoped session users only when first accessed."""

    def __init__(self, srv: OpenAWServer, *prefixes: str) -> None:
        super().__init__()
        self._srv = srv
        self._allowed = set(prefixes)

    def __getitem__(self, key: str) -> OpenAWClient:
        if key not in self:
            if self._allowed and key not in self._allowed:
                raise KeyError(key)
            c = self._srv.client()
            login = unique_handle(key)
            r = c.register_local(login, display_name=key.title())
            assert r.status_code == 201, f"Failed registering {login}: {r.status_code} {r.text}"
            super().__setitem__(key, c)
        return super().__getitem__(key)


def setup_isolated_users(srv: OpenAWServer, *prefixes: str) -> dict[str, OpenAWClient]:
    """Register up to 10 fresh users on an isolated server without touching shared RL_AUTH/RL_WRITE."""
    out: dict[str, OpenAWClient] = {}
    for p in prefixes:
        c = srv.client()
        login = unique_handle(p)
        r = c.register_local(login, display_name=p.title())
        assert r.status_code == 201, f"Failed registering {login}: {r.status_code} {r.text}"
        out[p] = c
    return out


def spawn_with_site_admin(
    isolated_factory: Any,
    admin_login: str,
    *,
    env_overrides: dict[str, str] | None = None,
    use_oidc: bool = False,
) -> tuple[OpenAWServer, OpenAWClient]:
    """Register admin_login before SITE_ADMIN_LOGINS locks signup, then restart with SITE_ADMIN_LOGINS=admin_login."""
    srv_boot = isolated_factory(site_admin_logins="", env_overrides=env_overrides)
    c_boot = srv_boot.client()
    try:
        if use_oidc:
            r_reg = c_boot.register_oidc(admin_login, display_name="Configured Admin")
            assert r_reg.status_code == 303, (
                f"Failed pre-registering OIDC admin {admin_login}: {r_reg.status_code} {r_reg.text}"
            )
        else:
            r_reg = c_boot.register_local(admin_login, display_name="Configured Admin")
            assert r_reg.status_code == 201, (
                f"Failed pre-registering admin {admin_login}: {r_reg.status_code} {r_reg.text}"
            )
        saved_cookie = c_boot.http.cookies.get("oaw_s")
        assert saved_cookie, "Missing oaw_s cookie after pre-registering admin"
        data_dir = srv_boot.data_dir
    finally:
        c_boot.close()
        srv_boot.stop()

    srv = isolated_factory(
        site_admin_logins=admin_login,
        env_overrides=env_overrides,
        preserve_data_dir=data_dir,
    )
    admin = srv.client()
    admin.http.cookies.set("oaw_s", saved_cookie)
    admin.login = admin_login
    admin.password = STRONG_PASSWORD
    r_me = admin.get("/api/me")
    assert r_me.status_code == 200 and r_me.json()["user"]["is_site_admin"] is True, (
        f"Failed activating site admin {admin_login}: {r_me.status_code} {r_me.text}"
    )
    if use_oidc:
        assert r_me.json()["user"]["provider"] == "aionyn", (
            f"Expected OIDC provider 'aionyn' for {admin_login}, got {r_me.json()['user']}"
        )
    return srv, admin

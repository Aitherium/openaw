"""Pure-stdlib RFC6455 Chrome DevTools Protocol (CDP) client for headless Chromium.

Zero dependency on playwright or websockets. Designed for Chromium 148+
(handles `HTTP/1.1 101 WebSocket Protocol Handshake`, fragmented frames,
ping/pong, boot-time SecurityPolicyViolation hooks, Network.loadingFailed,
Network.responseReceived, DOM.setFileInputFiles, and zero-cloud audits).
"""

from __future__ import annotations

import atexit
import base64
import hashlib
import json
import os
import re
import shutil
import signal
import socket
import struct
import subprocess
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Iterable

_WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
_DEVTOOLS_RE = re.compile(r"DevTools listening on (ws://127\.0\.0\.1:(\d+)/[^\s]+)")
_REGISTRY_LOCK = threading.RLock()
_ACTIVE_PROCS: list[subprocess.Popen[bytes]] = []


def cleanup_active_cdp_procs() -> None:
    with _REGISTRY_LOCK:
        procs = list(reversed(_ACTIVE_PROCS))
        _ACTIVE_PROCS.clear()
    for proc in procs:
        if proc.poll() is not None:
            continue
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except OSError:
            try:
                proc.terminate()
            except OSError:
                pass
        try:
            proc.wait(timeout=5.0)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except OSError:
                try:
                    proc.kill()
                except OSError:
                    pass
            try:
                proc.wait(timeout=2.0)
            except Exception:
                pass
        except Exception:
            pass


atexit.register(cleanup_active_cdp_procs)

FORBIDDEN_EXTERNAL_DOMAINS: tuple[str, ...] = (
    "challenges.cloudflare.com",
    "cloudflareinsights.com",
    "static.cloudflareinsights.com",
    "api.aitherium.com",
    "idp.aitherium.com",
    "aionyn.aitherium.com",
    "mcp.aitherium.com",
    "github.com",
    "api.github.com",
    "discord.com",
    "receipts.aitherium.com",
    "arc.aitherium.com",
    "index.aitherium.com",
    "weights.aitherium.com",
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "cdn.jsdelivr.net",
    "unpkg.com",
)


def find_chromium_binary() -> str:
    candidates = [
        "/usr/bin/chromium-browser",
        shutil.which("chromium-browser") or "",
        shutil.which("chromium") or "",
        shutil.which("google-chrome") or "",
    ]
    for c in candidates:
        if c and Path(c).is_file() and os.access(c, os.X_OK):
            return c
    raise FileNotFoundError("Headless Chromium binary not found (/usr/bin/chromium-browser)")


class _RFC6455Client:
    """Minimal RFC6455 WebSocket client over Python stdlib socket."""

    def __init__(self, ws_url: str, timeout: float = 15.0) -> None:
        parsed = urllib.parse.urlparse(ws_url)
        if parsed.scheme != "ws":
            raise ValueError(f"Expected ws:// URL, got {ws_url!r}")
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 80
        path = parsed.path or "/"
        if parsed.query:
            path += f"?{parsed.query}"

        self._sock = socket.create_connection((host, port), timeout=timeout)
        self._sock.settimeout(timeout)
        self._buf = bytearray()

        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n"
            f"\r\n"
        ).encode("ascii")
        self._sock.sendall(req)

        raw_hdrs = self._read_until(b"\r\n\r\n")
        header_text = raw_hdrs.decode("latin-1")
        lines = header_text.split("\r\n")
        status_line = lines[0] if lines else ""
        if not status_line.startswith("HTTP/1.1 101"):
            raise RuntimeError(f"WebSocket handshake failed: {status_line!r}")

        hdr_map: dict[str, str] = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                hdr_map[k.strip().lower()] = v.strip()

        expected_accept = base64.b64encode(
            hashlib.sha1((ws_key + _WS_GUID).encode("ascii")).digest()
        ).decode("ascii")
        if hdr_map.get("sec-websocket-accept") != expected_accept:
            raise RuntimeError(
                f"Invalid Sec-WebSocket-Accept: {hdr_map.get('sec-websocket-accept')!r} != {expected_accept!r}"
            )

    def settimeout(self, timeout: float) -> None:
        self._sock.settimeout(timeout)

    def close(self) -> None:
        try:
            self._send_frame(0x8, b"")
        except OSError:
            pass
        try:
            self._sock.close()
        except OSError:
            pass

    def _read_exact(self, n: int) -> bytes:
        while len(self._buf) < n:
            chunk = self._sock.recv(65536)
            if not chunk:
                raise EOFError("WebSocket connection closed unexpectedly")
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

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
                raise EOFError("WebSocket closed during HTTP upgrade handshake")
            self._buf.extend(chunk)

    def _send_frame(self, opcode: int, payload: bytes) -> None:
        mask_key = os.urandom(4)
        length = len(payload)
        header = bytearray([0x80 | (opcode & 0x0F)])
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
        self._send_frame(0x1, text.encode("utf-8"))

    def recv_text(self) -> str:
        fragments: list[bytes] = []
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
                self._send_frame(0xA, data)
                continue
            if opcode == 0xA:  # pong
                continue
            if opcode == 0x8:  # close
                raise EOFError("WebSocket peer sent close frame")

            if opcode in (0x1, 0x2, 0x0):
                fragments.append(data)
                if fin:
                    return b"".join(fragments).decode("utf-8")


_BOOT_CSP_HOOK_JS = """
(() => {
  if (!window.__openawCspHooked) {
    window.__openawCspHooked = true;
    window.__openawCspEvents = window.__openawCspEvents || [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__openawCspEvents.push({
        violatedDirective: e.violatedDirective,
        effectiveDirective: e.effectiveDirective,
        blockedURI: e.blockedURI,
        sourceFile: e.sourceFile,
        lineNumber: e.lineNumber
      });
    });
  }
})();
"""


class CDPBrowser:
    """Headless Chromium driver via pure-stdlib CDP."""

    def __init__(self, user_data_dir: Path, *, binary_path: str | None = None, timeout: float = 15.0) -> None:
        self.user_data_dir = Path(user_data_dir)
        self.user_data_dir.mkdir(parents=True, exist_ok=True)
        self.binary = binary_path or find_chromium_binary()
        self.timeout = timeout
        self._proc: subprocess.Popen[bytes] | None = None
        self._ws: _RFC6455Client | None = None
        self._debug_port: int = 0
        self._cmd_id: int = 0
        self._stderr_thread: threading.Thread | None = None
        self._stdout_thread: threading.Thread | None = None
        self._stderr_tail: list[str] = []

        self.network_requests: list[dict[str, Any]] = []
        self.network_responses: list[dict[str, Any]] = []
        self.network_failures: list[dict[str, Any]] = []
        self.http_errors: list[dict[str, Any]] = []
        self.csp_violations: list[dict[str, Any]] = []
        self.console_errors: list[dict[str, Any]] = []
        self.network_errors: list[dict[str, Any]] = []
        self.page_errors: list[dict[str, Any]] = []

    def _drain_stream(self, stream: Any, store: list[str] | None = None) -> None:
        try:
            while True:
                line = stream.readline()
                if not line:
                    break
                if store is not None:
                    store.append(line.decode("utf-8", errors="replace"))
                    if len(store) > 200:
                        del store[:100]
        except Exception:
            pass

    def start(self) -> "CDPBrowser":
        cmd = [
            self.binary,
            "--headless",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-networking",
            "--remote-debugging-port=0",
            f"--user-data-dir={self.user_data_dir}",
            "about:blank",
        ]
        with _REGISTRY_LOCK:
            self._proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                start_new_session=True,
            )
            _ACTIVE_PROCS.append(self._proc)
        try:
            assert self._proc.stdout is not None
            assert self._proc.stderr is not None

            self._stdout_thread = threading.Thread(
                target=self._drain_stream,
                args=(self._proc.stdout, None),
                daemon=True,
            )
            self._stdout_thread.start()

            deadline = time.monotonic() + 15.0
            stderr_lines: list[str] = []
            while time.monotonic() < deadline:
                if self._proc.poll() is not None:
                    rest = self._proc.stderr.read().decode("utf-8", errors="replace")
                    raise RuntimeError(
                        f"Chromium exited early ({self._proc.returncode}): {''.join(stderr_lines)}{rest}"
                    )
                line = self._proc.stderr.readline().decode("utf-8", errors="replace")
                if not line:
                    time.sleep(0.05)
                    continue
                stderr_lines.append(line)
                m = _DEVTOOLS_RE.search(line)
                if m:
                    self._debug_port = int(m.group(2))
                    break
            if not self._debug_port:
                raise TimeoutError(f"Timed out waiting for Chromium DevTools port: {''.join(stderr_lines)}")

            self._stderr_tail = stderr_lines[-50:]
            self._stderr_thread = threading.Thread(
                target=self._drain_stream,
                args=(self._proc.stderr, self._stderr_tail),
                daemon=True,
            )
            self._stderr_thread.start()

            ws_url = self._discover_page_ws_url()
            self._ws = _RFC6455Client(ws_url, timeout=self.timeout)

            for method in ("Page.enable", "Runtime.enable", "Network.enable", "Log.enable", "DOM.enable"):
                self.call(method)
            self.call("Page.addScriptToEvaluateOnNewDocument", {"source": _BOOT_CSP_HOOK_JS})
            return self
        except BaseException:
            self.close()
            raise

    def _discover_page_ws_url(self) -> str:
        list_url = f"http://127.0.0.1:{self._debug_port}/json/list"
        deadline = time.monotonic() + 10.0
        while time.monotonic() < deadline:
            try:
                with urllib.request.urlopen(list_url, timeout=3.0) as resp:
                    targets = json.loads(resp.read().decode("utf-8"))
                for t in targets:
                    if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                        return str(t["webSocketDebuggerUrl"])
            except Exception:
                pass
            time.sleep(0.1)
        raise RuntimeError(f"Could not find CDP page target at {list_url}")

    def close(self) -> None:
        if self._ws is not None:
            self._ws.close()
            self._ws = None
        if self._proc is not None:
            with _REGISTRY_LOCK:
                proc = self._proc
                self._proc = None
                if proc is not None and proc in _ACTIVE_PROCS:
                    _ACTIVE_PROCS.remove(proc)
            if proc is not None and proc.poll() is None:
                try:
                    os.killpg(proc.pid, signal.SIGTERM)
                except OSError:
                    try:
                        proc.terminate()
                    except OSError:
                        pass
                try:
                    proc.wait(timeout=5.0)
                except subprocess.TimeoutExpired:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except OSError:
                        try:
                            proc.kill()
                        except OSError:
                            pass
                    try:
                        proc.wait(timeout=2.0)
                    except Exception:
                        pass
                except Exception:
                    pass

    def reset_captures(self) -> None:
        self.network_requests.clear()
        self.network_responses.clear()
        self.network_failures.clear()
        self.http_errors.clear()
        self.csp_violations.clear()
        self.console_errors.clear()
        self.network_errors.clear()
        self.page_errors.clear()

    def _record_event(self, msg: dict[str, Any]) -> None:
        method = msg.get("method")
        params = msg.get("params") or {}
        if method == "Network.requestWillBeSent":
            req = params.get("request") or {}
            self.network_requests.append(
                {
                    "requestId": str(params.get("requestId", "")),
                    "url": str(req.get("url", "")),
                    "method": str(req.get("method", "GET")),
                    "type": str(params.get("type", "")),
                }
            )
        elif method == "Network.responseReceived":
            resp = params.get("response") or {}
            status = int(resp.get("status", 0) or 0)
            entry = {
                "requestId": str(params.get("requestId", "")),
                "url": str(resp.get("url", "")),
                "status": status,
                "statusText": str(resp.get("statusText", "")),
                "type": str(params.get("type", "")),
                "mimeType": str(resp.get("mimeType", "")),
            }
            self.network_responses.append(entry)
            if status >= 400:
                self.http_errors.append(entry)
        elif method == "Network.loadingFailed":
            self.network_failures.append(
                {
                    "requestId": str(params.get("requestId", "")),
                    "type": str(params.get("type", "")),
                    "errorText": str(params.get("errorText", "")),
                    "canceled": bool(params.get("canceled", False)),
                }
            )
        elif method == "Log.entryAdded":
            entry = params.get("entry") or {}
            if entry.get("source") == "security":
                self.csp_violations.append(entry)
            elif entry.get("source") == "network":
                self.network_errors.append(entry)
            elif entry.get("level") == "error":
                self.console_errors.append(entry)
        elif method == "Runtime.exceptionThrown":
            self.page_errors.append(params.get("exceptionDetails") or params)
        elif method == "Runtime.consoleAPICalled":
            if params.get("type") == "error":
                self.console_errors.append(params)

    def call(self, method: str, params: dict[str, Any] | None = None, *, timeout: float | None = None) -> dict[str, Any]:
        if self._ws is None:
            raise RuntimeError("CDPBrowser not started")
        self._cmd_id += 1
        cid = self._cmd_id
        payload = {"id": cid, "method": method, "params": params or {}}
        if timeout is not None:
            self._ws.settimeout(timeout)
        else:
            self._ws.settimeout(self.timeout)
        self._ws.send_text(json.dumps(payload))

        deadline = time.monotonic() + (timeout or self.timeout)
        while time.monotonic() < deadline:
            raw = self._ws.recv_text()
            msg = json.loads(raw)
            if "id" in msg and msg["id"] == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP error on {method}: {msg['error']}")
                return msg.get("result") or {}
            if "method" in msg:
                self._record_event(msg)
        raise TimeoutError(f"Timed out waiting for CDP response to {method}")

    def drain_events(self, wait_ms: int = 200) -> None:
        if self._ws is None:
            return
        deadline = time.monotonic() + (wait_ms / 1000.0)
        self._ws.settimeout(0.05)
        try:
            while time.monotonic() < deadline:
                try:
                    raw = self._ws.recv_text()
                    msg = json.loads(raw)
                    if "method" in msg:
                        self._record_event(msg)
                except (socket.timeout, TimeoutError):
                    time.sleep(0.02)
        finally:
            self._ws.settimeout(self.timeout)

    def goto(self, url: str, *, wait_ms: int = 500, reset: bool = False) -> None:
        if reset:
            self.reset_captures()
        self.call("Page.navigate", {"url": url})
        self.wait_for("document.readyState === 'complete'", timeout=10.0)
        self.eval_js(_BOOT_CSP_HOOK_JS)
        if wait_ms > 0:
            self.drain_events(wait_ms=wait_ms)

    def reload(self, *, wait_ms: int = 500) -> None:
        self.call("Page.reload", {"ignoreCache": False})
        self.wait_for("document.readyState === 'complete'", timeout=10.0)
        self.eval_js(_BOOT_CSP_HOOK_JS)
        if wait_ms > 0:
            self.drain_events(wait_ms=wait_ms)

    def eval_js(self, expression: str, *, await_promise: bool = True) -> Any:
        res = self.call(
            "Runtime.evaluate",
            {
                "expression": expression,
                "awaitPromise": await_promise,
                "returnByValue": True,
            },
        )
        if "exceptionDetails" in res:
            details = res["exceptionDetails"]
            raise RuntimeError(f"JS exception: {json.dumps(details)}")
        remote = res.get("result") or {}
        if remote.get("type") == "undefined":
            return None
        return remote.get("value")

    def wait_for(self, predicate_js: str, *, timeout: float = 8.0, poll_interval: float = 0.15) -> Any:
        deadline = time.monotonic() + timeout
        last_val = None
        while time.monotonic() < deadline:
            last_val = self.eval_js(f"Boolean({predicate_js})", await_promise=True)
            if last_val:
                return last_val
            time.sleep(poll_interval)
        raise TimeoutError(f"Timed out waiting for predicate: {predicate_js} (last={last_val!r})")

    def set_viewport(self, width: int, height: int, *, mobile: bool = False) -> None:
        self.call(
            "Emulation.setDeviceMetricsOverride",
            {
                "width": int(width),
                "height": int(height),
                "deviceScaleFactor": 1,
                "mobile": bool(mobile),
            },
        )

    def set_input(self, selector: str, value: str) -> None:
        sel_json = json.dumps(selector)
        val_json = json.dumps(value)
        ok = self.eval_js(
            f"""
            (() => {{
              const el = document.querySelector({sel_json});
              if (!el) return false;
              const tag = (el.tagName || '').toLowerCase();
              const proto = tag === 'textarea'
                ? window.HTMLTextAreaElement.prototype
                : (tag === 'select' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype);
              const desc = Object.getOwnPropertyDescriptor(proto, 'value');
              if (desc && desc.set) {{
                desc.set.call(el, {val_json});
              }} else {{
                el.value = {val_json};
              }}
              el.dispatchEvent(new Event('input', {{ bubbles: true }}));
              el.dispatchEvent(new Event('change', {{ bubbles: true }}));
              return true;
            }})()
            """
        )
        if not ok:
            raise AssertionError(f"set_input: element not found for selector {selector!r}")

    def click(self, selector: str) -> None:
        sel_json = json.dumps(selector)
        ok = self.eval_js(
            f"""
            (() => {{
              const el = document.querySelector({sel_json});
              if (!el) return false;
              el.click();
              return true;
            }})()
            """
        )
        if not ok:
            raise AssertionError(f"click: element not found for selector {selector!r}")

    def upload_file(self, selector: str, file_path: Path | str) -> None:
        resolved = str(Path(file_path).resolve())
        doc = self.call("DOM.getDocument", {"depth": -1, "pierce": True})
        root_id = int((doc.get("root") or {}).get("nodeId", 0))
        if not root_id:
            raise RuntimeError("DOM.getDocument returned no root nodeId")
        found = self.call("DOM.querySelector", {"nodeId": root_id, "selector": selector})
        node_id = int(found.get("nodeId", 0))
        if not node_id:
            raise AssertionError(f"upload_file: element not found for selector {selector!r}")
        self.call("DOM.setFileInputFiles", {"nodeId": node_id, "files": [resolved]})
        self.eval_js(
            f"""
            (() => {{
              const el = document.querySelector({json.dumps(selector)});
              if (el) el.dispatchEvent(new Event('change', {{ bubbles: true }}));
              return true;
            }})()
            """
        )

    def get_cookies_via_js(self) -> str:
        val = self.eval_js("document.cookie")
        return str(val or "")

    def get_cdp_cookies(self) -> list[dict[str, Any]]:
        res = self.call("Network.getCookies")
        return list(res.get("cookies") or [])

    def get_local_storage(self) -> dict[str, Any]:
        res = self.eval_js("Object.assign({}, window.localStorage)")
        return dict(res or {})

    def clear_browser_state(self) -> None:
        self.call("Network.clearBrowserCookies")
        try:
            self.eval_js(
                "try { window.localStorage.clear(); window.sessionStorage.clear(); } catch (e) {} true;"
            )
        except Exception:
            pass
        self.goto("about:blank", wait_ms=50, reset=True)

    @staticmethod
    def _normalize_origin(url_or_origin: str) -> str:
        raw = str(url_or_origin or "").strip()
        if not raw:
            return ""
        parsed = urllib.parse.urlsplit(raw)
        scheme = parsed.scheme.lower()
        if scheme not in ("http", "https") or not parsed.hostname:
            return ""
        host = parsed.hostname.lower().strip("[]")
        if ":" in host:
            host = f"[{host}]"
        port = parsed.port
        if port is None:
            port = 443 if scheme == "https" else 80
        return f"{scheme}://{host}:{port}"

    @classmethod
    def _is_allowed_http_url(cls, url: str, norm_allowed: set[str]) -> bool:
        parsed = urllib.parse.urlsplit(url)
        scheme = parsed.scheme.lower()
        if scheme not in ("http", "https"):
            return False
        # Reject any userinfo (e.g. http://127.0.0.1:8787@example.com/x.png)
        if parsed.username is not None or parsed.password is not None:
            return False
        host = (parsed.hostname or "").lower().strip("[]")
        if not host:
            return False
        if any(host == d or host.endswith("." + d) for d in FORBIDDEN_EXTERNAL_DOMAINS):
            return False
        if host in ("127.0.0.1", "localhost", "::1"):
            return True
        req_origin = cls._normalize_origin(url)
        return bool(req_origin and req_origin in norm_allowed)

    def get_external_requests(
        self,
        allowed_origins: Iterable[str] = (),
        allowed_prefixes: Iterable[str] = ("data:", "blob:", "about:"),
    ) -> list[dict[str, Any]]:
        norm_allowed = {o for o in (self._normalize_origin(x) for x in allowed_origins) if o}
        prefixes = tuple(str(p).lower() for p in allowed_prefixes)
        external: list[dict[str, Any]] = []
        for r in self.network_requests:
            url = str(r.get("url", "")).strip()
            parsed = urllib.parse.urlsplit(url)
            scheme = parsed.scheme.lower()
            if scheme in ("data", "about"):
                if f"{scheme}:" not in prefixes:
                    external.append(r)
                continue
            if scheme == "blob":
                if "blob:" not in prefixes:
                    external.append(r)
                    continue
                inner = url[5:]
                if inner.startswith(("http://", "https://")) and not self._is_allowed_http_url(inner, norm_allowed):
                    external.append(r)
                continue
            if not self._is_allowed_http_url(url, norm_allowed):
                external.append(r)
        return external

    def assert_no_external_requests(
        self,
        allowed_origins: Iterable[str] = (),
        allowed_prefixes: Iterable[str] = ("data:", "blob:", "about:"),
    ) -> None:
        ext = self.get_external_requests(allowed_origins=allowed_origins, allowed_prefixes=allowed_prefixes)
        assert not ext, f"External or forbidden domain requests detected: {ext}"

    def get_csp_violations(self) -> list[dict[str, Any]]:
        dom_events = self.eval_js("window.__openawCspEvents || []") or []
        return list(self.csp_violations) + list(dom_events)

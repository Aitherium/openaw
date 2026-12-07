"""Security controls, validators, thread-safe url_guard wrapper, and ASGI middlewares."""

from __future__ import annotations

import concurrent.futures
import hashlib
import hmac
import json
import os
import re
import secrets
import socket
import unicodedata
from collections.abc import Iterable
from typing import Any
from urllib.parse import urlparse

from fastapi import HTTPException, Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send


STRICT_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "font-src 'self'; "
    "connect-src 'self'; "
    "media-src 'self' blob:; "
    "frame-src 'none'; "
    "frame-ancestors 'none'; "
    "object-src 'none'; "
    "base-uri 'self'"
)

SIDECAR_SESSION_COOKIE = "aither_sidecar_s"
SIDECAR_OIDC_CSRF_COOKIE = "aither_oidc_csrf"

_USERNAME_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_RESERVED_USERNAMES = frozenset({
    "demo", "david", "wizzense", "root", "admin", "system", "public", "aither",
    "administrator", "support", "security", "api", "me", "null", "undefined", "openaw",
})

_DNS_EXECUTOR = concurrent.futures.ThreadPoolExecutor(max_workers=4, thread_name_prefix="url-guard-dns")


def parse_all_cookie_values(cookie_header: str, name: str) -> list[str]:
    if not cookie_header:
        return []
    values: list[str] = []
    for part in cookie_header.split(";"):
        part = part.strip()
        if not part or "=" not in part:
            continue
        k, v = part.split("=", 1)
        if k.strip() == name:
            val = v.strip().strip('"')
            if val:
                values.append(val)
    return values


def get_header(scope: Scope, target_name: bytes) -> str:
    target_lower = target_name.lower()
    for k, v in scope.get("headers", []):
        if k.lower() == target_lower:
            return v.decode("latin-1")
    return ""


def get_client_ip(scope: Scope) -> str:
    client = scope.get("client")
    if client and isinstance(client, (tuple, list)) and client[0]:
        return str(client[0])
    return "127.0.0.1"


def hash_ip(ip: str, secret_key: str) -> str:
    return hmac.new(secret_key.encode("utf-8"), ip.encode("utf-8"), hashlib.sha256).hexdigest()[:24]


def mint_csrf_token(secret_key: str) -> str:
    nonce = secrets.token_urlsafe(24)
    sig = hmac.new(secret_key.encode("utf-8"), nonce.encode("ascii"), hashlib.sha256).hexdigest()[:32]
    return f"{nonce}.{sig}"


def verify_csrf_token_signature(token: str, secret_key: str) -> bool:
    if not token or "." not in token:
        return False
    nonce, sig = token.split(".", 1)
    if len(nonce) < 16 or len(sig) != 32:
        return False
    expected = hmac.new(secret_key.encode("utf-8"), nonce.encode("ascii"), hashlib.sha256).hexdigest()[:32]
    return hmac.compare_digest(sig, expected)


def require_internal_secret(request: Request) -> None:
    """Enforce constant-time X-Aither-Sidecar-Secret on privileged /internal/* endpoints."""
    expected = getattr(request.app.state.settings, "internal_secret", "")
    provided = request.headers.get("x-aither-sidecar-secret", "")
    if not expected or not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=401, detail="Invalid or missing X-Aither-Sidecar-Secret")


def canonicalize_username(username: str) -> str:
    """Canonicalize username identically to openaw's aitheriumLoginHandle."""
    cleaned = (username or "").strip().lower()
    if not cleaned:
        return ""
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9_-]+", "-", cleaned))[:32].rstrip("-")


def username_variants(username: str) -> set[str]:
    cleaned = (username or "").strip().lower()
    if not cleaned:
        return set()
    canonical = canonicalize_username(cleaned)
    stripped_r = cleaned.rstrip("._-")
    stripped_l = cleaned.lstrip("._-")
    stripped_both = cleaned.strip("._-")
    variants = {cleaned, canonical, stripped_r, stripped_l, stripped_both}
    if stripped_both:
        variants.add(canonicalize_username(stripped_both))
    expanded: set[str] = set()
    for candidate in variants:
        if not candidate:
            continue
        expanded.add(candidate)
        trimmed = candidate.strip("._-")
        if trimmed:
            expanded.add(trimmed)
            expanded.add(re.sub(r"[._-]+", "-", trimmed))
            expanded.add(re.sub(r"[._-]+", "", trimmed))
        expanded.add(re.sub(r"[._-]+", "-", candidate))
        expanded.add(re.sub(r"[._-]+", "", candidate))
    return {v for v in expanded if v}


def get_configured_site_admin_logins(extra_logins: Iterable[str] | None = None) -> frozenset[str]:
    raw_items: set[str] = set()
    for env_key in ("SITE_ADMIN_LOGINS", "AITHER_SITE_ADMIN_LOGINS"):
        raw = os.environ.get(env_key, "")
        for part in raw.split(","):
            item = part.strip().lower()
            if item:
                raw_items.add(item)
    if extra_logins:
        for item in extra_logins:
            cleaned = str(item or "").strip().lower()
            if cleaned:
                raw_items.add(cleaned)
    expanded: set[str] = set(raw_items)
    for item in raw_items:
        expanded.update(username_variants(item))
    return frozenset(expanded)


def is_reserved_or_admin_username(username: str, extra_logins: Iterable[str] | None = None) -> bool:
    reserved: set[str] = set()
    for item in _RESERVED_USERNAMES:
        reserved.update(username_variants(item))
    reserved |= get_configured_site_admin_logins(extra_logins)
    return bool(username_variants(username) & reserved)


def validate_username(username: str, *, extra_reserved: Iterable[str] | None = None) -> str:
    cleaned = (username or "").strip()
    if not _USERNAME_RE.match(cleaned):
        raise ValueError(
            "Username must be 3-32 characters, start with alphanumeric, and contain only letters, digits, ., _, -"
        )
    if is_reserved_or_admin_username(cleaned, extra_reserved):
        raise ValueError(f"Username '{cleaned}' is reserved")
    return cleaned


def validate_email(email: str) -> str:
    cleaned = (email or "").strip().lower()
    if not cleaned or len(cleaned) > 254 or not _EMAIL_RE.match(cleaned):
        raise ValueError("Invalid email address")
    return cleaned


def validate_password_complexity(password: str) -> list[str]:
    errors: list[str] = []
    if not isinstance(password, str) or len(password) < 12:
        errors.append("Password must be at least 12 characters")
    if isinstance(password, str):
        if len(password) > 72 or len(password.encode("utf-8")) > 72:
            errors.append("Password must be at most 72 UTF-8 bytes")
    return errors


def verify_password_strict(password: str, password_hash: str) -> bool:
    """Reject legacy sha256:/pbkdf2: hashes; verify bcrypt ($2a$/$2b$/$2y$) only."""
    if not password or not password_hash:
        return False
    if not password_hash.startswith(("$2a$", "$2b$", "$2y$")):
        return False
    from lib.security.AitherRBAC import RBACManager

    return RBACManager.verify_password(password, password_hash)


def sanitize_plain_text(value: str, *, max_length: int = 2000) -> str:
    cleaned = unicodedata.normalize("NFC", (value or "")).replace("\x00", "").strip()
    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length]
    return cleaned


def validate_public_url(url: str, allow_http: bool = False, timeout: float = 5.0) -> Any:
    """Thread-safe SSRF URL validation reusing url_guard logic WITHOUT mutating global socket timeout."""
    from lib.security.url_guard import URLValidationError, URLVerdict, _is_private_ip

    if not url or not isinstance(url, str):
        raise URLValidationError("URL is empty or not a string", code="url_empty")

    cleaned = url.strip()
    try:
        parsed = urlparse(cleaned)
    except Exception as exc:
        raise URLValidationError(f"Failed to parse URL: {exc}", code="url_parse_error") from exc

    scheme = (parsed.scheme or "").lower()
    if scheme in {"file", "ssh", "git", "sftp", "ftp", "javascript", "data", "vbscript"}:
        raise URLValidationError(
            f"URL scheme '{scheme}' is not allowed",
            status_code=403,
            code="forbidden_scheme",
        )
    if scheme not in ("http", "https"):
        raise URLValidationError(
            f"URL scheme '{scheme}' is not supported; use http or https",
            status_code=400,
            code="unsupported_scheme",
        )
    if scheme == "http" and not allow_http:
        raise URLValidationError(
            "http is not allowed; use https",
            status_code=400,
            code="http_not_allowed",
        )
    if parsed.username or parsed.password or "@" in (parsed.netloc or "") or "\\" in (parsed.netloc or ""):
        raise URLValidationError(
            "URLs with embedded credentials are not allowed",
            status_code=403,
            code="credentials_in_url",
        )
    hostname = parsed.hostname
    if not hostname:
        raise URLValidationError("URL must contain a hostname", code="no_hostname")

    hostname_lower = hostname.lower()
    if hostname_lower in ("localhost", "127.0.0.1", "::1", "0.0.0.0") or hostname_lower.startswith("localhost."):
        raise URLValidationError(
            f"URL hostname '{hostname}' is not allowed (loopback)",
            status_code=403,
            code="loopback_hostname",
        )

    if _is_private_ip(hostname_lower):
        raise URLValidationError(
            f"URL hostname '{hostname}' is a private/reserved IP",
            status_code=403,
            code="private_destination",
        )

    def _resolve() -> list[tuple[Any, ...]]:
        return socket.getaddrinfo(hostname, None, socket.AF_UNSPEC, socket.SOCK_STREAM)

    try:
        fut = _DNS_EXECUTOR.submit(_resolve)
        addrinfo = fut.result(timeout=timeout)
    except concurrent.futures.TimeoutError as exc:
        raise URLValidationError(
            f"DNS resolution timeout for '{hostname}'",
            status_code=400,
            code="dns_timeout",
        ) from exc
    except socket.gaierror as exc:
        raise URLValidationError(
            f"DNS resolution failed for '{hostname}': {exc}",
            status_code=400,
            code="dns_resolution_failed",
        ) from exc
    except Exception as exc:
        raise URLValidationError(
            f"DNS resolution error for '{hostname}': {exc}",
            status_code=400,
            code="dns_error",
        ) from exc

    if not addrinfo:
        raise URLValidationError(
            f"Hostname '{hostname}' does not resolve to any addresses",
            status_code=400,
            code="dns_no_result",
        )
    resolved_ips = list({info[4][0] for info in addrinfo})
    private_ips = [ip for ip in resolved_ips if _is_private_ip(ip)]
    if private_ips:
        raise URLValidationError(
            f"URL hostname '{hostname}' resolves to private address(es): {private_ips}",
            status_code=403,
            code="private_destination",
        )
    return URLVerdict(ok=True, scheme=scheme, hostname=hostname, resolved_ips=resolved_ips)


_ADMIN_OVERRIDE_DISABLED = False


def disable_admin_override() -> None:
    """Permanently disable AitherInputGuard.AdminOverride."""
    global _ADMIN_OVERRIDE_DISABLED
    if _ADMIN_OVERRIDE_DISABLED:
        return
    from lib.security.AitherInputGuard import AdminOverride

    AdminOverride.verify = classmethod(lambda cls, *a, **kw: False)  # type: ignore[method-assign]
    _ADMIN_OVERRIDE_DISABLED = True


async def _send_json_error(send: Send, status: int, detail: str, extra_headers: list[tuple[bytes, bytes]] | None = None) -> None:
    body = json.dumps({"detail": detail}).encode("utf-8")
    headers: list[tuple[bytes, bytes]] = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(body)).encode("ascii")),
        (b"x-content-type-options", b"nosniff"),
        (b"x-frame-options", b"DENY"),
        (b"content-security-policy", STRICT_CSP.encode("ascii")),
    ]
    if extra_headers:
        headers.extend(extra_headers)
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": body})


def _extract_host_only(raw_host: str) -> str:
    host = raw_host.strip().lower()
    if not host:
        return ""
    if host.startswith("["):
        end = host.find("]")
        if end != -1:
            return host[1:end]
        return ""
    if ":" in host:
        host = host.split(":", 1)[0]
    return host


class HostValidationMiddleware:
    def __init__(self, app: ASGIApp, allowed_hosts: frozenset[str]) -> None:
        self.app = app
        self.allowed_hosts = allowed_hosts

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        raw_host = get_header(scope, b"host")
        host_only = _extract_host_only(raw_host)
        if not host_only or host_only not in self.allowed_hosts:
            await _send_json_error(send, 400, "Invalid Host header")
            return
        await self.app(scope, receive, send)


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")

        async def send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                existing = {k.lower() for k, _ in headers}
                if b"x-content-type-options" not in existing:
                    headers.append((b"x-content-type-options", b"nosniff"))
                if b"x-frame-options" not in existing:
                    headers.append((b"x-frame-options", b"DENY"))
                if b"referrer-policy" not in existing:
                    headers.append((b"referrer-policy", b"strict-origin-when-cross-origin"))
                if b"permissions-policy" not in existing:
                    headers.append((b"permissions-policy", b"geolocation=(), microphone=(), camera=()"))
                if b"content-security-policy" not in existing:
                    headers.append((b"content-security-policy", STRICT_CSP.encode("ascii")))
                if b"cache-control" not in existing and (
                    path.startswith("/oidc/") or path.startswith("/internal/")
                ):
                    headers.append((b"cache-control", b"no-store"))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_wrapper)


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        from lib.security.AitherSecurity import RateLimitConfig, RateLimiter

        self._api_limiter = RateLimiter(
            RateLimitConfig(requests_per_window=600, window_seconds=60, burst_allowance=50, block_duration_seconds=30)
        )
        self._health_limiter = RateLimiter(
            RateLimitConfig(requests_per_window=1200, window_seconds=60, burst_allowance=100, block_duration_seconds=10)
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        ip = get_client_ip(scope)

        if path == "/health":
            limiter, bucket_key = self._health_limiter, f"health:{ip}"
        elif path.startswith("/oidc/") or path.startswith("/internal/"):
            limiter, bucket_key = self._api_limiter, f"api:{ip}"
        else:
            await self.app(scope, receive, send)
            return

        allowed, _ = limiter.try_acquire(bucket_key)
        if not allowed:
            await _send_json_error(
                send,
                429,
                "Rate limit exceeded",
                extra_headers=[(b"retry-after", b"60")],
            )
            return

        await self.app(scope, receive, send)

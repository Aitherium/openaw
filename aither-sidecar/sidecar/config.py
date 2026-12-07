"""Fail-closed configuration and sovereign aither-core@6f1e926 environment bootstrap."""

from __future__ import annotations

import fcntl
import json
import os
import secrets
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


SIDECAR_ROOT = Path(__file__).resolve().parents[1]
_CONFIG_THREAD_LOCK = threading.Lock()
DEFAULT_ALLOWED_EXTS = (
    "png", "jpg", "jpeg", "webp", "gif",
    "mp3", "wav", "ogg",
    "mp4", "webm",
)
MAX_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MiB


def parse_site_admin_logins(*raw_values: str | None) -> frozenset[str]:
    out: set[str] = set()
    for raw in raw_values:
        if not raw:
            continue
        for part in str(raw).split(","):
            item = part.strip().lower()
            if item:
                out.add(item)
    return frozenset(out)


def _write_private_file(path: Path, content: str | bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = content.encode("utf-8") if isinstance(content, str) else content
    tmp_path = path.parent / f".{path.name}.{os.getpid()}.{secrets.token_hex(6)}.tmp"
    fd = os.open(str(tmp_path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        view = memoryview(data)
        written = 0
        while written < len(view):
            written += os.write(fd, view[written:])
        os.fsync(fd)
    except Exception:
        os.close(fd)
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    os.close(fd)
    os.chmod(tmp_path, 0o600)
    os.replace(tmp_path, path)
    os.chmod(path, 0o600)


@contextmanager
def _config_file_lock(directory: Path) -> Iterator[None]:
    """Serialize secret/key initialization across threads and processes."""
    directory.mkdir(parents=True, exist_ok=True)
    lock_path = directory / ".config.lock"
    with _CONFIG_THREAD_LOCK:
        fd = os.open(str(lock_path), os.O_CREAT | os.O_RDWR, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(fd, fcntl.LOCK_UN)
        finally:
            os.close(fd)


def _load_or_create_secrets(secrets_path: Path) -> dict[str, str]:
    required_keys = (
        "secret_key",
        "internal_secret",
        "audit_signing_key",
        "admin_password",
        "storage_key",
    )
    with _config_file_lock(secrets_path.parent):
        existing: dict[str, str] = {}
        if secrets_path.exists():
            try:
                loaded = json.loads(secrets_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    existing = {
                        str(k): str(v)
                        for k, v in loaded.items()
                        if isinstance(v, str) and v
                    }
            except Exception:
                existing = {}

        changed = False
        for k in required_keys:
            if k not in existing:
                existing[k] = secrets.token_urlsafe(32)
                changed = True

        if changed or not secrets_path.exists():
            _write_private_file(secrets_path, json.dumps(existing, indent=2) + "\n")
        else:
            os.chmod(secrets_path, 0o600)
        return existing


def _ensure_awpermit_key(key_path: Path) -> Path:
    with _config_file_lock(key_path.parent):
        if key_path.is_file() and key_path.stat().st_size > 0:
            os.chmod(key_path, 0o600)
            return key_path
        import base64

        priv = Ed25519PrivateKey.generate()
        raw = priv.private_bytes(
            serialization.Encoding.Raw,
            serialization.PrivateFormat.Raw,
            serialization.NoEncryption(),
        )
        b64_key = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
        _write_private_file(key_path, b64_key + "\n")
        return key_path


@dataclass(frozen=True)
class Settings:
    sidecar_root: Path
    vendor_dir: Path
    awstack_dir: Path
    data_dir: Path
    host: str
    port: int
    base_url: str
    openaw_origins: tuple[str, ...]
    allowed_hosts: frozenset[str]
    allowed_origins: tuple[str, ...]
    db_path: Path
    directory_db_path: Path
    rbac_db_path: Path
    rbac_meta_dir: Path
    oidc_dir: Path
    aither_library_dir: Path
    audit_chain_dir: Path
    secrets_file: Path
    awpermit_key_path: Path
    secret_key: str
    internal_secret: str
    audit_signing_key: str
    admin_password: str
    storage_key: str
    max_upload_bytes: int = MAX_UPLOAD_BYTES
    allowed_upload_exts: tuple[str, ...] = field(default=DEFAULT_ALLOWED_EXTS)
    session_ttl_seconds: int = 86400 * 7
    cookie_secure: bool = False
    site_admin_logins: frozenset[str] = field(default_factory=frozenset)


def load_settings(
    data_dir: Path | str | None = None,
    *,
    host: str | None = None,
    port: int | None = None,
    openaw_origin: str | None = None,
) -> Settings:
    resolved_data = Path(
        data_dir
        or os.environ.get("AITHER_SIDECAR_DATA_DIR")
        or (SIDECAR_ROOT / "data")
    ).resolve()
    resolved_data.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(resolved_data, 0o700)
    except OSError:
        pass

    oidc_dir = resolved_data / "oidc"
    aither_library_dir = resolved_data / "aither_library"
    audit_chain_dir = resolved_data / "audit_chain"
    rbac_meta_dir = resolved_data / "rbac_meta"
    for d in (oidc_dir, aither_library_dir, audit_chain_dir, rbac_meta_dir):
        d.mkdir(parents=True, exist_ok=True)

    resolved_host = (host or os.environ.get("AITHER_SIDECAR_HOST", "127.0.0.1")).strip() or "127.0.0.1"
    resolved_port = int(port if port is not None else os.environ.get("AITHER_SIDECAR_PORT", "8788"))
    base_url = (
        os.environ.get("AITHER_SIDECAR_BASE_URL", f"http://{resolved_host}:{resolved_port}")
        .strip()
        .rstrip("/")
    )

    primary_openaw = (
        openaw_origin
        or os.environ.get("OPENAW_APP_ORIGIN")
        or "http://127.0.0.1:8787"
    ).strip().rstrip("/")
    raw_redirect_origins = os.environ.get("AITHER_OIDC_REDIRECT_ORIGINS", "")
    parsed_openaw = urlparse(primary_openaw)
    openaw_port = parsed_openaw.port or (443 if parsed_openaw.scheme == "https" else 80)
    extra_openaw = [o.strip().rstrip("/") for o in raw_redirect_origins.split(",") if o.strip()]
    openaw_origins = tuple(
        dict.fromkeys(
            [
                primary_openaw,
                f"http://127.0.0.1:{openaw_port}",
                f"http://localhost:{openaw_port}",
                *extra_openaw,
            ]
        )
    )

    raw_hosts = os.environ.get("AITHER_ALLOWED_HOSTS", "")
    extra_hosts = {h.strip().lower() for h in raw_hosts.split(",") if h.strip()}
    allowed_hosts = frozenset({"127.0.0.1", "localhost", "testserver", resolved_host.lower()} | extra_hosts)

    default_origins = [
        f"http://127.0.0.1:{resolved_port}",
        f"http://localhost:{resolved_port}",
        "http://testserver",
        base_url,
        *openaw_origins,
    ]
    allowed_origins = tuple(dict.fromkeys(default_origins))

    secrets_file = resolved_data / ".secrets.json"
    file_secrets = _load_or_create_secrets(secrets_file)

    secret_key = (
        os.environ.get("AITHERIUM_SECRET_KEY", "").strip()
        or file_secrets["secret_key"]
    )
    internal_secret = (
        os.environ.get("AITHER_INTERNAL_SECRET", "").strip()
        or file_secrets["internal_secret"]
    )
    audit_signing_key = (
        os.environ.get("AITHER_AUDIT_SIGNING_KEY", "").strip()
        or file_secrets["audit_signing_key"]
    )
    admin_password = file_secrets["admin_password"]
    storage_key = file_secrets["storage_key"]

    awpermit_key_path = _ensure_awpermit_key(resolved_data / "awpermit_issuer.key")

    cookie_secure = (
        base_url.startswith("https://")
        or os.environ.get("AITHER_COOKIE_SECURE", "").strip().lower() in ("1", "true", "yes")
    )

    max_upload = int(os.environ.get("AITHER_MAX_UPLOAD_BYTES", str(MAX_UPLOAD_BYTES)))
    site_admin_logins = parse_site_admin_logins(
        os.environ.get("SITE_ADMIN_LOGINS"),
        os.environ.get("AITHER_SITE_ADMIN_LOGINS"),
    )

    vendor_dir = (
        Path(os.environ["AITHER_CORE_VENDOR_DIR"]).expanduser().resolve()
        if os.environ.get("AITHER_CORE_VENDOR_DIR")
        else SIDECAR_ROOT / "vendor" / "aither_core"
    )

    return Settings(
        sidecar_root=SIDECAR_ROOT,
        vendor_dir=vendor_dir,
        awstack_dir=SIDECAR_ROOT / "vendor" / "awstack",
        data_dir=resolved_data,
        host=resolved_host,
        port=resolved_port,
        base_url=base_url,
        openaw_origins=openaw_origins,
        allowed_hosts=allowed_hosts,
        allowed_origins=allowed_origins,
        db_path=resolved_data / "sidecar.db",
        directory_db_path=resolved_data / "directory.db",
        rbac_db_path=resolved_data / "rbac.db",
        rbac_meta_dir=rbac_meta_dir,
        oidc_dir=oidc_dir,
        aither_library_dir=aither_library_dir,
        audit_chain_dir=audit_chain_dir,
        secrets_file=secrets_file,
        awpermit_key_path=awpermit_key_path,
        secret_key=secret_key,
        internal_secret=internal_secret,
        audit_signing_key=audit_signing_key,
        admin_password=admin_password,
        storage_key=storage_key,
        max_upload_bytes=max_upload,
        cookie_secure=cookie_secure,
        site_admin_logins=site_admin_logins,
    )


def apply_sovereign_env(settings: Settings) -> None:
    """Export sovereign air-gap env vars and add vendored packages to sys.path BEFORE imports."""
    os.environ["AITHER_DEPLOYMENT_MODE"] = "sovereign"
    os.environ["AITHER_STANDALONE"] = "true"
    os.environ["AITHER_PHONEHOME_ENABLED"] = "false"
    os.environ["AITHER_AIR_GAP"] = "strict"
    os.environ["AITHER_RBAC_BACKEND"] = "sqlite"
    os.environ["AITHER_DIRECTORY_BACKEND"] = "sqlite"
    os.environ["AITHER_LIBRARY"] = str(settings.aither_library_dir)
    os.environ["AITHERZERO_ROOT"] = str(settings.data_dir)
    os.environ["AITHER_DIRECTORY_DB_PATH"] = str(settings.directory_db_path)
    os.environ["AITHER_AUDIT_DIR"] = str(settings.aither_library_dir)
    os.environ["AITHER_CAPABILITY_MIRROR"] = str(settings.data_dir / "capability_mirror.json")
    os.environ["AITHER_CORS_ORIGINS"] = ",".join(settings.allowed_origins)
    os.environ["AITHER_PACKS_DIR"] = str(settings.vendor_dir / "packs")
    os.environ["AITHER_UPLOAD_ALLOWED_EXTS"] = ",".join(settings.allowed_upload_exts)
    os.environ["AITHER_MAX_UPLOAD_BYTES"] = str(settings.max_upload_bytes)
    os.environ["AITHER_LICENSE_STRICT"] = "true"
    os.environ["AITHER_INTERNAL_SECRET"] = settings.internal_secret
    os.environ["AITHER_AUDIT_SIGNING_KEY"] = settings.audit_signing_key
    os.environ.pop("AITHER_ADMIN_OVERRIDE", None)

    for p in (
        str(settings.awstack_dir),
        str(settings.vendor_dir / "AitherOS"),
        str(settings.vendor_dir),
    ):
        if p not in sys.path:
            sys.path.insert(0, p)

    _redirect_aither_chronicle_logs(settings.data_dir)


def _redirect_aither_chronicle_logs(data_dir: Path) -> None:
    """Force AitherChronicle to write runtime logs under <data_dir>/logs/aither."""
    target_log_dir = (data_dir / "logs" / "aither").resolve()
    target_log_dir.mkdir(parents=True, exist_ok=True)

    import lib.agents.AitherChronicle as _chronicle

    with _chronicle._INIT_LOCK:
        _chronicle.ROOT = data_dir.resolve()
        _chronicle.LOG_DIR = target_log_dir
        _chronicle.COMBINED_LOG = target_log_dir / "aither.log"
        _chronicle.COMBINED_JSON = target_log_dir / "aither.jsonl"
        if not _chronicle._INITIALIZED:
            _chronicle._LOGGING_CONFIG = _chronicle._load_logging_config() or {}
            _chronicle._INITIALIZED = True

    with _chronicle.ChronicleLogger._shared_io_lock:
        for fh in list(_chronicle.ChronicleLogger._shared_fh_cache.values()):
            if fh is not None and not getattr(fh, "closed", True):
                try:
                    fh.close()
                except Exception:
                    pass
        _chronicle.ChronicleLogger._shared_fh_cache.clear()
        _chronicle.ChronicleLogger._shared_fh_dirs.clear()
        _chronicle.ChronicleLogger._shared_rotate_counters.clear()
        for ref in list(_chronicle._CHRONICLE_FORK_REGISTRY):
            inst = ref()
            if inst is not None:
                inst.service_log = target_log_dir / f"{inst.service.lower()}.log"

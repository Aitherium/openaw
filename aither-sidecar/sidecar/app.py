"""FastAPI application factory and CLI entrypoint for aither-sidecar."""

from __future__ import annotations

import argparse
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI

from sidecar.audit import AuditService
from sidecar.authz import init_directory_store, init_rbac
from sidecar.bridge import init_aither_bridge
from sidecar.config import Settings, apply_sovereign_env, load_settings
from sidecar.db import init_sidecar_db
from sidecar.internal_router import router as internal_router
from sidecar.oidc_router import router as oidc_router
from sidecar.security import (
    HostValidationMiddleware,
    RateLimitMiddleware,
    SecurityHeadersMiddleware,
    disable_admin_override,
)


def create_app(
    data_dir: Path | str | None = None,
    *,
    host: str | None = None,
    port: int | None = None,
    openaw_origin: str | None = None,
) -> FastAPI:
    settings: Settings = load_settings(
        data_dir,
        host=host,
        port=port,
        openaw_origin=openaw_origin,
    )
    apply_sovereign_env(settings)
    disable_admin_override()
    init_sidecar_db(settings.db_path)

    directory_store = init_directory_store(settings)
    rbac = init_rbac(settings)
    audit = AuditService(settings)
    bridge = init_aither_bridge(settings, audit)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield

    app = FastAPI(
        title="Aither Sovereign Sidecar",
        version="0.1.0",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )

    app.state.settings = settings
    app.state.boot_nonce = os.environ.get("AITHER_BOOT_NONCE", "")
    app.state.directory_store = directory_store
    app.state.rbac = rbac
    app.state.audit = audit
    app.state.bridge = bridge

    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(HostValidationMiddleware, allowed_hosts=settings.allowed_hosts)

    app.include_router(oidc_router)
    app.include_router(internal_router)

    return app


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Run Aither Sovereign Sidecar for openAW")
    parser.add_argument("--host", default=None)
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--openaw-origin", default=None)
    args = parser.parse_args(argv)

    app = create_app(
        data_dir=args.data_dir,
        host=args.host,
        port=args.port,
        openaw_origin=args.openaw_origin,
    )
    settings: Settings = app.state.settings
    uvicorn.run(
        app,
        host=settings.host,
        port=settings.port,
        log_level="warning",
        access_log=False,
    )


if __name__ == "__main__":
    main()

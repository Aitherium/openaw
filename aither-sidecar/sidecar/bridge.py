"""Sovereign bootstrap for OIDCProvider, AionynCatalog, AuthStateStore, LicenseManager, and awpermit."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any

from sidecar.config import Settings


@dataclass
class AitherBridgeContext:
    auth_state_store: Any
    session_manager: Any
    oidc_provider: Any
    aionyn_catalog: Any
    license_manager: Any
    awpermit_issuer: Any
    awpermit_verify_key: Any


def init_aither_bridge(settings: Settings, audit_service: Any) -> AitherBridgeContext:
    from awpermit import Issuer, SigningKey
    from lib.core.LicenseManager import LicenseManager
    from lib.security.aionyn_catalog import AionynCatalog, Catalog
    from lib.security.AuthSessionManager import AuthSessionManager
    from lib.security.AuthStateStore import AuthStateStore
    from lib.security.OIDCProvider import OIDCProvider

    auth_state_store = AuthStateStore(redis_url=None)
    session_manager = AuthSessionManager(idle_timeout_sec=3600, max_sessions_per_identity=5)

    oidc_provider = OIDCProvider(
        data_dir=settings.data_dir,
        base_url=settings.base_url,
        route_prefix="",
    )
    oidc_provider._store = auth_state_store

    signing_key_path = settings.oidc_dir / "signing_key.pem"
    if signing_key_path.exists():
        os.chmod(signing_key_path, 0o600)

    # Seed openAW first-party client (requires_grant=False, token_endpoint_auth_method="none", S256 PKCE)
    openaw_redirects = [f"{origin}/auth/aitherium/callback" for origin in settings.openaw_origins]
    openaw_cid = os.environ.get("AITHERIUM_OIDC_CLIENT_ID", "aionyn-openaw").strip() or "aionyn-openaw"
    oidc_provider.seed_client(
        client_id=openaw_cid,
        client_secret="",
        client_name="openAW Sovereign Workspace",
        redirect_uris=list(dict.fromkeys(openaw_redirects)),
        scopes=["openid", "profile", "email", "offline_access"],
        token_endpoint_auth_method="none",
        is_first_party=True,
        require_pkce=True,
        requires_grant=False,
    )

    # Seed 4 pillar clients for AionynCatalog integration
    pillar_clients = [
        ("aionyn-social", "Aionyn Social", "social"),
        ("wesyn-pro", "Wesyn Professional", "professional"),
        ("spaces-hub", "Aitherium Spaces", "spaces"),
        ("communities-forum", "Aitherium Communities", "communities"),
    ]
    for cid, cname, slug in pillar_clients:
        redirects = [f"{origin}/auth/callback/{slug}" for origin in settings.openaw_origins]
        oidc_provider.seed_client(
            client_id=cid,
            client_secret="",
            client_name=cname,
            redirect_uris=list(dict.fromkeys(redirects)),
            scopes=["openid", "profile", "email", "offline_access"],
            token_endpoint_auth_method="none",
            is_first_party=True,
            require_pkce=True,
            requires_grant=True,
        )

    catalog = Catalog.from_dict(
        {
            "services": {
                "vault": {
                    "name": "Aitherium Identity Vault",
                    "line": "Sovereign local identity and session custody",
                    "url": "/",
                    "price": "free",
                    "always": True,
                },
                "social": {
                    "name": "Social Stream",
                    "line": "Friends, feeds, groups, reactions, and direct messages",
                    "url": "/social",
                    "client_id": "aionyn-social",
                    "scopes": ["openid", "profile", "email", "offline_access"],
                    "price": "free",
                },
                "professional": {
                    "name": "Wesyn Pro Network",
                    "line": "Verified profiles, endorsements, and job listings",
                    "url": "/pro",
                    "client_id": "wesyn-pro",
                    "scopes": ["openid", "profile", "email", "offline_access"],
                    "price": "free",
                },
                "spaces": {
                    "name": "Personal Spaces",
                    "line": "Customizable DarkGlass spaces, media, and signed envelopes",
                    "url": "/spaces",
                    "client_id": "spaces-hub",
                    "scopes": ["openid", "profile", "email", "offline_access"],
                    "price": "free",
                },
                "communities": {
                    "name": "Communities Forum",
                    "line": "Topic communities, nested discussions, and voting",
                    "url": "/c",
                    "client_id": "communities-forum",
                    "scopes": ["openid", "profile", "email", "offline_access"],
                    "price": "free",
                },
            },
            "bundles": {
                "aither-suite": {
                    "name": "Aitherium Unified Social Suite",
                    "line": "All four sovereign social pillars",
                    "services": ["social", "professional", "spaces", "communities"],
                    "price": "free",
                }
            },
        }
    )

    def _audit_sink(action: str, *, ok: bool, actor: str, detail: dict[str, Any]) -> bool:
        try:
            audit_service.record(
                action=f"identity.aionyn.{action}" + ("" if ok else ".refused"),
                category="security",
                severity="info" if ok else "warning",
                actor_id=actor or None,
                target_type="aionyn",
                target_id=str(detail.get("service") or detail.get("bundle") or ""),
                outcome="success" if ok else "failure",
                metadata=dict(detail),
            )
            return True
        except Exception:
            return False

    aionyn_catalog = AionynCatalog(
        provider=oidc_provider,
        catalog=catalog,
        store=auth_state_store,
        audit=_audit_sink,
    )

    license_manager = LicenseManager(strict=True)
    signing_key = SigningKey.load(settings.awpermit_key_path)
    awpermit_issuer = Issuer(signing_key, iss=settings.base_url)

    return AitherBridgeContext(
        auth_state_store=auth_state_store,
        session_manager=session_manager,
        oidc_provider=oidc_provider,
        aionyn_catalog=aionyn_catalog,
        license_manager=license_manager,
        awpermit_issuer=awpermit_issuer,
        awpermit_verify_key=signing_key.public(),
    )

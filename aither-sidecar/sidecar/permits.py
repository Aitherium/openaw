"""Hardened awpermit verification wrapper (NaN/Inf/bool rejection)."""

from __future__ import annotations

import json
import math
from typing import Any, Iterable, Mapping

from awpermit import (
    CLOCK_SKEW_S,
    MAX_TTL_S,
    PERMIT_FIELDS,
    TOKEN_PREFIX,
    Denied,
    Permit,
    PermitError,
    Spend,
    Verifier,
    VerifyKey,
)
from awpermit.keys import PermitKeyError, unb64
from awpermit.spend import MemorySpend


def _reject_nonfinite(constant: str) -> Any:
    raise PermitError(f"Non-finite numeric constant {constant!r} is forbidden in permit payload")


def parse_keyset_issuers(keyset: Mapping[str, Any]) -> dict[str, list[VerifyKey]]:
    """Strictly validate an awpermit v1 keyset document and extract trusted VerifyKeys."""
    if not isinstance(keyset, Mapping):
        raise PermitError("keyset must be a JSON object")
    version = keyset.get("awpermit")
    if isinstance(version, bool) or version != 1:
        raise PermitError("keyset must declare awpermit=1")
    issuer = keyset.get("issuer")
    if not isinstance(issuer, str) or not issuer.strip():
        raise PermitError("keyset must declare a non-empty string issuer")
    raw_keys = keyset.get("keys")
    if not isinstance(raw_keys, list) or not raw_keys:
        raise PermitError("keyset must contain a non-empty keys list")

    verify_keys: list[VerifyKey] = []
    for entry in raw_keys:
        if not isinstance(entry, Mapping):
            raise PermitError("keyset key entry must be an object")
        if entry.get("alg") != "ed25519":
            raise PermitError(f"unsupported keyset key alg: {entry.get('alg')!r}")
        x_val = entry.get("x")
        if not isinstance(x_val, str) or not x_val.strip():
            raise PermitError("keyset key missing base64url public key 'x'")
        try:
            vk = VerifyKey.from_b64(x_val)
        except PermitKeyError as exc:
            raise PermitError(f"invalid keyset public key: {exc}") from exc
        if entry.get("kid") != vk.kid:
            raise PermitError("keyset kid does not match public key")
        verify_keys.append(vk)

    return {issuer: verify_keys}


def verify_permit_strict(
    token: str,
    *,
    audience: str,
    issuers: Mapping[str, Iterable[VerifyKey]],
    action: str | None = None,
    amount: int | None = None,
    currency: str | None = None,
    spend: Spend | None = None,
    now: float | None = None,
) -> Permit:
    """Verify an awpermit token with strict NaN/Inf/bool rejection before awpermit.Verifier."""
    parts = (token or "").split(".")
    if len(parts) != 3 or parts[0] != TOKEN_PREFIX:
        raise PermitError("not an awpermit token (or a different format version)")

    try:
        raw_payload = unb64(parts[1])
        body = json.loads(raw_payload, parse_constant=_reject_nonfinite)
    except PermitError:
        raise
    except Exception as exc:
        raise PermitError(f"permit payload is not valid strict JSON: {exc}") from exc

    if not isinstance(body, dict):
        raise PermitError("permit payload is not an object")

    missing = [f for f in PERMIT_FIELDS if f not in body]
    extra = sorted(set(body) - set(PERMIT_FIELDS))
    if missing:
        raise PermitError(f"permit is missing field(s): {missing}")
    if extra:
        raise PermitError(f"permit carries unknown field(s) {extra}")

    for tf in ("iat", "exp"):
        val = body[tf]
        if isinstance(val, bool) or not isinstance(val, (int, float)):
            raise PermitError(f"permit {tf!r} must be a finite number")
        if not math.isfinite(float(val)):
            raise PermitError(f"permit {tf!r} must be finite")

    verifier = Verifier(audience=audience, issuers=issuers)
    permit = verifier.verify(token, now=now)

    if not (math.isfinite(permit.iat) and math.isfinite(permit.exp)):
        raise PermitError("permit timestamps are not finite")
    if permit.exp - permit.iat > MAX_TTL_S or permit.exp <= permit.iat:
        raise PermitError("permit lifetime is invalid or exceeds MAX_TTL_S")
    if now is not None and (permit.exp < now or permit.iat > now + CLOCK_SKEW_S):
        raise PermitError("permit timestamp bounds invalid")

    if action is not None:
        permit.require(action, amount=amount, currency=currency, spend=spend)

    return permit


__all__ = [
    "Denied",
    "MemorySpend",
    "Permit",
    "PermitError",
    "Spend",
    "VerifyKey",
    "parse_keyset_issuers",
    "verify_permit_strict",
]

"""Sovereign aither-core@6f1e926 sidecar package for openAW."""

from __future__ import annotations

import os
import sys
from pathlib import Path


_SIDECAR_ROOT = Path(__file__).resolve().parents[1]
_AITHER_CORE_DIR = (
    Path(os.environ["AITHER_CORE_VENDOR_DIR"]).expanduser().resolve()
    if os.environ.get("AITHER_CORE_VENDOR_DIR")
    else _SIDECAR_ROOT / "vendor" / "aither_core"
)
for _p in (
    str(_SIDECAR_ROOT / "vendor" / "awstack"),
    str(_AITHER_CORE_DIR / "AitherOS"),
    str(_AITHER_CORE_DIR),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

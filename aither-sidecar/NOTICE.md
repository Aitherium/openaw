# Third-Party & Vendored Source Notices

## Aitherium / `aither-core` (`vendor/aither_core/` — gitignored, operator-supplied)
- **Upstream Repository:** `https://github.com/Aitherium/aither-core` (private)
- **Pinned Commit:** `6f1e926468cba0e3fdcab821a655ae67334cf0f5` (`main` @ `6f1e926`)
- **License:** Business Source License 1.1 (`BUSL-1.1`)
- **Distribution:** Intentionally excluded (`.gitignore`) from the public `AGPL-3.0` `Aitherium/openaw` repository. Operators with `Aitherium/aither-core` access supply the audited subset at `aither-sidecar/vendor/aither_core/` or point `AITHER_CORE_VENDOR_DIR` at their checkout.
- **Scope:** Audited SQLite-capable `AitherOS` Python subset (`paths.py`, `config/services.yaml`, `lib/core/*`, `lib/agents/*`, `lib/directory/*`, `lib/security/*`, `lib/utils/*`, `lib/agent_packs/*`) and `packs/core.threat-intel/.toolpack.yaml`.
- **Hardening Modification:** `AitherOS/lib/security/__init__.py` is replaced with a minimal docstring-only package marker to prevent transitive wildcard loading of legacy modules (`AitherIdentity`, `MCPSecurityMiddleware`, etc.) in self-hosted mode.

## Aitherium / `awstack` (`vendor/awstack/`)
- **Upstream Repositories:**
  - `https://github.com/Aitherium/awbac` (`Apache-2.0`)
  - `https://github.com/Aitherium/awpermit` (`Apache-2.0`)
- **License:** Apache License, Version 2.0 (`Apache-2.0`)

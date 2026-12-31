#!/usr/bin/env python3
"""Generate the Aitherium Universe catalogs for cloudflare/openaw-app from real repo manifests.

Outputs (ZERO fabricated entries):
  - public/data/mcp-catalog.json      (all 334 AitherOS mcp_*.py modules / ~2,000+ AST-extracted tools)
  - public/data/shop-catalog.json     (AitherShop canonical commerce spine from shop_catalog_seed + marketplace_catalog + product_billing)
  - public/data/bricks-catalog.json   (102 bricks + 14 guides from awkno, 123 skills from SKILL.md, 63 Forge agents from roster.yaml)
  - public/ecosystem-catalog.js       (lean boot bundle: awpack packs, 23 flagship constellation surfaces with 100% bidirectional crossLinks, aionyn, counts)
  - public/constellation-bar.js       (zero-dependency Obsidian Shadow-DOM top switcher derived from ecosystem.yaml)
"""
from __future__ import annotations

import ast
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

REPO = Path(__file__).resolve().parents[3]
APP_DIR = REPO / "cloudflare" / "openaw-app"
PUBLIC_DIR = APP_DIR / "public"
DATA_DIR = PUBLIC_DIR / "data"

AWPACK_DIR = REPO / "awpack" / "packs"
CONFIG_DIR = REPO / "AitherOS" / "config"
AIONYN_CFG = CONFIG_DIR / "aionyn_catalog.yaml"
ECOSYSTEM_YAML = CONFIG_DIR / "ecosystem.yaml"
SHOP_SEED_CFG = CONFIG_DIR / "shop_catalog_seed.yaml"
MARKETPLACE_CFG = CONFIG_DIR / "marketplace_catalog.yaml"
BILLING_CFG = CONFIG_DIR / "product_billing.yaml"
MCP_TOOLS_DIR = REPO / "AitherOS" / "apps" / "awnode" / "tools" / "mcp"
SKILLS_DIR = (
    Path(os.environ["AITHER_SKILLS_DIR"])
    if os.environ.get("AITHER_SKILLS_DIR")
    else None
)
DEFAULT_SKILL_DIRS = (
    REPO / ".claude" / "skills",
    REPO / "AitherOS" / "assets" / "skills",
    REPO / "awskills" / "skills",
)
ROSTER_YAML = (
    Path(os.environ["AITHER_ROSTER_YAML"])
    if os.environ.get("AITHER_ROSTER_YAML")
    else None
)
IDENTITIES_DIR = CONFIG_DIR / "identities"
AWKNO_PKG_DIR = REPO / "AitherOS" / "packages" / "awkno"

OUT_JS = PUBLIC_DIR / "ecosystem-catalog.js"
OUT_CONSTELLATION_BAR = PUBLIC_DIR / "constellation-bar.js"
OUT_MCP = DATA_DIR / "mcp-catalog.json"
OUT_SHOP = DATA_DIR / "shop-catalog.json"
OUT_BRICKS = DATA_DIR / "bricks-catalog.json"

_DEAD_URL_SUBSTRINGS = (
    "aitherium.com/forum",
    "aitherium.com/ecosystem",
    "shop.aitherium.com/packs",
    "wesyn.org",
    "PTnskaWc",
)

_RETIRED_MODEL_RE = (
    (
        re.compile(
            r"pooled\s+deepseek-v4(?:\.1)?-flash(?:-pool)?\s*/\s*aitherzeal[^\s,.)]*",
            re.IGNORECASE,
        ),
        "aitherzeal-35b-v3 & bonsai2.5-27b",
    ),
    (
        re.compile(r"\bdeepseek-v4(?:\.1)?-flash(?:-pool)?\b", re.IGNORECASE),
        "aither-awzeal-pool",
    ),
    (
        re.compile(r"\bDeepSeek\s+V4-Flash(?:,\s*V4-Pro(?:,\s*etc\.)?)?", re.IGNORECASE),
        "aither-awzeal-pool / cloud",
    ),
    (
        re.compile(r"\bAitherZeal\s*35B\s*v2\.2\b", re.IGNORECASE),
        "AitherZeal-35B-v3",
    ),
    (
        re.compile(r"\baitherapex-284b\b", re.IGNORECASE),
        "bonsai2.5-27b",
    ),
)

_MCP_HELPER_NAMES = frozenset({
    "main", "get_client", "get_url", "get_headers", "get_base_url",
    "health", "check_health", "format_error", "to_json", "json_response",
})

_OPERATOR_KEYWORDS = (
    "admin", "audit", "vault", "secret", "keys", "deploy", "fleet", "system",
    "daemon", "infra", "billing", "stripe", "security", "firewall", "ssh",
    "docker", "podman", "gpu", "training", "kernel", "hook", "auth_admin",
    "cert", "ca_", "pdp", "governance", "killswitch", "backup", "restore",
    "systemd", "service", "provision", "tenant", "quota", "metering",
)

_PUBLIC_KEYWORDS = (
    "search", "research", "discover", "catalog", "wiki", "news", "weather",
    "docs", "openaw", "awpack", "public", "health", "status", "help", "guide",
)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")  # noqa: UP017


def _sanitize_retired_models(text: str) -> str:
    out = str(text or "")
    for pat, repl in _RETIRED_MODEL_RE:
        out = pat.sub(repl, out)
    return out


def _clean_one_line(text: str, max_len: int = 100) -> str:
    if not text:
        return ""
    for line in str(text).splitlines():
        s = _sanitize_retired_models(" ".join(line.strip().split()))
        if s and not s.startswith(("Args:", "Returns:", "Raises:", "Example:", "---", "===")):
            if len(s) > max_len:
                return s[: max_len - 1].rstrip() + "…"
            return s
    return ""


def _infer_owner_app(token: str) -> str:
    t = token.lower()
    if any(k in t for k in ("taxdesk", "tax_", "1099", "1040", "irs")):
        return "taxdesk"
    if any(k in t for k in ("plutus", "market_mirror", "kalshi", "robinhood", "trading", "finance", "portfolio")):
        return "plutus"
    if any(k in t for k in ("deep_research", "deep-research", "awresearch", "dr_")):
        return "deep-research"
    if any(k in t for k in ("aithersearch", "search", "web_search", "osint", "shadowbroker")):
        return "aithersearch"
    if any(k in t for k in ("browser", "pilot", "awbrowse")):
        return "aitherbrowser"
    if any(k in t for k in ("awconnect", "aitherconnect", "chrome_ext", "extension")):
        return "awconnect"
    if any(k in t for k in ("eusyra", "sticker", "soundboard", "creator")):
        return "eusyra"
    if any(k in t for k in ("media_forge", "media-forge", "video", "image", "audio", "music", "avatar", "3d", "comfy", "lut", "voice", "tts", "vision", "generation")):
        return "media-forge"
    if any(k in t for k in ("canvas", "awbeads", "whiteboard", "diagram")):
        return "aithercanvas"
    if any(k in t for k in ("forge_ide", "forge-ide", "codegraph", "awgit", "codebase", "ide", "lsp", "lint", "git")):
        return "forge-ide"
    if any(k in t for k in ("prometheus", "world", "awpredict", "sim", "emergence", "lewm")):
        return "prometheus"
    if any(k in t for k in ("aitherzero", "powershell", "pwsh")):
        return "aitherzero"
    if any(k in t for k in ("mesh", "aithernet", "tunnel", "relay", "overlay", "vpn", "gobbonet")):
        return "aithermesh"
    if any(k in t for k in ("shop", "commerce", "marketplace", "store", "billing", "stripe", "checkout")):
        return "aithershop"
    if any(k in t for k in ("aionyn", "lockbox", "identity", "oidc", "sso", "vault", "auth")):
        return "aionyn"
    if any(k in t for k in ("wesyn", "space", "forum", "social", "discord", "community", "reputation")):
        return "wesyn"
    if any(k in t for k in ("awdesk", "desk", "tray", "desktop", "decision")):
        return "awdesk"
    if any(k in t for k in ("awnix", "wsl", "distro", "appliance")):
        return "awnix"
    if any(k in t for k in ("awnode", "awdk", "kvcache", "bonsai", "llama", "vllm", "gpu", "inference")):
        return "awnode"
    if any(k in t for k in ("awpack", "pack", "skill", "awskills")):
        return "awpack"
    return "aitheros"


def _infer_auth_tier(mod_stem: str) -> str:
    low = mod_stem.lower()
    if any(k in low for k in _OPERATOR_KEYWORDS):
        return "operator"
    if any(k in low for k in _PUBLIC_KEYWORDS):
        return "public"
    return "aionyn_oidc"


def _human_label(mod_stem: str) -> str:
    raw = mod_stem.removeprefix("mcp_")
    parts = [p for p in raw.split("_") if p]
    acronyms = {
        "ai", "adk", "api", "acp", "a2a", "ca", "cdp", "ci", "cli", "cpu",
        "crm", "css", "db", "dns", "doc", "docs", "gpu", "gtm", "http", "ide",
        "irs", "js", "kv", "llm", "mcp", "ml", "ocr", "oidc", "os", "osint",
        "pdf", "pdp", "qa", "rag", "rl", "rss", "sdk", "seo", "sql", "ssh",
        "sso", "tts", "ui", "url", "ux", "vm", "vpn", "wm", "wsl",
    }
    return " ".join(p.upper() if p.lower() in acronyms else p.capitalize() for p in parts) or raw


# ── 1. MCP Catalog (all 334 mcp_*.py modules) ───────────────────────────────────


def _is_mcp_tool_decorator(dec: ast.AST) -> bool:
    target = dec.func if isinstance(dec, ast.Call) else dec
    if isinstance(target, ast.Attribute) and target.attr in ("tool", "register_tool"):
        return True
    return isinstance(target, ast.Name) and target.id in ("tool", "mcp_tool", "register_tool")


def _extract_mcp_module_tools(py_path: Path) -> list[dict[str, str]]:
    try:
        src = py_path.read_text(encoding="utf-8", errors="ignore")
        tree = ast.parse(src, filename=str(py_path))
    except (OSError, SyntaxError):
        return []

    top_funcs: dict[str, str] = {}
    decorated_names: list[str] = []
    all_exports: list[str] = []
    nested_registered: dict[str, str] = {}
    dict_tool_names: dict[str, str] = {}

    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            doc = _clean_one_line(ast.get_docstring(node) or "", 100)
            top_funcs[node.name] = doc
            if any(_is_mcp_tool_decorator(d) for d in node.decorator_list):
                decorated_names.append(node.name)
            if node.name.startswith("register"):
                for sub in ast.walk(node):
                    if (
                        isinstance(sub, (ast.FunctionDef, ast.AsyncFunctionDef))
                        and sub is not node
                        and not sub.name.startswith("_")
                        and any(_is_mcp_tool_decorator(d) for d in sub.decorator_list)
                    ):
                        nested_registered[sub.name] = _clean_one_line(
                            ast.get_docstring(sub) or "", 100
                        )
        elif isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name) and t.id == "__all__" and isinstance(node.value, (ast.List, ast.Tuple)):
                    for elt in node.value.elts:
                        if isinstance(elt, ast.Constant) and isinstance(elt.value, str):
                            all_exports.append(elt.value)
                elif isinstance(t, ast.Name) and t.id in ("TOOLS", "TOOL_DEFINITIONS", "MCP_TOOLS") and isinstance(node.value, (ast.List, ast.Tuple)):
                    for elt in node.value.elts:
                        if isinstance(elt, ast.Dict):
                            kv = {}
                            for k, v in zip(elt.keys, elt.values):
                                if isinstance(k, ast.Constant) and isinstance(k.value, str) and isinstance(v, ast.Constant) and isinstance(v.value, str):
                                    kv[k.value] = v.value
                            if kv.get("name"):
                                dict_tool_names[kv["name"]] = _clean_one_line(kv.get("description", ""), 100)

    chosen: list[tuple[str, str]] = []
    seen: set[str] = set()

    def _add(name: str, summary: str) -> None:
        if not name or name.startswith(("_", "register")) or name in _MCP_HELPER_NAMES:
            return
        if name not in seen:
            seen.add(name)
            chosen.append((name, summary or f"{_human_label(py_path.stem)} tool `{name}`"))

    if decorated_names or nested_registered:
        for n in decorated_names:
            _add(n, top_funcs.get(n, ""))
        for n, d in nested_registered.items():
            _add(n, d)
    if dict_tool_names:
        for n, d in dict_tool_names.items():
            _add(n, d or top_funcs.get(n, ""))
    if not chosen and all_exports:
        for n in all_exports:
            _add(n, top_funcs.get(n, ""))
    if not chosen:
        for n, d in top_funcs.items():
            _add(n, d)

    return [{"name": n, "summary": s} for n, s in chosen]


def build_mcp_catalog() -> dict[str, Any]:
    domains: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    total_tools = 0
    if MCP_TOOLS_DIR.is_dir():
        for py_path in sorted(MCP_TOOLS_DIR.glob("mcp_*.py")):
            mod = py_path.stem
            dom_id = mod.removeprefix("mcp_")
            tools = _extract_mcp_module_tools(py_path)
            total_tools += len(tools)
            seen_ids.add(dom_id)
            domains.append({
                "id": dom_id,
                "module": mod,
                "label": _human_label(mod),
                "tool_count": len(tools),
                "auth_tier": _infer_auth_tier(mod),
                "owner_app": _infer_owner_app(mod),
                "tools": tools,
            })
    packs_dir = REPO / "AitherOS" / "lib" / "agents" / "packs"
    if packs_dir.is_dir():
        for pack_dir in sorted(p for p in packs_dir.iterdir() if p.is_dir()):
            manifest = pack_dir / ".toolpack.yaml"
            tools_py = pack_dir / "tools.py"
            if not manifest.is_file() or not tools_py.is_file():
                continue
            dom_id = pack_dir.name
            if dom_id in seen_ids:
                continue
            tools = _extract_mcp_module_tools(tools_py)
            if not tools:
                continue
            seen_ids.add(dom_id)
            total_tools += len(tools)
            is_public_pack = dom_id in ("global_law", "shadowbroker", "civic", "grantdesk")
            domains.append({
                "id": dom_id,
                "module": f"lib.agents.packs.{dom_id}",
                "label": _human_label(dom_id),
                "tool_count": len(tools),
                "auth_tier": "public" if is_public_pack else _infer_auth_tier(dom_id),
                "owner_app": "grantdesk" if dom_id in ("grantdesk", "global_law") else _infer_owner_app(dom_id),
                "tools": tools,
            })
    return {
        "generated_at": _utc_now(),
        "module_count": len(domains),
        "tool_count": total_tools,
        "domains": domains,
    }


# ── 2. AitherShop Catalog (Canonical Commerce Spine) ────────────────────────────


def build_shop_catalog() -> dict[str, Any]:
    seed = yaml.safe_load(SHOP_SEED_CFG.read_text(encoding="utf-8")) if SHOP_SEED_CFG.is_file() else {}
    mkt = yaml.safe_load(MARKETPLACE_CFG.read_text(encoding="utf-8")) if MARKETPLACE_CFG.is_file() else {}
    billing = yaml.safe_load(BILLING_CFG.read_text(encoding="utf-8")) if BILLING_CFG.is_file() else {}

    mkt_by_id: dict[str, dict[str, Any]] = {}
    for listing in (mkt.get("listings") or []):
        if isinstance(listing, dict) and listing.get("id"):
            mkt_by_id[str(listing["id"])] = listing

    billing_by_sku: dict[str, dict[str, Any]] = {}
    for prod_group in (billing.get("products") or {}).values():
        if not isinstance(prod_group, dict):
            continue
        for sku_id, sku_meta in (prod_group.get("skus") or {}).items():
            if isinstance(sku_meta, dict):
                billing_by_sku[str(sku_id)] = sku_meta

    core_ids = [str(x) for x in ((seed.get("storefront") or {}).get("core") or []) if str(x).strip()]
    core_set = set(core_ids)

    raw_categories = seed.get("categories") or {}
    cat_counts: dict[str, int] = {}
    counts_by_sale = {"free": 0, "self_serve": 0, "quote": 0}
    items: list[dict[str, Any]] = []

    for prod in (seed.get("products") or []):
        if not isinstance(prod, dict) or not prod.get("id"):
            continue
        status = str(prod.get("status") or "active").strip().lower()
        if status != "active":
            continue

        pid = str(prod["id"]).strip()
        mkt_row = (
            mkt_by_id.get(pid)
            or mkt_by_id.get(str(prod.get("marketplace_id") or ""))
            or {}
        )
        sku_ref = str(((prod.get("fulfillment") or {}).get("sku_ref")) or pid)
        bill_row = billing_by_sku.get(sku_ref) or billing_by_sku.get(pid) or {}

        # Strictly honor `sale: free | self_serve | quote` — NEVER promote quote -> self_serve.
        raw_sale = str(prod.get("sale") or "").strip().lower()
        if raw_sale in ("free", "self_serve", "quote"):
            sale = raw_sale
        else:
            p_cents_check = int(prod.get("price_cents") or 0)
            sale = "free" if p_cents_check == 0 else "quote"

        counts_by_sale[sale] = counts_by_sale.get(sale, 0) + 1

        ptype = str(prod.get("type") or mkt_row.get("kind") or "product").strip().lower()
        kind = str(mkt_row.get("kind") or ptype or "product").strip().lower()
        category = str(prod.get("category") or mkt_row.get("category") or "tools").strip().lower()
        cat_counts[category] = cat_counts.get(category, 0) + 1

        price_cents = prod.get("price_cents")
        sub_cents = prod.get("subscription_price_cents")
        mkt_pricing = mkt_row.get("pricing") if isinstance(mkt_row.get("pricing"), dict) else {}

        price_usd: float | None = None
        one_time_price_usd: float | None = None
        interval: str | None = prod.get("billing_period") or bill_row.get("interval")

        if sub_cents is not None:
            price_usd = round(float(sub_cents) / 100.0, 2)
            if price_cents is not None and float(price_cents) > 0:
                one_time_price_usd = round(float(price_cents) / 100.0, 2)
            interval = str(interval or "month")
        elif ptype == "one_time":
            if price_cents is not None:
                val = round(float(price_cents) / 100.0, 2)
                price_usd = val
                one_time_price_usd = val
            interval = "one_time"
        else:
            if price_cents is not None:
                price_usd = round(float(price_cents) / 100.0, 2)
            elif bill_row.get("price_usd") is not None:
                price_usd = round(float(bill_row["price_usd"]), 2)
            if mkt_pricing.get("one_time_cents"):
                one_time_price_usd = round(float(mkt_pricing["one_time_cents"]) / 100.0, 2)
            if sale == "free":
                price_usd = 0.0
                interval = "free"
            elif not interval and ptype == "subscription":
                interval = "month"

        entitlements_raw: list[str] = []
        for src_ent in (
            prod.get("entitlements"),
            mkt_row.get("entitlements"),
            bill_row.get("entitlements"),
        ):
            if isinstance(src_ent, list):
                entitlements_raw.extend(str(e).strip() for e in src_ent if str(e).strip())
            elif isinstance(src_ent, str) and src_ent.strip():
                entitlements_raw.append(src_ent.strip())
        if ((prod.get("fulfillment") or {}).get("kind")) == "entitlement_grant" and sku_ref:
            entitlements_raw.append(sku_ref)
        entitlements = list(dict.fromkeys(entitlements_raw))

        tags_raw: list[str] = []
        for src_t in (prod.get("tags"), mkt_row.get("tags")):
            if isinstance(src_t, list):
                tags_raw.extend(str(t).strip().lower() for t in src_t if str(t).strip())
        tags = list(dict.fromkeys(tags_raw))

        owner_agent = str(prod.get("owner_agent") or mkt_row.get("identity_ref") or "aither").strip()
        summary = _clean_one_line(str(prod.get("description") or mkt_row.get("summary") or prod.get("name") or ""), 160)

        items.append({
            "id": pid,
            "name": str(prod.get("name") or mkt_row.get("name") or pid).strip(),
            "kind": kind,
            "category": category,
            "summary": summary,
            "sale": sale,
            "in_core": pid in core_set,
            "price_usd": price_usd,
            "one_time_price_usd": one_time_price_usd,
            "interval": interval,
            "entitlements": entitlements,
            "owner_agent": owner_agent,
            "shop_url": f"/store?app={pid}",
            "openaw_app": _infer_owner_app(f"{pid} {category} {' '.join(tags)}"),
            "tags": tags,
        })

    categories = []
    for cid, count in sorted(cat_counts.items(), key=lambda kv: (-kv[1], kv[0])):
        meta = raw_categories.get(cid) if isinstance(raw_categories, dict) else {}
        meta = meta if isinstance(meta, dict) else {}
        categories.append({
            "id": cid,
            "label": str(meta.get("label") or cid.replace("_", " ").title()),
            "description": str(meta.get("description") or ""),
            "count": count,
        })

    return {
        "generated_at": _utc_now(),
        "total_active": len(items),
        "core_ids": core_ids,
        "counts_by_sale": counts_by_sale,
        "categories": categories,
        "items": items,
    }


# ── 3. Bricks, Guides, Skills & Forge Agents Catalog ────────────────────────────


def _parse_awkno_list() -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    guides: list[dict[str, str]] = []
    bricks: list[dict[str, str]] = []
    text = ""
    try:
        proc = subprocess.run(
            ["awkno", "list"],
            check=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=60,
        )
        if proc.returncode == 0:
            text = proc.stdout
    except (OSError, subprocess.SubprocessError):
        text = ""

    if not text.strip() and AWKNO_PKG_DIR.is_dir():
        env = dict(os.environ)
        prev_pp = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = (
            f"{AWKNO_PKG_DIR}{os.pathsep}{prev_pp}" if prev_pp else str(AWKNO_PKG_DIR)
        )
        try:
            proc = subprocess.run(
                [
                    sys.executable,
                    "-c",
                    (
                        "import sys; from awkno.cli import main; "
                        "sys.argv = ['awkno', 'list']; main()"
                    ),
                ],
                check=False,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=60,
                env=env,
                cwd=str(REPO),
            )
            if proc.returncode == 0:
                text = proc.stdout
        except (OSError, subprocess.SubprocessError):
            text = ""

    section = ""
    for raw_line in text.splitlines():
        line = raw_line.rstrip()
        stripped = line.strip()
        if not stripped:
            continue
        if not line.startswith(" "):
            if stripped.startswith("GUIDES"):
                section = "guides"
            elif stripped.startswith("BRICKS"):
                section = "bricks"
            else:
                section = ""
            continue
        if section in ("guides", "bricks") and line.startswith("    "):
            m = re.match(r"^\s+([A-Za-z0-9._-]+)\s{2,}(.+)$", line)
            if not m:
                continue
            item_id = m.group(1).strip()
            summary = _clean_one_line(m.group(2).strip(), 140)
            entry = {
                "id": item_id,
                "summary": summary,
                "owner_app": _infer_owner_app(f"{item_id} {summary}"),
            }
            if section == "guides":
                guides.append(entry)
            else:
                bricks.append(entry)
    return bricks, guides


def _parse_skills() -> list[dict[str, str]]:
    skills: list[dict[str, str]] = []
    seen: set[str] = set()
    skill_dirs = [SKILLS_DIR] if SKILLS_DIR is not None else list(DEFAULT_SKILL_DIRS)
    for sdir in skill_dirs:
        if not sdir.is_dir():
            continue
        for skill_md in sorted(sdir.glob("*/SKILL.md")):
            try:
                text = skill_md.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            name = skill_md.parent.name
            desc = ""
            if text.startswith("---"):
                parts = text.split("---", 2)
                if len(parts) >= 3:
                    try:
                        fm = yaml.safe_load(parts[1]) or {}
                        if isinstance(fm, dict):
                            name = str(fm.get("name") or name).strip()
                            desc = _clean_one_line(str(fm.get("description") or ""), 140)
                    except yaml.YAMLError as exc:
                        sys.stderr.write(
                            f"warn: skipping invalid skill frontmatter in {skill_md}: {exc}\n"
                        )
            if not name or name in seen:
                continue
            seen.add(name)
            if not desc:
                for ln in text.splitlines():
                    s = ln.strip()
                    if s and not s.startswith(("#", "---", "<!--")):
                        desc = _clean_one_line(s, 140)
                        break
            skills.append({
                "id": name,
                "name": name,
                "description": desc,
                "owner_app": _infer_owner_app(f"{name} {desc}"),
            })
    return skills


def _agent_owner_app(aid: str, div_key: str, summary: str) -> str:
    if aid in ("plutus", "polyanalyst", "polytrader"):
        return "plutus"
    if aid in ("iris", "vera", "hera", "love"):
        return "eusyra"
    if aid in ("prometheus",):
        return "prometheus"
    if aid in ("umbra", "argus", "lyra"):
        return "aithersearch"
    if aid in ("demiurge", "claude-code", "openclaw", "hydra", "athena"):
        return "forge-ide"
    return _infer_owner_app(f"{aid} {div_key} {summary}")


def _parse_forge_agents(shop_catalog: dict[str, Any]) -> list[dict[str, Any]]:
    mkt = (
        yaml.safe_load(MARKETPLACE_CFG.read_text(encoding="utf-8"))
        if MARKETPLACE_CFG.is_file()
        else {}
    )
    mkt_by_id = {
        str(listing["id"]): listing
        for listing in (mkt.get("listings") or [])
        if isinstance(listing, dict) and listing.get("id")
    }
    shop_by_id = {
        str(it["id"]): it for it in (shop_catalog.get("items") or []) if it.get("id")
    }

    roster_data = (
        yaml.safe_load(ROSTER_YAML.read_text(encoding="utf-8"))
        if ROSTER_YAML is not None and ROSTER_YAML.is_file()
        else {}
    )
    divisions = roster_data.get("divisions") or {}

    agents: list[dict[str, Any]] = []
    seen: set[str] = set()

    def _add_agent(aid: str, div_key: str, raw_desc: str = "") -> None:
        if not aid or aid in seen:
            return
        seen.add(aid)
        div_label = str(div_key or "specialist").replace("_", " ").title()
        sku_id = f"agent.{aid}"
        shop_item = shop_by_id.get(sku_id)
        mkt_item = mkt_by_id.get(sku_id) or {}
        name = str(
            (shop_item or {}).get("name")
            or mkt_item.get("name")
            or aid.replace("_", " ").title()
        ).strip()
        summary = _clean_one_line(
            str(
                (shop_item or {}).get("summary")
                or mkt_item.get("summary")
                or raw_desc
                or f"{div_label} specialist agent."
            ),
            140,
        )
        agents.append({
            "id": aid,
            "name": name,
            "division": div_label,
            "summary": summary,
            "owner_app": _agent_owner_app(aid, div_key, summary),
            "shop_id": sku_id if shop_item else None,
            "shop_sale": (shop_item or {}).get("sale"),
            "price_usd": (shop_item or {}).get("price_usd"),
            "shop_url": (shop_item or {}).get("shop_url") or "/store",
        })

    if divisions:
        for div_key, div_val in divisions.items():
            if not isinstance(div_val, dict):
                continue
            for agent_id in div_val.get("agents") or []:
                _add_agent(str(agent_id).strip(), str(div_key))
    elif IDENTITIES_DIR.is_dir():
        for ident_path in sorted(IDENTITIES_DIR.glob("*.yaml")):
            try:
                ident = yaml.safe_load(ident_path.read_text(encoding="utf-8")) or {}
            except (OSError, yaml.YAMLError):
                continue
            if not isinstance(ident, dict):
                continue
            aid = str(ident.get("name") or ident_path.stem).strip()
            div_key = str(ident.get("role") or ident.get("parent_id") or "specialist").strip()
            raw_desc = str(ident.get("description") or "").strip()
            _add_agent(aid, div_key, raw_desc)
    return agents


def build_bricks_catalog(shop_catalog: dict[str, Any]) -> dict[str, Any]:
    bricks, guides = _parse_awkno_list()
    skills = _parse_skills()
    agents = _parse_forge_agents(shop_catalog)
    return {
        "generated_at": _utc_now(),
        "counts": {
            "bricks": len(bricks),
            "guides": len(guides),
            "skills": len(skills),
            "agents": len(agents),
        },
        "bricks": bricks,
        "guides": guides,
        "skills": skills,
        "agents": agents,
    }


# ── 4. Packs, Aionyn & 23-Surface Flagship Constellation ──────────────────────────


def _sanitize_pack_install(pid: str, raw_install: str) -> str:
    """Normalize local monorepo pack build paths and invalid CLI snippets for public docs."""
    cleaned = raw_install.replace(
        "https://chromewebstore.google.com/detail/awconnect/peeojgjhjficedkncdejbfnacooodbak",
        "https://chromewebstore.google.com/detail/awcopilot/peeojgjhjficedkncdejbfnacooodbak",
    )
    out_lines: list[str] = []
    emitted_install = False
    for line in cleaned.splitlines():
        s = line.strip()
        if re.match(r"^adk\s+business\s+(?:init|setup)\b", s):
            out_lines.append("adk setup")
            continue
        if re.match(r"^adk\s+pack\s+(?:validate|dev|build)\b.*(?:\./)?awpack/packs/", s):
            if not emitted_install:
                out_lines.append(f"adk pack install {pid}")
                emitted_install = True
            continue
        if re.match(r"^adk\s+pack\s+install\s+", s) and (
            "awpack/packs/" in s
            or re.search(r"(?:\./dist/|/tmp/[^\s]+/)[^\s]+\.tar\.gz\b", s)
        ):
            if not emitted_install:
                out_lines.append(f"adk pack install {pid}")
                emitted_install = True
            continue
        out_lines.append(line)
    return "\n".join(out_lines).strip()


def load_packs() -> list[dict[str, Any]]:
    packs = []
    for pdir in sorted(p for p in AWPACK_DIR.iterdir() if p.is_dir()):
        manifest = pdir / "pack.yaml"
        if not manifest.is_file():
            continue
        data = yaml.safe_load(manifest.read_text(encoding="utf-8")) or {}
        pid = str(data.get("id") or pdir.name)
        tools = [str(t) for t in (data.get("tools") or [])]
        if pid == "deep-research":
            runtime_tools = [t if t.startswith("dr_") else f"dr_{t}" for t in tools]
        else:
            runtime_tools = tools
        packs.append({
            "id": pid,
            "version": str(data.get("version") or "0.1.0"),
            "status": str(data.get("status") or "preview"),
            "licence": str(data.get("licence") or "see repo"),
            "runtime": str(data.get("runtime") or "awdk"),
            "summary": " ".join(str(data.get("summary") or "").split()),
            "install": _sanitize_pack_install(pid, str(data.get("install") or "").strip()),
            "tools": runtime_tools,
            "docsUrl": f"https://github.com/Aitherium/awpack/tree/main/packs/{pid}",
            "shelfUrl": "https://aitherium.github.io/awpack/",
        })
    return packs


def load_aionyn() -> dict[str, Any]:
    raw = yaml.safe_load(AIONYN_CFG.read_text(encoding="utf-8")) or {}
    services = []
    live_ids: set[str] = set()
    for sid, svc in (raw.get("services") or {}).items():
        url = str(svc.get("url") or "")
        if any(dead in url for dead in _DEAD_URL_SUBSTRINGS):
            continue
        sid_str = str(sid)
        live_ids.add(sid_str)
        entry: dict[str, Any] = {
            "id": sid_str,
            "name": str(svc.get("name") or sid),
            "line": str(svc.get("line") or ""),
            "url": url,
            "price": str(svc.get("price") or "free"),
            "always": bool(svc.get("always", False)),
        }
        for src_k, dst_k in (
            ("repo_url", "repoUrl"),
            ("license", "license"),
            ("project_url", "projectUrl"),
            ("space_url", "spaceUrl"),
            ("discord_guild_id", "discordGuildId"),
            ("discord_channel_id", "discordChannelId"),
            ("discord_channel_url", "discordChannelUrl"),
            ("discord_invite_url", "discordInviteUrl"),
        ):
            if svc.get(src_k):
                entry[dst_k] = str(svc[src_k])
        services.append(entry)
    bundles = []
    for bid, b in (raw.get("bundles") or {}).items():
        bundles.append({
            "id": str(bid),
            "name": str(b.get("name") or bid),
            "line": str(b.get("line") or ""),
            "services": [str(x) for x in (b.get("services") or []) if str(x) in live_ids],
            "price": str(b.get("price") or "free"),
        })
    return {"services": services, "bundles": bundles}


def load_constellation_discord() -> list[dict[str, Any]]:
    """Load the official Aitherium Constellation Discord Network from ecosystem.yaml."""
    defaults = [
        {
            "id": "aitherium",
            "name": "Aitherium Collective",
            "tagline": "Main Aitherium ecosystem community, announcements, and AitherOS builder guild.",
            "url": "https://aitherium.com/",
            "projectUrl": "https://www.openaw.org/p/aitherium",
            "spaceUrl": "https://www.openaw.org/s/aitherium",
            "aitherSpaceUrl": "https://aitherium.com/spaces/view/?h=aither",
            "discordGuildId": "1470279244113510466",
            "discordChannelId": "1470279245006766205",
            "discordChannelUrl": "https://discord.com/channels/1470279244113510466/1470279245006766205",
            "discordInviteUrl": "https://discord.gg/xMv9hHKkkh",
        },
        {
            "id": "openaw",
            "name": "openAW",
            "tagline": "Open Access World — open-source project hub, MCP directory, Deep Research, and communities (AGPL-3.0).",
            "url": "https://www.openaw.org/",
            "repoUrl": "https://github.com/Aitherium/openaw",
            "license": "AGPL-3.0",
            "projectUrl": "https://www.openaw.org/p/openaw",
            "spaceUrl": "https://www.openaw.org/s/openaw",
            "aitherSpaceUrl": "https://aitherium.com/spaces/view/?h=openaw",
            "discordGuildId": "1572092290275614751",
            "discordChannelId": "1572092290816549067",
            "discordChannelUrl": "https://discord.com/channels/1572092290275614751/1572092290816549067",
            "discordInviteUrl": "https://discord.gg/jQBzFWsbPG",
        },
        {
            "id": "aionyn",
            "name": "Aionyn",
            "tagline": "One sovereign Aitherium OIDC identity, free Lockbox vault, and Aither Spaces.",
            "url": "https://aionyn.com/",
            "repoUrl": "https://github.com/Aitherium/aionyn",
            "projectUrl": "https://www.openaw.org/p/aionyn",
            "spaceUrl": "https://www.openaw.org/s/aionyn",
            "aitherSpaceUrl": "https://aitherium.com/spaces/view/?h=aionyn",
            "discordGuildId": "1572098096093995028",
            "discordChannelId": "1572098097100755096",
            "discordChannelUrl": "https://discord.com/channels/1572098096093995028/1572098097100755096",
            "discordInviteUrl": "https://discord.gg/yqrNGtm2jG",
        },
        {
            "id": "wesyn",
            "name": "Wesyn",
            "tagline": (
                "The open library — curated knowledge, guides, skills, "
                "blueprints, and community packs."
            ),
            "url": "https://wesyn.aitherium.com/",
            "repoUrl": "https://github.com/Aitherium/wesyn",
            "projectUrl": "https://www.openaw.org/p/wesyn",
            "spaceUrl": "https://www.openaw.org/s/wesyn",
            "aitherSpaceUrl": "https://aitherium.com/spaces/view/?h=wesyn",
            "discordGuildId": "1572094533145985105",
            "discordChannelId": "1572094533934522451",
            "discordChannelUrl": "https://discord.com/channels/1572094533145985105/1572094533934522451",
            "discordInviteUrl": "https://discord.gg/3SWYFzzBz4",
        },
        {
            "id": "eusyra",
            "name": "Eusyra",
            "tagline": (
                "Creator studio & media platform — AI video, Media Forge, "
                "DarkMatter 3D films, and watch pages."
            ),
            "url": "https://eusyra.com/",
            "projectUrl": "https://www.openaw.org/p/eusyra",
            "spaceUrl": "https://www.openaw.org/s/eusyra",
            "aitherSpaceUrl": "https://aitherium.com/spaces/view/?h=eusyra",
            "discordGuildId": "1572106292145950720",
            "discordChannelId": "1572106292841947138",
            "discordChannelUrl": "https://discord.com/channels/1572106292145950720/1572106292841947138",
            "discordInviteUrl": "https://discord.gg/GMbqjgtGh7",
        },
    ]
    eco = (
        yaml.safe_load(ECOSYSTEM_YAML.read_text(encoding="utf-8"))
        if ECOSYSTEM_YAML.is_file()
        else {}
    )
    constellation = (
        eco.get("constellation")
        if isinstance(eco.get("constellation"), dict)
        else {}
    )
    out: list[dict[str, Any]] = []
    for base in defaults:
        item = dict(base)
        override = constellation.get(base["id"])
        if isinstance(override, dict):
            for src_k, dst_k in (
                ("name", "name"),
                ("url", "url"),
                ("secondary_url", "secondaryUrl"),
                ("repo_url", "repoUrl"),
                ("license", "license"),
                ("project_url", "projectUrl"),
                ("space_url", "spaceUrl"),
                ("aither_space_url", "aitherSpaceUrl"),
                ("discord_guild_id", "discordGuildId"),
                ("discord_channel_id", "discordChannelId"),
                ("discord_channel_url", "discordChannelUrl"),
                ("discord_invite_url", "discordInviteUrl"),
            ):
                if override.get(src_k):
                    val = str(override[src_k])
                    if any(dead in val for dead in _DEAD_URL_SUBSTRINGS):
                        continue
                    item[dst_k] = val
        assert item["discordInviteUrl"].startswith("https://discord.gg/"), (
            f"Invalid invite URL: {item['discordInviteUrl']}"
        )
        out.append(item)
    return out


def build_constellation_bar_payload() -> dict[str, Any]:
    """Build the canonical cross-domain Constellation Bar config from ecosystem.yaml."""
    eco = (
        yaml.safe_load(ECOSYSTEM_YAML.read_text(encoding="utf-8"))
        if ECOSYSTEM_YAML.is_file()
        else {}
    )
    bricks = eco.get("bricks") or []
    public_bricks = sorted(
        str(b["id"])
        for b in bricks
        if isinstance(b, dict) and b.get("status") == "public" and b.get("id")
    )
    harness = eco.get("harness") if isinstance(eco.get("harness"), dict) else {}

    # Canonical 14-pill order — MUST match the committed public/constellation-bar.js
    # (guarded by test/worker-constellation.test.mjs) so scheduled ecosystem-surfaces.yml
    # regenerations never drop AitherOS / Live OS / Docs / Nixmas / SecBench.
    pills = [
        {
            "id": "home",
            "label": "Home",
            "href": "https://aitherium.com/",
            "hosts": ["aitherium.com", "www.aitherium.com"],
            "excludePaths": ["/os"],
        },
        {
            "id": "aitheros",
            "label": "AitherOS",
            "href": "https://aitherium.io/",
            "hosts": ["aitherium.io", "www.aitherium.io"],
        },
        {
            "id": "liveos",
            "label": "Live OS",
            "href": "https://aitherium.com/os/",
            "hosts": ["aitherium.com", "www.aitherium.com"],
            "matchPaths": ["/os"],
        },
        {
            "id": "docs",
            "label": "Docs",
            "href": "https://docs.aitherium.com/",
            "hosts": ["docs.aitherium.com"],
        },
        {
            "id": "developers",
            "label": "Developers",
            "href": "https://developer.aitherium.com/",
            "hosts": ["developer.aitherium.com"],
            "excludePaths": ["/partners"],
        },
        {
            "id": "workspaces",
            "label": "Workspaces",
            "href": "https://app.aitherium.com/",
            "hosts": ["app.aitherium.com", "relay.aitherium.com"],
        },
        {
            "id": "openaw",
            "label": "openAW",
            "href": "https://www.openaw.org/",
            "hosts": ["openaw.org", "www.openaw.org", "openaw-preview.aitherium.com"],
            "excludePaths": ["/enterprise", "/discord", "/nixmas"],
        },
        {
            "id": "enterprise",
            "label": "Enterprise",
            "href": "https://www.openaw.org/enterprise",
            "hosts": ["openaw.org", "www.openaw.org", "openaw-preview.aitherium.com"],
            "matchPaths": ["/enterprise", "/self-host"],
        },
        {
            "id": "opencopilot",
            "label": "OpenCopilot",
            "href": "https://opencopilot.dev/",
            "hosts": ["opencopilot.dev", "www.opencopilot.dev"],
        },
        {
            "id": "partners",
            "label": "Partners",
            "href": "https://developer.aitherium.com/partners",
            "hosts": ["developer.aitherium.com"],
            "matchPaths": ["/partners"],
        },
        {
            "id": "discord",
            "label": "Discord",
            "href": "https://www.openaw.org/discord",
            "hosts": ["openaw.org", "www.openaw.org", "openaw-preview.aitherium.com"],
            "matchPaths": ["/discord"],
        },
        {
            "id": "secbench",
            "label": "SecBench",
            "href": "https://agentvs.ai/secbench",
            "hosts": ["agentvs.ai", "www.agentvs.ai", "live.agentvs.ai"],
        },
        {
            "id": "shadowbroker",
            "label": "ShadowBroker",
            "href": "https://aithernet.aitherium.com/",
            "hosts": ["aithernet.aitherium.com"],
        },
        {
            "id": "foundation",
            "label": "Foundation",
            "href": "https://aitherium.org/",
            "hosts": ["aitherium.org", "www.aitherium.org"],
        },
    ]
    aionyn = {
        "id": "aionyn",
        "label": "Aionyn Vault",
        "href": "https://aionyn.com/",
        "hosts": ["aionyn.com", "aionyn.aitherium.com"],
    }

    for entry in [*pills, aionyn]:
        href = entry["href"]
        assert href.startswith("https://"), f"Non-HTTPS constellation bar href: {href}"
        assert not any(dead in href for dead in (*_DEAD_URL_SUBSTRINGS, "eusyra.aitherium.com")), (
            f"Forbidden/dead URL in constellation bar: {href}"
        )

    return {
        "version": 1,
        "registry": {
            "schema": int(eco.get("schema") or 1),
            "harness_name": str(harness.get("name") or "awharness"),
            "public_bricks": len(public_bricks),
            "total_bricks": len(bricks),
        },
        "pills": pills,
        "aionyn": aionyn,
    }


def render_constellation_bar_js(payload: dict[str, Any]) -> str:
    """Render zero-dependency Obsidian Shadow-DOM constellation-bar.js (no monorepo paths)."""
    data_json = json.dumps(payload, indent=2, ensure_ascii=False)
    js = f"""// SPDX-License-Identifier: Apache-2.0
/* Aitherium Constellation Bar — generated from the ecosystem registry by sync-catalog.
 * Zero-dependency, Shadow-DOM isolated top switcher for Aitherium & openAW web surfaces.
 * Licensed under the Apache License, Version 2.0 (embed carve-out from openAW AGPL-3.0).
 * Do not hand-edit; re-run sync-catalog to update.
 */
(function () {{
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") return;

  var CONSTELLATION_BAR = {data_json};

  window.__AITHER_CONSTELLATION__ = CONSTELLATION_BAR;

  var HOST_ID = "aither-constellation-bar";
  var BAR_HEIGHT = "26px";

  function normHost(h) {{
    return String(h || "").toLowerCase().replace(/^www\\./, "");
  }}

  function isActiveItem(item, host, path) {{
    var nh = normHost(host);
    var hosts = item.hosts || [];
    var hostMatch = false;
    for (var i = 0; i < hosts.length; i++) {{
      if (normHost(hosts[i]) === nh) {{
        hostMatch = true;
        break;
      }}
    }}
    if (!hostMatch) return false;
    var lp = String(path || "/").toLowerCase();
    if (item.matchPaths && item.matchPaths.length) {{
      for (var j = 0; j < item.matchPaths.length; j++) {{
        var mp = String(item.matchPaths[j]).toLowerCase();
        if (lp === mp || lp.indexOf(mp + "/") === 0) return true;
      }}
      return false;
    }}
    if (item.excludePaths && item.excludePaths.length) {{
      for (var k = 0; k < item.excludePaths.length; k++) {{
        var ep = String(item.excludePaths[k]).toLowerCase();
        if (lp === ep || lp.indexOf(ep + "/") === 0) return false;
      }}
    }}
    return true;
  }}

  function shouldSuppress() {{
    try {{
      if (window.top && window.top !== window) return true;
    }} catch (_) {{
      return true;
    }}
    var docEl = document.documentElement;
    if (docEl && docEl.hasAttribute) {{
      if (docEl.hasAttribute("data-host") || docEl.hasAttribute("data-app-shell")) return true;
    }}
    try {{
      var ua = (window.navigator && window.navigator.userAgent)
        ? String(window.navigator.userAgent)
        : ((typeof navigator !== "undefined" && navigator.userAgent) ? String(navigator.userAgent) : "");
      if (/AitherAndroid|AitherAppShell|AitherOS\\/Mobile/i.test(ua)) return true;
    }} catch (_) {{}}
    try {{
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    }} catch (_) {{}}
    try {{
      if (document.querySelector && (document.querySelector("[data-os-phone-home]") || document.querySelector("[data-aither-os]"))) {{
        return true;
      }}
    }} catch (_) {{}}
    var host = normHost(window.location ? window.location.hostname : "");
    var path = String(window.location ? window.location.pathname : "/").toLowerCase();
    if (path === "/os" || path.indexOf("/os/") === 0 || path === "/decide" || path.indexOf("/decide/") === 0) {{
      return true;
    }}
    if (host === "app.aitherium.com" && typeof window.innerWidth === "number" && window.innerWidth < 900) {{
      return true;
    }}
    return false;
  }}

  function unmount() {{
    var existing = document.getElementById(HOST_ID);
    if (existing && existing.parentNode) {{
      existing.parentNode.removeChild(existing);
    }}
    try {{
      if (document.documentElement && document.documentElement.style) {{
        document.documentElement.style.setProperty("--aither-cbar-h", "0px");
      }}
    }} catch (_) {{}}
  }}

  function mount() {{
    if (shouldSuppress()) {{
      unmount();
      return;
    }}
    if (document.getElementById(HOST_ID)) return;
    var body = document.body;
    if (!body) return;

    var isAppShell = !!document.querySelector(".app");
    var hostEl = document.createElement("footer");
    hostEl.id = HOST_ID;
    hostEl.setAttribute("data-aither-constellation", "v2-footer");
    if (isAppShell) hostEl.setAttribute("data-app-shell", "1");
    hostEl.style.cssText = "display:block;width:100%;position:relative;z-index:10;margin:0;padding:0;line-height:1;";

    var root = hostEl.attachShadow ? hostEl.attachShadow({{ mode: "open" }}) : hostEl;
    var curHost = window.location ? window.location.hostname : "";
    var curPath = window.location ? window.location.pathname : "/";

    var style = document.createElement("style");
    style.textContent = [
      ":host{{display:block;width:100%;box-sizing:border-box;font-family:'Inter',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;}}",
      "*{{box-sizing:border-box;}}",
      ".ac-foot{{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:" + BAR_HEIGHT + ";padding:4px 14px;background:#07080B;border-top:1px solid rgba(255,255,255,0.06);color:#6B7280;font-size:11px;line-height:1.2;}}",
      ":host(:not([data-app-shell='1'])) .ac-foot{{padding:12px 18px;flex-wrap:wrap;justify-content:center;gap:6px 14px;background:transparent;border-top:1px solid rgba(255,255,255,0.07);}}",
      ".ac-left{{display:flex;align-items:center;gap:2px 10px;min-width:0;flex-wrap:wrap;}}",
      ".ac-mark{{display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;color:#7C8596;font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;font-weight:500;letter-spacing:0.05em;text-transform:uppercase;text-decoration:none;margin-right:4px;}}",
      ".ac-mark:hover{{color:#CBD5E1;}}",
      ".ac-pills{{display:inline-flex;align-items:center;gap:2px 10px;flex-wrap:wrap;min-width:0;}}",
      ".ac-pill{{display:inline-flex;align-items:center;flex:0 0 auto;padding:2px 0;color:#6E7789;font-size:11px;font-weight:400;text-decoration:none;white-space:nowrap;transition:color 120ms ease;}}",
      ".ac-pill:hover{{color:#D8DEE9;}}",
      ".ac-pill:focus-visible{{outline:1px solid rgba(212,175,55,0.65);outline-offset:2px;border-radius:3px;}}",
      ".ac-pill.is-active{{color:#B8C1D1;font-weight:500;}}",
      ".ac-right{{display:flex;align-items:center;flex:0 0 auto;}}",
      ".ac-vault{{display:inline-flex;align-items:center;gap:5px;padding:2px 0;color:#8D866B;font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;font-weight:500;text-decoration:none;white-space:nowrap;transition:color 120ms ease;}}",
      ".ac-vault:hover,.ac-vault.is-active{{color:#DFC472;}}",
      ".ac-vault:focus-visible{{outline:1px solid rgba(212,175,55,0.65);outline-offset:2px;border-radius:3px;}}",
      "@media (max-width:899px){{:host([data-app-shell='1']){{display:none!important;}}}}",
      "@media (prefers-reduced-motion:reduce){{.ac-pill,.ac-vault{{transition:none;}}}}"
    ].join("");

    var nav = document.createElement("nav");
    nav.className = "ac-foot";
    nav.setAttribute("aria-label", "Aitherium ecosystem");

    var left = document.createElement("div");
    left.className = "ac-left";

    var mark = document.createElement("a");
    mark.className = "ac-mark";
    mark.href = "https://aitherium.com/";
    mark.textContent = "Aitherium";
    left.appendChild(mark);

    var pillWrap = document.createElement("div");
    pillWrap.className = "ac-pills";
    var pills = CONSTELLATION_BAR.pills || [];
    for (var i = 0; i < pills.length; i++) {{
      var item = pills[i];
      var active = isActiveItem(item, curHost, curPath);
      var a = document.createElement("a");
      a.className = "ac-pill";
      a.href = item.href;
      a.textContent = item.label;
      a.setAttribute("data-pill-id", item.id);
      if (active) {{
        a.classList.add("is-active");
        a.setAttribute("aria-current", "page");
      }}
      pillWrap.appendChild(a);
    }}
    left.appendChild(pillWrap);

    var right = document.createElement("div");
    right.className = "ac-right";
    var vaultItem = CONSTELLATION_BAR.aionyn;
    if (vaultItem) {{
      var va = document.createElement("a");
      va.className = "ac-vault";
      va.href = vaultItem.href;
      va.setAttribute("data-pill-id", vaultItem.id);
      va.textContent = vaultItem.label;
      if (isActiveItem(vaultItem, curHost, curPath)) {{
        va.classList.add("is-active");
        va.setAttribute("aria-current", "page");
      }}
      right.appendChild(va);
    }}

    nav.appendChild(left);
    nav.appendChild(right);
    root.appendChild(style);
    root.appendChild(nav);

    body.appendChild(hostEl);

    try {{
      var reserveH = isAppShell && window.innerWidth > 899 ? BAR_HEIGHT : "0px";
      document.documentElement.style.setProperty("--aither-cbar-h", reserveH);
      if (isAppShell && window.addEventListener) {{
        window.addEventListener("resize", function () {{
          document.documentElement.style.setProperty("--aither-cbar-h", window.innerWidth > 899 ? BAR_HEIGHT : "0px");
        }});
      }}
    }} catch (_) {{}}
  }}

  function reconcile() {{
    if (shouldSuppress()) {{
      unmount();
    }} else {{
      mount();
    }}
  }}

  function installWatchers() {{
    try {{
      if (window.history && typeof window.history.pushState === "function" && !window.__aitherCbarHistPatched) {{
        window.__aitherCbarHistPatched = true;
        var origPush = window.history.pushState;
        window.history.pushState = function () {{
          var r = origPush.apply(this, arguments);
          reconcile();
          return r;
        }};
        var origReplace = window.history.replaceState;
        if (typeof origReplace === "function") {{
          window.history.replaceState = function () {{
            var r = origReplace.apply(this, arguments);
            reconcile();
            return r;
          }};
        }}
      }}
    }} catch (_) {{}}
    try {{
      if (window.addEventListener) {{
        window.addEventListener("popstate", reconcile);
        window.addEventListener("resize", reconcile);
      }}
    }} catch (_) {{}}
    try {{
      if (typeof MutationObserver === "function" && document.documentElement) {{
        var obs = new MutationObserver(reconcile);
        obs.observe(document.documentElement, {{ attributes: true, subtree: true, childList: true }});
      }}
    }} catch (_) {{}}
  }}

  function boot() {{
    reconcile();
    installWatchers();
  }}

  if (document.readyState === "loading") {{
    document.addEventListener("DOMContentLoaded", boot, {{ once: true }});
  }} else {{
    boot();
  }}
}})();
"""
    return js


def _format_shop_price(item: dict[str, Any]) -> str:
    sale = item.get("sale")
    if sale == "free":
        return "Free"
    price = item.get("price_usd")
    interval = item.get("interval")
    if price is None:
        return "Quote" if sale == "quote" else "Free"
    whole = int(price) if float(price).is_integer() else price
    if interval == "month":
        return f"${whole}/mo"
    if interval == "year":
        return f"${whole}/yr"
    if interval == "one_time":
        return f"${whole} one-time"
    return f"${whole}"


def enforce_and_verify_bidirectional_crosslinks(surfaces: list[dict[str, Any]]) -> None:
    """Guarantee A in B.crossLinks <=> B in A.crossLinks across all surfaces and assert it."""
    by_id = {s["id"]: s for s in surfaces}
    valid_ids = set(by_id.keys())

    # 1. Clean self-links / unknown IDs and symmetrize edges deterministically
    for s in surfaces:
        sid = s["id"]
        clean = [x for x in (s.get("crossLinks") or []) if x in valid_ids and x != sid]
        s["crossLinks"] = list(dict.fromkeys(clean))

    for s in surfaces:
        sid = s["id"]
        for target in list(s["crossLinks"]):
            t_links = by_id[target]["crossLinks"]
            if sid not in t_links:
                t_links.append(sid)

    # 2. Strict self-assertion verifying 100% bidirectionality
    for s in surfaces:
        sid = s["id"]
        for target in s["crossLinks"]:
            assert target in by_id, f"{sid}.crossLinks contains unknown target {target!r}"
            assert target != sid, f"{sid}.crossLinks contains self-reference"
            assert sid in by_id[target]["crossLinks"], (
                f"Bidirectional crossLink violation: {sid} -> {target} missing reverse link"
            )


def ecosystem_surfaces(
    mcp_catalog: dict[str, Any],
    shop_catalog: dict[str, Any],
    bricks_catalog: dict[str, Any],
) -> list[dict[str, Any]]:
    mcp_modules = int(mcp_catalog.get("module_count") or 0)
    mcp_tools = int(mcp_catalog.get("tool_count") or 0)
    b_counts = bricks_catalog.get("counts") or {}
    n_bricks = int(b_counts.get("bricks") or 0)
    n_guides = int(b_counts.get("guides") or 0)
    n_skills = int(b_counts.get("skills") or 0)
    n_agents = int(b_counts.get("agents") or 0)
    shop_active = int(shop_catalog.get("total_active") or 0)
    shop_core = len(shop_catalog.get("core_ids") or [])

    surfaces: list[dict[str, Any]] = [
        {
            "id": "aithersearch",
            "name": "AitherSearch",
            "ab": "AS",
            "category": "Search & Catalyst Intel",
            "status": "Live",
            "comingSoon": False,
            "domainNote": "Live via /api/search · local daemon on 127.0.0.1:8114",
            "summary": "Fast, private web + OSINT search and AI-synthesized answers powering openAW, Plutus catalyst feeds, and local agents.",
            "url": "/api/search",
            "openawRoute": "/#app=aithersearch",
            "localPort": 8114,
            "installCmd": "adk discover query 'AitherOS architecture'",
            "repoUrl": "https://github.com/Aitherium/AitherOS",
            "projectSlug": "openaw",
            "action": "openbuiltin",
            "appSlug": "aithersearch",
            "searchPrompt": "Aitherium openAW AitherSearch local AI search",
            "researchPrompt": "Local-first privacy-preserving web search and agentic RAG architecture",
            "crossLinks": ["deep-research", "plutus", "taxdesk", "aitherbrowser", "eusyra", "wesyn", "awconnect", "mcp-portal", "aithershop"],
            "keywords": "aithersearch search web osint catalyst ai answers 8114 api/search",
        },
        {
            "id": "deep-research",
            "name": "Deep Research",
            "ab": "DR",
            "category": "Tool & Pack",
            "status": "Live",
            "comingSoon": False,
            "domainNote": "Live via /api/research · 10-tool dr_* awpack",
            "summary": "Multi-page web sweep, extraction, and cited synthesis via /api/research plus the 10-tool dr_* deep_research awpack.",
            "url": "https://aitherium.github.io/awpack/",
            "openawRoute": "/#app=deep-research",
            "installCmd": "adk pack enable deep-research",
            "repoUrl": "https://github.com/Aitherium/awresearch",
            "projectSlug": "openaw",
            "action": "research",
            "appSlug": "deep-research",
            "searchPrompt": "deep research dr_deep_research cited synthesis",
            "researchPrompt": "Multi-agent deep research pipelines with verifiable inline citations",
            "crossLinks": ["aithersearch", "awpack", "plutus", "taxdesk", "aitherbrowser", "aithershop", "mcp-portal"],
            "keywords": "deep research dr_deep_research dr_web_search dr_fetch_url dr_generate_markdown cited report awresearch",
        },
        {
            "id": "aithershop",
            "name": "AitherShop",
            "ab": "Sh",
            "category": "Storefront & SKUs",
            "status": "Live",
            "comingSoon": False,
            "domainNote": f"Live at aitherium.com/shop · {shop_active} active SKUs ({shop_core} core storefront)",
            "summary": f"Canonical Aitherium storefront for {shop_active} active agents, tool packs, Aither Pass, bundles, and local-first lifetime software.",
            "url": "https://aitherium.com/shop",
            "openawRoute": "/#app=aithershop",
            "installCmd": "adk pack list",
            "repoUrl": "https://github.com/Aitherium/AitherOS",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "aithershop",
            "searchPrompt": "AitherShop Aither Pass Plutus TaxDesk Deep Research Studio",
            "researchPrompt": "Local-first AI agent marketplace and entitlement licensing architecture",
            "crossLinks": ["plutus", "taxdesk", "eusyra", "aitheros", "aionyn", "awpack", "bricks", "mcp-portal", "deep-research", "aithersearch"],
            "keywords": "aithershop shop store marketplace skus pricing agents bundles toolpacks aither pass checkout",
        },
        {
            "id": "mcp-portal",
            "name": "MCP Portal",
            "ab": "MC",
            "category": "Tool Gateway & Discovery",
            "status": "Live",
            "comingSoon": False,
            "domainNote": f"{mcp_modules} MCP modules · {mcp_tools:,} real tools · gateway :8182",
            "summary": f"Live searchable directory of all {mcp_modules} AitherOS MCP modules and {mcp_tools:,} tools with auth-tier labels and routed discovery.",
            "url": "/#app=mcp-portal",
            "openawRoute": "/#app=mcp-portal",
            "localPort": 8182,
            "installCmd": "adk mcp status",
            "repoUrl": "https://github.com/Aitherium/AitherOS",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "mcp-portal",
            "searchPrompt": "AitherOS MCP gateway tools discovery aither_find_tools",
            "researchPrompt": "Scaling Model Context Protocol gateways across 2000+ tools with semantic routing",
            "crossLinks": ["aithersearch", "deep-research", "aitheros", "awnode", "bricks", "awpack", "aithershop", "plutus", "aitherbrowser", "forge-ide"],
            "keywords": f"mcp portal gateway tools {mcp_modules} {mcp_tools} aither_find_tools discovery 8182",
        },
        {
            "id": "bricks",
            "name": "Aither Bricks & Agents",
            "ab": "Br",
            "category": "Bricks, Skills & 63 Agents",
            "status": "Live",
            "comingSoon": False,
            "domainNote": f"{n_bricks} bricks · {n_guides} guides · {n_skills} skills · {n_agents} Forge agents",
            "summary": f"Explore all {n_bricks} composable aw* bricks, {n_guides} Aither World guides, {n_skills} portable skills, and {n_agents} Forge agents.",
            "url": "/#app=bricks",
            "openawRoute": "/#app=bricks",
            "installCmd": "awkno list",
            "repoUrl": "https://github.com/Aitherium/awdk",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "bricks",
            "searchPrompt": "Aither World bricks awkno skills Forge agents",
            "researchPrompt": "Composable Unix-style AI agent bricks, skills, and multi-agent rosters",
            "crossLinks": ["awnode", "awpack", "mcp-portal", "aithershop", "aitheros", "forge-ide", "plutus", "prometheus"],
            "keywords": f"bricks guides skills agents awkno forge {n_bricks} {n_guides} {n_skills} {n_agents} awpredict awdecide awrise",
        },
        {
            "id": "plutus",
            "name": "Plutus Markets",
            "ab": "Pl",
            "category": "Finance & World Model",
            "status": "Coming Soon",
            "comingSoon": True,
            "domainNote": "Coming Soon · powered by AitherSearch, awpredict & aither-solver",
            "summary": "Multi-agent Robinhood & Kalshi virtual mirror with 6×6 World Model, AitherSearch catalyst intel, and 1099-B TaxDesk handoff.",
            "url": "/#app=plutus",
            "openawRoute": "/#app=plutus",
            "localPort": 8787,
            "installCmd": "adk pack enable community:plutus.market_mirror --allow-community",
            "projectSlug": "openaw",
            "action": "openbuiltin",
            "appSlug": "plutus",
            "searchPrompt": "NVDA stock catalyst and Kalshi macro odds",
            "researchPrompt": "NVDA semiconductor supply chain and Fed rate cut impact",
            "crossLinks": ["taxdesk", "aithersearch", "deep-research", "aitherbrowser", "awdesk", "aionyn", "aitheros", "awnode", "awpack", "aithershop", "mcp-portal", "bricks", "prometheus"],
            "keywords": "plutus markets trading robinhood kalshi world model awpredict finance coming soon 8787",
        },
        {
            "id": "taxdesk",
            "name": "TaxDesk",
            "ab": "Tx",
            "category": "Personal Tax & 1099-B",
            "status": "Coming Soon",
            "comingSoon": True,
            "domainNote": "Coming Soon · handled by Plutus · local-first 1040 & Schedule C prep",
            "summary": "Privacy-first 1040, Schedule C, W-2/1099-B broker lot reconciliation, receipt scanning, and CPA-ready DOCX/XLSX packages — integrated with Plutus.",
            "url": "/#app=taxdesk",
            "openawRoute": "/#app=taxdesk",
            "localPort": 8001,
            "installCmd": "adk pack enable community:plutus.market_mirror --allow-community",
            "projectSlug": "openaw",
            "action": "openbuiltin",
            "appSlug": "taxdesk",
            "searchPrompt": "IRS 1099-B wash sale 30 day rule summary",
            "researchPrompt": "IRS short-term vs long-term capital gains and wash sale rules for active stock traders",
            "crossLinks": ["plutus", "aithersearch", "deep-research", "awdesk", "aionyn", "awpack", "aithershop"],
            "keywords": "taxdesk taxes 1040 1099 w2 schedule c cpa broker lots plutus finance coming soon",
        },
        {
            "id": "eusyra",
            "name": "Eusyra Studio",
            "ab": "Eu",
            "category": "Creator Studio",
            "status": "Live (beta)",
            "comingSoon": False,
            "domainNote": "Live at eusyra.com · Official Discord discord.gg/GMbqjgtGh7",
            "summary": "The Aitherium image, film, music, and pack design studio & store — built on Media Forge ops and Aither Spaces.",
            "url": "https://eusyra.com/",
            "secondaryUrl": "https://studio.aitherium.com/",
            "secondaryLabel": "Aitherium Studio",
            "discordInviteUrl": "https://discord.gg/GMbqjgtGh7",
            "discordGuildId": "1572106292145950720",
            "openawRoute": "/#app=eusyra",
            "repoUrl": "https://github.com/Aitherium/eusyra-studio",
            "projectSlug": "openaw",
            "action": "openbuiltin",
            "appSlug": "eusyra",
            "searchPrompt": "Eusyra Studio open creator assets film music packs",
            "researchPrompt": "Open-source creator studio workflows for film, music, and procedural asset packs",
            "crossLinks": ["media-forge", "wesyn", "aionyn", "aithersearch", "aitherbrowser", "awdesk", "aitheros", "aithershop", "aithercanvas"],
            "keywords": "eusyra studio creators store sticker packs emoji soundboard film music design iris media forge eusyra.com discord",
        },
        {
            "id": "media-forge",
            "name": "Media Forge",
            "ab": "MF",
            "category": "Creator Engine",
            "status": "Live (team auth)",
            "comingSoon": False,
            "domainNote": "Team desk live at forge.aitherium.com (sign-in required)",
            "summary": "Shared creator rendering engine powering Eusyra Studio: image, video, 3D avatars, LUT/EXR color grading, and LoRA pipelines.",
            "url": "https://forge.aitherium.com/",
            "openawRoute": "/#app=media-forge",
            "repoUrl": "https://github.com/Aitherium/media-forge",
            "projectSlug": "openaw",
            "action": "openbuiltin",
            "appSlug": "media-forge",
            "searchPrompt": "Media Forge EXR LUT color grading local GPU video pipeline",
            "researchPrompt": "Local GPU diffusion, 3D avatar rendering, and ACES EXR color pipelines",
            "crossLinks": ["eusyra", "awnode", "awnix", "aionyn", "aithercanvas"],
            "keywords": "media-forge mediaforge forge video image 3d avatar lut exr lora render studio cinema eusyra",
        },
        {
            "id": "aithercanvas",
            "name": "AitherCanvas",
            "ab": "Cv",
            "category": "Spatial Canvas & Diagrams",
            "status": "Preview",
            "comingSoon": False,
            "domainNote": "Infinite spatial whiteboard, awbeads node graphs & live artifact canvas",
            "summary": "Collaborative spatial canvas for visual agent workflows, interactive diagrams, storyboards, and live data artifacts powered by awbeads.",
            "url": "/#app=aithercanvas",
            "openawRoute": "/#app=aithercanvas",
            "installCmd": "adk pack enable aithercanvas",
            "repoUrl": "https://github.com/Aitherium/AitherOS",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "aithercanvas",
            "searchPrompt": "AitherCanvas awbeads spatial whiteboard agent workflows",
            "researchPrompt": "Spatial infinite-canvas interfaces for multi-agent planning and visual artifacts",
            "crossLinks": ["eusyra", "media-forge", "aitheros", "awdesk", "forge-ide", "prometheus"],
            "keywords": "aithercanvas canvas whiteboard spatial diagram awbeads visual workflow board",
        },
        {
            "id": "forge-ide",
            "name": "ForgeIDE",
            "ab": "FI",
            "category": "Agentic Coding IDE",
            "status": "Preview",
            "comingSoon": False,
            "domainNote": (
                "CodeGraph-backed multi-agent IDE with awgit leases "
                "& local AitherZeal 35B v3 / Bonsai 2.5"
            ),
            "summary": "Local-first agentic IDE combining CodeGraph symbol intelligence, awgit file leases, review gates, and multi-agent coding sessions.",
            "url": "/#app=forge-ide",
            "openawRoute": "/#app=forge-ide",
            "installCmd": "adk doctor && awgit status",
            "repoUrl": "https://github.com/Aitherium/AitherOS",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "forge-ide",
            "searchPrompt": "ForgeIDE CodeGraph awgit multi-agent coding IDE",
            "researchPrompt": "AST code-graph indexing and lease-based multi-agent software engineering",
            "crossLinks": ["aitheros", "awnode", "mcp-portal", "bricks", "aithercanvas", "aitherzero", "awnix"],
            "keywords": "forge-ide forgeide ide coding codegraph awgit demiurge engineering dev",
        },
        {
            "id": "prometheus",
            "name": "Prometheus World Engine",
            "ab": "Pr",
            "category": "World Model & Simulation",
            "status": "Preview",
            "comingSoon": False,
            "domainNote": "awpredict / LeWM latent dynamics, counterfactual rollouts & Emergence World",
            "summary": "Latent world-model engine powering counterfactual rollouts, VoE surprise circuit breaking, and Emergence citizen economies across Plutus and AitherOS.",
            "url": "/#app=prometheus",
            "openawRoute": "/#app=prometheus",
            "installCmd": "awpredict engines",
            "repoUrl": "https://github.com/Aitherium/AitherOS",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "prometheus",
            "searchPrompt": "Prometheus world engine awpredict LeWM latent dynamics",
            "researchPrompt": "Latent world models (JEPA / LeWM) for online surprise detection and planning",
            "crossLinks": ["plutus", "aitheros", "awnode", "bricks", "aithercanvas"],
            "keywords": "prometheus world engine awpredict lewm jepa simulation counterfactual voe emergence",
        },
        {
            "id": "aitherzero",
            "name": "AitherZero",
            "ab": "AZ",
            "category": "PowerShell Automation",
            "status": "Live",
            "comingSoon": False,
            "domainNote": "Open-source PowerShell 7+ infrastructure & workstation automation framework",
            "summary": "Production PowerShell 7+ automation framework for Windows/WSL2 host provisioning, GPU setup, testing, and repeatable machine bootstrap.",
            "url": "https://github.com/Aitherium/AitherZero",
            "openawRoute": "/#app=aitherzero",
            "installCmd": "git clone https://github.com/Aitherium/AitherZero",
            "repoUrl": "https://github.com/Aitherium/AitherZero",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "aitherzero",
            "searchPrompt": "AitherZero PowerShell 7 automation Windows WSL2",
            "researchPrompt": "Declarative PowerShell 7 workstation and GPU host automation patterns",
            "crossLinks": ["awnix", "awnode", "aitheros", "forge-ide", "aithermesh"],
            "keywords": "aitherzero powershell pwsh automation windows provisioning bootstrap infra",
        },
        {
            "id": "aithermesh",
            "name": "AitherMesh & AitherNet",
            "ab": "AM",
            "category": "Encrypted Overlay & Mesh",
            "status": "Preview",
            "comingSoon": False,
            "domainNote": "Internal-CA mTLS mesh, WireGuard overlay & signed A2A node routing",
            "summary": "Zero-trust encrypted overlay network linking workstations, GPU nodes, and agents with internal-CA TLS, signed A2A RPC, and local DNS.",
            "url": "/#app=aithermesh",
            "openawRoute": "/#app=aithermesh",
            "installCmd": "adk agents ls",
            "repoUrl": "https://github.com/Aitherium/AitherOS",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "aithermesh",
            "searchPrompt": "AitherMesh AitherNet encrypted agent overlay mTLS A2A",
            "researchPrompt": "Zero-trust peer-to-peer overlay networking and Ed25519 signed agent-to-agent RPC",
            "crossLinks": ["aitheros", "awnode", "awnix", "aionyn", "aitherzero", "awdesk"],
            "keywords": "aithermesh aithernet mesh overlay network mtls wireguard a2a relay tunnel",
        },
        {
            "id": "aitherbrowser",
            "name": "AitherBrowser",
            "ab": "AB",
            "category": "Agentic Browser",
            "status": "Preview",
            "comingSoon": False,
            "domainNote": "Local headless/headed pilot daemon on 127.0.0.1:8132 · 12 pilot_* tools",
            "summary": (
                "Autonomous local browser with 12 pilot_* MCP tools for live navigation, "
                "DOM extraction, screenshots, and paired awcopilot (formerly awconnect) sessions."
            ),
            "url": "/#app=aitherbrowser",
            "openawRoute": "/#app=aitherbrowser",
            "localPort": 8132,
            "installCmd": "adk addon enable aitherbrowser",
            "repoUrl": "https://github.com/Aitherium/awpack/tree/main/packs/aitherbrowser",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "aitherbrowser",
            "searchPrompt": "AitherBrowser pilot MCP browser automation local daemon",
            "researchPrompt": "Local-first agentic browser automation with CDP and MCP security boundaries",
            "crossLinks": ["aithersearch", "deep-research", "awconnect", "awdesk", "plutus", "eusyra", "awnix", "awnode", "awpack", "mcp-portal"],
            "keywords": "aitherbrowser browser pilot_open pilot_click automation cdp playwright local 8132",
        },
        {
            "id": "awdesk",
            "name": "AitherOS Desktop (awdesk)",
            "ab": "Dk",
            "category": "Desktop Companion",
            "status": "Preview",
            "comingSoon": False,
            "domainNote": "Native tray avatar, Decision Cards & browser bridge for Windows/Linux/macOS",
            "summary": "Native desktop companion bringing AitherOS tray presence, human-confirmed Decision Cards, local file connectors, and browser bridge to your OS.",
            "url": "https://github.com/Aitherium/awdesk/releases",
            "openawRoute": "/#app=awdesk",
            "installCmd": "awdesk --tray",
            "repoUrl": "https://github.com/Aitherium/awdesk",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "awdesk",
            "searchPrompt": "awdesk AitherOS desktop tray Decision Cards",
            "researchPrompt": "Human-in-the-loop desktop agent companion and secure local OS bridge patterns",
            "crossLinks": ["aitheros", "aitherbrowser", "awconnect", "awnode", "awnix", "plutus", "taxdesk", "eusyra", "aionyn", "aithercanvas", "aithermesh"],
            "keywords": "awdesk desktop companion tray avatar decision cards bridge windows linux macos aitheros",
        },
        {
            "id": "aitheros",
            "name": "AitherOS Workspace & Relay",
            "ab": "AO",
            "category": "Agent OS & Relay",
            "status": "Live (beta)",
            "comingSoon": False,
            "domainNote": "Workspace live at app.aitherium.com · local-first multi-agent runtime",
            "summary": "The AitherOS multi-agent operating system, encrypted Relay, persistent memory, and scheduled awrise autonomy across local and cloud nodes.",
            "url": "https://app.aitherium.com/",
            "openawRoute": "/#app=aitheros",
            "installCmd": "pip install awdk && adk doctor",
            "repoUrl": "https://github.com/Aitherium/AitherOS",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "aitheros",
            "searchPrompt": "AitherOS workspace relay multi-agent runtime",
            "researchPrompt": "Local-first multi-agent operating systems with encrypted relay and tool packs",
            "crossLinks": ["awdesk", "awnix", "awnode", "aionyn", "wesyn", "plutus", "eusyra", "aithershop", "mcp-portal", "bricks", "aithercanvas", "forge-ide", "prometheus", "aitherzero", "aithermesh"],
            "keywords": "aitheros workspace relay agents awrise memory os runtime app.aitherium.com",
        },
        {
            "id": "awnix",
            "name": "awnix",
            "ab": "Nx",
            "category": "WSL2 AI Distro",
            "status": "Preview",
            "comingSoon": False,
            "domainNote": "Windows Goodbye one-line WSL2 AI distro & GPU appliance console",
            "summary": "One-command WSL2 AI Linux distribution and GPU appliance console pre-wired with AitherOS, awnode, CUDA runtimes, and zero-friction Windows bridge.",
            "url": "/#app=awnix",
            "openawRoute": "/#app=awnix",
            "installCmd": "irm https://aitherium.com/awnix.ps1 | iex",
            "repoUrl": "https://github.com/Aitherium/awnix",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "awnix",
            "searchPrompt": "awnix WSL2 AI Linux appliance GPU Windows",
            "researchPrompt": "WSL2 GPU passthrough AI appliance Linux distributions and container orchestration",
            "crossLinks": ["aitheros", "awdesk", "awnode", "aitherbrowser", "media-forge", "aitherzero", "aithermesh", "forge-ide"],
            "keywords": "awnix wsl2 linux distro windows goodbye appliance gpu cuda console",
        },
        {
            "id": "awnode",
            "name": "awnode & awdk",
            "ab": "Nd",
            "category": "Hardware Body & SDK",
            "status": "Live",
            "comingSoon": False,
            "domainNote": "PyPI packages awnode & awdk · local hardware MCP body & pack runtime",
            "summary": "Open-source Python SDK (awdk) and local hardware MCP body (awnode) turning any workstation or GPU rig into an Aitherium execution node.",
            "url": "https://pypi.org/project/awdk/",
            "openawRoute": "/#app=awnode",
            "installCmd": "pip install awnode awdk",
            "repoUrl": "https://github.com/Aitherium/awdk",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "awnode",
            "searchPrompt": "awnode awdk Python MCP hardware node toolpack SDK",
            "researchPrompt": "Model Context Protocol local hardware daemon and portable toolpack SDK design",
            "crossLinks": ["aitheros", "awnix", "awdesk", "awpack", "aitherbrowser", "plutus", "media-forge", "mcp-portal", "bricks", "forge-ide", "prometheus", "aitherzero", "aithermesh"],
            "keywords": "awnode awdk pip pypi hardware mcp daemon sdk toolpack runtime",
        },
        {
            "id": "awconnect",
            "name": "awcopilot",
            "ab": "Cn",
            "category": "Browser Bridge",
            "status": "Preview",
            "comingSoon": False,
            "domainNote": (
                "Chrome extension (formerly awconnect) pairing live browser tabs "
                "to local AitherOS daemons"
            ),
            "summary": (
                "Zero-cloud Chrome extension (formerly awconnect) securely pairing "
                "active browser tabs and authenticated sessions to your local "
                "AitherOS / awdesk / AitherBrowser daemon."
            ),
            "url": "/#app=awconnect",
            "openawRoute": "/#app=awconnect",
            "installCmd": "adk pack enable awconnect",
            "repoUrl": "https://github.com/Aitherium/awcopilot",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "awconnect",
            "searchPrompt": "awcopilot awconnect Chrome extension local AI daemon bridge",
            "researchPrompt": "Native messaging and WebSocket pairing security for browser-to-local-daemon extensions",
            "crossLinks": ["aitherbrowser", "awdesk", "aithersearch", "aionyn"],
            "keywords": "awcopilot awconnect chrome extension browser bridge pair local daemon",
        },
        {
            "id": "awpack",
            "name": "awpack",
            "ab": "PK",
            "category": "Pack Shelf",
            "status": "Live",
            "comingSoon": False,
            "domainNote": "Live shelf at aitherium.github.io/awpack · versioned first-party packs",
            "summary": "First-party agent packs, versioned and installable on their own with explicit licences and verified tool contracts.",
            "url": "https://aitherium.github.io/awpack/",
            "openawRoute": "/#app=awpack",
            "installCmd": "adk pack list",
            "repoUrl": "https://github.com/Aitherium/awpack",
            "projectSlug": "openaw",
            "action": "awpack",
            "appSlug": "awpack",
            "searchPrompt": "awpack first-party agent toolpacks awdk",
            "researchPrompt": "Verifiable toolpack registries and signed agent plugin manifests",
            "crossLinks": ["awnode", "aitherbrowser", "deep-research", "plutus", "taxdesk", "aithershop", "mcp-portal", "bricks"],
            "keywords": "awpack packs agent shelf toolpacks install awdk gobbonet aitherbrowser awdesk awnode deep-research",
        },
        {
            "id": "aionyn",
            "name": "Aionyn",
            "ab": "Ai",
            "category": "Open Network & Identity",
            "status": "Live (beta)",
            "comingSoon": False,
            "domainNote": "Live at aionyn.com · Official Discord discord.gg/yqrNGtm2jG",
            "summary": "The open network where reputation is earned: public Aither Spaces, community worlds, forums, Lockbox vault, and one-click Aitherium OIDC identity.",
            "url": "https://aionyn.com/",
            "discordInviteUrl": "https://discord.gg/yqrNGtm2jG",
            "discordGuildId": "1572098096093995028",
            "openawRoute": "/#app=aionyn",
            "repoUrl": "https://github.com/Aitherium/aionyn",
            "projectSlug": "openaw",
            "action": "openbuiltin",
            "appSlug": "aionyn",
            "searchPrompt": "Aionyn open network Aither Spaces reputation OIDC identity",
            "researchPrompt": "Zero-knowledge password vault architecture combined with OpenID Connect PKCE SSO",
            "crossLinks": ["aitheros", "wesyn", "eusyra", "media-forge", "plutus", "taxdesk", "awdesk", "awconnect", "aithershop", "aithermesh"],
            "keywords": "aionyn aionyn.com identity oidc sso lockbox password vault badges certifications creator bundle business bundle discord",
        },
        {
            "id": "developers",
            "name": "Aitherium Developers",
            "ab": "Dv",
            "category": "Developer Portal & SDKs",
            "status": "Live",
            "comingSoon": False,
            "domainNote": "Live at developer.aitherium.com · 173 topics · OpenAPI 3.1 · llms.txt · MCP & awdk v4",
            "summary": (
                "Official developer portal for awdk v4, AitherZeal 35B v3 & "
                "Bonsai 2.5 inference, routed MCP gateway, 102 awkno bricks, "
                "OpenAPI 3.1 specs, and unified Aionyn + openAW Bearer auth."
            ),
            "url": "https://developer.aitherium.com/",
            "secondaryUrl": "https://developer.aitherium.com/dev-console",
            "secondaryLabel": "Dev Console",
            "openawRoute": "/#app=developers",
            "installCmd": "pip install awdk aitherium-awflow awkno && adk login",
            "repoUrl": "https://github.com/Aitherium/awdk",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "developers",
            "searchPrompt": "developer.aitherium.com awdk OpenAPI MCP SDK quickstart",
            "researchPrompt": "Unified OIDC + RFC 8628 CLI device-flow authentication across MCP gateways and developer portals",
            "crossLinks": ["aitheros-enterprise", "awnode", "awpack", "mcp-portal", "bricks", "forge-ide", "aitheros", "awnix", "aionyn", "aitherzero"],
            "keywords": "developers developer.aitherium.com sdk api openapi llms.txt dev-console awdk awrouter awflow awkno quickstart docs",
        },
        {
            "id": "aitheros-enterprise",
            "name": "AitherOS Enterprise",
            "ab": "AE",
            "category": "Sovereign OS & Appliances",
            "status": "Live",
            "comingSoon": False,
            "domainNote": "Live at developer.aitherium.com/enterprise · awnix bootc · AD/OIDC directory · zero-cloud self-host",
            "summary": "Sovereign self-hosted AitherOS appliances on immutable awnix Linux: enterprise OIDC/LDAP directory, air-gapped GPU/CPU inference, awflow governance, and private openAW workspaces.",
            "url": "https://developer.aitherium.com/enterprise",
            "secondaryUrl": "https://aitherium.com/shop",
            "secondaryLabel": "Appliance SKUs",
            "openawRoute": "/#app=aitheros-enterprise",
            "installCmd": "pip install awdk awrouter awnode && adk doctor",
            "repoUrl": "https://github.com/Aitherium/awnix",
            "projectSlug": "aitherium",
            "action": "openbuiltin",
            "appSlug": "aitheros-enterprise",
            "searchPrompt": "AitherOS Enterprise sovereign self-host awnix appliance directory OIDC",
            "researchPrompt": "Immutable bootc Linux AI appliances with zero-trust mTLS mesh and enterprise directory services",
            "crossLinks": ["developers", "awnix", "aitheros", "aionyn", "aithermesh", "aitherzero", "awnode", "mcp-portal", "aithershop", "forge-ide"],
            "keywords": "enterprise aitheros-enterprise sovereign self-host appliance awnix bootc directory ldap oidc zeroauthy airgap",
        },
        {
            "id": "wesyn",
            "name": "Wesyn",
            "ab": "We",
            "category": "Open Network",
            "status": "Live (beta)",
            "comingSoon": False,
            "domainNote": (
                "Network live at wesyn.aitherium.com · "
                "Official Discord discord.gg/3SWYFzzBz4"
            ),
            "summary": (
                "The open library — curated knowledge, guides, skills, "
                "blueprints, research, and reusable community packs."
            ),
            "url": "https://wesyn.aitherium.com/",
            "discordInviteUrl": "https://discord.gg/3SWYFzzBz4",
            "discordGuildId": "1572094533145985105",
            "openawRoute": "/#app=wesyn",
            "repoUrl": "https://github.com/Aitherium/wesyn",
            "projectSlug": "wesyn",
            "action": "openbuiltin",
            "appSlug": "wesyn",
            "searchPrompt": "Wesyn open network Aither Spaces reputation",
            "researchPrompt": "Federated open community networks with earned cryptographic reputation systems",
            "crossLinks": ["aionyn", "eusyra", "aitheros", "aithersearch"],
            "keywords": "wesyn open network reputation spaces worlds forums discord wesyn.org wesyn.io community",
        },
    ]

    # Attach real AitherShop listing metadata onto matching surfaces
    shop_by_id = {str(it["id"]): it for it in (shop_catalog.get("items") or []) if it.get("id")}
    surface_shop_map = {
        "plutus": "agent.plutus",
        "taxdesk": "toolpack.taxdesk",
        "deep-research": "deepresearch_lifetime",
        "aitheros": "aithershell-free",
        "aithershop": "aither_pass_monthly",
        "aithercanvas": "canvas_seat_monthly",
        "prometheus": "agent.prometheus",
        "eusyra": "agent.iris",
        "aitheros-enterprise": "appliance.lite",
    }
    for s in surfaces:
        sku = surface_shop_map.get(s["id"])
        item = shop_by_id.get(sku) if sku else None
        if item is not None:
            s["shopId"] = item["id"]
            s["shopSale"] = item["sale"]
            s["shopPrice"] = _format_shop_price(item)
            s["shopUrl"] = item["shop_url"]

    # Normalize community ownership (strictly openaw | aitherium | wesyn),
    # maturity tier (application = finished/live, project = active/beta/preview/coming soon),
    # and clean directory category labels.
    category_map = {
        "aitheros-enterprise": "Security & Enterprise",
        "aithermesh": "Security & Enterprise",
        "developers": "Development & AI",
        "forge-ide": "Development & AI",
        "mcp-portal": "Development & AI",
        "bricks": "Development & AI",
        "awpack": "Development & AI",
        "awnode": "Development & AI",
        "aitherzero": "Development & AI",
        "aithersearch": "Search & Research",
        "deep-research": "Search & Research",
        "prometheus": "Search & Research",
        "eusyra": "Creative & Media",
        "media-forge": "Creative & Media",
        "aithercanvas": "Creative & Media",
        "aitheros": "Desktop, Mobile & OS",
        "awdesk": "Desktop, Mobile & OS",
        "awnix": "Desktop, Mobile & OS",
        "aitherbrowser": "Desktop, Mobile & OS",
        "awconnect": "Desktop, Mobile & OS",
        "aionyn": "Network & Commerce",
        "wesyn": "Network & Commerce",
        "aithershop": "Network & Commerce",
        "plutus": "Finance",
        "taxdesk": "Finance",
    }
    valid_communities = {"openaw", "aitherium", "wesyn"}
    for s in surfaces:
        comm = s.get("projectSlug") or "aitherium"
        if comm not in valid_communities:
            comm = "openaw"
        s["projectSlug"] = comm
        s["community"] = comm
        st_low = str(s.get("status") or "").strip().lower()
        s["tier"] = "application" if (st_low == "live" and not s.get("comingSoon")) else "project"
        s["appCategory"] = category_map.get(s["id"], "Development & AI")

    enforce_and_verify_bidirectional_crosslinks(surfaces)
    return surfaces


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    mcp_catalog = build_mcp_catalog()
    shop_catalog = build_shop_catalog()
    bricks_catalog = build_bricks_catalog(shop_catalog)
    packs = load_packs()
    aionyn = load_aionyn()
    constellation_discord = load_constellation_discord()
    surfaces = ecosystem_surfaces(mcp_catalog, shop_catalog, bricks_catalog)

    # Write lazy-loaded JSON catalogs (compact for fast CDN/asset delivery)
    OUT_MCP.write_text(json.dumps(mcp_catalog, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    OUT_SHOP.write_text(json.dumps(shop_catalog, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    OUT_BRICKS.write_text(json.dumps(bricks_catalog, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    counts = {
        "packs": len(packs),
        "ecosystem": len(surfaces),
        "aionyn_services": len(aionyn["services"]),
        "constellation_discord": len(constellation_discord),
        "mcp_modules": mcp_catalog["module_count"],
        "mcp_tools": mcp_catalog["tool_count"],
        "shop_items": shop_catalog["total_active"],
        "shop_core": len(shop_catalog["core_ids"]),
        "bricks": bricks_catalog["counts"]["bricks"],
        "guides": bricks_catalog["counts"]["guides"],
        "skills": bricks_catalog["counts"]["skills"],
        "agents": bricks_catalog["counts"]["agents"],
    }

    payload = {
        "counts": counts,
        "packs": packs,
        "ecosystem": surfaces,
        "aionyn": aionyn,
        "constellationDiscord": constellation_discord,
    }
    js = (
        "// Generated by cloudflare/openaw-app/scripts/sync-catalog.py from real repo manifests.\n"
        "// Do not fabricate entries here; edit source YAML/Python manifests and re-run sync-catalog.py.\n"
        f"export const ECOSYSTEM_CATALOG = Object.freeze({json.dumps(payload, indent=2, ensure_ascii=False)});\n"
    )
    OUT_JS.write_text(js, encoding="utf-8")

    cbar_payload = build_constellation_bar_payload()
    cbar_js = render_constellation_bar_js(cbar_payload)
    OUT_CONSTELLATION_BAR.write_text(cbar_js, encoding="utf-8")

    print(
        f"Wrote {OUT_JS.name} ({OUT_JS.stat().st_size:,} B) | "
        f"{OUT_CONSTELLATION_BAR.name} ({OUT_CONSTELLATION_BAR.stat().st_size:,} B: {len(cbar_payload['pills'])} pills + Aionyn, {cbar_payload['registry']['public_bricks']} public bricks) | "
        f"{OUT_MCP.name} ({OUT_MCP.stat().st_size:,} B: {counts['mcp_modules']} modules, {counts['mcp_tools']} tools) | "
        f"{OUT_SHOP.name} ({OUT_SHOP.stat().st_size:,} B: {counts['shop_items']} active, {counts['shop_core']} core) | "
        f"{OUT_BRICKS.name} ({OUT_BRICKS.stat().st_size:,} B: {counts['bricks']} bricks, {counts['guides']} guides, {counts['skills']} skills, {counts['agents']} agents)"
    )


if __name__ == "__main__":
    main()

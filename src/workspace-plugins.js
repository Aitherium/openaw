// openAW Plugins, Connectors, Generic Webhooks & Local Machine (`awbeam` + `awnode`) Bridge
// Surfaces: /plugins, /connectors, /beam, /api/plugins, /api/connectors,
//           /api/projects/:slug/plugins, /api/projects/:slug/webhooks, /api/devices/*
//
// Security invariants:
// - ZERO OAuth access/refresh tokens, PEM private keys, or API secrets are EVER stored in D1.
//   OAuth token custody stays strictly in AitherIdentity / AitherLockbox (`TOKEN_SCOPE="user"`,
//   `PERSONAL_CONNECTORS` named-resolve isolation via `https://aitherium.com/?app=connections`).
// - Remote MCP endpoints & webhook target URLs are fail-closed HTTPS-only (no private/loopback SSRF).
// - Paired machines (`awnode` + `awbeam`) are strictly scoped per authenticated user_id.
// - Clean licensing: `awbeam` ships Apache-2.0 control/rescue orchestration and NEVER vendors GPLv3 binaries.

const _tablesReady = new WeakSet();

const CONNECTIONS_PORTAL_URL = "https://aitherium.com/?app=connections";
const PAIR_RELAY_URL = "https://pair.aitherium.com";

export const CONNECTOR_CATALOG = [
  {
    id: "github",
    name: "GitHub",
    kind: "oauth_connector",
    category: "developer",
    auth_mode: "oauth2_pkce",
    token_scope: "user",
    personal: false,
    status: "live",
    capabilities: ["read", "write", "webhooks"],
    connect_url: `${CONNECTIONS_PORTAL_URL}&provider=github`,
    summary: "Sync repositories, issues, PR checks, and awgit commit attribution per signed-in user."
  },
  {
    id: "google_drive",
    name: "Google Drive",
    kind: "oauth_connector",
    category: "storage",
    auth_mode: "oauth2_pkce",
    token_scope: "user",
    personal: false,
    status: "live",
    capabilities: ["read"],
    connect_url: `${CONNECTIONS_PORTAL_URL}&provider=google_drive`,
    summary: "Read-only Google Drive indexing and AitherOne document import with per-user OAuth2+PKCE."
  },
  {
    id: "slack",
    name: "Slack",
    kind: "oauth_connector",
    category: "communication",
    auth_mode: "oauth2",
    token_scope: "user",
    personal: false,
    status: "wave1_staging",
    capabilities: ["read", "write", "webhooks"],
    connect_url: `${CONNECTIONS_PORTAL_URL}&provider=slack`,
    summary: "Mirror project channels, route Decision Card approvals, and post agent findings to Slack."
  },
  {
    id: "linear",
    name: "Linear",
    kind: "oauth_connector",
    category: "project_management",
    auth_mode: "oauth2",
    token_scope: "user",
    personal: false,
    status: "wave1_staging",
    capabilities: ["read", "write", "webhooks"],
    connect_url: `${CONNECTIONS_PORTAL_URL}&provider=linear`,
    summary: "Two-way task, milestone, and cycle sync between openAW project boards and Linear."
  },
  {
    id: "notion",
    name: "Notion",
    kind: "oauth_connector",
    category: "knowledge",
    auth_mode: "oauth2",
    token_scope: "user",
    personal: false,
    status: "wave1_staging",
    capabilities: ["read", "write"],
    connect_url: `${CONNECTIONS_PORTAL_URL}&provider=notion`,
    summary: "Import and sync Notion pages and databases into AitherOne Docs & Workspace Knowledge."
  },
  {
    id: "microsoft_graph",
    name: "Microsoft 365",
    kind: "oauth_connector",
    category: "productivity",
    auth_mode: "oauth2_pkce",
    token_scope: "user",
    personal: true,
    status: "wave1_staging",
    capabilities: ["read", "write", "personal_data"],
    connect_url: `${CONNECTIONS_PORTAL_URL}&provider=microsoft_graph`,
    summary: "Outlook mail, calendar, and To Do with strict personal-connector isolation (never broadcast to workspace)."
  },
  {
    id: "discord",
    name: "Discord",
    kind: "platform_connector",
    category: "communication",
    auth_mode: "oauth2_bot",
    token_scope: "workspace",
    personal: false,
    status: "live",
    capabilities: ["read", "write", "webhooks"],
    connect_url: "/discord",
    summary: "Connect Discord servers to openAW Spaces, Relay rooms, and Aither agent personas."
  },
  {
    id: "salescompel",
    name: "SalesCompel CRM",
    kind: "platform_connector",
    category: "business",
    auth_mode: "oidc_webhook",
    token_scope: "workspace",
    personal: false,
    status: "live",
    capabilities: ["read", "write", "webhooks"],
    connect_url: "/s/occupysaas",
    summary: "Apache-2.0 CRM integration syncing deals, pipelines, and Fusion delivery triggers."
  },
  {
    id: "zeroauthy",
    name: "ZeroAuthy OIDC",
    kind: "platform_connector",
    category: "identity",
    auth_mode: "oidc",
    token_scope: "workspace",
    personal: false,
    status: "live",
    capabilities: ["read"],
    connect_url: "/api/integrations/zeroauthy/discovery",
    summary: "Apache-2.0 sovereign OIDC identity provider federation for team & appliance SSO."
  },
  {
    id: "signx",
    name: "SignX Envelopes",
    kind: "platform_connector",
    category: "legal",
    auth_mode: "hmac_webhook",
    token_scope: "workspace",
    personal: false,
    status: "live",
    capabilities: ["read", "write", "webhooks"],
    connect_url: "/plugins?q=signx",
    summary: "Signed document envelopes and webhook status updates attached directly to project threads."
  },
  {
    id: "eusyra",
    name: "Eusyra Studio (WebMCP)",
    kind: "mcp_connector",
    category: "creative",
    auth_mode: "pair_code_or_pat",
    token_scope: "user",
    personal: false,
    status: "live",
    capabilities: ["read", "write", "mcp"],
    mcp_endpoint: "https://pair.aitherium.com/mcp",
    connect_url: "https://eusyra.a30.run/",
    summary: "GPU art, music, video & 3D stage studio bridged via 6-char AitherStudioPair Streamable HTTP MCP."
  },
  {
    id: "awbeam",
    name: "awbeam (Sovereign Remote Desktop & Machine Bridge)",
    kind: "device_bridge",
    category: "remote_desktop",
    auth_mode: "device_flow_pair",
    token_scope: "user",
    personal: true,
    status: "live",
    licence: "Apache-2.0",
    capabilities: ["read", "local_exec", "remote_desktop", "nvenc_canary", "rescue_viewer"],
    connect_url: "/plugins#machines",
    summary: "Pair your own PC, laptop, or DGX Spark over AitherMesh with RTX NVENC self-heal, zero-GPU :9449 browser rescue viewer, and TTL-scoped support assist."
  }
];

export const AWPACK_PLUGIN_CATALOG = [
  {
    id: "awbeam",
    name: "awbeam Sovereign Remote Desktop",
    kind: "awpack",
    category: "remote_desktop",
    version: "0.1.0",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 6,
    install_cmd: "adk pack install awbeam && adk pack enable awbeam",
    summary: "Discover AitherMesh hosts, run bounded RTX NVENC canaries, route to always-on :9449 rescue viewers, and gate support-assist grants."
  },
  {
    id: "openaw",
    name: "openAW Collaboration & AitherOne",
    kind: "awpack",
    category: "workspace",
    version: "0.3.1",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 35,
    install_cmd: "adk pack install openaw && adk pack enable openaw",
    summary: "Projects, channels, AitherOne Docs/Sheets/Slides/Notebooks, Dual-Blog Studio, and WorldModel recall."
  },
  {
    id: "core-workspace",
    name: "Core-8 Workspace Pack",
    kind: "awpack",
    category: "workspace",
    version: "0.1.0",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 25,
    install_cmd: "adk pack install core-workspace && adk pack enable core-workspace",
    summary: "Unified tools across Desk, Browser, AitherOne, Strata, Calendar, AitherMail, Messenger, and Company Brain."
  },
  {
    id: "model-forge",
    name: "Aither Model Forge",
    kind: "awpack",
    category: "ai_models",
    version: "1.0.0",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 7,
    install_cmd: "adk pack install model-forge && adk pack enable model-forge",
    summary: "GGUF header X-Ray, license-gated PTQ1_0 / LoRA builds, and managed local awzeal serving."
  },
  {
    id: "awpatch",
    name: "awpatch Signed Security Patches",
    kind: "awpack",
    category: "security",
    version: "0.1.0",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 5,
    install_cmd: "adk pack install awpatch && adk pack enable awpatch",
    summary: "Ed25519 awseal verification, RED->PATCH->GREEN receipts, and atomic rollback snapshots."
  },
  {
    id: "microsec_playbook",
    name: "Awzeal MicroSec Playbook",
    kind: "awpack",
    category: "security",
    version: "0.2.1",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 5,
    install_cmd: "adk pack install microsec_playbook && adk pack enable microsec_playbook",
    summary: "Zero-libc 13 KB WASM / 15 KB ELF security triage runtime and 3h Autonomous SOC bootstrap."
  },
  {
    id: "fusion-coding",
    name: "AitherOS Fusion Coding",
    kind: "awpack",
    category: "developer",
    version: "1.1.0",
    licence: "proprietary",
    tier: "professional",
    shop_sku: "aither_fusion_pro_monthly",
    awseal: "verified",
    tools_count: 4,
    install_cmd: "adk pack install fusion-coding && adk pack enable fusion-coding",
    summary: "Sovereign $0 local multi-tier coding (AitherZeal-35B + DGX Spark + Ignis verifier) and SalesCompel->openAW delivery."
  },
  {
    id: "deep-research",
    name: "Deep Research Studio",
    kind: "awpack",
    category: "research",
    version: "1.1.0",
    licence: "proprietary",
    tier: "pro",
    shop_sku: "deepresearch_lifetime",
    awseal: "verified",
    tools_count: 10,
    install_cmd: "adk pack install deep-research && adk pack enable deep-research",
    summary: "Keyless multi-angle web sweeps, citable knowledge graphs, and Markdown/PDF/DOCX report synthesis."
  },
  {
    id: "proton-dev",
    name: "Proton for Developers",
    kind: "awpack",
    category: "security",
    version: "0.1.0",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 9,
    install_cmd: "adk pack install proton-dev && adk pack enable proton-dev",
    summary: "Audited Proton Pass vault sync, Drive escrow, and Lumo privacy-tier chat."
  },
  {
    id: "business-desk",
    name: "Aither Business Desk & SMB Field Kit",
    kind: "awpack",
    category: "business",
    version: "1.0.0",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 6,
    install_cmd: "adk pack install business-desk && adk pack enable business-desk",
    summary: "Local-first SMB orders, leads, invoicing, follow-ups, and Decision Card morning briefs with zero cloud egress."
  },
  {
    id: "discourse",
    name: "Discourse Community Bridge",
    kind: "awpack",
    category: "communication",
    version: "0.1.0",
    licence: "Apache-2.0",
    tier: "free",
    awseal: "verified",
    tools_count: 18,
    install_cmd: "adk pack install discourse && adk pack enable discourse",
    summary: "Orchestrated self-hosted Discourse forum with OIDC SSO and HMAC-SHA256 webhooks."
  },
  {
    id: "aitherbrowser",
    name: "AitherBrowser",
    kind: "awpack",
    category: "browser",
    version: "0.1.0",
    licence: "proprietary",
    tier: "free",
    awseal: "verified",
    tools_count: 12,
    install_cmd: "adk pack install aitherbrowser && adk pack enable aitherbrowser",
    summary: "Untethered local Chromium driven by pilot_* MCP tools with sessions staying strictly on local disk."
  }
];

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function makePairCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = "";
  for (let i = 0; i < 6; i++) code += alphabet[bytes[i] % alphabet.length];
  return `AWB-${code}`;
}

function cleanSlug(raw) {
  return String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function containsSecretMaterial(obj) {
  const txt = typeof obj === "string" ? obj : JSON.stringify(obj || {});
  return /BEGIN\s+(RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY|ghp_[a-zA-Z0-9]{20,}|gho_[a-zA-Z0-9]{20,}|oaw_pat_[a-zA-Z0-9_-]{12,}|xox[baprs]-[a-zA-Z0-9-]{12,}|sk-[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}/i.test(txt);
}

function validateSafeHttpsUrl(rawUrl) {
  if (!rawUrl) return { ok: false, error: "URL is required" };
  let parsed;
  try {
    parsed = new URL(String(rawUrl).trim());
  } catch {
    return { ok: false, error: "Invalid URL" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Only https:// URLs are permitted" };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^127\.|^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^0\.|^\[?::1\]?$/.test(host)
  ) {
    return { ok: false, error: "Private or loopback URLs are blocked on public Workers" };
  }
  return { ok: true, url: parsed.toString() };
}

function validateMeshOrLanIp(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})$/.test(s)) {
    return s;
  }
  return "";
}

export async function ensurePluginsTables(env) {
  if (!env || !env.DB) return;
  if (_tablesReady.has(env.DB)) return;
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS openaw_workspace_plugins (
      id TEXT PRIMARY KEY,
      project_slug TEXT NOT NULL,
      plugin_id TEXT NOT NULL,
      plugin_kind TEXT NOT NULL DEFAULT 'awpack',
      display_name TEXT NOT NULL DEFAULT '',
      owner_user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'enabled',
      mcp_endpoint TEXT NOT NULL DEFAULT '',
      config_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_slug, plugin_id)
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS openaw_connector_webhooks (
      id TEXT PRIMARY KEY,
      project_slug TEXT NOT NULL,
      plugin_id TEXT NOT NULL,
      event_types_json TEXT NOT NULL DEFAULT '[]',
      target_url TEXT NOT NULL,
      signing_key_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_status TEXT NOT NULL DEFAULT 'ready',
      created_at TEXT NOT NULL
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS openaw_paired_machines (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_handle TEXT NOT NULL DEFAULT '',
      machine_name TEXT NOT NULL DEFAULT '',
      os TEXT NOT NULL DEFAULT 'unknown',
      mesh_ip TEXT NOT NULL DEFAULT '',
      sunshine_nvenc INTEGER NOT NULL DEFAULT 0,
      rescue_port INTEGER NOT NULL DEFAULT 9449,
      transports_json TEXT NOT NULL DEFAULT '[]',
      pairing_code TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending_pair',
      last_seen_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `).run();
  _tablesReady.add(env.DB);
}

export function listCatalog({ kind = "", category = "", q = "" } = {}) {
  const all = [
    ...CONNECTOR_CATALOG,
    ...AWPACK_PLUGIN_CATALOG.map((p) => ({ ...p, status: "live" }))
  ];
  const k = String(kind || "").trim().toLowerCase();
  const c = String(category || "").trim().toLowerCase();
  const query = String(q || "").trim().toLowerCase();
  return all.filter((item) => {
    if (k && item.kind !== k) return false;
    if (c && item.category !== c) return false;
    if (query) {
      const hay = `${item.id} ${item.name} ${item.category} ${item.summary}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

async function resolveUser(req, env, { sessionUser, tokenUser }) {
  if (typeof tokenUser === "function") {
    const tu = await tokenUser(req, env);
    if (tu) return tu;
  }
  if (typeof sessionUser === "function") {
    const su = await sessionUser(req, env);
    if (su) return su;
  }
  return null;
}

export const PLUGINS_CLIENT_JS = `
(function () {
  var ITEMS = [];
  var ACTIVE_KIND = "";
  var grid = document.getElementById("grid");
  var searchEl = document.getElementById("q");
  var pairBtn = document.getElementById("pairBtn");
  var pairOut = document.getElementById("pairOut");

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderCatalog() {
    var q = (searchEl && searchEl.value ? searchEl.value : "").toLowerCase().trim();
    var list = ITEMS.filter(function (x) {
      if (ACTIVE_KIND && x.kind !== ACTIVE_KIND) return false;
      if (q && (x.id + " " + x.name + " " + x.summary + " " + x.category).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    if (!grid) return;
    grid.innerHTML = list.map(function (x) {
      var isLive = !x.status || x.status === 'live';
      var statusLabel = isLive ? 'live' : 'Coming soon';
      return '<article class="card">' +
        '<div class="row">' +
          '<span class="badge">' + esc(x.kind) + '</span>' +
          '<div class="row">' +
            (x.licence ? '<span class="badge apache">' + esc(x.licence) + '</span>' : '') +
            (x.personal ? '<span class="badge personal">personal-isolated</span>' : '') +
            '<span class="badge ' + (isLive ? 'live' : '') + '">' + esc(statusLabel) + '</span>' +
          '</div>' +
        '</div>' +
        '<h3>' + esc(x.name) + '</h3>' +
        '<p>' + esc(x.summary) + '</p>' +
        (x.install_cmd ? '<code>' + esc(x.install_cmd) + '</code>' : '') +
        '<div class="row" style="margin-top:auto">' +
          '<span class="badge">' + esc(x.category) + '</span>' +
          (x.connect_url
            ? (isLive
                ? '<a class="btn primary" href="' + esc(x.connect_url) + '">Connect &rarr;</a>'
                : '<span class="badge">Coming soon</span>')
            : '<span class="badge">' + Number(x.tools_count || 0) + ' tools</span>') +
        '</div>' +
      '</article>';
    }).join("");
  }

  document.querySelectorAll(".tab[data-kind]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ACTIVE_KIND = btn.getAttribute("data-kind") || "";
      document.querySelectorAll(".tab[data-kind]").forEach(function (t) {
        t.classList.toggle("active", t === btn);
      });
      renderCatalog();
    });
  });

  if (searchEl) searchEl.addEventListener("input", renderCatalog);

  if (pairBtn) {
    pairBtn.addEventListener("click", async function () {
      if (pairOut) pairOut.textContent = "Minting 6-char pairing code...";
      try {
        var r = await fetch("/api/devices/pair", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ machine_name: "workstation" })
        });
        var d = await r.json();
        if (!r.ok) {
          if (pairOut) pairOut.textContent = "Sign in on openAW first to mint a pairing code (" + ((d.error && d.error.code) || r.status) + ").";
          return;
        }
        if (pairOut) pairOut.innerHTML = "Pairing code: <code>" + esc(d.pairing_code) + "</code> &middot; Run <code>" + esc(d.cli_command) + "</code>";
      } catch (e) {
        if (pairOut) pairOut.textContent = "Network error minting pairing code.";
      }
    });
  }

  fetch("/api/plugins").then(function (r) { return r.json(); }).then(function (d) {
    ITEMS = d.items || [];
    renderCatalog();
  }).catch(function () {});
})();
`;

export function handlePluginsPage(req, env, url) {
  const origin = (env && env.APP_ORIGIN) || url.origin || "https://www.openaw.org";
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>openAW Plugins, Connectors &amp; awbeam Machine Bridge</title>
<link rel="canonical" href="${origin}/plugins"/>
<meta name="description" content="Connect GitHub, Discord, Google, MCP servers, awpack toolpacks, and your own PC via awbeam inside openAW Workspaces."/>
<style>
  :root{--bg:#07080B;--surface:#0C0E13;--surface2:#11151E;--line:#1E2532;--text:#E2E8F0;--muted:#94A3B8;--cyan:#38BDF8;--emerald:#10B981;--amber:#F59E0B}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,system-ui,-apple-system,sans-serif;line-height:1.5}
  .wrap{max-width:1180px;margin:0 auto;padding:24px 20px 64px}
  header{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:18px;margin-bottom:22px}
  h1{margin:0;font-size:24px;letter-spacing:-.02em}
  .sub{margin:6px 0 0;color:var(--muted);font-size:13.5px;max-width:740px}
  .tabs{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0 18px}
  .tab{background:var(--surface);border:1px solid var(--line);color:var(--muted);padding:7px 14px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer}
  .tab.active{border-color:rgba(56, 189, 248,.55);color:var(--cyan);background:rgba(56, 189, 248,.08)}
  .search{width:100%;max-width:360px;background:var(--surface);border:1px solid var(--line);color:var(--text);padding:8px 12px;border-radius:8px;font-size:13px}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px}
  .card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:10px}
  .row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
  .badge{font-family:'JetBrains Mono',monospace;font-size:11px;padding:2px 7px;border-radius:5px;border:1px solid var(--line);color:var(--muted);background:var(--surface2)}
  .badge.live{border-color:rgba(16,185,129,.45);color:var(--emerald)}
  .badge.personal{border-color:rgba(245,158,11,.45);color:var(--amber)}
  .badge.apache{border-color:rgba(56, 189, 248,.45);color:var(--cyan)}
  .card h3{margin:0;font-size:15px}
  .card p{margin:0;font-size:12.5px;color:var(--muted)}
  code{font-family:'JetBrains Mono',monospace;font-size:11.5px;background:var(--surface2);padding:3px 6px;border-radius:5px;border:1px solid var(--line);word-break:break-all}
  .btn{display:inline-flex;align-items:center;gap:6px;background:var(--surface2);border:1px solid var(--line);color:var(--text);text-decoration:none;padding:6px 11px;border-radius:7px;font-size:12px;font-weight:600;cursor:pointer}
  .btn.primary{border-color:rgba(56, 189, 248,.55);color:var(--cyan)}
  .panel{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px;margin-bottom:20px}
</style>
</head><body>
<div class="wrap">
  <header>
    <div>
      <h1>openAW Plugins, Connectors &amp; awbeam Machine Bridge</h1>
      <p class="sub">Connect OAuth services once via Aionyn/Lockbox (per-user token isolation, zero tokens in D1), mount Streamable HTTP MCP servers, install signed <code>awpack</code> toolpacks, or pair your own machine for <code>awbeam</code> sovereign remote desktop + RTX NVENC self-heal.</p>
    </div>
    <div class="row">
      <a class="btn" href="${origin}/">openAW Hub</a>
      <a class="btn primary" href="${CONNECTIONS_PORTAL_URL}" target="_blank" rel="noreferrer">Aionyn OAuth Vault &rarr;</a>
    </div>
  </header>

  <section class="panel" id="machines">
    <div class="row">
      <div><strong>Connect My Machine (awbeam + awnode)</strong> &middot; <span class="badge apache">Apache-2.0 Control Plane</span> <span class="badge live">:9449 CPU Rescue Ready</span></div>
      <button class="btn primary" id="pairBtn">+ Pair Local Machine</button>
    </div>
    <p class="sub" style="margin-top:8px">Pair your Windows/Linux/DGX workstation via 6-character code or <code>adk login</code>. Gets RTX NVENC canary health, automatic <code>:9449</code> CPU rescue viewer fallback if GPU drivers wedge, and one-click <code>awnix-remote connect</code>.</p>
    <div id="pairOut" style="margin-top:10px;font-size:12.5px;color:var(--muted)"></div>
  </section>

  <div class="row" style="margin-bottom:14px">
    <div class="tabs">
      <button class="tab active" data-kind="">All</button>
      <button class="tab" data-kind="oauth_connector">OAuth Connectors</button>
      <button class="tab" data-kind="awpack">awpack Toolpacks</button>
      <button class="tab" data-kind="platform_connector">Platform &amp; MCP</button>
      <button class="tab" data-kind="device_bridge">awbeam &amp; Devices</button>
    </div>
    <input class="search" id="q" aria-label="Filter plugins, connectors, and awbeam devices" placeholder="Filter plugins, connectors, awbeam..."/>
  </div>

  <div class="grid" id="grid"></div>
</div>
<script src="/api/plugins/client.js" defer></script>
</body></html>`;
  return new Response(req.method === "HEAD" ? null : html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" }
  });
}

export async function handlePluginsRoute(req, env, ctx, url, helpers) {
  const { json, errorResponse, readJson, sessionUser, tokenUser, appOrigin } = helpers;
  const p = url.pathname;
  const m = req.method.toUpperCase();
  const origin = typeof appOrigin === "function" ? appOrigin(env) : (url.origin || "https://www.openaw.org");

  if (p === "/api/plugins/client.js" && (m === "GET" || m === "HEAD")) {
    return new Response(m === "HEAD" ? null : PLUGINS_CLIENT_JS, {
      status: 200,
      headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300" }
    });
  }

  if (p === "/api/plugins" && m === "GET") {
    const items = listCatalog({
      kind: url.searchParams.get("kind") || "",
      category: url.searchParams.get("category") || "",
      q: url.searchParams.get("q") || ""
    });
    return json({
      ok: true,
      count: items.length,
      connectors_count: CONNECTOR_CATALOG.length,
      awpacks_count: AWPACK_PLUGIN_CATALOG.length,
      mcp_endpoint: `${origin}/mcp`,
      oauth_portal_url: CONNECTIONS_PORTAL_URL,
      pair_relay_url: PAIR_RELAY_URL,
      items
    });
  }

  if (p === "/api/connectors" && m === "GET") {
    return json({
      ok: true,
      token_scope: "user",
      personal_isolation: true,
      custody: "aither_identity_lockbox_zero_d1_tokens",
      connect_base_url: CONNECTIONS_PORTAL_URL,
      count: CONNECTOR_CATALOG.length,
      connectors: CONNECTOR_CATALOG
    });
  }

  // Project-scoped installed plugins & remote MCP connectors
  const projPlugMatch = /^\/api\/projects\/([^/]+)\/plugins(?:\/([^/]+))?\/?$/.exec(p);
  if (projPlugMatch) {
    await ensurePluginsTables(env);
    const slug = cleanSlug(projPlugMatch[1]);
    const instId = projPlugMatch[2] || "";
    if (!slug) return errorResponse(400, "invalid_slug", "Invalid project slug");
    const user = await resolveUser(req, env, { sessionUser, tokenUser });
    if (!user) return errorResponse(401, "unauthorized", "Authentication required");

    if (m === "GET" && !instId) {
      const rows = (await env.DB.prepare(
        "SELECT id, project_slug, plugin_id, plugin_kind, display_name, owner_user_id, status, mcp_endpoint, config_json, created_at, updated_at FROM openaw_workspace_plugins WHERE project_slug = ? ORDER BY created_at DESC"
      ).bind(slug).all()).results || [];
      return json({
        ok: true,
        project_slug: slug,
        count: rows.length,
        plugins: rows.map((r) => ({ ...r, config: JSON.parse(r.config_json || "{}") }))
      });
    }

    if (m === "POST" && !instId) {
      const body = (await readJson(req)) || {};
      if (containsSecretMaterial(body)) {
        return errorResponse(400, "secret_rejected", "Raw tokens or private keys cannot be stored in openAW D1; bind OAuth via Aionyn/Lockbox.");
      }
      const pluginId = cleanSlug(body.plugin_id);
      if (!pluginId) return errorResponse(400, "invalid_plugin_id", "plugin_id is required");
      const kind = String(body.plugin_kind || "awpack").trim().toLowerCase();
      if (!["awpack", "oauth_connector", "platform_connector", "mcp_connector", "device_bridge"].includes(kind)) {
        return errorResponse(400, "invalid_kind", "Unsupported plugin_kind");
      }
      let mcpEndpoint = "";
      if (body.mcp_endpoint) {
        const chk = validateSafeHttpsUrl(body.mcp_endpoint);
        if (!chk.ok) return errorResponse(400, "invalid_mcp_endpoint", chk.error);
        mcpEndpoint = chk.url;
      }
      const catalogHit = listCatalog().find((x) => x.id === pluginId);
      const displayName = String(body.display_name || (catalogHit && catalogHit.name) || pluginId).slice(0, 120);
      const cfg = body.config && typeof body.config === "object" ? body.config : {};
      const now = new Date().toISOString();
      const id = makeId("plg");
      await env.DB.prepare(`
        INSERT INTO openaw_workspace_plugins
          (id, project_slug, plugin_id, plugin_kind, display_name, owner_user_id, status, mcp_endpoint, config_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'enabled', ?, ?, ?, ?)
        ON CONFLICT(project_slug, plugin_id) DO UPDATE SET
          plugin_kind = excluded.plugin_kind,
          display_name = excluded.display_name,
          status = 'enabled',
          mcp_endpoint = excluded.mcp_endpoint,
          config_json = excluded.config_json,
          updated_at = excluded.updated_at
      `).bind(id, slug, pluginId, kind, displayName, user.id, mcpEndpoint, JSON.stringify(cfg), now, now).run();
      const row = await env.DB.prepare(
        "SELECT id, project_slug, plugin_id, plugin_kind, display_name, status, mcp_endpoint, config_json, updated_at FROM openaw_workspace_plugins WHERE project_slug = ? AND plugin_id = ?"
      ).bind(slug, pluginId).first();
      return json({ ok: true, plugin: { ...row, config: JSON.parse(row.config_json || "{}") } }, 201);
    }

    if (m === "DELETE" && instId) {
      await env.DB.prepare(
        "DELETE FROM openaw_workspace_plugins WHERE project_slug = ? AND (id = ? OR plugin_id = ?)"
      ).bind(slug, instId, cleanSlug(instId)).run();
      return json({ ok: true, deleted: instId });
    }
  }

  // Generic HMAC-SHA256 webhook subscriptions per project
  const whMatch = /^\/api\/projects\/([^/]+)\/webhooks(?:\/([^/]+))?\/?$/.exec(p);
  if (whMatch) {
    await ensurePluginsTables(env);
    const slug = cleanSlug(whMatch[1]);
    const whId = whMatch[2] || "";
    if (!slug) return errorResponse(400, "invalid_slug", "Invalid project slug");
    const user = await resolveUser(req, env, { sessionUser, tokenUser });
    if (!user) return errorResponse(401, "unauthorized", "Authentication required");

    if (m === "GET" && !whId) {
      const rows = (await env.DB.prepare(
        "SELECT id, project_slug, plugin_id, event_types_json, target_url, signing_key_id, enabled, last_status, created_at FROM openaw_connector_webhooks WHERE project_slug = ? ORDER BY created_at DESC"
      ).bind(slug).all()).results || [];
      return json({
        ok: true,
        project_slug: slug,
        webhooks: rows.map((r) => ({ ...r, event_types: JSON.parse(r.event_types_json || "[]") }))
      });
    }

    if (m === "POST" && !whId) {
      const body = (await readJson(req)) || {};
      if (containsSecretMaterial(body)) {
        return errorResponse(400, "secret_rejected", "Raw signing secrets cannot be posted into D1; reference a Lockbox signing_key_id.");
      }
      const chk = validateSafeHttpsUrl(body.target_url);
      if (!chk.ok) return errorResponse(400, "invalid_target_url", chk.error);
      const pluginId = cleanSlug(body.plugin_id || "custom");
      const events = Array.isArray(body.event_types) ? body.event_types.map((e) => String(e).trim()).filter(Boolean).slice(0, 24) : ["project.updated"];
      const id = makeId("whk");
      const keyId = makeId("hmackey");
      const now = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO openaw_connector_webhooks
          (id, project_slug, plugin_id, event_types_json, target_url, signing_key_id, owner_user_id, enabled, last_status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'ready', ?)
      `).bind(id, slug, pluginId, JSON.stringify(events), chk.url, keyId, user.id, now).run();
      return json({
        ok: true,
        webhook: { id, project_slug: slug, plugin_id: pluginId, event_types: events, target_url: chk.url, signing_key_id: keyId, enabled: 1 }
      }, 201);
    }

    if (m === "DELETE" && whId) {
      await env.DB.prepare(
        "DELETE FROM openaw_connector_webhooks WHERE project_slug = ? AND id = ?"
      ).bind(slug, whId).run();
      return json({ ok: true, deleted: whId });
    }
  }

  // Paired Local Machines (`awbeam` + `awnode`) — strictly per-user
  if (p === "/api/devices" && m === "GET") {
    await ensurePluginsTables(env);
    const user = await resolveUser(req, env, { sessionUser, tokenUser });
    if (!user) return errorResponse(401, "unauthorized", "Authentication required");
    const rows = (await env.DB.prepare(
      "SELECT id, machine_name, os, mesh_ip, sunshine_nvenc, rescue_port, transports_json, pairing_code, status, last_seen_at, created_at FROM openaw_paired_machines WHERE user_id = ? ORDER BY last_seen_at DESC"
    ).bind(user.id).all()).results || [];
    return json({
      ok: true,
      count: rows.length,
      machines: rows.map((r) => ({
        ...r,
        sunshine_nvenc: Boolean(r.sunshine_nvenc),
        transports: JSON.parse(r.transports_json || "[]"),
        connect_cmd: r.mesh_ip ? `awnix-remote connect ${r.mesh_ip}` : null,
        rescue_url: r.mesh_ip ? `http://${r.mesh_ip}:${r.rescue_port || 9449}/` : null
      }))
    });
  }

  if (p === "/api/devices/pair" && m === "POST") {
    await ensurePluginsTables(env);
    const user = await resolveUser(req, env, { sessionUser, tokenUser });
    if (!user) return errorResponse(401, "unauthorized", "Authentication required");
    const body = (await readJson(req)) || {};
    const machineName = String(body.machine_name || "workstation").trim().slice(0, 64) || "workstation";
    const id = makeId("dev");
    const code = makePairCode();
    const now = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO openaw_paired_machines
        (id, user_id, user_handle, machine_name, os, mesh_ip, sunshine_nvenc, rescue_port, transports_json, pairing_code, status, last_seen_at, created_at)
      VALUES (?, ?, ?, ?, ?, '', 0, 9449, '[]', ?, 'pending_pair', ?, ?)
    `).bind(id, user.id, user.login || "", machineName, String(body.os || "unknown").slice(0, 32), code, now, now).run();
    return json({
      ok: true,
      device_id: id,
      pairing_code: code,
      relay_url: PAIR_RELAY_URL,
      cli_command: `adk login && adk pack enable awbeam && openaw pair ${code}`
    }, 201);
  }

  if (p === "/api/devices/register" && m === "POST") {
    await ensurePluginsTables(env);
    const user = await resolveUser(req, env, { sessionUser, tokenUser });
    if (!user) return errorResponse(401, "unauthorized", "Authentication required");
    const body = (await readJson(req)) || {};
    const code = String(body.pairing_code || "").trim().toUpperCase();
    const meshIp = validateMeshOrLanIp(body.mesh_ip);
    const machineName = String(body.machine_name || "workstation").trim().slice(0, 64);
    const osName = String(body.os || "linux").trim().slice(0, 32);
    const nvenc = body.sunshine_nvenc ? 1 : 0;
    const rescuePort = Math.max(1024, Math.min(65535, Number(body.rescue_port || 9449) || 9449));
    const transports = Array.isArray(body.transports) ? body.transports.map(String).slice(0, 8) : [];
    const now = new Date().toISOString();

    if (code) {
      const existing = await env.DB.prepare(
        "SELECT id FROM openaw_paired_machines WHERE pairing_code = ? AND user_id = ?"
      ).bind(code, user.id).first();
      if (!existing) return errorResponse(404, "pairing_code_not_found", "Pairing code not found for this account");
      await env.DB.prepare(`
        UPDATE openaw_paired_machines
        SET machine_name = ?, os = ?, mesh_ip = ?, sunshine_nvenc = ?, rescue_port = ?, transports_json = ?, status = 'online', last_seen_at = ?
        WHERE id = ? AND user_id = ?
      `).bind(machineName, osName, meshIp, nvenc, rescuePort, JSON.stringify(transports), now, existing.id, user.id).run();
      return json({
        ok: true,
        device_id: existing.id,
        status: "online",
        mesh_ip: meshIp,
        connect_cmd: meshIp ? `awnix-remote connect ${meshIp}` : null,
        rescue_url: meshIp ? `http://${meshIp}:${rescuePort}/` : null
      });
    }

    const id = makeId("dev");
    await env.DB.prepare(`
      INSERT INTO openaw_paired_machines
        (id, user_id, user_handle, machine_name, os, mesh_ip, sunshine_nvenc, rescue_port, transports_json, pairing_code, status, last_seen_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'online', ?, ?)
    `).bind(id, user.id, user.login || "", machineName, osName, meshIp, nvenc, rescuePort, JSON.stringify(transports), now, now).run();
    return json({
      ok: true,
      device_id: id,
      status: "online",
      mesh_ip: meshIp,
      connect_cmd: meshIp ? `awnix-remote connect ${meshIp}` : null,
      rescue_url: meshIp ? `http://${meshIp}:${rescuePort}/` : null
    }, 201);
  }

  const devDelMatch = /^\/api\/devices\/([^/]+)\/?$/.exec(p);
  if (devDelMatch && m === "DELETE") {
    await ensurePluginsTables(env);
    const user = await resolveUser(req, env, { sessionUser, tokenUser });
    if (!user) return errorResponse(401, "unauthorized", "Authentication required");
    await env.DB.prepare(
      "DELETE FROM openaw_paired_machines WHERE id = ? AND user_id = ?"
    ).bind(devDelMatch[1], user.id).run();
    return json({ ok: true, deleted: devDelMatch[1] });
  }

  return null;
}

export const PLUGINS_MCP_TOOLS = [
  {
    name: "list_plugins",
    title: "List openAW Plugins & awpack Toolpacks",
    description: "Browse the openAW plugins, OAuth connectors, awbeam device bridge, and first-party awpack toolpacks.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", description: "Optional filter: oauth_connector | platform_connector | mcp_connector | device_bridge | awpack" },
        q: { type: "string", description: "Optional keyword search" }
      }
    }
  },
  {
    name: "list_connectors",
    title: "List openAW OAuth & Platform Connectors",
    description: "List available OAuth2+PKCE and platform connectors with per-user token isolation and Aionyn connect links.",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "install_workspace_plugin",
    title: "Install Plugin or Remote MCP Server into Workspace",
    description: "Enable a catalog plugin or verified https:// remote MCP server on an openAW project workspace (no raw secrets).",
    inputSchema: {
      type: "object",
      required: ["project_slug", "plugin_id"],
      properties: {
        project_slug: { type: "string" },
        plugin_id: { type: "string" },
        plugin_kind: { type: "string" },
        mcp_endpoint: { type: "string" }
      }
    }
  },
  {
    name: "list_paired_machines",
    title: "List Paired awbeam / awnode Machines",
    description: "List the signed-in user's paired local machines with AitherMesh IPs, RTX NVENC status, and :9449 rescue URLs.",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "pair_machine_code",
    title: "Mint awbeam Machine Pairing Code",
    description: "Mint a 6-character ephemeral pairing code to connect a Windows/Linux/DGX workstation to openAW.",
    inputSchema: {
      type: "object",
      properties: {
        machine_name: { type: "string" },
        os: { type: "string" }
      }
    }
  }
];

export async function handlePluginsMcpTool(name, args, { env, user, need, ToolError, appOrigin }) {
  if (name === "list_plugins") {
    const items = listCatalog({ kind: args.kind || "", q: args.q || "" });
    return { ok: true, count: items.length, items };
  }
  if (name === "list_connectors") {
    return {
      ok: true,
      token_scope: "user",
      personal_isolation: true,
      connect_base_url: CONNECTIONS_PORTAL_URL,
      connectors: CONNECTOR_CATALOG
    };
  }
  if (name === "install_workspace_plugin") {
    need("write");
    await ensurePluginsTables(env);
    if (containsSecretMaterial(args)) throw new ToolError("Raw secrets cannot be stored in D1; use Aionyn OAuth/Lockbox.");
    const slug = cleanSlug(args.project_slug);
    const pluginId = cleanSlug(args.plugin_id);
    if (!slug || !pluginId) throw new ToolError("project_slug and plugin_id are required");
    let mcpEndpoint = "";
    if (args.mcp_endpoint) {
      const chk = validateSafeHttpsUrl(args.mcp_endpoint);
      if (!chk.ok) throw new ToolError(chk.error);
      mcpEndpoint = chk.url;
    }
    const now = new Date().toISOString();
    const id = makeId("plg");
    const kind = String(args.plugin_kind || "awpack");
    const catalogHit = listCatalog().find((x) => x.id === pluginId);
    const displayName = (catalogHit && catalogHit.name) || pluginId;
    await env.DB.prepare(`
      INSERT INTO openaw_workspace_plugins
        (id, project_slug, plugin_id, plugin_kind, display_name, owner_user_id, status, mcp_endpoint, config_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'enabled', ?, '{}', ?, ?)
      ON CONFLICT(project_slug, plugin_id) DO UPDATE SET status='enabled', mcp_endpoint=excluded.mcp_endpoint, updated_at=excluded.updated_at
    `).bind(id, slug, pluginId, kind, displayName, user.id, mcpEndpoint, now, now).run();
    return { ok: true, project_slug: slug, plugin_id: pluginId, status: "enabled", mcp_endpoint: mcpEndpoint || null };
  }
  if (name === "list_paired_machines") {
    need("read");
    await ensurePluginsTables(env);
    const rows = (await env.DB.prepare(
      "SELECT id, machine_name, os, mesh_ip, sunshine_nvenc, rescue_port, transports_json, status, last_seen_at FROM openaw_paired_machines WHERE user_id = ? ORDER BY last_seen_at DESC"
    ).bind(user.id).all()).results || [];
    return {
      ok: true,
      count: rows.length,
      machines: rows.map((r) => ({
        ...r,
        sunshine_nvenc: Boolean(r.sunshine_nvenc),
        transports: JSON.parse(r.transports_json || "[]"),
        rescue_url: r.mesh_ip ? `http://${r.mesh_ip}:${r.rescue_port || 9449}/` : null
      }))
    };
  }
  if (name === "pair_machine_code") {
    need("write");
    await ensurePluginsTables(env);
    const id = makeId("dev");
    const code = makePairCode();
    const now = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO openaw_paired_machines
        (id, user_id, user_handle, machine_name, os, mesh_ip, sunshine_nvenc, rescue_port, transports_json, pairing_code, status, last_seen_at, created_at)
      VALUES (?, ?, ?, ?, ?, '', 0, 9449, '[]', ?, 'pending_pair', ?, ?)
    `).bind(id, user.id, user.login || "", String(args.machine_name || "workstation").slice(0, 64), String(args.os || "unknown").slice(0, 32), code, now, now).run();
    return { ok: true, device_id: id, pairing_code: code, openaw_url: `${appOrigin(env)}/plugins#machines` };
  }
  return null;
}

export const PLUGINS_OPENAPI_PATHS = {
  "/api/plugins": { get: { summary: "Browse openAW plugins, OAuth connectors, awbeam device bridge, and first-party awpack toolpacks" } },
  "/api/connectors": { get: { summary: "List Wave-1 OAuth2+PKCE and platform connectors with per-user Lockbox token isolation" } },
  "/api/projects/{slug}/plugins": {
    get: { summary: "List installed plugins and remote MCP servers in a workspace" },
    post: { summary: "Install a plugin or verified https:// remote MCP server into a workspace" }
  },
  "/api/projects/{slug}/plugins/{id}": { delete: { summary: "Uninstall a plugin from a workspace" } },
  "/api/projects/{slug}/webhooks": {
    get: { summary: "List generic HMAC webhook subscriptions for a workspace" },
    post: { summary: "Register a verified https:// HMAC webhook subscription for a workspace" }
  },
  "/api/projects/{slug}/webhooks/{id}": { delete: { summary: "Delete a workspace webhook subscription" } },
  "/api/devices": { get: { summary: "List authenticated user's paired awbeam/awnode machines" } },
  "/api/devices/pair": { post: { summary: "Mint a 6-character pairing code to link a local machine to openAW" } },
  "/api/devices/register": { post: { summary: "Register or heartbeat a paired local machine's AitherMesh IP, NVENC, and :9449 rescue status" } },
  "/api/devices/{id}": { delete: { summary: "Unpair a local machine" } }
};

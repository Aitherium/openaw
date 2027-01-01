// Tenant- and workspace-scoped World/Project Apps, Services & Plugins registry,
// plus bidirectional AitherRelay & Discord (channel + DM) bridge endpoints for openAW.

const VALID_KINDS = new Set(["app", "service", "plugin", "pack", "link"]);
const VALID_SCOPES = new Set(["world", "project", "member"]);
const VALID_ACCESS_MODES = new Set(["public", "members", "roles", "paid"]);
const VALID_BILLING_INTERVALS = new Set(["one_time", "monthly"]);
const CURRENCY_RE = /^[A-Z]{3}$/;
const VALID_DIRECTIONS = new Set(["inbound", "outbound", "bidirectional"]);
const VALID_BOT_HANDLES = new Set(["aither", "urbot", "atlas", "demiurge", "lyra", "hera", "iris", "saga", "vera"]);
const VALID_COMMUNITY_STAGES = new Set(["observe", "hide", "full", "off"]);
const VALID_BOT_COMMANDS = new Set([
  "post", "announce", "approval_card", "set_stage", "sync_mirror",
  "voice_join", "voice_leave", "voice_notes", "rehandle", "health", "configure",
  "toggle_plugin", "set_mirror", "configure_watch", "set_roles", "test_prompt"
]);
const VALID_VOICE_NOTES_ACTIONS = new Set(["start", "stop", "status"]);
const SECRET_PATTERN = /(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bot\s+[A-Za-z0-9._-]{40,})/;

const appsTablesReady = new WeakSet();

export async function ensureWorkspaceAppsTables(env) {
  if (!env || !env.DB) return;
  if (appsTablesReady.has(env.DB)) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS project_apps (
      id              TEXT PRIMARY KEY,
      project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      kind            TEXT NOT NULL DEFAULT 'app' CHECK (kind IN ('app','service','plugin','pack','link')),
      slug            TEXT NOT NULL,
      name            TEXT NOT NULL,
      description     TEXT NOT NULL DEFAULT '',
      url             TEXT NOT NULL DEFAULT '',
      badge           TEXT NOT NULL DEFAULT '',
      icon            TEXT NOT NULL DEFAULT '',
      scope           TEXT NOT NULL DEFAULT 'world' CHECK (scope IN ('world','project','member')),
      subproject_slug TEXT NOT NULL DEFAULT '',
      tenant_id       TEXT NOT NULL DEFAULT '',
      workspace_slug  TEXT NOT NULL DEFAULT '',
      owner_user_id   TEXT NOT NULL DEFAULT '',
      config_json     TEXT NOT NULL DEFAULT '{}',
      pinned          INTEGER NOT NULL DEFAULT 0,
      position        INTEGER NOT NULL DEFAULT 100,
      created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      access_mode     TEXT NOT NULL DEFAULT 'members',
      allowed_roles_json TEXT NOT NULL DEFAULT '[]',
      price_cents     INTEGER NOT NULL DEFAULT 0,
      currency        TEXT NOT NULL DEFAULT 'USD',
      billing_interval TEXT NOT NULL DEFAULT 'one_time',
      auto_role_id    TEXT NOT NULL DEFAULT ''
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_project_apps_proj ON project_apps(project_id, scope, position)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS discord_channel_bridges (
      id                   TEXT PRIMARY KEY,
      project_id           TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      guild_id             TEXT NOT NULL DEFAULT '',
      guild_name           TEXT NOT NULL DEFAULT '',
      discord_channel_id   TEXT NOT NULL DEFAULT '',
      discord_channel_name TEXT NOT NULL DEFAULT '',
      openaw_channel_key   TEXT NOT NULL DEFAULT 'general',
      direction            TEXT NOT NULL DEFAULT 'bidirectional' CHECK (direction IN ('inbound','outbound','bidirectional')),
      sync_threads         INTEGER NOT NULL DEFAULT 1,
      sync_dms             INTEGER NOT NULL DEFAULT 0,
      webhook_url          TEXT NOT NULL DEFAULT '',
      tenant_id            TEXT NOT NULL DEFAULT '',
      enabled              INTEGER NOT NULL DEFAULT 1,
      created_by           TEXT NOT NULL DEFAULT '',
      created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_discord_bridges_proj ON discord_channel_bridges(project_id, enabled)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS discord_bot_configs (
      project_id               TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      guild_id                 TEXT NOT NULL DEFAULT '',
      bot_handle               TEXT NOT NULL DEFAULT 'aither',
      bot_name                 TEXT NOT NULL DEFAULT 'Aither Bot',
      enabled                  INTEGER NOT NULL DEFAULT 1,
      community_stage          TEXT NOT NULL DEFAULT 'observe',
      persona_mode             TEXT NOT NULL DEFAULT 'workspace-interface',
      model_profile            TEXT NOT NULL DEFAULT 'aitherzeal-35b',
      system_prompt            TEXT NOT NULL DEFAULT '',
      status_channel_id        TEXT NOT NULL DEFAULT '',
      ops_channel_id           TEXT NOT NULL DEFAULT '',
      bot_channel_id           TEXT NOT NULL DEFAULT '',
      auto_reply_channels_json TEXT NOT NULL DEFAULT '[]',
      mirror_channels_json     TEXT NOT NULL DEFAULT '[]',
      capabilities_json        TEXT NOT NULL DEFAULT '{}',
      updated_by               TEXT NOT NULL DEFAULT '',
      created_at               TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at               TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS discord_bot_commands (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      guild_id      TEXT NOT NULL DEFAULT '',
      bot_handle    TEXT NOT NULL DEFAULT 'aither',
      action        TEXT NOT NULL,
      channel_id    TEXT NOT NULL DEFAULT '',
      payload_json  TEXT NOT NULL DEFAULT '{}',
      status        TEXT NOT NULL DEFAULT 'queued',
      response_json TEXT NOT NULL DEFAULT '{}',
      actor_login   TEXT NOT NULL DEFAULT '',
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_discord_bot_cmds_proj ON discord_bot_commands(project_id, created_at DESC)`)
  ]);
  for (const [col, def] of [
    ["access_mode", "TEXT NOT NULL DEFAULT 'members'"],
    ["allowed_roles_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["price_cents", "INTEGER NOT NULL DEFAULT 0"],
    ["currency", "TEXT NOT NULL DEFAULT 'USD'"],
    ["billing_interval", "TEXT NOT NULL DEFAULT 'one_time'"],
    ["auto_role_id", "TEXT NOT NULL DEFAULT ''"]
  ]) {
    try {
      await env.DB.prepare(`ALTER TABLE project_apps ADD COLUMN ${col} ${def}`).run();
    } catch {
      // Column already exists
    }
  }
  appsTablesReady.add(env.DB);
}

export const CATALOG_PRESETS = [
  { kind: "app", slug: "business-desk", name: "Aither Business Desk", badge: "Business", icon: "BD", url: "/business", description: "Self-hosted AI staff ($0 local AitherCore), AitherOne Office Suite, Switch-from-Claude importer & .WORKFORCE Agent Twins." },
  { kind: "app", slug: "aitheros-online", name: "AitherOS Online", badge: "Living Desktop", icon: "OS", url: "/#c=__os__", description: "aitherium.com/os-style Living Desktop inside openAW — flip seamlessly between Company Workspace and Personal Workstation." },
  { kind: "app", slug: "awsh", name: "awsh Terminals", badge: "Shell & Harnesses", icon: "SH", url: "/#c=__terminals__", description: "Multi-tab terminal & coding harness multiplexer over AitherMesh, awtunnel & AitherTunnel (a30.link)." },
  { kind: "app", slug: "aitherbrowser", name: "AitherBrowser", badge: "Sandboxed Web", icon: "AB", url: "/#c=__browser__", tab_key: "__browser__", description: "Sandboxed remote browser on the sovereign AitherOS edge with SSRF guard, safe-action whitelist and private or Space-shared bookmarks." },
  { kind: "app", slug: "aithernexus", name: "AitherNexus", badge: "RAG & MCP", icon: "NX", url: "/#c=__nexus__", tab_key: "__nexus__", description: "Sovereign multi-tenant semantic knowledge base, RAG grounding for AI Chat, and self-serve scoped awnx_* API keys & MCP." },
  { kind: "app", slug: "aithersense", name: "AitherSense", badge: "Telemetry & MCP", icon: "SN", url: "/#c=__sense__", tab_key: "__sense__", description: "Tenant-isolated affect/mood context, structured pain signals, circuit breakers, and scoped awns_* API keys & MCP." },
  { kind: "app", slug: "aitherchat", name: "AitherChat", badge: "OpenAI API & Chat", icon: "AC", url: "/#c=__chat__", tab_key: "__chat__", description: "Sovereign local-GPU chat with model selector, Nexus RAG citations, Sense grounding, SSE streaming & awch_* OpenAI-compatible API." },
  { kind: "app", slug: "aitheraeon", name: "AitherAeon", badge: "Council & Routines", icon: "AE", url: "/#c=__aeon__", tab_key: "__aeon__", description: "Customer-customizable multi-agent runtime: tenant personas, steerable council sessions, routines/wills & scoped awae_* MCP." },
  { kind: "service", slug: "mesh-beam", name: "Mesh & Beam — AitherMesh, awbeam & awtunnel", badge: "Device RBAC", icon: "MB", url: "/#c=__mesh__", description: "Multi-plane Sovereign Mesh, One-Way Trusts, granular per-device Headscale RBAC, awbeam 4K remote desktop & awtunnel forwards." },
  { kind: "app", slug: "aitheros", name: "AitherOS Living Desktop", badge: "Platform", icon: "AO", url: "https://app.aitherium.com/", description: "Full sovereign desktop, agents, awdesk, Strata files & Lockbox." },
  { kind: "app", slug: "aitherone", name: "AitherOne Docs", badge: "Docs", icon: "1", url: "/one", description: "Collaborative notebooks, Markdown docs & project databases." },
  { kind: "app", slug: "gargbot", name: "GargBot Portal", badge: "Tenant App", icon: "GB", url: "https://garg.aitherium.com/", description: "Company brain — RAG search, staff resumes, projects & proposals." },
  { kind: "app", slug: "gargtracker", name: "GargTracker", badge: "Qualifications", icon: "GT", url: "https://garg.aitherium.com/?app=gargtracker", description: "3-bucket licenses/certificates/degrees, HR renewals, Paylocity v2 & board verification." },
  { kind: "service", slug: "film-desk", name: "Film Desk & DarkMatter", badge: "Service", icon: "FD", url: "https://garg.aitherium.com/?app=film", description: "Photorealistic 3D construction films & media handoffs." },
  { kind: "service", slug: "aither-relay", name: "AitherRelay Comms", badge: "Comms", icon: "AR", url: "https://relay.aitherium.com/", description: "Real-time sovereign rooms, DMs, agent mentions & Discord bridge." },
  { kind: "app", slug: "salescompel", name: "SalesCompel CRM (OccupySaaS)", badge: "OccupySaaS · CRM", icon: "SC", url: "https://crm.aitherium.com/", description: "Apache-2.0 clean-room Salesforce CRM drop-in replacement (v0.1.1 Beta) for deals, contacts, SOQL & openAW GTM pipelines." },
  { kind: "service", slug: "zeroauthy", name: "ZeroAuthy IdP (OccupySaaS)", badge: "OccupySaaS · Identity", icon: "ZA", url: "https://zeroauthy.aitherium.com/admin/", description: "Apache-2.0 clean-room Auth0 OIDC/MFA identity provider (v1.0.0 Stable) with openAW Space RBAC sync." },
  { kind: "app", slug: "gidora", name: "Gidora Issue Tracker (OccupySaaS)", badge: "OccupySaaS · Jira", icon: "GD", url: "/#c=__tasks__", description: "Apache-2.0 clean-room Jira Cloud REST API drop-in replacement (v0.2.0-rc.1) for boards, sprints, JQL & workspace tasks." },
  { kind: "app", slug: "servidora", name: "Servidora ITSM (OccupySaaS)", badge: "OccupySaaS · ITSM", icon: "SV", url: "/#c=__servidora__", tab_key: "__servidora__", description: "Apache-2.0 clean-room ServiceNow-compatible ITSM & Help Desk for incidents, problems, service catalog, SLAs, W1 flows, portal & AI triage." },
  { kind: "app", slug: "sophidora", name: "Sophidora Knowledge (OccupySaaS)", badge: "OccupySaaS · Wiki", icon: "SP", url: "/#c=__sophidora__", tab_key: "__sophidora__", description: "Apache-2.0 clean-room Team Wiki & Knowledge Base with spaces, SHA-256 revision history, full-text search, Servidora S6 linking & AI drafts." },
  { kind: "app", slug: "whisperwell", name: "Whisperwell Chat (OccupySaaS)", badge: "OccupySaaS · Chat", icon: "WW", url: "/#c=__whisperwell__", tab_key: "__whisperwell__", description: "Apache-2.0 clean-room Zulip-compatible topic-threaded team chat with Hydra cross-app linkifiers & AitherRelay bridge." },
  { kind: "app", slug: "serenehr", name: "SereneHR People (OccupySaaS)", badge: "OccupySaaS · HR", icon: "SH", url: "/#c=__serenehr__", tab_key: "__serenehr__", description: "Apache-2.0 clean-room BambooHR-compatible directory, org chart, PTO/time-off approvals & onboarding checklists." },
  { kind: "app", slug: "greetwell", name: "Greetwell Support (OccupySaaS)", badge: "OccupySaaS · Support", icon: "GW", url: "/#c=__greetwell__", tab_key: "__greetwell__", description: "Apache-2.0 clean-room Intercom-compatible customer support inbox, contacts, embeddable widget & Help Center." },
  { kind: "app", slug: "datawell", name: "Datawell Lakehouse (OccupySaaS)", badge: "OccupySaaS · Lakehouse", icon: "DW", url: "/#c=__datawell__", tab_key: "__datawell__", description: "Apache-2.0 clean-room Databricks-compatible Unity Catalog, strictly read-only SQL sandbox, notebooks & scheduled jobs." },
  { kind: "app", slug: "hydra-ops", name: "Ops Autopilot & Morning Brief", badge: "Hydra · Autopilot", icon: "HA", url: "/#c=__hydra_ops__", tab_key: "__hydra_ops__", description: "One-inbox 60-second Morning Brief, graduated T0/T1/T2 trust tiers, Earned Autonomy & tamper-evident rollback receipts." },
  { kind: "service", slug: "uprize-roles", name: "UprizeOS Sovereign Roles", badge: "UprizeOS · Security", icon: "UR", url: "/#c=__uprize_roles__", tab_key: "__uprize_roles__", description: "Deployable sovereign enterprise roles: AI Governance, Secure Networking, Secure Storage & Secure Secrets (strict Plane 2 boundary)." },
  { kind: "app", slug: "signxline", name: "SignXLine eSign (OccupySaaS)", badge: "OccupySaaS · eSign", icon: "SX", url: "/#c=__docs__", description: "Apache-2.0 clean-room DocuSign eSignature REST API v2.1 drop-in replacement (v0.1.0-rc.2) with sealed PDFs & CRM auto-advance." },
  { kind: "app", slug: "aerie", name: "Aerie KB", badge: "Wiki", icon: "AE", url: "https://github.com/synssins/aerie", description: "Confluence-compatible self-hosted team knowledge base." },
  { kind: "service", slug: "share-vault", name: "Share Vault", badge: "Vault", icon: "SV", url: "https://share.aitherium.com/", description: "NDA-gated encrypted artifact & file sharing." },
  { kind: "app", slug: "grantdesk", name: "GrantDesk (Vesta)", badge: "Grants", icon: "GD", url: "/grants", description: "Nonprofit grant radar, 6-stage drafting & compliance audit gate." },
  { kind: "plugin", slug: "awmobile", name: "Aither Android (openAW Plugin)", badge: "awmobile", icon: "An", url: "https://github.com/Aitherium/awdk/releases", description: "Native Aither Android & Wear OS companion with built-in openAW Worlds & DMs." }
];

function safeAppUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith("/") && !s.startsWith("//")) return s.slice(0, 500);
  if (/^https?:\/\//i.test(s)) return s.slice(0, 500);
  return null;
}

function safeWebhookUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^https:\/\//i.test(s)) return s.slice(0, 500);
  return null;
}

function parseJsonSafe(s, fallback) {
  try { return s ? JSON.parse(s) : fallback; } catch { return fallback; }
}

function cleanRoleList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const v = String(item || "").trim().toLowerCase().slice(0, 80);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= 64) break;
  }
  return out;
}

function formatAppRow(r) {
  const accessMode = VALID_ACCESS_MODES.has(r.access_mode) ? r.access_mode : "members";
  const priceCents = Math.max(0, Math.floor(Number(r.price_cents || 0) || 0));
  const rawCur = String(r.currency || "USD").trim().toUpperCase();
  const currency = CURRENCY_RE.test(rawCur) ? rawCur : "USD";
  const billingInterval = VALID_BILLING_INTERVALS.has(r.billing_interval) ? r.billing_interval : "one_time";
  return {
    id: r.id,
    project_id: r.project_id,
    kind: r.kind || "app",
    slug: r.slug,
    name: r.name,
    description: r.description || "",
    url: r.url || "",
    badge: r.badge || "",
    icon: r.icon || (r.name || "AP").slice(0, 2).toUpperCase(),
    scope: r.scope || "world",
    subproject_slug: r.subproject_slug || "",
    tenant_id: r.tenant_id || "",
    workspace_slug: r.workspace_slug || "",
    owner_user_id: r.owner_user_id || "",
    config: parseJsonSafe(r.config_json, {}),
    pinned: Boolean(r.pinned),
    position: Number(r.position || 100),
    access_mode: accessMode,
    allowed_roles: cleanRoleList(parseJsonSafe(r.allowed_roles_json, [])),
    price_cents: priceCents,
    currency,
    billing_interval: billingInterval,
    auto_role_id: String(r.auto_role_id || ""),
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function formatBridgeRow(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    guild_id: r.guild_id || "",
    guild_name: r.guild_name || "",
    discord_channel_id: r.discord_channel_id || "",
    discord_channel_name: r.discord_channel_name || "",
    openaw_channel_key: r.openaw_channel_key || "general",
    direction: r.direction || "bidirectional",
    sync_threads: Boolean(r.sync_threads),
    sync_dms: Boolean(r.sync_dms),
    has_webhook: Boolean(r.webhook_url),
    tenant_id: r.tenant_id || "",
    enabled: Boolean(r.enabled),
    created_by: r.created_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

const DEFAULT_BOT_CAPABILITIES = Object.freeze({
  slash_commands: true,
  voice: true,
  moderation: true,
  github_issues: true,
  wiki_sync: true,
  dm_bridge: false,
  auto_digest: true
});

function cleanIdList(raw, maxItems = 40) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const v = String(item || "").trim().slice(0, 64);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= maxItems) break;
  }
  return out;
}

function cleanCapabilities(raw, fallback = DEFAULT_BOT_CAPABILITIES) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const k of Object.keys(DEFAULT_BOT_CAPABILITIES)) {
    out[k] = src[k] !== undefined ? Boolean(src[k]) : Boolean(fallback[k]);
  }
  return out;
}

function defaultBotConfigForProject(project, guilds = [], bridges = []) {
  const firstGuildId = (guilds[0] && guilds[0].guild_id) || (bridges[0] && bridges[0].guild_id) || "";
  const mirrorChannels = cleanIdList(bridges.map((b) => b.discord_channel_id));
  return {
    project_id: project.id,
    configured: false,
    guild_id: firstGuildId,
    bot_handle: "aither",
    bot_name: "Aither Bot",
    enabled: true,
    community_stage: "observe",
    persona_mode: "workspace-interface",
    model_profile: "aitherzeal-35b",
    system_prompt: "",
    status_channel_id: "",
    ops_channel_id: "",
    bot_channel_id: "",
    auto_reply_channels: [],
    mirror_channels: mirrorChannels,
    capabilities: { ...DEFAULT_BOT_CAPABILITIES },
    updated_by: "",
    created_at: null,
    updated_at: null
  };
}

function formatBotConfigRow(r, fallback) {
  if (!r) return fallback;
  return {
    project_id: r.project_id,
    configured: true,
    guild_id: r.guild_id || (fallback && fallback.guild_id) || "",
    bot_handle: r.bot_handle || "aither",
    bot_name: r.bot_name || "Aither Bot",
    enabled: Boolean(r.enabled),
    community_stage: r.community_stage || "observe",
    persona_mode: r.persona_mode || "workspace-interface",
    model_profile: r.model_profile || "aitherzeal-35b",
    system_prompt: r.system_prompt || "",
    status_channel_id: r.status_channel_id || "",
    ops_channel_id: r.ops_channel_id || "",
    bot_channel_id: r.bot_channel_id || "",
    auto_reply_channels: cleanIdList(parseJsonSafe(r.auto_reply_channels_json, [])),
    mirror_channels: cleanIdList(parseJsonSafe(r.mirror_channels_json, [])),
    capabilities: cleanCapabilities(parseJsonSafe(r.capabilities_json, {}), DEFAULT_BOT_CAPABILITIES),
    updated_by: r.updated_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function formatBotCommandRow(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    guild_id: r.guild_id || "",
    bot_handle: r.bot_handle || "aither",
    action: r.action,
    channel_id: r.channel_id || "",
    payload: parseJsonSafe(r.payload_json, {}),
    status: r.status || "queued",
    response: parseJsonSafe(r.response_json, {}),
    actor_login: r.actor_login || "",
    created_at: r.created_at
  };
}

function resolveDiscordC2Target(env) {
  const explicit = String((env && env.DISCORD_C2_URL) || "").trim().replace(/\/+$/, "");
  const genesis = String((env && env.GENESIS_URL) || "").trim().replace(/\/+$/, "");
  const apiOrigin = String((env && env.API_ORIGIN) || "").trim().replace(/\/+$/, "");
  const secret = String((env && (env.OPENAW_BRIDGE_SECRET || env.AITHER_PLATFORM_KEY)) || "").trim();
  const c2Token = String((env && (env.DISCORD_C2_TOKEN || env.GENESIS_INTERNAL_TOKEN)) || "").trim();
  const base = explicit || (genesis && (secret || c2Token) ? genesis : "") || (apiOrigin && secret ? apiOrigin : "");
  if (!base || !/^https:\/\//i.test(base)) {
    return { configured: false, base: "", secret: "", genesisToken: "" };
  }
  return { configured: Boolean(secret || c2Token), base, secret, genesisToken: c2Token };
}

async function dispatchDiscordC2Request(env, method, path, payload = null, fetchImpl = fetch) {
  const target = resolveDiscordC2Target(env);
  if (!target.configured) {
    return { dispatched: false, status: 0, ok: false, body: { reason: "c2_not_configured" } };
  }
  const url = `${target.base}${path}`;
  const bodyStr = payload !== null ? JSON.stringify(payload) : null;
  const headers = {
    accept: "application/json",
    "user-agent": "openaw-discord-c2/1.0"
  };
  if (bodyStr !== null) headers["content-type"] = "application/json";
  if (target.secret) {
    headers["x-openaw-bridge-secret"] = target.secret;
    if (bodyStr !== null) {
      headers["x-openaw-signature"] = `sha256=${await hmacSha256Hex(target.secret, bodyStr)}`;
    }
  }
  if (target.genesisToken) {
    headers.authorization = `Bearer ${target.genesisToken}`;
    headers["x-internal-key"] = target.genesisToken;
  }
  try {
    const res = await fetchImpl(url, {
      method,
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(8000)
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = { raw: text.slice(0, 500) }; }
    return { dispatched: true, status: res.status, ok: res.ok, body: parsed };
  } catch (err) {
    return {
      dispatched: true,
      status: 0,
      ok: false,
      body: { error: String((err && err.message) || "upstream_unreachable").slice(0, 240) }
    };
  }
}

function tenantScopeOf(project) {
  const wl = (project && project.world_link && typeof project.world_link === "object")
    ? project.world_link
    : parseJsonSafe(project && project.world_link_json, {});
  return {
    tenant_id: String((wl && wl.tenant_id) || ""),
    workspace_slug: String((wl && wl.workspace_slug) || (project && project.slug) || ""),
    portal_url: String((wl && wl.portal_url) || ""),
    relay_channel: String((wl && wl.relay_channel) || "")
  };
}

async function hmacSha256Hex(secret, payloadText) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payloadText));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualStr(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

const DISCORD_ECHO_SOURCES = new Set(["discord", "discord_sync", "watch_openaw_sync"]);
const DISCORD_ECHO_MARKERS = [
  "**[s/",
  "[s/",
  "Announcement from **",
  "Synced from **",
  "Live autonomous digest from **",
  "Automated **",
  "https://discord.com/channels/",
  "· Discord C2]"
];
const RELAY_ECHO_SOURCES = new Set(["relay", "aither_relay", "relay_bridge"]);
const RELAY_ECHO_MARKERS = ["[Relay", "[AitherRelay", "· Relay]"];

export async function dispatchOutboundBridges(env, { project, channel, kind = "message", id = "", title = "", body = "", author = null, source = "openaw" } = {}) {
  if (!env || !env.DB || !project) return { relay: 0, discord: 0 };
  await ensureWorkspaceAppsTables(env);
  const chKey = String((channel && channel.key) || "general");
  const actorLogin = String((author && (author.login || author.name)) || "member");
  const srcNorm = String(source || "openaw").trim().toLowerCase();
  const rawBody = String(body || "");
  const rawTitle = String(title || "");
  const isDiscordEcho = DISCORD_ECHO_SOURCES.has(srcNorm)
    || rawBody.startsWith("[Discord")
    || rawTitle.startsWith("[Discord")
    || DISCORD_ECHO_MARKERS.some((m) => rawBody.includes(m) || rawTitle.includes(m))
    || actorLogin.toLowerCase().includes("discord");
  const isRelayEcho = RELAY_ECHO_SOURCES.has(srcNorm)
    || RELAY_ECHO_MARKERS.some((m) => rawBody.includes(m) || rawTitle.includes(m))
    || actorLogin.toLowerCase().includes("relay");
  const secret = String(env.OPENAW_BRIDGE_SECRET || env.AITHER_PLATFORM_KEY || "").trim();
  const scope = tenantScopeOf(project);
  let relaySent = 0;
  let discordSent = 0;

  // 1. Outbound AitherRelay bindings (guard against Relay AND Discord echo ping-pong)
  if (!isRelayEcho && !isDiscordEcho) {
    try {
      const bindings = (await env.DB.prepare(
        `SELECT * FROM workspace_relay_bindings
         WHERE project_id = ? AND enabled = 1 AND sync_mode IN ('bidirectional', 'outbound')
           AND (channel = '*' OR channel = ?)`
      ).bind(project.id, chKey).all()).results || [];

      for (const b of bindings) {
        const base = String(b.relay_url || "").replace(/\/+$/, "");
        if (!/^https:\/\//i.test(base)) continue;
        const normalizedBase = /^https:\/\/relay\.aitherium\.com$/i.test(base) ? `${base}/api/relay` : base;
        const targetUrl = normalizedBase.endsWith("/v1/bridge/openaw/inbound")
          ? normalizedBase
          : `${normalizedBase}/v1/bridge/openaw/inbound`;
        const envelope = JSON.stringify({
          source: "openaw",
          event: kind === "thread" ? "thread.created" : "message.created",
          project_slug: project.slug,
          project_name: project.name,
          tenant_id: scope.tenant_id,
          workspace_slug: scope.workspace_slug,
          channel: chKey,
          room_id: b.room_id,
          message_id: id,
          title,
          author: actorLogin,
          body: String(body || "").slice(0, 4000),
          sent_at: new Date().toISOString()
        });
        const headers = { "content-type": "application/json", "user-agent": "openaw-bridge/1.0" };
        if (secret) {
          headers["x-openaw-signature"] = `sha256=${await hmacSha256Hex(secret, envelope)}`;
          headers["x-openaw-bridge-secret"] = secret;
        }
        try {
          const res = await fetch(targetUrl, { method: "POST", headers, body: envelope, signal: AbortSignal.timeout(5000) });
          if (res.ok) relaySent += 1;
        } catch {
          // Non-fatal: outbound relay peer may be restarting or unreachable from edge.
        }
      }
    } catch {
      // workspace_relay_bindings table may not exist in minimal test envs
    }
  }

  // 2. Outbound Discord channel bridges (direct webhook OR configured DISCORD_BRIDGE_URL OR C2 fallback)
  // Explicit source !== "discord"/"relay" + prefix/actor echo-loop guard prevents Discord <-> openAW <-> Relay ping-pong.
  if (!isDiscordEcho && !isRelayEcho) {
    try {
      const bridges = (await env.DB.prepare(
        `SELECT * FROM discord_channel_bridges
         WHERE project_id = ? AND enabled = 1 AND direction IN ('bidirectional', 'outbound')
           AND (openaw_channel_key = '*' OR openaw_channel_key = ?)`
      ).bind(project.id, chKey).all()).results || [];

      const fallbackBridgeUrl = String(env.DISCORD_BRIDGE_URL || "").trim();
      const c2Ready = resolveDiscordC2Target(env).configured;
      for (const br of bridges) {
        const hookUrl = String(br.webhook_url || "").trim();
        const targetUrl = hookUrl || fallbackBridgeUrl;
        const preview = title ? `**${title}**\n${String(body || "").slice(0, 1700)}` : String(body || "").slice(0, 1800);
        if (!/^https:\/\//i.test(targetUrl)) {
          // Two-way C2 fallback: deliver via live Aither Bot when channel_id is bound (no raw webhook needed).
          if (br.discord_channel_id && c2Ready) {
            try {
              const c2Res = await dispatchDiscordC2Request(env, "POST", "/openaw/discord-bot/command", {
                project_slug: project.slug,
                tenant_id: scope.tenant_id,
                guild_id: br.guild_id || "",
                bot_handle: "aither",
                action: "post",
                channel_id: br.discord_channel_id,
                actor: actorLogin,
                content: `**[s/${project.slug} · #${chKey}] ${actorLogin}:** ${preview}`.slice(0, 1950)
              });
              if (c2Res.ok) discordSent += 1;
            } catch {
              // Non-fatal
            }
          }
          continue;
        }
        const isDiscordWebhook = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(targetUrl);
        const payload = isDiscordWebhook
          ? JSON.stringify({
              username: `${actorLogin} · s/${project.slug}`,
              content: `[s/${project.slug} #${chKey}] ${preview}`.slice(0, 1950),
              allowed_mentions: { parse: [] }
            })
          : JSON.stringify({
              source: "openaw",
              guild_id: br.guild_id,
              discord_channel_id: br.discord_channel_id,
              project_slug: project.slug,
              channel: chKey,
              tenant_id: scope.tenant_id,
              author: actorLogin,
              title,
              body: String(body || "").slice(0, 4000),
              message_id: id
            });
        const headers = { "content-type": "application/json", "user-agent": "openaw-bridge/1.0" };
        if (!isDiscordWebhook && secret) {
          headers["x-openaw-signature"] = `sha256=${await hmacSha256Hex(secret, payload)}`;
          headers["x-openaw-bridge-secret"] = secret;
        }
        try {
          const res = await fetch(targetUrl, { method: "POST", headers, body: payload, signal: AbortSignal.timeout(5000) });
          if (res.ok) discordSent += 1;
        } catch {
          // Non-fatal
        }
      }
    } catch {
      // Non-fatal
    }
  }

  return { relay: relaySent, discord: discordSent };
}

export function createWorkspaceAppsRoutes(deps) {
  const {
    one, all, run, json, fail, deny, readJson, str, newId, nowIso,
    loadProject, membershipOf, can, audit, slugify, emitWorkspaceEvent,
    channelByKey, insertMessage, broadcast, isSiteAdmin, evaluateAppAccess
  } = deps;

  function fallbackAppAccessCheck({ project, app, user, membership, isLeadUser }) {
    const mode = VALID_ACCESS_MODES.has(app.access_mode) ? app.access_mode : "members";
    const checkoutEndpoint = mode === "paid"
      ? `/api/workspaces/${encodeURIComponent(project.slug)}/apps/${encodeURIComponent(app.slug)}/checkout`
      : null;
    const base = {
      access_mode: mode,
      required_roles: app.allowed_roles || [],
      price_cents: app.price_cents || 0,
      price_usd: Number(((app.price_cents || 0) / 100).toFixed(2)),
      currency: app.currency || "USD",
      billing_interval: app.billing_interval || "one_time",
      creator_share_pct: 80,
      checkout_endpoint: checkoutEndpoint
    };
    if (mode === "public") return { ...base, allowed: true, reason: "public_app" };
    if (!user) return { ...base, allowed: false, reason: mode === "paid" ? "payment_required" : "auth_required" };
    if (isLeadUser) return { ...base, allowed: true, reason: "owner_admin_bypass" };
    if (mode === "members") {
      const ok = Boolean(membership && !membership.banned_at);
      return { ...base, allowed: ok, reason: ok ? "workspace_member" : "membership_required" };
    }
    return { ...base, allowed: false, reason: mode === "paid" ? "payment_required" : "role_required" };
  }

  const handleListApps = async ({ env, user, url }, slug) => {
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user && user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureWorkspaceAppsTables(env);
      const subproject = (url.searchParams.get("subproject") || "").trim().toLowerCase();
      const kindFilter = (url.searchParams.get("kind") || "").trim().toLowerCase();
      const accessibleOnly = url.searchParams.get("accessible_only") === "1";
      const userId = (user && user.id) || "";

      const rows = await all(
        env,
        `SELECT * FROM project_apps
         WHERE project_id = ?
           AND (scope IN ('world', 'project') OR (scope = 'member' AND owner_user_id = ?))
         ORDER BY pinned DESC, position ASC, created_at ASC
         LIMIT 200`,
        project.id, userId
      );
      let items = rows.map(formatAppRow);
      if (subproject) items = items.filter((it) => !it.subproject_slug || it.subproject_slug.toLowerCase() === subproject);
      if (kindFilter && VALID_KINDS.has(kindFilter)) items = items.filter((it) => it.kind === kindFilter);

      const callerIsSiteAdmin = Boolean(user && isSiteAdmin && isSiteAdmin(user, env));
      const canManageWorld = Boolean(user && (can("lead", { user, membership, project, env }) || callerIsSiteAdmin));
      const canAddPersonal = Boolean(user && (!membership || !membership.banned_at));

      const evaluatedItems = [];
      for (const it of items) {
        let access;
        if (typeof evaluateAppAccess === "function") {
          const ev = await evaluateAppAccess(env, {
            project,
            app: it,
            user,
            membership,
            isSiteAdmin: callerIsSiteAdmin
          });
          const { status: _st, ...rest } = ev;
          access = rest;
        } else {
          access = fallbackAppAccessCheck({ project, app: it, user, membership, isLeadUser: canManageWorld });
        }
        if (accessibleOnly && !access.allowed) continue;
        const safeItem = !access.allowed && !canManageWorld ? { ...it, config: {} } : it;
        evaluatedItems.push({ ...safeItem, access });
      }
      items = evaluatedItems;

      let installedStoreSlugs = [];
      try {
        const wsId = `ws_proj_${project.id}`;
        const instRows = await all(
          env,
          `SELECT app_slug FROM app_installs WHERE workspace_id = ? AND status != 'removed' ORDER BY installed_at DESC LIMIT 200`,
          wsId
        );
        installedStoreSlugs = Array.from(new Set((instRows || []).map((r) => String(r.app_slug || "").trim().toLowerCase()).filter(Boolean)));
      } catch {
        installedStoreSlugs = [];
      }
      return json({
        ok: true,
        slug: project.slug,
        workspace_id: `ws_proj_${project.id}`,
        tenant_scope: tenantScopeOf(project),
        can_manage_world: canManageWorld,
        can_add_personal: canAddPersonal,
        apps: items,
        installed_store_slugs: installedStoreSlugs,
        catalog_presets: CATALOG_PRESETS
      });
  };

  const handleCreateApp = async ({ req, env, user }, slug) => {
      if (!user) fail(401, "unauthorized", "Sign in required");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureWorkspaceAppsTables(env);

      const body = await readJson(req);
      const scope = String(body.scope || "world").trim().toLowerCase();
      if (!VALID_SCOPES.has(scope)) fail(400, "invalid", "scope must be world, project, or member");
      const isLeadUser = can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env));
      if (scope !== "member" && !isLeadUser) {
        deny("Leads/owners assign world/project apps; set scope='member' to add a personal app for yourself.");
      }
      if (scope === "member" && membership && membership.banned_at) deny("Banned members cannot add apps");

      const kind = String(body.kind || "app").trim().toLowerCase();
      if (!VALID_KINDS.has(kind)) fail(400, "invalid", "kind must be app, service, plugin, pack, or link");
      const name = str(body.name, 80, { min: 2, name: "name" });
      const appSlug = slugify(body.slug || name).slice(0, 48);
      const description = typeof body.description === "string" ? str(body.description, 320, { name: "description" }) : "";
      const urlVal = safeAppUrl(body.url);
      if (urlVal === null) fail(400, "invalid_url", "URL must start with https://, http://, or /");
      const badge = typeof body.badge === "string" ? str(body.badge, 32, { name: "badge" }) : "";
      const icon = typeof body.icon === "string" ? str(body.icon, 8, { name: "icon" }) : name.slice(0, 2).toUpperCase();
      const subprojectSlug = typeof body.subproject_slug === "string" ? slugify(body.subproject_slug).slice(0, 48) : "";
      const tscope = tenantScopeOf(project);
      const tenantId = (isLeadUser && typeof body.tenant_id === "string" && body.tenant_id.trim())
        ? body.tenant_id.trim().slice(0, 64)
        : tscope.tenant_id;
      const workspaceSlug = (isLeadUser && typeof body.workspace_slug === "string" && body.workspace_slug.trim())
        ? body.workspace_slug.trim().slice(0, 64)
        : tscope.workspace_slug;
      const pinned = body.pinned ? 1 : 0;
      const position = Number.isFinite(Number(body.position)) ? Math.max(0, Math.min(9999, Math.floor(Number(body.position)))) : 100;
      const configJson = JSON.stringify(body.config && typeof body.config === "object" ? body.config : {});

      // Access control & paid monetization fields (leads/owners only)
      const accessMode = String(body.access_mode || "members").trim().toLowerCase();
      if (!VALID_ACCESS_MODES.has(accessMode)) fail(400, "invalid_access_mode", "access_mode must be public, members, roles, or paid");
      const allowedRoles = cleanRoleList(body.allowed_roles ?? body.default_roles ?? []);
      const rawPrice = body.price_cents === undefined || body.price_cents === null ? 0 : Number(body.price_cents);
      if (!Number.isFinite(rawPrice) || !Number.isInteger(rawPrice) || rawPrice < 0 || rawPrice > 100000000) {
        fail(400, "invalid_price", "price_cents must be a non-negative integer");
      }
      const priceCents = rawPrice;
      if (accessMode === "paid" && priceCents <= 0) {
        fail(400, "invalid_price", "Paid apps require price_cents > 0");
      }
      const currency = String(body.currency || "USD").trim().toUpperCase();
      if (!CURRENCY_RE.test(currency)) fail(400, "invalid_currency", "currency must be a 3-letter ISO code (e.g. USD)");
      const billingInterval = String(body.billing_interval || "one_time").trim().toLowerCase();
      if (!VALID_BILLING_INTERVALS.has(billingInterval)) {
        fail(400, "invalid_billing_interval", "billing_interval must be one_time or monthly");
      }
      const autoRoleId = typeof body.auto_role_id === "string" ? body.auto_role_id.trim().slice(0, 80) : "";
      if (autoRoleId.toLowerCase() === "owner") {
        deny("Owner role cannot be auto-assigned on app purchase");
      }
      if (!isLeadUser && (accessMode !== "members" || allowedRoles.length > 0 || priceCents > 0 || autoRoleId)) {
        deny("Leads/owners only may configure RBAC access_mode, roles, or paid pricing");
      }

      const id = newId("app");
      const now = nowIso();

      await run(
        env,
        `INSERT INTO project_apps
          (id, project_id, kind, slug, name, description, url, badge, icon, scope, subproject_slug,
           tenant_id, workspace_slug, owner_user_id, config_json, pinned, position, created_at, updated_at,
           access_mode, allowed_roles_json, price_cents, currency, billing_interval, auto_role_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, project.id, kind, appSlug, name, description, urlVal, badge, icon, scope, subprojectSlug,
        tenantId, workspaceSlug, user.id, configJson, pinned, position, now, now,
        accessMode, JSON.stringify(allowedRoles), priceCents, currency, billingInterval, autoRoleId
      );
      const saved = await one(env, "SELECT * FROM project_apps WHERE id = ?", id);
      const appObj = formatAppRow(saved);
      if (emitWorkspaceEvent) {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: "general",
            eventType: "app.assigned",
            entityKind: "app",
            entityId: id,
            actor: user,
            payload: { action: "added", kind, slug: appSlug, name, scope, tenant_id: tenantId, access_mode: accessMode, price_cents: priceCents }
          });
        } catch {}
      }
      await audit(env, { projectId: project.id, actorId: user.id, action: "app.assign", target: appSlug, detail: { id, kind, scope, tenant_id: tenantId, access_mode: accessMode, price_cents: priceCents } });
      return json({ ok: true, app: appObj }, 201);
  };

  const handlePatchApp = async ({ req, env, user }, slug, appId) => {
      if (!user) fail(401, "unauthorized", "Sign in required");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureWorkspaceAppsTables(env);
      const existing = await one(env, "SELECT * FROM project_apps WHERE id = ? AND project_id = ?", appId, project.id);
      if (!existing) fail(404, "not_found", "App assignment not found");
      const isLeadUser = can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env));
      const isMine = existing.scope === "member" && existing.owner_user_id === user.id;
      if (!isLeadUser && !isMine) deny("You can only modify your own personal apps or manage a world you lead.");

      const body = await readJson(req);
      const sets = [];
      const args = [];
      if (body.name !== undefined) { sets.push("name = ?"); args.push(str(body.name, 80, { min: 2, name: "name" })); }
      if (body.description !== undefined) { sets.push("description = ?"); args.push(str(body.description || "", 320, { name: "description" })); }
      if (body.url !== undefined) {
        const u = safeAppUrl(body.url);
        if (u === null) fail(400, "invalid_url", "URL must start with https://, http://, or /");
        sets.push("url = ?"); args.push(u);
      }
      if (body.badge !== undefined) { sets.push("badge = ?"); args.push(str(body.badge || "", 32, { name: "badge" })); }
      if (body.kind !== undefined) {
        const k = String(body.kind).trim().toLowerCase();
        if (!VALID_KINDS.has(k)) fail(400, "invalid", "Invalid kind");
        sets.push("kind = ?"); args.push(k);
      }
      if (body.pinned !== undefined) { sets.push("pinned = ?"); args.push(body.pinned ? 1 : 0); }
      if (body.position !== undefined && Number.isFinite(Number(body.position))) {
        sets.push("position = ?"); args.push(Math.max(0, Math.min(9999, Math.floor(Number(body.position)))));
      }
      const touchesRbac =
        body.access_mode !== undefined ||
        body.allowed_roles !== undefined ||
        body.price_cents !== undefined ||
        body.currency !== undefined ||
        body.billing_interval !== undefined ||
        body.auto_role_id !== undefined;
      if (touchesRbac && !isLeadUser) {
        deny("Leads/owners only may modify app access_mode, roles, or paid pricing");
      }
      let nextMode = existing.access_mode || "members";
      let nextPrice = Math.max(0, Math.floor(Number(existing.price_cents || 0) || 0));
      if (body.access_mode !== undefined) {
        const am = String(body.access_mode || "").trim().toLowerCase();
        if (!VALID_ACCESS_MODES.has(am)) fail(400, "invalid_access_mode", "access_mode must be public, members, roles, or paid");
        nextMode = am;
        sets.push("access_mode = ?"); args.push(am);
      }
      if (body.allowed_roles !== undefined) {
        sets.push("allowed_roles_json = ?"); args.push(JSON.stringify(cleanRoleList(body.allowed_roles)));
      }
      if (body.price_cents !== undefined) {
        const p = Number(body.price_cents);
        if (!Number.isFinite(p) || !Number.isInteger(p) || p < 0 || p > 100000000) {
          fail(400, "invalid_price", "price_cents must be a non-negative integer");
        }
        nextPrice = p;
        sets.push("price_cents = ?"); args.push(p);
      }
      if (nextMode === "paid" && nextPrice <= 0) {
        fail(400, "invalid_price", "Paid apps require price_cents > 0");
      }
      if (body.currency !== undefined) {
        const cur = String(body.currency || "USD").trim().toUpperCase();
        if (!CURRENCY_RE.test(cur)) fail(400, "invalid_currency", "currency must be a 3-letter ISO code");
        sets.push("currency = ?"); args.push(cur);
      }
      if (body.billing_interval !== undefined) {
        const bi = String(body.billing_interval || "").trim().toLowerCase();
        if (!VALID_BILLING_INTERVALS.has(bi)) fail(400, "invalid_billing_interval", "billing_interval must be one_time or monthly");
        sets.push("billing_interval = ?"); args.push(bi);
      }
      if (body.auto_role_id !== undefined) {
        const ar = String(body.auto_role_id || "").trim().slice(0, 80);
        if (ar.toLowerCase() === "owner") deny("Owner role cannot be auto-assigned on app purchase");
        sets.push("auto_role_id = ?"); args.push(ar);
      }
      if (!sets.length) return json({ ok: true, app: formatAppRow(existing) });
      sets.push("updated_at = ?"); args.push(nowIso());
      args.push(appId, project.id);
      await run(env, `UPDATE project_apps SET ${sets.join(", ")} WHERE id = ? AND project_id = ?`, ...args);
      const updated = await one(env, "SELECT * FROM project_apps WHERE id = ?", appId);
      return json({ ok: true, app: formatAppRow(updated) });
  };

  const handleDeleteApp = async ({ env, user }, slug, appId) => {
      if (!user) fail(401, "unauthorized", "Sign in required");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureWorkspaceAppsTables(env);
      const existing = await one(env, "SELECT * FROM project_apps WHERE id = ? AND project_id = ?", appId, project.id);
      if (!existing) fail(404, "not_found", "App assignment not found");
      const isLeadUser = can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env));
      const isMine = existing.scope === "member" && existing.owner_user_id === user.id;
      if (!isLeadUser && !isMine) deny("You can only remove your own personal apps or manage a world you lead.");
      await run(env, "DELETE FROM project_apps WHERE id = ? AND project_id = ?", appId, project.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "app.remove", target: existing.slug, detail: { id: appId, scope: existing.scope } });
      return json({ ok: true, deleted: appId });
  };

  return [
    // ----- World / Project / Member Apps, Services & Plugins -----
    ["GET", /^\/api\/projects\/([\w-]+)\/apps$/, handleListApps],
    ["GET", /^\/api\/workspaces\/([\w-]+)\/apps$/, handleListApps],
    ["POST", /^\/api\/projects\/([\w-]+)\/apps$/, handleCreateApp],
    ["POST", /^\/api\/workspaces\/([\w-]+)\/apps$/, handleCreateApp],
    ["PATCH", /^\/api\/projects\/([\w-]+)\/apps\/([\w-]+)$/, handlePatchApp],
    ["PATCH", /^\/api\/workspaces\/([\w-]+)\/apps\/([\w-]+)$/, handlePatchApp],
    ["DELETE", /^\/api\/projects\/([\w-]+)\/apps\/([\w-]+)$/, handleDeleteApp],
    ["DELETE", /^\/api\/workspaces\/([\w-]+)\/apps\/([\w-]+)$/, handleDeleteApp],

    // ----- Discord Server / Channel / DM Bridge Config -----
    ["GET", /^\/api\/projects\/([\w-]+)\/discord-bridges$/, async ({ env, user }, slug) => {
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user && user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureWorkspaceAppsTables(env);
      let guilds = [];
      try {
        const rawGuilds = await all(
          env,
          `SELECT id, guild_id, server_name, invite_url, openaw_space, status, approval_status
           FROM discord_guilds WHERE lower(openaw_space) = lower(?) AND status = 'active' LIMIT 25`,
          project.slug
        );
        const seenGuildIds = new Set();
        for (const g of rawGuilds || []) {
          const gid = String(g.guild_id || "").trim();
          if (!gid || seenGuildIds.has(gid)) continue;
          seenGuildIds.add(gid);
          guilds.push(g);
        }
      } catch {}
      const bridges = (await all(
        env,
        `SELECT * FROM discord_channel_bridges WHERE project_id = ? ORDER BY created_at ASC LIMIT 50`,
        project.id
      )).map(formatBridgeRow);
      return json({
        ok: true,
        slug: project.slug,
        can_manage: Boolean(user && (can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env)))),
        guilds,
        bridges
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/discord-bridges$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "unauthorized", "Sign in required");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Leads/owners only");
      }
      await ensureWorkspaceAppsTables(env);
      const body = await readJson(req);
      const guildId = str(body.guild_id || "", 40, { min: 1, name: "guild_id" });
      const guildName = str(body.guild_name || project.name, 80, { min: 1, name: "guild_name" });
      const discordChannelId = str(body.discord_channel_id || "", 40, { name: "discord_channel_id" });
      const discordChannelName = str(body.discord_channel_name || "", 80, { name: "discord_channel_name" });
      const openawChannelKey = str(body.openaw_channel_key || "general", 40, { min: 1, name: "openaw_channel_key" });
      const direction = String(body.direction || "bidirectional").trim().toLowerCase();
      if (!VALID_DIRECTIONS.has(direction)) fail(400, "invalid", "direction must be inbound, outbound, or bidirectional");
      const webhookUrl = safeWebhookUrl(body.webhook_url || "");
      if (webhookUrl === null) fail(400, "invalid_url", "webhook_url must start with https://");
      const syncThreads = body.sync_threads === false ? 0 : 1;
      const syncDms = body.sync_dms ? 1 : 0;
      const tscope = tenantScopeOf(project);
      const id = newId("dbr");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO discord_channel_bridges
          (id, project_id, guild_id, guild_name, discord_channel_id, discord_channel_name,
           openaw_channel_key, direction, sync_threads, sync_dms, webhook_url, tenant_id, enabled, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`,
        id, project.id, guildId, guildName, discordChannelId, discordChannelName,
        openawChannelKey, direction, syncThreads, syncDms, webhookUrl, tscope.tenant_id, user.login || user.id, now, now
      );
      if (body.invite_url && /^https:\/\/(?:discord\.gg|discord\.com\/invite)\//i.test(String(body.invite_url))) {
        try {
          const existingGuild = await one(
            env,
            "SELECT id FROM discord_guilds WHERE guild_id = ? AND lower(openaw_space) = lower(?) LIMIT 1",
            guildId, project.slug
          );
          if (!existingGuild) {
            await run(
              env,
              `INSERT OR IGNORE INTO discord_guilds
                (id, guild_id, server_name, invite_url, openaw_space, owner_email, owner_user_id, owner_login,
                 discord_handle, feedback_consent, verification_code, status, approval_status, approved_by, approved_at, approval_notes)
               VALUES (?,?,?,?,?,?,?,?,?,1,?,'active','approved',?,?,?)`,
              newId("dg"), guildId, guildName, String(body.invite_url).slice(0, 200), project.slug,
              "ops@aitherium.com", user.id, user.login || user.id, `@${user.login || "owner"}`,
              `oaw-verify-${project.slug}`, user.login || user.id, now, `Linked from s/${project.slug}`
            );
          }
        } catch {}
      }
      const saved = await one(env, "SELECT * FROM discord_channel_bridges WHERE id = ?", id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "discord.bridge.add", target: guildId, detail: { id, openawChannelKey, direction, syncDms } });
      return json({ ok: true, bridge: formatBridgeRow(saved) }, 201);
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/discord-bridges\/([\w-]+)$/, async ({ req, env, user }, slug, bridgeId) => {
      if (!user) fail(401, "unauthorized", "Sign in required");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Leads/owners only");
      }
      await ensureWorkspaceAppsTables(env);
      const existing = await one(env, "SELECT * FROM discord_channel_bridges WHERE id = ? AND project_id = ?", bridgeId, project.id);
      if (!existing) fail(404, "not_found", "Discord bridge not found");
      const body = await readJson(req);
      const sets = [];
      const args = [];
      if (body.direction !== undefined) {
        const d = String(body.direction).trim().toLowerCase();
        if (!VALID_DIRECTIONS.has(d)) fail(400, "invalid", "direction must be inbound, outbound, or bidirectional");
        sets.push("direction = ?"); args.push(d);
      }
      if (body.openaw_channel_key !== undefined) {
        sets.push("openaw_channel_key = ?"); args.push(str(body.openaw_channel_key, 40, { min: 1, name: "openaw_channel_key" }));
      }
      if (body.discord_channel_id !== undefined) {
        sets.push("discord_channel_id = ?"); args.push(str(body.discord_channel_id || "", 40, { name: "discord_channel_id" }));
      }
      if (body.discord_channel_name !== undefined) {
        sets.push("discord_channel_name = ?"); args.push(str(body.discord_channel_name || "", 80, { name: "discord_channel_name" }));
      }
      if (body.guild_name !== undefined) {
        sets.push("guild_name = ?"); args.push(str(body.guild_name || "", 80, { name: "guild_name" }));
      }
      if (body.webhook_url !== undefined) {
        const w = safeWebhookUrl(body.webhook_url || "");
        if (w === null) fail(400, "invalid_url", "webhook_url must start with https://");
        sets.push("webhook_url = ?"); args.push(w);
      }
      if (body.sync_threads !== undefined) { sets.push("sync_threads = ?"); args.push(body.sync_threads ? 1 : 0); }
      if (body.sync_dms !== undefined) { sets.push("sync_dms = ?"); args.push(body.sync_dms ? 1 : 0); }
      if (body.enabled !== undefined) { sets.push("enabled = ?"); args.push(body.enabled ? 1 : 0); }
      if (!sets.length) return json({ ok: true, bridge: formatBridgeRow(existing) });
      sets.push("updated_at = ?"); args.push(nowIso());
      args.push(bridgeId, project.id);
      await run(env, `UPDATE discord_channel_bridges SET ${sets.join(", ")} WHERE id = ? AND project_id = ?`, ...args);
      const updated = await one(env, "SELECT * FROM discord_channel_bridges WHERE id = ? AND project_id = ?", bridgeId, project.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "discord.bridge.update", target: bridgeId, detail: { direction: updated.direction, openaw_channel_key: updated.openaw_channel_key, enabled: Boolean(updated.enabled) } });
      return json({ ok: true, bridge: formatBridgeRow(updated) });
    }],

    ["DELETE", /^\/api\/projects\/([\w-]+)\/discord-bridges\/([\w-]+)$/, async ({ env, user }, slug, bridgeId) => {
      if (!user) fail(401, "unauthorized", "Sign in required");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Leads/owners only");
      }
      await ensureWorkspaceAppsTables(env);
      await run(env, "DELETE FROM discord_channel_bridges WHERE id = ? AND project_id = ?", bridgeId, project.id);
      return json({ ok: true, deleted: bridgeId });
    }],

    // ----- Authenticated Inbound Bridge (Discord Guild Channels, Threads & Opt-in DMs -> openAW) -----
    ["POST", /^\/api\/bridge\/discord\/inbound$/, async ({ req, env, ctx }) => {
      const configuredSecret = String(env.OPENAW_BRIDGE_SECRET || env.AITHER_PLATFORM_KEY || "").trim();
      if (!configuredSecret) fail(503, "bridge_unconfigured", "OPENAW_BRIDGE_SECRET is not configured on this worker");
      const supplied = req.headers.get("x-openaw-bridge-secret") || req.headers.get("x-aither-platform-key") || "";
      if (!timingSafeEqualStr(supplied, configuredSecret)) fail(401, "unauthorized", "Invalid bridge secret");

      const body = await readJson(req);
      const mode = String(body.mode || "channel").trim().toLowerCase();
      const authorName = String(body.author || body.discord_username || "Discord Member").slice(0, 80);
      const content = str(body.body || body.content || "", 4000, { min: 1, name: "body" });

      if (mode === "dm") {
        // Bridge an opted-in Discord DM straight into openAW DMs (dm_conversations + dm_messages)
        const targetLogin = String(body.target_login || "").trim().toLowerCase();
        const targetDiscord = String(body.target_discord_handle || "").trim().replace(/^@+/, "").toLowerCase();
        let recipient = null;
        if (targetLogin) {
          recipient = await one(env, "SELECT id, login FROM users WHERE lower(login) = ?", targetLogin);
        }
        if (!recipient && targetDiscord) {
          recipient = await one(
            env,
            `SELECT u.id, u.login FROM users u
             JOIN member_profiles mp ON mp.user_id = u.id
             WHERE lower(replace(mp.discord_handle, '@', '')) = ? LIMIT 1`,
            targetDiscord
          );
        }
        if (!recipient) fail(404, "recipient_not_found", "No openAW user matched target_login / target_discord_handle");

        // Resolve sender user (matched by sender_login/discord_handle, or fallback to bridge system user / recipient self-note)
        let sender = null;
        const senderLogin = String(body.sender_login || "").trim().toLowerCase();
        const senderDiscord = String(body.sender_discord_handle || "").trim().replace(/^@+/, "").toLowerCase();
        if (senderLogin) sender = await one(env, "SELECT id, login FROM users WHERE lower(login) = ?", senderLogin);
        if (!sender && senderDiscord) {
          sender = await one(
            env,
            `SELECT u.id, u.login FROM users u
             JOIN member_profiles mp ON mp.user_id = u.id
             WHERE lower(replace(mp.discord_handle, '@', '')) = ? LIMIT 1`,
            senderDiscord
          );
        }
        if (!sender) sender = await one(env, "SELECT id, login FROM users WHERE lower(login) IN ('aither','openaw-bot') LIMIT 1");
        const senderId = (sender && sender.id) || recipient.id;
        const [u1, u2] = senderId <= recipient.id ? [senderId, recipient.id] : [recipient.id, senderId];
        let convo = await one(env, "SELECT id FROM dm_conversations WHERE user1_id = ? AND user2_id = ?", u1, u2);
        const now = nowIso();
        if (!convo) {
          const cid = newId("dm");
          await run(
            env,
            "INSERT INTO dm_conversations (id, user1_id, user2_id, last_message_at, created_at) VALUES (?,?,?,?,?)",
            cid, u1, u2, now, now
          );
          convo = { id: cid };
        }
        const mid = newId("dmm");
        const formatted = `[Discord DM · ${authorName}] ${content}`;
        await run(
          env,
          "INSERT INTO dm_messages (id, conversation_id, sender_id, body, created_at) VALUES (?,?,?,?,?)",
          mid, convo.id, senderId, formatted, now
        );
        await run(env, "UPDATE dm_conversations SET last_message_at = ? WHERE id = ?", now, convo.id);
        return json({ ok: true, mode: "dm", conversation_id: convo.id, message_id: mid, recipient: recipient.login }, 201);
      }

      // Channel / Thread bridge mode
      const slug = str(body.project_slug || body.slug || "", 60, { min: 2, name: "project_slug" }).toLowerCase();
      const project = await loadProject(env, slug);
      const channelKey = String(body.channel || body.openaw_channel_key || "general").trim().toLowerCase();
      const channel = (await channelByKey(env, project.id, channelKey)) || (await channelByKey(env, project.id, "general"));
      if (!channel) fail(404, "channel_not_found", `No channel #${channelKey} in s/${slug}`);
      const ownerRow = await one(env, "SELECT user_id FROM memberships WHERE project_id = ? AND role IN ('owner','lead') LIMIT 1", project.id);
      const actorId = (ownerRow && ownerRow.user_id) || "usr_0mwyv0k5j0ol1lnqx";
      const prefix = body.discord_channel_name ? `[Discord #${body.discord_channel_name} · ${authorName}]` : `[Discord · ${authorName}]`;
      const msg = await insertMessage(env, {
        channel,
        userId: actorId,
        body: `${prefix} ${content}`
      });
      if (ctx && typeof ctx.waitUntil === "function" && broadcast) {
        ctx.waitUntil(broadcast(env, channel.id, { type: "message.created", message: msg }));
      }
      return json({ ok: true, mode: "channel", project: project.slug, channel: channel.key, message_id: msg.id }, 201);
    }],

    // ----- Discord Bot Command, Control & Configuration (C2) per Workspace -----
    ["GET", /^\/api\/projects\/([\w-]+)\/discord-bot$/, async ({ env, user, url }, slug) => {
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user && user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureWorkspaceAppsTables(env);

      let guilds = [];
      try {
        const rawGuilds = await all(
          env,
          `SELECT id, guild_id, server_name, invite_url, openaw_space, status, approval_status
           FROM discord_guilds WHERE lower(openaw_space) = lower(?) AND status = 'active' LIMIT 25`,
          project.slug
        );
        const seenGuildIds = new Set();
        for (const g of rawGuilds || []) {
          const gid = String(g.guild_id || "").trim();
          if (!gid || seenGuildIds.has(gid)) continue;
          seenGuildIds.add(gid);
          guilds.push(g);
        }
      } catch {}
      const bridges = (await all(
        env,
        `SELECT * FROM discord_channel_bridges WHERE project_id = ? ORDER BY created_at ASC LIMIT 50`,
        project.id
      )).map(formatBridgeRow);

      const fallbackCfg = defaultBotConfigForProject(project, guilds, bridges);
      const cfgRow = await one(env, "SELECT * FROM discord_bot_configs WHERE project_id = ?", project.id);
      const config = formatBotConfigRow(cfgRow, fallbackCfg);
      const canManage = Boolean(user && (can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env))));
      const commands = canManage
        ? (await all(
            env,
            `SELECT * FROM discord_bot_commands WHERE project_id = ? ORDER BY created_at DESC LIMIT 30`,
            project.id
          )).map(formatBotCommandRow)
        : [];

      const c2 = resolveDiscordC2Target(env);
      let liveStatus = null;
      const wantProbe = url && (url.searchParams.get("probe") === "1" || url.searchParams.get("live") === "1");
      if (wantProbe && canManage && c2.configured) {
        const qs = new URLSearchParams({
          guild_id: config.guild_id || "",
          bot: config.bot_handle || "aither",
          project_slug: project.slug
        }).toString();
        const probe = await dispatchDiscordC2Request(env, "GET", `/openaw/discord-bot/status?${qs}`);
        liveStatus = {
          reachable: probe.ok,
          http_status: probe.status,
          ...(probe.body && typeof probe.body === "object" ? probe.body : {})
        };
      }

      let relayBindings = [];
      try {
        relayBindings = (await all(
          env,
          `SELECT id, channel, room_id, relay_url, sync_mode, enabled
           FROM workspace_relay_bindings WHERE project_id = ? AND enabled = 1 LIMIT 20`,
          project.id
        )) || [];
      } catch {}
      let gidoraSyncedIssues = 0;
      try {
        const gRow = await one(env, `SELECT COUNT(*) AS n FROM project_gidora_issues WHERE project_id = ?`, project.id);
        gidoraSyncedIssues = Number((gRow && gRow.n) || 0);
      } catch {}
      const enabledPlugs = (liveStatus && Array.isArray(liveStatus.enabled_plugins)) ? liveStatus.enabled_plugins : [];
      const tScope = tenantScopeOf(project);
      const workspaceMirror = {
        feed_updates: {
          openaw_channel: "updates",
          discord_channels: bridges
            .filter((b) => b.openaw_channel_key === "updates")
            .map((b) => `#${b.discord_channel_name || b.discord_channel_id} (${b.direction})`)
        },
        chat_bridges: {
          total: bridges.length,
          bidirectional: bridges.filter((b) => b.direction === "bidirectional").length,
          inbound: bridges.filter((b) => b.direction === "inbound").length
        },
        tasks_gidora: {
          tab: "/#c=__tasks__",
          slash_command: "/uprize gidora",
          synced_issues: gidoraSyncedIssues
        },
        docs_brain: {
          tab: "/#c=__docs__",
          slash_command: "/brain",
          brain_enabled: enabledPlugs.includes("brain")
        },
        relay: {
          room_id: (relayBindings[0] && relayBindings[0].room_id) || tScope.relay_channel || "",
          sync_mode: (relayBindings[0] && relayBindings[0].sync_mode) || "unconfigured",
          bindings: relayBindings.map((r) => ({
            id: r.id,
            channel: r.channel,
            room_id: r.room_id,
            sync_mode: r.sync_mode,
            enabled: Boolean(r.enabled)
          })),
          relay_plugin_enabled: enabledPlugs.includes("relay")
        },
        inference_lane: {
          model_profile: config.model_profile,
          live_model: (liveStatus && liveStatus.c2_config && liveStatus.c2_config.model_profile) || config.model_profile
        }
      };

      return json({
        ok: true,
        slug: project.slug,
        can_manage: canManage,
        c2_configured: c2.configured,
        guild: guilds[0] || null,
        guilds,
        config,
        bridges,
        commands,
        live_status: liveStatus,
        workspace_mirror: workspaceMirror
      });
    }],

    ["PUT", /^\/api\/projects\/([\w-]+)\/discord-bot$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "unauthorized", "Sign in required");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Leads/owners only");
      }
      await ensureWorkspaceAppsTables(env);
      const body = await readJson(req);
      const existingRow = await one(env, "SELECT * FROM discord_bot_configs WHERE project_id = ?", project.id);
      const fallback = defaultBotConfigForProject(project);
      const prev = formatBotConfigRow(existingRow, fallback);

      const botHandle = String(body.bot_handle !== undefined ? body.bot_handle : prev.bot_handle).trim().toLowerCase();
      if (!VALID_BOT_HANDLES.has(botHandle)) {
        fail(400, "invalid_bot_handle", `bot_handle must be one of: ${[...VALID_BOT_HANDLES].join(", ")}`);
      }
      const communityStage = String(body.community_stage !== undefined ? body.community_stage : prev.community_stage).trim().toLowerCase();
      if (!VALID_COMMUNITY_STAGES.has(communityStage)) {
        fail(400, "invalid_stage", "community_stage must be observe, hide, full, or off");
      }
      const systemPrompt = body.system_prompt !== undefined
        ? str(body.system_prompt || "", 4000, { name: "system_prompt" })
        : prev.system_prompt;
      if (SECRET_PATTERN.test(systemPrompt)) {
        fail(400, "secret_rejected", "Raw API tokens or private keys cannot be stored in Discord bot system prompts.");
      }

      const guildId = body.guild_id !== undefined ? str(body.guild_id || "", 40, { name: "guild_id" }) : prev.guild_id;
      const botName = body.bot_name !== undefined ? str(body.bot_name || "Aither Bot", 80, { min: 1, name: "bot_name" }) : prev.bot_name;
      const enabled = body.enabled !== undefined ? (body.enabled ? 1 : 0) : (prev.enabled ? 1 : 0);
      const personaMode = body.persona_mode !== undefined ? str(body.persona_mode || "workspace-interface", 64, { name: "persona_mode" }) : prev.persona_mode;
      const modelProfile = body.model_profile !== undefined ? str(body.model_profile || "aitherzeal-35b", 80, { name: "model_profile" }) : prev.model_profile;
      const statusChannelId = body.status_channel_id !== undefined ? str(body.status_channel_id || "", 40, { name: "status_channel_id" }) : prev.status_channel_id;
      const opsChannelId = body.ops_channel_id !== undefined ? str(body.ops_channel_id || "", 40, { name: "ops_channel_id" }) : prev.ops_channel_id;
      const botChannelId = body.bot_channel_id !== undefined ? str(body.bot_channel_id || "", 40, { name: "bot_channel_id" }) : prev.bot_channel_id;
      const autoReplyChannels = body.auto_reply_channels !== undefined ? cleanIdList(body.auto_reply_channels) : prev.auto_reply_channels;
      const mirrorChannels = body.mirror_channels !== undefined ? cleanIdList(body.mirror_channels) : prev.mirror_channels;
      const capabilities = body.capabilities !== undefined ? cleanCapabilities(body.capabilities, prev.capabilities) : prev.capabilities;
      const now = nowIso();
      const actor = user.login || user.id;

      await run(
        env,
        `INSERT INTO discord_bot_configs
          (project_id, guild_id, bot_handle, bot_name, enabled, community_stage, persona_mode,
           model_profile, system_prompt, status_channel_id, ops_channel_id, bot_channel_id,
           auto_reply_channels_json, mirror_channels_json, capabilities_json, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           guild_id = excluded.guild_id,
           bot_handle = excluded.bot_handle,
           bot_name = excluded.bot_name,
           enabled = excluded.enabled,
           community_stage = excluded.community_stage,
           persona_mode = excluded.persona_mode,
           model_profile = excluded.model_profile,
           system_prompt = excluded.system_prompt,
           status_channel_id = excluded.status_channel_id,
           ops_channel_id = excluded.ops_channel_id,
           bot_channel_id = excluded.bot_channel_id,
           auto_reply_channels_json = excluded.auto_reply_channels_json,
           mirror_channels_json = excluded.mirror_channels_json,
           capabilities_json = excluded.capabilities_json,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id, guildId, botHandle, botName, enabled, communityStage, personaMode,
        modelProfile, systemPrompt, statusChannelId, opsChannelId, botChannelId,
        JSON.stringify(autoReplyChannels), JSON.stringify(mirrorChannels), JSON.stringify(capabilities),
        actor, now, now
      );

      const savedRow = await one(env, "SELECT * FROM discord_bot_configs WHERE project_id = ?", project.id);
      const config = formatBotConfigRow(savedRow, fallback);
      let liveSync = { dispatched: false, ok: false, status: 0 };
      if (body.sync_live !== false) {
        const res = await dispatchDiscordC2Request(env, "POST", "/openaw/discord-bot/command", {
          project_slug: project.slug,
          tenant_id: tenantScopeOf(project).tenant_id,
          guild_id: config.guild_id,
          bot_handle: config.bot_handle,
          action: "configure",
          actor,
          config
        });
        liveSync = { dispatched: res.dispatched, ok: res.ok, status: res.status, detail: res.body };
      }

      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "discord.bot.configure",
        target: config.guild_id || config.bot_handle,
        detail: { bot_handle: config.bot_handle, community_stage: config.community_stage, enabled: config.enabled }
      });
      if (emitWorkspaceEvent) {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: "general",
            eventType: "discord.bot.configured",
            entityKind: "discord_bot",
            entityId: config.guild_id || config.bot_handle,
            actor: user,
            payload: { bot_handle: config.bot_handle, community_stage: config.community_stage, enabled: config.enabled }
          });
        } catch {}
      }
      return json({ ok: true, slug: project.slug, config, live_sync: liveSync });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/discord-bot\/command$/, async ({ req, env, user, ctx }, slug) => {
      if (!user) fail(401, "unauthorized", "Sign in required");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Leads/owners only");
      }
      await ensureWorkspaceAppsTables(env);
      const body = await readJson(req);
      const action = String(body.action || "").trim().toLowerCase();
      if (!VALID_BOT_COMMANDS.has(action)) {
        fail(400, "invalid_action", `Unsupported action. Allowed: ${[...VALID_BOT_COMMANDS].join(", ")}`);
      }

      let guilds = [];
      try {
        guilds = await all(
          env,
          `SELECT id, guild_id, server_name FROM discord_guilds WHERE lower(openaw_space) = lower(?) AND status = 'active' LIMIT 5`,
          project.slug
        );
      } catch {}
      const cfgRow = await one(env, "SELECT * FROM discord_bot_configs WHERE project_id = ?", project.id);
      const cfg = formatBotConfigRow(cfgRow, defaultBotConfigForProject(project, guilds));
      const guildId = String(body.guild_id || cfg.guild_id || "").trim().slice(0, 40);
      const botHandle = String(body.bot_handle || cfg.bot_handle || "aither").trim().toLowerCase();
      if (!VALID_BOT_HANDLES.has(botHandle)) fail(400, "invalid_bot_handle", "Invalid bot_handle");

      let channelId = String(body.channel_id || "").trim().slice(0, 40);
      if (action === "announce" && !channelId) channelId = cfg.status_channel_id || cfg.bot_channel_id;
      if (action === "approval_card" && !channelId) channelId = cfg.ops_channel_id || cfg.status_channel_id;
      if (action === "post" && !channelId) fail(400, "channel_required", "channel_id is required for post");

      const content = body.content !== undefined ? str(body.content || "", 2000, { name: "content" }) : "";
      const title = body.title !== undefined ? str(body.title || "", 200, { name: "title" }) : "";
      const messageId = body.message_id !== undefined ? str(body.message_id || "", 40, { name: "message_id" }) : "";
      const stage = body.stage !== undefined ? String(body.stage).trim().toLowerCase() : "";
      const notesAction = body.notes_action !== undefined ? String(body.notes_action).trim().toLowerCase() : "";
      const pluginName = body.plugin !== undefined ? str(body.plugin || "", 64, { name: "plugin" }) : "";
      const promptText = body.prompt !== undefined ? str(body.prompt || "", 1200, { name: "prompt" }) : "";
      const mirrorChannels = Array.isArray(body.channels) ? cleanIdList(body.channels) : undefined;
      const watchPatch = (body.watch && typeof body.watch === "object" && !Array.isArray(body.watch)) ? body.watch : undefined;
      const roleRules = (body.role_rules && typeof body.role_rules === "object" && !Array.isArray(body.role_rules)) ? body.role_rules : undefined;

      if ((action === "post" || action === "announce") && !content) {
        fail(400, "content_required", "content is required for post/announce");
      }
      if (action === "approval_card" && !title) {
        fail(400, "title_required", "title is required for approval_card");
      }
      if (action === "rehandle" && (!channelId || !messageId)) {
        fail(400, "rehandle_params_required", "channel_id and message_id are required for rehandle");
      }
      if (action === "voice_join" && !channelId) {
        fail(400, "channel_required", "channel_id is required for voice_join");
      }
      if (action === "set_stage" && !VALID_COMMUNITY_STAGES.has(stage)) {
        fail(400, "invalid_stage", "stage must be observe, hide, full, or off");
      }
      if (action === "voice_notes" && !VALID_VOICE_NOTES_ACTIONS.has(notesAction)) {
        fail(400, "invalid_notes_action", "notes_action must be start, stop, or status");
      }
      if (action === "toggle_plugin" && !pluginName) {
        fail(400, "plugin_required", "plugin is required for toggle_plugin");
      }
      if (action === "test_prompt" && !(promptText || content)) {
        fail(400, "prompt_required", "prompt is required for test_prompt");
      }
      if (SECRET_PATTERN.test(content) || SECRET_PATTERN.test(title) || SECRET_PATTERN.test(promptText)) {
        fail(400, "secret_rejected", "Refused to dispatch secret-shaped token material to Discord.");
      }

      const cmdPayload = {
        content,
        title,
        message_id: messageId,
        stage,
        ...(notesAction ? { notes_action: notesAction } : {}),
        pin: Boolean(body.pin),
        mirror_to_openaw: Boolean(body.mirror_to_openaw),
        ...(pluginName ? { plugin: pluginName } : {}),
        ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        ...(mirrorChannels !== undefined ? { channels: mirrorChannels } : {}),
        ...(watchPatch !== undefined ? { watch: watchPatch } : {}),
        ...(roleRules !== undefined ? { role_rules: roleRules } : {}),
        ...(promptText ? { prompt: promptText } : {})
      };

      const now = nowIso();
      const actor = user.login || user.id;
      const cmdId = newId("dbc");

      if (action === "set_stage" && cfgRow) {
        await run(
          env,
          "UPDATE discord_bot_configs SET community_stage = ?, updated_by = ?, updated_at = ? WHERE project_id = ?",
          stage, actor, now, project.id
        );
      }

      const dispatchRes = await dispatchDiscordC2Request(env, "POST", "/openaw/discord-bot/command", {
        command_id: cmdId,
        project_slug: project.slug,
        tenant_id: tenantScopeOf(project).tenant_id,
        guild_id: guildId,
        bot_handle: botHandle,
        action,
        channel_id: channelId,
        actor,
        ...cmdPayload
      });

      const status = !dispatchRes.dispatched
        ? "queued"
        : (dispatchRes.ok ? "executed" : "error");
      const responseObj = {
        dispatched: dispatchRes.dispatched,
        http_status: dispatchRes.status,
        detail: dispatchRes.body
      };

      // Optional mirror of announcement/post into openAW channel
      if (body.mirror_to_openaw && (action === "announce" || action === "post") && channelByKey && insertMessage) {
        const targetKey = action === "announce" ? "updates" : "general";
        const ch = (await channelByKey(env, project.id, targetKey)) || (await channelByKey(env, project.id, "general"));
        if (ch) {
          const text = title ? `**${title}**\n${content}` : content;
          const msg = await insertMessage(env, {
            channel: ch,
            userId: user.id,
            body: `[${cfg.bot_name} · Discord C2] ${text}`
          });
          responseObj.openaw_message_id = msg.id;
          if (ctx && typeof ctx.waitUntil === "function" && broadcast) {
            ctx.waitUntil(broadcast(env, ch.id, { type: "message.created", message: msg }));
          }
        }
      }

      await run(
        env,
        `INSERT INTO discord_bot_commands
          (id, project_id, guild_id, bot_handle, action, channel_id, payload_json, status, response_json, actor_login, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        cmdId, project.id, guildId, botHandle, action, channelId,
        JSON.stringify(cmdPayload), status, JSON.stringify(responseObj), actor, now
      );
      const saved = await one(env, "SELECT * FROM discord_bot_commands WHERE id = ?", cmdId);
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: `discord.bot.${action}`,
        target: channelId || guildId || botHandle,
        detail: { command_id: cmdId, status, bot_handle: botHandle }
      });
      return json({ ok: true, command: formatBotCommandRow(saved) }, 201);
    }]
  ];
}

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const WORKSPACE_APPS_MCP_TOOLS = [
  {
    name: "list_world_apps",
    title: "List apps, services & plugins assigned to an openAW World/Project",
    description: "List tenant-scoped apps, services, plugins, and personal member tools assigned to an openAW World or sub-project.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "World/project slug (e.g. aitherium, aitherium-gargbot, occupysaas, the-revengers)" },
        kind: { type: "string", enum: ["app", "service", "plugin", "pack", "link"] }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "assign_world_app",
    title: "Assign an app, service, or plugin to an openAW World/Project",
    description: "Add an app, service, plugin, or pack to an openAW World (leads/owners) or as a personal member tool (scope='member').",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "World/project slug" },
        name: { type: "string", description: "Display name" },
        slug: { type: "string", description: "Short slug" },
        kind: { type: "string", enum: ["app", "service", "plugin", "pack", "link"] },
        url: { type: "string", description: "Target URL (https:// or relative /path)" },
        description: { type: "string" },
        badge: { type: "string" },
        scope: { type: "string", enum: ["world", "project", "member"] },
        pinned: { type: "boolean" }
      },
      required: ["project", "name", "url"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "remove_world_app",
    title: "Remove an assigned app, service, or plugin from a World/Project",
    description: "Remove a world/project app (leads/owners) or your own personal member app by ID.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        app_id: { type: "string" }
      },
      required: ["project", "app_id"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "get_workspace_discord_bot",
    title: "Inspect a Workspace's Discord Bot C2 config, live status & command history",
    description: "Read the Discord bot configuration, linked guild, channel bridges, optional live bot health probe, and recent C2 commands for an openAW workspace.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Workspace slug (e.g. occupysaas, aitherium)" },
        probe: { type: "boolean", description: "Probe live bot /health and mirror status" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "configure_workspace_discord_bot",
    title: "Configure a Workspace's Discord Bot from openAW",
    description: "Update the Discord bot handle, moderation stage, model profile, channels, capabilities, and workspace persona for an openAW workspace (leads/owners).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        guild_id: { type: "string" },
        bot_handle: { type: "string", enum: ["aither", "urbot", "atlas", "demiurge", "lyra", "hera", "iris", "saga", "vera"] },
        bot_name: { type: "string" },
        enabled: { type: "boolean" },
        community_stage: { type: "string", enum: ["observe", "hide", "full", "off"] },
        persona_mode: { type: "string" },
        model_profile: { type: "string" },
        system_prompt: { type: "string" },
        status_channel_id: { type: "string" },
        ops_channel_id: { type: "string" },
        bot_channel_id: { type: "string" },
        capabilities: { type: "object" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "command_workspace_discord_bot",
    title: "Command & Control a Workspace's Discord Bot live from openAW",
    description: "Dispatch a live C2 action (post, announce, approval_card, set_stage, sync_mirror, voice_join, voice_leave, voice_notes, toggle_plugin, set_mirror, configure_watch, set_roles, test_prompt, rehandle, health) to the workspace's Discord bot (leads/owners).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        action: { type: "string", enum: ["post", "announce", "approval_card", "set_stage", "sync_mirror", "voice_join", "voice_leave", "voice_notes", "toggle_plugin", "set_mirror", "configure_watch", "set_roles", "test_prompt", "rehandle", "health"] },
        bot_handle: { type: "string" },
        guild_id: { type: "string" },
        channel_id: { type: "string" },
        title: { type: "string" },
        content: { type: "string" },
        stage: { type: "string", enum: ["observe", "hide", "full", "off"] },
        notes_action: { type: "string", enum: ["start", "stop", "status"] },
        plugin: { type: "string" },
        enabled: { type: "boolean" },
        channels: { type: "array", items: { type: "string" } },
        watch: { type: "object" },
        role_rules: { type: "object" },
        prompt: { type: "string" },
        message_id: { type: "string" },
        mirror_to_openaw: { type: "boolean" }
      },
      required: ["project", "action"],
      additionalProperties: false
    },
    annotations: wr
  }
];

export async function handleWorkspaceAppsMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = appOrigin(env) || "https://www.openaw.org";
  if (name === "list_world_apps") {
    const slug = need(args.project, "project");
    const qs = args.kind ? `?kind=${encodeURIComponent(args.kind)}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/apps${qs}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "assign_world_app") {
    if (!user || !user.scopes || !user.scopes.includes("write")) {
      throw new ToolError("Write scope required to assign apps.");
    }
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/apps`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(args)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "remove_world_app") {
    if (!user || !user.scopes || !user.scopes.includes("write")) {
      throw new ToolError("Write scope required to remove apps.");
    }
    const slug = need(args.project, "project");
    const appId = need(args.app_id, "app_id");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/apps/${encodeURIComponent(appId)}`, { method: "DELETE" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "get_workspace_discord_bot") {
    const slug = need(args.project, "project");
    const qs = args.probe ? "?probe=1" : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/discord-bot${qs}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "configure_workspace_discord_bot") {
    if (!user || !user.scopes || !user.scopes.includes("write")) {
      throw new ToolError("Write scope required to configure the workspace Discord bot.");
    }
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/discord-bot`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(args)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "command_workspace_discord_bot") {
    if (!user || !user.scopes || !user.scopes.includes("write")) {
      throw new ToolError("Write scope required to command the workspace Discord bot.");
    }
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/discord-bot/command`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(args)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  return null;
}

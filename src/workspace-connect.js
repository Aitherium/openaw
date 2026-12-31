// src/workspace-connect.js — Universal Cloud Workspace `+ Connect` API
// Exposes:
//   - GET    /api/workspaces/:slug/connect/info
//   - POST   /api/workspaces/:slug/connect/mcp      (SSRF-safe remote HTTP or local mcp.json for awnode)
//   - POST   /api/workspaces/:slug/connect/agent    (SSRF-safe A2A agent card or ACP binary + envelope)
//   - DELETE /api/workspaces/:slug/connect/:kind/:id
//
// Security invariants:
//   - Fail-closed SSRF validation (reuses validateConnectorEndpoint edge_https: blocks loopback,
//     RFC1918, CGNAT, link-local/metadata IPs, IPv6 private, obfuscated ints, embedded creds).
//   - Zero arbitrary shell execution on cloud edge; stdio mcp.json / ACP entries store metadata
//     for paired awnode delegation tagged with awrun + awwall confinement.
//   - Zero raw secrets stored in plaintext or echoed in responses (env_keys only for stdio,
//     AES-256-GCM vault + last-4 hint for remote HTTP secrets).
//   - 6-layer MCP compliance: 2-hop --routed (3 meta-tools, top 5-8 cap), Read-Auto (<=4 hops) vs
//     Write-Gated Decision Card classification, tight allowed_namespaces on external agents.

import {
  encryptConnectorSecret,
  validateConnectorEndpoint,
} from "./workspace-connectors.js";

const connectTablesReady = new WeakSet();

export const CONNECT_META_TOOLS = Object.freeze([
  "aither_find_tools",
  "aither_call",
  "aither_status",
]);

export const AITHER_STACK_DAEMONS = Object.freeze([
  { id: "awdesk", name: "awdesk", port: 47931, role: "Desktop bridge & local app launcher" },
  { id: "aither-desktop", name: "aither-desktop", port: 47936, role: "Living Desktop & spirit stage bridge" },
  { id: "awnix-bridge", name: "awnix-bridge", port: 47942, role: "awnix platform & connect control plane" },
  { id: "aither-mcpgateway", name: "AitherMCPGateway", port: 8182, role: "2-hop routed MCP gateway (2,022+ tools)" },
  { id: "aither-worldmodel", name: "AitherWorldModel", port: 8197, role: "Sovereign world-model & intent router" },
  { id: "aither-microsec", name: "AitherMicroSec", port: 8240, role: "Zero-libc security & threat gate" },
]);

export function buildAitherStackManifest(slug, env = {}) {
  const cleanSlug = normalizeConnectSlug(slug) || "openaw";
  const gatewayOrigin = String((env && env.GATEWAY_ORIGIN) || "https://mcp.aitherium.com").trim().replace(/\/+$/, "");
  const mcpUrl = `${gatewayOrigin}/w/${cleanSlug}/mcp`;
  return {
    workspace: cleanSlug,
    mcp_url: mcpUrl,
    command: `adk connect w/${cleanSlug} --stack`,
    install_command: "curl -fsSL https://a30.sh/install -o aither-install.sh && sh aither-install.sh",
    store_path: "~/.aither/stack_bindings.json",
    workspace_config_path: `~/.aither/workspaces/${cleanSlug}.json`,
    routed_mode: true,
    max_schema_cap: 8,
    zero_secrets_on_disk: true,
    total: 4,
    components: [
      {
        id: "awdk",
        name: "awdk (Aither Dev Kit)",
        role: "Workspace CLI, routed MCP auto-wirer, packs & skills",
        port: 8099,
        ports: [8099],
        endpoint: "http://127.0.0.1:8099/health",
        config_path: `~/.aither/workspaces/${cleanSlug}.json`,
        command: `adk connect w/${cleanSlug} --awdk`,
      },
      {
        id: "awsh",
        name: "awsh (Aither Shell)",
        role: "Unified terminal & multi-harness session bridge",
        port: 8362,
        ports: [8362],
        endpoint: "http://127.0.0.1:8362/health",
        config_path: "~/.aither/stack_bindings.json",
        command: `adk connect w/${cleanSlug} --awsh`,
      },
      {
        id: "awnode",
        name: "awnode (Sovereign Mesh & GPU Node)",
        role: "AitherMesh, local LLM router (:8150) & awzeal (:8126)",
        port: 8150,
        ports: [8150, 8126],
        endpoint: "http://127.0.0.1:8150/v1/models",
        config_path: "~/.aither/stack_bindings.json",
        command: `adk connect w/${cleanSlug} --awnode`,
      },
      {
        id: "awdaemons",
        name: "awdaemons (Sovereign Fleet Daemons)",
        role: "awdesk, aither-desktop, awnix-bridge, Gateway, WorldModel & MicroSec",
        port: 8182,
        ports: AITHER_STACK_DAEMONS.map((d) => d.port),
        endpoint: "http://127.0.0.1:8182/health",
        config_path: "~/.aither/stack_bindings.json",
        command: `adk connect w/${cleanSlug} --awdaemons`,
        daemons: AITHER_STACK_DAEMONS,
      },
    ],
    daemons: AITHER_STACK_DAEMONS,
  };
}

export const CONNECT_REMOTE_PRESETS = Object.freeze([
  { id: "linear", name: "Linear", url: "https://mcp.linear.app/mcp", auth_mode: "oauth2_pkce", summary: "Issues, projects & sprints via Linear Streamable-HTTP MCP." },
  { id: "notion", name: "Notion", url: "https://mcp.notion.com/mcp", auth_mode: "oauth2_pkce", summary: "Workspace pages & databases via Notion MCP." },
  { id: "figma", name: "Figma", url: "https://mcp.figma.com/mcp", auth_mode: "oauth2_pkce", summary: "Design tokens, frames & specs via Figma MCP." },
  { id: "stripe", name: "Stripe", url: "https://mcp.stripe.com", auth_mode: "oauth2_pkce", summary: "Invoices, subscriptions & read-only billing telemetry." },
  { id: "sentry", name: "Sentry", url: "https://mcp.sentry.dev/mcp", auth_mode: "oauth2_pkce", summary: "Error traces, releases & issue triage." },
  { id: "github", name: "GitHub", url: "https://api.githubcopilot.com/mcp/", auth_mode: "oauth2_pkce", summary: "Repos, PRs, Actions & code search." },
]);

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const NAMESPACE_RE = /^[a-z0-9][a-z0-9._-]{0,60}(?:\.\*)?$/i;

const WRITE_VERB_RE =
  /(?:^|[._-])(draft|upsert|send|deploy|transition|delete|remove|drop|create|update|write|put|post|patch|advance|publish|execute|exec|run|apply|install|provision|revoke|rotate|charge|invoice|merge|push|commit|escalate|broadcast|render|mutate|set|edit|modify|trigger|cancel|close|archive|approve|reject|kill|restart|reboot|stop|start)(?:$|[._-])/i;

const READ_VERB_RE =
  /(?:^|[._-])(list|status|summary|search|find|get|read|fetch|lookup|audit|check|verify|discover|discovery|health|healthz|inspect|info|describe|query|count|diff|log|logs|show|view|metrics|stats|telemetry|ping|catalog|schema|schemas|report|outline|scan)(?:$|[._-])/i;

const SENSITIVE_ENV_RE = /(token|secret|key|pass|pwd|auth|cookie|cred|private|bearer|jwt|pat|dsn)/i;

function cleanStr(v, maxLen = 200) {
  return String(v == null ? "" : v).replace(/[\r\n\t\0]+/g, " ").trim().slice(0, maxLen);
}

export function normalizeConnectSlug(raw) {
  const s = String(raw || "openaw").trim().toLowerCase().replace(/^\/?w\//, "").replace(/^\/+|\/+$/g, "");
  if (!s || !SLUG_RE.test(s)) return null;
  return s;
}

export function classifyConnectTool(toolName) {
  const name = String(toolName || "").trim().toLowerCase();
  if (name === "aither_find_tools" || name === "aither_status" || name === "aither_gateway_status") {
    return { access: "read", requires_approval: false, max_hops: 4 };
  }
  if (!name || WRITE_VERB_RE.test(name)) {
    return { access: "write", requires_approval: true, max_hops: 0 };
  }
  if (READ_VERB_RE.test(name)) {
    return { access: "read", requires_approval: false, max_hops: 4 };
  }
  // Fail-closed default
  return { access: "write", requires_approval: true, max_hops: 0 };
}

export function buildWorkspaceConnectBundle(slug, env = {}) {
  const cleanSlug = normalizeConnectSlug(slug) || "openaw";
  const gatewayOrigin = String((env && env.GATEWAY_ORIGIN) || "https://mcp.aitherium.com").trim().replace(/\/+$/, "");
  const oauthIssuer = String((env && env.AIONYN_OIDC_ISSUER) || "https://idp.aitherium.com/identity").trim().replace(/\/+$/, "");
  const mcpUrl = `${gatewayOrigin}/w/${cleanSlug}/mcp`;
  const serverKey = `aitherium-w-${cleanSlug}`;

  const mcpEntry = {
    type: "http",
    transport: "streamable-http",
    url: mcpUrl,
    routed: true,
    meta_tools: [...CONNECT_META_TOOLS],
    max_schema_cap: 8,
    auth: {
      mode: "oauth2.1_rfc8707",
      resource: gatewayOrigin,
      issuer: oauthIssuer,
    },
  };

  const mcpJsonSnippet = {
    mcpServers: {
      [serverKey]: mcpEntry,
    },
  };

  const commands = {
    stack: `adk connect w/${cleanSlug} --stack`,
    all: `adk connect w/${cleanSlug} --all`,
    antigravity: `adk connect w/${cleanSlug} --antigravity`,
    claude: `claude mcp add --transport http ${serverKey} ${mcpUrl}`,
    codex: `adk connect w/${cleanSlug} --codex`,
    cursor: `adk connect w/${cleanSlug} --cursor`,
    windsurf: `adk connect w/${cleanSlug} --windsurf`,
    hermes: `adk connect w/${cleanSlug} --hermes`,
  };

  const harnesses = [
    {
      id: "antigravity",
      name: "Google Antigravity",
      config_path: "~/.gemini/antigravity/mcp_config.json",
      command: commands.antigravity,
      snippet: JSON.stringify(mcpJsonSnippet, null, 2),
    },
    {
      id: "claude",
      name: "Claude Code",
      config_path: "~/.claude.json",
      command: commands.claude,
      snippet: JSON.stringify(mcpJsonSnippet, null, 2),
    },
    {
      id: "codex",
      name: "OpenAI Codex",
      config_path: "~/.codex/config.toml",
      command: commands.codex,
      snippet: `[mcp_servers.${serverKey}]\nurl = "${mcpUrl}"\ntransport = "streamable-http"\nrouted = true\nauth_mode = "oauth2.1_rfc8707"\n`,
    },
    {
      id: "cursor",
      name: "Cursor",
      config_path: "~/.cursor/mcp.json",
      command: commands.cursor,
      snippet: JSON.stringify(mcpJsonSnippet, null, 2),
    },
    {
      id: "windsurf",
      name: "Windsurf",
      config_path: "~/.codeium/windsurf/mcp_config.json",
      command: commands.windsurf,
      snippet: JSON.stringify(mcpJsonSnippet, null, 2),
    },
    {
      id: "hermes",
      name: "Hermes Agent",
      config_path: "~/.hermes/config.yaml",
      command: commands.hermes,
      snippet: `mcp_servers:\n  ${serverKey}:\n    type: http\n    transport: streamable-http\n    url: "${mcpUrl}"\n    routed: true\n    auth_mode: oauth2.1_rfc8707\n`,
    },
  ];

  return {
    workspace: cleanSlug,
    server_key: serverKey,
    mcp_url: mcpUrl,
    routed_mode: true,
    meta_tools: [...CONNECT_META_TOOLS],
    max_schema_cap: 8,
    max_read_hops: 4,
    auth_mode: "oauth2.1_rfc8707",
    oauth_issuer: oauthIssuer,
    oauth_resource: gatewayOrigin,
    device_pair_url: `https://a30.link/pair?workspace=${encodeURIComponent(cleanSlug)}`,
    device_pair_command: `adk login && adk connect w/${cleanSlug} --all`,
    commands,
    aither_stack: buildAitherStackManifest(cleanSlug, env),
    harnesses,
    mcp_json_snippet: mcpJsonSnippet,
    remote_presets: CONNECT_REMOTE_PRESETS,
  };
}

export async function ensureWorkspaceConnectTables(env) {
  if (!env || !env.DB || connectTablesReady.has(env.DB)) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_mcp_connectors (
      id                TEXT PRIMARY KEY,
      workspace_id      TEXT NOT NULL,
      workspace_slug    TEXT NOT NULL,
      name              TEXT NOT NULL,
      transport         TEXT NOT NULL CHECK (transport IN ('http','stdio')),
      url               TEXT NOT NULL DEFAULT '',
      command           TEXT NOT NULL DEFAULT '',
      args_json         TEXT NOT NULL DEFAULT '[]',
      env_keys_json     TEXT NOT NULL DEFAULT '[]',
      secret_enc        TEXT NOT NULL DEFAULT '',
      secret_hint       TEXT NOT NULL DEFAULT '',
      auth_mode         TEXT NOT NULL DEFAULT 'oauth2_pkce',
      agent_envelope    TEXT NOT NULL DEFAULT 'aither',
      confinement_json  TEXT NOT NULL DEFAULT '{}',
      tools_json        TEXT NOT NULL DEFAULT '[]',
      read_tools_count  INTEGER NOT NULL DEFAULT 0,
      write_tools_count INTEGER NOT NULL DEFAULT 0,
      status            TEXT NOT NULL DEFAULT 'connected',
      created_by        TEXT NOT NULL DEFAULT '',
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_mcp_conn_ws ON workspace_mcp_connectors(workspace_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_connected_agents (
      id                      TEXT PRIMARY KEY,
      workspace_id            TEXT NOT NULL,
      workspace_slug          TEXT NOT NULL,
      name                    TEXT NOT NULL,
      protocol                TEXT NOT NULL CHECK (protocol IN ('a2a','acp')),
      agent_card_url          TEXT NOT NULL DEFAULT '',
      command                 TEXT NOT NULL DEFAULT '',
      allowed_namespaces_json TEXT NOT NULL DEFAULT '[]',
      max_read_hops           INTEGER NOT NULL DEFAULT 4,
      write_gated             INTEGER NOT NULL DEFAULT 1,
      card_summary_json       TEXT NOT NULL DEFAULT '{}',
      status                  TEXT NOT NULL DEFAULT 'connected',
      created_by              TEXT NOT NULL DEFAULT '',
      created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_conn_ag_ws ON workspace_connected_agents(workspace_id, created_at DESC)`),
  ]);
  connectTablesReady.add(env.DB);
}

function serializeMcpRow(r) {
  let args = [];
  let envKeys = [];
  let confinement = {};
  let tools = [];
  try { args = JSON.parse(r.args_json || "[]"); } catch {}
  try { envKeys = JSON.parse(r.env_keys_json || "[]"); } catch {}
  try { confinement = JSON.parse(r.confinement_json || "{}"); } catch {}
  try { tools = JSON.parse(r.tools_json || "[]"); } catch {}
  return {
    id: r.id,
    workspace: r.workspace_slug,
    name: r.name,
    transport: r.transport,
    url: r.url || null,
    command: r.command || null,
    args: Array.isArray(args) ? args : [],
    env_keys: Array.isArray(envKeys) ? envKeys : [],
    has_secret: Boolean(r.secret_enc),
    secret_hint: r.secret_hint || "",
    auth_mode: r.auth_mode || "oauth2_pkce",
    agent_envelope: r.agent_envelope || "aither",
    confinement: confinement && typeof confinement === "object" ? confinement : {},
    tools: Array.isArray(tools) ? tools : [],
    read_tools_count: Number(r.read_tools_count) || 0,
    write_tools_count: Number(r.write_tools_count) || 0,
    status: r.status || "connected",
    created_at: r.created_at,
  };
}

function serializeAgentRow(r) {
  let namespaces = [];
  let cardSummary = {};
  try { namespaces = JSON.parse(r.allowed_namespaces_json || "[]"); } catch {}
  try { cardSummary = JSON.parse(r.card_summary_json || "{}"); } catch {}
  return {
    id: r.id,
    workspace: r.workspace_slug,
    name: r.name,
    protocol: r.protocol,
    agent_card_url: r.agent_card_url || null,
    command: r.command || null,
    allowed_namespaces: Array.isArray(namespaces) ? namespaces : [],
    max_read_hops: Math.min(4, Math.max(1, Number(r.max_read_hops) || 4)),
    write_gated: true,
    card_summary: cardSummary && typeof cardSummary === "object" ? cardSummary : {},
    status: r.status || "connected",
    created_at: r.created_at,
  };
}

function checkConnectOrigin(req, env, url, errorResponse) {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  const allowed = new Set([
    url.origin,
    String((env && env.APP_ORIGIN) || "https://www.openaw.org").replace(/\/+$/, ""),
    "https://www.openaw.org",
    "https://openaw.org",
    "https://openaw-preview.aitherium.com",
  ]);
  if (!allowed.has(origin)) {
    return errorResponse(403, "bad_origin", "Cross-origin workspace connect mutations are refused.");
  }
  return null;
}

async function resolveConnectWorkspace(req, env, deps, rawSlug) {
  const { one, sessionUser, tokenUser, isSiteAdmin } = deps;
  const slug = normalizeConnectSlug(rawSlug);
  if (!slug) return { invalidSlug: true };

  let user = null;
  try { user = (await sessionUser(req, env)) || (await tokenUser(req, env)); } catch {}
  const admin = Boolean(user && isSiteAdmin && isSiteAdmin(user, env));

  let project = null;
  if (env && env.DB) {
    try {
      project = await one(env, `SELECT id, slug, name, visibility FROM projects WHERE slug = ? LIMIT 1`, slug);
    } catch {}
  }

  // Built-in default public commons workspace "openaw" works cleanly even if projects table has no "openaw" row
  if (!project && slug === "openaw") {
    return {
      slug: "openaw",
      workspaceId: "openaw",
      workspaceName: "openAW Commons",
      isPublicDefault: true,
      isPrivate: false,
      user,
      isMember: Boolean(user && user.id),
      canManage: Boolean(user && user.id),
      admin,
    };
  }

  if (!project) return { notFound: true, slug };

  const isPrivate = String(project.visibility || "public").toLowerCase() === "private";
  let role = null;
  if (user && user.id) {
    try {
      const mem = await one(
        env,
        `SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ? LIMIT 1`,
        project.id,
        user.id
      );
      if (mem && !mem.banned_at) role = String(mem.role || "").toLowerCase();
    } catch {}
  }
  const isMember = Boolean(role) || admin;
  const canManage = admin || role === "owner" || role === "admin" || role === "lead" || role === "maintainer";
  return {
    slug: project.slug,
    workspaceId: project.id,
    workspaceName: project.name || project.slug,
    isPublicDefault: false,
    isPrivate,
    user,
    role,
    isMember,
    canManage,
    admin,
  };
}

function classifyDeclaredTools(rawTools) {
  const list = Array.isArray(rawTools) ? rawTools : [];
  const out = [];
  for (const item of list.slice(0, 64)) {
    const name = cleanStr(typeof item === "string" ? item : item && item.name, 96);
    if (!name) continue;
    const desc = cleanStr(typeof item === "string" ? "" : item && item.description, 200);
    const cls = classifyConnectTool(name);
    out.push({
      name,
      description: desc,
      access: cls.access,
      requires_approval: cls.requires_approval,
      max_hops: cls.max_hops,
    });
  }
  return out;
}

function parseMcpJsonSpecs(rawMcpJson) {
  let doc = rawMcpJson;
  if (typeof doc === "string") {
    try { doc = JSON.parse(doc); } catch {
      return { ok: false, error: "Invalid mcp_json syntax; expected a valid JSON object." };
    }
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, error: "mcp_json must be a JSON object with an 'mcpServers' map." };
  }
  const map = doc.mcpServers || doc.servers;
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    return { ok: false, error: "mcp_json must contain a non-empty 'mcpServers' object." };
  }
  const entries = [];
  for (const [rawName, cfg] of Object.entries(map).slice(0, 16)) {
    if (!cfg || typeof cfg !== "object") continue;
    const name = cleanStr(rawName, 64);
    if (!name) continue;
    const url = cleanStr(cfg.url || "", 500);
    const command = cleanStr(cfg.command || "", 120);
    const args = Array.isArray(cfg.args) ? cfg.args.slice(0, 32).map((a) => cleanStr(a, 200)) : [];
    const envObj = cfg.env && typeof cfg.env === "object" && !Array.isArray(cfg.env) ? cfg.env : {};
    // Strip ALL env values — store key names only (zero raw secrets stored or echoed!)
    const envKeys = Object.keys(envObj).map((k) => cleanStr(k, 80)).filter(Boolean).slice(0, 32);
    const hasSensitiveEnv = envKeys.some((k) => SENSITIVE_ENV_RE.test(k));
    const tools = classifyDeclaredTools(cfg.tools);

    if (url && !command) {
      const v = validateConnectorEndpoint(url, "edge_https");
      if (!v.ok) return { ok: false, code: "ssrf_blocked", error: `Server '${name}': ${v.reason}` };
      entries.push({
        name,
        transport: "http",
        url: v.normalized,
        command: "",
        args: [],
        env_keys: envKeys,
        auth_mode: hasSensitiveEnv ? "aither_secrets" : "oauth2_pkce",
        confinement: { runner: "edge_https", firewall: "awwall", confined: true, arbitrary_shell_exec: false },
        tools,
      });
    } else if (command) {
      entries.push({
        name,
        transport: "stdio",
        url: "",
        command,
        args,
        env_keys: envKeys,
        auth_mode: hasSensitiveEnv ? "aither_secrets" : "none",
        confinement: {
          runner: "awrun",
          firewall: "awwall",
          delegated_to: "awnode",
          confined: true,
          arbitrary_shell_exec: false,
        },
        tools,
      });
    }
  }
  if (!entries.length) {
    return { ok: false, error: "No valid remote HTTP or stdio MCP servers found in mcp_json." };
  }
  return { ok: true, entries };
}

export async function handleWorkspaceConnectRoute(req, env, url, ctx, deps) {
  const { json, errorResponse, run, one, all, newId, nowIso } = deps;
  const p = url.pathname;
  const m = req.method.toUpperCase();

  const mInfo = /^\/api\/workspaces\/([^/]+)\/connect\/info$/.exec(p);
  const mMcp = /^\/api\/workspaces\/([^/]+)\/connect\/mcp$/.exec(p);
  const mAgent = /^\/api\/workspaces\/([^/]+)\/connect\/agent$/.exec(p);
  const mDel = /^\/api\/workspaces\/([^/]+)\/connect\/(mcp|agent)\/([A-Za-z0-9_-]{3,80})$/.exec(p);

  if (!mInfo && !mMcp && !mAgent && !mDel) return null;

  const rawSlug = decodeURIComponent((mInfo || mMcp || mAgent || mDel)[1]);
  const wctx = await resolveConnectWorkspace(req, env, deps, rawSlug);
  if (wctx.invalidSlug) {
    return errorResponse(400, "invalid_workspace_slug", "Workspace slug must be lowercase alphanumeric, '-' or '_'.");
  }
  if (wctx.notFound || (wctx.isPrivate && !wctx.isMember)) {
    return errorResponse(404, "workspace_not_found", `Workspace w/${rawSlug} not found.`);
  }

  await ensureWorkspaceConnectTables(env);

  // ── GET /api/workspaces/:slug/connect/info ──────────────────────────────
  if (mInfo && (m === "GET" || m === "HEAD")) {
    const bundle = buildWorkspaceConnectBundle(wctx.slug, env);
    let connectedMcps = [];
    let connectedAgents = [];
    if (env && env.DB && wctx.user && wctx.user.id && wctx.isMember) {
      const mcpRows = wctx.isPublicDefault && !wctx.admin
        ? await all(
            env,
            `SELECT * FROM workspace_mcp_connectors WHERE workspace_id = ? AND created_by = ? ORDER BY created_at DESC LIMIT 40`,
            wctx.workspaceId,
            String(wctx.user.id)
          ).catch(() => [])
        : await all(
            env,
            `SELECT * FROM workspace_mcp_connectors WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 40`,
            wctx.workspaceId
          ).catch(() => []);
      const agRows = wctx.isPublicDefault && !wctx.admin
        ? await all(
            env,
            `SELECT * FROM workspace_connected_agents WHERE workspace_id = ? AND created_by = ? ORDER BY created_at DESC LIMIT 40`,
            wctx.workspaceId,
            String(wctx.user.id)
          ).catch(() => [])
        : await all(
            env,
            `SELECT * FROM workspace_connected_agents WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 40`,
            wctx.workspaceId
          ).catch(() => []);
      connectedMcps = (mcpRows || []).map(serializeMcpRow);
      connectedAgents = (agRows || []).map(serializeAgentRow);
    }

    const res = json({
      ok: true,
      ...bundle,
      workspace_name: wctx.workspaceName,
      authenticated: Boolean(wctx.user && wctx.user.id),
      can_manage: Boolean(wctx.canManage),
      connected_mcps: connectedMcps,
      connected_agents: connectedAgents,
      counts: {
        connected_mcps: connectedMcps.length,
        connected_agents: connectedAgents.length,
      },
    });
    return m === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }

  // All mutations below are strictly authenticated + same-origin guarded
  const oErr = checkConnectOrigin(req, env, url, errorResponse);
  if (oErr) return oErr;
  if (!wctx.user || !wctx.user.id) {
    return errorResponse(401, "auth_required", "Sign in to connect MCP servers or external agents to this workspace.");
  }
  if (!wctx.canManage) {
    return errorResponse(403, "workspace_owner_required", `Workspace owner or lead access is required to manage connections in w/${wctx.slug}.`);
  }

  // ── POST /api/workspaces/:slug/connect/mcp ──────────────────────────────
  if (mMcp && m === "POST") {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return errorResponse(400, "invalid_json", "Expected a JSON object body.");
    }

    const agentEnvelope = cleanStr(body.agent_envelope || "aither", 32).toLowerCase() || "aither";
    let specs = [];

    if (body.mcp_json !== undefined && body.mcp_json !== null && String(body.mcp_json).trim() !== "") {
      const parsed = parseMcpJsonSpecs(body.mcp_json);
      if (!parsed.ok) {
        return errorResponse(400, parsed.code || "invalid_mcp_json", parsed.error);
      }
      specs = parsed.entries;
    } else {
      const transport = cleanStr(body.transport || (body.command ? "stdio" : "http"), 16).toLowerCase();
      if (transport !== "http" && transport !== "stdio") {
        return errorResponse(400, "invalid_transport", "transport must be 'http' or 'stdio'.");
      }
      const name = cleanStr(body.name || "", 64);
      if (!name) return errorResponse(400, "name_required", "Field 'name' is required.");

      const tools = classifyDeclaredTools(body.tools);
      if (transport === "http") {
        const v = validateConnectorEndpoint(body.url, "edge_https");
        if (!v.ok) {
          return errorResponse(400, "ssrf_blocked", v.reason);
        }
        const authMode = ["oauth2_pkce", "aither_secrets", "none"].includes(String(body.auth_mode || "").toLowerCase())
          ? String(body.auth_mode).toLowerCase()
          : (body.secret ? "aither_secrets" : "oauth2_pkce");
        let secretEnc = "";
        let secretHint = "";
        if (body.secret && String(body.secret).trim()) {
          try {
            const encOut = await encryptConnectorSecret(env, wctx.workspaceId, body.secret);
            secretEnc = encOut.enc;
            secretHint = encOut.hint;
          } catch (err) {
            return errorResponse(err.status || 503, err.code || "secret_encryption_unavailable", err.message);
          }
        }
        specs = [
          {
            name,
            transport: "http",
            url: v.normalized,
            command: "",
            args: [],
            env_keys: [],
            secret_enc: secretEnc,
            secret_hint: secretHint,
            auth_mode: authMode,
            confinement: { runner: "edge_https", firewall: "awwall", confined: true, arbitrary_shell_exec: false },
            tools,
          },
        ];
      } else {
        const command = cleanStr(body.command || "", 120);
        if (!command) {
          return errorResponse(400, "command_required", "Stdio MCP entries require 'command' (delegated to paired awnode under awrun+awwall).");
        }
        const args = Array.isArray(body.args) ? body.args.slice(0, 32).map((a) => cleanStr(a, 200)) : [];
        const envKeys = Array.isArray(body.env_keys)
          ? body.env_keys.map((k) => cleanStr(k, 80)).filter(Boolean).slice(0, 32)
          : (body.env && typeof body.env === "object" ? Object.keys(body.env).map((k) => cleanStr(k, 80)).filter(Boolean).slice(0, 32) : []);
        specs = [
          {
            name,
            transport: "stdio",
            url: "",
            command,
            args,
            env_keys: envKeys,
            secret_enc: "",
            secret_hint: "",
            auth_mode: envKeys.some((k) => SENSITIVE_ENV_RE.test(k)) ? "aither_secrets" : "none",
            confinement: {
              runner: "awrun",
              firewall: "awwall",
              delegated_to: "awnode",
              confined: true,
              arbitrary_shell_exec: false,
            },
            tools,
          },
        ];
      }
    }

    const created = [];
    const ts = nowIso();
    for (const sp of specs) {
      const id = newId("wmcp");
      const readCount = sp.tools.filter((t) => t.access === "read").length;
      const writeCount = sp.tools.filter((t) => t.access === "write").length;
      await run(
        env,
        `INSERT INTO workspace_mcp_connectors
          (id, workspace_id, workspace_slug, name, transport, url, command, args_json, env_keys_json, secret_enc, secret_hint, auth_mode, agent_envelope, confinement_json, tools_json, read_tools_count, write_tools_count, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'connected', ?, ?)`,
        id,
        wctx.workspaceId,
        wctx.slug,
        sp.name,
        sp.transport,
        sp.url || "",
        sp.command || "",
        JSON.stringify(sp.args || []),
        JSON.stringify(sp.env_keys || []),
        sp.secret_enc || "",
        sp.secret_hint || "",
        sp.auth_mode || "oauth2_pkce",
        agentEnvelope,
        JSON.stringify(sp.confinement || {}),
        JSON.stringify(sp.tools || []),
        readCount,
        writeCount,
        String(wctx.user.id),
        ts
      );
      const row = await one(env, `SELECT * FROM workspace_mcp_connectors WHERE id = ? LIMIT 1`, id);
      if (row) created.push(serializeMcpRow(row));
    }

    return json(
      {
        ok: true,
        added_count: created.length,
        mcp: created[0] || null,
        mcps: created,
      },
      201
    );
  }

  // ── POST /api/workspaces/:slug/connect/agent ────────────────────────────
  if (mAgent && m === "POST") {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return errorResponse(400, "invalid_json", "Expected a JSON object body.");
    }
    const name = cleanStr(body.name || "", 64);
    if (!name) return errorResponse(400, "name_required", "Field 'name' is required.");

    const protocol = cleanStr(body.protocol || (body.agent_card_url ? "a2a" : "acp"), 16).toLowerCase();
    if (protocol !== "a2a" && protocol !== "acp") {
      return errorResponse(400, "invalid_protocol", "protocol must be 'a2a' or 'acp'.");
    }

    let cardUrl = "";
    let command = "";
    if (protocol === "a2a") {
      const v = validateConnectorEndpoint(body.agent_card_url, "edge_https");
      if (!v.ok) {
        return errorResponse(400, "ssrf_blocked", v.reason);
      }
      cardUrl = v.normalized;
    } else {
      command = cleanStr(body.command || "", 160);
      if (!command) {
        return errorResponse(400, "command_required", "ACP agents require 'command' (delegated to paired awnode under awrun+awwall).");
      }
    }

    // Tight capability envelope: reject unbounded wildcard '*' and clamp Read-Auto hops <= 4
    const rawNs = Array.isArray(body.allowed_namespaces)
      ? body.allowed_namespaces
      : String(body.allowed_namespaces || "").split(",");
    const allowedNamespaces = rawNs
      .map((x) => cleanStr(x, 64).toLowerCase())
      .filter((x) => x && x !== "*" && x !== "*.*" && NAMESPACE_RE.test(x))
      .slice(0, 16);
    if (!allowedNamespaces.length) {
      allowedNamespaces.push(`${wctx.slug}.*`);
    }
    const maxReadHops = Math.min(4, Math.max(1, Math.trunc(Number(body.max_read_hops) || 4)));

    const id = newId("wag");
    const ts = nowIso();
    const cardSummary = {
      delegated_to: protocol === "acp" ? "awnode" : "a2a_remote",
      confinement: protocol === "acp" ? { runner: "awrun", firewall: "awwall", arbitrary_shell_exec: false } : { protocol: "a2a/0.3.0" },
    };

    await run(
      env,
      `INSERT INTO workspace_connected_agents
        (id, workspace_id, workspace_slug, name, protocol, agent_card_url, command, allowed_namespaces_json, max_read_hops, write_gated, card_summary_json, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'connected', ?, ?)`,
      id,
      wctx.workspaceId,
      wctx.slug,
      name,
      protocol,
      cardUrl,
      command,
      JSON.stringify(allowedNamespaces),
      maxReadHops,
      JSON.stringify(cardSummary),
      String(wctx.user.id),
      ts
    );

    const row = await one(env, `SELECT * FROM workspace_connected_agents WHERE id = ? LIMIT 1`, id);
    return json({ ok: true, agent: serializeAgentRow(row) }, 201);
  }

  // ── DELETE /api/workspaces/:slug/connect/:kind/:id ──────────────────────
  if (mDel && m === "DELETE") {
    const kind = mDel[2];
    const targetId = mDel[3];
    const table = kind === "mcp" ? "workspace_mcp_connectors" : "workspace_connected_agents";
    const existing = await one(
      env,
      `SELECT id, created_by FROM ${table} WHERE id = ? AND workspace_id = ? LIMIT 1`,
      targetId,
      wctx.workspaceId
    );
    if (!existing) {
      return errorResponse(404, "not_found", `Connected ${kind} '${targetId}' not found in w/${wctx.slug}.`);
    }
    if (wctx.isPublicDefault && !wctx.admin && String(existing.created_by) !== String(wctx.user.id)) {
      return errorResponse(403, "forbidden", "Cannot remove another user's connection on the shared commons workspace.");
    }
    await run(env, `DELETE FROM ${table} WHERE id = ? AND workspace_id = ?`, targetId, wctx.workspaceId);
    return json({ ok: true, kind, id: targetId, removed: true });
  }

  return errorResponse(405, "method_not_allowed", "Method not allowed.");
}

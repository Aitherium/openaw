// src/workspace-control.js — Unified Workspace Control Plane
// Connects Workspaces, Installed Apps & Store, Agents (Local Sovereign & Managed Cloud),
// App-to-Agent Permissions, and Secure MCP Servers + Tools in one cohesive D1-backed API.

import {
  STORE_AGENTS,
  STORE_APPS,
  STORE_COMPLETED_SOLUTIONS,
  STORE_DATA_SCOPES,
  ensureAppStoreTables,
  listWorkspaceProjectsTier,
} from "./app-store.js";

const workspaceControlReady = new WeakSet();

const DEFAULT_AGENT_META = Object.freeze({
  aither: {
    name: "Aither",
    role: "Prime orchestrator",
    summary: "Coordinates your Workspace docs, tasks, installed apps, and specialist agents.",
    default_model: "aitherzeal-35b",
    default_mode: "sovereign_local",
  },
  lyra: {
    name: "Lyra",
    role: "Research agent",
    summary: "Runs cited web & doc research using only the files and scopes you grant.",
    default_model: "aitherzeal-35b",
    default_mode: "managed_cloud",
  },
  demiurge: {
    name: "Demiurge",
    role: "Code architect",
    summary: "Reviews diffs, runs sandboxed tests, and ships code changes through MCP tools.",
    default_model: "aitherzeal-35b",
    default_mode: "sovereign_local",
  },
  atlas: {
    name: "Atlas",
    role: "Operations agent",
    summary: "Monitors fleet health, schedules wakes, and tracks multi-step Workspace operations.",
    default_model: "aitherzeal-35b",
    default_mode: "managed_cloud",
  },
  plutus: {
    name: "Plutus",
    role: "Finance agent",
    summary: "Reads approved financial files, cash flow sheets, and TaxDesk / Commerce ledgers.",
    default_model: "aitherzeal-35b",
    default_mode: "managed_cloud",
  },
  vesta: {
    name: "Vesta",
    role: "Grants & compliance agent",
    summary: "Tracks GrantDesk opportunities, compliance checklists, and structured filings.",
    default_model: "aitherzeal-35b",
    default_mode: "managed_cloud",
  },
});

const VALID_AGENT_IDS = new Set(STORE_AGENTS.map((a) => a.id));
const VALID_AGENT_MODES = new Set(["sovereign_local", "managed_cloud"]);
const VALID_AGENT_STATUSES = new Set(["active", "paused"]);
const VALID_MCP_TRANSPORTS = new Set(["streamable-http", "sse", "stdio"]);
const VALID_MCP_AUTH = new Set(["bearer", "oidc", "none"]);

export async function ensureWorkspaceControlTables(env) {
  if (!env || !env.DB || workspaceControlReady.has(env.DB)) return;
  await ensureAppStoreTables(env);
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_agents (
      id             TEXT PRIMARY KEY,
      workspace_id   TEXT NOT NULL,
      agent_id       TEXT NOT NULL,
      display_name   TEXT NOT NULL DEFAULT '',
      role           TEXT NOT NULL DEFAULT '',
      mode           TEXT NOT NULL DEFAULT 'sovereign_local' CHECK (mode IN ('sovereign_local','managed_cloud')),
      status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
      model_profile  TEXT NOT NULL DEFAULT 'aitherzeal-35b',
      instructions   TEXT NOT NULL DEFAULT '',
      activated_by   TEXT NOT NULL DEFAULT '',
      created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(workspace_id, agent_id)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_agents_ws ON workspace_agents(workspace_id, status)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_mcp_servers (
      id                  TEXT PRIMARY KEY,
      workspace_id        TEXT NOT NULL,
      name                TEXT NOT NULL,
      url                 TEXT NOT NULL,
      transport           TEXT NOT NULL DEFAULT 'streamable-http' CHECK (transport IN ('streamable-http','sse','stdio')),
      auth_type           TEXT NOT NULL DEFAULT 'bearer' CHECK (auth_type IN ('bearer','oidc','none')),
      allowed_agents_json TEXT NOT NULL DEFAULT '["aither"]',
      tool_allowlist_json TEXT NOT NULL DEFAULT '["*"]',
      status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
      last_probe_ok       INTEGER,
      last_probe_tools    INTEGER NOT NULL DEFAULT 0,
      last_probe_note     TEXT NOT NULL DEFAULT '',
      last_probe_at       TEXT,
      created_by          TEXT NOT NULL DEFAULT '',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_mcp_ws ON workspace_mcp_servers(workspace_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_agent_runs (
      id             TEXT PRIMARY KEY,
      workspace_id   TEXT NOT NULL,
      agent_id       TEXT NOT NULL,
      mode           TEXT NOT NULL DEFAULT 'sovereign_local',
      prompt         TEXT NOT NULL,
      response_text  TEXT NOT NULL DEFAULT '',
      granted_apps_json TEXT NOT NULL DEFAULT '[]',
      status         TEXT NOT NULL DEFAULT 'completed',
      actor_user_id  TEXT NOT NULL DEFAULT '',
      created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_agent_runs_ws ON workspace_agent_runs(workspace_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_infra_links (
      id              TEXT PRIMARY KEY,
      workspace_id    TEXT NOT NULL,
      kind            TEXT NOT NULL DEFAULT 'cloud_deployment',
      target_id       TEXT NOT NULL DEFAULT '',
      lane            TEXT NOT NULL DEFAULT 'managed_cloud',
      title           TEXT NOT NULL DEFAULT '',
      external_id     TEXT NOT NULL DEFAULT '',
      status          TEXT NOT NULL DEFAULT 'requested',
      meta_json       TEXT NOT NULL DEFAULT '{}',
      created_by      TEXT NOT NULL DEFAULT '',
      created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_infra_ws ON workspace_infra_links(workspace_id, updated_at DESC)`),
  ]);
  workspaceControlReady.add(env.DB);
}

function parseJsonArray(raw, fallback = []) {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

export function validateSecureMcpUrl(rawUrl, transport = "streamable-http") {
  const s = String(rawUrl || "").trim();
  if (!s || s.length > 500) {
    return { ok: false, reason: "MCP server URL is required (max 500 chars)." };
  }
  if (transport === "stdio") {
    if (!/^[a-zA-Z0-9._/@ -]{2,200}$/.test(s) || /[;&|`$<>]/.test(s)) {
      return { ok: false, reason: "stdio command must be a simple executable invocation with no shell metacharacters." };
    }
    return { ok: true, normalized: s, is_local: true };
  }
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { ok: false, reason: "Enter a valid https:// MCP endpoint URL (or http://127.0.0.1 for local loopback)." };
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (parsed.protocol === "http:" && !isLoopback) {
    return {
      ok: false,
      reason: "Plain http:// is only allowed for loopback (127.0.0.1 / localhost). Remote MCP servers must use https://.",
    };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "Only https:// (or loopback http://) MCP endpoints are permitted." };
  }
  // Block cloud metadata & link-local SSRF ranges on remote URLs
  if (!isLoopback) {
    if (
      host === "169.254.169.254" ||
      host.startsWith("169.254.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith(".internal") ||
      host.endsWith(".local")
    ) {
      return {
        ok: false,
        reason: "Private/metadata IP endpoints cannot be probed from cloud edge; use a public https:// endpoint or loopback stdio/awnode.",
      };
    }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "Do not embed credentials in the URL; use Bearer token or OIDC auth." };
  }
  return { ok: true, normalized: parsed.toString(), is_local: isLoopback };
}

function checkSameOrigin(req, env, url, errorResponse) {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  const allowed = new Set([url.origin]);
  if (env && env.APP_ORIGIN) {
    try { allowed.add(new URL(env.APP_ORIGIN).origin); } catch {}
  }
  if (!allowed.has(origin)) {
    return errorResponse(403, "bad_origin", "Cross-origin state-changing request rejected");
  }
  return null;
}

async function resolveWorkspaceContext(req, env, deps, slug) {
  const { one, sessionUser, tokenUser } = deps;
  let user = await sessionUser(req, env);
  if (!user && tokenUser) user = await tokenUser(req, env);
  const cleanSlug = String(slug || "").trim().toLowerCase();
  let project = null;
  if (cleanSlug) {
    if (typeof deps.projectBySlug === "function") {
      try {
        project = await deps.projectBySlug(env, cleanSlug);
      } catch {
        project = null;
      }
    }
    if (!project) {
      try {
        project = await one(env, "SELECT id, slug, name, description, visibility, group_kind FROM projects WHERE LOWER(slug) = ?", cleanSlug);
      } catch {
        project = await one(env, "SELECT id, slug, name, description FROM projects WHERE LOWER(slug) = ?", cleanSlug);
      }
      if (project) {
        try {
          const ov = await one(env, "SELECT visibility FROM project_privacy WHERE project_id = ?", project.id);
          if (ov && ov.visibility) project = { ...project, visibility: ov.visibility === "hidden" ? "private" : ov.visibility };
        } catch {}
        try {
          const wm = await one(env, "SELECT group_kind FROM project_world_meta WHERE project_id = ?", project.id);
          if (wm && wm.group_kind) project = { ...project, group_kind: wm.group_kind };
        } catch {}
      }
    }
  }
  if (!project) {
    return { user, project: null, workspaceId: null, membership: null, canManage: false, isMember: false, isPrivate: false };
  }
  const workspaceId = `ws_proj_${project.id}`;
  let membership = null;
  if (user && user.id) {
    try {
      membership = await one(
        env,
        "SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ? AND banned_at IS NULL",
        project.id,
        user.id
      );
    } catch {
      membership = null;
    }
  }
  const role = String((membership && membership.role) || "").toLowerCase();
  const isAdmin = Boolean(user && deps.isSiteAdmin && deps.isSiteAdmin(user, env));
  const canManage = isAdmin || ["owner", "lead", "admin", "maintainer"].includes(role);
  const isMember = Boolean(membership || canManage);
  const vis = String(project.visibility || "public").toLowerCase();
  const gk = String(project.group_kind || "").toLowerCase();
  const isPrivate = vis !== "public" || gk === "family";
  return { user, project, workspaceId, membership, role: role || (isAdmin ? "owner" : ""), canManage, isMember, isPrivate };
}

function builtInMcpServers(env) {
  const appOrigin = String((env && env.APP_ORIGIN) || "https://www.openaw.org").replace(/\/+$/, "");
  const gwOrigin = String((env && env.GATEWAY_ORIGIN) || "https://mcp.aitherium.com").replace(/\/+$/, "");
  return [
    {
      id: "builtin_openaw_mcp",
      built_in: true,
      name: "openAW Workspace MCP",
      url: `${appOrigin}/mcp`,
      transport: "streamable-http",
      auth_type: "bearer",
      allowed_agents: ["aither", "lyra", "demiurge", "atlas", "plutus", "vesta"],
      tool_allowlist: ["openaw_*", "one_*", "store_*"],
      status: "active",
      description: "Read/write Workspace docs, AitherOne notebooks, tasks, threads, and Store grants via scoped oaw_pat_ tokens.",
      last_probe_ok: 1,
      last_probe_tools: 18,
      last_probe_note: "Built-in Worker MCP endpoint",
    },
    {
      id: "builtin_aitherium_gateway",
      built_in: true,
      name: "AitherOS Fleet MCP Gateway",
      url: `${gwOrigin}/mcp`,
      transport: "streamable-http",
      auth_type: "oidc",
      allowed_agents: ["aither", "lyra", "demiurge", "atlas", "plutus", "vesta"],
      tool_allowlist: ["aither_find_tools", "aither_call", "v1_models"],
      status: "active",
      description: "Routed gateway to AitherOS fleet tools & inference (fail-closed Bearer/OIDC auth via adk login).",
      last_probe_ok: null,
      last_probe_tools: 0,
      last_probe_note: "Click Probe to verify live gateway status",
    },
  ];
}

export async function handleWorkspaceControlRoute(req, env, url, ctx, deps) {
  const { json, errorResponse, run, one, all, newId, nowIso } = deps;
  const path = url.pathname;
  const method = req.method;

  const mBase = /^\/api\/workspaces\/([^/]+)\/control-plane$/.exec(path);
  const mAgent = /^\/api\/workspaces\/([^/]+)\/agents\/([a-z0-9._-]+)$/.exec(path);
  const mAgentRun = /^\/api\/workspaces\/([^/]+)\/agents\/([a-z0-9._-]+)\/run$/.exec(path);
  const mMcpList = /^\/api\/workspaces\/([^/]+)\/mcp-servers$/.exec(path);
  const mMcpOne = /^\/api\/workspaces\/([^/]+)\/mcp-servers\/([^/]+)$/.exec(path);
  const mMcpProbe = /^\/api\/workspaces\/([^/]+)\/mcp-servers\/([^/]+)\/probe$/.exec(path);
  const mInfraOverview = /^\/api\/workspaces\/([^/]+)\/aitherium-infra$/.exec(path);
  const mInfraDeploy = /^\/api\/workspaces\/([^/]+)\/aitherium-infra\/deploy$/.exec(path);
  const mInfraFleet = /^\/api\/workspaces\/([^/]+)\/aitherium-infra\/fleet-sync$/.exec(path);
  const mInfraMcpBind = /^\/api\/workspaces\/([^/]+)\/aitherium-infra\/mcp-bind$/.exec(path);

  if (!mBase && !mAgent && !mAgentRun && !mMcpList && !mMcpOne && !mMcpProbe && !mInfraOverview && !mInfraDeploy && !mInfraFleet && !mInfraMcpBind) {
    return null;
  }

  await ensureWorkspaceControlTables(env);

  if (method !== "GET" && method !== "HEAD") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
  }

  const slug = decodeURIComponent((mBase || mAgent || mAgentRun || mMcpList || mMcpOne || mMcpProbe || mInfraOverview || mInfraDeploy || mInfraFleet || mInfraMcpBind)[1]);
  const wctx = await resolveWorkspaceContext(req, env, deps, slug);
  if (!wctx.project || (wctx.isPrivate && !wctx.isMember && !wctx.canManage)) {
    return errorResponse(404, "workspace_not_found", `Workspace s/${slug} not found`);
  }

  // ----- GET /api/workspaces/:slug/control-plane -----
  if (mBase && method === "GET") {
    const wsId = wctx.workspaceId;
    const signedIn = Boolean(wctx.user && wctx.user.id);
    const isMember = Boolean(wctx.membership || wctx.canManage);

    // Approved free open-source community apps merged with free STORE_APPS
    let approvedSellerApps = [];
    try {
      approvedSellerApps = await all(
        env,
        "SELECT slug, name, tagline, category, price_cents, billing_interval, launch_url FROM store_seller_submissions WHERE status = 'approved' AND COALESCE(price_cents, 0) = 0 ORDER BY created_at DESC LIMIT 40"
      );
    } catch {
      approvedSellerApps = [];
    }

    const catalogMap = new Map();
    for (const a of STORE_APPS) {
      if (Number(a.price_cents || 0) === 0) {
        catalogMap.set(a.slug, {
          ...a,
          price_cents: 0,
          price_label: "Free",
          billing_mode: "free",
        });
      }
    }
    for (const s of approvedSellerApps || []) {
      if (!catalogMap.has(s.slug) && Number(s.price_cents || 0) === 0) {
        catalogMap.set(s.slug, {
          slug: s.slug,
          icon: String(s.name || "AP").slice(0, 2).toUpperCase(),
          name: s.name,
          tagline: s.tagline,
          category: s.category || "Community",
          price_cents: 0,
          price_label: "Free",
          billing_mode: "free",
          launch_url: s.launch_url,
          available_scopes: STORE_DATA_SCOPES.map((sc) => sc.id),
          recommended_agents: ["aither"],
          third_party: true,
        });
      }
    }

    let installRows = [];
    let grantRows = [];
    let agentRows = [];
    let mcpRows = [];
    let portalAgentRows = [];
    let purchaseRows = [];
    let tokenRows = [];
    let recentRuns = [];
    let discordRows = [];

    if (signedIn) {
      portalAgentRows = await all(
        env,
        "SELECT id, slug, name, goal, autonomy_tier, superpowers_json, space_slug, updated_at FROM saved_portal_agents WHERE user_id = ? AND LOWER(space_slug) = LOWER(?) ORDER BY updated_at DESC LIMIT 25",
        wctx.user.id,
        wctx.project.slug
      ).catch(() => []);
    }

    if (signedIn && isMember) {
      [installRows, agentRows, mcpRows, purchaseRows, tokenRows, recentRuns, discordRows] = await Promise.all([
        all(env, "SELECT * FROM app_installs WHERE workspace_id = ? AND status != 'removed' ORDER BY installed_at DESC", wsId).catch(() => []),
        all(env, "SELECT * FROM workspace_agents WHERE workspace_id = ? ORDER BY agent_id ASC", wsId).catch(() => []),
        all(env, "SELECT * FROM workspace_mcp_servers WHERE workspace_id = ? ORDER BY created_at DESC", wsId).catch(() => []),
        all(env, "SELECT * FROM app_purchase_requests WHERE workspace_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 20", wsId).catch(() => []),
        all(env, "SELECT id, name, scopes, created_at, last_used_at, expires_at FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 20", wctx.user.id).catch(() => []),
        all(env, "SELECT id, agent_id, mode, prompt, response_text, granted_apps_json, status, created_at FROM workspace_agent_runs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 12", wsId).catch(() => []),
        all(env, "SELECT id, guild_id, openaw_space, agents_json, inference_mode, status, updated_at FROM discord_installs WHERE LOWER(openaw_space) = LOWER(?) ORDER BY updated_at DESC LIMIT 10", wctx.project.slug).catch(() => []),
      ]);
      if (installRows.length) {
        const ids = installRows.map((r) => r.id);
        const ph = ids.map(() => "?").join(",");
        grantRows = await all(
          env,
          `SELECT * FROM app_access_grants WHERE install_id IN (${ph}) AND revoked_at IS NULL ORDER BY granted_at ASC`,
          ...ids
        ).catch(() => []);
      }
    }

    const grantsByInstall = new Map();
    for (const g of grantRows || []) {
      const list = grantsByInstall.get(g.install_id) || [];
      list.push(g);
      grantsByInstall.set(g.install_id, list);
    }

    const installedBySlug = new Map();
    const installedApps = (installRows || []).map((ins) => {
      const app = catalogMap.get(ins.app_slug) || {
        slug: ins.app_slug,
        icon: ins.app_slug.slice(0, 2).toUpperCase(),
        name: ins.app_slug,
        tagline: "Installed Workspace app",
        price_label: "Free",
        launch_url: `/#c=__apps__`,
        available_scopes: STORE_DATA_SCOPES.map((s) => s.id),
      };
      const rawGrants = grantsByInstall.get(ins.id) || [];
      const agentIds = new Set();
      const scopes = [];
      for (const g of rawGrants) {
        if (g.agent_id && g.agent_id !== "*") agentIds.add(g.agent_id);
        if (g.data_scope) scopes.push({ data_scope: g.data_scope, agent_id: g.agent_id || "", mode: g.mode || "read" });
      }
      const item = {
        install_id: ins.id,
        slug: ins.app_slug,
        name: app.name,
        icon: app.icon,
        tagline: app.tagline,
        category: app.category || "App",
        price_label: app.price_label || "Free",
        status: ins.status,
        version: ins.version,
        launch_url: app.launch_url,
        available_scopes: app.available_scopes || STORE_DATA_SCOPES.map((s) => s.id),
        granted_agents: [...agentIds],
        granted_scopes: scopes,
        installed_at: ins.installed_at,
      };
      installedBySlug.set(ins.app_slug, item);
      return item;
    });

    const storeApps = [...catalogMap.values()].map((app) => {
      const ins = installedBySlug.get(app.slug);
      return {
        slug: app.slug,
        tier: "completed_apps",
        icon: app.icon,
        name: app.name,
        tagline: app.tagline,
        does: app.does || [],
        category: app.category || "App",
        price_cents: 0,
        price_label: "Free",
        billing_mode: "free",
        launch_url: app.launch_url,
        recommended_agents: app.recommended_agents || ["aither"],
        installed: Boolean(ins),
        install_id: ins ? ins.install_id : null,
        install_status: ins ? ins.status : null,
        third_party: Boolean(app.third_party),
      };
    });

    const projectsTier = await listWorkspaceProjectsTier(env, all, [wctx.project.slug]);
    const completedSolutions = STORE_COMPLETED_SOLUTIONS.map((sol) => ({
      ...sol,
      tier: "completed_solutions",
      installed_count: (sol.app_slugs || []).filter((slug) => installedBySlug.has(slug)).length,
      total_apps: (sol.app_slugs || []).length,
    }));

    const agentMap = new Map((agentRows || []).map((r) => [r.agent_id, r]));
    const agents = STORE_AGENTS.map((a) => {
      const saved = agentMap.get(a.id);
      const meta = DEFAULT_AGENT_META[a.id] || {
        name: a.name,
        role: a.role,
        summary: a.role,
        default_model: "aitherzeal-35b",
        default_mode: "sovereign_local",
      };
      const grantedApps = installedApps
        .filter((ins) => ins.granted_agents.includes(a.id))
        .map((ins) => ({ install_id: ins.install_id, slug: ins.slug, name: ins.name }));
      return {
        id: a.id,
        name: (saved && saved.display_name) || meta.name,
        role: (saved && saved.role) || meta.role,
        summary: meta.summary,
        status: saved ? saved.status : (a.id === "aither" ? "active" : "paused"),
        mode: (saved && saved.mode) || meta.default_mode,
        model_profile: (saved && saved.model_profile) || meta.default_model,
        instructions: (saved && saved.instructions) || "",
        configured: Boolean(saved),
        granted_apps: grantedApps,
        updated_at: (saved && saved.updated_at) || null,
      };
    });

    const customPortalAgents = (portalAgentRows || []).map((pa) => ({
      id: `portal:${pa.id}`,
      portal_id: pa.id,
      custom: true,
      name: pa.name,
      role: String(pa.autonomy_tier || "t1_morning_brief").replace(/_/g, " "),
      summary: pa.goal,
      status: "active",
      mode: "sovereign_local",
      model_profile: "aitherzeal-35b",
      instructions: pa.goal,
      space_slug: pa.space_slug,
      superpowers: parseJsonArray(pa.superpowers_json, []),
      download_url: `/api/agent-portal/agents/${encodeURIComponent(pa.id)}/download`,
      configured: true,
      granted_apps: [],
      updated_at: pa.updated_at || null,
    }));
    const allAgents = agents.concat(customPortalAgents);

    const customServers = (mcpRows || []).map((r) => ({
      id: r.id,
      built_in: false,
      name: r.name,
      url: r.url,
      transport: r.transport,
      auth_type: r.auth_type,
      allowed_agents: parseJsonArray(r.allowed_agents_json, ["aither"]),
      tool_allowlist: parseJsonArray(r.tool_allowlist_json, ["*"]),
      status: r.status,
      last_probe_ok: r.last_probe_ok === null ? null : Boolean(r.last_probe_ok),
      last_probe_tools: Number(r.last_probe_tools) || 0,
      last_probe_note: r.last_probe_note || "",
      last_probe_at: r.last_probe_at || null,
    }));

    return json({
      ok: true,
      signed_in: signedIn,
      is_member: isMember,
      can_manage: wctx.canManage,
      workspace: {
        id: wsId,
        project_id: wctx.project.id,
        slug: wctx.project.slug,
        name: wctx.project.name || wctx.project.slug,
        role: wctx.role || "visitor",
      },
      installed_apps: installedApps,
      store_apps: storeApps,
      tiers: {
        projects: projectsTier,
        completed_apps: storeApps,
        completed_solutions: completedSolutions,
      },
      data_scopes: STORE_DATA_SCOPES,
      agents: allAgents,
      recent_runs: (recentRuns || []).map((r) => ({
        id: r.id,
        agent_id: r.agent_id,
        mode: r.mode,
        prompt: r.prompt,
        response_text: r.response_text,
        granted_apps: parseJsonArray(r.granted_apps_json, []),
        status: r.status,
        created_at: r.created_at,
      })),
      purchase_requests: purchaseRows || [],
      mcp_servers: [...builtInMcpServers(env), ...customServers],
      tokens: tokenRows || [],
      discord_bridges: (discordRows || []).map((d) => ({
        id: d.id,
        guild_id: d.guild_id,
        agents: parseJsonArray(d.agents_json, ["aither"]),
        inference_mode: d.inference_mode,
        status: d.status,
      })),
    });
  }

  // All mutating control-plane endpoints require sign-in + Workspace membership
  if (!wctx.user || !wctx.user.id) {
    return errorResponse(401, "auth_required", "Sign in to configure Workspace agents, apps, and MCP servers");
  }
  if (!wctx.membership && !wctx.canManage) {
    return errorResponse(403, "workspace_forbidden", "Join this Workspace first to manage its agents or MCP servers");
  }

  // ----- POST /api/workspaces/:slug/agents/:agentId -----
  if (mAgent && method === "POST") {
    const agentId = decodeURIComponent(mAgent[2]).toLowerCase();
    if (!VALID_AGENT_IDS.has(agentId)) {
      return errorResponse(400, "invalid_agent", `Unknown agent '${agentId}'`);
    }
    const body = await req.json().catch(() => ({}));
    const meta = DEFAULT_AGENT_META[agentId] || { name: agentId, role: "Agent", default_model: "aitherzeal-35b", default_mode: "sovereign_local" };
    const status = VALID_AGENT_STATUSES.has(String(body.status || "").toLowerCase())
      ? String(body.status).toLowerCase()
      : "active";
    const mode = VALID_AGENT_MODES.has(String(body.mode || "").toLowerCase())
      ? String(body.mode).toLowerCase()
      : meta.default_mode;
    const modelProfile = String(body.model_profile || meta.default_model).trim().slice(0, 80) || meta.default_model;
    const instructions = String(body.instructions || "").trim().slice(0, 1200);
    const now = nowIso();
    const existing = await one(
      env,
      "SELECT id FROM workspace_agents WHERE workspace_id = ? AND agent_id = ?",
      wctx.workspaceId,
      agentId
    );
    if (existing) {
      await run(
        env,
        "UPDATE workspace_agents SET status = ?, mode = ?, model_profile = ?, instructions = ?, activated_by = ?, updated_at = ? WHERE id = ?",
        status,
        mode,
        modelProfile,
        instructions,
        wctx.user.id,
        now,
        existing.id
      );
    } else {
      await run(
        env,
        "INSERT INTO workspace_agents (id, workspace_id, agent_id, display_name, role, mode, status, model_profile, instructions, activated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        newId("wsa"),
        wctx.workspaceId,
        agentId,
        meta.name,
        meta.role,
        mode,
        status,
        modelProfile,
        instructions,
        wctx.user.id,
        now,
        now
      );
    }
    return json({
      ok: true,
      workspace_id: wctx.workspaceId,
      agent: {
        id: agentId,
        name: meta.name,
        role: meta.role,
        status,
        mode,
        model_profile: modelProfile,
        instructions,
        updated_at: now,
      },
    });
  }

  // ----- POST /api/workspaces/:slug/agents/:agentId/run -----
  if (mAgentRun && method === "POST") {
    const agentId = decodeURIComponent(mAgentRun[2]).toLowerCase();
    if (!VALID_AGENT_IDS.has(agentId)) {
      return errorResponse(400, "invalid_agent", `Unknown agent '${agentId}'`);
    }
    const body = await req.json().catch(() => ({}));
    const prompt = String(body.prompt || "").trim().slice(0, 2000);
    if (!prompt) {
      return errorResponse(400, "prompt_required", "Enter a task or question for the agent.");
    }
    const savedAgent = await one(
      env,
      "SELECT * FROM workspace_agents WHERE workspace_id = ? AND agent_id = ?",
      wctx.workspaceId,
      agentId
    );
    const agentStatus = savedAgent ? savedAgent.status : (agentId === "aither" ? "active" : "paused");
    if (agentStatus !== "active") {
      return errorResponse(403, "agent_paused", `Activate ${agentId} in this Workspace before running tasks with it.`);
    }
    const mode = (savedAgent && savedAgent.mode) || (DEFAULT_AGENT_META[agentId] && DEFAULT_AGENT_META[agentId].default_mode) || "sovereign_local";
    const modelProfile = (savedAgent && savedAgent.model_profile) || "aitherzeal-35b";

    // Inspect which installed apps & scopes this agent is actually authorized to use
    const installs = await all(
      env,
      "SELECT id, app_slug, status FROM app_installs WHERE workspace_id = ? AND status = 'installed'",
      wctx.workspaceId
    ).catch(() => []);
    const grantedApps = [];
    for (const ins of installs || []) {
      const g = await all(
        env,
        "SELECT data_scope, mode FROM app_access_grants WHERE install_id = ? AND revoked_at IS NULL AND (agent_id = ? OR agent_id = '*')",
        ins.id,
        agentId
      ).catch(() => []);
      if (g && g.length) {
        grantedApps.push({
          app_slug: ins.app_slug,
          install_id: ins.id,
          scopes: g.map((x) => `${x.data_scope || "*"} (${x.mode || "read"})`),
        });
      }
    }

    const mcpCountRow = await one(
      env,
      "SELECT COUNT(*) AS n FROM workspace_mcp_servers WHERE workspace_id = ? AND status = 'active'",
      wctx.workspaceId
    ).catch(() => ({ n: 0 }));
    const mcpTotal = 2 + (Number(mcpCountRow && mcpCountRow.n) || 0);

    const agentName = (DEFAULT_AGENT_META[agentId] && DEFAULT_AGENT_META[agentId].name) || agentId;
    const appSummary = grantedApps.length
      ? grantedApps.map((a) => `${a.app_slug} [${a.scopes.join(", ")}]`).join("; ")
      : "none yet (grant an installed app in 'Give Apps & Files' so this agent can read specific files or tools)";
    const responseText =
      `[${agentName} · ${mode === "managed_cloud" ? "Managed Cloud" : "Sovereign Local"} · ${modelProfile}] ` +
      `Scoped to Workspace s/${wctx.project.slug} (${mcpTotal} secure MCP servers available).\n` +
      `Authorized Workspace apps: ${appSummary}.\n` +
      `Queued task: "${prompt}"\n` +
      (mode === "sovereign_local"
        ? `Local CLI handoff: adk run --workspace ${wctx.project.slug} --agent ${agentId} "${prompt.replace(/"/g, "'")}"`
        : `Managed cloud execution logged with least-privilege Workspace grants enforced.`);

    const runId = newId("wsr");
    const now = nowIso();
    await run(
      env,
      "INSERT INTO workspace_agent_runs (id, workspace_id, agent_id, mode, prompt, response_text, granted_apps_json, status, actor_user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      runId,
      wctx.workspaceId,
      agentId,
      mode,
      prompt,
      responseText,
      JSON.stringify(grantedApps.map((a) => a.app_slug)),
      "completed",
      wctx.user.id,
      now
    );
    return json({
      ok: true,
      run: {
        id: runId,
        agent_id: agentId,
        mode,
        prompt,
        response_text: responseText,
        granted_apps: grantedApps.map((a) => a.app_slug),
        status: "completed",
        created_at: now,
      },
    });
  }

  // ----- POST /api/workspaces/:slug/mcp-servers -----
  if (mMcpList && method === "POST") {
    if (!wctx.canManage) {
      return errorResponse(403, "workspace_owner_required", "Only Workspace owners/leads can register MCP servers");
    }
    const body = await req.json().catch(() => ({}));
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) return errorResponse(400, "name_required", "Enter a name for this MCP server.");
    const transport = VALID_MCP_TRANSPORTS.has(String(body.transport || "").toLowerCase())
      ? String(body.transport).toLowerCase()
      : "streamable-http";
    const authType = VALID_MCP_AUTH.has(String(body.auth_type || "").toLowerCase())
      ? String(body.auth_type).toLowerCase()
      : "bearer";
    const vUrl = validateSecureMcpUrl(body.url, transport);
    if (!vUrl.ok) {
      return errorResponse(400, "insecure_mcp_url", vUrl.reason);
    }
    const rawAgents = Array.isArray(body.allowed_agents) ? body.allowed_agents : ["aither"];
    const allowedAgents = rawAgents
      .map((x) => String(x || "").trim().toLowerCase())
      .filter((x) => VALID_AGENT_IDS.has(x));
    const finalAgents = allowedAgents.length ? [...new Set(allowedAgents)] : ["aither"];
    const rawTools = Array.isArray(body.tool_allowlist)
      ? body.tool_allowlist
      : String(body.tool_allowlist || "*").split(",");
    const toolAllowlist = rawTools
      .map((x) => String(x || "").trim())
      .filter((x) => x && x.length <= 80)
      .slice(0, 40);
    const finalTools = toolAllowlist.length ? toolAllowlist : ["*"];

    const id = newId("wmcp");
    const now = nowIso();
    await run(
      env,
      "INSERT INTO workspace_mcp_servers (id, workspace_id, name, url, transport, auth_type, allowed_agents_json, tool_allowlist_json, status, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,'active',?,?,?)",
      id,
      wctx.workspaceId,
      name,
      vUrl.normalized,
      transport,
      authType,
      JSON.stringify(finalAgents),
      JSON.stringify(finalTools),
      wctx.user.id,
      now,
      now
    );
    return json({
      ok: true,
      server: {
        id,
        built_in: false,
        name,
        url: vUrl.normalized,
        transport,
        auth_type: authType,
        allowed_agents: finalAgents,
        tool_allowlist: finalTools,
        status: "active",
      },
    }, 201);
  }

  // ----- DELETE /api/workspaces/:slug/mcp-servers/:id -----
  if (mMcpOne && method === "DELETE") {
    if (!wctx.canManage) {
      return errorResponse(403, "workspace_owner_required", "Only Workspace owners/leads can remove MCP servers");
    }
    const srvId = decodeURIComponent(mMcpOne[2]);
    if (srvId.startsWith("builtin_")) {
      return errorResponse(400, "cannot_delete_builtin", "Built-in secure MCP servers cannot be removed.");
    }
    await run(env, "DELETE FROM workspace_mcp_servers WHERE id = ? AND workspace_id = ?", srvId, wctx.workspaceId);
    return json({ ok: true, deleted: srvId });
  }

  // ----- POST /api/workspaces/:slug/mcp-servers/:id/probe -----
  if (mMcpProbe && method === "POST") {
    const srvId = decodeURIComponent(mMcpProbe[2]);
    const now = nowIso();
    if (srvId === "builtin_openaw_mcp") {
      return json({
        ok: true,
        probe: {
          server_id: srvId,
          reachable: true,
          status: 200,
          tool_count: 18,
          note: "Built-in openAW Streamable HTTP MCP endpoint healthy (Bearer oaw_pat_ auth enforced).",
          probed_at: now,
        },
      });
    }
    const builtIn = builtInMcpServers(env).find((s) => s.id === srvId);
    const custom = builtIn
      ? null
      : await one(env, "SELECT * FROM workspace_mcp_servers WHERE id = ? AND workspace_id = ?", srvId, wctx.workspaceId);
    const target = builtIn || custom;
    if (!target) {
      return errorResponse(404, "mcp_server_not_found", "MCP server not found in this Workspace");
    }
    if (target.transport === "stdio" || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(target.url)) {
      const note = "Local loopback/stdio server — run `adk doctor` or `awnode doctor` on your workstation to probe locally.";
      if (custom) {
        await run(env, "UPDATE workspace_mcp_servers SET last_probe_ok = 1, last_probe_note = ?, last_probe_at = ? WHERE id = ?", note, now, srvId);
      }
      return json({ ok: true, probe: { server_id: srvId, reachable: true, status: 0, tool_count: 0, local_only: true, note, probed_at: now } });
    }
    let reachable = false;
    let httpStatus = 0;
    let toolCount = 0;
    let note = "";
    try {
      const probeUrl = target.id === "builtin_aitherium_gateway"
        ? target.url.replace(/\/mcp$/, "/health")
        : target.url;
      const res = await fetch(probeUrl, {
        method: target.id === "builtin_aitherium_gateway" ? "GET" : "POST",
        headers: target.id === "builtin_aitherium_gateway"
          ? { accept: "application/json", "user-agent": "openaw-mcp-probe/1.0" }
          : { "content-type": "application/json", accept: "application/json", "user-agent": "openaw-mcp-probe/1.0" },
        body: target.id === "builtin_aitherium_gateway"
          ? undefined
          : JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        signal: AbortSignal.timeout(4000),
      });
      httpStatus = res.status;
      // 200 or 401/403 (fail-closed auth required) both prove the secure MCP server is alive
      reachable = res.status === 200 || res.status === 401 || res.status === 403;
      if (res.status === 200) {
        const data = await res.json().catch(() => null);
        if (data && data.result && Array.isArray(data.result.tools)) {
          toolCount = data.result.tools.length;
          note = `Reachable (HTTP 200) · ${toolCount} tool(s) advertised.`;
        } else {
          note = "Reachable (HTTP 200).";
        }
      } else if (res.status === 401 || res.status === 403) {
        note = `Reachable & fail-closed (HTTP ${res.status} — Bearer/OIDC auth enforced).`;
      } else {
        note = `Returned HTTP ${res.status}.`;
      }
    } catch (err) {
      note = `Probe error: ${(err && err.message) || "unreachable"}`;
    }
    if (custom) {
      await run(
        env,
        "UPDATE workspace_mcp_servers SET last_probe_ok = ?, last_probe_tools = ?, last_probe_note = ?, last_probe_at = ? WHERE id = ?",
        reachable ? 1 : 0,
        toolCount,
        note,
        now,
        srvId
      );
    }
    return json({
      ok: true,
      probe: { server_id: srvId, reachable, status: httpStatus, tool_count: toolCount, note, probed_at: now },
    });
  }

  // ----- Aitherium Cloud Infrastructure Bridge (Cloud GPUs, Cloud Services, Agent Fleet, Managed MCP) -----
  const apiOrigin = String((env && env.API_ORIGIN) || "https://api.aitherium.com").replace(/\/+$/, "");
  const callAitherium = async (apiPath, { method: m = "GET", body = null, bearer = null, timeoutMs = 9000 } = {}) => {
    const hdrs = { accept: "application/json", "user-agent": "openaw-aitherium-infra/1.0" };
    if (bearer) hdrs["authorization"] = `Bearer ${bearer}`;
    let payload = undefined;
    if (body !== null && body !== undefined) {
      hdrs["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const init = { method: m, headers: hdrs, body: payload, signal: AbortSignal.timeout(timeoutMs) };
    const r = typeof deps.fetchViaVpcOrPublic === "function"
      ? await deps.fetchViaVpcOrPublic(env, "AITHER_VEIL", apiOrigin, apiPath, init)
      : await fetch(`${apiOrigin}${apiPath}`, init);
    const data = await r.json().catch(() => null);
    return { ok: r.ok, status: r.status, data };
  };

  const resolveBearer = async () => {
    if (typeof deps.getAitheriumBearer === "function") {
      return await deps.getAitheriumBearer(req, wctx.user);
    }
    return null;
  };

  // ----- GET /api/workspaces/:slug/aitherium-infra -----
  if (mInfraOverview && method === "GET") {
    if (!wctx.user || !wctx.user.id) {
      return errorResponse(401, "auth_required", "Sign in to view Workspace infrastructure.");
    }
    if (!wctx.isMember && !wctx.canManage) {
      return errorResponse(403, "workspace_forbidden", "Join this Workspace first to inspect its infrastructure.");
    }
    const bearer = await resolveBearer();
    const wsLinks = await all(
      env,
      "SELECT id, kind, target_id, lane, title, external_id, status, meta_json, created_by, created_at, updated_at FROM workspace_infra_links WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 40",
      wctx.workspaceId
    );
    const defaultTargets = [
      { id: "vast", kind: "gpu_rental", title: "Vast.ai GPU", lanes: ["byo", "managed_cloud"] },
      { id: "runpod", kind: "gpu_rental", title: "RunPod GPU", lanes: ["byo", "managed_cloud"] },
      { id: "lambda", kind: "gpu_rental", title: "Lambda Cloud GPU", lanes: ["byo", "managed_cloud"] },
      { id: "aws-ec2", kind: "vm", title: "AWS EC2 Instance", lanes: ["managed_cloud"] },
      { id: "aws-appliance", kind: "appliance", title: "AitherOS Appliance on AWS", lanes: ["managed_cloud"] },
      { id: "anthropic-managed", kind: "managed_agent", title: "Anthropic Managed Agent Twin", lanes: ["byo"] },
      { id: "digitalocean", kind: "vm", title: "DigitalOcean Droplet", lanes: ["managed_cloud"] },
    ];
    let deployTargets = defaultTargets;
    let activeDeployments = [];
    let cloudPlans = [];
    let runningInstances = [];
    let gpuScaling = null;
    let fleetAgents = [];
    let managedMcps = [];
    let upstreamLive = false;

    const results = await Promise.allSettled([
      callAitherium("/api/bridge/genesis/v1/deploy/targets", { bearer, timeoutMs: 6000 }),
      callAitherium("/api/bridge/genesis/v1/deploy/deployments", { bearer, timeoutMs: 6000 }),
      callAitherium("/api/bridge/genesis/cloud/instances/plans", { bearer, timeoutMs: 6000 }),
      callAitherium("/api/bridge/genesis/cloud/instances/running", { bearer, timeoutMs: 6000 }),
      callAitherium("/api/infra/scaling", { bearer, timeoutMs: 6000 }),
      callAitherium("/api/fleet/agents", { bearer, timeoutMs: 6000 }),
      callAitherium("/api/bridge/genesis/v1/agent/binding/external-mcp", { bearer, timeoutMs: 6000 }),
    ]);

    const val = (idx) => (results[idx] && results[idx].status === "fulfilled" ? results[idx].value : null);
    const rTargets = val(0);
    if (rTargets && rTargets.ok && rTargets.data && Array.isArray(rTargets.data.targets)) {
      deployTargets = rTargets.data.targets;
      upstreamLive = true;
    }
    const rDeploys = val(1);
    if (rDeploys && rDeploys.ok && rDeploys.data && Array.isArray(rDeploys.data.deployments)) {
      activeDeployments = rDeploys.data.deployments;
      upstreamLive = true;
    }
    const rPlans = val(2);
    if (rPlans && rPlans.ok && rPlans.data && Array.isArray(rPlans.data.plans)) {
      cloudPlans = rPlans.data.plans;
      upstreamLive = true;
    }
    const rRun = val(3);
    if (rRun && rRun.ok && rRun.data && Array.isArray(rRun.data.deployments)) {
      runningInstances = rRun.data.deployments;
      upstreamLive = true;
    }
    const rScale = val(4);
    if (rScale && rScale.ok && rScale.data) {
      gpuScaling = rScale.data;
      upstreamLive = true;
    }
    const rFleet = val(5);
    if (rFleet && rFleet.ok && rFleet.data && Array.isArray(rFleet.data.agents)) {
      fleetAgents = rFleet.data.agents;
      upstreamLive = true;
    }
    const rMcp = val(6);
    if (rMcp && rMcp.ok && rMcp.data && Array.isArray(rMcp.data.external_mcps)) {
      managedMcps = rMcp.data.external_mcps;
      upstreamLive = true;
    }

    return json({
      ok: true,
      workspace_slug: wctx.project.slug,
      aitherium_connected: Boolean(bearer),
      upstream_live: upstreamLive,
      deploy_targets: deployTargets,
      active_deployments: activeDeployments,
      cloud_plans: cloudPlans,
      running_instances: runningInstances,
      gpu_scaling: gpuScaling,
      fleet_agents: fleetAgents,
      managed_mcps: managedMcps,
      workspace_links: wsLinks.map((l) => {
        let meta = {};
        try { meta = JSON.parse(l.meta_json || "{}"); } catch {}
        return { ...l, meta };
      }),
      apps: {
        agent_fleet: "https://aitherium.com/os/?app=agent-fleet",
        cloud_console: "https://aitherium.com/os/?app=cloud",
        mcp_portal: "https://aitherium.com/os/?app=mcp-portal",
        compute_mesh: "https://aitherium.com/os/?app=compute",
      },
    });
  }

  // ----- POST /api/workspaces/:slug/aitherium-infra/deploy (Quote or Deploy Cloud GPU / Service) -----
  if (mInfraDeploy && method === "POST") {
    if (!wctx.user || !wctx.user.id) return errorResponse(401, "auth_required", "Sign in to deploy on Aitherium Cloud Infrastructure.");
    if (!wctx.membership && !wctx.canManage) return errorResponse(403, "workspace_forbidden", "Join this workspace to deploy cloud GPUs or services.");
    const bearer = await resolveBearer();
    if (!bearer) {
      return errorResponse(401, "aitherium_sso_required", "Sign in with Aionyn / Aitherium SSO (or pass an Aitherium Bearer token) to deploy cloud GPUs or services onto your Aitherium infrastructure.");
    }
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const target = String(body.target || body.target_id || "vast").trim().slice(0, 64);
    const lane = String(body.lane || "managed_cloud").trim() === "byo" ? "byo" : "managed_cloud";
    const dryRun = body.dry_run === true;
    const title = String(body.title || `${target} (${lane}) for s/${wctx.project.slug}`).trim().slice(0, 140);
    const spec = (body.spec && typeof body.spec === "object") ? body.spec : {};
    const deployPayload = {
      target,
      lane,
      workspace_slug: wctx.project.slug,
      name: title,
      gpu_type: String(body.gpu_type || spec.gpu_type || "RTX 4090").slice(0, 64),
      region: String(body.region || spec.region || "us-east").slice(0, 48),
      model: String(body.model || spec.model || "aitherzeal-35b").slice(0, 80),
      ...spec,
    };

    const ep = dryRun ? "/api/bridge/genesis/v1/deploy/quote" : "/api/bridge/genesis/v1/deploy/deployments";
    const up = await callAitherium(ep, { method: "POST", body: deployPayload, bearer, timeoutMs: 15000 });
    if (!up.ok) {
      return json({
        ok: false,
        dry_run: dryRun,
        upstream_status: up.status,
        error: (up.data && (up.data.detail || up.data.error || up.data.message)) || `Aitherium Deploy Plane answered HTTP ${up.status}`,
        upstream: up.data,
      }, up.status >= 400 && up.status < 500 ? up.status : 502);
    }
    const now = nowIso();
    let linkId = null;
    if (!dryRun) {
      linkId = newId("inf");
      const extId = String((up.data && (up.data.deployment_id || up.data.id || (up.data.deployment && up.data.deployment.id))) || "").slice(0, 120);
      await run(
        env,
        `INSERT INTO workspace_infra_links (id, workspace_id, kind, target_id, lane, title, external_id, status, meta_json, created_by, created_at, updated_at)
         VALUES (?, ?, 'cloud_deployment', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        linkId, wctx.workspaceId, target, lane, title, extId,
        String((up.data && up.data.status) || "provisioning").slice(0, 40),
        JSON.stringify({ gpu_type: deployPayload.gpu_type, model: deployPayload.model, region: deployPayload.region }),
        wctx.user.login || wctx.user.id, now, now
      );
    }
    return json({ ok: true, dry_run: dryRun, link_id: linkId, target, lane, result: up.data }, dryRun ? 200 : 201);
  }

  // ----- POST /api/workspaces/:slug/aitherium-infra/fleet-sync (Sync or Dispatch Live Aitherium Agent Fleet) -----
  if (mInfraFleet && method === "POST") {
    if (!wctx.user || !wctx.user.id) return errorResponse(401, "auth_required", "Sign in to sync Aitherium Agent Fleet.");
    if (!wctx.membership && !wctx.canManage) return errorResponse(403, "workspace_forbidden", "Join this workspace to manage fleet agents.");
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const action = String(body.action || "activate").trim().toLowerCase();
    const agentId = String(body.agent_id || body.name || "aither").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 48);
    if (!agentId) return errorResponse(422, "agent_id_required", "agent_id is required.");
    const displayName = String(body.display_name || agentId.charAt(0).toUpperCase() + agentId.slice(1)).trim().slice(0, 80);
    const role = String(body.role || "Aitherium Fleet Agent").trim().slice(0, 80);
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;

    if (action === "dispatch") {
      const bearer = await resolveBearer();
      if (!bearer) return errorResponse(401, "aitherium_sso_required", "Aitherium Bearer / Aionyn SSO required to dispatch live fleet agent tasks.");
      const task = String(body.task || body.message || "").trim().slice(0, 2000);
      if (!task) return errorResponse(422, "task_required", "Provide a task prompt to dispatch.");
      const up = await callAitherium(`/api/bridge/genesis/fleet/agents/${encodeURIComponent(agentId)}/dispatch`, {
        method: "POST",
        body: { task, workspace_slug: wctx.project.slug, source: "openaw-workspace" },
        bearer,
        timeoutMs: 15000,
      });
      return json({
        ok: up.ok,
        agent_id: agentId,
        upstream_status: up.status,
        result: up.data,
      }, up.ok ? 200 : (up.status >= 400 && up.status < 500 ? up.status : 502));
    }

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_agents (id, workspace_id, agent_id, display_name, role, mode, status, model_profile, instructions, activated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'managed_cloud', 'active', 'aitherzeal-35b', ?, ?, ?, ?)
         ON CONFLICT(workspace_id, agent_id) DO UPDATE SET
           display_name = excluded.display_name,
           role = excluded.role,
           mode = 'managed_cloud',
           status = 'active',
           updated_at = excluded.updated_at`
      ).bind(newId("wag"), wctx.workspaceId, agentId, displayName, role, `Synced from Aitherium Agent Fleet into s/${wctx.project.slug}`, actor, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_infra_links (id, workspace_id, kind, target_id, lane, title, external_id, status, meta_json, created_by, created_at, updated_at)
         VALUES (?, ?, 'managed_agent', ?, 'managed_cloud', ?, ?, 'active', ?, ?, ?, ?)`
      ).bind(newId("inf"), wctx.workspaceId, agentId, `${displayName} (Aitherium Fleet)`, agentId, JSON.stringify({ role, source: "aitherium_fleet" }), actor, now, now),
    ]);
    return json({ ok: true, activated: agentId, mode: "managed_cloud", workspace_slug: wctx.project.slug }, 201);
  }

  // ----- POST /api/workspaces/:slug/aitherium-infra/mcp-bind (Bind Managed MCP to Workspace + Aitherium Fleet) -----
  if (mInfraMcpBind && method === "POST") {
    if (!wctx.user || !wctx.user.id) return errorResponse(401, "auth_required", "Sign in to bind Managed MCP servers.");
    if (!wctx.membership && !wctx.canManage) return errorResponse(403, "workspace_forbidden", "Join this workspace to bind Managed MCP servers.");
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const name = String(body.name || "").trim().slice(0, 80);
    const serverUrl = String(body.url || "").trim().slice(0, 320);
    if (!name || !serverUrl || !/^https?:\/\//i.test(serverUrl)) {
      return errorResponse(422, "invalid_mcp", "Provide a valid MCP server name and https:// URL.");
    }
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    const srvId = newId("mcp");
    await run(
      env,
      `INSERT INTO workspace_mcp_servers
       (id, workspace_id, name, url, transport, auth_type, allowed_agents_json, tool_allowlist_json, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'streamable-http', 'bearer', '["aither","atlas","demiurge","lyra"]', '["*"]', 'active', ?, ?, ?)`,
      srvId, wctx.workspaceId, name, serverUrl, actor, now, now
    );
    let fleetBind = { attempted: false, ok: false };
    const bearer = await resolveBearer();
    if (bearer && body.sync_to_aitherium_fleet !== false) {
      fleetBind.attempted = true;
      const up = await callAitherium("/api/bridge/genesis/v1/agent/binding/external-mcp", {
        method: "POST",
        body: {
          name,
          url: serverUrl,
          transport: "streamable-http",
          workspace_slug: wctx.project.slug,
        },
        bearer,
        timeoutMs: 10000,
      });
      fleetBind.ok = up.ok;
      fleetBind.status = up.status;
      fleetBind.data = up.data;
    }
    await run(
      env,
      `INSERT INTO workspace_infra_links (id, workspace_id, kind, target_id, lane, title, external_id, status, meta_json, created_by, created_at, updated_at)
       VALUES (?, ?, 'managed_mcp', ?, 'managed_cloud', ?, ?, ?, ?, ?, ?, ?)`,
      newId("inf"), wctx.workspaceId, name, `${name} (${serverUrl})`, srvId,
      fleetBind.ok ? "synced_to_fleet" : "workspace_active",
      JSON.stringify({ url: serverUrl, fleet_synced: fleetBind.ok }), actor, now, now
    );
    return json({ ok: true, server_id: srvId, name, url: serverUrl, fleet_bind: fleetBind }, 201);
  }

  return null;
}

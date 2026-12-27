// Tenant- and workspace-scoped World/Project Apps, Services & Plugins registry,
// plus bidirectional AitherRelay & Discord (channel + DM) bridge endpoints for openAW.

const VALID_KINDS = new Set(["app", "service", "plugin", "pack", "link"]);
const VALID_SCOPES = new Set(["world", "project", "member"]);
const VALID_DIRECTIONS = new Set(["inbound", "outbound", "bidirectional"]);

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
      updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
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
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_discord_bridges_proj ON discord_channel_bridges(project_id, enabled)`)
  ]);
  appsTablesReady.add(env.DB);
}

export const CATALOG_PRESETS = [
  { kind: "app", slug: "business-desk", name: "Aither Business Desk", badge: "Business", icon: "BD", url: "/business", description: "Self-hosted AI staff ($0 local AitherCore), AitherOne Office Suite, Switch-from-Claude importer & .WORKFORCE Agent Twins." },
  { kind: "app", slug: "aitheros", name: "AitherOS Living Desktop", badge: "Platform", icon: "AO", url: "https://app.aitherium.com/", description: "Full sovereign desktop, agents, awdesk, Strata files & Lockbox." },
  { kind: "app", slug: "aitherone", name: "AitherOne Docs", badge: "Docs", icon: "1", url: "/one", description: "Collaborative notebooks, Markdown docs & project databases." },
  { kind: "app", slug: "gargbot", name: "GargBot Portal", badge: "Tenant App", icon: "GB", url: "https://garg.aitherium.com/", description: "Company brain — RAG search, staff resumes, projects & proposals." },
  { kind: "app", slug: "gargtracker", name: "GargTracker", badge: "Qualifications", icon: "GT", url: "https://garg.aitherium.com/?app=gargtracker", description: "3-bucket licenses/certificates/degrees, HR renewals, Paylocity v2 & board verification." },
  { kind: "service", slug: "film-desk", name: "Film Desk & DarkMatter", badge: "Service", icon: "FD", url: "https://garg.aitherium.com/?app=film", description: "Photorealistic 3D construction films & media handoffs." },
  { kind: "service", slug: "aither-relay", name: "AitherRelay Comms", badge: "Comms", icon: "AR", url: "https://relay.aitherium.com/", description: "Real-time sovereign rooms, DMs, agent mentions & Discord bridge." },
  { kind: "app", slug: "salescompel", name: "SalesCompel CRM", badge: "CRM", icon: "SC", url: "https://crm.aitherium.com/", description: "Apache-2.0 self-hosted CRM for deals, contacts & pipelines." },
  { kind: "service", slug: "zeroauthy", name: "ZeroAuthy IdP", badge: "Identity", icon: "ZA", url: "https://zeroauthy.aitherium.com/admin/", description: "Apache-2.0 self-hosted OIDC/MFA identity provider with Space RBAC sync." },
  { kind: "app", slug: "signxline", name: "SignXLine eSign", badge: "eSign", icon: "SX", url: "https://github.com/Aitherium/signxline", description: "Self-hostable e-signature workflow with HMAC-verified receipts & CRM auto-close (deploy via awpack/signxline)." },
  { kind: "app", slug: "aerie", name: "Aerie KB", badge: "Wiki", icon: "AE", url: "https://github.com/Aitherium/aerie", description: "Confluence-compatible self-hosted team knowledge base." },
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

function formatAppRow(r) {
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

export async function dispatchOutboundBridges(env, { project, channel, kind = "message", id = "", title = "", body = "", author = null } = {}) {
  if (!env || !env.DB || !project) return { relay: 0, discord: 0 };
  await ensureWorkspaceAppsTables(env);
  const chKey = String((channel && channel.key) || "general");
  const actorLogin = String((author && (author.login || author.name)) || "member");
  const secret = String(env.OPENAW_BRIDGE_SECRET || env.AITHER_PLATFORM_KEY || "").trim();
  const scope = tenantScopeOf(project);
  let relaySent = 0;
  let discordSent = 0;

  // 1. Outbound AitherRelay bindings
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

  // 2. Outbound Discord channel bridges (direct webhook OR configured DISCORD_BRIDGE_URL)
  try {
    const bridges = (await env.DB.prepare(
      `SELECT * FROM discord_channel_bridges
       WHERE project_id = ? AND enabled = 1 AND direction IN ('bidirectional', 'outbound')
         AND (openaw_channel_key = '*' OR openaw_channel_key = ?)`
    ).bind(project.id, chKey).all()).results || [];

    const fallbackBridgeUrl = String(env.DISCORD_BRIDGE_URL || "").trim();
    for (const br of bridges) {
      const hookUrl = String(br.webhook_url || "").trim();
      const targetUrl = hookUrl || fallbackBridgeUrl;
      if (!/^https:\/\//i.test(targetUrl)) continue;
      const isDiscordWebhook = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(targetUrl);
      const preview = title ? `**${title}**\n${String(body || "").slice(0, 1700)}` : String(body || "").slice(0, 1800);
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

  return { relay: relaySent, discord: discordSent };
}

export function createWorkspaceAppsRoutes(deps) {
  const {
    one, all, run, json, fail, deny, readJson, str, newId, nowIso,
    loadProject, membershipOf, can, audit, slugify, emitWorkspaceEvent,
    channelByKey, insertMessage, broadcast, isSiteAdmin
  } = deps;

  return [
    // ----- World / Project / Member Apps, Services & Plugins -----
    ["GET", /^\/api\/projects\/([\w-]+)\/apps$/, async ({ env, user, url }, slug) => {
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user && user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureWorkspaceAppsTables(env);
      const subproject = (url.searchParams.get("subproject") || "").trim().toLowerCase();
      const kindFilter = (url.searchParams.get("kind") || "").trim().toLowerCase();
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

      const canManageWorld = Boolean(user && (can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env))));
      const canAddPersonal = Boolean(user && (!membership || !membership.banned_at));
      return json({
        ok: true,
        slug: project.slug,
        tenant_scope: tenantScopeOf(project),
        can_manage_world: canManageWorld,
        can_add_personal: canAddPersonal,
        apps: items,
        catalog_presets: CATALOG_PRESETS
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/apps$/, async ({ req, env, user }, slug) => {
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
      const id = newId("app");
      const now = nowIso();

      await run(
        env,
        `INSERT INTO project_apps
          (id, project_id, kind, slug, name, description, url, badge, icon, scope, subproject_slug,
           tenant_id, workspace_slug, owner_user_id, config_json, pinned, position, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, project.id, kind, appSlug, name, description, urlVal, badge, icon, scope, subprojectSlug,
        tenantId, workspaceSlug, user.id, configJson, pinned, position, now, now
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
            payload: { action: "added", kind, slug: appSlug, name, scope, tenant_id: tenantId }
          });
        } catch {}
      }
      await audit(env, { projectId: project.id, actorId: user.id, action: "app.assign", target: appSlug, detail: { id, kind, scope, tenant_id: tenantId } });
      return json({ ok: true, app: appObj }, 201);
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/apps\/([\w-]+)$/, async ({ req, env, user }, slug, appId) => {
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
      if (!sets.length) return json({ ok: true, app: formatAppRow(existing) });
      sets.push("updated_at = ?"); args.push(nowIso());
      args.push(appId, project.id);
      await run(env, `UPDATE project_apps SET ${sets.join(", ")} WHERE id = ? AND project_id = ?`, ...args);
      const updated = await one(env, "SELECT * FROM project_apps WHERE id = ?", appId);
      return json({ ok: true, app: formatAppRow(updated) });
    }],

    ["DELETE", /^\/api\/projects\/([\w-]+)\/apps\/([\w-]+)$/, async ({ env, user }, slug, appId) => {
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
    }],

    // ----- Discord Server / Channel / DM Bridge Config -----
    ["GET", /^\/api\/projects\/([\w-]+)\/discord-bridges$/, async ({ env, user }, slug) => {
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user && user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureWorkspaceAppsTables(env);
      let guilds = [];
      try {
        guilds = await all(
          env,
          `SELECT id, guild_id, server_name, invite_url, openaw_space, status, approval_status
           FROM discord_guilds WHERE lower(openaw_space) = lower(?) AND status = 'active' LIMIT 10`,
          project.slug
        );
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
        } catch {}
      }
      const saved = await one(env, "SELECT * FROM discord_channel_bridges WHERE id = ?", id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "discord.bridge.add", target: guildId, detail: { id, openawChannelKey, direction, syncDms } });
      return json({ ok: true, bridge: formatBridgeRow(saved) }, 201);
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
  return null;
}

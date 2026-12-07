// src/workspace-realtime.js — Real-Time Workspace Event Stream (AitherFlux), Presence, Typing & AitherRelay Bridge
// Modular D1 + REST + SSE + MCP backend for openAW workspaces (Slack-parity live collaboration).

const realtimeTableReady = new WeakSet();

export const PRESENCE_TTL_MS = 45 * 1000;
export const TYPING_TTL_MS = 8 * 1000;
const VALID_STATUSES = new Set(["online", "away", "busy", "focus"]);
const VALID_SYNC_MODES = new Set(["bidirectional", "outbound", "inbound", "disabled"]);
const MAX_EVENTS_PER_PROJECT = 1000;
const KEEP_EVENTS_PER_PROJECT = 500;

export async function ensureRealtimeTables(env) {
  if (!env || !env.DB || realtimeTableReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_uid TEXT NOT NULL UNIQUE,
      project_id TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'general',
      event_type TEXT NOT NULL,
      entity_kind TEXT NOT NULL,
      entity_id TEXT,
      actor_id TEXT,
      actor_login TEXT NOT NULL DEFAULT 'system',
      actor_name TEXT,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_events_proj_id ON workspace_events(project_id, id ASC)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_events_proj_chan ON workspace_events(project_id, channel, id DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_presence (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      login TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      avatar_url TEXT,
      role TEXT NOT NULL DEFAULT 'member',
      channel TEXT NOT NULL DEFAULT 'general',
      status TEXT NOT NULL DEFAULT 'online',
      typing INTEGER NOT NULL DEFAULT 0,
      typing_at TEXT,
      last_seen_at TEXT NOT NULL,
      PRIMARY KEY (project_id, user_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_presence_proj_seen ON workspace_presence(project_id, last_seen_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_relay_bindings (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT '*',
      room_id TEXT NOT NULL,
      relay_url TEXT NOT NULL,
      sync_mode TEXT NOT NULL DEFAULT 'bidirectional',
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, channel)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_relay_proj ON workspace_relay_bindings(project_id, channel)`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  realtimeTableReady.add(env.DB);
}

function cleanChannel(raw, fallback = "general") {
  const s = String(raw || "").trim().toLowerCase().replace(/^#/, "").replace(/[^a-z0-9._*-]+/g, "-").slice(0, 64);
  return s || fallback;
}

function cleanRelayRoomId(raw) {
  const s = String(raw || "").trim();
  if (s.length < 2 || s.length > 120 || !/^[a-zA-Z0-9._:/-]+$/.test(s)) return null;
  return s;
}

function cleanRelayUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 300) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "wss:") return null;
    if (!u.hostname) return null;
    return u.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function safeJsonParse(raw, fallback = {}) {
  try {
    const parsed = JSON.parse(String(raw || "{}"));
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function makeEventUid() {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `evt_${Date.now().toString(36)}_${rnd}`;
}

export function formatFluxEvent(row, projectSlug = "") {
  const slug = String(projectSlug || "").toLowerCase();
  const payload = safeJsonParse(row.payload_json, {});
  return {
    id: Number(row.id),
    event_uid: row.event_uid,
    stream: "aither.flux.v1",
    topic: slug ? `openaw.${slug}.${row.event_type}` : `openaw.${row.event_type}`,
    type: row.event_type,
    project_id: row.project_id,
    project_slug: slug || null,
    channel: row.channel || "general",
    entity: {
      kind: row.entity_kind || "workspace",
      id: row.entity_id || null
    },
    actor: {
      id: row.actor_id || null,
      login: row.actor_login || "system",
      name: row.actor_name || row.actor_login || "system"
    },
    data: payload,
    ts: row.created_at
  };
}

export async function emitWorkspaceEvent(env, {
  projectId,
  projectSlug = "",
  channel = "general",
  eventType,
  entityKind = "workspace",
  entityId = null,
  actor = null,
  payload = {}
}) {
  if (!env || !env.DB || !projectId || !eventType) return null;
  try {
    await ensureRealtimeTables(env);
    const uid = makeEventUid();
    const now = new Date().toISOString();
    const ch = cleanChannel(channel, "general");
    const actorId = actor && actor.id ? String(actor.id) : null;
    const actorLogin = (actor && actor.login ? String(actor.login) : "system").slice(0, 80);
    const actorName = (actor && (actor.name || actor.login) ? String(actor.name || actor.login) : actorLogin).slice(0, 120);
    const body = JSON.stringify(payload && typeof payload === "object" ? payload : {}).slice(0, 16000);

    await env.DB.prepare(
      `INSERT INTO workspace_events
        (event_uid, project_id, channel, event_type, entity_kind, entity_id, actor_id, actor_login, actor_name, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      uid,
      String(projectId),
      ch,
      String(eventType).slice(0, 80),
      String(entityKind || "workspace").slice(0, 40),
      entityId ? String(entityId).slice(0, 120) : null,
      actorId,
      actorLogin,
      actorName,
      body,
      now
    ).run();

    const inserted = await env.DB.prepare(
      `SELECT * FROM workspace_events WHERE event_uid = ?`
    ).bind(uid).first();

    // Opportunistic bounded retention trim so D1 never bloats unboundedly.
    if (inserted && Number(inserted.id) % 50 === 0) {
      const cnt = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM workspace_events WHERE project_id = ?`
      ).bind(String(projectId)).first();
      if (cnt && Number(cnt.n) > MAX_EVENTS_PER_PROJECT) {
        await env.DB.prepare(
          `DELETE FROM workspace_events
            WHERE project_id = ?
              AND id NOT IN (
                SELECT id FROM workspace_events WHERE project_id = ? ORDER BY id DESC LIMIT ?
              )`
        ).bind(String(projectId), String(projectId), KEEP_EVENTS_PER_PROJECT).run();
      }
    }

    return inserted ? formatFluxEvent(inserted, projectSlug) : null;
  } catch {
    return null;
  }
}

async function queryWorkspaceEvents(env, project, { since = 0, channel = "", type = "", limit = 50 }) {
  await ensureRealtimeTables(env);
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const safeSince = Math.max(0, Math.floor(Number(since) || 0));
  const ch = channel ? cleanChannel(channel, "") : "";
  const typeFilter = String(type || "").trim().slice(0, 80);

  const clauses = ["project_id = ?"];
  const binds = [project.id];
  if (safeSince > 0) {
    clauses.push("id > ?");
    binds.push(safeSince);
  }
  if (ch) {
    clauses.push("channel = ?");
    binds.push(ch);
  }
  if (typeFilter) {
    if (typeFilter.endsWith(".")) {
      clauses.push("event_type LIKE ?");
      binds.push(`${typeFilter}%`);
    } else {
      clauses.push("event_type = ?");
      binds.push(typeFilter);
    }
  }

  let rows;
  if (safeSince > 0) {
    const res = await env.DB.prepare(
      `SELECT * FROM workspace_events WHERE ${clauses.join(" AND ")} ORDER BY id ASC LIMIT ?`
    ).bind(...binds, safeLimit).all();
    rows = res && Array.isArray(res.results) ? res.results : [];
  } else {
    const res = await env.DB.prepare(
      `SELECT * FROM workspace_events WHERE ${clauses.join(" AND ")} ORDER BY id DESC LIMIT ?`
    ).bind(...binds, safeLimit).all();
    rows = (res && Array.isArray(res.results) ? res.results : []).reverse();
  }

  const latestRow = await env.DB.prepare(
    `SELECT COALESCE(MAX(id), 0) AS max_id FROM workspace_events WHERE project_id = ?`
  ).bind(project.id).first();
  const latestId = Number((latestRow && latestRow.max_id) || 0);
  const events = rows.map((r) => formatFluxEvent(r, project.slug));
  const nextSince = events.length ? events[events.length - 1].id : Math.max(safeSince, latestId);

  return { events, since: safeSince, next_since: nextSince, latest_id: latestId };
}

async function getPresenceSnapshot(env, project, channelFilter = "") {
  await ensureRealtimeTables(env);
  const nowMs = Date.now();
  const staleCutoff = new Date(nowMs - PRESENCE_TTL_MS).toISOString();
  const typingCutoff = new Date(nowMs - TYPING_TTL_MS).toISOString();

  await env.DB.prepare(
    `DELETE FROM workspace_presence WHERE project_id = ? AND last_seen_at < ?`
  ).bind(project.id, staleCutoff).run();

  const res = await env.DB.prepare(
    `SELECT * FROM workspace_presence
      WHERE project_id = ? AND last_seen_at >= ?
      ORDER BY last_seen_at DESC LIMIT 100`
  ).bind(project.id, staleCutoff).all();
  const rows = res && Array.isArray(res.results) ? res.results : [];

  const ch = channelFilter ? cleanChannel(channelFilter, "") : "";
  const contributors = rows.map((r) => {
    const isTyping = Number(r.typing || 0) === 1 && !!r.typing_at && String(r.typing_at) >= typingCutoff;
    return {
      user_id: r.user_id,
      login: r.login,
      name: r.display_name || r.login,
      avatar_url: r.avatar_url || null,
      role: r.role || "member",
      channel: r.channel || "general",
      status: VALID_STATUSES.has(r.status) ? r.status : "online",
      typing: isTyping,
      last_seen_at: r.last_seen_at
    };
  });

  const typing = contributors
    .filter((c) => c.typing && (!ch || c.channel === ch))
    .map((c) => ({ user_id: c.user_id, login: c.login, name: c.name, channel: c.channel }));

  return {
    project: { id: project.id, slug: project.slug, name: project.name },
    channel: ch || null,
    ttl_seconds: Math.round(PRESENCE_TTL_MS / 1000),
    online_count: contributors.length,
    contributors,
    typing
  };
}

function formatRelayBinding(row) {
  return {
    id: row.id,
    project_id: row.project_id,
    channel: row.channel,
    room_id: row.room_id,
    relay_url: row.relay_url,
    sync_mode: row.sync_mode,
    enabled: Boolean(row.enabled),
    updated_by: row.updated_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function listRelayBindings(env, project, channel = "") {
  await ensureRealtimeTables(env);
  const res = await env.DB.prepare(
    `SELECT * FROM workspace_relay_bindings WHERE project_id = ? ORDER BY CASE WHEN channel = '*' THEN 1 ELSE 0 END, channel ASC`
  ).bind(project.id).all();
  const rows = res && Array.isArray(res.results) ? res.results : [];
  const bindings = rows.map(formatRelayBinding);
  const ch = channel ? cleanChannel(channel, "") : "";
  const active =
    (ch && bindings.find((b) => b.enabled && b.channel === ch)) ||
    bindings.find((b) => b.enabled && b.channel === "*") ||
    bindings.find((b) => b.enabled) ||
    null;
  return { bindings, active_binding: active };
}

function canConfigureRelay({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user || user.banned_at) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(user, env)) return true;
  if (typeof can === "function" && can("lead", { user, membership, project }, env)) return true;
  if (membership && !membership.banned_at && ["owner", "lead"].includes(membership.role)) return true;
  return false;
}

export function createRealtimeRoutes(deps) {
  const { json, fail, one, newId, nowIso, readJson, loadProject, membershipOf, can, isSiteAdmin, audit } = deps;

  async function requireRead(env, user, slug) {
    if (user && user.banned_at) fail(403, "banned", "This account is suspended");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user && user.id);
    if (!can("read", { user, membership, project }, env)) fail(404, "not_found", "Project not found");
    if (user && membership && membership.banned_at) fail(403, "banned", "You are banned from this workspace");
    return { project, membership };
  }

  return [
    // GET /api/projects/:slug/events?since=<id>&channel=<ch>&type=<t>&limit=<n>
    ["GET", /^\/api\/projects\/([\w-]+)\/events$/, async ({ req, env, user, url }, slug) => {
      const { project } = await requireRead(env, user, slug);
      const sinceRaw = url.searchParams.get("since") ?? req.headers.get("last-event-id") ?? "0";
      const since = Math.max(0, parseInt(String(sinceRaw || "0"), 10) || 0);
      const channel = url.searchParams.get("channel") || "";
      const type = url.searchParams.get("type") || "";
      const limit = url.searchParams.get("limit") || "50";
      const out = await queryWorkspaceEvents(env, project, { since, channel, type, limit });
      return json({
        project: { id: project.id, slug: project.slug, name: project.name },
        stream: "aither.flux.v1",
        since: out.since,
        next_since: out.next_since,
        latest_id: out.latest_id,
        events: out.events,
        poll_interval_ms: 4000
      });
    }],

    // GET /api/projects/:slug/stream — Worker-safe bounded SSE stream with Last-Event-ID & cursor fallback
    ["GET", /^\/api\/projects\/([\w-]+)\/stream$/, async ({ req, env, user, url }, slug) => {
      const { project } = await requireRead(env, user, slug);
      const sinceRaw = url.searchParams.get("since") ?? req.headers.get("last-event-id") ?? "0";
      let cursor = Math.max(0, parseInt(String(sinceRaw || "0"), 10) || 0);
      const channel = url.searchParams.get("channel") || "";
      const type = url.searchParams.get("type") || "";
      const once = url.searchParams.get("once") === "1" || url.searchParams.get("once") === "true";
      const waitParam = url.searchParams.get("wait_ms");
      const maxWaitMs = once
        ? 0
        : Math.max(0, Math.min(6000, waitParam !== null ? (parseInt(waitParam, 10) || 0) : 1500));

      const initial = await queryWorkspaceEvents(env, project, { since: cursor, channel, type, limit: 50 });
      cursor = initial.next_since;
      const presenceSnap = await getPresenceSnapshot(env, project, channel);

      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const send = (chunk) => {
            try { controller.enqueue(encoder.encode(chunk)); } catch { /* closed */ }
          };
          send(`retry: 3000\n`);
          send(`: openaw aither.flux.v1 stream for ${project.slug}\n\n`);

          for (const ev of initial.events) {
            send(`id: ${ev.id}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
          }
          send(`event: presence\ndata: ${JSON.stringify(presenceSnap)}\n\n`);

          // Bounded wait window so Cloudflare Workers never hang; client reconnects via Last-Event-ID or polls /events.
          if (maxWaitMs > 0 && initial.events.length === 0) {
            const deadline = Date.now() + maxWaitMs;
            while (Date.now() < deadline) {
              const sleepMs = Math.min(750, Math.max(50, deadline - Date.now()));
              await new Promise((r) => setTimeout(r, sleepMs));
              if (req.signal && req.signal.aborted) break;
              let stillAllowed = true;
              try {
                let freshUser = user || null;
                if (user && user.id && env && env.DB) {
                  const dbUser = typeof one === "function"
                    ? await one(env, "SELECT * FROM users WHERE id = ?", user.id)
                    : await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
                  if (!dbUser || dbUser.banned_at) {
                    stillAllowed = false;
                  } else {
                    freshUser = dbUser;
                  }
                }
                if (stillAllowed) {
                  const freshProject = await loadProject(env, slug);
                  const freshMembership = await membershipOf(env, freshProject.id, freshUser && freshUser.id);
                  if (!can("read", { user: freshUser, membership: freshMembership, project: freshProject }, env)) {
                    stillAllowed = false;
                  } else if (freshUser && freshMembership && freshMembership.banned_at) {
                    stillAllowed = false;
                  }
                }
              } catch {
                stillAllowed = false;
              }
              if (!stillAllowed) {
                send(`event: revoked\ndata: ${JSON.stringify({ code: "access_revoked" })}\n\n`);
                try { controller.close(); } catch { /* ignore */ }
                return;
              }
              const delta = await queryWorkspaceEvents(env, project, { since: cursor, channel, type, limit: 50 });
              if (delta.events.length > 0) {
                for (const ev of delta.events) {
                  send(`id: ${ev.id}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
                }
                cursor = delta.next_since;
                break;
              }
            }
          }

          send(`event: cursor\ndata: ${JSON.stringify({ next_since: cursor, poll_url: `/api/projects/${project.slug}/events?since=${cursor}`, poll_interval_ms: 4000 })}\n\n`);
          try { controller.close(); } catch { /* ignore */ }
        }
      });

      return new Response(stream, {
        status: 200,
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          "x-accel-buffering": "no",
          "x-openaw-next-since": String(cursor)
        }
      });
    }],

    // GET /api/projects/:slug/presence
    ["GET", /^\/api\/projects\/([\w-]+)\/presence$/, async ({ env, user, url }, slug) => {
      const { project } = await requireRead(env, user, slug);
      const channel = url.searchParams.get("channel") || "";
      const snap = await getPresenceSnapshot(env, project, channel);
      return json(snap);
    }],

    // POST /api/projects/:slug/presence — heartbeat { channel, typing, status }
    ["POST", /^\/api\/projects\/([\w-]+)\/presence$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "auth_required", "Sign in to publish workspace presence");
      if (user.banned_at) fail(403, "banned", "This account is suspended");
      const { project, membership } = await requireRead(env, user, slug);
      if (membership && membership.banned_at) fail(403, "banned", "You are banned from this workspace");
      const isAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      if (!isAdmin && !membership) {
        fail(403, "forbidden", "Join this workspace to publish workspace presence");
      }
      await ensureRealtimeTables(env);
      const body = await readJson(req);
      const channel = cleanChannel(body.channel, "general");
      const status = VALID_STATUSES.has(String(body.status || "").toLowerCase())
        ? String(body.status).toLowerCase()
        : "online";
      const typing = Boolean(body.typing);
      const now = nowIso();
      const role = (membership && !membership.banned_at && membership.role) || (isSiteAdmin && isSiteAdmin(user, env) ? "lead" : "member");

      await env.DB.prepare(
        `INSERT INTO workspace_presence
          (project_id, user_id, login, display_name, avatar_url, role, channel, status, typing, typing_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, user_id) DO UPDATE SET
          login = excluded.login,
          display_name = excluded.display_name,
          avatar_url = excluded.avatar_url,
          role = excluded.role,
          channel = excluded.channel,
          status = excluded.status,
          typing = excluded.typing,
          typing_at = excluded.typing_at,
          last_seen_at = excluded.last_seen_at`
      ).bind(
        project.id,
        user.id,
        String(user.login || "member").slice(0, 80),
        String(user.name || user.login || "member").slice(0, 120),
        user.avatar_url || null,
        role,
        channel,
        status,
        typing ? 1 : 0,
        typing ? now : null,
        now
      ).run();

      const snap = await getPresenceSnapshot(env, project, channel);
      return json({ ok: true, ...snap });
    }],

    // GET /api/projects/:slug/relay
    ["GET", /^\/api\/projects\/([\w-]+)\/relay$/, async ({ env, user, url }, slug) => {
      const { project, membership } = await requireRead(env, user, slug);
      const channel = url.searchParams.get("channel") || "";
      const { bindings, active_binding } = await listRelayBindings(env, project, channel);
      return json({
        project: { id: project.id, slug: project.slug, name: project.name },
        bindings,
        active_binding,
        can_configure: canConfigureRelay({ user, membership, project, can, isSiteAdmin, env })
      });
    }],

    // PUT /api/projects/:slug/relay
    ["PUT", /^\/api\/projects\/([\w-]+)\/relay$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "auth_required", "Sign in to configure AitherRelay bindings");
      if (user.banned_at) fail(403, "banned", "This account is suspended");
      const { project, membership } = await requireRead(env, user, slug);
      if (membership && membership.banned_at) fail(403, "banned", "You are banned from this workspace");
      if (!canConfigureRelay({ user, membership, project, can, isSiteAdmin, env })) {
        fail(403, "forbidden", "Only Space leads or owners can configure AitherRelay bindings");
      }
      await ensureRealtimeTables(env);
      const body = await readJson(req);
      const channel = body.channel ? cleanChannel(body.channel, "*") : "*";

      if (body.remove === true) {
        await env.DB.prepare(
          `DELETE FROM workspace_relay_bindings WHERE project_id = ? AND channel = ?`
        ).bind(project.id, channel).run();
        await emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: channel === "*" ? "general" : channel,
          eventType: "relay.updated",
          entityKind: "relay",
          entityId: channel,
          actor: user,
          payload: { action: "removed", channel }
        });
        await audit(env, { projectId: project.id, actorId: user.id, action: "relay.remove", target: channel });
        const { bindings, active_binding } = await listRelayBindings(env, project, channel);
        return json({ ok: true, removed: true, channel, bindings, active_binding });
      }

      const roomId = cleanRelayRoomId(body.room_id);
      if (!roomId) fail(400, "invalid", "room_id must be 2-120 characters (letters, digits, ., _, :, /, -)");
      const relayUrl = cleanRelayUrl(body.relay_url);
      if (!relayUrl) fail(400, "invalid", "relay_url must be a valid https:// or wss:// URL");
      const syncMode = String(body.sync_mode || "bidirectional").toLowerCase();
      if (!VALID_SYNC_MODES.has(syncMode)) {
        fail(400, "invalid", "sync_mode must be bidirectional, outbound, inbound, or disabled");
      }
      const enabled = body.enabled !== undefined ? Boolean(body.enabled) : syncMode !== "disabled";
      const now = nowIso();
      const id = newId("rly");

      await env.DB.prepare(
        `INSERT INTO workspace_relay_bindings
          (id, project_id, channel, room_id, relay_url, sync_mode, enabled, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, channel) DO UPDATE SET
          room_id = excluded.room_id,
          relay_url = excluded.relay_url,
          sync_mode = excluded.sync_mode,
          enabled = excluded.enabled,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at`
      ).bind(
        id,
        project.id,
        channel,
        roomId,
        relayUrl,
        syncMode,
        enabled ? 1 : 0,
        user.login || user.id,
        now,
        now
      ).run();

      const saved = await env.DB.prepare(
        `SELECT * FROM workspace_relay_bindings WHERE project_id = ? AND channel = ?`
      ).bind(project.id, channel).first();
      const binding = formatRelayBinding(saved);

      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: channel === "*" ? "general" : channel,
        eventType: "relay.updated",
        entityKind: "relay",
        entityId: binding.id,
        actor: user,
        payload: {
          action: "configured",
          channel: binding.channel,
          room_id: binding.room_id,
          relay_url: binding.relay_url,
          sync_mode: binding.sync_mode,
          enabled: binding.enabled
        }
      });
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "relay.configure",
        target: binding.room_id,
        detail: `${binding.channel} (${binding.sync_mode})`
      });

      const { bindings, active_binding } = await listRelayBindings(env, project, channel);
      return json({ ok: true, binding, bindings, active_binding });
    }]
  ];
}

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const REALTIME_MCP_TOOLS = [
  {
    name: "list_workspace_events",
    title: "List live AitherFlux workspace events",
    description: "Fetch structured AitherFlux-shaped live events (tasks, to-dos, milestones, docs, messages, relay updates) for an openAW project since a cursor ID.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug, e.g. salescompel or zeroauthy" },
        since: { type: "integer", minimum: 0, description: "Cursor event ID; returns events strictly newer than this ID" },
        channel: { type: "string", description: "Optional channel filter (e.g. general, tasks, docs)" },
        type: { type: "string", description: "Optional event type exact match or prefix ending in '.' (e.g. task., doc.created)" },
        limit: { type: "integer", minimum: 1, maximum: 100 }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "get_workspace_presence",
    title: "Get active workspace presence & typing status",
    description: "Return active online contributors (auto-expiring stale heartbeats >45s) and who is currently typing in an openAW project or channel.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug" },
        channel: { type: "string", description: "Optional channel name to scope typing indicators" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "configure_relay_bridge",
    title: "Configure AitherRelay room bridge for a project",
    description: "Bind (or remove) an openAW project or channel to an AitherRelay room (room_id, relay_url, sync_mode). Requires lead/owner role and write scope.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug" },
        channel: { type: "string", description: "Channel slug or '*' for whole project (default '*')" },
        room_id: { type: "string", description: "AitherRelay room identifier, e.g. relay:zeroauthy-core" },
        relay_url: { type: "string", description: "AitherRelay endpoint URL (https:// or wss://)" },
        sync_mode: { type: "string", enum: ["bidirectional", "outbound", "inbound", "disabled"] },
        enabled: { type: "boolean" },
        remove: { type: "boolean", description: "Set true to delete the relay binding for this channel" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: wr
  }
];

export async function handleRealtimeMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = appOrigin(env) || "https://www.openaw.org";
  if (name === "list_workspace_events") {
    const slug = need(args.project, "project");
    const qp = new URLSearchParams();
    if (args.since !== undefined) qp.set("since", String(args.since));
    if (args.channel) qp.set("channel", String(args.channel));
    if (args.type) qp.set("type", String(args.type));
    if (args.limit !== undefined) qp.set("limit", String(args.limit));
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/events${qs}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "get_workspace_presence") {
    const slug = need(args.project, "project");
    const qs = args.channel ? `?channel=${encodeURIComponent(String(args.channel))}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/presence${qs}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "configure_relay_bridge") {
    if (!(user.scopes || []).includes("write")) {
      throw new ToolError("This token is read-only. Create a token with the write scope to configure AitherRelay bindings.");
    }
    const slug = need(args.project, "project");
    const payload = {
      channel: args.channel || "*",
      ...(args.remove ? { remove: true } : {
        room_id: need(args.room_id, "room_id"),
        relay_url: need(args.relay_url, "relay_url"),
        sync_mode: args.sync_mode || "bidirectional",
        ...(args.enabled !== undefined ? { enabled: Boolean(args.enabled) } : {})
      })
    };
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/relay`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  return null;
}

export const REALTIME_OPENAPI_PATHS = {
  "/api/projects/{slug}/events": {
    get: { summary: "Fetch structured AitherFlux-shaped live workspace events since a cursor ID" }
  },
  "/api/projects/{slug}/stream": {
    get: { summary: "Worker-safe bounded SSE stream (text/event-stream) with Last-Event-ID and cursor polling fallback" }
  },
  "/api/projects/{slug}/presence": {
    get: { summary: "List active online contributors (45s TTL) and live typing indicators" },
    post: { summary: "Publish contributor presence heartbeat and typing indicator" }
  },
  "/api/projects/{slug}/relay": {
    get: { summary: "List AitherRelay room bindings for a project" },
    put: { summary: "Bind or remove an AitherRelay room for a project or channel (leads/owners only)" }
  }
};

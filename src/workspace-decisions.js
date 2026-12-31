// src/workspace-decisions.js — openAW Workspace Decisions & Action Desk API
// Lets workspace members and local agents/swarms surface, answer, snooze, and
// dispatch autonomous fixes for Decision Cards directly inside /w/<slug>.
//
// Security contract (matches workspace-connectors.js):
//   - Private / hidden / family workspaces return 404 to signed-out callers and non-members.
//   - All state-changing routes (POST / DELETE) require authenticated workspace membership
//     (or site admin) plus same-origin CSRF check when an Origin header is present.
//   - Option keys are validated against the card's declared options (plus explicit "custom"/"steer").

const decisionsReady = new WeakSet();

const VALID_PRIORITIES = new Set(["critical", "urgent", "high", "normal", "low"]);
const VALID_STATUSES = new Set(["open", "answered", "dismissed"]);

function checkSameOrigin(req, env, url, errorResponse) {
  const site = String(req.headers.get("sec-fetch-site") || "").trim().toLowerCase();
  if (site === "cross-site") {
    return errorResponse(403, "bad_origin", "Cross-site state-changing request rejected");
  }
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

function safeDecode(raw) {
  try { return decodeURIComponent(raw); } catch { return null; }
}

async function ensureWorkspaceDecisionsTables(env, run) {
  const db = env && env.DB;
  if (!db) return;
  if (decisionsReady.has(db)) return;
  await run(
    env,
    `CREATE TABLE IF NOT EXISTS workspace_decisions (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      card_id TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      facts_json TEXT NOT NULL DEFAULT '[]',
      options_json TEXT NOT NULL DEFAULT '[]',
      agent TEXT NOT NULL DEFAULT 'aither',
      source TEXT NOT NULL DEFAULT 'workspace',
      host TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'open',
      answer_key TEXT NOT NULL DEFAULT '',
      answer_label TEXT NOT NULL DEFAULT '',
      answer_note TEXT NOT NULL DEFAULT '',
      answered_by TEXT NOT NULL DEFAULT '',
      answered_at TEXT,
      snoozed_until TEXT,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  );
  await run(
    env,
    `CREATE INDEX IF NOT EXISTS idx_ws_decisions_ws_status ON workspace_decisions(workspace_id, status, updated_at DESC)`
  );
  await run(
    env,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_ws_decisions_ws_card ON workspace_decisions(workspace_id, card_id)`
  );
  decisionsReady.add(db);
}

async function resolveWorkspaceAuth(req, env, deps, slug) {
  const { one, sessionUser, tokenUser, isSiteAdmin } = deps;
  let user = sessionUser ? await sessionUser(req, env) : null;
  if (!user && tokenUser) user = await tokenUser(req, env);
  const cleanSlug = String(slug || "").trim().toLowerCase();
  let project = null;
  if (cleanSlug) {
    try {
      project = await one(env, "SELECT id, slug, name, visibility, group_kind FROM projects WHERE LOWER(slug) = ?", cleanSlug);
    } catch {
      project = await one(env, "SELECT id, slug, name FROM projects WHERE LOWER(slug) = ?", cleanSlug).catch(() => null);
    }
    if (project) {
      try {
        const ov = await one(env, "SELECT visibility FROM project_privacy WHERE project_id = ?", project.id);
        if (ov && ov.visibility) project = { ...project, visibility: ov.visibility === "hidden" ? "private" : ov.visibility };
      } catch {}
    }
  }
  if (!project) return { user, project: null, workspaceId: null, isMember: false, canManage: false, isPrivate: false };
  const workspaceId = `ws_proj_${project.id}`;
  let membership = null;
  if (user && user.id) {
    membership = await one(
      env,
      "SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ? AND banned_at IS NULL",
      project.id,
      user.id
    ).catch(() => null);
  }
  const role = String((membership && membership.role) || "").toLowerCase();
  const isAdmin = Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));
  const canManage = isAdmin || ["owner", "lead", "admin", "maintainer"].includes(role);
  const isMember = Boolean(membership || canManage);
  const vis = String(project.visibility || "public").toLowerCase();
  const isPrivate = vis !== "public" || String(project.group_kind || "").toLowerCase() === "family";
  return { user, project, workspaceId, isMember, canManage, isPrivate };
}

function normalizeOptions(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const key = String(item.key || "").trim().slice(0, 64);
    const label = String(item.label || key).trim().slice(0, 120);
    if (!key || seen.has(key.toLowerCase())) continue;
    seen.add(key.toLowerCase());
    out.push({
      key,
      label,
      consequence: String(item.consequence || "").trim().slice(0, 280),
      recommended: Boolean(item.recommended),
    });
  }
  return out;
}

function normalizeFacts(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((f) => String(f == null ? "" : f).trim().slice(0, 320))
    .filter(Boolean)
    .slice(0, 12);
}

function formatDecisionRow(r) {
  if (!r) return null;
  let facts = [];
  let options = [];
  try { facts = JSON.parse(r.facts_json || "[]"); } catch {}
  try { options = JSON.parse(r.options_json || "[]"); } catch {}
  return {
    id: r.card_id || r.id,
    row_id: r.id,
    card_id: r.card_id || r.id,
    title: r.title,
    summary: r.summary || "",
    detail: r.detail || "",
    facts: Array.isArray(facts) ? facts : [],
    options: Array.isArray(options) ? options : [],
    agent: r.agent || "aither",
    source: r.source || "workspace",
    host: r.host || "",
    priority: r.priority || "normal",
    urgent: r.priority === "critical" || r.priority === "urgent" || r.priority === "high",
    status: r.status || "open",
    answer_key: r.answer_key || "",
    answer_label: r.answer_label || "",
    answer_note: r.answer_note || "",
    answered_by: r.answered_by || "",
    answered_at: r.answered_at || null,
    snoozed_until: r.snoozed_until || null,
    origin: "workspace",
    created_by: r.created_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export async function handleWorkspaceDecisionsRoute(req, env, url, _ctx, deps) {
  const { json, errorResponse, run, one, all, newId, nowIso } = deps;
  const p = url.pathname;
  const m = req.method.toUpperCase();

  const match = p.match(/^\/api\/workspaces\/([^/]+)\/decisions(?:\/([^/]+)(?:\/(answer|snooze))?)?\/?$/);
  if (!match) return null;

  const slug = safeDecode(match[1]);
  const cardParam = match[2] ? safeDecode(match[2]) : "";
  if (slug === null || cardParam === null) {
    return errorResponse(400, "invalid_path", "Malformed URL encoding in path");
  }
  const subAction = match[3] || "";

  await ensureWorkspaceDecisionsTables(env, run);
  const auth = await resolveWorkspaceAuth(req, env, deps, slug);
  if (!auth.project) {
    return errorResponse(404, "not_found", "Workspace not found");
  }
  if (auth.isPrivate && !auth.isMember) {
    return errorResponse(404, "not_found", "Workspace not found");
  }

  // GET /api/workspaces/:slug/decisions
  if (!cardParam && m === "GET") {
    const statusFilter = String(url.searchParams.get("status") || "open").trim().toLowerCase();
    const includeSnoozed = url.searchParams.get("include_snoozed") === "1";
    const now = nowIso();

    const rows = await all(
      env,
      `SELECT * FROM workspace_decisions
       WHERE workspace_id = ?
       ORDER BY CASE priority WHEN 'critical' THEN 0 WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END,
                updated_at DESC
       LIMIT 100`,
      auth.workspaceId
    );
    const formatted = (rows || []).map(formatDecisionRow).filter(Boolean);
    const openCards = formatted.filter((c) => {
      if (c.status !== "open") return false;
      if (!includeSnoozed && c.snoozed_until && c.snoozed_until > now) return false;
      return true;
    });
    const recentAnswered = formatted.filter((c) => c.status === "answered").slice(0, 20);
    const list = statusFilter === "all"
      ? formatted
      : (statusFilter === "answered" ? recentAnswered : openCards);

    return json({
      ok: true,
      workspace: auth.project.slug,
      can_manage: auth.canManage,
      can_answer: auth.isMember,
      open_count: openCards.length,
      decisions: list,
      recent_answered: recentAnswered,
    });
  }

  // All mutating routes require auth + same-origin + workspace membership
  const originErr = checkSameOrigin(req, env, url, errorResponse);
  if (originErr) return originErr;
  if (!auth.user) {
    return errorResponse(401, "unauthorized", "Sign in to manage workspace decisions");
  }
  if (!auth.isMember) {
    return errorResponse(403, "forbidden", "Workspace membership required to create or answer decisions");
  }

  // POST /api/workspaces/:slug/decisions — create or upsert a Decision Card
  if (!cardParam && m === "POST") {
    let body = {};
    try { body = await req.json(); } catch {
      return errorResponse(400, "invalid_json", "Request body must be valid JSON");
    }
    const title = String(body.title || "").trim().slice(0, 200);
    if (!title) {
      return errorResponse(400, "missing_title", "Decision card title is required");
    }
    const summary = String(body.summary || body.text || title).trim().slice(0, 1200);
    const detail = String(body.detail || "").trim().slice(0, 2400);
    const facts = normalizeFacts(body.facts);
    const options = normalizeOptions(body.options);
    const rawPrio = String(body.priority || body.urgency || "normal").trim().toLowerCase();
    const priority = VALID_PRIORITIES.has(rawPrio) ? rawPrio : "normal";
    const agent = String(body.agent || "aither").trim().slice(0, 48) || "aither";
    const source = String(body.source || "workspace").trim().slice(0, 64) || "workspace";
    const host = String(body.host || "").trim().slice(0, 64);
    const rawCardId = String(body.card_id || body.id || "").trim().slice(0, 64);
    const cardId = /^[a-zA-Z0-9._:-]{2,64}$/.test(rawCardId) ? rawCardId : `d-${newId("dc").slice(-6)}`;
    const ts = nowIso();
    const actor = String(auth.user.login || auth.user.username || auth.user.id || "member").slice(0, 64);

    const existing = await one(
      env,
      "SELECT * FROM workspace_decisions WHERE workspace_id = ? AND card_id = ?",
      auth.workspaceId,
      cardId
    );
    if (existing) {
      await run(
        env,
        `UPDATE workspace_decisions
         SET title = ?, summary = ?, detail = ?, facts_json = ?, options_json = ?,
             agent = ?, source = ?, host = ?, priority = ?, status = 'open',
             snoozed_until = NULL, updated_at = ?
         WHERE id = ?`,
        title, summary, detail, JSON.stringify(facts), JSON.stringify(options),
        agent, source, host, priority, ts, existing.id
      );
      const updated = await one(env, "SELECT * FROM workspace_decisions WHERE id = ?", existing.id);
      return json({ ok: true, decision: formatDecisionRow(updated), updated: true }, 200);
    }

    const rowId = newId("wdc");
    await run(
      env,
      `INSERT INTO workspace_decisions (
        id, workspace_id, card_id, title, summary, detail, facts_json, options_json,
        agent, source, host, priority, status, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
      rowId, auth.workspaceId, cardId, title, summary, detail,
      JSON.stringify(facts), JSON.stringify(options),
      agent, source, host, priority, actor, ts, ts
    );
    const created = await one(env, "SELECT * FROM workspace_decisions WHERE id = ?", rowId);
    return json({ ok: true, decision: formatDecisionRow(created) }, 201);
  }

  // Locate target card by card_id or row id
  const target = await one(
    env,
    "SELECT * FROM workspace_decisions WHERE workspace_id = ? AND (card_id = ? OR id = ?)",
    auth.workspaceId,
    cardParam,
    cardParam
  );
  if (!target) {
    return errorResponse(404, "not_found", "Decision card not found");
  }

  // POST /api/workspaces/:slug/decisions/:id/answer
  if (subAction === "answer" && m === "POST") {
    let body = {};
    try { body = await req.json(); } catch {
      return errorResponse(400, "invalid_json", "Request body must be valid JSON");
    }
    const rawKey = String(body.key || body.choice || "").trim().slice(0, 64);
    const note = String(body.note || body.reply || "").trim().slice(0, 1000);
    if (!rawKey && !note) {
      return errorResponse(400, "missing_answer", "Provide an option key or reply note");
    }
    let options = [];
    try { options = JSON.parse(target.options_json || "[]"); } catch {}
    let matched = null;
    if (Array.isArray(options) && options.length > 0) {
      matched = options.find((o) => String(o.key || "").toLowerCase() === rawKey.toLowerCase()) || null;
      if (!matched && rawKey && rawKey !== "custom" && rawKey !== "steer") {
        return errorResponse(400, "invalid_option", `Option '${rawKey}' is not valid for this card`);
      }
    }
    const finalKey = matched ? matched.key : (rawKey || "custom");
    const finalLabel = matched ? (matched.label || matched.key) : (String(body.label || finalKey).trim().slice(0, 120));
    const actor = String(auth.user.login || auth.user.username || auth.user.id || "member").slice(0, 64);
    const ts = nowIso();
    await run(
      env,
      `UPDATE workspace_decisions
       SET status = 'answered', answer_key = ?, answer_label = ?, answer_note = ?,
           answered_by = ?, answered_at = ?, snoozed_until = NULL, updated_at = ?
       WHERE id = ?`,
      finalKey, finalLabel, note, actor, ts, ts, target.id
    );
    const updated = await one(env, "SELECT * FROM workspace_decisions WHERE id = ?", target.id);
    return json({ ok: true, decision: formatDecisionRow(updated) });
  }

  // POST /api/workspaces/:slug/decisions/:id/snooze
  if (subAction === "snooze" && m === "POST") {
    let body = {};
    try { body = await req.json(); } catch {}
    const minutes = Math.max(1, Math.min(1440, Math.round(Number(body.minutes) || 15)));
    const until = new Date(Date.now() + minutes * 60_000).toISOString();
    const ts = nowIso();
    await run(
      env,
      `UPDATE workspace_decisions SET snoozed_until = ?, updated_at = ? WHERE id = ?`,
      until, ts, target.id
    );
    const updated = await one(env, "SELECT * FROM workspace_decisions WHERE id = ?", target.id);
    return json({ ok: true, snoozed_until: until, decision: formatDecisionRow(updated) });
  }

  // DELETE /api/workspaces/:slug/decisions/:id
  if (!subAction && m === "DELETE") {
    if (!auth.canManage && target.created_by !== String(auth.user.login || auth.user.username || auth.user.id || "")) {
      return errorResponse(403, "forbidden", "Only workspace admins or the card creator can delete decisions");
    }
    await run(env, "DELETE FROM workspace_decisions WHERE id = ?", target.id);
    return json({ ok: true, deleted: target.card_id });
  }

  return errorResponse(405, "method_not_allowed", "Method not allowed");
}

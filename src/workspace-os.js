// src/workspace-os.js — Private AitherOS Online (openaw.org): Notes, AI Chat, and Vault.
//
// Every record is scoped:
//   * `personal`      -> strictly keyed by user_id; invisible (404) to every other user.
//   * `space:<slug>`  -> shared with current members of Space <slug>; non-members get 403 on lists, 404 on ids.
// AI Chat replies come ONLY from the sovereign os-edge `/api/llm/chat` (HMAC ticket, caps ["llm"]).
// If the edge is down we return 502 edge_unavailable, keep the user's message, and store NO assistant reply.

import {
  EdgeError,
  nowIso,
  newId,
  resolveWorkspaceUser,
  csrfViolation,
  resolveScope,
  canAccessScopedRow,
  isHttpUrl,
  callEdge,
  runSyntheticRoute
} from "./workspace-browser.js";
import { buildSensePromptBlock } from "./workspace-sense.js";
import { isInternalDiagnosticSource } from "./a30-search-client.js";

const CHAT_CONTEXT_MESSAGES = 20;
const LLM_EDGE_TIMEOUT_MS = 95000;
const MAX_TITLE = 200;
const MAX_NOTE_BODY = 50000;
const MAX_CHAT_CONTENT = 8000;
const MAX_ASSISTANT_CONTENT = 32000;
const MAX_VAULT_BODY = 20000;
const ID_RE = /^[A-Za-z0-9_-]{4,80}$/;

const SECRET_PATTERNS = [
  /(api[_-]?key|secret|token|password|passwd|bearer)\s*[:=]/i,
  /-----BEGIN/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/,
  /\b(?:sk|rk)-[A-Za-z0-9_-]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\boaw_pat_[A-Za-z0-9_-]{20,}/
];

function looksLikeSecret(...parts) {
  const text = parts.filter((x) => x != null).map(String).join("\n");
  return SECRET_PATTERNS.some((re) => re.test(text));
}

const CHAT_SYSTEM_PROMPT =
  "You are Aither, the assistant inside the user's Private AitherOS Online desktop on openaw.org. " +
  "Answer clearly and concisely. If you do not know something, say so.";

// ── D1 schema ───────────────────────────────────────────────────────────────

const osTablesReady = new WeakSet();

async function ensureOsTables(db) {
  if (!db || osTablesReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_os_notes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'personal',
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_os_notes_scope ON workspace_os_notes(scope, user_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_os_chat_threads (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'personal',
      title TEXT NOT NULL DEFAULT '',
      is_shared INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_os_chat_threads_scope ON workspace_os_chat_threads(scope, user_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_os_chat_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      sources_json TEXT NOT NULL DEFAULT '[]',
      seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_os_chat_messages_thread ON workspace_os_chat_messages(thread_id, seq)`,
    `CREATE TABLE IF NOT EXISTS workspace_os_vault (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'personal',
      kind TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_os_vault_scope ON workspace_os_vault(scope, user_id, created_at DESC)`
  ];
  for (const sql of stmts) await db.prepare(sql).run();
  // Safe additive migration for pre-existing D1 tables created before per-owner thread privacy
  try {
    await db.prepare("ALTER TABLE workspace_os_chat_threads ADD COLUMN is_shared INTEGER NOT NULL DEFAULT 0").run();
  } catch {}
  // Safe additive migration for pre-existing D1 tables created before persisted Ask/Research sources
  try {
    await db.prepare("ALTER TABLE workspace_os_chat_messages ADD COLUMN sources_json TEXT NOT NULL DEFAULT '[]'").run();
  } catch {}
  osTablesReady.add(db);
}

// ── Formatting / validation ─────────────────────────────────────────────────

function parseTags(raw) {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

function normalizeTags(input) {
  if (input == null) return [];
  const arr = Array.isArray(input) ? input : String(input).split(",");
  const out = [];
  for (const t of arr) {
    const s = String(t || "").trim().replace(/^#/, "").slice(0, 40);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 20) break;
  }
  return out;
}

function formatNote(r) {
  return { id: r.id, scope: r.scope, title: r.title || "", body: r.body || "", tags: parseTags(r.tags_json), created_at: r.created_at, updated_at: r.updated_at };
}

function formatThread(r) {
  return {
    id: r.id,
    scope: r.scope,
    title: r.title || "",
    shared: Boolean(Number(r.is_shared || 0)),
    owner_user_id: r.user_id || "",
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

const MAX_CHAT_SOURCES = 25;

function normalizeChatSources(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  for (const rawItem of input) {
    let item = rawItem;
    if (typeof rawItem === "string") {
      const s = rawItem.trim();
      if (!s) continue;
      item = { url: s, title: s };
    }
    if (!item || typeof item !== "object") continue;
    if (isInternalDiagnosticSource(item)) continue;
    const rawUrl = String(item.url || item.href || "").trim().slice(0, 1000);
    const url = rawUrl && isHttpUrl(rawUrl) ? rawUrl : "";
    let domain = String(item.domain || "").trim().toLowerCase().replace(/^www\./, "").slice(0, 120);
    if (!domain && url) {
      try {
        domain = new URL(url).hostname.toLowerCase().replace(/^www\./, "").slice(0, 120);
      } catch {}
    }
    const title = String(item.title || domain || url || "").trim().slice(0, 200);
    const snippet = String(item.snippet || item.description || item.summary || "").trim().slice(0, 400);
    if (!url && !title) continue;
    const dedupeKey = (url || title).toLowerCase().replace(/\/+$/, "");
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const entry = { url, title, domain, snippet };
    if (item.published_date) entry.published_date = String(item.published_date).trim().slice(0, 40);
    out.push(entry);
    if (out.length >= MAX_CHAT_SOURCES) break;
  }
  return out;
}

function parseChatSources(raw) {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    return normalizeChatSources(v);
  } catch {
    return [];
  }
}

function formatMessage(r) {
  const out = { id: r.id, role: r.role, content: r.content, created_at: r.created_at };
  if (r.model) out.model = r.model;
  const sources = parseChatSources(r.sources_json);
  if (r.role === "assistant" || sources.length > 0) {
    out.sources = sources;
    if (sources.length > 0) {
      out.citations = sources.map((s) => s.url).filter(Boolean);
    }
  }
  return out;
}

function formatVault(r) {
  return { id: r.id, scope: r.scope, kind: r.kind, title: r.title || "", url: r.url || "", body: r.body || "", created_at: r.created_at };
}

function scopeWhere(sc, user) {
  // Public auto-joined hub space:openaw must never pool personal notes/vault across strangers.
  if (sc.kind === "personal" || sc.scope === "space:openaw") {
    return { sql: "scope = ? AND user_id = ?", args: [sc.scope, String(user.id)] };
  }
  return { sql: "scope = ?", args: [sc.scope] };
}

function chatThreadWhere(sc, user) {
  // Ask / AI chat threads are strictly private to their owner by default.
  // Sharing inside a non-personal Space requires explicit opt-in (is_shared = 1).
  if (sc.kind === "personal" || sc.scope === "space:openaw") {
    return { sql: "scope = ? AND user_id = ?", args: [sc.scope, String(user.id)] };
  }
  return {
    sql: "scope = ? AND (user_id = ? OR COALESCE(is_shared, 0) = 1)",
    args: [sc.scope, String(user.id)],
  };
}

function escapeLike(s) {
  return String(s).replace(/[\\%_]/g, (c) => `\\${c}`);
}

async function loadScopedRow(env, user, table, id) {
  if (!ID_RE.test(id)) return null;
  const row = await env.DB.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first();
  if (!row) return null;
  if (row.scope === "space:openaw" && String(row.user_id) !== String(user.id)) return null;
  return (await canAccessScopedRow(env, user, row)) ? row : null;
}

function extractReply(data) {
  if (!data || typeof data !== "object") return { content: "", model: "" };
  const choice = Array.isArray(data.choices) ? data.choices[0] : null;
  let content = "";
  if (choice && choice.message && typeof choice.message.content === "string") content = choice.message.content;
  else if (choice && typeof choice.text === "string") content = choice.text;
  else if (typeof data.reply === "string") content = data.reply;
  else if (typeof data.content === "string") content = data.content;
  else if (data.message && typeof data.message.content === "string") content = data.message.content;
  return { content: String(content || "").trim(), model: String(data.model || "") };
}

// ── Route handler ───────────────────────────────────────────────────────────

function isOsPath(p) {
  return p === "/api/os" || p.startsWith("/api/os/");
}

async function handleOsRoute(req, env, ctx, url, deps) {
  const p = url.pathname.replace(/\/+$/, "");
  if (!isOsPath(p)) return null;
  const { json, errorResponse, readJson } = deps;
  const m = req.method;

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "AitherOS database unavailable");
  const user = await resolveWorkspaceUser(req, env, deps);
  if (!user) return errorResponse(401, "auth_required", "Sign in to use AitherOS Online");
  if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
  await ensureOsTables(env.DB);
  const uid = String(user.id);

  // ── Notes ────────────────────────────────────────────────────────────────
  if (p === "/api/os/notes") {
    if (m === "GET" || m === "HEAD") {
      const sc = await resolveScope(env, user, url.searchParams.get("scope"));
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const w = scopeWhere(sc, user);
      const q = String(url.searchParams.get("q") || "").trim().slice(0, 200);
      let sql = `SELECT * FROM workspace_os_notes WHERE ${w.sql}`;
      const args = [...w.args];
      if (q) {
        sql += " AND (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\' OR tags_json LIKE ? ESCAPE '\\')";
        const like = `%${escapeLike(q)}%`;
        args.push(like, like, like);
      }
      sql += " ORDER BY updated_at DESC LIMIT 500";
      const { results } = await env.DB.prepare(sql).bind(...args).all();
      return json({ ok: true, scope: sc.scope, notes: (results || []).map(formatNote) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const sc = await resolveScope(env, user, body.scope);
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const title = String(body.title || "").trim().slice(0, MAX_TITLE);
      const text = String(body.body || "");
      if (!title && !text.trim()) return errorResponse(400, "invalid_note", "A note needs a title or body");
      if (text.length > MAX_NOTE_BODY) return errorResponse(413, "too_large", `Note body max ${MAX_NOTE_BODY} characters`);
      const ts = nowIso();
      const row = { id: newId("note"), user_id: uid, scope: sc.scope, title, body: text, tags_json: JSON.stringify(normalizeTags(body.tags)), created_at: ts, updated_at: ts };
      await env.DB.prepare(
        "INSERT INTO workspace_os_notes (id, user_id, scope, title, body, tags_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(row.id, row.user_id, row.scope, row.title, row.body, row.tags_json, row.created_at, row.updated_at).run();
      return json({ ok: true, note: formatNote(row) }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const noteMatch = /^\/api\/os\/notes\/([^/]+)$/.exec(p);
  if (noteMatch) {
    const id = decodeURIComponent(noteMatch[1]);
    const row = await loadScopedRow(env, user, "workspace_os_notes", id);
    if (!row) return errorResponse(404, "not_found", "Note not found");
    if (m === "GET" || m === "HEAD") return json({ ok: true, note: formatNote(row) });
    if (m === "PATCH") {
      const body = await readJson(req);
      const next = { ...row };
      if (body.title !== undefined) next.title = String(body.title || "").trim().slice(0, MAX_TITLE);
      if (body.body !== undefined) {
        next.body = String(body.body || "");
        if (next.body.length > MAX_NOTE_BODY) return errorResponse(413, "too_large", `Note body max ${MAX_NOTE_BODY} characters`);
      }
      if (body.tags !== undefined) next.tags_json = JSON.stringify(normalizeTags(body.tags));
      next.updated_at = nowIso();
      await env.DB.prepare("UPDATE workspace_os_notes SET title = ?, body = ?, tags_json = ?, updated_at = ? WHERE id = ?")
        .bind(next.title, next.body, next.tags_json, next.updated_at, id).run();
      return json({ ok: true, note: formatNote(next) });
    }
    if (m === "DELETE") {
      await env.DB.prepare("DELETE FROM workspace_os_notes WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
    return errorResponse(405, "method_not_allowed", "Use GET, PATCH or DELETE");
  }

  // ── AI Chat ──────────────────────────────────────────────────────────────
  if (p === "/api/os/chat/threads") {
    if (m === "GET" || m === "HEAD") {
      const sc = await resolveScope(env, user, url.searchParams.get("scope"));
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const w = chatThreadWhere(sc, user);
      const { results } = await env.DB.prepare(
        `SELECT * FROM workspace_os_chat_threads WHERE ${w.sql} ORDER BY updated_at DESC LIMIT 200`
      ).bind(...w.args).all();
      return json({ ok: true, scope: sc.scope, threads: (results || []).map(formatThread) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const sc = await resolveScope(env, user, body.scope);
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const ts = nowIso();
      const canShare = sc.kind === "space" && sc.scope !== "space:openaw";
      const isShared = canShare && body && body.shared === true ? 1 : 0;
      const row = {
        id: newId("thr"),
        user_id: uid,
        scope: sc.scope,
        title: String(body.title || "").trim().slice(0, MAX_TITLE) || "New chat",
        is_shared: isShared,
        created_at: ts,
        updated_at: ts,
      };
      await env.DB.prepare(
        "INSERT INTO workspace_os_chat_threads (id, user_id, scope, title, is_shared, created_at, updated_at) VALUES (?,?,?,?,?,?,?)"
      ).bind(row.id, row.user_id, row.scope, row.title, row.is_shared, row.created_at, row.updated_at).run();
      return json({ ok: true, thread: formatThread(row) }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const threadMatch = /^\/api\/os\/chat\/threads\/([^/]+)(\/messages)?$/.exec(p);
  if (threadMatch) {
    const id = decodeURIComponent(threadMatch[1]);
    const thread = await loadScopedRow(env, user, "workspace_os_chat_threads", id);
    if (!thread) return errorResponse(404, "not_found", "Chat thread not found");
    const isOwner = String(thread.user_id) === uid;
    const isShared = Number(thread.is_shared || 0) === 1 && thread.scope !== "personal" && thread.scope !== "space:openaw";
    if (!isOwner && !isShared) return errorResponse(404, "not_found", "Chat thread not found");

    if (!threadMatch[2]) {
      if (m === "GET" || m === "HEAD") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM workspace_os_chat_messages WHERE thread_id = ? ORDER BY seq ASC, created_at ASC LIMIT 1000"
        ).bind(id).all();
        return json({ ok: true, thread: formatThread(thread), messages: (results || []).map(formatMessage) });
      }
      if (m === "PATCH") {
        if (!isOwner) return errorResponse(403, "owner_required", "Only the thread owner can modify this conversation");
        const body = await readJson(req);
        const title = body.title !== undefined ? String(body.title || "").trim().slice(0, MAX_TITLE) : thread.title;
        if (!title) return errorResponse(400, "invalid_title", "title required");
        let nextShared = Number(thread.is_shared || 0);
        if (body.shared !== undefined) {
          const canShare = thread.scope !== "personal" && thread.scope !== "space:openaw";
          nextShared = canShare && body.shared === true ? 1 : 0;
        }
        const ts = nowIso();
        await env.DB.prepare("UPDATE workspace_os_chat_threads SET title = ?, is_shared = ?, updated_at = ? WHERE id = ?")
          .bind(title, nextShared, ts, id).run();
        return json({ ok: true, thread: formatThread({ ...thread, title, is_shared: nextShared, updated_at: ts }) });
      }
      if (m === "DELETE") {
        if (!isOwner) return errorResponse(403, "owner_required", "Only the thread owner can delete this conversation");
        await env.DB.prepare("DELETE FROM workspace_os_chat_messages WHERE thread_id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM workspace_os_chat_threads WHERE id = ?").bind(id).run();
        // Cascade-delete any Assistant / A2A task transcripts linked to this conversation for the thread owner
        try {
          const ownerLogin = String(user.login || user.id || "").trim();
          await env.DB.prepare(
            "DELETE FROM workspace_a2a_tasks WHERE thread_id = ? AND (LOWER(from_owner_login) = LOWER(?) OR from_owner_login = ?)"
          ).bind(id, ownerLogin, String(user.id || "")).run();
        } catch {}
        return json({ ok: true });
      }
      return errorResponse(405, "method_not_allowed", "Use GET, PATCH or DELETE");
    }

    // POST /api/os/chat/threads/:id/messages
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    if (body && body.scope !== undefined && String(body.scope || "").trim()) {
      const reqSc = await resolveScope(env, user, body.scope);
      if (!reqSc.ok) return errorResponse(reqSc.status, reqSc.code, reqSc.message);
      if (reqSc.scope !== thread.scope) {
        return errorResponse(409, "scope_mismatch", "This conversation belongs to a different workspace. Start a new thread here.");
      }
    }
    const content = String(body.content || "").trim();
    if (!content) return errorResponse(400, "invalid_content", "content required");
    if (content.length > MAX_CHAT_CONTENT) return errorResponse(413, "too_large", `Message max ${MAX_CHAT_CONTENT} characters`);
    if (env.RL_WRITE && typeof env.RL_WRITE.limit === "function") {
      const { success } = await env.RL_WRITE.limit({ key: `os-chat:${uid}` });
      if (!success) return errorResponse(429, "rate_limited", "Too many messages. Try again in a minute.");
    }

    const maxSeqRow = await env.DB.prepare("SELECT COALESCE(MAX(seq), 0) AS s FROM workspace_os_chat_messages WHERE thread_id = ?").bind(id).first();
    let seq = Number(maxSeqRow?.s || 0);
    const userMsg = { id: newId("msg"), thread_id: id, user_id: uid, role: "user", content, model: "", sources_json: "[]", seq: ++seq, created_at: nowIso() };
    await env.DB.prepare(
      "INSERT INTO workspace_os_chat_messages (id, thread_id, user_id, role, content, model, sources_json, seq, created_at) VALUES (?,?,?,?,?,?,?,?,?)"
    ).bind(userMsg.id, userMsg.thread_id, userMsg.user_id, userMsg.role, userMsg.content, userMsg.model, userMsg.sources_json, userMsg.seq, userMsg.created_at).run();
    let threadTitle = thread.title;
    if ((!threadTitle || threadTitle === "New chat") && seq <= 2) threadTitle = content.slice(0, 60);
    await env.DB.prepare("UPDATE workspace_os_chat_threads SET title = ?, updated_at = ? WHERE id = ?").bind(threadTitle, userMsg.created_at, id).run();

    // Persist-only path used by Ask / Research / Agent mode to archive already-answered turns into D1
    if (body && body.store_only === true) {
      let savedAsst = null;
      const asstText = String(body.assistant_content || "").trim();
      if (asstText) {
        const rawSources = body.sources !== undefined
          ? body.sources
          : (body.assistant_sources !== undefined ? body.assistant_sources : body.citations);
        const sanitizedSources = normalizeChatSources(rawSources);
        savedAsst = {
          id: newId("msg"),
          thread_id: id,
          user_id: uid,
          role: "assistant",
          content: asstText.slice(0, MAX_ASSISTANT_CONTENT),
          model: String(body.model || "").trim().slice(0, 128),
          sources_json: JSON.stringify(sanitizedSources),
          seq: ++seq,
          created_at: nowIso()
        };
        await env.DB.prepare(
          "INSERT INTO workspace_os_chat_messages (id, thread_id, user_id, role, content, model, sources_json, seq, created_at) VALUES (?,?,?,?,?,?,?,?,?)"
        ).bind(savedAsst.id, savedAsst.thread_id, savedAsst.user_id, savedAsst.role, savedAsst.content, savedAsst.model, savedAsst.sources_json, savedAsst.seq, savedAsst.created_at).run();
        await env.DB.prepare("UPDATE workspace_os_chat_threads SET updated_at = ? WHERE id = ?").bind(savedAsst.created_at, id).run();
      }
      return json({
        ok: true,
        stored: true,
        user_message: formatMessage(userMsg),
        message: savedAsst ? formatMessage(savedAsst) : null,
        thread: formatThread({ ...thread, title: threadTitle, updated_at: (savedAsst || userMsg).created_at })
      });
    }

    const { results: recent } = await env.DB.prepare(
      "SELECT role, content FROM workspace_os_chat_messages WHERE thread_id = ? AND role IN ('user','assistant') ORDER BY seq DESC LIMIT ?"
    ).bind(id, CHAT_CONTEXT_MESSAGES).all();
    const history = (recent || []).reverse().map((r) => ({ role: r.role, content: r.content }));

    const failed = (status, code, message) =>
      json({ error: { code, message }, user_message_saved: true, user_message: formatMessage(userMsg) }, status);

    let systemPrompt = CHAT_SYSTEM_PROMPT;
    let citations = [];
    let senseApplied = false;
    if (body && body.use_sense === true) {
      try {
        const sBlock = await buildSensePromptBlock(env.DB, thread.scope, uid, "default");
        if (sBlock && sBlock.prompt) {
          systemPrompt = `${systemPrompt}\n\n${sBlock.prompt}`;
          senseApplied = true;
        }
      } catch {
        senseApplied = false;
      }
    }
    if (body && body.use_nexus_rag === true) {
      try {
        const tenantId = thread.scope === "personal" ? `user:${uid}` : thread.scope;
        const ragBody = { query: content, limit: 5, max_chars: 4000 };
        if (body.nexus_collection && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(String(body.nexus_collection).trim().toLowerCase())) {
          ragBody.collection = String(body.nexus_collection).trim().toLowerCase();
        }
        const ragRes = await callEdge(env, user, {
          method: "POST",
          path: "/api/nexus/rag",
          caps: ["nexus"],
          scope: thread.scope,
          tenantId,
          timeoutMs: 15000,
          body: ragBody
        });
        if (ragRes.status === 200 && ragRes.data && String(ragRes.data.context || "").trim()) {
          citations = Array.isArray(ragRes.data.citations) ? ragRes.data.citations : [];
          systemPrompt = `${systemPrompt}\n\nUse the following retrieved AitherNexus knowledge context when answering (cite sources as [1], [2], etc. when used):\n${String(ragRes.data.context).trim()}`;
        }
      } catch {
        // Gracefully fall back to ungrounded chat if Nexus edge is offline or empty
        citations = [];
      }
    }

    const reqModel = body && body.model ? String(body.model).trim().slice(0, 128) : "";
    const llmBody = {
      messages: [{ role: "system", content: systemPrompt }, ...history],
      max_tokens: 1024,
      temperature: 0.7
    };
    if (reqModel) llmBody.model = reqModel;

    let edgeRes;
    try {
      edgeRes = await callEdge(env, user, {
        path: "/api/llm/chat",
        caps: ["llm"],
        scope: thread.scope,
        timeoutMs: LLM_EDGE_TIMEOUT_MS,
        body: llmBody
      });
    } catch (e) {
      if (e instanceof EdgeError) return failed(e.status, e.code, e.message);
      throw e;
    }
    if (edgeRes.status !== 200) return failed(502, "edge_unavailable", `The AitherOS edge LLM returned HTTP ${edgeRes.status}`);
    const reply = extractReply(edgeRes.data);
    if (!reply.content) return failed(502, "edge_unavailable", "The AitherOS edge LLM returned an empty reply");

    const normCitations = normalizeChatSources(citations);
    const asstMsg = { id: newId("msg"), thread_id: id, user_id: uid, role: "assistant", content: reply.content, model: reply.model, sources_json: JSON.stringify(normCitations), seq: ++seq, created_at: nowIso() };
    await env.DB.prepare(
      "INSERT INTO workspace_os_chat_messages (id, thread_id, user_id, role, content, model, sources_json, seq, created_at) VALUES (?,?,?,?,?,?,?,?,?)"
    ).bind(asstMsg.id, asstMsg.thread_id, asstMsg.user_id, asstMsg.role, asstMsg.content, asstMsg.model, asstMsg.sources_json, asstMsg.seq, asstMsg.created_at).run();
    if ((!threadTitle || threadTitle === "New chat") && seq <= 2) threadTitle = content.slice(0, 60);
    await env.DB.prepare("UPDATE workspace_os_chat_threads SET title = ?, updated_at = ? WHERE id = ?").bind(threadTitle, asstMsg.created_at, id).run();
    return json({
      ok: true,
      message: { id: asstMsg.id, role: "assistant", content: asstMsg.content, model: asstMsg.model, sources: normCitations, citations, sense_applied: senseApplied, created_at: asstMsg.created_at },
      citations,
      sense_applied: senseApplied,
      user_message: formatMessage(userMsg),
      thread: formatThread({ ...thread, title: threadTitle, updated_at: asstMsg.created_at })
    });
  }

  // ── Vault ────────────────────────────────────────────────────────────────
  if (p === "/api/os/vault") {
    if (m === "GET" || m === "HEAD") {
      const sc = await resolveScope(env, user, url.searchParams.get("scope"));
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const w = scopeWhere(sc, user);
      const { results } = await env.DB.prepare(
        `SELECT * FROM workspace_os_vault WHERE ${w.sql} ORDER BY created_at DESC LIMIT 500`
      ).bind(...w.args).all();
      return json({ ok: true, scope: sc.scope, items: (results || []).map(formatVault) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const sc = await resolveScope(env, user, body.scope);
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const kind = String(body.kind || "").trim().toLowerCase();
      if (kind !== "link" && kind !== "snippet") return errorResponse(400, "invalid_kind", "kind must be 'link' or 'snippet'");
      const title = String(body.title || "").trim().slice(0, MAX_TITLE);
      const itemUrl = String(body.url || "").trim();
      const text = String(body.body || "");
      if (kind === "link" && (!itemUrl || itemUrl.length > 2048 || !isHttpUrl(itemUrl))) {
        return errorResponse(400, "invalid_url", "Vault links must be http(s) URLs");
      }
      if (kind === "snippet" && !text.trim()) return errorResponse(400, "invalid_body", "Snippets need a body");
      if (itemUrl && !isHttpUrl(itemUrl)) return errorResponse(400, "invalid_url", "url must be http(s)");
      if (text.length > MAX_VAULT_BODY) return errorResponse(413, "too_large", `Vault body max ${MAX_VAULT_BODY} characters`);
      if (looksLikeSecret(title, text, itemUrl)) {
        return errorResponse(400, "secret_like_content", "This looks like a credential. Store secrets in AitherSecrets, not the Vault.");
      }
      const row = { id: newId("vlt"), user_id: uid, scope: sc.scope, kind, title, url: itemUrl ? new URL(itemUrl).toString() : "", body: text, created_at: nowIso() };
      await env.DB.prepare(
        "INSERT INTO workspace_os_vault (id, user_id, scope, kind, title, url, body, created_at) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(row.id, row.user_id, row.scope, row.kind, row.title, row.url, row.body, row.created_at).run();
      return json({ ok: true, item: formatVault(row) }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const vaultMatch = /^\/api\/os\/vault\/([^/]+)$/.exec(p);
  if (vaultMatch) {
    const id = decodeURIComponent(vaultMatch[1]);
    const row = await loadScopedRow(env, user, "workspace_os_vault", id);
    if (!row) return errorResponse(404, "not_found", "Vault item not found");
    if (m === "GET" || m === "HEAD") return json({ ok: true, item: formatVault(row) });
    if (m === "DELETE") {
      await env.DB.prepare("DELETE FROM workspace_os_vault WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
    return errorResponse(405, "method_not_allowed", "Use GET or DELETE");
  }

  return errorResponse(404, "not_found", "Unknown AitherOS endpoint");
}

// ── MCP tools ───────────────────────────────────────────────────────────────

const SCOPE_PROP = { type: "string", description: "'personal' (default) or 'space:<slug>' (Space membership required)" };

const OS_MCP_TOOLS = [
  {
    name: "os_list_notes",
    description: "List or search Private AitherOS Online notes (personal or Space scope).",
    inputSchema: { type: "object", properties: { scope: SCOPE_PROP, q: { type: "string" } } }
  },
  {
    name: "os_create_note",
    description: "Create a Private AitherOS Online note.",
    inputSchema: {
      type: "object",
      properties: { scope: SCOPE_PROP, title: { type: "string" }, body: { type: "string" }, tags: { type: "array", items: { type: "string" } } }
    }
  },
  {
    name: "os_list_chat_threads",
    description: "List AitherOS Online AI Chat threads.",
    inputSchema: { type: "object", properties: { scope: SCOPE_PROP } }
  },
  {
    name: "os_send_chat_message",
    description: "Send a message to an AitherOS Online AI Chat thread and get the real reply from the sovereign edge LLM.",
    inputSchema: { type: "object", required: ["thread_id", "content"], properties: { thread_id: { type: "string" }, content: { type: "string" } } }
  },
  {
    name: "os_list_vault",
    description: "List AitherOS Online Vault links and snippets.",
    inputSchema: { type: "object", properties: { scope: SCOPE_PROP } }
  },
  {
    name: "os_add_vault_item",
    description: "Add a link or snippet to the AitherOS Online Vault (credentials are rejected).",
    inputSchema: {
      type: "object",
      required: ["kind"],
      properties: { scope: SCOPE_PROP, kind: { type: "string", enum: ["link", "snippet"] }, title: { type: "string" }, url: { type: "string" }, body: { type: "string" } }
    }
  }
];

async function handleOsMcpTool(name, args, ctxObj) {
  if (!OS_MCP_TOOLS.some((t) => t.name === name)) return null;
  const { env, user, ToolError, ctx } = ctxObj;
  if (!user) throw new ToolError("Sign in to use AitherOS Online");
  const a = args || {};
  const map = {
    os_list_notes: { method: "GET", path: "/api/os/notes", query: { scope: a.scope, q: a.q } },
    os_create_note: { method: "POST", path: "/api/os/notes" },
    os_list_chat_threads: { method: "GET", path: "/api/os/chat/threads", query: { scope: a.scope } },
    os_send_chat_message: { method: "POST", path: `/api/os/chat/threads/${encodeURIComponent(String(a.thread_id || ""))}/messages` },
    os_list_vault: { method: "GET", path: "/api/os/vault", query: { scope: a.scope } },
    os_add_vault_item: { method: "POST", path: "/api/os/vault" }
  };
  return runSyntheticRoute(handleOsRoute, { ...map[name], env, ctx, user, args: a, ToolError, label: "AitherOS" });
}

// ── OpenAPI ─────────────────────────────────────────────────────────────────

const OS_OPENAPI_PATHS = {
  "/api/os/notes": {
    get: { summary: "List/search scope-isolated AitherOS Online notes (scope=personal|space:<slug>, q=)" },
    post: { summary: "Create an AitherOS Online note" }
  },
  "/api/os/notes/{id}": {
    get: { summary: "Read a note visible to the caller" },
    patch: { summary: "Update a note visible to the caller" },
    delete: { summary: "Delete a note visible to the caller" }
  },
  "/api/os/chat/threads": {
    get: { summary: "List AitherOS Online AI Chat threads" },
    post: { summary: "Create an AitherOS Online AI Chat thread" }
  },
  "/api/os/chat/threads/{id}": {
    get: { summary: "Read an AI Chat thread and its messages" },
    patch: { summary: "Rename an AI Chat thread" },
    delete: { summary: "Delete an AI Chat thread" }
  },
  "/api/os/chat/threads/{id}/messages": {
    post: { summary: "Send a message; the reply comes from the sovereign os-edge LLM (502 edge_unavailable, never a canned reply)" }
  },
  "/api/os/vault": {
    get: { summary: "List AitherOS Online Vault links and snippets" },
    post: { summary: "Add a Vault link or snippet (secret-like content rejected)" }
  },
  "/api/os/vault/{id}": {
    get: { summary: "Read a Vault item visible to the caller" },
    delete: { summary: "Delete a Vault item visible to the caller" }
  }
};

export {
  ensureOsTables,
  looksLikeSecret,
  isOsPath,
  handleOsRoute,
  OS_MCP_TOOLS,
  handleOsMcpTool,
  OS_OPENAPI_PATHS
};

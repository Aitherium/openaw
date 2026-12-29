// src/workspace-aeon.js — AitherAeon Runtime & Council as a Service.
// Customer-customizable multi-agent runtime: tenant-defined Personas, Steerable Council Sessions,
// and Autonomous Routines/Wills powered live by AitherChat (sovereign 35B) + AitherNexus RAG +
// AitherSense context, with self-serve scoped awae_* API keys & Streamable HTTP MCP.
//
// Strictly honors the 2026-08-18 owner ruling: zero internal Aitherium operational spirits are
// exposed — every tenant builds and steers their own isolated personas, councils, and routines.

import {
  resolveWorkspaceUser,
  csrfViolation,
  resolveScope,
  canAccessScopedRow,
  edgeBase,
  edgeConfigured,
  EdgeError,
  callEdge,
  edgeErrorText,
  newId,
  nowIso
} from "./workspace-browser.js";
import { deriveTenantId } from "./workspace-nexus.js";
import { enrichChatMessages, DEFAULT_CHAT_MODELS } from "./workspace-chat-service.js";

const ID_RE = /^[a-z]+_[a-f0-9]{8,40}$/;
const AEON_EDGE_TIMEOUT_MS = 95000;

const STARTER_PERSONA_TEMPLATES = Object.freeze([
  {
    key: "architect",
    name: "Systems Architect",
    role: "Architecture & Tradeoffs",
    system_prompt: "You are a pragmatic Systems Architect on the user's custom council. Propose clean, minimal, failure-resilient architectures and flag concrete tradeoffs.",
    model: DEFAULT_CHAT_MODELS[0]
  },
  {
    key: "reviewer",
    name: "Adversarial Reviewer",
    role: "Security & Edge Cases",
    system_prompt: "You are an Adversarial Reviewer on the user's custom council. Hunt edge cases, security holes, race conditions, and unverified assumptions ruthlessly but concisely.",
    model: DEFAULT_CHAT_MODELS[0]
  },
  {
    key: "researcher",
    name: "Evidence Researcher",
    role: "Synthesis & Citations",
    system_prompt: "You are an Evidence Researcher on the user's custom council. Ground every claim in retrieved context or explicitly mark unknowns.",
    model: DEFAULT_CHAT_MODELS[0]
  }
]);

const aeonTablesReady = new WeakSet();

async function ensureAeonTables(db) {
  if (!db || aeonTablesReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_aeon_keys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      key_prefix TEXT NOT NULL DEFAULT '',
      key_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      revoked_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_aeon_keys_scope ON workspace_aeon_keys(scope, user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_aeon_keys_hash ON workspace_aeon_keys(key_hash)`,
    `CREATE TABLE IF NOT EXISTS workspace_aeon_personas (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT '',
      system_prompt TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT 'aitherzeal-35b-8065s',
      use_nexus_rag INTEGER NOT NULL DEFAULT 0,
      use_sense INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_aeon_personas_tenant ON workspace_aeon_personas(tenant_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_aeon_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      goal TEXT NOT NULL DEFAULT '',
      persona_ids_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active',
      steer_directives_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_aeon_sessions_tenant ON workspace_aeon_sessions(tenant_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_aeon_turns (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      speaker_type TEXT NOT NULL,
      persona_id TEXT NOT NULL DEFAULT '',
      speaker_name TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      citations_json TEXT NOT NULL DEFAULT '[]',
      seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_aeon_turns_session ON workspace_aeon_turns(session_id, seq)`,
    `CREATE TABLE IF NOT EXISTS workspace_aeon_routines (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      persona_id TEXT NOT NULL DEFAULT '',
      prompt TEXT NOT NULL,
      schedule TEXT NOT NULL DEFAULT 'manual',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_run_at TEXT,
      last_output TEXT NOT NULL DEFAULT '',
      last_model TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_aeon_routines_tenant ON workspace_aeon_routines(tenant_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_aeon_clarifications (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      question TEXT NOT NULL,
      options_json TEXT NOT NULL DEFAULT '[]',
      answer TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      answered_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_aeon_clarif_sess ON workspace_aeon_clarifications(session_id, created_at ASC)`
  ];
  for (const sql of stmts) await db.prepare(sql).run();
  aeonTablesReady.add(db);
}

async function sha256Hex(input) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(input || "")));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomHex(bytes = 24) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function extractBearer(req) {
  const auth = String(req.headers.get("authorization") || "").trim();
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  return m ? m[1].trim() : "";
}

function parseJsonArray(raw) {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function formatKeyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    scope: row.scope,
    tenant_id: row.tenant_id,
    name: row.name || "Aeon API Key",
    key_prefix: row.key_prefix,
    created_at: row.created_at,
    last_used_at: row.last_used_at || null,
    revoked_at: row.revoked_at || null
  };
}

function formatClarification(row) {
  if (!row) return null;
  return {
    id: row.id,
    session_id: row.session_id,
    question: row.question,
    options: parseJsonArray(row.options_json),
    answer: row.answer || "",
    status: row.status || "open",
    created_at: row.created_at,
    answered_at: row.answered_at || null
  };
}

function formatPersona(r) {
  return {
    id: r.id,
    scope: r.scope,
    name: r.name,
    role: r.role || "",
    system_prompt: r.system_prompt || "",
    model: r.model || DEFAULT_CHAT_MODELS[0],
    use_nexus_rag: Boolean(r.use_nexus_rag),
    use_sense: Boolean(r.use_sense),
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function formatSession(r) {
  return {
    id: r.id,
    scope: r.scope,
    title: r.title,
    goal: r.goal || "",
    persona_ids: parseJsonArray(r.persona_ids_json),
    status: r.status || "active",
    steer_directives: parseJsonArray(r.steer_directives_json),
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function formatTurn(r) {
  return {
    id: r.id,
    session_id: r.session_id,
    speaker_type: r.speaker_type,
    persona_id: r.persona_id || "",
    speaker_name: r.speaker_name || "",
    content: r.content,
    model: r.model || "",
    citations: parseJsonArray(r.citations_json),
    seq: Number(r.seq || 0),
    created_at: r.created_at
  };
}

function formatRoutine(r) {
  return {
    id: r.id,
    scope: r.scope,
    name: r.name,
    persona_id: r.persona_id || "",
    prompt: r.prompt,
    schedule: r.schedule || "manual",
    enabled: Boolean(r.enabled),
    last_run_at: r.last_run_at || null,
    last_output: r.last_output || "",
    last_model: r.last_model || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

async function resolveAeonApiKey(req, env) {
  const raw = extractBearer(req);
  if (!raw || !raw.startsWith("awae_")) return null;
  await ensureAeonTables(env.DB);
  const hash = await sha256Hex(raw);
  const row = await env.DB.prepare("SELECT * FROM workspace_aeon_keys WHERE key_hash = ?").bind(hash).first();
  if (!row || row.revoked_at) {
    return { ok: false, status: 401, code: "invalid_aeon_key", message: "Invalid or revoked AitherAeon API key" };
  }
  try {
    await env.DB.prepare("UPDATE workspace_aeon_keys SET last_used_at = ? WHERE id = ?").bind(nowIso(), row.id).run();
  } catch { /* non-fatal */ }
  return {
    ok: true,
    keyRow: row,
    user: { id: String(row.user_id), login: `aeon-key:${row.id}` },
    scope: String(row.scope),
    tenantId: String(row.tenant_id)
  };
}

async function resolveAeonCaller(req, env, deps, requestedScope) {
  const keyAuth = await resolveAeonApiKey(req, env);
  if (keyAuth) {
    if (!keyAuth.ok) return keyAuth;
    return { ok: true, viaKey: true, user: keyAuth.user, scope: keyAuth.scope, tenantId: keyAuth.tenantId, keyRow: keyAuth.keyRow };
  }
  const user = await resolveWorkspaceUser(req, env, deps);
  if (!user) return { ok: false, status: 401, code: "auth_required", message: "Sign in or provide a valid awae_* Bearer key to use AitherAeon" };
  if (csrfViolation(req, deps)) return { ok: false, status: 403, code: "csrf_required", message: "Missing X-OpenAW-CSRF header" };
  const sc = await resolveScope(env, user, requestedScope);
  if (!sc.ok) return sc;
  return { ok: true, viaKey: false, user, scope: sc.scope, tenantId: deriveTenantId(sc.scope, user) };
}

function isAeonPath(p) {
  return p === "/api/aeon" || p.startsWith("/api/aeon/");
}

async function runPersonaCompletion(env, caller, persona, messages, opts = {}) {
  if (!edgeConfigured(env)) {
    throw new EdgeError(503, "edge_not_configured", "AitherAeon sovereign LLM edge is not configured");
  }
  const enriched = await enrichChatMessages(env, caller, messages, {
    useNexusRag: opts.useNexusRag ?? Boolean(persona.use_nexus_rag),
    nexusCollection: opts.nexusCollection || "",
    useSense: opts.useSense ?? Boolean(persona.use_sense)
  });
  const model = String(persona.model || DEFAULT_CHAT_MODELS[0]).trim();
  const edgeRes = await callEdge(env, caller.user, {
    method: "POST",
    path: "/api/llm/chat",
    caps: ["llm"],
    scope: caller.scope,
    tenantId: caller.tenantId,
    timeoutMs: AEON_EDGE_TIMEOUT_MS,
    body: { model, messages: enriched.messages, max_tokens: 1024, temperature: 0.7, stream: false }
  });
  if (edgeRes.status !== 200 || !edgeRes.data) {
    throw new EdgeError(502, "edge_unavailable", edgeErrorText(edgeRes.data) || `Sovereign edge returned HTTP ${edgeRes.status}`);
  }
  const content = String(edgeRes.data?.choices?.[0]?.message?.content || edgeRes.data?.reply || edgeRes.data?.content || "").trim();
  if (!content) {
    throw new EdgeError(502, "edge_unavailable", "Sovereign edge returned an empty response");
  }
  return { content, model: String(edgeRes.data.model || model), citations: enriched.citations, senseApplied: enriched.senseApplied };
}

async function handleAeonRoute(req, env, ctx, url, deps) {
  const p = url.pathname.replace(/\/+$/, "");
  if (!isAeonPath(p)) return null;
  const { json, errorResponse, readJson, appOrigin } = deps;
  const origin = typeof appOrigin === "function" ? appOrigin(req, env) : url.origin;
  const m = req.method;

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "AitherAeon database unavailable");
  await ensureAeonTables(env.DB);

  // ── 1. Streamable HTTP MCP: /api/aeon/mcp ────────────────────────────────
  if (p === "/api/aeon/mcp") {
    if (m === "GET" || m === "HEAD") {
      return json({
        ok: true,
        protocol: "mcp",
        transport: "streamable-http",
        server: "openaw-aitheraeon",
        tools: AEON_MCP_TOOLS.map((t) => t.name)
      });
    }
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST for MCP JSON-RPC");
    const caller = await resolveAeonCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const rpc = await readJson(req);
    const id = rpc?.id ?? null;
    const method = String(rpc?.method || "").trim();
    const params = rpc?.params || {};
    const rpcOk = (result) => json({ jsonrpc: "2.0", id, result });
    const rpcErr = (code, message) => json({ jsonrpc: "2.0", id, error: { code, message } }, 200);
    if (method === "initialize") {
      return rpcOk({
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "openaw-aitheraeon", version: "1.0.0" }
      });
    }
    if (method === "notifications/initialized" || method === "ping") return rpcOk({});
    if (method === "tools/list") return rpcOk({ tools: AEON_MCP_TOOLS });
    if (method === "tools/call") {
      const toolName = String(params?.name || "").trim();
      const args = params?.arguments || {};
      try {
        const res = await executeAeonTool(toolName, args, env, caller);
        if (res === null) return rpcErr(-32601, `Unknown Aeon MCP tool: ${toolName}`);
        return rpcOk({ content: [{ type: "text", text: JSON.stringify(res) }] });
      } catch (err) {
        return rpcOk({ isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, error: err?.message || "AitherAeon tool failed" }) }] });
      }
    }
    return rpcErr(-32601, `Unsupported MCP method: ${method}`);
  }

  // ── 2. Config: GET /api/aeon/config ──────────────────────────────────────
  if (p === "/api/aeon/config") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const caller = await resolveAeonCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const edge = edgeBase(env);
    const pCnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_aeon_personas WHERE tenant_id = ?").bind(caller.tenantId).first();
    const sCnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_aeon_sessions WHERE tenant_id = ?").bind(caller.tenantId).first();
    const rCnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_aeon_routines WHERE tenant_id = ?").bind(caller.tenantId).first();
    const kCnt = caller.scope === "personal"
      ? await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_aeon_keys WHERE scope = 'personal' AND user_id = ? AND revoked_at IS NULL").bind(String(caller.user.id)).first()
      : await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_aeon_keys WHERE scope = ? AND revoked_at IS NULL").bind(caller.scope).first();
    return json({
      ok: true,
      edge_configured: edgeConfigured(env),
      edge_host: edge ? edge.host : null,
      scope: caller.scope,
      tenant_id: caller.tenantId,
      personas_count: Number(pCnt?.n || 0),
      sessions_count: Number(sCnt?.n || 0),
      routines_count: Number(rCnt?.n || 0),
      api_keys_count: Number(kCnt?.n || 0),
      starter_templates: STARTER_PERSONA_TEMPLATES,
      mcp_url: `${origin.replace(/\/+$/, "")}/api/aeon/mcp`
    });
  }

  // ── 3. Scoped API Keys: /api/aeon/keys ───────────────────────────────────
  if (p === "/api/aeon/keys") {
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage AitherAeon API keys");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    if (m === "GET" || m === "HEAD") {
      const sc = await resolveScope(env, user, url.searchParams.get("scope"));
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const tenantId = deriveTenantId(sc.scope, user);
      const stmt = sc.kind === "personal"
        ? env.DB.prepare("SELECT * FROM workspace_aeon_keys WHERE scope = 'personal' AND user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50").bind(String(user.id))
        : env.DB.prepare("SELECT * FROM workspace_aeon_keys WHERE scope = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50").bind(sc.scope);
      const { results } = await stmt.all();
      return json({ ok: true, scope: sc.scope, tenant_id: tenantId, keys: (results || []).map(formatKeyRow) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const sc = await resolveScope(env, user, body?.scope);
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const tenantId = deriveTenantId(sc.scope, user);
      const name = String(body?.name || "").trim().slice(0, 80) || "Aeon Runtime Key";
      const rawToken = `awae_${randomHex(24)}`;
      const keyHash = await sha256Hex(rawToken);
      const keyPrefix = rawToken.slice(0, 12);
      const id = newId("aek");
      const ts = nowIso();
      await env.DB.prepare(
        "INSERT INTO workspace_aeon_keys (id, user_id, scope, tenant_id, name, key_prefix, key_hash, created_at) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(id, String(user.id), sc.scope, tenantId, name, keyPrefix, keyHash, ts).run();
      const created = await env.DB.prepare("SELECT * FROM workspace_aeon_keys WHERE id = ?").bind(id).first();
      return json({ ok: true, key: formatKeyRow(created), token: rawToken, mcp_url: `${origin.replace(/\/+$/, "")}/api/aeon/mcp` }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const keyDel = /^\/api\/aeon\/keys\/([^/]+)$/.exec(p);
  if (keyDel) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE");
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to revoke AitherAeon API keys");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    const id = decodeURIComponent(keyDel[1]);
    if (!ID_RE.test(id)) return errorResponse(404, "not_found", "Key not found");
    const row = await env.DB.prepare("SELECT * FROM workspace_aeon_keys WHERE id = ?").bind(id).first();
    if (!row || !(await canAccessScopedRow(env, user, row))) return errorResponse(404, "not_found", "Key not found");
    await env.DB.prepare("UPDATE workspace_aeon_keys SET revoked_at = ? WHERE id = ?").bind(nowIso(), id).run();
    return json({ ok: true, id, revoked: true });
  }

  // ── 4. Custom Tenant Personas: /api/aeon/personas ────────────────────────
  if (p === "/api/aeon/personas") {
    if (m === "GET" || m === "HEAD") {
      const caller = await resolveAeonCaller(req, env, deps, url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const { results } = await env.DB.prepare(
        "SELECT * FROM workspace_aeon_personas WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100"
      ).bind(caller.tenantId).all();
      return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, personas: (results || []).map(formatPersona), starter_templates: STARTER_PERSONA_TEMPLATES });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const caller = await resolveAeonCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const res = await createPersona(env.DB, caller, body || {});
      if (!res.ok) return errorResponse(res.status, res.code, res.message);
      return json({ ok: true, persona: res.persona }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const personaMatch = /^\/api\/aeon\/personas\/([^/]+)$/.exec(p);
  if (personaMatch) {
    const id = decodeURIComponent(personaMatch[1]);
    const body = m === "PATCH" ? await readJson(req) : null;
    const caller = await resolveAeonCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    if (!ID_RE.test(id)) return errorResponse(404, "not_found", "Persona not found");
    const row = await env.DB.prepare("SELECT * FROM workspace_aeon_personas WHERE id = ? AND tenant_id = ?").bind(id, caller.tenantId).first();
    if (!row) return errorResponse(404, "not_found", "Persona not found");
    if (m === "GET" || m === "HEAD") return json({ ok: true, persona: formatPersona(row) });
    if (m === "PATCH") {
      const next = {
        name: body?.name !== undefined ? String(body.name || "").trim().slice(0, 80) : row.name,
        role: body?.role !== undefined ? String(body.role || "").trim().slice(0, 120) : row.role,
        system_prompt: body?.system_prompt !== undefined ? String(body.system_prompt || "").trim().slice(0, 4000) : row.system_prompt,
        model: body?.model !== undefined ? String(body.model || DEFAULT_CHAT_MODELS[0]).trim().slice(0, 128) : row.model,
        use_nexus_rag: body?.use_nexus_rag !== undefined ? (body.use_nexus_rag ? 1 : 0) : row.use_nexus_rag,
        use_sense: body?.use_sense !== undefined ? (body.use_sense ? 1 : 0) : row.use_sense,
        updated_at: nowIso()
      };
      if (!next.name) return errorResponse(400, "invalid_persona", "name is required");
      await env.DB.prepare(
        "UPDATE workspace_aeon_personas SET name=?, role=?, system_prompt=?, model=?, use_nexus_rag=?, use_sense=?, updated_at=? WHERE id=?"
      ).bind(next.name, next.role, next.system_prompt, next.model, next.use_nexus_rag, next.use_sense, next.updated_at, id).run();
      return json({ ok: true, persona: formatPersona({ ...row, ...next }) });
    }
    if (m === "DELETE") {
      await env.DB.prepare("DELETE FROM workspace_aeon_personas WHERE id = ?").bind(id).run();
      return json({ ok: true, id });
    }
    return errorResponse(405, "method_not_allowed", "Use GET, PATCH or DELETE");
  }

  // ── 5. Steerable Multi-Agent Council Sessions: /api/aeon/sessions ────────
  if (p === "/api/aeon/sessions") {
    if (m === "GET" || m === "HEAD") {
      const caller = await resolveAeonCaller(req, env, deps, url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const { results } = await env.DB.prepare(
        "SELECT * FROM workspace_aeon_sessions WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100"
      ).bind(caller.tenantId).all();
      return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, sessions: (results || []).map(formatSession) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const caller = await resolveAeonCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const res = await createSession(env.DB, caller, body || {});
      if (!res.ok) return errorResponse(res.status, res.code, res.message);
      return json({ ok: true, session: res.session }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const clarifAnsMatch = /^\/api\/aeon\/sessions\/([^/]+)\/clarifications\/([^/]+)\/answer$/.exec(p);
  if (clarifAnsMatch) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const sid = decodeURIComponent(clarifAnsMatch[1]);
    const cid = decodeURIComponent(clarifAnsMatch[2]);
    const body = await readJson(req);
    const caller = await resolveAeonCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    if (!ID_RE.test(sid) || !ID_RE.test(cid)) return errorResponse(404, "not_found", "Clarification not found");
    const row = await env.DB.prepare("SELECT * FROM workspace_aeon_clarifications WHERE id = ? AND session_id = ? AND tenant_id = ?").bind(cid, sid, caller.tenantId).first();
    if (!row) return errorResponse(404, "not_found", "Clarification not found");
    const answer = String(body?.answer || "").trim().slice(0, 2000);
    if (!answer) return errorResponse(400, "invalid_answer", "answer is required");
    const ts = nowIso();
    await env.DB.prepare("UPDATE workspace_aeon_clarifications SET answer=?, status='answered', answered_at=? WHERE id=?").bind(answer, ts, cid).run();
    const updated = await env.DB.prepare("SELECT * FROM workspace_aeon_clarifications WHERE id = ?").bind(cid).first();
    return json({ ok: true, clarification: formatClarification(updated) });
  }

  const sessMatch = /^\/api\/aeon\/sessions\/([^/]+)(?:\/(step|steer|clarifications))?$/.exec(p);
  if (sessMatch) {
    const id = decodeURIComponent(sessMatch[1]);
    const sub = sessMatch[2] || "";
    const body = m === "POST" ? await readJson(req) : null;
    const caller = await resolveAeonCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    if (!ID_RE.test(id)) return errorResponse(404, "not_found", "Session not found");
    const sessRow = await env.DB.prepare("SELECT * FROM workspace_aeon_sessions WHERE id = ? AND tenant_id = ?").bind(id, caller.tenantId).first();
    if (!sessRow) return errorResponse(404, "not_found", "Session not found");

    if (!sub) {
      if (m === "GET" || m === "HEAD") {
        const [{ results }, { results: clarifs }] = await Promise.all([
          env.DB.prepare("SELECT * FROM workspace_aeon_turns WHERE session_id = ? ORDER BY seq ASC LIMIT 500").bind(id).all(),
          env.DB.prepare("SELECT * FROM workspace_aeon_clarifications WHERE session_id = ? ORDER BY created_at ASC LIMIT 100").bind(id).all()
        ]);
        return json({ ok: true, session: formatSession(sessRow), turns: (results || []).map(formatTurn), clarifications: (clarifs || []).map(formatClarification) });
      }
      if (m === "DELETE") {
        await env.DB.prepare("DELETE FROM workspace_aeon_clarifications WHERE session_id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM workspace_aeon_turns WHERE session_id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM workspace_aeon_sessions WHERE id = ?").bind(id).run();
        return json({ ok: true, id });
      }
      return errorResponse(405, "method_not_allowed", "Use GET or DELETE");
    }

    if (sub === "clarifications") {
      if (m === "GET" || m === "HEAD") {
        const { results: clarifs } = await env.DB.prepare("SELECT * FROM workspace_aeon_clarifications WHERE session_id = ? ORDER BY created_at ASC LIMIT 100").bind(id).all();
        return json({ ok: true, clarifications: (clarifs || []).map(formatClarification) });
      }
      if (m === "POST") {
        const question = String(body?.question || "").trim().slice(0, 1000);
        if (!question) return errorResponse(400, "invalid_question", "question is required");
        const options = Array.isArray(body?.options) ? body.options.map((x) => String(x || "").trim().slice(0, 120)).filter(Boolean).slice(0, 8) : [];
        const cid = newId("aec");
        const ts = nowIso();
        await env.DB.prepare(
          "INSERT INTO workspace_aeon_clarifications (id, session_id, tenant_id, question, options_json, answer, status, created_at) VALUES (?,?,?,?,?,?,?,?)"
        ).bind(cid, id, caller.tenantId, question, JSON.stringify(options), "", "open", ts).run();
        const row = await env.DB.prepare("SELECT * FROM workspace_aeon_clarifications WHERE id = ?").bind(cid).first();
        return json({ ok: true, clarification: formatClarification(row) }, 201);
      }
      return errorResponse(405, "method_not_allowed", "Use GET or POST");
    }

    if (sub === "steer") {
      if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
      const res = await steerSession(env.DB, caller, sessRow, body || {});
      if (!res.ok) return errorResponse(res.status, res.code, res.message);
      return json({ ok: true, session: res.session, turn: res.turn || null });
    }

    if (sub === "step") {
      if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
      try {
        const res = await stepSession(env, caller, sessRow, body || {});
        if (!res.ok) return errorResponse(res.status, res.code, res.message);
        return json({ ok: true, session: res.session, turns: res.turns });
      } catch (e) {
        if (e instanceof EdgeError) return errorResponse(e.status, e.code, e.message);
        throw e;
      }
    }
  }

  // ── 6. Routines / Wills: /api/aeon/routines ──────────────────────────────
  if (p === "/api/aeon/routines") {
    if (m === "GET" || m === "HEAD") {
      const caller = await resolveAeonCaller(req, env, deps, url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const { results } = await env.DB.prepare(
        "SELECT * FROM workspace_aeon_routines WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100"
      ).bind(caller.tenantId).all();
      return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, routines: (results || []).map(formatRoutine) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const caller = await resolveAeonCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const res = await createRoutine(env.DB, caller, body || {});
      if (!res.ok) return errorResponse(res.status, res.code, res.message);
      return json({ ok: true, routine: res.routine }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const routMatch = /^\/api\/aeon\/routines\/([^/]+)(?:\/(run))?$/.exec(p);
  if (routMatch) {
    const id = decodeURIComponent(routMatch[1]);
    const sub = routMatch[2] || "";
    const body = (m === "POST" || m === "PATCH") ? await readJson(req) : null;
    const caller = await resolveAeonCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    if (!ID_RE.test(id)) return errorResponse(404, "not_found", "Routine not found");
    const row = await env.DB.prepare("SELECT * FROM workspace_aeon_routines WHERE id = ? AND tenant_id = ?").bind(id, caller.tenantId).first();
    if (!row) return errorResponse(404, "not_found", "Routine not found");

    if (sub === "run") {
      if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
      try {
        const res = await runRoutine(env, caller, row);
        return json({ ok: true, routine: res.routine, output: res.output, model: res.model, citations: res.citations });
      } catch (e) {
        if (e instanceof EdgeError) return errorResponse(e.status, e.code, e.message);
        throw e;
      }
    }
    if (m === "GET" || m === "HEAD") return json({ ok: true, routine: formatRoutine(row) });
    if (m === "PATCH") {
      const next = {
        name: body?.name !== undefined ? String(body.name || "").trim().slice(0, 120) : row.name,
        prompt: body?.prompt !== undefined ? String(body.prompt || "").trim().slice(0, 4000) : row.prompt,
        schedule: body?.schedule !== undefined ? String(body.schedule || "manual").trim().slice(0, 64) : row.schedule,
        enabled: body?.enabled !== undefined ? (body.enabled ? 1 : 0) : row.enabled,
        persona_id: body?.persona_id !== undefined ? String(body.persona_id || "").trim() : row.persona_id,
        updated_at: nowIso()
      };
      await env.DB.prepare(
        "UPDATE workspace_aeon_routines SET name=?, prompt=?, schedule=?, enabled=?, persona_id=?, updated_at=? WHERE id=?"
      ).bind(next.name, next.prompt, next.schedule, next.enabled, next.persona_id, next.updated_at, id).run();
      return json({ ok: true, routine: formatRoutine({ ...row, ...next }) });
    }
    if (m === "DELETE") {
      await env.DB.prepare("DELETE FROM workspace_aeon_routines WHERE id = ?").bind(id).run();
      return json({ ok: true, id });
    }
    return errorResponse(405, "method_not_allowed", "Use GET, PATCH or DELETE");
  }

  return errorResponse(404, "not_found", "Unknown AitherAeon endpoint");
}

// ── Domain Helpers ───────────────────────────────────────────────────────────

async function createPersona(db, caller, body) {
  const tmpl = body.template ? STARTER_PERSONA_TEMPLATES.find((t) => t.key === String(body.template).toLowerCase()) : null;
  const name = String(body.name || tmpl?.name || "").trim().slice(0, 80);
  if (!name) return { ok: false, status: 400, code: "invalid_persona", message: "name is required" };
  const role = String(body.role || tmpl?.role || "").trim().slice(0, 120);
  const systemPrompt = String(body.system_prompt || tmpl?.system_prompt || `You are ${name}${role ? ` (${role})` : ""}, a custom agent in the user's council.`).trim().slice(0, 4000);
  const model = String(body.model || tmpl?.model || DEFAULT_CHAT_MODELS[0]).trim().slice(0, 128);
  const useRag = body.use_nexus_rag ? 1 : 0;
  const useSense = body.use_sense ? 1 : 0;
  const id = newId("per");
  const ts = nowIso();
  await db.prepare(
    "INSERT INTO workspace_aeon_personas (id, user_id, scope, tenant_id, name, role, system_prompt, model, use_nexus_rag, use_sense, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(id, String(caller.user.id), caller.scope, caller.tenantId, name, role, systemPrompt, model, useRag, useSense, ts, ts).run();
  const row = await db.prepare("SELECT * FROM workspace_aeon_personas WHERE id = ?").bind(id).first();
  return { ok: true, persona: formatPersona(row) };
}

async function createSession(db, caller, body) {
  const title = String(body.title || "").trim().slice(0, 140) || "Council Session";
  const goal = String(body.goal || "").trim().slice(0, 2000);
  const rawPids = Array.isArray(body.persona_ids) ? body.persona_ids.map(String).filter((x) => ID_RE.test(x)).slice(0, 6) : [];
  const validPids = [];
  for (const pid of rawPids) {
    const pRow = await db.prepare("SELECT id FROM workspace_aeon_personas WHERE id = ? AND tenant_id = ?").bind(pid, caller.tenantId).first();
    if (pRow) validPids.push(pRow.id);
  }
  const id = newId("aes");
  const ts = nowIso();
  await db.prepare(
    "INSERT INTO workspace_aeon_sessions (id, user_id, scope, tenant_id, title, goal, persona_ids_json, status, steer_directives_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(id, String(caller.user.id), caller.scope, caller.tenantId, title, goal, JSON.stringify(validPids), "active", "[]", ts, ts).run();
  const row = await db.prepare("SELECT * FROM workspace_aeon_sessions WHERE id = ?").bind(id).first();
  return { ok: true, session: formatSession(row) };
}

async function steerSession(db, caller, sessRow, body) {
  const action = String(body.action || "steer").trim().toLowerCase();
  const directive = String(body.directive || "").trim().slice(0, 1000);
  let status = sessRow.status;
  if (action === "pause") status = "paused";
  else if (action === "resume") status = "active";
  else if (action === "complete") status = "completed";
  else if (!directive) return { ok: false, status: 400, code: "invalid_steer", message: "directive or status action (pause/resume/complete) is required" };

  const directives = parseJsonArray(sessRow.steer_directives_json);
  const ts = nowIso();
  let turn = null;
  if (directive) {
    directives.push({ directive, at: ts });
    const maxSeqRow = await db.prepare("SELECT COALESCE(MAX(seq), 0) AS s FROM workspace_aeon_turns WHERE session_id = ?").bind(sessRow.id).first();
    const seq = Number(maxSeqRow?.s || 0) + 1;
    const tid = newId("aet");
    await db.prepare(
      "INSERT INTO workspace_aeon_turns (id, session_id, user_id, speaker_type, persona_id, speaker_name, content, model, citations_json, seq, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(tid, sessRow.id, String(caller.user.id), "steer", "", "Operator Steer", directive, "", "[]", seq, ts).run();
    const tRow = await db.prepare("SELECT * FROM workspace_aeon_turns WHERE id = ?").bind(tid).first();
    turn = formatTurn(tRow);
  }
  await db.prepare(
    "UPDATE workspace_aeon_sessions SET status=?, steer_directives_json=?, updated_at=? WHERE id=?"
  ).bind(status, JSON.stringify(directives.slice(-20)), ts, sessRow.id).run();
  const updated = await db.prepare("SELECT * FROM workspace_aeon_sessions WHERE id = ?").bind(sessRow.id).first();
  return { ok: true, session: formatSession(updated), turn };
}

async function stepSession(env, caller, sessRow, body) {
  if (sessRow.status === "paused") {
    return { ok: false, status: 409, code: "session_paused", message: "Session is paused; resume before stepping" };
  }
  if (sessRow.status === "completed") {
    return { ok: false, status: 409, code: "session_completed", message: "Session is already completed" };
  }
  // Check tenant AitherSense circuit breaker for aeon:<session_id> (graceful pass-through if Sense edge unreachable)
  try {
    const cbRes = await callEdge(env, caller.user, {
      method: "GET",
      path: `/api/sense/circuit/${encodeURIComponent(`aeon:${sessRow.id}`)}/can_proceed`,
      caps: ["sense"],
      scope: caller.scope,
      tenantId: caller.tenantId,
      timeoutMs: 8000
    });
    if (cbRes.status === 200 && cbRes.data && cbRes.data.can_proceed === false) {
      return { ok: false, status: 503, code: "circuit_open", message: `AitherSense circuit breaker is open for aeon:${sessRow.id}` };
    }
  } catch { /* graceful pass-through when Sense edge is unavailable */ }

  const db = env.DB;
  const prompt = String(body.prompt || "").trim().slice(0, 4000);
  const maxSeqRow = await db.prepare("SELECT COALESCE(MAX(seq), 0) AS s FROM workspace_aeon_turns WHERE session_id = ?").bind(sessRow.id).first();
  let seq = Number(maxSeqRow?.s || 0);
  const addedTurns = [];

  if (prompt) {
    const tid = newId("aet");
    const ts = nowIso();
    await db.prepare(
      "INSERT INTO workspace_aeon_turns (id, session_id, user_id, speaker_type, persona_id, speaker_name, content, model, citations_json, seq, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(tid, sessRow.id, String(caller.user.id), "user", "", String(caller.user.login || "Operator"), prompt, "", "[]", ++seq, ts).run();
    const uRow = await db.prepare("SELECT * FROM workspace_aeon_turns WHERE id = ?").bind(tid).first();
    addedTurns.push(formatTurn(uRow));
  }

  // Pick council persona(s) to speak
  const requestedPid = String(body.persona_id || "").trim();
  const sessionPids = parseJsonArray(sessRow.persona_ids_json);
  const targetPids = requestedPid ? [requestedPid] : sessionPids.slice(0, 3);
  const personas = [];
  for (const pid of targetPids) {
    const pRow = await db.prepare("SELECT * FROM workspace_aeon_personas WHERE id = ? AND tenant_id = ?").bind(pid, caller.tenantId).first();
    if (pRow) personas.push(pRow);
  }
  if (!personas.length) {
    // Default synthetic tenant advisor (generic runtime role, never an internal Aitherium spirit)
    personas.push({
      id: "runtime_default",
      name: "Council Facilitator",
      role: "Synthesis",
      system_prompt: "You are a concise Council Facilitator helping the operator achieve their session goal.",
      model: DEFAULT_CHAT_MODELS[0],
      use_nexus_rag: body.use_nexus_rag ? 1 : 0,
      use_sense: body.use_sense ? 1 : 0
    });
  }

  const directives = parseJsonArray(sessRow.steer_directives_json);
  const { results: answeredClarifs } = await db.prepare(
    "SELECT question, answer FROM workspace_aeon_clarifications WHERE session_id = ? AND status = 'answered' ORDER BY answered_at ASC LIMIT 20"
  ).bind(sessRow.id).all();
  const clarifBlock = (answeredClarifs || []).length
    ? `\n\nAnswered operator clarifications:\n${answeredClarifs.map((c, i) => `${i + 1}. Q: ${c.question} -> A: ${c.answer}`).join("\n")}`
    : "";
  const steerBlock = (directives.length
    ? `\n\nActive operator steering directives:\n${directives.map((d, i) => `${i + 1}. ${d.directive}`).join("\n")}`
    : "") + clarifBlock;

  for (const persona of personas) {
    const { results: recent } = await db.prepare(
      "SELECT * FROM workspace_aeon_turns WHERE session_id = ? ORDER BY seq DESC LIMIT 16"
    ).bind(sessRow.id).all();
    const history = (recent || []).reverse();
    const msgs = [
      {
        role: "system",
        content: `${persona.system_prompt}\nSession: ${sessRow.title}${sessRow.goal ? `\nGoal: ${sessRow.goal}` : ""}${steerBlock}\nRespond concisely in character as ${persona.name}.`
      }
    ];
    for (const h of history) {
      if (h.speaker_type === "user" || h.speaker_type === "steer") {
        msgs.push({ role: "user", content: `[${h.speaker_name}]: ${h.content}` });
      } else {
        msgs.push({ role: "assistant", content: `[${h.speaker_name}]: ${h.content}` });
      }
    }
    if (msgs.length === 1) {
      msgs.push({ role: "user", content: sessRow.goal || `Begin council discussion on: ${sessRow.title}` });
    }
    const comp = await runPersonaCompletion(env, caller, persona, msgs, {
      useNexusRag: body.use_nexus_rag !== undefined ? Boolean(body.use_nexus_rag) : Boolean(persona.use_nexus_rag),
      useSense: body.use_sense !== undefined ? Boolean(body.use_sense) : Boolean(persona.use_sense)
    });
    const tid = newId("aet");
    const ts = nowIso();
    await db.prepare(
      "INSERT INTO workspace_aeon_turns (id, session_id, user_id, speaker_type, persona_id, speaker_name, content, model, citations_json, seq, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(tid, sessRow.id, String(caller.user.id), "persona", persona.id, persona.name, comp.content, comp.model, JSON.stringify(comp.citations || []), ++seq, ts).run();
    const pTurn = await db.prepare("SELECT * FROM workspace_aeon_turns WHERE id = ?").bind(tid).first();
    addedTurns.push(formatTurn(pTurn));
  }

  const tsNow = nowIso();
  await db.prepare("UPDATE workspace_aeon_sessions SET updated_at = ? WHERE id = ?").bind(tsNow, sessRow.id).run();
  const updated = await db.prepare("SELECT * FROM workspace_aeon_sessions WHERE id = ?").bind(sessRow.id).first();
  return { ok: true, session: formatSession(updated), turns: addedTurns };
}

async function createRoutine(db, caller, body) {
  const name = String(body.name || "").trim().slice(0, 120);
  const prompt = String(body.prompt || "").trim().slice(0, 4000);
  if (!name || !prompt) return { ok: false, status: 400, code: "invalid_routine", message: "name and prompt are required" };
  const personaId = String(body.persona_id || "").trim();
  if (personaId) {
    const pRow = await db.prepare("SELECT id FROM workspace_aeon_personas WHERE id = ? AND tenant_id = ?").bind(personaId, caller.tenantId).first();
    if (!pRow) return { ok: false, status: 400, code: "invalid_persona", message: "persona_id not found in tenant" };
  }
  const schedule = String(body.schedule || "manual").trim().slice(0, 64) || "manual";
  const enabled = body.enabled === false ? 0 : 1;
  const id = newId("aer");
  const ts = nowIso();
  await db.prepare(
    "INSERT INTO workspace_aeon_routines (id, user_id, scope, tenant_id, name, persona_id, prompt, schedule, enabled, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(id, String(caller.user.id), caller.scope, caller.tenantId, name, personaId, prompt, schedule, enabled, ts, ts).run();
  const row = await db.prepare("SELECT * FROM workspace_aeon_routines WHERE id = ?").bind(id).first();
  return { ok: true, routine: formatRoutine(row) };
}

async function runRoutine(env, caller, row) {
  let persona = {
    id: "runtime_default",
    name: "Routine Runner",
    system_prompt: "You are an autonomous routine executor running inside the user's AitherAeon Runtime. Return a crisp, actionable report.",
    model: DEFAULT_CHAT_MODELS[0],
    use_nexus_rag: 0,
    use_sense: 1
  };
  if (row.persona_id) {
    const pRow = await env.DB.prepare("SELECT * FROM workspace_aeon_personas WHERE id = ? AND tenant_id = ?").bind(row.persona_id, caller.tenantId).first();
    if (pRow) persona = pRow;
  }
  const comp = await runPersonaCompletion(env, caller, persona, [
    { role: "system", content: persona.system_prompt },
    { role: "user", content: `[Routine: ${row.name}]\n${row.prompt}` }
  ]);
  const ts = nowIso();
  await env.DB.prepare(
    "UPDATE workspace_aeon_routines SET last_run_at=?, last_output=?, last_model=?, updated_at=? WHERE id=?"
  ).bind(ts, comp.content.slice(0, 8000), comp.model, ts, row.id).run();
  const updated = await env.DB.prepare("SELECT * FROM workspace_aeon_routines WHERE id = ?").bind(row.id).first();
  return { routine: formatRoutine(updated), output: comp.content, model: comp.model, citations: comp.citations };
}

// ── MCP Tools ────────────────────────────────────────────────────────────────

const AEON_MCP_TOOLS = [
  { name: "aeon_list_personas", description: "List custom tenant personas in AitherAeon Runtime.", inputSchema: { type: "object", properties: { scope: { type: "string" } } } },
  {
    name: "aeon_create_persona",
    description: "Create a custom tenant persona (or clone starter template: architect, reviewer, researcher).",
    inputSchema: { type: "object", properties: { scope: { type: "string" }, template: { type: "string" }, name: { type: "string" }, role: { type: "string" }, system_prompt: { type: "string" }, model: { type: "string" }, use_nexus_rag: { type: "boolean" }, use_sense: { type: "boolean" } } }
  },
  {
    name: "aeon_create_session",
    description: "Start a steerable multi-agent council session.",
    inputSchema: { type: "object", required: ["title"], properties: { scope: { type: "string" }, title: { type: "string" }, goal: { type: "string" }, persona_ids: { type: "array", items: { type: "string" } } } }
  },
  {
    name: "aeon_start_session",
    description: "Alias for aeon_create_session: start a steerable multi-agent council session.",
    inputSchema: { type: "object", required: ["title"], properties: { scope: { type: "string" }, title: { type: "string" }, goal: { type: "string" }, persona_ids: { type: "array", items: { type: "string" } } } }
  },
  {
    name: "aeon_step_session",
    description: "Run the next turn of an AitherAeon council session on sovereign local GPUs.",
    inputSchema: { type: "object", required: ["session_id"], properties: { scope: { type: "string" }, session_id: { type: "string" }, prompt: { type: "string" }, persona_id: { type: "string" }, use_nexus_rag: { type: "boolean" }, use_sense: { type: "boolean" } } }
  },
  {
    name: "aeon_steer_session",
    description: "Inject a live steering directive or pause/resume/complete an AitherAeon council session.",
    inputSchema: { type: "object", required: ["session_id"], properties: { scope: { type: "string" }, session_id: { type: "string" }, directive: { type: "string" }, action: { type: "string", enum: ["steer", "pause", "resume", "complete"] } } }
  },
  { name: "aeon_list_routines", description: "List tenant AitherAeon routines/wills.", inputSchema: { type: "object", properties: { scope: { type: "string" } } } },
  { name: "aeon_run_routine", description: "Execute a tenant AitherAeon routine live.", inputSchema: { type: "object", required: ["routine_id"], properties: { scope: { type: "string" }, routine_id: { type: "string" } } } }
];

async function executeAeonTool(name, args, env, caller) {
  await ensureAeonTables(env.DB);
  if (name === "aeon_list_personas") {
    const { results } = await env.DB.prepare("SELECT * FROM workspace_aeon_personas WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100").bind(caller.tenantId).all();
    return { ok: true, personas: (results || []).map(formatPersona) };
  }
  if (name === "aeon_create_persona") {
    const res = await createPersona(env.DB, caller, args || {});
    if (!res.ok) throw new Error(res.message);
    return { ok: true, persona: res.persona };
  }
  if (name === "aeon_create_session" || name === "aeon_start_session") {
    const res = await createSession(env.DB, caller, args || {});
    if (!res.ok) throw new Error(res.message);
    return { ok: true, session: res.session };
  }
  if (name === "aeon_step_session") {
    const sid = String(args?.session_id || "");
    const row = await env.DB.prepare("SELECT * FROM workspace_aeon_sessions WHERE id = ? AND tenant_id = ?").bind(sid, caller.tenantId).first();
    if (!row) throw new Error("Session not found");
    const res = await stepSession(env, caller, row, args || {});
    if (!res.ok) throw new Error(res.message);
    return { ok: true, session: res.session, turns: res.turns };
  }
  if (name === "aeon_steer_session") {
    const sid = String(args?.session_id || "");
    const row = await env.DB.prepare("SELECT * FROM workspace_aeon_sessions WHERE id = ? AND tenant_id = ?").bind(sid, caller.tenantId).first();
    if (!row) throw new Error("Session not found");
    const res = await steerSession(env.DB, caller, row, args || {});
    if (!res.ok) throw new Error(res.message);
    return { ok: true, session: res.session, turn: res.turn };
  }
  if (name === "aeon_list_routines") {
    const { results } = await env.DB.prepare("SELECT * FROM workspace_aeon_routines WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100").bind(caller.tenantId).all();
    return { ok: true, routines: (results || []).map(formatRoutine) };
  }
  if (name === "aeon_run_routine") {
    const rid = String(args?.routine_id || "");
    const row = await env.DB.prepare("SELECT * FROM workspace_aeon_routines WHERE id = ? AND tenant_id = ?").bind(rid, caller.tenantId).first();
    if (!row) throw new Error("Routine not found");
    const res = await runRoutine(env, caller, row);
    return { ok: true, ...res };
  }
  return null;
}

async function handleAeonMcpTool(name, args, { env, user, ToolError }) {
  if (!AEON_MCP_TOOLS.some((t) => t.name === name)) return null;
  if (!user) throw new ToolError("Sign in to use AitherAeon MCP tools");
  if (!env || !env.DB) throw new ToolError("AitherAeon database unavailable");
  const sc = await resolveScope(env, user, args?.scope);
  if (!sc.ok) throw new ToolError(sc.message);
  const caller = { user, scope: sc.scope, tenantId: deriveTenantId(sc.scope, user) };
  try {
    return await executeAeonTool(name, args, env, caller);
  } catch (e) {
    throw new ToolError(e?.message || "AitherAeon tool failed");
  }
}

const AEON_OPENAPI_PATHS = {
  "/api/aeon/config": { get: { summary: "AitherAeon Runtime config, starter persona templates, counts & MCP URL" } },
  "/api/aeon/personas": {
    get: { summary: "List custom tenant personas" },
    post: { summary: "Create a custom tenant persona" }
  },
  "/api/aeon/personas/{id}": {
    get: { summary: "Read a tenant persona" },
    patch: { summary: "Update a tenant persona" },
    delete: { summary: "Delete a tenant persona" }
  },
  "/api/aeon/sessions": {
    get: { summary: "List steerable multi-agent council sessions" },
    post: { summary: "Create a steerable council session" }
  },
  "/api/aeon/sessions/{id}": {
    get: { summary: "Read a council session and its turns" },
    delete: { summary: "Delete a council session" }
  },
  "/api/aeon/sessions/{id}/step": { post: { summary: "Advance a council session turn live on sovereign GPUs" } },
  "/api/aeon/sessions/{id}/steer": { post: { summary: "Inject a live steering directive or pause/resume/complete a session" } },
  "/api/aeon/sessions/{id}/clarifications": {
    get: { summary: "List structured clarifications for a council session" },
    post: { summary: "Add a clarification question to a council session" }
  },
  "/api/aeon/sessions/{id}/clarifications/{cid}/answer": { post: { summary: "Answer a council session clarification" } },
  "/api/aeon/routines": {
    get: { summary: "List tenant AitherAeon routines/wills" },
    post: { summary: "Create an autonomous routine" }
  },
  "/api/aeon/routines/{id}": {
    get: { summary: "Read a routine" },
    patch: { summary: "Update or toggle a routine" },
    delete: { summary: "Delete a routine" }
  },
  "/api/aeon/routines/{id}/run": { post: { summary: "Execute a tenant routine live" } },
  "/api/aeon/keys": {
    get: { summary: "List active scoped AitherAeon API keys (metadata only)" },
    post: { summary: "Mint a scoped awae_* AitherAeon API key (plaintext returned once)" }
  },
  "/api/aeon/keys/{id}": { delete: { summary: "Revoke a scoped AitherAeon API key" } },
  "/api/aeon/mcp": {
    get: { summary: "AitherAeon Streamable HTTP MCP server info" },
    post: { summary: "AitherAeon Streamable HTTP MCP JSON-RPC 2.0 endpoint (accepts Bearer awae_* keys)" }
  }
};

export {
  ensureAeonTables,
  STARTER_PERSONA_TEMPLATES,
  isAeonPath,
  handleAeonRoute,
  AEON_MCP_TOOLS,
  handleAeonMcpTool,
  AEON_OPENAPI_PATHS
};

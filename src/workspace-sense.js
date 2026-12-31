// src/workspace-sense.js — AitherSense as a Service (Tenant-Isolated Affect, Sensations,
// Pain Signals, Component Circuit Breakers, Self-Serve awns_* API Keys & Streamable HTTP MCP).
//
// Strictly isolated per tenant (`personal` -> `user:<uid>`, `space:<slug>` -> `space:<slug>`).
// Never reads or mutates Aitherium's internal fleet PerceptionCore state.

import {
  resolveWorkspaceUser,
  csrfViolation,
  resolveScope,
  canAccessScopedRow,
  newId,
  nowIso
} from "./workspace-browser.js";
import { deriveTenantId } from "./workspace-nexus.js";

const COMPONENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const AGENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const ID_RE = /^[a-z]+_[a-f0-9]{8,40}$/;

const AFFECT_PRESETS = Object.freeze({
  calm: { valence: 0.6, arousal: 0.3, focus: 0.8, stress: 0.1, mood_label: "Calm & Focused" },
  focused: { valence: 0.55, arousal: 0.5, focus: 0.95, stress: 0.15, mood_label: "Deep Focus" },
  alert: { valence: 0.35, arousal: 0.78, focus: 0.85, stress: 0.45, mood_label: "High Alert" },
  cautious: { valence: 0.25, arousal: 0.55, focus: 0.8, stress: 0.55, mood_label: "Cautious & Guarded" },
  creative: { valence: 0.78, arousal: 0.65, focus: 0.72, stress: 0.1, mood_label: "Creative Exploration" }
});

const senseTablesReady = new WeakSet();

async function ensureSenseTables(db) {
  if (!db || senseTablesReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_sense_keys (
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
    `CREATE INDEX IF NOT EXISTS idx_ws_sense_keys_scope ON workspace_sense_keys(scope, user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_sense_keys_hash ON workspace_sense_keys(key_hash)`,
    `CREATE TABLE IF NOT EXISTS workspace_sense_affect (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      agent_id TEXT NOT NULL DEFAULT 'default',
      valence REAL NOT NULL DEFAULT 0.6,
      arousal REAL NOT NULL DEFAULT 0.3,
      focus REAL NOT NULL DEFAULT 0.8,
      stress REAL NOT NULL DEFAULT 0.1,
      mood_label TEXT NOT NULL DEFAULT 'Calm & Focused',
      preset TEXT NOT NULL DEFAULT 'calm',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_ws_sense_affect_uniq ON workspace_sense_affect(tenant_id, agent_id)`,
    `CREATE TABLE IF NOT EXISTS workspace_sense_sensations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      agent_id TEXT NOT NULL DEFAULT 'default',
      kind TEXT NOT NULL DEFAULT 'observation',
      intensity REAL NOT NULL DEFAULT 0.5,
      summary TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_sense_sensations_tenant ON workspace_sense_sensations(tenant_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_sense_pain (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      component_id TEXT NOT NULL DEFAULT 'system',
      severity TEXT NOT NULL DEFAULT 'medium',
      category TEXT NOT NULL DEFAULT 'error',
      message TEXT NOT NULL DEFAULT '',
      resolved_at TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_sense_pain_tenant ON workspace_sense_pain(tenant_id, resolved_at, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_sense_circuits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      component_id TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'closed',
      failure_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      threshold INTEGER NOT NULL DEFAULT 3,
      cooldown_sec INTEGER NOT NULL DEFAULT 60,
      opened_at TEXT,
      last_error TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_ws_sense_circuits_uniq ON workspace_sense_circuits(tenant_id, component_id)`
  ];
  for (const sql of stmts) await db.prepare(sql).run();
  senseTablesReady.add(db);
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

function clamp01(v, fallback = 0.5) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, Math.round(n * 1000) / 1000));
}

function normalizeAgentId(raw) {
  const s = String(raw == null ? "" : raw).trim() || "default";
  if (!AGENT_RE.test(s)) return null;
  return s;
}

function normalizeComponentId(raw) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s || !COMPONENT_RE.test(s)) return null;
  return s;
}

function extractBearer(req) {
  const auth = String(req.headers.get("authorization") || "").trim();
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  return m ? m[1].trim() : "";
}

function formatKeyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    scope: row.scope,
    tenant_id: row.tenant_id,
    name: row.name || "Sense API Key",
    key_prefix: row.key_prefix,
    created_at: row.created_at,
    last_used_at: row.last_used_at || null,
    revoked_at: row.revoked_at || null
  };
}

function formatAffect(row, agentId = "default") {
  if (!row) {
    return {
      agent_id: agentId,
      ...AFFECT_PRESETS.calm,
      preset: "calm",
      notes: "",
      updated_at: null
    };
  }
  return {
    agent_id: row.agent_id,
    valence: Number(row.valence),
    arousal: Number(row.arousal),
    focus: Number(row.focus),
    stress: Number(row.stress),
    mood_label: row.mood_label || "Calm & Focused",
    preset: row.preset || "custom",
    notes: row.notes || "",
    updated_at: row.updated_at || null
  };
}

function formatSensation(r) {
  let meta = {};
  try { meta = JSON.parse(r.metadata_json || "{}"); } catch { meta = {}; }
  return {
    id: r.id,
    scope: r.scope,
    agent_id: r.agent_id,
    kind: r.kind,
    intensity: Number(r.intensity),
    summary: r.summary,
    metadata: meta,
    created_at: r.created_at
  };
}

function formatPain(r) {
  return {
    id: r.id,
    scope: r.scope,
    component_id: r.component_id,
    severity: r.severity,
    category: r.category,
    message: r.message,
    resolved_at: r.resolved_at || null,
    active: !r.resolved_at,
    created_at: r.created_at
  };
}

function evaluateCircuitState(row) {
  if (!row) {
    return {
      component_id: "",
      state: "closed",
      can_proceed: true,
      failure_count: 0,
      success_count: 0,
      threshold: 3,
      cooldown_sec: 60,
      opened_at: null,
      last_error: "",
      updated_at: null
    };
  }
  let state = String(row.state || "closed");
  let canProceed = true;
  const cooldownMs = Math.max(5, Number(row.cooldown_sec || 60)) * 1000;
  if (state === "open" && row.opened_at) {
    const openedMs = Date.parse(row.opened_at);
    if (Number.isFinite(openedMs) && Date.now() - openedMs >= cooldownMs) {
      state = "half_open";
      canProceed = true;
    } else {
      canProceed = false;
    }
  }
  return {
    id: row.id,
    component_id: row.component_id,
    state,
    can_proceed: canProceed,
    failure_count: Number(row.failure_count || 0),
    success_count: Number(row.success_count || 0),
    threshold: Number(row.threshold || 3),
    cooldown_sec: Number(row.cooldown_sec || 60),
    opened_at: row.opened_at || null,
    last_error: row.last_error || "",
    updated_at: row.updated_at || null
  };
}

async function resolveSenseApiKey(req, env) {
  const raw = extractBearer(req);
  if (!raw || !raw.startsWith("awns_")) return null;
  await ensureSenseTables(env.DB);
  const hash = await sha256Hex(raw);
  const row = await env.DB.prepare("SELECT * FROM workspace_sense_keys WHERE key_hash = ?").bind(hash).first();
  if (!row || row.revoked_at) {
    return { ok: false, status: 401, code: "invalid_sense_key", message: "Invalid or revoked AitherSense API key" };
  }
  try {
    await env.DB.prepare("UPDATE workspace_sense_keys SET last_used_at = ? WHERE id = ?").bind(nowIso(), row.id).run();
  } catch { /* non-fatal */ }
  return {
    ok: true,
    keyRow: row,
    user: { id: String(row.user_id), login: `sense-key:${row.id}` },
    scope: String(row.scope),
    tenantId: String(row.tenant_id)
  };
}

async function resolveSenseCaller(req, env, deps, requestedScope) {
  const keyAuth = await resolveSenseApiKey(req, env);
  if (keyAuth) {
    if (!keyAuth.ok) return keyAuth;
    return { ok: true, viaKey: true, user: keyAuth.user, scope: keyAuth.scope, tenantId: keyAuth.tenantId, keyRow: keyAuth.keyRow };
  }
  const user = await resolveWorkspaceUser(req, env, deps);
  if (!user) return { ok: false, status: 401, code: "auth_required", message: "Sign in or provide a valid awns_* Bearer key to use AitherSense" };
  if (csrfViolation(req, deps)) return { ok: false, status: 403, code: "csrf_required", message: "Missing X-OpenAW-CSRF header" };
  const sc = await resolveScope(env, user, requestedScope);
  if (!sc.ok) return sc;
  return { ok: true, viaKey: false, user, scope: sc.scope, tenantId: deriveTenantId(sc.scope, user) };
}

/**
 * Build a concise, grounded Sense affect/pain/circuit prompt block for a tenant.
 * Used directly by AitherChat and AitherAeon when `use_sense: true`.
 */
async function buildSensePromptBlock(db, scope, userId, agentId = "default") {
  if (!db) return { prompt: "", affect: formatAffect(null, agentId), active_pains: [], open_circuits: [] };
  await ensureSenseTables(db);
  const tenantId = deriveTenantId(scope, { id: userId });
  const affectRow = await db.prepare(
    "SELECT * FROM workspace_sense_affect WHERE tenant_id = ? AND agent_id = ?"
  ).bind(tenantId, agentId).first();
  const affect = formatAffect(affectRow, agentId);
  const { results: painRows } = await db.prepare(
    "SELECT * FROM workspace_sense_pain WHERE tenant_id = ? AND resolved_at IS NULL ORDER BY created_at DESC LIMIT 10"
  ).bind(tenantId).all();
  const activePains = (painRows || []).map(formatPain);
  const { results: circuitRows } = await db.prepare(
    "SELECT * FROM workspace_sense_circuits WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 25"
  ).bind(tenantId).all();
  const openCircuits = (circuitRows || []).map(evaluateCircuitState).filter((c) => c.state !== "closed");

  const lines = [
    `[AitherSense Context — tenant=${tenantId}, agent=${agentId}]`,
    `Mood: ${affect.mood_label} (valence=${affect.valence}, arousal=${affect.arousal}, focus=${affect.focus}, stress=${affect.stress}).`
  ];
  if (affect.notes) lines.push(`Operator note: ${affect.notes}`);
  if (activePains.length) {
    lines.push("Active pain signals:");
    for (const p of activePains.slice(0, 5)) {
      lines.push(`- [${p.severity}/${p.category}] ${p.component_id}: ${p.message}`);
    }
  }
  if (openCircuits.length) {
    lines.push("Tripped/degraded circuit breakers:");
    for (const c of openCircuits.slice(0, 5)) {
      lines.push(`- ${c.component_id}: state=${c.state} (failures=${c.failure_count}/${c.threshold}${c.last_error ? `, last="${c.last_error}"` : ""})`);
    }
  }
  return { prompt: lines.join("\n"), affect, active_pains: activePains, open_circuits: openCircuits };
}

function isSensePath(p) {
  return p === "/api/sense" || p.startsWith("/api/sense/");
}

async function handleSenseRoute(req, env, ctx, url, deps) {
  const p = url.pathname.replace(/\/+$/, "");
  if (!isSensePath(p)) return null;
  const { json, errorResponse, readJson, appOrigin } = deps;
  const origin = typeof appOrigin === "function" ? appOrigin(req, env) : url.origin;
  const m = req.method;

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "AitherSense database unavailable");
  await ensureSenseTables(env.DB);

  // ── 1. Streamable HTTP MCP: /api/sense/mcp ───────────────────────────────
  if (p === "/api/sense/mcp") {
    if (m === "GET" || m === "HEAD") {
      return json({
        ok: true,
        protocol: "mcp",
        transport: "streamable-http",
        server: "openaw-aithersense",
        tools: SENSE_MCP_TOOLS.map((t) => t.name)
      });
    }
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST for MCP JSON-RPC");
    const caller = await resolveSenseCaller(req, env, deps, url.searchParams.get("scope"));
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
        serverInfo: { name: "openaw-aithersense", version: "1.0.0" }
      });
    }
    if (method === "notifications/initialized" || method === "ping") return rpcOk({});
    if (method === "tools/list") return rpcOk({ tools: SENSE_MCP_TOOLS });
    if (method === "tools/call") {
      const toolName = String(params?.name || "").trim();
      const args = params?.arguments || {};
      try {
        const res = await executeSenseTool(toolName, args, env, caller);
        if (res === null) return rpcErr(-32601, `Unknown Sense MCP tool: ${toolName}`);
        return rpcOk({ content: [{ type: "text", text: JSON.stringify(res) }] });
      } catch (err) {
        return rpcOk({ isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, error: err?.message || "AitherSense tool failed" }) }] });
      }
    }
    return rpcErr(-32601, `Unsupported MCP method: ${method}`);
  }

  // ── 2. Config: GET /api/sense/config?scope= ──────────────────────────────
  if (p === "/api/sense/config") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const caller = await resolveSenseCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const block = await buildSensePromptBlock(env.DB, caller.scope, caller.user.id, "default");
    const keyRow = caller.scope === "personal"
      ? await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_sense_keys WHERE scope = 'personal' AND user_id = ? AND revoked_at IS NULL").bind(String(caller.user.id)).first()
      : await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_sense_keys WHERE scope = ? AND revoked_at IS NULL").bind(caller.scope).first();
    return json({
      ok: true,
      scope: caller.scope,
      tenant_id: caller.tenantId,
      affect: block.affect,
      presets: AFFECT_PRESETS,
      active_pain_count: block.active_pains.length,
      open_circuits_count: block.open_circuits.length,
      api_keys_count: Number(keyRow?.n || 0),
      mcp_url: `${origin.replace(/\/+$/, "")}/api/sense/mcp`
    });
  }

  // ── 3. Self-serve Scoped API Keys: /api/sense/keys ───────────────────────
  if (p === "/api/sense/keys") {
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage AitherSense API keys");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    if (m === "GET" || m === "HEAD") {
      const sc = await resolveScope(env, user, url.searchParams.get("scope"));
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const tenantId = deriveTenantId(sc.scope, user);
      const stmt = sc.kind === "personal"
        ? env.DB.prepare("SELECT * FROM workspace_sense_keys WHERE scope = 'personal' AND user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50").bind(String(user.id))
        : env.DB.prepare("SELECT * FROM workspace_sense_keys WHERE scope = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50").bind(sc.scope);
      const { results } = await stmt.all();
      return json({ ok: true, scope: sc.scope, tenant_id: tenantId, keys: (results || []).map(formatKeyRow) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const sc = await resolveScope(env, user, body?.scope);
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const tenantId = deriveTenantId(sc.scope, user);
      const name = String(body?.name || "").trim().slice(0, 80) || "Sense API Key";
      const rawToken = `awns_${randomHex(24)}`;
      const keyHash = await sha256Hex(rawToken);
      const keyPrefix = rawToken.slice(0, 12);
      const id = newId("snk");
      const ts = nowIso();
      await env.DB.prepare(
        "INSERT INTO workspace_sense_keys (id, user_id, scope, tenant_id, name, key_prefix, key_hash, created_at) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(id, String(user.id), sc.scope, tenantId, name, keyPrefix, keyHash, ts).run();
      const created = await env.DB.prepare("SELECT * FROM workspace_sense_keys WHERE id = ?").bind(id).first();
      return json({ ok: true, key: formatKeyRow(created), token: rawToken, mcp_url: `${origin.replace(/\/+$/, "")}/api/sense/mcp` }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const keyDel = /^\/api\/sense\/keys\/([^/]+)$/.exec(p);
  if (keyDel) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE");
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to revoke AitherSense API keys");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    const id = decodeURIComponent(keyDel[1]);
    if (!ID_RE.test(id)) return errorResponse(404, "not_found", "Key not found");
    const row = await env.DB.prepare("SELECT * FROM workspace_sense_keys WHERE id = ?").bind(id).first();
    if (!row || !(await canAccessScopedRow(env, user, row))) return errorResponse(404, "not_found", "Key not found");
    await env.DB.prepare("UPDATE workspace_sense_keys SET revoked_at = ? WHERE id = ?").bind(nowIso(), id).run();
    return json({ ok: true, id, revoked: true });
  }

  // ── 4. Affect & Prompt Block ─────────────────────────────────────────────
  if (p === "/api/sense/affect/prompt") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const caller = await resolveSenseCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const agentId = normalizeAgentId(url.searchParams.get("agent_id"));
    if (!agentId) return errorResponse(400, "invalid_agent_id", "Invalid agent_id");
    const block = await buildSensePromptBlock(env.DB, caller.scope, caller.user.id, agentId);
    return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, ...block });
  }

  if (p === "/api/sense/affect") {
    if (m === "GET" || m === "HEAD") {
      const caller = await resolveSenseCaller(req, env, deps, url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const agentId = normalizeAgentId(url.searchParams.get("agent_id"));
      if (!agentId) return errorResponse(400, "invalid_agent_id", "Invalid agent_id");
      const row = await env.DB.prepare(
        "SELECT * FROM workspace_sense_affect WHERE tenant_id = ? AND agent_id = ?"
      ).bind(caller.tenantId, agentId).first();
      return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, affect: formatAffect(row, agentId), presets: AFFECT_PRESETS });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const caller = await resolveSenseCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const res = await upsertAffect(env.DB, caller, body || {});
      if (!res.ok) return errorResponse(res.status, res.code, res.message);
      return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, affect: res.affect });
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // ── 5. Sensations ────────────────────────────────────────────────────────
  if (p === "/api/sense/sensations") {
    if (m === "GET" || m === "HEAD") {
      const caller = await resolveSenseCaller(req, env, deps, url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 30)));
      const { results } = await env.DB.prepare(
        "SELECT * FROM workspace_sense_sensations WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?"
      ).bind(caller.tenantId, limit).all();
      return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, sensations: (results || []).map(formatSensation) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const caller = await resolveSenseCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const res = await recordSensation(env.DB, caller, body || {});
      if (!res.ok) return errorResponse(res.status, res.code, res.message);
      return json({ ok: true, sensation: res.sensation }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // ── 6. Pain Signals ──────────────────────────────────────────────────────
  if (p === "/api/sense/pain") {
    if (m === "GET" || m === "HEAD") {
      const caller = await resolveSenseCaller(req, env, deps, url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const includeResolved = url.searchParams.get("include_resolved") === "1" || url.searchParams.get("include_resolved") === "true";
      const sql = includeResolved
        ? "SELECT * FROM workspace_sense_pain WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100"
        : "SELECT * FROM workspace_sense_pain WHERE tenant_id = ? AND resolved_at IS NULL ORDER BY created_at DESC LIMIT 100";
      const { results } = await env.DB.prepare(sql).bind(caller.tenantId).all();
      return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, pains: (results || []).map(formatPain) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const caller = await resolveSenseCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const res = await reportPain(env.DB, caller, body || {});
      if (!res.ok) return errorResponse(res.status, res.code, res.message);
      return json({ ok: true, pain: res.pain }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const painResolve = /^\/api\/sense\/pain\/([^/]+)\/resolve$/.exec(p);
  if (painResolve) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const caller = await resolveSenseCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const id = decodeURIComponent(painResolve[1]);
    const res = await resolvePain(env.DB, caller, id);
    if (!res.ok) return errorResponse(res.status, res.code, res.message);
    return json({ ok: true, pain: res.pain });
  }

  // ── 7. Component Circuit Breakers ────────────────────────────────────────
  if (p === "/api/sense/circuits") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const caller = await resolveSenseCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const { results } = await env.DB.prepare(
      "SELECT * FROM workspace_sense_circuits WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100"
    ).bind(caller.tenantId).all();
    return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, circuits: (results || []).map(evaluateCircuitState) });
  }

  const circuitMatch = /^\/api\/sense\/circuit\/([^/]+)\/(can_proceed|record_failure|record_success|reset)$/.exec(p);
  if (circuitMatch) {
    const compId = normalizeComponentId(decodeURIComponent(circuitMatch[1]));
    const op = circuitMatch[2];
    if (!compId) return errorResponse(400, "invalid_component", "Invalid component_id");
    if (op === "can_proceed") {
      if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
      const caller = await resolveSenseCaller(req, env, deps, url.searchParams.get("scope"));
      if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
      const row = await env.DB.prepare(
        "SELECT * FROM workspace_sense_circuits WHERE tenant_id = ? AND component_id = ?"
      ).bind(caller.tenantId, compId).first();
      const st = row ? evaluateCircuitState(row) : { ...evaluateCircuitState(null), component_id: compId };
      return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, circuit: st, can_proceed: st.can_proceed });
    }
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const caller = await resolveSenseCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const st = await updateCircuit(env.DB, caller, compId, op, body || {});
    return json({ ok: true, scope: caller.scope, tenant_id: caller.tenantId, circuit: st });
  }

  return errorResponse(404, "not_found", "Unknown AitherSense endpoint");
}

// ── Shared Domain Operations (used by REST & MCP) ────────────────────────────

async function upsertAffect(db, caller, body) {
  const agentId = normalizeAgentId(body.agent_id);
  if (!agentId) return { ok: false, status: 400, code: "invalid_agent_id", message: "Invalid agent_id" };
  const presetKey = String(body.preset || "").trim().toLowerCase();
  const base = AFFECT_PRESETS[presetKey] || null;
  const existing = await db.prepare(
    "SELECT * FROM workspace_sense_affect WHERE tenant_id = ? AND agent_id = ?"
  ).bind(caller.tenantId, agentId).first();
  const prev = formatAffect(existing, agentId);
  const valence = body.valence !== undefined ? clamp01(body.valence, prev.valence) : (base ? base.valence : prev.valence);
  const arousal = body.arousal !== undefined ? clamp01(body.arousal, prev.arousal) : (base ? base.arousal : prev.arousal);
  const focus = body.focus !== undefined ? clamp01(body.focus, prev.focus) : (base ? base.focus : prev.focus);
  const stress = body.stress !== undefined ? clamp01(body.stress, prev.stress) : (base ? base.stress : prev.stress);
  const moodLabel = String(body.mood_label || (base ? base.mood_label : prev.mood_label)).trim().slice(0, 80) || "Calm & Focused";
  const preset = base ? presetKey : (body.preset ? String(body.preset).slice(0, 32) : "custom");
  const notes = body.notes !== undefined ? String(body.notes || "").trim().slice(0, 500) : prev.notes;
  const ts = nowIso();
  if (existing) {
    await db.prepare(
      "UPDATE workspace_sense_affect SET valence=?, arousal=?, focus=?, stress=?, mood_label=?, preset=?, notes=?, updated_at=? WHERE id=?"
    ).bind(valence, arousal, focus, stress, moodLabel, preset, notes, ts, existing.id).run();
  } else {
    await db.prepare(
      "INSERT INTO workspace_sense_affect (id, user_id, scope, tenant_id, agent_id, valence, arousal, focus, stress, mood_label, preset, notes, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(newId("aff"), String(caller.user.id), caller.scope, caller.tenantId, agentId, valence, arousal, focus, stress, moodLabel, preset, notes, ts).run();
  }
  const row = await db.prepare("SELECT * FROM workspace_sense_affect WHERE tenant_id = ? AND agent_id = ?").bind(caller.tenantId, agentId).first();
  return { ok: true, affect: formatAffect(row, agentId) };
}

async function recordSensation(db, caller, body) {
  const agentId = normalizeAgentId(body.agent_id);
  if (!agentId) return { ok: false, status: 400, code: "invalid_agent_id", message: "Invalid agent_id" };
  const summary = String(body.summary || "").trim().slice(0, 1000);
  if (!summary) return { ok: false, status: 400, code: "invalid_sensation", message: "summary is required" };
  const kind = String(body.kind || "observation").trim().toLowerCase().slice(0, 48) || "observation";
  const intensity = clamp01(body.intensity, 0.5);
  const meta = body.metadata && typeof body.metadata === "object" ? body.metadata : {};
  const id = newId("sns");
  const ts = nowIso();
  await db.prepare(
    "INSERT INTO workspace_sense_sensations (id, user_id, scope, tenant_id, agent_id, kind, intensity, summary, metadata_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
  ).bind(id, String(caller.user.id), caller.scope, caller.tenantId, agentId, kind, intensity, summary, JSON.stringify(meta).slice(0, 4000), ts).run();
  const row = await db.prepare("SELECT * FROM workspace_sense_sensations WHERE id = ?").bind(id).first();
  return { ok: true, sensation: formatSensation(row) };
}

async function reportPain(db, caller, body) {
  const compId = normalizeComponentId(body.component_id || "system");
  if (!compId) return { ok: false, status: 400, code: "invalid_component", message: "Invalid component_id" };
  const message = String(body.message || "").trim().slice(0, 1000);
  if (!message) return { ok: false, status: 400, code: "invalid_pain", message: "message is required" };
  const rawSev = String(body.severity || "medium").trim().toLowerCase();
  const severity = ["low", "medium", "high", "critical"].includes(rawSev) ? rawSev : "medium";
  const category = String(body.category || "error").trim().toLowerCase().slice(0, 48) || "error";
  const id = newId("pan");
  const ts = nowIso();
  await db.prepare(
    "INSERT INTO workspace_sense_pain (id, user_id, scope, tenant_id, component_id, severity, category, message, created_at) VALUES (?,?,?,?,?,?,?,?,?)"
  ).bind(id, String(caller.user.id), caller.scope, caller.tenantId, compId, severity, category, message, ts).run();
  const row = await db.prepare("SELECT * FROM workspace_sense_pain WHERE id = ?").bind(id).first();
  return { ok: true, pain: formatPain(row) };
}

async function resolvePain(db, caller, id) {
  if (!ID_RE.test(id)) return { ok: false, status: 404, code: "not_found", message: "Pain signal not found" };
  const row = await db.prepare("SELECT * FROM workspace_sense_pain WHERE id = ? AND tenant_id = ?").bind(id, caller.tenantId).first();
  if (!row) return { ok: false, status: 404, code: "not_found", message: "Pain signal not found" };
  const ts = nowIso();
  await db.prepare("UPDATE workspace_sense_pain SET resolved_at = ? WHERE id = ?").bind(ts, id).run();
  return { ok: true, pain: formatPain({ ...row, resolved_at: ts }) };
}

async function updateCircuit(db, caller, compId, op, body) {
  const ts = nowIso();
  const existing = await db.prepare(
    "SELECT * FROM workspace_sense_circuits WHERE tenant_id = ? AND component_id = ?"
  ).bind(caller.tenantId, compId).first();
  const threshold = Math.max(1, Math.min(50, Number(body.threshold ?? existing?.threshold ?? 3)));
  const cooldownSec = Math.max(5, Math.min(3600, Number(body.cooldown_sec ?? existing?.cooldown_sec ?? 60)));
  let state = existing ? String(existing.state) : "closed";
  let failCount = existing ? Number(existing.failure_count) : 0;
  let succCount = existing ? Number(existing.success_count) : 0;
  let openedAt = existing ? existing.opened_at : null;
  let lastError = existing ? String(existing.last_error || "") : "";

  if (op === "record_failure") {
    failCount += 1;
    lastError = String(body.error || body.message || lastError || "failure").trim().slice(0, 400);
    if (failCount >= threshold) {
      state = "open";
      openedAt = ts;
    }
  } else if (op === "record_success") {
    succCount += 1;
    failCount = 0;
    state = "closed";
    openedAt = null;
    lastError = "";
  } else if (op === "reset") {
    failCount = 0;
    state = "closed";
    openedAt = null;
    lastError = "";
  }

  if (existing) {
    await db.prepare(
      "UPDATE workspace_sense_circuits SET state=?, failure_count=?, success_count=?, threshold=?, cooldown_sec=?, opened_at=?, last_error=?, updated_at=? WHERE id=?"
    ).bind(state, failCount, succCount, threshold, cooldownSec, openedAt, lastError, ts, existing.id).run();
  } else {
    await db.prepare(
      "INSERT INTO workspace_sense_circuits (id, user_id, scope, tenant_id, component_id, state, failure_count, success_count, threshold, cooldown_sec, opened_at, last_error, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(newId("cir"), String(caller.user.id), caller.scope, caller.tenantId, compId, state, failCount, succCount, threshold, cooldownSec, openedAt, lastError, ts).run();
  }
  const updated = await db.prepare(
    "SELECT * FROM workspace_sense_circuits WHERE tenant_id = ? AND component_id = ?"
  ).bind(caller.tenantId, compId).first();
  return evaluateCircuitState(updated);
}

// ── MCP Tools ────────────────────────────────────────────────────────────────

const SENSE_MCP_TOOLS = [
  {
    name: "sense_get_affect",
    description: "Read current tenant-isolated AitherSense affect/mood state and prompt context block.",
    inputSchema: { type: "object", properties: { scope: { type: "string" }, agent_id: { type: "string" } } }
  },
  {
    name: "sense_set_affect",
    description: "Update tenant-isolated AitherSense affect/mood state via preset or valence/arousal/focus/stress.",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string" },
        agent_id: { type: "string" },
        preset: { type: "string", enum: ["calm", "focused", "alert", "cautious", "creative"] },
        valence: { type: "number" },
        arousal: { type: "number" },
        focus: { type: "number" },
        stress: { type: "number" },
        mood_label: { type: "string" },
        notes: { type: "string" }
      }
    }
  },
  {
    name: "sense_emit_sensation",
    description: "Record a sensation/telemetry observation in tenant-isolated AitherSense.",
    inputSchema: {
      type: "object",
      required: ["summary"],
      properties: { scope: { type: "string" }, agent_id: { type: "string" }, kind: { type: "string" }, intensity: { type: "number" }, summary: { type: "string" } }
    }
  },
  {
    name: "sense_report_pain",
    description: "Emit a structured pain signal (test failure, error spike, latency, outage) for a component.",
    inputSchema: {
      type: "object",
      required: ["component_id", "message"],
      properties: { scope: { type: "string" }, component_id: { type: "string" }, severity: { type: "string", enum: ["low", "medium", "high", "critical"] }, category: { type: "string" }, message: { type: "string" } }
    }
  },
  {
    name: "sense_resolve_pain",
    description: "Mark an active tenant AitherSense pain signal as resolved.",
    inputSchema: { type: "object", required: ["id"], properties: { scope: { type: "string" }, id: { type: "string" } } }
  },
  {
    name: "sense_circuit_check",
    description: "Check whether a component circuit breaker allows proceeding (closed/half_open vs open).",
    inputSchema: { type: "object", required: ["component_id"], properties: { scope: { type: "string" }, component_id: { type: "string" } } }
  },
  {
    name: "sense_circuit_record",
    description: "Record a success, failure, or reset on a tenant component circuit breaker.",
    inputSchema: {
      type: "object",
      required: ["component_id", "outcome"],
      properties: { scope: { type: "string" }, component_id: { type: "string" }, outcome: { type: "string", enum: ["success", "failure", "reset"] }, error: { type: "string" }, threshold: { type: "integer" } }
    }
  }
];

async function executeSenseTool(name, args, env, caller) {
  await ensureSenseTables(env.DB);
  if (name === "sense_get_affect") {
    const agentId = normalizeAgentId(args?.agent_id);
    if (!agentId) throw new Error("Invalid agent_id");
    const block = await buildSensePromptBlock(env.DB, caller.scope, caller.user.id, agentId);
    return { ok: true, tenant_id: caller.tenantId, ...block };
  }
  if (name === "sense_set_affect") {
    const res = await upsertAffect(env.DB, caller, args || {});
    if (!res.ok) throw new Error(res.message);
    return { ok: true, affect: res.affect };
  }
  if (name === "sense_emit_sensation") {
    const res = await recordSensation(env.DB, caller, args || {});
    if (!res.ok) throw new Error(res.message);
    return { ok: true, sensation: res.sensation };
  }
  if (name === "sense_report_pain") {
    const res = await reportPain(env.DB, caller, args || {});
    if (!res.ok) throw new Error(res.message);
    return { ok: true, pain: res.pain };
  }
  if (name === "sense_resolve_pain") {
    const res = await resolvePain(env.DB, caller, String(args?.id || ""));
    if (!res.ok) throw new Error(res.message);
    return { ok: true, pain: res.pain };
  }
  if (name === "sense_circuit_check") {
    const compId = normalizeComponentId(args?.component_id);
    if (!compId) throw new Error("Invalid component_id");
    const row = await env.DB.prepare("SELECT * FROM workspace_sense_circuits WHERE tenant_id = ? AND component_id = ?").bind(caller.tenantId, compId).first();
    const st = row ? evaluateCircuitState(row) : { ...evaluateCircuitState(null), component_id: compId };
    return { ok: true, circuit: st, can_proceed: st.can_proceed };
  }
  if (name === "sense_circuit_record") {
    const compId = normalizeComponentId(args?.component_id);
    if (!compId) throw new Error("Invalid component_id");
    const outcome = String(args?.outcome || "").toLowerCase();
    const op = outcome === "failure" ? "record_failure" : outcome === "reset" ? "reset" : "record_success";
    const st = await updateCircuit(env.DB, caller, compId, op, args || {});
    return { ok: true, circuit: st };
  }
  return null;
}

async function handleSenseMcpTool(name, args, { env, user, ToolError }) {
  if (!SENSE_MCP_TOOLS.some((t) => t.name === name)) return null;
  if (!user) throw new ToolError("Sign in to use AitherSense MCP tools");
  if (!env || !env.DB) throw new ToolError("AitherSense database unavailable");
  const sc = await resolveScope(env, user, args?.scope);
  if (!sc.ok) throw new ToolError(sc.message);
  const caller = { user, scope: sc.scope, tenantId: deriveTenantId(sc.scope, user) };
  try {
    return await executeSenseTool(name, args, env, caller);
  } catch (e) {
    throw new ToolError(e?.message || "AitherSense tool failed");
  }
}

const SENSE_OPENAPI_PATHS = {
  "/api/sense/config": { get: { summary: "Tenant-isolated AitherSense config, affect snapshot, active pain/circuit counts & MCP URL" } },
  "/api/sense/affect": {
    get: { summary: "Read tenant affect/mood state" },
    post: { summary: "Update tenant affect/mood state via preset or sliders" }
  },
  "/api/sense/affect/prompt": { get: { summary: "Render structured AitherSense affect + pain + circuit prompt context block" } },
  "/api/sense/sensations": {
    get: { summary: "List recent tenant sensations" },
    post: { summary: "Emit a tenant sensation event" }
  },
  "/api/sense/pain": {
    get: { summary: "List active (or all) tenant pain signals" },
    post: { summary: "Report a structured component pain signal" }
  },
  "/api/sense/pain/{id}/resolve": { post: { summary: "Resolve an active tenant pain signal" } },
  "/api/sense/circuits": { get: { summary: "List tenant component circuit breakers" } },
  "/api/sense/circuit/{component}/can_proceed": { get: { summary: "Check circuit breaker allow/block status for a component" } },
  "/api/sense/circuit/{component}/record_failure": { post: { summary: "Record a component failure and trip open on threshold" } },
  "/api/sense/circuit/{component}/record_success": { post: { summary: "Record a component success and close the circuit" } },
  "/api/sense/keys": {
    get: { summary: "List active scoped AitherSense API keys (metadata only)" },
    post: { summary: "Mint a scoped awns_* AitherSense API key (plaintext returned once)" }
  },
  "/api/sense/keys/{id}": { delete: { summary: "Revoke a scoped AitherSense API key" } },
  "/api/sense/mcp": {
    get: { summary: "AitherSense Streamable HTTP MCP server info" },
    post: { summary: "AitherSense Streamable HTTP MCP JSON-RPC 2.0 endpoint (accepts Bearer awns_* keys)" }
  }
};

export {
  ensureSenseTables,
  buildSensePromptBlock,
  AFFECT_PRESETS,
  isSensePath,
  handleSenseRoute,
  SENSE_MCP_TOOLS,
  handleSenseMcpTool,
  SENSE_OPENAPI_PATHS
};

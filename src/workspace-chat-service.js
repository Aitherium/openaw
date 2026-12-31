// src/workspace-chat-service.js — AitherChat as a Service (Sovereign Local-GPU Chat API,
// OpenAI-compatible /api/chat/v1/chat/completions with SSE streaming, Nexus RAG + Sense context,
// self-serve scoped awch_* API keys & Streamable HTTP MCP).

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
import { mintAwbeamSessionTicket } from "./workspace-mesh.js";
import { deriveTenantId } from "./workspace-nexus.js";
import { buildSensePromptBlock } from "./workspace-sense.js";

const ID_RE = /^[a-z]+_[a-f0-9]{8,40}$/;
const CURATED_CHAT_META = Object.freeze({
  "aither-auto": { label: "Aither Auto (Fastest Sovereign · $0)", description: "Automatically routes to the fastest live sovereign GPU lane", priority: 0 },
  "aitherzeal-35b": { label: "AitherZeal 35B (Flagship Coding & Reasoning)", description: "Flagship 35B sovereign coding & reasoning model", priority: 1 },
  "aitherzeal-35b-v3": { label: "AitherZeal 35B v3 (1M Ctx + Vision + LoRAs)", description: "1M-context flagship multimodal sovereign model with awseal LoRAs", priority: 2 },
  "aitherzeal-35b-engineer-mixed": { label: "AitherZeal 35B Engineer Mixed", description: "DGX Spark 1M-context engineering specialist", priority: 3 },
  "bonsai2.5-27b": { label: "Bonsai 2.5 27B (Ternary Sovereign)", description: "High-throughput 27B ternary sovereign reasoning model", priority: 4 },
  "aither-awzeal-pool": { label: "AitherZeal Sovereign Pool (Load-Balanced)", description: "Load-balanced multi-node AitherZeal 35B GPU pool", priority: 5 },
  "superintelligence-1": { label: "Superintelligence 1 (Fast Local)", description: "Ultra-low-latency sovereign local chat model", priority: 6 }
});
const DEFAULT_CHAT_MODELS = Object.freeze(["aither-auto", "aitherzeal-35b", "superintelligence-1"]);
const BLOCKED_MODEL_RE = /(embed|abliterated|nano-73m|whisper|tts|-5090\b|-dgx\b|-8065s\b|-ptq1\b|-q8\b|-v2\b|-v2-|-mote\b|:metaskills\b|aither-zeal-|aitherapex|deepseek-v4(?:\.\d+)?-flash-pool)/i;
const CHAT_EDGE_TIMEOUT_MS = 95000;

function normalizeCuratedChatModels(rawList) {
  const seen = new Map();
  const list = Array.isArray(rawList) ? rawList : [];
  for (const item of list) {
    const id = (typeof item === "string" ? item : String(item?.id || item?.name || "")).trim();
    if (!id) continue;
    if (BLOCKED_MODEL_RE.test(id)) continue;
    const key = id.toLowerCase();
    const meta = CURATED_CHAT_META[key];
    const online = typeof item === "object" && item !== null && item.online !== undefined ? Boolean(item.online) : true;
    if (!online && key !== "aither-auto") continue;
    if (seen.has(key)) continue;
    seen.set(key, {
      id: meta ? key : id,
      label: (typeof item === "object" && item?.label) ? String(item.label) : (meta ? meta.label : id),
      description: (typeof item === "object" && item?.description) ? String(item.description) : (meta ? meta.description : "Sovereign chat model"),
      online
    });
  }
  if (!seen.has("aither-auto")) {
    seen.set("aither-auto", {
      id: "aither-auto",
      label: CURATED_CHAT_META["aither-auto"].label,
      description: CURATED_CHAT_META["aither-auto"].description,
      online: true
    });
  }
  if (seen.size === 1) {
    for (const defId of DEFAULT_CHAT_MODELS) {
      if (!seen.has(defId)) {
        const meta = CURATED_CHAT_META[defId];
        seen.set(defId, { id: defId, label: meta.label, description: meta.description, online: true });
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => {
    const pa = CURATED_CHAT_META[a.id]?.priority ?? 99;
    const pb = CURATED_CHAT_META[b.id]?.priority ?? 99;
    return pa !== pb ? pa - pb : a.id.localeCompare(b.id);
  });
}

const chatServiceTablesReady = new WeakSet();

async function ensureChatServiceTables(db) {
  if (!db || chatServiceTablesReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_chat_keys (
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
    `CREATE INDEX IF NOT EXISTS idx_ws_chat_keys_scope ON workspace_chat_keys(scope, user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_chat_keys_hash ON workspace_chat_keys(key_hash)`
  ];
  for (const sql of stmts) await db.prepare(sql).run();
  chatServiceTablesReady.add(db);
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

function formatKeyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    scope: row.scope,
    tenant_id: row.tenant_id,
    name: row.name || "AitherChat API Key",
    key_prefix: row.key_prefix,
    created_at: row.created_at,
    last_used_at: row.last_used_at || null,
    revoked_at: row.revoked_at || null
  };
}

async function resolveChatApiKey(req, env) {
  const raw = extractBearer(req);
  if (!raw || !raw.startsWith("awch_")) return null;
  await ensureChatServiceTables(env.DB);
  const hash = await sha256Hex(raw);
  const row = await env.DB.prepare("SELECT * FROM workspace_chat_keys WHERE key_hash = ?").bind(hash).first();
  if (!row || row.revoked_at) {
    return { ok: false, status: 401, code: "invalid_chat_key", message: "Invalid or revoked AitherChat API key" };
  }
  try {
    await env.DB.prepare("UPDATE workspace_chat_keys SET last_used_at = ? WHERE id = ?").bind(nowIso(), row.id).run();
  } catch { /* non-fatal */ }
  return {
    ok: true,
    keyRow: row,
    user: { id: String(row.user_id), login: `chat-key:${row.id}` },
    scope: String(row.scope),
    tenantId: String(row.tenant_id)
  };
}

async function resolveChatCaller(req, env, deps, requestedScope) {
  let normScope = String(requestedScope || "").trim();
  if (/^[swph]\//.test(normScope)) normScope = "space:" + normScope.slice(2);
  const keyAuth = await resolveChatApiKey(req, env);
  if (keyAuth) {
    if (!keyAuth.ok) return keyAuth;
    return { ok: true, viaKey: true, user: keyAuth.user, scope: keyAuth.scope, tenantId: keyAuth.tenantId, keyRow: keyAuth.keyRow };
  }
  const user = await resolveWorkspaceUser(req, env, deps);
  if (!user) return { ok: false, status: 401, code: "auth_required", message: "Sign in or provide a valid awch_* Bearer key to use AitherChat" };
  if (csrfViolation(req, deps)) return { ok: false, status: 403, code: "csrf_required", message: "Missing X-OpenAW-CSRF header" };
  const sc = await resolveScope(env, user, normScope || "personal");
  if (!sc.ok) return sc;
  return { ok: true, viaKey: false, user, scope: sc.scope, tenantId: deriveTenantId(sc.scope, user) };
}

async function fetchEdgeModels(env, caller) {
  if (!edgeConfigured(env)) {
    const curated = normalizeCuratedChatModels(DEFAULT_CHAT_MODELS);
    return { models: curated, default_model: curated[0].id, upstream_live: false };
  }
  try {
    const res = await callEdge(env, caller.user, {
      method: "GET",
      path: "/api/llm/models",
      caps: ["llm"],
      scope: caller.scope,
      tenantId: caller.tenantId,
      timeoutMs: 8000
    });
    if (res.status === 200 && res.data) {
      const raw = Array.isArray(res.data.models) && res.data.models.length
        ? res.data.models
        : (Array.isArray(res.data.data) ? res.data.data : []);
      const curated = normalizeCuratedChatModels(raw);
      const rawDef = String(res.data.default_model || "").trim().toLowerCase();
      const defModel = curated.some((m) => m.id === rawDef) ? rawDef : curated[0].id;
      return {
        models: curated,
        default_model: defModel,
        upstream_live: res.data.upstream_live !== false
      };
    }
  } catch { /* fallback cleanly */ }
  const curated = normalizeCuratedChatModels(DEFAULT_CHAT_MODELS);
  return { models: curated, default_model: curated[0].id, upstream_live: false };
}

/**
 * Compose optional Nexus RAG + Sense affect prompt blocks and enrich messages.
 */
async function enrichChatMessages(env, caller, messages, { useNexusRag = false, nexusCollection = "", useSense = false } = {}) {
  const extraSystem = [];
  let citations = [];
  let senseApplied = false;

  if (useSense && env.DB) {
    try {
      const block = await buildSensePromptBlock(env.DB, caller.scope, caller.user.id, "default");
      if (block.prompt) {
        extraSystem.push(block.prompt);
        senseApplied = true;
      }
    } catch { /* graceful */ }
  }

  if (useNexusRag && edgeConfigured(env)) {
    const lastUser = [...messages].reverse().find((m) => m && m.role === "user" && String(m.content || "").trim());
    if (lastUser) {
      try {
        const ragBody = { query: String(lastUser.content).slice(0, 1200), limit: 5, max_chars: 4000 };
        const cleanCol = String(nexusCollection || "").trim().toLowerCase();
        if (cleanCol && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(cleanCol)) ragBody.collection = cleanCol;
        const ragRes = await callEdge(env, caller.user, {
          method: "POST",
          path: "/api/nexus/rag",
          caps: ["nexus"],
          scope: caller.scope,
          tenantId: caller.tenantId,
          timeoutMs: 15000,
          body: ragBody
        });
        if (ragRes.status === 200 && ragRes.data && String(ragRes.data.context || "").trim()) {
          citations = Array.isArray(ragRes.data.citations) ? ragRes.data.citations : [];
          extraSystem.push(
            `Use the following retrieved AitherNexus knowledge context when answering (cite sources as [1], [2], etc. when used):\n${String(ragRes.data.context).trim()}`
          );
        }
      } catch {
        citations = [];
      }
    }
  }

  const out = messages.map((m) => ({ role: String(m.role || "user"), content: String(m.content || "") }));
  if (extraSystem.length) {
    const prefix = extraSystem.join("\n\n");
    if (out.length && out[0].role === "system") {
      out[0] = { role: "system", content: `${out[0].content}\n\n${prefix}` };
    } else {
      out.unshift({ role: "system", content: prefix });
    }
  }
  return { messages: out, citations, senseApplied };
}

function isChatServicePath(p) {
  return p === "/api/chat" || p.startsWith("/api/chat/");
}

async function handleChatServiceRoute(req, env, ctx, url, deps) {
  const p = url.pathname.replace(/\/+$/, "");
  if (!isChatServicePath(p)) return null;
  const { json, errorResponse, readJson, appOrigin } = deps;
  const origin = typeof appOrigin === "function" ? appOrigin(req, env) : url.origin;
  const m = req.method;

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "AitherChat database unavailable");
  await ensureChatServiceTables(env.DB);

  // ── 1. Streamable HTTP MCP: /api/chat/mcp ────────────────────────────────
  if (p === "/api/chat/mcp") {
    if (m === "GET" || m === "HEAD") {
      return json({
        ok: true,
        protocol: "mcp",
        transport: "streamable-http",
        server: "openaw-aitherchat",
        tools: CHAT_SERVICE_MCP_TOOLS.map((t) => t.name)
      });
    }
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST for MCP JSON-RPC");
    const caller = await resolveChatCaller(req, env, deps, url.searchParams.get("scope"));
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
        serverInfo: { name: "openaw-aitherchat", version: "1.0.0" }
      });
    }
    if (method === "notifications/initialized" || method === "ping") return rpcOk({});
    if (method === "tools/list") return rpcOk({ tools: CHAT_SERVICE_MCP_TOOLS });
    if (method === "tools/call") {
      const toolName = String(params?.name || "").trim();
      const args = params?.arguments || {};
      try {
        const res = await executeChatServiceTool(toolName, args, env, caller);
        if (res === null) return rpcErr(-32601, `Unknown AitherChat MCP tool: ${toolName}`);
        return rpcOk({ content: [{ type: "text", text: JSON.stringify(res) }] });
      } catch (err) {
        return rpcOk({ isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, error: err?.message || "AitherChat tool failed" }) }] });
      }
    }
    return rpcErr(-32601, `Unsupported MCP method: ${method}`);
  }

  // ── 2. Config & Models ───────────────────────────────────────────────────
  if (p === "/api/chat/config") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const caller = await resolveChatCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const edge = edgeBase(env);
    const modelInfo = await fetchEdgeModels(env, caller);
    const keyRow = caller.scope === "personal"
      ? await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_chat_keys WHERE scope = 'personal' AND user_id = ? AND revoked_at IS NULL").bind(String(caller.user.id)).first()
      : await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_chat_keys WHERE scope = ? AND revoked_at IS NULL").bind(caller.scope).first();
    const base = origin.replace(/\/+$/, "");
    return json({
      ok: true,
      edge_configured: edgeConfigured(env),
      edge_host: edge ? edge.host : null,
      scope: caller.scope,
      tenant_id: caller.tenantId,
      models: modelInfo.models,
      default_model: modelInfo.default_model,
      upstream_live: modelInfo.upstream_live,
      api_keys_count: Number(keyRow?.n || 0),
      openai_base_url: `${base}/api/chat/v1`,
      mcp_url: `${base}/api/chat/mcp`
    });
  }

  if (p === "/api/chat/models" || p === "/api/chat/v1/models") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const caller = await resolveChatCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const info = await fetchEdgeModels(env, caller);
    const nowSec = Math.floor(Date.now() / 1000);
    return json({
      ok: true,
      object: "list",
      default_model: info.default_model,
      upstream_live: info.upstream_live,
      models: info.models,
      data: info.models.map((item) => ({
        id: item.id,
        label: item.label,
        description: item.description,
        online: item.online,
        object: "model",
        created: nowSec,
        owned_by: "aitherium-sovereign"
      }))
    });
  }

  // ── 3. Self-serve Scoped API Keys: /api/chat/keys ────────────────────────
  if (p === "/api/chat/keys") {
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage AitherChat API keys");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    if (m === "GET" || m === "HEAD") {
      const sc = await resolveScope(env, user, url.searchParams.get("scope"));
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const tenantId = deriveTenantId(sc.scope, user);
      const stmt = sc.kind === "personal"
        ? env.DB.prepare("SELECT * FROM workspace_chat_keys WHERE scope = 'personal' AND user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50").bind(String(user.id))
        : env.DB.prepare("SELECT * FROM workspace_chat_keys WHERE scope = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50").bind(sc.scope);
      const { results } = await stmt.all();
      return json({ ok: true, scope: sc.scope, tenant_id: tenantId, keys: (results || []).map(formatKeyRow) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const sc = await resolveScope(env, user, body?.scope);
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const tenantId = deriveTenantId(sc.scope, user);
      const name = String(body?.name || "").trim().slice(0, 80) || "AitherChat API Key";
      const rawToken = `awch_${randomHex(24)}`;
      const keyHash = await sha256Hex(rawToken);
      const keyPrefix = rawToken.slice(0, 12);
      const id = newId("chk");
      const ts = nowIso();
      await env.DB.prepare(
        "INSERT INTO workspace_chat_keys (id, user_id, scope, tenant_id, name, key_prefix, key_hash, created_at) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(id, String(user.id), sc.scope, tenantId, name, keyPrefix, keyHash, ts).run();
      const created = await env.DB.prepare("SELECT * FROM workspace_chat_keys WHERE id = ?").bind(id).first();
      const base = origin.replace(/\/+$/, "");
      return json({
        ok: true,
        key: formatKeyRow(created),
        token: rawToken,
        openai_base_url: `${base}/api/chat/v1`,
        mcp_url: `${base}/api/chat/mcp`
      }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const keyDel = /^\/api\/chat\/keys\/([^/]+)$/.exec(p);
  if (keyDel) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE");
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to revoke AitherChat API keys");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    let id;
    try {
      id = decodeURIComponent(keyDel[1]);
    } catch {
      return errorResponse(400, "invalid_id", "Malformed key ID");
    }
    if (!ID_RE.test(id)) return errorResponse(404, "not_found", "Key not found");
    const row = await env.DB.prepare("SELECT * FROM workspace_chat_keys WHERE id = ?").bind(id).first();
    if (!row || !(await canAccessScopedRow(env, user, row))) return errorResponse(404, "not_found", "Key not found");
    await env.DB.prepare("UPDATE workspace_chat_keys SET revoked_at = ? WHERE id = ?").bind(nowIso(), id).run();
    return json({ ok: true, id, revoked: true });
  }

  // ── 4. OpenAI-Compatible Chat Completions: POST /api/chat/v1/chat/completions ──
  if (p === "/api/chat/v1/chat/completions") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const caller = await resolveChatCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    if (!edgeConfigured(env)) return errorResponse(503, "edge_not_configured", "AitherChat sovereign LLM edge is not configured");

    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    if (!rawMessages.length) return errorResponse(400, "invalid_messages", "messages array is required");
    const model = String(body?.model || DEFAULT_CHAT_MODELS[0]).trim().slice(0, 128);
    const maxTokens = Math.max(16, Math.min(4096, Number(body?.max_tokens || 1024)));
    const temperature = Number.isFinite(Number(body?.temperature)) ? Math.max(0, Math.min(2, Number(body.temperature))) : 0.7;
    const stream = body?.stream === true;

    const enriched = await enrichChatMessages(env, caller, rawMessages, {
      useNexusRag: body?.use_nexus_rag === true,
      nexusCollection: body?.nexus_collection || "",
      useSense: body?.use_sense === true
    });

    const llmPayload = {
      model,
      messages: enriched.messages,
      max_tokens: maxTokens,
      temperature,
      stream
    };

    if (stream) {
      const edge = edgeBase(env);
      if (!edge) return errorResponse(503, "edge_not_configured", "AitherChat sovereign LLM edge is not configured");
      const nowSec = Math.floor(Date.now() / 1000);
      const ticket = await mintAwbeamSessionTicket({
        host: edge.host,
        sub: String(caller.user.id),
        login: String(caller.user.login || caller.user.id),
        scope: caller.scope,
        tenant_id: caller.tenantId,
        role: "user",
        caps: ["llm"],
        exp: nowSec + 300
      }, String(env.AWBEAM_EDGE_SIGNING_KEY || "").trim());
      let upstream;
      try {
        upstream = await fetch(`${edge.base}/api/llm/chat`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${ticket}`,
            "content-type": "application/json",
            accept: "text/event-stream",
            "user-agent": "openaw-worker/1.0"
          },
          body: JSON.stringify(llmPayload),
          signal: AbortSignal.timeout(CHAT_EDGE_TIMEOUT_MS)
        });
      } catch {
        return errorResponse(502, "edge_unavailable", "AitherChat sovereign edge could not be reached");
      }
      if (!upstream.ok || !upstream.body) {
        if (upstream && upstream.body) {
          try { await upstream.body.cancel(); } catch {}
        }
        return errorResponse(502, "edge_unavailable", `AitherChat sovereign edge returned HTTP ${upstream.status}`);
      }
      const hdrs = new Headers({
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-store, no-transform",
        "x-accel-buffering": "no",
        "x-aither-scope": caller.scope,
        "x-aither-sense": enriched.senseApplied ? "1" : "0",
        "x-aither-citations": String(enriched.citations.length)
      });
      return new Response(upstream.body, { status: 200, headers: hdrs });
    }

    let edgeRes;
    try {
      edgeRes = await callEdge(env, caller.user, {
        method: "POST",
        path: "/api/llm/chat",
        caps: ["llm"],
        scope: caller.scope,
        tenantId: caller.tenantId,
        timeoutMs: CHAT_EDGE_TIMEOUT_MS,
        body: llmPayload
      });
    } catch (e) {
      if (e instanceof EdgeError) return errorResponse(e.status, e.code, e.message);
      throw e;
    }
    if (edgeRes.status !== 200 || !edgeRes.data) {
      return errorResponse(502, "edge_unavailable", edgeErrorText(edgeRes.data) || `AitherChat edge returned HTTP ${edgeRes.status}`);
    }
    const choice = Array.isArray(edgeRes.data.choices) ? edgeRes.data.choices[0] : null;
    const content = String(choice?.message?.content || choice?.text || edgeRes.data.reply || edgeRes.data.content || "").trim();
    if (!content) return errorResponse(502, "edge_unavailable", "AitherChat edge returned an empty completion");

    const nowSec = Math.floor(Date.now() / 1000);
    return json({
      id: String(edgeRes.data.id || `chatcmpl_${newId("ac")}`),
      object: "chat.completion",
      created: Number(edgeRes.data.created || nowSec),
      model: String(edgeRes.data.model || model),
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: String(choice?.finish_reason || "stop") }],
      usage: edgeRes.data.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      aither: {
        scope: caller.scope,
        tenant_id: caller.tenantId,
        citations: enriched.citations,
        sense_applied: enriched.senseApplied
      }
    });
  }

  // ── 5. Core-6 Suite Actions: POST /api/chat/suite (parity with DeskLink :47938) ──
  if (p === "/api/chat/suite") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const csrfErr = csrfViolation(req, url);
    if (csrfErr) return errorResponse(403, "csrf_failed", csrfErr);
    const body = await readJson(req).catch(() => ({}));
    const caller = await resolveChatCaller(req, env, deps, body?.scope || url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const action = String(body?.action || "").trim();
    if (!CORE6_SUITE_ACTIONS.includes(action)) {
      return errorResponse(400, "invalid_action", `Unsupported suite action. Valid actions: ${CORE6_SUITE_ACTIONS.join(", ")}`);
    }
    try {
      const result = await executeCore6SuiteAction(action, body?.payload || body || {}, env, caller);
      return json(result);
    } catch (err) {
      return errorResponse(502, "suite_action_failed", err?.message || "Core-6 suite action failed");
    }
  }

  return errorResponse(404, "not_found", "Unknown AitherChat endpoint");
}

// ── Core-6 Suite Bridge (12 canonical DESK_SUITE_ACTIONS) ───────────────────

const CORE6_SUITE_ACTIONS = Object.freeze([
  "suite.status",
  "aitherone.docs",
  "aitherone.create",
  "strata.list",
  "strata.upload",
  "nexus.search",
  "nexus.ingest",
  "lockbox.list",
  "relay.messages",
  "relay.send",
  "artcraft.status",
  "artcraft.generate"
]);

function scopeSlugFrom(scope) {
  const s = String(scope || "").trim();
  if (s.startsWith("space:")) return s.slice(6).toLowerCase();
  if (/^[swph]\//.test(s)) return s.slice(2).toLowerCase();
  if (s && s !== "personal") return s.toLowerCase();
  return "openaw";
}

async function resolveProjectByScope(db, scope) {
  const slug = scopeSlugFrom(scope);
  const row = await db.prepare("SELECT id, slug, name FROM projects WHERE LOWER(slug) = ? LIMIT 1").bind(slug).first().catch(() => null);
  return row || { id: "", slug, name: slug };
}

async function executeCore6SuiteAction(action, payload, env, caller) {
  const started = Date.now();
  const db = env.DB;
  const uid = String(caller.user.id);
  const scope = caller.scope || "personal";
  const proj = await resolveProjectByScope(db, scope);
  const p = (payload && typeof payload === "object") ? payload : {};

  if (action === "suite.status") {
    let edgeOk = false;
    if (edgeConfigured(env)) {
      try {
        const edge = edgeBase(env);
        const hr = await fetch(`${edge.base}/health`, { signal: AbortSignal.timeout(4000) });
        edgeOk = hr.ok;
      } catch {}
    }
    return {
      ok: true,
      action,
      source: "cloud",
      scope,
      workspace_slug: proj.slug,
      ms: Date.now() - started,
      services: {
        aitherone: { online: Boolean(db), detail: "Workspace Docs & AitherOne" },
        strata: { online: Boolean(db), detail: "AitherStrata Vault & Files" },
        nexus: { online: edgeOk, detail: edgeOk ? "os-edge Nexus RAG online" : "os-edge offline (local fallback)" },
        lockbox: { online: Boolean(db), detail: "Metadata-only Lockbox index" },
        relay: { online: Boolean(db), detail: "Workspace Relay & Messenger" },
        artcraft: { online: edgeOk, detail: edgeOk ? "ArtCraft / Iris / Studio online" : "Pair local PC for GPU renders" }
      }
    };
  }

  if (action === "aitherone.docs") {
    const limit = Math.max(1, Math.min(30, Number(p.limit || 12)));
    let docs = [];
    if (proj.id) {
      const r = await db.prepare(
        "SELECT id, slug, title, updated_at FROM workspace_docs WHERE project_id = ? ORDER BY updated_at DESC LIMIT ?"
      ).bind(proj.id, limit).all().catch(() => ({ results: [] }));
      docs = (r.results || []).map((d) => ({
        id: d.id,
        slug: d.slug || d.id,
        title: d.title || "Untitled doc",
        kind: "doc",
        updatedAt: d.updated_at || "",
        project: proj.slug
      }));
    }
    return { ok: true, action, scope, workspace_slug: proj.slug, count: docs.length, docs, ms: Date.now() - started };
  }

  if (action === "aitherone.create") {
    const title = String(p.title || "").trim().slice(0, 140);
    const content = String(p.content || p.body || p.markdown || "").trim().slice(0, 24000);
    if (!title) throw new Error("title is required");
    if (!proj.id) throw new Error(`Workspace '${proj.slug}' not found`);
    const docId = newId("doc");
    const slug = (title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "doc") + "-" + docId.slice(-4);
    const ts = nowIso();
    await db.prepare(
      "INSERT INTO workspace_docs (id, project_id, slug, title, content_md, author_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)"
    ).bind(docId, proj.id, slug, title, content || `# ${title}\n`, uid, ts, ts).run();
    return {
      ok: true,
      action,
      scope,
      workspace_slug: proj.slug,
      doc: { id: docId, slug, title, kind: "doc", updatedAt: ts, project: proj.slug },
      ms: Date.now() - started
    };
  }

  if (action === "strata.list") {
    const limit = Math.max(1, Math.min(50, Number(p.limit || 20)));
    const r = await db.prepare(
      "SELECT id, title, kind, size_bytes, created_at FROM workspace_os_vault WHERE (scope = ? OR user_id = ?) ORDER BY created_at DESC LIMIT ?"
    ).bind(scope, uid, limit).all().catch(() => ({ results: [] }));
    const items = (r.results || []).map((x) => ({
      id: x.id,
      name: x.title || x.id,
      kind: x.kind || "file",
      size_bytes: Number(x.size_bytes || 0),
      created_at: x.created_at || ""
    }));
    return { ok: true, action, scope, workspace_slug: proj.slug, count: items.length, items, ms: Date.now() - started };
  }

  if (action === "strata.upload") {
    const name = String(p.name || p.title || "").trim().slice(0, 140);
    const content = String(p.content || p.body || "").slice(0, 32000);
    if (!name) throw new Error("name is required");
    const vid = newId("vlt");
    const ts = nowIso();
    await db.prepare(
      "INSERT INTO workspace_os_vault (id, user_id, scope, title, kind, content, size_bytes, created_at) VALUES (?,?,?,?,?,?,?,?)"
    ).bind(vid, uid, scope, name, String(p.kind || "note").slice(0, 32), content, content.length, ts).run();
    return { ok: true, action, scope, workspace_slug: proj.slug, item: { id: vid, name, kind: p.kind || "note", size_bytes: content.length, created_at: ts }, ms: Date.now() - started };
  }

  if (action === "nexus.search") {
    const query = String(p.query || p.q || "").trim();
    if (!query) throw new Error("query is required");
    const limit = Math.max(1, Math.min(12, Number(p.limit || 5)));
    if (edgeConfigured(env)) {
      try {
        const res = await callEdge(env, caller.user, {
          method: "POST",
          path: "/api/nexus/rag",
          caps: ["nexus"],
          scope,
          tenantId: caller.tenantId,
          timeoutMs: 12000,
          body: { query, limit, max_chars: 3000 }
        });
        if (res.status === 200 && res.data) {
          return {
            ok: true,
            action,
            scope,
            workspace_slug: proj.slug,
            source: "os-edge-nexus",
            citations: Array.isArray(res.data.citations) ? res.data.citations : [],
            context: String(res.data.context || "").slice(0, 3000),
            ms: Date.now() - started
          };
        }
      } catch {}
    }
    // Graceful D1 workspace docs fallback when os-edge Nexus has no hits or is offline
    const like = `%${query.slice(0, 80)}%`;
    const r = proj.id
      ? await db.prepare("SELECT id, slug, title, substr(content_md, 1, 240) AS snippet FROM workspace_docs WHERE project_id = ? AND (title LIKE ? OR content_md LIKE ?) LIMIT ?").bind(proj.id, like, like, limit).all().catch(() => ({ results: [] }))
      : { results: [] };
    return {
      ok: true,
      action,
      scope,
      workspace_slug: proj.slug,
      source: "workspace-docs",
      citations: (r.results || []).map((d, i) => ({ index: i + 1, doc_id: d.id, title: d.title, snippet: d.snippet || "" })),
      ms: Date.now() - started
    };
  }

  if (action === "nexus.ingest") {
    const title = String(p.title || "").trim().slice(0, 140) || "Chat Note";
    const content = String(p.content || p.text || "").trim().slice(0, 16000);
    if (!content) throw new Error("content is required");
    if (edgeConfigured(env)) {
      try {
        const res = await callEdge(env, caller.user, {
          method: "POST",
          path: "/api/nexus/ingest",
          caps: ["nexus"],
          scope,
          tenantId: caller.tenantId,
          timeoutMs: 12000,
          body: { title, content, collection: String(p.collection || proj.slug || "default") }
        });
        if (res.status === 200) {
          return { ok: true, action, scope, workspace_slug: proj.slug, source: "os-edge-nexus", ingested: true, title, ms: Date.now() - started };
        }
      } catch {}
    }
    const vid = newId("vlt");
    const ts = nowIso();
    await db.prepare(
      "INSERT INTO workspace_os_vault (id, user_id, scope, title, kind, content, size_bytes, created_at) VALUES (?,?,?,?,?,?,?,?)"
    ).bind(vid, uid, scope, title, "nexus_note", content, content.length, ts).run();
    return { ok: true, action, scope, workspace_slug: proj.slug, source: "workspace-vault", ingested: true, id: vid, title, ms: Date.now() - started };
  }

  if (action === "lockbox.list") {
    // SECURITY INVARIANT: STRICTLY METADATA-ONLY — never project secret values or raw content
    const r = await db.prepare(
      "SELECT id, title, kind, created_at FROM workspace_os_vault WHERE (scope = ? OR user_id = ?) ORDER BY created_at DESC LIMIT 40"
    ).bind(scope, uid).all().catch(() => ({ results: [] }));
    const keys = (r.results || []).map((row) => ({
      id: String(row.id || ""),
      name: String(row.title || "Untitled item"),
      kind: String(row.kind || "secret"),
      created_at: String(row.created_at || "")
    }));
    return { ok: true, action, scope, workspace_slug: proj.slug, metadata_only: true, count: keys.length, items: keys, ms: Date.now() - started };
  }

  if (action === "relay.messages") {
    const limit = Math.max(1, Math.min(30, Number(p.limit || 12)));
    let messages = [];
    if (proj.id) {
      const r = await db.prepare(
        "SELECT p.id, p.title, substr(p.body, 1, 280) AS body, p.created_at, u.login AS author FROM posts p LEFT JOIN users u ON u.id = p.author_id WHERE p.project_id = ? ORDER BY p.created_at DESC LIMIT ?"
      ).bind(proj.id, limit).all().catch(() => ({ results: [] }));
      messages = (r.results || []).map((m) => ({
        id: m.id,
        author: m.author || "member",
        title: m.title || "",
        body: m.body || "",
        created_at: m.created_at || ""
      }));
    }
    return { ok: true, action, scope, workspace_slug: proj.slug, count: messages.length, messages, ms: Date.now() - started };
  }

  if (action === "relay.send") {
    const text = String(p.text || p.body || p.message || "").trim().slice(0, 3000);
    if (!text) throw new Error("text is required");
    if (!proj.id) throw new Error(`Workspace '${proj.slug}' not found`);
    const chSlug = String(p.channel || "general").replace(/^#/, "").trim().toLowerCase() || "general";
    const ch = await db.prepare(
      "SELECT id, slug FROM channels WHERE project_id = ? AND LOWER(slug) = ? LIMIT 1"
    ).bind(proj.id, chSlug).first().catch(() => null)
      || await db.prepare("SELECT id, slug FROM channels WHERE project_id = ? LIMIT 1").bind(proj.id).first().catch(() => null);
    if (!ch || !ch.id) throw new Error(`No channel found in workspace '${proj.slug}'`);
    const postId = newId("p");
    const ts = nowIso();
    await db.prepare(
      "INSERT INTO posts (id, project_id, channel_id, author_id, title, body, kind, created_at) VALUES (?,?,?,?,?,?,?,?)"
    ).bind(postId, proj.id, ch.id, uid, String(p.title || text.slice(0, 80)), text, "update", ts).run();
    return { ok: true, action, scope, workspace_slug: proj.slug, channel: ch.slug, id: postId, sent: true, ms: Date.now() - started };
  }

  if (action === "artcraft.status") {
    let edgeOk = false;
    if (edgeConfigured(env)) {
      try {
        const edge = edgeBase(env);
        const hr = await fetch(`${edge.base}/health`, { signal: AbortSignal.timeout(4000) });
        edgeOk = hr.ok;
      } catch {}
    }
    return {
      ok: true,
      action,
      scope,
      workspace_slug: proj.slug,
      engines: {
        iris: edgeOk ? "online" : "standby",
        sana_sprint_trt: edgeOk ? "online" : "standby",
        eusyra_studio: edgeOk ? "online" : "standby",
        darkmatter: edgeOk ? "online" : "standby"
      },
      studio_url: `https://studio.aitherium.com/studio?mode=media&workspace=${encodeURIComponent(proj.slug)}`,
      ms: Date.now() - started
    };
  }

  if (action === "artcraft.generate") {
    const prompt = String(p.prompt || "").trim().slice(0, 1000);
    if (!prompt) throw new Error("prompt is required");
    const kind = String(p.kind || "image").toLowerCase();
    const launchUrl = `https://studio.aitherium.com/studio?mode=media&workspace=${encodeURIComponent(proj.slug)}&prompt=${encodeURIComponent(prompt)}`;
    return {
      ok: true,
      action,
      scope,
      workspace_slug: proj.slug,
      kind,
      prompt,
      status: "staged",
      studio_url: launchUrl,
      message: "Prompt staged for ArtCraft / AitherStudio.",
      ms: Date.now() - started
    };
  }

  throw new Error(`Unsupported suite action: ${action}`);
}

// ── MCP Tools ────────────────────────────────────────────────────────────────

const CHAT_SERVICE_MCP_TOOLS = [
  {
    name: "chat_list_models",
    description: "List live sovereign local-GPU models available through AitherChat.",
    inputSchema: { type: "object", properties: { scope: { type: "string" } } }
  },
  {
    name: "chat_complete",
    description: "Run a sovereign AitherChat completion with optional AitherNexus RAG and AitherSense affect grounding.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        scope: { type: "string" },
        model: { type: "string" },
        prompt: { type: "string" },
        system: { type: "string" },
        use_nexus_rag: { type: "boolean" },
        nexus_collection: { type: "string" },
        use_sense: { type: "boolean" }
      }
    }
  },
  { name: "suite_status", description: "Check live health of all 6 Core-6 Suite surfaces (AitherOne, Strata, Nexus, Lockbox, Relay, ArtCraft).", inputSchema: { type: "object", properties: { scope: { type: "string" } } } },
  { name: "aitherone_docs", description: "List AitherOne workspace documents.", inputSchema: { type: "object", properties: { scope: { type: "string" }, limit: { type: "number" } } } },
  { name: "aitherone_create", description: "Create a new AitherOne document in the active workspace.", inputSchema: { type: "object", required: ["title"], properties: { scope: { type: "string" }, title: { type: "string" }, content: { type: "string" } } } },
  { name: "strata_list", description: "List files and notes in AitherStrata workspace storage.", inputSchema: { type: "object", properties: { scope: { type: "string" }, limit: { type: "number" } } } },
  { name: "strata_upload", description: "Save a file or note into AitherStrata workspace storage.", inputSchema: { type: "object", required: ["name"], properties: { scope: { type: "string" }, name: { type: "string" }, content: { type: "string" }, kind: { type: "string" } } } },
  { name: "nexus_search", description: "Semantic search across AitherNexus workspace knowledge base.", inputSchema: { type: "object", required: ["query"], properties: { scope: { type: "string" }, query: { type: "string" }, limit: { type: "number" } } } },
  { name: "nexus_ingest", description: "Ingest a note or document into AitherNexus.", inputSchema: { type: "object", required: ["content"], properties: { scope: { type: "string" }, title: { type: "string" }, content: { type: "string" }, collection: { type: "string" } } } },
  { name: "lockbox_list", description: "List AitherLockbox vault entries (strictly metadata-only; never returns secret values).", inputSchema: { type: "object", properties: { scope: { type: "string" } } } },
  { name: "relay_messages", description: "Read recent messages from the workspace Relay / Messenger feed.", inputSchema: { type: "object", properties: { scope: { type: "string" }, limit: { type: "number" } } } },
  { name: "relay_send", description: "Send a message to a workspace Relay / Messenger channel.", inputSchema: { type: "object", required: ["text"], properties: { scope: { type: "string" }, channel: { type: "string" }, text: { type: "string" } } } },
  { name: "artcraft_status", description: "Check live ArtCraft / Iris / Sana / Eusyra / DarkMatter engine status.", inputSchema: { type: "object", properties: { scope: { type: "string" } } } },
  { name: "artcraft_generate", description: "Stage a media generation prompt for ArtCraft / AitherStudio.", inputSchema: { type: "object", required: ["prompt"], properties: { scope: { type: "string" }, prompt: { type: "string" }, kind: { type: "string" } } } }
];

const SUITE_TOOL_TO_ACTION = Object.freeze({
  suite_status: "suite.status",
  aitherone_docs: "aitherone.docs",
  aitherone_create: "aitherone.create",
  strata_list: "strata.list",
  strata_upload: "strata.upload",
  nexus_search: "nexus.search",
  nexus_ingest: "nexus.ingest",
  lockbox_list: "lockbox.list",
  relay_messages: "relay.messages",
  relay_send: "relay.send",
  artcraft_status: "artcraft.status",
  artcraft_generate: "artcraft.generate"
});

async function executeChatServiceTool(name, args, env, caller) {
  if (SUITE_TOOL_TO_ACTION[name]) {
    return executeCore6SuiteAction(SUITE_TOOL_TO_ACTION[name], args || {}, env, caller);
  }
  if (name === "chat_list_models") {
    const info = await fetchEdgeModels(env, caller);
    return { ok: true, ...info };
  }
  if (name === "chat_complete") {
    const prompt = String(args?.prompt || "").trim();
    if (!prompt) throw new Error("prompt is required");
    const msgs = [];
    if (args?.system) msgs.push({ role: "system", content: String(args.system) });
    msgs.push({ role: "user", content: prompt });
    const enriched = await enrichChatMessages(env, caller, msgs, {
      useNexusRag: args?.use_nexus_rag === true,
      nexusCollection: args?.nexus_collection || "",
      useSense: args?.use_sense === true
    });
    const res = await callEdge(env, caller.user, {
      method: "POST",
      path: "/api/llm/chat",
      caps: ["llm"],
      scope: caller.scope,
      tenantId: caller.tenantId,
      timeoutMs: CHAT_EDGE_TIMEOUT_MS,
      body: { model: String(args?.model || DEFAULT_CHAT_MODELS[0]), messages: enriched.messages, max_tokens: 1024, temperature: 0.7, stream: false }
    });
    if (res.status !== 200) throw new Error(edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
    const content = String(res.data?.choices?.[0]?.message?.content || res.data?.reply || "").trim();
    return { ok: true, model: String(res.data?.model || DEFAULT_CHAT_MODELS[0]), content, citations: enriched.citations, sense_applied: enriched.senseApplied };
  }
  return null;
}

async function handleChatServiceMcpTool(name, args, { env, user, ToolError }) {
  if (!CHAT_SERVICE_MCP_TOOLS.some((t) => t.name === name)) return null;
  if (!user) throw new ToolError("Sign in to use AitherChat MCP tools");
  if (!env || !env.DB) throw new ToolError("AitherChat database unavailable");
  const sc = await resolveScope(env, user, args?.scope);
  if (!sc.ok) throw new ToolError(sc.message);
  const caller = { user, scope: sc.scope, tenantId: deriveTenantId(sc.scope, user) };
  try {
    return await executeChatServiceTool(name, args, env, caller);
  } catch (e) {
    throw new ToolError(e?.message || "AitherChat tool failed");
  }
}

const CHAT_SERVICE_OPENAPI_PATHS = {
  "/api/chat/config": { get: { summary: "AitherChat service config, sovereign model list, OpenAI base URL & MCP URL" } },
  "/api/chat/models": { get: { summary: "List available sovereign local-GPU models" } },
  "/api/chat/v1/models": { get: { summary: "OpenAI-compatible model list" } },
  "/api/chat/v1/chat/completions": { post: { summary: "OpenAI-compatible sovereign chat completions (supports Bearer awch_* keys, SSE stream, Nexus RAG & Sense)" } },
  "/api/chat/keys": {
    get: { summary: "List active scoped AitherChat API keys (metadata only)" },
    post: { summary: "Mint a scoped awch_* AitherChat API key (plaintext returned once)" }
  },
  "/api/chat/keys/{id}": { delete: { summary: "Revoke a scoped AitherChat API key" } },
  "/api/chat/mcp": {
    get: { summary: "AitherChat Streamable HTTP MCP server info" },
    post: { summary: "AitherChat Streamable HTTP MCP JSON-RPC 2.0 endpoint (accepts Bearer awch_* keys)" }
  }
};

export {
  ensureChatServiceTables,
  DEFAULT_CHAT_MODELS,
  enrichChatMessages,
  isChatServicePath,
  handleChatServiceRoute,
  CHAT_SERVICE_MCP_TOOLS,
  handleChatServiceMcpTool,
  CHAT_SERVICE_OPENAPI_PATHS
};

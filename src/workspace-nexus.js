// src/workspace-nexus.js — AitherNexus as a Service (Scoped Knowledge Base, RAG, Self-Serve API Keys & MCP)
// Fail-closed multi-tenant proxy over os-edge (/api/nexus/*), strictly deriving tenant_id server-side
// (never trusting client tenant_id), with SHA-256 hashed awnx_* API keys and Streamable HTTP MCP.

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

const COLLECTION_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const DOC_ID_RE = /^[A-Za-z0-9_.-]{1,128}$/;
const ID_RE = /^[a-z]+_[a-f0-9]{8,40}$/;
const MAX_INGEST_BYTES = 512 * 1024;
const MAX_TITLE_LEN = 240;
const NEXUS_EDGE_TIMEOUT_MS = 30000;

const nexusTablesReady = new WeakSet();

async function ensureNexusTables(db) {
  if (!db || nexusTablesReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_nexus_keys (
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
    `CREATE INDEX IF NOT EXISTS idx_ws_nexus_keys_scope ON workspace_nexus_keys(scope, user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_nexus_keys_hash ON workspace_nexus_keys(key_hash)`
  ];
  for (const sql of stmts) await db.prepare(sql).run();
  nexusTablesReady.add(db);
}

function deriveTenantId(scope, user) {
  const s = String(scope || "personal").trim();
  if (s === "personal") return `user:${String(user.id)}`;
  if (s.startsWith("space:")) return s;
  return `user:${String(user.id)}`;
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

function normalizeCollection(raw, allowEmpty = false) {
  const s = String(raw == null ? "" : raw).trim().toLowerCase();
  if (!s) return allowEmpty ? "" : "default";
  if (!COLLECTION_RE.test(s)) return null;
  return s;
}

function formatKeyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    scope: row.scope,
    tenant_id: row.tenant_id,
    name: row.name || "Untitled key",
    key_prefix: row.key_prefix,
    created_at: row.created_at,
    last_used_at: row.last_used_at || null,
    revoked_at: row.revoked_at || null
  };
}

function extractBearer(req) {
  const auth = String(req.headers.get("authorization") || "").trim();
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  return m ? m[1].trim() : "";
}

/**
 * Resolve an `awnx_*` scoped Nexus API key.
 * Returns null if Authorization is not an awnx_ key;
 * returns { ok: false, status: 401, code, message } if invalid/revoked;
 * returns { ok: true, keyRow, user, scope, tenantId } if active.
 */
async function resolveNexusApiKey(req, env) {
  const raw = extractBearer(req);
  if (!raw || !raw.startsWith("awnx_")) return null;
  await ensureNexusTables(env.DB);
  const hash = await sha256Hex(raw);
  const row = await env.DB.prepare(
    "SELECT * FROM workspace_nexus_keys WHERE key_hash = ?"
  ).bind(hash).first();
  if (!row || row.revoked_at) {
    return { ok: false, status: 401, code: "invalid_nexus_key", message: "Invalid or revoked AitherNexus API key" };
  }
  try {
    await env.DB.prepare("UPDATE workspace_nexus_keys SET last_used_at = ? WHERE id = ?")
      .bind(nowIso(), row.id).run();
  } catch {
    /* non-fatal */
  }
  return {
    ok: true,
    keyRow: row,
    user: { id: String(row.user_id), login: `nexus-key:${row.id}` },
    scope: String(row.scope),
    tenantId: String(row.tenant_id)
  };
}

/**
 * Resolve caller for data/MCP routes: accepts `awnx_*` key (strictly locked to key's scope/tenant_id)
 * OR normal openAW session/PAT (with CSRF check on cookie mutations and resolveScope membership check).
 */
async function resolveNexusCaller(req, env, deps, requestedScope) {
  const keyAuth = await resolveNexusApiKey(req, env);
  if (keyAuth) {
    if (!keyAuth.ok) return keyAuth;
    return {
      ok: true,
      viaKey: true,
      user: keyAuth.user,
      scope: keyAuth.scope,
      tenantId: keyAuth.tenantId,
      keyRow: keyAuth.keyRow
    };
  }
  const user = await resolveWorkspaceUser(req, env, deps);
  if (!user) return { ok: false, status: 401, code: "auth_required", message: "Sign in or provide a valid awnx_* Bearer key to use AitherNexus" };
  if (csrfViolation(req, deps)) return { ok: false, status: 403, code: "csrf_required", message: "Missing X-OpenAW-CSRF header" };
  const sc = await resolveScope(env, user, requestedScope);
  if (!sc.ok) return sc;
  return {
    ok: true,
    viaKey: false,
    user,
    scope: sc.scope,
    tenantId: deriveTenantId(sc.scope, user)
  };
}

function edgeFail(e, errorResponse) {
  if (e instanceof EdgeError) return errorResponse(e.status, e.code, e.message);
  throw e;
}

async function edgeNexus(env, caller, { method = "POST", path, body }) {
  return callEdge(env, caller.user, {
    method,
    path,
    body,
    caps: ["nexus"],
    scope: caller.scope,
    tenantId: caller.tenantId,
    timeoutMs: NEXUS_EDGE_TIMEOUT_MS
  });
}

function isNexusPath(p) {
  return p === "/api/nexus" || p.startsWith("/api/nexus/");
}

async function handleNexusRoute(req, env, ctx, url, deps) {
  const p = url.pathname.replace(/\/+$/, "");
  if (!isNexusPath(p)) return null;
  const { json, errorResponse, readJson, appOrigin } = deps;
  const origin = typeof appOrigin === "function" ? appOrigin(req, env) : url.origin;
  const m = req.method;

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "AitherNexus database unavailable");
  await ensureNexusTables(env.DB);

  // ── 1. Streamable HTTP MCP endpoint: POST /api/nexus/mcp ─────────────────
  if (p === "/api/nexus/mcp") {
    if (m === "GET" || m === "HEAD") {
      return json({
        ok: true,
        protocol: "mcp",
        transport: "streamable-http",
        server: "openaw-aithernexus",
        tools: NEXUS_SCOPED_MCP_TOOLS.map((t) => t.name)
      });
    }
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST for MCP JSON-RPC");
    const caller = await resolveNexusCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);

    const rpc = await readJson(req);
    const id = rpc?.id ?? null;
    const method = String(rpc?.method || "").trim();
    const params = rpc?.params || {};

    const rpcOk = (result) => json({ jsonrpc: "2.0", id, result });
    const rpcErr = (code, message, httpStatus = 200) => json({ jsonrpc: "2.0", id, error: { code, message } }, httpStatus);

    if (method === "initialize") {
      return rpcOk({
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "openaw-aithernexus", version: "1.0.0" }
      });
    }
    if (method === "notifications/initialized" || method === "ping") {
      return rpcOk({});
    }
    if (method === "tools/list") {
      return rpcOk({ tools: NEXUS_SCOPED_MCP_TOOLS });
    }
    if (method === "tools/call") {
      const toolName = String(params?.name || "").trim();
      const args = params?.arguments || {};
      try {
        const result = await executeNexusTool(toolName, args, env, caller);
        if (result === null) return rpcErr(-32601, `Unknown Nexus MCP tool: ${toolName}`);
        return rpcOk({ content: [{ type: "text", text: JSON.stringify(result) }] });
      } catch (err) {
        const msg = err?.message || "AitherNexus tool call failed";
        return rpcOk({ isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, error: msg }) }] });
      }
    }
    return rpcErr(-32601, `Unsupported MCP method: ${method}`);
  }

  // ── 2. GET /api/nexus/config?scope= ──────────────────────────────────────
  if (p === "/api/nexus/config") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to use AitherNexus");
    const sc = await resolveScope(env, user, url.searchParams.get("scope"));
    if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
    const tenantId = deriveTenantId(sc.scope, user);
    const keyRow = sc.kind === "personal"
      ? await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_nexus_keys WHERE scope = 'personal' AND user_id = ? AND revoked_at IS NULL").bind(String(user.id)).first()
      : await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_nexus_keys WHERE scope = ? AND revoked_at IS NULL").bind(sc.scope).first();
    const edge = edgeBase(env);
    const configured = edgeConfigured(env);
    let collections = [];
    let edgeOnline = false;
    let embeddingModel = "aither-omni-embed";
    let embeddingDim = 1024;
    let embeddingLive = false;
    if (configured) {
      try {
        const [res, healthRes] = await Promise.all([
          edgeNexus(env, { user, scope: sc.scope, tenantId }, { method: "GET", path: "/api/nexus/collections" }),
          edgeNexus(env, { user, scope: sc.scope, tenantId }, { method: "GET", path: "/api/nexus/health" }).catch(() => null)
        ]);
        if (res.status === 200 && res.data && Array.isArray(res.data.collections)) {
          collections = res.data.collections;
          edgeOnline = true;
        }
        if (healthRes && healthRes.status === 200 && healthRes.data) {
          if (healthRes.data.embedding_model) embeddingModel = String(healthRes.data.embedding_model);
          if (healthRes.data.embedding_dim) embeddingDim = Number(healthRes.data.embedding_dim) || 1024;
          embeddingLive = Boolean(healthRes.data.embedding_live);
        }
      } catch {
        edgeOnline = false;
      }
    }
    return json({
      ok: true,
      edge_configured: configured,
      edge_online: edgeOnline,
      edge_host: edge ? edge.host : null,
      embedding_model: embeddingModel,
      embedding_dim: embeddingDim,
      embedding_live: embeddingLive,
      scope: sc.scope,
      tenant_id: tenantId,
      collections,
      api_keys_count: Number(keyRow?.n || 0),
      mcp_url: `${origin.replace(/\/+$/, "")}/api/nexus/mcp`,
      embeddings_url: `${origin.replace(/\/+$/, "")}/api/nexus/v1/embeddings`
    });
  }

  // ── 3. Self-serve Scoped API Keys: GET/POST /api/nexus/keys & DELETE /api/nexus/keys/:id ──
  if (p === "/api/nexus/keys") {
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage AitherNexus API keys");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");

    if (m === "GET" || m === "HEAD") {
      const sc = await resolveScope(env, user, url.searchParams.get("scope"));
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const tenantId = deriveTenantId(sc.scope, user);
      const stmt = sc.kind === "personal"
        ? env.DB.prepare("SELECT * FROM workspace_nexus_keys WHERE scope = 'personal' AND user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50").bind(String(user.id))
        : env.DB.prepare("SELECT * FROM workspace_nexus_keys WHERE scope = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50").bind(sc.scope);
      const { results } = await stmt.all();
      return json({
        ok: true,
        scope: sc.scope,
        tenant_id: tenantId,
        keys: (results || []).map(formatKeyRow)
      });
    }

    if (m === "POST") {
      const body = await readJson(req);
      const sc = await resolveScope(env, user, body?.scope);
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const tenantId = deriveTenantId(sc.scope, user);
      const name = String(body?.name || "").trim().slice(0, 80) || "Nexus API Key";
      const rawToken = `awnx_${randomHex(24)}`;
      const keyHash = await sha256Hex(rawToken);
      const keyPrefix = rawToken.slice(0, 12);
      const id = newId("nxk");
      const ts = nowIso();
      await env.DB.prepare(
        "INSERT INTO workspace_nexus_keys (id, user_id, scope, tenant_id, name, key_prefix, key_hash, created_at) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(id, String(user.id), sc.scope, tenantId, name, keyPrefix, keyHash, ts).run();
      const created = await env.DB.prepare("SELECT * FROM workspace_nexus_keys WHERE id = ?").bind(id).first();
      return json({
        ok: true,
        key: formatKeyRow(created),
        token: rawToken,
        mcp_url: `${origin.replace(/\/+$/, "")}/api/nexus/mcp`
      }, 201);
    }

    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const keyIdMatch = /^\/api\/nexus\/keys\/([^/]+)$/.exec(p);
  if (keyIdMatch) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE");
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to revoke AitherNexus API keys");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    const id = decodeURIComponent(keyIdMatch[1]);
    const row = ID_RE.test(id)
      ? await env.DB.prepare("SELECT * FROM workspace_nexus_keys WHERE id = ?").bind(id).first()
      : null;
    if (!row || !(await canAccessScopedRow(env, user, row))) {
      return errorResponse(404, "not_found", "API key not found");
    }
    await env.DB.prepare("UPDATE workspace_nexus_keys SET revoked_at = ? WHERE id = ?").bind(nowIso(), id).run();
    return json({ ok: true, revoked: true, id });
  }

  // ── 4. GET /api/nexus/collections ────────────────────────────────────────
  if (p === "/api/nexus/collections") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const caller = await resolveNexusCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    try {
      const res = await edgeNexus(env, caller, { method: "GET", path: "/api/nexus/collections" });
      if (res.status !== 200) return errorResponse(502, "edge_unavailable", edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
      return json({
        ok: true,
        scope: caller.scope,
        tenant_id: caller.tenantId,
        collections: Array.isArray(res.data.collections) ? res.data.collections : []
      });
    } catch (e) {
      return edgeFail(e, errorResponse);
    }
  }

  // ── 5. POST /api/nexus/ingest ────────────────────────────────────────────
  if (p === "/api/nexus/ingest") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const caller = await resolveNexusCaller(req, env, deps, body?.scope);
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const collection = normalizeCollection(body?.collection, false);
    if (!collection) return errorResponse(400, "invalid_collection", "collection must match [a-z0-9][a-z0-9_-]{0,47}");
    const content = String(body?.content || "");
    if (!content.trim()) return errorResponse(400, "invalid_content", "content is required");
    if (new TextEncoder().encode(content).byteLength > MAX_INGEST_BYTES) {
      return errorResponse(413, "too_large", "content exceeds 512KB limit");
    }
    const title = String(body?.title || "").trim().slice(0, MAX_TITLE_LEN) || "Untitled document";
    const sourceUrl = String(body?.source_url || "").trim().slice(0, 1024);
    const tags = Array.isArray(body?.tags)
      ? body.tags.map((t) => String(t || "").trim().slice(0, 40)).filter(Boolean).slice(0, 20)
      : [];
    const metadata = body?.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata : {};
    try {
      const res = await edgeNexus(env, caller, {
        method: "POST",
        path: "/api/nexus/ingest",
        body: { collection, title, content, source_url: sourceUrl, tags, metadata }
      });
      if (res.status !== 200 && res.status !== 201) {
        return errorResponse(res.status >= 400 && res.status < 500 ? res.status : 502, "ingest_failed", edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
      }
      return json({
        ok: true,
        scope: caller.scope,
        tenant_id: caller.tenantId,
        doc_id: res.data.doc_id,
        collection: res.data.collection || collection,
        chunks: Number(res.data.chunks || 1)
      }, 201);
    } catch (e) {
      return edgeFail(e, errorResponse);
    }
  }

  // ── 6. POST /api/nexus/search ────────────────────────────────────────────
  if (p === "/api/nexus/search") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const caller = await resolveNexusCaller(req, env, deps, body?.scope);
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const query = String(body?.query || "").trim();
    if (!query) return errorResponse(400, "invalid_query", "query is required");
    const collection = normalizeCollection(body?.collection, true);
    if (collection === null) return errorResponse(400, "invalid_collection", "collection must match [a-z0-9][a-z0-9_-]{0,47}");
    const limit = Math.max(1, Math.min(50, Number(body?.limit) || 10));
    try {
      const payload = { query, limit };
      if (collection) payload.collection = collection;
      const res = await edgeNexus(env, caller, { method: "POST", path: "/api/nexus/search", body: payload });
      if (res.status !== 200) return errorResponse(502, "edge_unavailable", edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
      return json({
        ok: true,
        scope: caller.scope,
        tenant_id: caller.tenantId,
        query,
        results: Array.isArray(res.data.results) ? res.data.results : []
      });
    } catch (e) {
      return edgeFail(e, errorResponse);
    }
  }

  // ── 7. POST /api/nexus/rag ───────────────────────────────────────────────
  if (p === "/api/nexus/rag") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const caller = await resolveNexusCaller(req, env, deps, body?.scope);
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const query = String(body?.query || "").trim();
    if (!query) return errorResponse(400, "invalid_query", "query is required");
    const collection = normalizeCollection(body?.collection, true);
    if (collection === null) return errorResponse(400, "invalid_collection", "collection must match [a-z0-9][a-z0-9_-]{0,47}");
    const limit = Math.max(1, Math.min(20, Number(body?.limit) || 5));
    const maxChars = Math.max(256, Math.min(24000, Number(body?.max_chars) || 4000));
    try {
      const payload = { query, limit, max_chars: maxChars };
      if (collection) payload.collection = collection;
      const res = await edgeNexus(env, caller, { method: "POST", path: "/api/nexus/rag", body: payload });
      if (res.status !== 200) return errorResponse(502, "edge_unavailable", edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
      return json({
        ok: true,
        scope: caller.scope,
        tenant_id: caller.tenantId,
        context: String(res.data.context || ""),
        citations: Array.isArray(res.data.citations) ? res.data.citations : []
      });
    } catch (e) {
      return edgeFail(e, errorResponse);
    }
  }

  // ── 8. DELETE /api/nexus/documents/:collection/:docId?scope= ─────────────
  const docDelMatch = /^\/api\/nexus\/documents\/([^/]+)\/([^/]+)$/.exec(p);
  if (docDelMatch) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE");
    const caller = await resolveNexusCaller(req, env, deps, url.searchParams.get("scope"));
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const collection = normalizeCollection(decodeURIComponent(docDelMatch[1]), false);
    const docId = decodeURIComponent(docDelMatch[2]);
    if (!collection) return errorResponse(400, "invalid_collection", "Invalid collection name");
    if (!DOC_ID_RE.test(docId)) return errorResponse(400, "invalid_doc_id", "Invalid document id");
    try {
      const res = await edgeNexus(env, caller, {
        method: "DELETE",
        path: `/api/nexus/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`
      });
      if (res.status === 404) return errorResponse(404, "not_found", "Document not found");
      if (res.status !== 200) return errorResponse(502, "edge_unavailable", edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
      return json({ ok: true, deleted: true, collection, doc_id: docId });
    } catch (e) {
      return edgeFail(e, errorResponse);
    }
  }

  // ── 9. POST /api/nexus/sync-os — Index caller's scoped Notes & Vault into Nexus ──
  if (p === "/api/nexus/sync-os") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const user = await resolveWorkspaceUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to sync Notes & Vault to AitherNexus");
    if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    const sc = await resolveScope(env, user, body?.scope);
    if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
    const caller = { user, scope: sc.scope, tenantId: deriveTenantId(sc.scope, user) };
    const collection = normalizeCollection(body?.collection || "workstation", false) || "workstation";

    let notes = [];
    let vaultItems = [];
    try {
      const nStmt = sc.kind === "personal"
        ? env.DB.prepare("SELECT * FROM workspace_os_notes WHERE scope = 'personal' AND user_id = ? ORDER BY updated_at DESC LIMIT 100").bind(String(user.id))
        : env.DB.prepare("SELECT * FROM workspace_os_notes WHERE scope = ? ORDER BY updated_at DESC LIMIT 100").bind(sc.scope);
      notes = (await nStmt.all()).results || [];
    } catch {
      notes = [];
    }
    try {
      const vStmt = sc.kind === "personal"
        ? env.DB.prepare("SELECT * FROM workspace_os_vault WHERE scope = 'personal' AND user_id = ? ORDER BY created_at DESC LIMIT 100").bind(String(user.id))
        : env.DB.prepare("SELECT * FROM workspace_os_vault WHERE scope = ? ORDER BY created_at DESC LIMIT 100").bind(sc.scope);
      vaultItems = (await vStmt.all()).results || [];
    } catch {
      vaultItems = [];
    }

    let syncedNotes = 0;
    let syncedVault = 0;
    const errors = [];
    try {
      for (const n of notes) {
        const text = String(n.body || n.title || "").trim();
        if (!text) continue;
        let tags = [];
        try { tags = JSON.parse(n.tags_json || "[]"); } catch { tags = []; }
        const res = await edgeNexus(env, caller, {
          method: "POST",
          path: "/api/nexus/ingest",
          body: {
            collection,
            title: String(n.title || "Untitled note").slice(0, MAX_TITLE_LEN),
            content: text,
            tags: ["note", ...(Array.isArray(tags) ? tags : [])].slice(0, 20),
            metadata: { source: "os_note", note_id: n.id, scope: sc.scope }
          }
        });
        if (res.status === 200 || res.status === 201) syncedNotes += 1;
        else errors.push(`note:${n.id}:${res.status}`);
      }
      for (const v of vaultItems) {
        const text = v.kind === "link"
          ? `${v.title || v.url}\n${v.url || ""}`.trim()
          : `${v.title || "Snippet"}\n${v.body || ""}`.trim();
        if (!text) continue;
        const res = await edgeNexus(env, caller, {
          method: "POST",
          path: "/api/nexus/ingest",
          body: {
            collection,
            title: String(v.title || v.url || "Vault item").slice(0, MAX_TITLE_LEN),
            content: text,
            source_url: v.kind === "link" ? String(v.url || "") : "",
            tags: ["vault", String(v.kind || "item")],
            metadata: { source: "os_vault", vault_id: v.id, scope: sc.scope }
          }
        });
        if (res.status === 200 || res.status === 201) syncedVault += 1;
        else errors.push(`vault:${v.id}:${res.status}`);
      }
    } catch (e) {
      return edgeFail(e, errorResponse);
    }

    return json({
      ok: true,
      scope: sc.scope,
      tenant_id: caller.tenantId,
      collection,
      synced_notes: syncedNotes,
      synced_vault: syncedVault,
      total_synced: syncedNotes + syncedVault,
      errors
    });
  }

  // ── 9b. POST /api/nexus/embed & POST /api/nexus/v1/embeddings (OpenAI-compatible) ──
  if (p === "/api/nexus/embed" || p === "/api/nexus/v1/embeddings") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const caller = await resolveNexusCaller(req, env, deps, body?.scope);
    if (!caller.ok) return errorResponse(caller.status, caller.code, caller.message);
    const rawInput = body?.input;
    const inputs = typeof rawInput === "string"
      ? [rawInput]
      : (Array.isArray(rawInput) ? rawInput.map((x) => String(x ?? "")) : []);
    if (!inputs.length || inputs.every((s) => !s.trim())) {
      return errorResponse(400, "invalid_input", "input must be a non-empty string or array of strings");
    }
    if (inputs.length > 32) {
      return errorResponse(400, "batch_too_large", "Maximum 32 inputs per embeddings request");
    }
    const totalBytes = inputs.reduce((acc, s) => acc + s.length, 0);
    if (totalBytes > 65536) {
      return errorResponse(413, "payload_too_large", "Embeddings input exceeds 64 KB limit");
    }
    const model = String(body?.model || "aither-omni-embed").slice(0, 80);
    try {
      const res = await edgeNexus(env, caller, {
        method: "POST",
        path: "/api/nexus/embed",
        body: { input: inputs.length === 1 && typeof rawInput === "string" ? inputs[0] : inputs, model }
      });
      if (res.status === 400 || res.status === 413 || res.status === 503) {
        return errorResponse(res.status, res.data?.error?.code || "embed_error", edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
      }
      if (res.status !== 200) {
        return errorResponse(502, "edge_unavailable", edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
      }
      const d = res.data || {};
      return json({
        object: d.object || "list",
        model: d.model || model,
        dimensions: Number(d.dimensions || (Array.isArray(d.data?.[0]?.embedding) ? d.data[0].embedding.length : 1024)),
        data: Array.isArray(d.data) ? d.data : [],
        usage: d.usage || { prompt_tokens: 0, total_tokens: 0 }
      });
    } catch (e) {
      return edgeFail(e, errorResponse);
    }
  }

  return errorResponse(404, "not_found", "Unknown AitherNexus endpoint");
}

// ── Scoped MCP Tools (used by /api/nexus/mcp AND main /mcp) ─────────────────

const NEXUS_SCOPED_MCP_TOOLS = [
  {
    name: "nexus_collections",
    description: "List AitherNexus knowledge collections belonging strictly to your authenticated tenant.",
    inputSchema: { type: "object", properties: { scope: { type: "string", description: "'personal' or 'space:<slug>' (ignored when using a scoped awnx_* key)" } } }
  },
  {
    name: "nexus_ingest",
    description: "Ingest a document into your scoped AitherNexus collection for semantic search & RAG.",
    inputSchema: {
      type: "object",
      required: ["content"],
      properties: {
        scope: { type: "string" },
        collection: { type: "string", description: "Collection name (default: 'default')" },
        title: { type: "string" },
        content: { type: "string" },
        source_url: { type: "string" },
        tags: { type: "array", items: { type: "string" } }
      }
    }
  },
  {
    name: "nexus_search",
    description: "Semantically search documents across your scoped AitherNexus collections.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        scope: { type: "string" },
        query: { type: "string" },
        collection: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 50 }
      }
    }
  },
  {
    name: "nexus_rag",
    description: "Retrieve grounded RAG context and citations from your scoped AitherNexus collections.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        scope: { type: "string" },
        query: { type: "string" },
        collection: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 20 },
        max_chars: { type: "integer", minimum: 256, maximum: 24000 }
      }
    }
  },
  {
    name: "nexus_embed",
    description: "Generate sovereign 1024-dim dense embeddings using aither-omni-embed (OpenAI-compatible).",
    inputSchema: {
      type: "object",
      required: ["input"],
      properties: {
        scope: { type: "string" },
        input: { description: "Text string or array of up to 32 strings to embed" },
        model: { type: "string", description: "Embedding model (default: 'aither-omni-embed')" }
      }
    }
  }
];

async function executeNexusTool(name, args, env, caller) {
  if (name === "nexus_collections") {
    const res = await edgeNexus(env, caller, { method: "GET", path: "/api/nexus/collections" });
    if (res.status !== 200) throw new Error(edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
    return { ok: true, tenant_id: caller.tenantId, collections: Array.isArray(res.data.collections) ? res.data.collections : [] };
  }
  if (name === "nexus_ingest") {
    const collection = normalizeCollection(args?.collection, false);
    if (!collection) throw new Error("Invalid collection name");
    const content = String(args?.content || "");
    if (!content.trim()) throw new Error("content is required");
    const res = await edgeNexus(env, caller, {
      method: "POST",
      path: "/api/nexus/ingest",
      body: {
        collection,
        title: String(args?.title || "Untitled document").slice(0, MAX_TITLE_LEN),
        content,
        source_url: String(args?.source_url || "").slice(0, 1024),
        tags: Array.isArray(args?.tags) ? args.tags.slice(0, 20) : []
      }
    });
    if (res.status !== 200 && res.status !== 201) throw new Error(edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
    return { ok: true, doc_id: res.data.doc_id, collection: res.data.collection || collection, chunks: Number(res.data.chunks || 1) };
  }
  if (name === "nexus_search") {
    const query = String(args?.query || "").trim();
    if (!query) throw new Error("query is required");
    const collection = normalizeCollection(args?.collection, true);
    if (collection === null) throw new Error("Invalid collection name");
    const payload = { query, limit: Math.max(1, Math.min(50, Number(args?.limit) || 10)) };
    if (collection) payload.collection = collection;
    const res = await edgeNexus(env, caller, { method: "POST", path: "/api/nexus/search", body: payload });
    if (res.status !== 200) throw new Error(edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
    return { ok: true, query, results: Array.isArray(res.data.results) ? res.data.results : [] };
  }
  if (name === "nexus_rag") {
    const query = String(args?.query || "").trim();
    if (!query) throw new Error("query is required");
    const collection = normalizeCollection(args?.collection, true);
    if (collection === null) throw new Error("Invalid collection name");
    const payload = {
      query,
      limit: Math.max(1, Math.min(20, Number(args?.limit) || 5)),
      max_chars: Math.max(256, Math.min(24000, Number(args?.max_chars) || 4000))
    };
    if (collection) payload.collection = collection;
    const res = await edgeNexus(env, caller, { method: "POST", path: "/api/nexus/rag", body: payload });
    if (res.status !== 200) throw new Error(edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
    return { ok: true, context: String(res.data.context || ""), citations: Array.isArray(res.data.citations) ? res.data.citations : [] };
  }
  if (name === "nexus_embed") {
    const rawInput = args?.input;
    const inputs = typeof rawInput === "string"
      ? [rawInput]
      : (Array.isArray(rawInput) ? rawInput.map((x) => String(x ?? "")) : []);
    if (!inputs.length || inputs.every((s) => !s.trim())) throw new Error("input is required");
    if (inputs.length > 32) throw new Error("Maximum 32 inputs per embed call");
    const model = String(args?.model || "aither-omni-embed").slice(0, 80);
    const res = await edgeNexus(env, caller, {
      method: "POST",
      path: "/api/nexus/embed",
      body: { input: inputs.length === 1 && typeof rawInput === "string" ? inputs[0] : inputs, model }
    });
    if (res.status !== 200) throw new Error(edgeErrorText(res.data) || `Edge HTTP ${res.status}`);
    const d = res.data || {};
    return {
      ok: true,
      object: d.object || "list",
      model: d.model || model,
      dimensions: Number(d.dimensions || 1024),
      data: Array.isArray(d.data) ? d.data : [],
      usage: d.usage || { prompt_tokens: 0, total_tokens: 0 }
    };
  }
  return null;
}

const NEXUS_MCP_TOOLS = NEXUS_SCOPED_MCP_TOOLS;

async function handleNexusMcpTool(name, args, { env, user, ToolError }) {
  if (!NEXUS_SCOPED_MCP_TOOLS.some((t) => t.name === name)) return null;
  if (!user) throw new ToolError("Sign in to use AitherNexus MCP tools");
  if (!env || !env.DB) throw new ToolError("AitherNexus database unavailable");
  const sc = await resolveScope(env, user, args?.scope);
  if (!sc.ok) throw new ToolError(sc.message);
  const caller = { user, scope: sc.scope, tenantId: deriveTenantId(sc.scope, user) };
  try {
    return await executeNexusTool(name, args, env, caller);
  } catch (e) {
    throw new ToolError(e?.message || "AitherNexus tool failed");
  }
}

const NEXUS_OPENAPI_PATHS = {
  "/api/nexus/config": {
    get: { summary: "AitherNexus availability, scoped tenant_id, collections, key count, and MCP URL" }
  },
  "/api/nexus/collections": {
    get: { summary: "List tenant-scoped AitherNexus collections (session, PAT, or awnx_* key)" }
  },
  "/api/nexus/ingest": {
    post: { summary: "Ingest a document into a tenant-scoped AitherNexus collection" }
  },
  "/api/nexus/search": {
    post: { summary: "Semantic search across tenant-scoped AitherNexus collections" }
  },
  "/api/nexus/rag": {
    post: { summary: "Retrieve RAG context and citations from tenant-scoped AitherNexus collections" }
  },
  "/api/nexus/documents/{collection}/{docId}": {
    delete: { summary: "Delete a document from a tenant-scoped AitherNexus collection" }
  },
  "/api/nexus/sync-os": {
    post: { summary: "Index caller's scoped AitherOS Online Notes & Vault items into AitherNexus" }
  },
  "/api/nexus/keys": {
    get: { summary: "List active scoped AitherNexus API keys (metadata only)" },
    post: { summary: "Mint a scoped awnx_* AitherNexus API key (plaintext returned once)" }
  },
  "/api/nexus/keys/{id}": {
    delete: { summary: "Immediately revoke a scoped AitherNexus API key" }
  },
  "/api/nexus/mcp": {
    get: { summary: "AitherNexus Streamable HTTP MCP server info" },
    post: { summary: "AitherNexus Streamable HTTP MCP JSON-RPC 2.0 endpoint (accepts Bearer awnx_* keys)" }
  },
  "/api/nexus/embed": {
    post: { summary: "Generate sovereign 1024-dim dense embeddings via aither-omni-embed (session or Bearer awnx_* key)" }
  },
  "/api/nexus/v1/embeddings": {
    post: { summary: "OpenAI-compatible /v1/embeddings endpoint powered by sovereign aither-omni-embed (1024-dim)" }
  }
};

export {
  ensureNexusTables,
  deriveTenantId,
  isNexusPath,
  handleNexusRoute,
  NEXUS_MCP_TOOLS,
  handleNexusMcpTool,
  NEXUS_OPENAPI_PATHS
};

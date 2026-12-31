// src/workspace-connectors.js — openAW Secure BYO Super-Harness Connectors
// Lets users & teams self-host their own LLMs, MCP servers, Knowledge Bases, and Databases
// while openAW functions as the secure, fail-closed super agent harness.
//
// Connection methods supported:
//   1. browser_local — Direct Browser-to-Loopback (127.0.0.1 / localhost): Ollama, awzeal-d,
//      llama.cpp, LM Studio, local MCP/KB bridges. 0 bytes of prompts or credentials touch openAW servers.
//   2. edge_https    — Remote private HTTPS endpoints (OpenAI-compatible / Anthropic / Gemini LLMs,
//      Streamable HTTP MCP servers, Qdrant / Meilisearch / HTTP RAG KBs, read-only PostgREST / HTTP SQL).
//      Strict SSRF + no-redirect enforcement, read-only by default, AES-256-GCM encrypted vault OR
//      zero-storage ephemeral browser-only headers.
//   3. adk_tunnel    — Outbound-only sovereign tunnel (`adk up` / `awsh` / Cloudflare Tunnel / AitherMesh)
//      for self-hosted Postgres, Obsidian/Files, GPUs, and stdio MCP behind NAT with zero open inbound ports.

const connectorsReady = new WeakSet();

export const VALID_CONNECTOR_KINDS = new Set(["llm", "mcp", "knowledge", "database"]);
export const VALID_CONNECTION_MODES = new Set(["browser_local", "edge_https", "adk_tunnel"]);
export const VALID_SECRET_STORAGE = new Set(["none", "browser_only", "encrypted_vault"]);
export const VALID_AUTH_TYPES = new Set(["none", "bearer", "api_key_header"]);
export const VALID_ADAPTERS = new Set([
  "openai_compat",
  "anthropic",
  "gemini",
  "ollama_local",
  "awzeal_local",
  "streamable_http",
  "sse",
  "stdio_bridge",
  "http_rag",
  "qdrant",
  "meilisearch",
  "chroma",
  "mcp_kb",
  "postgrest",
  "http_sql",
  "mcp_db",
  "adk_tunnel",
]);

const FORBIDDEN_AUTH_HEADERS = new Set([
  "host",
  "cookie",
  "set-cookie",
  "content-length",
  "transfer-encoding",
  "connection",
  "upgrade",
  "cf-connecting-ip",
  "x-forwarded-for",
  "x-real-ip",
]);

const MAX_RESPONSE_BYTES = 64 * 1024;
const EDGE_TIMEOUT_MS = 5000;

export const CONNECTOR_PRESETS = Object.freeze([
  {
    id: "ollama-local",
    kind: "llm",
    adapter: "ollama_local",
    connection_mode: "browser_local",
    secret_storage: "none",
    auth_type: "none",
    read_only: true,
    name: "Ollama (Local PC)",
    default_endpoint: "http://127.0.0.1:11434/v1",
    default_resource: "llama3.3",
    privacy_badge: "0 bytes to cloud LLM",
    summary: "Browser talks directly to local Ollama over 127.0.0.1. Enable OLLAMA_ORIGINS=https://www.openaw.org.",
    cli_hint: "OLLAMA_ORIGINS=https://www.openaw.org ollama serve",
  },
  {
    id: "awzeal-local",
    kind: "llm",
    adapter: "awzeal_local",
    connection_mode: "browser_local",
    secret_storage: "none",
    auth_type: "none",
    read_only: true,
    name: "AitherZeal / llama.cpp / LM Studio (Local)",
    default_endpoint: "http://127.0.0.1:8126/v1",
    default_resource: "aitherzeal-35b",
    privacy_badge: "0 bytes to cloud LLM",
    summary: "Direct browser-to-loopback OpenAI-compatible inference on your own GPU or CPU.",
    cli_hint: "adk bonsai-local # or awzeal-d on :8126",
  },
  {
    id: "remote-openai-llm",
    kind: "llm",
    adapter: "openai_compat",
    connection_mode: "edge_https",
    secret_storage: "encrypted_vault",
    auth_type: "bearer",
    read_only: true,
    name: "Self-Hosted vLLM / LiteLLM / OpenAI-Compatible (HTTPS)",
    default_endpoint: "https://llm.example.com/v1",
    default_resource: "default",
    privacy_badge: "AES-256-GCM or browser-only key",
    summary: "Route openAW Ask synthesis to your self-hosted vLLM, LiteLLM, TGI, or BYOK frontier endpoint.",
    cli_hint: "vllm serve <model> --api-key <token>",
  },
  {
    id: "remote-mcp",
    kind: "mcp",
    adapter: "streamable_http",
    connection_mode: "edge_https",
    secret_storage: "encrypted_vault",
    auth_type: "bearer",
    read_only: true,
    name: "Self-Hosted MCP Server (Streamable HTTP)",
    default_endpoint: "https://mcp.example.com/mcp",
    default_resource: "",
    privacy_badge: "Read-only allowlist by default",
    summary: "Auto-discover tools via tools/list and invoke approved tools right inside openAW Ask & Agent runs.",
    cli_hint: "npx @modelcontextprotocol/server-everything --transport http",
  },
  {
    id: "local-mcp-bridge",
    kind: "mcp",
    adapter: "stdio_bridge",
    connection_mode: "adk_tunnel",
    secret_storage: "none",
    auth_type: "bearer",
    read_only: true,
    name: "Private LAN / Local stdio MCP Bridge (Zero Open Ports)",
    default_endpoint: "http://127.0.0.1:8362/mcp",
    default_resource: "local-mcp",
    privacy_badge: "Outbound-only tunnel · no open ports",
    summary: "Expose local stdio MCP servers, filesystem tools, and private LAN APIs behind NAT via awsh/adk.",
    cli_hint: "adk up --fleet-agent && adk pack list",
  },
  {
    id: "http-rag-kb",
    kind: "knowledge",
    adapter: "http_rag",
    connection_mode: "edge_https",
    secret_storage: "encrypted_vault",
    auth_type: "bearer",
    read_only: true,
    name: "Self-Hosted Knowledge Base / RAG API",
    default_endpoint: "https://kb.example.com/api/search",
    default_resource: "default",
    privacy_badge: "Grounded [KB-1] citations",
    summary: "Connect AnythingLLM, OpenWebUI, RagFlow, Haystack, or any JSON POST {query} search endpoint.",
    cli_hint: "POST /search { query, top_k } -> { results: [{ title, text, url }] }",
  },
  {
    id: "meilisearch-kb",
    kind: "knowledge",
    adapter: "meilisearch",
    connection_mode: "edge_https",
    secret_storage: "encrypted_vault",
    auth_type: "bearer",
    read_only: true,
    name: "Self-Hosted Meilisearch / Qdrant Knowledge Base",
    default_endpoint: "https://search.example.com",
    default_resource: "docs",
    privacy_badge: "Read-only search key",
    summary: "Query your own Meilisearch index or Qdrant collection live during openAW Ask & Research.",
    cli_hint: "Use a dedicated search-only API key scoped to one index/collection",
  },
  {
    id: "postgrest-db",
    kind: "database",
    adapter: "postgrest",
    connection_mode: "edge_https",
    secret_storage: "encrypted_vault",
    auth_type: "bearer",
    read_only: true,
    name: "Read-Only Postgres / Supabase (PostgREST)",
    default_endpoint: "https://db.example.com/rest/v1",
    default_resource: "",
    privacy_badge: "Read-only GET · zero raw SQL",
    summary: "Schema discovery via OpenAPI root + safe read-only GET queries with a read-only DB role.",
    cli_hint: "GRANT SELECT ON ALL TABLES IN SCHEMA public TO openaw_ro;",
  },
  {
    id: "http-sql-db",
    kind: "database",
    adapter: "http_sql",
    connection_mode: "edge_https",
    secret_storage: "encrypted_vault",
    auth_type: "bearer",
    read_only: true,
    name: "Read-Only HTTP SQL Gateway (ClickHouse / DuckDB / Turso)",
    default_endpoint: "https://sql.example.com/query",
    default_resource: "main",
    privacy_badge: "SELECT / WITH / EXPLAIN only",
    summary: "Fail-closed read-only SQL guard rejects INSERT/UPDATE/DELETE/DROP/DDL before any query leaves openAW.",
    cli_hint: "Bind a read-only database user behind your HTTPS SQL proxy",
  },
  {
    id: "adk-private-db",
    kind: "database",
    adapter: "mcp_db",
    connection_mode: "adk_tunnel",
    secret_storage: "none",
    auth_type: "bearer",
    read_only: true,
    name: "Private VPC / LAN Database via adk Bridge (Zero DB Creds in Cloud)",
    default_endpoint: "adk://local/database",
    default_resource: "postgres",
    privacy_badge: "DB password never leaves your machine",
    summary: "Run a local Postgres/MySQL/SQLite MCP adapter on your own host; openAW only sees approved query outputs.",
    cli_hint: "adk up && adk tools list",
  },
]);

export async function ensureConnectorTables(env) {
  if (!env || !env.DB || connectorsReady.has(env.DB)) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_byo_connectors (
      id                  TEXT PRIMARY KEY,
      workspace_id        TEXT NOT NULL,
      kind                TEXT NOT NULL CHECK (kind IN ('llm','mcp','knowledge','database')),
      adapter             TEXT NOT NULL DEFAULT 'streamable_http',
      connection_mode     TEXT NOT NULL DEFAULT 'edge_https' CHECK (connection_mode IN ('browser_local','edge_https','adk_tunnel')),
      name                TEXT NOT NULL,
      endpoint_url        TEXT NOT NULL,
      model_or_resource   TEXT NOT NULL DEFAULT '',
      auth_type           TEXT NOT NULL DEFAULT 'none' CHECK (auth_type IN ('none','bearer','api_key_header')),
      auth_header_name    TEXT NOT NULL DEFAULT 'Authorization',
      auth_secret_enc     TEXT NOT NULL DEFAULT '',
      secret_hint         TEXT NOT NULL DEFAULT '',
      secret_storage      TEXT NOT NULL DEFAULT 'browser_only' CHECK (secret_storage IN ('none','browser_only','encrypted_vault')),
      read_only           INTEGER NOT NULL DEFAULT 1,
      enabled             INTEGER NOT NULL DEFAULT 1,
      tool_allowlist_json TEXT NOT NULL DEFAULT '["*"]',
      discovered_json     TEXT NOT NULL DEFAULT '{}',
      config_json         TEXT NOT NULL DEFAULT '{}',
      last_probe_ok       INTEGER,
      last_probe_note     TEXT NOT NULL DEFAULT '',
      last_probe_ms       INTEGER,
      last_probe_at       TEXT,
      created_by          TEXT NOT NULL DEFAULT '',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_byo_conn_ws ON workspace_byo_connectors(workspace_id, kind, enabled)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_byo_connector_audit (
      id             TEXT PRIMARY KEY,
      workspace_id   TEXT NOT NULL,
      connector_id   TEXT NOT NULL,
      actor_user_id  TEXT NOT NULL DEFAULT '',
      action         TEXT NOT NULL,
      status         TEXT NOT NULL DEFAULT 'ok',
      latency_ms     INTEGER NOT NULL DEFAULT 0,
      detail         TEXT NOT NULL DEFAULT '',
      created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_byo_audit_ws ON workspace_byo_connector_audit(workspace_id, created_at DESC)`),
  ]);
  connectorsReady.add(env.DB);
}

export function resetConnectorTableCache() {
  // WeakSet entries naturally release when env.DB is GC'd; kept for parity in tests.
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function connectorMasterSecret(env) {
  const candidates = [
    env && env.CONNECTOR_ENC_KEY,
    env && env.LOCKBOX_KMS_KEY,
    env && env.SESSION_SECRET,
    env && env.GITHUB_CLIENT_SECRET,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length >= 16) return c.trim();
  }
  return null;
}

async function deriveWorkspaceAesKey(env, workspaceId) {
  const master = connectorMasterSecret(env);
  if (!master) {
    const err = new Error("Connector vault encryption key is not configured; choose browser_only zero-storage mode instead.");
    err.code = "secret_encryption_unavailable";
    err.status = 503;
    throw err;
  }
  const material = new TextEncoder().encode(`openaw-byo-conn-v1:${master}:${String(workspaceId)}`);
  const hash = await crypto.subtle.digest("SHA-256", material);
  return await crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptConnectorSecret(env, workspaceId, plainSecret) {
  const raw = String(plainSecret || "").trim();
  if (!raw) return { enc: "", hint: "" };
  const key = await deriveWorkspaceAesKey(env, workspaceId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = new TextEncoder().encode(raw);
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pt);
  const enc = `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ctBuf))}`;
  const tail = raw.length >= 4 ? raw.slice(-4) : "****";
  return { enc, hint: `••••${tail}` };
}

export async function decryptConnectorSecret(env, workspaceId, encValue) {
  const s = String(encValue || "").trim();
  if (!s || !s.startsWith("v1:")) return "";
  const parts = s.split(":");
  if (parts.length !== 3) return "";
  const key = await deriveWorkspaceAesKey(env, workspaceId);
  const iv = base64ToBytes(parts[1]);
  const ct = base64ToBytes(parts[2]);
  const ptBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(ptBuf);
}

function isBlockedPrivateHost(rawHost) {
  const host = String(rawHost || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::" ||
    host === "::1" ||
    host === "127.0.0.1" ||
    host.startsWith("127.") ||
    host.startsWith("0.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    /^fc[0-9a-f]{2}:/i.test(host) ||
    /^fd[0-9a-f]{2}:/i.test(host) ||
    /^fe[89ab][0-9a-f]:/i.test(host) ||
    host.startsWith("::ffff:") ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }
  // Reject integer / hex / octal IPv4 obfuscations (e.g. 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) return true;
  if (/^0[0-7]+\./.test(host)) return true;
  return false;
}

export function validateConnectorEndpoint(rawUrl, connectionMode = "edge_https") {
  const s = String(rawUrl || "").trim();
  if (!s || s.length > 500 || /[\r\n\0]/.test(s)) {
    return { ok: false, reason: "Endpoint URL is required (max 500 chars, no control characters)." };
  }
  if (connectionMode === "adk_tunnel") {
    if (/^(adk|local):\/\/[a-z0-9._/-]{2,180}$/i.test(s)) {
      return { ok: true, normalized: s, is_local: true };
    }
    let parsed;
    try { parsed = new URL(s); } catch {
      return { ok: false, reason: "Enter a valid adk://, https://, or loopback http://127.0.0.1 URL for your local bridge." };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, reason: "Do not embed credentials in endpoint URLs." };
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, reason: "Tunnel endpoint must use https://, http://127.0.0.1, or adk://." };
    }
    return { ok: true, normalized: parsed.toString(), is_local: true };
  }

  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { ok: false, reason: "Enter a valid URL (e.g. https://mcp.example.com/mcp or http://127.0.0.1:11434/v1)." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "Do not embed username/password in the URL; use Bearer or header auth." };
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";

  if (connectionMode === "browser_local") {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, reason: "Browser-local connectors must use http:// or https:// on 127.0.0.1 / localhost." };
    }
    if (!isLoopback) {
      return { ok: false, reason: "Browser-local mode is restricted to loopback (127.0.0.1 / localhost). Use Remote HTTPS or adk_tunnel for non-loopback hosts." };
    }
    return { ok: true, normalized: parsed.toString(), is_local: true };
  }

  // edge_https: strict fail-closed public HTTPS only
  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "Remote edge connectors require https://. For local http://127.0.0.1 services, select Browser-Local mode." };
  }
  if (isBlockedPrivateHost(host)) {
    return { ok: false, reason: "Private, loopback, Tailscale/CGNAT, or metadata hosts cannot be accessed from cloud edge. Use Browser-Local or adk_tunnel." };
  }
  return { ok: true, normalized: parsed.toString(), is_local: false };
}

export function sanitizeAuthHeaderName(rawName) {
  const s = String(rawName || "Authorization").trim();
  if (!/^[A-Za-z0-9-]{2,48}$/.test(s)) return null;
  if (FORBIDDEN_AUTH_HEADERS.has(s.toLowerCase())) return null;
  return s;
}

export function validateReadOnlySql(rawSql) {
  const original = String(rawSql || "").trim();
  if (!original || original.length > 4000) {
    return { ok: false, reason: "SQL query is required (max 4,000 chars)." };
  }
  // Strip single-line and block SQL comments before inspection
  const cleaned = original
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\r\n]*/g, " ")
    .trim();
  if (!cleaned) return { ok: false, reason: "SQL query is empty." };
  // Disallow multi-statement queries (only optional single trailing semicolon allowed)
  const withoutTrailingSemi = cleaned.replace(/;\s*$/, "");
  if (withoutTrailingSemi.includes(";")) {
    return { ok: false, reason: "Multi-statement SQL is blocked; run one read-only SELECT/WITH/EXPLAIN query at a time." };
  }
  if (!/^(SELECT|WITH|SHOW|DESCRIBE|DESC|EXPLAIN)\b/i.test(withoutTrailingSemi)) {
    return { ok: false, reason: "Read-only SQL guard: only SELECT, WITH, SHOW, DESCRIBE, or EXPLAIN queries are permitted." };
  }
  const forbiddenRe = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|MERGE|GRANT|REVOKE|COPY|ATTACH|DETACH|PRAGMA|VACUUM|CALL|EXEC|EXECUTE|LOAD_FILE|INTO\s+OUTFILE|INTO\s+DUMPFILE)\b/i;
  const hit = forbiddenRe.exec(withoutTrailingSemi);
  if (hit) {
    return { ok: false, reason: `Read-only SQL guard blocked forbidden keyword '${hit[1].toUpperCase()}'.` };
  }
  return { ok: true, sql: withoutTrailingSemi };
}

const MUTATING_TOOL_RE = /(?:^|[_.:/-])(delete|remove|drop|destroy|write|create|insert|update|patch|put|post|exec|execute|shell|bash|run_command|deploy|publish|send|transfer|charge|pay|kill|terminate|revoke|reset|wipe|purge)(?:$|[_.:/-])/i;

export function isMutatingMcpTool(toolName) {
  return MUTATING_TOOL_RE.test(String(toolName || "").trim());
}

export function isToolAllowedByAllowlist(toolName, allowlist) {
  const name = String(toolName || "").trim();
  if (!name) return false;
  const list = Array.isArray(allowlist) ? allowlist : ["*"];
  for (const pat of list) {
    const p = String(pat || "").trim();
    if (!p) continue;
    if (p === "*") return true;
    if (p.endsWith("*")) {
      if (name.startsWith(p.slice(0, -1))) return true;
    } else if (name === p) {
      return true;
    }
  }
  return false;
}

function buildConnectorAuthHeaders(connector, secretPlain) {
  const hdrs = { "user-agent": "openaw-super-harness/1.0" };
  const authType = String(connector.auth_type || "none");
  const secret = String(secretPlain || "").trim();
  if (authType === "none" || !secret) return hdrs;
  if (authType === "bearer") {
    hdrs["authorization"] = /^bearer\s+/i.test(secret) ? secret : `Bearer ${secret}`;
  } else if (authType === "api_key_header") {
    const hName = sanitizeAuthHeaderName(connector.auth_header_name) || "X-API-Key";
    hdrs[hName] = secret;
  }
  return hdrs;
}

async function safeEdgeFetch(targetUrl, init = {}, fetchImpl = fetch) {
  const chk = validateConnectorEndpoint(targetUrl, "edge_https");
  if (!chk.ok) {
    const err = new Error(chk.reason);
    err.code = "ssrf_blocked";
    err.status = 400;
    throw err;
  }
  const timeoutMs = Math.min(8000, Math.max(1000, Number(init.timeoutMs) || EDGE_TIMEOUT_MS));
  const res = await fetchImpl(chk.normalized, {
    method: init.method || "GET",
    headers: init.headers || {},
    body: init.body,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status >= 300 && res.status < 400) {
    const err = new Error(`Connector returned redirect HTTP ${res.status}; redirects are blocked on remote connectors for SSRF safety.`);
    err.code = "redirect_blocked";
    err.status = 502;
    throw err;
  }
  const rawBuf = await res.arrayBuffer();
  const capped = rawBuf.byteLength > MAX_RESPONSE_BYTES ? rawBuf.slice(0, MAX_RESPONSE_BYTES) : rawBuf;
  const text = new TextDecoder().decode(capped);
  let parsed = null;
  try { parsed = JSON.parse(text); } catch {}
  return { ok: res.ok, status: res.status, text, json: parsed, truncated: rawBuf.byteLength > MAX_RESPONSE_BYTES };
}

function serializeConnectorRow(r) {
  let allowlist = ["*"];
  let discovered = {};
  let config = {};
  try { allowlist = JSON.parse(r.tool_allowlist_json || '["*"]'); } catch {}
  try { discovered = JSON.parse(r.discovered_json || "{}"); } catch {}
  try { config = JSON.parse(r.config_json || "{}"); } catch {}
  return {
    id: r.id,
    kind: r.kind,
    adapter: r.adapter,
    connection_mode: r.connection_mode,
    name: r.name,
    endpoint_url: r.endpoint_url,
    model_or_resource: r.model_or_resource || "",
    auth_type: r.auth_type || "none",
    auth_header_name: r.auth_header_name || "Authorization",
    secret_storage: r.secret_storage || "browser_only",
    has_secret: Boolean(r.auth_secret_enc),
    secret_hint: r.secret_hint || "",
    read_only: Boolean(r.read_only),
    enabled: Boolean(r.enabled),
    tool_allowlist: Array.isArray(allowlist) ? allowlist : ["*"],
    discovered,
    config,
    last_probe_ok: r.last_probe_ok === null || r.last_probe_ok === undefined ? null : Boolean(r.last_probe_ok),
    last_probe_note: r.last_probe_note || "",
    last_probe_ms: r.last_probe_ms == null ? null : Number(r.last_probe_ms),
    last_probe_at: r.last_probe_at || null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

async function writeAudit(env, run, newId, nowIso, { workspaceId, connectorId, actorUserId, action, status, latencyMs, detail }) {
  try {
    await run(
      env,
      `INSERT INTO workspace_byo_connector_audit (id, workspace_id, connector_id, actor_user_id, action, status, latency_ms, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("caud"),
      workspaceId,
      connectorId,
      String(actorUserId || "").slice(0, 64),
      String(action || "unknown").slice(0, 32),
      String(status || "ok").slice(0, 24),
      Math.max(0, Math.round(Number(latencyMs) || 0)),
      String(detail || "").slice(0, 240),
      nowIso()
    );
  } catch {}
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

async function resolveSecretForCall(env, row, ephemeralSecret = "") {
  if (ephemeralSecret && String(ephemeralSecret).trim()) {
    return String(ephemeralSecret).trim();
  }
  if (row.secret_storage === "encrypted_vault" && row.auth_secret_enc) {
    return await decryptConnectorSecret(env, row.workspace_id, row.auth_secret_enc);
  }
  return "";
}

async function probeSingleConnector(env, row, ephemeralSecret, fetchImpl = fetch) {
  const t0 = Date.now();
  if (row.connection_mode === "browser_local") {
    return {
      reachable: true,
      local_only: true,
      probe_from_browser: true,
      latency_ms: 0,
      discovered: {},
      note: "Browser-local endpoint (127.0.0.1) — probed directly from your browser with 0 cloud egress.",
    };
  }
  if (row.connection_mode === "adk_tunnel") {
    return {
      reachable: true,
      local_only: true,
      probe_from_browser: false,
      latency_ms: 0,
      discovered: { cli: "adk up --fleet-agent && adk doctor" },
      note: "Outbound-only adk/awsh tunnel — verify on your host with `adk doctor` (zero open inbound ports).",
    };
  }

  const secret = await resolveSecretForCall(env, row, ephemeralSecret);
  const authHdrs = buildConnectorAuthHeaders(row, secret);
  const base = String(row.endpoint_url || "").replace(/\/+$/, "");

  if (row.kind === "llm") {
    const modelsUrl = row.adapter === "anthropic"
      ? `${base}/models`
      : /\/v1$/i.test(base) ? `${base}/models` : `${base}/v1/models`;
    const hdrs = { ...authHdrs, accept: "application/json" };
    if (row.adapter === "anthropic" && secret) {
      delete hdrs["authorization"];
      hdrs["x-api-key"] = secret;
      hdrs["anthropic-version"] = "2023-06-01";
    }
    const r = await safeEdgeFetch(modelsUrl, { method: "GET", headers: hdrs }, fetchImpl);
    const models = Array.isArray(r.json && r.json.data)
      ? r.json.data.map((m) => String(m.id || m.name || "")).filter(Boolean).slice(0, 30)
      : [];
    const ok = r.ok || r.status === 401 || r.status === 403;
    return {
      reachable: ok,
      status: r.status,
      latency_ms: Date.now() - t0,
      discovered: { models },
      note: r.ok
        ? `Reachable (HTTP 200) · ${models.length} model(s) discovered.`
        : `Reachable (HTTP ${r.status}) — check Bearer/API key.`,
    };
  }

  if (row.kind === "mcp") {
    const r = await safeEdgeFetch(
      row.endpoint_url,
      {
        method: "POST",
        headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      },
      fetchImpl
    );
    const rawTools = (r.json && r.json.result && Array.isArray(r.json.result.tools)) ? r.json.result.tools : [];
    const tools = rawTools.slice(0, 60).map((t) => ({
      name: String(t.name || "").slice(0, 80),
      description: String(t.description || "").slice(0, 180),
      mutating: isMutatingMcpTool(t.name),
    }));
    const ok = r.ok || r.status === 401 || r.status === 403;
    return {
      reachable: ok,
      status: r.status,
      latency_ms: Date.now() - t0,
      discovered: { tools, tool_count: tools.length },
      note: r.ok
        ? `Reachable (HTTP 200) · ${tools.length} MCP tool(s) discovered.`
        : `Reachable & fail-closed (HTTP ${r.status} — auth required).`,
    };
  }

  if (row.kind === "knowledge") {
    let target = row.endpoint_url;
    let method = "POST";
    let body = JSON.stringify({ query: "health check", top_k: 1, limit: 1 });
    if (row.adapter === "meilisearch") {
      const idx = encodeURIComponent(row.model_or_resource || "docs");
      target = `${base}/indexes/${idx}/search`;
      body = JSON.stringify({ q: "", limit: 1 });
    } else if (row.adapter === "qdrant") {
      const col = encodeURIComponent(row.model_or_resource || "docs");
      target = `${base}/collections/${col}`;
      method = "GET";
      body = undefined;
    } else if (row.adapter === "mcp_kb") {
      body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    }
    const r = await safeEdgeFetch(
      target,
      {
        method,
        headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" },
        body,
      },
      fetchImpl
    );
    const ok = r.ok || r.status === 401 || r.status === 403;
    return {
      reachable: ok,
      status: r.status,
      latency_ms: Date.now() - t0,
      discovered: { resource: row.model_or_resource || "default" },
      note: r.ok ? `Knowledge base reachable (HTTP 200).` : `Reachable (HTTP ${r.status} — check auth/index).`,
    };
  }

  if (row.kind === "database") {
    if (row.adapter === "postgrest") {
      const r = await safeEdgeFetch(
        `${base}/`,
        { method: "GET", headers: { ...authHdrs, accept: "application/openapi+json, application/json" } },
        fetchImpl
      );
      const paths = (r.json && r.json.paths && typeof r.json.paths === "object")
        ? Object.keys(r.json.paths).filter((k) => k.startsWith("/") && k.length > 1).map((k) => k.slice(1)).slice(0, 40)
        : [];
      return {
        reachable: r.ok || r.status === 401 || r.status === 403,
        status: r.status,
        latency_ms: Date.now() - t0,
        discovered: { tables: paths, read_only: true },
        note: r.ok ? `PostgREST reachable (HTTP 200) · ${paths.length} table(s) visible.` : `Reachable (HTTP ${r.status}).`,
      };
    }
    if (row.adapter === "mcp_db") {
      const r = await safeEdgeFetch(
        row.endpoint_url,
        {
          method: "POST",
          headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        },
        fetchImpl
      );
      const tools = (r.json && r.json.result && Array.isArray(r.json.result.tools))
        ? r.json.result.tools.map((t) => String(t.name || "")).slice(0, 30)
        : [];
      return {
        reachable: r.ok || r.status === 401 || r.status === 403,
        status: r.status,
        latency_ms: Date.now() - t0,
        discovered: { tools, read_only: true },
        note: r.ok ? `DB MCP reachable (HTTP 200) · ${tools.length} tool(s).` : `Reachable (HTTP ${r.status}).`,
      };
    }
    // http_sql
    const r = await safeEdgeFetch(
      row.endpoint_url,
      {
        method: "POST",
        headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sql: "SELECT 1 AS ok", read_only: true }),
      },
      fetchImpl
    );
    return {
      reachable: r.ok || r.status === 401 || r.status === 403,
      status: r.status,
      latency_ms: Date.now() - t0,
      discovered: { read_only: true },
      note: r.ok ? "Read-only HTTP SQL gateway reachable (SELECT 1 OK)." : `Reachable (HTTP ${r.status}).`,
    };
  }

  return { reachable: false, status: 400, latency_ms: Date.now() - t0, discovered: {}, note: "Unsupported connector kind" };
}

function normalizeKbHits(data, connectorName) {
  const candidates =
    (data && Array.isArray(data.results) && data.results) ||
    (data && Array.isArray(data.hits) && data.hits) ||
    (data && Array.isArray(data.documents) && data.documents) ||
    (data && Array.isArray(data.matches) && data.matches) ||
    (data && data.result && Array.isArray(data.result.points) && data.result.points) ||
    (Array.isArray(data) ? data : []);
  return candidates.slice(0, 5).map((item, idx) => {
    const payload = (item && item.payload && typeof item.payload === "object") ? item.payload : item;
    const title = String((payload && (payload.title || payload.name || payload.path || payload.id)) || `${connectorName} #${idx + 1}`).slice(0, 140);
    const text = String((payload && (payload.text || payload.content || payload.snippet || payload.body || payload.summary)) || JSON.stringify(payload || "").slice(0, 400)).slice(0, 500);
    const url = String((payload && (payload.url || payload.source_url || payload.href)) || "");
    return { title, text, url, source: connectorName };
  }).filter((h) => h.text);
}

export async function gatherWorkspaceConnectorContext(env, workspaceId, query, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const ephemeralMap = (opts.ephemeralSecrets && typeof opts.ephemeralSecrets === "object") ? opts.ephemeralSecrets : {};
  const onlyIds = Array.isArray(opts.connectorIds) && opts.connectorIds.length ? new Set(opts.connectorIds.map(String)) : null;

  if (!env || !env.DB || !workspaceId) {
    return { lanes: [], context_block: "", citations: [], byo_llm: null, local_connectors: [] };
  }
  await ensureConnectorTables(env);

  const rows = ((await env.DB.prepare(
    `SELECT * FROM workspace_byo_connectors WHERE workspace_id = ? AND enabled = 1 ORDER BY updated_at DESC LIMIT 24`
  ).bind(workspaceId).all()).results || []).filter((r) => !onlyIds || onlyIds.has(r.id));

  const localConnectors = rows
    .filter((r) => r.connection_mode === "browser_local" || r.connection_mode === "adk_tunnel")
    .map(serializeConnectorRow);

  const byoLlmRow = rows.find((r) => r.kind === "llm" && r.connection_mode === "edge_https") || null;

  const remoteDataRows = rows
    .filter((r) => r.connection_mode === "edge_https" && (r.kind === "knowledge" || r.kind === "mcp" || r.kind === "database"))
    .slice(0, 4);

  const lanes = [];
  const citations = [];
  const snippets = [];

  await Promise.allSettled(
    remoteDataRows.map(async (row) => {
      const t0 = Date.now();
      const eph = String(ephemeralMap[row.id] || "");
      try {
        const secret = await resolveSecretForCall(env, row, eph);
        const authHdrs = buildConnectorAuthHeaders(row, secret);
        const base = String(row.endpoint_url || "").replace(/\/+$/, "");

        if (row.kind === "knowledge") {
          let target = row.endpoint_url;
          let body = JSON.stringify({ query, top_k: 4, limit: 4 });
          if (row.adapter === "meilisearch") {
            target = `${base}/indexes/${encodeURIComponent(row.model_or_resource || "docs")}/search`;
            body = JSON.stringify({ q: query, limit: 4 });
          } else if (row.adapter === "qdrant") {
            target = `${base}/collections/${encodeURIComponent(row.model_or_resource || "docs")}/points/scroll`;
            body = JSON.stringify({ limit: 4, with_payload: true });
          }
          const r = await safeEdgeFetch(
            target,
            { method: "POST", headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" }, body, timeoutMs: 4000 },
            fetchImpl
          );
          const hits = r.ok ? normalizeKbHits(r.json, row.name) : [];
          for (const h of hits) {
            const idx = citations.length + 1;
            citations.push({ tag: `KB-${idx}`, title: h.title, url: h.url, snippet: h.text, provider: `byo_kb:${row.name}` });
            snippets.push(`[KB-${idx}] (${row.name}) ${h.title}: ${h.text}`);
          }
          lanes.push({
            lane: `byo_kb_${row.id.slice(-6)}`,
            connector_id: row.id,
            kind: "knowledge",
            label: `KB · ${row.name}`,
            status: r.ok ? "done" : "error",
            elapsed_ms: Date.now() - t0,
            summary: r.ok ? `${hits.length} passage(s) retrieved` : `HTTP ${r.status}`,
          });
          return;
        }

        if (row.kind === "mcp") {
          let disc = {};
          try { disc = JSON.parse(row.discovered_json || "{}"); } catch {}
          let allowlist = ["*"];
          try { allowlist = JSON.parse(row.tool_allowlist_json || '["*"]'); } catch {}
          const tools = Array.isArray(disc.tools) ? disc.tools : [];
          // Pick a safe read-only search/query/lookup tool automatically
          const searchTool = tools.find((t) => {
            const nm = String(t.name || "");
            if (!isToolAllowedByAllowlist(nm, allowlist)) return false;
            if (row.read_only && isMutatingMcpTool(nm)) return false;
            return /(?:^|[_.:/-])(search|query|find|lookup|get|list|read|recall|fetch|ask)(?:$|[_.:/-])/i.test(nm);
          });
          if (!searchTool) {
            lanes.push({
              lane: `byo_mcp_${row.id.slice(-6)}`,
              connector_id: row.id,
              kind: "mcp",
              label: `MCP · ${row.name}`,
              status: "done",
              elapsed_ms: Date.now() - t0,
              summary: tools.length ? `${tools.length} tool(s) ready (probe/invoke directly)` : "Click Probe to discover MCP tools",
            });
            return;
          }
          const r = await safeEdgeFetch(
            row.endpoint_url,
            {
              method: "POST",
              headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" },
              body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/call",
                params: { name: searchTool.name, arguments: { query, q: query, limit: 4 } },
              }),
              timeoutMs: 4000,
            },
            fetchImpl
          );
          const contentArr = r.json && r.json.result && Array.isArray(r.json.result.content) ? r.json.result.content : [];
          const txt = contentArr.map((c) => (c && c.text) || "").filter(Boolean).join("\n").slice(0, 1200) ||
            (r.json && r.json.result ? JSON.stringify(r.json.result).slice(0, 900) : "");
          if (r.ok && txt) {
            const idx = citations.length + 1;
            citations.push({ tag: `MCP-${idx}`, title: `${row.name} · ${searchTool.name}`, url: "", snippet: txt.slice(0, 320), provider: `byo_mcp:${row.name}` });
            snippets.push(`[MCP-${idx}] (${row.name} -> ${searchTool.name}): ${txt}`);
          }
          lanes.push({
            lane: `byo_mcp_${row.id.slice(-6)}`,
            connector_id: row.id,
            kind: "mcp",
            label: `MCP · ${row.name}`,
            status: r.ok ? "done" : "error",
            elapsed_ms: Date.now() - t0,
            summary: r.ok ? `Called ${searchTool.name} (${txt.length} chars)` : `HTTP ${r.status}`,
          });
          return;
        }

        if (row.kind === "database" && row.adapter === "postgrest" && row.model_or_resource) {
          const table = encodeURIComponent(row.model_or_resource.replace(/[^a-zA-Z0-9_]/g, ""));
          const r = await safeEdgeFetch(
            `${base}/${table}?limit=5`,
            { method: "GET", headers: { ...authHdrs, accept: "application/json" }, timeoutMs: 4000 },
            fetchImpl
          );
          const rowsOut = Array.isArray(r.json) ? r.json : [];
          if (r.ok && rowsOut.length) {
            const idx = citations.length + 1;
            const summary = JSON.stringify(rowsOut).slice(0, 1000);
            citations.push({ tag: `DB-${idx}`, title: `${row.name} (${row.model_or_resource})`, url: "", snippet: summary.slice(0, 300), provider: `byo_db:${row.name}` });
            snippets.push(`[DB-${idx}] (${row.name}.${row.model_or_resource} read-only rows): ${summary}`);
          }
          lanes.push({
            lane: `byo_db_${row.id.slice(-6)}`,
            connector_id: row.id,
            kind: "database",
            label: `DB · ${row.name}`,
            status: r.ok ? "done" : "error",
            elapsed_ms: Date.now() - t0,
            summary: r.ok ? `Read ${rowsOut.length} row(s) from ${row.model_or_resource}` : `HTTP ${r.status}`,
          });
        }
      } catch (err) {
        lanes.push({
          lane: `byo_${row.kind}_${row.id.slice(-6)}`,
          connector_id: row.id,
          kind: row.kind,
          label: `${row.kind.toUpperCase()} · ${row.name}`,
          status: "error",
          elapsed_ms: Date.now() - t0,
          summary: String((err && err.message) || "connector error").slice(0, 120),
        });
      }
    })
  );

  const contextBlock = snippets.length
    ? `\n\nConnected Workspace Tools & Data (cite tags like [KB-1], [MCP-1], [DB-1]):\n${snippets.join("\n\n").slice(0, 4800)}`
    : "";

  return {
    lanes,
    context_block: contextBlock,
    citations,
    byo_llm: byoLlmRow,
    local_connectors: localConnectors,
  };
}

export async function runByoLlmChat(env, row, sysPrompt, userPrompt, opts = {}) {
  if (!row || row.kind !== "llm" || row.connection_mode !== "edge_https") return null;
  const fetchImpl = opts.fetchImpl || fetch;
  const secret = await resolveSecretForCall(env, row, opts.ephemeralSecret || "");
  const authHdrs = buildConnectorAuthHeaders(row, secret);
  const base = String(row.endpoint_url || "").replace(/\/+$/, "");
  const model = String(row.model_or_resource || "default").trim();
  const maxTokens = Math.min(2048, Math.max(128, Number(opts.maxTokens) || 700));
  const temperature = typeof opts.temperature === "number" ? opts.temperature : 0.3;

  if (row.adapter === "anthropic") {
    const hdrs = { ...authHdrs, "content-type": "application/json", accept: "application/json", "anthropic-version": "2023-06-01" };
    if (secret) {
      delete hdrs["authorization"];
      hdrs["x-api-key"] = secret;
    }
    const r = await safeEdgeFetch(
      `${base}/messages`,
      {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify({
          model: model || "claude-sonnet-4-5",
          max_tokens: maxTokens,
          system: sysPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
        timeoutMs: 8000,
      },
      fetchImpl
    );
    const txt = r.ok && r.json && Array.isArray(r.json.content)
      ? r.json.content.map((b) => (b && b.text) || "").join("").trim()
      : "";
    return txt ? { answer: txt, engine: `byo:${row.name}:${model}` } : null;
  }

  // OpenAI-compatible (/v1/chat/completions) — works with vLLM, LiteLLM, Ollama HTTPS, TGI, OpenAI, DeepSeek, Groq, etc.
  const chatUrl = /\/chat\/completions$/i.test(base)
    ? base
    : /\/v1$/i.test(base)
      ? `${base}/chat/completions`
      : `${base}/v1/chat/completions`;
  const r = await safeEdgeFetch(
    chatUrl,
    {
      method: "POST",
      headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        messages: [
          { role: "system", content: sysPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      timeoutMs: 8000,
    },
    fetchImpl
  );
  const txt = r.ok && r.json && r.json.choices && r.json.choices[0] && r.json.choices[0].message
    ? String(r.json.choices[0].message.content || "").trim()
    : "";
  return txt ? { answer: txt, engine: `byo:${row.name}:${model}` } : null;
}

export async function handleWorkspaceConnectorsRoute(req, env, url, ctx, deps) {
  const { json, errorResponse, run, one, all, newId, nowIso, fetchImpl = fetch } = deps;
  const p = url.pathname;
  const m = req.method.toUpperCase();

  // Public self-hosted presets catalog (zero auth required)
  if (p === "/api/connectors/presets" && (m === "GET" || m === "HEAD")) {
    return json(
      {
        ok: true,
        harness_role: "super_agent_harness",
        connection_methods: [
          {
            id: "browser_local",
            title: "Direct Browser Loopback (0 Cloud Egress)",
            summary: "Browser connects straight to http://127.0.0.1 (Ollama, awzeal-d, llama.cpp, local MCP). Prompts and keys never touch openAW servers.",
          },
          {
            id: "adk_tunnel",
            title: "Outbound-Only Sovereign Tunnel (Zero Open Ports)",
            summary: "Run `adk up` / `awsh` on your laptop, home GPU, or VPC to expose local stdio MCP, private databases, and Obsidian/docs behind NAT.",
          },
          {
            id: "edge_https",
            title: "Private HTTPS Connectors (AES-256-GCM or Zero-Storage)",
            summary: "Connect remote Streamable HTTP MCP servers, vLLM/LiteLLM, Qdrant/Meilisearch/HTTP RAG, or read-only PostgREST/HTTP SQL with strict SSRF & read-only guards.",
          },
        ],
        presets: CONNECTOR_PRESETS,
      },
      200,
      { "cache-control": "public, max-age=120" }
    );
  }

  const mList = /^\/api\/workspaces\/([^/]+)\/connectors$/.exec(p);
  const mContext = /^\/api\/workspaces\/([^/]+)\/connectors\/context$/.exec(p);
  const mOne = /^\/api\/workspaces\/([^/]+)\/connectors\/(conn_[a-zA-Z0-9_-]+)$/.exec(p);
  const mProbe = /^\/api\/workspaces\/([^/]+)\/connectors\/(conn_[a-zA-Z0-9_-]+)\/probe$/.exec(p);
  const mInvoke = /^\/api\/workspaces\/([^/]+)\/connectors\/(conn_[a-zA-Z0-9_-]+)\/invoke$/.exec(p);

  if (!mList && !mContext && !mOne && !mProbe && !mInvoke) return null;

  await ensureConnectorTables(env);

  if (m !== "GET" && m !== "HEAD") {
    const oErr = checkSameOrigin(req, env, url, errorResponse);
    if (oErr) return oErr;
  }

  const slug = decodeURIComponent((mList || mContext || mOne || mProbe || mInvoke)[1]);
  const wctx = await resolveWorkspaceAuth(req, env, deps, slug);
  if (!wctx.project || (wctx.isPrivate && !wctx.isMember && !wctx.canManage)) {
    return errorResponse(404, "workspace_not_found", `Workspace w/${slug} not found`);
  }
  if (!wctx.user || !wctx.user.id) {
    return errorResponse(401, "auth_required", "Sign in to connect self-hosted LLMs, MCP servers, knowledge bases, or databases.");
  }
  if (!wctx.isMember && !wctx.canManage) {
    return errorResponse(403, "workspace_forbidden", `Join workspace w/${slug} first to access its connectors.`);
  }

  // GET /api/workspaces/:slug/connectors
  if (mList && m === "GET") {
    const rows = await all(
      env,
      `SELECT * FROM workspace_byo_connectors WHERE workspace_id = ? ORDER BY kind ASC, updated_at DESC LIMIT 60`,
      wctx.workspaceId
    );
    const audits = await all(
      env,
      `SELECT id, connector_id, action, status, latency_ms, detail, created_at FROM workspace_byo_connector_audit WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20`,
      wctx.workspaceId
    ).catch(() => []);
    return json({
      ok: true,
      workspace_slug: wctx.project.slug,
      can_manage: wctx.canManage,
      vault_encryption_ready: Boolean(connectorMasterSecret(env)),
      connectors: (rows || []).map(serializeConnectorRow),
      recent_audit: audits || [],
      presets: CONNECTOR_PRESETS,
    });
  }

  // POST /api/workspaces/:slug/connectors
  if (mList && m === "POST") {
    if (!wctx.canManage) {
      return errorResponse(403, "workspace_owner_required", "Only Workspace owners/leads can add self-hosted connectors.");
    }
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return errorResponse(400, "bad_json", "Invalid JSON body");

    const kind = String(body.kind || "").trim().toLowerCase();
    if (!VALID_CONNECTOR_KINDS.has(kind)) {
      return errorResponse(400, "invalid_kind", "kind must be one of: llm, mcp, knowledge, database.");
    }
    const connectionMode = String(body.connection_mode || "edge_https").trim().toLowerCase();
    if (!VALID_CONNECTION_MODES.has(connectionMode)) {
      return errorResponse(400, "invalid_connection_mode", "connection_mode must be browser_local, edge_https, or adk_tunnel.");
    }
    const adapter = String(body.adapter || (kind === "llm" ? "openai_compat" : kind === "mcp" ? "streamable_http" : kind === "knowledge" ? "http_rag" : "postgrest")).trim().toLowerCase();
    if (!VALID_ADAPTERS.has(adapter)) {
      return errorResponse(400, "invalid_adapter", `Unsupported adapter '${adapter}'.`);
    }
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) return errorResponse(400, "name_required", "Provide a display name for this connector.");

    const vEnd = validateConnectorEndpoint(body.endpoint_url, connectionMode);
    if (!vEnd.ok) return errorResponse(400, "invalid_endpoint", vEnd.reason);

    const authType = VALID_AUTH_TYPES.has(String(body.auth_type || "none").toLowerCase())
      ? String(body.auth_type || "none").toLowerCase()
      : "none";
    const authHeaderName = sanitizeAuthHeaderName(body.auth_header_name || "Authorization");
    if (!authHeaderName) {
      return errorResponse(400, "invalid_auth_header", "Auth header name is invalid or forbidden.");
    }
    let secretStorage = String(body.secret_storage || (connectionMode === "browser_local" ? "browser_only" : (body.secret ? "encrypted_vault" : "none"))).toLowerCase();
    if (!VALID_SECRET_STORAGE.has(secretStorage)) secretStorage = "browser_only";

    let encSecret = "";
    let secretHint = "";
    if (body.secret && String(body.secret).trim()) {
      if (secretStorage === "browser_only") {
        return errorResponse(400, "secret_not_allowed_in_browser_only", "Do not send raw secrets to the server when secret_storage is browser_only; keep them in your browser.");
      }
      if (secretStorage === "encrypted_vault") {
        try {
          const encOut = await encryptConnectorSecret(env, wctx.workspaceId, body.secret);
          encSecret = encOut.enc;
          secretHint = encOut.hint;
        } catch (err) {
          return errorResponse(err.status || 503, err.code || "secret_encryption_unavailable", err.message);
        }
      }
    }

    const readOnly = body.read_only === false ? 0 : 1;
    const enabled = body.enabled === false ? 0 : 1;
    const modelOrResource = String(body.model_or_resource || "").trim().slice(0, 120);
    const rawAllow = Array.isArray(body.tool_allowlist)
      ? body.tool_allowlist
      : String(body.tool_allowlist || "*").split(",");
    const toolAllowlist = rawAllow.map((x) => String(x || "").trim()).filter((x) => x && x.length <= 80).slice(0, 40);
    const safeConfig = body.config && typeof body.config === "object" && !Array.isArray(body.config)
      ? JSON.stringify(body.config).slice(0, 2000)
      : "{}";

    const id = newId("conn");
    const now = nowIso();
    await run(
      env,
      `INSERT INTO workspace_byo_connectors
        (id, workspace_id, kind, adapter, connection_mode, name, endpoint_url, model_or_resource, auth_type, auth_header_name, auth_secret_enc, secret_hint, secret_storage, read_only, enabled, tool_allowlist_json, discovered_json, config_json, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'{}',?,?,?,?)`,
      id,
      wctx.workspaceId,
      kind,
      adapter,
      connectionMode,
      name,
      vEnd.normalized,
      modelOrResource,
      authType,
      authHeaderName,
      encSecret,
      secretHint,
      secretStorage,
      readOnly,
      enabled,
      JSON.stringify(toolAllowlist.length ? toolAllowlist : ["*"]),
      safeConfig,
      wctx.user.id,
      now,
      now
    );

    await writeAudit(env, run, newId, nowIso, {
      workspaceId: wctx.workspaceId,
      connectorId: id,
      actorUserId: wctx.user.id,
      action: "create",
      status: "ok",
      latencyMs: 0,
      detail: `${kind}/${adapter} (${connectionMode}, ro=${readOnly})`,
    });

    const row = await one(env, "SELECT * FROM workspace_byo_connectors WHERE id = ?", id);
    return json({ ok: true, connector: serializeConnectorRow(row) }, 201);
  }

  // PATCH /api/workspaces/:slug/connectors/:id
  if (mOne && m === "PATCH") {
    if (!wctx.canManage) {
      return errorResponse(403, "workspace_owner_required", "Only Workspace owners/leads can modify connectors.");
    }
    const connId = mOne[2];
    const row = await one(env, "SELECT * FROM workspace_byo_connectors WHERE id = ? AND workspace_id = ?", connId, wctx.workspaceId);
    if (!row) return errorResponse(404, "connector_not_found", "Connector not found.");
    const body = await req.json().catch(() => ({}));
    const nextEnabled = typeof body.enabled === "boolean" ? (body.enabled ? 1 : 0) : row.enabled;
    const nextReadOnly = typeof body.read_only === "boolean" ? (body.read_only ? 1 : 0) : row.read_only;
    const nextName = body.name ? String(body.name).trim().slice(0, 80) : row.name;
    const nextResource = body.model_or_resource !== undefined ? String(body.model_or_resource).trim().slice(0, 120) : row.model_or_resource;
    let nextUrl = row.endpoint_url;
    if (body.endpoint_url !== undefined) {
      const v = validateConnectorEndpoint(body.endpoint_url, row.connection_mode);
      if (!v.ok) return errorResponse(400, "invalid_endpoint", v.reason);
      nextUrl = v.normalized;
    }
    let nextAllowJson = row.tool_allowlist_json;
    if (body.tool_allowlist !== undefined) {
      const list = (Array.isArray(body.tool_allowlist) ? body.tool_allowlist : String(body.tool_allowlist).split(","))
        .map((x) => String(x || "").trim()).filter((x) => x && x.length <= 80).slice(0, 40);
      nextAllowJson = JSON.stringify(list.length ? list : ["*"]);
    }
    let nextEnc = row.auth_secret_enc;
    let nextHint = row.secret_hint;
    if (body.clear_secret === true) {
      nextEnc = "";
      nextHint = "";
    } else if (body.secret && String(body.secret).trim()) {
      if (row.secret_storage === "browser_only") {
        return errorResponse(400, "secret_not_allowed_in_browser_only", "Cannot save server-side secret on a browser_only connector.");
      }
      try {
        const encOut = await encryptConnectorSecret(env, wctx.workspaceId, body.secret);
        nextEnc = encOut.enc;
        nextHint = encOut.hint;
      } catch (err) {
        return errorResponse(err.status || 503, err.code || "secret_encryption_unavailable", err.message);
      }
    }
    const now = nowIso();
    await run(
      env,
      `UPDATE workspace_byo_connectors
       SET name = ?, endpoint_url = ?, model_or_resource = ?, enabled = ?, read_only = ?, tool_allowlist_json = ?, auth_secret_enc = ?, secret_hint = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`,
      nextName,
      nextUrl,
      nextResource,
      nextEnabled,
      nextReadOnly,
      nextAllowJson,
      nextEnc,
      nextHint,
      now,
      connId,
      wctx.workspaceId
    );
    await writeAudit(env, run, newId, nowIso, {
      workspaceId: wctx.workspaceId,
      connectorId: connId,
      actorUserId: wctx.user.id,
      action: "update",
      status: "ok",
      latencyMs: 0,
      detail: `enabled=${nextEnabled} ro=${nextReadOnly}`,
    });
    const updated = await one(env, "SELECT * FROM workspace_byo_connectors WHERE id = ?", connId);
    return json({ ok: true, connector: serializeConnectorRow(updated) });
  }

  // DELETE /api/workspaces/:slug/connectors/:id
  if (mOne && m === "DELETE") {
    if (!wctx.canManage) {
      return errorResponse(403, "workspace_owner_required", "Only Workspace owners/leads can remove connectors.");
    }
    const connId = mOne[2];
    await run(env, "DELETE FROM workspace_byo_connectors WHERE id = ? AND workspace_id = ?", connId, wctx.workspaceId);
    await writeAudit(env, run, newId, nowIso, {
      workspaceId: wctx.workspaceId,
      connectorId: connId,
      actorUserId: wctx.user.id,
      action: "delete",
      status: "ok",
      latencyMs: 0,
      detail: "removed",
    });
    return json({ ok: true, deleted: connId });
  }

  // POST /api/workspaces/:slug/connectors/:id/probe
  if (mProbe && m === "POST") {
    const connId = mProbe[2];
    const row = await one(env, "SELECT * FROM workspace_byo_connectors WHERE id = ? AND workspace_id = ?", connId, wctx.workspaceId);
    if (!row) return errorResponse(404, "connector_not_found", "Connector not found.");
    const ephemeral = String(req.headers.get("x-byo-secret") || "").trim();
    const now = nowIso();
    let probe;
    try {
      probe = await probeSingleConnector(env, row, ephemeral, fetchImpl);
    } catch (err) {
      probe = {
        reachable: false,
        status: err.status || 502,
        latency_ms: 0,
        discovered: {},
        note: String((err && err.message) || "Probe failed").slice(0, 220),
      };
    }
    await run(
      env,
      `UPDATE workspace_byo_connectors
       SET last_probe_ok = ?, last_probe_note = ?, last_probe_ms = ?, last_probe_at = ?, discovered_json = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`,
      probe.reachable ? 1 : 0,
      String(probe.note || "").slice(0, 240),
      Math.max(0, Math.round(Number(probe.latency_ms) || 0)),
      now,
      JSON.stringify(probe.discovered || {}),
      now,
      connId,
      wctx.workspaceId
    );
    await writeAudit(env, run, newId, nowIso, {
      workspaceId: wctx.workspaceId,
      connectorId: connId,
      actorUserId: wctx.user.id,
      action: "probe",
      status: probe.reachable ? "ok" : "error",
      latencyMs: probe.latency_ms || 0,
      detail: probe.note || "",
    });
    return json({ ok: true, probe: { connector_id: connId, ...probe, probed_at: now } });
  }

  // POST /api/workspaces/:slug/connectors/:id/invoke
  if (mInvoke && m === "POST") {
    const connId = mInvoke[2];
    const row = await one(env, "SELECT * FROM workspace_byo_connectors WHERE id = ? AND workspace_id = ?", connId, wctx.workspaceId);
    if (!row) return errorResponse(404, "connector_not_found", "Connector not found.");
    if (!row.enabled) return errorResponse(403, "connector_disabled", "Enable this connector before invoking it.");
    if (row.connection_mode !== "edge_https") {
      return json({
        ok: true,
        local_only: true,
        connector_id: connId,
        note: "This connector runs directly from your browser or local adk tunnel — zero server relay needed.",
      });
    }
    const body = await req.json().catch(() => ({}));
    const ephemeral = String(req.headers.get("x-byo-secret") || "").trim();
    const secret = await resolveSecretForCall(env, row, ephemeral);
    const authHdrs = buildConnectorAuthHeaders(row, secret);
    const t0 = Date.now();

    if (row.kind === "mcp") {
      const toolName = String(body.tool || "").trim();
      if (!toolName) return errorResponse(400, "tool_required", "Provide tool name to invoke.");
      let allowlist = ["*"];
      try { allowlist = JSON.parse(row.tool_allowlist_json || '["*"]'); } catch {}
      if (!isToolAllowedByAllowlist(toolName, allowlist)) {
        await writeAudit(env, run, newId, nowIso, { workspaceId: wctx.workspaceId, connectorId: connId, actorUserId: wctx.user.id, action: "mcp_call", status: "blocked", latencyMs: 0, detail: `allowlist_denied:${toolName}` });
        return errorResponse(403, "tool_not_allowed", `Tool '${toolName}' is not in this connector's allowlist.`);
      }
      if (row.read_only && isMutatingMcpTool(toolName)) {
        await writeAudit(env, run, newId, nowIso, { workspaceId: wctx.workspaceId, connectorId: connId, actorUserId: wctx.user.id, action: "mcp_call", status: "blocked", latencyMs: 0, detail: `read_only_blocked:${toolName}` });
        return errorResponse(403, "read_only_blocked", `Connector is locked read-only; mutating tool '${toolName}' was blocked.`);
      }
      const r = await safeEdgeFetch(
        row.endpoint_url,
        {
          method: "POST",
          headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: toolName, arguments: (body.arguments && typeof body.arguments === "object") ? body.arguments : {} },
          }),
        },
        fetchImpl
      );
      await writeAudit(env, run, newId, nowIso, { workspaceId: wctx.workspaceId, connectorId: connId, actorUserId: wctx.user.id, action: "mcp_call", status: r.ok ? "ok" : "error", latencyMs: Date.now() - t0, detail: `${toolName} HTTP ${r.status}` });
      return json({ ok: r.ok, status: r.status, tool: toolName, result: r.json || r.text, truncated: r.truncated }, r.ok ? 200 : 502);
    }

    if (row.kind === "database") {
      if (row.adapter === "http_sql") {
        const sqlCheck = validateReadOnlySql(body.sql);
        if (!sqlCheck.ok) {
          await writeAudit(env, run, newId, nowIso, { workspaceId: wctx.workspaceId, connectorId: connId, actorUserId: wctx.user.id, action: "db_query", status: "blocked", latencyMs: 0, detail: sqlCheck.reason });
          return errorResponse(403, "sql_blocked", sqlCheck.reason);
        }
        const r = await safeEdgeFetch(
          row.endpoint_url,
          {
            method: "POST",
            headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ sql: sqlCheck.sql, read_only: true }),
          },
          fetchImpl
        );
        await writeAudit(env, run, newId, nowIso, { workspaceId: wctx.workspaceId, connectorId: connId, actorUserId: wctx.user.id, action: "db_query", status: r.ok ? "ok" : "error", latencyMs: Date.now() - t0, detail: `HTTP ${r.status}` });
        return json({ ok: r.ok, status: r.status, data: r.json || r.text, truncated: r.truncated }, r.ok ? 200 : 502);
      }
      if (row.adapter === "postgrest") {
        const table = String(body.table || row.model_or_resource || "").replace(/[^a-zA-Z0-9_]/g, "");
        if (!table) return errorResponse(400, "table_required", "Provide a table name.");
        const limit = Math.min(50, Math.max(1, Number(body.limit) || 10));
        const base = String(row.endpoint_url || "").replace(/\/+$/, "");
        const r = await safeEdgeFetch(
          `${base}/${encodeURIComponent(table)}?limit=${limit}`,
          { method: "GET", headers: { ...authHdrs, accept: "application/json" } },
          fetchImpl
        );
        await writeAudit(env, run, newId, nowIso, { workspaceId: wctx.workspaceId, connectorId: connId, actorUserId: wctx.user.id, action: "db_query", status: r.ok ? "ok" : "error", latencyMs: Date.now() - t0, detail: `${table} HTTP ${r.status}` });
        return json({ ok: r.ok, status: r.status, table, rows: r.json || [], truncated: r.truncated }, r.ok ? 200 : 502);
      }
    }

    if (row.kind === "knowledge") {
      const q = String(body.query || "").trim().slice(0, 600);
      if (!q) return errorResponse(400, "query_required", "Provide a search query.");
      const base = String(row.endpoint_url || "").replace(/\/+$/, "");
      let target = row.endpoint_url;
      let payload = { query: q, top_k: 5, limit: 5 };
      if (row.adapter === "meilisearch") {
        target = `${base}/indexes/${encodeURIComponent(row.model_or_resource || "docs")}/search`;
        payload = { q, limit: 5 };
      }
      const r = await safeEdgeFetch(
        target,
        { method: "POST", headers: { ...authHdrs, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(payload) },
        fetchImpl
      );
      const hits = r.ok ? normalizeKbHits(r.json, row.name) : [];
      await writeAudit(env, run, newId, nowIso, { workspaceId: wctx.workspaceId, connectorId: connId, actorUserId: wctx.user.id, action: "context_query", status: r.ok ? "ok" : "error", latencyMs: Date.now() - t0, detail: `${hits.length} hits` });
      return json({ ok: r.ok, status: r.status, hits, truncated: r.truncated }, r.ok ? 200 : 502);
    }

    return errorResponse(400, "unsupported_invoke", "Invoke supports mcp, knowledge, and database connectors.");
  }

  // POST /api/workspaces/:slug/connectors/context — Super-harness context aggregator
  if (mContext && m === "POST") {
    const body = await req.json().catch(() => ({}));
    const query = String(body.query || "").trim().slice(0, 1200);
    if (!query) return errorResponse(400, "query_required", "Provide a query.");
    const t0 = Date.now();
    const out = await gatherWorkspaceConnectorContext(env, wctx.workspaceId, query, {
      fetchImpl,
      connectorIds: Array.isArray(body.connector_ids) ? body.connector_ids : null,
      ephemeralSecrets: body.ephemeral_secrets && typeof body.ephemeral_secrets === "object" ? body.ephemeral_secrets : {},
    });
    await writeAudit(env, run, newId, nowIso, {
      workspaceId: wctx.workspaceId,
      connectorId: "harness_fanout",
      actorUserId: wctx.user.id,
      action: "context_query",
      status: "ok",
      latencyMs: Date.now() - t0,
      detail: `${out.lanes.length} lane(s), ${out.citations.length} citation(s)`,
    });
    return json({
      ok: true,
      workspace_slug: wctx.project.slug,
      lanes: out.lanes,
      citations: out.citations,
      context_block: out.context_block,
      has_edge_byo_llm: Boolean(out.byo_llm),
      local_connectors: out.local_connectors,
    });
  }

  return null;
}

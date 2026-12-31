// src/workspace-business-sync.js — Aither Business Desk Bi-Directional Workspace Sync & Bootstrap API
// Pure ES-module Cloudflare Worker handlers ready to mount in worker.js:
//   - ensureBusinessSyncTables(env)
//   - handleBusinessWorkspaceBootstrap(req, env, url)   POST /api/business/workspaces/bootstrap
//   - handleBusinessWorkspaceSync(req, env, url)        GET|POST /api/business/workspaces/:slug/sync
//
// Security invariants:
//   - Per-tenant derived HMAC-SHA256 keys: k_slug = HMAC(master, "aither-business-sync:v1:" + slug)
//     so one tenant's credentials can never authenticate against another tenant.
//   - Mandatory replay-guarded timestamped signatures (`t=<unix_sec>,v1=<hex>`) covering the
//     timestamp inside the HMAC; untimestamped `sha256=<hex>` rejected fail-closed with 401
//     `timestamp_required`.
//   - Canonical strict slug validation (`^[a-z0-9][a-z0-9-]{0,47}$`) aligned with business_flavor,
//     directory, and room-bridges (zero path traversal, zero underscores).
//   - Atomic compare-and-swap (CAS) ETag enforcement (`UPDATE ... AND etag = ?` + `INSERT OR IGNORE`
//     with `meta.changes` verification) returning HTTP 409 with both versions on any conflict or
//     concurrent write race (never silently clobbers).

const businessSyncTablesReady = new WeakSet();

export const SIGNATURE_HEADER = "X-Aither-Sync-Signature";
export const TIMESTAMP_HEADER = "X-Aither-Sync-Timestamp";
export const TENANT_KEY_DOMAIN = "aither-business-sync:v1:";
export const DEFAULT_MAX_SKEW_SECONDS = 300;
const MAX_SYNC_BODY_BYTES = 1024 * 1024; // 1 MiB
const MAX_DOCS_PER_SYNC = 250;

// Canonical slug regex matching adk.business_flavor._SLUG_RE
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const DOC_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const SHA256_SIG_RE = /^sha256=([a-f0-9]{64})$/;
const TS_SIG_RE = /^t=(\d{1,16}),v1=([a-f0-9]{64})$/;

const VALID_PRIVACY_MODES = new Set(["sovereign", "balanced", "managed"]);
const VALID_SOURCE_PLANES = new Set(["local_desk", "genesis_strata", "openaw_d1", "aitherium_veil"]);
const VALID_DOC_KINDS = new Set(["doc", "proposal", "sheet", "brain_summary", "note", "sop", "kb_article", "incident_runbook"]);

const SYNC_PATH_RE = /^\/api\/business\/workspaces\/([^/]+)\/sync\/?$/;

// ── Pure JSON / Crypto Helpers ────────────────────────────────────────────

function jsonResp(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function errorResp(status, code, message, extra = {}) {
  return jsonResp({ ok: false, error: { code, message }, ...extra }, status);
}

function nowIso() {
  return new Date().toISOString();
}

function parseJsonSafe(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function toHex(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualStr(a, b) {
  const sa = String(a ?? "");
  const sb = String(b ?? "");
  if (sa.length === 0 || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

export async function computeSha256Hex(input) {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(digest);
}

export function makeDocEtag(sha256Hex, version = 1) {
  const v = Math.max(1, Number.parseInt(String(version || 1), 10) || 1);
  return `"${String(sha256Hex).slice(0, 16)}-v${v}"`;
}

async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const data = typeof message === "string" ? enc.encode(message) : message;
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return toHex(sig);
}

function validateSlug(raw) {
  if (typeof raw !== "string") return null;
  if (raw !== raw.trim()) return null;
  if (raw.includes("\0") || raw.includes("/") || raw.includes("\\") || raw.includes("..") || raw.startsWith(".")) {
    return null;
  }
  const clean = raw.toLowerCase();
  if (!clean || !SLUG_RE.test(clean)) return null;
  return clean;
}

export async function deriveTenantSyncKey(masterSecret, tenantSlug) {
  const cleanMaster = String(masterSecret || "").trim();
  if (!cleanMaster) {
    throw new Error("masterSecret is required (fail-closed)");
  }
  const slug = validateSlug(tenantSlug);
  if (!slug) {
    throw new Error(`invalid tenantSlug: ${String(tenantSlug)}`);
  }
  return hmacSha256Hex(cleanMaster, `${TENANT_KEY_DOMAIN}${slug}`);
}

export async function signSyncEnvelope(
  payload,
  secret,
  { timestamp = Math.floor(Date.now() / 1000) } = {}
) {
  const cleanSecret = String(secret || "").trim();
  if (!cleanSecret) {
    throw new Error("sync secret is required (fail-closed)");
  }
  const ts = Math.trunc(Number(timestamp));
  if (!Number.isFinite(ts) || ts < 0) {
    throw new Error("valid non-negative unix timestamp is required");
  }
  const rawBody = typeof payload === "string" ? payload : JSON.stringify(payload);
  const sha256 = await computeSha256Hex(rawBody);
  const mac = await hmacSha256Hex(cleanSecret, `${ts}.${rawBody}`);
  const signature = `t=${ts},v1=${mac}`;
  const headers = {
    "content-type": "application/json",
    [SIGNATURE_HEADER]: signature,
    [TIMESTAMP_HEADER]: String(ts),
  };
  return { rawBody, signature, sha256, timestamp: ts, headers };
}

export async function signSyncGetRequest(
  pathWithQuery,
  secret,
  { timestamp = Math.floor(Date.now() / 1000) } = {}
) {
  if (typeof pathWithQuery !== "string" || !pathWithQuery.startsWith("/")) {
    throw new Error("pathWithQuery must start with '/'");
  }
  const env = await signSyncEnvelope(`GET ${pathWithQuery}`, secret, { timestamp });
  delete env.headers["content-type"];
  return env;
}

export async function verifySyncEnvelope(
  rawBody,
  signatureHeader,
  secret,
  { maxSkewSeconds = DEFAULT_MAX_SKEW_SECONDS, nowMs = Date.now(), allowUntimestamped = false } = {}
) {
  const cleanSecret = String(secret || "").trim();
  if (!cleanSecret) {
    return { ok: false, code: "sync_not_configured", message: "Sync HMAC secret is not configured" };
  }
  if (typeof rawBody !== "string") {
    return { ok: false, code: "invalid_body", message: "Body must be string" };
  }
  const sig = String(signatureHeader || "").trim();
  if (!sig) {
    return { ok: false, code: "missing_signature", message: `Missing ${SIGNATURE_HEADER} header` };
  }

  const nowSec = nowMs / 1000;
  const skew = Math.max(0, Number(maxSkewSeconds) || DEFAULT_MAX_SKEW_SECONDS);

  const tsMatch = TS_SIG_RE.exec(sig);
  if (tsMatch) {
    const tsVal = Number(tsMatch[1]);
    const providedHex = tsMatch[2];
    if (!Number.isFinite(tsVal) || Math.abs(nowSec - tsVal) > skew) {
      return { ok: false, code: "replay_window_exceeded", message: "Sync signature timestamp outside replay window" };
    }
    const expected = await hmacSha256Hex(cleanSecret, `${tsVal}.${rawBody}`);
    if (!timingSafeEqualStr(expected, providedHex)) {
      return { ok: false, code: "invalid_signature", message: "HMAC signature verification failed" };
    }
    return { ok: true, mode: "timestamped", timestamp: tsVal };
  }

  const shaMatch = SHA256_SIG_RE.exec(sig);
  if (shaMatch) {
    if (!allowUntimestamped) {
      return {
        ok: false,
        code: "timestamp_required",
        message: "Untimestamped sha256= signatures are rejected; send replay-guarded t=<unix_sec>,v1=<hex>",
      };
    }
    const providedHex = shaMatch[1];
    const expected = await hmacSha256Hex(cleanSecret, rawBody);
    if (!timingSafeEqualStr(expected, providedHex)) {
      return { ok: false, code: "invalid_signature", message: "HMAC signature verification failed" };
    }
    return { ok: true, mode: "sha256" };
  }

  return { ok: false, code: "invalid_signature", message: "Malformed X-Aither-Sync-Signature header" };
}

function resolveMasterSyncSecret(env) {
  return String((env && (env.AITHER_BUSINESS_SYNC_SECRET || env.BUSINESS_SYNC_HMAC_SECRET)) || "").trim();
}

function validateDocId(raw) {
  if (typeof raw !== "string") return null;
  const clean = raw.trim();
  if (!clean || clean.includes("..") || clean.includes("/") || clean.includes("\\") || clean.includes("\0")) {
    return null;
  }
  if (!DOC_ID_RE.test(clean)) return null;
  return clean;
}

function parseIsoMs(value) {
  if (!value || typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sanitizeManifestForStorage(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const forbidden = /(secret|password|token|api_key|private_key)/i;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (forbidden.test(k) && !k.endsWith("_ref")) continue;
    out[k] = v;
  }
  return out;
}

function formatWorkspaceRow(row) {
  if (!row) return null;
  return {
    slug: row.slug,
    tenant_slug: row.tenant_slug,
    workspace_slug: row.slug,
    business_name: row.business_name,
    base_id: row.base_id,
    privacy_mode: row.privacy_mode,
    departments: parseJsonSafe(row.departments_json, []),
    manifest: parseJsonSafe(row.manifest_json, {}),
    room_config: parseJsonSafe(row.room_config_json, {}),
    aitherone_project_slug: row.aitherone_project_slug,
    cloud_egress_bytes: Number(row.cloud_egress_bytes || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_synced_at: row.last_synced_at || null,
  };
}

function formatDocRow(row) {
  if (!row) return null;
  return {
    tenant_slug: row.tenant_slug,
    doc_id: row.doc_id,
    kind: row.kind,
    collection: row.collection,
    title: row.title,
    content: row.content,
    metadata: parseJsonSafe(row.metadata_json, {}),
    etag: row.etag,
    sha256: row.sha256,
    version: Number(row.version || 1),
    source_plane: row.source_plane,
    deleted: Boolean(row.deleted),
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_synced_at: row.last_synced_at,
  };
}

async function readRawJsonBody(req) {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  if (!ct.startsWith("application/json")) {
    return { error: errorResp(415, "unsupported_media_type", "Content-Type must be application/json") };
  }
  const rawBody = await req.text();
  const byteLen = new TextEncoder().encode(rawBody).byteLength;
  if (byteLen > MAX_SYNC_BODY_BYTES) {
    return { error: errorResp(413, "payload_too_large", `Sync payload exceeds ${MAX_SYNC_BODY_BYTES} bytes`) };
  }
  return { rawBody };
}

// ── 1. D1 Schema Initialization ───────────────────────────────────────────

export async function ensureBusinessSyncTables(env) {
  if (!env || !env.DB || businessSyncTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS business_workspaces (
      slug TEXT PRIMARY KEY,
      tenant_slug TEXT NOT NULL UNIQUE,
      business_name TEXT NOT NULL,
      base_id TEXT NOT NULL,
      privacy_mode TEXT NOT NULL DEFAULT 'sovereign' CHECK (privacy_mode IN ('sovereign','balanced','managed')),
      departments_json TEXT NOT NULL DEFAULT '[]',
      manifest_json TEXT NOT NULL DEFAULT '{}',
      room_config_json TEXT NOT NULL DEFAULT '{}',
      aitherone_project_slug TEXT NOT NULL,
      cloud_egress_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_synced_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS business_sync_docs (
      tenant_slug TEXT NOT NULL,
      doc_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'doc' CHECK (kind IN ('doc','proposal','sheet','brain_summary','note','sop','kb_article','incident_runbook')),
      collection TEXT NOT NULL DEFAULT 'company_brain',
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      etag TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      source_plane TEXT NOT NULL DEFAULT 'local_desk' CHECK (source_plane IN ('local_desk','genesis_strata','openaw_d1','aitherium_veil')),
      deleted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_synced_at TEXT NOT NULL,
      PRIMARY KEY (tenant_slug, doc_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_biz_sync_docs_tenant_updated ON business_sync_docs(tenant_slug, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_biz_sync_docs_tenant_kind ON business_sync_docs(tenant_slug, kind)`,
    `CREATE INDEX IF NOT EXISTS idx_biz_sync_docs_sha256 ON business_sync_docs(tenant_slug, sha256)`,
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  businessSyncTablesReady.add(env.DB);
}

// ── 2. POST /api/business/workspaces/bootstrap ────────────────────────────

export async function handleBusinessWorkspaceBootstrap(req, env, url) {
  if (req.method !== "POST") {
    return errorResp(405, "method_not_allowed", "Use POST for workspace bootstrap", {
      allow: "POST",
    });
  }
  if (!env || !env.DB) {
    return errorResp(503, "db_unavailable", "D1 database binding is unavailable");
  }
  const masterSecret = resolveMasterSyncSecret(env);
  if (!masterSecret) {
    return errorResp(503, "sync_not_configured", "Business sync HMAC secret is not configured");
  }

  const readRes = await readRawJsonBody(req);
  if (readRes.error) return readRes.error;
  const { rawBody } = readRes;

  // Parse and validate tenant slug first so we derive & verify the tenant-scoped key k_slug
  let body;
  try {
    body = JSON.parse(rawBody || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not object");
  } catch {
    return errorResp(400, "bad_json", "Request body must be a JSON object");
  }

  const slug = validateSlug(body.tenant_slug ?? body.workspace_slug ?? body.slug);
  if (!slug) {
    return errorResp(
      400,
      "invalid_slug",
      "Valid tenant_slug (lowercase alphanumeric/hyphen, 1..48 chars) is required"
    );
  }

  const tenantKey = await deriveTenantSyncKey(masterSecret, slug);
  const verify = await verifySyncEnvelope(
    rawBody,
    req.headers.get(SIGNATURE_HEADER),
    tenantKey,
    { allowUntimestamped: false }
  );
  if (!verify.ok) {
    return errorResp(401, verify.code, verify.message);
  }

  const businessName = typeof body.business_name === "string" ? body.business_name.trim() : "";
  if (!businessName || businessName.length > 120) {
    return errorResp(400, "invalid_business_name", "business_name is required (1..120 chars)");
  }

  const privacyMode = String(body.privacy_mode || "sovereign").trim().toLowerCase();
  if (!VALID_PRIVACY_MODES.has(privacyMode)) {
    return errorResp(400, "invalid_privacy_mode", "privacy_mode must be sovereign, balanced, or managed");
  }

  const departments = Array.isArray(body.departments)
    ? [...new Set(body.departments.map((d) => String(d || "").trim().toLowerCase()).filter((d) => SLUG_RE.test(d)))]
    : [];
  const manifest = sanitizeManifestForStorage(body.manifest);
  const roomConfig = sanitizeManifestForStorage(body.room_config);
  const baseId = `${slug}_company`;
  const now = nowIso();

  await ensureBusinessSyncTables(env);

  const existing = await env.DB.prepare("SELECT * FROM business_workspaces WHERE slug = ?")
    .bind(slug)
    .first();

  let created = false;
  if (!existing) {
    created = true;
    await env.DB.prepare(
      `INSERT INTO business_workspaces
        (slug, tenant_slug, business_name, base_id, privacy_mode, departments_json, manifest_json, room_config_json, aitherone_project_slug, cloud_egress_bytes, created_at, updated_at, last_synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)`
    )
      .bind(
        slug,
        slug,
        businessName,
        baseId,
        privacyMode,
        JSON.stringify(departments),
        JSON.stringify(manifest),
        JSON.stringify(roomConfig),
        slug,
        now,
        now
      )
      .run();
  } else {
    await env.DB.prepare(
      `UPDATE business_workspaces
       SET business_name = ?, privacy_mode = ?, departments_json = ?, manifest_json = ?, room_config_json = ?, updated_at = ?
       WHERE slug = ?`
    )
      .bind(
        businessName,
        privacyMode,
        JSON.stringify(departments),
        JSON.stringify(manifest),
        JSON.stringify(roomConfig),
        now,
        slug
      )
      .run();
  }

  let seededDocsCount = 0;
  if (Array.isArray(body.initial_docs) && body.initial_docs.length > 0) {
    if (body.initial_docs.length > MAX_DOCS_PER_SYNC) {
      return errorResp(400, "too_many_docs", `initial_docs exceeds limit of ${MAX_DOCS_PER_SYNC}`);
    }
    const insertStmts = [];
    for (const item of body.initial_docs) {
      if (!item || typeof item !== "object") continue;
      const docId = validateDocId(item.doc_id ?? item.id);
      if (!docId) {
        return errorResp(400, "invalid_doc_id", "initial_docs contains invalid doc_id");
      }
      const kind = VALID_DOC_KINDS.has(item.kind) ? item.kind : "doc";
      const collection = typeof item.collection === "string" && item.collection.trim()
        ? item.collection.trim().slice(0, 64)
        : "company_brain";
      const title = typeof item.title === "string" ? item.title.trim().slice(0, 200) : docId;
      const content = typeof item.content === "string" ? item.content : JSON.stringify(item.content ?? "");
      const meta = sanitizeManifestForStorage(item.metadata);
      const sourcePlane = VALID_SOURCE_PLANES.has(item.source_plane) ? item.source_plane : "local_desk";
      const digest = await computeSha256Hex(content);
      const etag = makeDocEtag(digest, 1);
      insertStmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO business_sync_docs
            (tenant_slug, doc_id, kind, collection, title, content, metadata_json, etag, sha256, version, source_plane, deleted, created_at, updated_at, last_synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?)`
        ).bind(
          slug,
          docId,
          kind,
          collection,
          title,
          content,
          JSON.stringify(meta),
          etag,
          digest,
          sourcePlane,
          now,
          now,
          now
        )
      );
    }
    if (insertStmts.length > 0) {
      const results = await env.DB.batch(insertStmts);
      for (const r of results) {
        seededDocsCount += Number((r && r.meta && r.meta.changes) || 0);
      }
    }
  }

  const row = await env.DB.prepare("SELECT * FROM business_workspaces WHERE slug = ?")
    .bind(slug)
    .first();
  const origin = String((env && env.APP_ORIGIN) || (url && url.origin) || "https://www.openaw.org").replace(/\/+$/, "");

  return jsonResp(
    {
      ok: true,
      created,
      idempotent: !created,
      tenant_slug: slug,
      workspace_slug: slug,
      business_name: businessName,
      base_id: baseId,
      privacy_mode: privacyMode,
      departments,
      seeded_docs: seededDocsCount,
      aitherone_url: `${origin}/one?project=${slug}`,
      sync_url: `${origin}/api/business/workspaces/${slug}/sync`,
      workspace: formatWorkspaceRow(row),
    },
    created ? 201 : 200
  );
}

// ── 3. GET / POST /api/business/workspaces/:slug/sync ─────────────────────

function extractSlugFromSyncUrl(url) {
  const pathname = url && typeof url.pathname === "string" ? url.pathname : "";
  const match = SYNC_PATH_RE.exec(pathname);
  if (!match) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return validateSlug(decoded);
}

export async function handleBusinessWorkspaceSync(req, env, url) {
  if (req.method !== "GET" && req.method !== "POST") {
    return errorResp(405, "method_not_allowed", "Use GET or POST for workspace sync", {
      allow: "GET, POST",
    });
  }
  if (!env || !env.DB) {
    return errorResp(503, "db_unavailable", "D1 database binding is unavailable");
  }
  const masterSecret = resolveMasterSyncSecret(env);
  if (!masterSecret) {
    return errorResp(503, "sync_not_configured", "Business sync HMAC secret is not configured");
  }

  const parsedUrl = url instanceof URL ? url : new URL(req.url);
  const slug = extractSlugFromSyncUrl(parsedUrl);
  if (!slug) {
    return errorResp(400, "invalid_slug", "Invalid workspace slug in sync route");
  }

  const tenantKey = await deriveTenantSyncKey(masterSecret, slug);

  // ── GET: Pull remote state ────────────────────────────────────────────
  if (req.method === "GET") {
    const signingTarget = `GET ${parsedUrl.pathname}${parsedUrl.search}`;
    const verify = await verifySyncEnvelope(
      signingTarget,
      req.headers.get(SIGNATURE_HEADER),
      tenantKey,
      { allowUntimestamped: false }
    );
    if (!verify.ok) {
      return errorResp(401, verify.code, verify.message);
    }

    await ensureBusinessSyncTables(env);

    const ws = await env.DB.prepare("SELECT * FROM business_workspaces WHERE slug = ?")
      .bind(slug)
      .first();
    if (!ws) {
      return errorResp(404, "workspace_not_found", `Workspace '${slug}' is not provisioned`);
    }

    const since = (parsedUrl.searchParams.get("since") || "").trim();
    const kind = (parsedUrl.searchParams.get("kind") || "").trim();
    const collection = (parsedUrl.searchParams.get("collection") || "").trim();
    const includeDeleted = parsedUrl.searchParams.get("include_deleted") === "1" || Boolean(since);

    if (kind && !VALID_DOC_KINDS.has(kind)) {
      return errorResp(400, "invalid_kind", `Unsupported doc kind '${kind}'`);
    }

    const clauses = ["tenant_slug = ?"];
    const args = [slug];
    if (since) {
      clauses.push("updated_at > ?");
      args.push(since);
    }
    if (kind) {
      clauses.push("kind = ?");
      args.push(kind);
    }
    if (collection) {
      clauses.push("collection = ?");
      args.push(collection);
    }
    if (!includeDeleted) {
      clauses.push("deleted = 0");
    }

    const res = await env.DB.prepare(
      `SELECT * FROM business_sync_docs WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC, doc_id ASC`
    )
      .bind(...args)
      .all();
    const docs = (res.results || []).map(formatDocRow);

    return jsonResp({
      ok: true,
      tenant_slug: slug,
      workspace_slug: slug,
      server_time: nowIso(),
      workspace: formatWorkspaceRow(ws),
      count: docs.length,
      documents: docs,
    });
  }

  // ── POST: Bidirectional push + pull with CAS ETag conflict detection ──
  const readRes = await readRawJsonBody(req);
  if (readRes.error) return readRes.error;
  const { rawBody } = readRes;

  const verify = await verifySyncEnvelope(
    rawBody,
    req.headers.get(SIGNATURE_HEADER),
    tenantKey,
    { allowUntimestamped: false }
  );
  if (!verify.ok) {
    return errorResp(401, verify.code, verify.message);
  }

  let body;
  try {
    body = JSON.parse(rawBody || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not object");
  } catch {
    return errorResp(400, "bad_json", "Request body must be a JSON object");
  }

  const bodySlugRaw = body.tenant_slug ?? body.workspace_slug;
  if (bodySlugRaw !== undefined && bodySlugRaw !== null && String(bodySlugRaw).trim() !== "") {
    const bodySlug = validateSlug(String(bodySlugRaw));
    if (!bodySlug || bodySlug !== slug) {
      return errorResp(400, "slug_mismatch", "Body tenant_slug does not match URL workspace slug");
    }
  }

  await ensureBusinessSyncTables(env);

  const ws = await env.DB.prepare("SELECT * FROM business_workspaces WHERE slug = ?")
    .bind(slug)
    .first();
  if (!ws) {
    return errorResp(404, "workspace_not_found", `Workspace '${slug}' is not provisioned`);
  }

  const sourcePlane = String(body.source_plane || "local_desk").trim();
  if (!VALID_SOURCE_PLANES.has(sourcePlane)) {
    return errorResp(400, "invalid_source_plane", `Unsupported source_plane '${sourcePlane}'`);
  }

  const rawDocs = Array.isArray(body.documents)
    ? body.documents
    : Array.isArray(body.push)
      ? body.push
      : [];
  if (rawDocs.length > MAX_DOCS_PER_SYNC) {
    return errorResp(400, "too_many_docs", `Sync batch exceeds max of ${MAX_DOCS_PER_SYNC} documents`);
  }

  const ifMatchHeader = (req.headers.get("if-match") || "").trim();
  const serverTime = nowIso();
  const stagedOps = [];
  const stagedMeta = [];
  const unchangedIds = [];
  const conflicts = [];
  const pushedDocIds = new Set();

  for (const rawDoc of rawDocs) {
    if (!rawDoc || typeof rawDoc !== "object" || Array.isArray(rawDoc)) {
      return errorResp(400, "invalid_document", "Each document entry must be a JSON object");
    }
    const docId = validateDocId(rawDoc.doc_id ?? rawDoc.id);
    if (!docId) {
      return errorResp(400, "invalid_doc_id", "Document has missing or invalid doc_id");
    }
    if (pushedDocIds.has(docId)) {
      return errorResp(400, "duplicate_doc_id", `Duplicate doc_id '${docId}' in single sync batch`);
    }
    pushedDocIds.add(docId);

    const kind = String(rawDoc.kind || "doc").trim();
    if (!VALID_DOC_KINDS.has(kind)) {
      return errorResp(400, "invalid_kind", `Unsupported kind '${kind}' for doc '${docId}'`);
    }
    const collection = typeof rawDoc.collection === "string" && rawDoc.collection.trim()
      ? rawDoc.collection.trim().slice(0, 64)
      : kind === "brain_summary"
        ? "company_brain"
        : kind === "sheet"
          ? "sheets"
          : kind === "proposal"
            ? "proposals"
            : "docs_and_notes";
    const title = typeof rawDoc.title === "string" ? rawDoc.title.trim().slice(0, 200) : docId;
    const content = typeof rawDoc.content === "string" ? rawDoc.content : JSON.stringify(rawDoc.content ?? "");
    const metadata = sanitizeManifestForStorage(rawDoc.metadata);
    const docSourcePlane = rawDoc.source_plane ? String(rawDoc.source_plane).trim() : sourcePlane;
    if (!VALID_SOURCE_PLANES.has(docSourcePlane)) {
      return errorResp(400, "invalid_source_plane", `Unsupported source_plane '${docSourcePlane}'`);
    }
    const deleted = Boolean(rawDoc.deleted);

    const computedSha = await computeSha256Hex(content);
    if (rawDoc.sha256 !== undefined && rawDoc.sha256 !== null && String(rawDoc.sha256).trim() !== "") {
      const declared = String(rawDoc.sha256).trim().toLowerCase();
      if (!SHA256_HEX_RE.test(declared) || declared !== computedSha) {
        return errorResp(400, "sha256_mismatch", `Declared sha256 does not match content for '${docId}'`);
      }
    }

    const expectedEtag = String(
      rawDoc.expected_etag ?? rawDoc.base_etag ?? (rawDocs.length === 1 ? ifMatchHeader : "") ?? ""
    ).trim();
    const baseSha256 = String(rawDoc.base_sha256 || "").trim().toLowerCase();
    const clientLastSyncedAt = typeof rawDoc.last_synced_at === "string" ? rawDoc.last_synced_at.trim() : "";

    const existing = await env.DB.prepare(
      "SELECT * FROM business_sync_docs WHERE tenant_slug = ? AND doc_id = ?"
    )
      .bind(slug, docId)
      .first();

    const incomingSnapshot = {
      doc_id: docId,
      kind,
      collection,
      title,
      content,
      metadata,
      sha256: computedSha,
      source_plane: docSourcePlane,
      deleted,
      expected_etag: expectedEtag || null,
      base_sha256: baseSha256 || null,
      updated_at: typeof rawDoc.updated_at === "string" ? rawDoc.updated_at : serverTime,
      last_synced_at: clientLastSyncedAt || null,
    };

    if (!existing) {
      if (expectedEtag && expectedEtag !== "*") {
        conflicts.push({
          doc_id: docId,
          reason: "expected_etag_not_found",
          expected_etag: expectedEtag,
          remote_etag: null,
          incoming: incomingSnapshot,
          remote: null,
        });
        continue;
      }
      const etag = makeDocEtag(computedSha, 1);
      // INSERT OR IGNORE protects against concurrent creation races (checked via meta.changes)
      stagedOps.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO business_sync_docs
            (tenant_slug, doc_id, kind, collection, title, content, metadata_json, etag, sha256, version, source_plane, deleted, created_at, updated_at, last_synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
        ).bind(
          slug,
          docId,
          kind,
          collection,
          title,
          content,
          JSON.stringify(metadata),
          etag,
          computedSha,
          docSourcePlane,
          deleted ? 1 : 0,
          serverTime,
          serverTime,
          serverTime
        )
      );
      stagedMeta.push({
        docId,
        expectedEtag: null,
        incoming: incomingSnapshot,
        appliedEntry: {
          doc_id: docId,
          action: "created",
          kind,
          collection,
          etag,
          sha256: computedSha,
          version: 1,
          source_plane: docSourcePlane,
          updated_at: serverTime,
        },
      });
      continue;
    }

    if (existing.sha256 === computedSha && Boolean(existing.deleted) === deleted) {
      unchangedIds.push(docId);
      continue;
    }

    let conflictReason = null;
    if (expectedEtag && expectedEtag !== "*") {
      if (expectedEtag !== existing.etag) {
        conflictReason = "etag_mismatch";
      }
    } else if (baseSha256) {
      if (baseSha256 !== existing.sha256) {
        conflictReason = "base_sha256_mismatch";
      }
    } else if (clientLastSyncedAt) {
      const syncMs = parseIsoMs(clientLastSyncedAt);
      const remoteMs = parseIsoMs(existing.updated_at);
      if (syncMs === null || remoteMs === null || remoteMs > syncMs) {
        conflictReason = "concurrent_remote_edit";
      }
    } else {
      conflictReason = "missing_precondition_etag";
    }

    if (conflictReason) {
      conflicts.push({
        doc_id: docId,
        reason: conflictReason,
        expected_etag: expectedEtag || null,
        remote_etag: existing.etag,
        incoming: incomingSnapshot,
        remote: formatDocRow(existing),
      });
      continue;
    }

    const nextVersion = Number(existing.version || 1) + 1;
    const nextEtag = makeDocEtag(computedSha, nextVersion);
    // Optimistic CAS guard: AND etag = existing.etag ensures a concurrent writer is never silently clobbered!
    stagedOps.push(
      env.DB.prepare(
        `UPDATE business_sync_docs
         SET kind = ?, collection = ?, title = ?, content = ?, metadata_json = ?, etag = ?, sha256 = ?, version = ?, source_plane = ?, deleted = ?, updated_at = ?, last_synced_at = ?
         WHERE tenant_slug = ? AND doc_id = ? AND etag = ?`
      ).bind(
        kind,
        collection,
        title,
        content,
        JSON.stringify(metadata),
        nextEtag,
        computedSha,
        nextVersion,
        docSourcePlane,
        deleted ? 1 : 0,
        serverTime,
        serverTime,
        slug,
        docId,
        existing.etag
      )
    );
    stagedMeta.push({
      docId,
      expectedEtag: existing.etag,
      incoming: incomingSnapshot,
      appliedEntry: {
        doc_id: docId,
        action: deleted ? "deleted" : "updated",
        kind,
        collection,
        etag: nextEtag,
        sha256: computedSha,
        version: nextVersion,
        source_plane: docSourcePlane,
        updated_at: serverTime,
      },
    });
  }

  const since = typeof body.since === "string" ? body.since.trim() : "";
  const fetchPullRows = async () =>
    since
      ? await env.DB.prepare(
          "SELECT * FROM business_sync_docs WHERE tenant_slug = ? AND updated_at > ? ORDER BY updated_at DESC, doc_id ASC"
        )
          .bind(slug, since)
          .all()
      : await env.DB.prepare(
          "SELECT * FROM business_sync_docs WHERE tenant_slug = ? ORDER BY updated_at DESC, doc_id ASC"
        )
          .bind(slug)
          .all();

  if (conflicts.length > 0) {
    const pullRes = await fetchPullRows();
    return jsonResp(
      {
        ok: false,
        error: {
          code: "sync_conflict",
          message: `${conflicts.length} document conflict(s) detected; resolve using returned local/remote versions and retry with updated expected_etag`,
        },
        tenant_slug: slug,
        workspace_slug: slug,
        server_time: serverTime,
        applied: [],
        unchanged: unchangedIds,
        conflicts,
        pull: (pullRes.results || []).map(formatDocRow),
      },
      409
    );
  }

  // Execute staged CAS writes and inspect per-statement meta.changes to catch concurrent races
  const committedApplied = [];
  const casConflicts = [];

  if (stagedOps.length > 0) {
    const batchResults = await env.DB.batch(stagedOps);
    for (let i = 0; i < stagedMeta.length; i++) {
      const meta = stagedMeta[i];
      const result = batchResults[i];
      const changes = Number((result && result.meta && result.meta.changes) || 0);
      if (changes > 0) {
        committedApplied.push(meta.appliedEntry);
      } else {
        const latestRow = await env.DB.prepare(
          "SELECT * FROM business_sync_docs WHERE tenant_slug = ? AND doc_id = ?"
        )
          .bind(slug, meta.docId)
          .first();
        casConflicts.push({
          doc_id: meta.docId,
          reason: "concurrent_cas_conflict",
          expected_etag: meta.expectedEtag,
          remote_etag: latestRow ? latestRow.etag : null,
          incoming: meta.incoming,
          remote: formatDocRow(latestRow),
        });
      }
    }
  }

  if (casConflicts.length > 0) {
    const pullRes = await fetchPullRows();
    return jsonResp(
      {
        ok: false,
        error: {
          code: "sync_conflict",
          message: `${casConflicts.length} concurrent write conflict(s) detected via CAS; re-sync with returned remote versions`,
        },
        tenant_slug: slug,
        workspace_slug: slug,
        server_time: serverTime,
        applied: committedApplied,
        unchanged: unchangedIds,
        conflicts: casConflicts,
        pull: (pullRes.results || []).map(formatDocRow),
      },
      409
    );
  }

  await env.DB.prepare(
    "UPDATE business_workspaces SET last_synced_at = ?, updated_at = ? WHERE slug = ?"
  )
    .bind(serverTime, serverTime, slug)
    .run();

  const pullRes = await fetchPullRows();
  const pullDocs = (pullRes.results || [])
    .filter((row) => !pushedDocIds.has(row.doc_id))
    .map(formatDocRow);

  return jsonResp({
    ok: true,
    tenant_slug: slug,
    workspace_slug: slug,
    source_plane: sourcePlane,
    server_time: serverTime,
    applied: committedApplied,
    unchanged: unchangedIds,
    conflicts: [],
    pull: pullDocs,
  });
}

// ── Convenience Route Dispatcher for worker.js mounting ───────────────────

export async function handleBusinessSyncRoute(req, env, url) {
  const parsedUrl = url instanceof URL ? url : new URL(req.url);
  const p = parsedUrl.pathname;
  if (p === "/api/business/workspaces/bootstrap" || p === "/api/business/workspaces/bootstrap/") {
    return handleBusinessWorkspaceBootstrap(req, env, parsedUrl);
  }
  if (SYNC_PATH_RE.test(p)) {
    return handleBusinessWorkspaceSync(req, env, parsedUrl);
  }
  return null;
}

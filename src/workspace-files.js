// src/workspace-files.js — Identity- & Tenant/Workspace-Scoped File Uploads & Downloads
// Supports ANY file type (PDF, DOCX, XLSX, CSV, TXT, MD, JSON, ZIP, code, audio, images, etc.)
// backed by Cloudflare R2 (env.STRATA_CACHE) with D1 metadata + D1 blob fallback for local/test runs.
//
// Fail-closed Security Contract (Identity + Tenant/Workspace Isolation):
//   - Signed-out visitors can NEVER list or download files:
//       * Private / family workspaces return 404 to signed-out callers and non-members.
//       * Public workspaces return 401 to signed-out callers and 403 to non-members.
//       * /api/me/files returns 401 to signed-out callers and 404 to any other user.
//   - Personal / chat attachments (scope='private', default for /api/me/files and all public
//     workspaces unless explicitly shared by a maintainer) are strictly private to owner_user_id
//     (canonical identity) or site admin. Other workspace members NEVER see or open them.
//   - Workspace-shared files (scope='workspace') are strictly scoped to verified members of
//     that exact project_id / tenant_id and NEVER served with public Cache-Control.
//   - Downloads ALWAYS enforce Cache-Control: private, no-store, X-Content-Type-Options: nosniff,
//     CSP sandbox, and Content-Disposition: attachment (inline ONLY for verified raster images).

const filesTableReady = new WeakSet();

export const MAX_WORKSPACE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB when R2 STRATA_CACHE is bound
export const MAX_WORKSPACE_FILE_D1_BYTES = 2 * 1024 * 1024; // 2 MB when falling back to D1 storage

const SAFE_INLINE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const EXT_TO_MIME = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv; charset=utf-8",
  tsv: "text/tab-separated-values; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  json: "application/json; charset=utf-8",
  yaml: "text/yaml; charset=utf-8",
  yml: "text/yaml; charset=utf-8",
  toml: "text/plain; charset=utf-8",
  log: "text/plain; charset=utf-8",
  sql: "text/plain; charset=utf-8",
  js: "text/plain; charset=utf-8",
  ts: "text/plain; charset=utf-8",
  py: "text/plain; charset=utf-8",
  sh: "text/plain; charset=utf-8",
  zip: "application/zip",
  tar: "application/x-tar",
  gz: "application/gzip",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  webm: "video/webm",
};

function checkSameOriginAndCsrf(req, env, url, errorResponse) {
  const site = String(req.headers.get("sec-fetch-site") || "").trim().toLowerCase();
  if (site === "cross-site") {
    return errorResponse(403, "bad_origin", "Cross-site state-changing request rejected");
  }
  const origin = req.headers.get("origin");
  if (origin) {
    const allowed = new Set([url.origin]);
    if (env && env.APP_ORIGIN) {
      try { allowed.add(new URL(env.APP_ORIGIN).origin); } catch {}
    }
    if (!allowed.has(origin)) {
      return errorResponse(403, "bad_origin", "Cross-origin state-changing request rejected");
    }
  }
  const hasCookie = Boolean(req.headers.get("cookie"));
  const hasBearer = /^bearer\s+\S+/i.test(String(req.headers.get("authorization") || ""));
  if (hasCookie && !hasBearer && req.headers.get("x-openaw-csrf") !== "1") {
    return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
  }
  return null;
}

function safeDecode(raw) {
  try { return decodeURIComponent(raw); } catch { return null; }
}

export function sanitizeWorkspaceFilename(rawName, fallback = "file") {
  const base = String(rawName || "")
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    .replace(/[\x00-\x1f\x7f"<>|:*?]/g, "")
    .replace(/[^\w.\- ()+]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 140);
  return base || fallback;
}

function inferContentType(rawType, filename) {
  const cleaned = String(rawType || "").split(";")[0].trim().toLowerCase();
  // Never serve active HTML/SVG/JS MIME types directly
  if (
    cleaned &&
    cleaned !== "application/octet-stream" &&
    !cleaned.includes("html") &&
    !cleaned.includes("svg") &&
    !cleaned.includes("javascript") &&
    !cleaned.includes("ecmascript") &&
    !cleaned.includes("xml")
  ) {
    return cleaned.slice(0, 120);
  }
  const ext = String(filename || "").split(".").pop().toLowerCase();
  if (ext && EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  return "application/octet-stream";
}

function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunk = 0x8000;
  let bin = "";
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const clean = String(b64 || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(bytes) {
  try {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

export async function ensureWorkspaceFilesTables(env, run) {
  const db = env && env.DB;
  if (!db || filesTableReady.has(db)) return;
  const exec = run
    ? (sql) => run(env, sql)
    : (sql) => db.prepare(sql).run();
  await exec(
    `CREATE TABLE IF NOT EXISTS workspace_files (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      project_slug TEXT NOT NULL,
      filename TEXT NOT NULL,
      content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      byte_size INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL DEFAULT '',
      storage_kind TEXT NOT NULL DEFAULT 'd1',
      r2_key TEXT,
      data_b64 TEXT,
      agent_readable INTEGER NOT NULL DEFAULT 1,
      uploaded_by TEXT NOT NULL DEFAULT 'member',
      owner_user_id TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT 'private',
      tenant_id TEXT NOT NULL DEFAULT '',
      thread_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`
  );
  // Safe additive migrations for existing D1 databases (pre-existing rows default to scope='private'!)
  try { await exec(`ALTER TABLE workspace_files ADD COLUMN owner_user_id TEXT NOT NULL DEFAULT ''`); } catch {}
  try { await exec(`ALTER TABLE workspace_files ADD COLUMN scope TEXT NOT NULL DEFAULT 'private'`); } catch {}
  try { await exec(`ALTER TABLE workspace_files ADD COLUMN tenant_id TEXT NOT NULL DEFAULT ''`); } catch {}
  try { await exec(`ALTER TABLE workspace_files ADD COLUMN thread_id TEXT NOT NULL DEFAULT ''`); } catch {}
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_ws_files_proj ON workspace_files(project_slug, created_at DESC)`
  );
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_ws_files_proj_id ON workspace_files(project_id, created_at DESC)`
  );
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_ws_files_owner ON workspace_files(owner_user_id, created_at DESC)`
  );
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_ws_files_scope ON workspace_files(project_id, scope, owner_user_id, created_at DESC)`
  );
  filesTableReady.add(db);
}

async function resolveCallerIdentity(req, env, deps) {
  const { sessionUser, tokenUser, isSiteAdmin } = deps;
  let user = sessionUser ? await sessionUser(req, env) : null;
  if (!user && tokenUser) user = await tokenUser(req, env);
  const isAdmin = Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));
  return { user, isAdmin };
}

async function resolveWorkspaceAuth(req, env, deps, slug) {
  const { one } = deps;
  const { user, isAdmin } = await resolveCallerIdentity(req, env, deps);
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
        if (ov && ov.visibility) {
          project = { ...project, visibility: ov.visibility === "hidden" ? "private" : ov.visibility };
        }
      } catch {}
    }
  }
  if (!project) return { user, isAdmin, project: null, isMember: false, canManage: false, isPrivate: false };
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
  const canManage = isAdmin || ["owner", "lead", "admin", "maintainer"].includes(role);
  const isMember = Boolean(membership || canManage);
  const vis = String(project.visibility || "public").toLowerCase();
  const isPrivate = vis !== "public" || String(project.group_kind || "").toLowerCase() === "family";
  return { user, isAdmin, project, isMember, canManage, isPrivate };
}

function isFileOwner(row, user) {
  if (!row || !user) return false;
  const rowUid = String(row.owner_user_id || "").trim();
  const userId = String(user.id || "").trim();
  if (rowUid) {
    return Boolean(userId && rowUid === userId);
  }
  // Legacy rows created prior to owner_user_id column: match immutable login only
  const rowLogin = String(row.uploaded_by || "").trim().toLowerCase();
  const userLogin = String(user.login || "").trim().toLowerCase();
  return Boolean(rowLogin && userLogin && rowLogin === userLogin);
}

function canReadWorkspaceFile(row, auth) {
  if (!row || !auth || !auth.user) return false;
  if (auth.isAdmin) return true;
  if (isFileOwner(row, auth.user)) return true;
  const fileScope = String(row.scope || "private").toLowerCase();
  if (fileScope !== "workspace") return false;
  if (!auth.project || !auth.isMember) return false;
  if (String(row.project_id || "") !== String(auth.project.id || "")) return false;
  const rowTenant = String(row.tenant_id || "").trim();
  if (rowTenant && rowTenant !== `ws:${auth.project.id}`) return false;
  return true;
}

function serializeFileRow(row) {
  const slug = String(row.project_slug || "personal").toLowerCase();
  const scope = String(row.scope || "private").toLowerCase() === "workspace" ? "workspace" : "private";
  const isPersonal = scope === "private" && (slug === "personal" || String(row.project_id || "").startsWith("personal:"));
  const fileUrl = isPersonal
    ? `/api/me/files/${encodeURIComponent(row.id)}`
    : `/api/workspaces/${encodeURIComponent(slug)}/files/${encodeURIComponent(row.id)}`;
  return {
    id: row.id,
    project_slug: slug,
    filename: row.filename,
    content_type: row.content_type || "application/octet-stream",
    byte_size: Number(row.byte_size || 0),
    sha256: row.sha256 || "",
    storage_kind: row.storage_kind || "d1",
    scope,
    owner_user_id: row.owner_user_id || "",
    tenant_id: row.tenant_id || "",
    thread_id: row.thread_id || "",
    agent_readable: row.agent_readable !== 0,
    uploaded_by: row.uploaded_by || "member",
    created_at: row.created_at,
    url: fileUrl,
    download_url: fileUrl,
  };
}

function normalizeRequestedScope(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "private" || s === "chat" || s === "personal") return "private";
  if (s === "workspace" || s === "shared" || s === "team") return "workspace";
  return "";
}

async function readIncomingUpload(req, url, maxBytes) {
  const ct = String(req.headers.get("content-type") || "").toLowerCase();
  const qScope = normalizeRequestedScope(url.searchParams.get("scope"));
  const qWorkspace = String(url.searchParams.get("workspace") || "").trim().toLowerCase();
  const qThreadId = String(url.searchParams.get("thread_id") || "").trim().slice(0, 80);

  if (ct.includes("multipart/form-data")) {
    let form;
    try {
      form = await req.formData();
    } catch {
      return { ok: false, status: 400, code: "bad_multipart", message: "Could not read multipart file upload" };
    }
    const entry = form.get("file") || form.get("upload");
    if (!entry || typeof entry === "string" || typeof entry.arrayBuffer !== "function") {
      return { ok: false, status: 400, code: "missing_file", message: "Select a file to upload" };
    }
    if (Number(entry.size || 0) > maxBytes) {
      return { ok: false, status: 413, code: "file_too_large", message: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit` };
    }
    const buf = new Uint8Array(await entry.arrayBuffer());
    if (!buf.byteLength) return { ok: false, status: 400, code: "empty_file", message: "File is empty" };
    if (buf.byteLength > maxBytes) {
      return { ok: false, status: 413, code: "file_too_large", message: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit` };
    }
    const filename = sanitizeWorkspaceFilename(form.get("filename") || entry.name || "file");
    const contentType = inferContentType(entry.type, filename);
    const scope = normalizeRequestedScope(form.get("scope")) || qScope;
    const workspaceSlug = String(form.get("workspace") || qWorkspace || "").trim().toLowerCase();
    const threadId = String(form.get("thread_id") || qThreadId || "").trim().slice(0, 80);
    return { ok: true, filename, contentType, bytes: buf, scope, workspaceSlug, threadId };
  }

  if (ct.includes("application/json")) {
    let body;
    try {
      body = await req.json();
    } catch {
      return { ok: false, status: 400, code: "bad_json", message: "Invalid JSON upload payload" };
    }
    const filename = sanitizeWorkspaceFilename(body && (body.filename || body.name) || "file");
    let bytes = null;
    if (body && typeof body.data_b64 === "string" && body.data_b64.trim()) {
      try {
        bytes = base64ToBytes(body.data_b64);
      } catch {
        return { ok: false, status: 400, code: "bad_base64", message: "Invalid base64 payload" };
      }
    } else if (body && typeof body.content_text === "string") {
      bytes = new TextEncoder().encode(body.content_text);
    } else {
      return { ok: false, status: 400, code: "missing_file", message: "Provide data_b64 or content_text" };
    }
    if (!bytes.byteLength) return { ok: false, status: 400, code: "empty_file", message: "File is empty" };
    if (bytes.byteLength > maxBytes) {
      return { ok: false, status: 413, code: "file_too_large", message: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit` };
    }
    const contentType = inferContentType(body.content_type || body.type, filename);
    const scope = normalizeRequestedScope(body.scope) || qScope;
    const workspaceSlug = String(body.workspace || qWorkspace || "").trim().toLowerCase();
    const threadId = String(body.thread_id || qThreadId || "").trim().slice(0, 80);
    return { ok: true, filename, contentType, bytes, scope, workspaceSlug, threadId };
  }

  // Raw binary body upload with X-Filename / ?filename=
  const rawName = req.headers.get("x-filename") || url.searchParams.get("filename") || "file";
  const filename = sanitizeWorkspaceFilename(rawName);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.byteLength) return { ok: false, status: 400, code: "empty_file", message: "File is empty" };
  if (bytes.byteLength > maxBytes) {
    return { ok: false, status: 413, code: "file_too_large", message: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit` };
  }
  const contentType = inferContentType(ct, filename);
  return { ok: true, filename, contentType, bytes, scope: qScope, workspaceSlug: qWorkspace, threadId: qThreadId };
}

async function storeAndInsertFile({ req, env, url, deps, projectId, projectSlug, scope, tenantId, ownerUser, threadId, r2Prefix }) {
  const { json, errorResponse, run, newId, nowIso } = deps;
  const hasR2 = Boolean(env && env.STRATA_CACHE && typeof env.STRATA_CACHE.put === "function");
  const maxBytes = hasR2 ? MAX_WORKSPACE_FILE_BYTES : MAX_WORKSPACE_FILE_D1_BYTES;
  const upload = await readIncomingUpload(req, url, maxBytes);
  if (!upload.ok) return { err: errorResponse(upload.status, upload.code, upload.message) };

  const id = newId ? newId("wsf") : `wsf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const ts = nowIso ? nowIso() : new Date().toISOString();
  const digest = await sha256Hex(upload.bytes);
  const actor = String(ownerUser.login || ownerUser.id || "member").slice(0, 64);
  const ownerUserId = String(ownerUser.id || "").trim().slice(0, 120);

  let storageKind = "d1";
  let r2Key = null;
  let dataB64 = null;

  if (hasR2) {
    r2Key = `${r2Prefix}/${id}/${upload.filename}`;
    try {
      await env.STRATA_CACHE.put(r2Key, upload.bytes, {
        httpMetadata: { contentType: upload.contentType },
        customMetadata: {
          project_slug: projectSlug,
          filename: upload.filename,
          uploaded_by: actor,
          owner_user_id: ownerUserId,
          scope,
          tenant_id: tenantId,
        },
      });
      storageKind = "r2";
    } catch {
      r2Key = null;
    }
  }

  if (storageKind !== "r2") {
    if (upload.bytes.byteLength > MAX_WORKSPACE_FILE_D1_BYTES) {
      return { err: errorResponse(413, "file_too_large", `File exceeds the ${Math.round(MAX_WORKSPACE_FILE_D1_BYTES / (1024 * 1024))} MB limit`) };
    }
    dataB64 = bytesToBase64(upload.bytes);
    storageKind = "d1";
  }

  const effThreadId = String(threadId || upload.threadId || "").slice(0, 80);

  await run(
    env,
    `INSERT INTO workspace_files
       (id, project_id, project_slug, filename, content_type, byte_size, sha256, storage_kind, r2_key, data_b64, agent_readable, uploaded_by, owner_user_id, scope, tenant_id, thread_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    id,
    projectId,
    projectSlug,
    upload.filename,
    upload.contentType,
    upload.bytes.byteLength,
    digest,
    storageKind,
    r2Key,
    dataB64,
    actor,
    ownerUserId,
    scope,
    tenantId,
    effThreadId,
    ts
  );

  const row = {
    id,
    project_id: projectId,
    project_slug: projectSlug,
    filename: upload.filename,
    content_type: upload.contentType,
    byte_size: upload.bytes.byteLength,
    sha256: digest,
    storage_kind: storageKind,
    scope,
    owner_user_id: ownerUserId,
    tenant_id: tenantId,
    thread_id: effThreadId,
    agent_readable: 1,
    uploaded_by: actor,
    created_at: ts,
  };
  return { res: json({ ok: true, file: serializeFileRow(row) }, 201), upload };
}

async function serveFileDownload(req, env, url, row, errorResponse) {
  let bodyBytes = null;
  if (row.storage_kind === "r2" && row.r2_key && env && env.STRATA_CACHE && typeof env.STRATA_CACHE.get === "function") {
    const obj = await env.STRATA_CACHE.get(row.r2_key);
    if (!obj) return errorResponse(404, "not_found", "File bytes not found in storage");
    bodyBytes = new Uint8Array(await obj.arrayBuffer());
  } else if (row.data_b64) {
    bodyBytes = base64ToBytes(row.data_b64);
  } else {
    return errorResponse(404, "not_found", "File bytes unavailable");
  }

  const safeName = sanitizeWorkspaceFilename(row.filename, row.id);
  const baseMime = String(row.content_type || "application/octet-stream").split(";")[0].trim().toLowerCase();
  const wantsInline = url.searchParams.get("inline") === "1";
  const headAscii = new TextDecoder("latin1").decode(bodyBytes.subarray(0, 64)).trimStart().toLowerCase();
  const looksLikeMarkup =
    headAscii.startsWith("<svg") ||
    headAscii.startsWith("<html") ||
    headAscii.startsWith("<!doctype") ||
    headAscii.startsWith("<script") ||
    headAscii.startsWith("<?xml");
  const allowInline = wantsInline && SAFE_INLINE_IMAGE_MIMES.has(baseMime) && !looksLikeMarkup;
  const responseMime = allowInline ? baseMime : (looksLikeMarkup ? "application/octet-stream" : (row.content_type || "application/octet-stream"));

  return new Response(req.method === "HEAD" ? null : bodyBytes, {
    status: 200,
    headers: {
      "content-type": responseMime,
      "content-length": String(bodyBytes.byteLength),
      "content-disposition": `${allowInline ? "inline" : "attachment"}; filename="${safeName}"`,
      "cache-control": "private, no-store",
      "vary": "Cookie, Authorization",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}

export async function handleWorkspaceFilesRoute(req, env, url, ctx, deps) {
  const p = url.pathname;
  const meListMatch = /^\/api\/me\/files\/?$/.exec(p);
  const meItemMatch = /^\/api\/me\/files\/([a-zA-Z0-9_-]+)\/?$/.exec(p);
  const listMatch = /^\/api\/(?:workspaces|projects)\/([^/]+)\/files\/?$/.exec(p);
  const itemMatch = /^\/api\/(?:workspaces|projects)\/([^/]+)\/files\/([a-zA-Z0-9_-]+)\/?$/.exec(p);

  if (!meListMatch && !meItemMatch && !listMatch && !itemMatch) return null;

  const { json, errorResponse, run, one, all } = deps;
  await ensureWorkspaceFilesTables(env, run);

  // =========================================================================
  // 1. Identity-Scoped Personal Private Files (/api/me/files, /api/me/files/:id)
  //    Used by Ask/Chat attachments — strictly private to the authenticated user!
  // =========================================================================
  if (meListMatch || meItemMatch) {
    const { user, isAdmin } = await resolveCallerIdentity(req, env, deps);
    if (!user) return errorResponse(401, "sign_in_required", "Sign in to access your private files");

    if (meListMatch && (req.method === "GET" || req.method === "HEAD")) {
      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") || 100) || 100));
      const rows = await all(
        env,
        `SELECT id, project_id, project_slug, filename, content_type, byte_size, sha256, storage_kind, scope, owner_user_id, tenant_id, thread_id, agent_readable, uploaded_by, created_at
           FROM workspace_files
          WHERE scope = 'private'
            AND (owner_user_id = ? OR (owner_user_id = '' AND LOWER(uploaded_by) = LOWER(?)))
          ORDER BY created_at DESC
          LIMIT ?`,
        String(user.id || ""),
        String(user.login || ""),
        limit
      );
      return json({
        ok: true,
        scope: "private",
        owner_user_id: String(user.id || ""),
        max_file_bytes: env && env.STRATA_CACHE ? MAX_WORKSPACE_FILE_BYTES : MAX_WORKSPACE_FILE_D1_BYTES,
        files: (rows || []).map(serializeFileRow),
      });
    }

    if (meListMatch && req.method === "POST") {
      const originErr = checkSameOriginAndCsrf(req, env, url, errorResponse);
      if (originErr) return originErr;
      const uid = String(user.id || "").trim();
      const stored = await storeAndInsertFile({
        req,
        env,
        url,
        deps,
        projectId: `personal:${uid}`,
        projectSlug: "personal",
        scope: "private",
        tenantId: `user:${uid}`,
        ownerUser: user,
        threadId: "",
        r2Prefix: `private-files/${uid}`,
      });
      return stored.err || stored.res;
    }

    if (meItemMatch && (req.method === "GET" || req.method === "HEAD")) {
      const fileId = meItemMatch[1];
      const row = await one(
        env,
        `SELECT id, project_id, project_slug, filename, content_type, byte_size, storage_kind, r2_key, data_b64, owner_user_id, scope, tenant_id, uploaded_by, created_at
           FROM workspace_files
          WHERE id = ?
          LIMIT 1`,
        fileId
      );
      if (!row || (!isAdmin && !isFileOwner(row, user))) {
        return errorResponse(404, "not_found", "File not found");
      }
      return serveFileDownload(req, env, url, row, errorResponse);
    }

    if (meItemMatch && req.method === "DELETE") {
      const originErr = checkSameOriginAndCsrf(req, env, url, errorResponse);
      if (originErr) return originErr;
      const fileId = meItemMatch[1];
      const row = await one(
        env,
        `SELECT id, storage_kind, r2_key, owner_user_id, uploaded_by FROM workspace_files WHERE id = ? LIMIT 1`,
        fileId
      );
      if (!row || (!isAdmin && !isFileOwner(row, user))) {
        return errorResponse(404, "not_found", "File not found");
      }
      await run(env, "DELETE FROM workspace_files WHERE id = ?", fileId);
      if (row.storage_kind === "r2" && row.r2_key && env && env.STRATA_CACHE && typeof env.STRATA_CACHE.delete === "function") {
        try { await env.STRATA_CACHE.delete(row.r2_key); } catch {}
      }
      return json({ ok: true, deleted: fileId });
    }

    return errorResponse(405, "method_not_allowed", "Method not allowed");
  }

  // =========================================================================
  // 2. Tenant / Workspace-Scoped Files (/api/workspaces/:slug/files[/:id])
  //    CLOSED to signed-out visitors & non-members; private files remain owner-only!
  // =========================================================================
  const rawSlug = safeDecode((listMatch || itemMatch)[1]);
  if (!rawSlug) return errorResponse(400, "invalid_slug", "Invalid workspace slug");

  const auth = await resolveWorkspaceAuth(req, env, deps, rawSlug);
  if (!auth.project) return errorResponse(404, "not_found", "Workspace not found");

  // Private workspace existence masking for unauthenticated callers and non-members
  if (auth.isPrivate && !auth.isMember) {
    return errorResponse(404, "not_found", "Workspace not found");
  }

  // Fail-closed identity & membership gate — NO signed-out visitor or non-member can list/open files
  if (!auth.user) {
    return errorResponse(401, "sign_in_required", "Sign in to access workspace files");
  }
  if (!auth.isMember) {
    return errorResponse(403, "forbidden", "Join this workspace to access its files");
  }

  const slug = String(auth.project.slug || rawSlug).toLowerCase();

  // GET /api/workspaces/:slug/files — list only files visible to this identity in this tenant/workspace
  if (listMatch && (req.method === "GET" || req.method === "HEAD")) {
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") || 100) || 100));
    const rows = await all(
      env,
      `SELECT id, project_id, project_slug, filename, content_type, byte_size, sha256, storage_kind, scope, owner_user_id, tenant_id, thread_id, agent_readable, uploaded_by, created_at
         FROM workspace_files
        WHERE project_id = ?
          AND (
            scope = 'workspace'
            OR owner_user_id = ?
            OR (owner_user_id = '' AND LOWER(uploaded_by) = LOWER(?))
          )
        ORDER BY created_at DESC
        LIMIT ?`,
      auth.project.id,
      String(auth.user.id || ""),
      String(auth.user.login || ""),
      limit
    );
    return json({
      ok: true,
      workspace: slug,
      max_file_bytes: env && env.STRATA_CACHE ? MAX_WORKSPACE_FILE_BYTES : MAX_WORKSPACE_FILE_D1_BYTES,
      files: (rows || []).map(serializeFileRow),
    });
  }

  // POST /api/workspaces/:slug/files — upload with fail-closed identity/tenant scope
  if (listMatch && req.method === "POST") {
    const originErr = checkSameOriginAndCsrf(req, env, url, errorResponse);
    if (originErr) return originErr;

    const hasR2 = Boolean(env && env.STRATA_CACHE && typeof env.STRATA_CACHE.put === "function");
    const maxBytes = hasR2 ? MAX_WORKSPACE_FILE_BYTES : MAX_WORKSPACE_FILE_D1_BYTES;
    const upload = await readIncomingUpload(req, url, maxBytes);
    if (!upload.ok) return errorResponse(upload.status, upload.code, upload.message);

    // Fail-closed scope policy:
    // - Explicit scope='private' -> always private to uploader identity
    // - Private Home/Team workspace -> defaults to 'workspace' (strictly members of auth.project.id)
    // - Public shared workspace (e.g. w/openaw) -> defaults to 'private' (uploader-only!)
    //   and only allows scope='workspace' when caller canManage (owner/lead/admin) explicitly requests it
    let finalScope = "private";
    if (upload.scope === "private") {
      finalScope = "private";
    } else if (upload.scope === "workspace") {
      finalScope = (auth.isPrivate || auth.canManage) ? "workspace" : "private";
    } else {
      finalScope = auth.isPrivate ? "workspace" : "private";
    }

    const uid = String(auth.user.id || "").trim();
    const tenantId = finalScope === "private" ? `user:${uid}` : `ws:${auth.project.id}`;
    const r2Prefix = finalScope === "private" ? `private-files/${uid}/${slug}` : `ws-files/${slug}`;

    const id = deps.newId ? deps.newId("wsf") : `wsf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const ts = deps.nowIso ? deps.nowIso() : new Date().toISOString();
    const digest = await sha256Hex(upload.bytes);
    const actor = String(auth.user.login || auth.user.id || "member").slice(0, 64);

    let storageKind = "d1";
    let r2Key = null;
    let dataB64 = null;

    if (hasR2) {
      r2Key = `${r2Prefix}/${id}/${upload.filename}`;
      try {
        await env.STRATA_CACHE.put(r2Key, upload.bytes, {
          httpMetadata: { contentType: upload.contentType },
          customMetadata: {
            project_slug: slug,
            filename: upload.filename,
            uploaded_by: actor,
            owner_user_id: uid,
            scope: finalScope,
            tenant_id: tenantId,
          },
        });
        storageKind = "r2";
      } catch {
        r2Key = null;
      }
    }

    if (storageKind !== "r2") {
      if (upload.bytes.byteLength > MAX_WORKSPACE_FILE_D1_BYTES) {
        return errorResponse(413, "file_too_large", `File exceeds the ${Math.round(MAX_WORKSPACE_FILE_D1_BYTES / (1024 * 1024))} MB limit`);
      }
      dataB64 = bytesToBase64(upload.bytes);
      storageKind = "d1";
    }

    await run(
      env,
      `INSERT INTO workspace_files
         (id, project_id, project_slug, filename, content_type, byte_size, sha256, storage_kind, r2_key, data_b64, agent_readable, uploaded_by, owner_user_id, scope, tenant_id, thread_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
      id,
      auth.project.id,
      slug,
      upload.filename,
      upload.contentType,
      upload.bytes.byteLength,
      digest,
      storageKind,
      r2Key,
      dataB64,
      actor,
      uid,
      finalScope,
      tenantId,
      upload.threadId || "",
      ts
    );

    const row = {
      id,
      project_id: auth.project.id,
      project_slug: slug,
      filename: upload.filename,
      content_type: upload.contentType,
      byte_size: upload.bytes.byteLength,
      sha256: digest,
      storage_kind: storageKind,
      scope: finalScope,
      owner_user_id: uid,
      tenant_id: tenantId,
      thread_id: upload.threadId || "",
      agent_readable: 1,
      uploaded_by: actor,
      created_at: ts,
    };
    return json({ ok: true, file: serializeFileRow(row) }, 201);
  }

  // GET /api/workspaces/:slug/files/:id — fail-closed identity + tenant download
  if (itemMatch && (req.method === "GET" || req.method === "HEAD")) {
    const fileId = itemMatch[2];
    const row = await one(
      env,
      `SELECT id, project_id, project_slug, filename, content_type, byte_size, storage_kind, r2_key, data_b64, owner_user_id, scope, tenant_id, uploaded_by, created_at
         FROM workspace_files
        WHERE id = ? AND project_id = ?
        LIMIT 1`,
      fileId,
      auth.project.id
    );
    if (!row || !canReadWorkspaceFile(row, auth)) {
      return errorResponse(404, "not_found", "File not found");
    }
    return serveFileDownload(req, env, url, row, errorResponse);
  }

  // DELETE /api/workspaces/:slug/files/:id — delete uploaded file (owner-only for private files; owner or maintainer for workspace files)
  if (itemMatch && req.method === "DELETE") {
    const originErr = checkSameOriginAndCsrf(req, env, url, errorResponse);
    if (originErr) return originErr;
    const fileId = itemMatch[2];
    const row = await one(
      env,
      `SELECT id, storage_kind, r2_key, owner_user_id, scope, uploaded_by FROM workspace_files WHERE id = ? AND project_id = ? LIMIT 1`,
      fileId,
      auth.project.id
    );
    if (!row) return errorResponse(404, "not_found", "File not found");
    const isOwner = isFileOwner(row, auth.user);
    const isPrivFile = String(row.scope || "private").toLowerCase() !== "workspace";
    if (isPrivFile) {
      if (!isOwner && !auth.isAdmin) {
        return errorResponse(403, "forbidden", "Only the file owner can delete a private file");
      }
    } else if (!auth.canManage && !isOwner) {
      return errorResponse(403, "forbidden", "Only the uploader or a workspace maintainer can delete this file");
    }
    await run(env, "DELETE FROM workspace_files WHERE id = ? AND project_id = ?", fileId, auth.project.id);
    if (row.storage_kind === "r2" && row.r2_key && env && env.STRATA_CACHE && typeof env.STRATA_CACHE.delete === "function") {
      try { await env.STRATA_CACHE.delete(row.r2_key); } catch {}
    }
    return json({ ok: true, deleted: fileId });
  }

  return errorResponse(405, "method_not_allowed", "Method not allowed");
}

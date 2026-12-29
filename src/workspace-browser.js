// src/workspace-browser.js — openAW.org AitherBrowser (remote, sandboxed Playwright browser via os-edge)
//
// The browser itself runs on the sovereign os-edge (env.AITHER_BROWSER_EDGE_URL, e.g.
// https://os-edge.aitherium.com -> aither-browser :8132). This Worker:
//   * authenticates the openaw.org user (session cookie or Bearer token),
//   * resolves + authorises the scope (`personal` or `space:<slug>` membership),
//   * persists session ownership in D1 (`workspace_browser_sessions`) so no other user can drive a sid,
//   * enforces an exact action whitelist + an SSRF guard BEFORE anything reaches the edge,
//   * mints short-lived HMAC tickets (mintAwbeamSessionTicket, caps ["browser"] / ["llm"]),
//   * stores per-scope bookmarks (`workspace_browser_bookmarks`).
// It NEVER fabricates screenshots or pages: edge not configured -> 503 edge_not_configured,
// edge unreachable / 5xx -> 502 edge_unavailable.

import { mintAwbeamSessionTicket } from "./workspace-mesh.js";

const EDGE_USER_AGENT = "openaw-worker/1.0";
const EDGE_TICKET_TTL_SEC = 300;
const BROWSER_EDGE_TIMEOUT_MS = 30000;
const DEFAULT_VIEWPORT = Object.freeze({ width: 1280, height: 800 });
const MAX_SESSIONS_PER_USER = 3;
const SESSION_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_URL_LEN = 2048;

const BROWSER_ACTIONS = Object.freeze(["goto", "back", "forward", "reload", "click", "dblclick", "scroll", "type", "press", "wait"]);
const BROWSER_ACTION_SET = new Set(BROWSER_ACTIONS);
const SCOPE_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const ID_RE = /^[A-Za-z0-9_-]{4,80}$/;
const KEY_RE = /^[A-Za-z0-9+_ -]{1,40}$/;

// ── Generic helpers shared with workspace-os.js ─────────────────────────────

function nowIso() {
  return new Date().toISOString();
}

function newId(prefix) {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return `${prefix}_${hex}`;
}

async function resolveWorkspaceUser(req, env, deps) {
  if (deps && typeof deps.sessionUser === "function") {
    const su = await deps.sessionUser(req, env);
    if (su) return su;
  }
  if (deps && typeof deps.tokenUser === "function") {
    const tu = await deps.tokenUser(req, env);
    if (tu) return tu;
  }
  return null;
}

// Cookie-authenticated mutations must carry X-OpenAW-CSRF: 1 (same rule as the mail/workspace routes).
// Bearer-token callers (PATs, Aitherium IdP tokens, MCP) are not CSRF-able and are exempt.
function csrfViolation(req, deps) {
  if (deps && deps.skipCsrf) return false;
  const m = req.method;
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return false;
  const hasBearer = /^Bearer\s+/i.test(String(req.headers.get("authorization") || ""));
  if (hasBearer) return false;
  return req.headers.get("x-openaw-csrf") !== "1";
}

/**
 * Resolve + authorise a scope string.
 * Returns { ok:true, scope, kind:"personal"|"space", slug? } or { ok:false, status, code, message }.
 */
async function resolveScope(env, user, rawScope) {
  const scope = String(rawScope == null || rawScope === "" ? "personal" : rawScope).trim();
  if (scope === "personal") return { ok: true, scope: "personal", kind: "personal" };
  const m = /^space:(.+)$/.exec(scope);
  if (!m || !SCOPE_SLUG_RE.test(m[1])) {
    return { ok: false, status: 400, code: "invalid_scope", message: "scope must be 'personal' or 'space:<slug>'" };
  }
  const slug = m[1].toLowerCase();
  const member = await isSpaceMember(env, user, slug);
  if (!member) return { ok: false, status: 403, code: "forbidden", message: "You are not a member of this Space" };
  return { ok: true, scope: `space:${slug}`, kind: "space", slug };
}

async function isSpaceMember(env, user, slug) {
  if (!user || !env || !env.DB) return false;
  try {
    const row = await env.DB.prepare(
      "SELECT m.* FROM projects p JOIN memberships m ON m.project_id = p.id WHERE LOWER(p.slug) = LOWER(?) AND m.user_id = ? LIMIT 1"
    ).bind(String(slug), String(user.id)).first();
    if (!row) return false;
    if (row.banned_at) return false;
    if (row.status && !["active", "member", ""].includes(String(row.status))) return false;
    return true;
  } catch {
    return false; // projects/memberships absent -> fail closed
  }
}

/**
 * Row-level access check for scoped records (notes, threads, vault, bookmarks).
 * Personal rows: only their owner. Space rows: any current member. Anything else -> not visible (404).
 */
async function canAccessScopedRow(env, user, row) {
  if (!row || !user) return false;
  const scope = String(row.scope || "");
  if (scope === "personal") return String(row.user_id) === String(user.id);
  const m = /^space:(.+)$/.exec(scope);
  if (!m) return false;
  return isSpaceMember(env, user, m[1]);
}

// ── SSRF guard ──────────────────────────────────────────────────────────────

function parseIpv4(host) {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const out = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

function isBlockedIpv4(o) {
  const [a, b] = o;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 127) return true; // loopback
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / AitherMesh
  if (a === 192 && b === 0 && o[2] === 0) return true; // IETF protocol assignments
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

function isBlockedIpv6(h) {
  const host = h.toLowerCase();
  if (host === "::" || host === "::1") return true;
  if (/^f[cd][0-9a-f]{0,2}:/.test(host)) return true; // fc00::/7 ULA
  if (/^fe[89ab][0-9a-f]?:/.test(host)) return true; // fe80::/10 link-local
  if (/^ff[0-9a-f]{0,2}:/.test(host)) return true; // multicast
  // IPv4-mapped / compatible (::ffff:7f00:1, ::ffff:127.0.0.1, ::127.0.0.1)
  const mapped = /^::(?:ffff:)?(.+)$/.exec(host);
  if (mapped) {
    const tail = mapped[1];
    const v4 = parseIpv4(tail);
    if (v4) return isBlockedIpv4(v4);
    const hexParts = tail.split(":");
    if (hexParts.length === 2 && hexParts.every((x) => /^[0-9a-f]{1,4}$/.test(x))) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      return isBlockedIpv4([hi >> 8, hi & 255, lo >> 8, lo & 255]);
    }
    return true;
  }
  return false;
}

/** Returns { ok:true, url } (normalised) or { ok:false, reason }. */
function checkPublicUrl(raw) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return { ok: false, reason: "empty url" };
  if (s.length > MAX_URL_LEN) return { ok: false, reason: "url too long" };
  if (s.includes("\\")) return { ok: false, reason: "backslash in url" };
  let u;
  try {
    u = new URL(s);
  } catch {
    return { ok: false, reason: "invalid url" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, reason: `scheme ${u.protocol} not allowed` };
  let host = String(u.hostname || "").toLowerCase().replace(/\.+$/, "");
  if (!host) return { ok: false, reason: "missing host" };
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (host === "localhost" || host.endsWith(".localhost") || host === "localhost.localdomain") {
    return { ok: false, reason: "localhost blocked" };
  }
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".arpa")) {
    return { ok: false, reason: "internal hostname blocked" };
  }
  if (host.includes(":")) {
    if (isBlockedIpv6(host)) return { ok: false, reason: "private ipv6 blocked" };
    return { ok: true, url: u.toString() };
  }
  const v4 = parseIpv4(host);
  if (v4) {
    if (isBlockedIpv4(v4)) return { ok: false, reason: "private ip blocked" };
    return { ok: true, url: u.toString() };
  }
  if (/^[\d.]+$/.test(host) || /^0x/i.test(host)) return { ok: false, reason: "numeric host blocked" };
  return { ok: true, url: u.toString() };
}

function isHttpUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

// ── os-edge client ──────────────────────────────────────────────────────────

class EdgeError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function edgeBase(env) {
  const raw = String((env && env.AITHER_BROWSER_EDGE_URL) || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { base: raw, host: u.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

function edgeConfigured(env) {
  return Boolean(edgeBase(env) && String((env && env.AWBEAM_EDGE_SIGNING_KEY) || "").trim());
}

/**
 * POST JSON to the os-edge with a freshly minted, 5-minute HMAC ticket.
 * Returns { status, data } for 2xx/4xx; throws EdgeError(503 edge_not_configured | 502 edge_unavailable).
 */
async function callEdge(env, user, { method = "POST", path, body, caps, scope, tenantId, timeoutMs = BROWSER_EDGE_TIMEOUT_MS }) {
  const edge = edgeBase(env);
  const key = String((env && env.AWBEAM_EDGE_SIGNING_KEY) || "").trim();
  if (!edge || !key) throw new EdgeError(503, "edge_not_configured", "The AitherOS edge is not configured on this instance");
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    host: edge.host,
    sub: String(user.id),
    login: String(user.login || ""),
    scope: String(scope || "personal"),
    role: "user",
    caps: Array.isArray(caps) ? caps : [String(caps)],
    exp: nowSec + EDGE_TICKET_TTL_SEC
  };
  if (tenantId) payload.tenant_id = String(tenantId);
  const ticket = await mintAwbeamSessionTicket(payload, key);
  const m = String(method || "POST").toUpperCase();
  const headers = {
    authorization: `Bearer ${ticket}`,
    accept: "application/json",
    "user-agent": EDGE_USER_AGENT
  };
  const fetchOpts = { method: m, headers, signal: AbortSignal.timeout(timeoutMs) };
  if (m !== "GET" && m !== "HEAD" && (m !== "DELETE" || body != null)) {
    headers["content-type"] = "application/json";
    fetchOpts.body = JSON.stringify(body || {});
  }
  let res;
  try {
    res = await fetch(`${edge.base}${path}`, fetchOpts);
  } catch (e) {
    throw new EdgeError(502, "edge_unavailable", "The AitherOS edge is unreachable");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status >= 500) {
    throw new EdgeError(502, "edge_unavailable", `The AitherOS edge returned HTTP ${res.status}`);
  }
  if (res.status === 401) {
    throw new EdgeError(502, "edge_unavailable", "The AitherOS edge rejected the session ticket");
  }
  return { status: res.status, data: data && typeof data === "object" ? data : {} };
}

export function edgeErrorText(data) {
  if (!data) return "";
  const e = data.error;
  if (typeof e === "string") return e;
  if (e && typeof e === "object") return String(e.message || e.code || "");
  return String(data.detail || data.message || "");
}

function toDataUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  if (s.startsWith("data:image/")) return s;
  if (!/^[A-Za-z0-9+/=_-]+$/.test(s.slice(0, 256))) return null;
  const mime = s.startsWith("iVBOR") ? "image/png" : s.startsWith("UklGR") ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${s}`;
}

function pickScreenshot(data) {
  if (!data || typeof data !== "object") return null;
  const cand = data.screenshot_base64 || data.screenshot_b64 || data.screenshot || data.image_base64 ||
    (data.observation && (data.observation.screenshot_base64 || data.observation.screenshot_b64 || data.observation.screenshot));
  return toDataUrl(cand);
}

// ── D1 schema ───────────────────────────────────────────────────────────────

const browserTablesReady = new WeakSet();

async function ensureBrowserTables(db) {
  if (!db || browserTablesReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_browser_sessions (
      sid TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'personal',
      edge_sid TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      viewport_w INTEGER NOT NULL DEFAULT 1280,
      viewport_h INTEGER NOT NULL DEFAULT 800,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_browser_sessions_user ON workspace_browser_sessions(user_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_browser_bookmarks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'personal',
      url TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_browser_bookmarks_scope ON workspace_browser_bookmarks(scope, user_id, created_at DESC)`
  ];
  for (const sql of stmts) await db.prepare(sql).run();
  browserTablesReady.add(db);
}

// ── Formatting ──────────────────────────────────────────────────────────────

function formatBookmark(r) {
  return { id: r.id, scope: r.scope, url: r.url, title: r.title || "", created_at: r.created_at };
}

async function listBookmarks(env, user, scopeInfo) {
  const q = scopeInfo.kind === "personal"
    ? env.DB.prepare("SELECT * FROM workspace_browser_bookmarks WHERE scope = 'personal' AND user_id = ? ORDER BY created_at DESC LIMIT 200").bind(String(user.id))
    : env.DB.prepare("SELECT * FROM workspace_browser_bookmarks WHERE scope = ? ORDER BY created_at DESC LIMIT 200").bind(scopeInfo.scope);
  const { results } = await q.all();
  return (results || []).map(formatBookmark);
}

function sessionView(row, data, { screenshot } = {}) {
  const d = data || {};
  return {
    ok: true,
    sid: row.sid,
    scope: row.scope,
    url: String(d.url || d.current_url || row.url || ""),
    title: String(d.title || row.title || ""),
    screenshot: screenshot !== undefined ? screenshot : pickScreenshot(d),
    viewport: { width: Number(row.viewport_w) || DEFAULT_VIEWPORT.width, height: Number(row.viewport_h) || DEFAULT_VIEWPORT.height }
  };
}

// ── Route handler ───────────────────────────────────────────────────────────

function isBrowserPath(p) {
  return p === "/api/browser" || p.startsWith("/api/browser/");
}

async function handleBrowserRoute(req, env, ctx, url, deps) {
  const p = url.pathname.replace(/\/+$/, "");
  if (!isBrowserPath(p)) return null;
  const { json, errorResponse, readJson } = deps;
  const m = req.method;

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Browser database unavailable");
  const user = await resolveWorkspaceUser(req, env, deps);
  if (!user) return errorResponse(401, "auth_required", "Sign in to use AitherBrowser");
  if (csrfViolation(req, deps)) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
  await ensureBrowserTables(env.DB);

  const edgeErr = (e) => {
    if (e instanceof EdgeError) {
      const body = { error: { code: e.code, message: e.message }, ...e.extra };
      return json(body, e.status);
    }
    throw e;
  };

  // GET /api/browser/config
  if (p === "/api/browser/config") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const sc = await resolveScope(env, user, url.searchParams.get("scope"));
    if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
    const edge = edgeBase(env);
    return json({
      ok: true,
      edge_configured: edgeConfigured(env),
      edge_host: edge ? edge.host : null,
      scope: sc.scope,
      actions: BROWSER_ACTIONS,
      viewport: { ...DEFAULT_VIEWPORT },
      bookmarks: await listBookmarks(env, user, sc)
    });
  }

  // GET/POST /api/browser/bookmarks
  if (p === "/api/browser/bookmarks") {
    if (m === "GET" || m === "HEAD") {
      const sc = await resolveScope(env, user, url.searchParams.get("scope"));
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      return json({ ok: true, scope: sc.scope, bookmarks: await listBookmarks(env, user, sc) });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const sc = await resolveScope(env, user, body.scope);
      if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
      const bmUrl = String(body.url || "").trim();
      if (!bmUrl || bmUrl.length > MAX_URL_LEN || !isHttpUrl(bmUrl)) {
        return errorResponse(400, "invalid_url", "Bookmarks must be http(s) URLs");
      }
      const title = String(body.title || "").trim().slice(0, 300);
      const row = { id: newId("bm"), user_id: String(user.id), scope: sc.scope, url: new URL(bmUrl).toString(), title, created_at: nowIso() };
      await env.DB.prepare(
        "INSERT INTO workspace_browser_bookmarks (id, user_id, scope, url, title, created_at) VALUES (?,?,?,?,?,?)"
      ).bind(row.id, row.user_id, row.scope, row.url, row.title, row.created_at).run();
      return json({ ok: true, bookmark: formatBookmark(row) }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const bmMatch = /^\/api\/browser\/bookmarks\/([^/]+)$/.exec(p);
  if (bmMatch) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE");
    const id = decodeURIComponent(bmMatch[1]);
    const row = ID_RE.test(id) ? await env.DB.prepare("SELECT * FROM workspace_browser_bookmarks WHERE id = ?").bind(id).first() : null;
    if (!row || !(await canAccessScopedRow(env, user, row))) return errorResponse(404, "not_found", "Bookmark not found");
    await env.DB.prepare("DELETE FROM workspace_browser_bookmarks WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }

  // POST /api/browser/session — open a remote browser session on the edge
  if (p === "/api/browser/session") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const body = await readJson(req);
    const sc = await resolveScope(env, user, body.scope);
    if (!sc.ok) return errorResponse(sc.status, sc.code, sc.message);
    let startUrl = "";
    if (body.url != null && String(body.url).trim() !== "") {
      const chk = checkPublicUrl(body.url);
      if (!chk.ok) return errorResponse(400, "ssrf_blocked", `URL blocked: ${chk.reason}`);
      startUrl = chk.url;
    }
    if (!edgeConfigured(env)) return errorResponse(503, "edge_not_configured", "The AitherOS edge is not configured on this instance");
    const vw = Math.max(320, Math.min(1920, Math.round(Number(body.viewport_width) || DEFAULT_VIEWPORT.width)));
    const vh = Math.max(240, Math.min(1200, Math.round(Number(body.viewport_height) || DEFAULT_VIEWPORT.height)));

    await pruneUserSessions(env, user);

    try {
      const opened = await callEdge(env, user, {
        path: "/api/browser/session/open",
        caps: ["browser"],
        scope: sc.scope,
        body: { url: startUrl, viewport_width: vw, viewport_height: vh }
      });
      if (opened.status !== 200 && opened.status !== 201) {
        const reason = edgeErrorText(opened.data);
        if (opened.status === 400 && /ssrf/i.test(reason)) return errorResponse(400, "ssrf_blocked", `URL blocked by edge: ${reason}`);
        if (opened.status === 403) return errorResponse(403, "site_blocked", reason || "This URL disallows automated browsers (robots.txt) — try another URL.");
        return errorResponse(502, "edge_unavailable", `Edge refused session open (HTTP ${opened.status})`);
      }
      const edgeSid = String(opened.data.session_id || opened.data.sid || opened.data.id || "").trim();
      if (!edgeSid || !/^[A-Za-z0-9_.-]{1,128}$/.test(edgeSid)) {
        return errorResponse(502, "edge_unavailable", "Edge did not return a session id");
      }
      const row = {
        sid: newId("bs"),
        user_id: String(user.id),
        scope: sc.scope,
        edge_sid: edgeSid,
        url: String(opened.data.url || startUrl || ""),
        title: String(opened.data.title || ""),
        viewport_w: vw,
        viewport_h: vh
      };
      const ts = nowIso();
      await env.DB.prepare(
        "INSERT INTO workspace_browser_sessions (sid, user_id, scope, edge_sid, url, title, viewport_w, viewport_h, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
      ).bind(row.sid, row.user_id, row.scope, row.edge_sid, row.url, row.title, row.viewport_w, row.viewport_h, ts, ts).run();

      let shot = pickScreenshot(opened.data);
      let view = opened.data;
      if (!shot) {
        const obs = await observeQuiet(env, user, row);
        if (obs) {
          view = { ...opened.data, ...obs };
          shot = pickScreenshot(obs);
        }
      }
      await touchSession(env, row, view);
      return json(sessionView(row, view, { screenshot: shot }), 201);
    } catch (e) {
      return edgeErr(e);
    }
  }

  const sessMatch = /^\/api\/browser\/session\/([^/]+)(?:\/(act|observe))?$/.exec(p);
  if (sessMatch) {
    const sid = decodeURIComponent(sessMatch[1]);
    const op = sessMatch[2] || null;
    const row = ID_RE.test(sid)
      ? await env.DB.prepare("SELECT * FROM workspace_browser_sessions WHERE sid = ? AND user_id = ?").bind(sid, String(user.id)).first()
      : null;
    if (!row) return errorResponse(404, "session_not_found", "Browser session not found");
    // Re-check Space membership on every call (membership may have been revoked mid-session).
    if (row.scope !== "personal") {
      const sc = await resolveScope(env, user, row.scope);
      if (!sc.ok) return errorResponse(404, "session_not_found", "Browser session not found");
    }

    if (!op) {
      if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE");
      let edgeClosed = false;
      if (edgeConfigured(env)) {
        try {
          const closed = await callEdge(env, user, { path: `/api/browser/session/${encodeURIComponent(row.edge_sid)}/close`, caps: ["browser"], scope: row.scope, body: {} });
          edgeClosed = closed.status === 200;
        } catch {
          edgeClosed = false;
        }
      }
      await env.DB.prepare("DELETE FROM workspace_browser_sessions WHERE sid = ?").bind(row.sid).run();
      return json({ ok: true, edge_closed: edgeClosed });
    }

    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");

    if (op === "observe") {
      if (!edgeConfigured(env)) return errorResponse(503, "edge_not_configured", "The AitherOS edge is not configured on this instance");
      try {
        const obs = await callEdge(env, user, { path: `/api/browser/session/${encodeURIComponent(row.edge_sid)}/observe`, caps: ["browser"], scope: row.scope, body: {} });
        if (obs.status !== 200) return edgeSessionFailure(env, row, obs, errorResponse);
        await touchSession(env, row, obs.data);
        return json(sessionView(row, obs.data));
      } catch (e) {
        return edgeErr(e);
      }
    }

    // op === "act"
    const body = await readJson(req);
    const action = String(body.action || "").trim().toLowerCase();
    if (!BROWSER_ACTION_SET.has(action)) {
      return errorResponse(400, "action_not_allowed", `Action '${action || "(empty)"}' is not allowed. Allowed: ${BROWSER_ACTIONS.join(", ")}`);
    }
    const built = buildEdgeAct(action, body, row);
    if (!built.ok) return errorResponse(built.status || 400, built.code, built.message);
    if (!edgeConfigured(env)) return errorResponse(503, "edge_not_configured", "The AitherOS edge is not configured on this instance");
    try {
      const acted = await callEdge(env, user, { path: `/api/browser/session/${encodeURIComponent(row.edge_sid)}/act`, caps: ["browser"], scope: row.scope, body: built.payload });
      if (acted.status !== 200) {
        const reason = edgeErrorText(acted.data);
        if (acted.status === 400 && /ssrf/i.test(reason)) return errorResponse(400, "ssrf_blocked", `URL blocked by edge: ${reason}`);
        if (acted.status === 403 && /not allowed/i.test(reason)) return errorResponse(400, "action_not_allowed", reason);
        return edgeSessionFailure(env, row, acted, errorResponse);
      }
      let view = acted.data;
      let shot = pickScreenshot(acted.data);
      if (!shot) {
        const obs = await observeQuiet(env, user, row);
        if (obs) {
          view = { ...acted.data, ...obs };
          shot = pickScreenshot(obs);
        }
      }
      await touchSession(env, row, view);
      const out = sessionView(row, view, { screenshot: shot });
      out.action = action;
      return json(out);
    } catch (e) {
      return edgeErr(e);
    }
  }

  return errorResponse(404, "not_found", "Unknown AitherBrowser endpoint");
}

function finiteNum(v) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Validate + translate a whitelisted action into the os-edge act payload. */
function buildEdgeAct(action, body, row) {
  const vw = Number(row.viewport_w) || DEFAULT_VIEWPORT.width;
  const vh = Number(row.viewport_h) || DEFAULT_VIEWPORT.height;
  const payload = { action };
  if (action === "goto") {
    const chk = checkPublicUrl(body.url);
    if (!chk.ok) return { ok: false, status: 400, code: "ssrf_blocked", message: `URL blocked: ${chk.reason}` };
    payload.url = chk.url;
    return { ok: true, payload };
  }
  if (action === "back" || action === "forward" || action === "reload") return { ok: true, payload };
  if (action === "click" || action === "dblclick") {
    let x = finiteNum(body.x);
    let y = finiteNum(body.y);
    const nx = finiteNum(body.nx);
    const ny = finiteNum(body.ny);
    if ((x === null || y === null) && nx !== null && ny !== null) {
      if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return { ok: false, code: "invalid_coordinates", message: "nx/ny must be within 0..1" };
      x = nx * vw;
      y = ny * vh;
    }
    if (x === null || y === null) return { ok: false, code: "invalid_coordinates", message: `${action} requires x/y or nx/ny` };
    if (x < 0 || y < 0 || x > vw * 4 || y > vh * 4) return { ok: false, code: "invalid_coordinates", message: "Coordinates out of range" };
    payload.x = Math.round(x);
    payload.y = Math.round(y);
    const button = String(body.button || "left").toLowerCase();
    if (!["left", "right", "middle"].includes(button)) return { ok: false, code: "invalid_button", message: "button must be left, right or middle" };
    payload.button = button;
    return { ok: true, payload };
  }
  if (action === "scroll") {
    const dy = finiteNum(body.delta_y);
    const dx = finiteNum(body.delta_x);
    payload.delta_y = Math.max(-10000, Math.min(10000, Math.round(dy === null ? 360 : dy)));
    if (dx !== null) payload.delta_x = Math.max(-10000, Math.min(10000, Math.round(dx)));
    return { ok: true, payload };
  }
  if (action === "type") {
    const t = body.text == null ? "" : String(body.text);
    if (!t) return { ok: false, code: "invalid_text", message: "type requires text" };
    if (t.length > 4000) return { ok: false, code: "invalid_text", message: "text too long (max 4000)" };
    payload.text = t;
    return { ok: true, payload };
  }
  if (action === "press") {
    const k = String(body.key || "").trim();
    if (!KEY_RE.test(k)) return { ok: false, code: "invalid_key", message: "Invalid key" };
    payload.key = k;
    return { ok: true, payload };
  }
  if (action === "wait") {
    const ms = finiteNum(body.ms);
    payload.ms = Math.max(50, Math.min(5000, Math.round(ms === null ? 500 : ms)));
    return { ok: true, payload };
  }
  return { ok: false, code: "action_not_allowed", message: "Action not allowed" };
}

async function observeQuiet(env, user, row) {
  try {
    const obs = await callEdge(env, user, { path: `/api/browser/session/${encodeURIComponent(row.edge_sid)}/observe`, caps: ["browser"], scope: row.scope, body: {} });
    return obs.status === 200 ? obs.data : null;
  } catch {
    return null;
  }
}

async function edgeSessionFailure(env, row, res, errorResponse) {
  // The edge keeps session ownership in memory; 404/410 or an explicit "not owned" 403 means it no
  // longer knows this session (edge restart / upstream expiry). Drop our row so the UI reopens.
  // Any other 403 (e.g. robots.txt policy) is a per-action refusal: keep the session alive.
  const reason = edgeErrorText(res.data);
  if (res.status === 404 || res.status === 410 || (res.status === 403 && /not owned|unknown session|no such session/i.test(reason))) {
    await env.DB.prepare("DELETE FROM workspace_browser_sessions WHERE sid = ?").bind(row.sid).run();
    return errorResponse(410, "session_expired", "The remote browser session has ended; open a new one");
  }
  if (res.status === 403) {
    return errorResponse(403, "blocked_by_policy", String(reason || "The edge refused this navigation").slice(0, 300));
  }
  return errorResponse(502, "edge_unavailable", `Edge error (HTTP ${res.status})`);
}

async function touchSession(env, row, data) {
  const d = data || {};
  const newUrl = String(d.url || d.current_url || row.url || "").slice(0, MAX_URL_LEN);
  const newTitle = String(d.title || row.title || "").slice(0, 500);
  row.url = newUrl;
  row.title = newTitle;
  try {
    await env.DB.prepare("UPDATE workspace_browser_sessions SET url = ?, title = ?, updated_at = ? WHERE sid = ?")
      .bind(newUrl, newTitle, nowIso(), row.sid).run();
  } catch {
    /* non-fatal */
  }
}

async function pruneUserSessions(env, user) {
  const cutoff = new Date(Date.now() - SESSION_IDLE_TTL_MS).toISOString();
  await env.DB.prepare("DELETE FROM workspace_browser_sessions WHERE user_id = ? AND updated_at < ?").bind(String(user.id), cutoff).run();
  const { results } = await env.DB.prepare(
    "SELECT * FROM workspace_browser_sessions WHERE user_id = ? ORDER BY updated_at DESC"
  ).bind(String(user.id)).all();
  const rows = results || [];
  for (const old of rows.slice(MAX_SESSIONS_PER_USER - 1)) {
    try {
      await callEdge(env, user, { path: `/api/browser/session/${encodeURIComponent(old.edge_sid)}/close`, caps: ["browser"], scope: old.scope, body: {} });
    } catch {
      /* best effort */
    }
    await env.DB.prepare("DELETE FROM workspace_browser_sessions WHERE sid = ?").bind(old.sid).run();
  }
}

// ── MCP tools ───────────────────────────────────────────────────────────────

const SCOPE_PROP = { type: "string", description: "'personal' (default) or 'space:<slug>' (Space membership required)" };

const BROWSER_MCP_TOOLS = [
  {
    name: "browser_list_bookmarks",
    description: "List AitherBrowser bookmarks for the caller's personal scope or a Space they belong to.",
    inputSchema: { type: "object", properties: { scope: SCOPE_PROP } }
  },
  {
    name: "browser_add_bookmark",
    description: "Save an http(s) bookmark to AitherBrowser (personal or Space scope).",
    inputSchema: { type: "object", required: ["url"], properties: { scope: SCOPE_PROP, url: { type: "string" }, title: { type: "string" } } }
  },
  {
    name: "browser_open_session",
    description: "Open a sandboxed remote AitherBrowser session on the sovereign os-edge (SSRF-guarded) and return a live screenshot.",
    inputSchema: { type: "object", properties: { scope: SCOPE_PROP, url: { type: "string" } } }
  },
  {
    name: "browser_act",
    description: "Drive an owned AitherBrowser session with a whitelisted action (goto, back, forward, reload, click, dblclick, scroll, type, press, wait).",
    inputSchema: {
      type: "object",
      required: ["sid", "action"],
      properties: {
        sid: { type: "string" },
        action: { type: "string", enum: BROWSER_ACTIONS.slice() },
        url: { type: "string" },
        x: { type: "number" }, y: { type: "number" }, nx: { type: "number" }, ny: { type: "number" },
        button: { type: "string" }, delta_x: { type: "number" }, delta_y: { type: "number" },
        text: { type: "string" }, key: { type: "string" }, ms: { type: "number" }
      }
    }
  },
  {
    name: "browser_observe",
    description: "Capture the current URL, title and screenshot of an owned AitherBrowser session.",
    inputSchema: { type: "object", required: ["sid"], properties: { sid: { type: "string" } } }
  },
  {
    name: "browser_close_session",
    description: "Close an owned AitherBrowser session.",
    inputSchema: { type: "object", required: ["sid"], properties: { sid: { type: "string" } } }
  }
];

function syntheticDeps(user, args, extra = {}) {
  return {
    json: (data, status = 200) => ({ _status: status, data }),
    errorResponse: (status, code, message) => ({ _status: status, error: { code, message } }),
    readJson: async () => (args && typeof args === "object" ? { ...args } : {}),
    sessionUser: async () => user || null,
    tokenUser: async () => user || null,
    skipCsrf: true,
    ...extra
  };
}

async function runSyntheticRoute(handler, { method, path, query, env, ctx, user, args, ToolError, label }) {
  const reqUrl = new URL(`https://www.openaw.org${path}`);
  for (const [k, v] of Object.entries(query || {})) {
    if (v !== undefined && v !== null && v !== "") reqUrl.searchParams.set(k, String(v));
  }
  const out = await handler(new Request(reqUrl.toString(), { method }), env, ctx, reqUrl, syntheticDeps(user, args));
  if (!out) throw new ToolError(`${label} operation failed`);
  if (out.error) throw new ToolError(out.error.message || `${label} operation failed`);
  if (out.data && out.data.error) throw new ToolError(out.data.error.message || `${label} operation failed`);
  return out.data;
}

async function handleBrowserMcpTool(name, args, ctxObj) {
  if (!BROWSER_MCP_TOOLS.some((t) => t.name === name)) return null;
  const { env, user, ToolError, ctx } = ctxObj;
  if (!user) throw new ToolError("Sign in to use AitherBrowser");
  const a = args || {};
  const sid = encodeURIComponent(String(a.sid || ""));
  const map = {
    browser_list_bookmarks: { method: "GET", path: "/api/browser/bookmarks", query: { scope: a.scope } },
    browser_add_bookmark: { method: "POST", path: "/api/browser/bookmarks" },
    browser_open_session: { method: "POST", path: "/api/browser/session" },
    browser_act: { method: "POST", path: `/api/browser/session/${sid}/act` },
    browser_observe: { method: "POST", path: `/api/browser/session/${sid}/observe` },
    browser_close_session: { method: "DELETE", path: `/api/browser/session/${sid}` }
  };
  const spec = map[name];
  return runSyntheticRoute(handleBrowserRoute, { ...spec, env, ctx, user, args: a, ToolError, label: "AitherBrowser" });
}

// ── OpenAPI ─────────────────────────────────────────────────────────────────

const BROWSER_OPENAPI_PATHS = {
  "/api/browser/config": {
    get: { summary: "AitherBrowser edge status, allowed actions and scope-isolated bookmarks (scope=personal|space:<slug>)" }
  },
  "/api/browser/session": {
    post: { summary: "Open an SSRF-guarded remote AitherBrowser session on the sovereign os-edge; returns sid + live screenshot" }
  },
  "/api/browser/session/{sid}": {
    delete: { summary: "Close an owned AitherBrowser session" }
  },
  "/api/browser/session/{sid}/act": {
    post: { summary: "Run a whitelisted action (goto, back, forward, reload, click, dblclick, scroll, type, press, wait) and return a fresh screenshot" }
  },
  "/api/browser/session/{sid}/observe": {
    post: { summary: "Capture URL, title and screenshot of an owned AitherBrowser session" }
  },
  "/api/browser/bookmarks": {
    get: { summary: "List scope-isolated AitherBrowser bookmarks" },
    post: { summary: "Save an http(s) AitherBrowser bookmark (personal or Space scope)" }
  },
  "/api/browser/bookmarks/{id}": {
    delete: { summary: "Delete an AitherBrowser bookmark visible to the caller" }
  }
};

export {
  BROWSER_ACTIONS,
  EdgeError,
  nowIso,
  newId,
  resolveWorkspaceUser,
  csrfViolation,
  resolveScope,
  isSpaceMember,
  canAccessScopedRow,
  checkPublicUrl,
  isHttpUrl,
  edgeBase,
  edgeConfigured,
  callEdge,
  pickScreenshot,
  ensureBrowserTables,
  isBrowserPath,
  handleBrowserRoute,
  syntheticDeps,
  runSyntheticRoute,
  BROWSER_MCP_TOOLS,
  handleBrowserMcpTool,
  BROWSER_OPENAPI_PATHS
};

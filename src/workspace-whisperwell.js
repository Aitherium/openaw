// src/workspace-whisperwell.js — Standalone Whisperwell (Zulip /api/v1/*) Module for openAW Workspaces
// Implements Zulip-compatible /api/projects/:slug/whisperwell/api/v1/* backed by openaw.org's
// existing D1 workspace chat schema (channels, messages, reactions, users, memberships, projects)
// plus optional SSRF-guarded live_proxy to a self-hosted Whisperwell/Zulip server.
//
// Security invariants:
//   - 401 auth + 403 member/contributor/lead RBAC enforced BEFORE any live_proxy call.
//   - live_proxy enforces strict https:// + full SSRF blocklist (127.0.0.0/8, RFC1918,
//     link-local, CGNAT 100.64.0.0/10, ULA, ::1, ::ffff:*, metadata.google.internal,
//     metadata.goog, instance-data), redirect: "manual" + fail-closed 502 on 3xx,
//     and a strict 2 MiB response body cap.
//   - Upstream API keys are AES-256-GCM sealed at rest and never echoed.
//   - HTML escaping runs BEFORE Occupy Hydra linkification (zero XSS).

const whisperwellTablesReady = new WeakSet();

export const WHISPERWELL_ZULIP_VERSION = "10.0";
export const WHISPERWELL_FEATURE_LEVEL = 365;
export const WHISPERWELL_MODES = Object.freeze(["sovereign_d1", "live_proxy", "hybrid"]);
export const WHISPERWELL_MAX_UPSTREAM_BYTES = 2 * 1024 * 1024; // 2 MiB
export const WHISPERWELL_MAX_CONTENT_LEN = 10_000;
export const WHISPERWELL_MAX_TOPIC_LEN = 120;

const MODE_SET = new Set(WHISPERWELL_MODES);
const CTRL_RE = /[\r\n\x00-\x1f\x7f]/g;
const STREAM_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/;
const EMOJI_RE = /^[a-zA-Z0-9_+-]{1,64}$/;

export const WHISPERWELL_HYDRA_LINKIFIERS = Object.freeze([
  { id: 1, pattern: "\\b(?P<id>INC-\\d{1,8})\\b", url_template: "/servidora/incidents/{id}" },
  { id: 2, pattern: "\\b(?P<id>GID-\\d{1,8})\\b", url_template: "/gidora/issues/{id}" },
  { id: 3, pattern: "\\b(?P<id>PRB-\\d{1,8})\\b", url_template: "/servidora/problems/{id}" },
  { id: 4, pattern: "\\b(?P<id>REQ-\\d{1,8})\\b", url_template: "/servidora/requests/{id}" },
  { id: 5, pattern: "\\b(?P<id>KB-\\d{1,8})\\b", url_template: "/sophidora/articles/{id}" },
  { id: 6, pattern: "\\b(?P<id>OPP-\\d{1,8})\\b", url_template: "/salescompel/opportunities/{id}" },
  { id: 7, pattern: "\\b(?P<id>HR-\\d{1,8})\\b", url_template: "/serenehr/requests/{id}" },
  { id: 8, pattern: "\\b(?P<id>DOC-\\d{1,8})\\b", url_template: "/signxline/envelopes/{id}" }
]);

const LINKIFIER_RULES = Object.freeze([
  { re: /\b(INC-\d{1,8})\b/g, tmpl: "/servidora/incidents/$1" },
  { re: /\b(GID-\d{1,8})\b/g, tmpl: "/gidora/issues/$1" },
  { re: /\b(PRB-\d{1,8})\b/g, tmpl: "/servidora/problems/$1" },
  { re: /\b(REQ-\d{1,8})\b/g, tmpl: "/servidora/requests/$1" },
  { re: /\b(KB-\d{1,8})\b/g, tmpl: "/sophidora/articles/$1" },
  { re: /\b(OPP-\d{1,8})\b/g, tmpl: "/salescompel/opportunities/$1" },
  { re: /\b(HR-\d{1,8})\b/g, tmpl: "/serenehr/requests/$1" },
  { re: /\b(DOC-\d{1,8})\b/g, tmpl: "/signxline/envelopes/$1" }
]);

// ── Crypto, Sanitization & SSRF Guards ────────────────────────────────────

function stripCtrl(raw) {
  return String(raw ?? "").replace(CTRL_RE, "").trim();
}

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderWhisperwellHtml(content) {
  let out = escapeHtml(content);
  for (const rule of LINKIFIER_RULES) {
    out = out.replace(rule.re, (_m, id) => {
      const href = rule.tmpl.replace("$1", encodeURIComponent(id));
      return `<a class="hydra-link" href="${href}">${id}</a>`;
    });
  }
  return `<p>${out}</p>`;
}

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(input) {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(new Uint8Array(digest));
}

function stablePositiveInt(seed, floor = 1000) {
  const s = String(seed || "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return floor + (h % 900_000_000);
}

async function deriveSealKey(env) {
  const seed = String(
    (env && (env.WHISPERWELL_SEAL_KEY || env.SESSION_SECRET || env.AITHER_BUSINESS_SYNC_SECRET)) ||
      "openaw-whisperwell-seal-v1"
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`whisperwell-seal:${seed}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function sealSecret(env, rawSecret) {
  const key = await deriveSealKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = new TextEncoder().encode(String(rawSecret));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pt);
  return `aes256gcm:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ct))}`;
}

async function unsealSecret(env, sealed) {
  const s = String(sealed || "").trim();
  if (!s.startsWith("aes256gcm:")) return null;
  const parts = s.split(":");
  if (parts.length !== 3) return null;
  try {
    const key = await deriveSealKey(env);
    const iv = base64ToBytes(parts[1]);
    const ct = base64ToBytes(parts[2]);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

function isBlockedIpv4Tuple(a, b) {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // multicast + reserved
  return false;
}

export function isBlockedSsrfHost(hostname) {
  const h = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h === "::" ||
    h === "metadata.google.internal" ||
    h === "metadata.goog" ||
    h === "instance-data" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localhost") ||
    h.endsWith(".metadata.google.internal") ||
    h.endsWith(".metadata.goog") ||
    h.endsWith(".instance-data")
  ) {
    return true;
  }
  // Single integer / hex IP encodings
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) return true;
  // IPv4 dotted quad (including octal/hex octet attempts)
  const v4 = /^(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)$/i.exec(h);
  if (v4) {
    const parseOctet = (s) => (s.startsWith("0x") ? Number.parseInt(s, 16) : s.length > 1 && s.startsWith("0") ? Number.parseInt(s, 8) : Number.parseInt(s, 10));
    const octs = [v4[1], v4[2], v4[3], v4[4]].map(parseOctet);
    if (octs.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return true;
    return isBlockedIpv4Tuple(octs[0], octs[1]);
  }
  // IPv6 loopback, ULA (fc00::/7), link-local (fe80::/10), unspecified, and IPv4-mapped (::ffff:*)
  if (
    h.includes("::ffff:") ||
    /^0*:0*:0*:0*:0*:ffff:/i.test(h) ||
    /^(fc|fd|fe[89ab]|ff)/i.test(h) ||
    /^0*:0*:0*:0*:0*:0*:0*:[01]$/i.test(h)
  ) {
    return true;
  }
  // Shortened IPv4 like 127.1 or 10.1
  if (/^(127|10|0)\.\d+$/.test(h)) return true;
  return false;
}

export function cleanWhisperwellHttpsUrl(raw) {
  const s = stripCtrl(raw);
  if (!s || s.length > 300) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return null;
    if (!u.hostname || u.username || u.password) return null;
    if (isBlockedSsrfHost(u.hostname)) return null;
    return u.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function cleanStreamName(raw) {
  const cleaned = stripCtrl(raw).replace(/^[#&]+/, "").trim();
  if (!cleaned || !STREAM_RE.test(cleaned)) return null;
  return cleaned;
}

function cleanTopic(raw) {
  const cleaned = stripCtrl(raw);
  return cleaned ? cleaned.slice(0, WHISPERWELL_MAX_TOPIC_LEN) : "(no topic)";
}

function cleanEmoji(raw) {
  const cleaned = stripCtrl(raw);
  if (!cleaned || !EMOJI_RE.test(cleaned)) return null;
  return cleaned;
}

function parseJsonSafe(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function userEmailFor(user, projectSlug) {
  const login = stripCtrl(user && (user.email || user.login) || "member").toLowerCase();
  if (login.includes("@")) return login;
  return `${login}@${stripCtrl(projectSlug || "openaw").toLowerCase()}.openaw.org`;
}

// ── D1 Schema Initialization ──────────────────────────────────────────────

export async function ensureWhisperwellTables(env) {
  if (!env || !env.DB || whisperwellTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS project_whisperwell_bindings (
      project_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'sovereign_d1',
      whisperwell_url TEXT NOT NULL DEFAULT '',
      api_email TEXT NOT NULL DEFAULT '',
      api_key_enc TEXT NOT NULL DEFAULT '',
      api_key_hash TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_whisperwell_subscriptions (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#4f46e5',
      is_muted INTEGER NOT NULL DEFAULT 0,
      subscribed_at TEXT NOT NULL,
      PRIMARY KEY (project_id, user_id, channel_id)
    )`,
    `CREATE TABLE IF NOT EXISTS project_whisperwell_messages (
      zulip_id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      message_id TEXT NOT NULL UNIQUE,
      channel_id TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '(no topic)',
      msg_type TEXT NOT NULL DEFAULT 'stream',
      recipients_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ww_msgs_proj_id
       ON project_whisperwell_messages(project_id, zulip_id DESC)`,
    `CREATE TABLE IF NOT EXISTS project_whisperwell_queues (
      queue_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      event_types_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_whisperwell_events (
      event_id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      channel_id TEXT NOT NULL DEFAULT '',
      target_user_id TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ww_events_proj_id
       ON project_whisperwell_events(project_id, event_id ASC)`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  whisperwellTablesReady.add(env.DB);
}

// ── Upstream live_proxy with SSRF + No-Redirect + 2 MiB Cap ───────────────

async function readBoundedBytes(res, maxBytes) {
  const cl = Number.parseInt(String(res.headers.get("content-length") || ""), 10);
  if (Number.isFinite(cl) && cl > maxBytes) {
    try { await res.body?.cancel?.(); } catch {}
    return { ok: false, reason: "upstream_response_too_large" };
  }
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        total += chunk.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch {}
          return { ok: false, reason: "upstream_response_too_large" };
        }
        chunks.push(chunk);
      }
    } finally {
      try { reader.releaseLock(); } catch {}
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return { ok: true, bytes: merged };
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > maxBytes) {
    return { ok: false, reason: "upstream_response_too_large" };
  }
  return { ok: true, bytes: buf };
}

async function proxyWhisperwellUpstream(req, env, binding, apiSubPath, { fetchImpl, fail }) {
  const cleanBase = cleanWhisperwellHttpsUrl(binding && binding.whisperwell_url);
  if (!cleanBase) {
    fail(502, "invalid_upstream_url", "Refusing live_proxy: upstream Whisperwell URL failed SSRF validation");
  }
  const incomingUrl = new URL(req.url);
  const targetUrl = `${cleanBase}/api/v1${apiSubPath}${incomingUrl.search || ""}`;
  // Re-validate final URL after path/query composition
  const checkFinal = cleanWhisperwellHttpsUrl(targetUrl);
  if (!checkFinal) {
    fail(502, "invalid_upstream_url", "Refusing live_proxy: composed upstream URL blocked");
  }

  const headers = new Headers();
  headers.set("accept", "application/json");
  headers.set("user-agent", "openaw-whisperwell-proxy/1.0");
  const ctype = stripCtrl(req.headers.get("content-type") || "");
  if (ctype) headers.set("content-type", ctype);

  const apiKey = binding.api_key_enc ? await unsealSecret(env, binding.api_key_enc) : null;
  const apiEmail = stripCtrl(binding.api_email || "");
  if (apiKey && apiEmail) {
    const basic = btoa(`${apiEmail}:${apiKey}`);
    headers.set("authorization", `Basic ${basic}`);
  } else if (apiKey) {
    headers.set("authorization", `Bearer ${apiKey}`);
  }

  const method = req.method.toUpperCase();
  const hasBody = !["GET", "HEAD"].includes(method);
  const bodyText = hasBody ? await req.text() : undefined;
  const doFetch = typeof fetchImpl === "function" ? fetchImpl : fetch;

  let res;
  try {
    res = await doFetch(targetUrl, {
      method,
      headers,
      body: hasBody ? bodyText : undefined,
      redirect: "manual"
    });
  } catch {
    fail(502, "upstream_unreachable", "Whisperwell upstream server could not be reached");
  }

  // Fail closed on any 3xx redirect so credentials never pivot origins
  if (res.status >= 300 && res.status < 400) {
    try { await res.body?.cancel?.(); } catch {}
    fail(502, "upstream_redirect_refused", "Refusing HTTP redirect from Whisperwell upstream");
  }

  const bounded = await readBoundedBytes(res, WHISPERWELL_MAX_UPSTREAM_BYTES);
  if (!bounded.ok) {
    fail(502, "upstream_too_large", "Whisperwell upstream response exceeded 2 MiB limit");
  }

  const respHeaders = new Headers();
  respHeaders.set("content-type", stripCtrl(res.headers.get("content-type") || "application/json"));
  respHeaders.set("cache-control", "no-store");
  return new Response(bounded.bytes, { status: res.status, headers: respHeaders });
}

// ── Param Parsing & Formatting Helpers ────────────────────────────────────

async function readZulipParams(req) {
  const url = new URL(req.url);
  const params = {};
  for (const [k, v] of url.searchParams.entries()) {
    params[k] = v;
  }
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD") return params;
  const raw = await req.text();
  if (!raw) return params;
  const ctype = String(req.headers.get("content-type") || "").toLowerCase();
  if (ctype.includes("application/json")) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { __parse_error: "Invalid JSON payload" };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { __parse_error: "JSON payload must be an object" };
    }
    return Object.assign(params, parsed);
  }
  const form = new URLSearchParams(raw);
  for (const [k, v] of form.entries()) {
    params[k] = v;
  }
  return params;
}

function zulipOk(json, payload = {}, status = 200) {
  return json({ result: "success", msg: "", ...payload }, status);
}

function zulipErr(json, msg, code = "BAD_REQUEST", status = 400) {
  return json({ result: "error", msg, code }, status);
}

function formatBinding(row, projectSlug) {
  if (!row) {
    return {
      configured: false,
      mode: "sovereign_d1",
      whisperwell_url: "",
      api_email: "",
      api_key_configured: false,
      api_key_fingerprint: null,
      enabled: true,
      zulip_base_path: `/api/projects/${encodeURIComponent(projectSlug)}/whisperwell`,
      updated_by: null,
      created_at: null,
      updated_at: null
    };
  }
  return {
    configured: true,
    mode: row.mode || "sovereign_d1",
    whisperwell_url: row.whisperwell_url || "",
    api_email: row.api_email || "",
    api_key_configured: Boolean(row.api_key_enc || row.api_key_hash),
    api_key_fingerprint: row.api_key_hash ? String(row.api_key_hash).slice(0, 12) : null,
    enabled: Number(row.enabled) === 1,
    zulip_base_path: `/api/projects/${encodeURIComponent(projectSlug)}/whisperwell`,
    updated_by: row.updated_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// ── Route Factory ─────────────────────────────────────────────────────────

export function createWhisperwellRoutes(deps) {
  const {
    json, fail, one, all, run, newId, nowIso, readJson,
    isSiteAdmin, loadProject, membershipOf,
    insertMessage, broadcast, emitWorkspaceEvent, appOrigin, audit,
    fetchImpl
  } = deps;

  const isAdmin = (user, env) => Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));

  // MANDATORY SECURITY INVARIANT:
  // Always enforce 401 auth + 403 member/contributor/lead RBAC BEFORE any live_proxy call.
  async function requireAuthRbac(env, user, slug, { write = false, lead = false } = {}) {
    if (!user || user.banned_at) {
      fail(401, "auth_required", "Authentication required to access Whisperwell");
    }
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    const admin = isAdmin(user, env);
    const activeMember = Boolean(membership && !membership.banned_at);
    if (!admin && !activeMember) {
      fail(403, "forbidden", "Space membership required for Whisperwell access");
    }
    const role = admin ? "owner" : String(membership.role || "member");
    if (lead && !["owner", "lead"].includes(role)) {
      fail(403, "forbidden", "Space lead or owner role required");
    }
    if (write && !["contributor", "lead", "owner"].includes(role)) {
      fail(403, "forbidden", "Space contributor role required to write");
    }
    await ensureWhisperwellTables(env);
    const binding = await one(
      env,
      "SELECT * FROM project_whisperwell_bindings WHERE project_id = ?",
      project.id
    );
    return { project, membership, role, binding };
  }

  async function maybeProxy(req, env, binding, apiSubPath) {
    if (binding && Number(binding.enabled) === 1 && binding.mode === "live_proxy") {
      return await proxyWhisperwellUpstream(req, env, binding, apiSubPath, { fetchImpl, fail });
    }
    return null;
  }

  async function recordEvent(env, projectId, eventType, payload, { channelId = "", targetUserId = "" } = {}) {
    await run(
      env,
      `INSERT INTO project_whisperwell_events
         (project_id, event_type, channel_id, target_user_id, payload_json, created_at)
       VALUES (?,?,?,?,?,?)`,
      projectId,
      eventType,
      channelId,
      targetUserId,
      JSON.stringify(payload),
      nowIso()
    );
  }

  async function listSpaceStreams(env, projectId, userId) {
    const chans = await all(
      env,
      "SELECT id, key, name, topic, position FROM channels WHERE project_id = ? AND type = 'text' ORDER BY position ASC, name ASC",
      projectId
    );
    const subs = await all(
      env,
      "SELECT channel_id, color, is_muted FROM project_whisperwell_subscriptions WHERE project_id = ? AND user_id = ?",
      projectId,
      userId
    );
    const subMap = new Map(subs.map((s) => [s.channel_id, s]));
    return chans.map((c) => {
      const sub = subMap.get(c.id);
      return {
        stream_id: stablePositiveInt(`stream:${projectId}:${c.id}`, 10),
        channel_id: c.id,
        name: c.key || c.name,
        description: c.topic || "",
        invite_only: false,
        color: (sub && sub.color) || "#4f46e5",
        is_muted: Boolean(sub && Number(sub.is_muted) === 1)
      };
    });
  }

  async function listSpaceUsers(env, project) {
    const rows = await all(
      env,
      `SELECT u.id, u.login, u.name, u.avatar_url, mb.role
         FROM memberships mb
         JOIN users u ON u.id = mb.user_id
        WHERE mb.project_id = ? AND mb.banned_at IS NULL AND u.banned_at IS NULL`,
      project.id
    );
    return rows.map((u) => {
      const isLead = ["owner", "lead"].includes(u.role);
      const email = userEmailFor(u, project.slug);
      return {
        user_id: stablePositiveInt(`user:${u.id}`),
        openaw_user_id: u.id,
        email,
        delivery_email: email,
        full_name: u.name || u.login,
        is_admin: isLead,
        is_owner: u.role === "owner",
        is_guest: false,
        is_bot: false,
        is_active: true,
        role: isLead ? 200 : 400,
        avatar_url: u.avatar_url || null
      };
    });
  }

  async function hydrateReactionsMap(env, messageIds) {
    const out = new Map();
    if (!messageIds.length) return out;
    const ph = messageIds.map(() => "?").join(",");
    const rows = await all(
      env,
      `SELECT message_id, user_id, emoji FROM reactions WHERE message_id IN (${ph})`,
      ...messageIds
    );
    for (const r of rows) {
      if (!out.has(r.message_id)) out.set(r.message_id, []);
      out.get(r.message_id).push({
        emoji_name: r.emoji,
        emoji_code: r.emoji,
        reaction_type: "unicode_emoji",
        user_id: stablePositiveInt(`user:${r.user_id}`)
      });
    }
    return out;
  }

  async function resolveStreamChannel(env, projectId, target) {
    const raw = stripCtrl(target);
    if (!raw) return null;
    const chans = await all(
      env,
      "SELECT * FROM channels WHERE project_id = ? AND type = 'text'",
      projectId
    );
    if (/^\d+$/.test(raw)) {
      const wantId = Number.parseInt(raw, 10);
      const bySid = chans.find((c) => stablePositiveInt(`stream:${projectId}:${c.id}`, 10) === wantId);
      if (bySid) return bySid;
    }
    const clean = raw.replace(/^[#&]+/, "").toLowerCase();
    return chans.find(
      (c) => String(c.key || "").toLowerCase() === clean || String(c.name || "").toLowerCase() === clean
    ) || null;
  }

  return [
    // ----- Space Binding Config (GET: member, PUT: lead/owner) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/whisperwell\/binding$/, async ({ env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug);
      return json({ ok: true, binding: formatBinding(binding, project.slug) });
    }],

    ["PUT", /^\/api\/projects\/([\w-]+)\/whisperwell\/binding$/, async ({ req, env, user }, slug) => {
      const { project, binding: existing } = await requireAuthRbac(env, user, slug, { lead: true });
      const body = await readJson(req);
      const mode = stripCtrl(body.mode || (existing && existing.mode) || "sovereign_d1").toLowerCase();
      if (!MODE_SET.has(mode)) {
        fail(400, "invalid_mode", `mode must be one of: ${WHISPERWELL_MODES.join(", ")}`);
      }
      let cleanUrl = existing ? existing.whisperwell_url : "";
      if (body.whisperwell_url !== undefined) {
        const rawUrl = stripCtrl(body.whisperwell_url);
        if (!rawUrl) {
          cleanUrl = "";
        } else {
          const validated = cleanWhisperwellHttpsUrl(rawUrl);
          if (!validated) {
            fail(400, "invalid_whisperwell_url", "whisperwell_url must be a public https:// URL (SSRF blocked)");
          }
          cleanUrl = validated;
        }
      }
      if (mode === "live_proxy" && !cleanUrl) {
        fail(400, "missing_whisperwell_url", "live_proxy mode requires a valid https:// whisperwell_url");
      }

      const apiEmail = body.api_email !== undefined
        ? stripCtrl(body.api_email).slice(0, 160)
        : (existing ? existing.api_email : "");
      let apiKeyEnc = existing ? existing.api_key_enc : "";
      let apiKeyHash = existing ? existing.api_key_hash : "";
      if (body.api_key !== undefined && String(body.api_key).trim() !== "") {
        const rawKey = stripCtrl(body.api_key);
        if (rawKey.length < 8 || rawKey.length > 256) {
          fail(400, "invalid_api_key", "api_key must be 8..256 characters");
        }
        apiKeyEnc = await sealSecret(env, rawKey);
        apiKeyHash = await sha256Hex(rawKey);
      }

      const enabled = body.enabled !== undefined ? (body.enabled ? 1 : 0) : (existing ? Number(existing.enabled) : 1);
      const now = nowIso();
      const createdAt = existing ? existing.created_at : now;

      await run(
        env,
        `INSERT INTO project_whisperwell_bindings
           (project_id, mode, whisperwell_url, api_email, api_key_enc, api_key_hash,
            enabled, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           mode = excluded.mode,
           whisperwell_url = excluded.whisperwell_url,
           api_email = excluded.api_email,
           api_key_enc = excluded.api_key_enc,
           api_key_hash = excluded.api_key_hash,
           enabled = excluded.enabled,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        mode,
        cleanUrl,
        apiEmail,
        apiKeyEnc,
        apiKeyHash,
        enabled,
        user.id,
        createdAt,
        now
      );

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "whisperwell.binding.update",
          target: project.slug,
          detail: { mode, enabled: enabled === 1, has_url: Boolean(cleanUrl) }
        });
      }

      const saved = await one(env, "SELECT * FROM project_whisperwell_bindings WHERE project_id = ?", project.id);
      return json({ ok: true, binding: formatBinding(saved, project.slug) });
    }],

    // ----- Zulip GET /api/v1/server_settings -----
    ["GET", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/server_settings$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug);
      const proxied = await maybeProxy(req, env, binding, "/server_settings");
      if (proxied) return proxied;

      const origin = typeof appOrigin === "function" ? appOrigin(req, env) : new URL(req.url).origin;
      const base = `${String(origin).replace(/\/+$/, "")}/api/projects/${encodeURIComponent(project.slug)}/whisperwell`;
      return zulipOk(json, {
        zulip_version: WHISPERWELL_ZULIP_VERSION,
        zulip_feature_level: WHISPERWELL_FEATURE_LEVEL,
        realm_uri: base,
        realm_name: `${project.name} (Whisperwell)`,
        realm_description: `Whisperwell Zulip-compatible chat for openAW Space ${project.slug}`,
        push_notifications_enabled: true,
        email_auth_enabled: true,
        require_email_format_usernames: false,
        authentication_methods: { password: true, oidc: true, zeroauthy_oidc: true },
        external_authentication_methods: [
          {
            name: "zeroauthy",
            display_name: "ZeroAuthy SSO",
            login_url: `${String(origin).replace(/\/+$/, "")}/auth/zeroauthy/login`
          }
        ],
        branding: { product: "Whisperwell", powered_by: "openaw.org", license: "Apache-2.0" }
      });
    }],

    // ----- Zulip POST /api/v1/fetch_api_key (contributor/lead/owner RBAC) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/fetch_api_key$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, "/fetch_api_key");
      if (proxied) return proxied;

      const email = userEmailFor(user, project.slug);
      return zulipOk(json, {
        email,
        user_id: stablePositiveInt(`user:${user.id}`),
        api_key: `wwk_${newId("tok")}`
      });
    }],

    // ----- Zulip POST /api/v1/register -----
    ["POST", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/register$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug);
      const proxied = await maybeProxy(req, env, binding, "/register");
      if (proxied) return proxied;

      const params = await readZulipParams(req);
      if (params.__parse_error) return zulipErr(json, params.__parse_error, "BAD_REQUEST", 400);
      let eventTypes = [];
      if (params.event_types) {
        const parsed = Array.isArray(params.event_types)
          ? params.event_types
          : parseJsonSafe(params.event_types, null);
        if (!Array.isArray(parsed)) return zulipErr(json, "event_types must be a JSON array");
        eventTypes = parsed.map((x) => stripCtrl(x)).filter(Boolean);
      }

      const qid = newId("wwq");
      await run(
        env,
        `INSERT INTO project_whisperwell_queues
           (queue_id, project_id, owner_user_id, event_types_json, created_at)
         VALUES (?,?,?,?,?)`,
        qid,
        project.id,
        user.id,
        JSON.stringify(eventTypes),
        nowIso()
      );

      const latestEv = await one(
        env,
        "SELECT MAX(event_id) AS max_id FROM project_whisperwell_events WHERE project_id = ?",
        project.id
      );
      const latestMsg = await one(
        env,
        "SELECT MAX(zulip_id) AS max_id FROM project_whisperwell_messages WHERE project_id = ?",
        project.id
      );
      const subscriptions = await listSpaceStreams(env, project.id, user.id);
      const realmUsers = await listSpaceUsers(env, project);
      const email = userEmailFor(user, project.slug);

      return zulipOk(json, {
        queue_id: qid,
        last_event_id: Number((latestEv && latestEv.max_id) || 0),
        max_message_id: Number((latestMsg && latestMsg.max_id) || 0),
        zulip_version: WHISPERWELL_ZULIP_VERSION,
        zulip_feature_level: WHISPERWELL_FEATURE_LEVEL,
        user_id: stablePositiveInt(`user:${user.id}`),
        email,
        full_name: user.name || user.login,
        realm_name: `${project.name} (Whisperwell)`,
        subscriptions,
        realm_users: realmUsers,
        realm_linkifiers: WHISPERWELL_HYDRA_LINKIFIERS
      });
    }],

    // ----- Zulip GET /api/v1/events -----
    ["GET", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/events$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug);
      const proxied = await maybeProxy(req, env, binding, "/events");
      if (proxied) return proxied;

      const url = new URL(req.url);
      const qid = stripCtrl(url.searchParams.get("queue_id") || "");
      const lastId = Number.parseInt(String(url.searchParams.get("last_event_id") || "0"), 10) || 0;
      const queue = await one(
        env,
        "SELECT * FROM project_whisperwell_queues WHERE queue_id = ? AND project_id = ?",
        qid,
        project.id
      );
      if (!queue || queue.owner_user_id !== user.id) {
        return zulipErr(json, `Bad event queue id: ${qid}`, "BAD_EVENT_QUEUE_ID", 400);
      }

      const allowedTypes = new Set(parseJsonSafe(queue.event_types_json, []));
      const rows = await all(
        env,
        `SELECT event_id, event_type, target_user_id, payload_json
           FROM project_whisperwell_events
          WHERE project_id = ? AND event_id > ?
          ORDER BY event_id ASC
          LIMIT 200`,
        project.id,
        lastId
      );
      const events = [];
      for (const r of rows) {
        if (r.target_user_id && r.target_user_id !== user.id) continue;
        if (allowedTypes.size > 0 && !allowedTypes.has(r.event_type)) continue;
        const payload = parseJsonSafe(r.payload_json, {});
        events.push({ ...payload, id: Number(r.event_id), type: r.event_type });
      }
      if (!events.length) {
        events.push({ id: lastId, type: "heartbeat" });
      }
      return zulipOk(json, { queue_id: qid, events });
    }],

    // ----- Zulip GET /api/v1/messages -----
    ["GET", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/messages$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug);
      const proxied = await maybeProxy(req, env, binding, "/messages");
      if (proxied) return proxied;

      const url = new URL(req.url);
      const narrowRaw = url.searchParams.get("narrow") || "";
      let narrow = [];
      if (narrowRaw) {
        const parsed = parseJsonSafe(narrowRaw, null);
        if (!Array.isArray(parsed)) return zulipErr(json, "narrow must be a JSON list");
        narrow = parsed.filter((x) => x && typeof x === "object");
      }

      let streamFilter = null;
      let topicFilter = null;
      let senderFilter = null;
      let searchFilter = null;
      for (const term of narrow) {
        const op = stripCtrl(term.operator).toLowerCase();
        const val = stripCtrl(term.operand);
        if (op === "stream" || op === "channel") streamFilter = val.replace(/^[#&]+/, "").toLowerCase();
        else if (op === "topic") topicFilter = val.toLowerCase();
        else if (op === "sender") senderFilter = val.toLowerCase();
        else if (op === "search") searchFilter = val.toLowerCase();
      }

      const rows = await all(
        env,
        `SELECT m.id AS msg_id, m.channel_id, m.author_id, m.body, m.embed, m.created_at,
                c.key AS channel_key, c.name AS channel_name,
                u.login AS author_login, u.name AS author_name,
                wm.zulip_id, wm.topic AS ww_topic, wm.msg_type AS ww_type
           FROM messages m
           JOIN channels c ON c.id = m.channel_id
           LEFT JOIN users u ON u.id = m.author_id
           LEFT JOIN project_whisperwell_messages wm ON wm.message_id = m.id
          WHERE c.project_id = ? AND m.deleted_at IS NULL
          ORDER BY m.created_at ASC, m.id ASC
          LIMIT 500`,
        project.id
      );

      const rxMap = await hydrateReactionsMap(env, rows.map((r) => r.msg_id));
      const matched = [];
      for (const r of rows) {
        const embed = parseJsonSafe(r.embed, {});
        const streamName = r.channel_key || r.channel_name || "general";
        const topic = r.ww_topic || (embed && embed.topic) || "(no topic)";
        const email = userEmailFor({ login: r.author_login || r.author_id }, project.slug);
        if (streamFilter && streamName.toLowerCase() !== streamFilter) continue;
        if (topicFilter && topic.toLowerCase() !== topicFilter) continue;
        if (senderFilter && senderFilter !== email.toLowerCase() && senderFilter !== String(r.author_login || "").toLowerCase()) continue;
        if (searchFilter && !`${topic} ${r.body}`.toLowerCase().includes(searchFilter)) continue;

        const zid = r.zulip_id ? Number(r.zulip_id) : stablePositiveInt(`msg:${r.msg_id}`);
        matched.push({
          id: zid,
          openaw_message_id: r.msg_id,
          sender_id: stablePositiveInt(`user:${r.author_id}`),
          sender_email: email,
          sender_full_name: r.author_name || r.author_login || "Member",
          type: r.ww_type || "stream",
          display_recipient: streamName,
          stream_id: stablePositiveInt(`stream:${project.id}:${r.channel_id}`, 10),
          subject: topic,
          content: r.body,
          rendered_content: renderWhisperwellHtml(r.body),
          content_type: "text/html",
          timestamp: Math.floor((Date.parse(r.created_at) || Date.now()) / 1000),
          client: "Whisperwell",
          reactions: rxMap.get(r.msg_id) || [],
          flags: ["read"]
        });
      }

      const numBefore = Math.max(0, Math.min(200, Number.parseInt(String(url.searchParams.get("num_before") || "50"), 10) || 50));
      const sliced = matched.slice(-Math.max(1, numBefore));
      return zulipOk(json, {
        messages: sliced,
        found_anchor: true,
        found_oldest: sliced.length === matched.length,
        found_newest: true
      });
    }],

    // ----- Zulip POST /api/v1/messages (contributor/lead/owner RBAC) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/messages$/, async ({ req, env, ctx, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, "/messages");
      if (proxied) return proxied;

      const params = await readZulipParams(req);
      if (params.__parse_error) return zulipErr(json, params.__parse_error);
      const kind = stripCtrl(params.type || "stream").toLowerCase();
      if (!["stream", "channel", "direct", "private"].includes(kind)) {
        return zulipErr(json, "Invalid message type");
      }
      const content = String(params.content || "").trim();
      if (!content || content.length > WHISPERWELL_MAX_CONTENT_LEN) {
        return zulipErr(json, "content must be 1..10000 characters");
      }

      const channel = await resolveStreamChannel(env, project.id, params.to || "general");
      if (!channel) {
        return zulipErr(json, "Stream not found in this Space", "STREAM_DOES_NOT_EXIST", 404);
      }
      const topic = cleanTopic(params.topic || params.subject || "");
      const embed = { type: "whisperwell", topic };
      let createdMsg;
      if (typeof insertMessage === "function") {
        createdMsg = await insertMessage(env, {
          channel,
          userId: user.id,
          body: content,
          embed
        });
      } else {
        const msgId = newId("msg");
        const ts = nowIso();
        await run(
          env,
          "INSERT INTO messages (id, channel_id, author_id, body, embed, created_at) VALUES (?,?,?,?,?,?)",
          msgId,
          channel.id,
          user.id,
          content,
          JSON.stringify(embed),
          ts
        );
        createdMsg = { id: msgId, channel_id: channel.id, author_id: user.id, body: content, embed, created_at: ts };
      }

      await run(
        env,
        `INSERT INTO project_whisperwell_messages
           (project_id, message_id, channel_id, topic, msg_type, recipients_json, created_at)
         VALUES (?,?,?,?,?,?,?)`,
        project.id,
        createdMsg.id,
        channel.id,
        topic,
        kind === "direct" || kind === "private" ? "private" : "stream",
        JSON.stringify([channel.key || channel.name]),
        createdMsg.created_at || nowIso()
      );
      const wwRow = await one(
        env,
        "SELECT zulip_id FROM project_whisperwell_messages WHERE message_id = ?",
        createdMsg.id
      );
      const zulipId = Number((wwRow && wwRow.zulip_id) || stablePositiveInt(`msg:${createdMsg.id}`));
      const email = userEmailFor(user, project.slug);
      const zulipMsg = {
        id: zulipId,
        openaw_message_id: createdMsg.id,
        sender_id: stablePositiveInt(`user:${user.id}`),
        sender_email: email,
        sender_full_name: user.name || user.login,
        type: "stream",
        display_recipient: channel.key || channel.name,
        stream_id: stablePositiveInt(`stream:${project.id}:${channel.id}`, 10),
        subject: topic,
        content,
        rendered_content: renderWhisperwellHtml(content),
        timestamp: Math.floor(Date.now() / 1000),
        reactions: [],
        flags: ["read"]
      };

      await recordEvent(env, project.id, "message", { message: zulipMsg }, { channelId: channel.id });
      if (typeof broadcast === "function") {
        const bp = broadcast(env, channel.id, { type: "message.created", message: createdMsg });
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(bp);
        else await bp;
      }
      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: channel.key || channel.name,
            eventType: "whisperwell.message.created",
            entityKind: "message",
            entityId: createdMsg.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: { zulip_id: zulipId, topic, excerpt: content.slice(0, 180) }
          });
        } catch {}
      }
      return zulipOk(json, { id: zulipId, openaw_message_id: createdMsg.id });
    }],

    // ----- Zulip PATCH /api/v1/messages/:id -----
    ["PATCH", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/messages\/([\w-]+)$/, async ({ req, env, user }, slug, idParam) => {
      const { project, role, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, `/messages/${encodeURIComponent(idParam)}`);
      if (proxied) return proxied;

      const params = await readZulipParams(req);
      if (params.__parse_error) return zulipErr(json, params.__parse_error);
      const ww = /^\d+$/.test(idParam)
        ? await one(env, "SELECT * FROM project_whisperwell_messages WHERE project_id = ? AND zulip_id = ?", project.id, Number(idParam))
        : await one(env, "SELECT * FROM project_whisperwell_messages WHERE project_id = ? AND message_id = ?", project.id, idParam);
      if (!ww) return zulipErr(json, "Message not found", "BAD_REQUEST", 404);

      const msg = await one(env, "SELECT * FROM messages WHERE id = ? AND deleted_at IS NULL", ww.message_id);
      if (!msg) return zulipErr(json, "Message not found", "BAD_REQUEST", 404);
      if (msg.author_id !== user.id && !["owner", "lead"].includes(role)) {
        fail(403, "forbidden", "Only the message author or Space leads can edit this message");
      }

      const nextBody = params.content !== undefined ? String(params.content).trim() : msg.body;
      if (!nextBody || nextBody.length > WHISPERWELL_MAX_CONTENT_LEN) {
        return zulipErr(json, "content must be 1..10000 characters");
      }
      const nextTopic = params.topic !== undefined || params.subject !== undefined
        ? cleanTopic(params.topic ?? params.subject)
        : ww.topic;

      await run(env, "UPDATE messages SET body = ? WHERE id = ?", nextBody, msg.id);
      await run(env, "UPDATE project_whisperwell_messages SET topic = ? WHERE zulip_id = ?", nextTopic, ww.zulip_id);
      await recordEvent(env, project.id, "update_message", {
        message_id: Number(ww.zulip_id),
        orig_content: nextBody,
        rendered_content: renderWhisperwellHtml(nextBody),
        subject: nextTopic,
        user_id: stablePositiveInt(`user:${user.id}`)
      }, { channelId: ww.channel_id });
      return zulipOk(json, { id: Number(ww.zulip_id) });
    }],

    // ----- Zulip DELETE /api/v1/messages/:id -----
    ["DELETE", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/messages\/([\w-]+)$/, async ({ req, env, user }, slug, idParam) => {
      const { project, role, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, `/messages/${encodeURIComponent(idParam)}`);
      if (proxied) return proxied;

      const ww = /^\d+$/.test(idParam)
        ? await one(env, "SELECT * FROM project_whisperwell_messages WHERE project_id = ? AND zulip_id = ?", project.id, Number(idParam))
        : await one(env, "SELECT * FROM project_whisperwell_messages WHERE project_id = ? AND message_id = ?", project.id, idParam);
      if (!ww) return zulipErr(json, "Message not found", "BAD_REQUEST", 404);

      const msg = await one(env, "SELECT * FROM messages WHERE id = ? AND deleted_at IS NULL", ww.message_id);
      if (!msg) return zulipErr(json, "Message not found", "BAD_REQUEST", 404);
      if (msg.author_id !== user.id && !["owner", "lead"].includes(role)) {
        fail(403, "forbidden", "Only the message author or Space leads can delete this message");
      }

      await run(env, "UPDATE messages SET deleted_at = ? WHERE id = ?", nowIso(), msg.id);
      await recordEvent(env, project.id, "delete_message", {
        message_id: Number(ww.zulip_id),
        message_type: ww.msg_type || "stream",
        topic: ww.topic
      }, { channelId: ww.channel_id });
      return zulipOk(json, { id: Number(ww.zulip_id) });
    }],

    // ----- Zulip GET/POST/DELETE /api/v1/users/me/subscriptions -----
    ["GET", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/users\/me\/subscriptions$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug);
      const proxied = await maybeProxy(req, env, binding, "/users/me/subscriptions");
      if (proxied) return proxied;
      const subscriptions = await listSpaceStreams(env, project.id, user.id);
      return zulipOk(json, { subscriptions });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/users\/me\/subscriptions$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, "/users/me/subscriptions");
      if (proxied) return proxied;

      const params = await readZulipParams(req);
      if (params.__parse_error) return zulipErr(json, params.__parse_error);
      const rawSubs = Array.isArray(params.subscriptions)
        ? params.subscriptions
        : parseJsonSafe(params.subscriptions, null);
      if (!Array.isArray(rawSubs) || !rawSubs.length) {
        return zulipErr(json, "subscriptions must be a non-empty JSON array");
      }

      const email = userEmailFor(user, project.slug);
      const subscribed = { [email]: [] };
      const already = { [email]: [] };

      for (const entry of rawSubs.slice(0, 25)) {
        const name = cleanStreamName(entry && entry.name);
        if (!name) return zulipErr(json, "Invalid stream name");
        const key = name.toLowerCase();
        let ch = await one(
          env,
          "SELECT * FROM channels WHERE project_id = ? AND LOWER(key) = ? LIMIT 1",
          project.id,
          key
        );
        if (!ch) {
          const cid = newId("ch");
          const desc = stripCtrl((entry && entry.description) || "").slice(0, 200);
          await run(
            env,
            "INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?,?,?,?,?,?)",
            cid,
            project.id,
            key,
            name,
            "text",
            50
          );
          ch = { id: cid, key, name, topic: desc };
        }
        const existingSub = await one(
          env,
          "SELECT 1 AS ok FROM project_whisperwell_subscriptions WHERE project_id = ? AND user_id = ? AND channel_id = ?",
          project.id,
          user.id,
          ch.id
        );
        if (existingSub) {
          already[email].push(name);
        } else {
          await run(
            env,
            `INSERT INTO project_whisperwell_subscriptions (project_id, user_id, channel_id, subscribed_at)
             VALUES (?,?,?,?)`,
            project.id,
            user.id,
            ch.id,
            nowIso()
          );
          subscribed[email].push(name);
        }
      }
      return zulipOk(json, { subscribed, already_subscribed: already });
    }],

    ["DELETE", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/users\/me\/subscriptions$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, "/users/me/subscriptions");
      if (proxied) return proxied;

      const params = await readZulipParams(req);
      if (params.__parse_error) return zulipErr(json, params.__parse_error);
      const names = Array.isArray(params.subscriptions)
        ? params.subscriptions
        : parseJsonSafe(params.subscriptions, null);
      if (!Array.isArray(names) || !names.length) {
        return zulipErr(json, "subscriptions must be a non-empty JSON array");
      }
      const removed = [];
      const notRemoved = [];
      for (const rawName of names.slice(0, 25)) {
        const name = cleanStreamName(rawName);
        if (!name) return zulipErr(json, "Invalid stream name");
        const ch = await resolveStreamChannel(env, project.id, name);
        if (!ch) {
          notRemoved.push(name);
          continue;
        }
        const r = await run(
          env,
          "DELETE FROM project_whisperwell_subscriptions WHERE project_id = ? AND user_id = ? AND channel_id = ?",
          project.id,
          user.id,
          ch.id
        );
        if (r && r.meta && Number(r.meta.changes || 0) > 0) removed.push(name);
        else notRemoved.push(name);
      }
      return zulipOk(json, { removed, not_removed: notRemoved });
    }],

    // ----- Zulip POST/DELETE /api/v1/messages/:id/reactions (contributor+ RBAC) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/messages\/([\w-]+)\/reactions$/, async ({ req, env, user }, slug, idParam) => {
      const { project, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, `/messages/${encodeURIComponent(idParam)}/reactions`);
      if (proxied) return proxied;

      const params = await readZulipParams(req);
      if (params.__parse_error) return zulipErr(json, params.__parse_error);
      const emoji = cleanEmoji(params.emoji_name);
      if (!emoji) return zulipErr(json, "Invalid emoji_name");

      const ww = /^\d+$/.test(idParam)
        ? await one(env, "SELECT * FROM project_whisperwell_messages WHERE project_id = ? AND zulip_id = ?", project.id, Number(idParam))
        : await one(env, "SELECT * FROM project_whisperwell_messages WHERE project_id = ? AND message_id = ?", project.id, idParam);
      if (!ww) return zulipErr(json, "Message not found", "BAD_REQUEST", 404);
      const liveMsg = await one(env, "SELECT id FROM messages WHERE id = ? AND deleted_at IS NULL", ww.message_id);
      if (!liveMsg) return zulipErr(json, "Message not found", "BAD_REQUEST", 404);

      await run(
        env,
        "INSERT OR IGNORE INTO reactions (message_id, user_id, emoji) VALUES (?,?,?)",
        ww.message_id,
        user.id,
        emoji
      );
      await recordEvent(env, project.id, "reaction", {
        op: "add",
        message_id: Number(ww.zulip_id),
        emoji_name: emoji,
        user_id: stablePositiveInt(`user:${user.id}`)
      }, { channelId: ww.channel_id });
      return zulipOk(json);
    }],

    ["DELETE", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/messages\/([\w-]+)\/reactions$/, async ({ req, env, user }, slug, idParam) => {
      const { project, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, `/messages/${encodeURIComponent(idParam)}/reactions`);
      if (proxied) return proxied;

      const params = await readZulipParams(req);
      if (params.__parse_error) return zulipErr(json, params.__parse_error);
      const emoji = cleanEmoji(params.emoji_name);
      if (!emoji) return zulipErr(json, "Invalid emoji_name");

      const ww = /^\d+$/.test(idParam)
        ? await one(env, "SELECT * FROM project_whisperwell_messages WHERE project_id = ? AND zulip_id = ?", project.id, Number(idParam))
        : await one(env, "SELECT * FROM project_whisperwell_messages WHERE project_id = ? AND message_id = ?", project.id, idParam);
      if (!ww) return zulipErr(json, "Message not found", "BAD_REQUEST", 404);
      const liveMsg = await one(env, "SELECT id FROM messages WHERE id = ? AND deleted_at IS NULL", ww.message_id);
      if (!liveMsg) return zulipErr(json, "Message not found", "BAD_REQUEST", 404);

      await run(
        env,
        "DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?",
        ww.message_id,
        user.id,
        emoji
      );
      await recordEvent(env, project.id, "reaction", {
        op: "remove",
        message_id: Number(ww.zulip_id),
        emoji_name: emoji,
        user_id: stablePositiveInt(`user:${user.id}`)
      }, { channelId: ww.channel_id });
      return zulipOk(json);
    }],

    // ----- Zulip POST /api/v1/typing (contributor+ RBAC) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/typing$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug, { write: true });
      const proxied = await maybeProxy(req, env, binding, "/typing");
      if (proxied) return proxied;

      const params = await readZulipParams(req);
      if (params.__parse_error) return zulipErr(json, params.__parse_error);
      const op = stripCtrl(params.op).toLowerCase();
      if (op !== "start" && op !== "stop") return zulipErr(json, "op must be 'start' or 'stop'");
      const topic = cleanTopic(params.topic || "");
      await recordEvent(env, project.id, "typing", {
        op,
        topic,
        sender: { user_id: stablePositiveInt(`user:${user.id}`), email: userEmailFor(user, project.slug) }
      });
      return zulipOk(json);
    }],

    // ----- Zulip GET /api/v1/users/me & /api/v1/users -----
    ["GET", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/users\/me$/, async ({ req, env, user }, slug) => {
      const { project, role, binding } = await requireAuthRbac(env, user, slug);
      const proxied = await maybeProxy(req, env, binding, "/users/me");
      if (proxied) return proxied;
      const email = userEmailFor(user, project.slug);
      const isLead = ["owner", "lead"].includes(role);
      return zulipOk(json, {
        user_id: stablePositiveInt(`user:${user.id}`),
        email,
        delivery_email: email,
        full_name: user.name || user.login,
        is_admin: isLead,
        is_owner: role === "owner",
        is_guest: false,
        is_bot: false,
        is_active: true,
        role: isLead ? 200 : 400
      });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/whisperwell\/api\/v1\/users$/, async ({ req, env, user }, slug) => {
      const { project, binding } = await requireAuthRbac(env, user, slug);
      const proxied = await maybeProxy(req, env, binding, "/users");
      if (proxied) return proxied;
      const members = await listSpaceUsers(env, project);
      return zulipOk(json, { members });
    }]
  ];
}

export const WHISPERWELL_OPENAPI_PATHS = Object.freeze({
  "/api/projects/{slug}/whisperwell/binding": {
    get: { summary: "Get masked Whisperwell Space binding", security: [{ bearerAuth: [] }] },
    put: { summary: "Configure sovereign D1 or SSRF-guarded live_proxy Whisperwell binding (lead only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/whisperwell/api/v1/server_settings": {
    get: { summary: "Zulip-compatible server_settings for Space", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/whisperwell/api/v1/register": {
    post: { summary: "Register a Whisperwell/Zulip event queue", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/whisperwell/api/v1/events": {
    get: { summary: "Poll queued Whisperwell/Zulip events by cursor", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/whisperwell/api/v1/messages": {
    get: { summary: "Query Whisperwell/Zulip messages with narrow filters", security: [{ bearerAuth: [] }] },
    post: { summary: "Send a Whisperwell/Zulip message into Space channels", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/whisperwell/api/v1/users/me/subscriptions": {
    get: { summary: "List subscribed Whisperwell/Zulip streams", security: [{ bearerAuth: [] }] },
    post: { summary: "Subscribe or create Whisperwell/Zulip streams", security: [{ bearerAuth: [] }] },
    delete: { summary: "Unsubscribe from Whisperwell/Zulip streams", security: [{ bearerAuth: [] }] }
  }
});

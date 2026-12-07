// Modular Facebook + LinkedIn + Reddit social layer for openAW.
// Pure ESM + WebCrypto (Cloudflare Workers & Node 20+ compatible).
import { emitWorkspaceEvent } from "../workspace-realtime.js";

const socialTablesReady = new WeakSet();

const VALID_POST_VISIBILITIES = new Set(["public", "followers", "friends"]);
const VALID_OPPORTUNITY_KINDS = new Set(["bounty", "job", "gig", "collab"]);
const VALID_OPP_UPDATE_STATUSES = new Set(["open", "closed", "filled"]);
const VALID_APP_REVIEW_STATUSES = new Set(["submitted", "reviewing", "shortlisted", "accepted", "rejected"]);
const VALID_RSVP_STATUSES = new Set(["going", "interested", "none"]);
const VALID_MOD_ACTIONS = new Set(["dismiss", "remove"]);
const VALID_FEED_SORTS = new Set(["hot", "new", "top", "following"]);
const VALID_COMMENT_SORTS = new Set(["best", "top", "new"]);
export const VALID_REACTION_EMOJIS = new Set(["like", "love", "laugh", "wow", "insightful", "rocket", "+1"]);
const VALID_SPACE_PRESETS = new Set(["darkglass", "cyberamber", "retro90s", "midnight", "neon", "paper", "terminal", "aurora"]);
const VALID_SPACE_FONTS = new Set(["system", "mono", "serif", "sans", "display"]);
const VALID_SPACE_LAYOUTS = new Set(["classic", "two_col", "single_col", "studio", "minimal"]);
const VALID_SPACE_VISIBILITIES = new Set(["public", "friends", "private"]);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MEDIA_REL_URL_RE = /^\/api\/media\/[A-Za-z0-9_-]{4,80}$/;
const XSS_SPACE_RE = /<\s*\/?\s*(script|style|iframe|object|embed|link|base|meta|form|img|video|audio)\b|javascript:|vbscript:|data\s*:\s*text\/html|on[a-z]+\s*=|srcdoc\s*=|expression\s*\(/i;

function defaultEsc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

function defaultHtml(body, status = 200, headers = {}) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", ...headers }
  });
}

function defaultAppOrigin(env, url) {
  const fromEnv = env && env.APP_ORIGIN ? String(env.APP_ORIGIN).replace(/\/+$/, "") : "";
  if (fromEnv) return fromEnv;
  if (url && url.origin) return String(url.origin).replace(/\/+$/, "");
  return "https://www.openaw.org";
}

function safeJsonParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function safeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    diff |= (a[i] || 0) ^ (b[i] || 0);
  }
  return diff === 0;
}

function bytesFromBase64Url(str) {
  const clean = String(str || "").trim();
  if (!/^[A-Za-z0-9_-]+$/.test(clean)) return null;
  const padLen = (4 - (clean.length % 4)) % 4;
  const b64 = clean.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function bytesFromBase64(str) {
  const clean = String(str || "").replace(/\s+/g, "");
  if (!clean) return null;
  try {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function bytesFromHex(str) {
  const clean = String(str || "").trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function decodeSignatureBytes(sigStr) {
  const s = String(sigStr || "").trim();
  if (!s) return null;
  if (/^[0-9a-fA-F]{64}$/.test(s) || /^[0-9a-fA-F]{128}$/.test(s)) {
    return bytesFromHex(s);
  }
  return bytesFromBase64Url(s);
}

function decodeEd25519PublicKey(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (s.includes("BEGIN PUBLIC KEY")) {
    const body = s
      .replace(/-----BEGIN PUBLIC KEY-----/g, "")
      .replace(/-----END PUBLIC KEY-----/g, "")
      .replace(/\s+/g, "");
    const bytes = bytesFromBase64(body);
    return bytes ? { format: "spki", bytes } : null;
  }
  const stripped = s.startsWith("ed25519:") ? s.slice("ed25519:".length).trim() : s;
  if (/^[0-9a-fA-F]{64}$/.test(stripped)) {
    const bytes = bytesFromHex(stripped);
    return bytes && bytes.length === 32 ? { format: "raw", bytes } : null;
  }
  const b64u = bytesFromBase64Url(stripped);
  if (b64u && b64u.length === 32) return { format: "raw", bytes: b64u };
  const b64 = bytesFromBase64(stripped);
  if (b64 && b64.length === 32) return { format: "raw", bytes: b64 };
  if (b64 && b64.length === 44) return { format: "spki", bytes: b64 };
  return null;
}

function safeHttpUrl(raw, { allowRelative = false } = {}) {
  const s = String(raw || "").trim();
  if (!s || /[\r\n\0]/.test(s)) return "";
  if (allowRelative && s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\")) return s;
  if (!/^https?:\/\/[^/?#\\@\s]+(?=[/?#]|$)/i.test(s)) return "";
  try {
    const u = new URL(s);
    if (u.username || u.password) return "";
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {
  }
  return "";
}

function isForbiddenIpv4Octets(nums) {
  if (!Array.isArray(nums) || nums.length !== 4) return true;
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = nums;
  if (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  ) {
    return true;
  }
  return false;
}

function parseIpv4DottedDecimal(str) {
  const parts = String(str || "").split(".");
  if (parts.length !== 4) return null;
  const nums = [];
  for (const p of parts) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function parseIpv6Hextets(rawAddr) {
  const addr = String(rawAddr || "").trim().toLowerCase();
  if (!addr) return null;
  const dblParts = addr.split("::");
  if (dblParts.length > 2) return null;

  const parseSide = (sideStr, allowIpv4Tail) => {
    if (!sideStr) return [];
    const tokens = sideStr.split(":");
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) return null;
      if (tok.includes(".")) {
        if (!allowIpv4Tail || i !== tokens.length - 1) return null;
        const octets = parseIpv4DottedDecimal(tok);
        if (!octets) return null;
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };

  const hasCompression = dblParts.length === 2;
  const left = parseSide(dblParts[0], !hasCompression);
  if (left === null) return null;
  const right = hasCompression ? parseSide(dblParts[1], true) : [];
  if (right === null) return null;

  if (hasCompression) {
    const total = left.length + right.length;
    if (total > 7) return null;
    const zeros = new Array(8 - total).fill(0);
    return [...left, ...zeros, ...right];
  }
  if (left.length !== 8) return null;
  return left;
}

export function isForbiddenPublicHost(hostname) {
  let h = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localdomain") ||
    h === "ip6-localhost" ||
    h === "ip6-loopback"
  ) {
    return true;
  }
  // Single integer / hex / octal IPv4 representation (e.g. 2130706433, 0x7f000001)
  if (/^(?:0x[0-9a-f]+|0[0-7]*|[1-9][0-9]*)$/i.test(h)) {
    return true;
  }
  const parts = h.split(".");
  if (parts.length >= 2 && parts.length <= 4 && parts.every((p) => /^(?:0x[0-9a-f]+|0[0-7]*|[0-9]+)$/i.test(p))) {
    if (parts.length !== 4) return true;
    const nums = parts.map((p) => {
      if (p.startsWith("0x")) return parseInt(p, 16);
      if (p.length > 1 && p.startsWith("0")) return parseInt(p, 8);
      return parseInt(p, 10);
    });
    return isForbiddenIpv4Octets(nums);
  }
  if (h.includes(":")) {
    if (h.includes("%")) return true;
    const w = parseIpv6Hextets(h);
    if (!w) return true; // Fail closed on malformed IPv6 literal
    const hextetsToIpv4 = (hi, lo) => [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];

    // ::/96 (includes ::/128 unspecified, ::1/128 loopback, and IPv4-compatible IPv6 like ::127.0.0.1 / ::7f00:1)
    if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0) {
      return true;
    }
    // ::ffff:0:0/96 IPv4-mapped IPv6
    if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0xffff) {
      return isForbiddenIpv4Octets(hextetsToIpv4(w[6], w[7]));
    }
    // ::ffff:0:0:0/96 IPv4-translated IPv6 (SIIT)
    if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0xffff && w[5] === 0) {
      return isForbiddenIpv4Octets(hextetsToIpv4(w[6], w[7]));
    }
    // 64:ff9b::/96 & 64:ff9b:1::/48 NAT64 prefixes
    if (w[0] === 0x0064 && w[1] === 0xff9b) {
      if (w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0) return true;
      if (w[2] === 0x0001) return true;
    }
    // 100::/64 Discard-Only prefix (RFC 6666)
    if (w[0] === 0x0100 && w[1] === 0 && w[2] === 0 && w[3] === 0) {
      return true;
    }
    // 2001::/32 Teredo tunneling (RFC 4380) & 2001:db8::/32 documentation prefix (RFC 3849)
    if (w[0] === 0x2001 && (w[1] === 0 || w[1] === 0x0db8)) {
      return true;
    }
    // 2002::/16 6to4 (embedded IPv4 in w[1], w[2])
    if (w[0] === 0x2002) {
      return isForbiddenIpv4Octets(hextetsToIpv4(w[1], w[2]));
    }
    // fc00::/7 Unique Local Address (ULA)
    if ((w[0] & 0xfe00) === 0xfc00) return true;
    // fe80::/10 Link-local
    if ((w[0] & 0xffc0) === 0xfe80) return true;
    // fec0::/10 Site-local (deprecated)
    if ((w[0] & 0xffc0) === 0xfec0) return true;
    // ff00::/8 Multicast
    if ((w[0] & 0xff00) === 0xff00) return true;
  }
  return false;
}

function sanitizeHttpsOnly(raw, fail, maxLen = 500, fieldName = "url") {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string") fail(400, "invalid", `${fieldName} must be a string`);
  const s = raw.trim();
  if (!s) return "";
  if (s.length > maxLen) fail(400, "invalid", `${fieldName} is too long (max ${maxLen})`);
  if (/[\r\n\0]/.test(s) || !/^https:\/\/[^/?#\\@\s]+(?=[/?#]|$)/i.test(s)) {
    fail(400, "invalid", `${fieldName} must be a valid https:// URL`);
  }
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    fail(400, "invalid", `${fieldName} must be a valid https:// URL`);
  }
  if (parsed.protocol !== "https:") {
    fail(400, "invalid", `${fieldName} must use https://`);
  }
  if (parsed.username || parsed.password) {
    fail(400, "invalid", `${fieldName} cannot contain credentials`);
  }
  if (isForbiddenPublicHost(parsed.hostname)) {
    fail(400, "invalid", `${fieldName} cannot target a private or loopback host`);
  }
  return parsed.toString();
}

function sanitizeFeedMediaUrl(raw, fail, maxLen = 500, fieldName = "media_url") {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string") fail(400, "invalid", `${fieldName} must be a string`);
  const s = raw.trim();
  if (!s) return "";
  if (s.startsWith("/")) {
    if (s.length > maxLen || s.includes("\0") || s.includes("..") || s.startsWith("//") || !MEDIA_REL_URL_RE.test(s)) {
      fail(400, "invalid", `${fieldName} must be a valid /api/media/<id> path or https:// URL`);
    }
    return s;
  }
  return sanitizeHttpsOnly(s, fail, maxLen, fieldName);
}

async function verifyFeedMediaAttachment(env, user, mediaUrl, one, fail) {
  if (!mediaUrl || !mediaUrl.startsWith("/api/media/")) return;
  const mediaId = mediaUrl.slice("/api/media/".length);
  const asset = await one(
    env,
    `SELECT m.id, m.owner_id, m.visibility, u.banned_at AS owner_banned_at
       FROM media_assets m
       JOIN users u ON u.id = m.owner_id
      WHERE m.id = ? AND m.deleted_at IS NULL`,
    mediaId
  );
  if (!asset || asset.owner_banned_at) {
    fail(400, "invalid_media", "media_url references a missing or unavailable media asset");
  }
  if (asset.owner_id !== user.id && asset.visibility !== "public") {
    fail(403, "forbidden", "Cannot attach another user's non-public media asset");
  }
}

function sanitizeSkillList(raw, maxItems = 15, maxLen = 40) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    if (typeof item !== "string") continue;
    const clean = item.replace(/\s+/g, " ").trim().slice(0, maxLen);
    if (!clean) continue;
    const k = clean.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function extractMentions(text) {
  const out = [];
  const seen = new Set();
  const re = /(?:^|[^\w.-])@([A-Za-z0-9][A-Za-z0-9._-]{0,38})/g;
  let m;
  while ((m = re.exec(String(text || ""))) !== null) {
    const login = m[1].toLowerCase();
    if (!seen.has(login)) {
      seen.add(login);
      out.push(login);
      if (out.length >= 20) break;
    }
  }
  return out;
}

function plainExcerpt(text, max = 200) {
  const clean = String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(^|\n)\s*>\s*/g, " ")
    .replace(/[#*_~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + "…";
}

function computeHotScore(votes, replies, createdAt, nowMs = Date.now()) {
  const ts = Date.parse(createdAt || "");
  const ageHours = Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 3600000) : 0;
  return (Number(votes || 0) + Number(replies || 0) * 1.5 + 1) / Math.pow(ageHours + 2, 1.5);
}

function formatIcsDate(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "19700101T000000Z";
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(val) {
  return String(val || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function stripCrlf(val) {
  return String(val || "").replace(/[\r\n]+/g, " ").trim();
}

function buildIcsCalendar(ev) {
  const startMs = Date.parse(ev.starts_at);
  const endIso = ev.ends_at && Number.isFinite(Date.parse(ev.ends_at))
    ? ev.ends_at
    : new Date((Number.isFinite(startMs) ? startMs : Date.now()) + 3600000).toISOString();
  const uid = `${stripCrlf(ev.id).replace(/[^A-Za-z0-9._-]/g, "")}@openaw.org`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//openAW//World Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${formatIcsDate(ev.created_at || new Date().toISOString())}`,
    `DTSTART:${formatIcsDate(ev.starts_at)}`,
    `DTEND:${formatIcsDate(endIso)}`,
    `SUMMARY:${escapeIcsText(ev.title)}`
  ];
  if (ev.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
  }
  if (ev.location_url) {
    lines.push(`LOCATION:${escapeIcsText(ev.location_url)}`);
    lines.push(`URL:${stripCrlf(ev.location_url)}`);
  }
  lines.push("END:VEVENT", "END:VCALENDAR", "");
  return lines.join("\r\n");
}

/**
 * WeakSet-cached idempotent DDL + safe ALTER TABLE migrations for the openAW social layer.
 */
export async function ensureSocialTables(env) {
  if (!env || !env.DB) return;
  if (socialTablesReady.has(env.DB)) return;

  const execStmt = (sql) => env.DB.prepare(sql).run();

  const ddls = [
    `CREATE TABLE IF NOT EXISTS user_follows (
      follower_id TEXT NOT NULL,
      following_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (follower_id, following_id)
    )`,
    `CREATE TABLE IF NOT EXISTS profile_endorsements (
      id TEXT PRIMARY KEY,
      target_user_id TEXT NOT NULL,
      endorser_id TEXT NOT NULL,
      skill TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      space_slug TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS feed_posts (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public',
      body TEXT NOT NULL,
      media_url TEXT NOT NULL DEFAULT '',
      link_url TEXT NOT NULL DEFAULT '',
      poll_json TEXT NOT NULL DEFAULT '',
      vote_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      deleted_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS feed_post_votes (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      dir INTEGER NOT NULL,
      PRIMARY KEY (post_id, user_id)
    )`,
    `CREATE TABLE IF NOT EXISTS comment_votes (
      message_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      dir INTEGER NOT NULL,
      PRIMARY KEY (message_id, user_id)
    )`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      actor_login TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      target_url TEXT NOT NULL DEFAULT '',
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS dm_conversations (
      id TEXT PRIMARY KEY,
      user_a TEXT NOT NULL,
      user_b TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE (user_a, user_b)
    )`,
    `CREATE TABLE IF NOT EXISTS dm_messages (
      id TEXT PRIMARY KEY,
      conv_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS opportunities (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL,
      project_slug TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      compensation TEXT NOT NULL DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      external_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS opportunity_applications (
      id TEXT PRIMARY KEY,
      opp_id TEXT NOT NULL,
      applicant_id TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'submitted',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE (opp_id, applicant_id)
    )`,
    `CREATE TABLE IF NOT EXISTS world_events (
      id TEXT PRIMARY KEY,
      project_slug TEXT NOT NULL DEFAULT '',
      author_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL DEFAULT '',
      location_url TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'openaw',
      external_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS event_rsvps (
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (event_id, user_id)
    )`,
    `CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      reporter_id TEXT,
      message_id TEXT,
      thread_id TEXT,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      resolved_by TEXT,
      resolved_at TEXT,
      resolution_action TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS friend_requests (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE (requester_id, recipient_id)
    )`,
    `CREATE TABLE IF NOT EXISTS friendships (
      user_a TEXT NOT NULL,
      user_b TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (user_a, user_b)
    )`,
    `CREATE TABLE IF NOT EXISTS connections (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE (requester_id, recipient_id)
    )`,
    `CREATE TABLE IF NOT EXISTS feed_post_comments (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL,
      parent_id TEXT,
      author_id TEXT NOT NULL,
      body TEXT NOT NULL,
      vote_score INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      edited_at TEXT,
      deleted_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS feed_post_reactions (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (post_id, user_id, emoji)
    )`,
    `CREATE TABLE IF NOT EXISTS thread_reactions (
      thread_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (thread_id, user_id, emoji)
    )`,
    `CREATE TABLE IF NOT EXISTS thread_votes (
      thread_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      dir INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (thread_id, user_id)
    )`,
    `CREATE TABLE IF NOT EXISTS user_spaces (
      user_id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      tagline TEXT NOT NULL DEFAULT '',
      theme_preset TEXT NOT NULL DEFAULT 'darkglass',
      accent_color TEXT NOT NULL DEFAULT '#5FA8FF',
      bg_color TEXT NOT NULL DEFAULT '#0d0c0a',
      surface_color TEXT NOT NULL DEFAULT '#171512',
      text_color TEXT NOT NULL DEFAULT '#f3efe6',
      font_family TEXT NOT NULL DEFAULT 'system',
      layout_mode TEXT NOT NULL DEFAULT 'classic',
      custom_bio_md TEXT NOT NULL DEFAULT '',
      featured_media_id TEXT,
      top_friends_json TEXT NOT NULL DEFAULT '[]',
      profile_song_title TEXT NOT NULL DEFAULT '',
      profile_song_media_id TEXT,
      widgets_json TEXT NOT NULL DEFAULT '{}',
      visibility TEXT NOT NULL DEFAULT 'public',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS space_guestbook (
      id TEXT PRIMARY KEY,
      space_user_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      deleted_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      project_id TEXT,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      visibility TEXT NOT NULL DEFAULT 'public',
      width INTEGER,
      height INTEGER,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      deleted_at TEXT
    )`
  ];

  for (const sql of ddls) {
    await execStmt(sql);
  }

  const alterMigrations = [
    "ALTER TABLE messages ADD COLUMN parent_message_id TEXT DEFAULT NULL",
    "ALTER TABLE messages ADD COLUMN vote_score INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE reports ADD COLUMN status TEXT NOT NULL DEFAULT 'open'",
    "ALTER TABLE reports ADD COLUMN resolved_by TEXT",
    "ALTER TABLE reports ADD COLUMN resolved_at TEXT",
    "ALTER TABLE reports ADD COLUMN resolution_action TEXT",
    "ALTER TABLE reports ADD COLUMN created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
    "ALTER TABLE feed_posts ADD COLUMN edited_at TEXT",
    "ALTER TABLE opportunities ADD COLUMN updated_at TEXT",
    "ALTER TABLE opportunity_applications ADD COLUMN reviewed_by TEXT",
    "ALTER TABLE opportunity_applications ADD COLUMN reviewed_at TEXT",
    "ALTER TABLE opportunity_applications ADD COLUMN reviewer_note TEXT NOT NULL DEFAULT ''"
  ];
  for (const sql of alterMigrations) {
    try {
      await execStmt(sql);
    } catch {
      // Column already exists or table absent in minimal fixture.
    }
  }

  const indexes = [
    "CREATE INDEX IF NOT EXISTS idx_user_follows_following ON user_follows (following_id)",
    "CREATE INDEX IF NOT EXISTS idx_endorsements_target ON profile_endorsements (target_user_id, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_feed_posts_created ON feed_posts (created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, read_at, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_dm_messages_conv ON dm_messages (conv_id, created_at ASC)",
    "CREATE INDEX IF NOT EXISTS idx_opportunities_status ON opportunities (status, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_world_events_starts ON world_events (starts_at ASC)",
    "CREATE INDEX IF NOT EXISTS idx_friend_requests_recipient ON friend_requests (recipient_id, status)",
    "CREATE INDEX IF NOT EXISTS idx_friend_requests_requester ON friend_requests (requester_id, status)",
    "CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships (user_b)",
    "CREATE INDEX IF NOT EXISTS idx_connections_recipient ON connections (recipient_id, status)",
    "CREATE INDEX IF NOT EXISTS idx_connections_requester ON connections (requester_id, status)",
    "CREATE INDEX IF NOT EXISTS idx_feed_post_comments_post ON feed_post_comments (post_id, created_at ASC)",
    "CREATE INDEX IF NOT EXISTS idx_space_guestbook_owner ON space_guestbook (space_user_id, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_media_assets_owner ON media_assets (owner_id, created_at DESC)"
  ];
  for (const sql of indexes) {
    try {
      await execStmt(sql);
    } catch {
      // Ignore if index creation is unsupported on partial fixtures.
    }
  }

  socialTablesReady.add(env.DB);
}

async function ensureMemberProfilesFallback(env) {
  if (!env || !env.DB) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS member_profiles (
      user_id TEXT PRIMARY KEY,
      headline TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      languages_json TEXT NOT NULL DEFAULT '[]',
      non_tech_skills_json TEXT NOT NULL DEFAULT '[]',
      availability TEXT NOT NULL DEFAULT 'open',
      aither_space_handle TEXT NOT NULL DEFAULT '',
      github_url TEXT NOT NULL DEFAULT '',
      website_url TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      featured_projects_json TEXT NOT NULL DEFAULT '[]',
      linkedin_url TEXT NOT NULL DEFAULT '',
      discord_handle TEXT NOT NULL DEFAULT '',
      x_handle TEXT NOT NULL DEFAULT '',
      bsky_handle TEXT NOT NULL DEFAULT '',
      substack_url TEXT NOT NULL DEFAULT '',
      verification_tier TEXT NOT NULL DEFAULT 'unverified',
      company TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      open_to_work INTEGER NOT NULL DEFAULT 0,
      experience_json TEXT NOT NULL DEFAULT '[]',
      education_json TEXT NOT NULL DEFAULT '[]',
      certifications_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`
  ).run();
  const extraCols = [
    ["verification_tier", "TEXT NOT NULL DEFAULT 'unverified'"],
    ["company", "TEXT NOT NULL DEFAULT ''"],
    ["title", "TEXT NOT NULL DEFAULT ''"],
    ["open_to_work", "INTEGER NOT NULL DEFAULT 0"],
    ["experience_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["education_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["certifications_json", "TEXT NOT NULL DEFAULT '[]'"]
  ];
  for (const [col, def] of extraCols) {
    try {
      await env.DB.prepare(`ALTER TABLE member_profiles ADD COLUMN ${col} ${def}`).run();
    } catch {
      // already exists
    }
  }
}

async function getProjectPrivacyOverride(env, projectId) {
  try {
    const row = await env.DB.prepare("SELECT visibility FROM project_privacy WHERE project_id = ?").bind(projectId).first();
    return row && row.visibility ? row.visibility : null;
  } catch {
    return null;
  }
}

/**
 * Create [method, regex, handler] route tuples matching worker.js ROUTES.
 *
 * Expected deps keys:
 *   json, fail, one, all, run, newId, nowIso, readJson, str,
 *   can, isSiteAdmin, listProjects, loadProject, membershipOf, loadThread
 * Optional deps keys:
 *   audit, ensureMemberProfilesTable, getMemberProfile, projectBySlug, projectById, appOrigin
 */
export function createSocialRoutes(deps) {
  const {
    json,
    fail,
    one,
    all,
    run,
    newId,
    nowIso,
    readJson,
    str,
    can,
    isSiteAdmin,
    listProjects,
    loadProject,
    membershipOf,
    loadThread
  } = deps;

  const ensureProfiles = deps.ensureMemberProfilesTable || ensureMemberProfilesFallback;

  async function safeAudit(env, entry) {
    if (typeof deps.audit === "function") {
      return deps.audit(env, entry);
    }
    try {
      await run(
        env,
        "INSERT INTO audit_log (id, project_id, actor_id, action, target, detail) VALUES (?,?,?,?,?,?)",
        newId("aud"),
        entry.projectId || null,
        entry.actorId || null,
        entry.action,
        entry.target || null,
        entry.detail ? JSON.stringify(entry.detail) : null
      );
    } catch {
      // Ignore if audit_log does not exist in minimal fixture
    }
  }

  async function resolveProjectBySlug(env, slug) {
    const clean = String(slug || "").trim().toLowerCase();
    if (!clean) return null;
    if (typeof deps.projectBySlug === "function") {
      return deps.projectBySlug(env, clean);
    }
    try {
      const p = await loadProject(env, clean);
      if (!p) return null;
      if (p.visibility === "hidden") return { ...p, visibility: "private" };
      if (p.visibility === "private") return p;
      const ov = await getProjectPrivacyOverride(env, p.id);
      return ov ? { ...p, visibility: ov === "hidden" ? "private" : ov } : p;
    } catch {
      return null;
    }
  }

  async function resolveProjectById(env, id) {
    if (!id) return null;
    if (typeof deps.projectById === "function") {
      return deps.projectById(env, id);
    }
    const p = await one(env, "SELECT * FROM projects WHERE id = ?", id);
    if (!p) return null;
    if (p.visibility === "hidden") return { ...p, visibility: "private" };
    const ov = await getProjectPrivacyOverride(env, p.id);
    return ov ? { ...p, visibility: ov === "hidden" ? "private" : ov } : p;
  }

  function requireAuth(user) {
    if (!user) fail(401, "sign_in_required", "Sign in to do that");
    if (user.banned_at) fail(403, "banned", "This account is suspended");
  }

  async function findUserByLogin(env, login) {
    const clean = String(login || "").trim();
    if (!clean) return null;
    return one(
      env,
      "SELECT id, login, name, avatar_url, github_id, banned_at FROM users WHERE LOWER(login) = LOWER(?) AND banned_at IS NULL LIMIT 1",
      clean
    );
  }

  async function emitNotification(env, { userId, actorId = null, kind, actorLogin = "", title = "", body = "", targetUrl = "" }) {
    if (!userId || (actorId && userId === actorId)) return;
    await run(
      env,
      `INSERT INTO notifications (id, user_id, kind, actor_login, title, body, target_url, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      newId("ntf"),
      userId,
      String(kind || "info").slice(0, 40),
      String(actorLogin || "").slice(0, 64),
      String(title || "").slice(0, 160),
      String(body || "").slice(0, 300),
      String(targetUrl || "").slice(0, 300),
      nowIso()
    );
  }

  async function followStats(env, targetId, viewerId) {
    const f1 = await one(
      env,
      "SELECT COUNT(*) AS n FROM user_follows uf JOIN users u ON u.id = uf.follower_id WHERE uf.following_id = ? AND u.banned_at IS NULL",
      targetId
    );
    const f2 = await one(
      env,
      "SELECT COUNT(*) AS n FROM user_follows uf JOIN users u ON u.id = uf.following_id WHERE uf.follower_id = ? AND u.banned_at IS NULL",
      targetId
    );
    let isFollowing = false;
    let followsYou = false;
    if (viewerId && viewerId !== targetId) {
      const a = await one(env, "SELECT 1 AS x FROM user_follows WHERE follower_id = ? AND following_id = ?", viewerId, targetId);
      const b = await one(env, "SELECT 1 AS x FROM user_follows WHERE follower_id = ? AND following_id = ?", targetId, viewerId);
      isFollowing = Boolean(a);
      followsYou = Boolean(b);
    }
    return {
      followers_count: Number((f1 && f1.n) || 0),
      following_count: Number((f2 && f2.n) || 0),
      is_following: isFollowing,
      follows_you: followsYou,
      is_mutual: isFollowing && followsYou
    };
  }

  async function loadProfileSummary(env, user) {
    if (typeof deps.getMemberProfile === "function") {
      const prof = await deps.getMemberProfile(env, user.id);
      if (prof) {
        return {
          login: prof.login,
          name: prof.name,
          headline: prof.headline || "",
          bio: prof.bio || "",
          company: prof.company || "",
          title: prof.title || "",
          open_to_work: Boolean(prof.open_to_work),
          skills: prof.skills || [],
          languages: prof.languages || [],
          availability: prof.availability || "open",
          github_url: prof.github_url || "",
          linkedin_url: prof.linkedin_url || "",
          verification_tier: prof.verification_tier || "unverified"
        };
      }
    }
    await ensureProfiles(env);
    const row = await one(
      env,
      `SELECT u.login, u.name, mp.headline, mp.bio, mp.company, mp.title, mp.open_to_work,
              mp.skills_json, mp.languages_json, mp.availability, mp.github_url, mp.linkedin_url, mp.verification_tier
         FROM users u
         LEFT JOIN member_profiles mp ON mp.user_id = u.id
        WHERE u.id = ?`,
      user.id
    );
    return {
      login: (row && row.login) || user.login,
      name: (row && row.name) || user.name || user.login,
      headline: (row && row.headline) || "",
      bio: (row && row.bio) || "",
      company: (row && row.company) || "",
      title: (row && row.title) || "",
      open_to_work: Boolean(row && row.open_to_work),
      skills: safeJsonParse(row && row.skills_json, []),
      languages: safeJsonParse(row && row.languages_json, []),
      availability: (row && row.availability) || "open",
      github_url: (row && row.github_url) || "",
      linkedin_url: (row && row.linkedin_url) || "",
      verification_tier: (row && row.verification_tier) || "unverified"
    };
  }

  async function areFriends(env, userA, userB) {
    if (!userA || !userB || userA === userB) return false;
    const [a, b] = [userA, userB].sort();
    const row = await one(env, "SELECT 1 AS x FROM friendships WHERE user_a = ? AND user_b = ?", a, b);
    return Boolean(row);
  }

  async function canViewFeedPost(env, post, viewerId) {
    if (!post || post.deleted_at) return false;
    const author = await one(env, "SELECT id, banned_at FROM users WHERE id = ?", post.author_id);
    if (!author || author.banned_at) return false;
    if (post.visibility === "public") return true;
    if (!viewerId) return false;
    if (post.author_id === viewerId) return true;
    if (post.visibility === "followers") {
      const f = await one(
        env,
        "SELECT 1 AS x FROM user_follows WHERE follower_id = ? AND following_id = ?",
        viewerId,
        post.author_id
      );
      return Boolean(f);
    }
    if (post.visibility === "friends") {
      return areFriends(env, viewerId, post.author_id);
    }
    return false;
  }

  async function reactionSummary(env, table, idCol, targetId, viewerId) {
    const counts = await all(env, `SELECT emoji, COUNT(*) AS n FROM ${table} WHERE ${idCol} = ? GROUP BY emoji`, targetId);
    const reactions = {};
    for (const c of counts) {
      const n = Number(c.n || 0);
      if (n > 0) reactions[c.emoji] = n;
    }
    let myReactions = [];
    if (viewerId) {
      const mine = await all(env, `SELECT emoji FROM ${table} WHERE ${idCol} = ? AND user_id = ?`, targetId, viewerId);
      myReactions = mine.map((r) => r.emoji);
    }
    return { reactions, my_reactions: myReactions };
  }

  async function serializeFeedPost(env, p, viewerId) {
    let authorLogin = p.author_login;
    let authorName = p.author_name;
    let authorAvatar = p.author_avatar;
    if (!authorLogin && p.author_id) {
      const u = await one(env, "SELECT login, name, avatar_url FROM users WHERE id = ?", p.author_id);
      if (u) {
        authorLogin = u.login;
        authorName = u.name;
        authorAvatar = u.avatar_url;
      }
    }
    let myVote = p.my_vote !== undefined ? Number(p.my_vote || 0) : 0;
    if (p.my_vote === undefined && viewerId) {
      const vr = await one(env, "SELECT dir FROM feed_post_votes WHERE post_id = ? AND user_id = ?", p.id, viewerId);
      myVote = Number((vr && vr.dir) || 0);
    }
    const { reactions, my_reactions } = await reactionSummary(env, "feed_post_reactions", "post_id", p.id, viewerId);
    const cRow = await one(
      env,
      "SELECT COUNT(*) AS n FROM feed_post_comments WHERE post_id = ? AND deleted_at IS NULL",
      p.id
    );
    const commentCount = Number((cRow && cRow.n) || 0);
    const votes = Number(p.vote_count || 0);
    return {
      id: p.id,
      kind: "post",
      title: "",
      body: p.body,
      author: {
        login: authorLogin || "",
        name: authorName || authorLogin || "",
        avatar_url: authorAvatar || null
      },
      project_slug: "",
      project_name: "",
      channel_key: "",
      votes,
      vote_count: votes,
      my_vote: myVote,
      reply_count: commentCount,
      comment_count: commentCount,
      reactions,
      my_reactions,
      tags: [],
      visibility: p.visibility || "public",
      link_url: p.link_url || "",
      media_url: p.media_url || "",
      poll: p.poll_json ? safeJsonParse(p.poll_json, null) : null,
      hot_score: computeHotScore(votes, commentCount, p.created_at),
      created_at: p.created_at,
      edited_at: p.edited_at || null
    };
  }

  function parseReactionEmoji(data) {
    if (!data || data.emoji === undefined || data.emoji === null) return "+1";
    if (typeof data.emoji !== "string") fail(400, "invalid", "emoji must be a string");
    const emoji = data.emoji.trim();
    if (!emoji || emoji.length > 32 || !VALID_REACTION_EMOJIS.has(emoji)) {
      fail(400, "invalid", `emoji must be one of: ${[...VALID_REACTION_EMOJIS].join(", ")}`);
    }
    return emoji;
  }

  async function assertCanTagProject(env, projectSlug, user) {
    if (!projectSlug) return null;
    const proj = await resolveProjectBySlug(env, projectSlug);
    if (!proj) fail(404, "not_found", "Project not found");
    const mem = await membershipOf(env, proj.id, user.id);
    if (mem && mem.banned_at) {
      if (proj.visibility === "private") fail(404, "not_found", "Project not found");
      fail(403, "forbidden", "Banned members cannot tag this Space");
    }
    if (!isSiteAdmin(user, env) && !mem) {
      if (proj.visibility === "private") fail(404, "not_found", "Project not found");
      fail(403, "forbidden", "Must be an active member of this Space to tag it");
    }
    return proj;
  }

  async function isOppReviewer(env, opp, user) {
    if (!user || user.banned_at) return false;
    if (opp.author_id === user.id || isSiteAdmin(user, env)) return true;
    if (opp.project_slug) {
      const proj = await resolveProjectBySlug(env, opp.project_slug);
      if (proj) {
        const authorMem = await membershipOf(env, proj.id, opp.author_id);
        if (!authorMem || authorMem.banned_at) return false;
        const mem = await membershipOf(env, proj.id, user.id);
        if (can("lead", { user, membership: mem, project: proj }, env)) return true;
      }
    }
    return false;
  }

  async function isProjectReadableByViewer(env, projectSlug, user) {
    if (!projectSlug) return true;
    const project = await resolveProjectBySlug(env, projectSlug);
    if (!project) return false;
    if (project.visibility === "public") return true;
    const membership = await membershipOf(env, project.id, user && user.id);
    return Boolean(can("read", { user, membership, project }, env));
  }

  async function getVisibleSlugSet(env, user) {
    const visible = await listProjects(env, user);
    return new Set(visible.map((p) => String(p.slug || "").toLowerCase()).filter(Boolean));
  }

  async function getPrivateSlugSet(env) {
    const rows = await all(env, "SELECT id, slug, visibility FROM projects");
    const priv = new Set();
    for (const r of rows) {
      let vis = r.visibility;
      if (vis !== "private" && vis !== "hidden") {
        const ov = await getProjectPrivacyOverride(env, r.id);
        if (ov) vis = ov;
      }
      if (vis === "private" || vis === "hidden") {
        priv.add(String(r.slug || "").toLowerCase());
      }
    }
    return priv;
  }

  async function serializeOpportunity(env, row, viewerId) {
    const cRow = await one(env, "SELECT COUNT(*) AS n FROM opportunity_applications WHERE opp_id = ?", row.id);
    const aRow = viewerId
      ? await one(env, "SELECT 1 AS x FROM opportunity_applications WHERE opp_id = ? AND applicant_id = ?", row.id, viewerId)
      : null;
    let authorLogin = row.author_login;
    let authorName = row.author_name;
    if (!authorLogin && row.author_id) {
      const u = await one(env, "SELECT login, name FROM users WHERE id = ?", row.author_id);
      if (u) {
        authorLogin = u.login;
        authorName = u.name || u.login;
      }
    }
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body || "",
      project_slug: row.project_slug || "",
      compensation: row.compensation || "",
      skills: safeJsonParse(row.skills_json, []),
      external_url: row.external_url || "",
      status: row.status || "open",
      author_login: authorLogin || "",
      author_name: authorName || authorLogin || "",
      applicant_count: Number((cRow && cRow.n) || 0),
      applied: Boolean(aRow),
      created_at: row.created_at,
      updated_at: row.updated_at || null
    };
  }

  async function serializeEvent(env, row, viewerId) {
    const counts = await all(
      env,
      "SELECT status, COUNT(*) AS n FROM event_rsvps WHERE event_id = ? GROUP BY status",
      row.id
    );
    let goingCount = 0;
    let interestedCount = 0;
    for (const c of counts) {
      if (c.status === "going") goingCount = Number(c.n || 0);
      else if (c.status === "interested") interestedCount = Number(c.n || 0);
    }
    const mine = viewerId
      ? await one(env, "SELECT status FROM event_rsvps WHERE event_id = ? AND user_id = ?", row.id, viewerId)
      : null;
    let authorLogin = row.author_login;
    if (!authorLogin && row.author_id) {
      const u = await one(env, "SELECT login FROM users WHERE id = ?", row.author_id);
      if (u) authorLogin = u.login;
    }
    return {
      id: row.id,
      project_slug: row.project_slug || "",
      title: row.title,
      description: row.description || "",
      starts_at: row.starts_at,
      ends_at: row.ends_at || "",
      location_url: row.location_url || "",
      source: row.source || "openaw",
      external_id: row.external_id || "",
      author_login: authorLogin || "",
      going_count: goingCount,
      interested_count: interestedCount,
      my_rsvp: (mine && mine.status) || "none",
      created_at: row.created_at
    };
  }

  return [
    // =========================================================================
    // 1. Follow / Connect Graph
    // =========================================================================
    ["POST", /^\/api\/profiles\/([\w.-]+)\/follow$/, async ({ env, user }, login) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");
      if (target.id === user.id) fail(400, "cannot_follow_self", "You cannot follow yourself");

      const existing = await one(
        env,
        "SELECT 1 AS x FROM user_follows WHERE follower_id = ? AND following_id = ?",
        user.id,
        target.id
      );
      if (!existing) {
        await run(
          env,
          "INSERT OR IGNORE INTO user_follows (follower_id, following_id, created_at) VALUES (?,?,?)",
          user.id,
          target.id,
          nowIso()
        );
        await emitNotification(env, {
          userId: target.id,
          actorId: user.id,
          kind: "follow",
          actorLogin: user.login,
          title: `${user.login} followed you`,
          body: `${user.name || user.login} is now following your openAW updates.`,
          targetUrl: `/#u=${encodeURIComponent(user.login)}`
        });
      }
      const stats = await followStats(env, target.id, user.id);
      return json({ ok: true, following: true, ...stats });
    }],

    ["DELETE", /^\/api\/profiles\/([\w.-]+)\/follow$/, async ({ env, user }, login) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");

      await run(
        env,
        "DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?",
        user.id,
        target.id
      );
      const stats = await followStats(env, target.id, user.id);
      return json({ ok: true, following: false, ...stats });
    }],

    ["GET", /^\/api\/profiles\/([\w.-]+)\/network$/, async ({ env, user }, login) => {
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");

      const stats = await followStats(env, target.id, user && user.id);
      const followers = await all(
        env,
        `SELECT u.login, u.name, u.avatar_url, uf.created_at
           FROM user_follows uf
           JOIN users u ON u.id = uf.follower_id
          WHERE uf.following_id = ? AND u.banned_at IS NULL
          ORDER BY uf.created_at DESC
          LIMIT 100`,
        target.id
      );
      const following = await all(
        env,
        `SELECT u.login, u.name, u.avatar_url, uf.created_at
           FROM user_follows uf
           JOIN users u ON u.id = uf.following_id
          WHERE uf.follower_id = ? AND u.banned_at IS NULL
          ORDER BY uf.created_at DESC
          LIMIT 100`,
        target.id
      );
      return json({
        login: target.login,
        ...stats,
        followers: followers.map((u) => ({
          login: u.login,
          name: u.name || u.login,
          avatar_url: u.avatar_url || null,
          created_at: u.created_at
        })),
        following: following.map((u) => ({
          login: u.login,
          name: u.name || u.login,
          avatar_url: u.avatar_url || null,
          created_at: u.created_at
        }))
      });
    }],

    // =========================================================================
    // 2. Proof-of-Work Endorsements
    // =========================================================================
    ["GET", /^\/api\/profiles\/([\w.-]+)\/endorsements$/, async ({ env, user }, login) => {
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");

      const rows = await all(
        env,
        `SELECT e.id, e.skill, e.note, e.space_slug, e.created_at,
                u.login AS endorser_login, u.name AS endorser_name, u.avatar_url AS endorser_avatar_url
           FROM profile_endorsements e
           JOIN users u ON u.id = e.endorser_id
          WHERE e.target_user_id = ? AND u.banned_at IS NULL
          ORDER BY e.created_at DESC
          LIMIT 100`,
        target.id
      );
      const privateSlugs = await getPrivateSlugSet(env);
      const visibleSlugs = privateSlugs.size ? await getVisibleSlugSet(env, user) : null;

      const countsBySkill = {};
      const endorsements = rows.map((r) => {
        const slug = String(r.space_slug || "").toLowerCase();
        const safeSpaceSlug = slug && privateSlugs.has(slug) && !(visibleSlugs && visibleSlugs.has(slug))
          ? ""
          : (r.space_slug || "");
        countsBySkill[r.skill] = (countsBySkill[r.skill] || 0) + 1;
        return {
          id: r.id,
          skill: r.skill,
          note: r.note || "",
          space_slug: safeSpaceSlug,
          endorser_login: r.endorser_login,
          endorser_name: r.endorser_name || r.endorser_login,
          endorser_avatar_url: r.endorser_avatar_url || null,
          created_at: r.created_at
        };
      });
      return json({ login: target.login, endorsements, counts_by_skill: countsBySkill });
    }],

    ["POST", /^\/api\/profiles\/([\w.-]+)\/endorse$/, async ({ req, env, user }, login) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");
      if (target.id === user.id) fail(400, "cannot_self_endorse", "You cannot endorse yourself");

      const data = await readJson(req);
      const skill = str(data.skill || "", 48, { min: 1, name: "skill" });
      const note = str(data.note || "", 300, { min: 0, name: "note" });
      let spaceSlug = str(data.space_slug || "", 80, { min: 0, name: "space_slug" }).toLowerCase();

      if (spaceSlug) {
        const project = await loadProject(env, spaceSlug);
        const endorserMembership = await membershipOf(env, project.id, user.id);
        if (!can("read", { user, membership: endorserMembership, project }, env)) {
          fail(404, "not_found", "Space not found");
        }
        const targetMembership = await membershipOf(env, project.id, target.id);
        if (!endorserMembership || endorserMembership.banned_at) {
          fail(403, "membership_required", `Join ${project.name} to endorse proof-of-work in this Space`);
        }
        if (!targetMembership || targetMembership.banned_at) {
          fail(400, "target_not_member", `@${target.login} is not a member of ${project.name}`);
        }
        spaceSlug = project.slug;
      }

      const existing = await one(
        env,
        "SELECT id, created_at FROM profile_endorsements WHERE target_user_id = ? AND endorser_id = ? AND LOWER(skill) = LOWER(?) LIMIT 1",
        target.id,
        user.id,
        skill
      );
      const now = nowIso();
      let id;
      let createdAt = now;
      if (existing) {
        id = existing.id;
        createdAt = existing.created_at;
        await run(
          env,
          "UPDATE profile_endorsements SET skill = ?, note = ?, space_slug = ? WHERE id = ?",
          skill,
          note,
          spaceSlug,
          id
        );
      } else {
        id = newId("end");
        await run(
          env,
          `INSERT INTO profile_endorsements (id, target_user_id, endorser_id, skill, note, space_slug, created_at)
           VALUES (?,?,?,?,?,?,?)`,
          id,
          target.id,
          user.id,
          skill,
          note,
          spaceSlug,
          now
        );
        await emitNotification(env, {
          userId: target.id,
          actorId: user.id,
          kind: "endorsement",
          actorLogin: user.login,
          title: `${user.login} endorsed you for ${skill}`,
          body: note || (spaceSlug ? `Verified in Space #${spaceSlug}` : `Skill endorsement for ${skill}`),
          targetUrl: `/#u=${encodeURIComponent(target.login)}`
        });
      }

      return json({
        ok: true,
        endorsement: {
          id,
          skill,
          note,
          space_slug: spaceSlug,
          endorser_login: user.login,
          endorser_name: user.name || user.login,
          endorser_avatar_url: user.avatar_url || null,
          created_at: createdAt
        }
      }, existing ? 200 : 201);
    }],

    // =========================================================================
    // 3. Cross-World Home Feed + Personal Posts
    // =========================================================================
    ["GET", /^\/api\/feed$/, async ({ env, user, url }) => {
      await ensureSocialTables(env);
      const rawSort = String(url.searchParams.get("sort") || "hot").trim().toLowerCase();
      const sort = VALID_FEED_SORTS.has(rawSort) ? rawSort : "hot";
      const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 30));
      const fetchCap = Math.min(120, limit * 3);
      const viewerId = user && !user.banned_at ? user.id : null;

      let followingIds = [];
      if (viewerId) {
        const fRows = await all(env, "SELECT following_id FROM user_follows WHERE follower_id = ?", viewerId);
        followingIds = fRows.map((r) => r.following_id);
      }
      if (sort === "following" && !viewerId) {
        return json({ sort, items: [], posts: [] });
      }
      const followingSet = new Set(followingIds);
      if (viewerId) followingSet.add(viewerId);

      // Strictly compute visible Spaces using worker.js's listProjects(env, user)
      // so private Spaces (and project_privacy overrides) NEVER leak!
      const visibleProjects = await listProjects(env, user);
      const visibleSlugs = visibleProjects.map((p) => p.slug).filter(Boolean);

      const items = [];
      const nowMs = Date.now();

      // 3a. Threads from visible Spaces only
      if (visibleSlugs.length > 0) {
        const slugPh = visibleSlugs.map(() => "?").join(",");
        let threadSql = `
          SELECT t.id, t.title, t.body, t.tags, t.external_url, t.reply_count, t.vote_count,
                 t.created_at, t.author_id,
                 p.slug AS project_slug, p.name AS project_name, p.visibility AS project_visibility,
                 c.key AS channel_key,
                 u.login AS author_login, u.name AS author_name, u.avatar_url AS author_avatar,
                 ${viewerId ? "COALESCE((SELECT tv.dir FROM thread_votes tv WHERE tv.thread_id = t.id AND tv.user_id = ?), CASE WHEN EXISTS (SELECT 1 FROM votes v WHERE v.thread_id = t.id AND v.user_id = ?) THEN 1 ELSE 0 END)" : "0"} AS my_vote
            FROM threads t
            JOIN projects p ON p.id = t.project_id
            JOIN channels c ON c.id = t.channel_id
            LEFT JOIN users u ON u.id = t.author_id
           WHERE t.deleted_at IS NULL
             AND p.slug IN (${slugPh})`;
        const threadArgs = [];
        if (viewerId) threadArgs.push(viewerId, viewerId);
        threadArgs.push(...visibleSlugs);

        if (sort === "following") {
          const authorList = [...followingSet];
          if (authorList.length === 0) {
            threadSql = null;
          } else {
            const aPh = authorList.map(() => "?").join(",");
            threadSql += ` AND t.author_id IN (${aPh})`;
            threadArgs.push(...authorList);
          }
        }

        if (threadSql) {
          threadSql += ` ORDER BY t.created_at DESC LIMIT ?`;
          threadArgs.push(fetchCap);
          const tRows = await all(env, threadSql, ...threadArgs);
          for (const t of tRows) {
            const votes = Number(t.vote_count || 0);
            const replies = Number(t.reply_count || 0);
            items.push({
              id: t.id,
              kind: "thread",
              title: t.title,
              body: t.body || "",
              author: t.author_login
                ? { login: t.author_login, name: t.author_name || t.author_login, avatar_url: t.author_avatar || null }
                : { login: "github", name: "GitHub", avatar_url: null },
              project_slug: t.project_slug,
              project_name: t.project_name,
              channel_key: t.channel_key,
              votes,
              vote_count: votes,
              my_vote: Number(t.my_vote || 0),
              reply_count: replies,
              tags: safeJsonParse(t.tags, []),
              visibility: t.project_visibility || "public",
              link_url: t.external_url || "",
              media_url: "",
              poll: null,
              hot_score: computeHotScore(votes, replies, t.created_at, nowMs),
              created_at: t.created_at
            });
          }
        }
      }

      // 3b. Personal feed_posts respecting public, followers, and friends visibility
      let postSql;
      const postArgs = [];
      if (viewerId) {
        postSql = `
          SELECT fp.id, fp.author_id, fp.visibility, fp.body, fp.media_url, fp.link_url,
                 fp.poll_json, fp.vote_count, fp.created_at, fp.edited_at,
                 u.login AS author_login, u.name AS author_name, u.avatar_url AS author_avatar,
                 COALESCE((SELECT fpv.dir FROM feed_post_votes fpv WHERE fpv.post_id = fp.id AND fpv.user_id = ?), 0) AS my_vote
            FROM feed_posts fp
            JOIN users u ON u.id = fp.author_id
           WHERE fp.deleted_at IS NULL
             AND u.banned_at IS NULL
             AND (
               fp.visibility = 'public'
               OR fp.author_id = ?
               OR (fp.visibility = 'followers' AND EXISTS (
                 SELECT 1 FROM user_follows uf WHERE uf.follower_id = ? AND uf.following_id = fp.author_id
               ))
               OR (fp.visibility = 'friends' AND EXISTS (
                 SELECT 1 FROM friendships fr
                  WHERE (fr.user_a = ? AND fr.user_b = fp.author_id)
                     OR (fr.user_b = ? AND fr.user_a = fp.author_id)
               ))
             )`;
        postArgs.push(viewerId, viewerId, viewerId, viewerId, viewerId);
      } else {
        postSql = `
          SELECT fp.id, fp.author_id, fp.visibility, fp.body, fp.media_url, fp.link_url,
                 fp.poll_json, fp.vote_count, fp.created_at, fp.edited_at,
                 u.login AS author_login, u.name AS author_name, u.avatar_url AS author_avatar,
                 0 AS my_vote
            FROM feed_posts fp
            JOIN users u ON u.id = fp.author_id
           WHERE fp.deleted_at IS NULL
             AND u.banned_at IS NULL
             AND fp.visibility = 'public'`;
      }

      if (sort === "following") {
        const authorList = [...followingSet];
        if (authorList.length === 0) {
          postSql = null;
        } else {
          const aPh = authorList.map(() => "?").join(",");
          postSql += ` AND fp.author_id IN (${aPh})`;
          postArgs.push(...authorList);
        }
      }

      if (postSql) {
        postSql += ` ORDER BY fp.created_at DESC LIMIT ?`;
        postArgs.push(fetchCap);
        const pRows = await all(env, postSql, ...postArgs);
        for (const p of pRows) {
          const serialized = await serializeFeedPost(env, p, viewerId);
          serialized.hot_score = computeHotScore(serialized.votes, serialized.comment_count, p.created_at, nowMs);
          items.push(serialized);
        }
      }

      // Sort merged feed
      if (sort === "hot") {
        items.sort((a, b) => (b.hot_score - a.hot_score) || String(b.created_at).localeCompare(String(a.created_at)));
      } else if (sort === "top") {
        items.sort((a, b) => (b.votes - a.votes) || (b.reply_count - a.reply_count) || String(b.created_at).localeCompare(String(a.created_at)));
      } else {
        // new & following
        items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      }

      return json({
        sort,
        items: items.slice(0, limit),
        posts: items.filter((i) => i.kind === "post").slice(0, limit)
      });
    }],

    ["POST", /^\/api\/feed\/posts$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);
      const body = str(data.body || "", 4000, { min: 1, name: "body" });
      const visibility = String(data.visibility || "public").trim().toLowerCase();
      if (!VALID_POST_VISIBILITIES.has(visibility)) {
        fail(400, "invalid", "visibility must be 'public', 'followers', or 'friends'");
      }
      const linkUrl = sanitizeHttpsOnly(data.link_url, fail, 500, "link_url");
      const mediaUrl = sanitizeFeedMediaUrl(data.media_url, fail, 500, "media_url");
      await verifyFeedMediaAttachment(env, user, mediaUrl, one, fail);

      let pollObj = null;
      if (data.poll !== undefined && data.poll !== null) {
        if (typeof data.poll !== "object" || Array.isArray(data.poll)) {
          fail(400, "invalid", "poll must be an object with question and options");
        }
        const question = str(data.poll.question || "", 200, { min: 1, name: "poll.question" });
        if (!Array.isArray(data.poll.options) || data.poll.options.length < 2 || data.poll.options.length > 6) {
          fail(400, "invalid", "poll.options must contain 2 to 6 choices");
        }
        const options = data.poll.options.map((opt, i) => ({
          id: i,
          text: str(typeof opt === "string" ? opt : (opt && opt.text) || "", 80, { min: 1, name: "poll option" }),
          votes: 0
        }));
        pollObj = { question, options };
      }

      const id = newId("post");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO feed_posts (id, author_id, visibility, body, media_url, link_url, poll_json, vote_count, created_at)
         VALUES (?,?,?,?,?,?,?,0,?)`,
        id,
        user.id,
        visibility,
        body,
        mediaUrl,
        linkUrl,
        pollObj ? JSON.stringify(pollObj) : "",
        now
      );

      // Notify @mentioned users who are allowed to view this post
      const mentions = extractMentions(body);
      for (const mLogin of mentions) {
        const target = await findUserByLogin(env, mLogin);
        if (!target || target.id === user.id) continue;
        if (visibility === "followers") {
          const follows = await one(
            env,
            "SELECT 1 AS x FROM user_follows WHERE follower_id = ? AND following_id = ?",
            target.id,
            user.id
          );
          if (!follows) continue;
        } else if (visibility === "friends") {
          if (!(await areFriends(env, target.id, user.id))) continue;
        }
        await emitNotification(env, {
          userId: target.id,
          actorId: user.id,
          kind: "mention",
          actorLogin: user.login,
          title: `${user.login} mentioned you in a post`,
          body: body.slice(0, 140),
          targetUrl: `/#feed=${encodeURIComponent(id)}`
        });
      }

      await safeAudit(env, {
        actorId: user.id,
        action: "feed.post_create",
        target: id,
        detail: { visibility }
      });

      return json({
        post: {
          id,
          kind: "post",
          title: "",
          body,
          author: { login: user.login, name: user.name || user.login, avatar_url: user.avatar_url || null },
          project_slug: "",
          project_name: "",
          channel_key: "",
          votes: 0,
          vote_count: 0,
          my_vote: 0,
          reply_count: 0,
          comment_count: 0,
          reactions: {},
          my_reactions: [],
          tags: [],
          visibility,
          link_url: linkUrl,
          media_url: mediaUrl,
          poll: pollObj,
          created_at: now,
          edited_at: null
        }
      }, 201);
    }],

    ["GET", /^\/api\/feed\/posts\/([\w-]+)$/, async ({ env, user }, postId) => {
      await ensureSocialTables(env);
      const viewerId = user && !user.banned_at ? user.id : null;
      const post = await one(env, "SELECT * FROM feed_posts WHERE id = ? AND deleted_at IS NULL", postId);
      if (!(await canViewFeedPost(env, post, viewerId))) {
        fail(404, "not_found", "Post not found");
      }
      return json({ post: await serializeFeedPost(env, post, viewerId) });
    }],

    ["PATCH", /^\/api\/feed\/posts\/([\w-]+)$/, async ({ req, env, user }, postId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const post = await one(env, "SELECT * FROM feed_posts WHERE id = ? AND deleted_at IS NULL", postId);
      if (!post) fail(404, "not_found", "Post not found");
      if (post.author_id !== user.id && !isSiteAdmin(user, env)) {
        fail(403, "forbidden", "Only the post author can edit this post");
      }
      const data = await readJson(req);
      const body = data.body !== undefined ? str(data.body, 4000, { min: 1, name: "body" }) : post.body;
      let visibility = post.visibility;
      if (data.visibility !== undefined) {
        visibility = String(data.visibility || "").trim().toLowerCase();
        if (!VALID_POST_VISIBILITIES.has(visibility)) {
          fail(400, "invalid", "visibility must be 'public', 'followers', or 'friends'");
        }
      }
      const linkUrl = data.link_url !== undefined ? sanitizeHttpsOnly(data.link_url, fail, 500, "link_url") : post.link_url;
      const mediaUrl = data.media_url !== undefined ? sanitizeFeedMediaUrl(data.media_url, fail, 500, "media_url") : post.media_url;
      if (data.media_url !== undefined) {
        await verifyFeedMediaAttachment(env, user, mediaUrl, one, fail);
      }
      const now = nowIso();
      await run(
        env,
        "UPDATE feed_posts SET body = ?, visibility = ?, link_url = ?, media_url = ?, edited_at = ? WHERE id = ?",
        body,
        visibility,
        linkUrl,
        mediaUrl,
        now,
        postId
      );
      await safeAudit(env, {
        actorId: user.id,
        action: "feed.post_edit",
        target: postId,
        detail: { visibility }
      });
      const updated = await one(env, "SELECT * FROM feed_posts WHERE id = ?", postId);
      return json({ ok: true, post: await serializeFeedPost(env, updated, user.id) });
    }],

    ["DELETE", /^\/api\/feed\/posts\/([\w-]+)$/, async ({ env, user }, postId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const post = await one(env, "SELECT * FROM feed_posts WHERE id = ? AND deleted_at IS NULL", postId);
      if (!post) fail(404, "not_found", "Post not found");
      if (post.author_id !== user.id && !isSiteAdmin(user, env)) {
        fail(403, "forbidden", "Only the post author can delete this post");
      }
      const now = nowIso();
      await run(env, "UPDATE feed_posts SET deleted_at = ? WHERE id = ?", now, postId);
      await safeAudit(env, {
        actorId: user.id,
        action: "feed.post_delete",
        target: postId
      });
      return json({ ok: true, id: postId, deleted_at: now });
    }],

    ["POST", /^\/api\/feed\/posts\/([\w-]+)\/vote$/, async ({ req, env, user }, postId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const post = await one(env, "SELECT * FROM feed_posts WHERE id = ? AND deleted_at IS NULL", postId);
      if (!(await canViewFeedPost(env, post, user.id))) {
        fail(404, "not_found", "Post not found");
      }

      const data = await readJson(req);
      const dir = Number(data.dir);
      if (![1, -1, 0].includes(dir)) fail(400, "invalid", "dir must be 1, -1, or 0");

      if (dir === 0) {
        await run(env, "DELETE FROM feed_post_votes WHERE post_id = ? AND user_id = ?", postId, user.id);
      } else {
        await run(
          env,
          `INSERT INTO feed_post_votes (post_id, user_id, dir) VALUES (?,?,?)
           ON CONFLICT(post_id, user_id) DO UPDATE SET dir = excluded.dir`,
          postId,
          user.id,
          dir
        );
      }
      const sumRow = await one(env, "SELECT COALESCE(SUM(dir), 0) AS s FROM feed_post_votes WHERE post_id = ?", postId);
      const votes = Number((sumRow && sumRow.s) || 0);
      await run(env, "UPDATE feed_posts SET vote_count = ? WHERE id = ?", votes, postId);
      return json({ ok: true, id: postId, votes, vote_count: votes, my_vote: dir });
    }],

    ["GET", /^\/api\/feed\/posts\/([\w-]+)\/comments$/, async ({ env, user }, postId) => {
      await ensureSocialTables(env);
      const viewerId = user && !user.banned_at ? user.id : null;
      const post = await one(env, "SELECT * FROM feed_posts WHERE id = ? AND deleted_at IS NULL", postId);
      if (!(await canViewFeedPost(env, post, viewerId))) {
        fail(404, "not_found", "Post not found");
      }
      const rows = await all(
        env,
        `SELECT c.id, c.post_id, c.parent_id, c.author_id, c.body, c.vote_score, c.created_at, c.edited_at,
                u.login AS author_login, u.name AS author_name, u.avatar_url AS author_avatar
           FROM feed_post_comments c
           JOIN users u ON u.id = c.author_id
          WHERE c.post_id = ? AND c.deleted_at IS NULL AND u.banned_at IS NULL
          ORDER BY c.created_at ASC, c.rowid ASC`,
        postId
      );
      const byId = new Map();
      const nodes = [];
      for (const r of rows) {
        const node = {
          id: r.id,
          post_id: r.post_id,
          parent_id: r.parent_id || null,
          author: {
            login: r.author_login,
            name: r.author_name || r.author_login,
            avatar_url: r.author_avatar || null
          },
          body: r.body,
          vote_score: Number(r.vote_score || 0),
          created_at: r.created_at,
          edited_at: r.edited_at || null,
          children: []
        };
        byId.set(node.id, node);
        nodes.push(node);
      }
      const roots = [];
      for (const node of nodes) {
        if (node.parent_id && node.parent_id !== node.id && byId.has(node.parent_id)) {
          byId.get(node.parent_id).children.push(node);
        } else {
          roots.push(node);
        }
      }
      return json({ post_id: postId, total: nodes.length, comments: roots });
    }],

    ["POST", /^\/api\/feed\/posts\/([\w-]+)\/comments$/, async ({ req, env, user }, postId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const post = await one(env, "SELECT * FROM feed_posts WHERE id = ? AND deleted_at IS NULL", postId);
      if (!(await canViewFeedPost(env, post, user.id))) {
        fail(404, "not_found", "Post not found");
      }
      const data = await readJson(req);
      const body = str(data.body || "", 4000, { min: 1, name: "body" });
      const rawParent = data.parent_id ?? data.parent_message_id ?? null;
      let parent = null;
      if (rawParent !== null && rawParent !== undefined && String(rawParent).trim() !== "") {
        const pid = str(String(rawParent), 80, { min: 1, name: "parent_id" });
        parent = await one(
          env,
          "SELECT id, author_id FROM feed_post_comments WHERE id = ? AND post_id = ? AND deleted_at IS NULL",
          pid,
          postId
        );
        if (!parent) fail(404, "parent_not_found", "Parent comment not found on this post");
      }
      const id = newId("fpc");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO feed_post_comments (id, post_id, parent_id, author_id, body, vote_score, created_at)
         VALUES (?,?,?,?,?,0,?)`,
        id,
        postId,
        parent ? parent.id : null,
        user.id,
        body,
        now
      );
      if (parent && parent.author_id && parent.author_id !== user.id) {
        await emitNotification(env, {
          userId: parent.author_id,
          actorId: user.id,
          kind: "feed_comment_reply",
          actorLogin: user.login,
          title: `${user.login} replied to your comment`,
          body: body.slice(0, 140),
          targetUrl: `/#feed=${encodeURIComponent(postId)}`
        });
      } else if (post.author_id !== user.id) {
        await emitNotification(env, {
          userId: post.author_id,
          actorId: user.id,
          kind: "feed_comment",
          actorLogin: user.login,
          title: `${user.login} commented on your post`,
          body: body.slice(0, 140),
          targetUrl: `/#feed=${encodeURIComponent(postId)}`
        });
      }
      await safeAudit(env, {
        actorId: user.id,
        action: "feed.comment_create",
        target: id,
        detail: { post_id: postId, parent_id: parent ? parent.id : null }
      });
      return json({
        ok: true,
        comment: {
          id,
          post_id: postId,
          parent_id: parent ? parent.id : null,
          author: { login: user.login, name: user.name || user.login, avatar_url: user.avatar_url || null },
          body,
          vote_score: 0,
          created_at: now,
          edited_at: null,
          children: []
        }
      }, 201);
    }],

    ["POST", /^\/api\/feed\/posts\/([\w-]+)\/react$/, async ({ req, env, user }, postId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const post = await one(env, "SELECT * FROM feed_posts WHERE id = ? AND deleted_at IS NULL", postId);
      if (!(await canViewFeedPost(env, post, user.id))) {
        fail(404, "not_found", "Post not found");
      }
      let data = {};
      const ct = (req.headers.get("content-type") || "").toLowerCase();
      if (ct.startsWith("application/json")) {
        data = await readJson(req);
      }
      const emoji = parseReactionEmoji(data);
      const existing = await one(
        env,
        "SELECT 1 AS x FROM feed_post_reactions WHERE post_id = ? AND user_id = ? AND emoji = ?",
        postId,
        user.id,
        emoji
      );
      let active = false;
      if (existing) {
        await run(env, "DELETE FROM feed_post_reactions WHERE post_id = ? AND user_id = ? AND emoji = ?", postId, user.id, emoji);
      } else {
        await run(
          env,
          "INSERT INTO feed_post_reactions (post_id, user_id, emoji, created_at) VALUES (?,?,?,?)",
          postId,
          user.id,
          emoji,
          nowIso()
        );
        active = true;
      }
      await safeAudit(env, {
        actorId: user.id,
        action: active ? "feed.react_add" : "feed.react_remove",
        target: postId,
        detail: { emoji }
      });
      const summary = await reactionSummary(env, "feed_post_reactions", "post_id", postId, user.id);
      return json({
        ok: true,
        id: postId,
        emoji,
        active,
        reactions: summary.reactions,
        my_reactions: summary.my_reactions,
        reacted: summary.my_reactions.includes("+1")
      });
    }],

    ["POST", /^\/api\/threads\/([\w-]+)\/react$/, async ({ req, env, user }, threadId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const { thread, project, membership } = await loadThread(env, threadId, user);
      if (!can("react", { user, membership, project }, env)) {
        fail(403, "forbidden", `Join ${project.name} to react`);
      }
      let data = {};
      const ct = (req.headers.get("content-type") || "").toLowerCase();
      if (ct.startsWith("application/json")) {
        data = await readJson(req);
      }
      const emoji = parseReactionEmoji(data);
      const existing = await one(
        env,
        "SELECT 1 AS x FROM thread_reactions WHERE thread_id = ? AND user_id = ? AND emoji = ?",
        thread.id,
        user.id,
        emoji
      );
      let active = false;
      if (existing) {
        await run(env, "DELETE FROM thread_reactions WHERE thread_id = ? AND user_id = ? AND emoji = ?", thread.id, user.id, emoji);
      } else {
        await run(
          env,
          "INSERT INTO thread_reactions (thread_id, user_id, emoji, created_at) VALUES (?,?,?,?)",
          thread.id,
          user.id,
          emoji,
          nowIso()
        );
        active = true;
      }
      await safeAudit(env, {
        projectId: project.id,
        actorId: user.id,
        action: active ? "thread.react_add" : "thread.react_remove",
        target: thread.id,
        detail: { emoji }
      });
      const summary = await reactionSummary(env, "thread_reactions", "thread_id", thread.id, user.id);
      return json({
        ok: true,
        id: thread.id,
        emoji,
        active,
        reactions: summary.reactions,
        my_reactions: summary.my_reactions,
        reacted: summary.my_reactions.includes("+1")
      });
    }],

    // =========================================================================
    // 3b. Bidirectional Friendships (Facebook-style)
    // =========================================================================
    ["GET", /^\/api\/friends$/, async ({ env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const friendsRows = await all(
        env,
        `SELECT u.id, u.login, u.name, u.avatar_url, f.created_at
           FROM friendships f
           JOIN users u ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
          WHERE (f.user_a = ? OR f.user_b = ?) AND u.banned_at IS NULL
          ORDER BY f.created_at DESC
          LIMIT 200`,
        user.id,
        user.id,
        user.id
      );
      const incomingRows = await all(
        env,
        `SELECT fr.id, fr.status, fr.created_at, fr.updated_at,
                u.login AS requester_login, u.name AS requester_name, u.avatar_url AS requester_avatar
           FROM friend_requests fr
           JOIN users u ON u.id = fr.requester_id
          WHERE fr.recipient_id = ? AND fr.status = 'pending' AND u.banned_at IS NULL
          ORDER BY fr.created_at DESC
          LIMIT 100`,
        user.id
      );
      const outgoingRows = await all(
        env,
        `SELECT fr.id, fr.status, fr.created_at, fr.updated_at,
                u.login AS recipient_login, u.name AS recipient_name, u.avatar_url AS recipient_avatar
           FROM friend_requests fr
           JOIN users u ON u.id = fr.recipient_id
          WHERE fr.requester_id = ? AND fr.status = 'pending' AND u.banned_at IS NULL
          ORDER BY fr.created_at DESC
          LIMIT 100`,
        user.id
      );
      return json({
        friends: friendsRows.map((r) => ({
          login: r.login,
          name: r.name || r.login,
          avatar_url: r.avatar_url || null,
          created_at: r.created_at
        })),
        incoming: incomingRows.map((r) => ({
          id: r.id,
          status: r.status,
          login: r.requester_login,
          requester_login: r.requester_login,
          requester_name: r.requester_name || r.requester_login,
          requester_avatar: r.requester_avatar || null,
          created_at: r.created_at
        })),
        outgoing: outgoingRows.map((r) => ({
          id: r.id,
          status: r.status,
          login: r.recipient_login,
          recipient_login: r.recipient_login,
          recipient_name: r.recipient_name || r.recipient_login,
          recipient_avatar: r.recipient_avatar || null,
          created_at: r.created_at
        }))
      });
    }],

    ["POST", /^\/api\/friends\/request$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);
      const login = str(data.login || "", 64, { min: 1, name: "login" });
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");
      if (target.id === user.id) fail(400, "cannot_friend_self", "You cannot send a friend request to yourself");

      if (await areFriends(env, user.id, target.id)) {
        fail(409, "already_friends", `You are already friends with ${target.login}`);
      }
      const existingPending = await one(
        env,
        `SELECT id, requester_id FROM friend_requests
          WHERE status = 'pending'
            AND ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))
          LIMIT 1`,
        user.id,
        target.id,
        target.id,
        user.id
      );
      if (existingPending) {
        fail(409, "request_exists", "A friend request is already pending between you and this user");
      }

      const now = nowIso();
      const priorSame = await one(
        env,
        "SELECT id FROM friend_requests WHERE requester_id = ? AND recipient_id = ? LIMIT 1",
        user.id,
        target.id
      );
      let id;
      if (priorSame) {
        id = priorSame.id;
        await run(env, "UPDATE friend_requests SET status = 'pending', updated_at = ? WHERE id = ?", now, id);
      } else {
        id = newId("frq");
        await run(
          env,
          "INSERT INTO friend_requests (id, requester_id, recipient_id, status, created_at, updated_at) VALUES (?,?,?,'pending',?,?)",
          id,
          user.id,
          target.id,
          now,
          now
        );
      }

      await emitNotification(env, {
        userId: target.id,
        actorId: user.id,
        kind: "friend_request",
        actorLogin: user.login,
        title: `${user.login} sent you a friend request`,
        body: `${user.name || user.login} wants to connect as friends on openAW.`,
        targetUrl: `/#friends`
      });
      await safeAudit(env, {
        actorId: user.id,
        action: "friend.request",
        target: target.login,
        detail: { request_id: id }
      });

      return json({
        ok: true,
        request: {
          id,
          requester_login: user.login,
          recipient_login: target.login,
          status: "pending",
          created_at: now
        }
      }, 201);
    }],

    ["POST", /^\/api\/friends\/requests\/([\w-]+)\/accept$/, async ({ env, user }, reqId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const fr = await one(env, "SELECT * FROM friend_requests WHERE id = ?", reqId);
      if (!fr) fail(404, "not_found", "Friend request not found");
      if (fr.recipient_id !== user.id) fail(403, "forbidden", "Only the recipient can accept this friend request");
      if (fr.status !== "pending") fail(409, "invalid_state", "Friend request is no longer pending");

      const requester = await one(env, "SELECT id, login, name, banned_at FROM users WHERE id = ?", fr.requester_id);
      if (!requester || requester.banned_at) fail(404, "not_found", "Requester account not found");

      const [userA, userB] = [fr.requester_id, fr.recipient_id].sort();
      const now = nowIso();
      await env.DB.batch([
        env.DB.prepare("UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE id = ?").bind(now, fr.id),
        env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?,?,?)").bind(userA, userB, now)
      ]);
      await emitNotification(env, {
        userId: requester.id,
        actorId: user.id,
        kind: "friend_accept",
        actorLogin: user.login,
        title: `${user.login} accepted your friend request`,
        body: `You and ${user.name || user.login} are now friends.`,
        targetUrl: `/#u=${encodeURIComponent(user.login)}`
      });
      await safeAudit(env, {
        actorId: user.id,
        action: "friend.accept",
        target: requester.login,
        detail: { request_id: fr.id }
      });
      return json({ ok: true, friendship: { login: requester.login, created_at: now } });
    }],

    ["POST", /^\/api\/friends\/requests\/([\w-]+)\/decline$/, async ({ env, user }, reqId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const fr = await one(env, "SELECT * FROM friend_requests WHERE id = ?", reqId);
      if (!fr) fail(404, "not_found", "Friend request not found");
      if (fr.recipient_id !== user.id) fail(403, "forbidden", "Only the recipient can decline this friend request");
      if (fr.status !== "pending") fail(409, "invalid_state", "Friend request is no longer pending");

      const now = nowIso();
      await run(env, "UPDATE friend_requests SET status = 'declined', updated_at = ? WHERE id = ?", now, fr.id);
      await safeAudit(env, {
        actorId: user.id,
        action: "friend.decline",
        target: fr.id
      });
      return json({ ok: true, id: fr.id, status: "declined" });
    }],

    ["POST", /^\/api\/friends\/requests\/([\w-]+)\/cancel$/, async ({ env, user }, reqId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const fr = await one(env, "SELECT * FROM friend_requests WHERE id = ?", reqId);
      if (!fr) fail(404, "not_found", "Friend request not found");
      if (fr.requester_id !== user.id) fail(403, "forbidden", "Only the requester can cancel this friend request");
      if (fr.status !== "pending") fail(409, "invalid_state", "Friend request is no longer pending");

      const now = nowIso();
      await run(env, "UPDATE friend_requests SET status = 'cancelled', updated_at = ? WHERE id = ?", now, fr.id);
      await safeAudit(env, {
        actorId: user.id,
        action: "friend.cancel",
        target: fr.id
      });
      return json({ ok: true, id: fr.id, status: "cancelled" });
    }],

    ["DELETE", /^\/api\/friends\/([\w.-]+)$/, async ({ env, user }, login) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");
      if (!(await areFriends(env, user.id, target.id))) {
        fail(404, "not_found", "Friendship not found");
      }
      const [userA, userB] = [user.id, target.id].sort();
      const now = nowIso();
      await env.DB.batch([
        env.DB.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(userA, userB),
        env.DB.prepare(
          `UPDATE friend_requests SET status = 'cancelled', updated_at = ?
            WHERE status = 'accepted'
              AND ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))`
        ).bind(now, user.id, target.id, target.id, user.id)
      ]);
      await safeAudit(env, {
        actorId: user.id,
        action: "friend.remove",
        target: target.login
      });
      return json({ ok: true, removed: target.login });
    }],

    // =========================================================================
    // 4. Nested Comment Trees + Voting
    // =========================================================================
    ["GET", /^\/api\/threads\/([\w-]+)\/comments$/, async ({ env, user, url }, threadId) => {
      await ensureSocialTables(env);
      const { thread } = await loadThread(env, threadId, user);
      const rawSort = String(url.searchParams.get("sort") || "best").trim().toLowerCase();
      const sort = VALID_COMMENT_SORTS.has(rawSort) ? rawSort : "best";
      const viewerId = user && !user.banned_at ? user.id : null;

      const rows = await all(
        env,
        `SELECT m.id, m.thread_id, m.author_id, m.body, m.parent_message_id, m.reply_to,
                COALESCE(m.vote_score, 0) AS vote_score, m.created_at, m.edited_at,
                u.login AS author_login, u.name AS author_name, u.avatar_url AS author_avatar,
                ${viewerId ? "COALESCE((SELECT cv.dir FROM comment_votes cv WHERE cv.message_id = m.id AND cv.user_id = ?), 0)" : "0"} AS my_vote
           FROM messages m
           JOIN users u ON u.id = m.author_id
          WHERE m.thread_id = ? AND m.deleted_at IS NULL
          ORDER BY m.created_at ASC, m.rowid ASC`,
        ...(viewerId ? [viewerId, thread.id] : [thread.id])
      );

      const byId = new Map();
      const nodes = [];
      for (const r of rows) {
        const parentId = r.parent_message_id || r.reply_to || null;
        const node = {
          id: r.id,
          thread_id: r.thread_id,
          parent_message_id: parentId,
          author: {
            login: r.author_login,
            name: r.author_name || r.author_login,
            avatar_url: r.author_avatar || null
          },
          body: r.body,
          vote_score: Number(r.vote_score || 0),
          my_vote: Number(r.my_vote || 0),
          created_at: r.created_at,
          edited_at: r.edited_at || null,
          children: []
        };
        byId.set(node.id, node);
        nodes.push(node);
      }

      const roots = [];
      for (const node of nodes) {
        const pid = node.parent_message_id;
        if (pid && pid !== node.id && byId.has(pid)) {
          byId.get(pid).children.push(node);
        } else {
          roots.push(node);
        }
      }

      const nowMs = Date.now();
      const bestRank = (n) => {
        const ts = Date.parse(n.created_at || "");
        const ageHours = Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 3600000) : 0;
        return (n.vote_score + 1) / Math.pow(ageHours + 2, 1.15);
      };
      const comparator = (a, b) => {
        if (sort === "new") {
          return String(b.created_at).localeCompare(String(a.created_at));
        }
        if (sort === "top") {
          return (b.vote_score - a.vote_score) || String(b.created_at).localeCompare(String(a.created_at));
        }
        return (bestRank(b) - bestRank(a)) || (b.vote_score - a.vote_score) || String(b.created_at).localeCompare(String(a.created_at));
      };

      const sortTree = (list) => {
        list.sort(comparator);
        for (const item of list) {
          if (item.children.length) sortTree(item.children);
        }
      };
      sortTree(roots);

      return json({ thread_id: thread.id, sort, total: nodes.length, comments: roots });
    }],

    ["POST", /^\/api\/threads\/([\w-]+)\/comments$/, async ({ req, env, user }, threadId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const { thread, channel, project, membership } = await loadThread(env, threadId, user);
      if (!can("reply_thread", { user, membership, project, channel, thread }, env)) {
        fail(
          403,
          "forbidden",
          !membership ? `Join ${project.name} to join the discussion` : "Discussion here is limited to contributors"
        );
      }

      const data = await readJson(req);
      const body = str(data.body || "", 4000, { min: 1, name: "body" });
      const rawParentId = data.parent_id ?? data.parent_message_id ?? null;
      let parent = null;
      if (rawParentId) {
        const pid = str(String(rawParentId), 80, { min: 1, name: "parent_id" });
        parent = await one(
          env,
          "SELECT id, author_id FROM messages WHERE id = ? AND thread_id = ? AND deleted_at IS NULL",
          pid,
          thread.id
        );
        if (!parent) fail(404, "parent_not_found", "Parent comment not found in this thread");
      }

      const id = newId("msg");
      const now = nowIso();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO messages (id, channel_id, thread_id, author_id, body, reply_to, parent_message_id, vote_score, created_at)
           VALUES (?,?,?,?,?,?,?,0,?)`
        ).bind(id, channel.id, thread.id, user.id, body, parent ? parent.id : null, parent ? parent.id : null, now),
        env.DB.prepare(
          "UPDATE threads SET reply_count = reply_count + 1, last_activity_at = ? WHERE id = ?"
        ).bind(now, thread.id)
      ]);

      const targetUrl = `/#p=${encodeURIComponent(project.slug)}&t=${encodeURIComponent(thread.id)}`;
      const notified = new Set([user.id]);

      if (parent && parent.author_id && !notified.has(parent.author_id)) {
        notified.add(parent.author_id);
        await emitNotification(env, {
          userId: parent.author_id,
          actorId: user.id,
          kind: "comment_reply",
          actorLogin: user.login,
          title: `${user.login} replied to your comment`,
          body: body.slice(0, 140),
          targetUrl
        });
      }

      if (thread.author_id && !notified.has(thread.author_id)) {
        notified.add(thread.author_id);
        await emitNotification(env, {
          userId: thread.author_id,
          actorId: user.id,
          kind: "thread_reply",
          actorLogin: user.login,
          title: `${user.login} commented on "${thread.title}"`,
          body: body.slice(0, 140),
          targetUrl
        });
      }

      const mentions = extractMentions(body);
      for (const mLogin of mentions) {
        const mentioned = await findUserByLogin(env, mLogin);
        if (!mentioned || notified.has(mentioned.id)) continue;
        if (project.visibility === "private") {
          const mMem = await membershipOf(env, project.id, mentioned.id);
          if (!mMem || mMem.banned_at) continue;
        }
        notified.add(mentioned.id);
        await emitNotification(env, {
          userId: mentioned.id,
          actorId: user.id,
          kind: "mention",
          actorLogin: user.login,
          title: `${user.login} mentioned you in "${thread.title}"`,
          body: body.slice(0, 140),
          targetUrl
        });
      }

      return json({
        comment: {
          id,
          thread_id: thread.id,
          parent_message_id: parent ? parent.id : null,
          author: { login: user.login, name: user.name || user.login, avatar_url: user.avatar_url || null },
          body,
          vote_score: 0,
          my_vote: 0,
          created_at: now,
          edited_at: null,
          children: []
        }
      }, 201);
    }],

    ["POST", /^\/api\/comments\/([\w-]+)\/vote$/, async ({ req, env, user }, commentId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const msg = await one(env, "SELECT id, channel_id, thread_id FROM messages WHERE id = ? AND deleted_at IS NULL", commentId);
      if (!msg) fail(404, "not_found", "Comment not found");

      const channel = await one(env, "SELECT * FROM channels WHERE id = ?", msg.channel_id);
      if (!channel) fail(404, "not_found", "Comment not found");
      const project = await resolveProjectById(env, channel.project_id);
      if (!project) fail(404, "not_found", "Comment not found");
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("read", { user, membership, project, channel }, env)) {
        fail(404, "not_found", "Comment not found");
      }
      if ((membership && membership.banned_at) || !can("vote", { user, membership, project, channel }, env)) {
        fail(403, "forbidden", "Contributors and leads vote");
      }

      const data = await readJson(req);
      const dir = Number(data.dir);
      if (![1, -1, 0].includes(dir)) fail(400, "invalid", "dir must be 1, -1, or 0");

      if (dir === 0) {
        await run(env, "DELETE FROM comment_votes WHERE message_id = ? AND user_id = ?", commentId, user.id);
      } else {
        await run(
          env,
          `INSERT INTO comment_votes (message_id, user_id, dir) VALUES (?,?,?)
           ON CONFLICT(message_id, user_id) DO UPDATE SET dir = excluded.dir`,
          commentId,
          user.id,
          dir
        );
      }
      const sumRow = await one(env, "SELECT COALESCE(SUM(dir), 0) AS s FROM comment_votes WHERE message_id = ?", commentId);
      const voteScore = Number((sumRow && sumRow.s) || 0);
      await run(env, "UPDATE messages SET vote_score = ? WHERE id = ?", voteScore, commentId);

      return json({ ok: true, id: commentId, vote_score: voteScore, my_vote: dir });
    }],

    // =========================================================================
    // 5. Notifications
    // =========================================================================
    ["GET", /^\/api\/notifications$/, async ({ env, user, url }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const unreadOnly = url.searchParams.get("unread") === "1" || url.searchParams.get("unread") === "true";
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));

      const notifications = await all(
        env,
        `SELECT id, kind, actor_login, title, body, target_url, read_at, created_at
           FROM notifications
          WHERE user_id = ? ${unreadOnly ? "AND read_at IS NULL" : ""}
          ORDER BY created_at DESC, rowid DESC
          LIMIT ?`,
        user.id,
        limit
      );
      const uRow = await one(env, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", user.id);
      return json({
        unread_count: Number((uRow && uRow.n) || 0),
        notifications
      });
    }],

    ["POST", /^\/api\/notifications\/read$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);
      const now = nowIso();

      if (data.all === true) {
        await run(env, "UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", now, user.id);
      } else if (Array.isArray(data.ids) && data.ids.length > 0) {
        const ids = data.ids
          .filter((x) => typeof x === "string" && x.trim().length > 0 && x.length <= 80)
          .slice(0, 100);
        if (!ids.length) fail(400, "invalid", "ids must contain valid notification IDs");
        const ph = ids.map(() => "?").join(",");
        await run(
          env,
          `UPDATE notifications SET read_at = ? WHERE user_id = ? AND id IN (${ph}) AND read_at IS NULL`,
          now,
          user.id,
          ...ids
        );
      } else {
        fail(400, "invalid", "Provide { all: true } or { ids: [...] }");
      }

      const uRow = await one(env, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", user.id);
      return json({ ok: true, unread_count: Number((uRow && uRow.n) || 0) });
    }],

    // =========================================================================
    // 6. Direct Messages (1:1, strictly participant-only)
    // =========================================================================
    ["GET", /^\/api\/dms$/, async ({ env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);

      const convs = await all(
        env,
        `SELECT c.id, c.user_a, c.user_b, c.updated_at,
                u.id AS peer_id, u.login AS peer_login, u.name AS peer_name, u.avatar_url AS peer_avatar
           FROM dm_conversations c
           JOIN users u ON u.id = CASE WHEN c.user_a = ? THEN c.user_b ELSE c.user_a END
          WHERE (c.user_a = ? OR c.user_b = ?) AND u.banned_at IS NULL
          ORDER BY c.updated_at DESC
          LIMIT 100`,
        user.id,
        user.id,
        user.id
      );

      const conversations = [];
      for (const c of convs) {
        const last = await one(
          env,
          "SELECT body, sender_id, created_at FROM dm_messages WHERE conv_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
          c.id
        );
        conversations.push({
          id: c.id,
          peer: {
            login: c.peer_login,
            name: c.peer_name || c.peer_login,
            avatar_url: c.peer_avatar || null
          },
          last_message: last ? last.body : "",
          last_message_at: last ? last.created_at : null,
          updated_at: c.updated_at
        });
      }
      return json({ conversations });
    }],

    ["POST", /^\/api\/dms\/start$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);
      const toLogin = str(data.to_login || "", 64, { min: 1, name: "to_login" });
      const peer = await findUserByLogin(env, toLogin);
      if (!peer) fail(404, "not_found", "Recipient not found");
      if (peer.id === user.id) fail(400, "cannot_dm_self", "You cannot message yourself");

      const [userA, userB] = [user.id, peer.id].sort();
      let conv = await one(env, "SELECT * FROM dm_conversations WHERE user_a = ? AND user_b = ?", userA, userB);
      let created = false;
      if (!conv) {
        const id = newId("dm");
        const now = nowIso();
        await run(
          env,
          "INSERT OR IGNORE INTO dm_conversations (id, user_a, user_b, updated_at) VALUES (?,?,?,?)",
          id,
          userA,
          userB,
          now
        );
        conv = await one(env, "SELECT * FROM dm_conversations WHERE user_a = ? AND user_b = ?", userA, userB);
        created = conv && conv.id === id;
      }

      return json({
        conversation: {
          id: conv.id,
          peer: { login: peer.login, name: peer.name || peer.login, avatar_url: peer.avatar_url || null },
          updated_at: conv.updated_at
        }
      }, created ? 201 : 200);
    }],

    ["GET", /^\/api\/dms\/([\w-]+)\/messages$/, async ({ env, user, url }, convId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const conv = await one(env, "SELECT * FROM dm_conversations WHERE id = ?", convId);
      if (!conv || (conv.user_a !== user.id && conv.user_b !== user.id)) {
        fail(404, "not_found", "Conversation not found");
      }
      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 100));
      const peerId = conv.user_a === user.id ? conv.user_b : conv.user_a;
      const peer = await one(env, "SELECT login, name, avatar_url FROM users WHERE id = ?", peerId);

      const rows = await all(
        env,
        `SELECT m.id, m.conv_id, m.sender_id, m.body, m.created_at,
                u.login AS sender_login, u.name AS sender_name, u.avatar_url AS sender_avatar
           FROM dm_messages m
           JOIN users u ON u.id = m.sender_id
          WHERE m.conv_id = ?
          ORDER BY m.created_at ASC, m.rowid ASC
          LIMIT ?`,
        conv.id,
        limit
      );
      return json({
        conversation_id: conv.id,
        peer: peer ? { login: peer.login, name: peer.name || peer.login, avatar_url: peer.avatar_url || null } : null,
        messages: rows.map((m) => ({
          id: m.id,
          conv_id: m.conv_id,
          sender_login: m.sender_login,
          sender_name: m.sender_name || m.sender_login,
          sender_avatar: m.sender_avatar || null,
          is_me: m.sender_id === user.id,
          body: m.body,
          created_at: m.created_at
        }))
      });
    }],

    ["POST", /^\/api\/dms\/([\w-]+)\/messages$/, async ({ req, env, user }, convId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const conv = await one(env, "SELECT * FROM dm_conversations WHERE id = ?", convId);
      if (!conv || (conv.user_a !== user.id && conv.user_b !== user.id)) {
        fail(404, "not_found", "Conversation not found");
      }
      const data = await readJson(req);
      const body = str(data.body || "", 4000, { min: 1, name: "body" });
      const id = newId("dmm");
      const now = nowIso();

      await env.DB.batch([
        env.DB.prepare("INSERT INTO dm_messages (id, conv_id, sender_id, body, created_at) VALUES (?,?,?,?,?)")
          .bind(id, conv.id, user.id, body, now),
        env.DB.prepare("UPDATE dm_conversations SET updated_at = ? WHERE id = ?")
          .bind(now, conv.id)
      ]);

      const peerId = conv.user_a === user.id ? conv.user_b : conv.user_a;
      await emitNotification(env, {
        userId: peerId,
        actorId: user.id,
        kind: "dm",
        actorLogin: user.login,
        title: `New message from ${user.login}`,
        body: body.slice(0, 140),
        targetUrl: `/#dms=${encodeURIComponent(conv.id)}`
      });

      return json({
        message: {
          id,
          conv_id: conv.id,
          sender_login: user.login,
          sender_name: user.name || user.login,
          sender_avatar: user.avatar_url || null,
          is_me: true,
          body,
          created_at: now
        }
      }, 201);
    }],

    // =========================================================================
    // 7. Jobs, Bounties & Gigs (Opportunities)
    // =========================================================================
    ["GET", /^\/api\/opportunities$/, async ({ env, user, url }) => {
      await ensureSocialTables(env);
      const kind = String(url.searchParams.get("kind") || "").trim().toLowerCase();
      const q = String(url.searchParams.get("q") || "").trim().slice(0, 100);
      const projectFilter = String(url.searchParams.get("project") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));

      const where = ["o.status = 'open'"];
      const args = [];
      if (kind && VALID_OPPORTUNITY_KINDS.has(kind)) {
        where.push("LOWER(o.kind) = ?");
        args.push(kind);
      }
      if (projectFilter) {
        where.push("LOWER(o.project_slug) = ?");
        args.push(projectFilter);
      }
      if (q) {
        const like = "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
        where.push("(o.title LIKE ? ESCAPE '\\' OR o.body LIKE ? ESCAPE '\\' OR o.skills_json LIKE ? ESCAPE '\\' OR o.compensation LIKE ? ESCAPE '\\' OR o.project_slug LIKE ? ESCAPE '\\')");
        args.push(like, like, like, like, like);
      }
      args.push(limit);

      const rows = await all(
        env,
        `SELECT o.*, u.login AS author_login, u.name AS author_name
           FROM opportunities o
           JOIN users u ON u.id = o.author_id
          WHERE ${where.join(" AND ")} AND u.banned_at IS NULL
          ORDER BY o.created_at DESC
          LIMIT ?`,
        ...args
      );

      const privateSlugs = await getPrivateSlugSet(env);
      const visibleSlugs = privateSlugs.size ? await getVisibleSlugSet(env, user) : null;
      const viewerId = user && !user.banned_at ? user.id : null;

      const opportunities = [];
      for (const r of rows) {
        const slug = String(r.project_slug || "").toLowerCase();
        if (slug && privateSlugs.has(slug) && !(visibleSlugs && visibleSlugs.has(slug))) {
          continue;
        }
        opportunities.push(await serializeOpportunity(env, r, viewerId));
      }
      return json({ opportunities });
    }],

    ["POST", /^\/api\/opportunities$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);

      const kind = String(data.kind || "bounty").trim().toLowerCase();
      if (!VALID_OPPORTUNITY_KINDS.has(kind)) {
        fail(400, "invalid", "kind must be one of: bounty, job, gig, collab");
      }
      const title = str(data.title || "", 200, { min: 3, name: "title" });
      const body = str(data.body || "", 10000, { min: 0, name: "body" });
      const compensation = str(data.compensation || "", 120, { min: 0, name: "compensation" });
      const projectSlug = str(data.project_slug || "", 80, { min: 0, name: "project_slug" }).toLowerCase();
      const skills = sanitizeSkillList(data.skills, 15, 40);
      const externalUrl = sanitizeHttpsOnly(data.external_url, fail, 500, "external_url");

      let existing = null;
      if (externalUrl) {
        existing = await one(env, "SELECT * FROM opportunities WHERE external_url = ? LIMIT 1", externalUrl);
        if (existing && !(await isProjectReadableByViewer(env, existing.project_slug, user))) {
          fail(409, "conflict", "An opportunity with this external_url already exists");
        }
      }

      await assertCanTagProject(env, projectSlug, user);

      // Idempotent dedupe by external_url when provided
      if (existing) {
        if (existing.author_id === user.id || isSiteAdmin(user, env)) {
          await run(
            env,
            `UPDATE opportunities
                SET project_slug = ?, kind = ?, title = ?, body = ?, compensation = ?, skills_json = ?
              WHERE id = ?`,
            projectSlug,
            kind,
            title,
            body,
            compensation,
            JSON.stringify(skills),
            existing.id
          );
        }
        const updated = await one(env, "SELECT * FROM opportunities WHERE id = ?", existing.id);
        return json({ ok: true, deduped: true, opportunity: await serializeOpportunity(env, updated, user.id) }, 200);
      }

      const id = newId("opp");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO opportunities (id, author_id, project_slug, kind, title, body, compensation, skills_json, external_url, status, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,'open',?)`,
        id,
        user.id,
        projectSlug,
        kind,
        title,
        body,
        compensation,
        JSON.stringify(skills),
        externalUrl,
        now
      );
      const created = await one(env, "SELECT * FROM opportunities WHERE id = ?", id);
      return json({ ok: true, deduped: false, opportunity: await serializeOpportunity(env, created, user.id) }, 201);
    }],

    ["PATCH", /^\/api\/opportunities\/([\w-]+)$/, async ({ req, env, user }, oppId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const opp = await one(env, "SELECT * FROM opportunities WHERE id = ?", oppId);
      if (!opp) fail(404, "not_found", "Opportunity not found");
      if (!(await isOppReviewer(env, opp, user))) {
        fail(403, "forbidden", "Only the opportunity author or Space lead can modify this listing");
      }

      const data = await readJson(req);
      const title = data.title !== undefined ? str(data.title, 200, { min: 3, name: "title" }) : opp.title;
      const body = data.body !== undefined ? str(data.body, 10000, { min: 0, name: "body" }) : opp.body;
      const compensation = data.compensation !== undefined ? str(data.compensation, 120, { min: 0, name: "compensation" }) : opp.compensation;
      const skills = data.skills !== undefined ? sanitizeSkillList(data.skills, 15, 40) : safeJsonParse(opp.skills_json, []);
      const externalUrl = data.external_url !== undefined ? sanitizeHttpsOnly(data.external_url, fail, 500, "external_url") : opp.external_url;
      let status = opp.status;
      if (data.status !== undefined) {
        status = String(data.status || "").trim().toLowerCase();
        if (!VALID_OPP_UPDATE_STATUSES.has(status)) {
          fail(400, "invalid", "status must be one of: open, closed, filled");
        }
      }

      const now = nowIso();
      await run(
        env,
        `UPDATE opportunities
            SET title = ?, body = ?, compensation = ?, skills_json = ?, external_url = ?, status = ?, updated_at = ?
          WHERE id = ?`,
        title,
        body,
        compensation,
        JSON.stringify(skills),
        externalUrl,
        status,
        now,
        opp.id
      );
      await safeAudit(env, {
        actorId: user.id,
        action: "opportunity.update",
        target: opp.id,
        detail: { status }
      });
      const updated = await one(env, "SELECT * FROM opportunities WHERE id = ?", opp.id);
      return json({ ok: true, opportunity: await serializeOpportunity(env, updated, user.id) });
    }],

    ["POST", /^\/api\/opportunities\/([\w-]+)\/apply$/, async ({ req, env, user }, oppId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const opp = await one(env, "SELECT * FROM opportunities WHERE id = ?", oppId);
      if (!opp) fail(404, "not_found", "Opportunity not found");
      if (!(await isProjectReadableByViewer(env, opp.project_slug, user))) {
        fail(404, "not_found", "Opportunity not found");
      }
      if (opp.status !== "open") {
        fail(400, "opportunity_closed", "This opportunity is no longer accepting applications");
      }

      let data = {};
      if (req.headers.get("content-type") && req.headers.get("content-type").toLowerCase().startsWith("application/json")) {
        data = await readJson(req);
      }
      const note = str(data.note || "", 2000, { min: 0, name: "note" });

      const existing = await one(
        env,
        "SELECT id FROM opportunity_applications WHERE opp_id = ? AND applicant_id = ?",
        opp.id,
        user.id
      );
      if (existing) fail(409, "already_applied", "You have already applied to this opportunity");

      const profileSummary = await loadProfileSummary(env, user);
      const id = newId("app");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO opportunity_applications (id, opp_id, applicant_id, note, status, created_at)
         VALUES (?,?,?,?,'submitted',?)`,
        id,
        opp.id,
        user.id,
        note,
        now
      );

      const summaryBits = [
        profileSummary.headline,
        profileSummary.skills.length ? `Skills: ${profileSummary.skills.slice(0, 5).join(", ")}` : "",
        note
      ].filter(Boolean);
      await emitNotification(env, {
        userId: opp.author_id,
        actorId: user.id,
        kind: "opportunity_application",
        actorLogin: user.login,
        title: `${user.login} applied to "${opp.title}"`,
        body: summaryBits.join(" · ").slice(0, 280) || `${user.login} applied with their openAW profile`,
        targetUrl: `/#opportunities=${encodeURIComponent(opp.id)}`
      });

      return json({
        ok: true,
        application: {
          id,
          opp_id: opp.id,
          applicant_login: user.login,
          note,
          status: "submitted",
          profile_summary: profileSummary,
          created_at: now
        }
      }, 201);
    }],

    ["GET", /^\/api\/opportunities\/([\w-]+)\/applications$/, async ({ env, user }, oppId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const opp = await one(env, "SELECT * FROM opportunities WHERE id = ?", oppId);
      if (!opp) fail(404, "not_found", "Opportunity not found");
      if (!(await isOppReviewer(env, opp, user))) {
        fail(403, "forbidden", "Only the opportunity poster or Space lead can view applications");
      }

      const rows = await all(
        env,
        `SELECT a.id, a.opp_id, a.applicant_id, a.note, a.status, a.reviewed_by, a.reviewed_at, a.reviewer_note, a.created_at,
                u.login AS applicant_login, u.name AS applicant_name, u.avatar_url AS applicant_avatar
           FROM opportunity_applications a
           JOIN users u ON u.id = a.applicant_id
          WHERE a.opp_id = ? AND u.banned_at IS NULL
          ORDER BY a.created_at DESC`,
        opp.id
      );

      const applications = [];
      for (const r of rows) {
        const profileSummary = await loadProfileSummary(env, { id: r.applicant_id, login: r.applicant_login, name: r.applicant_name });
        applications.push({
          id: r.id,
          opp_id: r.opp_id,
          applicant_login: r.applicant_login,
          applicant_name: r.applicant_name || r.applicant_login,
          applicant_avatar: r.applicant_avatar || null,
          note: r.note || "",
          status: r.status || "submitted",
          reviewer_note: r.reviewer_note || "",
          reviewed_at: r.reviewed_at || null,
          profile_summary: profileSummary,
          created_at: r.created_at
        });
      }
      return json({ opportunity_id: opp.id, applications });
    }],

    ["PATCH", /^\/api\/opportunities\/([\w-]+)\/applications\/([\w-]+)$/, async ({ req, env, user }, oppId, appId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const opp = await one(env, "SELECT * FROM opportunities WHERE id = ?", oppId);
      if (!opp) fail(404, "not_found", "Opportunity not found");
      if (!(await isOppReviewer(env, opp, user))) {
        fail(403, "forbidden", "Only the opportunity poster or Space lead can review applications");
      }

      const app = await one(
        env,
        "SELECT * FROM opportunity_applications WHERE id = ? AND opp_id = ?",
        appId,
        opp.id
      );
      if (!app) fail(404, "not_found", "Application not found");

      const data = await readJson(req);
      const status = String(data.status || "").trim().toLowerCase();
      if (!VALID_APP_REVIEW_STATUSES.has(status)) {
        fail(400, "invalid", "status must be one of: submitted, reviewing, shortlisted, accepted, rejected");
      }
      const reviewerNote = data.reviewer_note !== undefined
        ? str(data.reviewer_note, 2000, { min: 0, name: "reviewer_note" })
        : (app.reviewer_note || "");
      const now = nowIso();

      await run(
        env,
        `UPDATE opportunity_applications
            SET status = ?, reviewer_note = ?, reviewed_by = ?, reviewed_at = ?
          WHERE id = ?`,
        status,
        reviewerNote,
        user.id,
        now,
        app.id
      );

      await emitNotification(env, {
        userId: app.applicant_id,
        actorId: user.id,
        kind: "opportunity_application_status",
        actorLogin: user.login,
        title: `Application status updated: ${status} for "${opp.title}"`,
        body: reviewerNote ? reviewerNote.slice(0, 200) : `Your application status is now ${status}.`,
        targetUrl: `/#opportunities=${encodeURIComponent(opp.id)}`
      });
      await safeAudit(env, {
        actorId: user.id,
        action: "opportunity.application_review",
        target: app.id,
        detail: { opp_id: opp.id, status }
      });

      const applicant = await one(env, "SELECT login, name FROM users WHERE id = ?", app.applicant_id);
      return json({
        ok: true,
        application: {
          id: app.id,
          opp_id: opp.id,
          applicant_login: applicant ? applicant.login : "",
          note: app.note || "",
          status,
          reviewer_note: reviewerNote,
          reviewed_at: now,
          created_at: app.created_at
        }
      });
    }],

    ["GET", /^\/api\/me\/applications$/, async ({ env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const rows = await all(
        env,
        `SELECT a.id, a.opp_id, a.note, a.status, a.reviewer_note, a.reviewed_at, a.created_at,
                o.title AS opp_title, o.kind AS opp_kind, o.status AS opp_status,
                o.project_slug, o.compensation, u.login AS author_login
           FROM opportunity_applications a
           JOIN opportunities o ON o.id = a.opp_id
           LEFT JOIN users u ON u.id = o.author_id
          WHERE a.applicant_id = ?
          ORDER BY a.created_at DESC
          LIMIT 100`,
        user.id
      );
      return json({
        applications: rows.map((r) => ({
          id: r.id,
          opp_id: r.opp_id,
          opp_title: r.opp_title,
          opp_kind: r.opp_kind,
          opp_status: r.opp_status,
          project_slug: r.project_slug || "",
          compensation: r.compensation || "",
          author_login: r.author_login || "",
          note: r.note || "",
          status: r.status || "submitted",
          reviewer_note: r.reviewer_note || "",
          reviewed_at: r.reviewed_at || null,
          created_at: r.created_at
        }))
      });
    }],

    // =========================================================================
    // 7b. Professional Connections (LinkedIn-style)
    // =========================================================================
    ["GET", /^\/api\/connections$/, async ({ env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      await ensureProfiles(env);

      const acceptedRows = await all(
        env,
        `SELECT c.id, c.note, c.updated_at, c.created_at,
                u.id AS peer_id, u.login AS peer_login, u.name AS peer_name, u.avatar_url AS peer_avatar,
                mp.headline, mp.company, mp.title
           FROM connections c
           JOIN users u ON u.id = CASE WHEN c.requester_id = ? THEN c.recipient_id ELSE c.requester_id END
           LEFT JOIN member_profiles mp ON mp.user_id = u.id
          WHERE c.status = 'accepted' AND (c.requester_id = ? OR c.recipient_id = ?) AND u.banned_at IS NULL
          ORDER BY c.updated_at DESC
          LIMIT 200`,
        user.id,
        user.id,
        user.id
      );
      const incomingRows = await all(
        env,
        `SELECT c.id, c.note, c.status, c.created_at,
                u.login AS requester_login, u.name AS requester_name, u.avatar_url AS requester_avatar,
                mp.headline, mp.company, mp.title
           FROM connections c
           JOIN users u ON u.id = c.requester_id
           LEFT JOIN member_profiles mp ON mp.user_id = u.id
          WHERE c.recipient_id = ? AND c.status = 'pending' AND u.banned_at IS NULL
          ORDER BY c.created_at DESC
          LIMIT 100`,
        user.id
      );
      const outgoingRows = await all(
        env,
        `SELECT c.id, c.note, c.status, c.created_at,
                u.login AS recipient_login, u.name AS recipient_name, u.avatar_url AS recipient_avatar,
                mp.headline, mp.company, mp.title
           FROM connections c
           JOIN users u ON u.id = c.recipient_id
           LEFT JOIN member_profiles mp ON mp.user_id = u.id
          WHERE c.requester_id = ? AND c.status = 'pending' AND u.banned_at IS NULL
          ORDER BY c.created_at DESC
          LIMIT 100`,
        user.id
      );
      return json({
        connections: acceptedRows.map((r) => ({
          id: r.id,
          login: r.peer_login,
          name: r.peer_name || r.peer_login,
          avatar_url: r.peer_avatar || null,
          headline: r.headline || "",
          company: r.company || "",
          title: r.title || "",
          note: r.note || "",
          connected_at: r.updated_at || r.created_at,
          peer: {
            login: r.peer_login,
            name: r.peer_name || r.peer_login,
            avatar_url: r.peer_avatar || null,
            headline: r.headline || "",
            company: r.company || "",
            title: r.title || ""
          }
        })),
        incoming: incomingRows.map((r) => ({
          id: r.id,
          status: r.status,
          note: r.note || "",
          login: r.requester_login,
          requester_login: r.requester_login,
          requester_name: r.requester_name || r.requester_login,
          requester_avatar: r.requester_avatar || null,
          headline: r.headline || "",
          company: r.company || "",
          title: r.title || "",
          created_at: r.created_at
        })),
        outgoing: outgoingRows.map((r) => ({
          id: r.id,
          status: r.status,
          note: r.note || "",
          login: r.recipient_login,
          recipient_login: r.recipient_login,
          recipient_name: r.recipient_name || r.recipient_login,
          recipient_avatar: r.recipient_avatar || null,
          headline: r.headline || "",
          company: r.company || "",
          title: r.title || "",
          created_at: r.created_at
        }))
      });
    }],

    ["POST", /^\/api\/connections\/request$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);
      const login = str(data.login || "", 64, { min: 1, name: "login" });
      const note = str(data.note || "", 400, { min: 0, name: "note" });
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");
      if (target.id === user.id) fail(400, "cannot_connect_self", "You cannot connect with yourself");

      const existing = await one(
        env,
        `SELECT id, status FROM connections
          WHERE ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))
            AND status IN ('pending', 'accepted')
          LIMIT 1`,
        user.id,
        target.id,
        target.id,
        user.id
      );
      if (existing) {
        if (existing.status === "accepted") fail(409, "already_connected", `Already connected with ${target.login}`);
        fail(409, "request_exists", "A connection request is already pending between you and this user");
      }

      const now = nowIso();
      const priorSame = await one(
        env,
        "SELECT id FROM connections WHERE requester_id = ? AND recipient_id = ? LIMIT 1",
        user.id,
        target.id
      );
      let id;
      if (priorSame) {
        id = priorSame.id;
        await run(env, "UPDATE connections SET status = 'pending', note = ?, updated_at = ? WHERE id = ?", note, now, id);
      } else {
        id = newId("con");
        await run(
          env,
          "INSERT INTO connections (id, requester_id, recipient_id, status, note, created_at, updated_at) VALUES (?,?,?,'pending',?,?,?)",
          id,
          user.id,
          target.id,
          note,
          now,
          now
        );
      }

      await emitNotification(env, {
        userId: target.id,
        actorId: user.id,
        kind: "connection_request",
        actorLogin: user.login,
        title: `${user.login} wants to connect professionally`,
        body: note || `${user.name || user.login} sent a connection request.`,
        targetUrl: `/#network`
      });
      await safeAudit(env, {
        actorId: user.id,
        action: "connection.request",
        target: target.login,
        detail: { connection_id: id }
      });

      return json({
        ok: true,
        connection: {
          id,
          requester_login: user.login,
          recipient_login: target.login,
          note,
          status: "pending",
          created_at: now
        }
      }, 201);
    }],

    ["POST", /^\/api\/connections\/requests\/([\w-]+)\/accept$/, async ({ env, user }, reqId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const conn = await one(env, "SELECT * FROM connections WHERE id = ?", reqId);
      if (!conn) fail(404, "not_found", "Connection request not found");
      if (conn.recipient_id !== user.id) fail(403, "forbidden", "Only the recipient can accept this connection request");
      if (conn.status !== "pending") fail(409, "invalid_state", "Connection request is no longer pending");

      const requester = await one(env, "SELECT id, login, name, banned_at FROM users WHERE id = ?", conn.requester_id);
      if (!requester || requester.banned_at) fail(404, "not_found", "Requester account not found");

      const now = nowIso();
      await run(env, "UPDATE connections SET status = 'accepted', updated_at = ? WHERE id = ?", now, conn.id);
      await emitNotification(env, {
        userId: requester.id,
        actorId: user.id,
        kind: "connection_accept",
        actorLogin: user.login,
        title: `${user.login} accepted your connection request`,
        body: `You are now connected with ${user.name || user.login}.`,
        targetUrl: `/#u=${encodeURIComponent(user.login)}`
      });
      await safeAudit(env, {
        actorId: user.id,
        action: "connection.accept",
        target: requester.login,
        detail: { connection_id: conn.id }
      });
      return json({ ok: true, connection: { id: conn.id, login: requester.login, status: "accepted", updated_at: now } });
    }],

    ["POST", /^\/api\/connections\/requests\/([\w-]+)\/decline$/, async ({ env, user }, reqId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const conn = await one(env, "SELECT * FROM connections WHERE id = ?", reqId);
      if (!conn) fail(404, "not_found", "Connection request not found");
      if (conn.recipient_id !== user.id) fail(403, "forbidden", "Only the recipient can decline this connection request");
      if (conn.status !== "pending") fail(409, "invalid_state", "Connection request is no longer pending");

      const now = nowIso();
      await run(env, "UPDATE connections SET status = 'declined', updated_at = ? WHERE id = ?", now, conn.id);
      await safeAudit(env, {
        actorId: user.id,
        action: "connection.decline",
        target: conn.id
      });
      return json({ ok: true, id: conn.id, status: "declined" });
    }],

    ["POST", /^\/api\/connections\/requests\/([\w-]+)\/cancel$/, async ({ env, user }, reqId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const conn = await one(env, "SELECT * FROM connections WHERE id = ?", reqId);
      if (!conn) fail(404, "not_found", "Connection request not found");
      if (conn.requester_id !== user.id) fail(403, "forbidden", "Only the requester can cancel this connection request");
      if (conn.status !== "pending") fail(409, "invalid_state", "Connection request is no longer pending");

      const now = nowIso();
      await run(env, "UPDATE connections SET status = 'cancelled', updated_at = ? WHERE id = ?", now, conn.id);
      await safeAudit(env, {
        actorId: user.id,
        action: "connection.cancel",
        target: conn.id
      });
      return json({ ok: true, id: conn.id, status: "cancelled" });
    }],

    ["DELETE", /^\/api\/connections\/([\w.-]+)$/, async ({ env, user }, login) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Member not found");
      const conn = await one(
        env,
        `SELECT id FROM connections
          WHERE status = 'accepted'
            AND ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))
          LIMIT 1`,
        user.id,
        target.id,
        target.id,
        user.id
      );
      if (!conn) fail(404, "not_found", "Connection not found");
      await run(env, "UPDATE connections SET status = 'cancelled', updated_at = ? WHERE id = ?", nowIso(), conn.id);
      await safeAudit(env, {
        actorId: user.id,
        action: "connection.remove",
        target: target.login
      });
      return json({ ok: true, removed: target.login });
    }],

    // =========================================================================
    // 8. World Events & RSVPs + .ics Export
    // =========================================================================
    ["GET", /^\/api\/events$/, async ({ env, user, url }) => {
      await ensureSocialTables(env);
      const projectFilter = String(url.searchParams.get("project") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));

      const where = ["u.banned_at IS NULL"];
      const args = [];
      if (projectFilter) {
        where.push("LOWER(e.project_slug) = ?");
        args.push(projectFilter);
      }
      args.push(limit);

      const rows = await all(
        env,
        `SELECT e.*, u.login AS author_login
           FROM world_events e
           JOIN users u ON u.id = e.author_id
          WHERE ${where.join(" AND ")}
          ORDER BY e.starts_at ASC
          LIMIT ?`,
        ...args
      );

      const privateSlugs = await getPrivateSlugSet(env);
      const visibleSlugs = privateSlugs.size ? await getVisibleSlugSet(env, user) : null;
      const viewerId = user && !user.banned_at ? user.id : null;

      const events = [];
      for (const r of rows) {
        const slug = String(r.project_slug || "").toLowerCase();
        if (slug && privateSlugs.has(slug) && !(visibleSlugs && visibleSlugs.has(slug))) {
          continue;
        }
        events.push(await serializeEvent(env, r, viewerId));
      }
      return json({ events });
    }],

    ["POST", /^\/api\/events$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);

      const title = str(data.title || "", 200, { min: 2, name: "title" });
      const description = str(data.description || "", 5000, { min: 0, name: "description" });
      const rawStarts = str(data.starts_at || "", 64, { min: 8, name: "starts_at" });
      const startsMs = Date.parse(rawStarts);
      if (!Number.isFinite(startsMs)) fail(400, "invalid", "starts_at must be a valid ISO timestamp");
      const startsAt = new Date(startsMs).toISOString();

      let endsAt = "";
      if (data.ends_at !== undefined && data.ends_at !== null && String(data.ends_at).trim() !== "") {
        const rawEnds = str(String(data.ends_at), 64, { min: 8, name: "ends_at" });
        const endsMs = Date.parse(rawEnds);
        if (!Number.isFinite(endsMs)) fail(400, "invalid", "ends_at must be a valid ISO timestamp");
        endsAt = new Date(endsMs).toISOString();
      }

      const locationUrl = sanitizeHttpsOnly(data.location_url, fail, 500, "location_url");
      const projectSlug = str(data.project_slug || "", 80, { min: 0, name: "project_slug" }).toLowerCase();
      const source = str(data.source || "openaw", 40, { min: 1, name: "source" }).toLowerCase().replace(/[^a-z0-9._-]/g, "") || "openaw";
      const externalId = str(data.external_id || "", 120, { min: 0, name: "external_id" });

      await assertCanTagProject(env, projectSlug, user);

      // Idempotent upsert by (source, external_id) when external_id is provided
      if (externalId) {
        const existing = await one(
          env,
          "SELECT * FROM world_events WHERE source = ? AND external_id = ? LIMIT 1",
          source,
          externalId
        );
        if (existing) {
          if (existing.author_id !== user.id && !isSiteAdmin(user, env)) {
            fail(403, "forbidden", "Cannot update an external event owned by another account");
          }
          await run(
            env,
            `UPDATE world_events
                SET project_slug = ?, title = ?, description = ?, starts_at = ?, ends_at = ?, location_url = ?
              WHERE id = ?`,
            projectSlug,
            title,
            description,
            startsAt,
            endsAt,
            locationUrl,
            existing.id
          );
          const updated = await one(env, "SELECT * FROM world_events WHERE id = ?", existing.id);
          return json({ ok: true, upserted: true, event: await serializeEvent(env, updated, user.id) }, 200);
        }
      }

      const id = newId("evt");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO world_events (id, project_slug, author_id, title, description, starts_at, ends_at, location_url, source, external_id, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        projectSlug,
        user.id,
        title,
        description,
        startsAt,
        endsAt,
        locationUrl,
        source,
        externalId,
        now
      );
      const created = await one(env, "SELECT * FROM world_events WHERE id = ?", id);
      return json({ ok: true, upserted: false, event: await serializeEvent(env, created, user.id) }, 201);
    }],

    ["POST", /^\/api\/events\/([\w-]+)\/rsvp$/, async ({ req, env, user }, eventId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const ev = await one(env, "SELECT * FROM world_events WHERE id = ?", eventId);
      if (!ev || !(await isProjectReadableByViewer(env, ev.project_slug, user))) {
        fail(404, "not_found", "Event not found");
      }

      const data = await readJson(req);
      const status = String(data.status || "").trim().toLowerCase();
      if (!VALID_RSVP_STATUSES.has(status)) {
        fail(400, "invalid", "status must be going, interested, or none");
      }

      if (status === "none") {
        await run(env, "DELETE FROM event_rsvps WHERE event_id = ? AND user_id = ?", eventId, user.id);
      } else {
        await run(
          env,
          `INSERT INTO event_rsvps (event_id, user_id, status, updated_at) VALUES (?,?,?,?)
           ON CONFLICT(event_id, user_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
          eventId,
          user.id,
          status,
          nowIso()
        );
      }

      const serialized = await serializeEvent(env, ev, user.id);
      return json({
        ok: true,
        event_id: eventId,
        status,
        my_rsvp: serialized.my_rsvp,
        going_count: serialized.going_count,
        interested_count: serialized.interested_count
      });
    }],

    ["GET", /^\/api\/events\/([\w-]+)\/ics$/, async ({ env, user }, eventId) => {
      await ensureSocialTables(env);
      const ev = await one(env, "SELECT * FROM world_events WHERE id = ?", eventId);
      if (!ev || !(await isProjectReadableByViewer(env, ev.project_slug, user))) {
        fail(404, "not_found", "Event not found");
      }
      const ics = buildIcsCalendar(ev);
      const safeFile = String(ev.id).replace(/[^A-Za-z0-9_-]/g, "");
      return new Response(ics, {
        status: 200,
        headers: {
          "content-type": "text/calendar; charset=utf-8",
          "content-disposition": `attachment; filename="openaw-${safeFile}.ics"`,
          "cache-control": "no-store"
        }
      });
    }],

    // =========================================================================
    // 9. Moderation Queue (Space leads / site admins only)
    // =========================================================================
    ["GET", /^\/api\/projects\/([\w-]+)\/modqueue$/, async ({ env, user, url }, slug) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("read", { user, membership, project }, env)) {
        fail(404, "not_found", "Project not found");
      }
      if (!can("lead", { user, membership, project }, env) && !isSiteAdmin(user, env)) {
        fail(403, "forbidden", "Space leads and admins only");
      }

      const statusFilter = String(url.searchParams.get("status") || "open").trim().toLowerCase();
      const statusClause = statusFilter === "all"
        ? ""
        : statusFilter === "resolved"
          ? "AND COALESCE(r.status, 'open') = 'resolved'"
          : "AND COALESCE(r.status, 'open') = 'open'";

      const reports = await all(
        env,
        `SELECT r.id, r.project_id, r.reporter_id, r.message_id, r.thread_id, r.reason,
                COALESCE(r.status, 'open') AS status, r.resolved_by, r.resolved_at, r.resolution_action,
                r.created_at,
                ru.login AS reporter_login,
                t.title AS thread_title, t.deleted_at AS thread_deleted_at,
                m.body AS message_body, m.deleted_at AS message_deleted_at
           FROM reports r
           LEFT JOIN users ru ON ru.id = r.reporter_id
           LEFT JOIN threads t ON t.id = r.thread_id
           LEFT JOIN messages m ON m.id = r.message_id
          WHERE r.project_id = ? ${statusClause}
          ORDER BY CASE WHEN COALESCE(r.status, 'open') = 'open' THEN 0 ELSE 1 END, r.created_at DESC
          LIMIT 100`,
        project.id
      );

      return json({
        project: { slug: project.slug, name: project.name },
        reports
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/modqueue\/([\w-]+)\/resolve$/, async ({ req, env, user }, slug, reportId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("read", { user, membership, project }, env)) {
        fail(404, "not_found", "Project not found");
      }
      if (!can("lead", { user, membership, project }, env) && !isSiteAdmin(user, env)) {
        fail(403, "forbidden", "Space leads and admins only");
      }

      const report = await one(env, "SELECT * FROM reports WHERE id = ? AND project_id = ?", reportId, project.id);
      if (!report) fail(404, "not_found", "Report not found");

      const data = await readJson(req);
      const action = String(data.action || "").trim().toLowerCase();
      if (!VALID_MOD_ACTIONS.has(action)) {
        fail(400, "invalid", "action must be 'dismiss' or 'remove'");
      }

      const now = nowIso();
      if (action === "remove") {
        if (report.message_id) {
          await run(env, "UPDATE messages SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", now, report.message_id);
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: "general",
            eventType: "message.deleted",
            entityKind: "message",
            entityId: report.message_id,
            actor: user,
            payload: { message_id: report.message_id, reason: "moderation" }
          });
        }
        if (report.thread_id) {
          await run(env, "UPDATE threads SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", now, report.thread_id);
        }
      }

      await run(
        env,
        "UPDATE reports SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution_action = ? WHERE id = ?",
        user.id,
        now,
        action,
        report.id
      );
      await safeAudit(env, {
        projectId: project.id,
        actorId: user.id,
        action: `modqueue.${action}`,
        target: report.id,
        detail: { message_id: report.message_id || null, thread_id: report.thread_id || null }
      });

      return json({
        ok: true,
        report_id: report.id,
        action,
        status: "resolved",
        resolved_at: now
      });
    }],

    // =========================================================================
    // 10. awNest Human Verification Attestation (Fail-Closed)
    // =========================================================================
    ["POST", /^\/api\/me\/verify\/awnest$/, async ({ req, env, user }) => {
      requireAuth(user);

      const secretRaw = String((env && env.AWNEST_VERIFY_SECRET) || "").trim();
      const pubKeyRaw = String((env && env.AWNEST_VERIFY_PUBLIC_KEY) || "").trim();
      if (!secretRaw && !pubKeyRaw) {
        fail(501, "awnest_not_configured", "awNest human verification is not configured on this deployment");
      }

      const data = await readJson(req);
      const token = str(data.token || data.attestation || "", 4096, { min: 10, name: "token" });

      const parts = token.split(".");
      let alg = "";
      let payloadB64 = "";
      let verified = false;

      if (parts.length === 3) {
        const [hdrB64, bodyB64, sigB64] = parts;
        const hdrBytes = bytesFromBase64Url(hdrB64);
        const sigBytes = decodeSignatureBytes(sigB64);
        if (!hdrBytes || !sigBytes) fail(400, "invalid_attestation", "Malformed attestation token");
        const header = safeJsonParse(new TextDecoder().decode(hdrBytes), null);
        if (!header || typeof header !== "object") fail(400, "invalid_attestation", "Malformed attestation header");

        alg = String(header.alg || "");
        payloadB64 = bodyB64;
        const signingInput = new TextEncoder().encode(`${hdrB64}.${bodyB64}`);

        if (alg === "HS256") {
          if (!secretRaw || secretRaw.startsWith("ed25519:") || secretRaw.includes("BEGIN PUBLIC KEY")) {
            fail(401, "invalid_signature", "HMAC verification key is not configured");
          }
          const key = await crypto.subtle.importKey(
            "raw",
            new TextEncoder().encode(secretRaw),
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign"]
          );
          const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, signingInput));
          verified = safeEqualBytes(expected, sigBytes);
        } else if (alg === "EdDSA") {
          const keySpec = decodeEd25519PublicKey(pubKeyRaw || secretRaw);
          if (!keySpec) fail(401, "invalid_signature", "Ed25519 verification key is not configured");
          try {
            const pubKey = await crypto.subtle.importKey(
              keySpec.format,
              keySpec.bytes,
              { name: "Ed25519" },
              false,
              ["verify"]
            );
            verified = await crypto.subtle.verify("Ed25519", pubKey, sigBytes, signingInput);
          } catch {
            verified = false;
          }
        } else {
          fail(400, "invalid_attestation", "Unsupported attestation algorithm");
        }
      } else if (parts.length === 2) {
        const [bodyB64, sigStr] = parts;
        if (!secretRaw || secretRaw.startsWith("ed25519:") || secretRaw.includes("BEGIN PUBLIC KEY")) {
          fail(401, "invalid_signature", "HMAC verification key is not configured");
        }
        const sigBytes = decodeSignatureBytes(sigStr);
        if (!sigBytes) fail(400, "invalid_attestation", "Malformed attestation signature");
        alg = "HS256";
        payloadB64 = bodyB64;
        const key = await crypto.subtle.importKey(
          "raw",
          new TextEncoder().encode(secretRaw),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"]
        );
        const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(bodyB64)));
        verified = safeEqualBytes(expected, sigBytes);
      } else {
        fail(400, "invalid_attestation", "Malformed attestation token");
      }

      if (!verified) {
        fail(401, "invalid_signature", "Attestation signature verification failed");
      }

      const payloadBytes = bytesFromBase64Url(payloadB64);
      if (!payloadBytes) fail(400, "invalid_attestation", "Malformed attestation payload");
      const payload = safeJsonParse(new TextDecoder().decode(payloadBytes), null);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        fail(400, "invalid_attestation", "Malformed attestation payload");
      }

      // Require non-expired exp claim
      const expNum = Number(payload.exp);
      if (!Number.isFinite(expNum) || expNum <= 0) {
        fail(400, "invalid_attestation", "Attestation token must include a valid exp claim");
      }
      const expMs = expNum > 1e12 ? expNum : expNum * 1000;
      if (expMs <= Date.now()) {
        fail(401, "attestation_expired", "Attestation token has expired");
      }

      // Require subject binding to the authenticated user (prevents token replay across accounts)
      let subjectMatched = false;
      if (payload.user_id !== undefined) {
        if (String(payload.user_id) !== String(user.id)) {
          fail(403, "attestation_subject_mismatch", "Attestation token does not match signed-in account");
        }
        subjectMatched = true;
      }
      if (payload.login !== undefined) {
        if (String(payload.login).toLowerCase() !== String(user.login).toLowerCase()) {
          fail(403, "attestation_subject_mismatch", "Attestation token login does not match signed-in account");
        }
        subjectMatched = true;
      }
      if (!subjectMatched && payload.sub !== undefined) {
        const sub = String(payload.sub);
        if (sub === String(user.id) || sub.toLowerCase() === String(user.login).toLowerCase()) {
          subjectMatched = true;
        } else {
          fail(403, "attestation_subject_mismatch", "Attestation token subject does not match signed-in account");
        }
      }
      if (!subjectMatched) {
        fail(403, "attestation_subject_mismatch", "Attestation token must bind to user_id, login, or sub");
      }

      await ensureProfiles(env);
      const now = nowIso();
      await run(
        env,
        `INSERT INTO member_profiles (user_id, verification_tier, updated_at)
         VALUES (?,'awnest_human',?)
         ON CONFLICT(user_id) DO UPDATE SET verification_tier = 'awnest_human', updated_at = excluded.updated_at`,
        user.id,
        now
      );
      await safeAudit(env, {
        actorId: user.id,
        action: "profile.verify_awnest",
        target: user.id,
        detail: { alg, jti: payload.jti || null }
      });

      return json({
        ok: true,
        verified: true,
        verification_tier: "awnest_human",
        awnest_verified: true
      });
    }],

    // =========================================================================
    // 11. Personal Spaces & Guestbook (MySpace-style)
    // =========================================================================
    ["GET", /^\/api\/spaces\/user\/([\w.-]+)$/, async ({ env, user }, login) => {
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Space not found");
      const viewerId = user && !user.banned_at ? user.id : null;

      const row = await one(env, "SELECT * FROM user_spaces WHERE user_id = ?", target.id);
      const vis = (row && row.visibility) || "public";
      if (vis === "private" && viewerId !== target.id) {
        fail(404, "not_found", "Space not found");
      }
      if (vis === "friends" && viewerId !== target.id && !(await areFriends(env, viewerId, target.id))) {
        fail(404, "not_found", "Space not found");
      }

      const topFriendLogins = safeJsonParse(row && row.top_friends_json, []);
      const cleanTopLogins = Array.isArray(topFriendLogins)
        ? topFriendLogins.filter((x) => typeof x === "string" && /^[a-zA-Z0-9._-]{2,32}$/.test(x)).slice(0, 8)
        : [];
      const topFriends = [];
      for (const fl of cleanTopLogins) {
        const fu = await findUserByLogin(env, fl);
        if (fu) topFriends.push({ login: fu.login, name: fu.name || fu.login, avatar_url: fu.avatar_url || null });
      }

      const profile = await loadProfileSummary(env, target);
      const eRow = await one(
        env,
        `SELECT COUNT(*) AS n FROM profile_endorsements e
           JOIN users u ON u.id = e.endorser_id
          WHERE e.target_user_id = ? AND u.banned_at IS NULL`,
        target.id
      );

      const space = {
        user_id: target.id,
        login: target.login,
        title: (row && row.title) || `${target.name || target.login}'s Space`,
        tagline: (row && row.tagline) || "",
        theme_preset: (row && row.theme_preset) || "darkglass",
        accent_color: (row && row.accent_color) || "#5FA8FF",
        bg_color: (row && row.bg_color) || "#0d0c0a",
        surface_color: (row && row.surface_color) || "#171512",
        text_color: (row && row.text_color) || "#f3efe6",
        font_family: (row && row.font_family) || "system",
        layout_mode: (row && row.layout_mode) || "classic",
        custom_bio_md: (row && row.custom_bio_md) || "",
        featured_media_id: (row && row.featured_media_id) || null,
        featured_media_url: row && row.featured_media_id ? `/api/media/${row.featured_media_id}` : "",
        top_friends_json: cleanTopLogins,
        profile_song_title: (row && row.profile_song_title) || "",
        profile_song_media_id: (row && row.profile_song_media_id) || null,
        profile_song_media_url: row && row.profile_song_media_id ? `/api/media/${row.profile_song_media_id}` : "",
        widgets_json: safeJsonParse(row && row.widgets_json, {}),
        visibility: vis,
        updated_at: (row && row.updated_at) || null
      };

      return json({
        space,
        owner: {
          login: target.login,
          name: target.name || target.login,
          avatar_url: target.avatar_url || null
        },
        profile,
        endorsements_count: Number((eRow && eRow.n) || 0),
        top_friends: topFriends
      });
    }],

    ["PUT", /^\/api\/me\/space$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);
      const cur = (await one(env, "SELECT * FROM user_spaces WHERE user_id = ?", user.id)) || {};

      const checkSafeText = (raw, maxLen, fieldName) => {
        const val = str(raw, maxLen, { min: 0, name: fieldName });
        if (XSS_SPACE_RE.test(val)) {
          fail(400, "invalid", `${fieldName} contains disallowed markup or script content`);
        }
        return val;
      };
      const checkHex = (raw, fallback, fieldName) => {
        if (raw === undefined) return fallback;
        if (typeof raw !== "string") fail(400, "invalid", `${fieldName} must be a 6-digit hex color`);
        const s = raw.trim();
        if (!HEX_COLOR_RE.test(s)) fail(400, "invalid", `${fieldName} must be a valid #RRGGBB hex color`);
        return s;
      };
      const checkEnum = (raw, fallback, allowed, fieldName) => {
        if (raw === undefined) return fallback;
        if (typeof raw !== "string") fail(400, "invalid", `${fieldName} must be a string`);
        const s = raw.trim().toLowerCase();
        if (!allowed.has(s)) fail(400, "invalid", `${fieldName} must be one of: ${[...allowed].join(", ")}`);
        return s;
      };

      const title = data.title !== undefined ? checkSafeText(data.title, 120, "title") : (cur.title || "");
      const tagline = data.tagline !== undefined ? checkSafeText(data.tagline, 200, "tagline") : (cur.tagline || "");
      const profileSongTitle = data.profile_song_title !== undefined
        ? checkSafeText(data.profile_song_title, 120, "profile_song_title")
        : (cur.profile_song_title || "");
      const customBioMd = data.custom_bio_md !== undefined
        ? checkSafeText(data.custom_bio_md, 4000, "custom_bio_md")
        : (cur.custom_bio_md || "");

      const themePreset = checkEnum(data.theme_preset, cur.theme_preset || "darkglass", VALID_SPACE_PRESETS, "theme_preset");
      const fontFamily = checkEnum(data.font_family, cur.font_family || "system", VALID_SPACE_FONTS, "font_family");
      const layoutMode = checkEnum(data.layout_mode, cur.layout_mode || "classic", VALID_SPACE_LAYOUTS, "layout_mode");
      const visibility = checkEnum(data.visibility, cur.visibility || "public", VALID_SPACE_VISIBILITIES, "visibility");

      const accentColor = checkHex(data.accent_color, cur.accent_color || "#5FA8FF", "accent_color");
      const bgColor = checkHex(data.bg_color, cur.bg_color || "#0d0c0a", "bg_color");
      const surfaceColor = checkHex(data.surface_color, cur.surface_color || "#171512", "surface_color");
      const textColor = checkHex(data.text_color, cur.text_color || "#f3efe6", "text_color");

      let topFriends = safeJsonParse(cur.top_friends_json, []);
      if (data.top_friends_json !== undefined) {
        let parsedTf = data.top_friends_json;
        if (typeof parsedTf === "string") {
          parsedTf = safeJsonParse(parsedTf, null);
        }
        if (!Array.isArray(parsedTf) || parsedTf.length > 8) {
          fail(400, "invalid", "top_friends_json must be an array of at most 8 logins");
        }
        topFriends = [];
        for (const item of parsedTf) {
          if (typeof item !== "string" || !/^[a-zA-Z0-9._-]{2,32}$/.test(item.trim())) {
            fail(400, "invalid", "top_friends_json entries must be valid login handles");
          }
          topFriends.push(item.trim());
        }
      }

      let widgets = safeJsonParse(cur.widgets_json, {});
      if (data.widgets_json !== undefined) {
        let parsedW = data.widgets_json;
        if (typeof parsedW === "string") {
          parsedW = safeJsonParse(parsedW, null);
        }
        if (!parsedW || typeof parsedW !== "object" || Array.isArray(parsedW)) {
          fail(400, "invalid", "widgets_json must be a JSON object");
        }
        const entries = Object.entries(parsedW);
        if (entries.length > 16) fail(400, "invalid", "widgets_json supports at most 16 keys");
        const cleanWidgets = {};
        for (const [k, v] of entries) {
          if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
          if (!/^[a-zA-Z0-9._-]{1,40}$/.test(k)) fail(400, "invalid", "widgets_json contains invalid key");
          if (typeof v === "string") {
            if (XSS_SPACE_RE.test(v)) fail(400, "invalid", "widgets_json contains disallowed markup");
            cleanWidgets[k] = v.slice(0, 500);
          } else if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) {
            cleanWidgets[k] = v;
          } else {
            fail(400, "invalid", "widgets_json values must be primitive string, number, or boolean");
          }
        }
        if (JSON.stringify(cleanWidgets).length > 4096) {
          fail(400, "invalid", "widgets_json exceeds 4096 bytes");
        }
        widgets = cleanWidgets;
      }

      const verifyOwnedMedia = async (rawId, fallback, fieldName) => {
        if (rawId === undefined) return fallback || null;
        if (rawId === null || rawId === "") return null;
        if (typeof rawId !== "string" || !/^[A-Za-z0-9_-]{4,80}$/.test(rawId.trim())) {
          fail(400, "invalid", `${fieldName} must be a valid media ID`);
        }
        const cleanId = rawId.trim();
        const asset = await one(
          env,
          "SELECT id, owner_id FROM media_assets WHERE id = ? AND deleted_at IS NULL",
          cleanId
        );
        if (!asset || asset.owner_id !== user.id) {
          fail(400, "invalid_media", `${fieldName} must reference your own active media upload`);
        }
        return asset.id;
      };

      const featuredMediaId = await verifyOwnedMedia(data.featured_media_id, cur.featured_media_id, "featured_media_id");
      const profileSongMediaId = await verifyOwnedMedia(data.profile_song_media_id, cur.profile_song_media_id, "profile_song_media_id");

      const now = nowIso();
      await run(
        env,
        `INSERT INTO user_spaces
           (user_id, title, tagline, theme_preset, accent_color, bg_color, surface_color, text_color,
            font_family, layout_mode, custom_bio_md, featured_media_id, top_friends_json,
            profile_song_title, profile_song_media_id, widgets_json, visibility, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(user_id) DO UPDATE SET
           title=excluded.title, tagline=excluded.tagline, theme_preset=excluded.theme_preset,
           accent_color=excluded.accent_color, bg_color=excluded.bg_color, surface_color=excluded.surface_color,
           text_color=excluded.text_color, font_family=excluded.font_family, layout_mode=excluded.layout_mode,
           custom_bio_md=excluded.custom_bio_md, featured_media_id=excluded.featured_media_id,
           top_friends_json=excluded.top_friends_json, profile_song_title=excluded.profile_song_title,
           profile_song_media_id=excluded.profile_song_media_id, widgets_json=excluded.widgets_json,
           visibility=excluded.visibility, updated_at=excluded.updated_at`,
        user.id,
        title,
        tagline,
        themePreset,
        accentColor,
        bgColor,
        surfaceColor,
        textColor,
        fontFamily,
        layoutMode,
        customBioMd,
        featuredMediaId,
        JSON.stringify(topFriends),
        profileSongTitle,
        profileSongMediaId,
        JSON.stringify(widgets),
        visibility,
        now
      );

      await safeAudit(env, {
        actorId: user.id,
        action: "space.update",
        target: user.login,
        detail: { theme_preset: themePreset, visibility }
      });

      return json({
        ok: true,
        space: {
          user_id: user.id,
          login: user.login,
          title,
          tagline,
          theme_preset: themePreset,
          accent_color: accentColor,
          bg_color: bgColor,
          surface_color: surfaceColor,
          text_color: textColor,
          font_family: fontFamily,
          layout_mode: layoutMode,
          custom_bio_md: customBioMd,
          featured_media_id: featuredMediaId,
          featured_media_url: featuredMediaId ? `/api/media/${featuredMediaId}` : "",
          top_friends_json: topFriends,
          profile_song_title: profileSongTitle,
          profile_song_media_id: profileSongMediaId,
          profile_song_media_url: profileSongMediaId ? `/api/media/${profileSongMediaId}` : "",
          widgets_json: widgets,
          visibility,
          updated_at: now
        }
      });
    }],

    ["GET", /^\/api\/spaces\/user\/([\w.-]+)\/guestbook$/, async ({ env, user }, login) => {
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Space not found");
      const viewerId = user && !user.banned_at ? user.id : null;

      const sp = await one(env, "SELECT visibility FROM user_spaces WHERE user_id = ?", target.id);
      const vis = (sp && sp.visibility) || "public";
      if (vis === "private" && viewerId !== target.id) {
        fail(404, "not_found", "Space not found");
      }
      if (vis === "friends" && viewerId !== target.id && !(await areFriends(env, viewerId, target.id))) {
        fail(404, "not_found", "Space not found");
      }

      const rows = await all(
        env,
        `SELECT g.id, g.space_user_id, g.author_id, g.body, g.created_at,
                u.login AS author_login, u.name AS author_name, u.avatar_url AS author_avatar
           FROM space_guestbook g
           JOIN users u ON u.id = g.author_id
          WHERE g.space_user_id = ? AND g.deleted_at IS NULL AND u.banned_at IS NULL
          ORDER BY g.created_at DESC, g.rowid DESC
          LIMIT 100`,
        target.id
      );
      return json({
        entries: rows.map((r) => ({
          id: r.id,
          space_login: target.login,
          author_login: r.author_login,
          author_name: r.author_name || r.author_login,
          author_avatar: r.author_avatar || null,
          body: r.body,
          created_at: r.created_at
        }))
      });
    }],

    ["POST", /^\/api\/spaces\/user\/([\w.-]+)\/guestbook$/, async ({ req, env, user }, login) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Space not found");

      const sp = await one(env, "SELECT visibility FROM user_spaces WHERE user_id = ?", target.id);
      const vis = (sp && sp.visibility) || "public";
      if (vis === "private" && user.id !== target.id) {
        fail(404, "not_found", "Space not found");
      }
      if (vis === "friends" && user.id !== target.id && !(await areFriends(env, user.id, target.id))) {
        fail(404, "not_found", "Space not found");
      }

      const data = await readJson(req);
      const body = str(data.body || "", 500, { min: 1, name: "body" });
      if (XSS_SPACE_RE.test(body)) {
        fail(400, "invalid", "Guestbook entry contains disallowed markup");
      }

      const id = newId("gbk");
      const now = nowIso();
      await run(
        env,
        "INSERT INTO space_guestbook (id, space_user_id, author_id, body, created_at) VALUES (?,?,?,?,?)",
        id,
        target.id,
        user.id,
        body,
        now
      );
      if (target.id !== user.id) {
        await emitNotification(env, {
          userId: target.id,
          actorId: user.id,
          kind: "space_guestbook",
          actorLogin: user.login,
          title: `${user.login} signed your Space guestbook`,
          body: body.slice(0, 140),
          targetUrl: `/#u=${encodeURIComponent(target.login)}`
        });
      }
      await safeAudit(env, {
        actorId: user.id,
        action: "space.guestbook_post",
        target: target.login,
        detail: { entry_id: id }
      });

      return json({
        ok: true,
        entry: {
          id,
          space_login: target.login,
          author_login: user.login,
          author_name: user.name || user.login,
          author_avatar: user.avatar_url || null,
          body,
          created_at: now
        }
      }, 201);
    }],

    ["DELETE", /^\/api\/spaces\/user\/([\w.-]+)\/guestbook\/([\w-]+)$/, async ({ env, user }, login, entryId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const target = await findUserByLogin(env, login);
      if (!target) fail(404, "not_found", "Space not found");

      const entry = await one(
        env,
        "SELECT * FROM space_guestbook WHERE id = ? AND space_user_id = ? AND deleted_at IS NULL",
        entryId,
        target.id
      );
      if (!entry) fail(404, "not_found", "Guestbook entry not found");
      if (user.id !== target.id && user.id !== entry.author_id && !isSiteAdmin(user, env)) {
        fail(403, "forbidden", "Only the Space owner or entry author can delete this entry");
      }

      const now = nowIso();
      await run(env, "UPDATE space_guestbook SET deleted_at = ? WHERE id = ?", now, entry.id);
      await safeAudit(env, {
        actorId: user.id,
        action: "space.guestbook_delete",
        target: entry.id,
        detail: { space_login: target.login }
      });
      return json({ ok: true, id: entry.id });
    }]
  ];
}

/**
 * Render OpenGraph permalink HTML with instant meta-refresh + JS redirect to the SPA hash route.
 * Handles:
 *   GET /u/:login
 *   GET /s/:slug
 *   GET /t/:id
 * Returns null if url.pathname does not match one of those three routes,
 * or a 404 HTML Response if the entity does not exist or belongs to a private/non-public Space.
 */
export async function renderOgPermalink(env, urlInput, deps = {}) {
  const url = urlInput instanceof URL ? urlInput : new URL(String(urlInput));
  const path = url.pathname.replace(/\/+$/, "");

  const esc = deps.esc || defaultEsc;
  const html = deps.html || defaultHtml;
  const one = deps.one || ((e, sql, ...args) => e.DB.prepare(sql).bind(...args).first());
  const origin = (typeof deps.appOrigin === "function" ? deps.appOrigin(env) : "") || defaultAppOrigin(env, url);

  const notFoundHtml = () => html(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not found · openAW</title>
<meta name="robots" content="noindex, nofollow">
</head>
<body>
<h1>Not found</h1>
<p><a href="/">Go to openAW</a></p>
</body>
</html>`,
    404,
    { "cache-control": "no-store" }
  );

  const renderPage = ({ title, description, canonicalPath, hashRoute, ogType = "website", extraBody = "" }) => {
    const canonicalUrl = `${origin}${canonicalPath}`;
    const fullTarget = safeHttpUrl(`${origin}${hashRoute}`, { allowRelative: true }) || "/";
    const safeRefreshTarget = safeHttpUrl(hashRoute, { allowRelative: true }) || "/";

    return html(
      `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonicalUrl)}">
<meta property="og:site_name" content="openAW">
<meta property="og:type" content="${esc(ogType)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonicalUrl)}">
<meta property="og:image" content="${esc(origin)}/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="theme-color" content="#07080b">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/seo.css">
<script defer src="/constellation-bar.js?v=20261203h"></script>
<meta http-equiv="refresh" content="0;url=${esc(safeRefreshTarget)}">
</head>
<body>
<header class="top"><div class="top-inner"><a class="brand" href="/">openAW<span class="beta">beta</span></a><div class="top-actions"><a class="top-link" href="/discord">Discord</a><a class="top-link" href="/partners">Partners</a><a class="btn" href="${esc(fullTarget)}">Open in openAW</a></div></div></header>
<main id="main">
<section class="space-hero">
<h1>${esc(title)}</h1>
<p class="lede">${esc(description)}</p>
<div class="hero-cta">
  <a class="btn" href="${esc(fullTarget)}">Open in openAW</a>
  <a class="btn btn-ghost" href="/">All Spaces</a>
</div>
</section>
${extraBody}
<nav class="constellation-links" aria-label="Aitherium Constellation">
  <span class="constellation-links-label">Constellation</span>
  <a class="constellation-chip" href="https://developer.aitherium.com/partners" rel="noopener noreferrer">Developer &amp; Partner Portal</a>
  <a class="constellation-chip" href="https://aionyn.aitherium.com/" rel="noopener noreferrer">Aionyn Vault &amp; SSO</a>
  <a class="constellation-chip" href="https://aitherium.org/" rel="noopener noreferrer">Aitherium Foundation</a>
  <a class="constellation-chip" href="https://shadowbroker.aitherium.com/" rel="noopener noreferrer">ShadowBroker</a>
  <a class="constellation-chip" href="https://www.openaw.org/discord">Discord Agent Fleet</a>
</nav>
</main>
<footer class="foot"><div class="foot-inner"><nav aria-label="Footer"><a href="/">openAW</a><a href="https://developer.aitherium.com/partners">Partners</a><a href="https://www.openaw.org/discord">Discord</a><a href="https://aionyn.aitherium.com/">Aionyn Vault</a><a href="https://aitherium.org/">Foundation</a><a href="https://shadowbroker.aitherium.com/">ShadowBroker</a><a href="/terms.html">Terms</a><a href="/privacy.html">Privacy</a></nav></div></footer>
</body>
</html>`,
      200,
      { "cache-control": "public, max-age=120" }
    );
  };

  // 1. /u/:login
  let m = /^\/u\/([\w.-]+)$/.exec(path);
  if (m) {
    const login = decodeURIComponent(m[1]);
    let row = null;
    try {
      row = await one(
        env,
        `SELECT u.login, u.name, mp.headline, mp.bio,
                us.title AS space_title, us.tagline AS space_tagline, us.visibility AS space_visibility
           FROM users u
           LEFT JOIN member_profiles mp ON mp.user_id = u.id
           LEFT JOIN user_spaces us ON us.user_id = u.id
          WHERE LOWER(u.login) = LOWER(?) AND u.banned_at IS NULL
          LIMIT 1`,
        login
      );
    } catch {
      try {
        row = await one(
          env,
          `SELECT u.login, u.name, mp.headline, mp.bio
             FROM users u
             LEFT JOIN member_profiles mp ON mp.user_id = u.id
            WHERE LOWER(u.login) = LOWER(?) AND u.banned_at IS NULL
            LIMIT 1`,
          login
        );
      } catch {
        row = await one(
          env,
          "SELECT login, name FROM users WHERE LOWER(login) = LOWER(?) AND banned_at IS NULL LIMIT 1",
          login
        );
      }
    }
    if (!row) return notFoundHtml();
    const displayName = row.name || row.login;
    const publicSpaceTitle = row.space_visibility === "public" && row.space_title ? row.space_title : "";
    const publicSpaceTagline = row.space_visibility === "public" && row.space_tagline ? row.space_tagline : "";
    const desc = plainExcerpt(publicSpaceTagline || row.headline || row.bio || `${displayName} (@${row.login}) on openAW.`, 200);
    return renderPage({
      title: publicSpaceTitle ? `${publicSpaceTitle} · @${row.login} · openAW` : `${displayName} (@${row.login}) · openAW`,
      description: desc,
      canonicalPath: `/u/${encodeURIComponent(row.login)}`,
      hashRoute: `/#u=${encodeURIComponent(row.login)}`,
      ogType: "profile"
    });
  }

  // 2. /s/:slug
  m = /^\/s\/([\w-]+)$/.exec(path);
  if (m) {
    const slug = decodeURIComponent(m[1]).toLowerCase();
    let project = null;
    if (typeof deps.projectBySlug === "function") {
      project = await deps.projectBySlug(env, slug);
    } else {
      project = await one(env, "SELECT * FROM projects WHERE slug = ?", slug);
      if (project) {
        const ov = await getProjectPrivacyOverride(env, project.id);
        if (ov) project = { ...project, visibility: ov === "hidden" ? "private" : ov };
      }
    }
    if (!project || project.visibility !== "public") return notFoundHtml();
    const desc = plainExcerpt(project.description || `${project.name} community Space on openAW.`, 200);
    const isOccupy = project.slug === "occupysaas";
    const isSec = project.slug === "aitherium-security" || /security/i.test(project.slug);
    const extraBody = isOccupy
      ? `<section class="constellation-links" aria-label="OccupySaaS Ecosystem Links">
  <span class="constellation-links-label">OccupySaaS Stack</span>
  <a class="constellation-chip constellation-chip--accent" href="https://github.com/occupysaas/salescompel" rel="noopener noreferrer">SalesCompel CRM (Apache-2.0)</a>
  <a class="constellation-chip constellation-chip--accent" href="https://github.com/occupysaas/zeroauthy" rel="noopener noreferrer">ZeroAuthy OIDC</a>
  <a class="constellation-chip" href="/partners">Aither Field Partners</a>
  <a class="constellation-chip" href="/p/aitherium-security">Aitherium Security Advisories</a>
  <a class="constellation-chip" href="https://aitherium.com/discord/" rel="noopener noreferrer">Aitherium Collective Discord</a>
  <a class="constellation-chip" href="/start">Start Here</a>
</section>`
      : isSec
        ? `<section class="constellation-links" aria-label="Security Ecosystem Links">
  <span class="constellation-links-label">Security Hub</span>
  <a class="constellation-chip constellation-chip--accent" href="/p/aitherium-security">Browse Full Advisory Feed</a>
  <a class="constellation-chip" href="https://shadowbroker.aitherium.com/" rel="noopener noreferrer">ShadowBroker Threat Intel</a>
</section>`
        : "";
    return renderPage({
      title: `${project.name} · openAW`,
      description: desc,
      canonicalPath: `/s/${encodeURIComponent(project.slug)}`,
      hashRoute: `/#p=${encodeURIComponent(project.slug)}`,
      ogType: "website",
      extraBody
    });
  }

  // 3. /t/:id (public thread or public feed post)
  m = /^\/t\/([\w-]+)$/.exec(path);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const thread = await one(
      env,
      `SELECT t.id, t.title, t.body, t.project_id,
              p.slug AS project_slug, p.name AS project_name, p.visibility AS project_visibility
         FROM threads t
         JOIN projects p ON p.id = t.project_id
        WHERE t.id = ? AND t.deleted_at IS NULL
        LIMIT 1`,
      id
    );
    if (thread) {
      let vis = thread.project_visibility;
      if (typeof deps.projectById === "function") {
        const eff = await deps.projectById(env, thread.project_id);
        if (eff) vis = eff.visibility;
      } else if (vis !== "private" && vis !== "hidden") {
        const ov = await getProjectPrivacyOverride(env, thread.project_id);
        if (ov) vis = ov;
      }
      if (vis !== "public") return notFoundHtml();

      const desc = plainExcerpt(thread.body || `${thread.title} in ${thread.project_name} on openAW.`, 200);
      return renderPage({
        title: `${thread.title} · ${thread.project_name} · openAW`,
        description: desc,
        canonicalPath: `/t/${encodeURIComponent(thread.id)}`,
        hashRoute: `/#p=${encodeURIComponent(thread.project_slug)}&t=${encodeURIComponent(thread.id)}`,
        ogType: "article"
      });
    }

    // Fallback: public feed_post permalink
    try {
      const post = await one(
        env,
        `SELECT fp.id, fp.body, fp.visibility, u.login, u.name
           FROM feed_posts fp
           JOIN users u ON u.id = fp.author_id
          WHERE fp.id = ? AND fp.deleted_at IS NULL AND u.banned_at IS NULL
          LIMIT 1`,
        id
      );
      if (post && post.visibility === "public") {
        const author = post.name || post.login;
        const desc = plainExcerpt(post.body, 200);
        return renderPage({
          title: `${author} on openAW`,
          description: desc,
          canonicalPath: `/t/${encodeURIComponent(post.id)}`,
          hashRoute: `/#feed=${encodeURIComponent(post.id)}`,
          ogType: "article"
        });
      }
    } catch {
      // feed_posts table might not exist yet
    }

    return notFoundHtml();
  }

  return null;
}

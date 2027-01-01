// Modular Facebook + LinkedIn + Reddit social layer for openAW.
// Pure ESM + WebCrypto (Cloudflare Workers & Node 20+ compatible).
import { emitWorkspaceEvent } from "../workspace-realtime.js";

const socialTablesReady = new WeakSet();

const VALID_POST_VISIBILITIES = new Set(["public", "followers"]);
const VALID_OPPORTUNITY_KINDS = new Set(["bounty", "job", "gig", "collab"]);
const VALID_RSVP_STATUSES = new Set(["going", "interested", "none"]);
const VALID_MOD_ACTIONS = new Set(["dismiss", "remove"]);
const VALID_FEED_SORTS = new Set(["hot", "new", "top", "following"]);
const VALID_COMMENT_SORTS = new Set(["best", "top", "new"]);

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

function sanitizeHttpsOnly(raw, fail, maxLen = 500, fieldName = "url") {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string") fail(400, "invalid", `${fieldName} must be a string`);
  const s = raw.trim();
  if (!s) return "";
  if (s.length > maxLen) fail(400, "invalid", `${fieldName} is too long (max ${maxLen})`);
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    fail(400, "invalid", `${fieldName} must be a valid https:// URL`);
  }
  if (parsed.protocol !== "https:") {
    fail(400, "invalid", `${fieldName} must use https://`);
  }
  return parsed.toString();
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
      is_group INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE (user_a, user_b)
    )`,
    `CREATE TABLE IF NOT EXISTS dm_group_members (
      conv_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (conv_id, user_id)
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
    "ALTER TABLE dm_conversations ADD COLUMN is_group INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE dm_conversations ADD COLUMN title TEXT NOT NULL DEFAULT ''"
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
    "CREATE INDEX IF NOT EXISTS idx_dm_group_members_user ON dm_group_members (user_id, conv_id)",
    "CREATE INDEX IF NOT EXISTS idx_opportunities_status ON opportunities (status, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_world_events_starts ON world_events (starts_at ASC)"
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
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`
  ).run();
  try {
    await env.DB.prepare("ALTER TABLE member_profiles ADD COLUMN verification_tier TEXT NOT NULL DEFAULT 'unverified'").run();
  } catch {
    // already exists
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
      return await loadProject(env, clean);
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
    if (String(p.group_kind || "").toLowerCase() === "family") {
      return { ...p, group_kind: "family", visibility: "private" };
    }
    try {
      const wm = await one(env, "SELECT group_kind FROM project_world_meta WHERE project_id = ?", p.id);
      if (wm && String(wm.group_kind || "").toLowerCase() === "family") {
        return { ...p, group_kind: "family", visibility: "private" };
      }
    } catch {
      // table not created yet
    }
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
      `SELECT u.login, u.name, mp.headline, mp.bio, mp.skills_json, mp.languages_json,
              mp.availability, mp.github_url, mp.linkedin_url, mp.verification_tier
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
      skills: safeJsonParse(row && row.skills_json, []),
      languages: safeJsonParse(row && row.languages_json, []),
      availability: (row && row.availability) || "open",
      github_url: (row && row.github_url) || "",
      linkedin_url: (row && row.linkedin_url) || "",
      verification_tier: (row && row.verification_tier) || "unverified"
    };
  }

  async function isProjectReadableByViewer(env, projectSlug, user) {
    if (!projectSlug) return true;
    const project = await resolveProjectBySlug(env, projectSlug);
    if (!project) return true; // Non-existent / external slug label has no private project behind it
    if (project.visibility === "public") return true;
    const membership = await membershipOf(env, project.id, user && user.id);
    return Boolean(can("read", { user, membership, project }));
  }

  async function getVisibleSlugSet(env, user) {
    const visible = await listProjects(env, user);
    return new Set(visible.map((p) => String(p.slug || "").toLowerCase()).filter(Boolean));
  }

  async function getPrivateSlugSet(env) {
    const rows = await all(env, "SELECT id, slug, visibility FROM projects");
    const familyIds = new Set();
    try {
      const famRows = await all(env, "SELECT project_id FROM project_world_meta WHERE LOWER(group_kind) = 'family'");
      for (const fr of famRows) familyIds.add(fr.project_id);
    } catch {
      // table not created yet on legacy DB
    }
    try {
      const pFamRows = await all(env, "SELECT id FROM projects WHERE LOWER(group_kind) = 'family'");
      for (const fr of pFamRows) familyIds.add(fr.id);
    } catch {
      // group_kind column not created yet on legacy DB
    }
    const priv = new Set();
    for (const r of rows) {
      if (familyIds.has(r.id)) {
        priv.add(String(r.slug || "").toLowerCase());
        continue;
      }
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
      created_at: row.created_at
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
        if (!can("read", { user, membership: endorserMembership, project })) {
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
        return json({ sort, items: [] });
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
          SELECT t.id, t.title, t.body, t.tags, t.external_url, t.external_kind, t.reply_count, t.vote_count,
                 t.created_at, t.author_id,
                 p.slug AS project_slug, p.name AS project_name, p.visibility AS project_visibility,
                 c.key AS channel_key,
                 u.login AS author_login, u.name AS author_name, u.avatar_url AS author_avatar,
                 ${viewerId ? "(SELECT COUNT(*) FROM votes v WHERE v.thread_id = t.id AND v.user_id = ?)" : "0"} AS my_vote
            FROM threads t
            JOIN projects p ON p.id = t.project_id
            JOIN channels c ON c.id = t.channel_id
            LEFT JOIN users u ON u.id = t.author_id
           WHERE t.deleted_at IS NULL
             AND p.slug IN (${slugPh})`;
        const threadArgs = [];
        if (viewerId) threadArgs.push(viewerId);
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
          let tRows = [];
          try {
            tRows = await all(env, threadSql, ...threadArgs);
          } catch {
            // Minimal test schemas may omit external_kind
            tRows = await all(env, threadSql.replace("t.external_kind, ", ""), ...threadArgs);
          }
          const isDiscordFeedRow = (row) => {
            if (!row) return false;
            if (String(row.external_kind || "").toLowerCase() === "discord") return true;
            const extUrl = String(row.external_url || "").toLowerCase();
            if (extUrl.includes("discord.com/channels/") || extUrl.includes("discordapp.com/channels/")) return true;
            const titleStr = String(row.title || "");
            const bodyStr = String(row.body || "");
            if (/discord sync$/i.test(titleStr.trim()) || /^\[\d{4}-\d{2}-\d{2}\]\s*@(?:here|everyone)\b/i.test(titleStr.trim())) return true;
            if (/discord\.com\/channels\/\d+\/\d+/i.test(bodyStr)) return true;
            return false;
          };
          for (const t of tRows) {
            if (isDiscordFeedRow(t)) continue;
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
              my_vote: Number(t.my_vote || 0) > 0 ? 1 : 0,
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

      // 3b. Personal feed_posts respecting public vs followers visibility
      let postSql;
      const postArgs = [];
      if (viewerId) {
        postSql = `
          SELECT fp.id, fp.author_id, fp.visibility, fp.body, fp.media_url, fp.link_url,
                 fp.poll_json, fp.vote_count, fp.created_at,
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
             )`;
        postArgs.push(viewerId, viewerId, viewerId);
      } else {
        postSql = `
          SELECT fp.id, fp.author_id, fp.visibility, fp.body, fp.media_url, fp.link_url,
                 fp.poll_json, fp.vote_count, fp.created_at,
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
          const votes = Number(p.vote_count || 0);
          items.push({
            id: p.id,
            kind: "post",
            title: "",
            body: p.body,
            author: {
              login: p.author_login,
              name: p.author_name || p.author_login,
              avatar_url: p.author_avatar || null
            },
            project_slug: "",
            project_name: "",
            channel_key: "",
            votes,
            my_vote: Number(p.my_vote || 0),
            reply_count: 0,
            tags: [],
            visibility: p.visibility || "public",
            link_url: p.link_url || "",
            media_url: p.media_url || "",
            poll: p.poll_json ? safeJsonParse(p.poll_json, null) : null,
            hot_score: computeHotScore(votes, 0, p.created_at, nowMs),
            created_at: p.created_at
          });
        }
      }

      // Sort merged feed — keep human posts & product launches ahead of automated security advisories on default Hot feed
      const isAutomatedAdvisory = (item) => {
        const t = String(item.title || "");
        const slug = String(item.project_slug || "").toLowerCase();
        return slug === "aitherium-security" || /^\[(HIGH|CRITICAL|MEDIUM|LOW)\]\s+AITH-ADV/i.test(t) || /\bAITH-ADV-\d{4}-\d+/i.test(t);
      };
      if (sort === "hot") {
        items.sort((a, b) => {
          const aAdv = isAutomatedAdvisory(a) ? 1 : 0;
          const bAdv = isAutomatedAdvisory(b) ? 1 : 0;
          if (aAdv !== bAdv) return aAdv - bAdv;
          return (b.hot_score - a.hot_score) || String(b.created_at).localeCompare(String(a.created_at));
        });
      } else if (sort === "top") {
        items.sort((a, b) => (b.votes - a.votes) || (b.reply_count - a.reply_count) || String(b.created_at).localeCompare(String(a.created_at)));
      } else {
        // new & following
        items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      }

      // Deduplicate repeated feed entries (same title+body or exact body repost)
      const seenFeedKeys = new Set();
      const dedupedItems = [];
      for (const it of items) {
        const sig = `${String(it.title || "").trim().toLowerCase().slice(0, 120)}::${String(it.body || "").trim().toLowerCase().slice(0, 180)}`;
        if (sig !== "::" && seenFeedKeys.has(sig)) continue;
        seenFeedKeys.add(sig);
        dedupedItems.push(it);
      }

      const feedHeaders = !user
        ? { "cache-control": "public, max-age=30, stale-while-revalidate=120", vary: "Cookie, Authorization" }
        : { "cache-control": "no-store" };
      return json({ sort, items: dedupedItems.slice(0, limit) }, 200, feedHeaders);
    }],

    ["POST", /^\/api\/feed\/posts$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);
      const body = str(data.body || "", 4000, { min: 1, name: "body" });
      const visibility = String(data.visibility || "public").trim().toLowerCase();
      if (!VALID_POST_VISIBILITIES.has(visibility)) {
        fail(400, "invalid", "visibility must be 'public' or 'followers'");
      }
      const linkUrl = sanitizeHttpsOnly(data.link_url, fail, 500, "link_url");
      const mediaUrl = sanitizeHttpsOnly(data.media_url, fail, 500, "media_url");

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
          my_vote: 0,
          reply_count: 0,
          tags: [],
          visibility,
          link_url: linkUrl,
          media_url: mediaUrl,
          poll: pollObj,
          created_at: now
        }
      }, 201);
    }],

    ["POST", /^\/api\/feed\/posts\/([\w-]+)\/vote$/, async ({ req, env, user }, postId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const post = await one(env, "SELECT * FROM feed_posts WHERE id = ? AND deleted_at IS NULL", postId);
      if (!post) fail(404, "not_found", "Post not found");
      if (post.visibility === "followers" && post.author_id !== user.id) {
        const follows = await one(
          env,
          "SELECT 1 AS x FROM user_follows WHERE follower_id = ? AND following_id = ?",
          user.id,
          post.author_id
        );
        if (!follows) fail(404, "not_found", "Post not found");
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
      if (!can("reply_thread", { user, membership, project, channel, thread })) {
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
      if (!can("read", { user, membership, project, channel })) {
        fail(404, "not_found", "Comment not found");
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
    // 6. Direct Messages (1:1 & Multi-Person Group Chats, participant-only)
    // =========================================================================
    ["GET", /^\/api\/dms$/, async ({ env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);

      const directConvs = await all(
        env,
        `SELECT c.id, c.user_a, c.user_b, c.updated_at,
                u.id AS peer_id, u.login AS peer_login, u.name AS peer_name, u.avatar_url AS peer_avatar
           FROM dm_conversations c
           JOIN users u ON u.id = CASE WHEN c.user_a = ? THEN c.user_b ELSE c.user_a END
          WHERE COALESCE(c.is_group, 0) = 0 AND (c.user_a = ? OR c.user_b = ?) AND u.banned_at IS NULL
          ORDER BY c.updated_at DESC
          LIMIT 100`,
        user.id,
        user.id,
        user.id
      );

      const groupConvs = await all(
        env,
        `SELECT c.id, c.title, c.updated_at
           FROM dm_conversations c
           JOIN dm_group_members gm ON gm.conv_id = c.id
          WHERE gm.user_id = ? AND COALESCE(c.is_group, 0) = 1
          ORDER BY c.updated_at DESC
          LIMIT 100`,
        user.id
      );

      const conversations = [];
      for (const c of directConvs) {
        const last = await one(
          env,
          "SELECT body, sender_id, created_at FROM dm_messages WHERE conv_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
          c.id
        );
        conversations.push({
          id: c.id,
          is_group: false,
          title: null,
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

      for (const gc of groupConvs) {
        const [members, last] = await Promise.all([
          all(
            env,
            `SELECT u.id, u.login, u.name, u.avatar_url
               FROM dm_group_members gm
               JOIN users u ON u.id = gm.user_id
              WHERE gm.conv_id = ? AND u.banned_at IS NULL
              ORDER BY CASE WHEN gm.role = 'owner' THEN 0 ELSE 1 END, LOWER(u.login) ASC`,
            gc.id
          ),
          one(
            env,
            `SELECT m.body, m.sender_id, m.created_at, u.login AS sender_login
               FROM dm_messages m
               LEFT JOIN users u ON u.id = m.sender_id
              WHERE m.conv_id = ?
              ORDER BY m.created_at DESC, m.rowid DESC
              LIMIT 1`,
            gc.id
          )
        ]);
        const formattedMembers = members.map((m) => ({
          id: m.id,
          login: m.login,
          name: m.name || m.login,
          avatar_url: m.avatar_url || null
        }));
        conversations.push({
          id: gc.id,
          is_group: true,
          title: gc.title || "Team Chat",
          members: formattedMembers,
          member_count: formattedMembers.length,
          peer: null,
          last_message: last ? last.body : "",
          last_sender_login: last ? (last.sender_login || null) : null,
          last_message_at: last ? last.created_at : null,
          updated_at: gc.updated_at
        });
      }

      conversations.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
      return json({ conversations: conversations.slice(0, 100) });
    }],

    ["POST", /^\/api\/dms\/groups$/, async ({ req, env, user }) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const data = await readJson(req);
      const rawTitle = String(data.title || "").trim();
      const title = rawTitle ? str(rawTitle, 80, { min: 1, name: "title" }) : "Team Chat";

      const rawLogins = Array.isArray(data.member_logins)
        ? data.member_logins
        : (Array.isArray(data.members) ? data.members : []);
      const normalizedLogins = [];
      const seen = new Set([String(user.login || "").toLowerCase()]);
      for (const entry of rawLogins) {
        const clean = String(entry || "").trim().replace(/^@+/, "").slice(0, 64);
        const key = clean.toLowerCase();
        if (!clean || seen.has(key)) continue;
        seen.add(key);
        normalizedLogins.push(clean);
      }
      if (normalizedLogins.length < 2) {
        fail(400, "min_members_required", "Pick at least 2 teammates to create a group chat");
      }
      if (normalizedLogins.length > 50) {
        fail(400, "too_many_members", "Group chats support up to 50 teammates");
      }

      const peers = [];
      for (const login of normalizedLogins) {
        const u = await findUserByLogin(env, login);
        if (!u) fail(404, "not_found", `Member @${login} not found`);
        if (u.id === user.id) continue;
        peers.push(u);
      }
      if (peers.length < 2) {
        fail(400, "min_members_required", "Pick at least 2 teammates to create a group chat");
      }

      const id = newId("dmg");
      const now = nowIso();
      const stmts = [
        env.DB.prepare(
          "INSERT INTO dm_conversations (id, user_a, user_b, is_group, title, updated_at) VALUES (?,?,?,1,?,?)"
        ).bind(id, `grp:${id}`, user.id, title, now),
        env.DB.prepare(
          "INSERT OR IGNORE INTO dm_group_members (conv_id, user_id, role, joined_at) VALUES (?,?,'owner',?)"
        ).bind(id, user.id, now)
      ];
      for (const p of peers) {
        stmts.push(
          env.DB.prepare(
            "INSERT OR IGNORE INTO dm_group_members (conv_id, user_id, role, joined_at) VALUES (?,?,'member',?)"
          ).bind(id, p.id, now)
        );
      }
      await env.DB.batch(stmts);

      const members = [
        { id: user.id, login: user.login, name: user.name || user.login, avatar_url: user.avatar_url || null },
        ...peers.map((p) => ({ id: p.id, login: p.login, name: p.name || p.login, avatar_url: p.avatar_url || null }))
      ];

      for (const p of peers) {
        await emitNotification(env, {
          userId: p.id,
          actorId: user.id,
          kind: "dm",
          actorLogin: user.login,
          title: `${user.login} added you to ${title}`,
          body: `Group chat with ${members.length} members`,
          targetUrl: `/messages#dm=${encodeURIComponent(id)}`
        });
      }

      return json({
        conversation: {
          id,
          is_group: true,
          title,
          members,
          member_count: members.length,
          peer: null,
          last_message: "",
          last_message_at: null,
          updated_at: now
        }
      }, 201);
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
      let conv = await one(env, "SELECT * FROM dm_conversations WHERE user_a = ? AND user_b = ? AND COALESCE(is_group, 0) = 0", userA, userB);
      let created = false;
      if (!conv) {
        const id = newId("dm");
        const now = nowIso();
        await run(
          env,
          "INSERT OR IGNORE INTO dm_conversations (id, user_a, user_b, is_group, title, updated_at) VALUES (?,?,?,0,'',?)",
          id,
          userA,
          userB,
          now
        );
        conv = await one(env, "SELECT * FROM dm_conversations WHERE user_a = ? AND user_b = ? AND COALESCE(is_group, 0) = 0", userA, userB);
        created = conv && conv.id === id;
      }

      return json({
        conversation: {
          id: conv.id,
          is_group: false,
          peer: { login: peer.login, name: peer.name || peer.login, avatar_url: peer.avatar_url || null },
          updated_at: conv.updated_at
        }
      }, created ? 201 : 200);
    }],

    ["GET", /^\/api\/dms\/([\w-]+)\/messages$/, async ({ env, user, url }, convId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const conv = await one(env, "SELECT * FROM dm_conversations WHERE id = ?", convId);
      if (!conv) fail(404, "not_found", "Conversation not found");

      const isGroup = Number(conv.is_group || 0) === 1;
      let peer = null;
      let members = null;
      if (isGroup) {
        const mem = await one(
          env,
          "SELECT 1 AS ok FROM dm_group_members WHERE conv_id = ? AND user_id = ?",
          conv.id,
          user.id
        );
        if (!mem) fail(403, "forbidden", "You are not a member of this group chat");
        const memRows = await all(
          env,
          `SELECT u.id, u.login, u.name, u.avatar_url
             FROM dm_group_members gm
             JOIN users u ON u.id = gm.user_id
            WHERE gm.conv_id = ? AND u.banned_at IS NULL
            ORDER BY CASE WHEN gm.role = 'owner' THEN 0 ELSE 1 END, LOWER(u.login) ASC`,
          conv.id
        );
        members = memRows.map((m) => ({
          id: m.id,
          login: m.login,
          name: m.name || m.login,
          avatar_url: m.avatar_url || null
        }));
      } else {
        if (conv.user_a !== user.id && conv.user_b !== user.id) {
          fail(404, "not_found", "Conversation not found");
        }
        const peerId = conv.user_a === user.id ? conv.user_b : conv.user_a;
        const pRow = await one(env, "SELECT login, name, avatar_url FROM users WHERE id = ?", peerId);
        peer = pRow ? { login: pRow.login, name: pRow.name || pRow.login, avatar_url: pRow.avatar_url || null } : null;
      }

      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 100));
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
        is_group: isGroup,
        title: isGroup ? (conv.title || "Team Chat") : null,
        members: isGroup ? members : undefined,
        peer,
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
      if (!conv) fail(404, "not_found", "Conversation not found");

      const isGroup = Number(conv.is_group || 0) === 1;
      let notifyUserIds = [];
      if (isGroup) {
        const mem = await one(
          env,
          "SELECT 1 AS ok FROM dm_group_members WHERE conv_id = ? AND user_id = ?",
          conv.id,
          user.id
        );
        if (!mem) fail(403, "forbidden", "You are not a member of this group chat");
        const others = await all(
          env,
          "SELECT user_id FROM dm_group_members WHERE conv_id = ? AND user_id != ?",
          conv.id,
          user.id
        );
        notifyUserIds = others.map((r) => r.user_id);
      } else {
        if (conv.user_a !== user.id && conv.user_b !== user.id) {
          fail(404, "not_found", "Conversation not found");
        }
        notifyUserIds = [conv.user_a === user.id ? conv.user_b : conv.user_a];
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

      for (const recipientId of notifyUserIds) {
        await emitNotification(env, {
          userId: recipientId,
          actorId: user.id,
          kind: "dm",
          actorLogin: user.login,
          title: isGroup ? `${user.login} in ${conv.title || "Team Chat"}` : `New message from ${user.login}`,
          body: body.slice(0, 140),
          targetUrl: `/#dms=${encodeURIComponent(conv.id)}`
        });
      }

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

      if (projectSlug) {
        const proj = await resolveProjectBySlug(env, projectSlug);
        if (proj && proj.visibility === "private") {
          const mem = await membershipOf(env, proj.id, user.id);
          if (!mem || mem.banned_at) fail(404, "not_found", "Project not found");
        }
      }

      // Idempotent dedupe by external_url when provided
      if (externalUrl) {
        const existing = await one(env, "SELECT * FROM opportunities WHERE external_url = ? LIMIT 1", externalUrl);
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

    ["POST", /^\/api\/opportunities\/([\w-]+)\/apply$/, async ({ req, env, user }, oppId) => {
      requireAuth(user);
      await ensureSocialTables(env);
      const opp = await one(env, "SELECT * FROM opportunities WHERE id = ? AND status = 'open'", oppId);
      if (!opp) fail(404, "not_found", "Opportunity not found");
      if (!(await isProjectReadableByViewer(env, opp.project_slug, user))) {
        fail(404, "not_found", "Opportunity not found");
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

    // =========================================================================
    // 8. World Events & RSVPs + .ics Export
    // =========================================================================
    ["GET", /^\/api\/events$/, async ({ env, user, url }) => {
      await ensureSocialTables(env);
      const projectFilter = String(url.searchParams.get("project") || "").trim().toLowerCase();
      const sourceFilter = String(url.searchParams.get("source") || "").trim().toLowerCase();
      const upcomingOnly = String(url.searchParams.get("upcoming") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));

      const where = ["u.banned_at IS NULL"];
      const args = [];
      if (projectFilter) {
        where.push("LOWER(e.project_slug) = ?");
        args.push(projectFilter);
      }
      if (sourceFilter) {
        where.push("LOWER(e.source) = ?");
        args.push(sourceFilter);
      }
      if (upcomingOnly === "1" || upcomingOnly === "true") {
        where.push("COALESCE(NULLIF(e.ends_at, ''), e.starts_at) >= ?");
        args.push(nowIso());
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

      if (projectSlug) {
        const proj = await resolveProjectBySlug(env, projectSlug);
        if (proj && proj.visibility === "private") {
          const mem = await membershipOf(env, proj.id, user.id);
          if (!mem || mem.banned_at) fail(404, "not_found", "Project not found");
        }
      }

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
      if (!can("read", { user, membership, project, env })) {
        fail(404, "not_found", "Project not found");
      }
      if (!can("lead", { user, membership, project, env }) && !isSiteAdmin(user, env)) {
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
      if (!can("read", { user, membership, project, env })) {
        fail(404, "not_found", "Project not found");
      }
      if (!can("lead", { user, membership, project, env }) && !isSiteAdmin(user, env)) {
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

  const renderPage = ({ title, description, canonicalPath, hashRoute, ogType = "website", extraBody = "", noindex = false }) => {
    const canonicalUrl = `${origin}${canonicalPath}`;
    const fullTarget = `${origin}${hashRoute}`;
    const safeJsTarget = JSON.stringify(hashRoute)
      .replace(/</g, "\\u003c")
      .replace(/>/g, "\\u003e")
      .replace(/&/g, "\\u0026");

    return html(
      `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonicalUrl)}">
${noindex ? `<meta name="robots" content="noindex, follow">\n` : ""}<meta property="og:site_name" content="openAW">
<meta property="og:type" content="${esc(ogType)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonicalUrl)}">
<meta property="og:image" content="${esc(origin)}/og.png">
<meta property="og:image:secure_url" content="${esc(origin)}/og.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(origin)}/og.png">
<meta name="twitter:image:alt" content="${esc(title)}">
<meta name="theme-color" content="#07080b">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/seo.css">
<script defer src="/constellation-bar.js?v=7a11711c"></script>
<meta http-equiv="refresh" content="0;url=${esc(hashRoute)}">
<script>window.location.replace(${safeJsTarget});</script>
</head>
<body>
<header class="top"><div class="top-inner"><a class="brand" href="/">openAW<span class="beta">beta</span></a><div class="top-actions"><a class="top-link" href="/discord">Discord</a><a class="top-link" href="https://developer.aitherium.com/partners" rel="noopener noreferrer">Partners</a><a class="btn" href="${esc(fullTarget)}">Open in openAW</a></div></div></header>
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
  <a class="constellation-chip" href="https://aionyn.com/" rel="noopener noreferrer">Aionyn Vault &amp; SSO</a>
  <a class="constellation-chip" href="https://aitherium.org/" rel="noopener noreferrer">Aitherium Foundation</a>
  <a class="constellation-chip" href="https://aithernet.aitherium.com/" rel="noopener noreferrer">ShadowBroker</a>
  <a class="constellation-chip" href="https://www.openaw.org/discord">Discord Agent Fleet</a>
</nav>
</main>
<footer class="foot"><div class="foot-inner"><nav aria-label="Footer"><a href="/">openAW</a><a href="https://developer.aitherium.com/partners">Partners</a><a href="https://www.openaw.org/discord">Discord</a><a href="https://aionyn.com/">Aionyn Vault</a><a href="https://aitherium.org/">Foundation</a><a href="https://aithernet.aitherium.com/">ShadowBroker</a><a href="/terms.html">Terms</a><a href="/privacy.html">Privacy</a></nav></div></footer>
</body>
</html>`,
      200,
      { "cache-control": "public, max-age=120" }
    );
  };

  const safeDecode = (s) => {
    try { return decodeURIComponent(s); } catch { return null; }
  };

  // 1. /u/:login
  let m = /^\/u\/([\w.-]+)$/.exec(path);
  if (m) {
    const login = safeDecode(m[1]);
    if (!login) return notFoundHtml();
    let row = null;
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
    if (!row) return notFoundHtml();
    const displayName = row.name || row.login;
    const desc = plainExcerpt(row.headline || row.bio || `${displayName} (@${row.login}) on openAW.`, 200);
    return renderPage({
      title: `${displayName} (@${row.login}) · openAW`,
      description: desc,
      canonicalPath: `/u/${encodeURIComponent(row.login)}`,
      hashRoute: `/#u=${encodeURIComponent(row.login)}`,
      ogType: "profile"
    });
  }

  // 2. /w/:slug (Worlds/Orgs), /h/:slug (HomeOS Spaces), /s/:slug (Spaces)
  m = /^\/([wsh])\/([\w-]+)$/.exec(path);
  if (m) {
    const reqPrefix = m[1];
    const decodedSlug = safeDecode(m[2]);
    if (!decodedSlug) return notFoundHtml();
    const slug = decodedSlug.toLowerCase();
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
    if (!project) return notFoundHtml();
    if (project.visibility !== "public" || project.group_kind === "family") {
      // Signed-in owners & members can bookmark/open /h/:slug, /w/:slug, /s/:slug directly;
      // signed-out visitors and non-members get the exact same 404 as nonexistent slugs (zero enumeration oracle).
      if (deps.req && (typeof deps.sessionUser === "function" || typeof deps.tokenUser === "function")) {
        const viewer =
          (typeof deps.sessionUser === "function" ? await deps.sessionUser(deps.req, env) : null) ||
          (typeof deps.tokenUser === "function" ? await deps.tokenUser(deps.req, env) : null);
        if (viewer && typeof deps.membershipOf === "function") {
          const membership = await deps.membershipOf(env, project.id, viewer.id);
          const allowed = typeof deps.can === "function"
            ? deps.can("read", { user: viewer, membership, project, env })
            : Boolean(membership && !membership.banned_at);
          if (allowed) {
            return new Response(null, {
              status: 302,
              headers: {
                location: `/#p=${encodeURIComponent(project.slug)}`,
                "cache-control": "no-store",
                vary: "Cookie, Authorization",
              },
            });
          }
        }
      }
      return notFoundHtml();
    }
    const desc = plainExcerpt(project.description || `${project.name} community Space on openAW.`, 200);
    const isOccupy = project.slug === "occupysaas";
    const isSec = project.slug === "aitherium-security" || /security/i.test(project.slug);
    const extraBody = isOccupy
      ? `<section class="constellation-links" aria-label="OccupySaaS Ecosystem Links">
  <span class="constellation-links-label">OccupySaaS Stack</span>
  <a class="constellation-chip constellation-chip--accent" href="https://github.com/occupysaas/salescompel" rel="noopener noreferrer">SalesCompel CRM (Apache-2.0)</a>
  <a class="constellation-chip constellation-chip--accent" href="https://github.com/occupysaas/zeroauthy" rel="noopener noreferrer">ZeroAuthy OIDC</a>
  <a class="constellation-chip constellation-chip--accent" href="https://github.com/occupysaas/signxline" rel="noopener noreferrer">SignXLine E-Signature</a>
  <a class="constellation-chip" href="https://developer.aitherium.com/partners" rel="noopener noreferrer">Aither Field Partners</a>
  <a class="constellation-chip" href="/p/aitherium-security">Aitherium Security Advisories</a>
  <a class="constellation-chip" href="https://aitherium.com/discord/" rel="noopener noreferrer">Aitherium Collective Discord</a>
  <a class="constellation-chip" href="/start">Start Here</a>
</section>`
      : isSec
        ? `<section class="constellation-links" aria-label="Security Ecosystem Links">
  <span class="constellation-links-label">Security Hub</span>
  <a class="constellation-chip constellation-chip--accent" href="/p/aitherium-security">Browse Full Advisory Feed</a>
  <a class="constellation-chip" href="https://aithernet.aitherium.com/" rel="noopener noreferrer">ShadowBroker Threat Intel</a>
</section>`
        : "";
    return renderPage({
      title: `${project.name} · openAW`,
      description: desc,
      canonicalPath: `/p/${encodeURIComponent(project.slug)}`,
      hashRoute: `/#p=${encodeURIComponent(project.slug)}`,
      ogType: "website",
      extraBody,
      noindex: true
    });
  }

  // 3. /t/:id (public thread or public feed post)
  m = /^\/t\/([\w-]+)$/.exec(path);
  if (m) {
    const id = safeDecode(m[1]);
    if (!id) return notFoundHtml();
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

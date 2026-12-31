// src/workspace-crosslink.js — Cross-Linking (Messages & Projects), Crosstalk Auto-Sync Rules
// (openAW Spaces, Aither Spaces & Tagalong Town Venues), Signed Webhook Dispatch & Ingest,
// Live Town Venue Lookup, Aionyn Platform Anchors, and Crosstalk ("Around openAW") Aggregator.
// Modular D1 + REST + Fan-Out backend for openAW spaces/projects.

const crosslinkTablesReady = new WeakSet();

const VALID_SOURCE_KINDS = new Set(["project", "message", "thread"]);
const VALID_FILTER_MODES = new Set(["all", "updates", "releases", "keyword"]);
const VALID_ENDPOINT_KINDS = new Set(["openaw_space", "aither_space", "town_venue"]);
const VALID_SURFACE_KINDS = new Set(["hearth", "classroom", "aither_workspace", "aither_space"]);
const VALID_SYNC_DIRECTIONS = new Set(["outbound", "inbound", "bidirectional"]);

export const AIONYN_PLATFORM_ANCHORS = [
  {
    id: "aionyn",
    name: "Aionyn",
    kind: "openaw_space",
    slug: "aionyn",
    url: "https://aionyn.com/",
    space_url: "https://www.openaw.org/s/aionyn",
    description: "The free vault plus Aitherium service catalog."
  },
  {
    id: "aitherium",
    name: "Aitherium",
    kind: "openaw_space",
    slug: "aitherium",
    url: "https://app.aitherium.com/",
    space_url: "https://www.openaw.org/s/aitherium",
    description: "The one sovereign account and core platform."
  },
  {
    id: "openaw",
    name: "openAW",
    kind: "openaw_space",
    slug: "openaw",
    url: "https://www.openaw.org/",
    space_url: "https://www.openaw.org/s/openaw",
    description: "Open Access World — search, Deep Research, installable apps, and open communities."
  },
  {
    id: "aither-spaces",
    name: "Aither Spaces",
    kind: "aither_space",
    aither_space_handle: "aitherium",
    url: "https://aitherium.com/spaces/",
    space_url: "https://aitherium.com/spaces/view/?h=aitherium",
    description: "Your public page, shown on Wesyn and in Discord."
  },
  {
    id: "tagalong-town",
    name: "Tagalong Town",
    kind: "town_venue",
    town_venue_id: "town-square",
    url: "https://aitherium.com/town/",
    space_url: "https://aitherium.com/town/?venue=town-square",
    description: "Shared 3D town venues and live community hubs."
  },
  {
    id: "salescompel",
    name: "SalesCompel CRM",
    kind: "openaw_space",
    slug: "salescompel",
    url: "https://www.openaw.org/s/salescompel",
    space_url: "https://www.openaw.org/s/salescompel",
    description: "Sovereign OccupySaaS CRM federated with AitherIdentity and ZeroAuthy."
  },
  {
    id: "aither-academy",
    name: "Aither Academy",
    kind: "classroom",
    slug: "aither-academy",
    url: "https://app.aitherium.com/classroom/study",
    space_url: "https://app.aitherium.com/classroom/study",
    description: "College & Self-Study Studio with GI Bill audit, Sprite Mind sync, LyraWiki, and Auto Ontology."
  },
  {
    id: "aither-sprite",
    name: "Aither Sprite",
    kind: "openaw_space",
    slug: "aither-sprite",
    url: "https://sprite.aitherium.com/",
    space_url: "https://app.aitherium.com/?app=sprite",
    description: "Local-first AI study & life companion with Obsidian Studio and Hearth nudges."
  },
  {
    id: "business-desk",
    name: "Aither Business Desk",
    kind: "openaw_space",
    slug: "business-desk",
    url: "https://aitherium.com/business/",
    space_url: "https://www.openaw.org/p/business-desk",
    description: "Self-hosted first ($0) AI staff, AitherOne Office Suite, local Switch-from-Claude importer, and .WORKFORCE Managed Agent Twins."
  },
  {
    id: "aitherone",
    name: "AitherOne",
    kind: "openaw_space",
    slug: "openaw",
    url: "https://www.openaw.org/one",
    space_url: "https://www.openaw.org/one",
    description: "Collaborative notebooks, unified docs, structured databases, and agent proposals."
  },
  {
    id: "grantdesk",
    name: "GrantDesk & Global Law",
    kind: "openaw_space",
    slug: "openaw",
    url: "https://www.openaw.org/grants",
    space_url: "https://www.openaw.org/grants",
    description: "Nonprofit 501(c)(3) GrantDesk (Vesta), ~200-jurisdiction Global Law, and NVIDIA Auto Ontology."
  },
  {
    id: "taxdesk",
    name: "TaxDesk",
    kind: "openaw_space",
    slug: "openaw",
    url: "https://app.aitherium.com/taxdesk",
    space_url: "https://www.openaw.org/#app=taxdesk",
    description: "Sovereign personal 1040 tax preparation, deduction discovery, and CPA-ready exports."
  }
];

function timingSafeEqualStr(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length || sa.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

export async function signCrosstalkPayload(secret, payloadStr) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(String(payloadStr)));
  return [...new Uint8Array(sigBuf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyCrosstalkSignature(secret, payloadStr, headerVal) {
  if (!secret || !headerVal) return false;
  const cleaned = String(headerVal).trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleaned)) return false;
  const expected = await signCrosstalkPayload(secret, payloadStr);
  return timingSafeEqualStr(expected, cleaned);
}

async function safeAlter(env, sql) {
  try {
    await env.DB.prepare(sql).run();
  } catch (err) {
    const msg = String((err && err.message) || err || "");
    if (!/duplicate column/i.test(msg)) throw err;
  }
}

export async function ensureCrosslinkTables(env) {
  if (!env || !env.DB || crosslinkTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS space_cross_links (
      id TEXT PRIMARY KEY,
      source_project_id TEXT NOT NULL,
      source_slug TEXT NOT NULL,
      source_kind TEXT NOT NULL CHECK (source_kind IN ('project','message','thread')),
      source_id TEXT NOT NULL,
      source_channel_key TEXT,
      source_title TEXT NOT NULL DEFAULT '',
      source_excerpt TEXT NOT NULL DEFAULT '',
      target_project_id TEXT NOT NULL,
      target_slug TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_by_login TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_cross_links_source ON space_cross_links(source_project_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_cross_links_target ON space_cross_links(target_project_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_cross_links_entity ON space_cross_links(source_kind, source_id)`,
    `CREATE TABLE IF NOT EXISTS space_sync_rules (
      id TEXT PRIMARY KEY,
      source_project_id TEXT NOT NULL,
      source_slug TEXT NOT NULL,
      source_kind TEXT NOT NULL DEFAULT 'openaw_space' CHECK (source_kind IN ('openaw_space','aither_space','town_venue')),
      target_project_id TEXT NOT NULL,
      target_slug TEXT NOT NULL,
      target_kind TEXT NOT NULL DEFAULT 'openaw_space' CHECK (target_kind IN ('openaw_space','aither_space','town_venue')),
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      filter_mode TEXT NOT NULL DEFAULT 'updates' CHECK (filter_mode IN ('all','updates','releases','keyword')),
      keyword_tag TEXT NOT NULL DEFAULT '',
      aither_space_handle TEXT NOT NULL DEFAULT '',
      town_venue_id TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_by_login TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sync_rules_source ON space_sync_rules(source_project_id, enabled)`,
    `CREATE INDEX IF NOT EXISTS idx_sync_rules_target ON space_sync_rules(target_project_id, enabled)`,
    `CREATE TABLE IF NOT EXISTS space_sync_deliveries (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      origin_message_id TEXT NOT NULL,
      source_project_id TEXT NOT NULL,
      source_slug TEXT NOT NULL,
      source_kind TEXT NOT NULL DEFAULT 'message',
      source_endpoint_kind TEXT NOT NULL DEFAULT 'openaw_space',
      target_project_id TEXT NOT NULL,
      target_slug TEXT NOT NULL,
      target_endpoint_kind TEXT NOT NULL DEFAULT 'openaw_space',
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      target_message_id TEXT NOT NULL,
      sync_hop INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL DEFAULT '{}',
      delivery_status TEXT NOT NULL DEFAULT 'delivered',
      http_status INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(rule_id, origin_message_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sync_deliveries_target ON space_sync_deliveries(target_project_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_sync_deliveries_source ON space_sync_deliveries(source_project_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_sync_deliveries_origin ON space_sync_deliveries(origin_message_id)`,
    `CREATE INDEX IF NOT EXISTS idx_sync_deliveries_target_msg ON space_sync_deliveries(target_message_id)`,
    `CREATE TABLE IF NOT EXISTS project_town_links (
      project_id TEXT PRIMARY KEY,
      town_venue_id TEXT NOT NULL,
      venue_name TEXT NOT NULL DEFAULT '',
      district TEXT NOT NULL DEFAULT 'Town Square',
      venue_url TEXT NOT NULL DEFAULT '',
      auto_sync_chatter INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS surface_bindings (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      project_slug TEXT NOT NULL,
      surface_kind TEXT NOT NULL CHECK (surface_kind IN ('hearth','classroom','aither_workspace','aither_space')),
      surface_id TEXT NOT NULL,
      surface_name TEXT NOT NULL DEFAULT '',
      surface_url TEXT NOT NULL DEFAULT '',
      visibility_policy TEXT NOT NULL DEFAULT 'private' CHECK (visibility_policy IN ('private','unlisted','public')),
      sync_enabled INTEGER NOT NULL DEFAULT 1,
      sync_direction TEXT NOT NULL DEFAULT 'bidirectional' CHECK (sync_direction IN ('outbound','inbound','bidirectional')),
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      last_synced_at TEXT,
      last_sync_summary TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_by_login TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, surface_kind, surface_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_surface_bindings_surface ON surface_bindings(surface_kind, surface_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_surface_bindings_project ON surface_bindings(project_id, updated_at DESC)`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  // Idempotent migrations for pre-existing space_sync_rules / space_sync_deliveries tables
  await safeAlter(env, `ALTER TABLE space_sync_rules ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'openaw_space'`);
  await safeAlter(env, `ALTER TABLE space_sync_rules ADD COLUMN target_kind TEXT NOT NULL DEFAULT 'openaw_space'`);
  await safeAlter(env, `ALTER TABLE space_sync_rules ADD COLUMN aither_space_handle TEXT NOT NULL DEFAULT ''`);
  await safeAlter(env, `ALTER TABLE space_sync_rules ADD COLUMN town_venue_id TEXT NOT NULL DEFAULT ''`);
  await safeAlter(env, `ALTER TABLE space_sync_deliveries ADD COLUMN source_endpoint_kind TEXT NOT NULL DEFAULT 'openaw_space'`);
  await safeAlter(env, `ALTER TABLE space_sync_deliveries ADD COLUMN target_endpoint_kind TEXT NOT NULL DEFAULT 'openaw_space'`);
  await safeAlter(env, `ALTER TABLE space_sync_deliveries ADD COLUMN payload_json TEXT NOT NULL DEFAULT '{}'`);
  await safeAlter(env, `ALTER TABLE space_sync_deliveries ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'delivered'`);
  await safeAlter(env, `ALTER TABLE space_sync_deliveries ADD COLUMN http_status INTEGER NOT NULL DEFAULT 0`);

  // Idempotent migration: widen pre-existing surface_bindings CHECK constraint to include 'aither_space'
  try {
    const sbMeta = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'surface_bindings'"
    ).first();
    if (sbMeta && typeof sbMeta.sql === "string" && !sbMeta.sql.includes("'aither_space'")) {
      const migStmts = [
        env.DB.prepare(`CREATE TABLE surface_bindings_v2 (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          project_slug TEXT NOT NULL,
          surface_kind TEXT NOT NULL CHECK (surface_kind IN ('hearth','classroom','aither_workspace','aither_space')),
          surface_id TEXT NOT NULL,
          surface_name TEXT NOT NULL DEFAULT '',
          surface_url TEXT NOT NULL DEFAULT '',
          visibility_policy TEXT NOT NULL DEFAULT 'private' CHECK (visibility_policy IN ('private','unlisted','public')),
          sync_enabled INTEGER NOT NULL DEFAULT 1,
          sync_direction TEXT NOT NULL DEFAULT 'bidirectional' CHECK (sync_direction IN ('outbound','inbound','bidirectional')),
          target_channel_key TEXT NOT NULL DEFAULT 'general',
          last_synced_at TEXT,
          last_sync_summary TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL,
          created_by_login TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(project_id, surface_kind, surface_id)
        )`),
        env.DB.prepare(`INSERT INTO surface_bindings_v2 (id, project_id, project_slug, surface_kind, surface_id, surface_name, surface_url, visibility_policy, sync_enabled, sync_direction, target_channel_key, last_synced_at, last_sync_summary, created_by, created_by_login, created_at, updated_at)
          SELECT id, project_id, project_slug, surface_kind, surface_id, surface_name, surface_url, visibility_policy, sync_enabled, sync_direction, target_channel_key, last_synced_at, last_sync_summary, created_by, created_by_login, created_at, updated_at FROM surface_bindings`),
        env.DB.prepare(`DROP TABLE surface_bindings`),
        env.DB.prepare(`ALTER TABLE surface_bindings_v2 RENAME TO surface_bindings`),
        env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_surface_bindings_surface ON surface_bindings(surface_kind, surface_id, updated_at DESC)`),
        env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_surface_bindings_project ON surface_bindings(project_id, updated_at DESC)`)
      ];
      if (typeof env.DB.batch === "function") {
        await env.DB.batch(migStmts);
      } else {
        for (const s of migStmts) await s.run();
      }
    }
  } catch (err) {
    const msg = String((err && err.message) || err || "");
    if (!/no such table/i.test(msg)) throw err;
  }

  crosslinkTablesReady.add(env.DB);
}

function cleanChannelKey(raw, fallback = "general") {
  const s = String(raw || "").trim().toLowerCase().replace(/^#/, "").replace(/[^a-z0-9_-]+/g, "-").slice(0, 48);
  return s || fallback;
}

function cleanSlug(raw) {
  return String(raw || "").trim().toLowerCase().replace(/^s\//, "").replace(/[^a-z0-9_-]+/g, "");
}

function cleanHandle(raw) {
  return String(raw || "").trim().toLowerCase().replace(/^@+/, "").replace(/[^a-z0-9._-]+/g, "").slice(0, 64);
}

function cleanVenueId(raw) {
  return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9._:-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}

function cleanKeyword(raw) {
  return String(raw || "").trim().replace(/^#/, "").slice(0, 64);
}

function cleanSafeHttpsUrl(raw, fallback = "") {
  const s = String(raw || "").trim();
  if (!s) return fallback;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return fallback;
    return u.toString().slice(0, 300);
  } catch {
    return fallback;
  }
}

function endpointJumpUrl(kind, ref) {
  if (kind === "aither_space") {
    return `https://aitherium.com/spaces/view/?h=${encodeURIComponent(cleanHandle(ref))}`;
  }
  if (kind === "town_venue") {
    return `https://aitherium.com/town/?venue=${encodeURIComponent(cleanVenueId(ref))}`;
  }
  return `/s/${encodeURIComponent(cleanSlug(ref))}`;
}

export async function fetchLiveTownVenue(env, rawVenueId, fetchFn = fetch) {
  const venueId = cleanVenueId(rawVenueId);
  const fallbackUrl = endpointJumpUrl("town_venue", venueId);
  const base = cleanSafeHttpsUrl(env && env.TAGALONG_TOWN_API_URL, "").replace(/\/+$/, "");
  if (!venueId || !base) {
    return {
      town_venue_id: venueId,
      venue_name: venueId,
      district: "Town Square",
      status: "configured",
      venue_url: fallbackUrl,
      live: false
    };
  }
  try {
    const res = await fetchFn(`${base}/api/venues/${encodeURIComponent(venueId)}`, {
      headers: { accept: "application/json", "user-agent": "openaw-worker/1.0" },
      signal: AbortSignal.timeout(5000)
    });
    if (!res || !res.ok) {
      return {
        town_venue_id: venueId,
        venue_name: venueId,
        district: "Town Square",
        status: res && res.status === 404 ? "not_found" : "unreachable",
        venue_url: fallbackUrl,
        live: false
      };
    }
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") {
      return {
        town_venue_id: venueId,
        venue_name: venueId,
        district: "Town Square",
        status: "invalid_response",
        venue_url: fallbackUrl,
        live: false
      };
    }
    const v = (data.venue && typeof data.venue === "object") ? data.venue : data;
    const canonicalId = cleanVenueId(v.town_venue_id || v.venue_id || v.id || venueId) || venueId;
    return {
      town_venue_id: canonicalId,
      venue_name: String(v.venue_name || v.name || canonicalId).trim().slice(0, 100),
      district: String(v.district || v.zone || "Town Square").trim().slice(0, 80),
      status: String(v.status || "open").trim().slice(0, 32),
      venue_url: cleanSafeHttpsUrl(v.venue_url || v.url, endpointJumpUrl("town_venue", canonicalId)),
      live: true
    };
  } catch {
    return {
      town_venue_id: venueId,
      venue_name: venueId,
      district: "Town Square",
      status: "unreachable",
      venue_url: fallbackUrl,
      live: false
    };
  }
}

function serializeCrossLink(r) {
  return {
    id: r.id,
    source_project_id: r.source_project_id,
    source_slug: r.source_slug,
    source_name: r.source_name || r.source_slug,
    source_kind: r.source_kind,
    source_id: r.source_id,
    source_channel_key: r.source_channel_key || null,
    source_title: r.source_title || "",
    source_excerpt: r.source_excerpt || "",
    target_project_id: r.target_project_id,
    target_slug: r.target_slug,
    target_name: r.target_name || r.target_slug,
    note: r.note || "",
    created_by: r.created_by,
    created_by_login: r.created_by_login || "",
    created_at: r.created_at
  };
}

function serializeSyncRule(r) {
  const sourceKind = VALID_ENDPOINT_KINDS.has(r.source_kind) ? r.source_kind : "openaw_space";
  const targetKind = VALID_ENDPOINT_KINDS.has(r.target_kind) ? r.target_kind : "openaw_space";
  return {
    id: r.id,
    source_project_id: r.source_project_id,
    source_slug: r.source_slug,
    source_kind: sourceKind,
    source_name: r.source_name || (sourceKind === "aither_space" ? `@${r.source_slug}` : sourceKind === "town_venue" ? `Town: ${r.source_slug}` : r.source_slug),
    target_project_id: r.target_project_id,
    target_slug: r.target_slug,
    target_kind: targetKind,
    target_name: r.target_name || (targetKind === "aither_space" ? `@${r.target_slug}` : targetKind === "town_venue" ? `Town: ${r.target_slug}` : r.target_slug),
    target_channel_key: r.target_channel_key || "general",
    filter_mode: r.filter_mode || "updates",
    keyword_tag: r.keyword_tag || "",
    aither_space_handle: r.aither_space_handle || (targetKind === "aither_space" ? r.target_slug : sourceKind === "aither_space" ? r.source_slug : ""),
    town_venue_id: r.town_venue_id || (targetKind === "town_venue" ? r.target_slug : sourceKind === "town_venue" ? r.source_slug : ""),
    enabled: Boolean(r.enabled),
    created_by: r.created_by,
    created_by_login: r.created_by_login || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function cleanSurfaceId(raw) {
  return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9._:-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

function defaultSurfaceUrl(kind, surfaceId) {
  const id = encodeURIComponent(surfaceId);
  if (kind === "hearth") return "https://app.aitherium.com/hearth";
  if (kind === "classroom") {
    return surfaceId === "study-studio" || surfaceId.startsWith("study-")
      ? "https://app.aitherium.com/classroom/study"
      : `https://app.aitherium.com/classroom/${id}`;
  }
  if (kind === "aither_space") {
    return endpointJumpUrl("aither_space", surfaceId);
  }
  return "https://app.aitherium.com/workspace";
}

function serializeSurfaceBinding(r) {
  if (!r) return null;
  return {
    id: r.id,
    project_id: r.project_id,
    project_slug: r.project_slug,
    project_name: r.project_name || r.project_slug,
    project_visibility: r.project_visibility || r.visibility_policy || "private",
    space_url: `https://www.openaw.org/s/${encodeURIComponent(r.project_slug)}`,
    surface_kind: r.surface_kind,
    surface_id: r.surface_id,
    surface_name: r.surface_name || r.surface_id,
    surface_url: r.surface_url || defaultSurfaceUrl(r.surface_kind, r.surface_id),
    visibility_policy: r.visibility_policy || "private",
    sync_enabled: Boolean(r.sync_enabled),
    sync_direction: r.sync_direction || "bidirectional",
    target_channel_key: r.target_channel_key || "general",
    last_synced_at: r.last_synced_at || null,
    last_sync_summary: r.last_sync_summary || "",
    created_by: r.created_by,
    created_by_login: r.created_by_login || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function serializeTownVenue(r) {
  if (!r) return null;
  return {
    town_venue_id: r.town_venue_id,
    venue_name: r.venue_name || r.town_venue_id,
    district: r.district || "Town Square",
    venue_url: r.venue_url || endpointJumpUrl("town_venue", r.town_venue_id),
    auto_sync_chatter: Boolean(r.auto_sync_chatter),
    updated_by: r.updated_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function matchesSyncRule(rule, { sourceKind, channelKey, title = "", body = "", tags = [], embed = null }) {
  const mode = String(rule.filter_mode || "updates").toLowerCase();
  const ck = String(channelKey || "").toLowerCase();
  const text = `${title || ""} ${body || ""}`.toLowerCase();
  const tagList = Array.isArray(tags) ? tags.map((t) => String(t || "").toLowerCase()) : [];

  if (mode === "all") return true;

  if (mode === "updates") {
    if (sourceKind === "thread" && (ck === "updates" || ck === "announcements" || tagList.includes("update") || tagList.includes("updates"))) return true;
    if (embed && embed.type === "update") return true;
    if (/(^|\s)#updates?\b/i.test(text)) return true;
    return false;
  }

  if (mode === "releases") {
    if (ck === "releases" || tagList.includes("release") || tagList.includes("releases")) return true;
    if (/(^|\s)#releases?\b/i.test(text)) return true;
    if (sourceKind === "thread" && /\b(release|v\d+\.\d+(?:\.\d+)?)\b/i.test(title || "")) return true;
    return false;
  }

  if (mode === "keyword") {
    const kw = cleanKeyword(rule.keyword_tag).toLowerCase();
    if (!kw) return false;
    if (tagList.some((t) => t === kw || t.includes(kw))) return true;
    if (text.includes(`#${kw}`) || text.includes(kw)) return true;
    return false;
  }

  return false;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionsSpaceSlug(text, slug) {
  if (!text || !slug) return false;
  const re = new RegExp(`(?:^|[\\s(\\[,/])s\\/${escapeRegExp(slug)}(?![a-z0-9_-])`, "i");
  return re.test(String(text));
}

async function canViewProject(env, project, user, deps) {
  if (!project) return false;
  let eff = project;
  if (env && env.DB && project.id) {
    if (deps && typeof deps.projectById === "function" && eff.group_kind === void 0) {
      eff = (await deps.projectById(env, project.id)) || project;
    } else if (eff.group_kind === void 0) {
      let gk = "";
      try {
        const wm = await env.DB.prepare("SELECT group_kind FROM project_world_meta WHERE project_id = ?").bind(project.id).first();
        if (wm && wm.group_kind) gk = String(wm.group_kind).toLowerCase();
      } catch (_) {}
      if (gk !== "family") {
        try {
          const pr = await env.DB.prepare("SELECT group_kind, visibility FROM projects WHERE id = ?").bind(project.id).first();
          if (pr && pr.group_kind && String(pr.group_kind).toLowerCase() === "family") gk = "family";
          else if (!gk && pr && pr.group_kind) gk = String(pr.group_kind).toLowerCase();
          if (pr && (pr.visibility === "private" || pr.visibility === "hidden")) eff = { ...eff, visibility: "private" };
        } catch (_) {}
      }
      if (gk) eff = { ...eff, group_kind: gk };
    }
  }
  const isFamily = String(eff.group_kind || "").toLowerCase() === "family";
  if (!isFamily && eff.visibility !== "private" && eff.visibility !== "hidden") return true;
  if (!user) return false;
  if (deps && deps.isSiteAdmin && deps.isSiteAdmin(user, env)) return true;
  const m = await deps.membershipOf(env, eff.id, user.id);
  return Boolean(m && !m.banned_at);
}

/**
 * Fan out a newly created message or thread to any enabled directional `space_sync_rules`
 * targeting openAW spaces, Aither Spaces (`@handle`), or Tagalong Town venues (`town_venue_id`).
 * Strictly loop-proof:
 *   1. Rejects any message whose embed already has sync_hop >= 1, origin_message_id, or type === 'crosspost'.
 *   2. Checks space_sync_deliveries to confirm sourceId was not itself generated by a sync delivery.
 *   3. Enforces UNIQUE(rule_id, origin_message_id) so an origin never fans out twice on the same rule.
 */
export async function fanOutSyncRules(env, ctx, deps, {
  sourceProject,
  sourceChannel,
  sourceKind = "message",
  sourceId,
  author,
  title = "",
  body = "",
  tags = [],
  embed = null
}) {
  if (!env || !env.DB || !sourceProject || !sourceId) return [];
  // Hard loop-prevention guard #1: never re-fanout a crosspost or anything with sync_hop >= 1
  if (embed && (Number(embed.sync_hop || 0) >= 1 || embed.origin_message_id || embed.type === "crosspost")) {
    return [];
  }
  await ensureCrosslinkTables(env);

  // Hard loop-prevention guard #2: if this message ID was itself created by a sync delivery, stop
  const priorDelivery = await deps.one(
    env,
    "SELECT id, origin_message_id, sync_hop FROM space_sync_deliveries WHERE target_message_id = ? LIMIT 1",
    sourceId
  );
  if (priorDelivery) return [];

  const rules = await deps.all(
    env,
    `SELECT r.*, tp.name AS target_name, tp.visibility AS target_visibility
       FROM space_sync_rules r
       LEFT JOIN projects tp ON tp.id = r.target_project_id
      WHERE r.source_project_id = ? AND r.enabled = 1`,
    sourceProject.id
  );
  if (!rules.length) return [];

  const channelKey = (sourceChannel && (sourceChannel.key || sourceChannel.slug || sourceChannel.name)) || "general";
  const authorLogin = (author && author.login) || "member";
  const authorId = (author && author.id) || "";
  const excerpt = String(body || title || "").replace(/\s+/g, " ").trim().slice(0, 280);
  const delivered = [];

  for (const rule of rules) {
    const targetKind = VALID_ENDPOINT_KINDS.has(rule.target_kind) ? rule.target_kind : "openaw_space";
    if (targetKind === "openaw_space" && rule.target_project_id === sourceProject.id) continue;
    if (!matchesSyncRule(rule, { sourceKind, channelKey, title, body, tags, embed })) continue;

    // Hard loop-prevention guard #3: deduplicate by (rule_id, origin_message_id)
    const dup = await deps.one(
      env,
      "SELECT id FROM space_sync_deliveries WHERE rule_id = ? AND origin_message_id = ? LIMIT 1",
      rule.id,
      sourceId
    );
    if (dup) continue;

    if (targetKind === "aither_space" || targetKind === "town_venue") {
      // External endpoint dispatch (Aither Space @handle or Tagalong Town venue_id)
      const deliveryId = deps.newId("sdel");
      const extMsgId = `ext_${deliveryId}`;
      const payload = {
        type: "crosspost",
        origin_message_id: sourceId,
        origin_event_id: sourceId,
        sync_hop: 1,
        rule_id: rule.id,
        filter_mode: rule.filter_mode,
        source_endpoint_kind: "openaw_space",
        target_endpoint_kind: targetKind,
        source_slug: sourceProject.slug,
        source_name: sourceProject.name || sourceProject.slug,
        source_channel_key: channelKey,
        source_kind: sourceKind,
        source_id: sourceId,
        source_title: title || "",
        target_ref: rule.target_slug,
        aither_space_handle: rule.aither_space_handle || (targetKind === "aither_space" ? rule.target_slug : ""),
        town_venue_id: rule.town_venue_id || (targetKind === "town_venue" ? rule.target_slug : ""),
        author_login: authorLogin,
        excerpt
      };

      const fetchFn = (deps && deps.fetchFn) || (env && env.__CROSSTALK_FETCH) || fetch;
      let upstreamUrl = "";
      if (targetKind === "aither_space") {
        upstreamUrl = cleanSafeHttpsUrl(env && env.AITHER_SPACES_INGEST_URL, "");
      } else if (targetKind === "town_venue") {
        upstreamUrl = cleanSafeHttpsUrl(env && env.TAGALONG_TOWN_INGEST_URL, "");
        if (!upstreamUrl && env && env.TAGALONG_TOWN_API_URL) {
          const base = cleanSafeHttpsUrl(env.TAGALONG_TOWN_API_URL, "").replace(/\/+$/, "");
          if (base) upstreamUrl = `${base}/api/crosstalk/ingest`;
        }
      }

      const initialStatus = "queued";
      await deps.run(
        env,
        `INSERT OR IGNORE INTO space_sync_deliveries
          (id, rule_id, origin_message_id, source_project_id, source_slug, source_kind, source_endpoint_kind,
           target_project_id, target_slug, target_endpoint_kind, target_channel_key, target_message_id, sync_hop,
           payload_json, delivery_status, http_status, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        deliveryId,
        rule.id,
        sourceId,
        sourceProject.id,
        sourceProject.slug,
        sourceKind,
        "openaw_space",
        rule.target_project_id,
        rule.target_slug,
        targetKind,
        rule.target_channel_key || (targetKind === "town_venue" ? "town-chatter" : "guestbook"),
        extMsgId,
        1,
        JSON.stringify(payload),
        initialStatus,
        0,
        deps.nowIso()
      );

      if (upstreamUrl && typeof fetchFn === "function") {
        const dispatchTask = (async () => {
          const bodyStr = JSON.stringify(payload);
          const headers = {
            "content-type": "application/json",
            "user-agent": "openaw-worker/1.0",
            "x-openaw-origin": "openaw"
          };
          const signingSecret = String((env && (env.CROSSTALK_SIGNING_SECRET || env.CROSSTALK_INGEST_SECRET)) || "").trim();
          if (signingSecret) {
            const sig = await signCrosstalkPayload(signingSecret, bodyStr);
            headers["x-openaw-signature"] = `sha256=${sig}`;
            headers["x-crosstalk-signature"] = `sha256=${sig}`;
          }
          let deliveryStatus = "failed";
          let httpStatus = 0;
          try {
            const res = await fetchFn(upstreamUrl, {
              method: "POST",
              headers,
              body: bodyStr,
              signal: AbortSignal.timeout(6000)
            });
            httpStatus = Number((res && res.status) || 0);
            deliveryStatus = res && res.ok ? "delivered" : "failed";
          } catch {
            deliveryStatus = "failed";
            httpStatus = 0;
          }
          try {
            await deps.run(
              env,
              "UPDATE space_sync_deliveries SET delivery_status = ?, http_status = ? WHERE id = ?",
              deliveryStatus,
              httpStatus,
              deliveryId
            );
          } catch {}
        })();
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(dispatchTask);
        } else {
          await dispatchTask;
        }
      }

      if (deps.emitWorkspaceEvent) {
        await deps.emitWorkspaceEvent(env, {
          projectId: sourceProject.id,
          projectSlug: sourceProject.slug,
          channel: "crosstalk",
          eventType: "crosspost.dispatched",
          entityKind: targetKind,
          entityId: deliveryId,
          actor: { id: authorId || rule.created_by, login: authorLogin, name: (author && author.name) || authorLogin },
          payload
        });
      }
      delivered.push({
        rule_id: rule.id,
        target_kind: targetKind,
        target_slug: rule.target_slug,
        target_message_id: extMsgId,
        delivery_id: deliveryId,
        delivery_status: upstreamUrl ? "dispatched" : "queued"
      });
      continue;
    }

    // openAW Space target: insert attributed crosspost message in target channel
    let targetChannel = await deps.channelByKey(env, rule.target_project_id, rule.target_channel_key || "general");
    if (!targetChannel && (rule.target_channel_key || "general") !== "general") {
      targetChannel = await deps.channelByKey(env, rule.target_project_id, "general");
    }
    if (!targetChannel) {
      targetChannel = await deps.one(
        env,
        "SELECT * FROM channels WHERE project_id = ? AND type IN ('text','info') ORDER BY position ASC LIMIT 1",
        rule.target_project_id
      );
    }
    if (!targetChannel) continue;

    const crossBody = sourceKind === "thread"
      ? `Synced from s/${sourceProject.slug} (#${channelKey}): **${title || "Update"}**`
      : `Synced from s/${sourceProject.slug} (#${channelKey}): ${excerpt}`;

    const crossEmbed = {
      type: "crosspost",
      origin_message_id: sourceId,
      sync_hop: 1,
      rule_id: rule.id,
      filter_mode: rule.filter_mode,
      source_endpoint_kind: "openaw_space",
      target_endpoint_kind: "openaw_space",
      source_slug: sourceProject.slug,
      source_name: sourceProject.name || sourceProject.slug,
      source_channel_key: channelKey,
      source_kind: sourceKind,
      source_id: sourceId,
      source_title: title || "",
      author_login: authorLogin,
      excerpt
    };

    const crossMsg = await deps.insertMessage(env, {
      channel: targetChannel,
      userId: authorId || rule.created_by,
      body: crossBody,
      embed: crossEmbed
    });

    if (crossMsg) {
      const deliveryId = deps.newId("sdel");
      await deps.run(
        env,
        `INSERT OR IGNORE INTO space_sync_deliveries
          (id, rule_id, origin_message_id, source_project_id, source_slug, source_kind, source_endpoint_kind,
           target_project_id, target_slug, target_endpoint_kind, target_channel_key, target_message_id, sync_hop, payload_json, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        deliveryId,
        rule.id,
        sourceId,
        sourceProject.id,
        sourceProject.slug,
        sourceKind,
        "openaw_space",
        rule.target_project_id,
        rule.target_slug,
        "openaw_space",
        targetChannel.key || rule.target_channel_key || "general",
        crossMsg.id,
        1,
        JSON.stringify(crossEmbed),
        deps.nowIso()
      );
      if (ctx && typeof ctx.waitUntil === "function" && deps.broadcast) {
        ctx.waitUntil(deps.broadcast(env, targetChannel.id, { type: "message.created", message: crossMsg }));
      }
      delivered.push({ rule_id: rule.id, target_kind: "openaw_space", target_slug: rule.target_slug, target_message_id: crossMsg.id });
    }
  }

  return delivered;
}

export function createCrosslinkRoutes(deps) {
  const {
    json, fail, deny, one, all, run, newId, nowIso, readJson, str,
    can, isSiteAdmin, loadProject, projectBySlug, projectById, audit, emitWorkspaceEvent
  } = deps;

  async function loadAccessibleProject(env, slug, user) {
    const project = await loadProject(env, slug);
    const membership = user ? await deps.membershipOf(env, project.id, user.id) : null;
    if (!can("read", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
      fail(404, "not_found", "Space not found");
    }
    return { project, membership };
  }

  async function listAccessibleLinksForProject(env, project, user) {
    await ensureCrosslinkTables(env);
    const rows = await all(
      env,
      `SELECT l.*, sp.name AS source_name, sp.visibility AS source_visibility,
              tp.name AS target_name, tp.visibility AS target_visibility
         FROM space_cross_links l
         JOIN projects sp ON sp.id = l.source_project_id
         JOIN projects tp ON tp.id = l.target_project_id
        WHERE l.source_project_id = ? OR l.target_project_id = ?
        ORDER BY l.created_at DESC
        LIMIT 100`,
      project.id,
      project.id
    );
    const outgoing = [];
    const incoming = [];
    for (const r of rows) {
      const otherProj = r.source_project_id === project.id
        ? { id: r.target_project_id, visibility: r.target_visibility }
        : { id: r.source_project_id, visibility: r.source_visibility };
      if (!(await canViewProject(env, otherProj, user, deps))) continue;
      const item = serializeCrossLink(r);
      if (r.source_project_id === project.id) outgoing.push(item);
      else incoming.push(item);
    }
    return { outgoing, incoming, links: [...incoming, ...outgoing] };
  }

  async function handleCreateCrossLink({ req, env, user }, rawSlug) {
    if (!user) fail(401, "auth_required", "Sign in to create a cross-link");
    await ensureCrosslinkTables(env);
    const body = await readJson(req);
    const sourceSlug = cleanSlug(rawSlug || body.source_slug);
    if (!sourceSlug) fail(400, "invalid", "source_slug is required");
    const { project: sourceProject, membership: sourceMembership } = await loadAccessibleProject(env, sourceSlug, user);
    const canLinkFromSource = Boolean(
      (sourceMembership && !sourceMembership.banned_at) ||
      (isSiteAdmin && isSiteAdmin(user, env)) ||
      sourceProject.visibility !== "private"
    );
    if (!canLinkFromSource) deny("You don't have access to link from this space");

    const targetSlug = cleanSlug(body.target_slug);
    if (!targetSlug) fail(400, "invalid", "target_slug is required");
    const targetProject = await projectBySlug(env, targetSlug);
    if (!targetProject || !(await canViewProject(env, targetProject, user, deps))) {
      fail(404, "not_found", `Target space s/${targetSlug} not found`);
    }
    if (targetProject.id === sourceProject.id) {
      fail(400, "invalid", "Cannot cross-link a space to itself");
    }

    const sourceKind = String(body.source_kind || "project").trim().toLowerCase();
    if (!VALID_SOURCE_KINDS.has(sourceKind)) {
      fail(400, "invalid", "source_kind must be project, message, or thread");
    }

    let sourceId = String(body.source_id || "").trim();
    let sourceChannelKey = null;
    let sourceTitle = sourceProject.name || sourceProject.slug;
    let sourceExcerpt = String(sourceProject.description || "").slice(0, 280);

    if (sourceKind === "project") {
      sourceId = sourceProject.id;
    } else if (sourceKind === "message") {
      if (!sourceId) fail(400, "invalid", "source_id is required for message cross-links");
      const msgRow = await one(
        env,
        `SELECT m.id, m.body, c.key AS channel_key, c.project_id
           FROM messages m
           JOIN channels c ON c.id = m.channel_id
          WHERE m.id = ? AND m.deleted_at IS NULL`,
        sourceId
      );
      if (!msgRow || msgRow.project_id !== sourceProject.id) {
        fail(404, "not_found", "Message not found in this space");
      }
      sourceChannelKey = msgRow.channel_key || "general";
      sourceTitle = `Message in #${sourceChannelKey}`;
      sourceExcerpt = String(msgRow.body || "").replace(/\s+/g, " ").trim().slice(0, 280);
    } else if (sourceKind === "thread") {
      if (!sourceId) fail(400, "invalid", "source_id is required for thread cross-links");
      const thrRow = await one(
        env,
        `SELECT t.id, t.title, t.body, t.project_id, c.key AS channel_key
           FROM threads t
           JOIN channels c ON c.id = t.channel_id
          WHERE t.id = ? AND t.deleted_at IS NULL`,
        sourceId
      );
      if (!thrRow || thrRow.project_id !== sourceProject.id) {
        fail(404, "not_found", "Thread not found in this space");
      }
      sourceChannelKey = thrRow.channel_key || "updates";
      sourceTitle = String(thrRow.title || "").slice(0, 160);
      sourceExcerpt = String(thrRow.body || "").replace(/\s+/g, " ").trim().slice(0, 280);
    }

    const note = body.note ? str(body.note, 280, { name: "note" }) : "";

    const existing = await one(
      env,
      `SELECT l.*, sp.name AS source_name, tp.name AS target_name
         FROM space_cross_links l
         JOIN projects sp ON sp.id = l.source_project_id
         JOIN projects tp ON tp.id = l.target_project_id
        WHERE l.source_kind = ? AND l.source_id = ? AND l.target_project_id = ?
        LIMIT 1`,
      sourceKind,
      sourceId,
      targetProject.id
    );
    if (existing) {
      return json({ link: serializeCrossLink(existing), existing: true }, 200);
    }

    const id = newId("xlk");
    const now = nowIso();
    await run(
      env,
      `INSERT INTO space_cross_links
        (id, source_project_id, source_slug, source_kind, source_id, source_channel_key,
         source_title, source_excerpt, target_project_id, target_slug, note, created_by, created_by_login, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      sourceProject.id,
      sourceProject.slug,
      sourceKind,
      sourceId,
      sourceChannelKey,
      sourceTitle,
      sourceExcerpt,
      targetProject.id,
      targetProject.slug,
      note,
      user.id,
      user.login || "",
      now
    );

    const created = await one(
      env,
      `SELECT l.*, sp.name AS source_name, tp.name AS target_name
         FROM space_cross_links l
         JOIN projects sp ON sp.id = l.source_project_id
         JOIN projects tp ON tp.id = l.target_project_id
        WHERE l.id = ?`,
      id
    );

    if (emitWorkspaceEvent) {
      await emitWorkspaceEvent(env, {
        projectId: targetProject.id,
        projectSlug: targetProject.slug,
        channel: "chatter",
        eventType: "crosslink.created",
        entityKind: "crosslink",
        entityId: id,
        actor: { id: user.id, login: user.login, name: user.name },
        payload: {
          link_id: id,
          source_slug: sourceProject.slug,
          target_slug: targetProject.slug,
          source_kind: sourceKind,
          source_id: sourceId,
          note
        }
      });
    }
    await audit(env, { projectId: sourceProject.id, actorId: user.id, action: "crosslink.create", target: id });
    return json({ link: serializeCrossLink(created) }, 201);
  }

  async function handleDeleteCrossLink({ env, user }, linkId) {
    if (!user) fail(401, "auth_required", "Sign in to remove a cross-link");
    await ensureCrosslinkTables(env);
    const row = await one(env, "SELECT * FROM space_cross_links WHERE id = ?", linkId);
    if (!row) fail(404, "not_found", "Cross-link not found");

    const srcProj = await projectById(env, row.source_project_id);
    const tgtProj = await projectById(env, row.target_project_id);
    const srcMem = srcProj ? await deps.membershipOf(env, srcProj.id, user.id) : null;
    const tgtMem = tgtProj ? await deps.membershipOf(env, tgtProj.id, user.id) : null;

    const allowed =
      row.created_by === user.id ||
      (isSiteAdmin && isSiteAdmin(user, env)) ||
      (srcProj && can("lead", { user, membership: srcMem, project: srcProj, env })) ||
      (tgtProj && can("lead", { user, membership: tgtMem, project: tgtProj, env }));

    if (!allowed) deny("Only the link creator or a space lead can remove this cross-link");
    await run(env, "DELETE FROM space_cross_links WHERE id = ?", linkId);
    await audit(env, { projectId: row.source_project_id, actorId: user.id, action: "crosslink.delete", target: linkId });
    return json({ ok: true, id: linkId });
  }

  return [
    // ----- Cross-Links -----
    ["GET", /^\/api\/(?:spaces|projects)\/([\w-]+)\/links$/, async ({ env, user }, slug) => {
      const { project } = await loadAccessibleProject(env, slug, user);
      const data = await listAccessibleLinksForProject(env, project, user);
      return json(data);
    }],
    ["POST", /^\/api\/(?:spaces|projects)\/([\w-]+)\/links$/, async (ctx, slug) => {
      return handleCreateCrossLink(ctx, slug);
    }],
    ["DELETE", /^\/api\/(?:spaces|projects)\/([\w-]+)\/links\/([\w-]+)$/, async (ctx, _slug, linkId) => {
      return handleDeleteCrossLink(ctx, linkId);
    }],
    ["GET", /^\/api\/cross-links$/, async ({ env, user, url }) => {
      const slug = cleanSlug(url.searchParams.get("space") || url.searchParams.get("project"));
      if (!slug) fail(400, "invalid", "Query parameter ?space=<slug> is required");
      const { project } = await loadAccessibleProject(env, slug, user);
      const data = await listAccessibleLinksForProject(env, project, user);
      return json(data);
    }],
    ["POST", /^\/api\/cross-links$/, async (ctx) => {
      return handleCreateCrossLink(ctx, null);
    }],
    ["DELETE", /^\/api\/cross-links\/([\w-]+)$/, async (ctx, linkId) => {
      return handleDeleteCrossLink(ctx, linkId);
    }],

    // ----- Tagalong Town Venue Binding -----
    ["GET", /^\/api\/(?:spaces|projects)\/([\w-]+)\/town-venue$/, async ({ env, user }, slug) => {
      const { project, membership } = await loadAccessibleProject(env, slug, user);
      await ensureCrosslinkTables(env);
      const row = await one(env, "SELECT * FROM project_town_links WHERE project_id = ?", project.id);
      const canManage = Boolean(user && (can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env))));
      return json({ venue: serializeTownVenue(row), can_manage: canManage });
    }],
    ["PUT", /^\/api\/(?:spaces|projects)\/([\w-]+)\/town-venue$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "auth_required", "Sign in to bind a Tagalong Town venue");
      const { project, membership } = await loadAccessibleProject(env, slug, user);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Only space leads can bind a Tagalong Town venue");
      }
      await ensureCrosslinkTables(env);
      const body = await readJson(req);
      const rawVenueId = cleanVenueId(body.town_venue_id);
      if (!rawVenueId || rawVenueId.length < 2) {
        fail(400, "invalid", "town_venue_id is required (2-64 alphanumeric/hyphen chars)");
      }
      const townFetch = (deps && deps.fetchFn) || (env && env.__TOWN_FETCH) || fetch;
      const liveInfo = await fetchLiveTownVenue(env, rawVenueId, townFetch);
      const venueId = liveInfo.town_venue_id || rawVenueId;
      const venueName = body.venue_name
        ? str(body.venue_name, 100, { name: "venue_name" })
        : (liveInfo.live && liveInfo.venue_name ? liveInfo.venue_name : venueId);
      const district = body.district
        ? str(body.district, 80, { name: "district" })
        : (liveInfo.live && liveInfo.district ? liveInfo.district : "Town Square");
      const venueUrl = cleanSafeHttpsUrl(body.venue_url, liveInfo.venue_url || endpointJumpUrl("town_venue", venueId));
      const rawAuto = body.auto_sync_crosstalk !== undefined ? body.auto_sync_crosstalk : body.auto_sync_chatter;
      const autoSync = rawAuto === false ? 0 : 1;
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_town_links
          (project_id, town_venue_id, venue_name, district, venue_url, auto_sync_chatter, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           town_venue_id = excluded.town_venue_id,
           venue_name = excluded.venue_name,
           district = excluded.district,
           venue_url = excluded.venue_url,
           auto_sync_chatter = excluded.auto_sync_chatter,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        venueId,
        venueName,
        district,
        venueUrl,
        autoSync,
        user.login || user.id,
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_town_links WHERE project_id = ?", project.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "town_venue.bind", target: venueId });
      return json({ venue: serializeTownVenue(saved), live_lookup: liveInfo });
    }],
    ["DELETE", /^\/api\/(?:spaces|projects)\/([\w-]+)\/town-venue$/, async ({ env, user }, slug) => {
      if (!user) fail(401, "auth_required", "Sign in to unlink a Tagalong Town venue");
      const { project, membership } = await loadAccessibleProject(env, slug, user);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Only space leads can unlink a Tagalong Town venue");
      }
      await ensureCrosslinkTables(env);
      await run(env, "DELETE FROM project_town_links WHERE project_id = ?", project.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "town_venue.unbind", target: project.slug });
      return json({ ok: true });
    }],

    // ----- Cross-Pollination Auto-Sync Rules (openAW Space, Aither Space, Tagalong Town) -----
    ["GET", /^\/api\/(?:spaces|projects)\/([\w-]+)\/sync-rules$/, async ({ env, user }, slug) => {
      const { project, membership } = await loadAccessibleProject(env, slug, user);
      await ensureCrosslinkTables(env);
      const rows = await all(
        env,
        `SELECT r.*, sp.name AS source_name, sp.visibility AS source_visibility,
                tp.name AS target_name, tp.visibility AS target_visibility
           FROM space_sync_rules r
           LEFT JOIN projects sp ON sp.id = r.source_project_id
           LEFT JOIN projects tp ON tp.id = r.target_project_id
          WHERE r.source_project_id = ? OR r.target_project_id = ?
          ORDER BY r.created_at DESC`,
        project.id,
        project.id
      );
      const outbound = [];
      const inbound = [];
      for (const r of rows) {
        const isOut = r.source_project_id === project.id;
        const otherKind = isOut ? (r.target_kind || "openaw_space") : (r.source_kind || "openaw_space");
        if (otherKind === "openaw_space") {
          const otherProj = isOut
            ? { id: r.target_project_id, visibility: r.target_visibility }
            : { id: r.source_project_id, visibility: r.source_visibility };
          if (otherProj.visibility && !(await canViewProject(env, otherProj, user, deps))) continue;
        }
        const item = serializeSyncRule(r);
        if (isOut) outbound.push(item);
        else inbound.push(item);
      }
      const canManage = Boolean(user && (can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env))));
      return json({ outbound, inbound, rules: [...outbound, ...inbound], can_manage: canManage });
    }],

    ["POST", /^\/api\/(?:spaces|projects)\/([\w-]+)\/sync-rules$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "auth_required", "Sign in to configure sync rules");
      const { project, membership } = await loadAccessibleProject(env, slug, user);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Only space leads can configure auto-sync rules");
      }
      await ensureCrosslinkTables(env);
      const body = await readJson(req);
      const direction = String(body.direction || "outbound").toLowerCase() === "inbound" ? "inbound" : "outbound";

      const rawPeerKind = direction === "inbound"
        ? (body.source_kind || body.peer_kind || "openaw_space")
        : (body.target_kind || body.peer_kind || "openaw_space");
      const peerKind = String(rawPeerKind).trim().toLowerCase();
      if (!VALID_ENDPOINT_KINDS.has(peerKind)) {
        fail(400, "invalid", "source_kind/target_kind must be openaw_space, aither_space, or town_venue");
      }

      let peerId = "";
      let peerSlug = "";
      let aitherHandle = "";
      let townVenueId = "";

      if (peerKind === "openaw_space") {
        peerSlug = cleanSlug(direction === "inbound" ? (body.source_slug || body.peer_slug) : (body.target_slug || body.peer_slug));
        if (!peerSlug) fail(400, "invalid", direction === "inbound" ? "source_slug is required" : "target_slug is required");
        const peerProject = await projectBySlug(env, peerSlug);
        if (!peerProject || !(await canViewProject(env, peerProject, user, deps))) {
          fail(404, "not_found", `Space s/${peerSlug} not found`);
        }
        if (peerProject.id === project.id) {
          fail(400, "invalid", "Cannot create an auto-sync rule from a space to itself");
        }
        peerId = peerProject.id;
        peerSlug = peerProject.slug;
      } else if (peerKind === "aither_space") {
        aitherHandle = cleanHandle(body.aither_space_handle || body.target_slug || body.source_slug || body.peer_slug);
        if (!aitherHandle || aitherHandle.length < 2) {
          fail(400, "invalid", "aither_space_handle is required for aither_space endpoints");
        }
        peerId = `aither_space:${aitherHandle}`;
        peerSlug = aitherHandle;
      } else if (peerKind === "town_venue") {
        townVenueId = cleanVenueId(body.town_venue_id || body.target_slug || body.source_slug || body.peer_slug);
        if (!townVenueId || townVenueId.length < 2) {
          fail(400, "invalid", "town_venue_id is required for town_venue endpoints");
        }
        peerId = `town_venue:${townVenueId}`;
        peerSlug = townVenueId;
      }

      const sourceProjectId = direction === "inbound" ? peerId : project.id;
      const sourceSlug = direction === "inbound" ? peerSlug : project.slug;
      const sourceKind = direction === "inbound" ? peerKind : "openaw_space";
      const targetProjectId = direction === "inbound" ? project.id : peerId;
      const targetSlug = direction === "inbound" ? project.slug : peerSlug;
      const targetKind = direction === "inbound" ? "openaw_space" : peerKind;

      const filterMode = String(body.filter_mode || "updates").trim().toLowerCase();
      if (!VALID_FILTER_MODES.has(filterMode)) {
        fail(400, "invalid", "filter_mode must be all, updates, releases, or keyword");
      }
      const keywordTag = filterMode === "keyword" ? cleanKeyword(body.keyword_tag) : cleanKeyword(body.keyword_tag || "");
      if (filterMode === "keyword" && !keywordTag) {
        fail(400, "invalid", "keyword_tag is required when filter_mode is keyword");
      }
      const defaultChannel = targetKind === "town_venue" ? "town-chatter" : (targetKind === "aither_space" ? "guestbook" : "general");
      const targetChannelKey = cleanChannelKey(body.target_channel_key || defaultChannel, defaultChannel);
      const enabled = body.enabled === false ? 0 : 1;

      const id = newId("syr");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO space_sync_rules
          (id, source_project_id, source_slug, source_kind, target_project_id, target_slug, target_kind,
           target_channel_key, filter_mode, keyword_tag, aither_space_handle, town_venue_id,
           enabled, created_by, created_by_login, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        sourceProjectId,
        sourceSlug,
        sourceKind,
        targetProjectId,
        targetSlug,
        targetKind,
        targetChannelKey,
        filterMode,
        keywordTag,
        aitherHandle,
        townVenueId,
        enabled,
        user.id,
        user.login || "",
        now,
        now
      );

      const created = await one(
        env,
        `SELECT r.*, sp.name AS source_name, tp.name AS target_name
           FROM space_sync_rules r
           LEFT JOIN projects sp ON sp.id = r.source_project_id
           LEFT JOIN projects tp ON tp.id = r.target_project_id
          WHERE r.id = ?`,
        id
      );
      await audit(env, { projectId: project.id, actorId: user.id, action: "sync_rule.create", target: id });
      return json({ rule: serializeSyncRule(created) }, 201);
    }],

    ["PATCH", /^\/api\/(?:spaces|projects)\/([\w-]+)\/sync-rules\/([\w-]+)$/, async ({ req, env, user }, slug, ruleId) => {
      if (!user) fail(401, "auth_required", "Sign in to update sync rules");
      const { project, membership } = await loadAccessibleProject(env, slug, user);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Only space leads can update auto-sync rules");
      }
      await ensureCrosslinkTables(env);
      const existing = await one(
        env,
        "SELECT * FROM space_sync_rules WHERE id = ? AND (source_project_id = ? OR target_project_id = ?)",
        ruleId,
        project.id,
        project.id
      );
      if (!existing) fail(404, "not_found", "Sync rule not found");

      const body = await readJson(req);
      const sets = [];
      const args = [];

      if (body.enabled !== undefined) {
        sets.push("enabled = ?");
        args.push(body.enabled ? 1 : 0);
      }
      let nextMode = existing.filter_mode;
      if (body.filter_mode !== undefined) {
        nextMode = String(body.filter_mode || "").trim().toLowerCase();
        if (!VALID_FILTER_MODES.has(nextMode)) fail(400, "invalid", "filter_mode must be all, updates, releases, or keyword");
        sets.push("filter_mode = ?");
        args.push(nextMode);
      }
      if (body.keyword_tag !== undefined) {
        const kw = cleanKeyword(body.keyword_tag);
        if (nextMode === "keyword" && !kw) fail(400, "invalid", "keyword_tag is required when filter_mode is keyword");
        sets.push("keyword_tag = ?");
        args.push(kw);
      } else if (nextMode === "keyword" && !existing.keyword_tag) {
        fail(400, "invalid", "keyword_tag is required when filter_mode is keyword");
      }
      if (body.target_channel_key !== undefined) {
        sets.push("target_channel_key = ?");
        args.push(cleanChannelKey(body.target_channel_key));
      }

      if (!sets.length) fail(400, "invalid", "Nothing to update");
      sets.push("updated_at = ?");
      args.push(nowIso(), ruleId);

      await run(env, `UPDATE space_sync_rules SET ${sets.join(", ")} WHERE id = ?`, ...args);
      const updated = await one(
        env,
        `SELECT r.*, sp.name AS source_name, tp.name AS target_name
           FROM space_sync_rules r
           LEFT JOIN projects sp ON sp.id = r.source_project_id
           LEFT JOIN projects tp ON tp.id = r.target_project_id
          WHERE r.id = ?`,
        ruleId
      );
      await audit(env, { projectId: project.id, actorId: user.id, action: "sync_rule.update", target: ruleId });
      return json({ rule: serializeSyncRule(updated) });
    }],

    ["DELETE", /^\/api\/(?:spaces|projects)\/([\w-]+)\/sync-rules\/([\w-]+)$/, async ({ env, user }, slug, ruleId) => {
      if (!user) fail(401, "auth_required", "Sign in to delete sync rules");
      const { project, membership } = await loadAccessibleProject(env, slug, user);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Only space leads can delete auto-sync rules");
      }
      await ensureCrosslinkTables(env);
      const existing = await one(
        env,
        "SELECT * FROM space_sync_rules WHERE id = ? AND (source_project_id = ? OR target_project_id = ?)",
        ruleId,
        project.id,
        project.id
      );
      if (!existing) fail(404, "not_found", "Sync rule not found");
      await run(env, "DELETE FROM space_sync_rules WHERE id = ?", ruleId);
      await audit(env, { projectId: project.id, actorId: user.id, action: "sync_rule.delete", target: ruleId });
      return json({ ok: true, id: ruleId });
    }],

    // ----- Aionyn Platform Anchors -----
    ["GET", /^\/api\/crosstalk\/anchors$/, async () => {
      return json({ anchors: AIONYN_PLATFORM_ANCHORS });
    }],

    // ----- Signed Inbound Crosstalk Ingest (Aither Spaces & Tagalong Town) -----
    ["POST", /^\/api\/crosstalk\/ingest$/, async ({ req, env }) => {
      const secret = String((env && env.CROSSTALK_INGEST_SECRET) || "").trim();
      if (!secret) {
        fail(401, "ingest_not_configured", "Crosstalk ingest secret is not configured");
      }
      const rawBody = await req.text();
      const sigHeader = req.headers.get("x-crosstalk-signature") || req.headers.get("x-openaw-signature") || "";
      const authHeader = req.headers.get("authorization") || "";
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
      const bearerToken = bearerMatch ? bearerMatch[1].trim() : "";

      if (!sigHeader && !bearerToken) {
        fail(401, "auth_required", "Missing X-Crosstalk-Signature or Bearer token");
      }
      let authed = false;
      if (sigHeader) {
        authed = await verifyCrosstalkSignature(secret, rawBody, sigHeader);
      } else if (bearerToken) {
        authed = timingSafeEqualStr(secret, bearerToken);
      }
      if (!authed) {
        fail(403, "invalid_signature", "Invalid Crosstalk ingest signature or token");
      }

      let body = null;
      try { body = JSON.parse(rawBody || "{}"); } catch {
        fail(400, "invalid_json", "Request body must be valid JSON");
      }
      if (!body || typeof body !== "object") {
        fail(400, "invalid", "JSON object payload required");
      }

      const sourceKind = String(body.source_kind || body.source_endpoint_kind || "").trim().toLowerCase();
      if (sourceKind !== "aither_space" && sourceKind !== "town_venue") {
        fail(400, "invalid", "source_kind must be aither_space or town_venue");
      }
      const sourceRef = sourceKind === "aither_space"
        ? cleanHandle(body.aither_space_handle || body.source_ref || body.source_slug)
        : cleanVenueId(body.town_venue_id || body.source_ref || body.source_slug);
      if (!sourceRef || sourceRef.length < 2) {
        fail(400, "invalid", sourceKind === "aither_space" ? "aither_space_handle/source_ref is required" : "town_venue_id/source_ref is required");
      }

      const targetSlug = cleanSlug(body.target_slug || body.target_space);
      if (!targetSlug) fail(400, "invalid", "target_slug is required");
      const targetProject = await projectBySlug(env, targetSlug);
      if (!targetProject) fail(404, "not_found", `Target space s/${targetSlug} not found`);

      const originEventId = String(body.origin_event_id || body.origin_message_id || body.event_id || "").trim().slice(0, 128);
      if (!originEventId) fail(400, "invalid", "origin_event_id is required");

      // Hard loop guard #1: drop anything already synced (sync_hop >= 1)
      const incomingHop = Number(body.sync_hop || 0);
      if (incomingHop >= 1) {
        return json({ ok: true, skipped: true, reason: "sync_hop_limit", origin_event_id: originEventId }, 200);
      }

      await ensureCrosslinkTables(env);

      // Find matching inbound rule if present, else deterministic inbound rule key
      const matchingRule = await one(
        env,
        `SELECT id FROM space_sync_rules
          WHERE target_project_id = ? AND source_kind = ? AND source_slug = ? AND enabled = 1
          ORDER BY created_at DESC LIMIT 1`,
        targetProject.id,
        sourceKind,
        sourceRef
      );
      const ruleId = String(body.rule_id || (matchingRule && matchingRule.id) || `inb:${sourceKind}:${sourceRef}:${targetProject.id}`).slice(0, 128);

      // Hard loop guard #2 & #3: deduplicate by (rule_id, origin_message_id) or prior target delivery
      const dup = await one(
        env,
        "SELECT id FROM space_sync_deliveries WHERE (rule_id = ? AND origin_message_id = ?) OR target_message_id = ? LIMIT 1",
        ruleId,
        originEventId,
        originEventId
      );
      if (dup) {
        return json({ ok: true, duplicate: true, delivery_id: dup.id, origin_event_id: originEventId }, 200);
      }

      const deliveryId = newId("sdel");
      const targetMsgId = `inb_${deliveryId}`;
      const title = String(body.title || "").trim().slice(0, 180);
      const excerpt = String(body.excerpt || body.body || title || "").replace(/\s+/g, " ").trim().slice(0, 280);
      const authorLogin = String(body.author_login || body.author || sourceRef).trim().slice(0, 64);
      const channelKey = cleanChannelKey(body.channel_key || body.target_channel_key || (sourceKind === "town_venue" ? "town-chatter" : "guestbook"), "crosstalk");
      const jumpUrl = cleanSafeHttpsUrl(body.jump_url, endpointJumpUrl(sourceKind, sourceRef));
      const payload = {
        type: "crosspost",
        origin_message_id: originEventId,
        origin_event_id: originEventId,
        sync_hop: 1,
        rule_id: ruleId,
        filter_mode: "inbound",
        source_endpoint_kind: sourceKind,
        target_endpoint_kind: "openaw_space",
        source_slug: sourceRef,
        source_name: body.source_name ? String(body.source_name).trim().slice(0, 100) : (sourceKind === "aither_space" ? `@${sourceRef}` : `Town: ${sourceRef}`),
        source_channel_key: channelKey,
        source_kind: String(body.entity_kind || "event").slice(0, 32),
        source_id: originEventId,
        source_title: title,
        author_login: authorLogin,
        excerpt,
        jump_url: jumpUrl
      };

      await run(
        env,
        `INSERT OR IGNORE INTO space_sync_deliveries
          (id, rule_id, origin_message_id, source_project_id, source_slug, source_kind, source_endpoint_kind,
           target_project_id, target_slug, target_endpoint_kind, target_channel_key, target_message_id, sync_hop,
           payload_json, delivery_status, http_status, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        deliveryId,
        ruleId,
        originEventId,
        `${sourceKind}:${sourceRef}`,
        sourceRef,
        payload.source_kind,
        sourceKind,
        targetProject.id,
        targetProject.slug,
        "openaw_space",
        channelKey,
        targetMsgId,
        1,
        JSON.stringify(payload),
        "delivered",
        200,
        nowIso()
      );

      if (emitWorkspaceEvent) {
        await emitWorkspaceEvent(env, {
          projectId: targetProject.id,
          projectSlug: targetProject.slug,
          channel: "crosstalk",
          eventType: "crosstalk.ingested",
          entityKind: sourceKind,
          entityId: deliveryId,
          actor: { id: `${sourceKind}:${sourceRef}`, login: authorLogin, name: payload.source_name },
          payload
        });
      }

      return json({
        ok: true,
        delivery_id: deliveryId,
        target_slug: targetProject.slug,
        source_kind: sourceKind,
        source_ref: sourceRef,
        origin_event_id: originEventId,
        sync_hop: 1
      }, 201);
    }],

    // ----- Crosstalk ("Around openAW") Aggregator (/crosstalk primary + /chatter alias) -----
    ["GET", /^\/api\/(?:spaces|projects)\/([\w-]+)\/(?:crosstalk|chatter)$/, async ({ env, user, url }, slug) => {
      const { project } = await loadAccessibleProject(env, slug, user);
      await ensureCrosslinkTables(env);
      const filter = String(url.searchParams.get("filter") || "all").toLowerCase();
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));

      const items = [];
      const seenKeys = new Set();

      // 1. Explicitly cross-linked messages, threads, and projects targeting this space
      const linkRows = await all(
        env,
        `SELECT l.*, sp.name AS source_name, sp.visibility AS source_visibility
           FROM space_cross_links l
           JOIN projects sp ON sp.id = l.source_project_id
          WHERE l.target_project_id = ?
          ORDER BY l.created_at DESC
          LIMIT 50`,
        project.id
      );
      let linksCount = 0;
      for (const r of linkRows) {
        if (!(await canViewProject(env, { id: r.source_project_id, visibility: r.source_visibility }, user, deps))) continue;
        linksCount++;
        seenKeys.add(`link:${r.id}`);
        items.push({
          id: r.id,
          kind: "cross_link",
          endpoint_kind: "openaw_space",
          created_at: r.created_at,
          source_slug: r.source_slug,
          source_name: r.source_name || r.source_slug,
          source_channel_key: r.source_channel_key || (r.source_kind === "project" ? "updates" : "general"),
          entity_kind: r.source_kind,
          entity_id: r.source_id,
          author_login: r.created_by_login || "member",
          title: r.source_title || `s/${r.source_slug}`,
          excerpt: r.source_excerpt || "",
          note: r.note || "",
          jump_url: endpointJumpUrl("openaw_space", r.source_slug)
        });
      }

      // 2. Auto-synced cross-pollination deliveries (inbound from other spaces, OR outbound to Aither Space / Tagalong Town)
      const syncRows = await all(
        env,
        `SELECT d.*, sp.name AS source_name, sp.visibility AS source_visibility,
                m.body AS target_body, m.embed AS target_embed, u.login AS author_login
           FROM space_sync_deliveries d
           LEFT JOIN projects sp ON sp.id = d.source_project_id
           LEFT JOIN messages m ON m.id = d.target_message_id AND m.deleted_at IS NULL
           LEFT JOIN users u ON u.id = m.author_id
          WHERE d.target_project_id = ?
             OR (d.source_project_id = ? AND d.target_endpoint_kind IN ('aither_space', 'town_venue'))
          ORDER BY d.created_at DESC
          LIMIT 50`,
        project.id,
        project.id
      );
      let syncedCount = 0;
      for (const r of syncRows) {
        const srcEp = VALID_ENDPOINT_KINDS.has(r.source_endpoint_kind) ? r.source_endpoint_kind : "openaw_space";
        const tgtEp = VALID_ENDPOINT_KINDS.has(r.target_endpoint_kind) ? r.target_endpoint_kind : "openaw_space";
        if (srcEp === "openaw_space" && r.source_project_id !== project.id) {
          if (!(await canViewProject(env, { id: r.source_project_id, visibility: r.source_visibility }, user, deps))) continue;
        }
        let parsedEmbed = null;
        try { parsedEmbed = r.target_embed ? JSON.parse(r.target_embed) : (r.payload_json ? JSON.parse(r.payload_json) : null); } catch {}
        syncedCount++;
        seenKeys.add(`origin:${r.origin_message_id}`);
        const isOutboundExternal = r.source_project_id === project.id && (tgtEp === "aither_space" || tgtEp === "town_venue");
        const epKind = isOutboundExternal ? tgtEp : srcEp;
        const epRef = isOutboundExternal ? r.target_slug : r.source_slug;
        items.push({
          id: r.id,
          kind: "auto_sync",
          endpoint_kind: epKind,
          direction: isOutboundExternal ? "outbound" : "inbound",
          created_at: r.created_at,
          source_slug: epRef,
          source_name: isOutboundExternal
            ? (tgtEp === "aither_space" ? `@${r.target_slug}` : `Town: ${r.target_slug}`)
            : (r.source_name || r.source_slug),
          source_channel_key: (parsedEmbed && parsedEmbed.source_channel_key) || r.target_channel_key || "general",
          target_channel_key: r.target_channel_key || "general",
          entity_kind: r.source_kind || "message",
          entity_id: r.origin_message_id,
          target_message_id: r.target_message_id,
          author_login: (parsedEmbed && parsedEmbed.author_login) || r.author_login || "member",
          title: (parsedEmbed && parsedEmbed.source_title) || (isOutboundExternal
            ? `Synced to ${tgtEp === "aither_space" ? `@${r.target_slug}` : `Tagalong Town (${r.target_slug})`}`
            : `Synced from ${srcEp === "aither_space" ? `@${r.source_slug}` : srcEp === "town_venue" ? `Tagalong Town (${r.source_slug})` : `s/${r.source_slug}`}`),
          excerpt: (parsedEmbed && parsedEmbed.excerpt) || String(r.target_body || "").slice(0, 280),
          note: parsedEmbed && parsedEmbed.filter_mode ? `Auto-sync (${parsedEmbed.filter_mode})` : "Auto-sync",
          delivery_status: r.delivery_status || "delivered",
          http_status: Number(r.http_status || 0),
          jump_url: (parsedEmbed && parsedEmbed.jump_url) || endpointJumpUrl(epKind, epRef)
        });
      }

      // 3. Mentions of s/<this-slug> in messages & threads across OTHER accessible spaces
      const likePattern = `%s/${project.slug.toLowerCase()}%`;
      const mentionMsgs = await all(
        env,
        `SELECT m.id, m.body, m.embed, m.created_at, u.login AS author_login,
                c.key AS channel_key, p.id AS project_id, p.slug AS source_slug,
                p.name AS source_name, p.visibility AS source_visibility
           FROM messages m
           JOIN channels c ON c.id = m.channel_id
           JOIN projects p ON p.id = c.project_id
           JOIN users u ON u.id = m.author_id
          WHERE m.deleted_at IS NULL
            AND p.id != ?
            AND lower(m.body) LIKE ?
          ORDER BY m.created_at DESC
          LIMIT 40`,
        project.id,
        likePattern
      );
      const mentionThreads = await all(
        env,
        `SELECT t.id, t.title, t.body, t.created_at, u.login AS author_login,
                c.key AS channel_key, p.id AS project_id, p.slug AS source_slug,
                p.name AS source_name, p.visibility AS source_visibility
           FROM threads t
           JOIN channels c ON c.id = t.channel_id
           JOIN projects p ON p.id = t.project_id
           LEFT JOIN users u ON u.id = t.author_id
          WHERE t.deleted_at IS NULL
            AND p.id != ?
            AND (lower(t.title) LIKE ? OR lower(t.body) LIKE ?)
          ORDER BY t.created_at DESC
          LIMIT 30`,
        project.id,
        likePattern,
        likePattern
      );

      let mentionsCount = 0;
      for (const m of mentionMsgs) {
        if (seenKeys.has(`origin:${m.id}`)) continue;
        let parsedEmbed = null;
        try { parsedEmbed = m.embed ? JSON.parse(m.embed) : null; } catch {}
        if (parsedEmbed && parsedEmbed.type === "crosspost") continue;
        if (!mentionsSpaceSlug(m.body, project.slug)) continue;
        if (!(await canViewProject(env, { id: m.project_id, visibility: m.source_visibility }, user, deps))) continue;
        mentionsCount++;
        items.push({
          id: `mnt_${m.id}`,
          kind: "mention",
          endpoint_kind: "openaw_space",
          created_at: m.created_at,
          source_slug: m.source_slug,
          source_name: m.source_name || m.source_slug,
          source_channel_key: m.channel_key || "general",
          entity_kind: "message",
          entity_id: m.id,
          author_login: m.author_login || "member",
          title: `Mentioned s/${project.slug} in #${m.channel_key || "general"}`,
          excerpt: String(m.body || "").replace(/\s+/g, " ").trim().slice(0, 280),
          note: "",
          jump_url: endpointJumpUrl("openaw_space", m.source_slug)
        });
      }

      for (const t of mentionThreads) {
        if (seenKeys.has(`origin:${t.id}`)) continue;
        if (!mentionsSpaceSlug(`${t.title || ""} ${t.body || ""}`, project.slug)) continue;
        if (!(await canViewProject(env, { id: t.project_id, visibility: t.source_visibility }, user, deps))) continue;
        mentionsCount++;
        items.push({
          id: `mnt_${t.id}`,
          kind: "mention",
          endpoint_kind: "openaw_space",
          created_at: t.created_at,
          source_slug: t.source_slug,
          source_name: t.source_name || t.source_slug,
          source_channel_key: t.channel_key || "updates",
          entity_kind: "thread",
          entity_id: t.id,
          author_login: t.author_login || "member",
          title: t.title || `Mentioned s/${project.slug}`,
          excerpt: String(t.body || "").replace(/\s+/g, " ").trim().slice(0, 280),
          note: "",
          jump_url: endpointJumpUrl("openaw_space", t.source_slug)
        });
      }

      // Include bound Tagalong Town venue metadata for the Chatter header
      const townVenueRow = await one(env, "SELECT * FROM project_town_links WHERE project_id = ?", project.id);

      items.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));

      const filtered = filter === "all"
        ? items
        : items.filter((it) => {
            if (filter === "links" || filter === "cross_link") return it.kind === "cross_link";
            if (filter === "mentions" || filter === "mention") return it.kind === "mention";
            if (filter === "synced" || filter === "auto_sync") return it.kind === "auto_sync";
            if (filter === "aither_space" || filter === "town_venue") return it.endpoint_kind === filter;
            return true;
          });

      return json({
        space: project.slug,
        town_venue: serializeTownVenue(townVenueRow),
        counts: {
          total: linksCount + mentionsCount + syncedCount,
          links: linksCount,
          mentions: mentionsCount,
          synced: syncedCount
        },
        items: filtered.slice(0, limit)
      });
    }],

    // ----- Aither Surface Bindings (Hearth, Classroom / Academy, Aitherium Workspace <-> openAW) -----
    ["GET", /^\/api\/surfaces\/links$/, async ({ env, user, url }) => {
      if (!user) fail(401, "auth_required", "Sign in to view linked openAW spaces");
      await ensureCrosslinkTables(env);
      const rawKind = String(url.searchParams.get("surface_kind") || "").trim().toLowerCase();
      const rawSurfaceId = cleanSurfaceId(url.searchParams.get("surface_id") || "");
      const rawSpaceSlug = cleanSlug(url.searchParams.get("space") || url.searchParams.get("project") || "");
      if (rawKind && !VALID_SURFACE_KINDS.has(rawKind)) {
        fail(400, "invalid", "surface_kind must be hearth, classroom, aither_workspace, or aither_space");
      }

      const where = [];
      const args = [];
      if (rawKind) {
        where.push("b.surface_kind = ?");
        args.push(rawKind);
      }
      if (rawSurfaceId) {
        where.push("b.surface_id = ?");
        args.push(rawSurfaceId);
      }
      if (rawSpaceSlug) {
        where.push("b.project_slug = ?");
        args.push(rawSpaceSlug);
      }
      const sql = `SELECT b.*, p.name AS project_name, p.visibility AS project_visibility
                     FROM surface_bindings b
                     JOIN projects p ON p.id = b.project_id
                    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
                    ORDER BY b.updated_at DESC
                    LIMIT 100`;
      const rows = await all(env, sql, ...args);
      const links = [];
      for (const r of rows) {
        const accessible = await canViewProject(env, { id: r.project_id, visibility: r.project_visibility }, user, deps);
        if (!accessible) continue;
        links.push(serializeSurfaceBinding(r));
      }

      const myRows = await all(
        env,
        `SELECT p.id, p.slug, p.name, p.visibility, m.role
           FROM projects p
           JOIN memberships m ON m.project_id = p.id
          WHERE m.user_id = ? AND m.banned_at IS NULL
          ORDER BY p.position ASC, p.created_at DESC
          LIMIT 50`,
        user.id
      );
      const mySpaces = myRows.map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        visibility: p.visibility,
        role: p.role,
        url: `https://www.openaw.org/s/${encodeURIComponent(p.slug)}`
      }));

      return json({
        links,
        my_spaces: mySpaces,
        anchors: AIONYN_PLATFORM_ANCHORS
      });
    }],

    ["GET", /^\/api\/(?:spaces|projects)\/([\w-]+)\/surfaces$/, async ({ env, user }, slug) => {
      const { project, membership } = await loadAccessibleProject(env, slug, user);
      await ensureCrosslinkTables(env);
      const rows = await all(
        env,
        `SELECT b.*, p.name AS project_name, p.visibility AS project_visibility
           FROM surface_bindings b
           JOIN projects p ON p.id = b.project_id
          WHERE b.project_id = ?
          ORDER BY b.updated_at DESC`,
        project.id
      );
      const canManage = Boolean(user && (can("lead", { user, membership, project }) || (isSiteAdmin && isSiteAdmin(user, env))));
      return json({
        space: project.slug,
        can_manage: canManage,
        surfaces: rows.map(serializeSurfaceBinding)
      });
    }],

    ["PUT", /^\/api\/surfaces\/link$/, async ({ req, env, user }) => {
      if (!user) fail(401, "auth_required", "Sign in to link a surface to openAW");
      await ensureCrosslinkTables(env);
      const body = await readJson(req);

      const surfaceKind = String(body.surface_kind || "").trim().toLowerCase();
      if (!VALID_SURFACE_KINDS.has(surfaceKind)) {
        fail(400, "invalid", "surface_kind must be hearth, classroom, aither_workspace, or aither_space");
      }
      const surfaceId = cleanSurfaceId(body.surface_id);
      if (!surfaceId || surfaceId.length < 2) {
        fail(400, "invalid", "surface_id is required (2-80 chars)");
      }
      const spaceSlug = cleanSlug(body.space_slug || body.project_slug || body.slug);
      if (!spaceSlug) fail(400, "invalid", "space_slug is required");

      const { project, membership } = await loadAccessibleProject(env, spaceSlug, user);
      if (!can("lead", { user, membership, project }) && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Only space leads or owners can bind a Hearth, Classroom, or Workspace");
      }

      // Family privacy guardrail: a Hearth can ONLY bind to a private openAW space.
      if (surfaceKind === "hearth" && project.visibility !== "private") {
        fail(400, "hearth_requires_private", "Hearths can only link to private openAW spaces to protect family data");
      }

      const surfaceName = body.surface_name
        ? str(body.surface_name, 100, { name: "surface_name" })
        : surfaceId;
      const surfaceUrl = cleanSafeHttpsUrl(body.surface_url, defaultSurfaceUrl(surfaceKind, surfaceId));
      const syncEnabled = body.sync_enabled === false ? 0 : 1;
      const rawDir = String(body.sync_direction || "bidirectional").trim().toLowerCase();
      const syncDirection = VALID_SYNC_DIRECTIONS.has(rawDir) ? rawDir : "bidirectional";
      const targetChannelKey = cleanChannelKey(body.target_channel_key || "general", "general");
      const now = nowIso();
      const existing = await one(
        env,
        "SELECT id FROM surface_bindings WHERE project_id = ? AND surface_kind = ? AND surface_id = ?",
        project.id,
        surfaceKind,
        surfaceId
      );
      const id = (existing && existing.id) || newId("sfb");
      await run(
        env,
        `INSERT INTO surface_bindings
          (id, project_id, project_slug, surface_kind, surface_id, surface_name, surface_url,
           visibility_policy, sync_enabled, sync_direction, target_channel_key,
           created_by, created_by_login, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id, surface_kind, surface_id) DO UPDATE SET
           surface_name = excluded.surface_name,
           surface_url = excluded.surface_url,
           visibility_policy = excluded.visibility_policy,
           sync_enabled = excluded.sync_enabled,
           sync_direction = excluded.sync_direction,
           target_channel_key = excluded.target_channel_key,
           updated_at = excluded.updated_at`,
        id,
        project.id,
        project.slug,
        surfaceKind,
        surfaceId,
        surfaceName,
        surfaceUrl,
        project.visibility || "private",
        syncEnabled,
        syncDirection,
        targetChannelKey,
        user.id,
        user.login || "",
        now,
        now
      );

      const saved = await one(
        env,
        `SELECT b.*, p.name AS project_name, p.visibility AS project_visibility
           FROM surface_bindings b
           JOIN projects p ON p.id = b.project_id
          WHERE b.id = ?`,
        id
      );
      await audit(env, { projectId: project.id, actorId: user.id, action: "surface.link", target: `${surfaceKind}:${surfaceId}` });
      return json({ link: serializeSurfaceBinding(saved), created: !existing }, existing ? 200 : 201);
    }],

    ["POST", /^\/api\/surfaces\/create-and-link$/, async ({ req, env, user }) => {
      if (!user) fail(401, "auth_required", "Sign in to create and link an openAW space");
      if (deps.requireAccountAge) deps.requireAccountAge(env, user);
      await ensureCrosslinkTables(env);
      const body = await readJson(req);

      const surfaceKind = String(body.surface_kind || "").trim().toLowerCase();
      if (!VALID_SURFACE_KINDS.has(surfaceKind)) {
        fail(400, "invalid", "surface_kind must be hearth, classroom, aither_workspace, or aither_space");
      }
      const surfaceId = cleanSurfaceId(body.surface_id);
      if (!surfaceId || surfaceId.length < 2) {
        fail(400, "invalid", "surface_id is required (2-80 chars)");
      }
      const name = str(body.name || body.surface_name, 60, { min: 2, name: "name" });
      const rawSlug = body.slug ? str(body.slug, 48, { min: 2, name: "slug" }) : name;
      const slug = deps.slugify ? deps.slugify(rawSlug).slice(0, 48) : cleanSlug(rawSlug).slice(0, 48);
      if (!slug || slug.length < 2 || (deps.RESERVED_PROJECT_SLUGS && deps.RESERVED_PROJECT_SLUGS.has(slug))) {
        fail(400, "invalid", "Choose a different space slug");
      }
      if (await projectBySlug(env, slug)) {
        fail(409, "exists", `An openAW space s/${slug} already exists — use Link Existing instead`);
      }

      const requestedVis = body.visibility === undefined ? "private" : String(body.visibility).trim().toLowerCase();
      if (deps.VALID_VISIBILITIES && !deps.VALID_VISIBILITIES.has(requestedVis)) {
        fail(400, "invalid", "visibility must be private, unlisted, or public");
      }
      if (surfaceKind === "hearth" && requestedVis !== "private") {
        fail(400, "hearth_requires_private", "Hearth spaces must be private and cannot be listed publicly");
      }
      const visibility = surfaceKind === "hearth" ? "private" : requestedVis;
      const groupKind = surfaceKind === "hearth" ? "family" : (surfaceKind === "classroom" ? "community" : "community");
      const joinPolicy = visibility === "private" ? "invite" : "open";
      const description = typeof body.description === "string" && body.description.trim()
        ? str(body.description, 400, { name: "description" })
        : `Linked ${surfaceKind.replace("_", " ")} space for ${name}.`;

      const owned = await one(env, "SELECT COUNT(*) AS n FROM memberships WHERE user_id = ? AND role = 'owner' AND banned_at IS NULL", user.id);
      if (owned && Number(owned.n) >= 25) fail(400, "limit", "You can own at most 25 spaces");

      if (deps.ensureProjectWorldMetaTable) {
        await deps.ensureProjectWorldMetaTable(env);
      }
      const info = deps.getProjectSchemaInfo
        ? await deps.getProjectSchemaInfo(env)
        : { cols: new Set(), notNullNoDef: [], allowsPrivate: true, privateValue: "private", invitePolicy: "invite" };
      const dbJoinPolicy = joinPolicy === "open" ? "open" : info.invitePolicy;
      const dbVisibility = visibility === "private" ? info.privateValue : visibility;
      const pos = await one(env, "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM projects");
      const projectId = newId("prj");
      const now = nowIso();
      const colMap = {
        id: projectId,
        slug,
        name,
        description,
        repo_full_name: null,
        is_hub: 0,
        visibility: dbVisibility,
        join_policy: dbJoinPolicy,
        discussion_policy: "members",
        group_kind: groupKind,
        position: (pos && pos.p) || 1
      };
      for (const reqCol of info.notNullNoDef) {
        if (!(reqCol in colMap)) {
          if (reqCol.endsWith("_at")) colMap[reqCol] = now;
          else if (reqCol.includes("min_") || reqCol.includes("count") || reqCol.includes("pos")) colMap[reqCol] = 1;
          else colMap[reqCol] = "";
        }
      }
      const insertCols = Object.keys(colMap).filter((c) => info.cols.size === 0 || info.cols.has(c));
      const placeholders = insertCols.map(() => "?").join(",");
      const insertVals = insertCols.map((c) => colMap[c]);

      await env.DB.batch([
        env.DB.prepare(`INSERT INTO projects (${insertCols.join(", ")}) VALUES (${placeholders})`).bind(...insertVals),
        env.DB.prepare("INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,'owner',?)").bind(projectId, user.id, now)
      ]);
      if (!info.allowsPrivate && visibility === "private" && deps.ensurePrivateOverridesTable) {
        await deps.ensurePrivateOverridesTable(env);
        await run(env, "INSERT OR REPLACE INTO project_privacy (project_id, visibility, updated_at) VALUES (?,?,?)", projectId, "private", now);
      }
      if (groupKind !== "community" && deps.upsertWorldMeta) {
        await deps.upsertWorldMeta(env, projectId, { group_kind: groupKind, world_link: null });
      }
      if (deps.seedProjectChannels) {
        await deps.seedProjectChannels(env, projectId, { visibility, repo: null });
      }

      const bindingId = newId("sfb");
      const surfaceName = body.surface_name ? str(body.surface_name, 100, { name: "surface_name" }) : name;
      const surfaceUrl = cleanSafeHttpsUrl(body.surface_url, defaultSurfaceUrl(surfaceKind, surfaceId));
      const rawDir = String(body.sync_direction || "bidirectional").trim().toLowerCase();
      const syncDirection = VALID_SYNC_DIRECTIONS.has(rawDir) ? rawDir : "bidirectional";
      const targetChannelKey = cleanChannelKey(body.target_channel_key || "general", "general");
      await run(
        env,
        `INSERT INTO surface_bindings
          (id, project_id, project_slug, surface_kind, surface_id, surface_name, surface_url,
           visibility_policy, sync_enabled, sync_direction, target_channel_key,
           created_by, created_by_login, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        bindingId,
        projectId,
        slug,
        surfaceKind,
        surfaceId,
        surfaceName,
        surfaceUrl,
        visibility,
        body.sync_enabled === false ? 0 : 1,
        syncDirection,
        targetChannelKey,
        user.id,
        user.login || "",
        now,
        now
      );

      const saved = await one(
        env,
        `SELECT b.*, p.name AS project_name, p.visibility AS project_visibility
           FROM surface_bindings b
           JOIN projects p ON p.id = b.project_id
          WHERE b.id = ?`,
        bindingId
      );
      await audit(env, { projectId, actorId: user.id, action: "surface.create_and_link", target: `${surfaceKind}:${surfaceId}` });
      return json({
        project: { id: projectId, slug, name, visibility, group_kind: groupKind, url: `https://www.openaw.org/s/${encodeURIComponent(slug)}` },
        link: serializeSurfaceBinding(saved)
      }, 201);
    }],

    ["DELETE", /^\/api\/surfaces\/links\/([\w-]+)$/, async ({ env, user }, bindingId) => {
      if (!user) fail(401, "auth_required", "Sign in to unlink a surface");
      await ensureCrosslinkTables(env);
      const row = await one(env, "SELECT * FROM surface_bindings WHERE id = ?", bindingId);
      if (!row) fail(404, "not_found", "Surface binding not found");
      const proj = await projectById(env, row.project_id);
      const mem = proj ? await deps.membershipOf(env, proj.id, user.id) : null;
      const allowed =
        row.created_by === user.id ||
        (isSiteAdmin && isSiteAdmin(user, env)) ||
        (proj && can("lead", { user, membership: mem, project: proj, env }));
      if (!allowed) deny("Only the binding creator or a space lead can unlink this surface");
      await run(env, "DELETE FROM surface_bindings WHERE id = ?", bindingId);
      await audit(env, { projectId: row.project_id, actorId: user.id, action: "surface.unlink", target: bindingId });
      return json({ ok: true, id: bindingId });
    }],

    ["POST", /^\/api\/surfaces\/links\/([\w-]+)\/sync$/, async ({ req, env, user }, bindingId) => {
      if (!user) fail(401, "auth_required", "Sign in to sync a surface");
      await ensureCrosslinkTables(env);
      const row = await one(
        env,
        `SELECT b.*, p.name AS project_name, p.visibility AS project_visibility
           FROM surface_bindings b
           JOIN projects p ON p.id = b.project_id
          WHERE b.id = ?`,
        bindingId
      );
      if (!row) fail(404, "not_found", "Surface binding not found");
      const project = await projectById(env, row.project_id);
      if (!project || !(await canViewProject(env, project, user, deps))) {
        fail(404, "not_found", "Linked openAW space not accessible");
      }
      const membership = await deps.membershipOf(env, project.id, user.id);
      if (!membership && !(isSiteAdmin && isSiteAdmin(user, env))) {
        deny("Join the linked openAW space before syncing updates");
      }
      if (!row.sync_enabled) {
        fail(409, "sync_disabled", "Sync is paused for this binding");
      }

      const body = await readJson(req);
      const title = body.title ? str(body.title, 180, { name: "title" }) : `${row.surface_name || row.surface_id} sync`;
      const summary = body.summary || body.body
        ? str(body.summary || body.body, 1200, { name: "summary" })
        : `Synced snapshot from ${row.surface_kind.replace("_", " ")} (${row.surface_name || row.surface_id}).`;
      const channelKey = cleanChannelKey(body.channel_key || row.target_channel_key || "general", "general");

      let targetChannel = deps.channelByKey ? await deps.channelByKey(env, project.id, channelKey) : null;
      if (!targetChannel && channelKey !== "general" && deps.channelByKey) {
        targetChannel = await deps.channelByKey(env, project.id, "general");
      }
      if (!targetChannel) {
        targetChannel = await one(
          env,
          "SELECT * FROM channels WHERE project_id = ? AND type IN ('text','info') ORDER BY position ASC LIMIT 1",
          project.id
        );
      }
      if (!targetChannel) fail(404, "no_channel", "Linked openAW space has no writable text channel");

      const badge = row.surface_kind === "hearth"
        ? "Hearth"
        : (row.surface_kind === "classroom"
          ? "Aither Academy"
          : (row.surface_kind === "aither_space" ? "Aither Space" : "Aither Workspace"));
      const msgBody = `[${badge} · ${row.surface_name || row.surface_id}] **${title}**\n\n${summary}`;
      const originEventId = String(body.origin_event_id || newId("sev")).slice(0, 128);
      const embed = {
        type: "crosspost",
        sync_hop: 1,
        origin_message_id: originEventId,
        surface_binding_id: row.id,
        surface_kind: row.surface_kind,
        surface_id: row.surface_id,
        surface_name: row.surface_name || row.surface_id,
        jump_url: cleanSafeHttpsUrl(body.jump_url, row.surface_url || defaultSurfaceUrl(row.surface_kind, row.surface_id)),
        title
      };

      const msg = await deps.insertMessage(env, {
        channel: targetChannel,
        userId: user.id,
        body: msgBody,
        embed
      });
      const now = nowIso();
      await run(
        env,
        "UPDATE surface_bindings SET last_synced_at = ?, last_sync_summary = ?, updated_at = ? WHERE id = ?",
        now,
        title.slice(0, 180),
        now,
        row.id
      );

      if (deps.broadcast && msg) {
        await deps.broadcast(env, targetChannel.id, {
          type: "message.created",
          message: msg
        });
      }
      if (emitWorkspaceEvent) {
        await emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: targetChannel.key,
          eventType: "surface.synced",
          entityKind: row.surface_kind,
          entityId: row.id,
          actor: { id: user.id, login: user.login, name: user.name },
          payload: embed
        });
      }

      const updated = await one(
        env,
        `SELECT b.*, p.name AS project_name, p.visibility AS project_visibility
           FROM surface_bindings b
           JOIN projects p ON p.id = b.project_id
          WHERE b.id = ?`,
        row.id
      );
      await audit(env, { projectId: project.id, actorId: user.id, action: "surface.sync", target: row.id });
      return json({
        ok: true,
        message_id: msg.id,
        channel: targetChannel.key,
        space: project.slug,
        link: serializeSurfaceBinding(updated)
      }, 201);
    }]
  ];
}

export const CROSSLINK_OPENAPI_PATHS = {
  "/api/spaces/{slug}/links": {
    get: { summary: "List incoming and outgoing cross-links for a space" },
    post: { summary: "Create a cross-link from a space, message, or thread to another space" }
  },
  "/api/spaces/{slug}/links/{id}": {
    delete: { summary: "Remove a cross-link" }
  },
  "/api/spaces/{slug}/town-venue": {
    get: { summary: "Get the bound Tagalong Town venue for a space" },
    put: { summary: "Bind or update a Tagalong Town venue for a space with live venue lookup (space leads)" },
    delete: { summary: "Unbind the Tagalong Town venue from a space (space leads)" }
  },
  "/api/spaces/{slug}/sync-rules": {
    get: { summary: "List Crosstalk auto-sync rules for a space (openAW Spaces, Aither Spaces, Tagalong Town)" },
    post: { summary: "Create a directional Crosstalk auto-sync rule (space leads)" }
  },
  "/api/spaces/{slug}/sync-rules/{id}": {
    patch: { summary: "Update or toggle a Crosstalk auto-sync rule (space leads)" },
    delete: { summary: "Delete a Crosstalk auto-sync rule (space leads)" }
  },
  "/api/spaces/{slug}/crosstalk": {
    get: { summary: "Aggregate cross-links, s/<slug> mentions, and auto-synced posts across openAW Spaces, Aither Spaces, and Tagalong Town" }
  },
  "/api/spaces/{slug}/chatter": {
    get: { summary: "Backward-compatible alias for /api/spaces/{slug}/crosstalk" }
  },
  "/api/crosstalk/ingest": {
    post: { summary: "Signed inbound Crosstalk ingest from Aither Spaces or Tagalong Town venues (HMAC-SHA256 or Bearer)" }
  },
  "/api/crosstalk/anchors": {
    get: { summary: "List canonical Aionyn Platform Anchors for Crosstalk & Sync quick-pick presets" }
  },
  "/api/surfaces/links": {
    get: { summary: "List Hearth, Classroom/Academy, and Aitherium Workspace bindings to openAW spaces" }
  },
  "/api/surfaces/link": {
    put: { summary: "Link or update an existing openAW space bound to a Hearth, Classroom, or Aitherium Workspace" }
  },
  "/api/surfaces/create-and-link": {
    post: { summary: "Create a new openAW space (private-enforced for Hearths) and bind it to a Hearth, Classroom, or Workspace" }
  },
  "/api/surfaces/links/{id}": {
    delete: { summary: "Unlink a Hearth, Classroom, or Aitherium Workspace from an openAW space" }
  },
  "/api/surfaces/links/{id}/sync": {
    post: { summary: "Push a structured update or study snapshot from a bound Hearth, Classroom, or Workspace into openAW" }
  },
  "/api/spaces/{slug}/surfaces": {
    get: { summary: "List Aither Hearths, Classrooms, and Workspaces bound to an openAW space" }
  }
};

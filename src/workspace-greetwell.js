// src/workspace-greetwell.js — Sovereign Greetwell (OccupySaaS Intercom-compatible Support & Help Center)
// Standalone D1-backed shared inbox, customer contacts/tags, widget config, Help Center & hardened live_proxy.
//
// Security invariants (mandatory):
//   - Enforce 401 authentication + private-Space 404 isolation + 403 member/lead RBAC strictly BEFORE any live_proxy fetch.
//   - Full SSRF blocklist: HTTPS-only, no embedded credentials, blocks loopback, RFC1918, link-local,
//     CGNAT (100.64.0.0/10), 0.0.0.0/8, ::1, fc00::/7, fe80::/10, ALL ::ffff:* IPv4-mapped IPv6,
//     metadata.google.internal, metadata.goog, instance-data, localhost, *.local, *.internal, integer/hex IPv4.
//   - live_proxy passes redirect: "manual", fails closed with 502 on 3xx, hard 2 MiB upstream response cap.
//   - API tokens sealed with AES-256-GCM; bindings never expose raw secrets.
//   - Strictly additive per-statement env.DB.prepare(stmt).run() DDL (NEVER env.DB.exec()).

const greetwellTablesReady = new WeakSet();

export const GREETWELL_MAX_UPSTREAM_BYTES = 2 * 1024 * 1024;
export const GREETWELL_MODES = Object.freeze(["sovereign_d1", "live_proxy", "hybrid"]);
export const GREETWELL_STATUSES = Object.freeze(["open", "snoozed", "closed"]);
export const GREETWELL_PRIORITIES = Object.freeze(["low", "normal", "high", "urgent"]);

const MODE_SET = new Set(GREETWELL_MODES);
const STATUS_SET = new Set(GREETWELL_STATUSES);
const PRIORITY_SET = new Set(GREETWELL_PRIORITIES);
const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "metadata",
  "0.0.0.0",
  "0"
]);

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

async function deriveSealKey(env) {
  const seed = String(
    (env && (env.GREETWELL_SEAL_KEY || env.SESSION_SECRET || env.AITHER_BUSINESS_SYNC_SECRET)) ||
      "openaw-greetwell-seal-v1"
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`greetwell-seal:${seed}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function sealSecret(env, raw) {
  const key = await deriveSealKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(String(raw)));
  return `aes256gcm:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ct))}`;
}

async function unsealSecret(env, sealed) {
  const s = String(sealed || "");
  if (!s.startsWith("aes256gcm:")) return null;
  const parts = s.split(":");
  if (parts.length !== 3) return null;
  try {
    const key = await deriveSealKey(env);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(parts[1]) }, key, base64ToBytes(parts[2]));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

function secretHint(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  return s.length <= 6 ? "••••" : `${s.slice(0, 3)}…${s.slice(-3)}`;
}

export function validateGreetwellUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return { ok: false, error: "URL is required." };
  let u;
  try { u = new URL(s); } catch { return { ok: false, error: "Invalid URL." }; }
  if (u.protocol !== "https:") return { ok: false, error: "Only HTTPS URLs are permitted." };
  if (u.username || u.password) return { ok: false, error: "Embedded credentials are not allowed." };
  let h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  if (!h || BLOCKED_HOSTS.has(h) || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".metadata.goog")) {
    return { ok: false, error: "Host is blocked by SSRF policy." };
  }
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) {
    return { ok: false, error: "Numeric IP literals are blocked." };
  }
  if (h.includes(":")) {
    if (h === "::" || h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("::ffff:") || h.startsWith("0:0:0:0:0:ffff:")) {
      return { ok: false, error: "Private or IPv4-mapped IPv6 addresses are blocked." };
    }
  }
  const m4 = /^(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)$/i.exec(h);
  if (m4) {
    const o = [m4[1], m4[2], m4[3], m4[4]].map((x) => (/^0x/i.test(x) ? parseInt(x, 16) : Number(x)));
    if (o.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return { ok: false, error: "Invalid IPv4 literal." };
    const [a, b] = o;
    if (
      a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    ) {
      return { ok: false, error: "Private/reserved IPv4 addresses are blocked." };
    }
  }
  return { ok: true, url: u.origin + u.pathname.replace(/\/+$/, "") };
}

async function fetchLiveGreetwell(env, binding, path, { method = "GET", body = undefined } = {}) {
  const check = validateGreetwellUrl(binding && binding.greetwell_url);
  if (!check.ok) {
    return { ok: false, status: 502, error: check.error };
  }
  const token = binding && binding.api_token_enc ? await unsealSecret(env, binding.api_token_enc) : null;
  const headers = { accept: "application/json", "user-agent": "openaw-greetwell-proxy/1.0" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const target = `${check.url}${path.startsWith("/") ? path : `/${path}`}`;
  const res = await fetch(target, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual"
  });
  if (res.status >= 300 && res.status < 400) {
    return { ok: false, status: 502, error: "Upstream redirect blocked by SSRF policy." };
  }
  const cl = Number(res.headers.get("content-length") || 0);
  if (cl > GREETWELL_MAX_UPSTREAM_BYTES) {
    return { ok: false, status: 502, error: "Upstream response exceeded 2 MiB limit." };
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > GREETWELL_MAX_UPSTREAM_BYTES) {
    return { ok: false, status: 502, error: "Upstream response exceeded 2 MiB limit." };
  }
  const text = new TextDecoder().decode(buf);
  let data = null;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 1024) }; }
  return { ok: res.ok, status: res.status, data };
}

const GREETWELL_DDL = [
  `CREATE TABLE IF NOT EXISTS project_greetwell_bindings (
    project_id TEXT PRIMARY KEY,
    mode TEXT NOT NULL DEFAULT 'sovereign_d1',
    greetwell_url TEXT NOT NULL DEFAULT '',
    api_token_enc TEXT NOT NULL DEFAULT '',
    api_token_hint TEXT NOT NULL DEFAULT '',
    widget_title TEXT NOT NULL DEFAULT 'Support Chat',
    widget_welcome TEXT NOT NULL DEFAULT 'Ask us anything — powered by Greetwell & openAW.',
    widget_accent TEXT NOT NULL DEFAULT '#38BDF8',
    allowed_origins_json TEXT NOT NULL DEFAULT '[]',
    auto_escalate_servidora INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE TABLE IF NOT EXISTS project_greetwell_contacts (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    external_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer',
    company TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    attributes_json TEXT NOT NULL DEFAULT '{}',
    last_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_greetwell_contact_email
    ON project_greetwell_contacts (project_id, lower(email))`,
  `CREATE TABLE IF NOT EXISTS project_greetwell_conversations (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    number TEXT NOT NULL,
    contact_id TEXT NOT NULL DEFAULT '',
    contact_name TEXT NOT NULL DEFAULT '',
    contact_email TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    priority TEXT NOT NULL DEFAULT 'normal',
    assignee_login TEXT NOT NULL DEFAULT '',
    channel TEXT NOT NULL DEFAULT 'widget',
    tags_json TEXT NOT NULL DEFAULT '[]',
    linked_servidora_number TEXT NOT NULL DEFAULT '',
    linked_gidora_key TEXT NOT NULL DEFAULT '',
    unread_count INTEGER NOT NULL DEFAULT 1,
    last_message_preview TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, number)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_greetwell_conv_proj
    ON project_greetwell_conversations (project_id, status, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS project_greetwell_messages (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    author_type TEXT NOT NULL DEFAULT 'agent',
    author_name TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    is_note INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_greetwell_msg_conv
    ON project_greetwell_messages (project_id, conversation_id, created_at ASC)`,
  `CREATE TABLE IF NOT EXISTS project_greetwell_articles (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    body_md TEXT NOT NULL DEFAULT '',
    collection TEXT NOT NULL DEFAULT 'Getting Started',
    status TEXT NOT NULL DEFAULT 'published',
    linked_sophidora_number TEXT NOT NULL DEFAULT '',
    view_count INTEGER NOT NULL DEFAULT 0,
    helpful_yes INTEGER NOT NULL DEFAULT 0,
    author_login TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, slug)
  )`
];

export async function ensureGreetwellTables(env) {
  if (!env || !env.DB) return;
  if (greetwellTablesReady.has(env.DB)) return;
  for (const stmt of GREETWELL_DDL) {
    await env.DB.prepare(stmt).run();
  }
  greetwellTablesReady.add(env.DB);
}

function safeJson(raw, fallback) {
  try {
    const v = JSON.parse(raw || "");
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}

function formatBinding(row) {
  if (!row) {
    return {
      mode: "sovereign_d1",
      greetwell_url: "",
      has_api_token: false,
      api_token_hint: "",
      widget_title: "Support Chat",
      widget_welcome: "Ask us anything — powered by Greetwell & openAW.",
      widget_accent: "#38BDF8",
      allowed_origins: [],
      auto_escalate_servidora: true,
      updated_by: "",
      updated_at: null
    };
  }
  return {
    mode: row.mode || "sovereign_d1",
    greetwell_url: row.greetwell_url || "",
    has_api_token: Boolean(row.api_token_enc),
    api_token_hint: row.api_token_hint || "",
    widget_title: row.widget_title || "Support Chat",
    widget_welcome: row.widget_welcome || "",
    widget_accent: row.widget_accent || "#38BDF8",
    allowed_origins: safeJson(row.allowed_origins_json, []),
    auto_escalate_servidora: Number(row.auto_escalate_servidora) !== 0,
    updated_by: row.updated_by || "",
    updated_at: row.updated_at || null
  };
}

function formatConversation(r) {
  return {
    id: r.id,
    number: r.number,
    contact_id: r.contact_id || "",
    contact_name: r.contact_name || "",
    customer_name: r.contact_name || "",
    contact_email: r.contact_email || "",
    customer_email: r.contact_email || "",
    subject: r.subject,
    status: r.status,
    priority: r.priority,
    assignee_login: r.assignee_login || "",
    assignee: r.assignee_login || "",
    channel: r.channel || "widget",
    tags: safeJson(r.tags_json, []),
    linked_servidora_number: r.linked_servidora_number || "",
    linked_gidora_key: r.linked_gidora_key || "",
    unread_count: Number(r.unread_count || 0),
    last_message_preview: r.last_message_preview || "",
    last_message: r.last_message_preview || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function formatArticle(r) {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    summary: r.summary || "",
    body_md: r.body_md || "",
    collection: r.collection || "Getting Started",
    category: r.collection || "Getting Started",
    status: r.status || "published",
    linked_sophidora_number: r.linked_sophidora_number || "",
    view_count: Number(r.view_count || 0),
    views: Number(r.view_count || 0),
    helpful_yes: Number(r.helpful_yes || 0),
    author_login: r.author_login || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function formatContact(r) {
  return {
    id: r.id,
    external_id: r.external_id || "",
    name: r.name,
    email: r.email,
    role: r.role || "customer",
    company: r.company || "",
    tags: safeJson(r.tags_json, []),
    attributes: safeJson(r.attributes_json, {}),
    last_seen_at: r.last_seen_at,
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function sanitizeSlug(raw) {
  const s = String(raw || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  return s || "article";
}

async function readJsonBody(req, fail) {
  const text = await req.text();
  if (new TextEncoder().encode(text).byteLength > 64 * 1024) {
    fail(413, "payload_too_large", "Request body exceeds 64 KiB.");
  }
  if (!text.trim()) return {};
  try {
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) fail(400, "invalid_json", "Expected JSON object.");
    return obj;
  } catch (e) {
    if (e && e.status) throw e;
    fail(400, "invalid_json", "Malformed JSON body.");
  }
}

export async function seedGreetwellDemo(env, deps, { project, actorLogin = "admin", now: nowArg } = {}) {
  const { one, run, newId, nowIso } = deps;
  const now = nowArg || (typeof nowIso === "function" ? nowIso() : new Date().toISOString());
  await ensureGreetwellTables(env);
  const slug = String((project && project.slug) || "").toLowerCase();
  const isOcc = slug === "occupysaas";
  const org = isOcc ? "OccupySaaS Collective" : (slug === "aitherium" ? "Aitherium Platform" : (project.name || slug));
  const counts = { greetwell_contacts: 0, greetwell_conversations: 0, greetwell_articles: 0 };

  const contacts = isOcc
    ? [
        { name: "Elena Vance", email: "elena@occupysaas.org", company: "OccupySaaS Maintainers", tags: ["maintainer", "clean-room"] },
        { name: "Marcus Chen", email: "marcus@community-ops.org", company: "Open Community Ops", tags: ["self-host", "greetwell"] }
      ]
    : [
        { name: "Aria Lin", email: "aria@aitherium.com", company: "Aitherium Platform", tags: ["platform", "fleet"] },
        { name: "Noah Rivera", email: "noah@openaw.org", company: "openAW Community", tags: ["workspace", "mobile"] }
      ];

  const contactIds = [];
  for (const c of contacts) {
    let ex = await one(env, "SELECT id FROM project_greetwell_contacts WHERE project_id = ? AND lower(email) = lower(?)", project.id, c.email);
    if (!ex) {
      const cid = newId("gwc");
      await run(
        env,
        `INSERT INTO project_greetwell_contacts (id, project_id, name, email, role, company, tags_json, attributes_json, last_seen_at, created_at, updated_at)
         VALUES (?,?,?,?,'customer',?,?, '{}',?,?,?)`,
        cid, project.id, c.name, c.email, c.company, JSON.stringify(c.tags), now, now, now
      );
      ex = { id: cid };
      counts.greetwell_contacts += 1;
    }
    contactIds.push({ id: ex.id, ...c });
  }

  const convs = isOcc
    ? [
        {
          number: "GW-3001",
          subject: "Embeddable Greetwell widget CORS setup for self-hosted docs",
          status: "open",
          priority: "high",
          channel: "widget",
          tags: ["widget", "self-host"],
          linked_servidora_number: "INC0003001",
          linked_gidora_key: "OCC-101",
          preview: "Confirmed strict origin allowlist works cleanly with ZeroAuthy session handoff."
        },
        {
          number: "GW-3002",
          subject: "Help Center sync between Greetwell H1 and Sophidora KB",
          status: "open",
          priority: "normal",
          channel: "email",
          tags: ["help-center", "sophidora"],
          linked_servidora_number: "INC0003002",
          linked_gidora_key: "",
          preview: "Articles in Getting Started now cross-link to KB0003001."
        }
      ]
    : [
        {
          number: "GW-2001",
          subject: "Mobile workspace drawer & 60-Second Morning Brief onboarding",
          status: "open",
          priority: "high",
          channel: "widget",
          tags: ["mobile", "onboarding"],
          linked_servidora_number: "INC0002001",
          linked_gidora_key: "AIT-401",
          preview: "User confirmed 390px mobile tabs and Morning Brief receipts work cleanly."
        },
        {
          number: "GW-2002",
          subject: "How to download a portable .aither-agent.json file to Aither Android",
          status: "open",
          priority: "normal",
          channel: "widget",
          tags: ["agent-portal", "android"],
          linked_servidora_number: "INC0002002",
          linked_gidora_key: "",
          preview: "Shared the in-chat agent creator walkthrough, /docs/agents schema docs, and v1.9.44 pack link."
        }
      ];

  for (let i = 0; i < convs.length; i++) {
    const cv = convs[i];
    const ex = await one(env, "SELECT id FROM project_greetwell_conversations WHERE project_id = ? AND number = ?", project.id, cv.number);
    if (!ex) {
      const cid = newId("gwv");
      const contact = contactIds[i % contactIds.length];
      await run(
        env,
        `INSERT INTO project_greetwell_conversations
          (id, project_id, number, contact_id, contact_name, contact_email, subject, status, priority,
           assignee_login, channel, tags_json, linked_servidora_number, linked_gidora_key,
           unread_count, last_message_preview, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`,
        cid, project.id, cv.number, contact.id, contact.name, contact.email, cv.subject, cv.status, cv.priority,
        actorLogin, cv.channel, JSON.stringify(cv.tags), cv.linked_servidora_number, cv.linked_gidora_key,
        cv.preview, now, now
      );
      await run(
        env,
        `INSERT INTO project_greetwell_messages (id, project_id, conversation_id, author_type, author_name, body, is_note, created_at)
         VALUES (?,?,?,'customer',?,?,0,?)`,
        newId("gwm"), project.id, cid, contact.name, cv.preview, now
      );
      counts.greetwell_conversations += 1;
    }
  }

  const articles = isOcc
    ? [
        {
          slug: "greetwell-widget-quickstart",
          title: `Installing the ${org} Greetwell Website Widget`,
          summary: "Drop-in privacy-first support chat widget with strict origin allowlist and ZeroAuthy SSO.",
          body_md: "# Greetwell Widget Quickstart\n\nConfigure your allowed origins in Workspace Settings and copy the lightweight embed snippet.",
          collection: "Getting Started",
          linked_sophidora_number: "KB0003001"
        },
        {
          slug: "escalating-conversations-to-servidora",
          title: "Escalating Support Conversations to Servidora & Gidora",
          summary: "Turn customer support threads into tracked ITSM incidents or engineering issues in 1 click.",
          body_md: "# Seamless Escalation\n\nLink any Greetwell conversation directly to a Servidora `INC` number or Gidora issue key.",
          collection: "Workflows",
          linked_sophidora_number: "KB0003002"
        }
      ]
    : [
        {
          slug: "getting-started-with-your-personal-agent",
          title: `${org}: Create & Download Your Personal Agent in 60 Seconds`,
          summary: "Step-by-step guide to picking a starter blueprint, testing your Morning Brief, and downloading to Android or Desktop.",
          body_md: "# Getting Started\n\nStart in the main openAW chat (`/?create-agent=1`) to create and test your personal agent live, or read `/docs/agents` for the portable `.aither-agent.json` blueprint schema.",
          collection: "Getting Started",
          linked_sophidora_number: "KB0002001"
        },
        {
          slug: "sovereign-support-inbox-guide",
          title: "Running Your Sovereign Customer Inbox with Greetwell",
          summary: "Shared team inbox, customer segments, internal notes, and 1-click Servidora ticket links.",
          body_md: "# Sovereign Customer Support\n\nEvery conversation stays inside your workspace D1 or self-hosted Greetwell server.",
          collection: "Support Ops",
          linked_sophidora_number: "KB0002002"
        }
      ];

  for (const a of articles) {
    const ex = await one(env, "SELECT id FROM project_greetwell_articles WHERE project_id = ? AND slug = ?", project.id, a.slug);
    if (!ex) {
      await run(
        env,
        `INSERT INTO project_greetwell_articles
          (id, project_id, slug, title, summary, body_md, collection, status, linked_sophidora_number, view_count, helpful_yes, author_login, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,'published',?,18,5,?,?,?)`,
        newId("gwa"), project.id, a.slug, a.title, a.summary, a.body_md, a.collection, a.linked_sophidora_number, actorLogin, now, now
      );
      counts.greetwell_articles += 1;
    }
  }
  return counts;
}

export function createGreetwellRoutes(deps) {
  const { one, all, run, json, fail, deny, newId, nowIso, loadProject, membershipOf, can, isSiteAdmin } = deps;

  async function requireRead(env, user, slug) {
    const project = await loadProject(env, slug);
    const membership = user ? await membershipOf(env, project.id, user.id) : null;
    if (!can("read", { user, membership, project })) fail(404, "not_found", "Workspace not found.");
    return { project, membership };
  }

  async function requireMember(env, user, slug) {
    if (!user || !user.id) fail(401, "auth_required", "Sign in to access Greetwell inbox actions.");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    if (!can("read", { user, membership, project })) fail(404, "not_found", "Workspace not found.");
    const siteAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
    if (!siteAdmin && (!membership || membership.banned_at)) {
      deny("Workspace membership required for Greetwell actions.");
    }
    return { project, membership, isLead: siteAdmin || ["owner", "lead"].includes(membership && membership.role) };
  }

  async function requireLead(env, user, slug) {
    const ctx = await requireMember(env, user, slug);
    if (!ctx.isLead) deny("Workspace lead/owner role required to configure Greetwell.");
    return ctx;
  }

  return [
    ["GET", /^\/api\/projects\/([\w-]+)\/greetwell\/binding$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const row = await one(env, "SELECT * FROM project_greetwell_bindings WHERE project_id = ?", project.id);
      return json({ ok: true, workspace: project.slug, binding: formatBinding(row) });
    }],

    ["PUT", /^\/api\/projects\/([\w-]+)\/greetwell\/binding$/, async ({ req, env, user }, slug) => {
      const { project } = await requireLead(env, user, slug);
      await ensureGreetwellTables(env);
      const body = await readJsonBody(req, fail);
      const mode = String(body.mode || "sovereign_d1").trim().toLowerCase();
      if (!MODE_SET.has(mode)) fail(400, "invalid_mode", "Mode must be sovereign_d1, live_proxy, or hybrid.");

      let cleanUrl = "";
      if (body.greetwell_url) {
        const chk = validateGreetwellUrl(body.greetwell_url);
        if (!chk.ok) fail(400, "invalid_url", chk.error);
        cleanUrl = chk.url;
      } else if (mode === "live_proxy") {
        fail(400, "invalid_url", "HTTPS greetwell_url is required for live_proxy mode.");
      }

      const prev = await one(env, "SELECT * FROM project_greetwell_bindings WHERE project_id = ?", project.id);
      let apiEnc = (prev && prev.api_token_enc) || "";
      let apiHint = (prev && prev.api_token_hint) || "";
      if (typeof body.api_token === "string" && body.api_token.length > 0) {
        if (/[\r\n\x00-\x1f\x7f]/.test(body.api_token) || body.api_token.trim().length > 2048) {
          fail(400, "invalid_token", "API token must not contain control characters and must be <= 2048 chars.");
        }
        const cleanTok = body.api_token.trim();
        if (cleanTok) {
          apiEnc = await sealSecret(env, cleanTok);
          apiHint = secretHint(cleanTok);
        }
      }
      const widgetTitle = String(body.widget_title || (prev && prev.widget_title) || "Support Chat").trim().slice(0, 80);
      const widgetWelcome = String(body.widget_welcome || (prev && prev.widget_welcome) || "Ask us anything.").trim().slice(0, 240);
      const widgetAccent = /^#[0-9a-fA-F]{6}$/.test(String(body.widget_accent || "")) ? String(body.widget_accent) : ((prev && prev.widget_accent) || "#38BDF8");
      const allowedOrigins = Array.isArray(body.allowed_origins)
        ? body.allowed_origins.map((o) => String(o || "").trim()).filter((o) => /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(o)).slice(0, 20)
        : safeJson(prev && prev.allowed_origins_json, []);
      const autoEsc = body.auto_escalate_servidora === undefined ? 1 : (body.auto_escalate_servidora ? 1 : 0);
      const now = nowIso();

      await run(
        env,
        `INSERT INTO project_greetwell_bindings
          (project_id, mode, greetwell_url, api_token_enc, api_token_hint, widget_title, widget_welcome,
           widget_accent, allowed_origins_json, auto_escalate_servidora, updated_by, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           mode=excluded.mode, greetwell_url=excluded.greetwell_url, api_token_enc=excluded.api_token_enc,
           api_token_hint=excluded.api_token_hint, widget_title=excluded.widget_title, widget_welcome=excluded.widget_welcome,
           widget_accent=excluded.widget_accent, allowed_origins_json=excluded.allowed_origins_json,
           auto_escalate_servidora=excluded.auto_escalate_servidora, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
        project.id, mode, cleanUrl, apiEnc, apiHint, widgetTitle, widgetWelcome, widgetAccent,
        JSON.stringify(allowedOrigins), autoEsc, user.login || user.id, now
      );
      const saved = await one(env, "SELECT * FROM project_greetwell_bindings WHERE project_id = ?", project.id);
      return json({ ok: true, workspace: project.slug, binding: formatBinding(saved) });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/greetwell\/widget$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureGreetwellTables(env);
      const b = formatBinding(await one(env, "SELECT * FROM project_greetwell_bindings WHERE project_id = ?", project.id));
      return json({
        ok: true,
        workspace: project.slug,
        widget: {
          title: b.widget_title,
          welcome: b.widget_welcome,
          accent: b.widget_accent,
          allowed_origins: b.allowed_origins,
          help_center_url: `/api/projects/${project.slug}/greetwell/help-center`
        }
      });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/greetwell\/summary$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const bRow = await one(env, "SELECT * FROM project_greetwell_bindings WHERE project_id = ?", project.id);
      const openCt = await one(env, "SELECT COUNT(*) AS ct FROM project_greetwell_conversations WHERE project_id = ? AND status = 'open'", project.id);
      const totalConv = await one(env, "SELECT COUNT(*) AS ct FROM project_greetwell_conversations WHERE project_id = ?", project.id);
      const contactsCt = await one(env, "SELECT COUNT(*) AS ct FROM project_greetwell_contacts WHERE project_id = ?", project.id);
      const articlesCt = await one(env, "SELECT COUNT(*) AS ct FROM project_greetwell_articles WHERE project_id = ? AND status = 'published'", project.id);
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        mode: (bRow && bRow.mode) || "sovereign_d1",
        summary: {
          open_conversations: Number((openCt && openCt.ct) || 0),
          total_conversations: Number((totalConv && totalConv.ct) || 0),
          contacts: Number((contactsCt && contactsCt.ct) || 0),
          help_center_articles: Number((articlesCt && articlesCt.ct) || 0)
        }
      });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/greetwell\/conversations$/, async ({ req, env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const bRow = await one(env, "SELECT * FROM project_greetwell_bindings WHERE project_id = ?", project.id);
      if (bRow && bRow.mode === "live_proxy" && bRow.greetwell_url) {
        const up = await fetchLiveGreetwell(env, bRow, "/api/v1/conversations");
        if (!up.ok) return json({ ok: false, error: { code: "upstream_error", message: up.error || `Upstream HTTP ${up.status}` } }, up.status || 502);
        return json({ ok: true, mode: "live_proxy", workspace: project.slug, conversations: (up.data && (up.data.conversations || up.data.data)) || [] });
      }
      const statusFilter = new URL(req.url).searchParams.get("status") || "";
      const rows = statusFilter && STATUS_SET.has(statusFilter)
        ? await all(env, "SELECT * FROM project_greetwell_conversations WHERE project_id = ? AND status = ? ORDER BY updated_at DESC LIMIT 100", project.id, statusFilter)
        : await all(env, "SELECT * FROM project_greetwell_conversations WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", project.id);
      const formatted = (rows || []).map(formatConversation);
      const openCount = formatted.filter((c) => c.status === "open").length;
      const unassignedCount = formatted.filter((c) => !c.assignee_login).length;
      return json({
        ok: true,
        mode: (bRow && bRow.mode) || "sovereign_d1",
        workspace: project.slug,
        open_count: openCount,
        unassigned_count: unassignedCount,
        total: formatted.length,
        summary: { open: openCount, unassigned: unassignedCount, total: formatted.length },
        conversations: formatted
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/greetwell\/conversations$/, async ({ req, env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const body = await readJsonBody(req, fail);
      const subject = String(body.subject || "").trim();
      if (subject.length < 2 || subject.length > 200) fail(400, "invalid_subject", "Subject must be 2..200 chars.");
      const bRow = await one(env, "SELECT * FROM project_greetwell_bindings WHERE project_id = ?", project.id);
      if (bRow && bRow.mode === "live_proxy" && bRow.greetwell_url) {
        const up = await fetchLiveGreetwell(env, bRow, "/api/v1/conversations", { method: "POST", body });
        if (!up.ok) return json({ ok: false, error: { code: "upstream_error", message: up.error || `Upstream HTTP ${up.status}` } }, up.status || 502);
        return json({ ok: true, mode: "live_proxy", conversation: up.data }, 201);
      }
      const priority = PRIORITY_SET.has(String(body.priority || "normal").toLowerCase()) ? String(body.priority || "normal").toLowerCase() : "normal";
      const message = String(body.body || body.message || "").trim().slice(0, 4000);
      const contactName = String(body.contact_name || user.name || user.login || "Customer").trim().slice(0, 80);
      const contactEmail = String(body.contact_email || "").trim().slice(0, 120);
      const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t || "").trim().slice(0, 32)).filter(Boolean).slice(0, 10) : [];
      const ct = await one(env, "SELECT COUNT(*) AS ct FROM project_greetwell_conversations WHERE project_id = ?", project.id);
      const num = `GW-${1001 + Number((ct && ct.ct) || 0)}`;
      const id = newId("gwv");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_greetwell_conversations
          (id, project_id, number, contact_name, contact_email, subject, status, priority, assignee_login,
           channel, tags_json, linked_servidora_number, linked_gidora_key, unread_count, last_message_preview, created_at, updated_at)
         VALUES (?,?,?,?,?,?,'open',?,?,?,?,?,?,1,?,?,?)`,
        id, project.id, num, contactName, contactEmail, subject, priority, user.login || "",
        String(body.channel || "widget").slice(0, 32), JSON.stringify(tags),
        String(body.linked_servidora_number || "").slice(0, 40),
        String(body.linked_gidora_key || "").slice(0, 40),
        (message || subject).slice(0, 200), now, now
      );
      if (message) {
        await run(
          env,
          `INSERT INTO project_greetwell_messages (id, project_id, conversation_id, author_type, author_name, body, is_note, created_at)
           VALUES (?,?,?,'customer',?,?,0,?)`,
          newId("gwm"), project.id, id, contactName, message, now
        );
      }
      const created = await one(env, "SELECT * FROM project_greetwell_conversations WHERE id = ? AND project_id = ?", id, project.id);
      return json({ ok: true, conversation: formatConversation(created) }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/greetwell\/conversations\/([A-Za-z0-9_-]{3,64})$/, async ({ env, user }, slug, convId) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const row = await one(env, "SELECT * FROM project_greetwell_conversations WHERE id = ? AND project_id = ?", convId, project.id);
      if (!row) fail(404, "not_found", "Conversation not found.");
      const msgs = await all(env, "SELECT * FROM project_greetwell_messages WHERE conversation_id = ? AND project_id = ? ORDER BY created_at ASC", convId, project.id);
      return json({
        ok: true,
        conversation: formatConversation(row),
        messages: (msgs || []).map((m) => ({
          id: m.id,
          author_type: m.author_type,
          author_name: m.author_name,
          body: m.body,
          is_note: Number(m.is_note) === 1,
          created_at: m.created_at
        }))
      });
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/greetwell\/conversations\/([A-Za-z0-9_-]{3,64})$/, async ({ req, env, user }, slug, convId) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const row = await one(env, "SELECT * FROM project_greetwell_conversations WHERE id = ? AND project_id = ?", convId, project.id);
      if (!row) fail(404, "not_found", "Conversation not found.");
      const body = await readJsonBody(req, fail);
      const status = body.status !== undefined ? String(body.status).toLowerCase() : row.status;
      if (!STATUS_SET.has(status)) fail(400, "invalid_status", "Status must be open, snoozed, or closed.");
      const priority = body.priority !== undefined ? String(body.priority).toLowerCase() : row.priority;
      if (!PRIORITY_SET.has(priority)) fail(400, "invalid_priority", "Invalid priority.");
      const assignee = body.assignee_login !== undefined ? String(body.assignee_login).slice(0, 64) : row.assignee_login;
      const linkedSv = body.linked_servidora_number !== undefined ? String(body.linked_servidora_number).slice(0, 40) : row.linked_servidora_number;
      const linkedGd = body.linked_gidora_key !== undefined ? String(body.linked_gidora_key).slice(0, 40) : row.linked_gidora_key;
      const tags = Array.isArray(body.tags) ? JSON.stringify(body.tags.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 10)) : row.tags_json;
      const now = nowIso();
      await run(
        env,
        `UPDATE project_greetwell_conversations
            SET status = ?, priority = ?, assignee_login = ?, tags_json = ?,
                linked_servidora_number = ?, linked_gidora_key = ?, updated_at = ?
          WHERE id = ? AND project_id = ?`,
        status, priority, assignee, tags, linkedSv, linkedGd, now, convId, project.id
      );
      const updated = await one(env, "SELECT * FROM project_greetwell_conversations WHERE id = ? AND project_id = ?", convId, project.id);
      return json({ ok: true, conversation: formatConversation(updated) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/greetwell\/conversations\/([A-Za-z0-9_-]{3,64})\/reply$/, async ({ req, env, user }, slug, convId) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const row = await one(env, "SELECT * FROM project_greetwell_conversations WHERE id = ? AND project_id = ?", convId, project.id);
      if (!row) fail(404, "not_found", "Conversation not found.");
      const body = await readJsonBody(req, fail);
      const text = String(body.body || body.message || "").trim();
      if (!text || text.length > 4000) fail(400, "invalid_body", "Reply body must be 1..4000 chars.");
      const isNote = (body.is_note === true || body.note === true || String(body.message_type || "").toLowerCase() === "note") ? 1 : 0;
      const mid = newId("gwm");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_greetwell_messages (id, project_id, conversation_id, author_type, author_name, body, is_note, created_at)
         VALUES (?,?,?,'agent',?,?,?,?)`,
        mid, project.id, convId, user.login || user.name || "agent", text, isNote, now
      );
      await run(
        env,
        `UPDATE project_greetwell_conversations
            SET unread_count = 0, last_message_preview = ?, updated_at = ?
          WHERE id = ? AND project_id = ?`,
        text.slice(0, 200), now, convId, project.id
      );
      return json({
        ok: true,
        message: { id: mid, conversation_id: convId, author_type: "agent", author_name: user.login || "agent", body: text, is_note: isNote === 1, created_at: now }
      }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/greetwell\/contacts$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const rows = await all(env, "SELECT * FROM project_greetwell_contacts WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", project.id);
      return json({ ok: true, workspace: project.slug, contacts: (rows || []).map(formatContact) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/greetwell\/contacts$/, async ({ req, env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const body = await readJsonBody(req, fail);
      const name = String(body.name || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      if (name.length < 1 || name.length > 100) fail(400, "invalid_name", "Contact name is required.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "invalid_email", "Valid email is required.");
      const company = String(body.company || "").trim().slice(0, 100);
      const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 12) : [];
      const attrs = body.attributes && typeof body.attributes === "object" && !Array.isArray(body.attributes) ? body.attributes : {};
      const now = nowIso();
      const existing = await one(env, "SELECT id FROM project_greetwell_contacts WHERE project_id = ? AND lower(email) = lower(?)", project.id, email);
      const id = existing ? existing.id : newId("gwc");
      if (existing) {
        await run(
          env,
          `UPDATE project_greetwell_contacts SET name = ?, company = ?, tags_json = ?, attributes_json = ?, last_seen_at = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
          name, company, JSON.stringify(tags), JSON.stringify(attrs), now, now, id, project.id
        );
      } else {
        await run(
          env,
          `INSERT INTO project_greetwell_contacts (id, project_id, name, email, role, company, tags_json, attributes_json, last_seen_at, created_at, updated_at)
           VALUES (?,?,?,?,'customer',?,?,?,?,?,?)`,
          id, project.id, name, email, company, JSON.stringify(tags), JSON.stringify(attrs), now, now, now
        );
      }
      const saved = await one(env, "SELECT * FROM project_greetwell_contacts WHERE id = ? AND project_id = ?", id, project.id);
      return json({ ok: true, contact: formatContact(saved) }, existing ? 200 : 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/greetwell\/help-center$/, async ({ req, env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureGreetwellTables(env);
      const q = String(new URL(req.url).searchParams.get("q") || "").trim().toLowerCase();
      const rows = await all(
        env,
        "SELECT * FROM project_greetwell_articles WHERE project_id = ? AND status = 'published' ORDER BY updated_at DESC LIMIT 100",
        project.id
      );
      let articles = (rows || []).map(formatArticle);
      if (q) {
        articles = articles.filter((a) =>
          a.title.toLowerCase().includes(q) || a.summary.toLowerCase().includes(q) || a.body_md.toLowerCase().includes(q) || a.collection.toLowerCase().includes(q)
        );
      }
      return json({ ok: true, workspace: project.slug, articles });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/greetwell\/help-center$/, async ({ req, env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureGreetwellTables(env);
      const body = await readJsonBody(req, fail);
      const title = String(body.title || "").trim();
      if (title.length < 3 || title.length > 160) fail(400, "invalid_title", "Article title must be 3..160 chars.");
      const aSlug = sanitizeSlug(body.slug || title);
      const summary = String(body.summary || "").trim().slice(0, 400);
      const bodyMd = String(body.body_md || "").trim().slice(0, 24000);
      const collection = String(body.collection || "Getting Started").trim().slice(0, 80);
      const linkedKb = String(body.linked_sophidora_number || "").trim().slice(0, 40);
      const now = nowIso();
      const existing = await one(env, "SELECT id FROM project_greetwell_articles WHERE project_id = ? AND slug = ?", project.id, aSlug);
      const id = existing ? existing.id : newId("gwa");
      if (existing) {
        await run(
          env,
          `UPDATE project_greetwell_articles SET title = ?, summary = ?, body_md = ?, collection = ?, linked_sophidora_number = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
          title, summary, bodyMd, collection, linkedKb, now, id, project.id
        );
      } else {
        await run(
          env,
          `INSERT INTO project_greetwell_articles (id, project_id, slug, title, summary, body_md, collection, status, linked_sophidora_number, author_login, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,'published',?,?,?,?)`,
          id, project.id, aSlug, title, summary, bodyMd, collection, linkedKb, user.login || "", now, now
        );
      }
      const saved = await one(env, "SELECT * FROM project_greetwell_articles WHERE id = ? AND project_id = ?", id, project.id);
      return json({ ok: true, article: formatArticle(saved) }, existing ? 200 : 201);
    }]
  ];
}

export const GREETWELL_MCP_TOOLS = Object.freeze([
  {
    name: "greetwell_list_conversations",
    description: "List Greetwell customer support inbox conversations for an openAW workspace.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: { type: "string" },
        status: { type: "string", enum: ["open", "snoozed", "closed"] }
      }
    }
  },
  {
    name: "greetwell_reply_conversation",
    description: "Post a customer reply or internal agent note to a Greetwell conversation.",
    inputSchema: {
      type: "object",
      required: ["slug", "conversation_id", "body"],
      properties: {
        slug: { type: "string" },
        conversation_id: { type: "string" },
        body: { type: "string" },
        is_note: { type: "boolean" }
      }
    }
  },
  {
    name: "greetwell_search_help_center",
    description: "Search published Greetwell Help Center articles for a workspace.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: { type: "string" },
        q: { type: "string" }
      }
    }
  },
  {
    name: "greetwell_create_contact",
    description: "Create or update a Greetwell customer contact with tags.",
    inputSchema: {
      type: "object",
      required: ["slug", "name", "email"],
      properties: {
        slug: { type: "string" },
        name: { type: "string" },
        email: { type: "string" },
        company: { type: "string" },
        tags: { type: "array", items: { type: "string" } }
      }
    }
  }
]);

export async function handleGreetwellMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, scopeNeed, ToolError }) {
  if (!GREETWELL_MCP_TOOLS.some((t) => t.name === name)) return null;
  const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
  const slug = encodeURIComponent(String((args && args.slug) || "").trim());
  if (!slug) throw new ToolError("slug is required");

  const invoke = async (method, path, body = undefined) => {
    const headers = body !== undefined ? { "content-type": "application/json" } : {};
    const req = new Request(`${origin}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    const data = await res.json();
    if (!res.ok) throw new ToolError((data.error && data.error.message) || data.message || `HTTP ${res.status}`);
    return data;
  };

  if (name === "greetwell_list_conversations") {
    const qs = args && args.status ? `?status=${encodeURIComponent(args.status)}` : "";
    return invoke("GET", `/api/projects/${slug}/greetwell/conversations${qs}`);
  }
  if (name === "greetwell_reply_conversation") {
    if (typeof scopeNeed === "function") scopeNeed("write");
    const cid = encodeURIComponent(String((args && args.conversation_id) || "").trim());
    if (!cid) throw new ToolError("conversation_id is required");
    return invoke("POST", `/api/projects/${slug}/greetwell/conversations/${cid}/reply`, {
      body: args.body,
      is_note: args.is_note === true
    });
  }
  if (name === "greetwell_search_help_center") {
    const qs = args && args.q ? `?q=${encodeURIComponent(args.q)}` : "";
    return invoke("GET", `/api/projects/${slug}/greetwell/help-center${qs}`);
  }
  if (name === "greetwell_create_contact") {
    if (typeof scopeNeed === "function") scopeNeed("write");
    return invoke("POST", `/api/projects/${slug}/greetwell/contacts`, {
      name: args.name,
      email: args.email,
      company: args.company || "",
      tags: Array.isArray(args.tags) ? args.tags : []
    });
  }
  return null;
}

export const GREETWELL_OPENAPI_PATHS = Object.freeze({
  "/api/projects/{slug}/greetwell/summary": { get: { summary: "Greetwell shared inbox & help center summary", tags: ["Greetwell"] } },
  "/api/projects/{slug}/greetwell/widget": { get: { summary: "Embeddable Greetwell website widget configuration", tags: ["Greetwell"] } },
  "/api/projects/{slug}/greetwell/conversations": {
    get: { summary: "List Greetwell support inbox conversations", tags: ["Greetwell"] },
    post: { summary: "Create a Greetwell support conversation", tags: ["Greetwell"] }
  },
  "/api/projects/{slug}/greetwell/conversations/{id}/reply": {
    post: { summary: "Reply or add internal note to a Greetwell conversation", tags: ["Greetwell"] }
  },
  "/api/projects/{slug}/greetwell/contacts": {
    get: { summary: "List Greetwell customer contacts & tags", tags: ["Greetwell"] },
    post: { summary: "Create or upsert a Greetwell customer contact", tags: ["Greetwell"] }
  },
  "/api/projects/{slug}/greetwell/help-center": {
    get: { summary: "List or search Greetwell Help Center articles", tags: ["Greetwell"] },
    post: { summary: "Publish a Greetwell Help Center article", tags: ["Greetwell"] }
  }
});

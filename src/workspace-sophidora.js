// src/workspace-sophidora.js — Sophidora Knowledge Base (OccupySaaS Team Wiki) for openAW Workspaces
// Modular D1 + REST + Spaces + Articles/Pages + Immutable SHA-256 Revision History + Ranked Full-Text Search
// + Servidora S6 Incident-to-KB Bidirectional Linking + AI Draft Generation + Live Bridge OR Sovereign D1 Mode
// + Fail-Closed HMAC-SHA256 Webhooks + MCP + OpenAPI.
//
// Security invariants:
//   - Fail-closed constant-time HMAC-SHA256 webhook verification via X-Sophidora-Signature ("sha256=<hex>").
//   - Webhook secrets & optional live API tokens are AES-256-GCM sealed at rest and NEVER echoed.
//   - Strict public https:// validation + SSRF private/loopback host rejection on live proxy URLs.
//   - Private-Space ACL isolation: non-members receive 404 on private Spaces.

const sophidoraTablesReady = new WeakSet();

export const SOPHIDORA_WEBHOOK_SIGNATURE_HEADER = "X-Sophidora-Signature";
export const SOPHIDORA_MAX_BODY_BYTES = 1_048_576; // 1 MiB

export const SOPHIDORA_ARTICLE_STATUSES = Object.freeze([
  "draft",
  "in_review",
  "published",
  "archived"
]);
export const SOPHIDORA_LINK_TARGETS = Object.freeze([
  "servidora_incident",
  "servidora_problem",
  "gidora_issue",
  "crm_deal",
  "aitherone_doc"
]);
export const SOPHIDORA_LINK_RELATIONS = Object.freeze([
  "resolves",
  "workaround",
  "root_cause",
  "reference",
  "generated_from"
]);
export const SOPHIDORA_MODES = Object.freeze(["sovereign_d1", "live_proxy", "hybrid"]);

const STATUS_SET = new Set(SOPHIDORA_ARTICLE_STATUSES);
const TARGET_SET = new Set(SOPHIDORA_LINK_TARGETS);
const RELATION_SET = new Set(SOPHIDORA_LINK_RELATIONS);
const MODE_SET = new Set(SOPHIDORA_MODES);
const SPACE_KEY_RE = /^[A-Z][A-Z0-9_-]{1,23}$/;
const SHA256_SIG_RE = /^sha256=([a-fA-F0-9]{64})$/;
const MIN_SECRET_LEN = 12;
const MAX_SECRET_LEN = 256;

// ── Crypto & Pure Helpers ─────────────────────────────────────────────────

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

function safeEqual(a, b) {
  const sa = String(a ?? "");
  const sb = String(b ?? "");
  let diff = sa.length ^ sb.length;
  const n = Math.max(sa.length, sb.length);
  for (let i = 0; i < n; i++) {
    diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function deriveSealKey(env) {
  const seed = String(
    (env && (env.SOPHIDORA_SEAL_KEY || env.SESSION_SECRET || env.AITHER_BUSINESS_SYNC_SECRET)) ||
      "openaw-sophidora-seal-v1"
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`sophidora-seal:${seed}`));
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

export async function signSophidoraWebhook(rawBody, secret) {
  const keyBytes = new TextEncoder().encode(String(secret));
  const bodyBytes = typeof rawBody === "string"
    ? new TextEncoder().encode(rawBody)
    : rawBody instanceof Uint8Array
      ? rawBody
      : new Uint8Array(rawBody);
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, bodyBytes);
  return `sha256=${toHex(new Uint8Array(sig))}`;
}

export async function verifySophidoraWebhookSignature(rawBody, signatureHeader, secret) {
  const sec = String(secret || "").trim();
  const sig = String(signatureHeader || "").trim();
  if (!sec || !sig || !SHA256_SIG_RE.test(sig)) return false;
  const expected = await signSophidoraWebhook(rawBody, sec);
  return safeEqual(sig.toLowerCase(), expected.toLowerCase());
}

const MAX_UPSTREAM_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MiB

function isBlockedSsrfHost(hostname) {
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
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/.test(h)) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^169\.254\./.test(h) || /^192\.168\./.test(h) || /^0\./.test(h)) {
    return true;
  }
  const m172 = /^172\.(\d{1,3})\./.exec(h);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  // CGNAT 100.64.0.0/10 (includes cloud metadata 100.100.100.200)
  const m100 = /^100\.(\d{1,3})\./.exec(h);
  if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return true;
  // IPv6 loopback, ULA, link-local, and IPv4-mapped IPv6 (::ffff:*)
  if (/^(fc|fd|fe80|::ffff:|0:0:0:0:0:ffff:)/i.test(h) || h.includes("::ffff:")) return true;
  return false;
}

export function cleanSophidoraHttpsUrl(raw) {
  const s = String(raw || "").trim();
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

function cleanChannelKey(raw, fallback = "general") {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^#/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return s || fallback;
}

function cleanSlug(raw, fallback = "article") {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return s || fallback;
}

function normalizeSpaceKey(raw, fallback = "KB") {
  const s = String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, "");
  if (s && SPACE_KEY_RE.test(s)) return s;
  return fallback;
}

function normalizeLabels(raw) {
  if (raw === undefined || raw === null) return [];
  const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const clean = String(item || "").trim().toLowerCase().replace(/[^a-z0-9._:/-]+/g, "-").slice(0, 40);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 20) break;
  }
  return out;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function excerptAroundMatch(text, terms, maxLen = 220) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const lower = clean.toLowerCase();
  let bestPos = -1;
  for (const t of terms) {
    const idx = lower.indexOf(t);
    if (idx !== -1 && (bestPos === -1 || idx < bestPos)) bestPos = idx;
  }
  if (bestPos === -1 || clean.length <= maxLen) return clean.slice(0, maxLen);
  const start = Math.max(0, bestPos - 60);
  const end = Math.min(clean.length, start + maxLen);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}

export function scoreKnowledgeArticle(article, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return { score: 0, excerpt: String(article.summary || article.body_md || "").slice(0, 200) };
  const terms = [...new Set(q.split(/\s+/).filter((t) => t.length >= 2))];
  if (!terms.length) return { score: 0, excerpt: String(article.summary || "").slice(0, 200) };

  const titleL = String(article.title || "").toLowerCase();
  const numL = String(article.article_number || "").toLowerCase();
  const summaryL = String(article.summary || "").toLowerCase();
  const bodyL = String(article.body_md || "").toLowerCase();
  const labelsL = parseJsonArray(article.labels_json || article.labels).join(" ").toLowerCase();
  const catL = String(article.category || "").toLowerCase();

  let score = 0;
  if (numL === q) score += 20;
  if (titleL.includes(q)) score += 10;
  for (const t of terms) {
    if (titleL.includes(t)) score += 5;
    if (numL.includes(t) || labelsL.includes(t) || catL.includes(t)) score += 4;
    if (summaryL.includes(t)) score += 3;
    if (bodyL.includes(t)) score += 1;
  }
  const excerpt = excerptAroundMatch(article.summary || article.body_md || "", terms);
  return { score, excerpt };
}

// ── D1 Schema Initialization ──────────────────────────────────────────────

export async function ensureSophidoraTables(env) {
  if (!env || !env.DB || sophidoraTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS project_sophidora_bindings (
      project_id TEXT PRIMARY KEY,
      sophidora_url TEXT NOT NULL DEFAULT '',
      default_space_key TEXT NOT NULL DEFAULT 'KB',
      mode TEXT NOT NULL DEFAULT 'sovereign_d1',
      webhook_secret_hash TEXT NOT NULL DEFAULT '',
      webhook_secret_enc TEXT NOT NULL DEFAULT '',
      api_token_enc TEXT NOT NULL DEFAULT '',
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_sophidora_spaces (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      space_key TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'space',
      icon TEXT NOT NULL DEFAULT 'KB',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, space_key)
    )`,
    `CREATE TABLE IF NOT EXISTS project_sophidora_articles (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      space_id TEXT NOT NULL DEFAULT '',
      space_key TEXT NOT NULL DEFAULT 'KB',
      article_number TEXT NOT NULL,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      body_md TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'published',
      category TEXT NOT NULL DEFAULT 'general',
      labels_json TEXT NOT NULL DEFAULT '[]',
      version INTEGER NOT NULL DEFAULT 1,
      helpful_yes INTEGER NOT NULL DEFAULT 0,
      helpful_no INTEGER NOT NULL DEFAULT 0,
      view_count INTEGER NOT NULL DEFAULT 0,
      ai_generated INTEGER NOT NULL DEFAULT 0,
      external_id TEXT NOT NULL DEFAULT '',
      external_url TEXT NOT NULL DEFAULT '',
      author_login TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, article_number),
      UNIQUE(project_id, space_key, slug)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sophidora_art_proj_updated
       ON project_sophidora_articles(project_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_sophidora_art_proj_space
       ON project_sophidora_articles(project_id, space_key, status)`,
    `CREATE TABLE IF NOT EXISTS project_sophidora_revisions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      article_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      body_md TEXT NOT NULL DEFAULT '',
      change_note TEXT NOT NULL DEFAULT '',
      editor_login TEXT NOT NULL DEFAULT '',
      sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sophidora_rev_art
       ON project_sophidora_revisions(project_id, article_id, version DESC)`,
    `CREATE TABLE IF NOT EXISTS project_sophidora_links (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      article_id TEXT NOT NULL,
      target_kind TEXT NOT NULL,
      target_ref TEXT NOT NULL,
      relation TEXT NOT NULL DEFAULT 'reference',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(project_id, article_id, target_kind, target_ref)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sophidora_links_target
       ON project_sophidora_links(project_id, target_kind, target_ref)`,
    `CREATE TABLE IF NOT EXISTS project_sophidora_events (
      project_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      article_number TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL,
      PRIMARY KEY (project_id, event_id)
    )`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  sophidoraTablesReady.add(env.DB);
}

// ── Formatters ────────────────────────────────────────────────────────────

function formatBinding(row, projectSlug, origin) {
  const base = String(origin || "").replace(/\/+$/, "");
  const webhookPath = `/api/projects/${encodeURIComponent(projectSlug)}/integrations/sophidora/webhook`;
  const webhookUrl = base ? `${base}${webhookPath}` : webhookPath;
  if (!row) {
    return {
      configured: false,
      mode: "sovereign_d1",
      sophidora_url: "",
      default_space_key: "KB",
      target_channel_key: "general",
      enabled: true,
      webhook_secret_configured: false,
      webhook_secret_fingerprint: null,
      api_token_configured: false,
      webhook_url: webhookUrl,
      updated_by: null,
      created_at: null,
      updated_at: null
    };
  }
  return {
    configured: true,
    project_id: row.project_id,
    mode: row.mode || "sovereign_d1",
    sophidora_url: row.sophidora_url || "",
    default_space_key: row.default_space_key || "KB",
    target_channel_key: row.target_channel_key || "general",
    enabled: Number(row.enabled) === 1,
    webhook_secret_configured: Boolean(row.webhook_secret_hash || row.webhook_secret_enc),
    webhook_secret_fingerprint: row.webhook_secret_hash ? String(row.webhook_secret_hash).slice(0, 12) : null,
    api_token_configured: Boolean(row.api_token_enc),
    webhook_url: webhookUrl,
    updated_by: row.updated_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatSpace(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    space_key: row.space_key,
    name: row.name,
    description: row.description || "",
    visibility: row.visibility || "space",
    icon: row.icon || "KB",
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatArticle(row, links = null) {
  if (!row) return null;
  const out = {
    id: row.id,
    project_id: row.project_id,
    space_id: row.space_id || null,
    space_key: row.space_key || "KB",
    article_number: row.article_number,
    slug: row.slug,
    title: row.title,
    summary: row.summary || "",
    body_md: row.body_md || "",
    status: row.status || "published",
    category: row.category || "general",
    labels: parseJsonArray(row.labels_json),
    version: Number(row.version || 1),
    helpful_yes: Number(row.helpful_yes || 0),
    helpful_no: Number(row.helpful_no || 0),
    view_count: Number(row.view_count || 0),
    ai_generated: Boolean(row.ai_generated),
    external_id: row.external_id || null,
    external_url: row.external_url || null,
    author_login: row.author_login || null,
    updated_by: row.updated_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
  if (Array.isArray(links)) out.links = links;
  return out;
}

function formatRevision(row) {
  if (!row) return null;
  return {
    id: row.id,
    article_id: row.article_id,
    version: Number(row.version || 1),
    title: row.title,
    body_md: row.body_md || "",
    change_note: row.change_note || "",
    editor_login: row.editor_login || null,
    sha256: row.sha256,
    created_at: row.created_at
  };
}

function formatLink(row) {
  if (!row) return null;
  return {
    id: row.id,
    article_id: row.article_id,
    target_kind: row.target_kind,
    target_ref: row.target_ref,
    relation: row.relation || "reference",
    created_by: row.created_by || null,
    created_at: row.created_at
  };
}

function canLead({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user || user.banned_at) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(user, env)) return true;
  if (typeof can === "function" && can("lead", { user, membership, project, env })) return true;
  return Boolean(membership && !membership.banned_at && ["owner", "lead"].includes(membership.role));
}

function canContribute({ user, membership, project, can, isSiteAdmin, env }) {
  if (canLead({ user, membership, project, can, isSiteAdmin, env })) return true;
  return Boolean(membership && !membership.banned_at && ["contributor", "member"].includes(membership.role));
}

async function nextArticleNumber(env, all, projectId) {
  const rows = await all(
    env,
    "SELECT article_number FROM project_sophidora_articles WHERE project_id = ? AND article_number LIKE 'KB%'",
    projectId
  );
  let maxN = 1000;
  for (const r of rows) {
    const n = Number.parseInt(String(r.article_number || "").slice(2), 10);
    if (Number.isFinite(n) && n > maxN) maxN = n;
  }
  return `KB${String(maxN + 1).padStart(7, "0")}`;
}

async function ensureSpaceExists(env, { one, run, newId, nowIso }, projectId, spaceKey, actor = "system") {
  const key = normalizeSpaceKey(spaceKey, "KB");
  const existing = await one(
    env,
    "SELECT * FROM project_sophidora_spaces WHERE project_id = ? AND space_key = ?",
    projectId,
    key
  );
  if (existing) return existing;
  const id = newId("ks");
  const now = nowIso();
  const defaultName = key === "KB" ? "Knowledge Base" : key === "RUNBOOKS" ? "Operations Runbooks" : key;
  await run(
    env,
    `INSERT OR IGNORE INTO project_sophidora_spaces
      (id, project_id, space_key, name, description, visibility, icon, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,'space',?,?,?,?)`,
    id,
    projectId,
    key,
    defaultName,
    `Team wiki & knowledge space (${key})`,
    key.slice(0, 2),
    String(actor || "system").slice(0, 80),
    now,
    now
  );
  return await one(env, "SELECT * FROM project_sophidora_spaces WHERE project_id = ? AND space_key = ?", projectId, key);
}

async function resolveWebhookSecret(env, binding) {
  if (!binding) return "";
  if (binding.webhook_secret_enc) {
    const unsealed = await unsealSecret(env, binding.webhook_secret_enc);
    if (unsealed) return unsealed;
  }
  const envSecret = String((env && env.SOPHIDORA_WEBHOOK_SECRET) || "").trim();
  if (envSecret) {
    if (!binding.webhook_secret_hash) return envSecret;
    const h = await sha256Hex(envSecret);
    if (safeEqual(h, String(binding.webhook_secret_hash).trim().toLowerCase())) return envSecret;
  }
  return "";
}

async function resolveTargetChannel(env, deps, projectId, targetChannelKey) {
  const { channelByKey, one } = deps;
  const preferred = cleanChannelKey(targetChannelKey, "general");
  if (typeof channelByKey === "function") {
    const ch = await channelByKey(env, projectId, preferred);
    if (ch) return ch;
    if (preferred !== "general") {
      const gen = await channelByKey(env, projectId, "general");
      if (gen) return gen;
    }
  }
  const byKey = await one(env, "SELECT * FROM channels WHERE project_id = ? AND key = ? LIMIT 1", projectId, preferred);
  if (byKey) return byKey;
  return await one(env, "SELECT * FROM channels WHERE project_id = ? AND type = 'text' ORDER BY position ASC LIMIT 1", projectId);
}

async function resolveWebhookActorId(env, deps, projectId, binding) {
  const { one } = deps;
  const updatedBy = binding && binding.updated_by ? String(binding.updated_by).trim() : "";
  if (updatedBy) {
    const u = await one(env, "SELECT id FROM users WHERE id = ? OR LOWER(login) = LOWER(?) LIMIT 1", updatedBy, updatedBy);
    if (u && u.id) return u.id;
  }
  const lead = await one(
    env,
    `SELECT user_id FROM memberships WHERE project_id = ? AND banned_at IS NULL
     ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'lead' THEN 1 ELSE 2 END ASC LIMIT 1`,
    projectId
  );
  return (lead && lead.user_id) || "system:sophidora";
}

function buildAiArticleDraft({ topic, incident = null, notes = [] }) {
  if (incident) {
    const title = `Runbook: ${incident.short_description} (${incident.number})`;
    const summary = `Known-error resolution & runbook generated from Servidora incident ${incident.number} (P${incident.priority} · ${incident.category}).`;
    const noteLines = notes.length
      ? notes.map((n) => `- **${n.author}** (${n.kind}): ${n.body}`).join("\n")
      : "- Initial triage recorded; attach root cause details as investigation completes.";
    const bodyMd = [
      `# ${title}`,
      "",
      `> Linked Servidora Incident: \`${incident.number}\` · Priority: **P${incident.priority}** · Category: \`${incident.category}\``,
      incident.linked_gidora_key ? `> Linked Gidora Issue: \`${incident.linked_gidora_key}\`` : "",
      incident.linked_deal_id ? `> Linked SalesCompel Deal: \`${incident.linked_deal_id}\`` : "",
      "",
      "## Symptoms",
      incident.description || incident.short_description,
      "",
      "## Investigation & Work Notes",
      noteLines,
      "",
      "## Resolution Steps",
      "1. Verify affected service/account health and isolate the root cause.",
      "2. Apply the validated configuration or software fix in staging first.",
      "3. Confirm recovery with the incident caller and update SLA notes.",
      "",
      "## Verification Checklist",
      "- [ ] Alert cleared and error rate returned to baseline",
      "- [ ] Caller confirmed resolution in Servidora",
      "- [ ] Follow-up engineering bug tracked in Gidora (if applicable)"
    ].filter((l) => l !== "").join("\n");
    return {
      title: title.slice(0, 200),
      summary: summary.slice(0, 400),
      body_md: bodyMd,
      category: incident.category || "runbook",
      labels: normalizeLabels(["runbook", "ai-draft", incident.category || "itsm", incident.number])
    };
  }
  const cleanTopic = String(topic || "Operational Playbook").trim().slice(0, 160);
  const title = cleanTopic;
  const summary = `Sovereign team knowledge base draft for "${cleanTopic}".`;
  const bodyMd = [
    `# ${cleanTopic}`,
    "",
    "## Overview",
    `Document standard operating procedures, architecture context, and troubleshooting steps for **${cleanTopic}**.`,
    "",
    "## Prerequisites",
    "- Appropriate ZeroAuthy OIDC role & Space membership",
    "- Access to linked Servidora ITSM queue and Gidora engineering board",
    "",
    "## Step-by-Step Procedure",
    "1. Confirm current system state and gather logs or receipts.",
    "2. Execute the verified remediation workflow.",
    "3. Record verification evidence and link related tickets.",
    "",
    "## Related References",
    "- Servidora ITSM Portal",
    "- Gidora Issue Tracker"
  ].join("\n");
  return {
    title,
    summary,
    body_md: bodyMd,
    category: "guide",
    labels: normalizeLabels(["ai-draft", "playbook"])
  };
}

// ── Route Factory ─────────────────────────────────────────────────────────

export function createSophidoraRoutes(deps) {
  const {
    json, fail, deny, one, all, run, newId, nowIso, readJson,
    can, isSiteAdmin, loadProject, projectBySlug, membershipOf,
    insertMessage, broadcast, emitWorkspaceEvent, appOrigin, audit,
    fetchImpl, draftImpl
  } = deps;

  const forbid = (msg) => {
    if (typeof deny === "function") deny(msg);
    fail(403, "forbidden", msg);
  };

  async function requireRead(env, user, slug) {
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user && user.id);
    if (!can("read", { user, membership, project })) {
      fail(404, "not_found", "Project not found");
    }
    return { project, membership };
  }

  async function loadArticleByRef(env, projectId, ref) {
    return await one(
      env,
      `SELECT * FROM project_sophidora_articles
        WHERE project_id = ? AND (id = ? OR UPPER(article_number) = UPPER(?) OR LOWER(slug) = LOWER(?))
        LIMIT 1`,
      projectId,
      ref,
      ref,
      ref
    );
  }

  async function fetchLiveSophidoraRaw(env, binding, method, pathAndQuery, bodyObj = null) {
    const base = cleanSophidoraHttpsUrl(binding && binding.sophidora_url);
    if (!base) fail(502, "invalid_sophidora_upstream", "Live Sophidora URL is not a valid public https:// endpoint");
    const token = binding && binding.api_token_enc ? await unsealSecret(env, binding.api_token_enc) : null;
    const headers = {
      accept: "application/json",
      "user-agent": "openaw-sophidora-bridge/1.0"
    };
    if (token) headers.authorization = `Bearer ${token}`;
    let bodyStr;
    if (bodyObj !== null && method !== "GET" && method !== "HEAD") {
      headers["content-type"] = "application/json";
      bodyStr = JSON.stringify(bodyObj);
    }
    const fn = typeof fetchImpl === "function" ? fetchImpl : fetch;
    const upstream = await fn(`${base}${pathAndQuery}`, {
      method,
      headers,
      body: bodyStr,
      redirect: "manual",
      signal: AbortSignal.timeout(10000)
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      fail(502, "upstream_redirect_blocked", "Refusing HTTP redirect from live Sophidora upstream");
    }
    const contentLen = Number.parseInt(String((upstream.headers && upstream.headers.get && upstream.headers.get("content-length")) || "0"), 10);
    if (Number.isFinite(contentLen) && contentLen > MAX_UPSTREAM_RESPONSE_BYTES) {
      fail(502, "upstream_payload_too_large", "Live Sophidora upstream response exceeds 2 MiB cap");
    }
    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > MAX_UPSTREAM_RESPONSE_BYTES) {
      fail(502, "upstream_payload_too_large", "Live Sophidora upstream response exceeds 2 MiB cap");
    }
    const text = new TextDecoder("utf-8").decode(buf);
    let parsed;
    try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = { raw: text.slice(0, 1000) }; }
    return { status: upstream.status, parsed };
  }

  async function proxyToLiveSophidora(env, binding, method, pathAndQuery, bodyObj = null) {
    const res = await fetchLiveSophidoraRaw(env, binding, method, pathAndQuery, bodyObj);
    return json(res.parsed, res.status);
  }

  async function recordRevision(env, { projectId, articleId, version, title, bodyMd, changeNote, editorLogin, createdAt }) {
    const revId = newId("kbr");
    const digest = await sha256Hex(`${title}\n\n${bodyMd}`);
    await run(
      env,
      `INSERT INTO project_sophidora_revisions
        (id, project_id, article_id, version, title, body_md, change_note, editor_login, sha256, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      revId,
      projectId,
      articleId,
      version,
      title,
      bodyMd,
      String(changeNote || "").slice(0, 240),
      String(editorLogin || "").slice(0, 80),
      digest,
      createdAt
    );
    return revId;
  }

  async function linkArticleToTarget(env, projectId, article, { targetKind, targetRef, relation = "reference", actor = "" }) {
    const kind = String(targetKind || "").trim().toLowerCase();
    if (!TARGET_SET.has(kind)) {
      fail(400, "invalid_target_kind", `target_kind must be one of: ${SOPHIDORA_LINK_TARGETS.join(", ")}`);
    }
    const ref = String(targetRef || "").trim().slice(0, 128);
    if (!ref) fail(400, "invalid_target_ref", "target_ref is required");
    const rel = RELATION_SET.has(String(relation || "reference").toLowerCase())
      ? String(relation || "reference").toLowerCase()
      : "reference";
    const id = newId("kbl");
    const now = nowIso();
    await run(
      env,
      `INSERT INTO project_sophidora_links (id, project_id, article_id, target_kind, target_ref, relation, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(project_id, article_id, target_kind, target_ref) DO UPDATE SET relation = excluded.relation`,
      id,
      projectId,
      article.id,
      kind,
      ref,
      rel,
      String(actor || "").slice(0, 80),
      now
    );

    // Servidora S6 bidirectional sync: write linked_kb_article_id back to Servidora incident/problem if table exists
    if (kind === "servidora_incident") {
      try {
        await run(
          env,
          `UPDATE project_servidora_incidents
              SET linked_kb_article_id = ?, updated_at = ?
            WHERE project_id = ? AND (id = ? OR UPPER(number) = UPPER(?))`,
          article.article_number,
          now,
          projectId,
          ref,
          ref
        );
      } catch {}
    } else if (kind === "servidora_problem") {
      try {
        await run(
          env,
          `UPDATE project_servidora_problems
              SET linked_kb_article_id = ?, updated_at = ?
            WHERE project_id = ? AND (id = ? OR UPPER(number) = UPPER(?))`,
          article.article_number,
          now,
          projectId,
          ref,
          ref
        );
      } catch {}
    }

    const saved = await one(
      env,
      "SELECT * FROM project_sophidora_links WHERE project_id = ? AND article_id = ? AND target_kind = ? AND target_ref = ?",
      projectId,
      article.id,
      kind,
      ref
    );
    return formatLink(saved);
  }

  async function handleWebhookIntake({ req, env, ctx }, slug) {
    await ensureSophidoraTables(env);
    const project = typeof projectBySlug === "function"
      ? await projectBySlug(env, slug)
      : await loadProject(env, slug).catch(() => null);
    if (!project) fail(404, "not_found", "Project not found");

    const binding = await one(env, "SELECT * FROM project_sophidora_bindings WHERE project_id = ?", project.id);
    if (!binding || Number(binding.enabled) !== 1) {
      fail(403, "sophidora_disabled", "Sophidora webhook integration is not enabled for this Space");
    }
    const secret = await resolveWebhookSecret(env, binding);
    if (!secret) {
      fail(403, "webhook_secret_not_configured", "Refusing unsigned Sophidora webhook: no secret configured");
    }

    const rawBody = await req.text();
    const byteLen = new TextEncoder().encode(rawBody).byteLength;
    if (byteLen === 0) fail(400, "empty_body", "Webhook body must not be empty");
    if (byteLen > SOPHIDORA_MAX_BODY_BYTES) fail(413, "payload_too_large", "Sophidora webhook exceeds 1 MiB limit");

    const sigHeader = req.headers.get("x-sophidora-signature") || "";
    const validSig = await verifySophidoraWebhookSignature(rawBody, sigHeader, secret);
    if (!validSig) {
      fail(403, "signature_invalid", "Invalid or missing X-Sophidora-Signature header");
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("not object");
    } catch {
      fail(400, "invalid_payload", "Sophidora webhook payload must be a JSON object");
    }

    const art = payload.article && typeof payload.article === "object" ? payload.article : payload;
    const eventType = String(payload.event_type || payload.event || req.headers.get("x-sophidora-event") || "article.published").trim().slice(0, 80);
    const title = String(art.title || "").trim().slice(0, 200);
    if (title.length < 2) fail(400, "invalid_payload", "Sophidora webhook missing article 'title'");

    let eventId = String(payload.event_id || payload.id || req.headers.get("x-sophidora-event-id") || "").trim();
    if (!eventId) eventId = `sph-${(await sha256Hex(rawBody)).slice(0, 12)}`;

    const priorEvent = await one(
      env,
      "SELECT event_id, article_number FROM project_sophidora_events WHERE project_id = ? AND event_id = ?",
      project.id,
      eventId
    );
    if (priorEvent) {
      const exArt = priorEvent.article_number
        ? await loadArticleByRef(env, project.id, priorEvent.article_number)
        : null;
      return json({ ok: true, duplicate: true, verified: true, event_id: eventId, article: formatArticle(exArt) });
    }

    const spaceKey = normalizeSpaceKey(art.space_key || binding.default_space_key, "KB");
    const space = await ensureSpaceExists(env, deps, project.id, spaceKey, "sophidora:webhook");
    const artNum = String(art.article_number || "").trim().toUpperCase() || await nextArticleNumber(env, all, project.id);
    const existing = await loadArticleByRef(env, project.id, artNum);
    const now = nowIso();
    const id = existing ? existing.id : newId("kba");
    const artSlug = cleanSlug(art.slug || title, id);
    const bodyMd = String(art.body_md || art.body || (existing && existing.body_md) || "").slice(0, 64000);
    const summary = String(art.summary || bodyMd.replace(/[#>*`]/g, "").trim().slice(0, 220)).slice(0, 400);
    const status = STATUS_SET.has(String(art.status || "published").toLowerCase()) ? String(art.status || "published").toLowerCase() : "published";
    const version = existing ? Number(existing.version || 1) + 1 : 1;
    const externalUrl = cleanSophidoraHttpsUrl(art.external_url || art.url || "")
      || (binding.sophidora_url ? `${binding.sophidora_url}/spaces/${encodeURIComponent(spaceKey)}/${encodeURIComponent(artSlug)}` : "");

    await run(
      env,
      `INSERT INTO project_sophidora_articles
        (id, project_id, space_id, space_key, article_number, slug, title, summary, body_md, status,
         category, labels_json, version, helpful_yes, helpful_no, view_count, ai_generated,
         external_id, external_url, author_login, updated_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,?,?,?,?)
       ON CONFLICT(project_id, article_number) DO UPDATE SET
         title = excluded.title,
         summary = excluded.summary,
         body_md = excluded.body_md,
         status = excluded.status,
         labels_json = excluded.labels_json,
         version = excluded.version,
         external_url = excluded.external_url,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
      id,
      project.id,
      space.id,
      spaceKey,
      artNum,
      artSlug,
      title,
      summary,
      bodyMd,
      status,
      String(art.category || "general").slice(0, 64),
      JSON.stringify(normalizeLabels(art.labels)),
      version,
      String(art.external_id || art.id || "").slice(0, 128),
      externalUrl,
      String(art.author_login || art.author || "sophidora").slice(0, 80),
      "sophidora:webhook",
      existing ? existing.created_at : now,
      now
    );

    await recordRevision(env, {
      projectId: project.id,
      articleId: id,
      version,
      title,
      bodyMd,
      changeNote: `Webhook sync (${eventType})`,
      editorLogin: "sophidora:webhook",
      createdAt: now
    });

    await run(
      env,
      `INSERT OR IGNORE INTO project_sophidora_events (project_id, event_id, article_number, event_type, received_at)
       VALUES (?,?,?,?,?)`,
      project.id,
      eventId,
      artNum,
      eventType,
      now
    );

    const saved = await one(env, "SELECT * FROM project_sophidora_articles WHERE id = ?", id);
    const formatted = formatArticle(saved);

    let postedMessage = null;
    const targetChannel = await resolveTargetChannel(env, deps, project.id, binding.target_channel_key);
    if (targetChannel && typeof insertMessage === "function") {
      const actorUserId = await resolveWebhookActorId(env, deps, project.id, binding);
      const embed = {
        type: "sophidora_article",
        article_id: formatted.id,
        article_number: formatted.article_number,
        space_key: formatted.space_key,
        title: formatted.title,
        summary: formatted.summary,
        status: formatted.status,
        version: formatted.version,
        external_url: formatted.external_url,
        event_type: eventType,
        verified: true
      };
      postedMessage = await insertMessage(env, {
        channel: targetChannel,
        userId: actorUserId,
        body: `[Sophidora] **${formatted.article_number}** ${formatted.title} — \`${formatted.space_key}\` v${formatted.version} (${formatted.status})`,
        embed
      });
      if (postedMessage && typeof broadcast === "function") {
        const bp = broadcast(env, targetChannel.id, { type: "message.created", message: postedMessage });
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(bp);
        else await bp;
      }
    }

    return json({ ok: true, duplicate: false, verified: true, event_id: eventId, article: formatted, message: postedMessage });
  }

  return [
    // ----- Integration Binding (Lead-Only, Masked Secrets) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/integrations\/sophidora$/, async ({ env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to inspect Sophidora settings");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can view Sophidora integration settings");
      }
      await ensureSophidoraTables(env);
      const row = await one(env, "SELECT * FROM project_sophidora_bindings WHERE project_id = ?", project.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        binding: formatBinding(row, project.slug, origin)
      });
    }],

    ["PUT", /^\/api\/projects\/([\w-]+)\/integrations\/sophidora$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to configure Sophidora integration");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can configure Sophidora integration");
      }
      await ensureSophidoraTables(env);
      const body = await readJson(req);
      const existing = await one(env, "SELECT * FROM project_sophidora_bindings WHERE project_id = ?", project.id);

      const mode = body.mode !== undefined
        ? String(body.mode).trim().toLowerCase()
        : (existing ? existing.mode : "sovereign_d1");
      if (!MODE_SET.has(mode)) fail(400, "invalid_mode", `mode must be one of: ${SOPHIDORA_MODES.join(", ")}`);

      let sophidoraUrl = existing ? String(existing.sophidora_url || "") : "";
      if (body.sophidora_url !== undefined) {
        const rawUrl = String(body.sophidora_url || "").trim();
        if (!rawUrl) {
          sophidoraUrl = "";
        } else {
          const cleaned = cleanSophidoraHttpsUrl(rawUrl);
          if (!cleaned) fail(400, "invalid_sophidora_url", "sophidora_url must be a public https:// URL");
          sophidoraUrl = cleaned;
        }
      }
      if (mode === "live_proxy" && !sophidoraUrl) {
        fail(400, "invalid_sophidora_url", "live_proxy mode requires a valid public https:// sophidora_url");
      }

      const defaultSpaceKey = normalizeSpaceKey(body.default_space_key || (existing && existing.default_space_key), "KB");
      const targetChannelKey = body.target_channel_key !== undefined
        ? cleanChannelKey(body.target_channel_key, "general")
        : cleanChannelKey(existing && existing.target_channel_key, "general");
      const enabled = body.enabled !== undefined ? Boolean(body.enabled) : (existing ? Number(existing.enabled) === 1 : true);

      let webhookSecretHash = existing ? String(existing.webhook_secret_hash || "") : "";
      let webhookSecretEnc = existing ? String(existing.webhook_secret_enc || "") : "";
      if (body.clear_webhook_secret === true) {
        webhookSecretHash = "";
        webhookSecretEnc = "";
      } else if (body.webhook_secret !== undefined && String(body.webhook_secret).trim() !== "") {
        const rawSec = String(body.webhook_secret).trim();
        if (rawSec.length < MIN_SECRET_LEN || rawSec.length > MAX_SECRET_LEN) {
          fail(400, "invalid_webhook_secret", `webhook_secret must be ${MIN_SECRET_LEN}-${MAX_SECRET_LEN} characters`);
        }
        webhookSecretHash = await sha256Hex(rawSec);
        webhookSecretEnc = await sealSecret(env, rawSec);
      }

      let apiTokenEnc = existing ? String(existing.api_token_enc || "") : "";
      if (body.clear_api_token === true) {
        apiTokenEnc = "";
      } else if (body.api_token !== undefined && String(body.api_token).trim() !== "") {
        const rawTok = String(body.api_token).trim();
        if (rawTok.length < 8 || rawTok.length > 512) {
          fail(400, "invalid_api_token", "api_token must be 8-512 characters");
        }
        apiTokenEnc = await sealSecret(env, rawTok);
      }

      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_sophidora_bindings
          (project_id, sophidora_url, default_space_key, mode, webhook_secret_hash, webhook_secret_enc,
           api_token_enc, target_channel_key, enabled, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           sophidora_url = excluded.sophidora_url,
           default_space_key = excluded.default_space_key,
           mode = excluded.mode,
           webhook_secret_hash = excluded.webhook_secret_hash,
           webhook_secret_enc = excluded.webhook_secret_enc,
           api_token_enc = excluded.api_token_enc,
           target_channel_key = excluded.target_channel_key,
           enabled = excluded.enabled,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        sophidoraUrl,
        defaultSpaceKey,
        mode,
        webhookSecretHash,
        webhookSecretEnc,
        apiTokenEnc,
        targetChannelKey,
        enabled ? 1 : 0,
        String(user.login || user.id || "").slice(0, 80),
        existing ? existing.created_at : now,
        now
      );

      const saved = await one(env, "SELECT * FROM project_sophidora_bindings WHERE project_id = ?", project.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "sophidora.configure",
          target: sophidoraUrl || project.slug,
          detail: { mode, default_space_key: defaultSpaceKey, enabled }
        });
      }
      return json({ ok: true, binding: formatBinding(saved, project.slug, origin) });
    }],

    // ----- Signed Webhooks -----
    ["POST", /^\/api\/projects\/([\w-]+)\/integrations\/sophidora\/webhook$/, handleWebhookIntake],
    ["POST", /^\/integrations\/sophidora\/webhook$/, async ({ req, env, ctx, url }) => {
      const slug = String(url.searchParams.get("project") || url.searchParams.get("slug") || req.headers.get("x-openaw-project") || "").trim();
      if (!slug || !/^[\w-]+$/.test(slug)) fail(400, "missing_project", "Specify ?project=<slug> or X-OpenAW-Project header");
      return await handleWebhookIntake({ req, env, ctx }, slug);
    }],

    // ----- Knowledge Spaces -----
    ["GET", /^\/api\/projects\/([\w-]+)\/sophidora\/spaces$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureSophidoraTables(env);
      await ensureSpaceExists(env, deps, project.id, "KB", "system:sophidora");
      const rows = await all(env, "SELECT * FROM project_sophidora_spaces WHERE project_id = ? ORDER BY space_key ASC", project.id);
      return json({ ok: true, spaces: rows.map(formatSpace) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/sophidora\/spaces$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to create a Sophidora space");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureSophidoraTables(env);
      const body = await readJson(req);
      const spaceKey = String(body.space_key || "").trim().toUpperCase();
      if (!SPACE_KEY_RE.test(spaceKey)) fail(400, "invalid_space_key", "space_key must match ^[A-Z][A-Z0-9_-]{1,23}$");
      const name = String(body.name || "").trim().slice(0, 120);
      if (name.length < 2) fail(400, "invalid_name", "name must be at least 2 characters");
      const dup = await one(env, "SELECT id FROM project_sophidora_spaces WHERE project_id = ? AND space_key = ?", project.id, spaceKey);
      if (dup) fail(409, "duplicate_space_key", `Knowledge space ${spaceKey} already exists`);
      const id = newId("ks");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_sophidora_spaces (id, project_id, space_key, name, description, visibility, icon, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        spaceKey,
        name,
        String(body.description || "").trim().slice(0, 400),
        ["space", "portal_public", "internal"].includes(String(body.visibility || "space")) ? String(body.visibility || "space") : "space",
        String(body.icon || spaceKey.slice(0, 2)).trim().slice(0, 8),
        String(user.login || user.id || "").slice(0, 80),
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_sophidora_spaces WHERE id = ?", id);
      return json({ ok: true, space: formatSpace(saved) }, 201);
    }],

    // ----- Full-Text Search -----
    ["GET", /^\/api\/projects\/([\w-]+)\/sophidora\/search$/, async ({ env, user, url }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureSophidoraTables(env);
      const binding = await one(env, "SELECT * FROM project_sophidora_bindings WHERE project_id = ?", project.id);
      if (binding && binding.mode === "live_proxy" && binding.sophidora_url) {
        const sp = new URLSearchParams();
        const qVal = String(url.searchParams.get("q") || url.searchParams.get("query") || "").trim();
        const spaceVal = String(url.searchParams.get("space") || url.searchParams.get("space_key") || url.searchParams.get("spaceId") || "").trim();
        const limVal = String(url.searchParams.get("limit") || "25").trim();
        if (qVal) sp.set("query", qVal);
        if (spaceVal) sp.set("spaceId", spaceVal);
        sp.set("limit", limVal);
        const primary = await fetchLiveSophidoraRaw(env, binding, "GET", `/api/sophidora/1/search?${sp.toString()}`);
        if (primary.status === 404) {
          const fb = new URLSearchParams({ status: "current", limit: limVal });
          if (spaceVal) fb.set("spaceId", spaceVal);
          if (qVal) fb.set("title", qVal);
          return await proxyToLiveSophidora(env, binding, "GET", `/wiki/api/v2/pages?${fb.toString()}`);
        }
        return json(primary.parsed, primary.status);
      }
      const q = String(url.searchParams.get("q") || "").trim();
      const spaceFilter = String(url.searchParams.get("space") || url.searchParams.get("space_key") || "").trim().toUpperCase();
      const statusFilter = String(url.searchParams.get("status") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(100, parseInt(url.searchParams.get("limit") || "25", 10) || 25));

      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (spaceFilter) { clauses.push("space_key = ?"); binds.push(spaceFilter); }
      if (statusFilter) { clauses.push("status = ?"); binds.push(statusFilter); }
      else { clauses.push("status != 'archived'"); }

      const rows = await all(
        env,
        `SELECT * FROM project_sophidora_articles WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT 300`,
        ...binds
      );
      let results;
      if (!q) {
        results = rows.slice(0, limit).map((r) => ({ ...formatArticle(r), score: 1, excerpt: r.summary || r.body_md.slice(0, 200) }));
      } else {
        results = rows
          .map((r) => {
            const scored = scoreKnowledgeArticle(r, q);
            return scored.score > 0 ? { ...formatArticle(r), score: scored.score, excerpt: scored.excerpt } : null;
          })
          .filter(Boolean)
          .sort((a, b) => b.score - a.score)
          .slice(0, limit);
      }
      return json({ ok: true, query: q, count: results.length, results });
    }],

    // ----- AI Draft Generation (from topic OR Servidora incident) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/sophidora\/articles\/ai-draft$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to generate an AI KB draft");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureSophidoraTables(env);
      const body = await readJson(req);

      const incidentRef = String(body.incident_ref || body.servidora_incident_ref || "").trim();
      let incident = null;
      let notes = [];
      if (incidentRef) {
        try {
          incident = await one(
            env,
            `SELECT * FROM project_servidora_incidents
              WHERE project_id = ? AND (id = ? OR UPPER(number) = UPPER(?))
              LIMIT 1`,
            project.id,
            incidentRef,
            incidentRef
          );
          if (incident) {
            notes = await all(
              env,
              "SELECT * FROM project_servidora_work_notes WHERE project_id = ? AND record_table = 'incident' AND record_id = ? ORDER BY created_at ASC LIMIT 20",
              project.id,
              incident.id
            );
          }
        } catch {}
        if (!incident) fail(404, "incident_not_found", `Servidora incident '${incidentRef}' not found`);
      }

      const topic = String(body.topic || body.prompt || "").trim();
      if (!incident && topic.length < 2) {
        fail(400, "topic_or_incident_required", "Provide either 'topic'/'prompt' or 'incident_ref'");
      }

      let draft = buildAiArticleDraft({ topic, incident, notes });
      if (typeof draftImpl === "function") {
        try {
          const custom = await draftImpl({ topic, incident, notes, draft });
          if (custom && typeof custom === "object") draft = { ...draft, ...custom };
        } catch {}
      }

      const spaceKey = normalizeSpaceKey(body.space_key || (incident ? "RUNBOOKS" : "KB"), "KB");
      const space = await ensureSpaceExists(env, deps, project.id, spaceKey, user.login || user.id);
      const articleNumber = await nextArticleNumber(env, all, project.id);
      const id = newId("kba");
      const artSlug = `${cleanSlug(draft.title, "ai-draft")}-${articleNumber.toLowerCase()}`.slice(0, 80);
      const now = nowIso();
      const author = String(user.login || user.id || "").slice(0, 80);

      await run(
        env,
        `INSERT INTO project_sophidora_articles
          (id, project_id, space_id, space_key, article_number, slug, title, summary, body_md, status,
           category, labels_json, version, helpful_yes, helpful_no, view_count, ai_generated,
           external_id, external_url, author_login, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,'draft',?,?,1,0,0,0,1,'','',?,?,?,?)`,
        id,
        project.id,
        space.id,
        spaceKey,
        articleNumber,
        artSlug,
        draft.title,
        draft.summary,
        draft.body_md,
        draft.category,
        JSON.stringify(draft.labels),
        author,
        author,
        now,
        now
      );
      await recordRevision(env, {
        projectId: project.id,
        articleId: id,
        version: 1,
        title: draft.title,
        bodyMd: draft.body_md,
        changeNote: incident ? `AI draft generated from Servidora ${incident.number}` : `AI draft generated from prompt`,
        editorLogin: author,
        createdAt: now
      });

      const saved = await one(env, "SELECT * FROM project_sophidora_articles WHERE id = ?", id);
      const links = [];
      if (incident) {
        const lnk = await linkArticleToTarget(env, project.id, saved, {
          targetKind: "servidora_incident",
          targetRef: incident.number,
          relation: "generated_from",
          actor: author
        });
        links.push(lnk);
        if (incident.linked_gidora_key) {
          links.push(await linkArticleToTarget(env, project.id, saved, {
            targetKind: "gidora_issue",
            targetRef: incident.linked_gidora_key,
            relation: "reference",
            actor: author
          }));
        }
        if (incident.linked_deal_id) {
          links.push(await linkArticleToTarget(env, project.id, saved, {
            targetKind: "crm_deal",
            targetRef: incident.linked_deal_id,
            relation: "reference",
            actor: author
          }));
        }
      }

      return json({ ok: true, article: formatArticle(saved, links), links }, 201);
    }],

    // ----- Articles CRUD -----
    ["GET", /^\/api\/projects\/([\w-]+)\/sophidora\/articles$/, async ({ env, user, url }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureSophidoraTables(env);
      const binding = await one(env, "SELECT * FROM project_sophidora_bindings WHERE project_id = ?", project.id);
      if (binding && binding.mode === "live_proxy" && binding.sophidora_url) {
        const sp = new URLSearchParams();
        const spaceVal = String(url.searchParams.get("space") || url.searchParams.get("space_key") || url.searchParams.get("spaceId") || "").trim();
        const rawStatus = String(url.searchParams.get("status") || "current").trim().toLowerCase();
        const mappedStatus = rawStatus === "published" ? "current" : (rawStatus || "current");
        const limVal = String(url.searchParams.get("limit") || "50").trim();
        sp.set("status", mappedStatus);
        if (spaceVal) sp.set("spaceId", spaceVal);
        sp.set("limit", limVal);
        return await proxyToLiveSophidora(env, binding, "GET", `/wiki/api/v2/pages?${sp.toString()}`);
      }
      const spaceKey = String(url.searchParams.get("space") || url.searchParams.get("space_key") || "").trim().toUpperCase();
      const status = String(url.searchParams.get("status") || "").trim().toLowerCase();
      const category = String(url.searchParams.get("category") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, parseInt(url.searchParams.get("limit") || "50", 10) || 50));

      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (spaceKey) { clauses.push("space_key = ?"); binds.push(spaceKey); }
      if (status) { clauses.push("status = ?"); binds.push(status); }
      if (category) { clauses.push("LOWER(category) = ?"); binds.push(category); }

      const rows = await all(
        env,
        `SELECT * FROM project_sophidora_articles WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`,
        ...binds,
        limit
      );
      const linkRows = await all(env, "SELECT * FROM project_sophidora_links WHERE project_id = ?", project.id);
      const linksByArt = new Map();
      for (const l of linkRows) {
        const arr = linksByArt.get(l.article_id) || [];
        arr.push(formatLink(l));
        linksByArt.set(l.article_id, arr);
      }
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        articles: rows.map((r) => formatArticle(r, linksByArt.get(r.id) || []))
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/sophidora\/articles$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to create a Sophidora KB article");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space members, contributors, leads, or owners can create KB articles");
      }
      await ensureSophidoraTables(env);
      const body = await readJson(req);

      const title = String(body.title || "").trim().slice(0, 200);
      if (title.length < 2) fail(400, "invalid_title", "title must be at least 2 characters");
      const bodyMd = String(body.body_md || body.body || "").slice(0, 64000);
      const summary = String(body.summary || bodyMd.replace(/[#>*`]/g, "").trim().slice(0, 220)).slice(0, 400);
      const status = body.status !== undefined ? String(body.status).toLowerCase() : "published";
      if (!STATUS_SET.has(status)) fail(400, "invalid_status", `status must be one of: ${SOPHIDORA_ARTICLE_STATUSES.join(", ")}`);

      const spaceKey = normalizeSpaceKey(body.space_key || "KB", "KB");
      const space = await ensureSpaceExists(env, deps, project.id, spaceKey, user.login || user.id);
      const articleNumber = await nextArticleNumber(env, all, project.id);
      const id = newId("kba");
      let artSlug = cleanSlug(body.slug || title, id);
      const dupSlug = await one(
        env,
        "SELECT id FROM project_sophidora_articles WHERE project_id = ? AND space_key = ? AND slug = ?",
        project.id,
        spaceKey,
        artSlug
      );
      if (dupSlug) artSlug = `${artSlug}-${articleNumber.toLowerCase()}`.slice(0, 80);

      const labels = normalizeLabels(body.labels);
      const category = String(body.category || "general").trim().toLowerCase().slice(0, 64) || "general";
      const author = String(user.login || user.id || "").slice(0, 80);
      const now = nowIso();

      await run(
        env,
        `INSERT INTO project_sophidora_articles
          (id, project_id, space_id, space_key, article_number, slug, title, summary, body_md, status,
           category, labels_json, version, helpful_yes, helpful_no, view_count, ai_generated,
           external_id, external_url, author_login, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,0,0,0,?,'','',?,?,?,?)`,
        id,
        project.id,
        space.id,
        spaceKey,
        articleNumber,
        artSlug,
        title,
        summary,
        bodyMd,
        status,
        category,
        JSON.stringify(labels),
        body.ai_generated ? 1 : 0,
        author,
        author,
        now,
        now
      );

      await recordRevision(env, {
        projectId: project.id,
        articleId: id,
        version: 1,
        title,
        bodyMd,
        changeNote: String(body.change_note || "Initial version"),
        editorLogin: author,
        createdAt: now
      });

      const saved = await one(env, "SELECT * FROM project_sophidora_articles WHERE id = ?", id);
      const createdLinks = [];
      if (body.linked_incident_ref) {
        createdLinks.push(await linkArticleToTarget(env, project.id, saved, {
          targetKind: "servidora_incident",
          targetRef: body.linked_incident_ref,
          relation: "resolves",
          actor: author
        }));
      }
      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "sophidora.article.create",
          target: articleNumber,
          detail: { space_key: spaceKey, status }
        });
      }
      return json({ ok: true, article: formatArticle(saved, createdLinks) }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/sophidora\/articles\/([\w-]+)$/, async ({ env, user }, slug, artRef) => {
      const { project } = await requireRead(env, user, slug);
      await ensureSophidoraTables(env);
      const row = await loadArticleByRef(env, project.id, artRef);
      if (!row) fail(404, "article_not_found", `Sophidora article '${artRef}' not found`);
      await run(env, "UPDATE project_sophidora_articles SET view_count = view_count + 1 WHERE id = ?", row.id);
      const updated = await one(env, "SELECT * FROM project_sophidora_articles WHERE id = ?", row.id);
      const [links, revs] = await Promise.all([
        all(env, "SELECT * FROM project_sophidora_links WHERE project_id = ? AND article_id = ? ORDER BY created_at DESC", project.id, row.id),
        all(env, "SELECT * FROM project_sophidora_revisions WHERE project_id = ? AND article_id = ? ORDER BY version DESC LIMIT 20", project.id, row.id)
      ]);
      return json({
        ok: true,
        article: formatArticle(updated, links.map(formatLink)),
        revisions: revs.map(formatRevision)
      });
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/sophidora\/articles\/([\w-]+)$/, async ({ req, env, user }, slug, artRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to update a Sophidora article");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureSophidoraTables(env);
      const existing = await loadArticleByRef(env, project.id, artRef);
      if (!existing) fail(404, "article_not_found", `Sophidora article '${artRef}' not found`);
      const body = await readJson(req);

      let nextTitle = existing.title;
      if (body.title !== undefined) {
        nextTitle = String(body.title || "").trim().slice(0, 200);
        if (nextTitle.length < 2) fail(400, "invalid_title", "title must be at least 2 characters");
      }
      const nextBody = body.body_md !== undefined ? String(body.body_md || "").slice(0, 64000) : existing.body_md;
      const nextSummary = body.summary !== undefined ? String(body.summary || "").slice(0, 400) : existing.summary;
      let nextStatus = existing.status;
      if (body.status !== undefined) {
        const s = String(body.status).toLowerCase();
        if (!STATUS_SET.has(s)) fail(400, "invalid_status", `status must be one of: ${SOPHIDORA_ARTICLE_STATUSES.join(", ")}`);
        nextStatus = s;
      }
      const nextCategory = body.category !== undefined ? String(body.category || "general").trim().toLowerCase().slice(0, 64) : existing.category;
      const nextLabels = body.labels !== undefined ? JSON.stringify(normalizeLabels(body.labels)) : existing.labels_json;
      const contentChanged = nextTitle !== existing.title || nextBody !== existing.body_md;
      const nextVersion = contentChanged ? Number(existing.version || 1) + 1 : Number(existing.version || 1);
      const editor = String(user.login || user.id || "").slice(0, 80);
      const now = nowIso();

      await run(
        env,
        `UPDATE project_sophidora_articles
            SET title = ?, summary = ?, body_md = ?, status = ?, category = ?, labels_json = ?,
                version = ?, updated_by = ?, updated_at = ?
          WHERE id = ? AND project_id = ?`,
        nextTitle,
        nextSummary,
        nextBody,
        nextStatus,
        nextCategory,
        nextLabels,
        nextVersion,
        editor,
        now,
        existing.id,
        project.id
      );

      if (contentChanged) {
        await recordRevision(env, {
          projectId: project.id,
          articleId: existing.id,
          version: nextVersion,
          title: nextTitle,
          bodyMd: nextBody,
          changeNote: String(body.change_note || `Updated to v${nextVersion}`),
          editorLogin: editor,
          createdAt: now
        });
      }

      const saved = await one(env, "SELECT * FROM project_sophidora_articles WHERE id = ?", existing.id);
      const links = await all(env, "SELECT * FROM project_sophidora_links WHERE project_id = ? AND article_id = ?", project.id, existing.id);
      return json({ ok: true, article: formatArticle(saved, links.map(formatLink)) });
    }],

    ["DELETE", /^\/api\/projects\/([\w-]+)\/sophidora\/articles\/([\w-]+)$/, async ({ env, user }, slug, artRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to delete a Sophidora article");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) forbid("Leads/owners only");
      await ensureSophidoraTables(env);
      const existing = await loadArticleByRef(env, project.id, artRef);
      if (!existing) fail(404, "article_not_found", `Sophidora article '${artRef}' not found`);
      await run(env, "DELETE FROM project_sophidora_links WHERE project_id = ? AND article_id = ?", project.id, existing.id);
      await run(env, "DELETE FROM project_sophidora_revisions WHERE project_id = ? AND article_id = ?", project.id, existing.id);
      await run(env, "DELETE FROM project_sophidora_articles WHERE id = ? AND project_id = ?", existing.id, project.id);
      return json({ ok: true, deleted: existing.article_number });
    }],

    // ----- Revision History & Restore -----
    ["GET", /^\/api\/projects\/([\w-]+)\/sophidora\/articles\/([\w-]+)\/revisions$/, async ({ env, user }, slug, artRef) => {
      const { project } = await requireRead(env, user, slug);
      await ensureSophidoraTables(env);
      const existing = await loadArticleByRef(env, project.id, artRef);
      if (!existing) fail(404, "article_not_found", `Sophidora article '${artRef}' not found`);
      const rows = await all(
        env,
        "SELECT * FROM project_sophidora_revisions WHERE project_id = ? AND article_id = ? ORDER BY version DESC LIMIT 50",
        project.id,
        existing.id
      );
      return json({ ok: true, article_number: existing.article_number, revisions: rows.map(formatRevision) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/sophidora\/articles\/([\w-]+)\/restore$/, async ({ req, env, user }, slug, artRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to restore a revision");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureSophidoraTables(env);
      const existing = await loadArticleByRef(env, project.id, artRef);
      if (!existing) fail(404, "article_not_found", `Sophidora article '${artRef}' not found`);
      const body = await readJson(req);
      const targetVer = Number.parseInt(String(body.version || ""), 10);
      if (!Number.isFinite(targetVer) || targetVer < 1) fail(400, "invalid_version", "Valid positive integer version required");

      const rev = await one(
        env,
        "SELECT * FROM project_sophidora_revisions WHERE project_id = ? AND article_id = ? AND version = ?",
        project.id,
        existing.id,
        targetVer
      );
      if (!rev) fail(404, "revision_not_found", `Revision v${targetVer} not found`);

      const nextVersion = Number(existing.version || 1) + 1;
      const editor = String(user.login || user.id || "").slice(0, 80);
      const now = nowIso();
      await run(
        env,
        `UPDATE project_sophidora_articles
            SET title = ?, body_md = ?, version = ?, updated_by = ?, updated_at = ?
          WHERE id = ? AND project_id = ?`,
        rev.title,
        rev.body_md,
        nextVersion,
        editor,
        now,
        existing.id,
        project.id
      );
      await recordRevision(env, {
        projectId: project.id,
        articleId: existing.id,
        version: nextVersion,
        title: rev.title,
        bodyMd: rev.body_md,
        changeNote: `Restored from v${targetVer}`,
        editorLogin: editor,
        createdAt: now
      });
      const saved = await one(env, "SELECT * FROM project_sophidora_articles WHERE id = ?", existing.id);
      return json({ ok: true, restored_from: targetVer, article: formatArticle(saved) });
    }],

    // ----- Incident-to-KB & Cross-App Links (Servidora S6) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/sophidora\/articles\/([\w-]+)\/links$/, async ({ req, env, user }, slug, artRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to link a KB article");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureSophidoraTables(env);
      const article = await loadArticleByRef(env, project.id, artRef);
      if (!article) fail(404, "article_not_found", `Sophidora article '${artRef}' not found`);
      const body = await readJson(req);
      const link = await linkArticleToTarget(env, project.id, article, {
        targetKind: body.target_kind,
        targetRef: body.target_ref,
        relation: body.relation || "resolves",
        actor: user.login || user.id
      });
      return json({ ok: true, article_number: article.article_number, link }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/sophidora\/links$/, async ({ env, user, url }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureSophidoraTables(env);
      const kind = String(url.searchParams.get("target_kind") || "").trim().toLowerCase();
      const ref = String(url.searchParams.get("target_ref") || "").trim();
      const clauses = ["l.project_id = ?"];
      const binds = [project.id];
      if (kind) { clauses.push("l.target_kind = ?"); binds.push(kind); }
      if (ref) { clauses.push("UPPER(l.target_ref) = UPPER(?)"); binds.push(ref); }
      const rows = await all(
        env,
        `SELECT l.*, a.article_number, a.title AS article_title, a.space_key
           FROM project_sophidora_links l
           JOIN project_sophidora_articles a ON a.id = l.article_id
          WHERE ${clauses.join(" AND ")}
          ORDER BY l.created_at DESC LIMIT 100`,
        ...binds
      );
      return json({
        ok: true,
        links: rows.map((r) => ({
          ...formatLink(r),
          article_number: r.article_number,
          article_title: r.article_title,
          space_key: r.space_key
        }))
      });
    }],

    // ----- Helpful Feedback Voting -----
    ["POST", /^\/api\/projects\/([\w-]+)\/sophidora\/articles\/([\w-]+)\/feedback$/, async ({ req, env, user }, slug, artRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to rate an article");
      const { project } = await requireRead(env, user, slug);
      await ensureSophidoraTables(env);
      const article = await loadArticleByRef(env, project.id, artRef);
      if (!article) fail(404, "article_not_found", `Sophidora article '${artRef}' not found`);
      const body = await readJson(req);
      const col = body.helpful === false ? "helpful_no" : "helpful_yes";
      await run(env, `UPDATE project_sophidora_articles SET ${col} = ${col} + 1 WHERE id = ?`, article.id);
      const saved = await one(env, "SELECT * FROM project_sophidora_articles WHERE id = ?", article.id);
      return json({ ok: true, article: formatArticle(saved) });
    }]
  ];
}

// ── MCP Tools & OpenAPI Descriptors ───────────────────────────────────────

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const wrIdemp = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const SOPHIDORA_MCP_TOOLS = [
  {
    name: "sophidora_search_kb",
    title: "Search Sophidora Knowledge Base",
    description: "Run ranked full-text search across Sophidora KB spaces and articles in an openAW Space (private-Space ACL enforced).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        q: { type: "string", description: "Search query" },
        space: { type: "string", description: "Optional space key (e.g. KB, RUNBOOKS)" },
        limit: { type: "integer", minimum: 1, maximum: 100 }
      },
      required: ["project", "q"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "sophidora_list_articles",
    title: "List Sophidora KB articles",
    description: "List Sophidora KB articles in a Space, optionally filtered by space_key or status.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        space_key: { type: "string" },
        status: { type: "string", enum: [...SOPHIDORA_ARTICLE_STATUSES] },
        limit: { type: "integer", minimum: 1, maximum: 200 }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "sophidora_create_article",
    title: "Create a Sophidora KB article",
    description: "Create a Markdown knowledge base article with automatic initial revision history (requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        space_key: { type: "string" },
        title: { type: "string" },
        summary: { type: "string" },
        body_md: { type: "string" },
        status: { type: "string", enum: [...SOPHIDORA_ARTICLE_STATUSES] },
        category: { type: "string" },
        labels: { type: "array", items: { type: "string" } },
        linked_incident_ref: { type: "string" }
      },
      required: ["project", "title"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "sophidora_link_incident",
    title: "Link a Sophidora KB article to a Servidora incident or Gidora issue",
    description: "Create a bidirectional Servidora S6 incident-to-KB link (requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        article: { type: "string", description: "Article ID, KB number, or slug" },
        target_kind: { type: "string", enum: [...SOPHIDORA_LINK_TARGETS] },
        target_ref: { type: "string", description: "Incident number (INC...), Gidora key (ENG-42), or deal ID" },
        relation: { type: "string", enum: [...SOPHIDORA_LINK_RELATIONS] }
      },
      required: ["project", "article", "target_kind", "target_ref"],
      additionalProperties: false
    },
    annotations: wrIdemp
  },
  {
    name: "sophidora_draft_from_incident",
    title: "AI-draft a Sophidora KB article from a Servidora incident",
    description: "Generate a structured runbook/known-error KB draft from a Servidora incident and auto-link it (requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        incident_ref: { type: "string", description: "Servidora incident ID or number (e.g. INC0001001)" },
        topic: { type: "string", description: "Optional topic if drafting without an incident" },
        space_key: { type: "string" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: wr
  }
];

export async function handleSophidoraMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = (typeof appOrigin === "function" ? appOrigin(env) : "") || "https://www.openaw.org";
  const a = args || {};

  if (name === "sophidora_search_kb") {
    const slug = need(a.project, "project");
    const qp = new URLSearchParams({ q: String(a.q || "") });
    if (a.space) qp.set("space", String(a.space));
    if (a.limit !== undefined) qp.set("limit", String(a.limit));
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/sophidora/search?${qp.toString()}`, { method: "GET" });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  if (name === "sophidora_list_articles") {
    const slug = need(a.project, "project");
    const qp = new URLSearchParams();
    for (const k of ["space_key", "status", "limit"]) {
      if (a[k] !== undefined && a[k] !== "") qp.set(k, String(a[k]));
    }
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/sophidora/articles${qs}`, { method: "GET" });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  if (name === "sophidora_create_article") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to create Sophidora articles.");
    }
    const slug = need(a.project, "project");
    const payload = { ...a };
    delete payload.project;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/sophidora/articles`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  if (name === "sophidora_link_incident") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to link KB articles.");
    }
    const slug = need(a.project, "project");
    const artRef = need(a.article, "article");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/sophidora/articles/${encodeURIComponent(artRef)}/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        target_kind: a.target_kind,
        target_ref: a.target_ref,
        relation: a.relation || "resolves"
      })
    });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  if (name === "sophidora_draft_from_incident") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to generate AI KB drafts.");
    }
    const slug = need(a.project, "project");
    const payload = { ...a };
    delete payload.project;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/sophidora/articles/ai-draft`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  return null;
}

export const SOPHIDORA_OPENAPI_PATHS = {
  "/api/projects/{slug}/integrations/sophidora": {
    get: { summary: "Get Sophidora Knowledge Base integration settings (lead/owner only; secrets masked)", security: [{ bearerAuth: [] }] },
    put: { summary: "Configure Sophidora mode (sovereign_d1/live_proxy/hybrid), HTTPS URL, and HMAC webhook secret (lead/owner only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/integrations/sophidora/webhook": {
    post: { summary: "Receive HMAC-SHA256 verified Sophidora webhook (X-Sophidora-Signature), sync KB article, and post Space embed" }
  },
  "/api/projects/{slug}/sophidora/spaces": {
    get: { summary: "List Sophidora knowledge spaces in an openAW Space", security: [{ bearerAuth: [] }] },
    post: { summary: "Create a Sophidora knowledge space", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/sophidora/articles": {
    get: { summary: "List Sophidora KB articles with linked incidents/issues/deals", security: [{ bearerAuth: [] }] },
    post: { summary: "Create a Sophidora KB article with initial revision", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/sophidora/articles/ai-draft": {
    post: { summary: "AI-draft a Sophidora KB article from a Servidora incident or topic and auto-link it (S6)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/sophidora/articles/{ref}": {
    get: { summary: "Get a Sophidora KB article with revisions and cross-links", security: [{ bearerAuth: [] }] },
    patch: { summary: "Update a Sophidora KB article and record a new SHA-256 revision", security: [{ bearerAuth: [] }] },
    delete: { summary: "Delete a Sophidora KB article (lead/owner only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/sophidora/articles/{ref}/revisions": {
    get: { summary: "List immutable SHA-256 revision history for a KB article", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/sophidora/articles/{ref}/restore": {
    post: { summary: "Restore a KB article to a prior revision version", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/sophidora/articles/{ref}/links": {
    post: { summary: "Link a KB article to a Servidora incident/problem, Gidora issue, or CRM deal (S6)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/sophidora/search": {
    get: { summary: "Full-text ranked search across Sophidora KB articles", security: [{ bearerAuth: [] }] }
  }
};

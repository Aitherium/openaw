// src/workspace-servidora.js — Servidora ITSM (OccupySaaS ServiceNow-compatible Help Desk) for openAW Workspaces
// Modular D1 + REST + ServiceNow-compatible /api/now/table/* Bridge/Local Mode + SLAs + Service Catalog
// + Declarative Flows + Self-Service Portal + Aither AI Triage + Gidora/Sophidora/CRM Cross-Links + MCP + OpenAPI.
//
// Security invariants:
//   - Fail-closed constant-time HMAC-SHA256 webhook verification via X-Servidora-Signature ("sha256=<hex>").
//   - Webhook secrets and optional live-instance API tokens are AES-256-GCM sealed at rest and NEVER echoed.
//   - Strict https:// validation + SSRF private/loopback host rejection on live proxy URLs.
//   - Private-Space ACL isolation: non-members receive 404 on private Spaces; lead-only binding/SLA/flow admin.

import { ensureGidoraTables } from "./workspace-gidora.js";

const servidoraTablesReady = new WeakSet();

export const SERVIDORA_WEBHOOK_SIGNATURE_HEADER = "X-Servidora-Signature";
export const SERVIDORA_MAX_BODY_BYTES = 1_048_576; // 1 MiB

export const SERVIDORA_INCIDENT_STATES = Object.freeze([
  "new",
  "in_progress",
  "on_hold",
  "resolved",
  "closed",
  "cancelled"
]);
export const SERVIDORA_PROBLEM_STATES = Object.freeze([
  "new",
  "assess",
  "root_cause_analysis",
  "fix_in_progress",
  "resolved",
  "closed"
]);
export const SERVIDORA_REQUEST_STATES = Object.freeze([
  "open",
  "in_progress",
  "fulfilled",
  "closed_incomplete",
  "cancelled"
]);
export const SERVIDORA_CATEGORIES = Object.freeze([
  "software",
  "hardware",
  "network",
  "security",
  "onboarding",
  "access",
  "inquiry"
]);
export const SERVIDORA_MODES = Object.freeze(["sovereign_d1", "live_proxy", "hybrid"]);
export const SERVIDORA_SNOW_TABLES = Object.freeze([
  "incident",
  "problem",
  "sc_request",
  "sc_cat_item",
  "contract_sla"
]);

const INCIDENT_STATE_ALIASES = new Map([
  ["1", "new"],
  ["new", "new"],
  ["open", "new"],
  ["2", "in_progress"],
  ["in_progress", "in_progress"],
  ["in progress", "in_progress"],
  ["in-progress", "in_progress"],
  ["assigned", "in_progress"],
  ["active", "in_progress"],
  ["3", "on_hold"],
  ["on_hold", "on_hold"],
  ["on hold", "on_hold"],
  ["pending", "on_hold"],
  ["awaiting_user", "on_hold"],
  ["6", "resolved"],
  ["resolved", "resolved"],
  ["7", "closed"],
  ["closed", "closed"],
  ["8", "cancelled"],
  ["cancelled", "cancelled"],
  ["canceled", "cancelled"]
]);

const STATE_TO_SNOW_CODE = Object.freeze({
  new: "1",
  in_progress: "2",
  on_hold: "3",
  resolved: "6",
  closed: "7",
  cancelled: "8"
});

const PROBLEM_STATE_SET = new Set(SERVIDORA_PROBLEM_STATES);
const REQUEST_STATE_SET = new Set(SERVIDORA_REQUEST_STATES);
const CATEGORY_SET = new Set(SERVIDORA_CATEGORIES);
const MODE_SET = new Set(SERVIDORA_MODES);
const SNOW_TABLE_SET = new Set(SERVIDORA_SNOW_TABLES);
const VALID_FLOW_TRIGGERS = new Set([
  "incident_created",
  "p1_opened",
  "sla_warning",
  "crm_deal_won",
  "catalog_requested",
  "manual"
]);
const VALID_NOTE_KINDS = new Set(["work_note", "comment", "ai_triage"]);
const SHA256_SIG_RE = /^sha256=([a-fA-F0-9]{64})$/;
const MIN_SECRET_LEN = 12;
const MAX_SECRET_LEN = 256;

// Default SLA targets (in minutes) by ITIL priority (1=Critical .. 5=Planning)
const DEFAULT_SLA_MINUTES = Object.freeze({
  1: { response: 15, resolution: 240 },
  2: { response: 30, resolution: 480 },
  3: { response: 120, resolution: 1440 },
  4: { response: 240, resolution: 4320 },
  5: { response: 480, resolution: 10080 }
});

const DEFAULT_CATALOG_ITEMS = Object.freeze([
  {
    slug: "customer-onboarding",
    name: "New Customer Workspace Onboarding",
    category: "onboarding",
    short_description: "Provision ZeroAuthy SSO, SalesCompel CRM handoff, Sophidora KB space, and Gidora project.",
    fulfillment_group: "customer-success",
    sla_hours: 24,
    form_schema: [
      { key: "account_name", label: "Account / Company Name", required: true },
      { key: "deal_id", label: "SalesCompel Deal ID", required: false },
      { key: "admin_email", label: "Primary Admin Email", required: true }
    ]
  },
  {
    slug: "zeroauthy-access",
    name: "ZeroAuthy SSO & Role Access Request",
    category: "access",
    short_description: "Request role elevation, MFA reset, or OIDC application binding in ZeroAuthy IdP.",
    fulfillment_group: "identity-ops",
    sla_hours: 4,
    form_schema: [
      { key: "target_role", label: "Requested Role", required: true },
      { key: "business_reason", label: "Justification", required: true }
    ]
  },
  {
    slug: "security-incident-report",
    name: "Report Security Alert / MicroSec Finding",
    category: "security",
    short_description: "Escalate a security anomaly, phishing report, or MicroSec receipt to SOC triage.",
    fulfillment_group: "soc-response",
    sla_hours: 1,
    form_schema: [
      { key: "affected_host", label: "Affected Service / Host", required: true },
      { key: "receipt_id", label: "awseal Receipt ID", required: false }
    ]
  },
  {
    slug: "workstation-hardware",
    name: "Workstation / Sovereign Node Provisioning",
    category: "hardware",
    short_description: "Provision an awnix office box, developer laptop, or AitherMesh device certificate.",
    fulfillment_group: "it-ops",
    sla_hours: 48,
    form_schema: [
      { key: "device_profile", label: "Device Profile (laptop / office-box / mesh)", required: true }
    ]
  }
]);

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
    (env && (env.SERVIDORA_SEAL_KEY || env.SESSION_SECRET || env.AITHER_BUSINESS_SYNC_SECRET)) ||
      "openaw-servidora-seal-v1"
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`servidora-seal:${seed}`));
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

export async function signServidoraWebhook(rawBody, secret) {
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

export async function verifyServidoraWebhookSignature(rawBody, signatureHeader, secret) {
  const sec = String(secret || "").trim();
  const sig = String(signatureHeader || "").trim();
  if (!sec || !sig || !SHA256_SIG_RE.test(sig)) return false;
  const expected = await signServidoraWebhook(rawBody, sec);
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

export function cleanServidoraHttpsUrl(raw) {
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

function parseJsonSafe(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function computeItilPriority(impact, urgency) {
  const imp = Math.max(1, Math.min(3, Number.parseInt(String(impact || 2), 10) || 2));
  const urg = Math.max(1, Math.min(3, Number.parseInt(String(urgency || 2), 10) || 2));
  const sum = imp + urg;
  if (sum <= 2) return 1; // P1 Critical
  if (sum === 3) return 2; // P2 High
  if (sum === 4) return 3; // P3 Moderate
  if (sum === 5) return 4; // P4 Low
  return 5; // P5 Planning
}

function normalizeIncidentState(raw, fallback = null) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return fallback;
  return INCIDENT_STATE_ALIASES.get(s) || null;
}

function normalizeCategory(raw, fallback = "inquiry") {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return fallback;
  return CATEGORY_SET.has(s) ? s : null;
}

function clampInt(raw, min, max, fallback) {
  const n = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function computeSlaTargetIso(createdAtIso, resolutionMinutes) {
  const baseMs = Date.parse(createdAtIso) || Date.now();
  return new Date(baseMs + Math.max(1, resolutionMinutes) * 60_000).toISOString();
}

export function evaluateSlaStatus(incident, nowMs = Date.now(), warnPct = 75) {
  if (!incident) return "on_track";
  const st = String(incident.state || "new").toLowerCase();
  const targetMs = Date.parse(incident.sla_target_at || "");
  if (!Number.isFinite(targetMs)) return "on_track";
  if (st === "resolved" || st === "closed") {
    const doneMs = Date.parse(incident.resolved_at || incident.updated_at || "") || nowMs;
    return doneMs <= targetMs ? "met" : "breached";
  }
  if (st === "cancelled") return "met";
  const startMs = Date.parse(incident.created_at || "") || nowMs;
  if (nowMs >= targetMs) return "breached";
  const total = Math.max(1, targetMs - startMs);
  const elapsedPct = ((nowMs - startMs) / total) * 100;
  return elapsedPct >= warnPct ? "at_risk" : "on_track";
}

// ── D1 Schema Initialization ──────────────────────────────────────────────

export async function ensureServidoraTables(env) {
  if (!env || !env.DB || servidoraTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS project_servidora_bindings (
      project_id TEXT PRIMARY KEY,
      servidora_url TEXT NOT NULL DEFAULT '',
      tenant_slug TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'sovereign_d1',
      webhook_secret_hash TEXT NOT NULL DEFAULT '',
      webhook_secret_enc TEXT NOT NULL DEFAULT '',
      api_token_enc TEXT NOT NULL DEFAULT '',
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      auto_triage_ai INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_servidora_incidents (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      number TEXT NOT NULL,
      short_description TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'new',
      impact INTEGER NOT NULL DEFAULT 2,
      urgency INTEGER NOT NULL DEFAULT 2,
      priority INTEGER NOT NULL DEFAULT 3,
      category TEXT NOT NULL DEFAULT 'inquiry',
      caller_id TEXT NOT NULL DEFAULT '',
      assigned_to TEXT NOT NULL DEFAULT '',
      assignment_group TEXT NOT NULL DEFAULT 'service-desk',
      sla_target_at TEXT NOT NULL DEFAULT '',
      sla_status TEXT NOT NULL DEFAULT 'on_track',
      linked_deal_id TEXT NOT NULL DEFAULT '',
      linked_gidora_key TEXT NOT NULL DEFAULT '',
      linked_kb_article_id TEXT NOT NULL DEFAULT '',
      linked_problem_id TEXT NOT NULL DEFAULT '',
      ai_triage_json TEXT NOT NULL DEFAULT '{}',
      external_sys_id TEXT NOT NULL DEFAULT '',
      external_url TEXT NOT NULL DEFAULT '',
      last_event_id TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT,
      UNIQUE(project_id, number)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_servidora_inc_proj_updated
       ON project_servidora_incidents(project_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_servidora_inc_proj_state_prio
       ON project_servidora_incidents(project_id, state, priority)`,
    `CREATE TABLE IF NOT EXISTS project_servidora_problems (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      number TEXT NOT NULL,
      short_description TEXT NOT NULL,
      root_cause TEXT NOT NULL DEFAULT '',
      workaround TEXT NOT NULL DEFAULT '',
      known_error INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL DEFAULT 'new',
      priority INTEGER NOT NULL DEFAULT 3,
      assigned_to TEXT NOT NULL DEFAULT '',
      linked_kb_article_id TEXT NOT NULL DEFAULT '',
      linked_gidora_key TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, number)
    )`,
    `CREATE TABLE IF NOT EXISTS project_servidora_catalog_items (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'inquiry',
      short_description TEXT NOT NULL DEFAULT '',
      fulfillment_group TEXT NOT NULL DEFAULT 'service-desk',
      sla_hours INTEGER NOT NULL DEFAULT 24,
      flow_id TEXT NOT NULL DEFAULT '',
      form_schema_json TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, slug)
    )`,
    `CREATE TABLE IF NOT EXISTS project_servidora_requests (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      number TEXT NOT NULL,
      catalog_item_id TEXT NOT NULL DEFAULT '',
      catalog_item_name TEXT NOT NULL DEFAULT '',
      requested_for TEXT NOT NULL DEFAULT '',
      justification TEXT NOT NULL DEFAULT '',
      variables_json TEXT NOT NULL DEFAULT '{}',
      approval_state TEXT NOT NULL DEFAULT 'requested',
      state TEXT NOT NULL DEFAULT 'open',
      linked_incident_id TEXT NOT NULL DEFAULT '',
      linked_deal_id TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, number)
    )`,
    `CREATE TABLE IF NOT EXISTS project_servidora_slas (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      table_name TEXT NOT NULL DEFAULT 'incident',
      priority_match TEXT NOT NULL DEFAULT '*',
      response_minutes INTEGER NOT NULL DEFAULT 60,
      resolution_minutes INTEGER NOT NULL DEFAULT 480,
      warn_pct INTEGER NOT NULL DEFAULT 75,
      escalation_channel_key TEXT NOT NULL DEFAULT 'general',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_servidora_flows (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      trigger_type TEXT NOT NULL DEFAULT 'incident_created',
      conditions_json TEXT NOT NULL DEFAULT '{}',
      actions_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      run_count INTEGER NOT NULL DEFAULT 0,
      last_run_at TEXT,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_servidora_work_notes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      record_table TEXT NOT NULL DEFAULT 'incident',
      record_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'work_note',
      author TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_servidora_notes_rec
       ON project_servidora_work_notes(project_id, record_table, record_id, created_at ASC)`,
    `CREATE TABLE IF NOT EXISTS project_servidora_events (
      project_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      record_number TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL,
      PRIMARY KEY (project_id, event_id)
    )`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  servidoraTablesReady.add(env.DB);
}

// ── Formatters ────────────────────────────────────────────────────────────

function formatBinding(row, projectSlug, origin) {
  const base = String(origin || "").replace(/\/+$/, "");
  const webhookPath = `/api/projects/${encodeURIComponent(projectSlug)}/integrations/servidora/webhook`;
  const webhookUrl = base ? `${base}${webhookPath}` : webhookPath;
  if (!row) {
    return {
      configured: false,
      mode: "sovereign_d1",
      servidora_url: "",
      tenant_slug: projectSlug,
      target_channel_key: "general",
      auto_triage_ai: true,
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
    servidora_url: row.servidora_url || "",
    tenant_slug: row.tenant_slug || projectSlug,
    target_channel_key: row.target_channel_key || "general",
    auto_triage_ai: Number(row.auto_triage_ai) === 1,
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

function formatIncident(row) {
  if (!row) return null;
  const liveSla = evaluateSlaStatus(row);
  return {
    id: row.id,
    sys_id: row.external_sys_id || row.id,
    project_id: row.project_id,
    number: row.number,
    short_description: row.short_description,
    description: row.description || "",
    state: row.state || "new",
    impact: Number(row.impact || 2),
    urgency: Number(row.urgency || 2),
    priority: Number(row.priority || 3),
    category: row.category || "inquiry",
    caller_id: row.caller_id || "",
    assigned_to: row.assigned_to || "",
    assignment_group: row.assignment_group || "service-desk",
    sla_target_at: row.sla_target_at || null,
    sla_status: liveSla,
    linked_deal_id: row.linked_deal_id || null,
    linked_gidora_key: row.linked_gidora_key || null,
    linked_kb_article_id: row.linked_kb_article_id || null,
    linked_problem_id: row.linked_problem_id || null,
    ai_triage: parseJsonSafe(row.ai_triage_json, null),
    external_url: row.external_url || null,
    last_event_id: row.last_event_id || null,
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    resolved_at: row.resolved_at || null
  };
}

function toServiceNowIncident(inc) {
  return {
    sys_id: inc.sys_id || inc.id,
    number: inc.number,
    short_description: inc.short_description,
    description: inc.description,
    state: STATE_TO_SNOW_CODE[inc.state] || "1",
    state_label: inc.state,
    impact: String(inc.impact),
    urgency: String(inc.urgency),
    priority: String(inc.priority),
    category: inc.category,
    caller_id: inc.caller_id,
    assigned_to: inc.assigned_to,
    assignment_group: inc.assignment_group,
    sla_due: inc.sla_target_at,
    u_sla_status: inc.sla_status,
    u_linked_deal_id: inc.linked_deal_id,
    u_linked_gidora_key: inc.linked_gidora_key,
    u_linked_kb_article_id: inc.linked_kb_article_id,
    sys_created_on: inc.created_at,
    sys_updated_on: inc.updated_at,
    resolved_at: inc.resolved_at
  };
}

function formatProblem(row) {
  if (!row) return null;
  return {
    id: row.id,
    sys_id: row.id,
    project_id: row.project_id,
    number: row.number,
    short_description: row.short_description,
    root_cause: row.root_cause || "",
    workaround: row.workaround || "",
    known_error: Boolean(row.known_error),
    state: row.state || "new",
    priority: Number(row.priority || 3),
    assigned_to: row.assigned_to || "",
    linked_kb_article_id: row.linked_kb_article_id || null,
    linked_gidora_key: row.linked_gidora_key || null,
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatCatalogItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    sys_id: row.id,
    project_id: row.project_id,
    slug: row.slug,
    name: row.name,
    category: row.category || "inquiry",
    short_description: row.short_description || "",
    fulfillment_group: row.fulfillment_group || "service-desk",
    sla_hours: Number(row.sla_hours || 24),
    flow_id: row.flow_id || null,
    form_schema: parseJsonSafe(row.form_schema_json, []),
    active: Boolean(row.active),
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    sys_id: row.id,
    project_id: row.project_id,
    number: row.number,
    catalog_item_id: row.catalog_item_id || null,
    catalog_item_name: row.catalog_item_name || "",
    requested_for: row.requested_for || "",
    justification: row.justification || "",
    variables: parseJsonSafe(row.variables_json, {}),
    approval_state: row.approval_state || "requested",
    state: row.state || "open",
    linked_incident_id: row.linked_incident_id || null,
    linked_deal_id: row.linked_deal_id || null,
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatSla(row) {
  if (!row) return null;
  return {
    id: row.id,
    sys_id: row.id,
    project_id: row.project_id,
    name: row.name,
    table_name: row.table_name || "incident",
    priority_match: row.priority_match || "*",
    response_minutes: Number(row.response_minutes || 60),
    resolution_minutes: Number(row.resolution_minutes || 480),
    warn_pct: Number(row.warn_pct || 75),
    escalation_channel_key: row.escalation_channel_key || "general",
    active: Boolean(row.active),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatFlow(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    name: row.name,
    trigger_type: row.trigger_type,
    conditions: parseJsonSafe(row.conditions_json, {}),
    actions: parseJsonSafe(row.actions_json, []),
    enabled: Boolean(row.enabled),
    run_count: Number(row.run_count || 0),
    last_run_at: row.last_run_at || null,
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatWorkNote(row) {
  if (!row) return null;
  return {
    id: row.id,
    record_table: row.record_table,
    record_id: row.record_id,
    kind: row.kind,
    author: row.author,
    body: row.body,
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

async function nextSequenceNumber(env, all, table, projectId, prefix, baseNum = 1000) {
  const rows = await all(
    env,
    `SELECT number FROM ${table} WHERE project_id = ? AND number LIKE ?`,
    projectId,
    `${prefix}%`
  );
  let maxN = baseNum;
  for (const r of rows) {
    const s = String(r.number || "");
    if (!s.startsWith(prefix)) continue;
    const n = Number.parseInt(s.slice(prefix.length), 10);
    if (Number.isFinite(n) && n > maxN) maxN = n;
  }
  return `${prefix}${String(maxN + 1).padStart(7, "0")}`;
}

async function resolveSlaMinutes(env, all, projectId, priority) {
  const rows = await all(
    env,
    "SELECT * FROM project_servidora_slas WHERE project_id = ? AND table_name = 'incident' AND active = 1",
    projectId
  );
  const pStr = String(priority);
  const exact = rows.find((r) => String(r.priority_match) === pStr);
  const wild = rows.find((r) => String(r.priority_match) === "*");
  const chosen = exact || wild;
  if (chosen) {
    return {
      response_minutes: Number(chosen.response_minutes || 60),
      resolution_minutes: Number(chosen.resolution_minutes || 480),
      warn_pct: Number(chosen.warn_pct || 75)
    };
  }
  const def = DEFAULT_SLA_MINUTES[priority] || DEFAULT_SLA_MINUTES[3];
  return { response_minutes: def.response, resolution_minutes: def.resolution, warn_pct: 75 };
}

async function ensureDefaultCatalogSeeded(env, { all, run, newId, nowIso }, projectId) {
  const existing = await all(
    env,
    "SELECT id FROM project_servidora_catalog_items WHERE project_id = ? LIMIT 1",
    projectId
  );
  if (existing.length > 0) return;
  const now = nowIso();
  for (const item of DEFAULT_CATALOG_ITEMS) {
    await run(
      env,
      `INSERT OR IGNORE INTO project_servidora_catalog_items
        (id, project_id, slug, name, category, short_description, fulfillment_group, sla_hours, flow_id, form_schema_json, active, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,1,'system:servidora',?,?)`,
      newId("sci"),
      projectId,
      item.slug,
      item.name,
      item.category,
      item.short_description,
      item.fulfillment_group,
      item.sla_hours,
      "",
      JSON.stringify(item.form_schema),
      now,
      now
    );
  }
}

// Deterministic + KB-grounded Aither AI triage (zero external egress by default)
async function runAitherIncidentTriage(env, all, projectId, incident, customTriageImpl = null) {
  const text = `${incident.short_description || ""} ${incident.description || ""}`.toLowerCase();

  let suggestedCategory = incident.category || "inquiry";
  let suggestedGroup = incident.assignment_group || "service-desk";
  let suggestedPriority = Number(incident.priority || 3);
  const reasons = [];

  if (/\b(breach|ransomware|malware|microsec|xss|sqli|cve|unauthorized|phish|exploit|intrusion|token leak)\b/.test(text)) {
    suggestedCategory = "security";
    suggestedGroup = "soc-response";
    suggestedPriority = Math.min(suggestedPriority, 1);
    reasons.push("Security / SOC keywords detected — escalated to P1 soc-response.");
  } else if (/\b(outage|down|503|502|cannot login|prod down|cluster crash|data loss)\b/.test(text)) {
    suggestedCategory = "network";
    suggestedGroup = "sre-oncall";
    suggestedPriority = Math.min(suggestedPriority, 1);
    reasons.push("Production availability keywords detected — escalated to P1 sre-oncall.");
  } else if (/\b(onboard|new customer|closed_won|provision workspace|kickoff)\b/.test(text)) {
    suggestedCategory = "onboarding";
    suggestedGroup = "customer-success";
    suggestedPriority = Math.min(suggestedPriority, 2);
    reasons.push("Customer onboarding workflow detected — routed to customer-success.");
  } else if (/\b(sso|oidc|zeroauthy|mfa|passkey|password|permission|rbac|403|401)\b/.test(text)) {
    suggestedCategory = "access";
    suggestedGroup = "identity-ops";
    suggestedPriority = Math.min(suggestedPriority, 2);
    reasons.push("Identity / ZeroAuthy access issue detected — routed to identity-ops.");
  } else if (/\b(bug|exception|crash|traceback|500|regression|ui broken)\b/.test(text)) {
    suggestedCategory = "software";
    suggestedGroup = "engineering-l2";
    reasons.push("Software defect indicators detected — candidate for Gidora escalation.");
  }

  // Query Sophidora KB articles in the same Space (if table exists) for S6 known-error grounding
  let suggestedKbArticles = [];
  try {
    const terms = [...new Set(
      text.replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length >= 4)
    )].slice(0, 6);
    const kbRows = await all(
      env,
      `SELECT id, article_number, title, summary, space_key, status
         FROM project_sophidora_articles
        WHERE project_id = ? AND status != 'archived'
        ORDER BY updated_at DESC LIMIT 40`,
      projectId
    );
    const scored = [];
    for (const kb of kbRows) {
      const hay = `${kb.title || ""} ${kb.summary || ""}`.toLowerCase();
      let hits = 0;
      for (const t of terms) {
        if (hay.includes(t)) hits += 1;
      }
      if (hits > 0) {
        scored.push({
          id: kb.id,
          article_number: kb.article_number,
          title: kb.title,
          space_key: kb.space_key,
          score: hits
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    suggestedKbArticles = scored.slice(0, 3);
    if (suggestedKbArticles.length > 0) {
      reasons.push(`Matched ${suggestedKbArticles.length} Sophidora KB article(s): ${suggestedKbArticles.map((k) => k.article_number).join(", ")}.`);
    }
  } catch {
    // Sophidora tables may not be initialized yet — non-fatal.
  }

  let triageResult = {
    engine: "aither-sovereign-triage-v1",
    triaged_at: new Date().toISOString(),
    suggested_priority: suggestedPriority,
    suggested_category: suggestedCategory,
    suggested_assignment_group: suggestedGroup,
    recommend_gidora_escalation: suggestedCategory === "software" || suggestedPriority === 1,
    suggested_kb_articles: suggestedKbArticles,
    reasons: reasons.length ? reasons : ["Standard service-desk triage applied."],
    next_steps: [
      `Assign to ${suggestedGroup} (P${suggestedPriority})`,
      suggestedKbArticles.length
        ? `Review linked Sophidora article ${suggestedKbArticles[0].article_number}: ${suggestedKbArticles[0].title}`
        : "Draft a Sophidora KB article once root cause & resolution are confirmed",
      suggestedCategory === "software" || suggestedPriority === 1
        ? "Escalate to Gidora engineering board if code fix is required"
        : "Confirm resolution with caller before closing incident"
    ]
  };

  if (typeof customTriageImpl === "function") {
    try {
      const extra = await customTriageImpl(incident, triageResult);
      if (extra && typeof extra === "object") {
        triageResult = { ...triageResult, ...extra };
      }
    } catch {
      // Fall back to deterministic triage on hook failure.
    }
  }
  return triageResult;
}

async function executeMatchingFlows(env, deps, project, triggerType, record) {
  const { all, run, newId, nowIso } = deps;
  const flows = await all(
    env,
    "SELECT * FROM project_servidora_flows WHERE project_id = ? AND trigger_type = ? AND enabled = 1",
    project.id,
    triggerType
  );
  const executed = [];
  const now = nowIso();

  for (const row of flows) {
    const cond = parseJsonSafe(row.conditions_json, {});
    if (cond.priority !== undefined && Number(record.priority) !== Number(cond.priority)) continue;
    if (cond.category && String(record.category || "").toLowerCase() !== String(cond.category).toLowerCase()) continue;

    const actions = parseJsonSafe(row.actions_json, []);
    const applied = [];
    for (const act of Array.isArray(actions) ? actions : []) {
      if (!act || typeof act !== "object") continue;
      if (act.type === "assign_group" && act.group && record.id) {
        await run(
          env,
          "UPDATE project_servidora_incidents SET assignment_group = ?, updated_at = ? WHERE id = ? AND project_id = ?",
          String(act.group).slice(0, 80),
          now,
          record.id,
          project.id
        );
        applied.push({ type: "assign_group", group: act.group });
      } else if (act.type === "set_state" && act.state && record.id) {
        const st = normalizeIncidentState(act.state);
        if (st) {
          await run(
            env,
            "UPDATE project_servidora_incidents SET state = ?, updated_at = ? WHERE id = ? AND project_id = ?",
            st,
            now,
            record.id,
            project.id
          );
          applied.push({ type: "set_state", state: st });
        }
      } else if (act.type === "add_work_note" && act.body && record.id) {
        await run(
          env,
          `INSERT INTO project_servidora_work_notes (id, project_id, record_table, record_id, kind, author, body, created_at)
           VALUES (?,?,?,?,?,?,?,?)`,
          newId("swn"),
          project.id,
          "incident",
          record.id,
          "work_note",
          `flow:${row.name}`,
          String(act.body).slice(0, 2000),
          now
        );
        applied.push({ type: "add_work_note" });
      }
    }

    await run(
      env,
      "UPDATE project_servidora_flows SET run_count = run_count + 1, last_run_at = ?, updated_at = ? WHERE id = ?",
      now,
      now,
      row.id
    );
    executed.push({ flow_id: row.id, name: row.name, applied });
  }
  return executed;
}

async function resolveWebhookSecret(env, binding) {
  if (!binding) return "";
  if (binding.webhook_secret_enc) {
    const unsealed = await unsealSecret(env, binding.webhook_secret_enc);
    if (unsealed) return unsealed;
  }
  const envSecret = String((env && env.SERVIDORA_WEBHOOK_SECRET) || "").trim();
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
  return (lead && lead.user_id) || "system:servidora";
}

function buildIncidentReceiptBody(inc, eventType) {
  const parts = [
    `[Servidora] **${inc.number}** ${inc.short_description} — P${inc.priority} \`${inc.state}\` (${inc.category})`
  ];
  if (inc.assignment_group) parts.push(`Group: \`${inc.assignment_group}\``);
  if (inc.sla_status && inc.sla_status !== "on_track") parts.push(`SLA: \`${inc.sla_status}\``);
  if (eventType) parts.push(`Event: \`${eventType}\``);
  return parts.join(" · ");
}

// ── Cross-Link Helper: CRM Deal -> Servidora Onboarding Incident ──────────

export async function createOnboardingIncidentFromDeal(env, deps, { project, deal, actorLogin = "salescompel" }) {
  if (!env || !env.DB || !project || !deal) return null;
  await ensureServidoraTables(env);
  const { all, one, run, newId, nowIso } = deps;
  const dealRef = String(deal.external_deal_id || deal.id || "").trim();
  if (dealRef) {
    const existing = await one(
      env,
      "SELECT * FROM project_servidora_incidents WHERE project_id = ? AND linked_deal_id = ? LIMIT 1",
      project.id,
      dealRef
    );
    if (existing) return formatIncident(existing);
  }
  const number = await nextSequenceNumber(env, all, "project_servidora_incidents", project.id, "INC");
  const now = nowIso();
  const sla = await resolveSlaMinutes(env, all, project.id, 2);
  const id = newId("inc");
  const title = `Customer Onboarding: ${deal.account_name || deal.title || dealRef || "New Account"}`;
  const desc = `Auto-created from SalesCompel CRM deal ${dealRef || deal.title} (${deal.stage || "closed_won"}). Provision ZeroAuthy SSO, Sophidora KB space, and Gidora project.`;

  await run(
    env,
    `INSERT INTO project_servidora_incidents
      (id, project_id, number, short_description, description, state, impact, urgency, priority, category,
       caller_id, assigned_to, assignment_group, sla_target_at, sla_status, linked_deal_id,
       linked_gidora_key, linked_kb_article_id, linked_problem_id, ai_triage_json, external_sys_id,
       external_url, last_event_id, created_by, created_at, updated_at, resolved_at)
     VALUES (?,?,?,?,?,'new',2,1,2,'onboarding',?,?,'customer-success',?,'on_track',?,'','','','{}','', '', '', ?, ?, ?, NULL)`,
    id,
    project.id,
    number,
    title.slice(0, 240),
    desc.slice(0, 8000),
    String(deal.contact_email || actorLogin).slice(0, 160),
    String(deal.owner_login || "").slice(0, 160),
    computeSlaTargetIso(now, sla.resolution_minutes),
    dealRef,
    String(actorLogin).slice(0, 80),
    now,
    now
  );
  const saved = await one(env, "SELECT * FROM project_servidora_incidents WHERE id = ?", id);
  return formatIncident(saved);
}

// ── Route Factory ─────────────────────────────────────────────────────────

export function createServidoraRoutes(deps) {
  const {
    json, fail, deny, one, all, run, newId, nowIso, readJson,
    can, isSiteAdmin, loadProject, projectBySlug, membershipOf,
    insertMessage, broadcast, emitWorkspaceEvent, appOrigin, audit,
    fetchImpl, triageImpl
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

  async function loadIncidentByRef(env, projectId, ref) {
    return await one(
      env,
      `SELECT * FROM project_servidora_incidents
        WHERE project_id = ? AND (id = ? OR UPPER(number) = UPPER(?) OR external_sys_id = ?)
        LIMIT 1`,
      projectId,
      ref,
      ref,
      ref
    );
  }

  async function createIncidentRecord(env, project, user, body) {
    const shortDesc = String(body.short_description || body.title || "").trim().slice(0, 240);
    if (shortDesc.length < 2) {
      fail(400, "invalid_short_description", "short_description must be at least 2 characters");
    }
    const description = String(body.description || "").trim().slice(0, 8000);
    const state = body.state !== undefined ? normalizeIncidentState(body.state) : "new";
    if (!state) fail(400, "invalid_state", `state must be one of: ${SERVIDORA_INCIDENT_STATES.join(", ")}`);

    const impact = clampInt(body.impact, 1, 3, 2);
    const urgency = clampInt(body.urgency, 1, 3, 2);
    const priority = body.priority !== undefined
      ? clampInt(body.priority, 1, 5, computeItilPriority(impact, urgency))
      : computeItilPriority(impact, urgency);

    const category = body.category !== undefined ? normalizeCategory(body.category) : "inquiry";
    if (!category) fail(400, "invalid_category", `category must be one of: ${SERVIDORA_CATEGORIES.join(", ")}`);

    const binding = await one(env, "SELECT * FROM project_servidora_bindings WHERE project_id = ?", project.id);
    const number = String(body.number || "").trim().toUpperCase()
      || await nextSequenceNumber(env, all, "project_servidora_incidents", project.id, "INC");

    const now = nowIso();
    const sla = await resolveSlaMinutes(env, all, project.id, priority);
    const slaTargetAt = computeSlaTargetIso(now, sla.resolution_minutes);
    const id = newId("inc");
    const callerId = String(body.caller_id || (user && (user.login || user.email || user.id)) || "").trim().slice(0, 160);
    const assignedTo = String(body.assigned_to || "").trim().slice(0, 160);
    const assignmentGroup = String(body.assignment_group || "service-desk").trim().slice(0, 80);
    const linkedDealId = String(body.linked_deal_id || "").trim().slice(0, 128);
    const linkedGidoraKey = String(body.linked_gidora_key || "").trim().toUpperCase().slice(0, 32);
    const linkedKbId = String(body.linked_kb_article_id || "").trim().slice(0, 128);
    const linkedProblemId = String(body.linked_problem_id || "").trim().slice(0, 128);
    const createdBy = String((user && (user.login || user.id)) || "servidora").slice(0, 80);
    const resolvedAt = (state === "resolved" || state === "closed") ? now : null;

    await run(
      env,
      `INSERT INTO project_servidora_incidents
        (id, project_id, number, short_description, description, state, impact, urgency, priority, category,
         caller_id, assigned_to, assignment_group, sla_target_at, sla_status, linked_deal_id,
         linked_gidora_key, linked_kb_article_id, linked_problem_id, ai_triage_json, external_sys_id,
         external_url, last_event_id, created_by, created_at, updated_at, resolved_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'on_track',?,?,?,?,'{}','', ?, '', ?, ?, ?, ?)`,
      id,
      project.id,
      number,
      shortDesc,
      description,
      state,
      impact,
      urgency,
      priority,
      category,
      callerId,
      assignedTo,
      assignmentGroup,
      slaTargetAt,
      linkedDealId,
      linkedGidoraKey,
      linkedKbId,
      linkedProblemId,
      binding && binding.servidora_url ? `${binding.servidora_url}/incident/${encodeURIComponent(number)}` : "",
      createdBy,
      now,
      now,
      resolvedAt
    );

    let saved = await one(env, "SELECT * FROM project_servidora_incidents WHERE id = ?", id);
    const flowsRun = await executeMatchingFlows(env, deps, project, "incident_created", saved);
    if (priority === 1) {
      const p1Flows = await executeMatchingFlows(env, deps, project, "p1_opened", saved);
      flowsRun.push(...p1Flows);
    }

    // Optional automatic Aither AI triage when enabled on binding or explicitly requested
    const wantAutoTriage = body.auto_triage === true || (binding && Number(binding.auto_triage_ai) === 1 && body.auto_triage !== false);
    if (wantAutoTriage) {
      const triage = await runAitherIncidentTriage(env, all, project.id, saved, triageImpl);
      await run(
        env,
        "UPDATE project_servidora_incidents SET ai_triage_json = ?, updated_at = ? WHERE id = ?",
        JSON.stringify(triage),
        nowIso(),
        id
      );
      await run(
        env,
        `INSERT INTO project_servidora_work_notes (id, project_id, record_table, record_id, kind, author, body, created_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        newId("swn"),
        project.id,
        "incident",
        id,
        "ai_triage",
        "aither-triage",
        `AI Triage: P${triage.suggested_priority} · ${triage.suggested_category} · ${triage.suggested_assignment_group}. ${triage.reasons.join(" ")}`,
        nowIso()
      );
    }

    saved = await one(env, "SELECT * FROM project_servidora_incidents WHERE id = ?", id);
    return { incident: formatIncident(saved), flows_executed: flowsRun };
  }

  async function proxyToLiveServidora(env, binding, method, pathAndQuery, bodyObj = null) {
    const base = cleanServidoraHttpsUrl(binding && binding.servidora_url);
    if (!base) fail(502, "invalid_servidora_upstream", "Live Servidora URL is not a valid public https:// endpoint");
    const token = binding && binding.api_token_enc ? await unsealSecret(env, binding.api_token_enc) : null;
    const headers = {
      accept: "application/json",
      "user-agent": "openaw-servidora-bridge/1.0"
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
      fail(502, "upstream_redirect_blocked", "Refusing HTTP redirect from live Servidora upstream");
    }
    const contentLen = Number.parseInt(String((upstream.headers && upstream.headers.get && upstream.headers.get("content-length")) || "0"), 10);
    if (Number.isFinite(contentLen) && contentLen > MAX_UPSTREAM_RESPONSE_BYTES) {
      fail(502, "upstream_payload_too_large", "Live Servidora upstream response exceeds 2 MiB cap");
    }
    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > MAX_UPSTREAM_RESPONSE_BYTES) {
      fail(502, "upstream_payload_too_large", "Live Servidora upstream response exceeds 2 MiB cap");
    }
    const text = new TextDecoder("utf-8").decode(buf);
    let parsed;
    try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = { raw: text.slice(0, 1000) }; }
    return json(parsed, upstream.status);
  }

  async function handleSnowTable({ req, env, user, url }, slug, tableName, sysId = null) {
    const table = String(tableName || "").trim().toLowerCase();
    if (!SNOW_TABLE_SET.has(table)) {
      fail(400, "invalid_table", `Unsupported table '${table}'. Supported: ${SERVIDORA_SNOW_TABLES.join(", ")}`);
    }
    const { project, membership } = await requireRead(env, user, slug);
    // Enforce write authentication & RBAC BEFORE live_proxy forwarding so anonymous/non-member callers
    // can never mutate an upstream Servidora instance using the Space's sealed api_token.
    if (req.method !== "GET" && req.method !== "HEAD") {
      if (!["POST", "PATCH", "PUT"].includes(req.method)) {
        fail(405, "method_not_allowed", `Unsupported method ${req.method} for table ${table}`);
      }
      if (!user) fail(401, "sign_in_required", "Sign in required to write to ServiceNow Table API");
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Space members, contributors, leads, or owners required");
      }
    }
    await ensureServidoraTables(env);

    const binding = await one(env, "SELECT * FROM project_servidora_bindings WHERE project_id = ?", project.id);
    if (binding && binding.mode === "live_proxy" && binding.servidora_url) {
      const qs = url.search || "";
      const targetPath = sysId
        ? `/api/now/table/${encodeURIComponent(table)}/${encodeURIComponent(sysId)}${qs}`
        : `/api/now/table/${encodeURIComponent(table)}${qs}`;
      const bodyObj = (req.method === "POST" || req.method === "PATCH" || req.method === "PUT")
        ? await readJson(req)
        : null;
      return await proxyToLiveServidora(env, binding, req.method, targetPath, bodyObj);
    }

    // Sovereign D1 ServiceNow-compatible Table API
    if (req.method === "GET") {
      const limit = Math.max(1, Math.min(200, parseInt(url.searchParams.get("sysparm_limit") || "50", 10) || 50));
      if (table === "incident") {
        if (sysId) {
          const row = await loadIncidentByRef(env, project.id, sysId);
          if (!row) fail(404, "not_found", `Incident '${sysId}' not found`);
          return json({ result: toServiceNowIncident(formatIncident(row)) });
        }
        const rows = await all(
          env,
          "SELECT * FROM project_servidora_incidents WHERE project_id = ? ORDER BY updated_at DESC LIMIT ?",
          project.id,
          limit
        );
        return json({ result: rows.map((r) => toServiceNowIncident(formatIncident(r))) });
      }
      if (table === "problem") {
        if (sysId) {
          const row = await one(env, "SELECT * FROM project_servidora_problems WHERE project_id = ? AND (id = ? OR UPPER(number) = UPPER(?)) LIMIT 1", project.id, sysId, sysId);
          if (!row) fail(404, "not_found", `Problem '${sysId}' not found`);
          return json({ result: formatProblem(row) });
        }
        const rows = await all(env, "SELECT * FROM project_servidora_problems WHERE project_id = ? ORDER BY updated_at DESC LIMIT ?", project.id, limit);
        return json({ result: rows.map(formatProblem) });
      }
      if (table === "sc_request") {
        if (sysId) {
          const row = await one(env, "SELECT * FROM project_servidora_requests WHERE project_id = ? AND (id = ? OR UPPER(number) = UPPER(?)) LIMIT 1", project.id, sysId, sysId);
          if (!row) fail(404, "not_found", `Request '${sysId}' not found`);
          return json({ result: formatRequest(row) });
        }
        const rows = await all(env, "SELECT * FROM project_servidora_requests WHERE project_id = ? ORDER BY updated_at DESC LIMIT ?", project.id, limit);
        return json({ result: rows.map(formatRequest) });
      }
      if (table === "sc_cat_item") {
        await ensureDefaultCatalogSeeded(env, deps, project.id);
        const rows = await all(env, "SELECT * FROM project_servidora_catalog_items WHERE project_id = ? AND active = 1 ORDER BY name ASC LIMIT ?", project.id, limit);
        return json({ result: rows.map(formatCatalogItem) });
      }
      if (table === "contract_sla") {
        const rows = await all(env, "SELECT * FROM project_servidora_slas WHERE project_id = ? ORDER BY created_at ASC LIMIT ?", project.id, limit);
        return json({ result: rows.map(formatSla) });
      }
    }

    if (!user) fail(401, "sign_in_required", "Sign in required to write to ServiceNow Table API");
    if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
      forbid("Space members, contributors, leads, or owners required");
    }

    if (req.method === "POST" && table === "incident") {
      const body = await readJson(req);
      const { incident } = await createIncidentRecord(env, project, user, body);
      return json({ result: toServiceNowIncident(incident) }, 201);
    }

    if ((req.method === "PATCH" || req.method === "PUT") && table === "incident" && sysId) {
      const existing = await loadIncidentByRef(env, project.id, sysId);
      if (!existing) fail(404, "not_found", `Incident '${sysId}' not found`);
      const body = await readJson(req);
      const nextState = body.state !== undefined ? normalizeIncidentState(body.state) : existing.state;
      if (!nextState) fail(400, "invalid_state", "Invalid incident state");
      const nextShort = body.short_description !== undefined ? String(body.short_description).trim().slice(0, 240) : existing.short_description;
      const nextDesc = body.description !== undefined ? String(body.description).trim().slice(0, 8000) : existing.description;
      const nextAssigned = body.assigned_to !== undefined ? String(body.assigned_to).trim().slice(0, 160) : existing.assigned_to;
      const nextGroup = body.assignment_group !== undefined ? String(body.assignment_group).trim().slice(0, 80) : existing.assignment_group;
      const nextPriority = body.priority !== undefined ? clampInt(body.priority, 1, 5, existing.priority) : existing.priority;
      const now = nowIso();
      const resolvedAt = (nextState === "resolved" || nextState === "closed") ? (existing.resolved_at || now) : existing.resolved_at;
      await run(
        env,
        `UPDATE project_servidora_incidents
            SET short_description = ?, description = ?, state = ?, assigned_to = ?,
                assignment_group = ?, priority = ?, resolved_at = ?, updated_at = ?
          WHERE id = ? AND project_id = ?`,
        nextShort,
        nextDesc,
        nextState,
        nextAssigned,
        nextGroup,
        nextPriority,
        resolvedAt,
        now,
        existing.id,
        project.id
      );
      const saved = await one(env, "SELECT * FROM project_servidora_incidents WHERE id = ?", existing.id);
      return json({ result: toServiceNowIncident(formatIncident(saved)) });
    }

    fail(405, "method_not_allowed", `Unsupported method ${req.method} for table ${table}`);
  }

  async function handleWebhookIntake({ req, env, ctx }, slug) {
    await ensureServidoraTables(env);
    const project = typeof projectBySlug === "function"
      ? await projectBySlug(env, slug)
      : await loadProject(env, slug).catch(() => null);
    if (!project) fail(404, "not_found", "Project not found");

    const binding = await one(env, "SELECT * FROM project_servidora_bindings WHERE project_id = ?", project.id);
    if (!binding || Number(binding.enabled) !== 1) {
      fail(403, "servidora_disabled", "Servidora webhook integration is not enabled for this Space");
    }
    const secret = await resolveWebhookSecret(env, binding);
    if (!secret) {
      fail(403, "webhook_secret_not_configured", "Refusing unsigned Servidora webhook: no secret configured");
    }

    const rawBody = await req.text();
    const byteLen = new TextEncoder().encode(rawBody).byteLength;
    if (byteLen === 0) fail(400, "empty_body", "Webhook body must not be empty");
    if (byteLen > SERVIDORA_MAX_BODY_BYTES) fail(413, "payload_too_large", "Servidora webhook exceeds 1 MiB limit");

    const sigHeader = req.headers.get("x-servidora-signature") || "";
    const validSig = await verifyServidoraWebhookSignature(rawBody, sigHeader, secret);
    if (!validSig) {
      fail(403, "signature_invalid", "Invalid or missing X-Servidora-Signature header");
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("not object");
    } catch {
      fail(400, "invalid_payload", "Servidora webhook payload must be a JSON object");
    }

    const rec = (payload.incident && typeof payload.incident === "object")
      ? payload.incident
      : (payload.record && typeof payload.record === "object" ? payload.record : payload);

    const eventType = String(payload.event_type || payload.event || req.headers.get("x-servidora-event") || "incident.updated").trim().slice(0, 80);
    const number = String(rec.number || payload.number || "").trim().toUpperCase();
    if (!number) fail(400, "invalid_payload", "Servidora webhook missing incident 'number'");

    let eventId = String(payload.event_id || payload.id || req.headers.get("x-servidora-event-id") || "").trim();
    if (!eventId) {
      eventId = `srv-${(await sha256Hex(rawBody)).slice(0, 12)}`;
    }

    const existing = await one(
      env,
      "SELECT * FROM project_servidora_incidents WHERE project_id = ? AND UPPER(number) = UPPER(?)",
      project.id,
      number
    );
    const priorEvent = await one(
      env,
      "SELECT event_id FROM project_servidora_events WHERE project_id = ? AND event_id = ?",
      project.id,
      eventId
    );
    if ((existing && existing.last_event_id === eventId) || priorEvent) {
      return json({
        ok: true,
        duplicate: true,
        verified: true,
        event_id: eventId,
        number,
        incident: formatIncident(existing)
      });
    }

    const now = nowIso();
    const id = existing ? existing.id : newId("inc");
    const shortDesc = String(rec.short_description || rec.title || (existing && existing.short_description) || number).trim().slice(0, 240);
    const description = String(rec.description || (existing && existing.description) || "").trim().slice(0, 8000);
    const state = normalizeIncidentState(rec.state, existing ? existing.state : "new") || "new";
    const impact = clampInt(rec.impact, 1, 3, existing ? existing.impact : 2);
    const urgency = clampInt(rec.urgency, 1, 3, existing ? existing.urgency : 2);
    const priority = rec.priority !== undefined ? clampInt(rec.priority, 1, 5, computeItilPriority(impact, urgency)) : computeItilPriority(impact, urgency);
    const category = normalizeCategory(rec.category, existing ? existing.category : "inquiry") || "inquiry";
    const callerId = String(rec.caller_id || (existing && existing.caller_id) || "").trim().slice(0, 160);
    const assignedTo = String(rec.assigned_to || (existing && existing.assigned_to) || "").trim().slice(0, 160);
    const assignmentGroup = String(rec.assignment_group || (existing && existing.assignment_group) || "service-desk").trim().slice(0, 80);
    const sla = await resolveSlaMinutes(env, all, project.id, priority);
    const slaTargetAt = (existing && existing.sla_target_at) || computeSlaTargetIso(now, sla.resolution_minutes);
    const externalUrl = cleanServidoraHttpsUrl(rec.external_url || rec.url || "")
      || (existing && existing.external_url)
      || (binding.servidora_url ? `${binding.servidora_url}/incident/${encodeURIComponent(number)}` : "");
    const resolvedAt = (state === "resolved" || state === "closed") ? ((existing && existing.resolved_at) || now) : null;

    await run(
      env,
      `INSERT INTO project_servidora_incidents
        (id, project_id, number, short_description, description, state, impact, urgency, priority, category,
         caller_id, assigned_to, assignment_group, sla_target_at, sla_status, linked_deal_id,
         linked_gidora_key, linked_kb_article_id, linked_problem_id, ai_triage_json, external_sys_id,
         external_url, last_event_id, created_by, created_at, updated_at, resolved_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'on_track',?,?,?,?,'{}',?,?,?,'servidora:webhook',?,?,?)
       ON CONFLICT(project_id, number) DO UPDATE SET
         short_description = excluded.short_description,
         description = excluded.description,
         state = excluded.state,
         impact = excluded.impact,
         urgency = excluded.urgency,
         priority = excluded.priority,
         category = excluded.category,
         caller_id = excluded.caller_id,
         assigned_to = excluded.assigned_to,
         assignment_group = excluded.assignment_group,
         external_url = excluded.external_url,
         last_event_id = excluded.last_event_id,
         resolved_at = excluded.resolved_at,
         updated_at = excluded.updated_at`,
      id,
      project.id,
      number,
      shortDesc,
      description,
      state,
      impact,
      urgency,
      priority,
      category,
      callerId,
      assignedTo,
      assignmentGroup,
      slaTargetAt,
      String(rec.linked_deal_id || (existing && existing.linked_deal_id) || ""),
      String(rec.linked_gidora_key || (existing && existing.linked_gidora_key) || ""),
      String(rec.linked_kb_article_id || (existing && existing.linked_kb_article_id) || ""),
      String(rec.linked_problem_id || (existing && existing.linked_problem_id) || ""),
      String(rec.sys_id || (existing && existing.external_sys_id) || ""),
      externalUrl,
      eventId,
      existing ? existing.created_at : now,
      now,
      resolvedAt
    );

    await run(
      env,
      `INSERT OR IGNORE INTO project_servidora_events (project_id, event_id, record_number, event_type, received_at)
       VALUES (?,?,?,?,?)`,
      project.id,
      eventId,
      number,
      eventType,
      now
    );

    const saved = await one(env, "SELECT * FROM project_servidora_incidents WHERE id = ?", id);
    const incident = formatIncident(saved);

    let postedMessage = null;
    const targetChannel = await resolveTargetChannel(env, deps, project.id, binding.target_channel_key);
    if (targetChannel && typeof insertMessage === "function") {
      const actorUserId = await resolveWebhookActorId(env, deps, project.id, binding);
      const embed = {
        type: "servidora_incident",
        incident_id: incident.id,
        number: incident.number,
        short_description: incident.short_description,
        state: incident.state,
        priority: incident.priority,
        category: incident.category,
        assignment_group: incident.assignment_group,
        sla_status: incident.sla_status,
        linked_deal_id: incident.linked_deal_id,
        linked_gidora_key: incident.linked_gidora_key,
        linked_kb_article_id: incident.linked_kb_article_id,
        external_url: incident.external_url,
        event_type: eventType,
        verified: true
      };
      postedMessage = await insertMessage(env, {
        channel: targetChannel,
        userId: actorUserId,
        body: buildIncidentReceiptBody(incident, eventType),
        embed
      });
      if (postedMessage && typeof broadcast === "function") {
        const bp = broadcast(env, targetChannel.id, { type: "message.created", message: postedMessage });
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(bp);
        else await bp;
      }
    }

    if (typeof emitWorkspaceEvent === "function") {
      try {
        await emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: (targetChannel && targetChannel.key) || binding.target_channel_key || "general",
          eventType: `servidora.incident.${incident.state}`,
          entityKind: "servidora_incident",
          entityId: incident.id,
          actor: { id: null, login: "servidora", name: "Servidora" },
          payload: {
            event_id: eventId,
            number: incident.number,
            priority: incident.priority,
            state: incident.state,
            verified: true
          }
        });
      } catch {}
    }

    return json({ ok: true, duplicate: false, verified: true, event_id: eventId, incident, message: postedMessage });
  }

  return [
    // ----- Integration Binding (Lead-Only, Masked Secrets) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/integrations\/servidora$/, async ({ env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to inspect Servidora settings");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can view Servidora integration settings");
      }
      await ensureServidoraTables(env);
      const row = await one(env, "SELECT * FROM project_servidora_bindings WHERE project_id = ?", project.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        binding: formatBinding(row, project.slug, origin)
      });
    }],

    ["PUT", /^\/api\/projects\/([\w-]+)\/integrations\/servidora$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to configure Servidora integration");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can configure Servidora integration");
      }
      await ensureServidoraTables(env);
      const body = await readJson(req);
      const existing = await one(env, "SELECT * FROM project_servidora_bindings WHERE project_id = ?", project.id);

      const mode = body.mode !== undefined
        ? String(body.mode).trim().toLowerCase()
        : (existing ? existing.mode : "sovereign_d1");
      if (!MODE_SET.has(mode)) fail(400, "invalid_mode", `mode must be one of: ${SERVIDORA_MODES.join(", ")}`);

      let servidoraUrl = existing ? String(existing.servidora_url || "") : "";
      if (body.servidora_url !== undefined) {
        const rawUrl = String(body.servidora_url || "").trim();
        if (!rawUrl) {
          servidoraUrl = "";
        } else {
          const cleaned = cleanServidoraHttpsUrl(rawUrl);
          if (!cleaned) fail(400, "invalid_servidora_url", "servidora_url must be a public https:// URL");
          servidoraUrl = cleaned;
        }
      }
      if (mode === "live_proxy" && !servidoraUrl) {
        fail(400, "invalid_servidora_url", "live_proxy mode requires a valid public https:// servidora_url");
      }

      const enabled = body.enabled !== undefined ? Boolean(body.enabled) : (existing ? Number(existing.enabled) === 1 : true);
      const autoTriageAi = body.auto_triage_ai !== undefined ? Boolean(body.auto_triage_ai) : (existing ? Number(existing.auto_triage_ai) === 1 : true);
      const tenantSlug = body.tenant_slug !== undefined
        ? String(body.tenant_slug || "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").slice(0, 64)
        : (existing ? existing.tenant_slug : project.slug);
      const targetChannelKey = body.target_channel_key !== undefined
        ? cleanChannelKey(body.target_channel_key, "general")
        : cleanChannelKey(existing && existing.target_channel_key, "general");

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
      const updatedBy = String(user.login || user.id || "").slice(0, 80);
      await run(
        env,
        `INSERT INTO project_servidora_bindings
          (project_id, servidora_url, tenant_slug, mode, webhook_secret_hash, webhook_secret_enc,
           api_token_enc, target_channel_key, auto_triage_ai, enabled, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           servidora_url = excluded.servidora_url,
           tenant_slug = excluded.tenant_slug,
           mode = excluded.mode,
           webhook_secret_hash = excluded.webhook_secret_hash,
           webhook_secret_enc = excluded.webhook_secret_enc,
           api_token_enc = excluded.api_token_enc,
           target_channel_key = excluded.target_channel_key,
           auto_triage_ai = excluded.auto_triage_ai,
           enabled = excluded.enabled,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        servidoraUrl,
        tenantSlug || project.slug,
        mode,
        webhookSecretHash,
        webhookSecretEnc,
        apiTokenEnc,
        targetChannelKey,
        autoTriageAi ? 1 : 0,
        enabled ? 1 : 0,
        updatedBy,
        existing ? existing.created_at : now,
        now
      );

      const saved = await one(env, "SELECT * FROM project_servidora_bindings WHERE project_id = ?", project.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "servidora.configure",
          target: servidoraUrl || project.slug,
          detail: { mode, enabled, auto_triage_ai: autoTriageAi }
        });
      }
      return json({ ok: true, binding: formatBinding(saved, project.slug, origin) });
    }],

    // ----- Signed Webhooks -----
    ["POST", /^\/api\/projects\/([\w-]+)\/integrations\/servidora\/webhook$/, handleWebhookIntake],
    ["POST", /^\/integrations\/servidora\/webhook$/, async ({ req, env, ctx, url }) => {
      const slug = String(url.searchParams.get("project") || url.searchParams.get("slug") || req.headers.get("x-openaw-project") || "").trim();
      if (!slug || !/^[\w-]+$/.test(slug)) fail(400, "missing_project", "Specify ?project=<slug> or X-OpenAW-Project header");
      return await handleWebhookIntake({ req, env, ctx }, slug);
    }],

    // ----- Self-Service Portal Overview -----
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/portal$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      await ensureDefaultCatalogSeeded(env, deps, project.id);

      const [binding, incRows, reqRows, catRows, slaRows, flowRows] = await Promise.all([
        one(env, "SELECT * FROM project_servidora_bindings WHERE project_id = ?", project.id),
        all(env, "SELECT * FROM project_servidora_incidents WHERE project_id = ? ORDER BY priority ASC, updated_at DESC LIMIT 50", project.id),
        all(env, "SELECT * FROM project_servidora_requests WHERE project_id = ? ORDER BY updated_at DESC LIMIT 30", project.id),
        all(env, "SELECT * FROM project_servidora_catalog_items WHERE project_id = ? AND active = 1 ORDER BY name ASC LIMIT 50", project.id),
        all(env, "SELECT * FROM project_servidora_slas WHERE project_id = ? AND active = 1 ORDER BY created_at ASC LIMIT 30", project.id),
        all(env, "SELECT * FROM project_servidora_flows WHERE project_id = ? ORDER BY created_at DESC LIMIT 30", project.id)
      ]);
      const incidents = incRows.map(formatIncident);
      const summary = {
        total_incidents: incidents.length,
        open_incidents: incidents.filter((i) => !["resolved", "closed", "cancelled"].includes(i.state)).length,
        p1_open: incidents.filter((i) => i.priority === 1 && !["resolved", "closed", "cancelled"].includes(i.state)).length,
        sla_at_risk: incidents.filter((i) => i.sla_status === "at_risk").length,
        sla_breached: incidents.filter((i) => i.sla_status === "breached").length,
        open_requests: reqRows.filter((r) => !["fulfilled", "closed_incomplete", "cancelled"].includes(r.state)).length
      };
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        mode: (binding && binding.mode) || "sovereign_d1",
        servidora_url: (binding && binding.servidora_url) || "",
        webhook_url: formatBinding(binding, project.slug, origin).webhook_url,
        summary,
        catalog: catRows.map(formatCatalogItem),
        incidents,
        requests: reqRows.map(formatRequest),
        slas: slaRows.map(formatSla),
        flows: flowRows.map(formatFlow)
      });
    }],

    // ----- Incidents CRUD -----
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/incidents$/, async ({ env, user, url }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      const stateRaw = String(url.searchParams.get("state") || "").trim();
      const prioRaw = String(url.searchParams.get("priority") || "").trim();
      const catRaw = String(url.searchParams.get("category") || "").trim().toLowerCase();
      const groupRaw = String(url.searchParams.get("assignment_group") || "").trim().toLowerCase();
      const dealRaw = String(url.searchParams.get("linked_deal_id") || "").trim();
      const qRaw = String(url.searchParams.get("q") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, parseInt(url.searchParams.get("limit") || "50", 10) || 50));

      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (stateRaw) {
        const st = normalizeIncidentState(stateRaw);
        clauses.push("LOWER(state) = ?");
        binds.push(st || stateRaw.toLowerCase());
      }
      if (prioRaw) {
        clauses.push("priority = ?");
        binds.push(clampInt(prioRaw, 1, 5, 3));
      }
      if (catRaw) {
        clauses.push("LOWER(category) = ?");
        binds.push(catRaw);
      }
      if (groupRaw) {
        clauses.push("LOWER(assignment_group) = ?");
        binds.push(groupRaw);
      }
      if (dealRaw) {
        clauses.push("linked_deal_id = ?");
        binds.push(dealRaw);
      }
      if (qRaw) {
        const like = `%${qRaw}%`;
        clauses.push("(LOWER(number) LIKE ? OR LOWER(short_description) LIKE ? OR LOWER(description) LIKE ?)");
        binds.push(like, like, like);
      }
      const rows = await all(
        env,
        `SELECT * FROM project_servidora_incidents WHERE ${clauses.join(" AND ")} ORDER BY priority ASC, updated_at DESC LIMIT ?`,
        ...binds,
        limit
      );
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        incidents: rows.map(formatIncident)
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/incidents$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to open a Servidora incident");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space members, contributors, leads, or owners can open Servidora incidents");
      }
      await ensureServidoraTables(env);
      const body = await readJson(req);
      const { incident, flows_executed } = await createIncidentRecord(env, project, user, body);

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "servidora.incident.create",
          target: incident.number,
          detail: { priority: incident.priority, category: incident.category }
        });
      }
      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: "general",
            eventType: "servidora.incident.created",
            entityKind: "servidora_incident",
            entityId: incident.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: { number: incident.number, short_description: incident.short_description, priority: incident.priority }
          });
        } catch {}
      }
      return json({ ok: true, incident, flows_executed }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/incidents\/([\w-]+)$/, async ({ env, user }, slug, incRef) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      const row = await loadIncidentByRef(env, project.id, incRef);
      if (!row) fail(404, "incident_not_found", `Servidora incident '${incRef}' not found`);
      const notes = await all(
        env,
        "SELECT * FROM project_servidora_work_notes WHERE project_id = ? AND record_table = 'incident' AND record_id = ? ORDER BY created_at ASC",
        project.id,
        row.id
      );
      return json({ ok: true, incident: formatIncident(row), notes: notes.map(formatWorkNote) });
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/servidora\/incidents\/([\w-]+)$/, async ({ req, env, user }, slug, incRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to update a Servidora incident");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space members, contributors, leads, or owners can update Servidora incidents");
      }
      await ensureServidoraTables(env);
      const existing = await loadIncidentByRef(env, project.id, incRef);
      if (!existing) fail(404, "incident_not_found", `Servidora incident '${incRef}' not found`);

      const body = await readJson(req);
      let nextShort = existing.short_description;
      if (body.short_description !== undefined) {
        nextShort = String(body.short_description || "").trim().slice(0, 240);
        if (nextShort.length < 2) fail(400, "invalid_short_description", "short_description must be at least 2 characters");
      }
      const nextDesc = body.description !== undefined ? String(body.description || "").trim().slice(0, 8000) : existing.description;
      let nextState = existing.state;
      if (body.state !== undefined) {
        const st = normalizeIncidentState(body.state);
        if (!st) fail(400, "invalid_state", `state must be one of: ${SERVIDORA_INCIDENT_STATES.join(", ")}`);
        nextState = st;
      }
      const nextImpact = body.impact !== undefined ? clampInt(body.impact, 1, 3, existing.impact) : existing.impact;
      const nextUrgency = body.urgency !== undefined ? clampInt(body.urgency, 1, 3, existing.urgency) : existing.urgency;
      const nextPriority = body.priority !== undefined
        ? clampInt(body.priority, 1, 5, existing.priority)
        : (body.impact !== undefined || body.urgency !== undefined ? computeItilPriority(nextImpact, nextUrgency) : existing.priority);
      let nextCategory = existing.category;
      if (body.category !== undefined) {
        const c = normalizeCategory(body.category, null);
        if (!c) fail(400, "invalid_category", `category must be one of: ${SERVIDORA_CATEGORIES.join(", ")}`);
        nextCategory = c;
      }
      const nextAssigned = body.assigned_to !== undefined ? String(body.assigned_to || "").trim().slice(0, 160) : existing.assigned_to;
      const nextGroup = body.assignment_group !== undefined ? String(body.assignment_group || "").trim().slice(0, 80) : existing.assignment_group;
      const nextDeal = body.linked_deal_id !== undefined ? String(body.linked_deal_id || "").trim().slice(0, 128) : existing.linked_deal_id;
      const nextGidora = body.linked_gidora_key !== undefined ? String(body.linked_gidora_key || "").trim().toUpperCase().slice(0, 32) : existing.linked_gidora_key;
      const nextKb = body.linked_kb_article_id !== undefined ? String(body.linked_kb_article_id || "").trim().slice(0, 128) : existing.linked_kb_article_id;
      const nextProblem = body.linked_problem_id !== undefined ? String(body.linked_problem_id || "").trim().slice(0, 128) : existing.linked_problem_id;

      const now = nowIso();
      const resolvedAt = (nextState === "resolved" || nextState === "closed")
        ? (existing.resolved_at || now)
        : (nextState === "new" || nextState === "in_progress" ? null : existing.resolved_at);

      await run(
        env,
        `UPDATE project_servidora_incidents SET
          short_description = ?, description = ?, state = ?, impact = ?, urgency = ?, priority = ?,
          category = ?, assigned_to = ?, assignment_group = ?, linked_deal_id = ?,
          linked_gidora_key = ?, linked_kb_article_id = ?, linked_problem_id = ?,
          resolved_at = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`,
        nextShort,
        nextDesc,
        nextState,
        nextImpact,
        nextUrgency,
        nextPriority,
        nextCategory,
        nextAssigned,
        nextGroup,
        nextDeal,
        nextGidora,
        nextKb,
        nextProblem,
        resolvedAt,
        now,
        existing.id,
        project.id
      );

      const saved = await one(env, "SELECT * FROM project_servidora_incidents WHERE id = ?", existing.id);
      return json({ ok: true, incident: formatIncident(saved) });
    }],

    // ----- Work Notes & Comments -----
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/incidents\/([\w-]+)\/notes$/, async ({ env, user }, slug, incRef) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      const inc = await loadIncidentByRef(env, project.id, incRef);
      if (!inc) fail(404, "incident_not_found", `Servidora incident '${incRef}' not found`);
      const rows = await all(
        env,
        "SELECT * FROM project_servidora_work_notes WHERE project_id = ? AND record_table = 'incident' AND record_id = ? ORDER BY created_at ASC",
        project.id,
        inc.id
      );
      return json({ ok: true, incident_number: inc.number, notes: rows.map(formatWorkNote) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/incidents\/([\w-]+)\/notes$/, async ({ req, env, user }, slug, incRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to add a work note");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space members, contributors, leads, or owners can add work notes");
      }
      await ensureServidoraTables(env);
      const inc = await loadIncidentByRef(env, project.id, incRef);
      if (!inc) fail(404, "incident_not_found", `Servidora incident '${incRef}' not found`);
      const body = await readJson(req);
      const text = String(body.body || "").trim().slice(0, 4000);
      if (!text) fail(400, "invalid_body", "Work note body is required");
      const kind = VALID_NOTE_KINDS.has(String(body.kind || "work_note").toLowerCase())
        ? String(body.kind || "work_note").toLowerCase()
        : "work_note";
      const id = newId("swn");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_servidora_work_notes (id, project_id, record_table, record_id, kind, author, body, created_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        "incident",
        inc.id,
        kind,
        String(user.login || user.id || "member").slice(0, 80),
        text,
        now
      );
      await run(env, "UPDATE project_servidora_incidents SET updated_at = ? WHERE id = ?", now, inc.id);
      const saved = await one(env, "SELECT * FROM project_servidora_work_notes WHERE id = ?", id);
      return json({ ok: true, note: formatWorkNote(saved) }, 201);
    }],

    // ----- Aither AI Triage Hook -----
    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/incidents\/([\w-]+)\/triage$/, async ({ req, env, user }, slug, incRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to run Aither AI triage");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Space members, contributors, leads, or owners required");
      }
      await ensureServidoraTables(env);
      const inc = await loadIncidentByRef(env, project.id, incRef);
      if (!inc) fail(404, "incident_not_found", `Servidora incident '${incRef}' not found`);

      let applySuggestions = false;
      try {
        const b = await req.json();
        applySuggestions = Boolean(b && b.apply);
      } catch {}

      const triage = await runAitherIncidentTriage(env, all, project.id, inc, triageImpl);
      const now = nowIso();
      if (applySuggestions) {
        const topKb = triage.suggested_kb_articles && triage.suggested_kb_articles[0]
          ? triage.suggested_kb_articles[0].article_number
          : inc.linked_kb_article_id;
        await run(
          env,
          `UPDATE project_servidora_incidents
              SET priority = ?, category = ?, assignment_group = ?, linked_kb_article_id = ?, ai_triage_json = ?, updated_at = ?
            WHERE id = ? AND project_id = ?`,
          triage.suggested_priority,
          triage.suggested_category,
          triage.suggested_assignment_group,
          topKb || "",
          JSON.stringify(triage),
          now,
          inc.id,
          project.id
        );
      } else {
        await run(
          env,
          "UPDATE project_servidora_incidents SET ai_triage_json = ?, updated_at = ? WHERE id = ? AND project_id = ?",
          JSON.stringify(triage),
          now,
          inc.id,
          project.id
        );
      }
      await run(
        env,
        `INSERT INTO project_servidora_work_notes (id, project_id, record_table, record_id, kind, author, body, created_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        newId("swn"),
        project.id,
        "incident",
        inc.id,
        "ai_triage",
        "aither-triage",
        `Aither AI Triage (${applySuggestions ? "applied" : "advisory"}): P${triage.suggested_priority} · ${triage.suggested_category} · ${triage.suggested_assignment_group}. ${triage.reasons.join(" ")}`,
        now
      );
      const saved = await one(env, "SELECT * FROM project_servidora_incidents WHERE id = ?", inc.id);
      return json({ ok: true, applied: applySuggestions, triage, incident: formatIncident(saved) });
    }],

    // ----- Cross-Link: Escalate Incident -> Gidora Engineering Bug -----
    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/incidents\/([\w-]+)\/escalate-gidora$/, async ({ env, user }, slug, incRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to escalate to Gidora");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Space members, contributors, leads, or owners required");
      }
      await ensureServidoraTables(env);
      await ensureGidoraTables(env);
      const inc = await loadIncidentByRef(env, project.id, incRef);
      if (!inc) fail(404, "incident_not_found", `Servidora incident '${incRef}' not found`);

      if (inc.linked_gidora_key) {
        const existingIssue = await one(
          env,
          "SELECT * FROM project_gidora_issues WHERE project_id = ? AND UPPER(issue_key) = UPPER(?)",
          project.id,
          inc.linked_gidora_key
        );
        if (existingIssue) {
          return json({ ok: true, already_linked: true, gidora_issue_key: existingIssue.issue_key, incident: formatIncident(inc) });
        }
      }

      const gBinding = await one(env, "SELECT gidora_project_key FROM project_gidora_bindings WHERE project_id = ?", project.id);
      const pKey = (gBinding && gBinding.gidora_project_key) || "GID";
      const existingKeys = await all(env, "SELECT issue_key FROM project_gidora_issues WHERE project_id = ? AND issue_key LIKE ?", project.id, `${pKey}-%`);
      let maxN = 0;
      for (const r of existingKeys) {
        const n = parseInt(String(r.issue_key || "").slice(pKey.length + 1), 10);
        if (Number.isFinite(n) && n > maxN) maxN = n;
      }
      const issueKey = `${pKey}-${maxN + 1}`;
      const issueId = newId("gis");
      const now = nowIso();
      const gPriority = Number(inc.priority) === 1 ? "critical" : Number(inc.priority) === 2 ? "high" : "medium";

      await run(
        env,
        `INSERT INTO project_gidora_issues
          (id, project_id, issue_key, summary, description, status, priority, issue_type,
           assignee, reporter, sprint, labels, story_points, external_url, last_event_id,
           created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,'todo',?,'bug',?,?,?,'["servidora-escalation"]',NULL,'','',?,?,?)`,
        issueId,
        project.id,
        issueKey,
        `[${inc.number}] ${inc.short_description}`.slice(0, 240),
        `Escalated from Servidora incident ${inc.number} (P${inc.priority} · ${inc.category}).\n\n${inc.description || ""}`.slice(0, 8000),
        gPriority,
        inc.assigned_to || "",
        String(user.login || user.id || ""),
        "",
        String(user.login || user.id || ""),
        now,
        now
      );

      await run(
        env,
        "UPDATE project_servidora_incidents SET linked_gidora_key = ?, updated_at = ? WHERE id = ?",
        issueKey,
        now,
        inc.id
      );
      await run(
        env,
        `INSERT INTO project_servidora_work_notes (id, project_id, record_table, record_id, kind, author, body, created_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        newId("swn"),
        project.id,
        "incident",
        inc.id,
        "work_note",
        String(user.login || user.id || ""),
        `Escalated to Gidora engineering issue ${issueKey}.`,
        now
      );

      const savedInc = await one(env, "SELECT * FROM project_servidora_incidents WHERE id = ?", inc.id);
      return json({ ok: true, already_linked: false, gidora_issue_key: issueKey, gidora_issue_id: issueId, incident: formatIncident(savedInc) }, 201);
    }],

    // ----- Problems -----
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/problems$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      const rows = await all(env, "SELECT * FROM project_servidora_problems WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", project.id);
      return json({ ok: true, problems: rows.map(formatProblem) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/problems$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to create a Servidora problem");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureServidoraTables(env);
      const body = await readJson(req);
      const shortDesc = String(body.short_description || "").trim().slice(0, 240);
      if (shortDesc.length < 2) fail(400, "invalid_short_description", "short_description must be at least 2 characters");
      const state = body.state ? String(body.state).toLowerCase() : "new";
      if (!PROBLEM_STATE_SET.has(state)) fail(400, "invalid_state", `state must be one of: ${SERVIDORA_PROBLEM_STATES.join(", ")}`);
      const number = await nextSequenceNumber(env, all, "project_servidora_problems", project.id, "PRB");
      const id = newId("prb");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_servidora_problems
          (id, project_id, number, short_description, root_cause, workaround, known_error, state, priority,
           assigned_to, linked_kb_article_id, linked_gidora_key, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        number,
        shortDesc,
        String(body.root_cause || "").trim().slice(0, 4000),
        String(body.workaround || "").trim().slice(0, 4000),
        body.known_error ? 1 : 0,
        state,
        clampInt(body.priority, 1, 5, 3),
        String(body.assigned_to || "").trim().slice(0, 160),
        String(body.linked_kb_article_id || "").trim().slice(0, 128),
        String(body.linked_gidora_key || "").trim().toUpperCase().slice(0, 32),
        String(user.login || user.id || "").slice(0, 80),
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_servidora_problems WHERE id = ?", id);
      return json({ ok: true, problem: formatProblem(saved) }, 201);
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/servidora\/problems\/([\w-]+)$/, async ({ req, env, user }, slug, prbRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to update a problem");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureServidoraTables(env);
      const existing = await one(env, "SELECT * FROM project_servidora_problems WHERE project_id = ? AND (id = ? OR UPPER(number) = UPPER(?)) LIMIT 1", project.id, prbRef, prbRef);
      if (!existing) fail(404, "problem_not_found", `Problem '${prbRef}' not found`);
      const body = await readJson(req);
      const nextState = body.state !== undefined ? String(body.state).toLowerCase() : existing.state;
      if (!PROBLEM_STATE_SET.has(nextState)) fail(400, "invalid_state", "Invalid problem state");
      const now = nowIso();
      await run(
        env,
        `UPDATE project_servidora_problems
            SET short_description = ?, root_cause = ?, workaround = ?, known_error = ?, state = ?,
                priority = ?, assigned_to = ?, linked_kb_article_id = ?, linked_gidora_key = ?, updated_at = ?
          WHERE id = ? AND project_id = ?`,
        body.short_description !== undefined ? String(body.short_description).trim().slice(0, 240) : existing.short_description,
        body.root_cause !== undefined ? String(body.root_cause).trim().slice(0, 4000) : existing.root_cause,
        body.workaround !== undefined ? String(body.workaround).trim().slice(0, 4000) : existing.workaround,
        body.known_error !== undefined ? (body.known_error ? 1 : 0) : existing.known_error,
        nextState,
        body.priority !== undefined ? clampInt(body.priority, 1, 5, existing.priority) : existing.priority,
        body.assigned_to !== undefined ? String(body.assigned_to).trim().slice(0, 160) : existing.assigned_to,
        body.linked_kb_article_id !== undefined ? String(body.linked_kb_article_id).trim().slice(0, 128) : existing.linked_kb_article_id,
        body.linked_gidora_key !== undefined ? String(body.linked_gidora_key).trim().toUpperCase().slice(0, 32) : existing.linked_gidora_key,
        now,
        existing.id,
        project.id
      );
      const saved = await one(env, "SELECT * FROM project_servidora_problems WHERE id = ?", existing.id);
      return json({ ok: true, problem: formatProblem(saved) });
    }],

    // ----- Service Catalog & Requests -----
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/catalog$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      await ensureDefaultCatalogSeeded(env, deps, project.id);
      const rows = await all(env, "SELECT * FROM project_servidora_catalog_items WHERE project_id = ? AND active = 1 ORDER BY name ASC", project.id);
      return json({ ok: true, items: rows.map(formatCatalogItem) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/catalog$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to manage service catalog");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) forbid("Leads/owners only");
      await ensureServidoraTables(env);
      const body = await readJson(req);
      const name = String(body.name || "").trim().slice(0, 120);
      if (name.length < 2) fail(400, "invalid_name", "Catalog item name must be at least 2 characters");
      const itemSlug = String(body.slug || name).trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
      const cat = normalizeCategory(body.category, "inquiry") || "inquiry";
      const id = newId("sci");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_servidora_catalog_items
          (id, project_id, slug, name, category, short_description, fulfillment_group, sla_hours, flow_id, form_schema_json, active, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?)`,
        id,
        project.id,
        itemSlug || id,
        name,
        cat,
        String(body.short_description || "").trim().slice(0, 400),
        String(body.fulfillment_group || "service-desk").trim().slice(0, 80),
        clampInt(body.sla_hours, 1, 720, 24),
        String(body.flow_id || "").trim().slice(0, 80),
        JSON.stringify(Array.isArray(body.form_schema) ? body.form_schema : []),
        String(user.login || user.id || "").slice(0, 80),
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_servidora_catalog_items WHERE id = ?", id);
      return json({ ok: true, item: formatCatalogItem(saved) }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/requests$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      const rows = await all(env, "SELECT * FROM project_servidora_requests WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", project.id);
      return json({ ok: true, requests: rows.map(formatRequest) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/requests$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to submit a catalog request");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureServidoraTables(env);
      await ensureDefaultCatalogSeeded(env, deps, project.id);
      const body = await readJson(req);

      let catItem = null;
      const itemRef = String(body.catalog_item_id || body.catalog_item_slug || "").trim();
      if (itemRef) {
        catItem = await one(
          env,
          "SELECT * FROM project_servidora_catalog_items WHERE project_id = ? AND (id = ? OR slug = ?) LIMIT 1",
          project.id,
          itemRef,
          itemRef
        );
      }
      const itemName = (catItem && catItem.name) || String(body.catalog_item_name || "Service Request").trim().slice(0, 120);
      const number = await nextSequenceNumber(env, all, "project_servidora_requests", project.id, "REQ");
      const id = newId("req");
      const now = nowIso();
      let linkedIncidentId = "";

      if (body.create_incident !== false && catItem && catItem.category === "onboarding") {
        const created = await createIncidentRecord(env, project, user, {
          short_description: `[${number}] ${itemName}`,
          description: String(body.justification || catItem.short_description || "").slice(0, 4000),
          category: "onboarding",
          assignment_group: catItem.fulfillment_group || "customer-success",
          linked_deal_id: body.linked_deal_id || "",
          auto_triage: false
        });
        linkedIncidentId = created.incident.id;
      }

      await run(
        env,
        `INSERT INTO project_servidora_requests
          (id, project_id, number, catalog_item_id, catalog_item_name, requested_for, justification,
           variables_json, approval_state, state, linked_incident_id, linked_deal_id, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,'requested','open',?,?,?,?,?)`,
        id,
        project.id,
        number,
        (catItem && catItem.id) || "",
        itemName,
        String(body.requested_for || user.login || user.id || "").trim().slice(0, 160),
        String(body.justification || "").trim().slice(0, 2000),
        JSON.stringify(body.variables && typeof body.variables === "object" ? body.variables : {}),
        linkedIncidentId,
        String(body.linked_deal_id || "").trim().slice(0, 128),
        String(user.login || user.id || "").slice(0, 80),
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_servidora_requests WHERE id = ?", id);
      return json({ ok: true, request: formatRequest(saved) }, 201);
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/servidora\/requests\/([\w-]+)$/, async ({ req, env, user }, slug, reqRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to update a catalog request");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureServidoraTables(env);
      const existing = await one(env, "SELECT * FROM project_servidora_requests WHERE project_id = ? AND (id = ? OR UPPER(number) = UPPER(?)) LIMIT 1", project.id, reqRef, reqRef);
      if (!existing) fail(404, "request_not_found", `Request '${reqRef}' not found`);
      const body = await readJson(req);
      const nextState = body.state !== undefined ? String(body.state).toLowerCase() : existing.state;
      if (!REQUEST_STATE_SET.has(nextState)) fail(400, "invalid_state", `state must be one of: ${SERVIDORA_REQUEST_STATES.join(", ")}`);
      const nextApproval = body.approval_state !== undefined ? String(body.approval_state).toLowerCase() : existing.approval_state;
      if (!["requested", "approved", "rejected"].includes(nextApproval)) fail(400, "invalid_approval_state", "Invalid approval_state");
      const now = nowIso();
      await run(
        env,
        "UPDATE project_servidora_requests SET state = ?, approval_state = ?, updated_at = ? WHERE id = ? AND project_id = ?",
        nextState,
        nextApproval,
        now,
        existing.id,
        project.id
      );
      const saved = await one(env, "SELECT * FROM project_servidora_requests WHERE id = ?", existing.id);
      return json({ ok: true, request: formatRequest(saved) });
    }],

    // ----- SLAs & SLA Status -----
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/slas$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      const rows = await all(env, "SELECT * FROM project_servidora_slas WHERE project_id = ? ORDER BY created_at ASC", project.id);
      return json({ ok: true, slas: rows.map(formatSla), defaults: DEFAULT_SLA_MINUTES });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/slas$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to define an SLA");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) forbid("Leads/owners only");
      await ensureServidoraTables(env);
      const body = await readJson(req);
      const name = String(body.name || "").trim().slice(0, 120);
      if (name.length < 2) fail(400, "invalid_name", "SLA name must be at least 2 characters");
      const tableName = ["incident", "problem", "sc_request"].includes(String(body.table_name || "incident"))
        ? String(body.table_name || "incident")
        : "incident";
      const id = newId("sla");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_servidora_slas
          (id, project_id, name, table_name, priority_match, response_minutes, resolution_minutes, warn_pct, escalation_channel_key, active, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`,
        id,
        project.id,
        name,
        tableName,
        String(body.priority_match ?? "*").trim().slice(0, 8),
        clampInt(body.response_minutes, 1, 43200, 60),
        clampInt(body.resolution_minutes, 5, 129600, 480),
        clampInt(body.warn_pct, 10, 99, 75),
        cleanChannelKey(body.escalation_channel_key, "general"),
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_servidora_slas WHERE id = ?", id);
      return json({ ok: true, sla: formatSla(saved) }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/slas\/status$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      const rows = await all(
        env,
        "SELECT * FROM project_servidora_incidents WHERE project_id = ? AND state NOT IN ('resolved','closed','cancelled') ORDER BY sla_target_at ASC LIMIT 200",
        project.id
      );
      const evaluated = rows.map(formatIncident);
      const breached = evaluated.filter((i) => i.sla_status === "breached");
      const atRisk = evaluated.filter((i) => i.sla_status === "at_risk");
      const onTrack = evaluated.filter((i) => i.sla_status === "on_track");
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug },
        counts: {
          open: evaluated.length,
          breached: breached.length,
          at_risk: atRisk.length,
          on_track: onTrack.length
        },
        breached,
        at_risk: atRisk
      });
    }],

    // ----- Declarative W1 Flows -----
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/flows$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureServidoraTables(env);
      const rows = await all(env, "SELECT * FROM project_servidora_flows WHERE project_id = ? ORDER BY created_at DESC", project.id);
      return json({ ok: true, flows: rows.map(formatFlow) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/flows$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to create a Servidora flow");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) forbid("Leads/owners only");
      await ensureServidoraTables(env);
      const body = await readJson(req);
      const name = String(body.name || "").trim().slice(0, 120);
      if (name.length < 2) fail(400, "invalid_name", "Flow name must be at least 2 characters");
      const triggerType = String(body.trigger_type || "incident_created").trim().toLowerCase();
      if (!VALID_FLOW_TRIGGERS.has(triggerType)) {
        fail(400, "invalid_trigger", `trigger_type must be one of: ${[...VALID_FLOW_TRIGGERS].join(", ")}`);
      }
      const id = newId("flw");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_servidora_flows
          (id, project_id, name, trigger_type, conditions_json, actions_json, enabled, run_count, last_run_at, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,0,NULL,?,?,?)`,
        id,
        project.id,
        name,
        triggerType,
        JSON.stringify(body.conditions && typeof body.conditions === "object" ? body.conditions : {}),
        JSON.stringify(Array.isArray(body.actions) ? body.actions : []),
        body.enabled === false ? 0 : 1,
        String(user.login || user.id || "").slice(0, 80),
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_servidora_flows WHERE id = ?", id);
      return json({ ok: true, flow: formatFlow(saved) }, 201);
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/flows\/([\w-]+)\/run$/, async ({ req, env, user }, slug, flowId) => {
      if (!user) fail(401, "sign_in_required", "Sign in to execute a flow");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) forbid("Members/leads required");
      await ensureServidoraTables(env);
      const flow = await one(env, "SELECT * FROM project_servidora_flows WHERE project_id = ? AND id = ?", project.id, flowId);
      if (!flow) fail(404, "flow_not_found", `Flow '${flowId}' not found`);
      let body = {};
      try { body = await req.json(); } catch {}
      const incRef = String(body.incident_ref || body.incident_id || "").trim();
      const rec = incRef ? await loadIncidentByRef(env, project.id, incRef) : { id: "", priority: 3, category: "inquiry" };
      const actions = parseJsonSafe(flow.actions_json, []);
      const now = nowIso();
      const applied = [];
      for (const act of Array.isArray(actions) ? actions : []) {
        if (!act || typeof act !== "object") continue;
        if (act.type === "assign_group" && act.group && rec && rec.id) {
          await run(env, "UPDATE project_servidora_incidents SET assignment_group = ?, updated_at = ? WHERE id = ?", String(act.group).slice(0, 80), now, rec.id);
          applied.push({ type: "assign_group", group: act.group });
        } else if (act.type === "add_work_note" && act.body && rec && rec.id) {
          await run(
            env,
            `INSERT INTO project_servidora_work_notes (id, project_id, record_table, record_id, kind, author, body, created_at)
             VALUES (?,?,?,?,?,?,?,?)`,
            newId("swn"), project.id, "incident", rec.id, "work_note", `flow:${flow.name}`, String(act.body).slice(0, 2000), now
          );
          applied.push({ type: "add_work_note" });
        }
      }
      await run(env, "UPDATE project_servidora_flows SET run_count = run_count + 1, last_run_at = ?, updated_at = ? WHERE id = ?", now, now, flow.id);
      const updatedFlow = await one(env, "SELECT * FROM project_servidora_flows WHERE id = ?", flow.id);
      return json({ ok: true, flow: formatFlow(updatedFlow), applied });
    }],

    // ----- ServiceNow-Compatible Table API (Space-Scoped + Top-Level /api/now/table/*) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/api\/now\/table\/([\w-]+)$/, (ctxw, slug, table) => handleSnowTable(ctxw, slug, table, null)],
    ["POST", /^\/api\/projects\/([\w-]+)\/servidora\/api\/now\/table\/([\w-]+)$/, (ctxw, slug, table) => handleSnowTable(ctxw, slug, table, null)],
    ["GET", /^\/api\/projects\/([\w-]+)\/servidora\/api\/now\/table\/([\w-]+)\/([\w-]+)$/, (ctxw, slug, table, sysId) => handleSnowTable(ctxw, slug, table, sysId)],
    ["PATCH", /^\/api\/projects\/([\w-]+)\/servidora\/api\/now\/table\/([\w-]+)\/([\w-]+)$/, (ctxw, slug, table, sysId) => handleSnowTable(ctxw, slug, table, sysId)],
    ["PUT", /^\/api\/projects\/([\w-]+)\/servidora\/api\/now\/table\/([\w-]+)\/([\w-]+)$/, (ctxw, slug, table, sysId) => handleSnowTable(ctxw, slug, table, sysId)],

    ["GET", /^\/api\/now\/table\/([\w-]+)$/, (ctxw, table) => {
      const slug = String(ctxw.url.searchParams.get("project") || ctxw.req.headers.get("x-openaw-project") || "").trim();
      if (!slug || !/^[\w-]+$/.test(slug)) fail(400, "missing_project", "Specify ?project=<slug> or X-OpenAW-Project header");
      return handleSnowTable(ctxw, slug, table, null);
    }],
    ["POST", /^\/api\/now\/table\/([\w-]+)$/, (ctxw, table) => {
      const slug = String(ctxw.url.searchParams.get("project") || ctxw.req.headers.get("x-openaw-project") || "").trim();
      if (!slug || !/^[\w-]+$/.test(slug)) fail(400, "missing_project", "Specify ?project=<slug> or X-OpenAW-Project header");
      return handleSnowTable(ctxw, slug, table, null);
    }],
    ["GET", /^\/api\/now\/table\/([\w-]+)\/([\w-]+)$/, (ctxw, table, sysId) => {
      const slug = String(ctxw.url.searchParams.get("project") || ctxw.req.headers.get("x-openaw-project") || "").trim();
      if (!slug || !/^[\w-]+$/.test(slug)) fail(400, "missing_project", "Specify ?project=<slug> or X-OpenAW-Project header");
      return handleSnowTable(ctxw, slug, table, sysId);
    }],
    ["PATCH", /^\/api\/now\/table\/([\w-]+)\/([\w-]+)$/, (ctxw, table, sysId) => {
      const slug = String(ctxw.url.searchParams.get("project") || ctxw.req.headers.get("x-openaw-project") || "").trim();
      if (!slug || !/^[\w-]+$/.test(slug)) fail(400, "missing_project", "Specify ?project=<slug> or X-OpenAW-Project header");
      return handleSnowTable(ctxw, slug, table, sysId);
    }]
  ];
}

// ── MCP Tools & OpenAPI Descriptors ───────────────────────────────────────

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const wrIdemp = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const SERVIDORA_MCP_TOOLS = [
  {
    name: "servidora_list_incidents",
    title: "List Servidora ITSM incidents in a Space",
    description: "List and filter Servidora ITSM incidents (respects private-Space ACLs and computes live SLA status).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        state: { type: "string", enum: [...SERVIDORA_INCIDENT_STATES] },
        priority: { type: "integer", minimum: 1, maximum: 5 },
        category: { type: "string", enum: [...SERVIDORA_CATEGORIES] },
        q: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "servidora_create_incident",
    title: "Create a Servidora ITSM incident",
    description: "Open a new Servidora incident with ITIL priority matrix, SLA calculation, and optional Aither AI triage (requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        short_description: { type: "string", description: "Incident summary" },
        description: { type: "string" },
        impact: { type: "integer", minimum: 1, maximum: 3 },
        urgency: { type: "integer", minimum: 1, maximum: 3 },
        priority: { type: "integer", minimum: 1, maximum: 5 },
        category: { type: "string", enum: [...SERVIDORA_CATEGORIES] },
        assignment_group: { type: "string" },
        linked_deal_id: { type: "string" },
        linked_gidora_key: { type: "string" },
        linked_kb_article_id: { type: "string" }
      },
      required: ["project", "short_description"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "servidora_update_incident",
    title: "Update a Servidora ITSM incident",
    description: "Update state, priority, assignee, or cross-links on a Servidora incident by ID or INC number (requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        incident: { type: "string", description: "Incident ID or number (e.g. INC0001001)" },
        state: { type: "string", enum: [...SERVIDORA_INCIDENT_STATES] },
        priority: { type: "integer", minimum: 1, maximum: 5 },
        assigned_to: { type: "string" },
        assignment_group: { type: "string" },
        linked_gidora_key: { type: "string" },
        linked_kb_article_id: { type: "string" }
      },
      required: ["project", "incident"],
      additionalProperties: false
    },
    annotations: wrIdemp
  },
  {
    name: "servidora_triage_incident",
    title: "Run Aither AI triage on a Servidora incident",
    description: "Analyze a Servidora incident, match Sophidora KB articles, and optionally apply priority/group suggestions (requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        incident: { type: "string" },
        apply: { type: "boolean" }
      },
      required: ["project", "incident"],
      additionalProperties: false
    },
    annotations: wrIdemp
  },
  {
    name: "servidora_sla_status",
    title: "Get Servidora SLA breach & at-risk status",
    description: "Inspect open incidents grouped into breached, at_risk, and on_track SLA buckets.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  }
];

export async function handleServidoraMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = (typeof appOrigin === "function" ? appOrigin(env) : "") || "https://www.openaw.org";
  const a = args || {};

  if (name === "servidora_list_incidents") {
    const slug = need(a.project, "project");
    const qp = new URLSearchParams();
    for (const k of ["state", "priority", "category", "q", "limit"]) {
      if (a[k] !== undefined && a[k] !== "") qp.set(k, String(a[k]));
    }
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/servidora/incidents${qs}`, { method: "GET" });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  if (name === "servidora_create_incident") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to create Servidora incidents.");
    }
    const slug = need(a.project, "project");
    const payload = { ...a };
    delete payload.project;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/servidora/incidents`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  if (name === "servidora_update_incident") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to update Servidora incidents.");
    }
    const slug = need(a.project, "project");
    const incRef = need(a.incident, "incident");
    const payload = { ...a };
    delete payload.project;
    delete payload.incident;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/servidora/incidents/${encodeURIComponent(incRef)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  if (name === "servidora_triage_incident") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to run AI triage.");
    }
    const slug = need(a.project, "project");
    const incRef = need(a.incident, "incident");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/servidora/incidents/${encodeURIComponent(incRef)}/triage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apply: Boolean(a.apply) })
    });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  if (name === "servidora_sla_status") {
    const slug = need(a.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/servidora/slas/status`, { method: "GET" });
    return await (await handleApi(req, env, ctx, new URL(req.url), user)).json();
  }

  return null;
}

export const SERVIDORA_OPENAPI_PATHS = {
  "/api/projects/{slug}/integrations/servidora": {
    get: { summary: "Get Servidora ITSM integration settings (lead/owner only; secrets masked)", security: [{ bearerAuth: [] }] },
    put: { summary: "Configure Servidora mode (sovereign_d1/live_proxy/hybrid), HTTPS URL, and HMAC webhook secret (lead/owner only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/integrations/servidora/webhook": {
    post: { summary: "Receive HMAC-SHA256 verified Servidora webhook (X-Servidora-Signature), sync incident, and post Space embed" }
  },
  "/api/projects/{slug}/servidora/portal": {
    get: { summary: "Self-service ITSM portal overview (catalog items, incidents, requests, SLAs, flows)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/incidents": {
    get: { summary: "List Servidora incidents in a Space (private-Space ACL enforced)", security: [{ bearerAuth: [] }] },
    post: { summary: "Create a Servidora incident with ITIL priority matrix & SLA tracking", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/incidents/{ref}": {
    get: { summary: "Get a Servidora incident with comments & work notes", security: [{ bearerAuth: [] }] },
    patch: { summary: "Update a Servidora incident by ID or INC number", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/incidents/{ref}/triage": {
    post: { summary: "Run Aither AI triage with Sophidora KB matching on a Servidora incident", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/incidents/{ref}/escalate-gidora": {
    post: { summary: "Escalate a Servidora incident into a linked Gidora engineering issue", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/problems": {
    get: { summary: "List Servidora problems & known errors", security: [{ bearerAuth: [] }] },
    post: { summary: "Create a Servidora problem record", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/catalog": {
    get: { summary: "List self-service catalog items", security: [{ bearerAuth: [] }] },
    post: { summary: "Create a service catalog item (lead/owner only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/requests": {
    get: { summary: "List service catalog requests", security: [{ bearerAuth: [] }] },
    post: { summary: "Submit a service catalog request", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/slas/status": {
    get: { summary: "Evaluate live SLA breached & at-risk incidents for a Space", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/servidora/flows": {
    get: { summary: "List declarative Servidora W1 flows", security: [{ bearerAuth: [] }] },
    post: { summary: "Create a declarative Servidora W1 flow (lead/owner only)", security: [{ bearerAuth: [] }] }
  },
  "/api/now/table/{table}": {
    get: { summary: "ServiceNow-compatible Table API read (sovereign D1 or live Servidora bridge)", security: [{ bearerAuth: [] }] },
    post: { summary: "ServiceNow-compatible Table API create (sovereign D1 or live Servidora bridge)", security: [{ bearerAuth: [] }] }
  }
};

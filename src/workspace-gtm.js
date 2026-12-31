// src/workspace-gtm.js — openAW Headless GTM Infrastructure Engine
// Composable Customer Graph (Companies, Contacts, Tickets, Custom Object Schemas & Records,
// Unified Customer Timeline) + Declarative Event-Driven Workflow Engine + HMAC Webhooks +
// Decision-Card Approval Gates + Streamable HTTP MCP + OpenAPI 3.1.
//
// Security invariants:
//   - Private-Space ACL isolation: non-members receive 404 on every /gtm/* route.
//   - Role tiers: members read; contributors+ upsert records/activities; leads+ manage schemas & workflows.
//   - Zero eval / zero shell execution: workflow conditions & actions are strictly declarative.
//   - Outbound webhooks enforce https:// + SSRF blocklist (no loopback/RFC1918/link-local/metadata IPs)
//     and sign payloads with HMAC-SHA256 (X-OpenAW-GTM-Signature: sha256=<hex>).
//   - Webhook signing secrets are sealed with AES-256-GCM at rest and never echoed back.

const gtmTablesReady = new WeakSet();

export const GTM_WEBHOOK_SIGNATURE_HEADER = "X-OpenAW-GTM-Signature";

export const VALID_COMPANY_STAGES = Object.freeze([
  "prospect",
  "active",
  "expansion",
  "at_risk",
  "churned",
]);

export const VALID_LIFECYCLE_STAGES = Object.freeze([
  "subscriber",
  "lead",
  "mql",
  "sql",
  "opportunity",
  "customer",
  "evangelist",
]);

export const VALID_TICKET_STATUSES = Object.freeze([
  "open",
  "in_progress",
  "waiting_customer",
  "resolved",
  "closed",
]);

export const VALID_TICKET_PRIORITIES = Object.freeze([
  "low",
  "normal",
  "high",
  "urgent",
]);

export const VALID_ACTIVITY_KINDS = Object.freeze([
  "note",
  "email",
  "call",
  "meeting",
  "agent_action",
  "stage_change",
  "workflow_run",
  "decision_gate",
]);

export const VALID_FIELD_TYPES = Object.freeze([
  "string",
  "number",
  "boolean",
  "enum",
  "date",
  "url",
  "email",
  "ref",
]);

export const VALID_WORKFLOW_EVENTS = Object.freeze([
  "company.created",
  "company.updated",
  "contact.created",
  "contact.updated",
  "ticket.created",
  "ticket.status_changed",
  "deal.stage_changed",
  "record.created",
  "record.updated",
  "activity.logged",
]);

export const VALID_CONDITION_OPS = Object.freeze([
  "eq",
  "neq",
  "in",
  "gte",
  "lte",
  "gt",
  "lt",
  "contains",
  "exists",
]);

export const VALID_WORKFLOW_ACTIONS = Object.freeze([
  "set_field",
  "log_activity",
  "create_ticket",
  "post_channel",
  "emit_webhook",
  "require_decision_card",
]);

const SLUG_RE = /^[a-z][a-z0-9_-]{1,47}$/;
const FIELD_NAME_RE = /^[a-z][a-z0-9_]{0,47}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SECRET_KEY_RE = /(secret|password|token|api_key|private_key|authorization)/i;

// ── Crypto, SSRF & Pure Helpers ───────────────────────────────────────────

function toHex(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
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

export async function signGtmWebhook(secret, rawBody) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(rawBody)));
  return `sha256=${toHex(sig)}`;
}

async function deriveSealKey(env) {
  const seed = String(
    (env && (env.GTM_WEBHOOK_SEAL_KEY || env.CRM_WEBHOOK_SEAL_KEY || env.SESSION_SECRET)) ||
      "openaw-gtm-seal-v1"
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`gtm-seal:${seed}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function sealSecret(env, rawSecret) {
  if (!rawSecret) return null;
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

export function validateOutboundWebhookUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s || s.length > 512) return { ok: false, error: "webhook url is required (<= 512 chars)" };
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { ok: false, error: "invalid webhook url" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "webhook url must use https://" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "webhook url must not embed credentials" };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("169.254.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80")
  ) {
    return { ok: false, error: "webhook url host is blocked by SSRF policy" };
  }
  return { ok: true, url: parsed.toString() };
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function sanitizeTags(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw.slice(0, 25)) {
    const t = String(item || "").trim().toLowerCase().replace(/[^a-z0-9._:-]/g, "-").slice(0, 40);
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

function sanitizeProperties(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 40) break;
    const key = String(k || "").trim().slice(0, 64);
    if (!key || SECRET_KEY_RE.test(key)) continue;
    if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      out[key] = typeof v === "string" ? v.slice(0, 500) : v;
      count += 1;
    } else if (Array.isArray(v)) {
      out[key] = v.slice(0, 20).map((x) => (typeof x === "string" ? x.slice(0, 120) : x));
      count += 1;
    }
  }
  return out;
}

function cleanDomain(raw) {
  const s = String(raw || "").trim().toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/[^a-z0-9.-]/g, "")
    .slice(0, 120);
  return s;
}

function normalizeEmail(raw) {
  return String(raw || "").trim().toLowerCase().slice(0, 160);
}

export function validateSchemaFields(rawFields) {
  if (!Array.isArray(rawFields) || rawFields.length === 0 || rawFields.length > 40) {
    return { ok: false, error: "fields must be a non-empty array of 1..40 field definitions" };
  }
  const fields = [];
  const seen = new Set();
  for (const f of rawFields) {
    if (!f || typeof f !== "object") {
      return { ok: false, error: "each field definition must be an object" };
    }
    const name = String(f.name || "").trim().toLowerCase();
    const type = String(f.type || "string").trim().toLowerCase();
    if (!FIELD_NAME_RE.test(name)) {
      return { ok: false, error: `invalid field name '${name}' (must match ^[a-z][a-z0-9_]{0,47}$)` };
    }
    if (seen.has(name)) {
      return { ok: false, error: `duplicate field name '${name}'` };
    }
    if (!VALID_FIELD_TYPES.includes(type)) {
      return { ok: false, error: `field '${name}' has invalid type '${type}'` };
    }
    const def = {
      name,
      type,
      label: String(f.label || name).trim().slice(0, 80),
      required: Boolean(f.required),
    };
    if (type === "enum") {
      const opts = Array.isArray(f.options)
        ? f.options.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 50)
        : [];
      if (opts.length === 0) {
        return { ok: false, error: `enum field '${name}' requires non-empty options array` };
      }
      def.options = opts;
    }
    if (type === "ref" && f.ref_target) {
      def.ref_target = String(f.ref_target).trim().toLowerCase().slice(0, 48);
    }
    seen.add(name);
    fields.push(def);
  }
  return { ok: true, fields };
}

export function validateRecordData(fields, rawData) {
  const data = rawData && typeof rawData === "object" && !Array.isArray(rawData) ? rawData : {};
  const clean = {};
  const errors = [];
  const byName = new Map(fields.map((f) => [f.name, f]));

  for (const f of fields) {
    const val = data[f.name];
    if (val === undefined || val === null || val === "") {
      if (f.required) errors.push(`field '${f.name}' is required`);
      continue;
    }
    if (f.type === "string" || f.type === "ref") {
      if (typeof val !== "string") errors.push(`field '${f.name}' must be a string`);
      else clean[f.name] = val.trim().slice(0, 2000);
    } else if (f.type === "number") {
      const n = Number(val);
      if (!Number.isFinite(n)) errors.push(`field '${f.name}' must be a finite number`);
      else clean[f.name] = n;
    } else if (f.type === "boolean") {
      if (typeof val !== "boolean") errors.push(`field '${f.name}' must be a boolean`);
      else clean[f.name] = val;
    } else if (f.type === "enum") {
      const s = String(val);
      if (!Array.isArray(f.options) || !f.options.includes(s)) {
        errors.push(`field '${f.name}' must be one of: ${(f.options || []).join(", ")}`);
      } else {
        clean[f.name] = s;
      }
    } else if (f.type === "email") {
      const s = String(val).trim().toLowerCase();
      if (!EMAIL_RE.test(s)) errors.push(`field '${f.name}' must be a valid email`);
      else clean[f.name] = s;
    } else if (f.type === "url") {
      const s = String(val).trim();
      if (!s.startsWith("https://") && !s.startsWith("http://")) {
        errors.push(`field '${f.name}' must be an http(s) URL`);
      } else {
        clean[f.name] = s.slice(0, 512);
      }
    } else if (f.type === "date") {
      const s = String(val).trim();
      if (Number.isNaN(Date.parse(s))) errors.push(`field '${f.name}' must be an ISO date string`);
      else clean[f.name] = s.slice(0, 64);
    }
  }

  for (const [k, v] of Object.entries(data)) {
    if (!byName.has(k) && !SECRET_KEY_RE.test(k) && FIELD_NAME_RE.test(k)) {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        clean[k] = typeof v === "string" ? v.slice(0, 500) : v;
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: clean };
}

function readEntityField(entity, fieldPath) {
  const parts = String(fieldPath || "").split(".").filter(Boolean);
  let cur = entity;
  for (const p of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = cur[p];
  }
  return cur;
}

export function evaluateConditions(conditions, entity) {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  for (const cond of conditions) {
    if (!cond || typeof cond !== "object") continue;
    const op = String(cond.op || "eq").toLowerCase();
    const actual = readEntityField(entity, cond.field);
    const expected = cond.value;
    if (op === "exists") {
      const hasVal = actual !== undefined && actual !== null && actual !== "";
      if (Boolean(expected ?? true) !== hasVal) return false;
    } else if (op === "eq") {
      if (actual !== expected && String(actual ?? "") !== String(expected ?? "")) return false;
    } else if (op === "neq") {
      if (actual === expected || String(actual ?? "") === String(expected ?? "")) return false;
    } else if (op === "in") {
      const arr = Array.isArray(expected) ? expected : [expected];
      if (!arr.some((x) => x === actual || String(x) === String(actual))) return false;
    } else if (op === "gte") {
      if (!(Number(actual) >= Number(expected))) return false;
    } else if (op === "lte") {
      if (!(Number(actual) <= Number(expected))) return false;
    } else if (op === "gt") {
      if (!(Number(actual) > Number(expected))) return false;
    } else if (op === "lt") {
      if (!(Number(actual) < Number(expected))) return false;
    } else if (op === "contains") {
      if (Array.isArray(actual)) {
        if (!actual.map((x) => String(x).toLowerCase()).includes(String(expected || "").toLowerCase())) {
          return false;
        }
      } else if (!String(actual || "").toLowerCase().includes(String(expected || "").toLowerCase())) {
        return false;
      }
    } else {
      return false;
    }
  }
  return true;
}

function canLead({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(user, env)) return true;
  if (membership && (membership.role === "owner" || membership.role === "lead")) return true;
  if (typeof can === "function" && can("lead", { user, membership, project, env })) return true;
  return false;
}

function canContribute({ user, membership, project, can, isSiteAdmin, env }) {
  if (canLead({ user, membership, project, can, isSiteAdmin, env })) return true;
  if (membership && (membership.role === "contributor" || membership.role === "maintainer")) return true;
  if (typeof can === "function" && can("write", { user, membership, project })) return true;
  return false;
}

function canMemberRead({ user, membership, project, can, isSiteAdmin, env }) {
  if (canContribute({ user, membership, project, can, isSiteAdmin, env })) return true;
  if (membership && !membership.banned_at) return true;
  if (project && project.visibility === "public" && user) return true;
  return false;
}

// ── D1 Schema Initialization ──────────────────────────────────────────────

export async function ensureGtmTables(env) {
  if (!env || !env.DB) return;
  if (gtmTablesReady.has(env.DB)) return;

  const stmts = [
    `CREATE TABLE IF NOT EXISTS gtm_companies (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      domain TEXT DEFAULT '',
      industry TEXT DEFAULT '',
      size_tier TEXT DEFAULT 'smb',
      arr_cents INTEGER NOT NULL DEFAULT 0,
      stage TEXT NOT NULL DEFAULT 'prospect',
      owner_login TEXT DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      properties_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_gtm_companies_proj ON gtm_companies (project_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS gtm_contacts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      company_id TEXT,
      email TEXT NOT NULL,
      full_name TEXT DEFAULT '',
      title TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      lifecycle_stage TEXT NOT NULL DEFAULT 'lead',
      lead_score INTEGER NOT NULL DEFAULT 0,
      source TEXT DEFAULT 'api',
      owner_login TEXT DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      properties_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (project_id, email)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_gtm_contacts_proj ON gtm_contacts (project_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS gtm_tickets (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      company_id TEXT,
      contact_id TEXT,
      deal_id TEXT,
      subject TEXT NOT NULL,
      body TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      priority TEXT NOT NULL DEFAULT 'normal',
      assignee_login TEXT DEFAULT '',
      sla_due_at TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      properties_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_gtm_tickets_proj ON gtm_tickets (project_id, status, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS gtm_object_schemas (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      label TEXT NOT NULL,
      plural_label TEXT NOT NULL,
      description TEXT DEFAULT '',
      fields_json TEXT NOT NULL DEFAULT '[]',
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (project_id, slug)
    )`,
    `CREATE TABLE IF NOT EXISTS gtm_records (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      schema_slug TEXT NOT NULL,
      title TEXT NOT NULL,
      external_id TEXT,
      company_id TEXT,
      contact_id TEXT,
      deal_id TEXT,
      data_json TEXT NOT NULL DEFAULT '{}',
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_gtm_records_proj ON gtm_records (project_id, schema_slug, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS gtm_activities (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'note',
      actor_login TEXT DEFAULT '',
      summary TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_gtm_activities_entity ON gtm_activities (project_id, entity_type, entity_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS gtm_workflows (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      trigger_event TEXT NOT NULL,
      conditions_json TEXT NOT NULL DEFAULT '[]',
      actions_json TEXT NOT NULL DEFAULT '[]',
      webhook_secret_enc TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_gtm_workflows_trigger ON gtm_workflows (project_id, trigger_event, enabled)`,
    `CREATE TABLE IF NOT EXISTS gtm_workflow_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      workflow_id TEXT NOT NULL,
      workflow_name TEXT DEFAULT '',
      trigger_event TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      status TEXT NOT NULL,
      actions_executed_json TEXT NOT NULL DEFAULT '[]',
      error TEXT DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_gtm_runs_proj ON gtm_workflow_runs (project_id, created_at DESC)`,
  ];

  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  gtmTablesReady.add(env.DB);
}

// ── Formatters ────────────────────────────────────────────────────────────

function formatCompany(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    name: r.name,
    domain: r.domain || "",
    industry: r.industry || "",
    size_tier: r.size_tier || "smb",
    arr_cents: Number(r.arr_cents || 0),
    arr_usd: Math.round(Number(r.arr_cents || 0)) / 100,
    stage: r.stage || "prospect",
    owner_login: r.owner_login || "",
    tags: safeJsonParse(r.tags_json, []),
    properties: safeJsonParse(r.properties_json, {}),
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function formatContact(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    company_id: r.company_id || null,
    email: r.email,
    full_name: r.full_name || "",
    title: r.title || "",
    phone: r.phone || "",
    lifecycle_stage: r.lifecycle_stage || "lead",
    lead_score: Number(r.lead_score || 0),
    source: r.source || "api",
    owner_login: r.owner_login || "",
    tags: safeJsonParse(r.tags_json, []),
    properties: safeJsonParse(r.properties_json, {}),
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function formatTicket(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    company_id: r.company_id || null,
    contact_id: r.contact_id || null,
    deal_id: r.deal_id || null,
    subject: r.subject,
    body: r.body || "",
    status: r.status || "open",
    priority: r.priority || "normal",
    assignee_login: r.assignee_login || "",
    sla_due_at: r.sla_due_at || null,
    tags: safeJsonParse(r.tags_json, []),
    properties: safeJsonParse(r.properties_json, {}),
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function formatSchema(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    slug: r.slug,
    label: r.label,
    plural_label: r.plural_label,
    description: r.description || "",
    fields: safeJsonParse(r.fields_json, []),
    created_by: r.created_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function formatRecord(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    schema_slug: r.schema_slug,
    title: r.title,
    external_id: r.external_id || null,
    company_id: r.company_id || null,
    contact_id: r.contact_id || null,
    deal_id: r.deal_id || null,
    data: safeJsonParse(r.data_json, {}),
    created_by: r.created_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function formatActivity(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    entity_type: r.entity_type,
    entity_id: r.entity_id,
    kind: r.kind,
    actor_login: r.actor_login || "",
    summary: r.summary,
    metadata: safeJsonParse(r.metadata_json, {}),
    created_at: r.created_at,
  };
}

function formatWorkflow(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    name: r.name,
    description: r.description || "",
    trigger_event: r.trigger_event,
    conditions: safeJsonParse(r.conditions_json, []),
    actions: safeJsonParse(r.actions_json, []),
    has_webhook_secret: Boolean(r.webhook_secret_enc),
    enabled: Number(r.enabled || 0) === 1,
    created_by: r.created_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function formatWorkflowRun(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    workflow_id: r.workflow_id,
    workflow_name: r.workflow_name || "",
    trigger_event: r.trigger_event,
    entity_type: r.entity_type,
    entity_id: r.entity_id,
    status: r.status,
    actions_executed: safeJsonParse(r.actions_executed_json, []),
    error: r.error || "",
    created_at: r.created_at,
  };
}

function renderTemplate(tpl, entity) {
  return String(tpl || "").replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key) => {
    const val = readEntityField(entity, key);
    return val === undefined || val === null ? "" : String(val);
  });
}

// ── Event-Driven GTM Workflow Executor ────────────────────────────────────

export async function dispatchGtmEvent(
  env,
  deps,
  { project, eventName, entityType, entity, actorLogin = "gtm-engine", depth = 0, fetchImpl = null }
) {
  if (!env || !env.DB || !project || depth > 1) return [];
  await ensureGtmTables(env);

  const res = await env.DB.prepare(
    `SELECT * FROM gtm_workflows WHERE project_id = ? AND trigger_event = ? AND enabled = 1 ORDER BY created_at ASC`
  ).bind(project.id, eventName).all();
  const workflows = (res && Array.isArray(res.results)) ? res.results : [];
  if (workflows.length === 0) return [];

  const newIdFn = deps && typeof deps.newId === "function" ? deps.newId : (p) => `${p}_${crypto.randomUUID().slice(0, 12)}`;
  const nowIsoFn = deps && typeof deps.nowIso === "function" ? deps.nowIso : () => new Date().toISOString();
  const runs = [];

  for (const wf of workflows) {
    const conditions = safeJsonParse(wf.conditions_json, []);
    if (!evaluateConditions(conditions, entity)) continue;

    const actions = safeJsonParse(wf.actions_json, []);
    const executed = [];
    let status = "completed";
    let errText = "";
    const now = nowIsoFn();

    for (const act of actions) {
      if (!act || typeof act !== "object") continue;
      const type = String(act.type || "").toLowerCase();
      try {
        if (type === "set_field") {
          const field = String(act.field || "").trim();
          const val = act.value;
          if (entityType === "contact" && field === "lifecycle_stage" && VALID_LIFECYCLE_STAGES.includes(String(val))) {
            await env.DB.prepare(
              `UPDATE gtm_contacts SET lifecycle_stage = ?, updated_at = ? WHERE id = ? AND project_id = ?`
            ).bind(String(val), now, entity.id, project.id).run();
            entity.lifecycle_stage = String(val);
            executed.push({ type, field, value: String(val), ok: true });
          } else if (entityType === "contact" && field === "lead_score" && Number.isFinite(Number(val))) {
            const score = Math.max(0, Math.min(1000, Math.round(Number(val))));
            await env.DB.prepare(
              `UPDATE gtm_contacts SET lead_score = ?, updated_at = ? WHERE id = ? AND project_id = ?`
            ).bind(score, now, entity.id, project.id).run();
            entity.lead_score = score;
            executed.push({ type, field, value: score, ok: true });
          } else if (entityType === "company" && field === "stage" && VALID_COMPANY_STAGES.includes(String(val))) {
            await env.DB.prepare(
              `UPDATE gtm_companies SET stage = ?, updated_at = ? WHERE id = ? AND project_id = ?`
            ).bind(String(val), now, entity.id, project.id).run();
            entity.stage = String(val);
            executed.push({ type, field, value: String(val), ok: true });
          } else if (entityType === "ticket" && field === "priority" && VALID_TICKET_PRIORITIES.includes(String(val))) {
            await env.DB.prepare(
              `UPDATE gtm_tickets SET priority = ?, updated_at = ? WHERE id = ? AND project_id = ?`
            ).bind(String(val), now, entity.id, project.id).run();
            entity.priority = String(val);
            executed.push({ type, field, value: String(val), ok: true });
          } else if (entityType === "ticket" && field === "status" && VALID_TICKET_STATUSES.includes(String(val))) {
            await env.DB.prepare(
              `UPDATE gtm_tickets SET status = ?, updated_at = ? WHERE id = ? AND project_id = ?`
            ).bind(String(val), now, entity.id, project.id).run();
            entity.status = String(val);
            executed.push({ type, field, value: String(val), ok: true });
          } else {
            executed.push({ type, field, ok: false, skipped: "unsupported_field_for_entity" });
          }
        } else if (type === "log_activity") {
          const aid = newIdFn("gact");
          const summary = renderTemplate(act.summary || `Workflow '${wf.name}' ran on ${eventName}`, entity).slice(0, 500);
          await env.DB.prepare(
            `INSERT INTO gtm_activities (id, project_id, entity_type, entity_id, kind, actor_login, summary, metadata_json, created_at)
             VALUES (?,?,?,?,?,?,?,?,?)`
          ).bind(
            aid,
            project.id,
            entityType,
            entity.id,
            "workflow_run",
            actorLogin,
            summary,
            JSON.stringify({ workflow_id: wf.id, workflow_name: wf.name, trigger_event: eventName }),
            now
          ).run();
          executed.push({ type, activity_id: aid, summary, ok: true });
        } else if (type === "create_ticket") {
          const tid = newIdFn("gtkt");
          const subj = renderTemplate(act.subject || `Follow-up: ${entity.full_name || entity.name || entity.id}`, entity).slice(0, 200);
          const body = renderTemplate(act.body || `Auto-opened by workflow '${wf.name}' on ${eventName}.`, entity).slice(0, 2000);
          const prio = VALID_TICKET_PRIORITIES.includes(String(act.priority || "normal")) ? String(act.priority || "normal") : "normal";
          await env.DB.prepare(
            `INSERT INTO gtm_tickets (id, project_id, company_id, contact_id, deal_id, subject, body, status, priority, assignee_login, sla_due_at, tags_json, properties_json, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
          ).bind(
            tid,
            project.id,
            entityType === "company" ? entity.id : (entity.company_id || null),
            entityType === "contact" ? entity.id : (entity.contact_id || null),
            entityType === "deal" ? entity.id : (entity.deal_id || null),
            subj,
            body,
            "open",
            prio,
            String(act.assignee_login || "").slice(0, 80),
            null,
            JSON.stringify(["workflow", wf.id]),
            JSON.stringify({ workflow_id: wf.id, trigger_event: eventName }),
            now,
            now
          ).run();
          executed.push({ type, ticket_id: tid, subject: subj, priority: prio, ok: true });
        } else if (type === "post_channel") {
          const channelKey = String(act.channel_key || "general").trim().toLowerCase();
          const msgBody = renderTemplate(act.message || `[GTM Workflow: ${wf.name}] ${eventName} on ${entityType} ${entity.id}`, entity).slice(0, 1500);
          if (deps && typeof deps.channelByKey === "function" && typeof deps.insertMessage === "function") {
            const ch = await deps.channelByKey(env, project.id, channelKey);
            if (ch) {
              const posted = await deps.insertMessage(env, {
                channel: ch,
                userId: null,
                body: msgBody,
                embed: {
                  kind: "gtm_workflow",
                  workflow_id: wf.id,
                  workflow_name: wf.name,
                  event: eventName,
                  entity_type: entityType,
                  entity_id: entity.id,
                },
              });
              executed.push({ type, channel_key: channelKey, message_id: posted && posted.id ? posted.id : null, ok: true });
            } else {
              executed.push({ type, channel_key: channelKey, ok: false, skipped: "channel_not_found" });
            }
          } else {
            executed.push({ type, channel_key: channelKey, ok: true, dry_channel: true });
          }
        } else if (type === "require_decision_card") {
          const prompt = renderTemplate(act.summary || `Approve '${wf.name}' action on ${entityType} ${entity.id}`, entity).slice(0, 500);
          const aid = newIdFn("gact");
          await env.DB.prepare(
            `INSERT INTO gtm_activities (id, project_id, entity_type, entity_id, kind, actor_login, summary, metadata_json, created_at)
             VALUES (?,?,?,?,?,?,?,?,?)`
          ).bind(
            aid,
            project.id,
            entityType,
            entity.id,
            "decision_gate",
            actorLogin,
            prompt,
            JSON.stringify({ workflow_id: wf.id, risk: String(act.risk || "amber"), status: "awaiting_decision" }),
            now
          ).run();
          status = "awaiting_decision";
          executed.push({ type, activity_id: aid, prompt, status: "awaiting_decision", ok: true });
          break;
        } else if (type === "emit_webhook") {
          const check = validateOutboundWebhookUrl(act.url);
          if (!check.ok) {
            executed.push({ type, ok: false, error: check.error });
            status = "partial_error";
            continue;
          }
          const payloadObj = {
            event: eventName,
            project_slug: project.slug,
            workflow_id: wf.id,
            workflow_name: wf.name,
            entity_type: entityType,
            entity,
            dispatched_at: now,
          };
          const rawBody = JSON.stringify(payloadObj);
          const secret = (await unsealSecret(env, wf.webhook_secret_enc)) || wf.id;
          const sig = await signGtmWebhook(secret, rawBody);
          const doFetch = typeof fetchImpl === "function" ? fetchImpl : (typeof fetch === "function" ? fetch : null);
          if (doFetch) {
            const resp = await doFetch(check.url, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "user-agent": "openaw-gtm-workflow/1.0",
                [GTM_WEBHOOK_SIGNATURE_HEADER]: sig,
                "X-OpenAW-GTM-Event": eventName,
              },
              body: rawBody,
            });
            executed.push({ type, url: check.url, http_status: resp ? resp.status : 0, signed: true, ok: Boolean(resp && resp.ok) });
            if (!resp || !resp.ok) status = "partial_error";
          } else {
            executed.push({ type, url: check.url, signed: true, ok: false, error: "fetch_unavailable" });
          }
        }
      } catch (err) {
        status = "partial_error";
        errText = String(err && err.message ? err.message : err).slice(0, 300);
        executed.push({ type, ok: false, error: errText });
      }
    }

    const runId = newIdFn("grun");
    await env.DB.prepare(
      `INSERT INTO gtm_workflow_runs (id, project_id, workflow_id, workflow_name, trigger_event, entity_type, entity_id, status, actions_executed_json, error, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    ).bind(
      runId,
      project.id,
      wf.id,
      wf.name,
      eventName,
      entityType,
      entity.id,
      status,
      JSON.stringify(executed),
      errText,
      now
    ).run();

    runs.push({
      id: runId,
      workflow_id: wf.id,
      workflow_name: wf.name,
      status,
      actions_executed: executed,
    });
  }

  return runs;
}

// ── REST Route Factory ────────────────────────────────────────────────────

export function createGtmRoutes(deps) {
  const {
    json,
    fail,
    deny,
    newId,
    nowIso,
    readJson,
    str,
    can,
    isSiteAdmin,
    loadProject,
    membershipOf,
    appOrigin,
    audit,
    fetchImpl,
  } = deps;

  const denyFn = typeof deny === "function" ? deny : (msg) => fail(403, "forbidden", msg);
  const strFn =
    typeof str === "function"
      ? str
      : (v, max, { min = 0, name = "value" } = {}) => {
          const s = String(v ?? "").trim();
          if (s.length < min) fail(400, "invalid", `${name} is required`);
          if (s.length > max) fail(400, "invalid", `${name} is too long`);
          return s;
        };

  async function requireGtmAccess(env, user, slug, level = "read") {
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user && user.id);
    if (!can("read", { user, membership, project })) {
      fail(404, "not_found", "Project not found");
    }
    if (!user) fail(401, "sign_in_required", "Sign in or send Authorization: Bearer oaw_pat_... to access Headless GTM");
    if (level === "read" && !canMemberRead({ user, membership, project, can, isSiteAdmin, env })) {
      denyFn("Join this Space to read GTM infrastructure");
    }
    if (level === "write" && !canContribute({ user, membership, project, can, isSiteAdmin, env })) {
      denyFn("Only Space contributors, leads, or owners can mutate GTM records");
    }
    if (level === "lead" && !canLead({ user, membership, project, can, isSiteAdmin, env })) {
      denyFn("Only Space leads or owners can manage GTM schemas and workflows");
    }
    await ensureGtmTables(env);
    return { project, membership };
  }

  return [
    // GET /api/projects/:slug/gtm/overview
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/overview$/, async ({ env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const [co, ct, tk, sc, rc, wf, rn] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(arr_cents),0) AS arr FROM gtm_companies WHERE project_id = ?`).bind(project.id).first(),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM gtm_contacts WHERE project_id = ?`).bind(project.id).first(),
        env.DB.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN status IN ('open','in_progress','waiting_customer') THEN 1 ELSE 0 END) AS open_n FROM gtm_tickets WHERE project_id = ?`).bind(project.id).first(),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM gtm_object_schemas WHERE project_id = ?`).bind(project.id).first(),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM gtm_records WHERE project_id = ?`).bind(project.id).first(),
        env.DB.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS active_n FROM gtm_workflows WHERE project_id = ?`).bind(project.id).first(),
        env.DB.prepare(`SELECT * FROM gtm_workflow_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 10`).bind(project.id).all(),
      ]);
      let dealsCount = 0;
      try {
        const dl = await env.DB.prepare(`SELECT COUNT(*) AS n FROM project_crm_deals WHERE project_id = ?`).bind(project.id).first();
        dealsCount = Number((dl && dl.n) || 0);
      } catch {
        dealsCount = 0;
      }
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        counts: {
          companies: Number((co && co.n) || 0),
          total_arr_usd: Math.round(Number((co && co.arr) || 0)) / 100,
          contacts: Number((ct && ct.n) || 0),
          deals: dealsCount,
          tickets: Number((tk && tk.n) || 0),
          open_tickets: Number((tk && tk.open_n) || 0),
          custom_schemas: Number((sc && sc.n) || 0),
          custom_records: Number((rc && rc.n) || 0),
          workflows: Number((wf && wf.n) || 0),
          active_workflows: Number((wf && wf.active_n) || 0),
        },
        recent_workflow_runs: ((rn && rn.results) || []).map(formatWorkflowRun),
        endpoints: {
          mcp: `${origin}/mcp`,
          openapi: `${origin}/api/openapi.json`,
          gtm_base: `${origin}/api/projects/${encodeURIComponent(project.slug)}/gtm`,
          crm_deals: `${origin}/api/projects/${encodeURIComponent(project.slug)}/crm/deals`,
        },
      });
    }],

    // GET /api/projects/:slug/gtm/companies
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/companies$/, async ({ env, user, url }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const stage = String(url.searchParams.get("stage") || "").trim().toLowerCase();
      const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, Number.parseInt(url.searchParams.get("limit") || "100", 10) || 100));
      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (stage) {
        if (!VALID_COMPANY_STAGES.includes(stage)) fail(400, "invalid_stage", `stage must be one of: ${VALID_COMPANY_STAGES.join(", ")}`);
        clauses.push("stage = ?");
        binds.push(stage);
      }
      if (q) {
        clauses.push("(LOWER(name) LIKE ? OR LOWER(domain) LIKE ? OR LOWER(industry) LIKE ?)");
        const like = `%${q.slice(0, 80)}%`;
        binds.push(like, like, like);
      }
      const res = await env.DB.prepare(
        `SELECT * FROM gtm_companies WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`
      ).bind(...binds, limit).all();
      const companies = ((res && res.results) || []).map(formatCompany);
      return json({ ok: true, count: companies.length, companies });
    }],

    // POST /api/projects/:slug/gtm/companies (upsert by domain if provided)
    ["POST", /^\/api\/projects\/([\w-]+)\/gtm\/companies$/, async ({ req, env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "write");
      const body = await readJson(req);
      const name = strFn(body.name, 160, { min: 1, name: "name" });
      const domain = cleanDomain(body.domain || "");
      const industry = String(body.industry || "").trim().slice(0, 80);
      const sizeTier = String(body.size_tier || "smb").trim().toLowerCase().slice(0, 32);
      const arrUsd = Number(body.arr_usd ?? 0);
      if (!Number.isFinite(arrUsd) || arrUsd < 0) fail(400, "invalid_arr", "arr_usd must be a non-negative number");
      const arrCents = Math.round(arrUsd * 100);
      const stage = String(body.stage || "prospect").trim().toLowerCase();
      if (!VALID_COMPANY_STAGES.includes(stage)) fail(400, "invalid_stage", `stage must be one of: ${VALID_COMPANY_STAGES.join(", ")}`);
      const ownerLogin = String(body.owner_login || user.login || "").trim().slice(0, 80);
      const tags = sanitizeTags(body.tags);
      const props = sanitizeProperties(body.properties);

      const existing = domain
        ? await env.DB.prepare(`SELECT * FROM gtm_companies WHERE project_id = ? AND domain = ? LIMIT 1`).bind(project.id, domain).first()
        : null;
      const now = nowIso();
      const id = existing ? existing.id : newId("gco");
      if (existing) {
        await env.DB.prepare(
          `UPDATE gtm_companies SET name=?, industry=?, size_tier=?, arr_cents=?, stage=?, owner_login=?, tags_json=?, properties_json=?, updated_at=? WHERE id=? AND project_id=?`
        ).bind(name, industry, sizeTier, arrCents, stage, ownerLogin, JSON.stringify(tags), JSON.stringify({ ...safeJsonParse(existing.properties_json, {}), ...props }), now, id, project.id).run();
      } else {
        await env.DB.prepare(
          `INSERT INTO gtm_companies (id, project_id, name, domain, industry, size_tier, arr_cents, stage, owner_login, tags_json, properties_json, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(id, project.id, name, domain, industry, sizeTier, arrCents, stage, ownerLogin, JSON.stringify(tags), JSON.stringify(props), now, now).run();
      }
      const row = await env.DB.prepare(`SELECT * FROM gtm_companies WHERE id = ? LIMIT 1`).bind(id).first();
      const company = formatCompany(row);
      const runs = await dispatchGtmEvent(env, { ...deps, fetchImpl }, {
        project,
        eventName: existing ? "company.updated" : "company.created",
        entityType: "company",
        entity: company,
        actorLogin: user.login || "agent",
        fetchImpl,
      });
      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: existing ? "gtm.company.update" : "gtm.company.create",
          target: id,
          detail: { company_id: id, domain },
        });
      }
      return json({ ok: true, created: !existing, company, workflow_runs: runs }, existing ? 200 : 201);
    }],

    // PATCH /api/projects/:slug/gtm/companies/:companyId
    ["PATCH", /^\/api\/projects\/([\w-]+)\/gtm\/companies\/([\w-]+)$/, async ({ req, env, user }, slug, companyId) => {
      const { project } = await requireGtmAccess(env, user, slug, "write");
      const existing = await env.DB.prepare(`SELECT * FROM gtm_companies WHERE id = ? AND project_id = ? LIMIT 1`).bind(companyId, project.id).first();
      if (!existing) fail(404, "not_found", "Company not found");
      const body = await readJson(req);
      const nextName = body.name !== undefined ? strFn(body.name, 160, { min: 1, name: "name" }) : existing.name;
      const nextDomain = body.domain !== undefined ? cleanDomain(body.domain) : existing.domain;
      const nextIndustry = body.industry !== undefined ? String(body.industry).trim().slice(0, 80) : existing.industry;
      const nextStage = body.stage !== undefined ? String(body.stage).trim().toLowerCase() : existing.stage;
      if (!VALID_COMPANY_STAGES.includes(nextStage)) fail(400, "invalid_stage", `stage must be one of: ${VALID_COMPANY_STAGES.join(", ")}`);
      const nextArrCents = body.arr_usd !== undefined ? Math.max(0, Math.round(Number(body.arr_usd) * 100)) : existing.arr_cents;
      const nextTags = body.tags !== undefined ? sanitizeTags(body.tags) : safeJsonParse(existing.tags_json, []);
      const nextProps = body.properties !== undefined ? { ...safeJsonParse(existing.properties_json, {}), ...sanitizeProperties(body.properties) } : safeJsonParse(existing.properties_json, {});
      const now = nowIso();
      await env.DB.prepare(
        `UPDATE gtm_companies SET name=?, domain=?, industry=?, stage=?, arr_cents=?, tags_json=?, properties_json=?, updated_at=? WHERE id=? AND project_id=?`
      ).bind(nextName, nextDomain, nextIndustry, nextStage, nextArrCents, JSON.stringify(nextTags), JSON.stringify(nextProps), now, companyId, project.id).run();
      const row = await env.DB.prepare(`SELECT * FROM gtm_companies WHERE id = ? LIMIT 1`).bind(companyId).first();
      const company = formatCompany(row);
      const runs = await dispatchGtmEvent(env, { ...deps, fetchImpl }, {
        project,
        eventName: "company.updated",
        entityType: "company",
        entity: company,
        actorLogin: user.login || "agent",
        fetchImpl,
      });
      return json({ ok: true, company, workflow_runs: runs });
    }],

    // GET /api/projects/:slug/gtm/contacts
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/contacts$/, async ({ env, user, url }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const stage = String(url.searchParams.get("lifecycle_stage") || "").trim().toLowerCase();
      const companyId = String(url.searchParams.get("company_id") || "").trim();
      const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, Number.parseInt(url.searchParams.get("limit") || "100", 10) || 100));
      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (stage) {
        if (!VALID_LIFECYCLE_STAGES.includes(stage)) fail(400, "invalid_stage", `lifecycle_stage must be one of: ${VALID_LIFECYCLE_STAGES.join(", ")}`);
        clauses.push("lifecycle_stage = ?");
        binds.push(stage);
      }
      if (companyId) {
        clauses.push("company_id = ?");
        binds.push(companyId);
      }
      if (q) {
        clauses.push("(LOWER(email) LIKE ? OR LOWER(full_name) LIKE ? OR LOWER(title) LIKE ?)");
        const like = `%${q.slice(0, 80)}%`;
        binds.push(like, like, like);
      }
      const res = await env.DB.prepare(
        `SELECT * FROM gtm_contacts WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`
      ).bind(...binds, limit).all();
      const contacts = ((res && res.results) || []).map(formatContact);
      return json({ ok: true, count: contacts.length, contacts });
    }],

    // POST /api/projects/:slug/gtm/contacts (upsert by email + fire workflows)
    ["POST", /^\/api\/projects\/([\w-]+)\/gtm\/contacts$/, async ({ req, env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "write");
      const body = await readJson(req);
      const email = normalizeEmail(body.email);
      if (!EMAIL_RE.test(email)) fail(400, "invalid_email", "valid email is required");
      const fullName = String(body.full_name || body.name || "").trim().slice(0, 160);
      const title = String(body.title || "").trim().slice(0, 120);
      const phone = String(body.phone || "").trim().slice(0, 40);
      const companyId = body.company_id ? String(body.company_id).trim().slice(0, 80) : null;
      const lifecycleStage = String(body.lifecycle_stage || "lead").trim().toLowerCase();
      if (!VALID_LIFECYCLE_STAGES.includes(lifecycleStage)) {
        fail(400, "invalid_stage", `lifecycle_stage must be one of: ${VALID_LIFECYCLE_STAGES.join(", ")}`);
      }
      const leadScore = Math.max(0, Math.min(1000, Math.round(Number(body.lead_score ?? 0) || 0)));
      const source = String(body.source || "api").trim().slice(0, 64);
      const ownerLogin = String(body.owner_login || user.login || "").trim().slice(0, 80);
      const tags = sanitizeTags(body.tags);
      const props = sanitizeProperties(body.properties);

      const existing = await env.DB.prepare(
        `SELECT * FROM gtm_contacts WHERE project_id = ? AND email = ? LIMIT 1`
      ).bind(project.id, email).first();
      const now = nowIso();
      const id = existing ? existing.id : newId("gct");
      if (existing) {
        await env.DB.prepare(
          `UPDATE gtm_contacts SET company_id=?, full_name=?, title=?, phone=?, lifecycle_stage=?, lead_score=?, source=?, owner_login=?, tags_json=?, properties_json=?, updated_at=? WHERE id=? AND project_id=?`
        ).bind(
          companyId ?? existing.company_id,
          fullName || existing.full_name,
          title || existing.title,
          phone || existing.phone,
          body.lifecycle_stage ? lifecycleStage : existing.lifecycle_stage,
          body.lead_score !== undefined ? leadScore : existing.lead_score,
          body.source ? source : existing.source,
          ownerLogin,
          JSON.stringify(body.tags !== undefined ? tags : safeJsonParse(existing.tags_json, [])),
          JSON.stringify({ ...safeJsonParse(existing.properties_json, {}), ...props }),
          now,
          id,
          project.id
        ).run();
      } else {
        await env.DB.prepare(
          `INSERT INTO gtm_contacts (id, project_id, company_id, email, full_name, title, phone, lifecycle_stage, lead_score, source, owner_login, tags_json, properties_json, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(id, project.id, companyId, email, fullName, title, phone, lifecycleStage, leadScore, source, ownerLogin, JSON.stringify(tags), JSON.stringify(props), now, now).run();
      }
      const row = await env.DB.prepare(`SELECT * FROM gtm_contacts WHERE id = ? LIMIT 1`).bind(id).first();
      const contact = formatContact(row);
      const runs = await dispatchGtmEvent(env, { ...deps, fetchImpl }, {
        project,
        eventName: existing ? "contact.updated" : "contact.created",
        entityType: "contact",
        entity: contact,
        actorLogin: user.login || "agent",
        fetchImpl,
      });
      const fresh = await env.DB.prepare(`SELECT * FROM gtm_contacts WHERE id = ? LIMIT 1`).bind(id).first();
      return json({ ok: true, created: !existing, contact: formatContact(fresh || row), workflow_runs: runs }, existing ? 200 : 201);
    }],

    // PATCH /api/projects/:slug/gtm/contacts/:contactId
    ["PATCH", /^\/api\/projects\/([\w-]+)\/gtm\/contacts\/([\w-]+)$/, async ({ req, env, user }, slug, contactId) => {
      const { project } = await requireGtmAccess(env, user, slug, "write");
      const existing = await env.DB.prepare(`SELECT * FROM gtm_contacts WHERE id = ? AND project_id = ? LIMIT 1`).bind(contactId, project.id).first();
      if (!existing) fail(404, "not_found", "Contact not found");
      const body = await readJson(req);
      const nextStage = body.lifecycle_stage !== undefined ? String(body.lifecycle_stage).trim().toLowerCase() : existing.lifecycle_stage;
      if (!VALID_LIFECYCLE_STAGES.includes(nextStage)) fail(400, "invalid_stage", `lifecycle_stage must be one of: ${VALID_LIFECYCLE_STAGES.join(", ")}`);
      const nextScore = body.lead_score !== undefined ? Math.max(0, Math.min(1000, Math.round(Number(body.lead_score) || 0))) : existing.lead_score;
      const nextName = body.full_name !== undefined ? String(body.full_name).trim().slice(0, 160) : existing.full_name;
      const nextTitle = body.title !== undefined ? String(body.title).trim().slice(0, 120) : existing.title;
      const nextCompanyId = body.company_id !== undefined ? (body.company_id ? String(body.company_id).trim().slice(0, 80) : null) : existing.company_id;
      const nextTags = body.tags !== undefined ? sanitizeTags(body.tags) : safeJsonParse(existing.tags_json, []);
      const nextProps = body.properties !== undefined ? { ...safeJsonParse(existing.properties_json, {}), ...sanitizeProperties(body.properties) } : safeJsonParse(existing.properties_json, {});
      const now = nowIso();
      await env.DB.prepare(
        `UPDATE gtm_contacts SET company_id=?, full_name=?, title=?, lifecycle_stage=?, lead_score=?, tags_json=?, properties_json=?, updated_at=? WHERE id=? AND project_id=?`
      ).bind(nextCompanyId, nextName, nextTitle, nextStage, nextScore, JSON.stringify(nextTags), JSON.stringify(nextProps), now, contactId, project.id).run();
      const row = await env.DB.prepare(`SELECT * FROM gtm_contacts WHERE id = ? LIMIT 1`).bind(contactId).first();
      const contact = formatContact(row);
      const runs = await dispatchGtmEvent(env, { ...deps, fetchImpl }, {
        project,
        eventName: "contact.updated",
        entityType: "contact",
        entity: contact,
        actorLogin: user.login || "agent",
        fetchImpl,
      });
      const fresh = await env.DB.prepare(`SELECT * FROM gtm_contacts WHERE id = ? LIMIT 1`).bind(contactId).first();
      return json({ ok: true, contact: formatContact(fresh || row), workflow_runs: runs });
    }],

    // GET /api/projects/:slug/gtm/tickets
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/tickets$/, async ({ env, user, url }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const status = String(url.searchParams.get("status") || "").trim().toLowerCase();
      const priority = String(url.searchParams.get("priority") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, Number.parseInt(url.searchParams.get("limit") || "100", 10) || 100));
      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (status) {
        if (!VALID_TICKET_STATUSES.includes(status)) fail(400, "invalid_status", `status must be one of: ${VALID_TICKET_STATUSES.join(", ")}`);
        clauses.push("status = ?");
        binds.push(status);
      }
      if (priority) {
        if (!VALID_TICKET_PRIORITIES.includes(priority)) fail(400, "invalid_priority", `priority must be one of: ${VALID_TICKET_PRIORITIES.join(", ")}`);
        clauses.push("priority = ?");
        binds.push(priority);
      }
      const res = await env.DB.prepare(
        `SELECT * FROM gtm_tickets WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`
      ).bind(...binds, limit).all();
      const tickets = ((res && res.results) || []).map(formatTicket);
      return json({ ok: true, count: tickets.length, tickets });
    }],

    // POST /api/projects/:slug/gtm/tickets
    ["POST", /^\/api\/projects\/([\w-]+)\/gtm\/tickets$/, async ({ req, env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "write");
      const body = await readJson(req);
      const subject = strFn(body.subject, 200, { min: 2, name: "subject" });
      const desc = String(body.body || "").trim().slice(0, 4000);
      const status = String(body.status || "open").trim().toLowerCase();
      if (!VALID_TICKET_STATUSES.includes(status)) fail(400, "invalid_status", `status must be one of: ${VALID_TICKET_STATUSES.join(", ")}`);
      const priority = String(body.priority || "normal").trim().toLowerCase();
      if (!VALID_TICKET_PRIORITIES.includes(priority)) fail(400, "invalid_priority", `priority must be one of: ${VALID_TICKET_PRIORITIES.join(", ")}`);
      const id = newId("gtkt");
      const now = nowIso();
      await env.DB.prepare(
        `INSERT INTO gtm_tickets (id, project_id, company_id, contact_id, deal_id, subject, body, status, priority, assignee_login, sla_due_at, tags_json, properties_json, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        id,
        project.id,
        body.company_id ? String(body.company_id).trim().slice(0, 80) : null,
        body.contact_id ? String(body.contact_id).trim().slice(0, 80) : null,
        body.deal_id ? String(body.deal_id).trim().slice(0, 80) : null,
        subject,
        desc,
        status,
        priority,
        String(body.assignee_login || "").trim().slice(0, 80),
        body.sla_due_at ? String(body.sla_due_at).trim().slice(0, 64) : null,
        JSON.stringify(sanitizeTags(body.tags)),
        JSON.stringify(sanitizeProperties(body.properties)),
        now,
        now
      ).run();
      const row = await env.DB.prepare(`SELECT * FROM gtm_tickets WHERE id = ? LIMIT 1`).bind(id).first();
      const ticket = formatTicket(row);
      const runs = await dispatchGtmEvent(env, { ...deps, fetchImpl }, {
        project,
        eventName: "ticket.created",
        entityType: "ticket",
        entity: ticket,
        actorLogin: user.login || "agent",
        fetchImpl,
      });
      const fresh = await env.DB.prepare(`SELECT * FROM gtm_tickets WHERE id = ? LIMIT 1`).bind(id).first();
      return json({ ok: true, ticket: formatTicket(fresh || row), workflow_runs: runs }, 201);
    }],

    // PATCH /api/projects/:slug/gtm/tickets/:ticketId
    ["PATCH", /^\/api\/projects\/([\w-]+)\/gtm\/tickets\/([\w-]+)$/, async ({ req, env, user }, slug, ticketId) => {
      const { project } = await requireGtmAccess(env, user, slug, "write");
      const existing = await env.DB.prepare(`SELECT * FROM gtm_tickets WHERE id = ? AND project_id = ? LIMIT 1`).bind(ticketId, project.id).first();
      if (!existing) fail(404, "not_found", "Ticket not found");
      const body = await readJson(req);
      const nextStatus = body.status !== undefined ? String(body.status).trim().toLowerCase() : existing.status;
      if (!VALID_TICKET_STATUSES.includes(nextStatus)) fail(400, "invalid_status", `status must be one of: ${VALID_TICKET_STATUSES.join(", ")}`);
      const nextPriority = body.priority !== undefined ? String(body.priority).trim().toLowerCase() : existing.priority;
      if (!VALID_TICKET_PRIORITIES.includes(nextPriority)) fail(400, "invalid_priority", `priority must be one of: ${VALID_TICKET_PRIORITIES.join(", ")}`);
      const nextAssignee = body.assignee_login !== undefined ? String(body.assignee_login).trim().slice(0, 80) : existing.assignee_login;
      const now = nowIso();
      await env.DB.prepare(
        `UPDATE gtm_tickets SET status=?, priority=?, assignee_login=?, updated_at=? WHERE id=? AND project_id=?`
      ).bind(nextStatus, nextPriority, nextAssignee, now, ticketId, project.id).run();
      const row = await env.DB.prepare(`SELECT * FROM gtm_tickets WHERE id = ? LIMIT 1`).bind(ticketId).first();
      const ticket = formatTicket(row);
      const runs = nextStatus !== existing.status
        ? await dispatchGtmEvent(env, { ...deps, fetchImpl }, {
            project,
            eventName: "ticket.status_changed",
            entityType: "ticket",
            entity: ticket,
            actorLogin: user.login || "agent",
            fetchImpl,
          })
        : [];
      return json({ ok: true, ticket, workflow_runs: runs });
    }],

    // GET /api/projects/:slug/gtm/schemas
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/schemas$/, async ({ env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const res = await env.DB.prepare(
        `SELECT * FROM gtm_object_schemas WHERE project_id = ? ORDER BY slug ASC`
      ).bind(project.id).all();
      const schemas = ((res && res.results) || []).map(formatSchema);
      return json({ ok: true, count: schemas.length, schemas });
    }],

    // POST /api/projects/:slug/gtm/schemas (lead-only custom object definition)
    ["POST", /^\/api\/projects\/([\w-]+)\/gtm\/schemas$/, async ({ req, env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "lead");
      const body = await readJson(req);
      const schemaSlug = String(body.slug || "").trim().toLowerCase();
      if (!SLUG_RE.test(schemaSlug)) fail(400, "invalid_slug", "schema slug must match ^[a-z][a-z0-9_-]{1,47}$");
      const label = strFn(body.label || schemaSlug, 80, { min: 1, name: "label" });
      const pluralLabel = strFn(body.plural_label || `${label}s`, 80, { min: 1, name: "plural_label" });
      const description = String(body.description || "").trim().slice(0, 400);
      const vFields = validateSchemaFields(body.fields);
      if (!vFields.ok) fail(400, "invalid_fields", vFields.error);

      const existing = await env.DB.prepare(
        `SELECT * FROM gtm_object_schemas WHERE project_id = ? AND slug = ? LIMIT 1`
      ).bind(project.id, schemaSlug).first();
      const now = nowIso();
      const id = existing ? existing.id : newId("gobj");
      if (existing) {
        await env.DB.prepare(
          `UPDATE gtm_object_schemas SET label=?, plural_label=?, description=?, fields_json=?, updated_at=? WHERE id=? AND project_id=?`
        ).bind(label, pluralLabel, description, JSON.stringify(vFields.fields), now, id, project.id).run();
      } else {
        await env.DB.prepare(
          `INSERT INTO gtm_object_schemas (id, project_id, slug, label, plural_label, description, fields_json, created_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`
        ).bind(id, project.id, schemaSlug, label, pluralLabel, description, JSON.stringify(vFields.fields), user.login || "", now, now).run();
      }
      const row = await env.DB.prepare(`SELECT * FROM gtm_object_schemas WHERE id = ? LIMIT 1`).bind(id).first();
      return json({ ok: true, created: !existing, schema: formatSchema(row) }, existing ? 200 : 201);
    }],

    // GET /api/projects/:slug/gtm/objects/:schemaSlug/records
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/objects\/([\w-]+)\/records$/, async ({ env, user, url }, slug, schemaSlug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const schemaRow = await env.DB.prepare(
        `SELECT * FROM gtm_object_schemas WHERE project_id = ? AND slug = ? LIMIT 1`
      ).bind(project.id, schemaSlug).first();
      if (!schemaRow) fail(404, "schema_not_found", `Custom object schema '${schemaSlug}' not found`);
      const limit = Math.max(1, Math.min(200, Number.parseInt(url.searchParams.get("limit") || "100", 10) || 100));
      const res = await env.DB.prepare(
        `SELECT * FROM gtm_records WHERE project_id = ? AND schema_slug = ? ORDER BY updated_at DESC LIMIT ?`
      ).bind(project.id, schemaSlug, limit).all();
      const records = ((res && res.results) || []).map(formatRecord);
      return json({ ok: true, schema: formatSchema(schemaRow), count: records.length, records });
    }],

    // POST /api/projects/:slug/gtm/objects/:schemaSlug/records (validated against schema + fires workflows)
    ["POST", /^\/api\/projects\/([\w-]+)\/gtm\/objects\/([\w-]+)\/records$/, async ({ req, env, user }, slug, schemaSlug) => {
      const { project } = await requireGtmAccess(env, user, slug, "write");
      const schemaRow = await env.DB.prepare(
        `SELECT * FROM gtm_object_schemas WHERE project_id = ? AND slug = ? LIMIT 1`
      ).bind(project.id, schemaSlug).first();
      if (!schemaRow) fail(404, "schema_not_found", `Custom object schema '${schemaSlug}' not found`);
      const fields = safeJsonParse(schemaRow.fields_json, []);
      const body = await readJson(req);
      const title = strFn(body.title, 200, { min: 1, name: "title" });
      const validated = validateRecordData(fields, body.data);
      if (!validated.ok) fail(400, "validation_error", validated.errors.join("; "));

      const externalId = body.external_id ? String(body.external_id).trim().slice(0, 128) : null;
      const existing = externalId
        ? await env.DB.prepare(
            `SELECT * FROM gtm_records WHERE project_id = ? AND schema_slug = ? AND external_id = ? LIMIT 1`
          ).bind(project.id, schemaSlug, externalId).first()
        : null;
      const now = nowIso();
      const id = existing ? existing.id : newId("grec");
      if (existing) {
        await env.DB.prepare(
          `UPDATE gtm_records SET title=?, company_id=?, contact_id=?, deal_id=?, data_json=?, updated_at=? WHERE id=? AND project_id=?`
        ).bind(
          title,
          body.company_id !== undefined ? (body.company_id || null) : existing.company_id,
          body.contact_id !== undefined ? (body.contact_id || null) : existing.contact_id,
          body.deal_id !== undefined ? (body.deal_id || null) : existing.deal_id,
          JSON.stringify(validated.data),
          now,
          id,
          project.id
        ).run();
      } else {
        await env.DB.prepare(
          `INSERT INTO gtm_records (id, project_id, schema_slug, title, external_id, company_id, contact_id, deal_id, data_json, created_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(
          id,
          project.id,
          schemaSlug,
          title,
          externalId,
          body.company_id ? String(body.company_id).trim().slice(0, 80) : null,
          body.contact_id ? String(body.contact_id).trim().slice(0, 80) : null,
          body.deal_id ? String(body.deal_id).trim().slice(0, 80) : null,
          JSON.stringify(validated.data),
          user.login || "",
          now,
          now
        ).run();
      }
      const row = await env.DB.prepare(`SELECT * FROM gtm_records WHERE id = ? LIMIT 1`).bind(id).first();
      const record = formatRecord(row);
      const runs = await dispatchGtmEvent(env, { ...deps, fetchImpl }, {
        project,
        eventName: existing ? "record.updated" : "record.created",
        entityType: `object:${schemaSlug}`,
        entity: record,
        actorLogin: user.login || "agent",
        fetchImpl,
      });
      return json({ ok: true, created: !existing, record, workflow_runs: runs }, existing ? 200 : 201);
    }],

    // GET /api/projects/:slug/gtm/activities
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/activities$/, async ({ env, user, url }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const entityType = String(url.searchParams.get("entity_type") || "").trim();
      const entityId = String(url.searchParams.get("entity_id") || "").trim();
      const limit = Math.max(1, Math.min(200, Number.parseInt(url.searchParams.get("limit") || "50", 10) || 50));
      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (entityType) {
        clauses.push("entity_type = ?");
        binds.push(entityType);
      }
      if (entityId) {
        clauses.push("entity_id = ?");
        binds.push(entityId);
      }
      const res = await env.DB.prepare(
        `SELECT * FROM gtm_activities WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ?`
      ).bind(...binds, limit).all();
      const activities = ((res && res.results) || []).map(formatActivity);
      return json({ ok: true, count: activities.length, activities });
    }],

    // POST /api/projects/:slug/gtm/activities
    ["POST", /^\/api\/projects\/([\w-]+)\/gtm\/activities$/, async ({ req, env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "write");
      const body = await readJson(req);
      const entityType = strFn(body.entity_type, 64, { min: 2, name: "entity_type" }).toLowerCase();
      const entityId = strFn(body.entity_id, 80, { min: 2, name: "entity_id" });
      const kind = String(body.kind || "note").trim().toLowerCase();
      if (!VALID_ACTIVITY_KINDS.includes(kind)) fail(400, "invalid_kind", `kind must be one of: ${VALID_ACTIVITY_KINDS.join(", ")}`);
      const summary = strFn(body.summary, 1000, { min: 1, name: "summary" });
      const meta = sanitizeProperties(body.metadata);
      const id = newId("gact");
      const now = nowIso();
      await env.DB.prepare(
        `INSERT INTO gtm_activities (id, project_id, entity_type, entity_id, kind, actor_login, summary, metadata_json, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).bind(id, project.id, entityType, entityId, kind, user.login || "", summary, JSON.stringify(meta), now).run();
      const row = await env.DB.prepare(`SELECT * FROM gtm_activities WHERE id = ? LIMIT 1`).bind(id).first();
      const activity = formatActivity(row);
      const runs = await dispatchGtmEvent(env, { ...deps, fetchImpl }, {
        project,
        eventName: "activity.logged",
        entityType: "activity",
        entity: activity,
        actorLogin: user.login || "agent",
        fetchImpl,
      });
      return json({ ok: true, activity, workflow_runs: runs }, 201);
    }],

    // GET /api/projects/:slug/gtm/workflows
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/workflows$/, async ({ env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const res = await env.DB.prepare(
        `SELECT * FROM gtm_workflows WHERE project_id = ? ORDER BY updated_at DESC`
      ).bind(project.id).all();
      const workflows = ((res && res.results) || []).map(formatWorkflow);
      return json({ ok: true, count: workflows.length, workflows });
    }],

    // POST /api/projects/:slug/gtm/workflows (lead-only)
    ["POST", /^\/api\/projects\/([\w-]+)\/gtm\/workflows$/, async ({ req, env, user }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "lead");
      const body = await readJson(req);
      const name = strFn(body.name, 120, { min: 2, name: "name" });
      const description = String(body.description || "").trim().slice(0, 400);
      const triggerEvent = String(body.trigger_event || "").trim().toLowerCase();
      if (!VALID_WORKFLOW_EVENTS.includes(triggerEvent)) {
        fail(400, "invalid_trigger", `trigger_event must be one of: ${VALID_WORKFLOW_EVENTS.join(", ")}`);
      }
      const conditions = Array.isArray(body.conditions) ? body.conditions.slice(0, 15) : [];
      for (const c of conditions) {
        if (!c || typeof c !== "object" || !c.field || !VALID_CONDITION_OPS.includes(String(c.op || "eq").toLowerCase())) {
          fail(400, "invalid_condition", `each condition requires field and op in: ${VALID_CONDITION_OPS.join(", ")}`);
        }
      }
      const actions = Array.isArray(body.actions) ? body.actions.slice(0, 10) : [];
      if (actions.length === 0) fail(400, "invalid_actions", "workflow requires at least 1 action");
      for (const a of actions) {
        const t = String((a && a.type) || "").toLowerCase();
        if (!VALID_WORKFLOW_ACTIONS.includes(t)) {
          fail(400, "invalid_action", `action type '${t}' must be one of: ${VALID_WORKFLOW_ACTIONS.join(", ")}`);
        }
        if (t === "emit_webhook") {
          const check = validateOutboundWebhookUrl(a.url);
          if (!check.ok) fail(400, "invalid_webhook_url", check.error);
        }
      }
      const sealedSecret = body.webhook_secret ? await sealSecret(env, String(body.webhook_secret)) : null;
      const enabled = body.enabled !== false ? 1 : 0;
      const id = newId("gwf");
      const now = nowIso();
      await env.DB.prepare(
        `INSERT INTO gtm_workflows (id, project_id, name, description, trigger_event, conditions_json, actions_json, webhook_secret_enc, enabled, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(id, project.id, name, description, triggerEvent, JSON.stringify(conditions), JSON.stringify(actions), sealedSecret, enabled, user.login || "", now, now).run();
      const row = await env.DB.prepare(`SELECT * FROM gtm_workflows WHERE id = ? LIMIT 1`).bind(id).first();
      return json({ ok: true, workflow: formatWorkflow(row) }, 201);
    }],

    // DELETE /api/projects/:slug/gtm/workflows/:workflowId (lead-only)
    ["DELETE", /^\/api\/projects\/([\w-]+)\/gtm\/workflows\/([\w-]+)$/, async ({ env, user }, slug, workflowId) => {
      const { project } = await requireGtmAccess(env, user, slug, "lead");
      const existing = await env.DB.prepare(`SELECT id FROM gtm_workflows WHERE id = ? AND project_id = ? LIMIT 1`).bind(workflowId, project.id).first();
      if (!existing) fail(404, "not_found", "Workflow not found");
      await env.DB.prepare(`DELETE FROM gtm_workflows WHERE id = ? AND project_id = ?`).bind(workflowId, project.id).run();
      return json({ ok: true, deleted: workflowId });
    }],

    // GET /api/projects/:slug/gtm/workflows/runs
    ["GET", /^\/api\/projects\/([\w-]+)\/gtm\/workflows\/runs$/, async ({ env, user, url }, slug) => {
      const { project } = await requireGtmAccess(env, user, slug, "read");
      const limit = Math.max(1, Math.min(200, Number.parseInt(url.searchParams.get("limit") || "50", 10) || 50));
      const res = await env.DB.prepare(
        `SELECT * FROM gtm_workflow_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`
      ).bind(project.id, limit).all();
      const runs = ((res && res.results) || []).map(formatWorkflowRun);
      return json({ ok: true, count: runs.length, runs });
    }],
  ];
}

// ── Streamable HTTP MCP Tool Declarations & Dispatcher ────────────────────

export const GTM_MCP_TOOLS = [
  {
    name: "gtm_overview",
    description: "Get a Space's Headless GTM Infrastructure snapshot: counts of companies, ARR, contacts, deals, open tickets, custom object schemas, active workflows, and recent runs.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "openAW Space slug" } },
      required: ["project"],
    },
  },
  {
    name: "gtm_list_companies",
    description: "List customer companies/accounts in a Space's Headless GTM customer graph.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        stage: { type: "string", enum: [...VALID_COMPANY_STAGES] },
        q: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["project"],
    },
  },
  {
    name: "gtm_upsert_company",
    description: "Create or update a company/account (deduped by domain) and run matching GTM workflows.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        name: { type: "string" },
        domain: { type: "string" },
        industry: { type: "string" },
        size_tier: { type: "string" },
        arr_usd: { type: "number" },
        stage: { type: "string", enum: [...VALID_COMPANY_STAGES] },
        tags: { type: "array", items: { type: "string" } },
        properties: { type: "object" },
      },
      required: ["project", "name"],
    },
  },
  {
    name: "gtm_list_contacts",
    description: "List leads and contacts in a Space's Headless GTM customer graph.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        lifecycle_stage: { type: "string", enum: [...VALID_LIFECYCLE_STAGES] },
        company_id: { type: "string" },
        q: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["project"],
    },
  },
  {
    name: "gtm_upsert_contact",
    description: "Create or upsert a contact/lead by email and automatically execute matching event-driven GTM workflows.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        email: { type: "string" },
        full_name: { type: "string" },
        title: { type: "string" },
        company_id: { type: "string" },
        lifecycle_stage: { type: "string", enum: [...VALID_LIFECYCLE_STAGES] },
        lead_score: { type: "integer" },
        source: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        properties: { type: "object" },
      },
      required: ["project", "email"],
    },
  },
  {
    name: "gtm_list_tickets",
    description: "List customer service/ops tickets in a Space.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        status: { type: "string", enum: [...VALID_TICKET_STATUSES] },
        priority: { type: "string", enum: [...VALID_TICKET_PRIORITIES] },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["project"],
    },
  },
  {
    name: "gtm_create_ticket",
    description: "Open a service/ops ticket linked to a company, contact, or deal and fire ticket.created workflows.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        subject: { type: "string" },
        body: { type: "string" },
        priority: { type: "string", enum: [...VALID_TICKET_PRIORITIES] },
        company_id: { type: "string" },
        contact_id: { type: "string" },
        deal_id: { type: "string" },
        assignee_login: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["project", "subject"],
    },
  },
  {
    name: "gtm_define_object_schema",
    description: "Define or update a typed Custom Object schema (e.g., subscriptions, deployments, referrals) for builders and agents in a Space (lead-only).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        slug: { type: "string" },
        label: { type: "string" },
        plural_label: { type: "string" },
        description: { type: "string" },
        fields: { type: "array", items: { type: "object" } },
      },
      required: ["project", "slug", "fields"],
    },
  },
  {
    name: "gtm_upsert_record",
    description: "Create or upsert a typed Custom Object record validated against its schema and fire record workflows.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        schema_slug: { type: "string" },
        title: { type: "string" },
        external_id: { type: "string" },
        company_id: { type: "string" },
        contact_id: { type: "string" },
        deal_id: { type: "string" },
        data: { type: "object" },
      },
      required: ["project", "schema_slug", "title", "data"],
    },
  },
  {
    name: "gtm_list_records",
    description: "List records for a builder-defined Custom Object schema.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        schema_slug: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["project", "schema_slug"],
    },
  },
  {
    name: "gtm_log_activity",
    description: "Append an audit-logged interaction or agent action to a company, contact, deal, ticket, or custom record timeline.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        entity_type: { type: "string" },
        entity_id: { type: "string" },
        kind: { type: "string", enum: [...VALID_ACTIVITY_KINDS] },
        summary: { type: "string" },
        metadata: { type: "object" },
      },
      required: ["project", "entity_type", "entity_id", "summary"],
    },
  },
  {
    name: "gtm_create_workflow",
    description: "Create a declarative event-driven GTM workflow rule (trigger -> conditions -> set_field / create_ticket / log_activity / post_channel / emit_webhook / require_decision_card).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        trigger_event: { type: "string", enum: [...VALID_WORKFLOW_EVENTS] },
        conditions: { type: "array", items: { type: "object" } },
        actions: { type: "array", items: { type: "object" } },
        webhook_secret: { type: "string" },
        enabled: { type: "boolean" },
      },
      required: ["project", "name", "trigger_event", "actions"],
    },
  },
  {
    name: "gtm_list_workflow_runs",
    description: "Inspect the audit ledger of executed GTM workflow runs and pending Decision Card gates.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["project"],
    },
  },
];

export async function handleGtmMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  if (!name || !name.startsWith("gtm_")) return null;
  const base = (typeof appOrigin === "function" ? appOrigin(env) : null) || "https://www.openaw.org";

  const requireWrite = (actionLabel) => {
    if (!user || !(user.scopes || []).includes("write")) {
      throw new ToolError(`This token is read-only. Create a token with the write scope to ${actionLabel}.`);
    }
  };

  const callJson = async (path, { method = "GET", body = null } = {}) => {
    const req = new Request(`${base}${path}`, {
      method,
      headers: body !== null ? { "content-type": "application/json" } : undefined,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  };

  if (name === "gtm_overview") {
    const slug = need(args.project, "project");
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/overview`);
  }
  if (name === "gtm_list_companies") {
    const slug = need(args.project, "project");
    const qp = new URLSearchParams();
    if (args.stage) qp.set("stage", String(args.stage));
    if (args.q) qp.set("q", String(args.q));
    if (args.limit !== undefined) qp.set("limit", String(args.limit));
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/companies${qs}`);
  }
  if (name === "gtm_upsert_company") {
    requireWrite("upsert GTM companies");
    const slug = need(args.project, "project");
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/companies`, {
      method: "POST",
      body: { ...args, name: need(args.name, "name") },
    });
  }
  if (name === "gtm_list_contacts") {
    const slug = need(args.project, "project");
    const qp = new URLSearchParams();
    if (args.lifecycle_stage) qp.set("lifecycle_stage", String(args.lifecycle_stage));
    if (args.company_id) qp.set("company_id", String(args.company_id));
    if (args.q) qp.set("q", String(args.q));
    if (args.limit !== undefined) qp.set("limit", String(args.limit));
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/contacts${qs}`);
  }
  if (name === "gtm_upsert_contact") {
    requireWrite("upsert GTM contacts");
    const slug = need(args.project, "project");
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/contacts`, {
      method: "POST",
      body: { ...args, email: need(args.email, "email") },
    });
  }
  if (name === "gtm_list_tickets") {
    const slug = need(args.project, "project");
    const qp = new URLSearchParams();
    if (args.status) qp.set("status", String(args.status));
    if (args.priority) qp.set("priority", String(args.priority));
    if (args.limit !== undefined) qp.set("limit", String(args.limit));
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/tickets${qs}`);
  }
  if (name === "gtm_create_ticket") {
    requireWrite("create GTM tickets");
    const slug = need(args.project, "project");
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/tickets`, {
      method: "POST",
      body: { ...args, subject: need(args.subject, "subject") },
    });
  }
  if (name === "gtm_define_object_schema") {
    requireWrite("define custom GTM object schemas");
    const slug = need(args.project, "project");
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/schemas`, {
      method: "POST",
      body: { ...args, slug: need(args.slug, "slug") },
    });
  }
  if (name === "gtm_upsert_record") {
    requireWrite("upsert custom GTM records");
    const slug = need(args.project, "project");
    const schemaSlug = need(args.schema_slug, "schema_slug");
    return callJson(
      `/api/projects/${encodeURIComponent(slug)}/gtm/objects/${encodeURIComponent(schemaSlug)}/records`,
      {
        method: "POST",
        body: { ...args, title: need(args.title, "title") },
      }
    );
  }
  if (name === "gtm_list_records") {
    const slug = need(args.project, "project");
    const schemaSlug = need(args.schema_slug, "schema_slug");
    const qs = args.limit !== undefined ? `?limit=${encodeURIComponent(String(args.limit))}` : "";
    return callJson(
      `/api/projects/${encodeURIComponent(slug)}/gtm/objects/${encodeURIComponent(schemaSlug)}/records${qs}`
    );
  }
  if (name === "gtm_log_activity") {
    requireWrite("log GTM timeline activities");
    const slug = need(args.project, "project");
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/activities`, {
      method: "POST",
      body: {
        ...args,
        entity_type: need(args.entity_type, "entity_type"),
        entity_id: need(args.entity_id, "entity_id"),
        summary: need(args.summary, "summary"),
      },
    });
  }
  if (name === "gtm_create_workflow") {
    requireWrite("create GTM workflows");
    const slug = need(args.project, "project");
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/workflows`, {
      method: "POST",
      body: {
        ...args,
        name: need(args.name, "name"),
        trigger_event: need(args.trigger_event, "trigger_event"),
      },
    });
  }
  if (name === "gtm_list_workflow_runs") {
    const slug = need(args.project, "project");
    const qs = args.limit !== undefined ? `?limit=${encodeURIComponent(String(args.limit))}` : "";
    return callJson(`/api/projects/${encodeURIComponent(slug)}/gtm/workflows/runs${qs}`);
  }
  return null;
}

// ── OpenAPI 3.1 Paths ─────────────────────────────────────────────────────

export const GTM_OPENAPI_PATHS = {
  "/api/projects/{slug}/gtm/overview": {
    get: {
      summary: "Headless GTM Infrastructure overview (companies, ARR, contacts, deals, open tickets, custom schemas, workflows, and agent endpoints)",
      security: [{ bearerPat: [] }, { aitheriumBearer: [] }],
    },
  },
  "/api/projects/{slug}/gtm/companies": {
    get: { summary: "List customer companies/accounts in a Space", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
    post: { summary: "Create or upsert a company/account (deduped by domain) and run GTM workflows", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/companies/{companyId}": {
    patch: { summary: "Update a company/account and trigger company.updated workflows", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/contacts": {
    get: { summary: "List leads and contacts in a Space", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
    post: { summary: "Create or upsert a contact/lead by email and fire contact workflows", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/contacts/{contactId}": {
    patch: { summary: "Update a contact/lead (lifecycle stage, score, properties) and fire workflows", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/tickets": {
    get: { summary: "List service and ops tickets in a Space", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
    post: { summary: "Create a service/ops ticket and fire ticket.created workflows", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/tickets/{ticketId}": {
    patch: { summary: "Update ticket status/priority/assignee and fire ticket.status_changed workflows", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/schemas": {
    get: { summary: "List builder-defined Custom Object schemas", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
    post: { summary: "Create or update a typed Custom Object schema (lead-only)", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/objects/{schemaSlug}/records": {
    get: { summary: "List records for a Custom Object schema", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
    post: { summary: "Create or upsert a schema-validated Custom Object record and fire workflows", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/activities": {
    get: { summary: "List unified GTM customer timeline activities", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
    post: { summary: "Log an interaction or agent action to a customer timeline", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/workflows": {
    get: { summary: "List declarative event-driven GTM workflows", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
    post: { summary: "Create an event-driven GTM workflow (set_field, create_ticket, post_channel, signed HTTPS webhook, Decision Card gate)", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/workflows/{workflowId}": {
    delete: { summary: "Delete a GTM workflow (lead-only)", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
  "/api/projects/{slug}/gtm/workflows/runs": {
    get: { summary: "List GTM workflow execution audit runs and pending Decision Card gates", security: [{ bearerPat: [] }, { aitheriumBearer: [] }] },
  },
};

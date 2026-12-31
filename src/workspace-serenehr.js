// src/workspace-serenehr.js — Sovereign SereneHR (OccupySaaS BambooHR-compatible HRIS) for openAW Spaces
// Standalone D1-backed HR & onboarding module + hardened live_proxy to a live SereneHR server.
// Wire-compatible with:
//   - occupysaas/serenehr OpenAPI (/api/v1/employees*, /api/v1/time_off/*, /api/v1/whos-out, /api/serenehr/1/*)
//   - awpack/packs/serenehr
//
// Security invariants (mandatory):
//   - Enforce 401 authentication + 403 member/lead RBAC strictly BEFORE any live_proxy fetch.
//   - Full SSRF blocklist: HTTPS-only, no embedded credentials, blocks 127.0.0.0/8, RFC1918
//     (10/8, 172.16/12, 192.168/16), link-local (169.254/16, fe80::/10), CGNAT (100.64.0.0/10),
//     0.0.0.0/8, ::1, fc00::/7, ALL ::ffff:* IPv4-mapped IPv6, metadata.google.internal,
//     metadata.goog, instance-data, localhost, *.localhost, *.internal, *.local, numeric IP literals.
//   - live_proxy passes redirect: "manual" and fails closed with 502 on any 3xx response.
//   - Hard 2 MiB upstream response cap (checked on Content-Length and actual byteLength).
//   - API tokens sealed with AES-256-GCM; bindings never expose raw secrets.

const sereneHrTablesReady = new WeakSet();

export const SERENEHR_MAX_UPSTREAM_BYTES = 2 * 1024 * 1024; // 2 MiB
export const SERENEHR_MODES = Object.freeze(["sovereign_d1", "live_proxy", "hybrid"]);
export const SERENEHR_EMPLOYMENT_STATUSES = Object.freeze([
  "active",
  "onboarding",
  "on_leave",
  "offboarding",
  "terminated"
]);
export const SERENEHR_POLICY_TYPES = Object.freeze(["accruing", "discretionary", "manual"]);
export const SERENEHR_TIME_OFF_UNITS = Object.freeze(["hours", "days"]);
export const SERENEHR_TIME_OFF_STATUSES = Object.freeze([
  "requested",
  "approved",
  "denied",
  "declined",
  "canceled"
]);
export const SERENEHR_CHECKLIST_KINDS = Object.freeze(["onboarding", "offboarding"]);
export const SERENEHR_CHECKLIST_STATUSES = Object.freeze([
  "open",
  "in_progress",
  "completed",
  "cancelled"
]);

const MODE_SET = new Set(SERENEHR_MODES);
const EMP_STATUS_SET = new Set(SERENEHR_EMPLOYMENT_STATUSES);
const POLICY_TYPE_SET = new Set(SERENEHR_POLICY_TYPES);
const UNIT_SET = new Set(SERENEHR_TIME_OFF_UNITS);
const TO_STATUS_SET = new Set(SERENEHR_TIME_OFF_STATUSES);
const CHECKLIST_KIND_SET = new Set(SERENEHR_CHECKLIST_KINDS);
const CHECKLIST_STATUS_SET = new Set(SERENEHR_CHECKLIST_STATUSES);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SEGMENT_RE = /^[a-zA-Z0-9_.-]{1,120}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "metadata",
  "0.0.0.0",
  "0"
]);

// ── Crypto & Seal Helpers ─────────────────────────────────────────────────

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
    (env && (env.SERENEHR_SEAL_KEY || env.SESSION_SECRET || env.AITHER_BUSINESS_SYNC_SECRET)) ||
      "openaw-serenehr-seal-v1"
  );
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`serenehr-seal:${seed}`)
  );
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
  const s = String(sealed || "");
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

function secretHint(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.length <= 6) return "••••";
  return `${s.slice(0, 3)}…${s.slice(-3)}`;
}

// ── Strict SSRF Validation ────────────────────────────────────────────────

function parseIpv4Octets(host) {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  return octets;
}

function isBlockedIpv4Octets(octets) {
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function isBlockedIpv6(rawHost) {
  let h = rawHost.toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  if (!h.includes(":")) return false;
  // Reject zone IDs (fe80::1%eth0)
  if (h.includes("%")) return true;
  // Reject ALL IPv4-mapped IPv6 forms (::ffff:..., 0:0:0:0:0:ffff:...)
  if (h.includes(":ffff:") || h.startsWith("::ffff:")) return true;
  if (h === "::" || h === "::1" || /^0+(:0+)*:0*1?$/.test(h)) return true;
  // Expand leading hextet for ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  const first = h.split(":")[0];
  if (first) {
    const val = Number.parseInt(first, 16);
    if (Number.isFinite(val)) {
      if ((val & 0xfe00) === 0xfc00) return true; // fc00::/7
      if ((val & 0xffc0) === 0xfe80) return true; // fe80::/10
      if ((val & 0xff00) === 0xff00) return true; // ff00::/8
    }
  }
  // Reject IPv4-compatible / embedded dotted-quad IPv6 forms
  if (h.includes(".")) return true;
  return false;
}

export function isBlockedSereneHrHost(rawHost) {
  let host = String(rawHost || "").trim().toLowerCase();
  if (!host) return true;
  if (host.startsWith("[") && host.endsWith("]")) {
    return isBlockedIpv6(host);
  }
  host = host.replace(/\.+$/, "");
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local") ||
    host.endsWith(".arpa")
  ) {
    return true;
  }
  if (host.includes(":")) return isBlockedIpv6(host);
  // Reject integer / hex / octal IPv4 obfuscation (e.g., 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  if (/^[0-9a-fx.]+$/i.test(host) && host.split(".").every((p) => /^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(p))) {
    const octets = parseIpv4Octets(host);
    if (!octets) return true; // Ambiguous short/octal/hex numeric IP literal -> fail closed
    return isBlockedIpv4Octets(octets);
  }
  return false;
}

export function cleanSereneHrHttpsUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 300) return null;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (!u.hostname || isBlockedSereneHrHost(u.hostname)) return null;
  if (u.search || u.hash) return null;
  return u.toString().replace(/\/+$/, "");
}

// ── Input & Normalization Helpers ─────────────────────────────────────────

function cleanSegment(raw, label = "id") {
  const s = String(raw || "").trim();
  if (!s || s === "." || s === ".." || !SEGMENT_RE.test(s)) return null;
  return s;
}

function cleanDate(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  return DATE_RE.test(s) ? s : null;
}

function cleanStr(raw, maxLen = 200) {
  return String(raw || "").trim().slice(0, maxLen);
}

function normalizeTimeOffStatus(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "cancelled") return "canceled";
  return TO_STATUS_SET.has(s) ? s : null;
}

function parseJsonSafe(raw, fallback) {
  if (raw && typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw || ""));
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function defaultChecklistItems(kind, { servidoraTicketRef = "", signxlineEnvelopeRef = "" } = {}) {
  if (kind === "offboarding") {
    return [
      {
        key: "zeroauthy_revoke",
        title: "Revoke ZeroAuthy SSO sessions and API tokens",
        system: "zeroauthy",
        ref: servidoraTicketRef || "",
        done: false
      },
      {
        key: "servidora_it_reclaim",
        title: "Reclaim laptop & hardware via Servidora IT ticket",
        system: "servidora",
        ref: servidoraTicketRef || "",
        done: false
      },
      {
        key: "signxline_separation",
        title: "Collect signed separation & IP acknowledgement in SignXLine",
        system: "signxline",
        ref: signxlineEnvelopeRef || "",
        done: false
      }
    ];
  }
  return [
    {
      key: "signxline_offer",
      title: "Send & counter-sign offer letter and NDA in SignXLine",
      system: "signxline",
      ref: signxlineEnvelopeRef || "",
      done: false
    },
    {
      key: "servidora_w1_it",
      title: "Provision workstation & ZeroAuthy SSO via Servidora W1 IT ticket",
      system: "servidora",
      ref: servidoraTicketRef || "",
      done: false
    },
    {
      key: "serenehr_profile",
      title: "Complete HRIS profile, manager reporting line, and time-off policy",
      system: "serenehr",
      ref: "",
      done: false
    }
  ];
}

// ── D1 Schema Initialization ──────────────────────────────────────────────

const SERENEHR_DDL = [
  `CREATE TABLE IF NOT EXISTS project_serenehr_bindings (
    project_id TEXT PRIMARY KEY,
    mode TEXT NOT NULL DEFAULT 'sovereign_d1',
    serenehr_url TEXT,
    api_token_enc TEXT,
    api_token_hint TEXT,
    default_timezone TEXT NOT NULL DEFAULT 'UTC',
    default_currency TEXT NOT NULL DEFAULT 'USD',
    servidora_project_slug TEXT,
    signxline_project_slug TEXT,
    auto_it_onboarding INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE TABLE IF NOT EXISTS project_serenehr_employees (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    employee_number TEXT,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    work_email TEXT NOT NULL,
    job_title TEXT,
    department TEXT,
    division TEXT,
    location TEXT,
    supervisor_id TEXT,
    employment_status TEXT NOT NULL DEFAULT 'active',
    hire_date TEXT,
    work_phone TEXT,
    serenehr_remote_id TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_serenehr_emp_project
    ON project_serenehr_employees (project_id, department, last_name)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_serenehr_emp_email
    ON project_serenehr_employees (project_id, lower(work_email))`,
  `CREATE TABLE IF NOT EXISTS project_serenehr_time_off_balances (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    time_off_type TEXT NOT NULL,
    policy_type TEXT NOT NULL DEFAULT 'accruing',
    units TEXT NOT NULL DEFAULT 'hours',
    balance REAL NOT NULL DEFAULT 0,
    used_ytd REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (project_id, employee_id, time_off_type)
  )`,
  `CREATE TABLE IF NOT EXISTS project_serenehr_time_off_requests (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    time_off_type TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    units TEXT NOT NULL DEFAULT 'hours',
    status TEXT NOT NULL DEFAULT 'requested',
    note TEXT,
    decision_note TEXT,
    decided_by TEXT,
    decided_at TEXT,
    serenehr_remote_id TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_serenehr_tor_project
    ON project_serenehr_time_off_requests (project_id, status, start_date)`,
  `CREATE TABLE IF NOT EXISTS project_serenehr_checklists (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'onboarding',
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    items_json TEXT NOT NULL DEFAULT '[]',
    servidora_ticket_ref TEXT,
    signxline_envelope_ref TEXT,
    owner_id TEXT,
    due_date TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_serenehr_chk_project
    ON project_serenehr_checklists (project_id, kind, status)`
];

export async function ensureSereneHrTables(env) {
  if (!env || !env.DB) return;
  if (sereneHrTablesReady.has(env.DB)) return;
  for (const stmt of SERENEHR_DDL) {
    await env.DB.prepare(stmt).run();
  }
  sereneHrTablesReady.add(env.DB);
}

// ── Formatters ────────────────────────────────────────────────────────────

function formatBinding(row) {
  if (!row) {
    return {
      mode: "sovereign_d1",
      serenehr_url: null,
      has_api_token: false,
      api_token_hint: "",
      default_timezone: "UTC",
      default_currency: "USD",
      servidora_project_slug: null,
      signxline_project_slug: null,
      auto_it_onboarding: true,
      updated_by: null,
      updated_at: null
    };
  }
  return {
    mode: row.mode || "sovereign_d1",
    serenehr_url: row.serenehr_url || null,
    has_api_token: Boolean(row.api_token_enc),
    api_token_hint: row.api_token_hint || "",
    default_timezone: row.default_timezone || "UTC",
    default_currency: row.default_currency || "USD",
    servidora_project_slug: row.servidora_project_slug || null,
    signxline_project_slug: row.signxline_project_slug || null,
    auto_it_onboarding: Number(row.auto_it_onboarding) !== 0,
    updated_by: row.updated_by || null,
    updated_at: row.updated_at || null
  };
}

function formatEmployee(row) {
  if (!row) return null;
  return {
    id: row.id,
    employee_number: row.employee_number || null,
    first_name: row.first_name,
    last_name: row.last_name,
    display_name: `${row.first_name} ${row.last_name}`.trim(),
    work_email: row.work_email,
    job_title: row.job_title || "",
    department: row.department || "",
    division: row.division || "",
    location: row.location || "",
    supervisor_id: row.supervisor_id || null,
    employment_status: row.employment_status || "active",
    hire_date: row.hire_date || null,
    work_phone: row.work_phone || "",
    serenehr_remote_id: row.serenehr_remote_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatEmployeeBambooCompat(emp) {
  return {
    id: emp.serenehr_remote_id || emp.id,
    employeeNumber: emp.employee_number || null,
    firstName: emp.first_name,
    lastName: emp.last_name,
    displayName: emp.display_name,
    workEmail: emp.work_email,
    jobTitle: emp.job_title,
    department: emp.department,
    division: emp.division,
    location: emp.location,
    supervisor: emp.supervisor_id,
    status: emp.employment_status,
    hireDate: emp.hire_date,
    workPhone: emp.work_phone
  };
}

function formatTimeOffRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    employee_id: row.employee_id,
    time_off_type: row.time_off_type,
    start_date: row.start_date,
    end_date: row.end_date,
    amount: Number(row.amount || 0),
    units: row.units || "hours",
    status: row.status,
    note: row.note || "",
    decision_note: row.decision_note || "",
    decided_by: row.decided_by || null,
    decided_at: row.decided_at || null,
    serenehr_remote_id: row.serenehr_remote_id || null,
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatChecklist(row) {
  if (!row) return null;
  return {
    id: row.id,
    employee_id: row.employee_id,
    kind: row.kind,
    title: row.title,
    status: row.status,
    items: parseJsonSafe(row.items_json, []),
    cross_links: {
      servidora_ticket_ref: row.servidora_ticket_ref || null,
      signxline_envelope_ref: row.signxline_envelope_ref || null
    },
    owner_id: row.owner_id || null,
    due_date: row.due_date || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function buildOrgTree(employees) {
  const byId = new Map();
  for (const e of employees) {
    byId.set(e.id, { ...e, direct_reports: [] });
  }
  const roots = [];
  for (const node of byId.values()) {
    if (node.supervisor_id && node.supervisor_id !== node.id && byId.has(node.supervisor_id)) {
      byId.get(node.supervisor_id).direct_reports.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

// ── Route Factory ─────────────────────────────────────────────────────────

export function createSereneHrRoutes(deps) {
  const {
    one,
    all,
    run,
    newId,
    nowIso,
    json,
    fail,
    readJson,
    loadProject,
    membershipOf,
    can,
    audit,
    fetchImpl
  } = deps;

  const ROLE_RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 };

  function roleRank(user, membership) {
    if (!user || user.banned_at || !membership || membership.banned_at) return 0;
    return ROLE_RANK[membership.role] || 0;
  }

  // Mandatory security gate: 401 auth + 403 member/lead RBAC BEFORE any live_proxy fetch!
  async function requireHrAccess(env, slug, user, { requireLead = false } = {}) {
    if (!user || user.banned_at) {
      fail(401, "unauthorized", "Authentication required to access SereneHR workspace.");
    }
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    const rank = roleRank(user, membership);
    if (requireLead) {
      const leadAllowed =
        rank >= ROLE_RANK.lead ||
        (typeof can === "function" && can("lead", { user, membership, project, env }));
      if (!leadAllowed) {
        fail(403, "forbidden", "Lead or owner role required for this SereneHR action.");
      }
    } else {
      if (rank < ROLE_RANK.member) {
        fail(403, "forbidden", "Active Space membership required to access SereneHR data.");
      }
    }
    return { project, membership, rank };
  }

  async function loadBinding(env, projectId) {
    return one(env, "SELECT * FROM project_serenehr_bindings WHERE project_id = ?", projectId);
  }

  async function proxyToLiveSereneHr(env, binding, method, pathAndQuery, bodyObj = null) {
    const base = cleanSereneHrHttpsUrl(binding && binding.serenehr_url);
    if (!base) {
      fail(
        502,
        "invalid_serenehr_upstream",
        "Live SereneHR URL is missing or blocked by SSRF policy."
      );
    }
    const token =
      binding && binding.api_token_enc ? await unsealSecret(env, binding.api_token_enc) : null;
    const headers = {
      accept: "application/json",
      "user-agent": "openaw-serenehr-bridge/1.0"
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
      fail(502, "upstream_redirect_blocked", "Refusing HTTP redirect from live SereneHR upstream.");
    }

    const contentLen = Number.parseInt(
      String((upstream.headers && upstream.headers.get && upstream.headers.get("content-length")) || "0"),
      10
    );
    if (Number.isFinite(contentLen) && contentLen > SERENEHR_MAX_UPSTREAM_BYTES) {
      fail(502, "upstream_payload_too_large", "Live SereneHR upstream response exceeds 2 MiB cap.");
    }

    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > SERENEHR_MAX_UPSTREAM_BYTES) {
      fail(502, "upstream_payload_too_large", "Live SereneHR upstream response exceeds 2 MiB cap.");
    }

    const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    let parsed = {};
    if (text.trim()) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text.slice(0, 500) };
      }
    }
    if (!upstream.ok) {
      fail(
        upstream.status >= 500 ? 502 : upstream.status,
        "serenehr_upstream_error",
        `Live SereneHR returned HTTP ${upstream.status}`
      );
    }
    return { status: upstream.status, data: parsed };
  }

  return {
    // ── Binding ───────────────────────────────────────────────────────────
    async getBinding({ env, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const row = await loadBinding(env, project.id);
      return json({ binding: formatBinding(row) });
    },

    async putBinding({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: true });
      const body = await readJson(req);
      const existing = await loadBinding(env, project.id);

      const mode = String(body.mode || (existing && existing.mode) || "sovereign_d1")
        .trim()
        .toLowerCase();
      if (!MODE_SET.has(mode)) {
        fail(400, "invalid_mode", `mode must be one of: ${SERENEHR_MODES.join(", ")}`);
      }

      let serenehrUrl = existing ? existing.serenehr_url : null;
      if (body.serenehr_url !== undefined) {
        if (body.serenehr_url === null || String(body.serenehr_url).trim() === "") {
          serenehrUrl = null;
        } else {
          const cleaned = cleanSereneHrHttpsUrl(body.serenehr_url);
          if (!cleaned) {
            fail(
              400,
              "invalid_serenehr_url",
              "serenehr_url must be a public https:// URL (private/loopback/metadata hosts blocked)."
            );
          }
          serenehrUrl = cleaned;
        }
      }
      if ((mode === "live_proxy" || mode === "hybrid") && !serenehrUrl) {
        fail(400, "serenehr_url_required", `serenehr_url is required when mode is '${mode}'.`);
      }

      let tokenEnc = existing ? existing.api_token_enc : null;
      let tokenHint = existing ? existing.api_token_hint : "";
      if (body.clear_api_token === true) {
        tokenEnc = null;
        tokenHint = "";
      } else if (body.api_token !== undefined && String(body.api_token).trim() !== "") {
        const rawTok = String(body.api_token).trim();
        if (rawTok.length < 8 || rawTok.length > 512) {
          fail(400, "invalid_api_token", "api_token must be between 8 and 512 characters.");
        }
        tokenEnc = await sealSecret(env, rawTok);
        tokenHint = secretHint(rawTok);
      }

      const tz = cleanStr(
        body.default_timezone || (existing && existing.default_timezone) || "UTC",
        64
      );
      if (!tz || tz === "Local") {
        fail(400, "invalid_timezone", "default_timezone must be a valid IANA time zone.");
      }

      const curr = String(body.default_currency || (existing && existing.default_currency) || "USD")
        .trim()
        .toUpperCase();
      if (!CURRENCY_RE.test(curr)) {
        fail(400, "invalid_currency", "default_currency must be a 3-letter ISO currency code.");
      }

      const servidoraSlug =
        body.servidora_project_slug !== undefined
          ? cleanStr(body.servidora_project_slug, 80) || null
          : existing
            ? existing.servidora_project_slug
            : null;
      const signxSlug =
        body.signxline_project_slug !== undefined
          ? cleanStr(body.signxline_project_slug, 80) || null
          : existing
            ? existing.signxline_project_slug
            : null;
      const autoIt =
        body.auto_it_onboarding !== undefined
          ? body.auto_it_onboarding
            ? 1
            : 0
          : existing
            ? Number(existing.auto_it_onboarding)
            : 1;

      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_serenehr_bindings (
           project_id, mode, serenehr_url, api_token_enc, api_token_hint,
           default_timezone, default_currency, servidora_project_slug,
           signxline_project_slug, auto_it_onboarding, updated_by, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           mode=excluded.mode,
           serenehr_url=excluded.serenehr_url,
           api_token_enc=excluded.api_token_enc,
           api_token_hint=excluded.api_token_hint,
           default_timezone=excluded.default_timezone,
           default_currency=excluded.default_currency,
           servidora_project_slug=excluded.servidora_project_slug,
           signxline_project_slug=excluded.signxline_project_slug,
           auto_it_onboarding=excluded.auto_it_onboarding,
           updated_by=excluded.updated_by,
           updated_at=excluded.updated_at`,
        project.id,
        mode,
        serenehrUrl,
        tokenEnc,
        tokenHint,
        tz,
        curr,
        servidoraSlug,
        signxSlug,
        autoIt,
        user.id,
        now
      );

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "serenehr.binding.update",
          target: project.slug,
          detail: { mode, has_url: Boolean(serenehrUrl), has_api_token: Boolean(tokenEnc) }
        });
      }
      const saved = await loadBinding(env, project.id);
      return json({ binding: formatBinding(saved) });
    },

    // ── Employees & Org Directory ─────────────────────────────────────────
    async listEmployees({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const url = new URL(req.url);
      const binding = await loadBinding(env, project.id);

      if (binding && binding.mode === "live_proxy") {
        const onlyCurrent = url.searchParams.get("onlyCurrent") !== "false";
        const proxied = await proxyToLiveSereneHr(
          env,
          binding,
          "GET",
          `/api/v1/employees/directory?onlyCurrent=${onlyCurrent ? "true" : "false"}`
        );
        return json({ source: "live_proxy", directory: proxied.data });
      }

      const dept = cleanStr(url.searchParams.get("department"), 80).toLowerCase();
      const status = cleanStr(url.searchParams.get("status"), 40).toLowerCase();
      const q = cleanStr(url.searchParams.get("q"), 120).toLowerCase();
      const view = cleanStr(url.searchParams.get("view"), 32).toLowerCase();

      const rows = await all(
        env,
        "SELECT * FROM project_serenehr_employees WHERE project_id = ? ORDER BY last_name ASC, first_name ASC",
        project.id
      );
      let employees = rows.map(formatEmployee);
      if (dept) employees = employees.filter((e) => e.department.toLowerCase() === dept);
      if (status) employees = employees.filter((e) => e.employment_status.toLowerCase() === status);
      if (q) {
        employees = employees.filter((e) =>
          `${e.display_name} ${e.work_email} ${e.job_title} ${e.department}`.toLowerCase().includes(q)
        );
      }

      if (view === "directory") {
        return json({
          source: "sovereign_d1",
          fields: [
            { id: "displayName", type: "text", name: "Display Name" },
            { id: "jobTitle", type: "list", name: "Job Title" },
            { id: "department", type: "list", name: "Department" },
            { id: "workEmail", type: "email", name: "Work Email" }
          ],
          employees: employees.map(formatEmployeeBambooCompat)
        });
      }

      return json({
        source: "sovereign_d1",
        count: employees.length,
        employees
      });
    },

    async createEmployee({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: true });
      const body = await readJson(req);

      const firstName = cleanStr(body.first_name || body.firstName, 80);
      const lastName = cleanStr(body.last_name || body.lastName, 80);
      const workEmail = cleanStr(body.work_email || body.workEmail, 160).toLowerCase();
      if (!firstName || !lastName || !EMAIL_RE.test(workEmail)) {
        fail(400, "invalid_employee", "first_name, last_name, and valid work_email are required.");
      }

      const empStatus = cleanStr(body.employment_status || "active", 32).toLowerCase();
      if (!EMP_STATUS_SET.has(empStatus)) {
        fail(
          400,
          "invalid_status",
          `employment_status must be one of: ${SERENEHR_EMPLOYMENT_STATUSES.join(", ")}`
        );
      }

      const hireDate = cleanDate(body.hire_date || body.hireDate);
      if (hireDate === null) fail(400, "invalid_date", "hire_date must be YYYY-MM-DD.");

      const binding = await loadBinding(env, project.id);
      let remoteId = null;
      if (binding && (binding.mode === "live_proxy" || binding.mode === "hybrid")) {
        const livePayload = {
          firstName,
          lastName,
          workEmail,
          jobTitle: cleanStr(body.job_title || body.jobTitle, 120),
          department: cleanStr(body.department, 120),
          ...(hireDate ? { hireDate } : {})
        };
        const proxied = await proxyToLiveSereneHr(
          env,
          binding,
          "POST",
          "/api/v1/employees",
          livePayload
        );
        if (binding.mode === "live_proxy") {
          return json({ source: "live_proxy", employee: proxied.data }, 201);
        }
        remoteId = proxied.data && proxied.data.id ? String(proxied.data.id) : null;
      }

      const id = newId("emp");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_serenehr_employees (
           id, project_id, employee_number, first_name, last_name, work_email,
           job_title, department, division, location, supervisor_id,
           employment_status, hire_date, work_phone, serenehr_remote_id,
           created_by, created_at, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        cleanStr(body.employee_number || body.employeeNumber, 40) || null,
        firstName,
        lastName,
        workEmail,
        cleanStr(body.job_title || body.jobTitle, 120),
        cleanStr(body.department, 120),
        cleanStr(body.division, 120),
        cleanStr(body.location, 120),
        cleanStr(body.supervisor_id || body.supervisorId, 80) || null,
        empStatus,
        hireDate || null,
        cleanStr(body.work_phone || body.workPhone, 40),
        remoteId,
        user.id,
        now,
        now
      );

      let checklist = null;
      const wantOnboarding =
        body.create_onboarding_checklist === true ||
        (empStatus === "onboarding" && body.create_onboarding_checklist !== false);
      if (wantOnboarding) {
        const chkId = newId("chk");
        const servRef = cleanStr(body.servidora_ticket_ref, 80) || null;
        const signxRef = cleanStr(body.signxline_envelope_ref, 80) || null;
        const items = defaultChecklistItems("onboarding", {
          servidoraTicketRef: servRef || "",
          signxlineEnvelopeRef: signxRef || ""
        });
        await run(
          env,
          `INSERT INTO project_serenehr_checklists (
             id, project_id, employee_id, kind, title, status, items_json,
             servidora_ticket_ref, signxline_envelope_ref, owner_id, due_date, created_at, updated_at
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          chkId,
          project.id,
          id,
          "onboarding",
          `Onboarding: ${firstName} ${lastName}`,
          "open",
          JSON.stringify(items),
          servRef,
          signxRef,
          user.id,
          hireDate || null,
          now,
          now
        );
        checklist = formatChecklist(
          await one(env, "SELECT * FROM project_serenehr_checklists WHERE id = ?", chkId)
        );
      }

      const saved = await one(env, "SELECT * FROM project_serenehr_employees WHERE id = ?", id);
      return json(
        {
          source: binding && binding.mode === "hybrid" ? "hybrid" : "sovereign_d1",
          employee: formatEmployee(saved),
          onboarding_checklist: checklist
        },
        201
      );
    },

    async getEmployee({ env, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const empId = cleanSegment(params.id, "employee_id");
      if (!empId) fail(400, "invalid_id", "Invalid employee identifier.");

      const binding = await loadBinding(env, project.id);
      if (binding && binding.mode === "live_proxy") {
        const proxied = await proxyToLiveSereneHr(
          env,
          binding,
          "GET",
          `/api/v1/employees/${encodeURIComponent(empId)}`
        );
        return json({ source: "live_proxy", employee: proxied.data });
      }

      const row = await one(
        env,
        "SELECT * FROM project_serenehr_employees WHERE project_id = ? AND id = ?",
        project.id,
        empId
      );
      if (!row) fail(404, "not_found", "Employee not found.");
      const balances = await all(
        env,
        "SELECT * FROM project_serenehr_time_off_balances WHERE project_id = ? AND employee_id = ?",
        project.id,
        empId
      );
      return json({
        source: "sovereign_d1",
        employee: formatEmployee(row),
        time_off_balances: balances
      });
    },

    async patchEmployee({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: true });
      const empId = cleanSegment(params.id, "employee_id");
      if (!empId) fail(400, "invalid_id", "Invalid employee identifier.");

      const existing = await one(
        env,
        "SELECT * FROM project_serenehr_employees WHERE project_id = ? AND id = ?",
        project.id,
        empId
      );
      if (!existing) fail(404, "not_found", "Employee not found.");

      const body = await readJson(req);
      const empStatus =
        body.employment_status !== undefined
          ? cleanStr(body.employment_status, 32).toLowerCase()
          : existing.employment_status;
      if (!EMP_STATUS_SET.has(empStatus)) {
        fail(400, "invalid_status", "Invalid employment_status.");
      }

      const now = nowIso();
      await run(
        env,
        `UPDATE project_serenehr_employees SET
           job_title = ?, department = ?, division = ?, location = ?,
           supervisor_id = ?, employment_status = ?, work_phone = ?, updated_at = ?
         WHERE project_id = ? AND id = ?`,
        body.job_title !== undefined ? cleanStr(body.job_title, 120) : existing.job_title,
        body.department !== undefined ? cleanStr(body.department, 120) : existing.department,
        body.division !== undefined ? cleanStr(body.division, 120) : existing.division,
        body.location !== undefined ? cleanStr(body.location, 120) : existing.location,
        body.supervisor_id !== undefined
          ? cleanStr(body.supervisor_id, 80) || null
          : existing.supervisor_id,
        empStatus,
        body.work_phone !== undefined ? cleanStr(body.work_phone, 40) : existing.work_phone,
        now,
        project.id,
        empId
      );
      const updated = await one(
        env,
        "SELECT * FROM project_serenehr_employees WHERE project_id = ? AND id = ?",
        project.id,
        empId
      );
      return json({ employee: formatEmployee(updated) });
    },

    async getOrgChart({ env, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const binding = await loadBinding(env, project.id);
      if (binding && binding.mode === "live_proxy") {
        const proxied = await proxyToLiveSereneHr(env, binding, "GET", "/api/serenehr/1/directory");
        return json({ source: "live_proxy", directory: proxied.data });
      }
      const rows = await all(
        env,
        "SELECT * FROM project_serenehr_employees WHERE project_id = ? ORDER BY last_name ASC",
        project.id
      );
      const employees = rows.map(formatEmployee);
      return json({
        source: "sovereign_d1",
        headcount: employees.length,
        roots: buildOrgTree(employees)
      });
    },

    // ── Time-Off Balances, Requests, Approvals & Who's Out ────────────────
    async getTimeOffBalances({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const empId = cleanSegment(params.id, "employee_id");
      if (!empId) fail(400, "invalid_id", "Invalid employee identifier.");

      const binding = await loadBinding(env, project.id);
      if (binding && binding.mode === "live_proxy") {
        const url = new URL(req.url);
        const end = cleanDate(url.searchParams.get("end"));
        if (end === null) fail(400, "invalid_date", "end must be YYYY-MM-DD.");
        const qs = end ? `?end=${encodeURIComponent(end)}` : "";
        const proxied = await proxyToLiveSereneHr(
          env,
          binding,
          "GET",
          `/api/v1/employees/${encodeURIComponent(empId)}/time_off/calculator${qs}`
        );
        return json({ source: "live_proxy", balances: proxied.data });
      }

      const balances = await all(
        env,
        "SELECT * FROM project_serenehr_time_off_balances WHERE project_id = ? AND employee_id = ? ORDER BY time_off_type ASC",
        project.id,
        empId
      );
      return json({ source: "sovereign_d1", employee_id: empId, balances });
    },

    async putTimeOffBalance({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: true });
      const empId = cleanSegment(params.id, "employee_id");
      if (!empId) fail(400, "invalid_id", "Invalid employee identifier.");

      const emp = await one(
        env,
        "SELECT id FROM project_serenehr_employees WHERE project_id = ? AND id = ?",
        project.id,
        empId
      );
      if (!emp) fail(404, "not_found", "Employee not found.");

      const body = await readJson(req);
      const timeOffType = cleanStr(body.time_off_type, 80);
      if (!timeOffType) fail(400, "invalid_type", "time_off_type is required.");

      const policyType = cleanStr(body.policy_type || "accruing", 32).toLowerCase();
      if (!POLICY_TYPE_SET.has(policyType)) {
        fail(400, "invalid_policy_type", `policy_type must be one of: ${SERENEHR_POLICY_TYPES.join(", ")}`);
      }
      const units = cleanStr(body.units || "hours", 16).toLowerCase();
      if (!UNIT_SET.has(units)) {
        fail(400, "invalid_units", "units must be 'hours' or 'days'.");
      }

      const balance = Number(body.balance);
      const usedYtd = body.used_ytd !== undefined ? Number(body.used_ytd) : 0;
      if (!Number.isFinite(balance) || !Number.isFinite(usedYtd)) {
        fail(400, "invalid_amount", "balance and used_ytd must be finite numbers.");
      }

      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_serenehr_time_off_balances (
           id, project_id, employee_id, time_off_type, policy_type, units, balance, used_ytd, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id, employee_id, time_off_type) DO UPDATE SET
           policy_type=excluded.policy_type,
           units=excluded.units,
           balance=excluded.balance,
           used_ytd=excluded.used_ytd,
           updated_at=excluded.updated_at`,
        newId("tob"),
        project.id,
        empId,
        timeOffType,
        policyType,
        units,
        Math.round(balance * 10000) / 10000,
        Math.round(usedYtd * 10000) / 10000,
        now
      );
      const saved = await one(
        env,
        "SELECT * FROM project_serenehr_time_off_balances WHERE project_id = ? AND employee_id = ? AND time_off_type = ?",
        project.id,
        empId,
        timeOffType
      );
      return json({ balance: saved });
    },

    async listTimeOffRequests({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const url = new URL(req.url);
      const binding = await loadBinding(env, project.id);

      if (binding && binding.mode === "live_proxy") {
        const qp = new URLSearchParams();
        for (const k of ["employeeId", "start", "end", "status", "type"]) {
          const v = url.searchParams.get(k);
          if (v) qp.set(k, v);
        }
        const qs = qp.toString() ? `?${qp.toString()}` : "";
        const proxied = await proxyToLiveSereneHr(env, binding, "GET", `/api/v1/time_off/requests${qs}`);
        return json({ source: "live_proxy", requests: proxied.data });
      }

      const status = cleanStr(url.searchParams.get("status"), 32).toLowerCase();
      const empId = cleanStr(url.searchParams.get("employee_id"), 80);
      const rows = await all(
        env,
        "SELECT * FROM project_serenehr_time_off_requests WHERE project_id = ? ORDER BY start_date DESC, created_at DESC",
        project.id
      );
      let items = rows.map(formatTimeOffRequest);
      if (status) items = items.filter((r) => r.status === status);
      if (empId) items = items.filter((r) => r.employee_id === empId);
      return json({ source: "sovereign_d1", count: items.length, requests: items });
    },

    async createTimeOffRequest({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project, rank } = await requireHrAccess(env, params.slug, user, {
        requireLead: false
      });
      const isLead = rank >= ROLE_RANK.lead;
      const body = await readJson(req);

      const empId = cleanSegment(body.employee_id || body.employeeId, "employee_id");
      if (!empId) fail(400, "invalid_employee_id", "Valid employee_id is required.");
      const timeOffType = cleanStr(body.time_off_type || body.timeOffTypeId, 80);
      if (!timeOffType) fail(400, "invalid_type", "time_off_type is required.");
      const startDate = cleanDate(body.start_date || body.start);
      const endDate = cleanDate(body.end_date || body.end);
      if (!startDate || !endDate || startDate > endDate) {
        fail(400, "invalid_dates", "Valid start_date <= end_date (YYYY-MM-DD) required.");
      }
      const amount = body.amount !== undefined ? Number(body.amount) : 8;
      if (!Number.isFinite(amount) || amount <= 0 || amount > 2000) {
        fail(400, "invalid_amount", "amount must be a positive number <= 2000.");
      }
      const units = cleanStr(body.units || "hours", 16).toLowerCase();
      if (!UNIT_SET.has(units)) fail(400, "invalid_units", "units must be 'hours' or 'days'.");

      const binding = await loadBinding(env, project.id);
      if (binding && binding.mode === "live_proxy") {
        // Fail closed BEFORE proxying with Space admin credentials: non-leads cannot
        // submit arbitrary employee_id requests against live SereneHR.
        if (!isLead) {
          fail(
            403,
            "forbidden",
            "Lead or owner role required to submit time-off requests in live_proxy mode."
          );
        }
        const proxied = await proxyToLiveSereneHr(
          env,
          binding,
          "PUT",
          `/api/v1/employees/${encodeURIComponent(empId)}/time_off/request`,
          {
            status: "requested",
            start: startDate,
            end: endDate,
            timeOffTypeId: timeOffType,
            amount,
            ...(body.note ? { notes: [{ from: "employee", note: cleanStr(body.note, 500) }] } : {})
          }
        );
        return json({ source: "live_proxy", request: proxied.data }, 201);
      }

      const emp = await one(
        env,
        "SELECT id, work_email FROM project_serenehr_employees WHERE project_id = ? AND id = ?",
        project.id,
        empId
      );
      if (!emp) fail(404, "not_found", "Employee not found.");
      if (!isLead) {
        const empEmail = String(emp.work_email || "").trim().toLowerCase();
        const userEmail = String(user.email || "").trim().toLowerCase();
        const userLogin = String(user.login || "").trim().toLowerCase();
        const ownsRecord =
          Boolean(empEmail) &&
          ((Boolean(userEmail) && userEmail === empEmail) ||
            (Boolean(userLogin) && userLogin.includes("@") && userLogin === empEmail));
        if (!ownsRecord) {
          fail(
            403,
            "forbidden",
            "Members may only submit time-off requests for their own employee record."
          );
        }
      }

      const id = newId("tor");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_serenehr_time_off_requests (
           id, project_id, employee_id, time_off_type, start_date, end_date,
           amount, units, status, note, created_by, created_at, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        empId,
        timeOffType,
        startDate,
        endDate,
        Math.round(amount * 100) / 100,
        units,
        "requested",
        cleanStr(body.note, 500),
        user.id,
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_serenehr_time_off_requests WHERE id = ?", id);
      return json({ source: "sovereign_d1", request: formatTimeOffRequest(saved) }, 201);
    },

    async decideTimeOffRequest({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: true });
      const requestId = cleanSegment(params.requestId, "requestId");
      if (!requestId) fail(400, "invalid_id", "Invalid requestId.");

      const body = await readJson(req);
      const nextStatus = normalizeTimeOffStatus(body.status);
      if (!nextStatus || nextStatus === "requested") {
        fail(400, "invalid_status", "status must be one of: approved, denied, declined, canceled.");
      }
      const note = cleanStr(body.note || body.decision_note, 500);

      const binding = await loadBinding(env, project.id);
      if (binding && binding.mode === "live_proxy") {
        const proxied = await proxyToLiveSereneHr(
          env,
          binding,
          "PUT",
          `/api/v1/time_off/requests/${encodeURIComponent(requestId)}/status`,
          { status: nextStatus, ...(note ? { note } : {}) }
        );
        return json({ source: "live_proxy", result: proxied.data });
      }

      const existing = await one(
        env,
        "SELECT * FROM project_serenehr_time_off_requests WHERE project_id = ? AND id = ?",
        project.id,
        requestId
      );
      if (!existing) fail(404, "not_found", "Time-off request not found.");

      const now = nowIso();
      await run(
        env,
        `UPDATE project_serenehr_time_off_requests
         SET status = ?, decision_note = ?, decided_by = ?, decided_at = ?, updated_at = ?
         WHERE project_id = ? AND id = ?`,
        nextStatus,
        note,
        user.id,
        now,
        now,
        project.id,
        requestId
      );

      // Update local balance ledger when transitioning into approved for the first time
      if (nextStatus === "approved" && existing.status !== "approved") {
        const bal = await one(
          env,
          "SELECT * FROM project_serenehr_time_off_balances WHERE project_id = ? AND employee_id = ? AND time_off_type = ?",
          project.id,
          existing.employee_id,
          existing.time_off_type
        );
        if (bal && bal.policy_type !== "discretionary") {
          const amt = Number(existing.amount || 0);
          await run(
            env,
            "UPDATE project_serenehr_time_off_balances SET balance = ?, used_ytd = ?, updated_at = ? WHERE id = ?",
            Math.round((Number(bal.balance || 0) - amt) * 10000) / 10000,
            Math.round((Number(bal.used_ytd || 0) + amt) * 10000) / 10000,
            now,
            bal.id
          );
        }
      }

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: `serenehr.time_off.${nextStatus}`,
          target: requestId,
          detail: { employee_id: existing.employee_id, amount: existing.amount }
        });
      }

      const updated = await one(
        env,
        "SELECT * FROM project_serenehr_time_off_requests WHERE project_id = ? AND id = ?",
        project.id,
        requestId
      );
      return json({ source: "sovereign_d1", request: formatTimeOffRequest(updated) });
    },

    async getWhosOut({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const url = new URL(req.url);
      const start = cleanDate(url.searchParams.get("start"));
      const end = cleanDate(url.searchParams.get("end"));
      if (!start || !end || start > end) {
        fail(400, "invalid_dates", "start and end query parameters (YYYY-MM-DD, start <= end) are required.");
      }

      const binding = await loadBinding(env, project.id);
      if (binding && binding.mode === "live_proxy") {
        const qs = new URLSearchParams({ start, end }).toString();
        const proxied = await proxyToLiveSereneHr(env, binding, "GET", `/api/v1/whos-out?${qs}`);
        return json({ source: "live_proxy", items: proxied.data });
      }

      const rows = await all(
        env,
        `SELECT r.*, e.first_name, e.last_name, e.department
         FROM project_serenehr_time_off_requests r
         JOIN project_serenehr_employees e ON e.id = r.employee_id
         WHERE r.project_id = ? AND r.status = 'approved'
           AND r.end_date >= ? AND r.start_date <= ?
         ORDER BY r.start_date ASC`,
        project.id,
        start,
        end
      );
      return json({
        source: "sovereign_d1",
        start,
        end,
        count: rows.length,
        items: rows.map((r) => ({
          id: r.id,
          employee_id: r.employee_id,
          name: `${r.first_name} ${r.last_name}`.trim(),
          department: r.department || "",
          time_off_type: r.time_off_type,
          start: r.start_date,
          end: r.end_date
        }))
      });
    },

    // ── Onboarding / Offboarding Checklists (Servidora + SignXLine links) ─
    async listChecklists({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const url = new URL(req.url);
      const kind = cleanStr(url.searchParams.get("kind"), 32).toLowerCase();
      const status = cleanStr(url.searchParams.get("status"), 32).toLowerCase();
      const empId = cleanStr(url.searchParams.get("employee_id"), 80);

      const rows = await all(
        env,
        "SELECT * FROM project_serenehr_checklists WHERE project_id = ? ORDER BY created_at DESC",
        project.id
      );
      let items = rows.map(formatChecklist);
      if (kind) items = items.filter((c) => c.kind === kind);
      if (status) items = items.filter((c) => c.status === status);
      if (empId) items = items.filter((c) => c.employee_id === empId);
      return json({ count: items.length, checklists: items });
    },

    async createChecklist({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: true });
      const body = await readJson(req);

      const empId = cleanSegment(body.employee_id, "employee_id");
      if (!empId) fail(400, "invalid_employee_id", "Valid employee_id is required.");
      const emp = await one(
        env,
        "SELECT * FROM project_serenehr_employees WHERE project_id = ? AND id = ?",
        project.id,
        empId
      );
      if (!emp) fail(404, "not_found", "Employee not found.");

      const kind = cleanStr(body.kind || "onboarding", 32).toLowerCase();
      if (!CHECKLIST_KIND_SET.has(kind)) {
        fail(400, "invalid_kind", "kind must be 'onboarding' or 'offboarding'.");
      }
      const dueDate = cleanDate(body.due_date);
      if (dueDate === null) fail(400, "invalid_date", "due_date must be YYYY-MM-DD.");

      const servRef = cleanStr(body.servidora_ticket_ref, 80) || null;
      const signxRef = cleanStr(body.signxline_envelope_ref, 80) || null;
      const items = Array.isArray(body.items) && body.items.length > 0
        ? body.items.slice(0, 50).map((it, idx) => ({
            key: cleanStr(it && it.key, 64) || `step_${idx + 1}`,
            title: cleanStr(it && it.title, 200) || `Task ${idx + 1}`,
            system: cleanStr(it && it.system, 40) || "serenehr",
            ref: cleanStr(it && it.ref, 80),
            done: Boolean(it && it.done)
          }))
        : defaultChecklistItems(kind, {
            servidoraTicketRef: servRef || "",
            signxlineEnvelopeRef: signxRef || ""
          });

      const id = newId("chk");
      const now = nowIso();
      const title =
        cleanStr(body.title, 180) ||
        `${kind === "offboarding" ? "Offboarding" : "Onboarding"}: ${emp.first_name} ${emp.last_name}`;

      await run(
        env,
        `INSERT INTO project_serenehr_checklists (
           id, project_id, employee_id, kind, title, status, items_json,
           servidora_ticket_ref, signxline_envelope_ref, owner_id, due_date, created_at, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        empId,
        kind,
        title,
        "open",
        JSON.stringify(items),
        servRef,
        signxRef,
        user.id,
        dueDate || null,
        now,
        now
      );
      const saved = await one(env, "SELECT * FROM project_serenehr_checklists WHERE id = ?", id);
      return json({ checklist: formatChecklist(saved) }, 201);
    },

    async patchChecklist({ env, req, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: true });
      const checklistId = cleanSegment(params.checklistId, "checklistId");
      if (!checklistId) fail(400, "invalid_id", "Invalid checklistId.");

      const existing = await one(
        env,
        "SELECT * FROM project_serenehr_checklists WHERE project_id = ? AND id = ?",
        project.id,
        checklistId
      );
      if (!existing) fail(404, "not_found", "Checklist not found.");

      const body = await readJson(req);
      const status =
        body.status !== undefined
          ? cleanStr(body.status, 32).toLowerCase()
          : existing.status;
      if (!CHECKLIST_STATUS_SET.has(status)) {
        fail(400, "invalid_status", "Invalid checklist status.");
      }

      let items = parseJsonSafe(existing.items_json, []);
      if (Array.isArray(body.items)) {
        items = body.items.slice(0, 50).map((it, idx) => ({
          key: cleanStr(it && it.key, 64) || `step_${idx + 1}`,
          title: cleanStr(it && it.title, 200) || `Task ${idx + 1}`,
          system: cleanStr(it && it.system, 40) || "serenehr",
          ref: cleanStr(it && it.ref, 80),
          done: Boolean(it && it.done)
        }));
      }

      const servRef =
        body.servidora_ticket_ref !== undefined
          ? cleanStr(body.servidora_ticket_ref, 80) || null
          : existing.servidora_ticket_ref;
      const signxRef =
        body.signxline_envelope_ref !== undefined
          ? cleanStr(body.signxline_envelope_ref, 80) || null
          : existing.signxline_envelope_ref;

      const now = nowIso();
      await run(
        env,
        `UPDATE project_serenehr_checklists
         SET status = ?, items_json = ?, servidora_ticket_ref = ?, signxline_envelope_ref = ?, updated_at = ?
         WHERE project_id = ? AND id = ?`,
        status,
        JSON.stringify(items),
        servRef,
        signxRef,
        now,
        project.id,
        checklistId
      );
      const updated = await one(
        env,
        "SELECT * FROM project_serenehr_checklists WHERE project_id = ? AND id = ?",
        project.id,
        checklistId
      );
      return json({ checklist: formatChecklist(updated) });
    },

    async getSummary({ env, params, user }) {
      await ensureSereneHrTables(env);
      const { project } = await requireHrAccess(env, params.slug, user, { requireLead: false });
      const binding = await loadBinding(env, project.id);
      const employees = await all(
        env,
        "SELECT employment_status, department FROM project_serenehr_employees WHERE project_id = ?",
        project.id
      );
      const pendingRequests = await all(
        env,
        "SELECT id FROM project_serenehr_time_off_requests WHERE project_id = ? AND status = 'requested'",
        project.id
      );
      const activeChecklists = await all(
        env,
        "SELECT kind FROM project_serenehr_checklists WHERE project_id = ? AND status IN ('open', 'in_progress')",
        project.id
      );
      const departments = {};
      for (const e of employees) {
        const d = e.department || "Unassigned";
        departments[d] = (departments[d] || 0) + 1;
      }
      return json({
        mode: binding ? binding.mode : "sovereign_d1",
        headcount: employees.length,
        departments,
        pending_time_off_requests: pendingRequests.length,
        active_onboarding_checklists: activeChecklists.filter((c) => c.kind === "onboarding").length,
        active_offboarding_checklists: activeChecklists.filter((c) => c.kind === "offboarding").length
      });
    }
  };
}

// ── MCP Tools & OpenAPI Descriptors ───────────────────────────────────────

export const SERENEHR_MCP_TOOLS = Object.freeze([
  {
    name: "serenehr_list_employees",
    description: "List employees in the Space's SereneHR directory.",
    scope: "read",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: { type: "string" },
        department: { type: "string" },
        q: { type: "string" }
      }
    }
  },
  {
    name: "serenehr_list_time_off_requests",
    description: "List time-off requests for a Space's SereneHR workspace.",
    scope: "read",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: { type: "string" },
        status: { type: "string", enum: SERENEHR_TIME_OFF_STATUSES }
      }
    }
  },
  {
    name: "serenehr_decide_time_off",
    description: "Approve, deny, or cancel a SereneHR time-off request (lead/owner role required).",
    scope: "write",
    inputSchema: {
      type: "object",
      required: ["slug", "request_id", "status"],
      properties: {
        slug: { type: "string" },
        request_id: { type: "string" },
        status: { type: "string", enum: ["approved", "denied", "declined", "canceled"] },
        note: { type: "string" }
      }
    }
  },
  {
    name: "serenehr_create_checklist",
    description: "Create an onboarding or offboarding checklist linked to Servidora IT & SignXLine.",
    scope: "write",
    inputSchema: {
      type: "object",
      required: ["slug", "employee_id", "kind"],
      properties: {
        slug: { type: "string" },
        employee_id: { type: "string" },
        kind: { type: "string", enum: SERENEHR_CHECKLIST_KINDS },
        servidora_ticket_ref: { type: "string" },
        signxline_envelope_ref: { type: "string" }
      }
    }
  }
]);

export async function handleSereneHrMcpTool(name, args, ctx) {
  const routes = createSereneHrRoutes(ctx.deps);
  const slug = String((args && args.slug) || "").trim();
  if (!slug) throw new ctx.ToolError("slug is required");

  if (name === "serenehr_list_employees") {
    const qp = new URLSearchParams();
    if (args.department) qp.set("department", String(args.department));
    if (args.q) qp.set("q", String(args.q));
    const req = new Request(`https://openaw.local/api/projects/${slug}/serenehr/employees?${qp}`);
    const res = await routes.listEmployees({ env: ctx.env, req, params: { slug }, user: ctx.user });
    return res.json();
  }
  if (name === "serenehr_list_time_off_requests") {
    const qp = new URLSearchParams();
    if (args.status) qp.set("status", String(args.status));
    const req = new Request(`https://openaw.local/api/projects/${slug}/serenehr/time-off/requests?${qp}`);
    const res = await routes.listTimeOffRequests({ env: ctx.env, req, params: { slug }, user: ctx.user });
    return res.json();
  }
  if (name === "serenehr_decide_time_off") {
    if (!ctx.canWrite) throw new ctx.ToolError("write scope required");
    const req = new Request(
      `https://openaw.local/api/projects/${slug}/serenehr/time-off/requests/${args.request_id}/status`,
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: args.status, note: args.note || "" })
      }
    );
    const res = await routes.decideTimeOffRequest({
      env: ctx.env,
      req,
      params: { slug, requestId: String(args.request_id || "") },
      user: ctx.user
    });
    return res.json();
  }
  if (name === "serenehr_create_checklist") {
    if (!ctx.canWrite) throw new ctx.ToolError("write scope required");
    const req = new Request(`https://openaw.local/api/projects/${slug}/serenehr/checklists`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(args)
    });
    const res = await routes.createChecklist({ env: ctx.env, req, params: { slug }, user: ctx.user });
    return res.json();
  }
  throw new ctx.ToolError(`Unknown SereneHR MCP tool: ${name}`);
}

export const SERENEHR_OPENAPI_PATHS = Object.freeze({
  "/api/projects/{slug}/serenehr/binding": {
    get: { summary: "Get Space SereneHR binding (masked secrets)", tags: ["SereneHR"] },
    put: { summary: "Configure Space SereneHR binding (lead/owner)", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/employees": {
    get: { summary: "List employees or BambooHR-shaped directory", tags: ["SereneHR"] },
    post: { summary: "Create employee + optional onboarding checklist (lead/owner)", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/employees/{id}": {
    get: { summary: "Get employee details & time-off balances", tags: ["SereneHR"] },
    patch: { summary: "Update employee details (lead/owner)", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/org-chart": {
    get: { summary: "Get hierarchical organization chart", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/employees/{id}/time-off/balances": {
    get: { summary: "Get employee time-off balances", tags: ["SereneHR"] },
    put: { summary: "Upsert employee time-off balance (lead/owner)", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/time-off/requests": {
    get: { summary: "List time-off requests", tags: ["SereneHR"] },
    post: { summary: "Submit time-off request", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/time-off/requests/{requestId}/status": {
    put: { summary: "Approve, deny, or cancel time-off request (lead/owner)", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/whos-out": {
    get: { summary: "List approved absences in date range", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/checklists": {
    get: { summary: "List onboarding/offboarding checklists", tags: ["SereneHR"] },
    post: { summary: "Create onboarding/offboarding checklist with Servidora/SignXLine links", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/checklists/{checklistId}": {
    patch: { summary: "Update onboarding/offboarding checklist items & cross-links", tags: ["SereneHR"] }
  },
  "/api/projects/{slug}/serenehr/summary": {
    get: { summary: "Get HR headcount, pending time-off, and checklist summary", tags: ["SereneHR"] }
  }
});

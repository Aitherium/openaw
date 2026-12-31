// src/workspace-rbac.js — Canonical Workspace RBAC, Invite Auto-Role Automation,
// Per-App Access Control, Honest Paid App Monetization ($2.99 / 80-20 Creator Split),
// Workspace Devices/Agents/Meshes Resource RBAC & Kill-Switch, and HMAC-Signed
// AitherDirectory / Aionyn Identity Sync for openAW.

import { DEFAULT_CREATOR_SHARE_PCT, computeRevenueSplit } from "./studio-commerce.js";
import { ensureWorkspaceAppsTables } from "./workspace-apps.js";

export const BUILTIN_ROLE_SLUGS = Object.freeze(["owner", "admin", "member", "guest"]);
const BUILTIN_ROLE_SET = new Set(BUILTIN_ROLE_SLUGS);

export const VALID_ACCESS_MODES = new Set(["public", "members", "roles", "paid"]);
export const VALID_RESOURCE_KINDS = new Set(["device", "agent", "mesh"]);
export const VALID_RESOURCE_ACCESS_MODES = new Set(["members", "roles", "paid"]);
export const VALID_BILLING_INTERVALS = new Set(["one_time", "monthly"]);
export const VALID_TRIGGER_KINDS = new Set(["invite_token", "email_domain", "aionyn_group", "any_join"]);
export const VALID_APP_GRANT_ACTIONS = new Set(["view", "use", "connect", "invoke", "admin"]);
export const VALID_RESOURCE_GRANT_ACTIONS = new Set(["view", "connect", "invoke", "admin"]);
export const VALID_ENTITLEMENT_SOURCES = new Set([
  "owner_grant",
  "paid_checkout",
  "stripe_webhook",
  "aionyn_shop",
  "invite_rule",
  "directory_sync",
  "role"
]);
export const VALID_ROLE_SOURCES = new Set([
  "manual",
  "invite_rule",
  "invite_direct",
  "paid_checkout",
  "directory_sync",
  "aionyn_claim"
]);
export const DIRECTORY_SYNC_MAX_SKEW_SEC = 300;

export const BUILTIN_ROLE_DEFS = Object.freeze([
  Object.freeze({
    slug: "owner",
    name: "Owner",
    description: "Full workspace ownership, billing, RBAC, resources, and directory control.",
    color: "#f59e0b",
    priority: 100,
    permissions: Object.freeze([
      "apps:view",
      "apps:use",
      "apps:manage",
      "resources:view",
      "resources:connect",
      "resources:invoke",
      "resources:manage",
      "members:view",
      "members:invite",
      "members:manage",
      "roles:manage",
      "billing:manage",
      "directory:sync",
      "invites:manage"
    ]),
    app_grants: Object.freeze({ "*": Object.freeze(["view", "use", "admin"]) }),
    resource_grants: Object.freeze({ "*": Object.freeze(["view", "connect", "invoke", "admin"]) })
  }),
  Object.freeze({
    slug: "admin",
    name: "Admin",
    description: "Workspace administrator managing apps, resources, custom roles, and invite automation.",
    color: "#6366f1",
    priority: 80,
    permissions: Object.freeze([
      "apps:view",
      "apps:use",
      "apps:manage",
      "resources:view",
      "resources:connect",
      "resources:invoke",
      "resources:manage",
      "members:view",
      "members:invite",
      "members:manage",
      "roles:manage",
      "billing:manage",
      "directory:sync",
      "invites:manage"
    ]),
    app_grants: Object.freeze({ "*": Object.freeze(["view", "use", "admin"]) }),
    resource_grants: Object.freeze({ "*": Object.freeze(["view", "connect", "invoke", "admin"]) })
  }),
  Object.freeze({
    slug: "member",
    name: "Member",
    description: "Standard workspace member with access to member apps, resources, and channels.",
    color: "#10b981",
    priority: 40,
    permissions: Object.freeze(["apps:view", "apps:use", "resources:view", "members:view"]),
    app_grants: Object.freeze({}),
    resource_grants: Object.freeze({})
  }),
  Object.freeze({
    slug: "guest",
    name: "Guest",
    description: "Restricted guest with explicit role/entitlement app or resource grants only.",
    color: "#64748b",
    priority: 10,
    permissions: Object.freeze(["apps:view"]),
    app_grants: Object.freeze({}),
    resource_grants: Object.freeze({})
  })
]);

const ACTION_RANK = Object.freeze({ view: 1, use: 2, connect: 2, invoke: 2, admin: 3 });
const PERM_RE = /^[a-z][a-z0-9_-]{1,30}:[a-z][a-z0-9_*:-]{0,30}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const APP_GRANT_KEY_RE = /^(?:\*|(?:device|agent|mesh):(?:\*|[a-z0-9][a-z0-9._-]{0,63})|[a-z0-9][a-z0-9._-]{0,63})$/;
const RESOURCE_GRANT_KEY_RE = /^(?:\*|(?:device|agent|mesh):(?:\*|[a-z0-9][a-z0-9._-]{0,63}))$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const UNIX_TS_RE = /^\d+(?:\.\d+)?$/;

const rbacTablesReady = new WeakSet();

export function resetWorkspaceRbacTablesCacheForTest() {
  // WeakSet is scoped per DB object; fresh DB instances initialize cleanly via IF NOT EXISTS.
}

function parseJsonSafe(raw, fallback) {
  if (raw == null || raw === "") return fallback;
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function normalizeSlug(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function normalizeLogin(raw) {
  return String(raw || "").trim().replace(/^@+/, "").toLowerCase().slice(0, 80);
}

function cleanStringList(raw, { maxItems = 64, maxLen = 64, lowercase = false } = {}) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    let v = String(item ?? "").trim().slice(0, maxLen);
    if (lowercase) v = v.toLowerCase();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizePermissions(raw) {
  const list = cleanStringList(raw, { maxItems: 64, maxLen: 64, lowercase: true });
  return list.filter((p) => PERM_RE.test(p));
}

export function sanitizeAppGrants(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [rawKey, rawActions] of Object.entries(raw)) {
    if (count >= 128) break;
    const key = String(rawKey || "").trim().toLowerCase();
    if (!APP_GRANT_KEY_RE.test(key)) continue;
    const actionList = Array.isArray(rawActions)
      ? rawActions
      : (typeof rawActions === "string" ? [rawActions] : []);
    const cleanActions = [];
    const seen = new Set();
    for (const a of actionList) {
      const norm = String(a || "").trim().toLowerCase();
      if (!VALID_APP_GRANT_ACTIONS.has(norm) || seen.has(norm)) continue;
      seen.add(norm);
      cleanActions.push(norm);
    }
    if (cleanActions.length > 0) {
      cleanActions.sort((a, b) => ACTION_RANK[a] - ACTION_RANK[b] || a.localeCompare(b));
      out[key] = cleanActions;
      count += 1;
    }
  }
  return out;
}

export function sanitizeResourceGrants(raw) {
  if (!raw) return {};
  // Accept either array ["device:dgx", "agent:lyra"] or object { "device:dgx": ["view","connect"] }
  if (Array.isArray(raw)) {
    const out = {};
    for (const entry of raw.slice(0, 128)) {
      const key = String(entry || "").trim().toLowerCase();
      if (!RESOURCE_GRANT_KEY_RE.test(key)) continue;
      const defaultActs = key.startsWith("agent:") ? ["view", "invoke"] : ["view", "connect"];
      out[key] = defaultActs;
    }
    return out;
  }
  if (typeof raw !== "object") return {};
  const out = {};
  let count = 0;
  for (const [rawKey, rawActions] of Object.entries(raw)) {
    if (count >= 128) break;
    const key = String(rawKey || "").trim().toLowerCase();
    if (!RESOURCE_GRANT_KEY_RE.test(key)) continue;
    const actionList = Array.isArray(rawActions)
      ? rawActions
      : (typeof rawActions === "string" ? [rawActions] : []);
    const cleanActions = [];
    const seen = new Set();
    for (const a of actionList) {
      const norm = String(a || "").trim().toLowerCase();
      if (!VALID_RESOURCE_GRANT_ACTIONS.has(norm) || seen.has(norm)) continue;
      seen.add(norm);
      cleanActions.push(norm);
    }
    if (cleanActions.length > 0) {
      cleanActions.sort((a, b) => ACTION_RANK[a] - ACTION_RANK[b] || a.localeCompare(b));
      out[key] = cleanActions;
      count += 1;
    }
  }
  return out;
}

function expandAppGrantActions(actions) {
  const set = new Set();
  for (const a of actions || []) {
    if (a === "admin") {
      set.add("view");
      set.add("use");
      set.add("connect");
      set.add("invoke");
      set.add("admin");
    } else if (a === "use" || a === "connect" || a === "invoke") {
      set.add("view");
      set.add(a);
    } else if (a === "view") {
      set.add("view");
    }
  }
  return set;
}

export function validateResourceEndpointUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, url: "" };
  if (s.length > 512 || /[\s\r\n\0]/.test(s)) {
    return { ok: false, message: "endpoint_url contains invalid whitespace or exceeds 512 characters" };
  }
  let u;
  try {
    u = new URL(s);
  } catch {
    return { ok: false, message: "endpoint_url must be a valid https:// URL" };
  }
  if (u.protocol !== "https:") {
    return { ok: false, message: "endpoint_url must use https://" };
  }
  if (u.username || u.password) {
    return { ok: false, message: "endpoint_url must not include embedded credentials" };
  }
  const host = String(u.hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host) return { ok: false, message: "endpoint_url is missing a hostname" };

  if (
    host === "localhost" ||
    host === "localhost.localdomain" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata" ||
    host === "metadata.google.internal" ||
    host === "metadata.goog" ||
    host.endsWith(".metadata.goog") ||
    host.endsWith(".goog") ||
    host === "instance-data" ||
    host.endsWith(".instance-data")
  ) {
    return { ok: false, message: "endpoint_url cannot target local, internal, or metadata hosts" };
  }
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) {
    return { ok: false, message: "endpoint_url cannot use raw numeric IP encoding" };
  }
  const v4 = /^(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)$/i.exec(host);
  if (v4) {
    const octets = v4.slice(1).map((p) => {
      if (p.toLowerCase().startsWith("0x")) return Number.parseInt(p, 16);
      if (p.length > 1 && p.startsWith("0")) return Number.parseInt(p, 8);
      return Number(p);
    });
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return { ok: false, message: "endpoint_url contains an invalid IPv4 address" };
    }
    const [a, b] = octets;
    const isPrivate =
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224;
    if (isPrivate) {
      return { ok: false, message: "endpoint_url cannot target private, loopback, link-local, or reserved IPv4 addresses" };
    }
  }
  if (host.includes(":")) {
    const norm6 = host.toLowerCase();
    if (
      norm6 === "::1" ||
      norm6 === "::" ||
      norm6 === "0:0:0:0:0:0:0:1" ||
      norm6 === "0:0:0:0:0:0:0:0" ||
      norm6.startsWith("fe8") ||
      norm6.startsWith("fe9") ||
      norm6.startsWith("fea") ||
      norm6.startsWith("feb") ||
      norm6.startsWith("fc") ||
      norm6.startsWith("fd") ||
      norm6.startsWith("ff") ||
      norm6.includes("::ffff:") ||
      norm6.startsWith("0:0:0:0:0:ffff:")
    ) {
      return { ok: false, message: "endpoint_url cannot target private, link-local, or loopback IPv6 addresses" };
    }
  }
  return { ok: true, url: u.toString() };
}

function hexToBytes(hex) {
  const s = String(hex || "").trim();
  if (!/^[0-9a-f]{64}$/i.test(s)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = Number.parseInt(s.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hmacSha256Bytes(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const data = typeof message === "string" ? enc.encode(message) : message;
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return new Uint8Array(sig);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return bytesToHex(new Uint8Array(digest));
}

export async function computeAitherHmacSignature(secret, timestamp, rawBody) {
  const tsStr = String(timestamp ?? "").trim();
  const bodyStr = typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody);
  const bytes = await hmacSha256Bytes(secret, `${tsStr}.${bodyStr}`);
  return `sha256=${bytesToHex(bytes)}`;
}

export async function verifyAitherHmacRequest({
  secret,
  timestampHeader,
  signatureHeader,
  rawBody,
  nowSec = Math.floor(Date.now() / 1000),
  maxSkewSec = DIRECTORY_SYNC_MAX_SKEW_SEC
}) {
  const sec = String(secret || "").trim();
  if (!sec) {
    return { ok: false, error: "webhook_secret_unconfigured", message: "Webhook signing secret is not configured" };
  }
  const rawTs = String(timestampHeader ?? "").trim();
  const rawSig = String(signatureHeader ?? "").trim();
  if (!rawTs || !rawSig) {
    return { ok: false, error: "missing_signature", message: "Missing X-Aither-Timestamp or X-Aither-Signature header" };
  }
  if (!UNIX_TS_RE.test(rawTs)) {
    return { ok: false, error: "invalid_timestamp", message: "X-Aither-Timestamp must be a finite positive Unix timestamp" };
  }
  const ts = Number(rawTs);
  if (!Number.isFinite(ts) || ts <= 0) {
    return { ok: false, error: "invalid_timestamp", message: "X-Aither-Timestamp must be finite and positive" };
  }
  if (!Number.isFinite(nowSec) || Math.abs(nowSec - ts) > maxSkewSec) {
    return { ok: false, error: "stale_timestamp", message: `Timestamp outside allowed ${maxSkewSec}s replay window` };
  }
  const m = /^sha256=([0-9a-f]{64})$/i.exec(rawSig);
  if (!m) {
    return { ok: false, error: "invalid_signature_format", message: "X-Aither-Signature must be sha256=<64-hex>" };
  }
  const provided = hexToBytes(m[1]);
  if (!provided) {
    return { ok: false, error: "invalid_signature_format", message: "Malformed signature hex" };
  }
  const bodyStr = typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody);
  const expected = await hmacSha256Bytes(sec, `${rawTs}.${bodyStr}`);
  if (!constantTimeEqualBytes(expected, provided)) {
    return { ok: false, error: "invalid_signature", message: "HMAC signature verification failed" };
  }
  return { ok: true, timestamp: ts };
}

export async function verifyStripeWebhookSignature({
  secret,
  signatureHeader,
  rawBody,
  nowSec = Math.floor(Date.now() / 1000),
  maxSkewSec = DIRECTORY_SYNC_MAX_SKEW_SEC
}) {
  const sec = String(secret || "").trim();
  if (!sec) {
    return { ok: false, error: "stripe_webhook_secret_unconfigured", message: "Stripe webhook secret not configured" };
  }
  const hdr = String(signatureHeader || "").trim();
  if (!hdr) {
    return { ok: false, error: "missing_signature", message: "Missing Stripe-Signature header" };
  }
  let rawTs = "";
  const v1Sigs = [];
  for (const part of hdr.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === "t" && !rawTs) rawTs = v;
    else if (k === "v1" && v) v1Sigs.push(v);
  }
  if (!rawTs || !UNIX_TS_RE.test(rawTs) || v1Sigs.length === 0) {
    return { ok: false, error: "invalid_signature_format", message: "Invalid Stripe-Signature header" };
  }
  const ts = Number(rawTs);
  if (!Number.isFinite(ts) || ts <= 0 || !Number.isFinite(nowSec) || Math.abs(nowSec - ts) > maxSkewSec) {
    return { ok: false, error: "stale_timestamp", message: `Stripe signature outside ${maxSkewSec}s window` };
  }
  const bodyStr = typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody);
  const expected = await hmacSha256Bytes(sec, `${rawTs}.${bodyStr}`);
  for (const sigHex of v1Sigs) {
    const provided = hexToBytes(sigHex);
    if (provided && constantTimeEqualBytes(expected, provided)) {
      return { ok: true, timestamp: ts };
    }
  }
  return { ok: false, error: "invalid_signature", message: "Stripe webhook signature mismatch" };
}

async function dbRun(env, sql, ...args) {
  return env.DB.prepare(sql).bind(...args).run();
}

async function dbOne(env, sql, ...args) {
  return env.DB.prepare(sql).bind(...args).first();
}

async function dbAll(env, sql, ...args) {
  const res = await env.DB.prepare(sql).bind(...args).all();
  return (res && Array.isArray(res.results)) ? res.results : [];
}

export async function ensureWorkspaceRbacTables(env) {
  if (!env || !env.DB) return;
  if (rbacTablesReady.has(env.DB)) return;
  await ensureWorkspaceAppsTables(env);

  const ddl = [
    `CREATE TABLE IF NOT EXISTS workspace_roles (
      id                   TEXT PRIMARY KEY,
      project_id           TEXT NOT NULL,
      slug                 TEXT NOT NULL,
      name                 TEXT NOT NULL,
      description          TEXT NOT NULL DEFAULT '',
      color                TEXT NOT NULL DEFAULT '#6366f1',
      is_builtin           INTEGER NOT NULL DEFAULT 0,
      priority             INTEGER NOT NULL DEFAULT 50,
      permissions_json     TEXT NOT NULL DEFAULT '[]',
      app_grants_json      TEXT NOT NULL DEFAULT '{}',
      resource_grants_json TEXT NOT NULL DEFAULT '{}',
      created_by           TEXT NOT NULL DEFAULT '',
      created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(project_id, slug)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_roles_proj ON workspace_roles(project_id, priority DESC, slug ASC)`,
    `CREATE TABLE IF NOT EXISTS workspace_member_roles (
      id           TEXT PRIMARY KEY,
      project_id   TEXT NOT NULL,
      user_id      TEXT NOT NULL DEFAULT '',
      member_login TEXT NOT NULL,
      role_id      TEXT NOT NULL,
      source       TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','invite_rule','invite_direct','paid_checkout','directory_sync','aionyn_claim')),
      granted_by   TEXT NOT NULL DEFAULT '',
      created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(project_id, member_login, role_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_member_roles_proj_login ON workspace_member_roles(project_id, member_login)`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_member_roles_proj_uid ON workspace_member_roles(project_id, user_id)`,
    `CREATE TABLE IF NOT EXISTS workspace_invite_rules (
      id                    TEXT PRIMARY KEY,
      project_id            TEXT NOT NULL,
      name                  TEXT NOT NULL DEFAULT '',
      trigger_kind          TEXT NOT NULL CHECK (trigger_kind IN ('invite_token','email_domain','aionyn_group','any_join')),
      match_value           TEXT NOT NULL DEFAULT '',
      assign_role_ids_json  TEXT NOT NULL DEFAULT '[]',
      grant_app_slugs_json  TEXT NOT NULL DEFAULT '[]',
      enabled               INTEGER NOT NULL DEFAULT 1,
      created_by            TEXT NOT NULL DEFAULT '',
      created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workspace_invite_rules_proj ON workspace_invite_rules(project_id, enabled, trigger_kind)`,
    `CREATE TABLE IF NOT EXISTS workspace_app_entitlements (
      id                  TEXT PRIMARY KEY,
      project_id          TEXT NOT NULL,
      app_slug            TEXT NOT NULL,
      user_id             TEXT NOT NULL DEFAULT '',
      member_login        TEXT NOT NULL,
      status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked','expired')),
      source              TEXT NOT NULL DEFAULT 'owner_grant' CHECK (source IN ('owner_grant','paid_checkout','stripe_webhook','aionyn_shop','invite_rule','directory_sync','role')),
      price_cents         INTEGER NOT NULL DEFAULT 0,
      currency            TEXT NOT NULL DEFAULT 'USD',
      billing_interval    TEXT NOT NULL DEFAULT 'one_time',
      creator_share_pct   INTEGER NOT NULL DEFAULT 80,
      external_ref        TEXT NOT NULL DEFAULT '',
      granted_by          TEXT NOT NULL DEFAULT '',
      expires_at          TEXT,
      revoked_at          TEXT,
      revoked_by          TEXT NOT NULL DEFAULT '',
      metadata_json       TEXT NOT NULL DEFAULT '{}',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(project_id, app_slug, member_login)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_app_ent_proj_app ON workspace_app_entitlements(project_id, app_slug, status)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_app_ent_proj_login ON workspace_app_entitlements(project_id, member_login, status)`,
    `CREATE TABLE IF NOT EXISTS workspace_app_checkouts (
      id                  TEXT PRIMARY KEY,
      project_id          TEXT NOT NULL,
      app_slug            TEXT NOT NULL,
      user_id             TEXT NOT NULL,
      member_login        TEXT NOT NULL,
      provider            TEXT NOT NULL CHECK (provider IN ('stripe','aionyn_wallet_shop')),
      status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled','expired')),
      price_cents         INTEGER NOT NULL,
      currency            TEXT NOT NULL DEFAULT 'USD',
      billing_interval    TEXT NOT NULL DEFAULT 'one_time',
      creator_share_pct   INTEGER NOT NULL DEFAULT 80,
      creator_cents       INTEGER NOT NULL DEFAULT 0,
      platform_cents      INTEGER NOT NULL DEFAULT 0,
      checkout_url        TEXT NOT NULL DEFAULT '',
      external_session_id TEXT NOT NULL DEFAULT '',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_app_chk_proj ON workspace_app_checkouts(project_id, app_slug, member_login)`,
    `CREATE TABLE IF NOT EXISTS workspace_resources (
      id                  TEXT PRIMARY KEY,
      project_id          TEXT NOT NULL,
      kind                TEXT NOT NULL CHECK (kind IN ('device','agent','mesh')),
      slug                TEXT NOT NULL,
      name                TEXT NOT NULL,
      ref_id              TEXT NOT NULL DEFAULT '',
      endpoint_url        TEXT NOT NULL DEFAULT '',
      access_mode         TEXT NOT NULL DEFAULT 'members' CHECK (access_mode IN ('members','roles','paid')),
      allowed_roles_json  TEXT NOT NULL DEFAULT '[]',
      required_permission TEXT NOT NULL DEFAULT '',
      killswitch_active   INTEGER NOT NULL DEFAULT 0,
      metadata_json       TEXT NOT NULL DEFAULT '{}',
      registered_by       TEXT NOT NULL DEFAULT '',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(project_id, kind, slug)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_resources_proj ON workspace_resources(project_id, kind, slug)`,
    `CREATE TABLE IF NOT EXISTS workspace_rbac_audit (
      id          TEXT PRIMARY KEY,
      project_id  TEXT NOT NULL,
      actor_id    TEXT NOT NULL DEFAULT '',
      actor_login TEXT NOT NULL DEFAULT '',
      action      TEXT NOT NULL,
      target      TEXT NOT NULL DEFAULT '',
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_rbac_audit_proj ON workspace_rbac_audit(project_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_aionyn_claims (
      user_id               TEXT PRIMARY KEY,
      login                 TEXT NOT NULL DEFAULT '',
      email                 TEXT NOT NULL DEFAULT '',
      groups_json           TEXT NOT NULL DEFAULT '[]',
      workspace_roles_json  TEXT NOT NULL DEFAULT '{}',
      app_entitlements_json TEXT NOT NULL DEFAULT '{}',
      resource_grants_json  TEXT NOT NULL DEFAULT '{}',
      updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS workspace_security_state (
      project_id      TEXT PRIMARY KEY,
      external_frozen INTEGER NOT NULL DEFAULT 0,
      reason          TEXT NOT NULL DEFAULT '',
      updated_by      TEXT NOT NULL DEFAULT '',
      updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`
  ];

  if (typeof env.DB.batch === "function") {
    await env.DB.batch(ddl.map((s) => env.DB.prepare(s)));
  } else {
    for (const s of ddl) {
      await env.DB.prepare(s).run();
    }
  }

  for (const [table, col, def] of [
    ["workspace_roles", "resource_grants_json", "TEXT NOT NULL DEFAULT '{}'"],
    ["workspace_aionyn_claims", "resource_grants_json", "TEXT NOT NULL DEFAULT '{}'"],
    ["project_invites", "auto_role_ids_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["project_invites", "auto_app_slugs_json", "TEXT NOT NULL DEFAULT '[]'"]
  ]) {
    try {
      await env.DB.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`).run();
    } catch {
      // Column already exists or table not yet initialized
    }
  }

  rbacTablesReady.add(env.DB);
}

export async function persistAionynClaims(env, userId, claims = {}) {
  if (!env || !env.DB || !userId) return;
  await ensureWorkspaceRbacTables(env);
  const login = normalizeLogin(claims.login || "");
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase().slice(0, 160) : "";
  const groups = cleanStringList(claims.groups || claims.aionyn_groups || [], { maxItems: 64, maxLen: 64, lowercase: true });
  const wsRoles = {};
  if (claims.workspace_roles && typeof claims.workspace_roles === "object" && !Array.isArray(claims.workspace_roles)) {
    for (const [ws, roles] of Object.entries(claims.workspace_roles)) {
      const k = normalizeSlug(ws);
      if (!k) continue;
      wsRoles[k] = cleanStringList(roles, { maxItems: 32, maxLen: 64, lowercase: true });
    }
  }
  const appEnts = {};
  if (claims.app_entitlements && typeof claims.app_entitlements === "object" && !Array.isArray(claims.app_entitlements)) {
    for (const [ws, apps] of Object.entries(claims.app_entitlements)) {
      const k = normalizeSlug(ws);
      if (!k) continue;
      appEnts[k] = cleanStringList(apps, { maxItems: 128, maxLen: 64, lowercase: true });
    }
  }
  const resGrants = {};
  if (claims.resource_grants && typeof claims.resource_grants === "object" && !Array.isArray(claims.resource_grants)) {
    for (const [ws, grants] of Object.entries(claims.resource_grants)) {
      const k = normalizeSlug(ws);
      if (!k) continue;
      resGrants[k] = Array.isArray(grants)
        ? cleanStringList(grants, { maxItems: 128, maxLen: 96, lowercase: true })
        : sanitizeResourceGrants(grants);
    }
  }
  const now = new Date().toISOString();
  await dbRun(
    env,
    `INSERT INTO workspace_aionyn_claims
      (user_id, login, email, groups_json, workspace_roles_json, app_entitlements_json, resource_grants_json, updated_at)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET
       login = excluded.login,
       email = CASE WHEN excluded.email != '' THEN excluded.email ELSE workspace_aionyn_claims.email END,
       groups_json = excluded.groups_json,
       workspace_roles_json = excluded.workspace_roles_json,
       app_entitlements_json = excluded.app_entitlements_json,
       resource_grants_json = excluded.resource_grants_json,
       updated_at = excluded.updated_at`,
    String(userId),
    login,
    email,
    JSON.stringify(groups),
    JSON.stringify(wsRoles),
    JSON.stringify(appEnts),
    JSON.stringify(resGrants),
    now
  );
}

export async function ensureBuiltinRoles(env, projectId, now = new Date().toISOString()) {
  if (!env || !env.DB || !projectId) return;
  await ensureWorkspaceRbacTables(env);
  for (const def of BUILTIN_ROLE_DEFS) {
    const id = `role_${projectId}_${def.slug}`;
    await dbRun(
      env,
      `INSERT OR IGNORE INTO workspace_roles
        (id, project_id, slug, name, description, color, is_builtin, priority, permissions_json, app_grants_json, resource_grants_json, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,1,?,?,?,?,'system',?,?)`,
      id,
      projectId,
      def.slug,
      def.name,
      def.description,
      def.color,
      def.priority,
      JSON.stringify(def.permissions),
      JSON.stringify(def.app_grants),
      JSON.stringify(def.resource_grants || {}),
      now,
      now
    );
  }
}

export function formatRoleRow(r) {
  if (!r) return null;
  const appGrants = sanitizeAppGrants(parseJsonSafe(r.app_grants_json, {}));
  const explicitResGrants = sanitizeResourceGrants(parseJsonSafe(r.resource_grants_json, {}));
  // Merge resource-prefixed keys from app_grants into resource_grants view as well
  const mergedResGrants = { ...explicitResGrants };
  for (const [k, v] of Object.entries(appGrants)) {
    if (RESOURCE_GRANT_KEY_RE.test(k) && k !== "*") {
      const existing = new Set(mergedResGrants[k] || []);
      for (const act of v) {
        if (VALID_RESOURCE_GRANT_ACTIONS.has(act)) existing.add(act);
      }
      if (existing.size > 0) {
        mergedResGrants[k] = Array.from(existing).sort((a, b) => ACTION_RANK[a] - ACTION_RANK[b] || a.localeCompare(b));
      }
    }
  }
  return {
    id: r.id,
    role_id: r.slug,
    project_id: r.project_id,
    slug: r.slug,
    name: r.name,
    description: r.description || "",
    color: r.color || "#6366f1",
    is_builtin: Boolean(r.is_builtin) || BUILTIN_ROLE_SET.has(String(r.slug || "").toLowerCase()),
    priority: Number(r.priority ?? 50),
    permissions: sanitizePermissions(parseJsonSafe(r.permissions_json, [])),
    app_grants: appGrants,
    resource_grants: mergedResGrants,
    created_by: r.created_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

export function formatInviteRuleRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    project_id: r.project_id,
    name: r.name || "",
    trigger_kind: r.trigger_kind,
    match_value: r.match_value || "",
    assign_role_ids: cleanStringList(parseJsonSafe(r.assign_role_ids_json, []), { maxItems: 32, maxLen: 80 }),
    grant_app_slugs: cleanStringList(parseJsonSafe(r.grant_app_slugs_json, []), { maxItems: 64, maxLen: 64, lowercase: true }),
    enabled: Boolean(r.enabled),
    created_by: r.created_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

export function formatEntitlementRow(r) {
  if (!r) return null;
  const priceCents = Math.max(0, Math.floor(Number(r.price_cents || 0) || 0));
  const sharePct = Math.max(0, Math.min(100, Math.round(Number(r.creator_share_pct ?? DEFAULT_CREATOR_SHARE_PCT))));
  return {
    id: r.id,
    entitlement_id: r.id,
    project_id: r.project_id,
    app_slug: r.app_slug,
    user_id: r.user_id || "",
    member_login: r.member_login,
    login: r.member_login,
    subject: r.member_login,
    status: r.status,
    active: r.status === "active" && !r.revoked_at && (!r.expires_at || r.expires_at > new Date().toISOString()),
    source: r.source,
    price_cents: priceCents,
    currency: String(r.currency || "USD").toUpperCase(),
    billing_interval: r.billing_interval || "one_time",
    creator_share_pct: sharePct,
    external_ref: r.external_ref || "",
    granted_by: r.granted_by || "",
    expires_at: r.expires_at || null,
    revoked_at: r.revoked_at || null,
    revoked_by: r.revoked_by || "",
    metadata: parseJsonSafe(r.metadata_json, {}),
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

export function formatResourceRow(r) {
  if (!r) return null;
  const kind = VALID_RESOURCE_KINDS.has(r.kind) ? r.kind : "device";
  return {
    id: r.id,
    project_id: r.project_id,
    kind,
    slug: r.slug,
    resource_key: `${kind}:${r.slug}`,
    name: r.name,
    ref_id: r.ref_id || "",
    endpoint_url: r.endpoint_url || "",
    access_mode: VALID_RESOURCE_ACCESS_MODES.has(r.access_mode) ? r.access_mode : "members",
    allowed_roles: cleanStringList(parseJsonSafe(r.allowed_roles_json, []), { maxItems: 64, maxLen: 80, lowercase: true }),
    required_permission: String(r.required_permission || ""),
    killswitch_active: Boolean(r.killswitch_active),
    metadata: parseJsonSafe(r.metadata_json, {}),
    registered_by: r.registered_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

async function recordRbacAudit(env, { projectId, actorId = "", actorLogin = "", action, target = "", detail = {}, newId, nowIso }) {
  try {
    const id = newId ? newId("raud") : `raud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const now = nowIso ? nowIso() : new Date().toISOString();
    await dbRun(
      env,
      `INSERT INTO workspace_rbac_audit (id, project_id, actor_id, actor_login, action, target, detail_json, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      id,
      projectId,
      String(actorId || ""),
      String(actorLogin || ""),
      String(action || ""),
      String(target || ""),
      JSON.stringify(detail && typeof detail === "object" ? detail : {}),
      now
    );
  } catch {
    // Non-fatal in minimal mock DBs
  }
}

async function findRoleInProject(env, projectId, roleRef) {
  const ref = String(roleRef || "").trim();
  if (!ref) return null;
  const lower = ref.toLowerCase();
  return dbOne(
    env,
    `SELECT * FROM workspace_roles WHERE project_id = ? AND (id = ? OR lower(slug) = ?) LIMIT 1`,
    projectId,
    ref,
    lower
  );
}

async function findResourceInProject(env, projectId, resourceRef) {
  const ref = String(resourceRef || "").trim();
  if (!ref) return null;
  const lower = ref.toLowerCase();
  const colonIdx = lower.indexOf(":");
  if (colonIdx > 0) {
    const k = lower.slice(0, colonIdx);
    const s = lower.slice(colonIdx + 1);
    if (VALID_RESOURCE_KINDS.has(k) && s) {
      const exact = await dbOne(
        env,
        "SELECT * FROM workspace_resources WHERE project_id = ? AND kind = ? AND lower(slug) = ? LIMIT 1",
        projectId,
        k,
        s
      );
      if (exact) return exact;
    }
  }
  return dbOne(
    env,
    `SELECT * FROM workspace_resources WHERE project_id = ? AND (id = ? OR lower(slug) = ?) LIMIT 1`,
    projectId,
    ref,
    lower
  );
}

async function resolveUserByLogin(env, login) {
  const norm = normalizeLogin(login);
  if (!norm) return null;
  try {
    return await dbOne(env, "SELECT id, login, name, banned_at FROM users WHERE lower(login) = ? LIMIT 1", norm);
  } catch {
    return null;
  }
}

async function loadAionynClaimsForTarget(env, { user = null, targetUserId = "", targetLogin = "" }) {
  const normLogin = normalizeLogin(targetLogin || (user && user.login) || "");
  const uid = String(targetUserId || (user && user.id) || "");
  const isSelf = Boolean(user && ((uid && user.id === uid) || (normLogin && normalizeLogin(user.login) === normLogin)));

  let dbClaims = null;
  try {
    if (uid) {
      dbClaims = await dbOne(env, "SELECT * FROM workspace_aionyn_claims WHERE user_id = ? LIMIT 1", uid);
    }
    if (!dbClaims && normLogin) {
      dbClaims = await dbOne(env, "SELECT * FROM workspace_aionyn_claims WHERE lower(login) = ? LIMIT 1", normLogin);
    }
  } catch {
    dbClaims = null;
  }

  const email = (isSelf && typeof user.email === "string" && user.email.trim())
    ? user.email.trim().toLowerCase()
    : String((dbClaims && dbClaims.email) || "").trim().toLowerCase();

  const dbGroups = cleanStringList(parseJsonSafe(dbClaims && dbClaims.groups_json, []), { lowercase: true });
  const liveGroups = isSelf ? cleanStringList(user.groups || user.aionyn_groups || [], { lowercase: true }) : [];
  const groups = Array.from(new Set([...dbGroups, ...liveGroups]));

  const dbWsRoles = parseJsonSafe(dbClaims && dbClaims.workspace_roles_json, {});
  const liveWsRoles = (isSelf && user.workspace_roles && typeof user.workspace_roles === "object") ? user.workspace_roles : {};
  const workspace_roles = { ...dbWsRoles, ...liveWsRoles };

  const dbAppEnts = parseJsonSafe(dbClaims && dbClaims.app_entitlements_json, {});
  const liveAppEnts = (isSelf && user.app_entitlements && typeof user.app_entitlements === "object") ? user.app_entitlements : {};
  const app_entitlements = { ...dbAppEnts, ...liveAppEnts };

  const dbResGrants = parseJsonSafe(dbClaims && dbClaims.resource_grants_json, {});
  const liveResGrants = (isSelf && user.resource_grants && typeof user.resource_grants === "object") ? user.resource_grants : {};
  const resource_grants = { ...dbResGrants, ...liveResGrants };

  return { email, groups, workspace_roles, app_entitlements, resource_grants };
}

function getClaimListForWorkspace(claimMap, projectSlug) {
  if (!claimMap || typeof claimMap !== "object") return [];
  const slugLower = String(projectSlug || "").toLowerCase();
  const direct = claimMap[slugLower] || claimMap[projectSlug] || [];
  const wildcard = claimMap["*"] || [];
  return cleanStringList([...(Array.isArray(direct) ? direct : []), ...(Array.isArray(wildcard) ? wildcard : [])], {
    maxItems: 128,
    maxLen: 96,
    lowercase: true
  });
}

function getClaimResourceGrantsForWorkspace(claimMap, projectSlug) {
  if (!claimMap || typeof claimMap !== "object") return {};
  const slugLower = String(projectSlug || "").toLowerCase();
  const direct = claimMap[slugLower] || claimMap[projectSlug] || null;
  const wildcard = claimMap["*"] || null;
  const merged = {};
  for (const part of [wildcard, direct]) {
    if (!part) continue;
    const norm = sanitizeResourceGrants(part);
    for (const [k, acts] of Object.entries(norm)) {
      const set = new Set([...(merged[k] || []), ...acts]);
      merged[k] = Array.from(set);
    }
  }
  return merged;
}

export async function resolveEffectiveMemberRbac(env, {
  project,
  user = null,
  targetLogin = "",
  targetUserId = "",
  membership = null,
  isSiteAdmin = false
}) {
  await ensureBuiltinRoles(env, project.id);
  const normLogin = normalizeLogin(targetLogin || (user && user.login) || "");
  const uid = String(targetUserId || (user && user.id) || "");

  const allRoleRows = await dbAll(
    env,
    "SELECT * FROM workspace_roles WHERE project_id = ? ORDER BY priority DESC, slug ASC",
    project.id
  );
  const roleById = new Map();
  const roleBySlug = new Map();
  for (const r of allRoleRows) {
    const formatted = formatRoleRow(r);
    roleById.set(formatted.id, formatted);
    roleBySlug.set(formatted.slug.toLowerCase(), formatted);
  }

  let bindingRows = [];
  if (normLogin && uid) {
    bindingRows = await dbAll(
      env,
      `SELECT * FROM workspace_member_roles
       WHERE project_id = ? AND (lower(member_login) = ? OR (user_id != '' AND user_id = ?))`,
      project.id,
      normLogin,
      uid
    );
  } else if (normLogin) {
    bindingRows = await dbAll(
      env,
      "SELECT * FROM workspace_member_roles WHERE project_id = ? AND lower(member_login) = ?",
      project.id,
      normLogin
    );
  } else if (uid) {
    bindingRows = await dbAll(
      env,
      "SELECT * FROM workspace_member_roles WHERE project_id = ? AND user_id = ?",
      project.id,
      uid
    );
  }

  const assignedRoles = [];
  const seenRoleIds = new Set();
  for (const b of bindingRows) {
    const roleObj = roleById.get(b.role_id) || roleBySlug.get(String(b.role_id || "").toLowerCase());
    if (!roleObj || seenRoleIds.has(roleObj.id)) continue;
    seenRoleIds.add(roleObj.id);
    assignedRoles.push({
      ...roleObj,
      source: b.source || "manual",
      granted_by: b.granted_by || "",
      assigned_at: b.created_at || ""
    });
  }

  const claims = await loadAionynClaimsForTarget(env, { user, targetUserId: uid, targetLogin: normLogin });
  const aionynClaimRoles = getClaimListForWorkspace(claims.workspace_roles, project.slug);
  const aionynAppEntitlements = getClaimListForWorkspace(claims.app_entitlements, project.slug);
  const aionynResourceGrants = getClaimResourceGrantsForWorkspace(claims.resource_grants, project.slug);

  const effectiveRoleSlugs = new Set();
  const effectiveRoleIds = new Set();
  const effectivePermissions = new Set();
  const effectiveAppGrantsMap = new Map();
  const effectiveResourceGrantsMap = new Map();

  const mergeGrantInto = (mapObj, key, actions) => {
    if (!mapObj.has(key)) mapObj.set(key, new Set());
    const bucket = mapObj.get(key);
    for (const act of expandAppGrantActions(actions)) bucket.add(act);
  };

  const applyRoleObj = (roleObj) => {
    if (!roleObj) return;
    effectiveRoleSlugs.add(roleObj.slug);
    effectiveRoleIds.add(roleObj.id);
    for (const p of roleObj.permissions || []) effectivePermissions.add(p);
    for (const [appKey, actions] of Object.entries(roleObj.app_grants || {})) {
      mergeGrantInto(effectiveAppGrantsMap, appKey, actions);
      if (RESOURCE_GRANT_KEY_RE.test(appKey)) {
        mergeGrantInto(effectiveResourceGrantsMap, appKey, actions);
      }
    }
    for (const [resKey, actions] of Object.entries(roleObj.resource_grants || {})) {
      mergeGrantInto(effectiveResourceGrantsMap, resKey, actions);
    }
  };

  // 1. Base openAW membership role mapping
  const baseRole = membership && !membership.banned_at ? String(membership.role || "member").toLowerCase() : null;
  if (isSiteAdmin || baseRole === "owner") {
    applyRoleObj(roleBySlug.get("owner"));
  } else if (baseRole === "lead") {
    applyRoleObj(roleBySlug.get("admin"));
  } else if (baseRole === "contributor" || baseRole === "member") {
    applyRoleObj(roleBySlug.get("member"));
  }

  // 2. Assigned D1 custom/built-in workspace roles
  for (const ar of assignedRoles) {
    applyRoleObj(ar);
  }

  // 3. Verified Aionyn / AitherIdentity workspace_roles & resource_grants claims
  for (const claimRole of aionynClaimRoles) {
    const matched = roleById.get(claimRole) || roleBySlug.get(claimRole.toLowerCase());
    if (matched) {
      applyRoleObj(matched);
    } else {
      effectiveRoleSlugs.add(claimRole.toLowerCase());
    }
  }
  for (const [resKey, actions] of Object.entries(aionynResourceGrants)) {
    mergeGrantInto(effectiveResourceGrantsMap, resKey, actions);
  }

  const effective_app_grants = {};
  for (const [k, actSet] of effectiveAppGrantsMap.entries()) {
    effective_app_grants[k] = Array.from(actSet).sort((a, b) => ACTION_RANK[a] - ACTION_RANK[b] || a.localeCompare(b));
  }
  const effective_resource_grants = {};
  for (const [k, actSet] of effectiveResourceGrantsMap.entries()) {
    effective_resource_grants[k] = Array.from(actSet)
      .filter((a) => VALID_RESOURCE_GRANT_ACTIONS.has(a))
      .sort((a, b) => ACTION_RANK[a] - ACTION_RANK[b] || a.localeCompare(b));
  }

  return {
    login: normLogin,
    user_id: uid,
    base_role: baseRole,
    assigned_roles: assignedRoles,
    aionyn_claim_roles: aionynClaimRoles,
    aionyn_app_entitlements: aionynAppEntitlements,
    aionyn_resource_grants: aionynResourceGrants,
    aionyn_groups: claims.groups,
    aionyn_email: claims.email,
    effective_role_slugs: Array.from(effectiveRoleSlugs),
    effective_role_ids: Array.from(effectiveRoleIds),
    effective_permissions: Array.from(effectivePermissions).sort(),
    effective_app_grants,
    effective_resource_grants
  };
}

export async function getWorkspaceSecurityState(env, projectId) {
  if (!env || !env.DB || !projectId) {
    return { external_frozen: false, reason: "", updated_by: "", updated_at: null };
  }
  try {
    await ensureWorkspaceRbacTables(env);
    const row = await dbOne(
      env,
      "SELECT external_frozen, reason, updated_by, updated_at FROM workspace_security_state WHERE project_id = ? LIMIT 1",
      projectId
    );
    if (!row) return { external_frozen: false, reason: "", updated_by: "", updated_at: null };
    return {
      external_frozen: Boolean(row.external_frozen),
      reason: String(row.reason || ""),
      updated_by: String(row.updated_by || ""),
      updated_at: row.updated_at || null
    };
  } catch {
    return { external_frozen: false, reason: "", updated_by: "", updated_at: null };
  }
}

function formatPriceLabel(priceCents, currency = "USD", interval = "one_time") {
  const cur = String(currency || "USD").toUpperCase();
  const amount = (Math.max(0, Math.floor(Number(priceCents || 0))) / 100).toFixed(2);
  const symbol = cur === "USD" ? "$" : `${cur} `;
  return interval === "monthly" ? `${symbol}${amount}/mo` : `${symbol}${amount}`;
}

export async function buildInviteLandingPreview(env, { project, invite = null, rawToken = "" } = {}) {
  const empty = { auto_roles: [], unlocked_apps: [], paid_apps: [] };
  if (!env || !env.DB || !project) return empty;
  try {
    await ensureWorkspaceRbacTables(env);
    await ensureBuiltinRoles(env, project.id);

    const roleRows = await dbAll(
      env,
      "SELECT * FROM workspace_roles WHERE project_id = ? ORDER BY priority DESC, slug ASC LIMIT 200",
      project.id
    );
    const roleById = new Map();
    const roleBySlug = new Map();
    for (const r of roleRows) {
      const fr = formatRoleRow(r);
      roleById.set(fr.id, fr);
      roleBySlug.set(fr.slug.toLowerCase(), fr);
    }

    const tokenHash = rawToken
      ? await sha256Hex(rawToken)
      : (invite && invite.token_hash ? String(invite.token_hash) : "");

    const matchedRoles = [];
    const seenRoleIds = new Set();
    const unlockedSlugSet = new Set();

    const addRoleRef = (ref) => {
      const s = String(ref || "").trim();
      if (!s) return;
      const role = roleById.get(s) || roleBySlug.get(s.toLowerCase());
      if (!role || role.slug === "owner" || seenRoleIds.has(role.id)) return;
      seenRoleIds.add(role.id);
      matchedRoles.push(role);
      for (const appKey of Object.keys(role.app_grants || {})) {
        if (appKey && appKey !== "*" && !appKey.includes(":")) {
          unlockedSlugSet.add(appKey.toLowerCase());
        }
      }
    };

    if (invite) {
      for (const ref of cleanStringList(parseJsonSafe(invite.auto_role_ids_json, []), { maxItems: 16, maxLen: 80 })) {
        addRoleRef(ref);
      }
      for (const s of cleanStringList(parseJsonSafe(invite.auto_app_slugs_json, []), { maxItems: 32, maxLen: 64, lowercase: true })) {
        unlockedSlugSet.add(s);
      }
    }

    const rules = await dbAll(
      env,
      "SELECT * FROM workspace_invite_rules WHERE project_id = ? AND enabled = 1 ORDER BY created_at ASC LIMIT 100",
      project.id
    );
    for (const r of rules) {
      const kind = String(r.trigger_kind || "");
      let hit = false;
      if (kind === "any_join") {
        hit = true;
      } else if (kind === "invite_token" && invite) {
        const candidate = extractInviteMatchToken(r.match_value);
        if (
          (candidate && invite.id && candidate === invite.id) ||
          (candidate && rawToken && candidate === rawToken) ||
          (candidate && tokenHash && (candidate === tokenHash || candidate === `sha256:${tokenHash}`))
        ) {
          hit = true;
        }
      }
      if (!hit) continue;
      for (const ref of cleanStringList(parseJsonSafe(r.assign_role_ids_json, []), { maxItems: 16, maxLen: 80 })) {
        addRoleRef(ref);
      }
      for (const s of cleanStringList(parseJsonSafe(r.grant_app_slugs_json, []), { maxItems: 32, maxLen: 64, lowercase: true })) {
        unlockedSlugSet.add(s);
      }
    }

    const appRows = await dbAll(
      env,
      "SELECT id, slug, name, kind, access_mode, allowed_roles_json, price_cents, currency, billing_interval FROM project_apps WHERE project_id = ? AND scope IN ('world','project') ORDER BY pinned DESC, position ASC, created_at ASC LIMIT 200",
      project.id
    );
    const appBySlug = new Map();
    const matchedRoleSlugs = new Set(matchedRoles.map((r) => r.slug.toLowerCase()));
    const matchedRoleIds = new Set(matchedRoles.map((r) => r.id));
    const paidApps = [];

    for (const a of appRows) {
      const aSlug = String(a.slug || "").toLowerCase();
      appBySlug.set(aSlug, a);
      const am = String(a.access_mode || "members").toLowerCase();
      const allowedRoles = cleanStringList(parseJsonSafe(a.allowed_roles_json, []), { lowercase: true });
      if (
        am === "roles" &&
        allowedRoles.some((rr) => matchedRoleSlugs.has(rr) || matchedRoleIds.has(rr))
      ) {
        unlockedSlugSet.add(aSlug);
      }
      const priceCents = Math.max(0, Math.floor(Number(a.price_cents || 0) || 0));
      if (am === "paid" && priceCents > 0 && paidApps.length < 12) {
        const cur = CURRENCY_RE.test(String(a.currency || "USD").toUpperCase())
          ? String(a.currency || "USD").toUpperCase()
          : "USD";
        const bi = VALID_BILLING_INTERVALS.has(a.billing_interval) ? a.billing_interval : "one_time";
        paidApps.push({
          slug: a.slug,
          name: a.name || a.slug,
          price_cents: priceCents,
          price_usd: Number((priceCents / 100).toFixed(2)),
          currency: cur,
          billing_interval: bi,
          price_label: formatPriceLabel(priceCents, cur, bi)
        });
      }
    }

    const unlockedApps = [];
    for (const s of unlockedSlugSet) {
      if (unlockedApps.length >= 16) break;
      const row = appBySlug.get(s);
      unlockedApps.push({
        slug: row ? row.slug : s,
        name: row ? (row.name || row.slug) : s,
        kind: row ? (row.kind || "app") : "app",
        access_mode: row ? (row.access_mode || "roles") : "roles"
      });
    }

    return {
      auto_roles: matchedRoles.map((r) => ({ id: r.id, slug: r.slug, name: r.name, description: r.description })),
      unlocked_apps: unlockedApps,
      paid_apps: paidApps
    };
  } catch {
    return empty;
  }
}

export async function evaluateAppAccess(env, {
  project,
  app,
  user = null,
  membership = null,
  isSiteAdmin = false,
  requiredAction = "view",
  securityState = null,
  effectiveOverride = null,
  skipEntitlementLookup = false
}) {
  const sec = securityState || (await getWorkspaceSecurityState(env, project.id));
  const externalFrozen = Boolean(sec && sec.external_frozen);
  const accessMode = VALID_ACCESS_MODES.has(app.access_mode) ? app.access_mode : "members";
  const allowedRoles = cleanStringList(
    Array.isArray(app.allowed_roles) ? app.allowed_roles : parseJsonSafe(app.allowed_roles_json, []),
    { maxItems: 64, maxLen: 80, lowercase: true }
  );
  const priceCents = Math.max(0, Math.floor(Number(app.price_cents || 0) || 0));
  const currency = CURRENCY_RE.test(String(app.currency || "USD").toUpperCase())
    ? String(app.currency || "USD").toUpperCase()
    : "USD";
  const billingInterval = VALID_BILLING_INTERVALS.has(app.billing_interval) ? app.billing_interval : "one_time";
  const autoRoleId = String(app.auto_role_id || "").trim();
  const split = computeRevenueSplit(priceCents, DEFAULT_CREATOR_SHARE_PCT);
  const checkoutEndpoint = `/api/workspaces/${encodeURIComponent(project.slug)}/apps/${encodeURIComponent(app.slug)}/checkout`;
  const reqAct = VALID_APP_GRANT_ACTIONS.has(requiredAction) ? requiredAction : "view";

  const basePayload = {
    workspace_slug: project.slug,
    app_slug: app.slug,
    access_mode: accessMode,
    required_roles: allowedRoles,
    price_cents: priceCents,
    price_usd: split.price_usd,
    currency,
    billing_interval: billingInterval,
    creator_share_pct: split.creator_share_pct,
    platform_fee_pct: split.platform_fee_pct,
    creator_cents: split.creator_cents,
    platform_cents: split.platform_cents,
    auto_role_id: autoRoleId || null,
    checkout_endpoint: accessMode === "paid" ? checkoutEndpoint : null,
    external_frozen: externalFrozen
  };

  if (accessMode === "public" && !externalFrozen) {
    return {
      ...basePayload,
      allowed: true,
      status: 200,
      reason: "public_app",
      granted_via: "public",
      granted_actions: ["view", "use"]
    };
  }

  if (!user) {
    if (externalFrozen) {
      return {
        ...basePayload,
        allowed: false,
        status: 403,
        reason: "external_access_frozen",
        granted_via: null,
        granted_actions: []
      };
    }
    return {
      ...basePayload,
      allowed: false,
      status: 401,
      reason: accessMode === "paid" ? "payment_required" : "auth_required",
      granted_via: null,
      granted_actions: []
    };
  }

  if (user.banned_at || (membership && membership.banned_at)) {
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: "banned",
      granted_via: null,
      granted_actions: []
    };
  }

  const effective = effectiveOverride || await resolveEffectiveMemberRbac(env, {
    project,
    user,
    targetLogin: user.login,
    targetUserId: user.id,
    membership,
    isSiteAdmin
  });

  // 1. Owner / Lead / Admin / Site-admin bypass (retained even during external freeze for incident response)
  const isOwnerOrAdmin = Boolean(
    isSiteAdmin ||
    (membership && !membership.banned_at && (membership.role === "owner" || membership.role === "lead")) ||
    effective.effective_role_slugs.includes("owner") ||
    effective.effective_role_slugs.includes("admin") ||
    effective.effective_permissions.includes("apps:manage")
  );
  if (isOwnerOrAdmin) {
    return {
      ...basePayload,
      allowed: true,
      status: 200,
      reason: "owner_admin_bypass",
      granted_via: "owner_admin",
      granted_actions: ["view", "use", "admin"]
    };
  }

  // Emergency Freeze External Access blocks all non-owner/non-admin members & external guests fail-closed!
  if (externalFrozen) {
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: "external_access_frozen",
      granted_via: null,
      granted_actions: []
    };
  }

  // 2. Check D1 workspace_app_entitlements (active & unexpired vs explicitly revoked)
  const normLogin = normalizeLogin(user.login);
  const appSlugLower = String(app.slug || "").toLowerCase();
  const ent = skipEntitlementLookup ? null : await dbOne(
    env,
    `SELECT * FROM workspace_app_entitlements
     WHERE project_id = ? AND lower(app_slug) = ? AND (lower(member_login) = ? OR (user_id != '' AND user_id = ?))
     LIMIT 1`,
    project.id,
    appSlugLower,
    normLogin,
    String(user.id || "")
  );
  const now = new Date().toISOString();
  const isExplicitlyRevoked = Boolean(ent && (ent.status === "revoked" || ent.revoked_at));
  const isEntExpired = Boolean(ent && ent.expires_at && ent.expires_at <= now);
  const hasActiveEntitlement = Boolean(ent && ent.status === "active" && !ent.revoked_at && !isEntExpired);

  if (hasActiveEntitlement) {
    return {
      ...basePayload,
      allowed: true,
      status: 200,
      reason: "entitlement_active",
      granted_via: ent.source || "entitlement",
      entitlement_id: ent.id,
      expires_at: ent.expires_at || null,
      granted_actions: ["view", "use"]
    };
  }

  // 3. Verified Aionyn / AitherIdentity app_entitlements claim (unless explicitly revoked locally!)
  if (
    !isExplicitlyRevoked &&
    (effective.aionyn_app_entitlements.includes(appSlugLower) || effective.aionyn_app_entitlements.includes("*"))
  ) {
    return {
      ...basePayload,
      allowed: true,
      status: 200,
      reason: "aionyn_entitlement_claim",
      granted_via: "aionyn_claim",
      granted_actions: ["view", "use"]
    };
  }

  // 4. Mode-specific checks
  if (accessMode === "members") {
    if (membership && !membership.banned_at) {
      return {
        ...basePayload,
        allowed: true,
        status: 200,
        reason: "workspace_member",
        granted_via: "membership",
        granted_actions: ["view", "use"]
      };
    }
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: "membership_required",
      granted_via: null,
      granted_actions: []
    };
  }

  const directAppGrants = expandAppGrantActions(effective.effective_app_grants[appSlugLower] || []);
  const wildcardGrants = expandAppGrantActions(effective.effective_app_grants["*"] || []);

  if (accessMode === "roles") {
    const mergedGrants = new Set([...directAppGrants, ...wildcardGrants]);
    const roleMatchesAllowed = allowedRoles.some(
      (reqRole) =>
        effective.effective_role_slugs.includes(reqRole) ||
        effective.effective_role_ids.some((id) => id.toLowerCase() === reqRole)
    );
    if (roleMatchesAllowed) {
      mergedGrants.add("view");
      mergedGrants.add("use");
    }
    if (mergedGrants.has(reqAct)) {
      return {
        ...basePayload,
        allowed: true,
        status: 200,
        reason: "role_grant",
        granted_via: "role",
        granted_actions: Array.from(mergedGrants).sort((a, b) => ACTION_RANK[a] - ACTION_RANK[b] || a.localeCompare(b))
      };
    }
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: "role_required",
      granted_via: null,
      granted_actions: []
    };
  }

  // accessMode === "paid"
  if (!isExplicitlyRevoked && directAppGrants.has(reqAct)) {
    return {
      ...basePayload,
      allowed: true,
      status: 200,
      reason: "role_grant",
      granted_via: "role_app_grant",
      granted_actions: Array.from(directAppGrants).sort((a, b) => ACTION_RANK[a] - ACTION_RANK[b] || a.localeCompare(b))
    };
  }

  return {
    ...basePayload,
    allowed: false,
    status: 403,
    reason: isExplicitlyRevoked ? "entitlement_revoked" : (isEntExpired ? "entitlement_expired" : "payment_required"),
    granted_via: null,
    granted_actions: []
  };
}

export async function evaluateResourceAccess(env, {
  project,
  resource,
  user = null,
  membership = null,
  isSiteAdmin = false,
  requiredAction = "view",
  securityState = null,
  effectiveOverride = null,
  skipEntitlementLookup = false
}) {
  const sec = securityState || (await getWorkspaceSecurityState(env, project.id));
  const externalFrozen = Boolean(sec && sec.external_frozen);
  const kind = VALID_RESOURCE_KINDS.has(resource.kind) ? resource.kind : "device";
  const resourceKey = `${kind}:${String(resource.slug || "").toLowerCase()}`;
  const kindWildcard = `${kind}:*`;
  const accessMode = VALID_RESOURCE_ACCESS_MODES.has(resource.access_mode) ? resource.access_mode : "members";
  const allowedRoles = cleanStringList(
    Array.isArray(resource.allowed_roles) ? resource.allowed_roles : parseJsonSafe(resource.allowed_roles_json, []),
    { maxItems: 64, maxLen: 80, lowercase: true }
  );
  const requiredPerm = String(resource.required_permission || "").trim().toLowerCase();
  const killswitchActive = Boolean(resource.killswitch_active);
  const reqAct = VALID_RESOURCE_GRANT_ACTIONS.has(requiredAction) ? requiredAction : "view";

  const basePayload = {
    workspace_slug: project.slug,
    resource_id: resource.id,
    kind,
    slug: resource.slug,
    resource_key: resourceKey,
    access_mode: accessMode,
    required_roles: allowedRoles,
    required_permission: requiredPerm || null,
    killswitch_active: killswitchActive,
    external_frozen: externalFrozen
  };

  if (!user) {
    if (externalFrozen) {
      return {
        ...basePayload,
        allowed: false,
        status: 403,
        reason: "external_access_frozen",
        granted_via: null,
        granted_actions: []
      };
    }
    return {
      ...basePayload,
      allowed: false,
      status: 401,
      reason: "auth_required",
      granted_via: null,
      granted_actions: []
    };
  }

  // Emergency kill-switch ALWAYS denies fail-closed (even for owners/admins!)
  if (killswitchActive) {
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: "killswitch_active",
      granted_via: null,
      granted_actions: []
    };
  }

  if (user.banned_at || (membership && membership.banned_at)) {
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: "banned",
      granted_via: null,
      granted_actions: []
    };
  }

  const effective = effectiveOverride || await resolveEffectiveMemberRbac(env, {
    project,
    user,
    targetLogin: user.login,
    targetUserId: user.id,
    membership,
    isSiteAdmin
  });

  const isOwnerOrAdmin = Boolean(
    isSiteAdmin ||
    (membership && !membership.banned_at && (membership.role === "owner" || membership.role === "lead")) ||
    effective.effective_role_slugs.includes("owner") ||
    effective.effective_role_slugs.includes("admin") ||
    effective.effective_permissions.includes("resources:manage")
  );
  if (isOwnerOrAdmin) {
    return {
      ...basePayload,
      allowed: true,
      status: 200,
      reason: "owner_admin_bypass",
      granted_via: "owner_admin",
      granted_actions: ["view", "connect", "invoke", "admin"]
    };
  }

  // Emergency Freeze External Access denies all non-owner/non-admin members & external guests fail-closed!
  if (externalFrozen) {
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: "external_access_frozen",
      granted_via: null,
      granted_actions: []
    };
  }

  // Check explicit resource_grants from roles + Aionyn claims
  const mergedGrants = new Set([
    ...expandAppGrantActions(effective.effective_resource_grants[resourceKey] || []),
    ...expandAppGrantActions(effective.effective_resource_grants[kindWildcard] || []),
    ...expandAppGrantActions(effective.effective_resource_grants["*"] || [])
  ]);

  const roleMatchesAllowed = allowedRoles.some(
    (reqRole) =>
      effective.effective_role_slugs.includes(reqRole) ||
      effective.effective_role_ids.some((id) => id.toLowerCase() === reqRole)
  );
  if (roleMatchesAllowed) {
    mergedGrants.add("view");
    mergedGrants.add(kind === "agent" ? "invoke" : "connect");
  }

  const isActionRequiredPerm = VALID_RESOURCE_GRANT_ACTIONS.has(requiredPerm);
  const hasNamespacedPerm = !requiredPerm || isActionRequiredPerm || effective.effective_permissions.includes(requiredPerm);
  const memberDefaultActions = new Set(["view", kind === "agent" ? "invoke" : "connect"]);
  const hasMemberReqPerm = isActionRequiredPerm
    ? (memberDefaultActions.has(requiredPerm) || mergedGrants.has(requiredPerm))
    : hasNamespacedPerm;
  const hasGrantReqPerm = isActionRequiredPerm
    ? mergedGrants.has(requiredPerm)
    : hasNamespacedPerm;

  if (accessMode === "members") {
    if (membership && !membership.banned_at && hasMemberReqPerm) {
      return {
        ...basePayload,
        allowed: true,
        status: 200,
        reason: "workspace_member",
        granted_via: "membership",
        granted_actions: ["view", kind === "agent" ? "invoke" : "connect"]
      };
    }
    if (mergedGrants.has(reqAct) && hasGrantReqPerm) {
      return {
        ...basePayload,
        allowed: true,
        status: 200,
        reason: "resource_grant",
        granted_via: "resource_grant",
        granted_actions: Array.from(mergedGrants).filter((a) => VALID_RESOURCE_GRANT_ACTIONS.has(a))
      };
    }
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: (membership && !membership.banned_at && !hasMemberReqPerm) ? "permission_required" : "membership_required",
      granted_via: null,
      granted_actions: []
    };
  }

  if (accessMode === "roles") {
    if (mergedGrants.has(reqAct) && hasGrantReqPerm) {
      const fromClaim = Boolean(
        effective.aionyn_resource_grants[resourceKey] ||
        effective.aionyn_resource_grants[kindWildcard] ||
        effective.aionyn_resource_grants["*"]
      );
      return {
        ...basePayload,
        allowed: true,
        status: 200,
        reason: fromClaim && !roleMatchesAllowed ? "aionyn_resource_claim" : "role_grant",
        granted_via: fromClaim && !roleMatchesAllowed ? "aionyn_claim" : "role",
        granted_actions: Array.from(mergedGrants).filter((a) => VALID_RESOURCE_GRANT_ACTIONS.has(a))
      };
    }
    return {
      ...basePayload,
      allowed: false,
      status: 403,
      reason: mergedGrants.has(reqAct) && !hasGrantReqPerm ? "permission_required" : "role_required",
      granted_via: null,
      granted_actions: []
    };
  }

  // accessMode === "paid"
  const normLogin = normalizeLogin(user.login);
  const ent = skipEntitlementLookup ? null : await dbOne(
    env,
    `SELECT * FROM workspace_app_entitlements
     WHERE project_id = ? AND lower(app_slug) IN (?, ?) AND (lower(member_login) = ? OR (user_id != '' AND user_id = ?))
     LIMIT 1`,
    project.id,
    resourceKey,
    String(resource.slug || "").toLowerCase(),
    normLogin,
    String(user.id || "")
  );
  const now = new Date().toISOString();
  const isRevoked = Boolean(ent && (ent.status === "revoked" || ent.revoked_at));
  const isExpired = Boolean(ent && ent.expires_at && ent.expires_at <= now);
  if (ent && ent.status === "active" && !isRevoked && !isExpired && hasMemberReqPerm) {
    return {
      ...basePayload,
      allowed: true,
      status: 200,
      reason: "entitlement_active",
      granted_via: ent.source || "entitlement",
      granted_actions: ["view", kind === "agent" ? "invoke" : "connect"]
    };
  }
  if (!isRevoked && mergedGrants.has(reqAct) && hasGrantReqPerm) {
    return {
      ...basePayload,
      allowed: true,
      status: 200,
      reason: "resource_grant",
      granted_via: "resource_grant",
      granted_actions: Array.from(mergedGrants).filter((a) => VALID_RESOURCE_GRANT_ACTIONS.has(a))
    };
  }
  return {
    ...basePayload,
    allowed: false,
    status: 403,
    reason: isRevoked ? "entitlement_revoked" : (isExpired ? "entitlement_expired" : "payment_required"),
    granted_via: null,
    granted_actions: []
  };
}

export async function validateInviteAutoConfig(env, {
  project,
  autoRoleIds = [],
  autoAppSlugs = [],
  fail
}) {
  await ensureBuiltinRoles(env, project.id);
  const rawRoleIds = cleanStringList(autoRoleIds, { maxItems: 16, maxLen: 80 });
  const resolvedRoleIds = [];
  for (const ref of rawRoleIds) {
    const role = await findRoleInProject(env, project.id, ref);
    if (!role) fail(400, "invalid_role", `Role '${ref}' does not exist in workspace '${project.slug}'`);
    if (String(role.slug || "").toLowerCase() === "owner") {
      fail(403, "forbidden_auto_role", "Owner role cannot be auto-assigned via invites");
    }
    if (!resolvedRoleIds.includes(role.id)) resolvedRoleIds.push(role.id);
  }
  const cleanApps = cleanStringList(autoAppSlugs, { maxItems: 32, maxLen: 64, lowercase: true })
    .filter((s) => SLUG_RE.test(s));
  return { autoRoleIds: resolvedRoleIds, autoAppSlugs: cleanApps };
}

function extractInviteMatchToken(raw) {
  const s = String(raw || "").trim();
  const m = /\/invites?\/([A-Za-z0-9_-]{8,128})$/i.exec(s);
  return m ? m[1] : s;
}

export async function evaluateAndApplyInviteRules(env, deps = {}, {
  project,
  user,
  invite = null,
  rawToken = "",
  triggerEvent = "invite_accept"
}) {
  if (!env || !env.DB || !project || !user) {
    return { auto_assigned_roles: [], auto_granted_apps: [], matched_rule_ids: [] };
  }
  await ensureBuiltinRoles(env, project.id);
  const now = deps.nowIso ? deps.nowIso() : new Date().toISOString();
  const newId = deps.newId || ((p) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`);
  const normLogin = normalizeLogin(user.login);
  const claims = await loadAionynClaimsForTarget(env, { user, targetUserId: user.id, targetLogin: normLogin });

  const userEmail = claims.email || (typeof user.email === "string" ? user.email.trim().toLowerCase() : "");
  const emailParts = userEmail.includes("@") ? userEmail.split("@") : [];
  const emailDomain = emailParts.length === 2 ? emailParts[1].trim().toLowerCase() : "";
  const userGroups = new Set(claims.groups || []);
  const tokenHash = rawToken ? await sha256Hex(rawToken) : (invite && invite.token_hash ? String(invite.token_hash) : "");

  const roleIdsToAssign = [];
  const roleSourceById = new Map();
  const appSlugsToGrant = new Set();
  const matchedRuleIds = [];

  if (invite) {
    const directRoles = cleanStringList(parseJsonSafe(invite.auto_role_ids_json, []), { maxItems: 16, maxLen: 80 });
    for (const ref of directRoles) {
      const role = await findRoleInProject(env, project.id, ref);
      if (role && role.slug !== "owner") {
        if (!roleSourceById.has(role.id)) {
          roleIdsToAssign.push(role);
          roleSourceById.set(role.id, "invite_direct");
        }
      }
    }
    const directApps = cleanStringList(parseJsonSafe(invite.auto_app_slugs_json, []), { maxItems: 32, maxLen: 64, lowercase: true });
    for (const appSlug of directApps) appSlugsToGrant.add(appSlug);
  }

  const rules = await dbAll(
    env,
    "SELECT * FROM workspace_invite_rules WHERE project_id = ? AND enabled = 1 ORDER BY created_at ASC",
    project.id
  );

  for (const r of rules) {
    const kind = String(r.trigger_kind || "");
    const mv = String(r.match_value || "").trim();
    let matched = false;

    if (kind === "any_join") {
      matched = true;
    } else if (kind === "invite_token" && invite) {
      const candidate = extractInviteMatchToken(mv);
      if (
        (candidate && invite.id && candidate === invite.id) ||
        (candidate && rawToken && candidate === rawToken) ||
        (candidate && tokenHash && (candidate === tokenHash || candidate === `sha256:${tokenHash}`))
      ) {
        matched = true;
      }
    } else if (kind === "email_domain" && emailDomain) {
      const expectedDomain = mv.replace(/^@+/, "").trim().toLowerCase();
      if (expectedDomain && emailDomain === expectedDomain) {
        matched = true;
      }
    } else if (kind === "aionyn_group" && userGroups.size > 0) {
      const expectedGroup = mv.trim().toLowerCase();
      if (expectedGroup && userGroups.has(expectedGroup)) {
        matched = true;
      }
    }

    if (!matched) continue;
    matchedRuleIds.push(r.id);

    const ruleRoles = cleanStringList(parseJsonSafe(r.assign_role_ids_json, []), { maxItems: 16, maxLen: 80 });
    for (const ref of ruleRoles) {
      const role = await findRoleInProject(env, project.id, ref);
      if (role && role.slug !== "owner" && !roleSourceById.has(role.id)) {
        roleIdsToAssign.push(role);
        roleSourceById.set(role.id, "invite_rule");
      }
    }
    const ruleApps = cleanStringList(parseJsonSafe(r.grant_app_slugs_json, []), { maxItems: 32, maxLen: 64, lowercase: true });
    for (const appSlug of ruleApps) appSlugsToGrant.add(appSlug);
  }

  const assignedSlugs = [];
  for (const role of roleIdsToAssign) {
    const src = roleSourceById.get(role.id) || "invite_rule";
    await dbRun(
      env,
      `INSERT INTO workspace_member_roles (id, project_id, user_id, member_login, role_id, source, granted_by, created_at)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(project_id, member_login, role_id) DO UPDATE SET
         user_id = CASE WHEN excluded.user_id != '' THEN excluded.user_id ELSE workspace_member_roles.user_id END`,
      newId("wmr"),
      project.id,
      String(user.id || ""),
      normLogin,
      role.id,
      src,
      "invite_automation",
      now
    );
    assignedSlugs.push(role.slug);
  }

  const grantedApps = [];
  for (const appSlug of appSlugsToGrant) {
    await dbRun(
      env,
      `INSERT INTO workspace_app_entitlements
        (id, project_id, app_slug, user_id, member_login, status, source, price_cents, currency, billing_interval,
         creator_share_pct, external_ref, granted_by, expires_at, revoked_at, revoked_by, metadata_json, created_at, updated_at)
       VALUES (?,?,?,?,?,'active','invite_rule',0,'USD','one_time',80,?,'invite_automation',NULL,NULL,'',?,?,?)
       ON CONFLICT(project_id, app_slug, member_login) DO UPDATE SET
         user_id = CASE WHEN excluded.user_id != '' THEN excluded.user_id ELSE workspace_app_entitlements.user_id END,
         status = 'active',
         revoked_at = NULL,
         revoked_by = '',
         updated_at = excluded.updated_at`,
      newId("ent"),
      project.id,
      appSlug,
      String(user.id || ""),
      normLogin,
      invite ? invite.id : triggerEvent,
      JSON.stringify({ trigger_event: triggerEvent, matched_rule_ids: matchedRuleIds }),
      now,
      now
    );
    grantedApps.push(appSlug);
  }

  if (assignedSlugs.length > 0 || grantedApps.length > 0 || matchedRuleIds.length > 0) {
    await recordRbacAudit(env, {
      projectId: project.id,
      actorId: user.id,
      actorLogin: normLogin,
      action: `rbac.${triggerEvent}.auto_assign`,
      target: normLogin,
      detail: {
        invite_id: invite ? invite.id : null,
        matched_rule_ids: matchedRuleIds,
        assigned_roles: assignedSlugs,
        granted_apps: grantedApps
      },
      newId,
      nowIso: () => now
    });
  }

  return {
    auto_assigned_roles: assignedSlugs,
    auto_granted_apps: grantedApps,
    matched_rule_ids: matchedRuleIds
  };
}

export function createWorkspaceRbacRoutes(deps) {
  const {
    json, fail, deny, readJson, str, newId, nowIso,
    loadProject, membershipOf, can, audit, slugify, isSiteAdmin, appOrigin,
    seedAitheriumWorkspace = null,
    fetchImpl = fetch
  } = deps;

  function isAdminOrLead(user, membership, project, env) {
    if (!user || user.banned_at) return false;
    if (isSiteAdmin && isSiteAdmin(user, env)) return true;
    return Boolean(can("lead", { user, membership, project, env }));
  }

  function isOwnerOrSiteAdmin(user, membership, project, env) {
    if (!user || user.banned_at) return false;
    if (isSiteAdmin && isSiteAdmin(user, env)) return true;
    return Boolean(can("owner", { user, membership, project, env }));
  }

  async function requireWorkspaceRead(env, slug, user) {
    if (!user) fail(401, "unauthorized", "Sign in required");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    if (!can("read", { user, membership, project, env })) {
      fail(404, "not_found", "Workspace not found");
    }
    return { project, membership };
  }

  async function requireWorkspaceLead(env, slug, user) {
    if (!user) fail(401, "unauthorized", "Sign in required");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    if (!can("read", { user, membership, project, env })) {
      fail(404, "not_found", "Workspace not found");
    }
    if (!isAdminOrLead(user, membership, project, env)) {
      deny("Workspace leads/owners only");
    }
    return { project, membership };
  }

  async function buildDirectorySnapshot(env, project) {
    await ensureBuiltinRoles(env, project.id);
    const roles = (await dbAll(
      env,
      "SELECT * FROM workspace_roles WHERE project_id = ? ORDER BY priority DESC, slug ASC",
      project.id
    )).map(formatRoleRow);

    const roleSlugById = new Map(roles.map((r) => [r.id, r.slug]));
    const bindings = await dbAll(
      env,
      "SELECT member_login, role_id, source FROM workspace_member_roles WHERE project_id = ? ORDER BY member_login ASC",
      project.id
    );
    const memberMap = new Map();
    for (const b of bindings) {
      const login = normalizeLogin(b.member_login);
      if (!memberMap.has(login)) memberMap.set(login, new Set());
      memberMap.get(login).add(roleSlugById.get(b.role_id) || b.role_id);
    }
    const member_roles = Array.from(memberMap.entries()).map(([login, set]) => ({
      login,
      subject: login,
      roles: Array.from(set)
    }));

    const entitlements = (await dbAll(
      env,
      "SELECT * FROM workspace_app_entitlements WHERE project_id = ? ORDER BY updated_at DESC LIMIT 500",
      project.id
    )).map(formatEntitlementRow);

    const invite_rules = (await dbAll(
      env,
      "SELECT * FROM workspace_invite_rules WHERE project_id = ? ORDER BY created_at ASC LIMIT 200",
      project.id
    )).map(formatInviteRuleRow);

    const resources = (await dbAll(
      env,
      "SELECT * FROM workspace_resources WHERE project_id = ? ORDER BY kind ASC, slug ASC LIMIT 200",
      project.id
    )).map(formatResourceRow);

    const apps = await dbAll(
      env,
      `SELECT id, slug, name, kind, url, access_mode, allowed_roles_json, price_cents, currency, billing_interval, auto_role_id
       FROM project_apps WHERE project_id = ? ORDER BY position ASC, created_at ASC LIMIT 200`,
      project.id
    );

    return {
      ok: true,
      workspace_slug: project.slug,
      project_id: project.id,
      synced_at: nowIso(),
      roles,
      member_roles,
      entitlements,
      invite_rules,
      resources,
      apps: apps.map((a) => ({
        id: a.id,
        slug: a.slug,
        name: a.name,
        kind: a.kind,
        url: a.url,
        access_mode: a.access_mode || "members",
        allowed_roles: cleanStringList(parseJsonSafe(a.allowed_roles_json, []), { lowercase: true }),
        price_cents: Math.max(0, Math.floor(Number(a.price_cents || 0) || 0)),
        currency: String(a.currency || "USD").toUpperCase(),
        billing_interval: a.billing_interval || "one_time",
        auto_role_id: a.auto_role_id || ""
      }))
    };
  }

  return [
    // =========================================================================
    // 1. Custom Workspace Roles CRUD
    // =========================================================================
    ["GET", /^\/api\/workspaces\/([\w-]+)\/roles$/, async ({ env, user }, slug) => {
      const { project, membership } = await requireWorkspaceRead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const rows = await dbAll(
        env,
        "SELECT * FROM workspace_roles WHERE project_id = ? ORDER BY priority DESC, slug ASC LIMIT 200",
        project.id
      );
      const secState = await getWorkspaceSecurityState(env, project.id);
      return json({
        ok: true,
        workspace_slug: project.slug,
        project_id: project.id,
        can_manage: isAdminOrLead(user, membership, project, env),
        external_frozen: secState.external_frozen,
        freeze_reason: secState.reason,
        freeze_updated_by: secState.updated_by,
        freeze_updated_at: secState.updated_at,
        roles: rows.map(formatRoleRow)
      });
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/roles$/, async ({ req, env, user }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const body = await readJson(req);
      const name = str(body.name, 64, { min: 2, name: "name" });
      const rawSlug = body.slug || body.role_id || (slugify ? slugify(name) : normalizeSlug(name));
      const roleSlug = normalizeSlug(rawSlug);
      if (!roleSlug || !SLUG_RE.test(roleSlug)) {
        fail(400, "invalid_slug", "Role slug must be lowercase alphanumeric with hyphens/underscores");
      }
      if (BUILTIN_ROLE_SET.has(roleSlug)) {
        fail(409, "role_exists", `Built-in role '${roleSlug}' already exists`);
      }
      const dup = await dbOne(
        env,
        "SELECT id FROM workspace_roles WHERE project_id = ? AND lower(slug) = ?",
        project.id,
        roleSlug
      );
      if (dup) fail(409, "role_exists", `Role '${roleSlug}' already exists in this workspace`);

      const description = typeof body.description === "string" ? str(body.description, 280, { name: "description" }) : "";
      const color = typeof body.color === "string" && HEX_COLOR_RE.test(body.color.trim())
        ? body.color.trim()
        : "#6366f1";
      const priority = Number.isFinite(Number(body.priority))
        ? Math.max(1, Math.min(95, Math.floor(Number(body.priority))))
        : 50;
      const permissions = sanitizePermissions(body.permissions ?? body.permissions_json ?? []);
      const appGrants = sanitizeAppGrants(body.app_grants ?? body.app_grants_json ?? {});
      const resourceGrants = sanitizeResourceGrants(body.resource_grants ?? body.resource_grants_json ?? {});
      const id = newId("wrole");
      const now = nowIso();

      await dbRun(
        env,
        `INSERT INTO workspace_roles
          (id, project_id, slug, name, description, color, is_builtin, priority, permissions_json, app_grants_json, resource_grants_json, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,0,?,?,?,?,?,?,?)`,
        id,
        project.id,
        roleSlug,
        name,
        description,
        color,
        priority,
        JSON.stringify(permissions),
        JSON.stringify(appGrants),
        JSON.stringify(resourceGrants),
        user.login || user.id,
        now,
        now
      );
      const saved = await dbOne(env, "SELECT * FROM workspace_roles WHERE id = ?", id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "role.create",
        target: roleSlug,
        detail: { id, permissions, app_grants: appGrants, resource_grants: resourceGrants },
        newId,
        nowIso
      });
      if (audit) {
        await audit(env, { projectId: project.id, actorId: user.id, action: "rbac.role.create", target: roleSlug, detail: { id } });
      }
      return json({ ok: true, role: formatRoleRow(saved) }, 201);
    }],

    ["PATCH", /^\/api\/workspaces\/([\w-]+)\/roles\/([\w.-]+)$/, async ({ req, env, user }, slug, roleId) => {
      const { project, membership } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const existing = await findRoleInProject(env, project.id, roleId);
      if (!existing) fail(404, "not_found", "Role not found in this workspace");

      const isBuiltin = Boolean(existing.is_builtin) || BUILTIN_ROLE_SET.has(String(existing.slug).toLowerCase());
      if (existing.slug === "owner" && !isOwnerOrSiteAdmin(user, membership, project, env)) {
        deny("Only workspace owners can modify the owner role");
      }

      const body = await readJson(req);
      const sets = [];
      const args = [];
      if (body.name !== undefined) {
        sets.push("name = ?");
        args.push(str(body.name, 64, { min: 2, name: "name" }));
      }
      if (body.description !== undefined) {
        sets.push("description = ?");
        args.push(str(body.description || "", 280, { name: "description" }));
      }
      if (body.color !== undefined) {
        const c = String(body.color || "").trim();
        if (!HEX_COLOR_RE.test(c)) fail(400, "invalid_color", "color must be hex (e.g. #6366f1)");
        sets.push("color = ?");
        args.push(c);
      }
      if (body.priority !== undefined && Number.isFinite(Number(body.priority)) && !isBuiltin) {
        sets.push("priority = ?");
        args.push(Math.max(1, Math.min(95, Math.floor(Number(body.priority)))));
      }
      if (body.permissions !== undefined) {
        const perms = sanitizePermissions(body.permissions);
        if (existing.slug === "owner" && !perms.includes("roles:manage")) {
          perms.push("roles:manage");
        }
        sets.push("permissions_json = ?");
        args.push(JSON.stringify(perms));
      }
      if (body.app_grants !== undefined) {
        const grants = sanitizeAppGrants(body.app_grants);
        sets.push("app_grants_json = ?");
        args.push(JSON.stringify(grants));
      }
      if (body.resource_grants !== undefined) {
        const resGrants = sanitizeResourceGrants(body.resource_grants);
        sets.push("resource_grants_json = ?");
        args.push(JSON.stringify(resGrants));
      }
      if (!sets.length) return json({ ok: true, role: formatRoleRow(existing) });

      sets.push("updated_at = ?");
      args.push(nowIso(), existing.id, project.id);
      await dbRun(env, `UPDATE workspace_roles SET ${sets.join(", ")} WHERE id = ? AND project_id = ?`, ...args);
      const updated = await dbOne(env, "SELECT * FROM workspace_roles WHERE id = ? AND project_id = ?", existing.id, project.id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "role.update",
        target: existing.slug,
        detail: { id: existing.id },
        newId,
        nowIso
      });
      return json({ ok: true, role: formatRoleRow(updated) });
    }],

    ["DELETE", /^\/api\/workspaces\/([\w-]+)\/roles\/([\w.-]+)$/, async ({ env, user }, slug, roleId) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const existing = await findRoleInProject(env, project.id, roleId);
      if (!existing) fail(404, "not_found", "Role not found in this workspace");
      if (Boolean(existing.is_builtin) || BUILTIN_ROLE_SET.has(String(existing.slug).toLowerCase())) {
        fail(403, "builtin_role_protected", `Built-in role '${existing.slug}' cannot be deleted`);
      }
      await dbRun(env, "DELETE FROM workspace_member_roles WHERE project_id = ? AND role_id = ?", project.id, existing.id);
      await dbRun(env, "DELETE FROM workspace_roles WHERE id = ? AND project_id = ?", existing.id, project.id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "role.delete",
        target: existing.slug,
        detail: { id: existing.id },
        newId,
        nowIso
      });
      return json({ ok: true, deleted: existing.id, slug: existing.slug });
    }],

    // =========================================================================
    // 2. Member Role Assignments & Effective Permission Resolution
    // =========================================================================
    ["GET", /^\/api\/workspaces\/([\w-]+)\/members\/([\w.-]+)\/roles$/, async ({ env, user }, slug, login) => {
      const { project, membership } = await requireWorkspaceRead(env, slug, user);
      const normTarget = normalizeLogin(login);
      const isSelf = normalizeLogin(user.login) === normTarget;
      if (!isSelf && !isAdminOrLead(user, membership, project, env)) {
        deny("Leads/owners or self only");
      }
      const targetUser = isSelf ? user : await resolveUserByLogin(env, normTarget);
      const targetMembership = isSelf
        ? membership
        : (targetUser ? await membershipOf(env, project.id, targetUser.id) : null);
      const targetIsSiteAdmin = Boolean(targetUser && isSiteAdmin && isSiteAdmin(targetUser, env));
      const resolved = await resolveEffectiveMemberRbac(env, {
        project,
        user: isSelf ? user : targetUser,
        targetLogin: normTarget,
        targetUserId: targetUser ? targetUser.id : "",
        membership: targetMembership,
        isSiteAdmin: targetIsSiteAdmin
      });
      return json({ ok: true, workspace_slug: project.slug, ...resolved });
    }],

    ["PUT", /^\/api\/workspaces\/([\w-]+)\/members\/([\w.-]+)\/roles$/, async ({ req, env, user }, slug, login) => {
      const { project, membership } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const normTarget = normalizeLogin(login);
      if (!normTarget) fail(400, "invalid_login", "Target member login is required");
      const body = await readJson(req);
      const rawRefs = body.role_ids !== undefined ? body.role_ids : body.roles;
      if (!Array.isArray(rawRefs)) {
        fail(400, "invalid", "role_ids (array of role IDs or slugs) is required");
      }
      const cleanRefs = cleanStringList(rawRefs, { maxItems: 32, maxLen: 80 });
      const resolvedRoles = [];
      const seen = new Set();
      for (const ref of cleanRefs) {
        const role = await findRoleInProject(env, project.id, ref);
        if (!role) fail(404, "role_not_found", `Role '${ref}' not found in workspace '${project.slug}'`);
        if (role.slug === "owner" && !isOwnerOrSiteAdmin(user, membership, project, env)) {
          deny("Only workspace owners can assign the owner role");
        }
        if (!seen.has(role.id)) {
          seen.add(role.id);
          resolvedRoles.push(role);
        }
      }

      const targetUser = await resolveUserByLogin(env, normTarget);
      const now = nowIso();
      await dbRun(
        env,
        "DELETE FROM workspace_member_roles WHERE project_id = ? AND lower(member_login) = ?",
        project.id,
        normTarget
      );
      for (const role of resolvedRoles) {
        await dbRun(
          env,
          `INSERT INTO workspace_member_roles (id, project_id, user_id, member_login, role_id, source, granted_by, created_at)
           VALUES (?,?,?,?,?,'manual',?,?)`,
          newId("wmr"),
          project.id,
          targetUser ? targetUser.id : "",
          normTarget,
          role.id,
          user.login || user.id,
          now
        );
      }

      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "member.roles.set",
        target: normTarget,
        detail: { roles: resolvedRoles.map((r) => r.slug) },
        newId,
        nowIso
      });

      const targetMembership = targetUser ? await membershipOf(env, project.id, targetUser.id) : null;
      const resolved = await resolveEffectiveMemberRbac(env, {
        project,
        user: targetUser,
        targetLogin: normTarget,
        targetUserId: targetUser ? targetUser.id : "",
        membership: targetMembership,
        isSiteAdmin: Boolean(targetUser && isSiteAdmin && isSiteAdmin(targetUser, env))
      });
      return json({ ok: true, workspace_slug: project.slug, ...resolved });
    }],

    ["DELETE", /^\/api\/workspaces\/([\w-]+)\/members\/([\w.-]+)\/roles$/, async ({ req, env, user, url }, slug, login) => {
      const { project, membership } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const normTarget = normalizeLogin(login);
      let roleRef = String(url.searchParams.get("role_id") || url.searchParams.get("role") || "").trim();
      if (!roleRef && (req.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
        try {
          const b = await readJson(req);
          roleRef = String((b && (b.role_id || b.role)) || "").trim();
        } catch {}
      }

      if (roleRef) {
        const role = await findRoleInProject(env, project.id, roleRef);
        if (!role) fail(404, "role_not_found", `Role '${roleRef}' not found in workspace '${project.slug}'`);
        if (role.slug === "owner" && !isOwnerOrSiteAdmin(user, membership, project, env)) {
          deny("Only workspace owners can remove the owner role");
        }
        await dbRun(
          env,
          "DELETE FROM workspace_member_roles WHERE project_id = ? AND lower(member_login) = ? AND role_id = ?",
          project.id,
          normTarget,
          role.id
        );
      } else {
        await dbRun(
          env,
          "DELETE FROM workspace_member_roles WHERE project_id = ? AND lower(member_login) = ?",
          project.id,
          normTarget
        );
      }

      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "member.roles.remove",
        target: normTarget,
        detail: { role_ref: roleRef || "*" },
        newId,
        nowIso
      });

      const targetUser = await resolveUserByLogin(env, normTarget);
      const targetMembership = targetUser ? await membershipOf(env, project.id, targetUser.id) : null;
      const resolved = await resolveEffectiveMemberRbac(env, {
        project,
        user: targetUser,
        targetLogin: normTarget,
        targetUserId: targetUser ? targetUser.id : "",
        membership: targetMembership,
        isSiteAdmin: Boolean(targetUser && isSiteAdmin && isSiteAdmin(targetUser, env))
      });
      return json({ ok: true, workspace_slug: project.slug, ...resolved });
    }],

    // =========================================================================
    // 3. Invite Rules & Auto-Role Automation
    // =========================================================================
    ["GET", /^\/api\/workspaces\/([\w-]+)\/invite-rules$/, async ({ env, user }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const rows = await dbAll(
        env,
        "SELECT * FROM workspace_invite_rules WHERE project_id = ? ORDER BY created_at DESC LIMIT 200",
        project.id
      );
      return json({
        ok: true,
        workspace_slug: project.slug,
        rules: rows.map(formatInviteRuleRow)
      });
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/invite-rules$/, async ({ req, env, user }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const body = await readJson(req);
      const triggerKind = String(body.trigger_kind || "").trim().toLowerCase();
      if (!VALID_TRIGGER_KINDS.has(triggerKind)) {
        fail(400, "invalid_trigger_kind", "trigger_kind must be invite_token, email_domain, aionyn_group, or any_join");
      }
      let matchValue = String(body.match_value ?? body.invite_id ?? "").trim();
      if (triggerKind === "any_join") {
        matchValue = "*";
      } else {
        if (!matchValue) fail(400, "invalid_match_value", `match_value is required for ${triggerKind}`);
        if (triggerKind === "email_domain") {
          matchValue = matchValue.replace(/^@+/, "").toLowerCase().slice(0, 128);
          if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(matchValue)) {
            fail(400, "invalid_email_domain", "match_value must be a valid domain (e.g. aitherium.com)");
          }
        } else if (triggerKind === "invite_token") {
          matchValue = extractInviteMatchToken(matchValue).slice(0, 160);
        } else if (triggerKind === "aionyn_group") {
          matchValue = matchValue.toLowerCase().slice(0, 80);
        }
      }

      const rawAssignRoles = body.assign_role_ids ?? body.role_ids ?? [];
      const rawGrantApps = body.grant_app_slugs ?? body.app_slugs ?? [];
      const validated = await validateInviteAutoConfig(env, {
        project,
        autoRoleIds: rawAssignRoles,
        autoAppSlugs: rawGrantApps,
        fail
      });
      if (validated.autoRoleIds.length === 0 && validated.autoAppSlugs.length === 0) {
        fail(400, "empty_rule", "Provide at least one assign_role_ids or grant_app_slugs entry");
      }

      const name = typeof body.name === "string" && body.name.trim()
        ? str(body.name, 80, { name: "name" })
        : `${triggerKind}:${matchValue}`.slice(0, 80);
      const enabled = body.enabled === false ? 0 : 1;
      const id = newId("irule");
      const now = nowIso();

      await dbRun(
        env,
        `INSERT INTO workspace_invite_rules
          (id, project_id, name, trigger_kind, match_value, assign_role_ids_json, grant_app_slugs_json, enabled, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        name,
        triggerKind,
        matchValue,
        JSON.stringify(validated.autoRoleIds),
        JSON.stringify(validated.autoAppSlugs),
        enabled,
        user.login || user.id,
        now,
        now
      );
      const saved = await dbOne(env, "SELECT * FROM workspace_invite_rules WHERE id = ?", id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "invite_rule.create",
        target: id,
        detail: { trigger_kind: triggerKind, match_value: matchValue, assign_role_ids: validated.autoRoleIds, grant_app_slugs: validated.autoAppSlugs },
        newId,
        nowIso
      });
      return json({ ok: true, rule: formatInviteRuleRow(saved) }, 201);
    }],

    ["DELETE", /^\/api\/workspaces\/([\w-]+)\/invite-rules\/([\w-]+)$/, async ({ env, user }, slug, ruleId) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const existing = await dbOne(
        env,
        "SELECT * FROM workspace_invite_rules WHERE id = ? AND project_id = ?",
        ruleId,
        project.id
      );
      if (!existing) fail(404, "not_found", "Invite rule not found in this workspace");
      await dbRun(env, "DELETE FROM workspace_invite_rules WHERE id = ? AND project_id = ?", ruleId, project.id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "invite_rule.delete",
        target: ruleId,
        detail: { trigger_kind: existing.trigger_kind },
        newId,
        nowIso
      });
      return json({ ok: true, deleted: ruleId });
    }],

    // =========================================================================
    // 4. Per-App Access Control, Paid Checkout ($2.99), and Entitlements
    // =========================================================================
    ["GET", /^\/api\/workspaces\/([\w-]+)\/apps\/([\w.-]+)\/access$/, async ({ env, user, url }, slug, appSlug) => {
      const project = await loadProject(env, slug);
      const membership = user ? await membershipOf(env, project.id, user.id) : null;
      if (!can("read", { user, membership, project, env })) {
        fail(user ? 404 : 401, user ? "not_found" : "unauthorized", user ? "Workspace not found" : "Sign in required");
      }
      await ensureWorkspaceRbacTables(env);
      const app = await dbOne(
        env,
        `SELECT * FROM project_apps WHERE project_id = ? AND (lower(slug) = ? OR id = ?) LIMIT 1`,
        project.id,
        String(appSlug || "").toLowerCase(),
        appSlug
      );
      if (!app) fail(404, "not_found", `App '${appSlug}' not found in workspace '${project.slug}'`);

      const requiredAction = String(url.searchParams.get("action") || "view").trim().toLowerCase();
      const result = await evaluateAppAccess(env, {
        project,
        app,
        user,
        membership,
        isSiteAdmin: Boolean(user && isSiteAdmin && isSiteAdmin(user, env)),
        requiredAction
      });
      const { status, ...payload } = result;
      return json({ ok: result.allowed, ...payload }, status);
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/apps\/([\w.-]+)\/checkout$/, async ({ req, env, user }, slug, appSlug) => {
      const { project } = await requireWorkspaceRead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const app = await dbOne(
        env,
        `SELECT * FROM project_apps WHERE project_id = ? AND (lower(slug) = ? OR id = ?) LIMIT 1`,
        project.id,
        String(appSlug || "").toLowerCase(),
        appSlug
      );
      if (!app) fail(404, "not_found", `App '${appSlug}' not found in workspace '${project.slug}'`);

      const accessMode = String(app.access_mode || "members").toLowerCase();
      const priceCents = Math.max(0, Math.floor(Number(app.price_cents || 0) || 0));
      if (accessMode !== "paid" || priceCents <= 0) {
        fail(400, "not_paid_app", "Checkout is only available for paid apps with price_cents > 0");
      }

      const currency = CURRENCY_RE.test(String(app.currency || "USD").toUpperCase())
        ? String(app.currency || "USD").toUpperCase()
        : "USD";
      const billingInterval = VALID_BILLING_INTERVALS.has(app.billing_interval) ? app.billing_interval : "one_time";
      const split = computeRevenueSplit(priceCents, DEFAULT_CREATOR_SHARE_PCT);
      const checkoutId = newId("chk");
      const now = nowIso();
      const normLogin = normalizeLogin(user.login);
      const origin = (appOrigin ? appOrigin(env) : "") || "https://www.openaw.org";

      let body = {};
      if ((req.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
        try { body = await readJson(req); } catch {}
      }
      const safeReturnPath = (raw, fallback) => {
        const s = String(raw || "").trim();
        if (s.startsWith("/") && !s.startsWith("//") && !s.includes("\\") && s.length <= 256) {
          return `${origin}${s}`;
        }
        return `${origin}${fallback}`;
      };
      const successUrl = safeReturnPath(body.success_path, `/w/${encodeURIComponent(project.slug)}?checkout=pending&app=${encodeURIComponent(app.slug)}`);
      const cancelUrl = safeReturnPath(body.cancel_path, `/w/${encodeURIComponent(project.slug)}?checkout=cancelled&app=${encodeURIComponent(app.slug)}`);

      let provider = "aionyn_wallet_shop";
      let checkoutUrl = "";
      let externalSessionId = "";

      const stripeKey = String((env && env.STRIPE_SECRET_KEY) || "").trim();
      if (stripeKey) {
        provider = "stripe";
        const form = new URLSearchParams();
        form.set("mode", billingInterval === "monthly" ? "subscription" : "payment");
        form.set("success_url", successUrl);
        form.set("cancel_url", cancelUrl);
        form.set("client_reference_id", `${project.id}:${app.slug}:${normLogin}`);
        form.set("line_items[0][quantity]", "1");
        form.set("line_items[0][price_data][currency]", currency.toLowerCase());
        form.set("line_items[0][price_data][unit_amount]", String(priceCents));
        form.set("line_items[0][price_data][product_data][name]", `${app.name} (${project.slug})`);
        if (billingInterval === "monthly") {
          form.set("line_items[0][price_data][recurring][interval]", "month");
        }
        form.set("metadata[checkout_id]", checkoutId);
        form.set("metadata[project_id]", project.id);
        form.set("metadata[workspace_slug]", project.slug);
        form.set("metadata[app_slug]", app.slug);
        form.set("metadata[member_login]", normLogin);
        form.set("metadata[user_id]", String(user.id || ""));
        form.set("metadata[creator_share_pct]", String(split.creator_share_pct));
        form.set("metadata[creator_cents]", String(split.creator_cents));
        form.set("metadata[platform_cents]", String(split.platform_cents));

        const stripeRes = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
          method: "POST",
          redirect: "manual",
          headers: {
            authorization: `Bearer ${stripeKey}`,
            "content-type": "application/x-www-form-urlencoded",
            "user-agent": "openaw-worker/1.0"
          },
          body: form.toString(),
          signal: AbortSignal.timeout(8000)
        });
        if (stripeRes.status >= 300 && stripeRes.status < 400) {
          fail(502, "stripe_redirect_blocked", "Stripe checkout upstream redirect blocked");
        }
        const stripeBody = await stripeRes.json().catch(() => null);
        if (!stripeRes.ok || !stripeBody || !stripeBody.url) {
          fail(502, "stripe_checkout_failed", "Stripe checkout session creation failed");
        }
        checkoutUrl = String(stripeBody.url);
        externalSessionId = String(stripeBody.id || "");
      } else {
        const shopBase = String((env && env.AIONYN_SHOP_CHECKOUT_ORIGIN) || "https://shop.aitherium.com").replace(/\/+$/, "");
        const qs = new URLSearchParams({
          workspace: project.slug,
          app: app.slug,
          checkout_id: checkoutId,
          amount_cents: String(priceCents),
          currency,
          interval: billingInterval,
          creator_share_pct: String(split.creator_share_pct),
          login: normLogin,
          return_url: successUrl
        });
        checkoutUrl = `${shopBase}/checkout/workspace-app?${qs.toString()}`;
      }

      // Strictly pending until verified payment/HMAC webhook or owner comp — NEVER fakes a paid grant.
      await dbRun(
        env,
        `INSERT INTO workspace_app_checkouts
          (id, project_id, app_slug, user_id, member_login, provider, status, price_cents, currency, billing_interval,
           creator_share_pct, creator_cents, platform_cents, checkout_url, external_session_id, created_at, updated_at)
         VALUES (?,?,?,?,?,?,'pending',?,?,?,?,?,?,?,?,?,?)`,
        checkoutId,
        project.id,
        app.slug,
        String(user.id || ""),
        normLogin,
        provider,
        priceCents,
        currency,
        billingInterval,
        split.creator_share_pct,
        split.creator_cents,
        split.platform_cents,
        checkoutUrl,
        externalSessionId,
        now,
        now
      );

      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: normLogin,
        action: "app.checkout.created",
        target: app.slug,
        detail: {
          checkout_id: checkoutId,
          provider,
          price_cents: priceCents,
          currency,
          billing_interval: billingInterval,
          creator_share_pct: split.creator_share_pct
        },
        newId,
        nowIso
      });

      return json({
        ok: true,
        checkout_id: checkoutId,
        status: "pending",
        entitlement_granted: false,
        provider,
        checkout_url: checkoutUrl,
        external_session_id: externalSessionId || null,
        workspace_slug: project.slug,
        app_slug: app.slug,
        app_name: app.name,
        auto_role_id: app.auto_role_id || null,
        price_cents: priceCents,
        price_usd: split.price_usd,
        currency,
        billing_interval: billingInterval,
        creator_share_pct: split.creator_share_pct,
        platform_fee_pct: split.platform_fee_pct,
        pricing: {
          price_cents: priceCents,
          price_usd: split.price_usd,
          currency,
          billing_interval: billingInterval,
          creator_share_pct: split.creator_share_pct,
          platform_fee_pct: split.platform_fee_pct,
          creator_cents: split.creator_cents,
          platform_cents: split.platform_cents
        }
      }, 201);
    }],

    ["GET", /^\/api\/workspaces\/([\w-]+)\/apps\/([\w.-]+)\/entitlements$/, async ({ env, user }, slug, appSlug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const rows = await dbAll(
        env,
        `SELECT * FROM workspace_app_entitlements WHERE project_id = ? AND lower(app_slug) = ? ORDER BY updated_at DESC LIMIT 200`,
        project.id,
        String(appSlug || "").toLowerCase()
      );
      return json({
        ok: true,
        workspace_slug: project.slug,
        app_slug: String(appSlug || "").toLowerCase(),
        entitlements: rows.map(formatEntitlementRow)
      });
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/apps\/([\w.-]+)\/entitlements$/, async ({ req, env, user }, slug, appSlug) => {
      const aitherSig = req.headers.get("x-aither-signature") || "";
      const stripeSig = req.headers.get("stripe-signature") || "";
      const hasWebhookHeader = Boolean(aitherSig || stripeSig);

      const rawBody = await req.text();
      if (rawBody.length > 64 * 1024) fail(413, "too_large", "Request body too large");

      let project;
      let isWebhookFulfillment = false;
      let actorId = "";
      let actorLogin = "";
      let defaultSource = "owner_grant";

      if (hasWebhookHeader) {
        if (aitherSig) {
          const secret = String(
            (env && (env.AITHER_IDENTITY_WEBHOOK_SECRET || env.AITHER_SHOP_WEBHOOK_SECRET || env.AITHER_DIRECTORY_SYNC_SECRET)) || ""
          ).trim();
          const verified = await verifyAitherHmacRequest({
            secret,
            timestampHeader: req.headers.get("x-aither-timestamp"),
            signatureHeader: aitherSig,
            rawBody
          });
          if (!verified.ok) fail(401, verified.error, verified.message);
          isWebhookFulfillment = true;
          actorLogin = "aither_identity_webhook";
          defaultSource = "paid_checkout";
        } else {
          const secret = String((env && env.STRIPE_WEBHOOK_SECRET) || "").trim();
          const verified = await verifyStripeWebhookSignature({
            secret,
            signatureHeader: stripeSig,
            rawBody
          });
          if (!verified.ok) fail(401, verified.error, verified.message);
          isWebhookFulfillment = true;
          actorLogin = "stripe_webhook";
          defaultSource = "stripe_webhook";
        }
        project = await loadProject(env, slug);
      } else {
        const ctx = await requireWorkspaceLead(env, slug, user);
        project = ctx.project;
        actorId = user.id;
        actorLogin = user.login || user.id;
      }

      await ensureBuiltinRoles(env, project.id, nowIso());
      const app = await dbOne(
        env,
        `SELECT * FROM project_apps WHERE project_id = ? AND (lower(slug) = ? OR id = ?) LIMIT 1`,
        project.id,
        String(appSlug || "").toLowerCase(),
        appSlug
      );
      if (!app) fail(404, "not_found", `App '${appSlug}' not found in workspace '${project.slug}'`);

      let body;
      try {
        body = JSON.parse(rawBody || "{}");
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not_object");
      } catch {
        fail(400, "bad_json", "Body must be a JSON object");
      }

      let targetLogin = "";
      let checkoutId = "";
      let externalRef = "";
      let priceCents = Math.max(0, Math.floor(Number(app.price_cents || 0) || 0));
      let currency = String(app.currency || "USD").toUpperCase();
      let billingInterval = VALID_BILLING_INTERVALS.has(app.billing_interval) ? app.billing_interval : "one_time";
      let expiresAt = null;
      let source = defaultSource;

      if (body.type === "checkout.session.completed" && body.data && body.data.object) {
        const obj = body.data.object;
        const meta = (obj.metadata && typeof obj.metadata === "object") ? obj.metadata : {};
        if (meta.workspace_slug && String(meta.workspace_slug).toLowerCase() !== project.slug.toLowerCase()) {
          fail(400, "workspace_mismatch", "Stripe metadata workspace_slug mismatch");
        }
        if (meta.app_slug && String(meta.app_slug).toLowerCase() !== app.slug.toLowerCase()) {
          fail(400, "app_mismatch", "Stripe metadata app_slug mismatch");
        }
        targetLogin = normalizeLogin(meta.member_login || meta.login || "");
        checkoutId = String(meta.checkout_id || "").trim();
        externalRef = String(obj.id || "").trim();
        if (Number.isFinite(Number(obj.amount_total)) && Number(obj.amount_total) >= 0) {
          priceCents = Math.floor(Number(obj.amount_total));
        }
        if (obj.currency && CURRENCY_RE.test(String(obj.currency).toUpperCase())) {
          currency = String(obj.currency).toUpperCase();
        }
      } else {
        targetLogin = normalizeLogin(body.login || body.subject || body.member_login || "");
        checkoutId = String(body.checkout_id || "").trim();
        externalRef = String(body.external_ref || body.payment_id || body.entitlement_id || checkoutId || "").trim().slice(0, 128);
        if (body.price_cents !== undefined && Number.isFinite(Number(body.price_cents)) && Number(body.price_cents) >= 0) {
          priceCents = Math.floor(Number(body.price_cents));
        }
        if (body.currency && CURRENCY_RE.test(String(body.currency).toUpperCase())) {
          currency = String(body.currency).toUpperCase();
        }
        if (body.billing_interval && VALID_BILLING_INTERVALS.has(String(body.billing_interval).toLowerCase())) {
          billingInterval = String(body.billing_interval).toLowerCase();
        }
        if (body.expires_at != null && String(body.expires_at).trim() !== "") {
          const parsedTs = Date.parse(String(body.expires_at));
          if (!Number.isFinite(parsedTs)) fail(400, "invalid_expires_at", "expires_at must be a valid ISO timestamp");
          expiresAt = new Date(parsedTs).toISOString();
        }
        if (body.source && VALID_ENTITLEMENT_SOURCES.has(String(body.source).toLowerCase())) {
          source = String(body.source).toLowerCase();
        }
      }

      if (!targetLogin) fail(400, "invalid_login", "login or subject is required");

      const targetUser = await resolveUserByLogin(env, targetLogin);
      const now = nowIso();
      const entId = newId("ent");

      await dbRun(
        env,
        `INSERT INTO workspace_app_entitlements
          (id, project_id, app_slug, user_id, member_login, status, source, price_cents, currency, billing_interval,
           creator_share_pct, external_ref, granted_by, expires_at, revoked_at, revoked_by, metadata_json, created_at, updated_at)
         VALUES (?,?,?,?,?,'active',?,?,?,?,?,?,?,?,NULL,'',?,?,?)
         ON CONFLICT(project_id, app_slug, member_login) DO UPDATE SET
           user_id = CASE WHEN excluded.user_id != '' THEN excluded.user_id ELSE workspace_app_entitlements.user_id END,
           status = 'active',
           source = excluded.source,
           price_cents = excluded.price_cents,
           currency = excluded.currency,
           billing_interval = excluded.billing_interval,
           external_ref = excluded.external_ref,
           granted_by = excluded.granted_by,
           expires_at = excluded.expires_at,
           revoked_at = NULL,
           revoked_by = '',
           metadata_json = excluded.metadata_json,
           updated_at = excluded.updated_at`,
        entId,
        project.id,
        app.slug,
        targetUser ? targetUser.id : String(body.user_id || ""),
        targetLogin,
        source,
        priceCents,
        currency,
        billingInterval,
        DEFAULT_CREATOR_SHARE_PCT,
        externalRef,
        actorLogin,
        expiresAt,
        JSON.stringify({ checkout_id: checkoutId || null, webhook: isWebhookFulfillment }),
        now,
        now
      );

      if (checkoutId) {
        await dbRun(
          env,
          `UPDATE workspace_app_checkouts SET status = 'completed', updated_at = ?
           WHERE id = ? AND project_id = ? AND lower(app_slug) = ?`,
          now,
          checkoutId,
          project.id,
          app.slug.toLowerCase()
        );
      }

      let autoAssignedRole = null;
      const autoRoleRef = String(app.auto_role_id || "").trim();
      if (autoRoleRef) {
        const autoRole = await findRoleInProject(env, project.id, autoRoleRef);
        if (autoRole && autoRole.slug !== "owner") {
          await dbRun(
            env,
            `INSERT INTO workspace_member_roles (id, project_id, user_id, member_login, role_id, source, granted_by, created_at)
             VALUES (?,?,?,?,?,?,?,?)
             ON CONFLICT(project_id, member_login, role_id) DO UPDATE SET
               user_id = CASE WHEN excluded.user_id != '' THEN excluded.user_id ELSE workspace_member_roles.user_id END`,
            newId("wmr"),
            project.id,
            targetUser ? targetUser.id : "",
            targetLogin,
            autoRole.id,
            isWebhookFulfillment ? "paid_checkout" : "manual",
            actorLogin,
            now
          );
          autoAssignedRole = autoRole.slug;
        }
      }

      const saved = await dbOne(
        env,
        "SELECT * FROM workspace_app_entitlements WHERE project_id = ? AND lower(app_slug) = ? AND lower(member_login) = ?",
        project.id,
        app.slug.toLowerCase(),
        targetLogin
      );

      await recordRbacAudit(env, {
        projectId: project.id,
        actorId,
        actorLogin,
        action: isWebhookFulfillment ? "app.entitlement.fulfilled" : "app.entitlement.granted",
        target: `${app.slug}:${targetLogin}`,
        detail: { source, price_cents: priceCents, auto_assigned_role: autoAssignedRole, external_ref: externalRef },
        newId,
        nowIso
      });

      return json({
        ok: true,
        entitlement: formatEntitlementRow(saved),
        auto_assigned_role: autoAssignedRole
      }, 201);
    }],

    ["DELETE", /^\/api\/workspaces\/([\w-]+)\/apps\/([\w.-]+)\/entitlements\/([\w.-]+)$/, async ({ env, user }, slug, appSlug, login) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const normTarget = normalizeLogin(login);
      const appSlugLower = String(appSlug || "").toLowerCase();
      const app = await dbOne(
        env,
        `SELECT * FROM project_apps WHERE project_id = ? AND (lower(slug) = ? OR id = ?) LIMIT 1`,
        project.id,
        appSlugLower,
        appSlug
      );
      if (!app) fail(404, "not_found", `App '${appSlug}' not found in workspace '${project.slug}'`);

      const now = nowIso();
      const existing = await dbOne(
        env,
        "SELECT * FROM workspace_app_entitlements WHERE project_id = ? AND lower(app_slug) = ? AND lower(member_login) = ?",
        project.id,
        app.slug.toLowerCase(),
        normTarget
      );
      if (existing) {
        await dbRun(
          env,
          `UPDATE workspace_app_entitlements
           SET status = 'revoked', revoked_at = ?, revoked_by = ?, updated_at = ?
           WHERE id = ? AND project_id = ?`,
          now,
          user.login || user.id,
          now,
          existing.id,
          project.id
        );
      } else {
        const targetUser = await resolveUserByLogin(env, normTarget);
        await dbRun(
          env,
          `INSERT INTO workspace_app_entitlements
            (id, project_id, app_slug, user_id, member_login, status, source, price_cents, currency, billing_interval,
             creator_share_pct, external_ref, granted_by, expires_at, revoked_at, revoked_by, metadata_json, created_at, updated_at)
           VALUES (?,?,?,?,?,'revoked','owner_grant',0,'USD','one_time',80,'',?,NULL,?,?,'{}',?,?)`,
          newId("ent"),
          project.id,
          app.slug,
          targetUser ? targetUser.id : "",
          normTarget,
          user.login || user.id,
          now,
          user.login || user.id,
          now,
          now
        );
      }

      let revokedAutoRole = null;
      const autoRoleRef = String(app.auto_role_id || "").trim();
      if (autoRoleRef) {
        const autoRole = await findRoleInProject(env, project.id, autoRoleRef);
        if (autoRole && autoRole.slug !== "owner") {
          const delRes = await dbRun(
            env,
            `DELETE FROM workspace_member_roles
             WHERE project_id = ? AND lower(member_login) = ? AND role_id = ? AND source = 'paid_checkout'`,
            project.id,
            normTarget,
            autoRole.id
          );
          if (delRes && delRes.meta && delRes.meta.changes > 0) {
            revokedAutoRole = autoRole.slug;
          }
        }
      }

      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "app.entitlement.revoked",
        target: `${app.slug}:${normTarget}`,
        detail: { revoked_auto_role: revokedAutoRole },
        newId,
        nowIso
      });

      return json({
        ok: true,
        revoked: true,
        workspace_slug: project.slug,
        app_slug: app.slug,
        login: normTarget,
        revoked_auto_role: revokedAutoRole
      });
    }],

    // =========================================================================
    // 5. Workspace Devices, Agents & Meshes Resource Onboarding + RBAC + Kill-Switch
    // =========================================================================
    ["GET", /^\/api\/workspaces\/([\w-]+)\/resources$/, async ({ env, user, url }, slug) => {
      const { project, membership } = await requireWorkspaceRead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const kindFilter = String(url.searchParams.get("kind") || "").trim().toLowerCase();
      if (kindFilter && !VALID_RESOURCE_KINDS.has(kindFilter)) {
        fail(400, "invalid_kind", "kind must be device, agent, or mesh");
      }
      const rows = kindFilter
        ? await dbAll(
            env,
            "SELECT * FROM workspace_resources WHERE project_id = ? AND kind = ? ORDER BY slug ASC LIMIT 200",
            project.id,
            kindFilter
          )
        : await dbAll(
            env,
            "SELECT * FROM workspace_resources WHERE project_id = ? ORDER BY kind ASC, slug ASC LIMIT 200",
            project.id
          );
      const canManage = isAdminOrLead(user, membership, project, env);
      const callerIsSiteAdmin = Boolean(user && isSiteAdmin && isSiteAdmin(user, env));
      const resources = [];
      for (const row of rows) {
        const formatted = formatResourceRow(row);
        const access = await evaluateResourceAccess(env, {
          project,
          resource: formatted,
          user,
          membership,
          isSiteAdmin: callerIsSiteAdmin
        });
        const { status: _st, ...accessSummary } = access;
        if (!access.allowed && !canManage) {
          formatted.metadata = {};
        }
        resources.push({ ...formatted, access: accessSummary });
      }
      return json({
        ok: true,
        workspace_slug: project.slug,
        project_id: project.id,
        can_manage: canManage,
        resources
      });
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/resources$/, async ({ req, env, user }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const body = await readJson(req);
      const kind = String(body.kind || "").trim().toLowerCase();
      if (!VALID_RESOURCE_KINDS.has(kind)) {
        fail(400, "invalid_kind", "kind must be device, agent, or mesh");
      }
      const name = str(body.name, 80, { min: 2, name: "name" });
      const resSlug = normalizeSlug(body.slug || (slugify ? slugify(name) : name));
      if (!resSlug || !SLUG_RE.test(resSlug)) {
        fail(400, "invalid_slug", "Resource slug must be lowercase alphanumeric with hyphens/underscores");
      }
      const dup = await dbOne(
        env,
        "SELECT id FROM workspace_resources WHERE project_id = ? AND kind = ? AND lower(slug) = ?",
        project.id,
        kind,
        resSlug
      );
      if (dup) fail(409, "resource_exists", `${kind}:${resSlug} already registered in this workspace`);

      const endpointCheck = validateResourceEndpointUrl(body.endpoint_url || "");
      if (!endpointCheck.ok) fail(400, "invalid_endpoint_url", endpointCheck.message);

      const accessMode = String(body.access_mode || "members").trim().toLowerCase();
      if (!VALID_RESOURCE_ACCESS_MODES.has(accessMode)) {
        fail(400, "invalid_access_mode", "access_mode must be members, roles, or paid");
      }
      const allowedRoles = cleanStringList(body.allowed_roles ?? body.allowed_roles_json ?? [], {
        maxItems: 32,
        maxLen: 80,
        lowercase: true
      });
      const requiredPerm = String(body.required_permission || "").trim().toLowerCase();
      if (requiredPerm && !VALID_RESOURCE_GRANT_ACTIONS.has(requiredPerm) && !PERM_RE.test(requiredPerm)) {
        fail(400, "invalid_permission", "required_permission must be view|connect|invoke|admin or namespace:action");
      }
      const refId = String(body.ref_id || "").trim().slice(0, 128);
      const killswitchActive = body.killswitch_active ? 1 : 0;
      const metadata = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
        ? body.metadata
        : {};
      const id = newId("wres");
      const now = nowIso();

      await dbRun(
        env,
        `INSERT INTO workspace_resources
          (id, project_id, kind, slug, name, ref_id, endpoint_url, access_mode, allowed_roles_json,
           required_permission, killswitch_active, metadata_json, registered_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        kind,
        resSlug,
        name,
        refId,
        endpointCheck.url,
        accessMode,
        JSON.stringify(allowedRoles),
        requiredPerm,
        killswitchActive,
        JSON.stringify(metadata),
        user.login || user.id,
        now,
        now
      );
      const saved = await dbOne(env, "SELECT * FROM workspace_resources WHERE id = ?", id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "resource.register",
        target: `${kind}:${resSlug}`,
        detail: { id, kind, ref_id: refId, access_mode: accessMode, allowed_roles: allowedRoles },
        newId,
        nowIso
      });
      return json({ ok: true, resource: formatResourceRow(saved) }, 201);
    }],

    ["PATCH", /^\/api\/workspaces\/([\w-]+)\/resources\/([\w.:-]+)$/, async ({ req, env, user }, slug, resId) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const existing = await findResourceInProject(env, project.id, resId);
      if (!existing) fail(404, "not_found", "Workspace resource not found");

      const body = await readJson(req);
      const sets = [];
      const args = [];
      if (body.name !== undefined) {
        sets.push("name = ?");
        args.push(str(body.name, 80, { min: 2, name: "name" }));
      }
      if (body.ref_id !== undefined) {
        sets.push("ref_id = ?");
        args.push(String(body.ref_id || "").trim().slice(0, 128));
      }
      if (body.endpoint_url !== undefined) {
        const chk = validateResourceEndpointUrl(body.endpoint_url);
        if (!chk.ok) fail(400, "invalid_endpoint_url", chk.message);
        sets.push("endpoint_url = ?");
        args.push(chk.url);
      }
      if (body.access_mode !== undefined) {
        const am = String(body.access_mode || "").trim().toLowerCase();
        if (!VALID_RESOURCE_ACCESS_MODES.has(am)) {
          fail(400, "invalid_access_mode", "access_mode must be members, roles, or paid");
        }
        sets.push("access_mode = ?");
        args.push(am);
      }
      if (body.allowed_roles !== undefined) {
        const ar = cleanStringList(body.allowed_roles, { maxItems: 32, maxLen: 80, lowercase: true });
        sets.push("allowed_roles_json = ?");
        args.push(JSON.stringify(ar));
      }
      if (body.required_permission !== undefined) {
        const rp = String(body.required_permission || "").trim().toLowerCase();
        if (rp && !VALID_RESOURCE_GRANT_ACTIONS.has(rp) && !PERM_RE.test(rp)) {
          fail(400, "invalid_permission", "required_permission must be view|connect|invoke|admin or namespace:action");
        }
        sets.push("required_permission = ?");
        args.push(rp);
      }
      if (body.killswitch_active !== undefined) {
        sets.push("killswitch_active = ?");
        args.push(body.killswitch_active ? 1 : 0);
      }
      if (body.metadata !== undefined && body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)) {
        sets.push("metadata_json = ?");
        args.push(JSON.stringify(body.metadata));
      }
      if (!sets.length) return json({ ok: true, resource: formatResourceRow(existing) });

      sets.push("updated_at = ?");
      args.push(nowIso(), existing.id, project.id);
      await dbRun(env, `UPDATE workspace_resources SET ${sets.join(", ")} WHERE id = ? AND project_id = ?`, ...args);
      const updated = await dbOne(env, "SELECT * FROM workspace_resources WHERE id = ? AND project_id = ?", existing.id, project.id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "resource.update",
        target: `${existing.kind}:${existing.slug}`,
        detail: { id: existing.id },
        newId,
        nowIso
      });
      return json({ ok: true, resource: formatResourceRow(updated) });
    }],

    ["DELETE", /^\/api\/workspaces\/([\w-]+)\/resources\/([\w.:-]+)$/, async ({ env, user }, slug, resId) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const existing = await findResourceInProject(env, project.id, resId);
      if (!existing) fail(404, "not_found", "Workspace resource not found");
      await dbRun(env, "DELETE FROM workspace_resources WHERE id = ? AND project_id = ?", existing.id, project.id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "resource.delete",
        target: `${existing.kind}:${existing.slug}`,
        detail: { id: existing.id },
        newId,
        nowIso
      });
      return json({ ok: true, deleted: existing.id, kind: existing.kind, slug: existing.slug });
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/resources\/([\w.:-]+)\/killswitch$/, async ({ req, env, user }, slug, resId) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const existing = await findResourceInProject(env, project.id, resId);
      if (!existing) fail(404, "not_found", "Workspace resource not found");

      let body = {};
      if ((req.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
        try { body = await readJson(req); } catch {}
      }
      const nextActive = typeof body.active === "boolean"
        ? (body.active ? 1 : 0)
        : (existing.killswitch_active ? 0 : 1);
      const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "";
      const now = nowIso();
      await dbRun(
        env,
        "UPDATE workspace_resources SET killswitch_active = ?, updated_at = ? WHERE id = ? AND project_id = ?",
        nextActive,
        now,
        existing.id,
        project.id
      );
      const updated = await dbOne(env, "SELECT * FROM workspace_resources WHERE id = ?", existing.id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "resource.killswitch",
        target: `${existing.kind}:${existing.slug}`,
        detail: { id: existing.id, killswitch_active: Boolean(nextActive), reason },
        newId,
        nowIso
      });
      return json({
        ok: true,
        killswitch_active: Boolean(nextActive),
        resource: formatResourceRow(updated)
      });
    }],

    ["GET", /^\/api\/workspaces\/([\w-]+)\/resources\/([\w.:-]+)\/access$/, async ({ env, user, url }, slug, resId) => {
      const project = await loadProject(env, slug);
      const membership = user ? await membershipOf(env, project.id, user.id) : null;
      if (!user) {
        return json({ ok: false, allowed: false, reason: "auth_required", workspace_slug: project.slug }, 401);
      }
      if (!can("read", { user, membership, project, env })) {
        fail(404, "not_found", "Workspace not found");
      }
      await ensureWorkspaceRbacTables(env);
      const existing = await findResourceInProject(env, project.id, resId);
      if (!existing) fail(404, "not_found", "Workspace resource not found");

      const requiredAction = String(url.searchParams.get("action") || "view").trim().toLowerCase();
      const result = await evaluateResourceAccess(env, {
        project,
        resource: formatResourceRow(existing),
        user,
        membership,
        isSiteAdmin: Boolean(user && isSiteAdmin && isSiteAdmin(user, env)),
        requiredAction
      });
      const { status, ...payload } = result;
      return json({ ok: result.allowed, ...payload }, status);
    }],

    // =========================================================================
    // 6. AitherDirectory & Aionyn HMAC-Signed Sync
    // =========================================================================
    ["GET", /^\/api\/workspaces\/([\w-]+)\/directory-sync$/, async ({ env, user }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      const snapshot = await buildDirectorySnapshot(env, project);
      return json(snapshot);
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/directory-sync$/, async ({ req, env }, slug) => {
      const rawBody = await req.text();
      if (rawBody.length > 256 * 1024) fail(413, "too_large", "Sync payload too large");

      const secret = String(
        (env && (env.AITHER_DIRECTORY_SYNC_SECRET || env.AITHER_IDENTITY_WEBHOOK_SECRET || env.OPENAW_DIRECTORY_SYNC_SECRET)) || ""
      ).trim();
      const verified = await verifyAitherHmacRequest({
        secret,
        timestampHeader: req.headers.get("x-aither-timestamp"),
        signatureHeader: req.headers.get("x-aither-signature"),
        rawBody
      });
      if (!verified.ok) fail(401, verified.error, verified.message);

      let body;
      try {
        body = JSON.parse(rawBody || "{}");
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("bad_json");
      } catch {
        fail(400, "bad_json", "Sync payload must be a JSON object");
      }

      const project = await loadProject(env, slug);
      if (body.workspace_slug && String(body.workspace_slug).trim().toLowerCase() !== project.slug.toLowerCase()) {
        fail(400, "workspace_slug_mismatch", "Payload workspace_slug does not match URL workspace");
      }

      await ensureBuiltinRoles(env, project.id, nowIso());
      const now = nowIso();
      const mode = String(body.mode || "snapshot").toLowerCase() === "delta" ? "delta" : "snapshot";
      let syncedRoles = 0;
      let syncedMemberRoles = 0;
      let syncedEntitlements = 0;
      let revokedEntitlements = 0;
      let syncedInviteRules = 0;
      let syncedResources = 0;

      // 6a. Sync roles
      if (Array.isArray(body.roles)) {
        for (const r of body.roles.slice(0, 100)) {
          if (!r || typeof r !== "object") continue;
          const roleSlug = normalizeSlug(r.slug || r.role_id || r.name || "");
          if (!roleSlug || !SLUG_RE.test(roleSlug)) continue;
          const roleName = String(r.name || roleSlug).trim().slice(0, 64) || roleSlug;
          const description = String(r.description || "").trim().slice(0, 280);
          const color = typeof r.color === "string" && HEX_COLOR_RE.test(r.color.trim()) ? r.color.trim() : "#6366f1";
          const priority = Number.isFinite(Number(r.priority)) ? Math.max(1, Math.min(100, Math.floor(Number(r.priority)))) : 50;
          const permissions = sanitizePermissions(r.permissions || []);
          const appGrants = sanitizeAppGrants(r.app_grants || {});
          const resGrants = sanitizeResourceGrants(r.resource_grants || {});
          const existing = await findRoleInProject(env, project.id, roleSlug);
          if (existing) {
            if (existing.slug === "owner" && !permissions.includes("roles:manage")) {
              permissions.push("roles:manage");
            }
            await dbRun(
              env,
              `UPDATE workspace_roles
               SET name = ?, description = ?, color = ?, permissions_json = ?, app_grants_json = ?, resource_grants_json = ?, updated_at = ?
               WHERE id = ? AND project_id = ?`,
              roleName,
              description,
              color,
              JSON.stringify(permissions),
              JSON.stringify(appGrants),
              JSON.stringify(resGrants),
              now,
              existing.id,
              project.id
            );
          } else {
            const roleId = `role_${project.id}_${roleSlug}`;
            await dbRun(
              env,
              `INSERT INTO workspace_roles
                (id, project_id, slug, name, description, color, is_builtin, priority, permissions_json, app_grants_json, resource_grants_json, created_by, created_at, updated_at)
               VALUES (?,?,?,?,?,?,0,?,?,?,?,'aither_directory',?,?)`,
              roleId,
              project.id,
              roleSlug,
              roleName,
              description,
              color,
              priority,
              JSON.stringify(permissions),
              JSON.stringify(appGrants),
              JSON.stringify(resGrants),
              now,
              now
            );
          }
          syncedRoles += 1;
        }
      }

      // 6b. Sync member_roles (replaces directory_sync bindings fail-closed in snapshot mode)
      if (Array.isArray(body.member_roles)) {
        if (mode === "snapshot") {
          await dbRun(
            env,
            "DELETE FROM workspace_member_roles WHERE project_id = ? AND source = 'directory_sync'",
            project.id
          );
        }
        for (const m of body.member_roles.slice(0, 500)) {
          if (!m || typeof m !== "object") continue;
          const login = normalizeLogin(m.login || m.subject || "");
          if (!login) continue;
          const targetUser = await resolveUserByLogin(env, login);
          const roleList = cleanStringList(m.roles || m.role_ids || [], { maxItems: 32, maxLen: 80 });
          if (mode === "delta") {
            await dbRun(
              env,
              "DELETE FROM workspace_member_roles WHERE project_id = ? AND lower(member_login) = ? AND source = 'directory_sync'",
              project.id,
              login
            );
          }
          for (const ref of roleList) {
            const role = await findRoleInProject(env, project.id, ref);
            if (!role) continue;
            await dbRun(
              env,
              `INSERT INTO workspace_member_roles (id, project_id, user_id, member_login, role_id, source, granted_by, created_at)
               VALUES (?,?,?,?,?,'directory_sync','aither_directory',?)
               ON CONFLICT(project_id, member_login, role_id) DO UPDATE SET
                 user_id = CASE WHEN excluded.user_id != '' THEN excluded.user_id ELSE workspace_member_roles.user_id END`,
              newId("wmr"),
              project.id,
              targetUser ? targetUser.id : "",
              login,
              role.id,
              now
            );
            syncedMemberRoles += 1;
          }
        }
      }

      // 6c. Sync entitlements
      if (Array.isArray(body.entitlements)) {
        const activeSnapshotKeys = new Set();
        for (const e of body.entitlements.slice(0, 500)) {
          if (!e || typeof e !== "object") continue;
          const login = normalizeLogin(e.login || e.subject || "");
          const appSlug = String(e.app_slug || "").trim().toLowerCase().slice(0, 64);
          if (!login || !appSlug) continue;
          const isRevoked = e.status === "revoked" || e.active === false;
          const targetUser = await resolveUserByLogin(env, login);
          const entSource = VALID_ENTITLEMENT_SOURCES.has(String(e.source || "").toLowerCase())
            ? String(e.source).toLowerCase()
            : "directory_sync";
          const priceCents = Math.max(0, Math.floor(Number(e.price_cents || 0) || 0));
          const currency = CURRENCY_RE.test(String(e.currency || "USD").toUpperCase())
            ? String(e.currency).toUpperCase()
            : "USD";
          const billingInterval = VALID_BILLING_INTERVALS.has(e.billing_interval) ? e.billing_interval : "one_time";
          const externalRef = String(e.external_ref || e.entitlement_id || "").slice(0, 128);
          let expiresAt = null;
          if (e.expires_at != null && String(e.expires_at).trim() !== "") {
            const p = Date.parse(String(e.expires_at));
            if (Number.isFinite(p)) expiresAt = new Date(p).toISOString();
          }

          if (isRevoked) {
            await dbRun(
              env,
              `INSERT INTO workspace_app_entitlements
                (id, project_id, app_slug, user_id, member_login, status, source, price_cents, currency, billing_interval,
                 creator_share_pct, external_ref, granted_by, expires_at, revoked_at, revoked_by, metadata_json, created_at, updated_at)
               VALUES (?,?,?,?,?,'revoked',?,?,?,?,80,?,'aither_directory',?,?,'aither_directory','{}',?,?)
               ON CONFLICT(project_id, app_slug, member_login) DO UPDATE SET
                 status = 'revoked', revoked_at = excluded.revoked_at, revoked_by = 'aither_directory', updated_at = excluded.updated_at`,
              newId("ent"),
              project.id,
              appSlug,
              targetUser ? targetUser.id : "",
              login,
              entSource,
              priceCents,
              currency,
              billingInterval,
              externalRef,
              expiresAt,
              now,
              now,
              now
            );
            revokedEntitlements += 1;
          } else {
            activeSnapshotKeys.add(`${appSlug}::${login}`);
            await dbRun(
              env,
              `INSERT INTO workspace_app_entitlements
                (id, project_id, app_slug, user_id, member_login, status, source, price_cents, currency, billing_interval,
                 creator_share_pct, external_ref, granted_by, expires_at, revoked_at, revoked_by, metadata_json, created_at, updated_at)
               VALUES (?,?,?,?,?,'active',?,?,?,?,80,?,'aither_directory',?,NULL,'','{"synced":true}',?,?)
               ON CONFLICT(project_id, app_slug, member_login) DO UPDATE SET
                 user_id = CASE WHEN excluded.user_id != '' THEN excluded.user_id ELSE workspace_app_entitlements.user_id END,
                 status = 'active',
                 source = excluded.source,
                 price_cents = excluded.price_cents,
                 currency = excluded.currency,
                 billing_interval = excluded.billing_interval,
                 external_ref = excluded.external_ref,
                 expires_at = excluded.expires_at,
                 revoked_at = NULL,
                 revoked_by = '',
                 updated_at = excluded.updated_at`,
              newId("ent"),
              project.id,
              appSlug,
              targetUser ? targetUser.id : "",
              login,
              entSource,
              priceCents,
              currency,
              billingInterval,
              externalRef,
              expiresAt,
              now,
              now
            );
            syncedEntitlements += 1;
          }
        }

        if (mode === "snapshot") {
          const existingDirEnts = await dbAll(
            env,
            "SELECT id, app_slug, member_login FROM workspace_app_entitlements WHERE project_id = ? AND source = 'directory_sync' AND status = 'active'",
            project.id
          );
          for (const row of existingDirEnts) {
            const key = `${String(row.app_slug).toLowerCase()}::${normalizeLogin(row.member_login)}`;
            if (!activeSnapshotKeys.has(key)) {
              await dbRun(
                env,
                "UPDATE workspace_app_entitlements SET status = 'revoked', revoked_at = ?, revoked_by = 'aither_directory', updated_at = ? WHERE id = ?",
                now,
                now,
                row.id
              );
              revokedEntitlements += 1;
            }
          }
        }
      }

      // 6d. Sync workspace_resources (SSRF-validated endpoint_url!)
      if (Array.isArray(body.resources)) {
        for (const res of body.resources.slice(0, 100)) {
          if (!res || typeof res !== "object") continue;
          const kind = String(res.kind || "").trim().toLowerCase();
          if (!VALID_RESOURCE_KINDS.has(kind)) continue;
          const resSlug = normalizeSlug(res.slug || res.name || "");
          if (!resSlug || !SLUG_RE.test(resSlug)) continue;
          const epChk = validateResourceEndpointUrl(res.endpoint_url || "");
          if (!epChk.ok) continue;
          const am = VALID_RESOURCE_ACCESS_MODES.has(String(res.access_mode || "").toLowerCase())
            ? String(res.access_mode).toLowerCase()
            : "members";
          const ar = cleanStringList(res.allowed_roles || [], { maxItems: 32, maxLen: 80, lowercase: true });
          const rp = String(res.required_permission || "").trim().toLowerCase();
          const cleanRp = rp && (VALID_RESOURCE_GRANT_ACTIONS.has(rp) || PERM_RE.test(rp)) ? rp : "";
          const ks = res.killswitch_active ? 1 : 0;
          const meta = res.metadata && typeof res.metadata === "object" && !Array.isArray(res.metadata) ? res.metadata : {};
          let resRowId = String(res.id || newId("wres")).slice(0, 80);
          const existingResById = await dbOne(env, "SELECT project_id FROM workspace_resources WHERE id = ? LIMIT 1", resRowId);
          if (existingResById && existingResById.project_id !== project.id) {
            resRowId = newId("wres");
          }
          await dbRun(
            env,
            `INSERT INTO workspace_resources
              (id, project_id, kind, slug, name, ref_id, endpoint_url, access_mode, allowed_roles_json,
               required_permission, killswitch_active, metadata_json, registered_by, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'aither_directory',?,?)
             ON CONFLICT(project_id, kind, slug) DO UPDATE SET
               name = excluded.name,
               ref_id = excluded.ref_id,
               endpoint_url = excluded.endpoint_url,
               access_mode = excluded.access_mode,
               allowed_roles_json = excluded.allowed_roles_json,
               required_permission = excluded.required_permission,
               killswitch_active = excluded.killswitch_active,
               metadata_json = excluded.metadata_json,
               updated_at = excluded.updated_at`,
            resRowId,
            project.id,
            kind,
            resSlug,
            String(res.name || resSlug).trim().slice(0, 80) || resSlug,
            String(res.ref_id || "").trim().slice(0, 128),
            epChk.url,
            am,
            JSON.stringify(ar),
            cleanRp,
            ks,
            JSON.stringify(meta),
            now,
            now
          );
          syncedResources += 1;
        }
      }

      // 6e. Optional invite_rules sync from AitherDirectory (cross-workspace PK guarded!)
      if (Array.isArray(body.invite_rules)) {
        for (const ir of body.invite_rules.slice(0, 50)) {
          if (!ir || typeof ir !== "object") continue;
          const kind = String(ir.trigger_kind || "").toLowerCase();
          if (!VALID_TRIGGER_KINDS.has(kind)) continue;
          const mv = kind === "any_join" ? "*" : String(ir.match_value || "").trim().slice(0, 160);
          if (!mv) continue;
          const ruleId = String(ir.id || newId("irule")).slice(0, 80);
          const existingRuleById = await dbOne(env, "SELECT project_id FROM workspace_invite_rules WHERE id = ? LIMIT 1", ruleId);
          if (existingRuleById && existingRuleById.project_id !== project.id) {
            continue;
          }
          const roleIds = [];
          for (const ref of cleanStringList(ir.assign_role_ids || [], { maxItems: 16, maxLen: 80 })) {
            const role = await findRoleInProject(env, project.id, ref);
            if (role && role.slug !== "owner") roleIds.push(role.id);
          }
          const appSlugs = cleanStringList(ir.grant_app_slugs || [], { maxItems: 32, maxLen: 64, lowercase: true });
          await dbRun(
            env,
            `INSERT INTO workspace_invite_rules
              (id, project_id, name, trigger_kind, match_value, assign_role_ids_json, grant_app_slugs_json, enabled, created_by, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?, 'aither_directory', ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               trigger_kind = excluded.trigger_kind,
               match_value = excluded.match_value,
               assign_role_ids_json = excluded.assign_role_ids_json,
               grant_app_slugs_json = excluded.grant_app_slugs_json,
               enabled = excluded.enabled,
               updated_at = excluded.updated_at
             WHERE workspace_invite_rules.project_id = excluded.project_id`,
            ruleId,
            project.id,
            String(ir.name || `${kind}:${mv}`).slice(0, 80),
            kind,
            mv,
            JSON.stringify(roleIds),
            JSON.stringify(appSlugs),
            ir.enabled === false ? 0 : 1,
            now,
            now
          );
          syncedInviteRules += 1;
        }
      }

      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: "",
        actorLogin: "aither_directory",
        action: "directory.sync",
        target: project.slug,
        detail: {
          mode,
          roles: syncedRoles,
          member_roles: syncedMemberRoles,
          entitlements: syncedEntitlements,
          revoked_entitlements: revokedEntitlements,
          resources: syncedResources,
          invite_rules: syncedInviteRules
        },
        newId,
        nowIso
      });

      return json({
        ok: true,
        workspace_slug: project.slug,
        mode,
        synced: {
          roles: syncedRoles,
          member_roles: syncedMemberRoles,
          entitlements: syncedEntitlements,
          revoked_entitlements: revokedEntitlements,
          resources: syncedResources,
          invite_rules: syncedInviteRules
        }
      });
    }],

    // =========================================================================
    // 7. RBAC Audit Log, Freeze External Access, Access-Matrix Simulator & Seeder
    // =========================================================================
    ["GET", /^\/api\/workspaces\/([\w-]+)\/rbac-audit$/, async ({ env, user }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const rows = await dbAll(
        env,
        "SELECT * FROM workspace_rbac_audit WHERE project_id = ? ORDER BY created_at DESC LIMIT 100",
        project.id
      );
      const secState = await getWorkspaceSecurityState(env, project.id);
      return json({
        ok: true,
        workspace_slug: project.slug,
        external_frozen: secState.external_frozen,
        freeze_reason: secState.reason,
        freeze_updated_by: secState.updated_by,
        freeze_updated_at: secState.updated_at,
        events: rows.map((r) => ({
          id: r.id,
          actor_id: r.actor_id,
          actor_login: r.actor_login,
          action: r.action,
          target: r.target,
          detail: parseJsonSafe(r.detail_json, {}),
          created_at: r.created_at
        }))
      });
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/freeze-external$/, async ({ req, env, user }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureWorkspaceRbacTables(env);
      const current = await getWorkspaceSecurityState(env, project.id);
      let body = {};
      if ((req.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
        try { body = await readJson(req); } catch {}
      }
      const nextFrozen = typeof body.frozen === "boolean"
        ? body.frozen
        : (typeof body.external_frozen === "boolean" ? body.external_frozen : !current.external_frozen);
      const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 240) : "";
      const now = nowIso();
      const actor = user.login || user.id;

      await dbRun(
        env,
        `INSERT INTO workspace_security_state (project_id, external_frozen, reason, updated_by, updated_at)
         VALUES (?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           external_frozen = excluded.external_frozen,
           reason = excluded.reason,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        nextFrozen ? 1 : 0,
        reason,
        actor,
        now
      );

      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: actor,
        action: "workspace.freeze_external",
        target: project.slug,
        detail: { external_frozen: nextFrozen, reason },
        newId,
        nowIso: () => now
      });

      return json({
        ok: true,
        workspace_slug: project.slug,
        external_frozen: nextFrozen,
        reason,
        updated_by: actor,
        updated_at: now
      });
    }],

    ["GET", /^\/api\/workspaces\/([\w-]+)\/access-matrix$/, async ({ env, user, url }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      const secState = await getWorkspaceSecurityState(env, project.id);

      const asRoleParam = String(url.searchParams.get("as_role") || "").trim();
      const asLoginParam = normalizeLogin(url.searchParams.get("as_login") || "");

      let mode = "member";
      let subjectLabel = "";
      let simUser = null;
      let simMembership = null;
      let simSiteAdmin = false;
      let effectiveOverride = null;
      let skipEntitlementLookup = false;
      let resolvedRoleSlug = null;
      let resolvedLogin = null;

      if (asRoleParam) {
        const roleRow = await findRoleInProject(env, project.id, asRoleParam);
        if (!roleRow) fail(404, "role_not_found", `Role '${asRoleParam}' not found in workspace '${project.slug}'`);
        const roleObj = formatRoleRow(roleRow);
        mode = "role";
        resolvedRoleSlug = roleObj.slug;
        subjectLabel = `Role: ${roleObj.name} (${roleObj.slug})`;
        skipEntitlementLookup = true;

        if (roleObj.slug === "owner") {
          simMembership = { project_id: project.id, user_id: "__sim__", role: "owner", banned_at: null };
        } else if (roleObj.slug === "admin") {
          simMembership = { project_id: project.id, user_id: "__sim__", role: "lead", banned_at: null };
        } else if (roleObj.slug === "guest") {
          simMembership = null;
        } else {
          simMembership = { project_id: project.id, user_id: "__sim__", role: "member", banned_at: null };
        }
        simUser = { id: "", login: `__sim_role_${roleObj.slug}`, banned_at: null };

        // Build clean synthetic effective RBAC for this exact role
        const effRoleSlugs = new Set([roleObj.slug]);
        const effRoleIds = new Set([roleObj.id]);
        const effPerms = new Set(roleObj.permissions || []);
        const effAppMap = new Map();
        const effResMap = new Map();
        const addGrants = (mapObj, grantsObj) => {
          for (const [k, acts] of Object.entries(grantsObj || {})) {
            if (!mapObj.has(k)) mapObj.set(k, new Set());
            const b = mapObj.get(k);
            for (const a of expandAppGrantActions(acts)) b.add(a);
          }
        };
        addGrants(effAppMap, roleObj.app_grants);
        addGrants(effResMap, roleObj.resource_grants);
        for (const [k, acts] of Object.entries(roleObj.app_grants || {})) {
          if (RESOURCE_GRANT_KEY_RE.test(k)) {
            if (!effResMap.has(k)) effResMap.set(k, new Set());
            for (const a of expandAppGrantActions(acts)) effResMap.get(k).add(a);
          }
        }
        const effective_app_grants = {};
        for (const [k, s] of effAppMap.entries()) effective_app_grants[k] = Array.from(s);
        const effective_resource_grants = {};
        for (const [k, s] of effResMap.entries()) {
          effective_resource_grants[k] = Array.from(s).filter((a) => VALID_RESOURCE_GRANT_ACTIONS.has(a));
        }
        effectiveOverride = {
          login: simUser.login,
          user_id: "",
          base_role: simMembership ? simMembership.role : null,
          assigned_roles: [roleObj],
          aionyn_claim_roles: [],
          aionyn_app_entitlements: [],
          aionyn_resource_grants: {},
          aionyn_groups: [],
          aionyn_email: "",
          effective_role_slugs: Array.from(effRoleSlugs),
          effective_role_ids: Array.from(effRoleIds),
          effective_permissions: Array.from(effPerms).sort(),
          effective_app_grants,
          effective_resource_grants
        };
      } else {
        resolvedLogin = asLoginParam || normalizeLogin(user.login);
        mode = "member";
        subjectLabel = `Member: @${resolvedLogin}`;
        const targetUser = resolvedLogin === normalizeLogin(user.login)
          ? user
          : await resolveUserByLogin(env, resolvedLogin);
        simUser = targetUser || { id: "", login: resolvedLogin, banned_at: null };
        simMembership = targetUser ? await membershipOf(env, project.id, targetUser.id) : null;
        simSiteAdmin = Boolean(targetUser && isSiteAdmin && isSiteAdmin(targetUser, env));
        effectiveOverride = await resolveEffectiveMemberRbac(env, {
          project,
          user: simUser,
          targetLogin: resolvedLogin,
          targetUserId: simUser.id || "",
          membership: simMembership,
          isSiteAdmin: simSiteAdmin
        });
      }

      const appRows = await dbAll(
        env,
        "SELECT * FROM project_apps WHERE project_id = ? AND scope IN ('world','project') ORDER BY pinned DESC, position ASC, created_at ASC LIMIT 200",
        project.id
      );
      const apps = [];
      for (const a of appRows) {
        const ev = await evaluateAppAccess(env, {
          project,
          app: a,
          user: simUser,
          membership: simMembership,
          isSiteAdmin: simSiteAdmin,
          securityState: secState,
          effectiveOverride,
          skipEntitlementLookup
        });
        apps.push({
          id: a.id,
          slug: a.slug,
          name: a.name,
          kind: a.kind || "app",
          access_mode: ev.access_mode,
          price_cents: ev.price_cents,
          currency: ev.currency,
          billing_interval: ev.billing_interval,
          allowed: ev.allowed,
          reason: ev.reason
        });
      }

      const resRows = await dbAll(
        env,
        "SELECT * FROM workspace_resources WHERE project_id = ? ORDER BY kind ASC, slug ASC LIMIT 200",
        project.id
      );
      const resources = [];
      for (const r of resRows) {
        const formatted = formatResourceRow(r);
        const ev = await evaluateResourceAccess(env, {
          project,
          resource: formatted,
          user: simUser,
          membership: simMembership,
          isSiteAdmin: simSiteAdmin,
          securityState: secState,
          effectiveOverride,
          skipEntitlementLookup
        });
        resources.push({
          id: formatted.id,
          kind: formatted.kind,
          slug: formatted.slug,
          resource_key: formatted.resource_key,
          name: formatted.name,
          access_mode: formatted.access_mode,
          killswitch_active: formatted.killswitch_active,
          allowed: ev.allowed,
          reason: ev.reason
        });
      }

      return json({
        ok: true,
        workspace_slug: project.slug,
        subject_label: subjectLabel,
        mode,
        as_role: resolvedRoleSlug,
        as_login: resolvedLogin,
        external_frozen: secState.external_frozen,
        freeze_reason: secState.reason,
        effective_role_slugs: effectiveOverride.effective_role_slugs,
        effective_permissions: effectiveOverride.effective_permissions,
        apps,
        resources
      });
    }],

    ["POST", /^\/api\/workspaces\/([\w-]+)\/seed-aitherium$/, async ({ env, user }, slug) => {
      const { project } = await requireWorkspaceLead(env, slug, user);
      await ensureBuiltinRoles(env, project.id, nowIso());
      if (typeof seedAitheriumWorkspace !== "function") {
        fail(501, "seeder_not_wired", "Aitherium dogfood catalog seeder is not wired in this build");
      }
      const seeded = await seedAitheriumWorkspace(env.DB, project.id);
      await recordRbacAudit(env, {
        projectId: project.id,
        actorId: user.id,
        actorLogin: user.login,
        action: "workspace.seed_aitherium",
        target: project.slug,
        detail: seeded && typeof seeded === "object" ? seeded : {},
        newId,
        nowIso
      });
      return json({
        ok: true,
        workspace_slug: project.slug,
        ...(seeded && typeof seeded === "object" ? seeded : {}),
        seeded
      });
    }]
  ];
}

export const WORKSPACE_RBAC_OPENAPI_PATHS = Object.freeze({
  "/api/workspaces/{slug}/roles": {
    get: { summary: "List custom & built-in workspace RBAC roles" },
    post: { summary: "Create custom workspace RBAC role (leads/owners)" }
  },
  "/api/workspaces/{slug}/roles/{roleId}": {
    patch: { summary: "Update workspace RBAC role permissions, app & resource grants (leads/owners)" },
    delete: { summary: "Delete custom workspace RBAC role (built-ins protected)" }
  },
  "/api/workspaces/{slug}/members/{login}/roles": {
    get: { summary: "Resolve effective member roles & permissions across D1 and Aionyn claims" },
    put: { summary: "Assign workspace roles to a member (leads/owners)" },
    delete: { summary: "Remove workspace role(s) from a member (leads/owners)" }
  },
  "/api/workspaces/{slug}/invite-rules": {
    get: { summary: "List workspace invite auto-role automation rules (leads/owners)" },
    post: { summary: "Create invite auto-role automation rule (leads/owners)" }
  },
  "/api/workspaces/{slug}/invite-rules/{ruleId}": {
    delete: { summary: "Delete invite auto-role automation rule (leads/owners)" }
  },
  "/api/workspaces/{slug}/apps/{appSlug}/access": {
    get: { summary: "Fail-closed per-app RBAC & paid entitlement access evaluator" }
  },
  "/api/workspaces/{slug}/apps/{appSlug}/checkout": {
    post: { summary: "Create honest Stripe or Aionyn Wallet/Shop checkout session (80/20 creator split)" }
  },
  "/api/workspaces/{slug}/apps/{appSlug}/entitlements": {
    get: { summary: "List entitlements for a workspace app (leads/owners)" },
    post: { summary: "Grant comp entitlement (leads/owners) or fulfill via HMAC-signed webhook" }
  },
  "/api/workspaces/{slug}/apps/{appSlug}/entitlements/{login}": {
    delete: { summary: "Immediately revoke a member's app entitlement and checkout auto-role" }
  },
  "/api/workspaces/{slug}/resources": {
    get: { summary: "List registered workspace devices, agents, and meshes" },
    post: { summary: "Register a device, agent, or mesh plane into workspace RBAC (leads/owners)" }
  },
  "/api/workspaces/{slug}/resources/{id}": {
    patch: { summary: "Update workspace device/agent/mesh RBAC settings (leads/owners)" },
    delete: { summary: "Remove a registered device/agent/mesh from workspace (leads/owners)" }
  },
  "/api/workspaces/{slug}/resources/{id}/killswitch": {
    post: { summary: "Instant fail-closed kill-switch toggle for workspace device/agent/mesh" }
  },
  "/api/workspaces/{slug}/resources/{id}/access": {
    get: { summary: "Fail-closed RBAC & kill-switch evaluator for workspace device/agent/mesh" }
  },
  "/api/workspaces/{slug}/directory-sync": {
    get: { summary: "Export canonical workspace RBAC & resources directory payload (leads/owners)" },
    post: { summary: "HMAC-signed snapshot/delta sync from AitherDirectory / AitherIdentity" }
  },
  "/api/workspaces/{slug}/rbac-audit": {
    get: { summary: "Inspect immutable workspace RBAC, resource & invite automation audit log (leads/owners)" }
  },
  "/api/workspaces/{slug}/freeze-external": {
    post: { summary: "Emergency toggle freezing external/non-admin workspace app and resource access (leads/owners)" }
  },
  "/api/workspaces/{slug}/access-matrix": {
    get: { summary: "Simulate effective app & resource access matrix for a role or member (leads/owners)" }
  }
});

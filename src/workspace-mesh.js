// src/workspace-mesh.js — openAW.org Granular Mesh Device RBAC, Fail-Closed Headscale ACL Compiler & Share Links
// Enables device owners to enroll mesh nodes (e.g. desktop + laptop), grant strict per-device & per-capability
// access (SSH, Remote Desktop/Wayland, Local GPU LLM, Console, Agent, Private RAID), mint 1-click share links
// (/mesh/join/:token), revoke in 1 click, and optionally bridge directly to a live Headscale control plane.

const DEFAULT_HEADSCALE_SERVER = "https://hs.aitherium.com";

const MESH_CAPABILITIES = Object.freeze([
  {
    id: "awbeam",
    label: "awbeam Sovereign Remote Desktop",
    summary: "4K Wayland / NVENC streaming via awbeam + :9449 CPU Rescue fallback (Apache-2.0 control plane).",
    ports: ["47984-48010", "5900", "9449"],
    default_on: true
  },
  {
    id: "awtunnel",
    label: "awtunnel & AitherTunnel",
    summary: "Zero-exposure WireGuard peer tunnels (awtunnel mesh connect) & scoped a30.link / a30.run AitherTunnel.",
    ports: ["22", "8199", "9443"],
    default_on: true
  },
  {
    id: "remote_desktop",
    label: "Remote Desktop (WayVNC / Sunshine)",
    summary: "Low-latency 4K WayVNC & Sunshine/Moonlight streaming so the desktop feels local.",
    ports: ["5900", "47984-48010"],
    default_on: false
  },
  {
    id: "local_llm",
    label: "Local GPU / LLM Inference",
    summary: "OpenAI-compatible local GPU server (e.g. Radeon 8065S 96 GB or RTX 5090) over WireGuard.",
    ports: ["8199", "8126", "8124"],
    default_on: true
  },
  {
    id: "ssh",
    label: "SSH & Remote IDE",
    summary: "Direct terminal, SFTP, and VS Code / Cursor Remote-SSH access.",
    ports: ["22"],
    default_on: true
  },
  {
    id: "console",
    label: "Device Console & Telemetry",
    summary: "Awnix Mission Control, GPU telemetry, and device health UI.",
    ports: ["9443", "9446"],
    default_on: false
  },
  {
    id: "agent",
    label: "Persistent Local Aither Agent",
    summary: "Local awsh-agent chat & tool bridge on port 10001.",
    ports: ["10001"],
    default_on: false
  },
  {
    id: "strata_raid",
    label: "Private Mesh File Sync & RAID",
    summary: "Encrypted cross-device file indexing & peer mirror between granted devices only.",
    ports: ["8138"],
    default_on: false
  },
  {
    id: "a2a",
    label: "Google A2A Agent Federation",
    summary: "Advertise and invoke Agent Cards via Google A2A protocol (/.well-known/agent.json + JSON-RPC) across trusted meshes.",
    ports: ["8790", "8182"],
    default_on: false
  }
]);

const CAPABILITY_MAP = Object.freeze(Object.fromEntries(MESH_CAPABILITIES.map((c) => [c.id, c])));
const VALID_DEVICE_CLASSES = new Set(["desktop", "laptop", "workstation", "server", "appliance", "phone"]);
const VALID_GRANT_ROLES = new Set(["user", "viewer", "operator"]);
const VALID_DEVICE_STATUSES = new Set(["online", "pending", "offline", "archived"]);
const VALID_PLANE_ROLES = new Set(["operator", "sovereign"]);
const VALID_PLANE_STATUSES = new Set(["active", "inactive", "archived"]);
const VALID_A2A_VISIBILITIES = new Set(["trust", "private", "public"]);
const VALID_A2A_STATUSES = new Set(["active", "paused", "archived"]);
const VALID_A2A_TASK_STATES = new Set(["submitted", "working", "input-required", "completed", "failed", "canceled"]);
const DEFAULT_TRUST_PORTS = Object.freeze(["22", "5900", "8199", "9443", "9449", "47984-48010"]);
const DEFAULT_OPERATOR_CIDR = "100.64.0.0/16";
const DEFAULT_OPERATOR_DNS = "aither.mesh";
const AWBEAM_SESSION_TTL_SEC = 15 * 60;
const ALLOWED_REMOTE_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.(?:a30\.link|aitherium\.com)$/;
const GRANT_ROLE_RANK = Object.freeze({ viewer: 1, user: 2, operator: 3 });

const meshTablesReady = new WeakSet();

async function ensureMeshTables(db) {
  if (!db || meshTablesReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS openaw_mesh_devices (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      hostname TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      mesh_ip TEXT NOT NULL DEFAULT '',
      headscale_node_id TEXT NOT NULL DEFAULT '',
      mesh_server TEXT NOT NULL DEFAULT '${DEFAULT_HEADSCALE_SERVER}',
      remote_url TEXT NOT NULL DEFAULT '',
      device_class TEXT NOT NULL DEFAULT 'desktop',
      hardware_summary TEXT NOT NULL DEFAULT '',
      tenant_tag TEXT NOT NULL DEFAULT '',
      capabilities_json TEXT NOT NULL DEFAULT '["remote_desktop","local_llm","ssh"]',
      status TEXT NOT NULL DEFAULT 'online',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(owner_user_id, hostname)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_devices_owner ON openaw_mesh_devices(owner_user_id, status, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS openaw_mesh_grants (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      grantee_login TEXT NOT NULL DEFAULT '',
      grantee_email TEXT NOT NULL DEFAULT '',
      acl_tag TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      device_ids_json TEXT NOT NULL DEFAULT '[]',
      capabilities_json TEXT NOT NULL DEFAULT '["remote_desktop","local_llm","ssh"]',
      custom_ports_json TEXT NOT NULL DEFAULT '[]',
      isolate_from_others INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_grants_owner ON openaw_mesh_grants(owner_user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_grants_grantee ON openaw_mesh_grants(grantee_login)`,
    `CREATE TABLE IF NOT EXISTS openaw_mesh_shares (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      token_prefix TEXT NOT NULL DEFAULT '',
      grant_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      max_uses INTEGER NOT NULL DEFAULT 3,
      use_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      revoked_at TEXT,
      accepted_by_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_shares_grant ON openaw_mesh_shares(grant_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_shares_owner ON openaw_mesh_shares(owner_user_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS openaw_mesh_planes (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      server_url TEXT NOT NULL,
      cidr TEXT NOT NULL,
      dns_domain TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'sovereign',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(owner_user_id, name)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_planes_owner ON openaw_mesh_planes(owner_user_id, status, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS openaw_mesh_trusts (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      source_plane_id TEXT NOT NULL,
      target_plane_id TEXT NOT NULL,
      direction TEXT NOT NULL DEFAULT 'one_way',
      allowed_ports_json TEXT NOT NULL DEFAULT '["22","5900","8199","9443","9449","47984-48010"]',
      killswitch_active INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_trusts_owner ON openaw_mesh_trusts(owner_user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_trusts_planes ON openaw_mesh_trusts(source_plane_id, target_plane_id)`,
    `CREATE TABLE IF NOT EXISTS openaw_mesh_a2a_agents (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '1.0.0',
      plane_id TEXT NOT NULL DEFAULT '',
      trust_id TEXT NOT NULL DEFAULT '',
      endpoint_url TEXT NOT NULL DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      capabilities_json TEXT NOT NULL DEFAULT '{"streaming":false,"pushNotifications":false,"stateTransitionHistory":true}',
      default_input_modes_json TEXT NOT NULL DEFAULT '["text/plain","application/json"]',
      default_output_modes_json TEXT NOT NULL DEFAULT '["text/plain","application/json"]',
      allowed_logins_json TEXT NOT NULL DEFAULT '[]',
      visibility TEXT NOT NULL DEFAULT 'trust',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(owner_user_id, slug)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_a2a_owner ON openaw_mesh_a2a_agents(owner_user_id, status, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_a2a_trust ON openaw_mesh_a2a_agents(trust_id, status)`,
    `CREATE TABLE IF NOT EXISTS openaw_mesh_a2a_tasks (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      agent_owner_user_id TEXT NOT NULL,
      trust_id TEXT NOT NULL DEFAULT '',
      caller_user_id TEXT NOT NULL,
      caller_login TEXT NOT NULL DEFAULT '',
      caller_agent_slug TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'submitted',
      messages_json TEXT NOT NULL DEFAULT '[]',
      artifacts_json TEXT NOT NULL DEFAULT '[]',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_a2a_tasks_agent ON openaw_mesh_a2a_tasks(agent_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_a2a_tasks_owner ON openaw_mesh_a2a_tasks(agent_owner_user_id, state, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_mesh_a2a_tasks_caller ON openaw_mesh_a2a_tasks(caller_user_id, updated_at DESC)`
  ];
  for (const sql of stmts) {
    await db.prepare(sql).run();
  }
  try {
    await db.prepare("ALTER TABLE openaw_mesh_devices ADD COLUMN remote_url TEXT NOT NULL DEFAULT ''").run();
  } catch {
    // Column already exists on migrated D1 tables
  }
  meshTablesReady.add(db);
}

function randomHex(bytes = 8) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(input) {
  const data = new TextEncoder().encode(String(input || ""));
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function parseJsonArray(raw, fallback = []) {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function escHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

function sanitizeHostname(raw) {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 63);
  return s;
}

function sanitizeSlugTag(raw, fallback = "guest") {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^tag:/, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `tag:${s || fallback}`;
}

function isValidIpv4(raw) {
  const s = String(raw || "").trim();
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return false;
  return m.slice(1).every((part) => {
    const n = Number(part);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
}

function isValidHttpsUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeRemoteUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  const host = String(u.hostname || "").toLowerCase().replace(/\.+$/, "");
  if (!host || !ALLOWED_REMOTE_HOST_RE.test(host)) return null;
  const cleanPath = String(u.pathname || "").replace(/\/+$/, "");
  if (cleanPath) return null;
  if (u.search || u.hash) return null;
  return `https://${host}`;
}

function base64UrlEncodeBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecodeBytes(str) {
  const clean = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  if (!clean || /[^A-Za-z0-9+/=]/.test(clean)) return null;
  const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
  try {
    const bin = atob(clean + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function constantTimeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256Raw(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(message)));
  return new Uint8Array(sig);
}

async function mintAwbeamSessionTicket(payload, signingKey) {
  const keyStr = String(signingKey || "").trim();
  if (!keyStr) throw new Error("AWBEAM_EDGE_SIGNING_KEY is required");
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const payloadB64 = base64UrlEncodeBytes(payloadBytes);
  const signingInput = `v1.${payloadB64}`;
  const sigBytes = await hmacSha256Raw(keyStr, signingInput);
  return `${signingInput}.${base64UrlEncodeBytes(sigBytes)}`;
}

async function verifyAwbeamSessionTicket(ticket, signingKey, nowSec = Math.floor(Date.now() / 1000)) {
  const keyStr = String(signingKey || "").trim();
  const raw = String(ticket || "").trim();
  if (!keyStr || !raw) return { ok: false, error: "missing_ticket_or_key" };
  const parts = raw.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { ok: false, error: "invalid_format" };
  const [, payloadB64, sigB64] = parts;
  const gotSig = base64UrlDecodeBytes(sigB64);
  if (!gotSig || gotSig.length !== 32) return { ok: false, error: "invalid_signature_encoding" };
  const expectedSig = await hmacSha256Raw(keyStr, `v1.${payloadB64}`);
  if (!constantTimeEqualBytes(gotSig, expectedSig)) return { ok: false, error: "invalid_signature" };
  const payloadBytes = base64UrlDecodeBytes(payloadB64);
  if (!payloadBytes) return { ok: false, error: "invalid_payload_encoding" };
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { ok: false, error: "invalid_payload_json" };
  }
  if (!payload || typeof payload !== "object") return { ok: false, error: "invalid_payload" };
  if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) <= nowSec) {
    return { ok: false, error: "expired", payload };
  }
  return { ok: true, payload };
}

function intToIpv4(num) {
  const n = num >>> 0;
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

function parseIpv4Cidr(raw) {
  const s = String(raw || "").trim();
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(s);
  if (!m) return null;
  const octets = m.slice(1, 5).map(Number);
  const prefix = Number(m[5]);
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null;
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > 32) return null;
  const ipInt = (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
  const mask = prefix === 32 ? 0xffffffff : ((0xffffffff << (32 - prefix)) >>> 0);
  const network = (ipInt & mask) >>> 0;
  const hostMask = (~mask) >>> 0;
  const broadcast = (network | hostMask) >>> 0;
  return {
    raw: s,
    ip: ipInt,
    network,
    broadcast,
    prefix,
    normalized: `${intToIpv4(network)}/${prefix}`
  };
}

function cidrsOverlap(cidrA, cidrB) {
  const a = typeof cidrA === "string" ? parseIpv4Cidr(cidrA) : cidrA;
  const b = typeof cidrB === "string" ? parseIpv4Cidr(cidrB) : cidrB;
  if (!a || !b) return false;
  return !(a.broadcast < b.network || b.broadcast < a.network);
}

function allocateNextSovereignCidr(existingCidrs = []) {
  const parsedExisting = existingCidrs
    .map((c) => parseIpv4Cidr(c))
    .filter(Boolean);
  const reservedOperator = parseIpv4Cidr(DEFAULT_OPERATOR_CIDR);
  // Allocate inside RFC 6598 CGNAT space 100.65.0.0/16 .. 100.127.0.0/16 first
  for (let second = 65; second <= 127; second++) {
    const candidate = `100.${second}.0.0/16`;
    const parsedCand = parseIpv4Cidr(candidate);
    if (reservedOperator && cidrsOverlap(parsedCand, reservedOperator)) continue;
    if (!parsedExisting.some((ex) => cidrsOverlap(parsedCand, ex))) {
      return candidate;
    }
  }
  // Fallback RFC 1918 10.160.0.0/16 .. 10.250.0.0/16
  for (let second = 160; second <= 250; second++) {
    const candidate = `10.${second}.0.0/16`;
    const parsedCand = parseIpv4Cidr(candidate);
    if (!parsedExisting.some((ex) => cidrsOverlap(parsedCand, ex))) {
      return candidate;
    }
  }
  return null;
}

function hostIpInCidr(cidrStr, hostOffset = 1) {
  const p = parseIpv4Cidr(cidrStr);
  if (!p) return "";
  const candidate = (p.network + Math.max(1, Number(hostOffset) || 1)) >>> 0;
  if (candidate >= p.broadcast && p.prefix < 31) return intToIpv4((p.network + 1) >>> 0);
  return intToIpv4(candidate);
}

function normalizeDnsDomain(raw) {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^\*\./, "")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 120);
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(s)) {
    return "";
  }
  return s;
}

function formatPlaneRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    owner_user_id: row.owner_user_id,
    owner_login: row.owner_login || "",
    name: row.name,
    server_url: row.server_url,
    cidr: row.cidr,
    dns_domain: row.dns_domain,
    role: row.role || "sovereign",
    status: row.status || "active",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatTrustRow(row, planesById = null) {
  if (!row) return null;
  const now = new Date().toISOString();
  const killswitchActive = Boolean(Number(row.killswitch_active || 0));
  const isExpired = Boolean(row.expires_at && row.expires_at <= now);
  const status = killswitchActive ? "killswitch_engaged" : isExpired ? "expired" : "active";
  const allowedPorts = parseJsonArray(row.allowed_ports_json, [...DEFAULT_TRUST_PORTS]);
  const out = {
    id: row.id,
    owner_user_id: row.owner_user_id,
    owner_login: row.owner_login || "",
    label: row.label || `${row.source_plane_id} -> ${row.target_plane_id}`,
    source_plane_id: row.source_plane_id,
    target_plane_id: row.target_plane_id,
    direction: row.direction || "one_way",
    allowed_ports: allowedPorts,
    killswitch_active: killswitchActive,
    status,
    expires_at: row.expires_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
  if (planesById) {
    out.source_plane = planesById.get(row.source_plane_id) || null;
    out.target_plane = planesById.get(row.target_plane_id) || null;
  }
  return out;
}

/**
 * Pure deterministic compiler for a Two-Sovereign-Mesh One-Way Trust bundle.
 * - Strictly enforces non-overlapping CIDRs (throws status=400 Error on overlap).
 * - Compiles stateful nftables forward-only rules (source -> target NEW/ESTABLISHED,
 *   target -> source NEW explicitly DROPPED; established/related return only).
 * - Compiles split-horizon DNS forwarder config (source resolves *.target.dns_domain;
 *   target has zero visibility into *.source.dns_domain).
 * - Emits customer-controlled 1-command kill-switch (`awnix-mesh-trust off`).
 */
function compileOneWayTrustBundle(sourcePlane, targetPlane, trust = {}) {
  if (!sourcePlane || !targetPlane) {
    const err = new Error("Both sourcePlane and targetPlane are required");
    err.status = 400;
    err.code = "planes_required";
    throw err;
  }
  if (sourcePlane.id && targetPlane.id && sourcePlane.id === targetPlane.id) {
    const err = new Error("Source and target control planes must be distinct");
    err.status = 400;
    err.code = "same_plane";
    throw err;
  }
  const srcCidr = parseIpv4Cidr(sourcePlane.cidr);
  const dstCidr = parseIpv4Cidr(targetPlane.cidr);
  if (!srcCidr || !dstCidr) {
    const err = new Error("Both control planes must have valid IPv4 CIDRs (e.g. 100.64.0.0/16)");
    err.status = 400;
    err.code = "invalid_cidr";
    throw err;
  }
  if (cidrsOverlap(srcCidr, dstCidr)) {
    const err = new Error(
      `CIDR overlap detected: source ${srcCidr.normalized} overlaps target ${dstCidr.normalized}. Sovereign planes must use non-overlapping CIDRs.`
    );
    err.status = 400;
    err.code = "cidr_overlap";
    throw err;
  }

  const rawPorts = Array.isArray(trust.allowed_ports)
    ? trust.allowed_ports
    : parseJsonArray(trust.allowed_ports_json, [...DEFAULT_TRUST_PORTS]);
  const normalizedPorts = normalizeCustomPorts(rawPorts);
  const allowedPorts = normalizedPorts.length ? normalizedPorts : [...DEFAULT_TRUST_PORTS];
  const killswitchActive = Boolean(Number(trust.killswitch_active || 0));
  const trustId = String(trust.id || "preview").trim();
  const label = String(trust.label || `${sourcePlane.name} -> ${targetPlane.name}`).trim();
  const nftPortSet = allowedPorts.join(", ");
  const bridgeDnsIp = hostIpInCidr(dstCidr.normalized, 1);

  const nftRules = killswitchActive
    ? [
        `#!/usr/sbin/nft -f`,
        `# AitherMesh Sovereign One-Way Trust — KILL-SWITCH ENGAGED (ALL CROSS-PLANE TRAFFIC BLOCKED)`,
        `# Trust: ${label} (${trustId})`,
        `# Source: ${sourcePlane.name} (${srcCidr.normalized}) -> Target: ${targetPlane.name} (${dstCidr.normalized})`,
        `table inet aither_one_way_trust {`,
        `  chain forward {`,
        `    type filter hook forward priority 0; policy accept;`,
        `    ip saddr ${srcCidr.normalized} ip daddr ${dstCidr.normalized} counter drop comment "killswitch-active-block-forward"`,
        `    ip saddr ${dstCidr.normalized} ip daddr ${srcCidr.normalized} counter drop comment "killswitch-active-block-reverse"`,
        `  }`,
        `}`
      ].join("\n")
    : [
        `#!/usr/sbin/nft -f`,
        `# AitherMesh Sovereign One-Way Trust — Fail-Closed Stateful Firewall`,
        `# Trust: ${label} (${trustId})`,
        `# Direction: ONE-WAY (${sourcePlane.name} ${srcCidr.normalized} -> ${targetPlane.name} ${dstCidr.normalized})`,
        `table inet aither_one_way_trust {`,
        `  chain forward {`,
        `    type filter hook forward priority 0; policy accept;`,
        `    # 1. Allow stateful return traffic strictly for source-initiated sessions`,
        `    ip saddr ${dstCidr.normalized} ip daddr ${srcCidr.normalized} ct state established,related counter accept comment "return-established-only"`,
        `    # 2. Allow forward NEW/ESTABLISHED from source plane -> target plane on scoped ports only`,
        `    ip saddr ${srcCidr.normalized} ip daddr ${dstCidr.normalized} ct state new,established,related meta l4proto { tcp, udp } th dport { ${nftPortSet} } counter accept comment "one-way-source-to-target"`,
        `    # 3. Explicitly DROP all reverse NEW connections (target plane -> source plane)`,
        `    ip saddr ${dstCidr.normalized} ip daddr ${srcCidr.normalized} ct state new log prefix "aither-trust-drop-reverse: " counter drop comment "drop-target-to-source-new"`,
        `    # 4. Fail-closed default drop for any unlisted cross-plane traffic`,
        `    ip saddr ${srcCidr.normalized} ip daddr ${dstCidr.normalized} counter drop comment "drop-unlisted-forward-ports"`,
        `    ip saddr ${dstCidr.normalized} ip daddr ${srcCidr.normalized} counter drop comment "drop-reverse-default"`,
        `  }`,
        `}`
      ].join("\n");

  const splitDnsSnippet = [
    `# Split-Horizon DNS for One-Way Trust (${sourcePlane.name} -> ${targetPlane.name})`,
    `# Apply ONLY on source control plane (${sourcePlane.server_url}):`,
    `dns:`,
    `  nameservers:`,
    `    split:`,
    `      ${targetPlane.dns_domain}:`,
    `        - ${bridgeDnsIp}`,
    `# Isolation guarantee on target sovereign plane (${targetPlane.server_url}):`,
    `# ZERO split-DNS entries for *.${sourcePlane.dns_domain} — target plane has zero visibility into source DNS.`
  ].join("\n");

  return {
    schema: "aither.mesh.one_way_trust/v1",
    direction: "one_way",
    fail_closed: true,
    killswitch_active: killswitchActive,
    trust_id: trustId,
    label,
    source_plane: {
      id: sourcePlane.id || "",
      name: sourcePlane.name,
      server_url: sourcePlane.server_url,
      cidr: srcCidr.normalized,
      dns_domain: sourcePlane.dns_domain,
      role: sourcePlane.role || "operator"
    },
    target_plane: {
      id: targetPlane.id || "",
      name: targetPlane.name,
      server_url: targetPlane.server_url,
      cidr: dstCidr.normalized,
      dns_domain: targetPlane.dns_domain,
      role: targetPlane.role || "sovereign"
    },
    allowed_ports: allowedPorts,
    cidr_check: {
      non_overlapping: true,
      source_cidr: srcCidr.normalized,
      target_cidr: dstCidr.normalized
    },
    nftables: nftRules,
    split_dns: {
      source_forward_domain: targetPlane.dns_domain,
      target_blocked_domain: sourcePlane.dns_domain,
      bridge_dns_ip: bridgeDnsIp,
      headscale_split_dns: { [targetPlane.dns_domain]: [bridgeDnsIp] },
      snippet: splitDnsSnippet
    },
    killswitch: {
      active: killswitchActive,
      command_off: "awnix-mesh-trust off",
      command_on: "awnix-mesh-trust on",
      command_status: "awnix-mesh-trust status",
      scoped_command_off: `awnix-mesh-trust off --trust-id ${trustId}`
    },
    expires_at: trust.expires_at || null
  };
}

function normalizeCapabilities(rawList, fallback = ["remote_desktop", "local_llm", "ssh"]) {
  if (!Array.isArray(rawList)) return [...fallback];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    const key = String(item || "").trim().toLowerCase();
    if (CAPABILITY_MAP[key] && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

function normalizeCustomPorts(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    const s = String(item || "").trim();
    if (!s) continue;
    const single = /^(\d{1,5})$/.exec(s);
    if (single) {
      const p = Number(single[1]);
      if (p >= 1 && p <= 65535 && !seen.has(String(p))) {
        seen.add(String(p));
        out.push(String(p));
      }
      continue;
    }
    const range = /^(\d{1,5})-(\d{1,5})$/.exec(s);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (a >= 1 && b <= 65535 && a < b) {
        const norm = `${a}-${b}`;
        if (!seen.has(norm)) {
          seen.add(norm);
          out.push(norm);
        }
      }
    }
  }
  return out.slice(0, 12);
}

function collectGrantPorts(capabilities, customPorts = []) {
  const ports = [];
  const seen = new Set();
  for (const capId of capabilities) {
    const cap = CAPABILITY_MAP[capId];
    if (!cap) continue;
    for (const p of cap.ports) {
      if (!seen.has(p)) {
        seen.add(p);
        ports.push(p);
      }
    }
  }
  for (const p of customPorts) {
    if (!seen.has(p)) {
      seen.add(p);
      ports.push(p);
    }
  }
  return ports;
}

function formatDeviceRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    owner_user_id: row.owner_user_id,
    owner_login: row.owner_login,
    hostname: row.hostname,
    display_name: row.display_name || row.hostname,
    mesh_ip: row.mesh_ip || "",
    headscale_node_id: row.headscale_node_id || "",
    mesh_server: row.mesh_server || DEFAULT_HEADSCALE_SERVER,
    remote_url: row.remote_url || "",
    device_class: row.device_class || "desktop",
    hardware_summary: row.hardware_summary || "",
    tenant_tag: row.tenant_tag || "",
    capabilities: parseJsonArray(row.capabilities_json, ["remote_desktop", "local_llm", "ssh"]),
    status: row.status || "online",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatGrantRow(row, devicesById = null) {
  if (!row) return null;
  const deviceIds = parseJsonArray(row.device_ids_json, []);
  const capabilities = parseJsonArray(row.capabilities_json, []);
  const customPorts = parseJsonArray(row.custom_ports_json, []);
  const now = new Date().toISOString();
  const isRevoked = Boolean(row.revoked_at);
  const isExpired = Boolean(row.expires_at && row.expires_at <= now);
  const status = isRevoked ? "revoked" : isExpired ? "expired" : "active";
  const out = {
    id: row.id,
    owner_user_id: row.owner_user_id,
    owner_login: row.owner_login,
    label: row.label || row.acl_tag,
    grantee_login: row.grantee_login || "",
    grantee_email: row.grantee_email || "",
    acl_tag: row.acl_tag,
    role: row.role || "user",
    device_ids: deviceIds,
    capabilities,
    custom_ports: customPorts,
    allowed_ports: collectGrantPorts(capabilities, customPorts),
    isolate_from_others: Boolean(Number(row.isolate_from_others ?? 1)),
    status,
    expires_at: row.expires_at || null,
    revoked_at: row.revoked_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
  if (devicesById) {
    out.devices = deviceIds.map((id) => devicesById.get(id)).filter(Boolean);
  }
  return out;
}

function formatShareRow(row, origin = "https://www.openaw.org") {
  if (!row) return null;
  const now = new Date().toISOString();
  const isRevoked = Boolean(row.revoked_at);
  const isExpired = Boolean(row.expires_at && row.expires_at <= now);
  const isExhausted = Number(row.max_uses || 0) > 0 && Number(row.use_count || 0) >= Number(row.max_uses);
  const status = isRevoked ? "revoked" : isExpired ? "expired" : isExhausted ? "exhausted" : "active";
  return {
    id: row.id,
    token_prefix: row.token_prefix,
    grant_id: row.grant_id,
    owner_user_id: row.owner_user_id,
    owner_login: row.owner_login,
    label: row.label || "",
    max_uses: Number(row.max_uses || 1),
    use_count: Number(row.use_count || 0),
    status,
    expires_at: row.expires_at || null,
    revoked_at: row.revoked_at || null,
    accepted_by: parseJsonArray(row.accepted_by_json, []),
    created_at: row.created_at,
    join_path_hint: `${origin.replace(/\/+$/, "")}/mesh/join/${row.token_prefix}…`
  };
}

/**
 * Pure deterministic fail-closed Headscale ACL compiler.
 * Produces exact tagOwners, port-scoped ACL rules strictly for the granted devices,
 * and negative isolation tests proving denied access to ungranted peers & LAN/platform subnets.
 */
function compileHeadscaleAclPolicy(grant, grantedDevices, options = {}) {
  const ownerUser = String(options.headscale_owner || "aither@").trim() || "aither@";
  const allOwnerDevices = Array.isArray(options.all_owner_devices) ? options.all_owner_devices : [];
  const meshServer = String(options.mesh_server || grantedDevices[0]?.mesh_server || DEFAULT_HEADSCALE_SERVER).trim();
  const allowedPorts = collectGrantPorts(grant.capabilities || [], grant.custom_ports || []);
  const grantedIds = new Set(grantedDevices.map((d) => d.id));
  const excludedDevices = allOwnerDevices.filter((d) => !grantedIds.has(d.id) && d.status !== "archived");

  const dstEntries = [];
  for (const dev of grantedDevices) {
    const target = dev.mesh_ip || grant.acl_tag;
    if (allowedPorts.length === 0) continue;
    for (const port of allowedPorts) {
      const entry = `${target}:${port}`;
      if (!dstEntries.includes(entry)) dstEntries.push(entry);
    }
  }

  const acls = [];
  if (dstEntries.length > 0) {
    acls.push({
      action: "accept",
      src: [grant.acl_tag],
      dst: dstEntries
    });
  }
  // Owner/operator break-glass access to devices tagged with this grant
  acls.push({
    action: "accept",
    src: [ownerUser],
    dst: [`${grant.acl_tag}:*`]
  });

  const acceptTests = [];
  const denyTests = [
    "100.64.0.1:22",
    "100.64.0.2:22",
    "100.64.0.3:22",
    "192.168.1.1:22",
    "10.89.0.1:8080",
    "172.18.0.1:8080"
  ];

  // Explicitly assert every ungranted peer owned by the same user is DENIED
  for (const excl of excludedDevices) {
    if (excl.mesh_ip) {
      denyTests.push(`${excl.mesh_ip}:22`);
      denyTests.push(`${excl.mesh_ip}:8199`);
    }
  }

  // Assert granted devices accept granted ports and deny ungranted sensitive ports
  const sensitiveCheckPorts = ["22", "5900", "8199", "8138", "9443", "10001"];
  for (const dev of grantedDevices) {
    if (!dev.mesh_ip) continue;
    for (const port of allowedPorts) {
      const probePort = port.includes("-") ? port.split("-")[0] : port;
      acceptTests.push(`${dev.mesh_ip}:${probePort}`);
    }
    for (const chk of sensitiveCheckPorts) {
      const isCovered = allowedPorts.some((p) => {
        if (p === chk) return true;
        if (p.includes("-")) {
          const [a, b] = p.split("-").map(Number);
          const n = Number(chk);
          return n >= a && n <= b;
        }
        return false;
      });
      if (!isCovered) {
        denyTests.push(`${dev.mesh_ip}:${chk}`);
      }
    }
  }

  const policy = {
    tagOwners: {
      [grant.acl_tag]: [ownerUser]
    },
    acls,
    tests: [
      {
        src: grant.acl_tag,
        ...(acceptTests.length ? { accept: Array.from(new Set(acceptTests)) } : {}),
        deny: Array.from(new Set(denyTests))
      }
    ]
  };

  const tagCommands = grantedDevices
    .filter((d) => d.headscale_node_id || d.hostname)
    .map((d) =>
      d.headscale_node_id
        ? `headscale nodes tag -i ${d.headscale_node_id} -t ${grant.acl_tag}`
        : `# Resolve node id for ${d.hostname}: headscale nodes list | grep ${d.hostname} && headscale nodes tag -i <NODE_ID> -t ${grant.acl_tag}`
    );

  const primaryDesktop = grantedDevices.find((d) => d.device_class === "desktop" || d.device_class === "workstation") || grantedDevices[0];
  const granteeUser = grant.grantee_login || "user";
  const capsSet = new Set(grant.capabilities || []);
  const connectGuides = [];
  if (primaryDesktop && primaryDesktop.mesh_ip) {
    if (capsSet.has("awbeam") || capsSet.has("remote_desktop")) {
      connectGuides.push({
        capability: "awbeam",
        title: `awbeam 4K Remote Desktop & :9449 Rescue (${primaryDesktop.display_name || primaryDesktop.hostname})`,
        command: [
          `adk pack enable awbeam`,
          `awnix-remote connect ${primaryDesktop.mesh_ip}  # or: moonlight stream ${primaryDesktop.mesh_ip}`,
          `# CPU Rescue UI: http://${primaryDesktop.mesh_ip}:9449/`
        ].join("\n")
      });
    }
    if (capsSet.has("awtunnel") || capsSet.has("local_llm") || capsSet.has("ssh")) {
      connectGuides.push({
        capability: "awtunnel",
        title: `awtunnel & AitherTunnel Private Peer Tunnel (${primaryDesktop.hostname})`,
        command: [
          `# Zero-exposure WireGuard port forward via awtunnel`,
          `awtunnel mesh connect ${primaryDesktop.mesh_ip}:8199 --local-port 8199`,
          `# Scoped AitherTunnel (a30.link) session`,
          `adk tunnel connect --host ${primaryDesktop.hostname} --mesh-ip ${primaryDesktop.mesh_ip} --zone a30.link`
        ].join("\n")
      });
    }
    if (capsSet.has("local_llm")) {
      connectGuides.push({
        capability: "local_llm",
        title: `Use ${primaryDesktop.display_name || primaryDesktop.hostname} Local GPU LLM`,
        command: `export OPENAI_BASE_URL="http://${primaryDesktop.mesh_ip}:8199/v1"`
      });
    }
    if (capsSet.has("ssh")) {
      connectGuides.push({
        capability: "ssh",
        title: `SSH into ${primaryDesktop.display_name || primaryDesktop.hostname}`,
        command: `ssh ${granteeUser}@${primaryDesktop.mesh_ip}`
      });
    }
    if (capsSet.has("console")) {
      connectGuides.push({
        capability: "console",
        title: `Open Device Mission Control`,
        command: `https://${primaryDesktop.mesh_ip}:9443`
      });
    }
  }

  return {
    schema: "aither.mesh.headscale_acl/v1",
    fail_closed: true,
    acl_tag: grant.acl_tag,
    mesh_server: meshServer,
    integrations: ["headscale", "awbeam", "awtunnel", "aithertunnel"],
    granted_devices: grantedDevices.map((d) => ({
      id: d.id,
      hostname: d.hostname,
      display_name: d.display_name,
      mesh_ip: d.mesh_ip,
      device_class: d.device_class
    })),
    excluded_device_count: excludedDevices.length,
    allowed_ports: allowedPorts,
    policy,
    apply_commands: {
      tag_nodes: tagCommands,
      mint_preauth_key: `headscale preauthkeys create --user ${ownerUser.replace(/@$/, "")} --tags ${grant.acl_tag} --expiration 24h`,
      client_join: `awtunnel mesh join --server ${meshServer} --authkey-file ~/.awtunnel/join.key --install`,
      tailscale_join: `tailscale up --login-server=${meshServer} --authkey=<PREAUTH_KEY> --accept-dns=true`,
      awbeam_enable: `adk login && adk pack enable awbeam`,
      aithertunnel_connect: primaryDesktop
        ? `adk tunnel connect --host ${primaryDesktop.hostname} --zone a30.link`
        : `adk tunnel connect --zone a30.link`
    },
    connect_guides: connectGuides
  };
}

function hasHeadscaleBridge(env) {
  return Boolean(env && env.HEADSCALE_API_URL && env.HEADSCALE_API_KEY && isValidHttpsUrl(env.HEADSCALE_API_URL));
}

function inferDeviceClass(hostname, tags = []) {
  const h = String(hostname || "").toLowerCase();
  const t = (tags || []).join(" ").toLowerCase();
  if (/desktop|workstation|rig|5090|framework/.test(h)) return "desktop";
  if (/laptop|jason|awnix0|macbook|thinkpad/.test(h)) return "laptop";
  if (/phone|android|pixel|fold|wear/.test(h)) return "phone";
  if (/spark|aws|core|subnet|hub|relay|mediaforge|wsl/.test(h)) return "server";
  if (/garg|appliance/.test(h) || /tenant/.test(t)) return "appliance";
  return "desktop";
}

function pickIpv4(ipAddresses) {
  if (!Array.isArray(ipAddresses)) return "";
  for (const ip of ipAddresses) {
    const s = String(ip || "").trim();
    if (isValidIpv4(s)) return s;
  }
  return "";
}

async function syncHeadscaleNodesForUser(env, user) {
  if (!hasHeadscaleBridge(env) || !env.DB || !user) {
    return { synced: false, count: 0, reason: "bridge_disabled" };
  }
  const baseUrl = String(env.HEADSCALE_API_URL).replace(/\/+$/, "");
  try {
    const res = await fetch(`${baseUrl}/api/v1/node`, {
      method: "GET",
      headers: {
        authorization: `Bearer ${env.HEADSCALE_API_KEY}`,
        "user-agent": "openaw-worker/1.0"
      }
    });
    if (!res.ok) {
      return { synced: false, count: 0, status: res.status, reason: "headscale_http_error" };
    }
    const data = await res.json();
    const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
    const nowIso = new Date().toISOString();
    let upserted = 0;

    for (const n of nodes) {
      const rawName = String(n?.givenName || n?.name || "").trim();
      const hostname = sanitizeHostname(rawName);
      if (!hostname || hostname.length < 2) continue;
      const meshIp = pickIpv4(n?.ipAddresses);
      const nodeId = String(n?.id ?? "").trim();
      const tags = []
        .concat(Array.isArray(n?.forcedTags) ? n.forcedTags : [])
        .concat(Array.isArray(n?.validTags) ? n.validTags : [])
        .map((x) => String(x || "").trim())
        .filter(Boolean);
      const tenantTag = tags.find((t) => t.startsWith("tag:tenant-")) || tags[0] || "";
      const status = n?.online ? "online" : "offline";
      const devClass = inferDeviceClass(hostname, tags);

      const existing = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ? AND hostname = ?"
      ).bind(String(user.id), hostname).first();

      if (existing) {
        await env.DB.prepare(`
          UPDATE openaw_mesh_devices
          SET mesh_ip = ?, headscale_node_id = ?, mesh_server = ?, tenant_tag = ?,
              status = CASE WHEN status = 'archived' THEN 'archived' ELSE ? END,
              updated_at = ?
          WHERE id = ?
        `).bind(
          meshIp || existing.mesh_ip || "",
          nodeId || existing.headscale_node_id || "",
          baseUrl,
          tenantTag || existing.tenant_tag || "",
          status,
          nowIso,
          existing.id
        ).run();
      } else {
        const id = `dev_${randomHex(6)}`;
        const hwNote = tags.length ? `AitherMesh live node · ${tags.join(", ")}` : "AitherMesh live node";
        await env.DB.prepare(`
          INSERT INTO openaw_mesh_devices (
            id, owner_user_id, owner_login, hostname, display_name, mesh_ip, headscale_node_id,
            mesh_server, device_class, hardware_summary, tenant_tag, capabilities_json, status, created_at, updated_at
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).bind(
          id, String(user.id), String(user.login || "member"), hostname, rawName || hostname,
          meshIp, nodeId, baseUrl, devClass, hwNote, tenantTag,
          JSON.stringify(["awbeam", "awtunnel", "local_llm", "ssh"]), status, nowIso, nowIso
        ).run();
      }
      upserted += 1;
    }
    return { synced: true, count: upserted, total_headscale_nodes: nodes.length };
  } catch (err) {
    return { synced: false, count: 0, reason: String(err?.message || "fetch_failed") };
  }
}

async function applyGrantTagsToHeadscale(env, grant, devices) {
  if (!hasHeadscaleBridge(env)) {
    return { applied: false, reason: "bridge_disabled", results: [] };
  }
  const baseUrl = String(env.HEADSCALE_API_URL).replace(/\/+$/, "");
  const results = [];
  for (const dev of devices) {
    if (!dev.headscale_node_id) {
      results.push({ hostname: dev.hostname, ok: false, reason: "missing_headscale_node_id" });
      continue;
    }
    try {
      const getRes = await fetch(`${baseUrl}/api/v1/node/${encodeURIComponent(dev.headscale_node_id)}`, {
        headers: { authorization: `Bearer ${env.HEADSCALE_API_KEY}`, "user-agent": "openaw-worker/1.0" }
      });
      const existingData = getRes.ok ? await getRes.json() : {};
      const existingTags = []
        .concat(Array.isArray(existingData?.node?.forcedTags) ? existingData.node.forcedTags : [])
        .concat(dev.tenant_tag ? [dev.tenant_tag] : []);
      const nextTags = Array.from(new Set([...existingTags, grant.acl_tag].filter(Boolean)));
      const tagRes = await fetch(`${baseUrl}/api/v1/node/${encodeURIComponent(dev.headscale_node_id)}/tags`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.HEADSCALE_API_KEY}`,
          "content-type": "application/json",
          "user-agent": "openaw-worker/1.0"
        },
        body: JSON.stringify({ tags: nextTags })
      });
      results.push({
        hostname: dev.hostname,
        node_id: dev.headscale_node_id,
        ok: tagRes.ok,
        status: tagRes.status,
        tags: nextTags
      });
    } catch (err) {
      results.push({ hostname: dev.hostname, node_id: dev.headscale_node_id, ok: false, reason: String(err?.message || "error") });
    }
  }
  return { applied: results.some((r) => r.ok), results };
}

async function mintHeadscalePreauthKey(env, aclTag, expirationHours = 24) {
  if (!hasHeadscaleBridge(env)) return { live: false, key: null };
  const baseUrl = String(env.HEADSCALE_API_URL).replace(/\/+$/, "");
  const hsUser = String(env.HEADSCALE_DEFAULT_USER || "aither").trim();
  const expiration = new Date(Date.now() + Math.max(1, Math.min(168, expirationHours)) * 3600 * 1000).toISOString();
  try {
    const res = await fetch(`${baseUrl}/api/v1/preauthkey`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.HEADSCALE_API_KEY}`,
        "content-type": "application/json",
        "user-agent": "openaw-worker/1.0"
      },
      body: JSON.stringify({
        user: hsUser,
        reusable: false,
        ephemeral: false,
        expiration,
        aclTags: [aclTag]
      })
    });
    if (!res.ok) return { live: false, key: null, status: res.status };
    const data = await res.json();
    const key = data?.preAuthKey?.key || data?.key || null;
    return { live: Boolean(key), key, expiration };
  } catch {
    return { live: false, key: null };
  }
}

async function resolveUser(req, env, deps) {
  if (deps.sessionUser) {
    const su = await deps.sessionUser(req, env);
    if (su) return su;
  }
  if (deps.tokenUser) {
    const tu = await deps.tokenUser(req, env);
    if (tu) return tu;
  }
  return null;
}

const MESH_FALLBACK_HTML = `<!doctype html>
<html lang="en" data-theme="aither">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>openAW Mesh Access &amp; Device Sharing — Granular RBAC</title>
  <link rel="stylesheet" href="/mesh.css" />
  <script type="module" src="/mesh.js"></script>
</head>
<body style="background:#07080B;color:#F4F7FB;font-family:Inter,system-ui,sans-serif;margin:0;padding:32px">
  <main style="max-width:960px;margin:0 auto">
    <h1>openAW Mesh Access &amp; Device Sharing</h1>
    <p>Granular per-device, per-capability RBAC for your AitherMesh nodes — share a desktop + laptop seamlessly with 1-click Headscale ACLs and instant revocation.</p>
    <p><a href="/api/mesh/config" style="color:#38BDF8">Inspect Mesh Config JSON</a> · <a href="/" style="color:#98A3B8">Back to openAW</a></p>
  </main>
</body>
</html>`;

async function handleMeshPage(req, env, url) {
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=180, stale-while-revalidate=600"
  };
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    try {
      const cleanUrl = new URL("/mesh", url.origin);
      let res = await env.ASSETS.fetch(new Request(cleanUrl.toString(), { method: req.method }));
      if (!res || (!res.ok && res.status !== 304)) {
        const assetUrl = new URL("/mesh.html", url.origin);
        res = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: req.method }));
      }
      if (res && res.ok) {
        const out = new Response(req.method === "HEAD" ? null : res.body, res);
        for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
        return out;
      }
      if (res && res.status === 304) return res;
    } catch {
      // Fall through to inline fallback
    }
  }
  return new Response(req.method === "HEAD" ? null : MESH_FALLBACK_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-openaw-fallback": "mesh"
    }
  });
}

async function loadShareContext(db, rawToken) {
  const tokenHash = await sha256Hex(rawToken);
  const share = await db.prepare("SELECT * FROM openaw_mesh_shares WHERE token_hash = ?").bind(tokenHash).first();
  if (!share) return { error: "not_found", status: 404, message: "This mesh share link is invalid or has been revoked." };
  const grant = await db.prepare("SELECT * FROM openaw_mesh_grants WHERE id = ?").bind(share.grant_id).first();
  if (!grant) return { error: "not_found", status: 404, message: "The underlying device grant no longer exists." };

  const now = new Date().toISOString();
  if (share.revoked_at || grant.revoked_at) {
    return { error: "revoked", status: 410, message: "This mesh device share link has been revoked by the owner." };
  }
  if ((share.expires_at && share.expires_at <= now) || (grant.expires_at && grant.expires_at <= now)) {
    return { error: "expired", status: 410, message: "This mesh device share link has expired." };
  }
  if (Number(share.max_uses || 0) > 0 && Number(share.use_count || 0) >= Number(share.max_uses)) {
    return { error: "exhausted", status: 410, message: "This mesh device share link has reached its maximum redemptions." };
  }

  const deviceIds = parseJsonArray(grant.device_ids_json, []);
  const devices = [];
  for (const devId of deviceIds) {
    const d = await db.prepare("SELECT * FROM openaw_mesh_devices WHERE id = ? AND status != 'archived'").bind(devId).first();
    if (d) devices.push(formatDeviceRow(d));
  }
  const formattedGrant = formatGrantRow(grant);
  return { share, grant: formattedGrant, devices };
}

async function handleMeshJoinPage(req, env, url, token, deps = {}) {
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow"
  };
  if (!env || !env.DB) {
    return new Response("Mesh database unavailable", { status: 503, headers });
  }
  await ensureMeshTables(env.DB);
  const ctxData = await loadShareContext(env.DB, token);
  if (ctxData.error) {
    const errHtml = `<!doctype html>
<html lang="en" data-theme="aither">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Mesh Share Unavailable — openAW</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07080B;color:#F4F7FB;font-family:Inter,system-ui,sans-serif;padding:24px}
    .card{max-width:500px;width:100%;background:#0C0E13;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:28px;text-align:center}
    a{display:inline-block;margin-top:16px;padding:10px 18px;border-radius:9px;background:#131823;color:#F4F7FB;border:1px solid rgba(255,255,255,.22);text-decoration:none;font-weight:600}
  </style>
</head>
<body>
  <main class="card">
    <h1>Mesh Share Unavailable</h1>
    <p style="color:#A9B5C9">${escHtml(ctxData.message)}</p>
    <a href="/mesh">Open Mesh Console</a>
  </main>
</body>
</html>`;
    return new Response(req.method === "HEAD" ? null : errHtml, { status: ctxData.status, headers });
  }

  const user = await resolveUser(req, env, deps);
  const { share, grant, devices } = ctxData;
  const nextPath = encodeURIComponent(`/mesh/join/${token}`);
  const signinUrl = `/auth/aitherium/start?next=${nextPath}`;
  const signupUrl = `/auth/aitherium/start?screen_hint=signup&next=${nextPath}`;

  const deviceCardsHtml = devices
    .map(
      (d) => `<li class="device-item">
        <div>
          <strong>${escHtml(d.display_name || d.hostname)}</strong>
          <span class="mono-muted">${escHtml(d.hostname)} · ${escHtml(d.device_class)}</span>
          ${d.hardware_summary ? `<div class="hw">${escHtml(d.hardware_summary)}</div>` : ""}
        </div>
        <span class="badge">${escHtml(d.status)}</span>
      </li>`
    )
    .join("");

  const capChipsHtml = (grant.capabilities || [])
    .map((capId) => {
      const meta = CAPABILITY_MAP[capId];
      return `<span class="cap-chip">${escHtml(meta ? meta.label : capId)}</span>`;
    })
    .join("");

  const pageHtml = `<!doctype html>
<html lang="en" data-theme="aither">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Connect to ${escHtml(grant.label)} — openAW Mesh</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/mesh.css?v=f995badd" />
  <script type="module" src="/mesh.js?v=00f1b115"></script>
</head>
<body class="join-body" data-mesh-join-token="${escHtml(token)}" data-signed-in="${user ? "1" : "0"}">
  <main class="join-shell">
    <section class="join-card">
      <div class="join-eyebrow">AitherMesh Private Device Grant · Fail-Closed RBAC</div>
      <h1>${escHtml(grant.label || "Private Device Access")}</h1>
      <p class="join-sub">
        <strong>@${escHtml(share.owner_login || "owner")}</strong> granted you scoped WireGuard access strictly to the
        <strong>${devices.length}</strong> device${devices.length === 1 ? "" : "s"} below.
        All other mesh nodes and LAN subnets remain blocked by default.
      </p>

      <div class="join-meta">
        <span class="meta-pill">Tag: <code>${escHtml(grant.acl_tag)}</code></span>
        <span class="meta-pill">Role: <code>${escHtml(grant.role)}</code></span>
        <span class="meta-pill">Ports: <code>${escHtml((grant.allowed_ports || []).join(", ") || "none")}</code></span>
        <span class="meta-pill">Isolation: <code>Strict Deny-All Elsewhere</code></span>
      </div>

      <h2 class="section-label">Granted Devices</h2>
      <ul class="device-list">${deviceCardsHtml || `<li class="device-item"><span>No devices attached yet.</span></li>`}</ul>

      <h2 class="section-label">Allowed Capabilities</h2>
      <div class="cap-list">${capChipsHtml || `<span class="cap-chip">Scoped Custom Ports</span>`}</div>

      <div class="join-actions" id="join-actions">
        ${
          user
            ? `<p class="signed-note">Signed in as <strong>@${escHtml(user.login || user.id)}</strong></p>
               <button type="button" class="btn btn-primary" id="btn-accept-mesh-share">Accept Grant &amp; Reveal Connect Commands</button>`
            : `<a class="btn btn-primary" href="${escHtml(signupUrl)}">Create Account &amp; Connect with Aionyn →</a>
               <a class="btn btn-sec" href="${escHtml(signinUrl)}">Already have an account? Sign in</a>`
        }
      </div>

      <p class="status-line" id="join-status" role="status" aria-live="polite"></p>
      <section class="connect-box" id="join-connect-box" hidden></section>
    </section>
  </main>
</body>
</html>`;
  return new Response(req.method === "HEAD" ? null : pageHtml, { status: 200, headers });
}

async function handleMeshRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, readJson, appOrigin, isSiteAdmin } = deps;
  const origin = (typeof appOrigin === "function" ? appOrigin(env) : "") || url.origin;
  const p = url.pathname.replace(/\/+$/, "");
  const m = req.method;
  const checkAdmin = (u) => typeof isSiteAdmin === "function" && Boolean(isSiteAdmin(u, env));

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Mesh database unavailable");
  await ensureMeshTables(env.DB);

  // POST /api/mesh/headscale/sync — pull live nodes directly from hs.aitherium.com for site admins
  if (p === "/api/mesh/headscale/sync") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to sync Headscale nodes");
    if (!checkAdmin(user)) return errorResponse(403, "admin_required", "Headscale fleet sync is restricted to mesh operators");
    if (!hasHeadscaleBridge(env)) return errorResponse(503, "bridge_not_configured", "Headscale API bridge is not configured");
    const syncResult = await syncHeadscaleNodesForUser(env, user);
    const { results } = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ? AND status != 'archived' ORDER BY CAST(headscale_node_id AS INTEGER) ASC, updated_at DESC"
    ).bind(String(user.id)).all();
    return json({
      ok: syncResult.synced,
      sync: syncResult,
      devices: (results || []).map(formatDeviceRow),
      count: (results || []).length
    }, syncResult.synced ? 200 : 502);
  }

  // GET /api/mesh/config — public capabilities & RBAC schema + optional caller summary
  if (p === "/api/mesh/config") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const user = await resolveUser(req, env, deps);
    const canLiveSync = Boolean(user && checkAdmin(user) && hasHeadscaleBridge(env));
    let summary = null;
    if (user) {
      const devCount = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM openaw_mesh_devices WHERE owner_user_id = ? AND status != 'archived'"
      ).bind(String(user.id)).first();
      const grantCount = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM openaw_mesh_grants WHERE owner_user_id = ? AND revoked_at IS NULL"
      ).bind(String(user.id)).first();
      const shareCount = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM openaw_mesh_shares WHERE owner_user_id = ? AND revoked_at IS NULL"
      ).bind(String(user.id)).first();
      const planeCount = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM openaw_mesh_planes WHERE owner_user_id = ? AND status != 'archived'"
      ).bind(String(user.id)).first();
      const trustCount = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM openaw_mesh_trusts WHERE owner_user_id = ?"
      ).bind(String(user.id)).first();
      summary = {
        user_id: String(user.id),
        login: String(user.login || ""),
        devices: Number(devCount?.n || 0),
        active_grants: Number(grantCount?.n || 0),
        active_shares: Number(shareCount?.n || 0),
        planes: Number(planeCount?.n || 0),
        trusts: Number(trustCount?.n || 0)
      };
    }
    return json({
      ok: true,
      surface: "openAW Mesh Access & Device Sharing",
      default_mesh_server: DEFAULT_HEADSCALE_SERVER,
      headscale_bridge_mode: hasHeadscaleBridge(env) ? "live_api" : "policy_compiler",
      can_live_sync: canLiveSync,
      integrations: ["headscale", "awbeam", "awtunnel", "aithertunnel", "one_way_trust"],
      capabilities: MESH_CAPABILITIES,
      device_classes: Array.from(VALID_DEVICE_CLASSES),
      grant_roles: Array.from(VALID_GRANT_ROLES),
      plane_roles: Array.from(VALID_PLANE_ROLES),
      default_trust_ports: DEFAULT_TRUST_PORTS,
      authenticated: Boolean(user),
      summary
    });
  }

  // GET/POST /api/mesh/planes — multi-plane Sovereign Mesh control planes
  if (p === "/api/mesh/planes") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage sovereign mesh control planes");

    if (m === "GET" || m === "HEAD") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_planes WHERE owner_user_id = ? AND status != 'archived' ORDER BY CASE WHEN role = 'operator' THEN 0 ELSE 1 END ASC, created_at ASC"
      ).bind(String(user.id)).all();
      const planes = (results || []).map(formatPlaneRow);
      return json({
        ok: true,
        planes,
        count: planes.length,
        next_suggested_cidr: allocateNextSovereignCidr(planes.map((pl) => pl.cidr))
      });
    }

    if (m === "POST") {
      const body = await readJson(req);
      const name = String(body?.name || "").trim().slice(0, 80);
      if (name.length < 2) {
        return errorResponse(400, "invalid_name", "Plane name is required (min 2 chars)");
      }
      const serverUrl = String(body?.server_url || "").trim();
      if (!isValidHttpsUrl(serverUrl)) {
        return errorResponse(400, "invalid_server_url", "server_url must be a valid https:// URL");
      }
      const roleRaw = String(body?.role || "sovereign").trim().toLowerCase();
      if (!VALID_PLANE_ROLES.has(roleRaw)) {
        return errorResponse(400, "invalid_role", "role must be 'operator' or 'sovereign'");
      }
      const dnsDomain = normalizeDnsDomain(body?.dns_domain);
      if (!dnsDomain) {
        return errorResponse(400, "invalid_dns_domain", "dns_domain must be a valid domain (e.g. aither.mesh or acme.mesh)");
      }
      const statusRaw = String(body?.status || "active").trim().toLowerCase();
      const status = VALID_PLANE_STATUSES.has(statusRaw) && statusRaw !== "archived" ? statusRaw : "active";

      const { results: existingAllRaw } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_planes WHERE owner_user_id = ? AND status != 'archived'"
      ).bind(String(user.id)).all();
      const existingAll = existingAllRaw || [];
      const existingSameName = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_planes WHERE owner_user_id = ? AND name = ?"
      ).bind(String(user.id), name).first();

      let rawCidr = String(body?.cidr || "").trim();
      if (!rawCidr || rawCidr.toLowerCase() === "auto") {
        const autoCidr = allocateNextSovereignCidr(
          existingAll
            .filter((row) => !existingSameName || row.id !== existingSameName.id)
            .map((row) => row.cidr)
        );
        if (!autoCidr) {
          return errorResponse(409, "cidr_pool_exhausted", "No free sovereign /16 CIDR blocks remaining");
        }
        rawCidr = autoCidr;
      }
      const parsedCidr = parseIpv4Cidr(rawCidr);
      if (!parsedCidr) {
        return errorResponse(400, "invalid_cidr", "cidr must be a valid IPv4 CIDR (e.g. 100.65.0.0/16)");
      }

      // Enforce non-overlapping CIDRs across all active planes owned by this user
      const colliding = existingAll.find(
        (row) => (!existingSameName || row.id !== existingSameName.id) && cidrsOverlap(parsedCidr, row.cidr)
      );
      if (colliding) {
        return errorResponse(
          400,
          "cidr_overlap",
          `CIDR ${parsedCidr.normalized} overlaps existing plane "${colliding.name}" (${colliding.cidr}). Use a non-overlapping CIDR.`
        );
      }

      const nowIso = new Date().toISOString();
      if (existingSameName) {
        await env.DB.prepare(`
          UPDATE openaw_mesh_planes
          SET server_url = ?, cidr = ?, dns_domain = ?, role = ?, status = ?, updated_at = ?
          WHERE id = ?
        `).bind(serverUrl, parsedCidr.normalized, dnsDomain, roleRaw, status, nowIso, existingSameName.id).run();
        const updated = await env.DB.prepare("SELECT * FROM openaw_mesh_planes WHERE id = ?").bind(existingSameName.id).first();
        return json({ ok: true, updated: true, plane: formatPlaneRow(updated) });
      }

      const id = `pln_${randomHex(6)}`;
      await env.DB.prepare(`
        INSERT INTO openaw_mesh_planes (
          id, owner_user_id, owner_login, name, server_url, cidr, dns_domain, role, status, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
      `).bind(
        id, String(user.id), String(user.login || "member"), name, serverUrl,
        parsedCidr.normalized, dnsDomain, roleRaw, status, nowIso, nowIso
      ).run();
      const created = await env.DB.prepare("SELECT * FROM openaw_mesh_planes WHERE id = ?").bind(id).first();
      return json({ ok: true, created: true, plane: formatPlaneRow(created) }, 201);
    }

    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET/DELETE /api/mesh/planes/:id
  const planeMatch = /^\/api\/mesh\/planes\/(pln_[a-zA-Z0-9_-]+)$/.exec(p);
  if (planeMatch) {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage sovereign mesh control planes");
    const planeId = planeMatch[1];
    const existing = await env.DB.prepare("SELECT * FROM openaw_mesh_planes WHERE id = ?").bind(planeId).first();
    if (!existing) return errorResponse(404, "not_found", "Control plane not found");
    if (String(existing.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the plane owner may inspect or delete this control plane");
    }
    if (m === "GET" || m === "HEAD") {
      return json({ ok: true, plane: formatPlaneRow(existing) });
    }
    if (m === "DELETE") {
      const nowIso = new Date().toISOString();
      await env.DB.prepare("UPDATE openaw_mesh_planes SET status = 'archived', updated_at = ? WHERE id = ?")
        .bind(nowIso, planeId).run();
      // Fail-closed: engage kill-switch on any trusts referencing the archived plane
      await env.DB.prepare(
        "UPDATE openaw_mesh_trusts SET killswitch_active = 1, updated_at = ? WHERE owner_user_id = ? AND (source_plane_id = ? OR target_plane_id = ?)"
      ).bind(nowIso, String(user.id), planeId, planeId).run();
      return json({ ok: true, archived: true, id: planeId });
    }
    return errorResponse(405, "method_not_allowed", "Use GET or DELETE");
  }

  // GET/POST /api/mesh/trusts — One-Way Sovereign Mesh Trusts
  if (p === "/api/mesh/trusts") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage sovereign mesh trusts");

    if (m === "GET" || m === "HEAD") {
      const { results: planesRaw } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_planes WHERE owner_user_id = ?"
      ).bind(String(user.id)).all();
      const planesById = new Map((planesRaw || []).map((r) => [r.id, formatPlaneRow(r)]));
      const { results: trustsRaw } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_trusts WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 100"
      ).bind(String(user.id)).all();
      const trusts = (trustsRaw || []).map((r) => formatTrustRow(r, planesById));
      return json({ ok: true, trusts, count: trusts.length });
    }

    if (m === "POST") {
      const body = await readJson(req);
      const sourcePlaneId = String(body?.source_plane_id || "").trim();
      const targetPlaneId = String(body?.target_plane_id || "").trim();
      if (!sourcePlaneId || !targetPlaneId) {
        return errorResponse(400, "planes_required", "source_plane_id and target_plane_id are required");
      }
      if (sourcePlaneId === targetPlaneId) {
        return errorResponse(400, "same_plane", "source_plane_id and target_plane_id must be distinct planes");
      }
      const srcRow = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_planes WHERE id = ? AND status != 'archived'"
      ).bind(sourcePlaneId).first();
      if (!srcRow) return errorResponse(404, "source_plane_not_found", "Source control plane not found");
      if (String(srcRow.owner_user_id) !== String(user.id)) {
        return errorResponse(403, "forbidden", "You can only create trusts between control planes you own");
      }
      const dstRow = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_planes WHERE id = ? AND status != 'archived'"
      ).bind(targetPlaneId).first();
      if (!dstRow) return errorResponse(404, "target_plane_not_found", "Target control plane not found");
      if (String(dstRow.owner_user_id) !== String(user.id)) {
        return errorResponse(403, "forbidden", "You can only create trusts between control planes you own");
      }

      const direction = String(body?.direction || "one_way").trim().toLowerCase();
      if (direction !== "one_way") {
        return errorResponse(400, "invalid_direction", "Only 'one_way' trusts are permitted (fail-closed policy)");
      }
      const rawPorts = Array.isArray(body?.allowed_ports) ? body.allowed_ports : [...DEFAULT_TRUST_PORTS];
      const allowedPorts = normalizeCustomPorts(rawPorts);
      if (allowedPorts.length === 0) {
        return errorResponse(400, "invalid_ports", "Provide at least one valid allowed port or range (e.g. 22, 8199, 47984-48010)");
      }
      let expiresAt = null;
      if (body?.expires_in_hours !== undefined && body?.expires_in_hours !== null && body?.expires_in_hours !== "") {
        const hrs = Number(body.expires_in_hours);
        if (!Number.isFinite(hrs) || hrs < 1 || hrs > 8760) {
          return errorResponse(400, "invalid_expiry", "expires_in_hours must be between 1 and 8760");
        }
        expiresAt = new Date(Date.now() + hrs * 3600 * 1000).toISOString();
      } else if (body?.expires_at) {
        const parsed = Date.parse(String(body.expires_at));
        if (!Number.isFinite(parsed)) {
          return errorResponse(400, "invalid_expiry", "expires_at must be a valid ISO-8601 timestamp");
        }
        expiresAt = new Date(parsed).toISOString();
      }

      const sourcePlane = formatPlaneRow(srcRow);
      const targetPlane = formatPlaneRow(dstRow);
      const id = `trs_${randomHex(6)}`;
      const label = String(body?.label || `${sourcePlane.name} -> ${targetPlane.name}`).trim().slice(0, 120);

      // Pure deterministic compiler strictly enforces non-overlapping CIDRs (returns 400 on overlap!)
      let bundle;
      try {
        bundle = compileOneWayTrustBundle(sourcePlane, targetPlane, {
          id,
          label,
          allowed_ports: allowedPorts,
          killswitch_active: 0,
          expires_at: expiresAt
        });
      } catch (err) {
        return errorResponse(err?.status || 400, err?.code || "trust_compile_error", err?.message || "Invalid trust configuration");
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO openaw_mesh_trusts (
          id, owner_user_id, owner_login, label, source_plane_id, target_plane_id, direction,
          allowed_ports_json, killswitch_active, expires_at, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,0,?,?,?)
      `).bind(
        id, String(user.id), String(user.login || "member"), label,
        sourcePlane.id, targetPlane.id, "one_way",
        JSON.stringify(allowedPorts), expiresAt, nowIso, nowIso
      ).run();

      const created = await env.DB.prepare("SELECT * FROM openaw_mesh_trusts WHERE id = ?").bind(id).first();
      const planesById = new Map([[sourcePlane.id, sourcePlane], [targetPlane.id, targetPlane]]);
      return json({
        ok: true,
        trust: formatTrustRow(created, planesById),
        bundle
      }, 201);
    }

    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET /api/mesh/trusts/:id/bundle  &  POST /api/mesh/trusts/:id/killswitch
  const trustMatch = /^\/api\/mesh\/trusts\/(trs_[a-zA-Z0-9_-]+)(?:\/(bundle|killswitch))?$/.exec(p);
  if (trustMatch) {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage sovereign mesh trusts");
    const trustId = trustMatch[1];
    const action = trustMatch[2] || "";
    const existing = await env.DB.prepare("SELECT * FROM openaw_mesh_trusts WHERE id = ?").bind(trustId).first();
    if (!existing) return errorResponse(404, "not_found", "Trust not found");
    if (String(existing.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the trust owner may inspect or toggle this trust");
    }

    const srcRow = await env.DB.prepare("SELECT * FROM openaw_mesh_planes WHERE id = ?").bind(existing.source_plane_id).first();
    const dstRow = await env.DB.prepare("SELECT * FROM openaw_mesh_planes WHERE id = ?").bind(existing.target_plane_id).first();
    const sourcePlane = formatPlaneRow(srcRow);
    const targetPlane = formatPlaneRow(dstRow);
    const planesById = new Map();
    if (sourcePlane) planesById.set(sourcePlane.id, sourcePlane);
    if (targetPlane) planesById.set(targetPlane.id, targetPlane);

    if (!action && (m === "GET" || m === "HEAD")) {
      return json({ ok: true, trust: formatTrustRow(existing, planesById) });
    }

    if (!action && m === "DELETE") {
      await env.DB.prepare(
        "DELETE FROM openaw_mesh_trusts WHERE id = ? AND owner_user_id = ?"
      ).bind(trustId, String(user.id)).run();
      return json({ ok: true, deleted: true, id: trustId });
    }

    if (action === "bundle" && (m === "GET" || m === "HEAD")) {
      if (!sourcePlane || !targetPlane) {
        return errorResponse(409, "planes_missing", "Underlying source or target control plane is missing");
      }
      try {
        const trustObj = formatTrustRow(existing, planesById);
        const bundle = compileOneWayTrustBundle(sourcePlane, targetPlane, trustObj);
        return json({ ok: true, trust: trustObj, bundle });
      } catch (err) {
        return errorResponse(err?.status || 400, err?.code || "trust_compile_error", err?.message || "Cannot compile trust bundle");
      }
    }

    if (action === "killswitch" && m === "POST") {
      const body = await readJson(req);
      const currentVal = Boolean(Number(existing.killswitch_active || 0));
      const nextVal = typeof body?.active === "boolean" ? body.active : !currentVal;
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE openaw_mesh_trusts SET killswitch_active = ?, updated_at = ? WHERE id = ?"
      ).bind(nextVal ? 1 : 0, nowIso, trustId).run();
      const updatedRow = await env.DB.prepare("SELECT * FROM openaw_mesh_trusts WHERE id = ?").bind(trustId).first();
      const trustObj = formatTrustRow(updatedRow, planesById);
      let bundle = null;
      if (sourcePlane && targetPlane) {
        try {
          bundle = compileOneWayTrustBundle(sourcePlane, targetPlane, trustObj);
        } catch {
          bundle = null;
        }
      }
      return json({
        ok: true,
        killswitch_active: nextVal,
        trust: trustObj,
        bundle
      });
    }

    return errorResponse(405, "method_not_allowed", "Method not allowed");
  }

  // POST /api/mesh/provision-customer — Repeatable 1-click Sovereign Mesh + One-Way Trust + Per-User RBAC + /mesh/join provisioning
  if (p === "/api/mesh/provision-customer") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to provision a customer sovereign mesh");

    const body = await readJson(req);
    const customerSlug = sanitizeHostname(body?.customer_slug || body?.customer_name || "");
    if (!customerSlug || customerSlug.length < 2) {
      return errorResponse(400, "invalid_customer_slug", "customer_slug is required (min 2 lowercase letters/digits/hyphens)");
    }
    const customerName = String(body?.customer_name || `${customerSlug} Sovereign Plane`).trim().slice(0, 80);
    const customerDns = normalizeDnsDomain(body?.customer_dns_domain || `${customerSlug}.mesh`);
    if (!customerDns) {
      return errorResponse(400, "invalid_dns_domain", "customer_dns_domain must be a valid domain (e.g. acme.mesh)");
    }
    const customerServerUrl = String(body?.customer_server_url || `https://hs.${customerSlug}.mesh.aitherium.com`).trim();
    if (!isValidHttpsUrl(customerServerUrl)) {
      return errorResponse(400, "invalid_server_url", "customer_server_url must be a valid https:// URL");
    }

    const nowIso = new Date().toISOString();

    // 1. Resolve or auto-register operator control plane
    let operatorRow = null;
    if (body?.operator_plane_id) {
      operatorRow = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_planes WHERE id = ? AND status != 'archived'"
      ).bind(String(body.operator_plane_id)).first();
      if (!operatorRow) return errorResponse(404, "operator_plane_not_found", "Operator plane not found");
      if (String(operatorRow.owner_user_id) !== String(user.id)) {
        return errorResponse(403, "forbidden", "Operator plane does not belong to you");
      }
    } else {
      operatorRow = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_planes WHERE owner_user_id = ? AND role = 'operator' AND status != 'archived' ORDER BY created_at ASC LIMIT 1"
      ).bind(String(user.id)).first();
      if (!operatorRow) {
        const opId = `pln_${randomHex(6)}`;
        await env.DB.prepare(`
          INSERT INTO openaw_mesh_planes (
            id, owner_user_id, owner_login, name, server_url, cidr, dns_domain, role, status, created_at, updated_at
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
        `).bind(
          opId, String(user.id), String(user.login || "member"),
          "Aitherium Operator Plane", DEFAULT_HEADSCALE_SERVER,
          DEFAULT_OPERATOR_CIDR, DEFAULT_OPERATOR_DNS, "operator", "active", nowIso, nowIso
        ).run();
        operatorRow = await env.DB.prepare("SELECT * FROM openaw_mesh_planes WHERE id = ?").bind(opId).first();
      }
    }
    const operatorPlane = formatPlaneRow(operatorRow);

    // 2. Auto-allocate or validate non-overlapping CIDR for the customer sovereign plane
    const { results: activePlanesRaw } = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_planes WHERE owner_user_id = ? AND status != 'archived'"
    ).bind(String(user.id)).all();
    const activePlanes = activePlanesRaw || [];
    const existingCustomer = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_planes WHERE owner_user_id = ? AND name = ?"
    ).bind(String(user.id), customerName).first();

    let rawCustomerCidr = String(body?.customer_cidr || "auto").trim();
    if (!rawCustomerCidr || rawCustomerCidr.toLowerCase() === "auto") {
      if (existingCustomer && existingCustomer.status !== "archived") {
        rawCustomerCidr = existingCustomer.cidr;
      } else {
        rawCustomerCidr = allocateNextSovereignCidr(activePlanes.map((r) => r.cidr));
        if (!rawCustomerCidr) {
          return errorResponse(409, "cidr_pool_exhausted", "No free sovereign /16 CIDR blocks remaining");
        }
      }
    }
    const parsedCustomerCidr = parseIpv4Cidr(rawCustomerCidr);
    if (!parsedCustomerCidr) {
      return errorResponse(400, "invalid_cidr", "customer_cidr must be 'auto' or a valid IPv4 CIDR");
    }
    const colliding = activePlanes.find(
      (r) => (!existingCustomer || r.id !== existingCustomer.id) && cidrsOverlap(parsedCustomerCidr, r.cidr)
    );
    if (colliding) {
      return errorResponse(
        400,
        "cidr_overlap",
        `Customer CIDR ${parsedCustomerCidr.normalized} overlaps existing plane "${colliding.name}" (${colliding.cidr})`
      );
    }

    let customerPlaneRow;
    if (existingCustomer) {
      await env.DB.prepare(`
        UPDATE openaw_mesh_planes
        SET server_url = ?, cidr = ?, dns_domain = ?, role = 'sovereign', status = 'active', updated_at = ?
        WHERE id = ?
      `).bind(customerServerUrl, parsedCustomerCidr.normalized, customerDns, nowIso, existingCustomer.id).run();
      customerPlaneRow = await env.DB.prepare("SELECT * FROM openaw_mesh_planes WHERE id = ?").bind(existingCustomer.id).first();
    } else {
      const cpId = `pln_${randomHex(6)}`;
      await env.DB.prepare(`
        INSERT INTO openaw_mesh_planes (
          id, owner_user_id, owner_login, name, server_url, cidr, dns_domain, role, status, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
      `).bind(
        cpId, String(user.id), String(user.login || "member"),
        customerName, customerServerUrl, parsedCustomerCidr.normalized,
        customerDns, "sovereign", "active", nowIso, nowIso
      ).run();
      customerPlaneRow = await env.DB.prepare("SELECT * FROM openaw_mesh_planes WHERE id = ?").bind(cpId).first();
    }
    const customerPlane = formatPlaneRow(customerPlaneRow);

    // 3. Create One-Way Trust (operator -> customer) & compile nftables + split-DNS + kill-switch bundle
    const allowedPorts = normalizeCustomPorts(
      Array.isArray(body?.allowed_ports) ? body.allowed_ports : [...DEFAULT_TRUST_PORTS]
    );
    const effectivePorts = allowedPorts.length ? allowedPorts : [...DEFAULT_TRUST_PORTS];
    let trustExpiresAt = null;
    if (body?.expires_in_hours !== undefined && body?.expires_in_hours !== null && body?.expires_in_hours !== "") {
      const hrs = Number(body.expires_in_hours);
      if (!Number.isFinite(hrs) || hrs < 1 || hrs > 8760) {
        return errorResponse(400, "invalid_expiry", "expires_in_hours must be between 1 and 8760");
      }
      trustExpiresAt = new Date(Date.now() + hrs * 3600 * 1000).toISOString();
    }
    const trustId = `trs_${randomHex(6)}`;
    const trustLabel = String(body?.trust_label || `${operatorPlane.name} -> ${customerPlane.name} (One-Way)`).trim().slice(0, 120);
    let bundle;
    try {
      bundle = compileOneWayTrustBundle(operatorPlane, customerPlane, {
        id: trustId,
        label: trustLabel,
        allowed_ports: effectivePorts,
        killswitch_active: 0,
        expires_at: trustExpiresAt
      });
    } catch (err) {
      return errorResponse(err?.status || 400, err?.code || "trust_compile_error", err?.message || "Failed to compile trust bundle");
    }

    await env.DB.prepare(`
      INSERT INTO openaw_mesh_trusts (
        id, owner_user_id, owner_login, label, source_plane_id, target_plane_id, direction,
        allowed_ports_json, killswitch_active, expires_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,0,?,?,?)
    `).bind(
      trustId, String(user.id), String(user.login || "member"), trustLabel,
      operatorPlane.id, customerPlane.id, "one_way",
      JSON.stringify(effectivePorts), trustExpiresAt, nowIso, nowIso
    ).run();
    const trustRow = await env.DB.prepare("SELECT * FROM openaw_mesh_trusts WHERE id = ?").bind(trustId).first();
    const planesById = new Map([[operatorPlane.id, operatorPlane], [customerPlane.id, customerPlane]]);
    const trust = formatTrustRow(trustRow, planesById);

    // 4. Enroll customer devices inside the customer plane CIDR
    const capabilities = normalizeCapabilities(body?.capabilities, ["awbeam", "awtunnel", "local_llm", "ssh"]);
    const requestedDevices = Array.isArray(body?.initial_devices) && body.initial_devices.length
      ? body.initial_devices.slice(0, 10)
      : [
          { hostname: `${customerSlug}-desktop`, display_name: `${customerName} Workstation`, device_class: "desktop", host_offset: 10 },
          { hostname: `${customerSlug}-laptop`, display_name: `${customerName} Laptop`, device_class: "laptop", host_offset: 6 }
        ];
    const tenantTag = sanitizeSlugTag(`tenant-${customerSlug}`, "tenant");
    const enrolledDevices = [];
    for (let i = 0; i < requestedDevices.length; i++) {
      const item = requestedDevices[i] || {};
      const hostname = sanitizeHostname(item.hostname || `${customerSlug}-node-${i + 1}`);
      if (!hostname || hostname.length < 2) continue;
      const displayName = String(item.display_name || hostname).trim().slice(0, 80);
      const devClassRaw = String(item.device_class || (i === 0 ? "desktop" : "laptop")).trim().toLowerCase();
      const devClass = VALID_DEVICE_CLASSES.has(devClassRaw) ? devClassRaw : "desktop";
      const offset = Number(item.host_offset) || (i === 0 ? 10 : i === 1 ? 6 : 20 + i);
      const meshIp = item.mesh_ip && isValidIpv4(item.mesh_ip) ? String(item.mesh_ip).trim() : hostIpInCidr(customerPlane.cidr, offset);
      const hwSummary = String(item.hardware_summary || `${customerName} sovereign node (${customerDns})`).trim().slice(0, 200);

      const existingDev = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ? AND hostname = ?"
      ).bind(String(user.id), hostname).first();
      if (existingDev) {
        await env.DB.prepare(`
          UPDATE openaw_mesh_devices
          SET display_name = ?, mesh_ip = ?, mesh_server = ?, device_class = ?, hardware_summary = ?,
              tenant_tag = ?, capabilities_json = ?, status = 'online', updated_at = ?
          WHERE id = ?
        `).bind(displayName, meshIp, customerPlane.server_url, devClass, hwSummary, tenantTag, JSON.stringify(capabilities), nowIso, existingDev.id).run();
        const upd = await env.DB.prepare("SELECT * FROM openaw_mesh_devices WHERE id = ?").bind(existingDev.id).first();
        enrolledDevices.push(formatDeviceRow(upd));
      } else {
        const devId = `dev_${randomHex(6)}`;
        await env.DB.prepare(`
          INSERT INTO openaw_mesh_devices (
            id, owner_user_id, owner_login, hostname, display_name, mesh_ip, headscale_node_id,
            mesh_server, device_class, hardware_summary, tenant_tag, capabilities_json, status, created_at, updated_at
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).bind(
          devId, String(user.id), String(user.login || "member"), hostname, displayName, meshIp, "",
          customerPlane.server_url, devClass, hwSummary, tenantTag, JSON.stringify(capabilities), "online", nowIso, nowIso
        ).run();
        const ins = await env.DB.prepare("SELECT * FROM openaw_mesh_devices WHERE id = ?").bind(devId).first();
        enrolledDevices.push(formatDeviceRow(ins));
      }
    }

    // 5. Create fail-closed per-user RBAC grant strictly for the customer's enrolled devices + mint /mesh/join/<token>
    const granteeLogin = String(body?.initial_user_login || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 64);
    const aclTag = sanitizeSlugTag(`user-${granteeLogin || customerSlug}`, `user-${customerSlug}`);
    const grantId = `grt_${randomHex(6)}`;
    const grantLabel = String(body?.grant_label || `${customerName} — ${granteeLogin || "Primary"} Scoped Devices`).trim().slice(0, 120);
    const devIds = enrolledDevices.map((d) => d.id);

    await env.DB.prepare(`
      INSERT INTO openaw_mesh_grants (
        id, owner_user_id, owner_login, label, grantee_login, grantee_email, acl_tag, role,
        device_ids_json, capabilities_json, custom_ports_json, isolate_from_others, expires_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)
    `).bind(
      grantId, String(user.id), String(user.login || "member"), grantLabel,
      granteeLogin, "", aclTag, "user",
      JSON.stringify(devIds), JSON.stringify(capabilities), JSON.stringify([]),
      trustExpiresAt, nowIso, nowIso
    ).run();

    const { results: allDevsRaw } = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ? AND status != 'archived'"
    ).bind(String(user.id)).all();
    const allOwnerDevices = (allDevsRaw || []).map(formatDeviceRow);
    const grantRow = await env.DB.prepare("SELECT * FROM openaw_mesh_grants WHERE id = ?").bind(grantId).first();
    const grant = formatGrantRow(grantRow, new Map(enrolledDevices.map((d) => [d.id, d])));
    const acl = compileHeadscaleAclPolicy(grant, enrolledDevices, {
      all_owner_devices: allOwnerDevices,
      mesh_server: customerPlane.server_url
    });

    const maxUses = Math.max(1, Math.min(50, Number(body?.max_uses ?? 3) || 3));
    const shareExpiresHours = Math.max(1, Math.min(720, Number(body?.share_expires_in_hours ?? 72) || 72));
    const shareExpiresAt = new Date(Date.now() + shareExpiresHours * 3600 * 1000).toISOString();
    const rawToken = `msh_${randomHex(16)}`;
    const tokenHash = await sha256Hex(rawToken);
    const shareId = `shr_${randomHex(6)}`;
    await env.DB.prepare(`
      INSERT INTO openaw_mesh_shares (
        id, token_hash, token_prefix, grant_id, owner_user_id, owner_login, label,
        max_uses, use_count, expires_at, created_at
      ) VALUES (?,?,?,?,?,?,?,?,0,?,?)
    `).bind(
      shareId, tokenHash, rawToken.slice(0, 10), grantId, String(user.id), String(user.login || "member"),
      grantLabel, maxUses, shareExpiresAt, nowIso
    ).run();
    const shareRow = await env.DB.prepare("SELECT * FROM openaw_mesh_shares WHERE id = ?").bind(shareId).first();
    const shareUrl = `${origin.replace(/\/+$/, "")}/mesh/join/${rawToken}`;

    return json({
      ok: true,
      repeatable_template: "sovereign_customer_mesh/v1",
      customer_slug: customerSlug,
      operator_plane: operatorPlane,
      customer_plane: customerPlane,
      trust,
      bundle,
      devices: enrolledDevices,
      grant,
      acl,
      share: formatShareRow(shareRow, origin),
      token: rawToken,
      share_url: shareUrl
    }, 201);
  }

  // GET/POST /api/mesh/devices
  if (p === "/api/mesh/devices") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage mesh devices");

    if (m === "GET" || m === "HEAD") {
      let headscaleSync = null;
      const wantSync = url.searchParams.get("sync") !== "0";
      if (wantSync && checkAdmin(user) && hasHeadscaleBridge(env)) {
        headscaleSync = await syncHeadscaleNodesForUser(env, user);
      }
      const { results } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ? AND status != 'archived' ORDER BY CASE WHEN headscale_node_id != '' THEN CAST(headscale_node_id AS INTEGER) ELSE 999999 END ASC, updated_at DESC"
      ).bind(String(user.id)).all();

      // Also resolve active non-revoked, non-expired shared devices granted to this user
      const loginLower = String(user.login || "").trim().toLowerCase();
      const sharedDevicesMap = new Map();
      if (loginLower) {
        const nowIso = new Date().toISOString();
        const { results: incomingGrants } = await env.DB.prepare(
          "SELECT * FROM openaw_mesh_grants WHERE LOWER(grantee_login) = ? AND owner_user_id != ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50"
        ).bind(loginLower, String(user.id)).all();
        for (const g of incomingGrants || []) {
          if (g.expires_at && g.expires_at <= nowIso) continue;
          const devIds = parseJsonArray(g.device_ids_json, []);
          const gRole = VALID_GRANT_ROLES.has(g.role) ? g.role : "user";
          for (const did of devIds) {
            const devRow = await env.DB.prepare(
              "SELECT * FROM openaw_mesh_devices WHERE id = ? AND owner_user_id = ? AND status != 'archived'"
            ).bind(did, String(g.owner_user_id)).first();
            if (!devRow) continue;
            const prev = sharedDevicesMap.get(did);
            if (!prev || (GRANT_ROLE_RANK[gRole] || 0) > (GRANT_ROLE_RANK[prev.access_role] || 0)) {
              sharedDevicesMap.set(did, {
                ...formatDeviceRow(devRow),
                access_role: gRole,
                grant_id: g.id,
                grant_label: g.label || g.acl_tag,
                granted_by: g.owner_login || ""
              });
            }
          }
        }
      }

      return json({
        ok: true,
        headscale_sync: headscaleSync,
        devices: (results || []).map(formatDeviceRow),
        shared_devices: Array.from(sharedDevicesMap.values()),
        count: (results || []).length
      });
    }

    if (m === "POST") {
      const body = await readJson(req);
      const hostname = sanitizeHostname(body?.hostname);
      if (!hostname || hostname.length < 2) {
        return errorResponse(400, "invalid_hostname", "hostname is required (lowercase letters, digits, hyphens, min 2 chars)");
      }
      const displayName = String(body?.display_name || hostname).trim().slice(0, 80);
      const meshIp = String(body?.mesh_ip || "").trim();
      if (meshIp && !isValidIpv4(meshIp)) {
        return errorResponse(400, "invalid_mesh_ip", "mesh_ip must be a valid IPv4 address (e.g. 100.64.0.10)");
      }
      const meshServer = String(body?.mesh_server || DEFAULT_HEADSCALE_SERVER).trim();
      if (!isValidHttpsUrl(meshServer)) {
        return errorResponse(400, "invalid_mesh_server", "mesh_server must be a valid https:// URL");
      }
      const hasRemoteUrlField = body && Object.prototype.hasOwnProperty.call(body, "remote_url");
      let normalizedRemoteUrl = "";
      if (hasRemoteUrlField) {
        normalizedRemoteUrl = normalizeRemoteUrl(body.remote_url);
        if (normalizedRemoteUrl === null) {
          return errorResponse(
            400,
            "invalid_remote_url",
            "remote_url must be a clean https://*.a30.link or https://*.aitherium.com origin (no path, query, credentials, or custom port)"
          );
        }
      }
      const deviceClassRaw = String(body?.device_class || "desktop").trim().toLowerCase();
      const deviceClass = VALID_DEVICE_CLASSES.has(deviceClassRaw) ? deviceClassRaw : "desktop";
      const hardwareSummary = String(body?.hardware_summary || "").trim().slice(0, 200);
      const headscaleNodeId = String(body?.headscale_node_id || "").trim().slice(0, 64);
      const tenantTag = body?.tenant_tag ? sanitizeSlugTag(body.tenant_tag, "tenant") : "";
      const capabilities = normalizeCapabilities(body?.capabilities);
      const statusRaw = String(body?.status || (meshIp ? "online" : "pending")).trim().toLowerCase();
      const status = VALID_DEVICE_STATUSES.has(statusRaw) && statusRaw !== "archived" ? statusRaw : "online";
      const nowIso = new Date().toISOString();

      const existing = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ? AND hostname = ?"
      ).bind(String(user.id), hostname).first();

      if (existing) {
        const nextRemoteUrl = hasRemoteUrlField ? normalizedRemoteUrl : (existing.remote_url || "");
        await env.DB.prepare(`
          UPDATE openaw_mesh_devices
          SET display_name = ?, mesh_ip = ?, headscale_node_id = ?, mesh_server = ?, remote_url = ?,
              device_class = ?, hardware_summary = ?, tenant_tag = ?, capabilities_json = ?,
              status = ?, updated_at = ?
          WHERE id = ?
        `).bind(
          displayName, meshIp, headscaleNodeId, meshServer, nextRemoteUrl,
          deviceClass, hardwareSummary, tenantTag, JSON.stringify(capabilities),
          status, nowIso, existing.id
        ).run();
        const updated = await env.DB.prepare("SELECT * FROM openaw_mesh_devices WHERE id = ?").bind(existing.id).first();
        return json({ ok: true, updated: true, device: formatDeviceRow(updated) });
      }

      const id = `dev_${randomHex(6)}`;
      await env.DB.prepare(`
        INSERT INTO openaw_mesh_devices (
          id, owner_user_id, owner_login, hostname, display_name, mesh_ip, headscale_node_id,
          mesh_server, remote_url, device_class, hardware_summary, tenant_tag, capabilities_json, status, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).bind(
        id, String(user.id), String(user.login || "member"), hostname, displayName, meshIp, headscaleNodeId,
        meshServer, normalizedRemoteUrl, deviceClass, hardwareSummary, tenantTag, JSON.stringify(capabilities), status, nowIso, nowIso
      ).run();
      const created = await env.DB.prepare("SELECT * FROM openaw_mesh_devices WHERE id = ?").bind(id).first();
      return json({ ok: true, created: true, device: formatDeviceRow(created) }, 201);
    }

    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // POST /api/mesh/devices/:id/session — Mint short-lived (15 min) HMAC-SHA256 signed ticket for in-browser awbeam + awsh PTY
  const devSessionMatch = /^\/api\/mesh\/devices\/(dev_[a-zA-Z0-9_-]+)\/session$/.exec(p);
  if (devSessionMatch) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to launch a live remote session");
    const devId = devSessionMatch[1];
    const devRow = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_devices WHERE id = ? AND status != 'archived'"
    ).bind(devId).first();
    if (!devRow) return errorResponse(404, "not_found", "Device not found");

    const body = await readJson(req).catch(() => ({}));
    const requestedRole = String(body?.role || "").trim().toLowerCase();
    const isOwner = String(devRow.owner_user_id) === String(user.id);

    let effectiveRole = "";
    let effectiveCaps = [];

    if (isOwner) {
      effectiveRole = requestedRole === "viewer" ? "viewer" : "operator";
      effectiveCaps = parseJsonArray(devRow.capabilities_json, ["awbeam", "awtunnel", "local_llm", "ssh"]);
    } else {
      const loginLower = String(user.login || "").trim().toLowerCase();
      if (!loginLower) {
        return errorResponse(403, "forbidden", "Active mesh grant required for this device");
      }
      const nowIso = new Date().toISOString();
      const { results: grants } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_grants WHERE owner_user_id = ? AND LOWER(grantee_login) = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50"
      ).bind(String(devRow.owner_user_id), loginLower).all();

      let bestGrant = null;
      let bestRank = 0;
      for (const g of grants || []) {
        if (g.expires_at && g.expires_at <= nowIso) continue;
        const devIds = parseJsonArray(g.device_ids_json, []);
        if (!devIds.includes(devId)) continue;
        const r = VALID_GRANT_ROLES.has(g.role) ? g.role : "user";
        const rank = GRANT_ROLE_RANK[r] || 1;
        if (!bestGrant || rank > bestRank) {
          bestGrant = g;
          bestRank = rank;
        }
      }
      if (!bestGrant) {
        return errorResponse(403, "forbidden", "No active mesh grant authorizes your access to this device");
      }
      const grantRole = VALID_GRANT_ROLES.has(bestGrant.role) ? bestGrant.role : "user";
      // Allow explicit downgrade to read-only viewer, never privilege escalation
      effectiveRole = requestedRole === "viewer" ? "viewer" : grantRole;
      effectiveCaps = parseJsonArray(bestGrant.capabilities_json, []);
    }

    const remoteUrl = normalizeRemoteUrl(devRow.remote_url);
    if (!remoteUrl) {
      return errorResponse(
        400,
        "remote_url_not_configured",
        "This device does not have a verified https://*.a30.link or https://*.aitherium.com remote_url configured"
      );
    }

    const signingKey = String(env.AWBEAM_EDGE_SIGNING_KEY || "").trim();
    if (!signingKey) {
      return errorResponse(503, "signing_key_not_configured", "AWBEAM_EDGE_SIGNING_KEY is not configured on this worker");
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const exp = nowSec + AWBEAM_SESSION_TTL_SEC;
    const expiresAt = new Date(exp * 1000).toISOString();
    const ticketPayload = {
      host: devRow.hostname,
      device_id: devRow.id,
      sub: String(user.id),
      login: String(user.login || ""),
      role: effectiveRole,
      caps: effectiveCaps,
      exp
    };
    const ticket = await mintAwbeamSessionTicket(ticketPayload, signingKey);
    const wsBase = remoteUrl.replace(/^https:/, "wss:");

    return json({
      ok: true,
      device_id: devRow.id,
      hostname: devRow.hostname,
      remote_url: remoteUrl,
      ticket,
      frame_url: `${remoteUrl}/api/frame`,
      input_url: `${remoteUrl}/api/input`,
      pty_ws_url: `${wsBase}/api/pty/ws`,
      role: effectiveRole,
      caps: effectiveCaps,
      expires_at: expiresAt
    });
  }

  // GET/PATCH/DELETE /api/mesh/devices/:id
  const devMatch = /^\/api\/mesh\/devices\/(dev_[a-zA-Z0-9_-]+)$/.exec(p);
  if (devMatch) {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage mesh devices");
    const devId = devMatch[1];
    const existing = await env.DB.prepare("SELECT * FROM openaw_mesh_devices WHERE id = ?").bind(devId).first();
    if (!existing) return errorResponse(404, "not_found", "Device not found");
    if (String(existing.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the device owner may modify or remove this device");
    }
    if (m === "GET" || m === "HEAD") {
      return json({ ok: true, device: formatDeviceRow(existing) });
    }
    if (m === "PATCH") {
      const body = await readJson(req);
      let nextRemoteUrl = existing.remote_url || "";
      if (body && Object.prototype.hasOwnProperty.call(body, "remote_url")) {
        nextRemoteUrl = normalizeRemoteUrl(body.remote_url);
        if (nextRemoteUrl === null) {
          return errorResponse(
            400,
            "invalid_remote_url",
            "remote_url must be a clean https://*.a30.link or https://*.aitherium.com origin"
          );
        }
      }
      const nextDisplayName = body?.display_name !== undefined
        ? String(body.display_name || existing.hostname).trim().slice(0, 80)
        : existing.display_name;
      const nextMeshIp = body?.mesh_ip !== undefined ? String(body.mesh_ip || "").trim() : (existing.mesh_ip || "");
      if (nextMeshIp && !isValidIpv4(nextMeshIp)) {
        return errorResponse(400, "invalid_mesh_ip", "mesh_ip must be a valid IPv4 address");
      }
      const nextHw = body?.hardware_summary !== undefined
        ? String(body.hardware_summary || "").trim().slice(0, 200)
        : (existing.hardware_summary || "");
      const nextCaps = body?.capabilities !== undefined
        ? JSON.stringify(normalizeCapabilities(body.capabilities))
        : existing.capabilities_json;
      const nowIso = new Date().toISOString();
      await env.DB.prepare(`
        UPDATE openaw_mesh_devices
        SET display_name = ?, mesh_ip = ?, remote_url = ?, hardware_summary = ?, capabilities_json = ?, updated_at = ?
        WHERE id = ?
      `).bind(nextDisplayName, nextMeshIp, nextRemoteUrl, nextHw, nextCaps, nowIso, devId).run();
      const updated = await env.DB.prepare("SELECT * FROM openaw_mesh_devices WHERE id = ?").bind(devId).first();
      return json({ ok: true, updated: true, device: formatDeviceRow(updated) });
    }
    if (m === "DELETE") {
      await env.DB.prepare("UPDATE openaw_mesh_devices SET status = 'archived', updated_at = ? WHERE id = ?")
        .bind(new Date().toISOString(), devId).run();
      return json({ ok: true, archived: true, id: devId });
    }
    return errorResponse(405, "method_not_allowed", "Use GET, PATCH, or DELETE");
  }

  // GET/POST /api/mesh/grants
  if (p === "/api/mesh/grants") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage mesh access grants");

    if (m === "GET" || m === "HEAD") {
      const { results: ownedDevs } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ?"
      ).bind(String(user.id)).all();
      const devicesById = new Map((ownedDevs || []).map((r) => [r.id, formatDeviceRow(r)]));

      const { results: ownedGrants } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_grants WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 100"
      ).bind(String(user.id)).all();

      const loginLower = String(user.login || "").trim().toLowerCase();
      let sharedWithMe = [];
      if (loginLower) {
        const nowIso = new Date().toISOString();
        const { results: incoming } = await env.DB.prepare(
          "SELECT * FROM openaw_mesh_grants WHERE LOWER(grantee_login) = ? AND owner_user_id != ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50"
        ).bind(loginLower, String(user.id)).all();
        const sharedDevsById = new Map();
        for (const g of incoming || []) {
          if (g.expires_at && g.expires_at <= nowIso) continue;
          const dIds = parseJsonArray(g.device_ids_json, []);
          for (const did of dIds) {
            if (sharedDevsById.has(did)) continue;
            const dRow = await env.DB.prepare(
              "SELECT * FROM openaw_mesh_devices WHERE id = ? AND owner_user_id = ? AND status != 'archived'"
            ).bind(did, String(g.owner_user_id)).first();
            if (dRow) sharedDevsById.set(did, formatDeviceRow(dRow));
          }
        }
        sharedWithMe = (incoming || [])
          .filter((g) => !g.expires_at || g.expires_at > nowIso)
          .map((g) => formatGrantRow(g, sharedDevsById));
      }

      return json({
        ok: true,
        grants: (ownedGrants || []).map((g) => formatGrantRow(g, devicesById)),
        shared_with_me: sharedWithMe
      });
    }

    if (m === "POST") {
      const body = await readJson(req);
      const label = String(body?.label || "").trim().slice(0, 120);
      const granteeLogin = String(body?.grantee_login || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 64);
      const granteeEmail = String(body?.grantee_email || "").trim().slice(0, 120);
      if (!label && !granteeLogin) {
        return errorResponse(400, "invalid_grant", "Provide a grant label or grantee_login");
      }
      const rawDeviceIds = Array.isArray(body?.device_ids) ? body.device_ids.map((x) => String(x || "").trim()).filter(Boolean) : [];
      const uniqueDeviceIds = Array.from(new Set(rawDeviceIds));
      if (!uniqueDeviceIds.length) {
        return errorResponse(400, "devices_required", "Select at least one enrolled mesh device for this grant");
      }

      // Strictly verify EVERY requested device belongs to this owner (prevents IDOR across users)
      const verifiedDevices = [];
      for (const devId of uniqueDeviceIds) {
        const d = await env.DB.prepare(
          "SELECT * FROM openaw_mesh_devices WHERE id = ? AND status != 'archived'"
        ).bind(devId).first();
        if (!d) return errorResponse(404, "device_not_found", `Device ${devId} not found`);
        if (String(d.owner_user_id) !== String(user.id)) {
          return errorResponse(403, "forbidden_device", "You can only grant access to devices you own");
        }
        verifiedDevices.push(formatDeviceRow(d));
      }

      const capabilities = normalizeCapabilities(body?.capabilities, []);
      const customPorts = normalizeCustomPorts(body?.custom_ports);
      if (capabilities.length === 0 && customPorts.length === 0) {
        return errorResponse(400, "capabilities_required", "Select at least one capability or valid custom port");
      }

      const roleRaw = String(body?.role || "user").trim().toLowerCase();
      const role = VALID_GRANT_ROLES.has(roleRaw) ? roleRaw : "user";
      const aclTag = body?.acl_tag
        ? sanitizeSlugTag(body.acl_tag, `user-${granteeLogin || randomHex(3)}`)
        : sanitizeSlugTag(`user-${granteeLogin || label || randomHex(3)}`, `user-${randomHex(3)}`);
      const isolate = body?.isolate_from_others === false ? 0 : 1;
      let expiresAt = null;
      if (body?.expires_in_hours !== undefined && body?.expires_in_hours !== null && body?.expires_in_hours !== "") {
        const hrs = Number(body.expires_in_hours);
        if (!Number.isFinite(hrs) || hrs < 1 || hrs > 8760) {
          return errorResponse(400, "invalid_expiry", "expires_in_hours must be between 1 and 8760");
        }
        expiresAt = new Date(Date.now() + hrs * 3600 * 1000).toISOString();
      }

      const id = `grt_${randomHex(6)}`;
      const nowIso = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO openaw_mesh_grants (
          id, owner_user_id, owner_login, label, grantee_login, grantee_email, acl_tag, role,
          device_ids_json, capabilities_json, custom_ports_json, isolate_from_others, expires_at, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).bind(
        id, String(user.id), String(user.login || "member"), label || `Access for ${granteeLogin || aclTag}`,
        granteeLogin, granteeEmail, aclTag, role,
        JSON.stringify(uniqueDeviceIds), JSON.stringify(capabilities), JSON.stringify(customPorts),
        isolate, expiresAt, nowIso, nowIso
      ).run();

      const { results: allDevsRaw } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ? AND status != 'archived'"
      ).bind(String(user.id)).all();
      const allOwnerDevices = (allDevsRaw || []).map(formatDeviceRow);
      const created = await env.DB.prepare("SELECT * FROM openaw_mesh_grants WHERE id = ?").bind(id).first();
      const formatted = formatGrantRow(created, new Map(verifiedDevices.map((d) => [d.id, d])));
      const aclBundle = compileHeadscaleAclPolicy(formatted, verifiedDevices, { all_owner_devices: allOwnerDevices });

      return json({ ok: true, grant: formatted, acl: aclBundle }, 201);
    }

    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // /api/mesh/grants/:id/(acl|revoke|apply)
  const grantMatch = /^\/api\/mesh\/grants\/(grt_[a-zA-Z0-9_-]+)(?:\/(acl|revoke|apply))?$/.exec(p);
  if (grantMatch) {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to access mesh grants");
    const grantId = grantMatch[1];
    const action = grantMatch[2] || "";
    const existing = await env.DB.prepare("SELECT * FROM openaw_mesh_grants WHERE id = ?").bind(grantId).first();
    if (!existing) return errorResponse(404, "not_found", "Grant not found");
    if (String(existing.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the grant owner may inspect or revoke this grant");
    }

    const { results: allDevsRaw } = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_devices WHERE owner_user_id = ?"
    ).bind(String(user.id)).all();
    const allOwnerDevices = (allDevsRaw || []).map(formatDeviceRow);
    const devicesById = new Map(allOwnerDevices.map((d) => [d.id, d]));
    const formatted = formatGrantRow(existing, devicesById);

    if (!action && (m === "GET" || m === "HEAD")) {
      return json({ ok: true, grant: formatted });
    }

    if (action === "acl" && (m === "GET" || m === "HEAD")) {
      const acl = compileHeadscaleAclPolicy(formatted, formatted.devices || [], {
        all_owner_devices: allOwnerDevices,
        headscale_owner: url.searchParams.get("headscale_owner") || "aither@"
      });
      return json({ ok: true, grant: formatted, acl });
    }

    if (action === "apply" && m === "POST") {
      if (!checkAdmin(user)) return errorResponse(403, "admin_required", "Live Headscale tag apply requires mesh operator privileges");
      if (!hasHeadscaleBridge(env)) return errorResponse(503, "bridge_not_configured", "Headscale API bridge is not configured");
      const applied = await applyGrantTagsToHeadscale(env, formatted, formatted.devices || []);
      return json({ ok: applied.applied, grant: formatted, headscale: applied }, applied.applied ? 200 : 502);
    }

    if (action === "revoke" && m === "POST") {
      const nowIso = new Date().toISOString();
      await env.DB.prepare("UPDATE openaw_mesh_grants SET revoked_at = ?, updated_at = ? WHERE id = ?")
        .bind(nowIso, nowIso, grantId).run();
      await env.DB.prepare("UPDATE openaw_mesh_shares SET revoked_at = ? WHERE grant_id = ? AND revoked_at IS NULL")
        .bind(nowIso, grantId).run();
      const updated = await env.DB.prepare("SELECT * FROM openaw_mesh_grants WHERE id = ?").bind(grantId).first();
      return json({
        ok: true,
        revoked: true,
        grant: formatGrantRow(updated, devicesById)
      });
    }

    return errorResponse(405, "method_not_allowed", "Method not allowed");
  }

  // GET/POST /api/mesh/shares
  if (p === "/api/mesh/shares") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage mesh share links");

    if (m === "GET" || m === "HEAD") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_shares WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 100"
      ).bind(String(user.id)).all();
      return json({
        ok: true,
        shares: (results || []).map((r) => formatShareRow(r, origin))
      });
    }

    if (m === "POST") {
      const body = await readJson(req);
      const grantId = String(body?.grant_id || "").trim();
      if (!grantId) return errorResponse(400, "grant_id_required", "grant_id is required");
      const grantRow = await env.DB.prepare("SELECT * FROM openaw_mesh_grants WHERE id = ?").bind(grantId).first();
      if (!grantRow) return errorResponse(404, "grant_not_found", "Grant not found");
      if (String(grantRow.owner_user_id) !== String(user.id)) {
        return errorResponse(403, "forbidden", "Only the grant owner may mint a share link");
      }
      if (grantRow.revoked_at) {
        return errorResponse(409, "grant_revoked", "Cannot mint a share link for a revoked grant");
      }
      const maxUses = Math.max(1, Math.min(50, Number(body?.max_uses ?? 3) || 3));
      const expiresInHours = Math.max(1, Math.min(720, Number(body?.expires_in_hours ?? 72) || 72));
      const expiresAt = new Date(Date.now() + expiresInHours * 3600 * 1000).toISOString();
      const label = String(body?.label || grantRow.label || "").trim().slice(0, 120);

      const rawToken = `msh_${randomHex(16)}`;
      const tokenHash = await sha256Hex(rawToken);
      const tokenPrefix = rawToken.slice(0, 10);
      const id = `shr_${randomHex(6)}`;
      const nowIso = new Date().toISOString();

      await env.DB.prepare(`
        INSERT INTO openaw_mesh_shares (
          id, token_hash, token_prefix, grant_id, owner_user_id, owner_login, label,
          max_uses, use_count, expires_at, created_at
        ) VALUES (?,?,?,?,?,?,?,?,0,?,?)
      `).bind(
        id, tokenHash, tokenPrefix, grantId, String(user.id), String(user.login || "member"),
        label, maxUses, expiresAt, nowIso
      ).run();

      const created = await env.DB.prepare("SELECT * FROM openaw_mesh_shares WHERE id = ?").bind(id).first();
      const shareUrl = `${origin.replace(/\/+$/, "")}/mesh/join/${rawToken}`;
      return json({
        ok: true,
        share: formatShareRow(created, origin),
        token: rawToken,
        share_url: shareUrl
      }, 201);
    }

    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET /api/mesh/shares/:token  &  POST /api/mesh/shares/:token/accept
  const shareTokenMatch = /^\/api\/mesh\/shares\/(msh_[a-zA-Z0-9_-]{8,128})(?:\/(accept))?$/.exec(p);
  if (shareTokenMatch) {
    const rawToken = shareTokenMatch[1];
    const action = shareTokenMatch[2] || "";
    const ctxData = await loadShareContext(env.DB, rawToken);
    if (ctxData.error) {
      return errorResponse(ctxData.status, ctxData.error, ctxData.message);
    }
    const { share, grant, devices } = ctxData;

    if (!action && (m === "GET" || m === "HEAD")) {
      // Safe preview: never leak raw mesh IPs before authenticated acceptance
      return json({
        ok: true,
        share: formatShareRow(share, origin),
        grant: {
          id: grant.id,
          label: grant.label,
          acl_tag: grant.acl_tag,
          role: grant.role,
          capabilities: grant.capabilities,
          allowed_ports: grant.allowed_ports,
          isolate_from_others: grant.isolate_from_others,
          owner_login: grant.owner_login
        },
        devices: devices.map((d) => ({
          id: d.id,
          hostname: d.hostname,
          display_name: d.display_name,
          device_class: d.device_class,
          hardware_summary: d.hardware_summary,
          status: d.status
        }))
      });
    }

    if (action === "accept" && m === "POST") {
      const user = await resolveUser(req, env, deps);
      if (!user) return errorResponse(401, "auth_required", "Sign in with openAW / Aionyn to accept this mesh share");

      // If grant specifies a grantee_login, enforce exact match (unless owner is testing their own link)
      if (
        grant.grantee_login &&
        String(user.login || "").trim().toLowerCase() !== grant.grantee_login.toLowerCase() &&
        String(user.id) !== String(grant.owner_user_id)
      ) {
        return errorResponse(
          403,
          "grantee_mismatch",
          `This device share link is restricted to @${grant.grantee_login}`
        );
      }

      const upd = await env.DB.prepare(`
        UPDATE openaw_mesh_shares
        SET use_count = use_count + 1
        WHERE id = ? AND revoked_at IS NULL AND use_count < max_uses
      `).bind(share.id).run();
      if (Number(upd?.meta?.changes ?? 0) === 0) {
        return errorResponse(410, "exhausted", "This mesh share link has just reached its redemption limit");
      }

      const preauth = await mintHeadscalePreauthKey(env, grant.acl_tag, 24);
      const acceptedBy = parseJsonArray(share.accepted_by_json, []);
      acceptedBy.push({
        user_id: String(user.id),
        login: String(user.login || "member"),
        accepted_at: new Date().toISOString(),
        preauth_minted: Boolean(preauth.live)
      });
      await env.DB.prepare("UPDATE openaw_mesh_shares SET accepted_by_json = ? WHERE id = ?")
        .bind(JSON.stringify(acceptedBy), share.id).run();

      const acl = compileHeadscaleAclPolicy(grant, devices, {});
      const meshServer = devices[0]?.mesh_server || DEFAULT_HEADSCALE_SERVER;
      const clientJoinCmd = preauth.live && preauth.key
        ? `tailscale up --login-server=${meshServer} --authkey=${preauth.key} --accept-dns=true`
        : acl.apply_commands.client_join;

      return json({
        ok: true,
        accepted: true,
        grant,
        devices,
        headscale_bridge_mode: preauth.live ? "live_api" : "policy_compiler",
        preauth_key: preauth.live ? preauth.key : null,
        client_join_command: clientJoinCmd,
        connect_guides: acl.connect_guides,
        acl_tag: grant.acl_tag
      });
    }

    return errorResponse(405, "method_not_allowed", "Method not allowed");
  }

  // ── Google A2A Agent Card & Federated Mesh Trust CRUD ──────────────────────
  // GET/POST /api/mesh/a2a/agents
  if (p === "/api/mesh/a2a/agents") {
    const user = await resolveUser(req, env, deps);

    if (m === "GET" || m === "HEAD") {
      const scope = String(url.searchParams.get("scope") || "all").trim().toLowerCase();
      if (!user && scope !== "public") {
        const { results: pubRows } = await env.DB.prepare(
          "SELECT * FROM openaw_mesh_a2a_agents WHERE visibility = 'public' AND status = 'active' ORDER BY updated_at DESC LIMIT 100"
        ).all();
        const agents = (pubRows || []).map((r) => formatA2aAgentRow(r, origin));
        return json({ ok: true, agents, count: agents.length, scope: "public" });
      }
      if (!user) return errorResponse(401, "auth_required", "Sign in to list private or trusted A2A agents");

      const mine = [];
      const trusted = [];
      const pub = [];

      if (scope === "all" || scope === "mine") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM openaw_mesh_a2a_agents WHERE owner_user_id = ? AND status != 'archived' ORDER BY updated_at DESC LIMIT 100"
        ).bind(String(user.id)).all();
        for (const r of results || []) mine.push(formatA2aAgentRow(r, origin));
      }

      if (scope === "all" || scope === "trusted") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM openaw_mesh_a2a_agents WHERE owner_user_id != ? AND visibility = 'trust' AND status = 'active' ORDER BY updated_at DESC LIMIT 100"
        ).bind(String(user.id)).all();
        for (const r of results || []) {
          const authz = await authorizeA2aAgentAccess(env.DB, r, user, { requireInvoke: false });
          if (authz.allowed) trusted.push(formatA2aAgentRow(r, origin));
        }
      }

      if (scope === "all" || scope === "public") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM openaw_mesh_a2a_agents WHERE visibility = 'public' AND status = 'active' ORDER BY updated_at DESC LIMIT 100"
        ).all();
        for (const r of results || []) pub.push(formatA2aAgentRow(r, origin));
      }

      const seen = new Set();
      const combined = [];
      for (const a of [...mine, ...trusted, ...pub]) {
        if (!seen.has(a.id)) {
          seen.add(a.id);
          combined.push(a);
        }
      }
      return json({ ok: true, agents: combined, mine, trusted, public: pub, count: combined.length });
    }

    if (m === "POST") {
      if (!user) return errorResponse(401, "auth_required", "Sign in to register A2A Agent Cards");
      const body = await readJson(req);
      const slug = sanitizeHostname(body?.slug || body?.name || "");
      if (!slug || slug.length < 2) {
        return errorResponse(400, "invalid_slug", "slug is required (lowercase letters, digits, hyphens, min 2 chars)");
      }
      const name = String(body?.name || slug).trim().slice(0, 120);
      const description = String(body?.description || "").trim().slice(0, 600);
      const version = String(body?.version || "1.0.0").trim().slice(0, 32) || "1.0.0";
      const visibilityRaw = String(body?.visibility || "trust").trim().toLowerCase();
      if (!VALID_A2A_VISIBILITIES.has(visibilityRaw)) {
        return errorResponse(400, "invalid_visibility", "visibility must be one of: trust, private, public");
      }
      const statusRaw = String(body?.status || "active").trim().toLowerCase();
      const status = VALID_A2A_STATUSES.has(statusRaw) && statusRaw !== "archived" ? statusRaw : "active";

      const endpointUrl = normalizeA2aEndpointUrl(body?.endpoint_url);
      if (endpointUrl === null) {
        return errorResponse(
          400,
          "invalid_endpoint_url",
          "endpoint_url must be empty (uses openAW hosted A2A RPC), an https:// URL, or a private mesh http://100.64-127.x.x URL (no loopback/metadata/credentials)"
        );
      }

      const planeId = String(body?.plane_id || "").trim();
      if (planeId) {
        const pl = await env.DB.prepare("SELECT id, owner_user_id FROM openaw_mesh_planes WHERE id = ? AND status != 'archived'").bind(planeId).first();
        if (!pl) return errorResponse(404, "plane_not_found", "Referenced plane_id not found");
        if (String(pl.owner_user_id) !== String(user.id)) {
          return errorResponse(403, "forbidden_plane", "You can only bind A2A agents to control planes you own");
        }
      }

      const trustId = String(body?.trust_id || "").trim();
      if (trustId) {
        const tr = await env.DB.prepare("SELECT id, owner_user_id FROM openaw_mesh_trusts WHERE id = ?").bind(trustId).first();
        if (!tr) return errorResponse(404, "trust_not_found", "Referenced trust_id not found");
        if (String(tr.owner_user_id) !== String(user.id)) {
          return errorResponse(403, "forbidden_trust", "You can only bind A2A agents to mesh trusts you own");
        }
      }

      const skills = normalizeA2aSkills(body?.skills);
      const allowedLogins = normalizeAllowedLogins(body?.allowed_logins);
      const capabilities = normalizeA2aCapabilities(body?.capabilities);
      const inputModes = normalizeA2aModes(body?.default_input_modes || body?.defaultInputModes);
      const outputModes = normalizeA2aModes(body?.default_output_modes || body?.defaultOutputModes);
      const nowIso = new Date().toISOString();

      const existing = await env.DB.prepare(
        "SELECT * FROM openaw_mesh_a2a_agents WHERE owner_user_id = ? AND slug = ?"
      ).bind(String(user.id), slug).first();

      if (existing) {
        await env.DB.prepare(`
          UPDATE openaw_mesh_a2a_agents
          SET name = ?, description = ?, version = ?, plane_id = ?, trust_id = ?, endpoint_url = ?,
              skills_json = ?, capabilities_json = ?, default_input_modes_json = ?, default_output_modes_json = ?,
              allowed_logins_json = ?, visibility = ?, status = ?, updated_at = ?
          WHERE id = ?
        `).bind(
          name, description, version, planeId, trustId, endpointUrl,
          JSON.stringify(skills), JSON.stringify(capabilities), JSON.stringify(inputModes), JSON.stringify(outputModes),
          JSON.stringify(allowedLogins), visibilityRaw, status, nowIso, existing.id
        ).run();
        const updated = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_agents WHERE id = ?").bind(existing.id).first();
        const agent = formatA2aAgentRow(updated, origin);
        return json({ ok: true, updated: true, agent, agent_card: compileGoogleA2aCard(agent, origin) });
      }

      const id = `agt_${randomHex(6)}`;
      await env.DB.prepare(`
        INSERT INTO openaw_mesh_a2a_agents (
          id, owner_user_id, owner_login, slug, name, description, version, plane_id, trust_id, endpoint_url,
          skills_json, capabilities_json, default_input_modes_json, default_output_modes_json,
          allowed_logins_json, visibility, status, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).bind(
        id, String(user.id), String(user.login || "member"), slug, name, description, version,
        planeId, trustId, endpointUrl,
        JSON.stringify(skills), JSON.stringify(capabilities), JSON.stringify(inputModes), JSON.stringify(outputModes),
        JSON.stringify(allowedLogins), visibilityRaw, status, nowIso, nowIso
      ).run();
      const created = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_agents WHERE id = ?").bind(id).first();
      const agent = formatA2aAgentRow(created, origin);
      return json({ ok: true, created: true, agent, agent_card: compileGoogleA2aCard(agent, origin) }, 201);
    }

    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET /api/mesh/a2a/trusts/:trust_id/directory — Trust-scoped Google A2A Agent Card directory
  const trustDirMatch = /^\/api\/mesh\/a2a\/trusts\/(trs_[a-zA-Z0-9_-]+)\/directory$/.exec(p);
  if (trustDirMatch) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to read a trust-scoped A2A directory");
    const trustId = trustDirMatch[1];
    const trustRow = await env.DB.prepare("SELECT * FROM openaw_mesh_trusts WHERE id = ?").bind(trustId).first();
    if (!trustRow) return errorResponse(404, "trust_not_found", "Trust not found");
    if (Number(trustRow.killswitch_active || 0) === 1 && String(trustRow.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "trust_killswitched", "This mesh trust kill-switch is engaged; A2A federation is suspended");
    }
    if (trustRow.expires_at && trustRow.expires_at <= new Date().toISOString() && String(trustRow.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "trust_expired", "This mesh trust has expired");
    }
    const { results } = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_a2a_agents WHERE trust_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 100"
    ).bind(trustId).all();
    const cards = [];
    for (const r of results || []) {
      const authz = await authorizeA2aAgentAccess(env.DB, r, user, { requireInvoke: false });
      if (authz.allowed) {
        cards.push(compileGoogleA2aCard(formatA2aAgentRow(r, origin), origin));
      }
    }
    return json({
      ok: true,
      protocol: "google-a2a/0.2",
      trust_id: trustId,
      killswitch_active: Boolean(Number(trustRow.killswitch_active || 0)),
      agents: cards,
      count: cards.length
    });
  }

  // /api/mesh/a2a/agents/:id(/(card|rpc))?
  const a2aAgentMatch = /^\/api\/mesh\/a2a\/agents\/(agt_[a-zA-Z0-9_-]+)(?:\/(card|rpc))?$/.exec(p);
  if (a2aAgentMatch) {
    const agentId = a2aAgentMatch[1];
    const action = a2aAgentMatch[2] || "";
    const row = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_agents WHERE id = ? AND status != 'archived'").bind(agentId).first();
    if (!row) return errorResponse(404, "agent_not_found", "A2A Agent Card not found");
    const user = await resolveUser(req, env, deps);

    if (action === "card") {
      if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
      const authz = await authorizeA2aAgentAccess(env.DB, row, user, { requireInvoke: false });
      if (!authz.allowed) return errorResponse(authz.status, authz.code, authz.message);
      return json(compileGoogleA2aCard(formatA2aAgentRow(row, origin), origin));
    }

    if (action === "rpc") {
      if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST for A2A JSON-RPC");
      if (!user) return errorResponse(401, "auth_required", "Sign in or pass Bearer PAT to invoke A2A JSON-RPC");
      if (row.status !== "active") return errorResponse(409, "agent_paused", "This A2A agent is currently paused");
      const authz = await authorizeA2aAgentAccess(env.DB, row, user, { requireInvoke: true });
      if (!authz.allowed) return errorResponse(authz.status, authz.code, authz.message);

      const rpc = await readJson(req);
      const rpcId = rpc?.id ?? null;
      const rpcMethod = String(rpc?.method || "").trim();
      const params = rpc?.params && typeof rpc.params === "object" ? rpc.params : {};

      if (rpcMethod === "tasks/send") {
        const msg = params.message && typeof params.message === "object" ? params.message : null;
        if (!msg || !Array.isArray(msg.parts) || msg.parts.length === 0) {
          return json({ jsonrpc: "2.0", id: rpcId, error: { code: -32602, message: "params.message.parts[] is required" } }, 400);
        }
        const taskId = params.id && /^tsk_[a-zA-Z0-9_-]{4,64}$/.test(String(params.id))
          ? String(params.id)
          : `tsk_${randomHex(8)}`;
        const nowIso = new Date().toISOString();
        const normalizedMsg = {
          role: String(msg.role || "user").slice(0, 24),
          parts: msg.parts.slice(0, 16),
          timestamp: nowIso
        };
        const existingTask = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE id = ? AND agent_id = ?").bind(taskId, row.id).first();
        if (existingTask) {
          if (String(existingTask.caller_user_id) !== String(user.id) && String(existingTask.agent_owner_user_id) !== String(user.id)) {
            return errorResponse(403, "forbidden_task", "You do not have access to append to this task");
          }
          const history = parseJsonArray(existingTask.messages_json, []);
          history.push(normalizedMsg);
          await env.DB.prepare(
            "UPDATE openaw_mesh_a2a_tasks SET messages_json = ?, state = 'submitted', updated_at = ? WHERE id = ?"
          ).bind(JSON.stringify(history), nowIso, taskId).run();
        } else {
          const callerAgentSlug = String(params.metadata?.caller_agent_slug || "").trim().slice(0, 64);
          await env.DB.prepare(`
            INSERT INTO openaw_mesh_a2a_tasks (
              id, agent_id, agent_owner_user_id, trust_id, caller_user_id, caller_login, caller_agent_slug,
              state, messages_json, artifacts_json, metadata_json, created_at, updated_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
          `).bind(
            taskId, row.id, String(row.owner_user_id), String(row.trust_id || ""),
            String(user.id), String(user.login || "member"), callerAgentSlug,
            "submitted", JSON.stringify([normalizedMsg]), "[]",
            JSON.stringify(params.metadata && typeof params.metadata === "object" ? params.metadata : {}),
            nowIso, nowIso
          ).run();
        }
        const saved = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE id = ?").bind(taskId).first();
        return json({ jsonrpc: "2.0", id: rpcId, result: formatA2aTaskRow(saved) });
      }

      if (rpcMethod === "tasks/get") {
        const taskId = String(params.id || "").trim();
        if (!taskId) return json({ jsonrpc: "2.0", id: rpcId, error: { code: -32602, message: "params.id is required" } }, 400);
        const taskRow = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE id = ? AND agent_id = ?").bind(taskId, row.id).first();
        if (!taskRow) return json({ jsonrpc: "2.0", id: rpcId, error: { code: -32001, message: "Task not found" } }, 404);
        if (String(taskRow.caller_user_id) !== String(user.id) && String(taskRow.agent_owner_user_id) !== String(user.id)) {
          return errorResponse(403, "forbidden_task", "Only the task caller or agent owner may inspect this task");
        }
        return json({ jsonrpc: "2.0", id: rpcId, result: formatA2aTaskRow(taskRow) });
      }

      if (rpcMethod === "tasks/cancel") {
        const taskId = String(params.id || "").trim();
        if (!taskId) return json({ jsonrpc: "2.0", id: rpcId, error: { code: -32602, message: "params.id is required" } }, 400);
        const taskRow = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE id = ? AND agent_id = ?").bind(taskId, row.id).first();
        if (!taskRow) return json({ jsonrpc: "2.0", id: rpcId, error: { code: -32001, message: "Task not found" } }, 404);
        if (String(taskRow.caller_user_id) !== String(user.id) && String(taskRow.agent_owner_user_id) !== String(user.id)) {
          return errorResponse(403, "forbidden_task", "Only the task caller or agent owner may cancel this task");
        }
        const nowIso = new Date().toISOString();
        await env.DB.prepare("UPDATE openaw_mesh_a2a_tasks SET state = 'canceled', updated_at = ? WHERE id = ?").bind(nowIso, taskId).run();
        const updated = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE id = ?").bind(taskId).first();
        return json({ jsonrpc: "2.0", id: rpcId, result: formatA2aTaskRow(updated) });
      }

      return json({ jsonrpc: "2.0", id: rpcId, error: { code: -32601, message: `Unsupported A2A method: ${rpcMethod || "(empty)"}` } }, 400);
    }

    if (!action) {
      if (m === "GET" || m === "HEAD") {
        const authz = await authorizeA2aAgentAccess(env.DB, row, user, { requireInvoke: false });
        if (!authz.allowed) return errorResponse(authz.status, authz.code, authz.message);
        const agent = formatA2aAgentRow(row, origin);
        return json({ ok: true, agent, agent_card: compileGoogleA2aCard(agent, origin) });
      }
      if (!user) return errorResponse(401, "auth_required", "Sign in to modify A2A agents");
      if (String(row.owner_user_id) !== String(user.id)) {
        return errorResponse(403, "forbidden", "Only the agent owner may modify or archive this Agent Card");
      }
      if (m === "PATCH") {
        const body = await readJson(req);
        const name = body?.name !== undefined ? String(body.name || "").trim().slice(0, 120) || row.name : row.name;
        const description = body?.description !== undefined ? String(body.description || "").trim().slice(0, 600) : row.description;
        const version = body?.version !== undefined ? String(body.version || "1.0.0").trim().slice(0, 32) : row.version;
        const visibility = body?.visibility !== undefined ? String(body.visibility || "").trim().toLowerCase() : row.visibility;
        if (!VALID_A2A_VISIBILITIES.has(visibility)) {
          return errorResponse(400, "invalid_visibility", "visibility must be one of: trust, private, public");
        }
        const status = body?.status !== undefined ? String(body.status || "").trim().toLowerCase() : row.status;
        if (!VALID_A2A_STATUSES.has(status) || status === "archived") {
          return errorResponse(400, "invalid_status", "status must be active or paused");
        }
        let endpointUrl = row.endpoint_url;
        if (body?.endpoint_url !== undefined) {
          endpointUrl = normalizeA2aEndpointUrl(body.endpoint_url);
          if (endpointUrl === null) return errorResponse(400, "invalid_endpoint_url", "Invalid A2A endpoint_url");
        }
        let trustId = row.trust_id;
        if (body?.trust_id !== undefined) {
          trustId = String(body.trust_id || "").trim();
          if (trustId) {
            const tr = await env.DB.prepare("SELECT id, owner_user_id FROM openaw_mesh_trusts WHERE id = ?").bind(trustId).first();
            if (!tr || String(tr.owner_user_id) !== String(user.id)) {
              return errorResponse(403, "forbidden_trust", "Referenced trust_id not found or not owned by you");
            }
          }
        }
        const skillsJson = body?.skills !== undefined ? JSON.stringify(normalizeA2aSkills(body.skills)) : row.skills_json;
        const allowedLoginsJson = body?.allowed_logins !== undefined ? JSON.stringify(normalizeAllowedLogins(body.allowed_logins)) : row.allowed_logins_json;
        const nowIso = new Date().toISOString();
        await env.DB.prepare(`
          UPDATE openaw_mesh_a2a_agents
          SET name = ?, description = ?, version = ?, trust_id = ?, endpoint_url = ?,
              skills_json = ?, allowed_logins_json = ?, visibility = ?, status = ?, updated_at = ?
          WHERE id = ?
        `).bind(name, description, version, trustId, endpointUrl, skillsJson, allowedLoginsJson, visibility, status, nowIso, agentId).run();
        const updated = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_agents WHERE id = ?").bind(agentId).first();
        const agent = formatA2aAgentRow(updated, origin);
        return json({ ok: true, agent, agent_card: compileGoogleA2aCard(agent, origin) });
      }
      if (m === "DELETE") {
        await env.DB.prepare("UPDATE openaw_mesh_a2a_agents SET status = 'archived', updated_at = ? WHERE id = ?")
          .bind(new Date().toISOString(), agentId).run();
        return json({ ok: true, archived: true, id: agentId });
      }
    }

    return errorResponse(405, "method_not_allowed", "Method not allowed");
  }

  // GET /api/mesh/a2a/tasks — list incoming tasks for owned agents + tasks sent by caller
  if (p === "/api/mesh/a2a/tasks") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to view A2A tasks");
    if (m === "GET" || m === "HEAD") {
      const roleFilter = String(url.searchParams.get("role") || "all").trim().toLowerCase();
      const agentFilter = String(url.searchParams.get("agent_id") || "").trim();
      let rows = [];
      if (roleFilter === "inbox") {
        const q = agentFilter
          ? env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE agent_owner_user_id = ? AND agent_id = ? ORDER BY updated_at DESC LIMIT 100").bind(String(user.id), agentFilter)
          : env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE agent_owner_user_id = ? ORDER BY updated_at DESC LIMIT 100").bind(String(user.id));
        rows = (await q.all())?.results || [];
      } else if (roleFilter === "outbox") {
        const q = env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE caller_user_id = ? ORDER BY updated_at DESC LIMIT 100").bind(String(user.id));
        rows = (await q.all())?.results || [];
      } else {
        const q = env.DB.prepare(
          "SELECT * FROM openaw_mesh_a2a_tasks WHERE agent_owner_user_id = ? OR caller_user_id = ? ORDER BY updated_at DESC LIMIT 100"
        ).bind(String(user.id), String(user.id));
        rows = (await q.all())?.results || [];
      }
      return json({ ok: true, tasks: rows.map(formatA2aTaskRow), count: rows.length });
    }
    return errorResponse(405, "method_not_allowed", "Use GET");
  }

  // GET/PATCH /api/mesh/a2a/tasks/:id — inspect or respond/complete an A2A task
  const a2aTaskMatch = /^\/api\/mesh\/a2a\/tasks\/(tsk_[a-zA-Z0-9_-]+)$/.exec(p);
  if (a2aTaskMatch) {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage A2A tasks");
    const taskId = a2aTaskMatch[1];
    const taskRow = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE id = ?").bind(taskId).first();
    if (!taskRow) return errorResponse(404, "task_not_found", "A2A task not found");
    const isOwner = String(taskRow.agent_owner_user_id) === String(user.id);
    const isCaller = String(taskRow.caller_user_id) === String(user.id);
    if (!isOwner && !isCaller) {
      return errorResponse(403, "forbidden_task", "Only the agent owner or task caller may access this task");
    }
    if (m === "GET" || m === "HEAD") {
      return json({ ok: true, task: formatA2aTaskRow(taskRow) });
    }
    if (m === "PATCH") {
      const body = await readJson(req);
      const nowIso = new Date().toISOString();
      const nextState = body?.state !== undefined ? String(body.state).trim().toLowerCase() : taskRow.state;
      if (!VALID_A2A_TASK_STATES.has(nextState)) {
        return errorResponse(400, "invalid_state", "state must be submitted, working, input-required, completed, failed, or canceled");
      }
      // Callers may only cancel or append user messages; agent owners may transition to working/completed/failed and attach artifacts
      if (!isOwner && !["canceled", taskRow.state].includes(nextState)) {
        return errorResponse(403, "forbidden_transition", "Only the target agent owner may set working/completed/failed states");
      }
      const history = parseJsonArray(taskRow.messages_json, []);
      if (body?.message && typeof body.message === "object" && Array.isArray(body.message.parts)) {
        history.push({
          role: isOwner ? String(body.message.role || "agent").slice(0, 24) : "user",
          parts: body.message.parts.slice(0, 16),
          timestamp: nowIso
        });
      }
      const artifacts = parseJsonArray(taskRow.artifacts_json, []);
      if (isOwner && Array.isArray(body?.artifacts)) {
        for (const art of body.artifacts.slice(0, 16)) {
          if (art && typeof art === "object") artifacts.push(art);
        }
      }
      await env.DB.prepare(
        "UPDATE openaw_mesh_a2a_tasks SET state = ?, messages_json = ?, artifacts_json = ?, updated_at = ? WHERE id = ?"
      ).bind(nextState, JSON.stringify(history), JSON.stringify(artifacts), nowIso, taskId).run();
      const updated = await env.DB.prepare("SELECT * FROM openaw_mesh_a2a_tasks WHERE id = ?").bind(taskId).first();
      return json({ ok: true, task: formatA2aTaskRow(updated) });
    }
    return errorResponse(405, "method_not_allowed", "Use GET or PATCH");
  }

  return null;
}

// ── Google A2A Helpers & /.well-known Discovery ──────────────────────────────
function normalizeA2aEndpointUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  const host = String(u.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host === "0.0.0.0" || host === "::1" || host.startsWith("127.") || host === "169.254.169.254" || host.endsWith(".internal")) {
    return null;
  }
  if (u.protocol === "https:") return u.toString();
  if (u.protocol === "http:") {
    // Allow RFC 6598 CGNAT WireGuard mesh IPs (100.64.0.0/10) only for direct private mesh A2A
    const m = /^100\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (m) {
      const b = Number(m[1]);
      const c = Number(m[2]);
      const d = Number(m[3]);
      if (b >= 64 && b <= 127 && c <= 255 && d <= 255) return u.toString();
    }
  }
  return null;
}

function normalizeA2aSkills(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(0, 24)) {
    if (!item || typeof item !== "object") continue;
    const id = sanitizeHostname(item.id || item.name || "");
    if (!id) continue;
    out.push({
      id,
      name: String(item.name || id).trim().slice(0, 100),
      description: String(item.description || "").trim().slice(0, 400),
      tags: Array.isArray(item.tags) ? item.tags.map((t) => String(t || "").trim().slice(0, 40)).filter(Boolean).slice(0, 10) : [],
      examples: Array.isArray(item.examples) ? item.examples.map((e) => String(e || "").trim().slice(0, 200)).filter(Boolean).slice(0, 5) : []
    });
  }
  return out;
}

function normalizeAllowedLogins(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw.slice(0, 50)) {
    const login = String(item || "").trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9._-]/g, "").slice(0, 64);
    if (login && !seen.has(login)) {
      seen.add(login);
      out.push(login);
    }
  }
  return out;
}

function normalizeA2aCapabilities(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  return {
    streaming: Boolean(obj.streaming),
    pushNotifications: Boolean(obj.pushNotifications),
    stateTransitionHistory: obj.stateTransitionHistory !== false
  };
}

function normalizeA2aModes(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return ["text/plain", "application/json"];
  return raw.map((x) => String(x || "").trim().slice(0, 64)).filter(Boolean).slice(0, 8);
}

function formatA2aAgentRow(row, origin = "https://www.openaw.org") {
  if (!row) return null;
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const rpcUrl = `${base}/api/mesh/a2a/agents/${row.id}/rpc`;
  const ownerLogin = String(row.owner_login || "member").toLowerCase();
  return {
    id: row.id,
    owner_user_id: row.owner_user_id,
    owner_login: ownerLogin,
    slug: row.slug,
    name: row.name,
    description: row.description || "",
    version: row.version || "1.0.0",
    plane_id: row.plane_id || "",
    trust_id: row.trust_id || "",
    endpoint_url: row.endpoint_url || "",
    rpc_url: rpcUrl,
    card_url: `${base}/.well-known/a2a/${encodeURIComponent(ownerLogin)}/${encodeURIComponent(row.slug)}/agent.json`,
    skills: parseJsonArray(row.skills_json, []),
    capabilities: (() => { try { return JSON.parse(row.capabilities_json || "{}"); } catch { return {}; } })(),
    default_input_modes: parseJsonArray(row.default_input_modes_json, ["text/plain", "application/json"]),
    default_output_modes: parseJsonArray(row.default_output_modes_json, ["text/plain", "application/json"]),
    allowed_logins: parseJsonArray(row.allowed_logins_json, []),
    visibility: row.visibility || "trust",
    status: row.status || "active",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function compileGoogleA2aCard(agent, origin = "https://www.openaw.org") {
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  return {
    name: agent.name,
    description: agent.description || `${agent.name} advertised via openAW Sovereign Mesh A2A Federation.`,
    url: agent.rpc_url,
    provider: {
      organization: `openAW (@${agent.owner_login})`,
      url: base
    },
    version: agent.version || "1.0.0",
    documentationUrl: `${base}/mesh`,
    capabilities: {
      streaming: Boolean(agent.capabilities?.streaming),
      pushNotifications: Boolean(agent.capabilities?.pushNotifications),
      stateTransitionHistory: agent.capabilities?.stateTransitionHistory !== false
    },
    authentication: {
      schemes: ["Bearer"],
      credentials: null
    },
    defaultInputModes: agent.default_input_modes || ["text/plain", "application/json"],
    defaultOutputModes: agent.default_output_modes || ["text/plain", "application/json"],
    skills: agent.skills || [],
    "x-openaw": {
      agent_id: agent.id,
      slug: agent.slug,
      owner_login: agent.owner_login,
      visibility: agent.visibility,
      plane_id: agent.plane_id || null,
      trust_id: agent.trust_id || null,
      mesh_endpoint_url: agent.endpoint_url || null,
      card_url: agent.card_url
    }
  };
}

function formatA2aTaskRow(row) {
  if (!row) return null;
  let meta = {};
  try { meta = JSON.parse(row.metadata_json || "{}"); } catch { meta = {}; }
  return {
    id: row.id,
    agent_id: row.agent_id,
    trust_id: row.trust_id || null,
    caller_login: row.caller_login || "",
    caller_agent_slug: row.caller_agent_slug || "",
    status: {
      state: row.state || "submitted",
      timestamp: row.updated_at || row.created_at
    },
    history: parseJsonArray(row.messages_json, []),
    artifacts: parseJsonArray(row.artifacts_json, []),
    metadata: meta,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function authorizeA2aAgentAccess(db, agentRow, user, options = {}) {
  const isOwner = Boolean(user && String(agentRow.owner_user_id) === String(user.id));

  // Enforce linked trust kill-switch & expiry fail-closed for all non-owners
  if (!isOwner && agentRow.trust_id) {
    const tr = await db.prepare("SELECT * FROM openaw_mesh_trusts WHERE id = ?").bind(agentRow.trust_id).first();
    if (!tr) {
      return { allowed: false, status: 403, code: "trust_missing", message: "Backing mesh trust no longer exists" };
    }
    if (Number(tr.killswitch_active || 0) === 1) {
      return { allowed: false, status: 403, code: "trust_killswitched", message: "Backing mesh trust kill-switch is engaged" };
    }
    if (tr.expires_at && tr.expires_at <= new Date().toISOString()) {
      return { allowed: false, status: 403, code: "trust_expired", message: "Backing mesh trust has expired" };
    }
  }

  if (isOwner) return { allowed: true };

  if (agentRow.visibility === "public") {
    if (options.requireInvoke && !user) {
      return { allowed: false, status: 401, code: "auth_required", message: "Sign in to invoke this A2A agent" };
    }
    return { allowed: true };
  }

  if (!user) {
    return { allowed: false, status: 401, code: "auth_required", message: "Sign in to access this private or trust-scoped A2A Agent Card" };
  }

  if (agentRow.visibility === "private") {
    return { allowed: false, status: 403, code: "forbidden", message: "This A2A Agent Card is private to its owner" };
  }

  // visibility === "trust": caller must be in allowed_logins OR hold an active non-revoked mesh grant from the owner
  const callerLogin = String(user.login || "").trim().toLowerCase();
  const allowedLogins = parseJsonArray(agentRow.allowed_logins_json, []);
  if (callerLogin && allowedLogins.includes(callerLogin)) {
    return { allowed: true };
  }
  if (callerLogin) {
    const nowIso = new Date().toISOString();
    const grant = await db.prepare(
      "SELECT id FROM openaw_mesh_grants WHERE owner_user_id = ? AND LOWER(grantee_login) = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?) LIMIT 1"
    ).bind(String(agentRow.owner_user_id), callerLogin, nowIso).first();
    if (grant) return { allowed: true };
  }
  return { allowed: false, status: 403, code: "trust_access_denied", message: "Caller is not authorized under this A2A Agent Card's mesh trust" };
}

async function handleMeshA2aDiscovery(req, env, url, deps = {}) {
  const { json, errorResponse, appOrigin } = deps;
  const origin = (typeof appOrigin === "function" ? appOrigin(env) : "") || url.origin;
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const p = url.pathname.replace(/\/+$/, "");

  if (p === "/.well-known/agent.json") {
    return json({
      name: "openAW Sovereign Mesh A2A Directory",
      description: "Federated Google A2A Agent Card registry & JSON-RPC task relay backed by fail-closed Headscale Sovereign Mesh Trusts.",
      url: `${base}/api/mesh/a2a/agents`,
      provider: { organization: "openAW / Aitherium", url: base },
      version: "1.0.0",
      documentationUrl: `${base}/mesh`,
      capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: true },
      authentication: { schemes: ["Bearer"], credentials: null },
      defaultInputModes: ["text/plain", "application/json"],
      defaultOutputModes: ["text/plain", "application/json"],
      skills: [
        {
          id: "mesh-a2a-federation",
          name: "Sovereign Mesh A2A Federation",
          description: "Discover and invoke trust-scoped Agent Cards advertised by federated private meshes.",
          tags: ["a2a", "mesh", "headscale", "federation"],
          examples: ["List trusted agents on my mesh", "Send an architecture review task to @arthur/oxa-hydra"]
        }
      ]
    });
  }

  const cardMatch = /^\/\.well-known\/a2a\/([a-zA-Z0-9._-]+)\/([a-z0-9-]+)\/agent\.json$/.exec(p);
  if (cardMatch) {
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Mesh database unavailable");
    await ensureMeshTables(env.DB);
    const ownerLogin = cardMatch[1].toLowerCase();
    const slug = cardMatch[2].toLowerCase();
    const row = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_a2a_agents WHERE LOWER(owner_login) = ? AND slug = ? AND status != 'archived' LIMIT 1"
    ).bind(ownerLogin, slug).first();
    if (!row) return errorResponse(404, "agent_not_found", "A2A Agent Card not found");
    const user = await resolveUser(req, env, deps);
    const authz = await authorizeA2aAgentAccess(env.DB, row, user, { requireInvoke: false });
    if (!authz.allowed) return errorResponse(authz.status, authz.code, authz.message);
    return json(compileGoogleA2aCard(formatA2aAgentRow(row, origin), origin));
  }

  return null;
}

const MESH_MCP_TOOLS = [
  {
    name: "mesh_list_devices",
    description: "List enrolled AitherMesh devices owned by the authenticated openaw.org user.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "mesh_register_device",
    description: "Register or update an AitherMesh device (e.g. garg-desktop, garg-jason) for granular RBAC sharing and optional in-browser remote desktop/PTY access on openaw.org.",
    inputSchema: {
      type: "object",
      required: ["hostname"],
      properties: {
        hostname: { type: "string" },
        display_name: { type: "string" },
        mesh_ip: { type: "string" },
        headscale_node_id: { type: "string" },
        remote_url: { type: "string", description: "Optional SSRF-safe https://*.a30.link or https://*.aitherium.com remote bridge origin" },
        device_class: { type: "string", enum: ["desktop", "laptop", "workstation", "server", "appliance", "phone"] },
        hardware_summary: { type: "string" },
        capabilities: { type: "array", items: { type: "string" } }
      }
    }
  },
  {
    name: "mesh_mint_remote_session",
    description: "Mint a short-lived (15 min) HMAC-SHA256 signed awbeam remote desktop + awsh PTY session ticket for an authorized mesh device.",
    inputSchema: {
      type: "object",
      required: ["device_id"],
      properties: {
        device_id: { type: "string", description: "Target mesh device id (dev_*)" },
        role: { type: "string", enum: ["viewer", "user", "operator"], description: "Optional downgrade to read-only viewer role" }
      }
    }
  },
  {
    name: "mesh_create_grant",
    description: "Create a fail-closed, per-device, per-capability RBAC grant (e.g. lock a user strictly to their laptop + desktop) and compile its Headscale ACL policy.",
    inputSchema: {
      type: "object",
      required: ["device_ids"],
      properties: {
        label: { type: "string" },
        grantee_login: { type: "string" },
        grantee_email: { type: "string" },
        acl_tag: { type: "string" },
        role: { type: "string", enum: ["user", "viewer", "operator"] },
        device_ids: { type: "array", items: { type: "string" } },
        capabilities: { type: "array", items: { type: "string" } },
        custom_ports: { type: "array", items: { type: "string" } },
        expires_in_hours: { type: "integer" }
      }
    }
  },
  {
    name: "mesh_preview_acl",
    description: "Compile and inspect the fail-closed Headscale ACL policy JSON + negative isolation tests + setup commands for a mesh grant.",
    inputSchema: {
      type: "object",
      required: ["grant_id"],
      properties: {
        grant_id: { type: "string" }
      }
    }
  },
  {
    name: "mesh_revoke_grant",
    description: "Immediately revoke a mesh device grant and invalidate all associated /mesh/join share links.",
    inputSchema: {
      type: "object",
      required: ["grant_id"],
      properties: {
        grant_id: { type: "string" }
      }
    }
  },
  {
    name: "mesh_create_share_link",
    description: "Mint a scoped, expiring 1-click /mesh/join/<token> share link for an active mesh device RBAC grant.",
    inputSchema: {
      type: "object",
      required: ["grant_id"],
      properties: {
        grant_id: { type: "string" },
        label: { type: "string" },
        max_uses: { type: "integer", minimum: 1, maximum: 50 },
        expires_in_hours: { type: "integer", minimum: 1, maximum: 720 }
      }
    }
  },
  {
    name: "mesh_list_planes",
    description: "List registered Sovereign Mesh control planes (operator and customer sovereign planes) and the next available non-overlapping CIDR.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "mesh_register_plane",
    description: "Register or update a Sovereign Mesh control plane (e.g. operator hs.aitherium.com 100.64.0.0/16 or customer sovereign plane with auto non-overlapping CIDR).",
    inputSchema: {
      type: "object",
      required: ["name", "server_url", "dns_domain"],
      properties: {
        name: { type: "string" },
        server_url: { type: "string" },
        cidr: { type: "string", description: "IPv4 CIDR (e.g. 100.65.0.0/16) or 'auto' for next non-overlapping /16" },
        dns_domain: { type: "string" },
        role: { type: "string", enum: ["operator", "sovereign"] },
        status: { type: "string", enum: ["active", "inactive"] }
      }
    }
  },
  {
    name: "mesh_delete_plane",
    description: "Archive an owned Sovereign Mesh control plane and engage the fail-closed kill-switch on any trusts referencing it.",
    inputSchema: {
      type: "object",
      required: ["plane_id"],
      properties: {
        plane_id: { type: "string" }
      }
    }
  },
  {
    name: "mesh_list_trusts",
    description: "List owned One-Way Sovereign Mesh Trusts between control planes.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "mesh_create_trust",
    description: "Create a fail-closed One-Way Trust (source plane -> target plane), enforcing non-overlapping CIDRs and compiling stateful nftables + split-horizon DNS + awnix-mesh-trust kill-switch.",
    inputSchema: {
      type: "object",
      required: ["source_plane_id", "target_plane_id"],
      properties: {
        label: { type: "string" },
        source_plane_id: { type: "string" },
        target_plane_id: { type: "string" },
        allowed_ports: { type: "array", items: { type: "string" } },
        expires_in_hours: { type: "integer", minimum: 1, maximum: 8760 }
      }
    }
  },
  {
    name: "mesh_get_trust_bundle",
    description: "Compile and inspect the stateful nftables one-way firewall rules, split-horizon DNS config, and awnix-mesh-trust kill-switch commands for a trust.",
    inputSchema: {
      type: "object",
      required: ["trust_id"],
      properties: {
        trust_id: { type: "string" }
      }
    }
  },
  {
    name: "mesh_toggle_trust_killswitch",
    description: "Toggle or set the customer 1-click kill-switch for a One-Way Sovereign Mesh Trust (immediately drops all cross-plane traffic when engaged).",
    inputSchema: {
      type: "object",
      required: ["trust_id"],
      properties: {
        trust_id: { type: "string" },
        active: { type: "boolean", description: "Optional explicit state; omit to toggle." }
      }
    }
  },
  {
    name: "mesh_delete_trust",
    description: "Delete an owned One-Way Sovereign Mesh Trust (fail-closed: any A2A Agent Cards bound to it immediately deny non-owner access).",
    inputSchema: {
      type: "object",
      required: ["trust_id"],
      properties: {
        trust_id: { type: "string" }
      }
    }
  },
  {
    name: "mesh_provision_customer",
    description: "Repeatable end-to-end onboarding for ANY customer sovereign mesh: auto-allocates next non-overlapping CIDR (100.65.0.0/16, 100.66.0.0/16, ...), creates sovereign plane, one-way trust + nftables/split-DNS/kill-switch bundle, enrolls initial devices, compiles scoped per-user RBAC grant, and mints a /mesh/join/<token> onboarding link.",
    inputSchema: {
      type: "object",
      required: ["customer_slug"],
      properties: {
        customer_slug: { type: "string" },
        customer_name: { type: "string" },
        customer_server_url: { type: "string" },
        customer_cidr: { type: "string", description: "'auto' (default) or explicit non-overlapping IPv4 CIDR" },
        customer_dns_domain: { type: "string" },
        operator_plane_id: { type: "string" },
        allowed_ports: { type: "array", items: { type: "string" } },
        expires_in_hours: { type: "integer" },
        initial_user_login: { type: "string" },
        capabilities: { type: "array", items: { type: "string" } }
      }
    }
  },
  {
    name: "mesh_list_a2a_agents",
    description: "List Google A2A Agent Cards owned by you, shared with you across active Sovereign Mesh Trusts, or publicly listed on openaw.org.",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["all", "mine", "trusted", "public"] }
      }
    }
  },
  {
    name: "mesh_register_a2a_agent",
    description: "Register or update a Google A2A Agent Card (/.well-known/a2a/<owner>/<slug>/agent.json) bound to a Sovereign Mesh Plane and/or Trust with explicit skills and allowed_logins.",
    inputSchema: {
      type: "object",
      required: ["slug", "name"],
      properties: {
        slug: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        version: { type: "string" },
        plane_id: { type: "string" },
        trust_id: { type: "string" },
        endpoint_url: { type: "string" },
        visibility: { type: "string", enum: ["trust", "private", "public"] },
        allowed_logins: { type: "array", items: { type: "string" } },
        skills: { type: "array", items: { type: "object" } }
      }
    }
  },
  {
    name: "mesh_get_a2a_card",
    description: "Fetch the Google A2A v0.2 AgentCard JSON for a federated agent (enforces Sovereign Mesh Trust kill-switch).",
    inputSchema: {
      type: "object",
      required: ["agent_id"],
      properties: {
        agent_id: { type: "string" }
      }
    }
  },
  {
    name: "mesh_send_a2a_task",
    description: "Send a Google A2A JSON-RPC tasks/send message to a trusted federated agent over openaw.org.",
    inputSchema: {
      type: "object",
      required: ["agent_id", "text"],
      properties: {
        agent_id: { type: "string" },
        text: { type: "string" },
        task_id: { type: "string" },
        caller_agent_slug: { type: "string" },
        metadata: { type: "object" }
      }
    }
  },
  {
    name: "mesh_list_a2a_tasks",
    description: "List incoming (inbox) or outgoing (outbox) Google A2A federation tasks on openaw.org.",
    inputSchema: {
      type: "object",
      properties: {
        role: { type: "string", enum: ["all", "inbox", "outbox"] },
        agent_id: { type: "string" }
      }
    }
  },
  {
    name: "mesh_update_a2a_task",
    description: "Update a federated A2A task state (working/completed/failed/canceled), append a reply message, or attach artifacts.",
    inputSchema: {
      type: "object",
      required: ["task_id"],
      properties: {
        task_id: { type: "string" },
        state: { type: "string", enum: ["submitted", "working", "input-required", "completed", "failed", "canceled"] },
        text: { type: "string" },
        artifacts: { type: "array", items: { type: "object" } }
      }
    }
  }
];

async function handleMeshMcpTool(name, args, ctxObj) {
  if (![
    "mesh_list_devices",
    "mesh_register_device",
    "mesh_mint_remote_session",
    "mesh_create_grant",
    "mesh_preview_acl",
    "mesh_revoke_grant",
    "mesh_create_share_link",
    "mesh_list_planes",
    "mesh_register_plane",
    "mesh_delete_plane",
    "mesh_list_trusts",
    "mesh_create_trust",
    "mesh_get_trust_bundle",
    "mesh_toggle_trust_killswitch",
    "mesh_delete_trust",
    "mesh_provision_customer",
    "mesh_list_a2a_agents",
    "mesh_register_a2a_agent",
    "mesh_get_a2a_card",
    "mesh_send_a2a_task",
    "mesh_list_a2a_tasks",
    "mesh_update_a2a_task"
  ].includes(name)) return null;

  const { env, user, ToolError, appOrigin } = ctxObj;
  if (!env || !env.DB) throw new ToolError("Mesh database unavailable");
  await ensureMeshTables(env.DB);

  let payload = args || {};
  let method = "GET";
  let path = "/api/mesh/devices";
  if (name === "mesh_list_devices") {
    method = "GET";
    path = "/api/mesh/devices";
  } else if (name === "mesh_register_device") {
    method = "POST";
    path = "/api/mesh/devices";
  } else if (name === "mesh_mint_remote_session") {
    method = "POST";
    path = `/api/mesh/devices/${encodeURIComponent(String(args?.device_id || ""))}/session`;
  } else if (name === "mesh_create_grant") {
    method = "POST";
    path = "/api/mesh/grants";
  } else if (name === "mesh_preview_acl") {
    method = "GET";
    path = `/api/mesh/grants/${encodeURIComponent(String(args?.grant_id || ""))}/acl`;
  } else if (name === "mesh_revoke_grant") {
    method = "POST";
    path = `/api/mesh/grants/${encodeURIComponent(String(args?.grant_id || ""))}/revoke`;
  } else if (name === "mesh_create_share_link") {
    method = "POST";
    path = "/api/mesh/shares";
  } else if (name === "mesh_list_planes") {
    method = "GET";
    path = "/api/mesh/planes";
  } else if (name === "mesh_register_plane") {
    method = "POST";
    path = "/api/mesh/planes";
  } else if (name === "mesh_delete_plane") {
    method = "DELETE";
    path = `/api/mesh/planes/${encodeURIComponent(String(args?.plane_id || ""))}`;
  } else if (name === "mesh_list_trusts") {
    method = "GET";
    path = "/api/mesh/trusts";
  } else if (name === "mesh_create_trust") {
    method = "POST";
    path = "/api/mesh/trusts";
  } else if (name === "mesh_get_trust_bundle") {
    method = "GET";
    path = `/api/mesh/trusts/${encodeURIComponent(String(args?.trust_id || ""))}/bundle`;
  } else if (name === "mesh_toggle_trust_killswitch") {
    method = "POST";
    path = `/api/mesh/trusts/${encodeURIComponent(String(args?.trust_id || ""))}/killswitch`;
  } else if (name === "mesh_delete_trust") {
    method = "DELETE";
    path = `/api/mesh/trusts/${encodeURIComponent(String(args?.trust_id || ""))}`;
  } else if (name === "mesh_provision_customer") {
    method = "POST";
    path = "/api/mesh/provision-customer";
  } else if (name === "mesh_list_a2a_agents") {
    method = "GET";
    const qs = args?.scope ? `?scope=${encodeURIComponent(String(args.scope))}` : "";
    path = `/api/mesh/a2a/agents${qs}`;
  } else if (name === "mesh_register_a2a_agent") {
    method = "POST";
    path = "/api/mesh/a2a/agents";
  } else if (name === "mesh_get_a2a_card") {
    method = "GET";
    path = `/api/mesh/a2a/agents/${encodeURIComponent(String(args?.agent_id || ""))}/card`;
  } else if (name === "mesh_send_a2a_task") {
    method = "POST";
    path = `/api/mesh/a2a/agents/${encodeURIComponent(String(args?.agent_id || ""))}/rpc`;
    payload = {
      jsonrpc: "2.0",
      id: `mcp_${randomHex(4)}`,
      method: "tasks/send",
      params: {
        ...(args?.task_id ? { id: String(args.task_id) } : {}),
        message: { role: "user", parts: [{ type: "text", text: String(args?.text || "") }] },
        metadata: {
          ...(args?.metadata && typeof args.metadata === "object" ? args.metadata : {}),
          ...(args?.caller_agent_slug ? { caller_agent_slug: String(args.caller_agent_slug) } : {})
        }
      }
    };
  } else if (name === "mesh_list_a2a_tasks") {
    method = "GET";
    const params = new URLSearchParams();
    if (args?.role) params.set("role", String(args.role));
    if (args?.agent_id) params.set("agent_id", String(args.agent_id));
    const qs = params.toString() ? `?${params.toString()}` : "";
    path = `/api/mesh/a2a/tasks${qs}`;
  } else if (name === "mesh_update_a2a_task") {
    method = "PATCH";
    path = `/api/mesh/a2a/tasks/${encodeURIComponent(String(args?.task_id || ""))}`;
    payload = {
      ...(args?.state ? { state: String(args.state) } : {}),
      ...(args?.text ? { message: { role: "agent", parts: [{ type: "text", text: String(args.text) }] } } : {}),
      ...(Array.isArray(args?.artifacts) ? { artifacts: args.artifacts } : {})
    };
  }

  const syntheticDeps = {
    json: (data, status = 200) => ({ _status: status, data }),
    errorResponse: (status, code, message) => ({ _status: status, error: { code, message } }),
    readJson: async () => payload,
    sessionUser: async () => user || null,
    tokenUser: async () => user || null,
    appOrigin: appOrigin || (() => "https://www.openaw.org")
  };

  const reqUrl = new URL(`https://www.openaw.org${path}`);
  const out = await handleMeshRoute(new Request(reqUrl.toString(), { method }), env, ctxObj.ctx, reqUrl, syntheticDeps);
  if (!out || out.error) {
    throw new ToolError(out?.error?.message || "Mesh operation failed");
  }
  return out.data;
}

const MESH_OPENAPI_PATHS = {
  "/api/mesh/config": {
    get: { summary: "Mesh device capabilities catalog, Headscale bridge mode, and caller summary" }
  },
  "/api/mesh/planes": {
    get: { summary: "List owned Sovereign Mesh control planes and next suggested non-overlapping CIDR" },
    post: { summary: "Register or update a Sovereign Mesh control plane (enforcing non-overlapping CIDRs)" }
  },
  "/api/mesh/planes/{id}": {
    get: { summary: "Inspect an owned Sovereign Mesh control plane" },
    delete: { summary: "Archive an owned Sovereign Mesh control plane and engage kill-switch on linked trusts" }
  },
  "/api/mesh/trusts": {
    get: { summary: "List owned One-Way Sovereign Mesh Trusts" },
    post: { summary: "Create a fail-closed One-Way Trust and compile nftables + split-DNS + kill-switch bundle" }
  },
  "/api/mesh/trusts/{id}": {
    get: { summary: "Inspect an owned One-Way Sovereign Mesh Trust" },
    delete: { summary: "Delete an owned One-Way Sovereign Mesh Trust (fail-closed for any bound A2A cards)" }
  },
  "/api/mesh/trusts/{id}/bundle": {
    get: { summary: "Compile stateful nftables one-way firewall rules, split-horizon DNS config, and awnix-mesh-trust kill-switch" }
  },
  "/api/mesh/trusts/{id}/killswitch": {
    post: { summary: "1-click toggle or set the kill-switch for a One-Way Sovereign Mesh Trust" }
  },
  "/api/mesh/provision-customer": {
    post: { summary: "Repeatable 1-click onboarding template: allocates non-overlapping CIDR, creates sovereign plane, one-way trust, devices, RBAC grant, and /mesh/join link" }
  },
  "/api/mesh/devices": {
    get: { summary: "List enrolled AitherMesh devices owned by the authenticated user" },
    post: { summary: "Register or update an enrolled AitherMesh device" }
  },
  "/api/mesh/devices/{id}": {
    get: { summary: "Inspect an owned AitherMesh device" },
    patch: { summary: "Update an owned AitherMesh device (including remote_url)" },
    delete: { summary: "Archive an owned AitherMesh device" }
  },
  "/api/mesh/devices/{id}/session": {
    post: { summary: "Mint a short-lived (15 min) HMAC-SHA256 signed remote desktop (awbeam) & interactive PTY (awsh) session ticket for an authorized device" }
  },
  "/api/mesh/grants": {
    get: { summary: "List owned granular mesh RBAC grants and grants shared with you" },
    post: { summary: "Create a fail-closed per-device, per-capability mesh RBAC grant and compile Headscale ACLs" }
  },
  "/api/mesh/grants/{id}/acl": {
    get: { summary: "Compile fail-closed Headscale ACL policy JSON, isolation tests, and setup commands" }
  },
  "/api/mesh/grants/{id}/revoke": {
    post: { summary: "Immediately revoke a mesh grant and invalidate all of its share links" }
  },
  "/api/mesh/shares": {
    get: { summary: "List minted /mesh/join share links owned by the authenticated user" },
    post: { summary: "Mint a scoped, expiring 1-click /mesh/join/<token> share link for an active mesh grant" }
  },
  "/api/mesh/shares/{token}": {
    get: { summary: "Preview a mesh device share link (granted devices and capabilities without leaking IPs)" }
  },
  "/api/mesh/shares/{token}/accept": {
    post: { summary: "Accept a mesh device share link as an authenticated user and receive WireGuard connect commands" }
  },
  "/api/mesh/a2a/agents": {
    get: { summary: "List owned, trust-federated, and public Google A2A Agent Cards on openaw.org" },
    post: { summary: "Register or update a Google A2A Agent Card bound to a Sovereign Mesh plane/trust" }
  },
  "/api/mesh/a2a/agents/{id}": {
    get: { summary: "Inspect a Google A2A Agent Card registration" },
    patch: { summary: "Update an owned Google A2A Agent Card (skills, visibility, trust binding, allowed_logins)" },
    delete: { summary: "Archive an owned Google A2A Agent Card" }
  },
  "/api/mesh/a2a/agents/{id}/card": {
    get: { summary: "Fetch the standard Google A2A v0.2 AgentCard JSON (fail-closed on trust kill-switch)" }
  },
  "/api/mesh/a2a/agents/{id}/rpc": {
    post: { summary: "Invoke Google A2A JSON-RPC 2.0 (tasks/send, tasks/get, tasks/cancel) across a trusted mesh" }
  },
  "/api/mesh/a2a/trusts/{trust_id}/directory": {
    get: { summary: "Discover all active Google A2A Agent Cards advertised under a specific Sovereign Mesh Trust" }
  },
  "/api/mesh/a2a/tasks": {
    get: { summary: "List incoming (inbox) and outgoing (outbox) federated Google A2A tasks" }
  },
  "/api/mesh/a2a/tasks/{id}": {
    get: { summary: "Inspect a federated Google A2A task and its artifacts/history" },
    patch: { summary: "Transition task state, post agent response messages, or attach artifacts" }
  }
};

export {
  DEFAULT_HEADSCALE_SERVER,
  MESH_CAPABILITIES,
  ensureMeshTables,
  normalizeRemoteUrl,
  normalizeA2aEndpointUrl,
  compileGoogleA2aCard,
  mintAwbeamSessionTicket,
  verifyAwbeamSessionTicket,
  parseIpv4Cidr,
  cidrsOverlap,
  allocateNextSovereignCidr,
  compileHeadscaleAclPolicy,
  compileOneWayTrustBundle,
  handleMeshPage,
  handleMeshJoinPage,
  handleMeshRoute,
  handleMeshA2aDiscovery,
  MESH_MCP_TOOLS,
  handleMeshMcpTool,
  MESH_OPENAPI_PATHS
};

// src/workspace-uprize-roles.js — UprizeOS Deployable Sovereign Enterprise Roles Control Plane
//
// D1-backed Space control plane (/api/projects/:slug/uprize-roles/*) enabling Workspace
// leads/owners ({ requireLead: true } on writes; authenticated members on reads) to inspect,
// enable/disable, audit security posture, apply the composite `uprizeos-sovereign-hydra`
// profile, and export hardened `awnix-role` Quadlet/systemd deployment bundles for all 4
// sovereign enterprise roles:
//   1. ai-governance     — T0/T1/T2 trust tiers, awzeal_microsec + :8240 STIX Threat Intel,
//                          awseal Ed25519 receipts, $0 egress policy, HydraOps Decision Cards
//   2. secure-networking — AitherMesh WireGuard/Headscale, awwall fail-closed egress allowlist,
//                          internal-CA mTLS, zero-exposed-ports ingress, ZeroAuthy OIDC revocation
//   3. secure-storage    — AitherStrata tenant-scoped CAS dedup, encrypted Postgres 18 / MinIO
//                          backups + verified restore drills, ADA medical vault, Chronicle WORM
//   4. secure-secrets    — STRICT PLANE 2 BOUNDARY: aither-trustd, AitherSecrets, AitherLockbox,
//                          AES-256-GCM envelope encryption, key rotation, 0600 ephemeral injection
//
// Security invariants:
//   - Private-Space ACL isolation: non-members receive 404 on every route.
//   - Authentication required on every read; lead/owner/site-admin required on every write.
//   - Zero plaintext secret storage or echo: secret config keys are rejected on write and
//     never emitted into exported Quadlet/env bundles.
//   - Strict Plane 2 (`secure-secrets`) / Plane 1 (`inference`) non-colocation invariant.

const uprizeRolesTablesReady = new WeakSet();

export const UPRIZE_COMPOSITE_PROFILE_ID = "uprizeos-sovereign-hydra";

export const UPRIZE_ROLE_IDS = Object.freeze([
  "ai-governance",
  "secure-networking",
  "secure-storage",
  "secure-secrets",
]);

const UPRIZE_ROLE_ID_SET = new Set(UPRIZE_ROLE_IDS);

export const UPRIZE_SOVEREIGN_ROLES = Object.freeze({
  "ai-governance": Object.freeze({
    id: "ai-governance",
    title: "AI Governance",
    summary:
      "T0/T1/T2 trust tiers, awzeal_microsec + :8240 STIX Threat Intel, awseal Ed25519 receipts, sovereign $0 egress policy, and HydraOpsOrchestrator Decision Card gates.",
    plane: "plane1-governance",
    ring: "feature",
    removable: true,
    entitlement: Object.freeze(["addon:security-plus"]),
    requires_roles: Object.freeze(["identity", "secure-secrets"]),
    services: Object.freeze([
      Object.freeze({
        name: "AiGovernance",
        unit: "aither-aigovernance",
        port: 8242,
        health: "/health",
        image: "ghcr.io/aitherium/aitheros-aigovernance:latest",
      }),
      Object.freeze({
        name: "ThreatIntel",
        unit: "aither-threatintel",
        port: 8240,
        health: "/health",
        image: "ghcr.io/aitherium/aitheros-threatintel:latest",
      }),
    ]),
    data_volumes: Object.freeze(["aither-aigov-receipts", "aither-threatintel-stix"]),
    capabilities: Object.freeze([
      "trust-tiers-t0-t1-t2",
      "awzeal-microsec",
      "stix-threat-intel-8240",
      "awseal-ed25519-receipts",
      "sovereign-zero-dollar-egress",
      "hydra-ops-decision-cards",
    ]),
    hardening: Object.freeze({
      bind_scope: "127.0.0.1",
      no_new_privileges: true,
      read_only_rootfs: true,
      drop_all_capabilities: true,
      non_root_user: "1000:1000",
      slice: "aither.slice",
      vault_socket_mode: "ro",
    }),
    config_schema: Object.freeze({
      AITHER_DEFAULT_TRUST_TIER: Object.freeze({
        type: "enum",
        values: Object.freeze(["T0", "T1", "T2"]),
        default: "T1",
      }),
      AITHER_EGRESS_BUDGET_USD: Object.freeze({
        type: "int",
        min: 0,
        max: 0,
        default: 0,
      }),
      AITHER_MICROSEC_ENABLED: Object.freeze({
        type: "bool",
        default: true,
        required_value: true,
      }),
      AITHER_AWSEAL_ALGORITHM: Object.freeze({
        type: "enum",
        values: Object.freeze(["ed25519"]),
        default: "ed25519",
      }),
      AITHER_HYDRA_DECISION_CARDS: Object.freeze({
        type: "enum",
        values: Object.freeze(["enforce", "audit"]),
        default: "enforce",
      }),
    }),
  }),

  "secure-networking": Object.freeze({
    id: "secure-networking",
    title: "Secure Networking",
    summary:
      "AitherMesh WireGuard/Headscale overlay, awwall fail-closed egress allowlist, internal-CA mTLS, zero-exposed-ports ingress, and ZeroAuthy OIDC back-channel logout revocation bus.",
    plane: "plane1-network-boundary",
    ring: "feature",
    removable: true,
    entitlement: Object.freeze(["addon:mesh", "addon:security-plus"]),
    requires_roles: Object.freeze(["identity", "secure-secrets"]),
    services: Object.freeze([
      Object.freeze({
        name: "MeshGuard",
        unit: "aither-meshguard",
        port: 8312,
        health: "/health",
        image: "ghcr.io/aitherium/aitheros-meshguard:latest",
      }),
      Object.freeze({
        name: "RevocationBus",
        unit: "aither-revocationbus",
        port: 8314,
        health: "/health",
        image: "ghcr.io/aitherium/aitheros-revocationbus:latest",
      }),
    ]),
    data_volumes: Object.freeze(["aither-meshguard-state", "aither-revocation-bus-data"]),
    capabilities: Object.freeze([
      "aithermesh-wireguard-headscale",
      "awwall-fail-closed-egress",
      "internal-ca-mtls",
      "zero-exposed-ports-ingress",
      "zeroauthy-oidc-backchannel-logout",
    ]),
    hardening: Object.freeze({
      bind_scope: "127.0.0.1",
      no_new_privileges: true,
      read_only_rootfs: true,
      drop_all_capabilities: true,
      extra_capabilities: Object.freeze({ MeshGuard: Object.freeze(["NET_ADMIN"]) }),
      non_root_user: "1000:1000",
      slice: "aither-crit.slice",
      vault_socket_mode: "ro",
    }),
    config_schema: Object.freeze({
      AITHER_AWWALL_DEFAULT_POLICY: Object.freeze({
        type: "enum",
        values: Object.freeze(["drop"]),
        default: "drop",
      }),
      AITHER_MTLS_REQUIRED: Object.freeze({
        type: "bool",
        default: true,
        required_value: true,
      }),
      AITHER_ZERO_EXPOSED_PORTS: Object.freeze({
        type: "bool",
        default: true,
        required_value: true,
      }),
      AITHER_OIDC_BACKCHANNEL_LOGOUT: Object.freeze({
        type: "enum",
        values: Object.freeze(["enforce", "audit"]),
        default: "enforce",
      }),
      AITHER_WG_SUBNET: Object.freeze({
        type: "string",
        default: "10.66.0.0/24",
      }),
    }),
  }),

  "secure-storage": Object.freeze({
    id: "secure-storage",
    title: "Secure Storage",
    summary:
      "AitherStrata tenant-scoped CAS dedup, encrypted Postgres 18 / MinIO with automated backups and verified restore drills, strict ADA medical vault isolation, and immutable Chronicle audit archive.",
    plane: "plane1-storage-vault",
    ring: "feature",
    removable: true,
    entitlement: Object.freeze(["addon:security-plus"]),
    requires_roles: Object.freeze(["identity", "storage", "secure-secrets"]),
    services: Object.freeze([
      Object.freeze({
        name: "StrataVault",
        unit: "aither-stratavault",
        port: 8320,
        health: "/health",
        image: "ghcr.io/aitherium/aitheros-stratavault:latest",
      }),
      Object.freeze({
        name: "ChronicleArchive",
        unit: "aither-chroniclearchive",
        port: 8321,
        health: "/health",
        image: "ghcr.io/aitherium/aitheros-chroniclearchive:latest",
      }),
    ]),
    data_volumes: Object.freeze([
      "aither-stratavault-cas",
      "aither-ada-medical-vault",
      "aither-chronicle-worm",
    ]),
    capabilities: Object.freeze([
      "aitherstrata-tenant-cas-dedup",
      "encrypted-postgres18-minio-backups",
      "verified-restore-drills",
      "ada-medical-vault-isolation",
      "immutable-chronicle-audit-archive",
    ]),
    hardening: Object.freeze({
      bind_scope: "127.0.0.1",
      no_new_privileges: true,
      read_only_rootfs: true,
      drop_all_capabilities: true,
      non_root_user: "1000:1000",
      slice: "aither.slice",
      vault_socket_mode: "ro",
    }),
    config_schema: Object.freeze({
      AITHER_TENANT_CAS_DEDUP: Object.freeze({
        type: "bool",
        default: true,
      }),
      AITHER_PG_ENCRYPTED_BACKUP: Object.freeze({
        type: "bool",
        default: true,
        required_value: true,
      }),
      AITHER_RESTORE_DRILL_VERIFY: Object.freeze({
        type: "bool",
        default: true,
      }),
      AITHER_ADA_VAULT_ISOLATION: Object.freeze({
        type: "enum",
        values: Object.freeze(["strict"]),
        default: "strict",
      }),
      AITHER_CHRONICLE_WORM_MODE: Object.freeze({
        type: "enum",
        values: Object.freeze(["append_only"]),
        default: "append_only",
      }),
    }),
  }),

  "secure-secrets": Object.freeze({
    id: "secure-secrets",
    title: "Secure Secrets (Plane 2)",
    summary:
      "Strict Plane 2 boundary: aither-trustd, AitherSecrets broker, AitherLockbox AES-256-GCM envelope encryption, automated key rotation, 0600 ephemeral injection, and zero plaintext leakage.",
    plane: "plane2-isolated",
    ring: "feature",
    removable: true,
    entitlement: Object.freeze(["core"]),
    requires_roles: Object.freeze(["identity"]),
    plane_isolation: Object.freeze({
      plane: "plane2",
      shared_address_space: false,
      forbidden_colocation: Object.freeze(["inference", "MicroScheduler", "VLLM", "Ollama"]),
    }),
    services: Object.freeze([
      Object.freeze({
        name: "Trustd",
        unit: "aither-trustd",
        port: 8112,
        health: "/health",
        image: "ghcr.io/aitherium/aitheros-trustd:latest",
      }),
      Object.freeze({
        name: "Lockbox",
        unit: "aither-lockbox",
        port: 8340,
        health: "/health",
        image: "ghcr.io/aitherium/aitheros-lockbox:latest",
      }),
    ]),
    data_volumes: Object.freeze(["aither-trustd-sealed", "aither-lockbox-envelopes"]),
    capabilities: Object.freeze([
      "aither-trustd-plane2-boundary",
      "aithersecrets-broker",
      "aitherlockbox-aes256gcm-envelopes",
      "automated-key-rotation",
      "ephemeral-0600-injection",
      "zero-plaintext-leakage",
    ]),
    hardening: Object.freeze({
      bind_scope: "127.0.0.1",
      no_new_privileges: true,
      read_only_rootfs: true,
      drop_all_capabilities: true,
      non_root_user: "1000:1000",
      slice: "aither-plane2-secrets.slice",
      ipc_namespace: "private",
      pid_namespace: "private",
      ephemeral_mode: "0600",
      plane2_isolated: true,
    }),
    config_schema: Object.freeze({
      AITHER_ENVELOPE_CIPHER: Object.freeze({
        type: "enum",
        values: Object.freeze(["aes-256-gcm"]),
        default: "aes-256-gcm",
      }),
      AITHER_KEY_ROTATION_DAYS: Object.freeze({
        type: "int",
        min: 1,
        max: 90,
        default: 30,
      }),
      AITHER_EPHEMERAL_FILE_MODE: Object.freeze({
        type: "enum",
        values: Object.freeze(["0600"]),
        default: "0600",
      }),
      AITHER_ZERO_PLAINTEXT_LEAKAGE: Object.freeze({
        type: "bool",
        default: true,
        required_value: true,
      }),
      AITHER_LOCKBOX_MASTER_SEAL: Object.freeze({
        type: "secret",
        secret_ref: "AITHER_LOCKBOX_MASTER_SEAL",
      }),
    }),
  }),
});

export const UPRIZE_COMPOSITE_PROFILE = Object.freeze({
  id: UPRIZE_COMPOSITE_PROFILE_ID,
  title: "UprizeOS Sovereign Hydra",
  description:
    "Composite sovereign enterprise deployment profile uniting AI Governance, Secure Networking, Secure Storage, and Plane 2 Secure Secrets.",
  product: "uprizeos",
  egress_policy: "zero_cost_fail_closed",
  entitlement: Object.freeze(["addon:mesh", "addon:security-plus"]),
  roles: Object.freeze(["secure-secrets", "ai-governance", "secure-networking", "secure-storage"]),
  plane_isolation: Object.freeze({
    plane1_inference_roles: Object.freeze(["inference"]),
    plane2_secrets_roles: Object.freeze(["secure-secrets"]),
    shared_address_space: false,
  }),
});

const DECIMAL_SEGMENT_RE = /^(?:0|[1-9]\d{0,2})$/;

export function isValidIpv4Cidr(raw) {
  const s = String(raw || "").trim();
  const slash = s.indexOf("/");
  if (slash <= 0 || slash !== s.lastIndexOf("/")) return false;
  const ip = s.slice(0, slash);
  const prefixStr = s.slice(slash + 1);
  if (!DECIMAL_SEGMENT_RE.test(prefixStr)) return false;
  const prefix = Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const octets = ip.split(".");
  if (octets.length !== 4) return false;
  for (const part of octets) {
    if (!DECIMAL_SEGMENT_RE.test(part)) return false;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return false;
  }
  return true;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return toHex(new Uint8Array(digest));
}

function parseJsonObj(raw, fallback = {}) {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw || "{}") : raw;
    return v && typeof v === "object" && !Array.isArray(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function parseJsonArr(raw, fallback = []) {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
    return Array.isArray(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function isoNow(deps) {
  return deps && typeof deps.nowIso === "function" ? deps.nowIso() : new Date().toISOString();
}

function genId(deps, prefix) {
  if (deps && typeof deps.newId === "function") return deps.newId(prefix);
  const rand = new Uint8Array(8);
  crypto.getRandomValues(rand);
  return `${prefix}_${toHex(rand)}`;
}

async function dbAll(env, deps, sql, ...params) {
  if (deps && typeof deps.all === "function") return deps.all(env, sql, ...params);
  const res = await env.DB.prepare(sql).bind(...params).all();
  return res && Array.isArray(res.results) ? res.results : [];
}

async function dbOne(env, deps, sql, ...params) {
  if (deps && typeof deps.one === "function") return deps.one(env, sql, ...params);
  const rows = await dbAll(env, deps, sql, ...params);
  return rows[0] || null;
}

async function dbRun(env, deps, sql, ...params) {
  if (deps && typeof deps.run === "function") return deps.run(env, sql, ...params);
  return env.DB.prepare(sql).bind(...params).run();
}

function defaultRoleConfig(roleId) {
  const spec = UPRIZE_SOVEREIGN_ROLES[roleId];
  const cfg = {};
  if (!spec) return cfg;
  for (const [k, sch] of Object.entries(spec.config_schema || {})) {
    if (sch.type === "secret") continue;
    if ("default" in sch) cfg[k] = sch.default;
  }
  return cfg;
}

export function validateRoleConfig(roleId, inputConfig, priorConfig = {}) {
  const spec = UPRIZE_SOVEREIGN_ROLES[roleId];
  if (!spec) return { ok: false, errors: [`Unknown sovereign role: ${roleId}`], config: {} };
  if (inputConfig != null && (typeof inputConfig !== "object" || Array.isArray(inputConfig))) {
    return { ok: false, errors: ["config must be a JSON object"], config: {} };
  }

  const merged = { ...defaultRoleConfig(roleId), ...(priorConfig || {}) };
  const errors = [];
  const schema = spec.config_schema || {};

  for (const [key, rawVal] of Object.entries(inputConfig || {})) {
    const sch = schema[key];
    if (!sch) {
      errors.push(`${roleId}: unknown config key "${key}"`);
      continue;
    }
    if (sch.type === "secret") {
      errors.push(
        `${roleId}: "${key}" is a Plane 2 secret reference (${sch.secret_ref}) and may never be stored via config API`
      );
      continue;
    }
    if (sch.type === "enum") {
      const val = String(rawVal ?? "").trim();
      if (!sch.values.includes(val)) {
        errors.push(`${roleId}: "${key}" must be one of [${sch.values.join(", ")}]`);
        continue;
      }
      merged[key] = val;
    } else if (sch.type === "bool") {
      let val;
      if (typeof rawVal === "boolean") val = rawVal;
      else if (rawVal === "true" || rawVal === "1") val = true;
      else if (rawVal === "false" || rawVal === "0") val = false;
      else {
        errors.push(`${roleId}: "${key}" must be a boolean`);
        continue;
      }
      if ("required_value" in sch && val !== sch.required_value) {
        errors.push(
          `${roleId}: "${key}" is a sovereign security invariant and must remain ${String(sch.required_value)}`
        );
        continue;
      }
      merged[key] = val;
    } else if (sch.type === "int") {
      const num = typeof rawVal === "number" ? rawVal : Number.parseInt(String(rawVal), 10);
      if (!Number.isInteger(num)) {
        errors.push(`${roleId}: "${key}" must be an integer`);
        continue;
      }
      if (typeof sch.min === "number" && num < sch.min) {
        errors.push(`${roleId}: "${key}" must be >= ${sch.min}`);
        continue;
      }
      if (typeof sch.max === "number" && num > sch.max) {
        errors.push(`${roleId}: "${key}" must be <= ${sch.max}`);
        continue;
      }
      merged[key] = num;
    } else if (sch.type === "string") {
      const s = String(rawVal ?? "").trim();
      if (!s || s.length > 120 || /[\r\n\0]/.test(s)) {
        errors.push(`${roleId}: "${key}" must be a single-line string (1..120 chars)`);
        continue;
      }
      if (key === "AITHER_WG_SUBNET" && !isValidIpv4Cidr(s)) {
        errors.push(`${roleId}: AITHER_WG_SUBNET must be a valid IPv4 CIDR (e.g. 10.66.0.0/24)`);
        continue;
      }
      merged[key] = s;
    }
  }

  return { ok: errors.length === 0, errors, config: merged };
}

// ── D1 Schema ───────────────────────────────────────────────────────────────

export async function ensureUprizeRolesTables(env) {
  if (!env || !env.DB || uprizeRolesTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_uprize_roles (
      id              TEXT PRIMARY KEY,
      project_id      TEXT NOT NULL,
      role_id         TEXT NOT NULL CHECK (role_id IN ('ai-governance','secure-networking','secure-storage','secure-secrets')),
      enabled         INTEGER NOT NULL DEFAULT 0,
      posture_status  TEXT NOT NULL DEFAULT 'disabled',
      config_json     TEXT NOT NULL DEFAULT '{}',
      audit_score     INTEGER NOT NULL DEFAULT 0,
      last_audited_at TEXT,
      updated_by      TEXT NOT NULL DEFAULT '',
      created_at      TEXT NOT NULL,
      updated_at      TEXT NOT NULL,
      UNIQUE(project_id, role_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_uprize_roles_proj ON workspace_uprize_roles(project_id, role_id)`,
    `CREATE TABLE IF NOT EXISTS workspace_uprize_role_audits (
      id              TEXT PRIMARY KEY,
      project_id      TEXT NOT NULL,
      role_id         TEXT NOT NULL DEFAULT 'all',
      actor_user_id   TEXT NOT NULL DEFAULT '',
      action          TEXT NOT NULL,
      posture_score   INTEGER NOT NULL DEFAULT 0,
      findings_json   TEXT NOT NULL DEFAULT '[]',
      receipt_sha256  TEXT NOT NULL DEFAULT '',
      created_at      TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_uprize_audits_proj ON workspace_uprize_role_audits(project_id, created_at DESC)`,
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  uprizeRolesTablesReady.add(env.DB);
}

// ── Auth / ACL Guard ────────────────────────────────────────────────────────

async function requireProjectAccess(env, user, slug, deps, { requireLead = false } = {}) {
  const { fail, deny, can, isSiteAdmin, loadProject, membershipOf } = deps;
  const forbid =
    typeof deny === "function"
      ? (msg) => deny(msg)
      : (msg) => fail(403, "forbidden", msg);

  const project = await loadProject(env, slug);
  if (!project) fail(404, "not_found", "Project not found");
  const membership = await membershipOf(env, project.id, user && user.id);

  // Private-Space isolation: hide existence from unauthorized callers
  if (typeof can === "function" && !can("read", { user, membership, project })) {
    fail(404, "not_found", "Project not found");
  }
  if (!user || !user.id) {
    fail(401, "sign_in_required", "Sign in to access UprizeOS sovereign roles");
  }
  if (user.banned_at || (membership && membership.banned_at)) {
    forbid("Banned members cannot access Workspace role controls");
  }

  const isAdmin = typeof isSiteAdmin === "function" && Boolean(isSiteAdmin(user, env));
  if (!isAdmin && (!membership || membership.banned_at)) {
    forbid("Active Space membership is required to access UprizeOS sovereign role controls");
  }
  const isLead =
    isAdmin ||
    (typeof can === "function" && Boolean(can("lead", { user, membership, project, env }))) ||
    Boolean(membership && !membership.banned_at && ["owner", "lead"].includes(membership.role));

  if (requireLead && !isLead) {
    forbid("Only Space leads or owners can modify UprizeOS sovereign roles");
  }

  return { project, membership, isLead };
}

// ── Posture Audit & Quadlet Export Builders ─────────────────────────────────

export function evaluateWorkspacePosture(roleRowsById) {
  const findings = [];
  const perRole = {};
  let enabledCount = 0;
  let scoreSum = 0;

  const secretsRow = roleRowsById["secure-secrets"];
  const secretsEnabled = Boolean(secretsRow && secretsRow.enabled);

  for (const roleId of UPRIZE_ROLE_IDS) {
    const spec = UPRIZE_SOVEREIGN_ROLES[roleId];
    const row = roleRowsById[roleId] || null;
    const enabled = Boolean(row && row.enabled);
    const config = { ...defaultRoleConfig(roleId), ...parseJsonObj(row && row.config_json) };
    const roleFindings = [];

    if (!enabled) {
      roleFindings.push({
        severity: "info",
        code: "ROLE_DISABLED",
        role_id: roleId,
        message: `${spec.title} is not yet enabled for this Workspace.`,
      });
      perRole[roleId] = {
        role_id: roleId,
        enabled: false,
        status: "disabled",
        score: 0,
        plane: spec.plane,
        findings: roleFindings,
      };
      findings.push(...roleFindings);
      continue;
    }

    enabledCount += 1;
    let roleScore = 100;

    if (roleId !== "secure-secrets" && !secretsEnabled) {
      roleScore -= 40;
      roleFindings.push({
        severity: "critical",
        code: "PLANE2_DEPENDENCY_MISSING",
        role_id: roleId,
        message: `${roleId} requires Plane 2 role secure-secrets to be enabled.`,
      });
    }

    if (roleId === "ai-governance") {
      if (Number(config.AITHER_EGRESS_BUDGET_USD) !== 0) {
        roleScore -= 30;
        roleFindings.push({
          severity: "high",
          code: "EGRESS_NOT_ZERO_COST",
          role_id: roleId,
          message: "AITHER_EGRESS_BUDGET_USD must be 0 for sovereign $0 egress policy.",
        });
      }
      if (config.AITHER_HYDRA_DECISION_CARDS !== "enforce") {
        roleScore -= 15;
        roleFindings.push({
          severity: "medium",
          code: "DECISION_CARDS_AUDIT_ONLY",
          role_id: roleId,
          message: "AITHER_HYDRA_DECISION_CARDS is in audit mode; switch to enforce for T2 gates.",
        });
      }
    }

    if (roleId === "secure-networking") {
      if (config.AITHER_OIDC_BACKCHANNEL_LOGOUT !== "enforce") {
        roleScore -= 15;
        roleFindings.push({
          severity: "medium",
          code: "REVOCATION_AUDIT_ONLY",
          role_id: roleId,
          message: "ZeroAuthy OIDC back-channel logout bus is in audit mode rather than enforce.",
        });
      }
    }

    if (roleId === "secure-storage") {
      if (!config.AITHER_RESTORE_DRILL_VERIFY) {
        roleScore -= 15;
        roleFindings.push({
          severity: "medium",
          code: "RESTORE_DRILLS_DISABLED",
          role_id: roleId,
          message: "Automated verified restore drills are disabled.",
        });
      }
    }

    if (roleId === "secure-secrets") {
      if (Number(config.AITHER_KEY_ROTATION_DAYS) > 60) {
        roleScore -= 10;
        roleFindings.push({
          severity: "low",
          code: "KEY_ROTATION_WINDOW_WIDE",
          role_id: roleId,
          message: "Key rotation interval exceeds 60 days; 30 days is recommended.",
        });
      }
    }

    roleScore = Math.max(0, roleScore);
    scoreSum += roleScore;
    const status = roleFindings.some((f) => f.severity === "critical" || f.severity === "high")
      ? "degraded"
      : roleFindings.length > 0
        ? "warning"
        : "healthy";

    perRole[roleId] = {
      role_id: roleId,
      enabled: true,
      status,
      score: roleScore,
      plane: spec.plane,
      findings: roleFindings,
    };
    findings.push(...roleFindings);
  }

  const overallScore = Math.round(scoreSum / UPRIZE_ROLE_IDS.length);
  const overallStatus =
    enabledCount === 0
      ? "unconfigured"
      : findings.some((f) => f.severity === "critical")
        ? "critical"
        : enabledCount === UPRIZE_ROLE_IDS.length && overallScore >= 90
          ? "sovereign_ready"
          : "partial";

  return {
    profile: UPRIZE_COMPOSITE_PROFILE_ID,
    overall_status: overallStatus,
    overall_score: overallScore,
    enabled_count: enabledCount,
    total_roles: UPRIZE_ROLE_IDS.length,
    plane2_isolated: secretsEnabled,
    zero_exposed_ports: true,
    per_role: perRole,
    findings,
  };
}

function renderRoleEnvFile(roleId, config) {
  const spec = UPRIZE_SOVEREIGN_ROLES[roleId];
  const lines = [
    `# awnix role ${roleId} -- exported by UprizeOS Control Plane.`,
    "# Secret values are NEVER exported here; services fetch secrets from Plane 2 vault.sock.",
  ];
  for (const key of Object.keys(config).sort()) {
    const sch = spec.config_schema[key];
    if (!sch || sch.type === "secret") continue;
    const val = typeof config[key] === "boolean" ? (config[key] ? "true" : "false") : String(config[key]);
    lines.push(`${key}=${val}`);
  }
  for (const [key, sch] of Object.entries(spec.config_schema || {})) {
    if (sch.type === "secret") {
      lines.push(`# ${key}: Plane 2 vault key ${sch.secret_ref} (injected ephemerally at 0600)`);
    }
  }
  return lines.join("\n") + "\n";
}

function renderQuadletUnit(roleId, svc, config) {
  const spec = UPRIZE_SOVEREIGN_ROLES[roleId];
  const isPlane2 = roleId === "secure-secrets";
  const isMeshGuard = svc.name === "MeshGuard";
  const entitlement =
    svc.name === "MeshGuard"
      ? "addon:mesh"
      : isPlane2
        ? "core"
        : "addon:security-plus";

  const lines = [
    `# Exported UprizeOS Quadlet unit for role=${roleId} service=${svc.name}`,
    "[Unit]",
    `Description=UprizeOS Sovereign Role (${spec.plane}): ${svc.name}`,
    "After=aither-network.service aither-securitycore.service",
    "",
    "[Container]",
    `ContainerName=aitheros-${svc.unit.replace(/^aither-/, "")}`,
    `Image=${svc.image}`,
  ];
  if (!isMeshGuard) {
    lines.push("User=1000:1000");
  }
  lines.push(`PublishPort=127.0.0.1:${svc.port}:${svc.port}`);
  lines.push(`Environment=AITHER_PORT=${svc.port}`);
  lines.push(`Environment=AITHER_SECURITY_PLANE=${isPlane2 ? "plane2" : spec.plane}`);
  lines.push("Environment=AITHER_INTERSERVICE_TLS=true");
  lines.push("Environment=AITHER_PHONEHOME_ENABLED=false");
  if (isPlane2) {
    lines.push("Environment=AITHER_ALLOW_INFERENCE_COLOCATION=false");
    lines.push("Environment=AITHER_ZERO_PLAINTEXT_LEAKAGE=true");
    lines.push("Environment=AITHER_EPHEMERAL_FILE_MODE=0600");
  }
  for (const key of Object.keys(config).sort()) {
    const sch = spec.config_schema[key];
    if (!sch || sch.type === "secret") continue;
    const val = typeof config[key] === "boolean" ? (config[key] ? "true" : "false") : String(config[key]);
    lines.push(`Environment=${key}=${val}`);
  }
  lines.push(`EnvironmentFile=-/etc/aither/roles/${roleId}.env`);
  if (isPlane2 && svc.name === "Trustd") {
    lines.push("Volume=/var/lib/aither-secrets:/data/secrets:Z");
    lines.push("Volume=/run/aither-secrets:/run/aither-secrets:Z");
    lines.push("Tmpfs=/run/aither-secrets/ephemeral:rw,noexec,nosuid,nodev,mode=0700,size=16m");
  } else {
    lines.push("Volume=/run/aither-secrets:/run/aither-secrets:ro");
  }
  lines.push("Volume=/var/lib/aitheros/AitherOS/Library/Data/tls:/app/AitherOS/Library/Data/tls:ro,Z");
  lines.push("Tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m");
  lines.push("ReadOnly=true");
  lines.push("NoNewPrivileges=true");
  lines.push("DropCapability=ALL");
  if (isMeshGuard) {
    lines.push("AddCapability=NET_ADMIN");
    lines.push("AddDevice=/dev/net/tun:/dev/net/tun");
  }
  lines.push("Network=aither-network.network");
  lines.push(`NetworkAlias=${svc.unit}`);
  lines.push(`HealthCmd=healthcheck.sh ${svc.port} ${svc.health}`);
  lines.push("HealthInterval=15s");
  lines.push("HealthTimeout=10s");
  lines.push("HealthStartPeriod=60s");
  lines.push("HealthRetries=3");
  if (isPlane2) {
    lines.push("PodmanArgs=--ipc=private");
    lines.push("PodmanArgs=--pid=private");
  }
  lines.push("");
  lines.push("[Service]");
  lines.push(`Slice=${spec.hardening.slice}`);
  lines.push("Restart=always");
  lines.push("RestartSec=5");
  lines.push("TimeoutStartSec=120");
  lines.push(`ExecStartPre=/usr/libexec/aither/role-entitlement-check ${svc.name} ${entitlement}`);
  lines.push("");
  lines.push("[Install]");
  lines.push("WantedBy=aither-platform.target");
  lines.push("");
  return lines.join("\n");
}

export async function buildDeploymentBundle(projectSlug, selectedRoleIds, roleRowsById) {
  const ordered = UPRIZE_COMPOSITE_PROFILE.roles.filter((r) => selectedRoleIds.includes(r));
  const files = {};
  const installCommands = [];
  const wantsUnits = [];

  for (const roleId of ordered) {
    const spec = UPRIZE_SOVEREIGN_ROLES[roleId];
    const row = roleRowsById[roleId] || null;
    const config = { ...defaultRoleConfig(roleId), ...parseJsonObj(row && row.config_json) };

    files[`awnix-role-units/${roleId}/manifest.json`] =
      JSON.stringify(
        {
          role: roleId,
          plane: spec.plane,
          deploy: spec.services.map((s) => s.name),
          volume_base: "/var/lib/aitheros",
          state_volumes: [],
          dropped_binds: {},
          dropped_env: {},
        },
        null,
        2
      ) + "\n";

    files[`etc/aither/roles/${roleId}.env`] = renderRoleEnvFile(roleId, config);

    for (const svc of spec.services) {
      files[`awnix-role-units/${roleId}/containers/${svc.unit}.container`] = renderQuadletUnit(
        roleId,
        svc,
        config
      );
      wantsUnits.push(`${svc.unit}.service`);
    }

    installCommands.push(`awnix role add ${roleId} --runtime=legacy --apply`);
  }

  files["systemd/aither-platform.target"] = [
    `# UprizeOS Sovereign Platform Target for workspace=${projectSlug}`,
    "[Unit]",
    "Description=UprizeOS Sovereign Enterprise Platform Target",
    "After=network-online.target",
    `Wants=${wantsUnits.join(" ")}`.trim(),
    "",
    "[Install]",
    "WantedBy=multi-user.target",
    "",
  ].join("\n");

  const canonical = JSON.stringify(
    Object.keys(files)
      .sort()
      .map((k) => [k, files[k]])
  );
  const bundleSha256 = await sha256Hex(canonical);

  return {
    schema: "uprizeos-awnix-bundle/v1",
    workspace_slug: projectSlug,
    profile: UPRIZE_COMPOSITE_PROFILE_ID,
    roles: ordered,
    install_commands: installCommands,
    file_count: Object.keys(files).length,
    bundle_sha256: bundleSha256,
    files,
  };
}

function serializeRoleView(roleId, row, postureEntry) {
  const spec = UPRIZE_SOVEREIGN_ROLES[roleId];
  const config = { ...defaultRoleConfig(roleId), ...parseJsonObj(row && row.config_json) };
  return {
    ...spec,
    enabled: Boolean(row && row.enabled),
    posture_status: postureEntry ? postureEntry.status : row ? row.posture_status : "disabled",
    audit_score: postureEntry ? postureEntry.score : row ? Number(row.audit_score || 0) : 0,
    config,
    last_audited_at: (row && row.last_audited_at) || null,
    updated_by: (row && row.updated_by) || null,
    updated_at: (row && row.updated_at) || null,
  };
}

async function loadRoleRowsMap(env, deps, projectId) {
  const rows = await dbAll(
    env,
    deps,
    "SELECT * FROM workspace_uprize_roles WHERE project_id = ?",
    projectId
  );
  const map = {};
  for (const r of rows) map[r.role_id] = r;
  return map;
}

async function recordRoleAudit(env, deps, { projectId, roleId, actorUserId, action, postureScore, findings }) {
  const now = isoNow(deps);
  const id = genId(deps, "ura");
  const payload = JSON.stringify({
    project_id: projectId,
    role_id: roleId,
    actor_user_id: actorUserId,
    action,
    posture_score: postureScore,
    findings,
    at: now,
  });
  const receiptSha256 = await sha256Hex(payload);
  await dbRun(
    env,
    deps,
    `INSERT INTO workspace_uprize_role_audits
       (id, project_id, role_id, actor_user_id, action, posture_score, findings_json, receipt_sha256, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    id,
    projectId,
    roleId,
    actorUserId,
    action,
    postureScore,
    JSON.stringify(findings || []),
    receiptSha256,
    now
  );
  return { id, receipt_sha256: receiptSha256, created_at: now };
}

// ── Route Registration ──────────────────────────────────────────────────────

export function createUprizeRolesRoutes(deps) {
  const { json, fail, readJson, audit } = deps;

  return [
    // 1. GET /api/projects/:slug/uprize-roles — list all 4 sovereign roles + profile state (authenticated read)
    ["GET", /^\/api\/projects\/([\w-]+)\/uprize-roles$/, async ({ env, user }, slug) => {
      const { project, isLead } = await requireProjectAccess(env, user, slug, deps, {
        requireLead: false,
      });
      await ensureUprizeRolesTables(env);
      const rowsMap = await loadRoleRowsMap(env, deps, project.id);
      const posture = evaluateWorkspacePosture(rowsMap);
      const roles = UPRIZE_ROLE_IDS.map((rid) =>
        serializeRoleView(rid, rowsMap[rid], posture.per_role[rid])
      );

      return json(
        {
          ok: true,
          project_id: project.id,
          project_slug: project.slug,
          can_manage: isLead,
          profile: UPRIZE_COMPOSITE_PROFILE,
          posture,
          roles,
        },
        200,
        { "cache-control": "no-store" }
      );
    }],

    // 2. GET /api/projects/:slug/uprize-roles/audit — live posture audit + recent receipts (authenticated read)
    ["GET", /^\/api\/projects\/([\w-]+)\/uprize-roles\/audit$/, async ({ env, user }, slug) => {
      const { project } = await requireProjectAccess(env, user, slug, deps, {
        requireLead: false,
      });
      await ensureUprizeRolesTables(env);
      const rowsMap = await loadRoleRowsMap(env, deps, project.id);
      const posture = evaluateWorkspacePosture(rowsMap);
      const historyRows = await dbAll(
        env,
        deps,
        `SELECT id, role_id, actor_user_id, action, posture_score, findings_json, receipt_sha256, created_at
           FROM workspace_uprize_role_audits
          WHERE project_id = ?
          ORDER BY created_at DESC
          LIMIT 25`,
        project.id
      );

      return json(
        {
          ok: true,
          project_id: project.id,
          project_slug: project.slug,
          posture,
          audit_history: historyRows.map((h) => ({
            id: h.id,
            role_id: h.role_id,
            actor_user_id: h.actor_user_id,
            action: h.action,
            posture_score: Number(h.posture_score || 0),
            findings: parseJsonArr(h.findings_json),
            receipt_sha256: h.receipt_sha256,
            created_at: h.created_at,
          })),
        },
        200,
        { "cache-control": "no-store" }
      );
    }],

    // 3. POST /api/projects/:slug/uprize-roles/audit — persist fresh posture audit + receipt (lead/owner only)
    ["POST", /^\/api\/projects\/([\w-]+)\/uprize-roles\/audit$/, async ({ env, user }, slug) => {
      const { project } = await requireProjectAccess(env, user, slug, deps, {
        requireLead: true,
      });
      await ensureUprizeRolesTables(env);
      const rowsMap = await loadRoleRowsMap(env, deps, project.id);
      const posture = evaluateWorkspacePosture(rowsMap);
      const now = isoNow(deps);

      for (const roleId of UPRIZE_ROLE_IDS) {
        const entry = posture.per_role[roleId];
        if (rowsMap[roleId]) {
          await dbRun(
            env,
            deps,
            `UPDATE workspace_uprize_roles
                SET posture_status = ?, audit_score = ?, last_audited_at = ?, updated_at = ?
              WHERE project_id = ? AND role_id = ?`,
            entry.status,
            entry.score,
            now,
            now,
            project.id,
            roleId
          );
        }
      }

      const receipt = await recordRoleAudit(env, deps, {
        projectId: project.id,
        roleId: "all",
        actorUserId: user.id,
        action: "uprize_roles.posture_audited",
        postureScore: posture.overall_score,
        findings: posture.findings,
      });

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "uprize_roles.posture_audited",
          target: project.id,
          detail: {
            overall_status: posture.overall_status,
            overall_score: posture.overall_score,
            receipt_sha256: receipt.receipt_sha256,
          },
        });
      }

      return json(
        {
          ok: true,
          project_id: project.id,
          project_slug: project.slug,
          posture,
          receipt,
        },
        200,
        { "cache-control": "no-store" }
      );
    }],

    // 4. PUT /api/projects/:slug/uprize-roles/profile — apply uprizeos-sovereign-hydra composite profile (lead/owner only)
    ["PUT", /^\/api\/projects\/([\w-]+)\/uprize-roles\/profile$/, async ({ req, env, user }, slug) => {
      const { project } = await requireProjectAccess(env, user, slug, deps, {
        requireLead: true,
      });
      const body = await readJson(req);
      const profileId = String((body && body.profile) || UPRIZE_COMPOSITE_PROFILE_ID).trim();
      if (profileId !== UPRIZE_COMPOSITE_PROFILE_ID) {
        fail(
          400,
          "invalid_profile",
          `Unknown deployment profile "${profileId}". Supported: ${UPRIZE_COMPOSITE_PROFILE_ID}`
        );
      }

      const enable = body && body.enabled === false ? 0 : 1;
      const overrides = (body && body.role_configs) || {};
      if (typeof overrides !== "object" || Array.isArray(overrides)) {
        fail(400, "invalid_config", "role_configs must be an object keyed by role_id");
      }

      await ensureUprizeRolesTables(env);
      const existingMap = await loadRoleRowsMap(env, deps, project.id);
      const validatedConfigs = {};

      for (const roleId of UPRIZE_COMPOSITE_PROFILE.roles) {
        const prior = parseJsonObj(existingMap[roleId] && existingMap[roleId].config_json);
        const check = validateRoleConfig(roleId, overrides[roleId] || {}, prior);
        if (!check.ok) {
          fail(400, "invalid_config", check.errors.join("; "));
        }
        validatedConfigs[roleId] = check.config;
      }

      const now = isoNow(deps);
      for (const roleId of UPRIZE_COMPOSITE_PROFILE.roles) {
        const existing = existingMap[roleId];
        const rowId = (existing && existing.id) || genId(deps, "ur");
        const createdAt = (existing && existing.created_at) || now;
        await dbRun(
          env,
          deps,
          `INSERT INTO workspace_uprize_roles
             (id, project_id, role_id, enabled, posture_status, config_json, audit_score, last_audited_at, updated_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(project_id, role_id) DO UPDATE SET
             enabled = excluded.enabled,
             config_json = excluded.config_json,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`,
          rowId,
          project.id,
          roleId,
          enable,
          enable ? "healthy" : "disabled",
          JSON.stringify(validatedConfigs[roleId]),
          enable ? 100 : 0,
          now,
          user.id,
          createdAt,
          now
        );
      }

      const updatedMap = await loadRoleRowsMap(env, deps, project.id);
      const posture = evaluateWorkspacePosture(updatedMap);
      for (const roleId of UPRIZE_COMPOSITE_PROFILE.roles) {
        const entry = posture.per_role[roleId];
        if (!entry) continue;
        await dbRun(
          env,
          deps,
          `UPDATE workspace_uprize_roles
              SET posture_status = ?, audit_score = ?, last_audited_at = ?
            WHERE project_id = ? AND role_id = ?`,
          entry.status,
          entry.score,
          now,
          project.id,
          roleId
        );
      }
      const finalMap = await loadRoleRowsMap(env, deps, project.id);
      const receipt = await recordRoleAudit(env, deps, {
        projectId: project.id,
        roleId: "all",
        actorUserId: user.id,
        action: enable ? "uprize_roles.profile_enabled" : "uprize_roles.profile_disabled",
        postureScore: posture.overall_score,
        findings: posture.findings,
      });

      return json(
        {
          ok: true,
          project_id: project.id,
          project_slug: project.slug,
          profile: UPRIZE_COMPOSITE_PROFILE,
          posture,
          receipt,
          roles: UPRIZE_ROLE_IDS.map((rid) =>
            serializeRoleView(rid, finalMap[rid], posture.per_role[rid])
          ),
        },
        200,
        { "cache-control": "no-store" }
      );
    }],

    // 5. GET /api/projects/:slug/uprize-roles/export — export awnix-role Quadlet/systemd bundle (authenticated read)
    ["GET", /^\/api\/projects\/([\w-]+)\/uprize-roles\/export$/, async ({ env, user, url }, slug) => {
      const { project } = await requireProjectAccess(env, user, slug, deps, {
        requireLead: false,
      });
      await ensureUprizeRolesTables(env);
      const rowsMap = await loadRoleRowsMap(env, deps, project.id);

      const rolesParam = url && url.searchParams ? String(url.searchParams.get("roles") || "").trim() : "";
      const profileParam = url && url.searchParams ? String(url.searchParams.get("profile") || "").trim() : "";

      let selected;
      if (rolesParam) {
        selected = rolesParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const bad = selected.filter((r) => !UPRIZE_ROLE_ID_SET.has(r));
        if (bad.length > 0) {
          fail(400, "invalid_role", `Unknown sovereign role(s): ${bad.join(", ")}`);
        }
      } else if (profileParam === UPRIZE_COMPOSITE_PROFILE_ID) {
        selected = [...UPRIZE_COMPOSITE_PROFILE.roles];
      } else {
        const enabled = UPRIZE_COMPOSITE_PROFILE.roles.filter((r) => rowsMap[r] && rowsMap[r].enabled);
        selected = enabled.length > 0 ? enabled : [...UPRIZE_COMPOSITE_PROFILE.roles];
      }

      const bundle = await buildDeploymentBundle(project.slug, selected, rowsMap);
      return json(
        {
          ok: true,
          project_id: project.id,
          project_slug: project.slug,
          bundle,
        },
        200,
        { "cache-control": "no-store" }
      );
    }],

    // 6. GET /api/projects/:slug/uprize-roles/:roleId — inspect single role (authenticated read)
    ["GET", /^\/api\/projects\/([\w-]+)\/uprize-roles\/([a-z0-9-]+)$/, async ({ env, user }, slug, roleId) => {
      const { project, isLead } = await requireProjectAccess(env, user, slug, deps, {
        requireLead: false,
      });
      if (!UPRIZE_ROLE_ID_SET.has(roleId)) {
        fail(404, "not_found", `Unknown UprizeOS sovereign role "${roleId}"`);
      }
      await ensureUprizeRolesTables(env);
      const rowsMap = await loadRoleRowsMap(env, deps, project.id);
      const posture = evaluateWorkspacePosture(rowsMap);
      const role = serializeRoleView(roleId, rowsMap[roleId], posture.per_role[roleId]);

      return json(
        {
          ok: true,
          project_id: project.id,
          project_slug: project.slug,
          can_manage: isLead,
          role,
        },
        200,
        { "cache-control": "no-store" }
      );
    }],

    // 7. PUT /api/projects/:slug/uprize-roles/:roleId — enable/disable & configure role (lead/owner only)
    ["PUT", /^\/api\/projects\/([\w-]+)\/uprize-roles\/([a-z0-9-]+)$/, async ({ req, env, user }, slug, roleId) => {
      const { project } = await requireProjectAccess(env, user, slug, deps, {
        requireLead: true,
      });
      if (!UPRIZE_ROLE_ID_SET.has(roleId)) {
        fail(404, "not_found", `Unknown UprizeOS sovereign role "${roleId}"`);
      }

      const body = await readJson(req);
      await ensureUprizeRolesTables(env);
      const rowsMap = await loadRoleRowsMap(env, deps, project.id);
      const existing = rowsMap[roleId] || null;

      const nextEnabled =
        body && typeof body.enabled === "boolean"
          ? body.enabled
          : existing
            ? Boolean(existing.enabled)
            : true;

      const priorConfig = parseJsonObj(existing && existing.config_json);
      const check = validateRoleConfig(roleId, (body && body.config) || {}, priorConfig);
      if (!check.ok) {
        fail(400, "invalid_config", check.errors.join("; "));
      }

      // Enforce dependency invariants between Plane 2 secure-secrets and Plane 1 sovereign roles
      const autoEnableDeps = Boolean(body && body.auto_enable_dependencies);
      const secretsEnabled = Boolean(rowsMap["secure-secrets"] && rowsMap["secure-secrets"].enabled);

      if (roleId === "secure-secrets" && !nextEnabled) {
        const activeDependents = ["ai-governance", "secure-networking", "secure-storage"].filter(
          (dep) => rowsMap[dep] && rowsMap[dep].enabled
        );
        if (activeDependents.length > 0) {
          fail(
            409,
            "role_dependency_active",
            `Cannot disable secure-secrets while dependent role(s) remain enabled: ${activeDependents.join(", ")}`
          );
        }
      }

      const now = isoNow(deps);
      if (roleId !== "secure-secrets" && nextEnabled && !secretsEnabled) {
        if (!autoEnableDeps) {
          fail(
            409,
            "missing_dependency",
            `${roleId} requires Plane 2 role secure-secrets to be enabled first (or pass auto_enable_dependencies: true)`
          );
        }
        const secExisting = rowsMap["secure-secrets"];
        await dbRun(
          env,
          deps,
          `INSERT INTO workspace_uprize_roles
             (id, project_id, role_id, enabled, posture_status, config_json, audit_score, last_audited_at, updated_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(project_id, role_id) DO UPDATE SET
             enabled = 1,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`,
          (secExisting && secExisting.id) || genId(deps, "ur"),
          project.id,
          "secure-secrets",
          1,
          "healthy",
          JSON.stringify(
            secExisting ? parseJsonObj(secExisting.config_json) : defaultRoleConfig("secure-secrets")
          ),
          100,
          now,
          user.id,
          (secExisting && secExisting.created_at) || now,
          now
        );
      }

      const rowId = (existing && existing.id) || genId(deps, "ur");
      const createdAt = (existing && existing.created_at) || now;
      await dbRun(
        env,
        deps,
        `INSERT INTO workspace_uprize_roles
           (id, project_id, role_id, enabled, posture_status, config_json, audit_score, last_audited_at, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id, role_id) DO UPDATE SET
           enabled = excluded.enabled,
           config_json = excluded.config_json,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        rowId,
        project.id,
        roleId,
        nextEnabled ? 1 : 0,
        nextEnabled ? "healthy" : "disabled",
        JSON.stringify(check.config),
        nextEnabled ? 100 : 0,
        now,
        user.id,
        createdAt,
        now
      );

      const updatedMap = await loadRoleRowsMap(env, deps, project.id);
      const posture = evaluateWorkspacePosture(updatedMap);
      const rolePosture = posture.per_role[roleId];

      await dbRun(
        env,
        deps,
        `UPDATE workspace_uprize_roles
            SET posture_status = ?, audit_score = ?, last_audited_at = ?
          WHERE project_id = ? AND role_id = ?`,
        rolePosture.status,
        rolePosture.score,
        now,
        project.id,
        roleId
      );

      const receipt = await recordRoleAudit(env, deps, {
        projectId: project.id,
        roleId,
        actorUserId: user.id,
        action: nextEnabled ? "uprize_roles.role_enabled" : "uprize_roles.role_disabled",
        postureScore: rolePosture.score,
        findings: rolePosture.findings,
      });

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "uprize_roles.role_updated",
          target: `${project.id}:${roleId}`,
          detail: {
            role_id: roleId,
            enabled: nextEnabled,
            posture_status: rolePosture.status,
            receipt_sha256: receipt.receipt_sha256,
          },
        });
      }

      const freshRow = await dbOne(
        env,
        deps,
        "SELECT * FROM workspace_uprize_roles WHERE project_id = ? AND role_id = ?",
        project.id,
        roleId
      );

      return json(
        {
          ok: true,
          project_id: project.id,
          project_slug: project.slug,
          role: serializeRoleView(roleId, freshRow, rolePosture),
          posture,
          receipt,
        },
        200,
        { "cache-control": "no-store" }
      );
    }],
  ];
}

// ── OpenAPI Path Descriptors ────────────────────────────────────────────────

export const UPRIZE_ROLES_OPENAPI_PATHS = {
  "/api/projects/{slug}/uprize-roles": {
    get: {
      summary: "List the 4 UprizeOS sovereign enterprise roles and Workspace posture",
      security: [{ bearerAuth: [] }],
    },
  },
  "/api/projects/{slug}/uprize-roles/audit": {
    get: {
      summary: "Inspect Workspace sovereign posture audit and tamper-evident receipt history",
      security: [{ bearerAuth: [] }],
    },
    post: {
      summary: "Run and persist a sovereign posture audit snapshot (lead/owner only)",
      security: [{ bearerAuth: [] }],
    },
  },
  "/api/projects/{slug}/uprize-roles/profile": {
    put: {
      summary: "Apply the composite uprizeos-sovereign-hydra deployment profile (lead/owner only)",
      security: [{ bearerAuth: [] }],
    },
  },
  "/api/projects/{slug}/uprize-roles/export": {
    get: {
      summary: "Export hardened awnix-role Quadlet/systemd deployment bundle for the Workspace",
      security: [{ bearerAuth: [] }],
    },
  },
  "/api/projects/{slug}/uprize-roles/{roleId}": {
    get: {
      summary: "Inspect a single UprizeOS sovereign enterprise role",
      security: [{ bearerAuth: [] }],
    },
    put: {
      summary: "Enable, disable, or configure a single UprizeOS sovereign role (lead/owner only)",
      security: [{ bearerAuth: [] }],
    },
  },
};

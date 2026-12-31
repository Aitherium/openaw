// src/workspace-hydra-ops.js — Standalone Autonomous AI Ops Autopilot & Morning Brief for openAW Spaces
// Wire-compatible with:
//   - AitherOS/lib/orchestration/hydra_ops_orchestrator.py
//   - awpack/packs/hydra-autopilot
//
// Security invariants (mandatory):
//   - Fail-closed 401 (unauthenticated/banned) + 403 (member vs lead/owner) RBAC on every route.
//   - POST /events enforces constant-time HMAC-SHA256 verification with finite timestamp replay
//     window (NO untimestamped plain-HMAC fallthrough!) and idempotency-key deduplication (401 on fail).
//   - T2 items NEVER batch-approved via POST /brief/approve-batch (returns 403 t2_batch_forbidden).
//   - Hard T2 floors on terminate_kill_switch & cve_to_patch NEVER lowered via PUT /policy
//     and NEVER auto-promoted via Earned Autonomy.
//   - High world_model_surprise >= 0.7 auto-escalates T0/T1 to T2.
//   - Tamper-evident SHA-256 chained receipts verified before 1-click rollback.
//   - Zero raw secret exposure (AES-256-GCM sealed webhook secrets); zero eval/XSS sinks.

const hydraOpsTablesReady = new WeakSet();

export const HYDRA_MAX_BODY_BYTES = 1_048_576; // 1 MiB
export const HYDRA_TIMESTAMP_SKEW_SECONDS = 300;
export const HYDRA_SURPRISE_THRESHOLD = 0.7;
export const HYDRA_EARNED_AUTONOMY_MIN_RUNS = 30;
export const HYDRA_EARNED_AUTONOMY_MIN_RATE = 0.95;
export const HYDRA_GENESIS_HASH = "0".repeat(64);

export const HYDRA_HEADS = Object.freeze([
  "salescompel",
  "signxline",
  "serenehr",
  "servidora",
  "sophidora",
  "gidora",
  "whisperwell",
  "greetwell",
  "zeroauthy",
  "microsec"
]);

export const HYDRA_TRUST_TIERS = Object.freeze(["T0", "T1", "T2"]);

export const HYDRA_PLAYBOOKS = Object.freeze([
  "hire_to_onboard",
  "terminate_kill_switch",
  "deal_to_delivery",
  "ticket_to_kb",
  "cve_to_patch"
]);

export const HYDRA_HARD_T2_PLAYBOOKS = Object.freeze([
  "terminate_kill_switch",
  "cve_to_patch"
]);

const HEAD_SET = new Set(HYDRA_HEADS);
const PLAYBOOK_SET = new Set(HYDRA_PLAYBOOKS);
const HARD_T2_SET = new Set(HYDRA_HARD_T2_PLAYBOOKS);
const TIER_RANK = Object.freeze({ T0: 0, T1: 1, T2: 2 });

const DEFAULT_PLAYBOOK_TIERS = Object.freeze({
  hire_to_onboard: "T1",
  terminate_kill_switch: "T2",
  deal_to_delivery: "T1",
  ticket_to_kb: "T1",
  cve_to_patch: "T2"
});

const EVENT_TO_PLAYBOOK = Object.freeze({
  "signxline:offer.signed": "hire_to_onboard",
  "serenehr:employee.terminated": "terminate_kill_switch",
  "salescompel:deal.closed_won": "deal_to_delivery",
  "servidora:incident.resolved": "ticket_to_kb",
  "microsec:cve.alert": "cve_to_patch"
});

const SIG_HEX_RE = /^sha256=([0-9a-f]{64})$/;
const CARD_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const MIN_SECRET_LEN = 12;
const MAX_SECRET_LEN = 256;
const ROLE_RANK = Object.freeze({ visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 });

// ── Crypto, Hashing & Constant-Time Helpers ───────────────────────────────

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

function canonicalJson(val) {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map((item) => canonicalJson(item)).join(",")}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(val[k])}`).join(",")}}`;
}

async function sha256Hex(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return toHex(new Uint8Array(digest));
}

function newCardId() {
  const rnd = crypto.getRandomValues(new Uint8Array(10));
  let suffix = "";
  for (let i = 0; i < rnd.length; i++) {
    suffix += CARD_ALPHABET[rnd[i] % CARD_ALPHABET.length];
  }
  return `d-${suffix}`;
}

async function deriveSealKey(env) {
  const seed = String(
    (env && (env.HYDRA_OPS_SEAL_KEY || env.SESSION_SECRET || env.AITHER_BUSINESS_SYNC_SECRET)) ||
      "openaw-hydra-ops-seal-v1"
  );
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`hydra-ops-seal:${seed}`)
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

// ── Verified HMAC-SHA256 + Finite Timestamp Replay Guard ──────────────────

export async function signHydraWebhook(rawBody, secret, timestampSec = null) {
  const sec = String(secret || "");
  if (!sec) throw new Error("Webhook secret must not be empty");
  const bodyStr = typeof rawBody === "string"
    ? rawBody
    : new TextDecoder().decode(rawBody instanceof Uint8Array ? rawBody : new Uint8Array(rawBody));
  const message = timestampSec !== null && timestampSec !== undefined
    ? `${timestampSec}.${bodyStr}`
    : bodyStr;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(sec),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return `sha256=${toHex(new Uint8Array(sig))}`;
}

export async function verifyHydraWebhookSignature(
  rawBody,
  signatureHeader,
  timestampHeader,
  secret,
  {
    nowSeconds = null,
    maxSkewSeconds = HYDRA_TIMESTAMP_SKEW_SECONDS,
    requireTimestamp = true
  } = {}
) {
  const sec = String(secret || "");
  const sig = String(signatureHeader || "").trim().toLowerCase();
  if (!sec || !SIG_HEX_RE.test(sig)) return false;

  const tsPresent = timestampHeader !== null && timestampHeader !== undefined;
  if (requireTimestamp && !tsPresent) return false;

  if (tsPresent) {
    const tsStr = String(timestampHeader).trim();
    if (!tsStr || tsStr.length > 32) return false;
    const tsVal = Number(tsStr);
    const nowVal = nowSeconds === null ? Date.now() / 1000 : Number(nowSeconds);
    if (!Number.isFinite(tsVal) || tsVal <= 0 || !Number.isFinite(nowVal)) return false;
    if (!Number.isFinite(maxSkewSeconds) || maxSkewSeconds < 0) return false;
    if (Math.abs(nowVal - tsVal) > maxSkewSeconds) return false;
    const expected = await signHydraWebhook(rawBody, sec, tsStr);
    // Strict: NO untimestamped plain-HMAC fallthrough when timestamp header is present!
    return safeEqual(sig, expected.toLowerCase());
  }

  const expectedPlain = await signHydraWebhook(rawBody, sec, null);
  return safeEqual(sig, expectedPlain.toLowerCase());
}

// ── Playbook Step & Rollback Planners ─────────────────────────────────────

function buildPlaybookPlan(playbook, payload, projectSlug, idempotencyKey) {
  const p = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const specs = {
    hire_to_onboard: [
      ["serenehr", "create_employee", "/api/v1/employees", "archive_employee", true],
      ["zeroauthy", "provision_sso", "/api/v1/users", "disable_sso", true],
      ["servidora", "w1_laptop_access", "/api/v1/workflows/w1-onboard", "cancel_w1", true],
      ["whisperwell", "join_channels", "/api/v1/channels/members", "leave_channels", true],
      ["sophidora", "create_handbook", "/api/v1/pages", "archive_handbook", true],
      ["signxline", "attach_receipt", "/api/v1/envelopes/meta", "clear_meta", true]
    ],
    terminate_kill_switch: [
      ["zeroauthy", "revoke_sso", "/api/v1/users/revoke-all", "manual_restore", false],
      ["whisperwell", "revoke_chat", "/api/v1/users/deactivate", "reactivate_chat", true],
      ["servidora", "revoke_itsm", "/api/v1/users/revoke", "restore_itsm", true],
      ["gidora", "revoke_tracker", "/api/v1/users/revoke", "restore_tracker", true],
      ["salescompel", "revoke_crm", "/api/v1/users/revoke", "restore_crm", true],
      ["servidora", "open_asset_return", "/api/v1/tickets", "cancel_ticket", true],
      ["microsec", "audit_seal", "/api/v1/audit/seal", "append_amendment", false]
    ],
    deal_to_delivery: [
      ["greetwell", "create_openaw_space", "/api/projects", "archive_space", true],
      ["servidora", "create_onboarding", "/api/v1/tickets/onboarding", "close_queue", true],
      ["gidora", "create_delivery_proj", "/api/v1/projects", "archive_project", true],
      ["sophidora", "create_client_space", "/api/v1/spaces", "archive_space", true],
      ["whisperwell", "create_delivery_room", "/api/v1/rooms", "archive_room", true]
    ],
    ticket_to_kb: [
      ["servidora", "extract_resolution", "/api/v1/incidents/resolution", "noop", true],
      ["sophidora", "draft_sovereign_kb", "/api/v1/articles/draft", "delete_draft", true],
      ["sophidora", "publish_kb", "/api/v1/articles/publish", "unpublish_kb", true]
    ],
    cve_to_patch: [
      ["servidora", "open_p1_incident", "/api/v1/incidents", "close_incident", true],
      ["microsec", "attach_awseal", "/api/v1/awseal/attach", "append_supersede", false],
      ["gidora", "create_cve_bug", "/api/v1/issues", "close_bug", true],
      ["whisperwell", "alert_secops", "/api/v1/messages", "post_rollback_msg", true],
      ["microsec", "apply_awpatch", "/api/v1/awpatch/apply", "rollback_awpatch", true]
    ]
  };

  const rows = specs[playbook] || [];
  const steps = rows.map(([head, action, endpoint, rollbackAction, reversible], idx) => {
    const order = idx + 1;
    const stepId = `s${String(order).padStart(2, "0")}_${head}_${action}`;
    const extra = action === "draft_sovereign_kb"
      ? { ai_provider: "sovereign_local_zero_cost", cost_usd: 0.0 }
      : {};
    return {
      step_id: stepId,
      order,
      head,
      action,
      endpoint,
      idempotency_key: `${projectSlug}:${playbook}:${idempotencyKey}:${stepId}`,
      params: { ...p, ...extra },
      status: "executed",
      rollback: {
        step_id: stepId,
        head,
        rollback_action: rollbackAction,
        reversible
      }
    };
  });

  const rollbackPlan = steps.slice().reverse().map((s) => ({ ...s.rollback }));
  return { steps, rollbackPlan };
}

function buildAnbCells(playbook, trustTier, steps, decisionId, executedBy) {
  const cells = [
    {
      cell_id: "cell_plan",
      cell_type: "plan",
      title: `Hydra Playbook: ${playbook}`,
      trust_tier: trustTier,
      step_count: steps.length
    }
  ];
  if (decisionId) {
    cells.push({
      cell_id: "cell_checkpoint",
      cell_type: "checkpoint",
      decision_card_id: decisionId,
      approved_by: executedBy || "lead",
      status: "approved"
    });
  }
  for (const s of steps) {
    cells.push({
      cell_id: `cell_${s.step_id}`,
      cell_type: "tool_call",
      head: s.head,
      action: s.action,
      endpoint: s.endpoint,
      idempotency_key: s.idempotency_key,
      status: s.status
    });
  }
  cells.push({
    cell_id: "cell_result",
    cell_type: "result",
    status: "completed",
    steps_executed: steps.length
  });
  return cells;
}

async function computeReceiptHash(receiptCore) {
  return sha256Hex(canonicalJson(receiptCore));
}

function receiptCoreForHash(row) {
  return {
    schema: "aither.anb.receipt/v1",
    record_type: row.record_type || "execution",
    id: row.id,
    project_id: row.project_id,
    event_id: row.event_id,
    decision_id: row.decision_id || null,
    target_receipt_id: row.target_receipt_id || null,
    target_receipt_hash: row.target_receipt_hash || null,
    playbook: row.playbook,
    trust_tier: row.trust_tier,
    steps: typeof row.steps_json === "string" ? JSON.parse(row.steps_json) : row.steps,
    rollback_plan: typeof row.rollback_plan_json === "string"
      ? JSON.parse(row.rollback_plan_json)
      : row.rollback_plan,
    anb_cells: typeof row.anb_cells_json === "string"
      ? JSON.parse(row.anb_cells_json)
      : row.anb_cells,
    prev_hash: row.prev_hash,
    executed_by: row.executed_by || null,
    rollback_reason: row.record_type === "rollback" ? (row.rollback_reason || null) : null,
    created_at: row.created_at
  };
}

// ── D1 Schema Initialization ──────────────────────────────────────────────

export async function ensureHydraOpsTables(env) {
  if (!env || !env.DB) return;
  if (hydraOpsTablesReady.has(env.DB)) return;
  await env.DB.batch([
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS project_hydra_bindings (
        project_id TEXT PRIMARY KEY,
        webhook_secret_enc TEXT,
        webhook_secret_hint TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        updated_by TEXT,
        updated_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS project_hydra_policies (
        project_id TEXT NOT NULL,
        playbook TEXT NOT NULL,
        trust_tier TEXT NOT NULL,
        updated_by TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (project_id, playbook)
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS project_hydra_events (
        project_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        event_id TEXT NOT NULL,
        head TEXT NOT NULL,
        event_type TEXT NOT NULL,
        playbook TEXT,
        trust_tier TEXT NOT NULL,
        world_model_surprise REAL NOT NULL DEFAULT 0.0,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL,
        decision_id TEXT,
        receipt_id TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (project_id, idempotency_key)
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS project_hydra_decisions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        head TEXT NOT NULL,
        event_type TEXT NOT NULL,
        playbook TEXT NOT NULL,
        trust_tier TEXT NOT NULL,
        batch_approvable INTEGER NOT NULL DEFAULT 0,
        escalation_reason TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        facts_json TEXT NOT NULL,
        options_json TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        edited INTEGER NOT NULL DEFAULT 0,
        resolution TEXT,
        resolved_by TEXT,
        resolved_at TEXT,
        receipt_id TEXT,
        created_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE INDEX IF NOT EXISTS idx_hydra_decisions_proj_status
      ON project_hydra_decisions (project_id, status, trust_tier, created_at)
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS project_hydra_receipts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        record_type TEXT NOT NULL DEFAULT 'execution',
        event_id TEXT NOT NULL,
        decision_id TEXT,
        target_receipt_id TEXT,
        target_receipt_hash TEXT,
        rollback_receipt_id TEXT,
        playbook TEXT NOT NULL,
        trust_tier TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'executed',
        steps_json TEXT NOT NULL,
        rollback_plan_json TEXT NOT NULL,
        anb_cells_json TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        receipt_hash TEXT NOT NULL,
        executed_by TEXT,
        rolled_back_by TEXT,
        rolled_back_at TEXT,
        rollback_reason TEXT,
        created_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE INDEX IF NOT EXISTS idx_hydra_receipts_proj_created
      ON project_hydra_receipts (project_id, created_at DESC)
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS project_hydra_autonomy (
        project_id TEXT NOT NULL,
        playbook TEXT NOT NULL,
        total_decisions INTEGER NOT NULL DEFAULT 0,
        untouched_approvals INTEGER NOT NULL DEFAULT 0,
        edited_approvals INTEGER NOT NULL DEFAULT 0,
        rejections INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (project_id, playbook)
      )
    `)
  ]);
  hydraOpsTablesReady.add(env.DB);
}

// ── Route Factory ─────────────────────────────────────────────────────────

export function createHydraOpsRoutes(deps) {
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
    projectBySlug,
    membershipOf,
    can,
    audit
  } = deps;

  function roleRank(user, membership) {
    if (!user || user.banned_at || !membership || membership.banned_at) return 0;
    return ROLE_RANK[membership.role] || 0;
  }

  // Fail-closed 401 auth + 403 member/lead RBAC gate
  async function requireOpsAccess(env, slug, user, { requireLead = false } = {}) {
    if (!user || user.banned_at) {
      fail(401, "unauthorized", "Authentication required to access Hydra Ops Autopilot.");
    }
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    const rank = roleRank(user, membership);
    if (requireLead) {
      const leadAllowed =
        rank >= ROLE_RANK.lead ||
        (typeof can === "function" && can("lead", { user, membership, project, env }));
      if (!leadAllowed) {
        fail(403, "forbidden", "Lead or owner role required for this Hydra Ops action.");
      }
    } else if (rank < ROLE_RANK.member) {
      fail(403, "forbidden", "Active Space membership required to access Hydra Ops Autopilot.");
    }
    return { project, membership, rank };
  }

  async function loadPolicyMatrix(env, projectId) {
    const rows = await all(
      env,
      "SELECT playbook, trust_tier, updated_by, updated_at FROM project_hydra_policies WHERE project_id = ?",
      projectId
    );
    const byPb = new Map(rows.map((r) => [r.playbook, r]));
    const matrix = {};
    for (const pb of HYDRA_PLAYBOOKS) {
      const floor = HARD_T2_SET.has(pb) ? "T2" : "T0";
      const row = byPb.get(pb);
      let tier = row ? String(row.trust_tier || DEFAULT_PLAYBOOK_TIERS[pb]) : DEFAULT_PLAYBOOK_TIERS[pb];
      if ((TIER_RANK[tier] ?? 2) < TIER_RANK[floor]) tier = floor;
      matrix[pb] = {
        playbook: pb,
        tier,
        safety_floor: floor,
        hard_t2_locked: HARD_T2_SET.has(pb),
        updated_by: row ? row.updated_by : null,
        updated_at: row ? row.updated_at : null
      };
    }
    return matrix;
  }

  async function loadAutonomyList(env, projectId, policyMatrix) {
    const rows = await all(
      env,
      "SELECT * FROM project_hydra_autonomy WHERE project_id = ?",
      projectId
    );
    const byPb = new Map(rows.map((r) => [r.playbook, r]));
    const out = [];
    for (const pb of HYDRA_PLAYBOOKS) {
      const row = byPb.get(pb) || {
        total_decisions: 0,
        untouched_approvals: 0,
        edited_approvals: 0,
        rejections: 0
      };
      const total = Number(row.total_decisions || 0);
      const untouched = Number(row.untouched_approvals || 0);
      const rate = total > 0 ? untouched / total : 0;
      const pol = policyMatrix[pb];
      const hardLocked = HARD_T2_SET.has(pb);
      let eligible = false;
      let suggestedTier = null;
      let blockedReason = "";
      if (hardLocked) {
        blockedReason = "hard_t2_safety_floor";
      } else if (pol.tier === "T0") {
        blockedReason = "already_t0";
      } else if (
        total >= HYDRA_EARNED_AUTONOMY_MIN_RUNS &&
        rate >= HYDRA_EARNED_AUTONOMY_MIN_RATE
      ) {
        eligible = true;
        suggestedTier = pol.tier === "T1" ? "T0" : "T1";
      }
      out.push({
        playbook: pb,
        current_tier: pol.tier,
        safety_floor: pol.safety_floor,
        hard_t2_locked: hardLocked,
        total_decisions: total,
        untouched_approvals: untouched,
        edited_approvals: Number(row.edited_approvals || 0),
        rejections: Number(row.rejections || 0),
        untouched_rate: Number(rate.toFixed(4)),
        min_runs_required: HYDRA_EARNED_AUTONOMY_MIN_RUNS,
        min_rate_required: HYDRA_EARNED_AUTONOMY_MIN_RATE,
        promotion_eligible: eligible,
        suggested_tier: suggestedTier,
        blocked_reason: blockedReason
      });
    }
    return out;
  }

  async function recordAutonomy(env, projectId, playbook, { approved, edited }) {
    const now = nowIso();
    const existing = await one(
      env,
      "SELECT * FROM project_hydra_autonomy WHERE project_id = ? AND playbook = ?",
      projectId,
      playbook
    );
    const total = Number(existing ? existing.total_decisions : 0) + 1;
    const untouched = Number(existing ? existing.untouched_approvals : 0) + (approved && !edited ? 1 : 0);
    const editedCount = Number(existing ? existing.edited_approvals : 0) + (approved && edited ? 1 : 0);
    const rejections = Number(existing ? existing.rejections : 0) + (!approved ? 1 : 0);
    await run(
      env,
      `INSERT INTO project_hydra_autonomy
         (project_id, playbook, total_decisions, untouched_approvals, edited_approvals, rejections, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, playbook) DO UPDATE SET
         total_decisions = excluded.total_decisions,
         untouched_approvals = excluded.untouched_approvals,
         edited_approvals = excluded.edited_approvals,
         rejections = excluded.rejections,
         updated_at = excluded.updated_at`,
      projectId,
      playbook,
      total,
      untouched,
      editedCount,
      rejections,
      now
    );
    const matrix = await loadPolicyMatrix(env, projectId);
    const list = await loadAutonomyList(env, projectId, matrix);
    return list.find((item) => item.playbook === playbook);
  }

  async function sealAndStoreReceipt(env, {
    project,
    eventId,
    decisionId = null,
    playbook,
    trustTier,
    payload,
    idempotencyKey,
    executedBy
  }) {
    const latest = await one(
      env,
      "SELECT receipt_hash FROM project_hydra_receipts WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
      project.id
    );
    const prevHash = latest && latest.receipt_hash ? latest.receipt_hash : HYDRA_GENESIS_HASH;
    const { steps, rollbackPlan } = buildPlaybookPlan(playbook, payload, project.slug, idempotencyKey);
    const anbCells = buildAnbCells(playbook, trustTier, steps, decisionId, executedBy);
    const id = newId("rcpt");
    const createdAt = nowIso();
    const row = {
      id,
      project_id: project.id,
      record_type: "execution",
      event_id: eventId,
      decision_id: decisionId,
      target_receipt_id: null,
      target_receipt_hash: null,
      rollback_receipt_id: null,
      playbook,
      trust_tier: trustTier,
      status: "executed",
      steps_json: JSON.stringify(steps),
      rollback_plan_json: JSON.stringify(rollbackPlan),
      anb_cells_json: JSON.stringify(anbCells),
      prev_hash: prevHash,
      executed_by: executedBy || null,
      rolled_back_by: null,
      rolled_back_at: null,
      rollback_reason: null,
      created_at: createdAt
    };
    const receiptHash = await computeReceiptHash(receiptCoreForHash(row));
    await run(
      env,
      `INSERT INTO project_hydra_receipts
         (id, project_id, record_type, event_id, decision_id, target_receipt_id,
          target_receipt_hash, rollback_receipt_id, playbook, trust_tier, status,
          steps_json, rollback_plan_json, anb_cells_json, prev_hash, receipt_hash,
          executed_by, created_at)
       VALUES (?, ?, 'execution', ?, ?, NULL, NULL, NULL, ?, ?, 'executed', ?, ?, ?, ?, ?, ?, ?)`,
      id,
      project.id,
      eventId,
      decisionId,
      playbook,
      trustTier,
      row.steps_json,
      row.rollback_plan_json,
      row.anb_cells_json,
      prevHash,
      receiptHash,
      row.executed_by,
      createdAt
    );
    return {
      ...receiptCoreForHash(row),
      status: "executed",
      rolled_back_by: null,
      rolled_back_at: null,
      rollback_receipt_id: null,
      receipt_hash: receiptHash,
      hash_valid: true
    };
  }

  function formatDecision(row) {
    if (!row) return null;
    return {
      id: row.id,
      event_id: row.event_id,
      idempotency_key: row.idempotency_key,
      head: row.head,
      event_type: row.event_type,
      playbook: row.playbook,
      trust_tier: row.trust_tier,
      batch_approvable: Number(row.batch_approvable) === 1,
      escalation_reason: row.escalation_reason || "",
      title: row.title,
      summary: row.summary,
      facts: JSON.parse(row.facts_json || "[]"),
      options: JSON.parse(row.options_json || "[]"),
      payload: JSON.parse(row.payload_json || "{}"),
      status: row.status,
      edited: Number(row.edited) === 1,
      resolution: row.resolution || null,
      resolved_by: row.resolved_by || null,
      resolved_at: row.resolved_at || null,
      receipt_id: row.receipt_id || null,
      created_at: row.created_at
    };
  }

  async function formatReceiptWithCheck(row) {
    const core = receiptCoreForHash(row);
    const expected = await computeReceiptHash(core);
    return {
      ...core,
      status: row.status,
      rolled_back_by: row.rolled_back_by || null,
      rolled_back_at: row.rolled_back_at || null,
      rollback_reason: row.rollback_reason || null,
      rollback_receipt_id: row.rollback_receipt_id || null,
      receipt_hash: row.receipt_hash,
      hash_valid: safeEqual(row.receipt_hash, expected)
    };
  }

  async function resolveDecisionRow(env, project, user, row, { action, editedPayload = null, note = "" }) {
    if (row.status !== "open") {
      fail(409, "already_resolved", `Decision ${row.id} is already ${row.status}.`);
    }
    const act = String(action || "").trim().toLowerCase();
    if (!["approve", "edit", "reject"].includes(act)) {
      fail(400, "invalid_action", "action must be one of approve, edit, reject.");
    }
    const now = nowIso();
    const actor = user.login || user.id;

    if (act === "reject") {
      await run(
        env,
        `UPDATE project_hydra_decisions
         SET status = 'rejected', resolution = ?, resolved_by = ?, resolved_at = ?
         WHERE id = ? AND project_id = ?`,
        note ? `reject: ${String(note).slice(0, 200)}` : "reject",
        actor,
        now,
        row.id,
        project.id
      );
      const autonomy = await recordAutonomy(env, project.id, row.playbook, {
        approved: false,
        edited: false
      });
      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "hydra_ops.decision_rejected",
          target: row.id,
          detail: { playbook: row.playbook, trust_tier: row.trust_tier }
        });
      }
      const updated = await one(env, "SELECT * FROM project_hydra_decisions WHERE id = ?", row.id);
      return { decision: formatDecision(updated), receipt: null, earned_autonomy: autonomy };
    }

    const isEdit = act === "edit";
    const basePayload = JSON.parse(row.payload_json || "{}");
    const finalPayload = isEdit && editedPayload && typeof editedPayload === "object" && !Array.isArray(editedPayload)
      ? { ...basePayload, ...editedPayload }
      : basePayload;

    const receipt = await sealAndStoreReceipt(env, {
      project,
      eventId: row.event_id,
      decisionId: row.id,
      playbook: row.playbook,
      trustTier: row.trust_tier,
      payload: finalPayload,
      idempotencyKey: row.idempotency_key,
      executedBy: actor
    });

    await run(
      env,
      `UPDATE project_hydra_decisions
       SET status = 'approved', edited = ?, resolution = ?, resolved_by = ?, resolved_at = ?,
           receipt_id = ?, payload_json = ?
       WHERE id = ? AND project_id = ?`,
      isEdit ? 1 : 0,
      note ? `${act}: ${String(note).slice(0, 200)}` : act,
      actor,
      now,
      receipt.id,
      JSON.stringify(finalPayload),
      row.id,
      project.id
    );
    await run(
      env,
      `UPDATE project_hydra_events
       SET status = 'executed', receipt_id = ?
       WHERE project_id = ? AND idempotency_key = ?`,
      receipt.id,
      project.id,
      row.idempotency_key
    );

    const autonomy = await recordAutonomy(env, project.id, row.playbook, {
      approved: true,
      edited: isEdit
    });
    if (typeof audit === "function") {
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: isEdit ? "hydra_ops.decision_edited" : "hydra_ops.decision_approved",
        target: row.id,
        detail: { playbook: row.playbook, trust_tier: row.trust_tier, receipt_id: receipt.id }
      });
    }
    const updated = await one(env, "SELECT * FROM project_hydra_decisions WHERE id = ?", row.id);
    return { decision: formatDecision(updated), receipt, earned_autonomy: autonomy };
  }

  // ── Route Handlers ──────────────────────────────────────────────────────

  async function handleGetBrief({ env, user }, slug) {
    await ensureHydraOpsTables(env);
    const { project } = await requireOpsAccess(env, slug, user, { requireLead: false });
    const openRows = await all(
      env,
      `SELECT * FROM project_hydra_decisions
       WHERE project_id = ? AND status = 'open'
       ORDER BY created_at DESC`,
      project.id
    );
    const pendingT1 = [];
    const urgentT2 = [];
    for (const r of openRows) {
      const formatted = formatDecision(r);
      if (formatted.trust_tier === "T1" && formatted.batch_approvable && !HARD_T2_SET.has(formatted.playbook)) {
        pendingT1.push(formatted);
      } else {
        urgentT2.push(formatted);
      }
    }
    const t0Rows = await all(
      env,
      `SELECT * FROM project_hydra_receipts
       WHERE project_id = ? AND trust_tier = 'T0' AND record_type = 'execution'
       ORDER BY created_at DESC, rowid DESC LIMIT 50`,
      project.id
    );
    const overnightT0 = [];
    for (const r of t0Rows) overnightT0.push(await formatReceiptWithCheck(r));

    const policyMatrix = await loadPolicyMatrix(env, project.id);
    const autonomyList = await loadAutonomyList(env, project.id, policyMatrix);
    const promotionPrompts = autonomyList.filter((a) => a.promotion_eligible);

    return json({
      ok: true,
      workspace: project.slug,
      generated_at: nowIso(),
      pending_t1_batch: pendingT1,
      urgent_t2_cards: urgentT2,
      overnight_t0_receipts: overnightT0,
      earned_autonomy_prompts: promotionPrompts,
      autonomy: autonomyList,
      summary: {
        t1_pending: pendingT1.length,
        t2_urgent: urgentT2.length,
        t0_overnight: overnightT0.length,
        promotion_prompts: promotionPrompts.length
      }
    });
  }

  async function handleApproveBatch({ req, env, user }, slug) {
    await ensureHydraOpsTables(env);
    const { project } = await requireOpsAccess(env, slug, user, { requireLead: true });
    let body = {};
    const raw = await req.text();
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        fail(400, "bad_json", "Invalid JSON body.");
      }
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      fail(400, "invalid_body", "Body must be a JSON object.");
    }

    let targetRows = [];
    if (Array.isArray(body.decision_ids)) {
      for (const rawId of body.decision_ids) {
        const cid = String(rawId || "").trim();
        if (!cid) fail(400, "invalid_decision_id", "decision_ids must contain non-empty IDs.");
        const row = await one(
          env,
          "SELECT * FROM project_hydra_decisions WHERE id = ? AND project_id = ?",
          cid,
          project.id
        );
        if (!row) fail(404, "decision_not_found", `Decision ${cid} not found.`);
        if (row.status !== "open") fail(409, "already_resolved", `Decision ${cid} is already ${row.status}.`);
        // MANDATORY SECURITY INVARIANT: T2 items are NEVER batch-approved!
        if (
          row.trust_tier !== "T1" ||
          Number(row.batch_approvable) !== 1 ||
          HARD_T2_SET.has(row.playbook)
        ) {
          fail(
            403,
            "t2_batch_forbidden",
            `Decision ${cid} (${row.playbook}, ${row.trust_tier}) cannot be batch-approved; resolve individually.`
          );
        }
        targetRows.push(row);
      }
    } else {
      targetRows = await all(
        env,
        `SELECT * FROM project_hydra_decisions
         WHERE project_id = ? AND status = 'open' AND trust_tier = 'T1' AND batch_approvable = 1
         ORDER BY created_at ASC`,
        project.id
      );
      targetRows = targetRows.filter((r) => !HARD_T2_SET.has(r.playbook));
    }

    const results = [];
    for (const row of targetRows) {
      results.push(await resolveDecisionRow(env, project, user, row, { action: "approve" }));
    }
    return json({
      ok: true,
      workspace: project.slug,
      approved_count: results.length,
      results
    });
  }

  async function handleResolveDecision({ req, env, user }, slug, decisionId) {
    await ensureHydraOpsTables(env);
    const { project } = await requireOpsAccess(env, slug, user, { requireLead: true });
    const row = await one(
      env,
      "SELECT * FROM project_hydra_decisions WHERE id = ? AND project_id = ?",
      decisionId,
      project.id
    );
    if (!row) fail(404, "decision_not_found", `Decision ${decisionId} not found.`);
    const body = await readJson(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      fail(400, "invalid_body", "Body must be a JSON object.");
    }
    const res = await resolveDecisionRow(env, project, user, row, {
      action: body.action,
      editedPayload: body.edited_payload || null,
      note: body.note || ""
    });
    return json({ ok: true, workspace: project.slug, ...res });
  }

  async function handleGetPolicy({ env, user }, slug) {
    await ensureHydraOpsTables(env);
    const { project } = await requireOpsAccess(env, slug, user, { requireLead: false });
    const policies = await loadPolicyMatrix(env, project.id);
    const autonomy = await loadAutonomyList(env, project.id, policies);
    const binding = await one(
      env,
      "SELECT webhook_secret_hint, enabled, updated_by, updated_at FROM project_hydra_bindings WHERE project_id = ?",
      project.id
    );
    return json({
      ok: true,
      workspace: project.slug,
      policies,
      autonomy,
      webhook: {
        configured: Boolean(binding && binding.webhook_secret_hint),
        secret_hint: binding ? binding.webhook_secret_hint || "" : "",
        enabled: binding ? Number(binding.enabled) === 1 : false,
        updated_by: binding ? binding.updated_by : null,
        updated_at: binding ? binding.updated_at : null
      }
    });
  }

  async function handlePutPolicy({ req, env, user }, slug) {
    await ensureHydraOpsTables(env);
    const { project } = await requireOpsAccess(env, slug, user, { requireLead: true });
    const body = await readJson(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      fail(400, "invalid_body", "Body must be a JSON object.");
    }
    const now = nowIso();
    const actor = user.login || user.id;

    // 1. Validate & apply playbook tier updates (enforce hard T2 floors!)
    const updates = [];
    if (body.playbook && body.tier) {
      updates.push([String(body.playbook).trim(), String(body.tier).trim().toUpperCase()]);
    }
    if (body.policies && typeof body.policies === "object" && !Array.isArray(body.policies)) {
      for (const [pb, val] of Object.entries(body.policies)) {
        const tier = typeof val === "string" ? val : val && val.tier;
        updates.push([String(pb).trim(), String(tier || "").trim().toUpperCase()]);
      }
    }

    for (const [pb, tier] of updates) {
      if (!PLAYBOOK_SET.has(pb)) {
        fail(400, "unknown_playbook", `Unknown playbook '${pb}'.`);
      }
      if (!Object.prototype.hasOwnProperty.call(TIER_RANK, tier)) {
        fail(400, "invalid_tier", `Invalid trust tier '${tier}'; must be T0, T1, or T2.`);
      }
      // MANDATORY SECURITY INVARIANT: hard T2 floors NEVER lowered!
      if (HARD_T2_SET.has(pb) && tier !== "T2") {
        fail(
          403,
          "hard_t2_floor_violation",
          `Playbook '${pb}' has a hard T2 safety floor and cannot be lowered to ${tier}.`
        );
      }
    }

    for (const [pb, tier] of updates) {
      await run(
        env,
        `INSERT INTO project_hydra_policies (project_id, playbook, trust_tier, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id, playbook) DO UPDATE SET
           trust_tier = excluded.trust_tier,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        pb,
        tier,
        actor,
        now
      );
    }

    // 2. Optional 1-click Earned Autonomy promotion acceptance
    if (body.promote_playbook) {
      const pb = String(body.promote_playbook).trim();
      if (!PLAYBOOK_SET.has(pb)) fail(400, "unknown_playbook", `Unknown playbook '${pb}'.`);
      if (HARD_T2_SET.has(pb)) {
        fail(403, "hard_t2_floor_violation", `Playbook '${pb}' is locked at T2 and cannot be promoted.`);
      }
      const matrix = await loadPolicyMatrix(env, project.id);
      const list = await loadAutonomyList(env, project.id, matrix);
      const item = list.find((a) => a.playbook === pb);
      if (!item || !item.promotion_eligible || !item.suggested_tier) {
        fail(400, "promotion_not_eligible", `Playbook '${pb}' has not reached Earned Autonomy threshold.`);
      }
      await run(
        env,
        `INSERT INTO project_hydra_policies (project_id, playbook, trust_tier, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id, playbook) DO UPDATE SET
           trust_tier = excluded.trust_tier,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        pb,
        item.suggested_tier,
        actor,
        now
      );
    }

    // 3. Optional sealed webhook secret update (never exposed raw!)
    if (typeof body.webhook_secret === "string" && body.webhook_secret.trim()) {
      const rawSec = body.webhook_secret.trim();
      if (rawSec.length < MIN_SECRET_LEN || rawSec.length > MAX_SECRET_LEN) {
        fail(400, "invalid_secret_length", `webhook_secret must be ${MIN_SECRET_LEN}-${MAX_SECRET_LEN} chars.`);
      }
      const sealed = await sealSecret(env, rawSec);
      const hint = secretHint(rawSec);
      const enabled = body.enabled === false ? 0 : 1;
      await run(
        env,
        `INSERT INTO project_hydra_bindings
           (project_id, webhook_secret_enc, webhook_secret_hint, enabled, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           webhook_secret_enc = excluded.webhook_secret_enc,
           webhook_secret_hint = excluded.webhook_secret_hint,
           enabled = excluded.enabled,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        sealed,
        hint,
        enabled,
        actor,
        now
      );
    }

    if (typeof audit === "function") {
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "hydra_ops.policy_updated",
        target: project.slug,
        detail: {
          updated_playbooks: updates.map(([pb, t]) => `${pb}=${t}`),
          promoted: body.promote_playbook || null,
          webhook_rotated: Boolean(body.webhook_secret)
        }
      });
    }

    const policies = await loadPolicyMatrix(env, project.id);
    const binding = await one(
      env,
      "SELECT webhook_secret_hint, enabled, updated_by, updated_at FROM project_hydra_bindings WHERE project_id = ?",
      project.id
    );
    return json({
      ok: true,
      workspace: project.slug,
      policies,
      webhook: {
        configured: Boolean(binding && binding.webhook_secret_hint),
        secret_hint: binding ? binding.webhook_secret_hint || "" : "",
        enabled: binding ? Number(binding.enabled) === 1 : false
      }
    });
  }

  async function handlePostEvents({ req, env }, slug) {
    await ensureHydraOpsTables(env);
    const project = typeof projectBySlug === "function"
      ? await projectBySlug(env, slug)
      : await loadProject(env, slug).catch(() => null);
    if (!project) fail(404, "not_found", "Project not found.");

    const binding = await one(
      env,
      "SELECT * FROM project_hydra_bindings WHERE project_id = ?",
      project.id
    );
    let secret = null;
    if (binding && Number(binding.enabled) === 1 && binding.webhook_secret_enc) {
      secret = await unsealSecret(env, binding.webhook_secret_enc);
    } else if (!binding && env && env.HYDRA_WEBHOOK_SECRET) {
      secret = String(env.HYDRA_WEBHOOK_SECRET).trim() || null;
    }
    if (!secret) {
      fail(401, "webhook_secret_not_configured", "Refusing event: Hydra webhook secret is not configured.");
    }

    const rawBody = await req.text();
    const byteLen = new TextEncoder().encode(rawBody).byteLength;
    if (byteLen === 0) fail(400, "empty_body", "Webhook body must not be empty.");
    if (byteLen > HYDRA_MAX_BODY_BYTES) fail(413, "payload_too_large", "Webhook body exceeds 1 MiB.");

    const sigHeader = req.headers.get("x-hydra-signature") || "";
    const tsHeader = req.headers.get("x-hydra-timestamp");
    const valid = await verifyHydraWebhookSignature(rawBody, sigHeader, tsHeader, secret, {
      requireTimestamp: true
    });
    if (!valid) {
      fail(401, "invalid_signature", "Invalid or missing X-Hydra-Signature / X-Hydra-Timestamp.");
    }

    let parsed;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      fail(400, "bad_json", "Webhook body is not valid JSON.");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      fail(400, "invalid_payload", "Webhook payload must be a JSON object.");
    }

    const head = String(parsed.head || parsed.source || "").trim().toLowerCase();
    if (!HEAD_SET.has(head)) {
      fail(400, "unknown_head", `Unknown Hydra head '${head}'.`);
    }
    const eventType = String(parsed.event_type || parsed.type || "").trim().toLowerCase();
    if (!eventType || eventType.length > 96) {
      fail(400, "invalid_event_type", "event_type is required (<= 96 chars).");
    }

    const rawSurprise = parsed.world_model_surprise ?? 0;
    const surprise = typeof rawSurprise === "boolean" ? NaN : Number(rawSurprise);
    if (!Number.isFinite(surprise) || surprise < 0 || surprise > 1) {
      fail(400, "invalid_surprise", "world_model_surprise must be a finite number in [0, 1].");
    }

    // Derive idempotency_key strictly from signed body content (NEVER from unsigned headers)
    const signedIdem = String(parsed.idempotency_key || "").trim();
    const signedEventId = String(parsed.event_id || "").trim();
    const eventId = (signedEventId || newId("evt")).slice(0, 96);
    const idempotencyKey = signedIdem
      ? signedIdem.slice(0, 128)
      : signedEventId
        ? `idem_${(await sha256Hex(`${project.id}:${head}:${eventType}:${signedEventId}`)).slice(0, 24)}`
        : `idem_${(await sha256Hex(`${project.id}:${rawBody}`)).slice(0, 24)}`;

    const prior = await one(
      env,
      "SELECT * FROM project_hydra_events WHERE project_id = ? AND idempotency_key = ?",
      project.id,
      idempotencyKey
    );
    if (prior) {
      return json({
        ok: true,
        duplicate: true,
        verified: true,
        event_id: prior.event_id,
        idempotency_key: prior.idempotency_key,
        playbook: prior.playbook,
        trust_tier: prior.trust_tier,
        status: prior.status,
        decision_id: prior.decision_id || null,
        receipt_id: prior.receipt_id || null
      });
    }

    const payloadObj = parsed.payload && typeof parsed.payload === "object" && !Array.isArray(parsed.payload)
      ? parsed.payload
      : {};
    const playbook = EVENT_TO_PLAYBOOK[`${head}:${eventType}`] || null;
    const now = nowIso();

    if (!playbook) {
      await run(
        env,
        `INSERT INTO project_hydra_events
           (project_id, idempotency_key, event_id, head, event_type, playbook, trust_tier,
            world_model_surprise, payload_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'T0', ?, ?, 'ignored_no_playbook', ?)`,
        project.id,
        idempotencyKey,
        eventId,
        head,
        eventType,
        surprise,
        JSON.stringify(payloadObj),
        now
      );
      return json({
        ok: true,
        duplicate: false,
        verified: true,
        event_id: eventId,
        idempotency_key: idempotencyKey,
        playbook: null,
        status: "ignored_no_playbook"
      });
    }

    const policies = await loadPolicyMatrix(env, project.id);
    let tier = policies[playbook].tier;
    let escalationReason = "";
    if (HARD_T2_SET.has(playbook)) tier = "T2";
    if (surprise >= HYDRA_SURPRISE_THRESHOLD && tier !== "T2") {
      tier = "T2";
      escalationReason = `world_model_surprise>=${HYDRA_SURPRISE_THRESHOLD}`;
    }

    if (tier === "T0") {
      const receipt = await sealAndStoreReceipt(env, {
        project,
        eventId,
        decisionId: null,
        playbook,
        trustTier: "T0",
        payload: payloadObj,
        idempotencyKey,
        executedBy: "autopilot_t0"
      });
      await run(
        env,
        `INSERT INTO project_hydra_events
           (project_id, idempotency_key, event_id, head, event_type, playbook, trust_tier,
            world_model_surprise, payload_json, status, receipt_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'T0', ?, ?, 'executed', ?, ?)`,
        project.id,
        idempotencyKey,
        eventId,
        head,
        eventType,
        playbook,
        surprise,
        JSON.stringify(payloadObj),
        receipt.id,
        now
      );
      return json({
        ok: true,
        duplicate: false,
        verified: true,
        event_id: eventId,
        idempotency_key: idempotencyKey,
        playbook,
        trust_tier: "T0",
        status: "executed",
        receipt
      });
    }

    const decisionId = newCardId();
    const batchApprovable = tier === "T1" && !HARD_T2_SET.has(playbook);
    const { steps } = buildPlaybookPlan(playbook, payloadObj, project.slug, idempotencyKey);
    const title = `[${tier}] ${playbook} (${head}: ${eventType})`;
    const summary = `Approve autonomous playbook '${playbook}' for workspace '${project.slug}' (${steps.length} steps).`;
    const facts = [
      `Workspace: ${project.slug}`,
      `Head: ${head} (${eventType})`,
      `Playbook: ${playbook} | Tier: ${tier}`,
      `Steps: ${steps.length}`
    ];
    if (escalationReason) facts.push(`Escalated: ${escalationReason}`);
    if (!batchApprovable) facts.push("Batch approval: DISABLED (individual approval required)");
    const options = [
      { key: "approve", label: "Approve & Execute", recommended: true },
      { key: "edit", label: "Edit & Execute", recommended: false },
      { key: "reject", label: "Reject", recommended: false }
    ];

    await run(
      env,
      `INSERT INTO project_hydra_decisions
         (id, project_id, event_id, idempotency_key, head, event_type, playbook, trust_tier,
          batch_approvable, escalation_reason, title, summary, facts_json, options_json,
          payload_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      decisionId,
      project.id,
      eventId,
      idempotencyKey,
      head,
      eventType,
      playbook,
      tier,
      batchApprovable ? 1 : 0,
      escalationReason,
      title,
      summary,
      JSON.stringify(facts),
      JSON.stringify(options),
      JSON.stringify(payloadObj),
      now
    );
    await run(
      env,
      `INSERT INTO project_hydra_events
         (project_id, idempotency_key, event_id, head, event_type, playbook, trust_tier,
          world_model_surprise, payload_json, status, decision_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_decision', ?, ?)`,
      project.id,
      idempotencyKey,
      eventId,
      head,
      eventType,
      playbook,
      tier,
      surprise,
      JSON.stringify(payloadObj),
      decisionId,
      now
    );

    const stored = await one(env, "SELECT * FROM project_hydra_decisions WHERE id = ?", decisionId);
    return json({
      ok: true,
      duplicate: false,
      verified: true,
      event_id: eventId,
      idempotency_key: idempotencyKey,
      playbook,
      trust_tier: tier,
      batch_approvable: batchApprovable,
      escalation_reason: escalationReason,
      status: "pending_decision",
      decision: formatDecision(stored)
    }, 201);
  }

  async function handleGetReceipts({ env, user, url }, slug) {
    await ensureHydraOpsTables(env);
    const { project } = await requireOpsAccess(env, slug, user, { requireLead: false });
    const pb = (url.searchParams.get("playbook") || "").trim();
    const tier = (url.searchParams.get("trust_tier") || "").trim().toUpperCase();
    const status = (url.searchParams.get("status") || "").trim().toLowerCase();
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") || 50) || 50));

    let sql = "SELECT * FROM project_hydra_receipts WHERE project_id = ?";
    const params = [project.id];
    if (pb && PLAYBOOK_SET.has(pb)) {
      sql += " AND playbook = ?";
      params.push(pb);
    }
    if (tier && Object.prototype.hasOwnProperty.call(TIER_RANK, tier)) {
      sql += " AND trust_tier = ?";
      params.push(tier);
    }
    if (status && ["executed", "rolled_back"].includes(status)) {
      sql += " AND status = ?";
      params.push(status);
    }
    sql += " ORDER BY created_at DESC, rowid DESC LIMIT ?";
    params.push(limit);

    const rows = await all(env, sql, ...params);
    const receipts = [];
    for (const r of rows) receipts.push(await formatReceiptWithCheck(r));
    return json({ ok: true, workspace: project.slug, count: receipts.length, receipts });
  }

  async function handleRollbackReceipt({ req, env, user }, slug, receiptId) {
    await ensureHydraOpsTables(env);
    const { project } = await requireOpsAccess(env, slug, user, { requireLead: true });
    const row = await one(
      env,
      "SELECT * FROM project_hydra_receipts WHERE id = ? AND project_id = ?",
      receiptId,
      project.id
    );
    if (!row) fail(404, "receipt_not_found", `Receipt ${receiptId} not found.`);
    if (row.record_type === "rollback") {
      fail(409, "already_rolled_back", `Receipt ${receiptId} is already a rollback record.`);
    }
    const verified = await formatReceiptWithCheck(row);
    if (!verified.hash_valid) {
      fail(409, "receipt_tampered", `Receipt ${receiptId} failed SHA-256 integrity verification.`);
    }
    if (row.status === "rolled_back") {
      fail(409, "already_rolled_back", `Receipt ${receiptId} is already rolled back.`);
    }

    let body = {};
    const raw = await req.text();
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        fail(400, "bad_json", "Invalid JSON body.");
      }
    }
    const reason = String((body && body.reason) || "operator_rollback").trim().slice(0, 240);
    const now = nowIso();
    const actor = user.login || user.id;

    // Append a new chained rollback receipt off the true workspace chain head,
    // leaving the original receipt's sealed receipt_hash immutable!
    const latest = await one(
      env,
      "SELECT receipt_hash FROM project_hydra_receipts WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
      project.id
    );
    const currentHead = latest && latest.receipt_hash ? latest.receipt_hash : HYDRA_GENESIS_HASH;
    const rbPlan = JSON.parse(row.rollback_plan_json || "[]");
    const rbSteps = rbPlan.map((item) => ({ ...item, executed: true, executed_at: now }));
    const rbCells = [
      {
        cell_id: "cell_rollback_plan",
        cell_type: "plan",
        title: `Rollback ${row.playbook} (${receiptId})`,
        target_receipt_id: receiptId,
        target_receipt_hash: row.receipt_hash
      },
      {
        cell_id: "cell_rollback_result",
        cell_type: "result",
        status: "rolled_back",
        steps_rolled_back: rbSteps.length
      }
    ];
    const rbId = newId("rcpt_rb");
    const rbRow = {
      id: rbId,
      project_id: project.id,
      record_type: "rollback",
      event_id: row.event_id,
      decision_id: row.decision_id || null,
      target_receipt_id: receiptId,
      target_receipt_hash: row.receipt_hash,
      rollback_receipt_id: null,
      playbook: row.playbook,
      trust_tier: row.trust_tier,
      status: "rolled_back",
      steps_json: JSON.stringify(rbSteps),
      rollback_plan_json: JSON.stringify(rbPlan),
      anb_cells_json: JSON.stringify(rbCells),
      prev_hash: currentHead,
      executed_by: actor,
      rolled_back_by: actor,
      rolled_back_at: now,
      rollback_reason: reason,
      created_at: now
    };
    const rbHash = await computeReceiptHash(receiptCoreForHash(rbRow));

    await run(
      env,
      `INSERT INTO project_hydra_receipts
         (id, project_id, record_type, event_id, decision_id, target_receipt_id,
          target_receipt_hash, rollback_receipt_id, playbook, trust_tier, status,
          steps_json, rollback_plan_json, anb_cells_json, prev_hash, receipt_hash,
          executed_by, rolled_back_by, rolled_back_at, rollback_reason, created_at)
       VALUES (?, ?, 'rollback', ?, ?, ?, ?, NULL, ?, ?, 'rolled_back', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      rbId,
      project.id,
      row.event_id,
      row.decision_id || null,
      receiptId,
      row.receipt_hash,
      row.playbook,
      row.trust_tier,
      rbRow.steps_json,
      rbRow.rollback_plan_json,
      rbRow.anb_cells_json,
      currentHead,
      rbHash,
      actor,
      actor,
      now,
      reason,
      now
    );

    // Update operational status metadata on R1 without altering R1's sealed receipt_hash!
    await run(
      env,
      `UPDATE project_hydra_receipts
       SET status = 'rolled_back', rolled_back_by = ?, rolled_back_at = ?,
           rollback_reason = ?, rollback_receipt_id = ?
       WHERE id = ? AND project_id = ?`,
      actor,
      now,
      reason,
      rbId,
      receiptId,
      project.id
    );
    if (typeof audit === "function") {
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "hydra_ops.receipt_rolled_back",
        target: receiptId,
        detail: { playbook: row.playbook, reason, rollback_receipt_id: rbId }
      });
    }
    const storedOriginal = await one(env, "SELECT * FROM project_hydra_receipts WHERE id = ?", receiptId);
    const storedRollback = await one(env, "SELECT * FROM project_hydra_receipts WHERE id = ?", rbId);
    return json({
      ok: true,
      workspace: project.slug,
      receipt: await formatReceiptWithCheck(storedOriginal),
      rollback_receipt: await formatReceiptWithCheck(storedRollback)
    });
  }

  return [
    ["GET", /^\/api\/projects\/([^/]+)\/hydra-ops\/brief$/, handleGetBrief],
    ["POST", /^\/api\/projects\/([^/]+)\/hydra-ops\/brief\/approve-batch$/, handleApproveBatch],
    ["POST", /^\/api\/projects\/([^/]+)\/hydra-ops\/decisions\/([^/]+)\/resolve$/, handleResolveDecision],
    ["GET", /^\/api\/projects\/([^/]+)\/hydra-ops\/policy$/, handleGetPolicy],
    ["PUT", /^\/api\/projects\/([^/]+)\/hydra-ops\/policy$/, handlePutPolicy],
    ["POST", /^\/api\/projects\/([^/]+)\/hydra-ops\/events$/, handlePostEvents],
    ["GET", /^\/api\/projects\/([^/]+)\/hydra-ops\/receipts$/, handleGetReceipts],
    ["POST", /^\/api\/projects\/([^/]+)\/hydra-ops\/receipts\/([^/]+)\/rollback$/, handleRollbackReceipt]
  ];
}

// ── MCP Tools & OpenAPI Path Descriptors ──────────────────────────────────

export const HYDRA_OPS_MCP_TOOLS = Object.freeze([
  {
    name: "hydra_ops_morning_brief",
    description: "Fetch the 60-second Hydra Morning Brief (pending T1 batch, urgent T2 cards, overnight T0 receipts, Earned Autonomy prompts).",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: { slug: { type: "string" } }
    }
  },
  {
    name: "hydra_ops_approve_t1_batch",
    description: "Approve queued T1 Morning Brief items in one click (Lead/Owner only; rejects T2 items).",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: { type: "string" },
        decision_ids: { type: "array", items: { type: "string" } }
      }
    }
  },
  {
    name: "hydra_ops_resolve_decision",
    description: "Approve, edit, or reject an individual T1/T2 Decision Card (Lead/Owner only).",
    inputSchema: {
      type: "object",
      required: ["slug", "decision_id", "action"],
      properties: {
        slug: { type: "string" },
        decision_id: { type: "string" },
        action: { type: "string", enum: ["approve", "edit", "reject"] },
        edited_payload: { type: "object" },
        note: { type: "string" }
      }
    }
  },
  {
    name: "hydra_ops_rollback_receipt",
    description: "Verify SHA-256 receipt integrity and execute 1-click rollback (Lead/Owner only).",
    inputSchema: {
      type: "object",
      required: ["slug", "receipt_id"],
      properties: {
        slug: { type: "string" },
        receipt_id: { type: "string" },
        reason: { type: "string" }
      }
    }
  }
]);

export async function handleHydraOpsMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
  const slug = encodeURIComponent(String((args && args.slug) || "").trim());
  if (!slug) throw new ToolError("slug is required");

  const invoke = async (method, path, body = undefined) => {
    const headers = body !== undefined ? { "content-type": "application/json" } : {};
    const req = new Request(`${origin}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    const data = await res.json();
    if (!res.ok) throw new ToolError(data.message || data.error || `HTTP ${res.status}`);
    return data;
  };

  if (name === "hydra_ops_morning_brief") {
    if (typeof need === "function") need("read");
    return invoke("GET", `/api/projects/${slug}/hydra-ops/brief`);
  }
  if (name === "hydra_ops_approve_t1_batch") {
    if (typeof need === "function") need("write");
    const body = Array.isArray(args.decision_ids) ? { decision_ids: args.decision_ids } : {};
    return invoke("POST", `/api/projects/${slug}/hydra-ops/brief/approve-batch`, body);
  }
  if (name === "hydra_ops_resolve_decision") {
    if (typeof need === "function") need("write");
    const did = encodeURIComponent(String(args.decision_id || "").trim());
    if (!did) throw new ToolError("decision_id is required");
    return invoke("POST", `/api/projects/${slug}/hydra-ops/decisions/${did}/resolve`, {
      action: args.action,
      edited_payload: args.edited_payload,
      note: args.note
    });
  }
  if (name === "hydra_ops_rollback_receipt") {
    if (typeof need === "function") need("write");
    const rid = encodeURIComponent(String(args.receipt_id || "").trim());
    if (!rid) throw new ToolError("receipt_id is required");
    return invoke("POST", `/api/projects/${slug}/hydra-ops/receipts/${rid}/rollback`, {
      reason: args.reason || ""
    });
  }
  return null;
}

export const HYDRA_OPS_OPENAPI_PATHS = Object.freeze({
  "/api/projects/{slug}/hydra-ops/brief": {
    get: { summary: "60-second Hydra Morning Brief digest", tags: ["HydraOps"] }
  },
  "/api/projects/{slug}/hydra-ops/brief/approve-batch": {
    post: { summary: "One-click approve queued T1 Morning Brief batch (Lead only; blocks T2)", tags: ["HydraOps"] }
  },
  "/api/projects/{slug}/hydra-ops/decisions/{id}/resolve": {
    post: { summary: "Approve, edit, or reject an individual T1/T2 Decision Card (Lead only)", tags: ["HydraOps"] }
  },
  "/api/projects/{slug}/hydra-ops/policy": {
    get: { summary: "Get per-workspace Hydra trust policy matrix & Earned Autonomy stats", tags: ["HydraOps"] },
    put: { summary: "Update trust policy matrix or sealed webhook secret (Lead only; enforces T2 floors)", tags: ["HydraOps"] }
  },
  "/api/projects/{slug}/hydra-ops/events": {
    post: { summary: "Verified HMAC-SHA256 + timestamp replay-guarded Hydra webhook ingress", tags: ["HydraOps"] }
  },
  "/api/projects/{slug}/hydra-ops/receipts": {
    get: { summary: "List tamper-evident SHA-256 Hydra execution receipts", tags: ["HydraOps"] }
  },
  "/api/projects/{slug}/hydra-ops/receipts/{id}/rollback": {
    post: { summary: "Verify SHA-256 receipt integrity and execute 1-click rollback (Lead only)", tags: ["HydraOps"] }
  }
});

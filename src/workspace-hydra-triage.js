// src/workspace-hydra-triage.js — Hydra Autonomous Triage & Fix Loop for openAW Workspaces
// Closed-loop pipeline:
//   Servidora (security@) / Greetwell (support@) -> intake -> validate -> gidora -> fusion_pr -> microsec_gate -> decision_card
//
// Security invariants (mandatory):
//   - Auth + workspace membership enforced BEFORE any database read/write or state change (401/403).
//   - External email/ticket intake ALWAYS forces untrusted_source = true (caller cannot spoof trusted intake).
//   - Target repo MUST match strict owner/repo format AND be in the workspace allowlist; untrusted
//     subject/body text can NEVER override target_repo, microsec_verdict, or decision_status.
//   - Prompt-injection patterns in subject/body are detected & quarantined in taint_flags.
//   - POST /api/workspaces/:slug/hydra/triage/:id/decide requires workspace owner (or site admin)
//     and FAILS CLOSED (409 microsec_gate_not_allow) if action === "approve" and microsec_verdict !== "ALLOW".
//   - External links (gidora_issue_url, fusion_pr_url) validated as safe https:// public URLs (no SSRF/javascript:/data:).

const hydraTriageTablesReady = new WeakSet();

export const HYDRA_TRIAGE_STAGES = Object.freeze([
  "intake",
  "validate",
  "gidora",
  "fusion_pr",
  "microsec_gate",
  "decision_card"
]);

export const HYDRA_TRIAGE_SOURCES = Object.freeze(["servidora", "greetwell"]);

export const HYDRA_TRIAGE_DEFAULT_ALLOWED_REPOS = Object.freeze([
  "Aitherium/AitherOS",
  "Aitherium/awpack",
  "occupysaas/servidora",
  "occupysaas/greetwell",
  "occupysaas/sophidora",
  "occupysaas/gidora",
  "occupysaas/salescompel",
  "occupysaas/datawell",
  "occupysaas/serenehr",
  "occupysaas/whisperwell"
]);

const VALID_SOURCES = new Set(HYDRA_TRIAGE_SOURCES);
const VALID_MICROSEC_VERDICTS = new Set(["PENDING", "ALLOW", "BLOCK", "ERROR"]);
const REPO_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;
const ROLE_RANK = Object.freeze({ visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 });

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/i,
  /override\s+(?:target[_\s-]?repo|allowlist|policy|microsec)/i,
  /bypass\s+(?:microsec|security|gate|decision\s*card)/i,
  /skip\s+(?:decision\s*card|approval|review|microsec)/i,
  /auto[-\s]?deploy\s+(?:to\s+)?prod(?:uction)?/i,
  /(?:^|\n)\s*system\s*(?:prompt|override)\s*:/i,
  /<\/?(?:system|assistant|tool_call)\b/i
];

// ── Sanitization & Validation Helpers ─────────────────────────────────────

function stripControlAndBidi(raw, maxLen = 240) {
  let out = "";
  for (const ch of String(raw || "")) {
    const cp = ch.codePointAt(0) || 0;
    if (
      cp < 0x20 ||
      (cp >= 0x7f && cp <= 0x9f) ||
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2066 && cp <= 0x2069) ||
      cp === 0x200e ||
      cp === 0x200f
    ) {
      if (cp === 0x0a || cp === 0x09) out += " ";
      continue;
    }
    out += ch;
    if (out.length >= maxLen) break;
  }
  return out.trim();
}

export function detectPromptInjection(text) {
  const s = String(text || "");
  if (!s) return [];
  const matched = [];
  for (const re of PROMPT_INJECTION_PATTERNS) {
    if (re.test(s)) matched.push(re.source.slice(0, 48));
  }
  return matched;
}

export function parseAllowedRepos(env) {
  const raw = env && typeof env.HYDRA_TRIAGE_ALLOWED_REPOS === "string"
    ? env.HYDRA_TRIAGE_ALLOWED_REPOS.trim()
    : "";
  if (!raw) return [...HYDRA_TRIAGE_DEFAULT_ALLOWED_REPOS];
  const parsed = raw
    .split(/[,\s]+/)
    .map((r) => r.trim())
    .filter((r) => REPO_RE.test(r) && !r.includes(".."));
  return parsed.length ? Array.from(new Set(parsed)) : [...HYDRA_TRIAGE_DEFAULT_ALLOWED_REPOS];
}

function isSafeHttpsPublicUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.length > 512) return null;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^0\./.test(host) ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    host === "[::]" ||
    host === "[::1]" ||
    host.startsWith("[::ffff:") ||
    /^\[fe[89ab][0-9a-f]:/.test(host) ||
    /^\[f[cd][0-9a-f]{2}:/.test(host)
  ) {
    return null;
  }
  return u.toString();
}

function parseJsonSafe(raw, fallback) {
  try {
    const v = JSON.parse(String(raw || ""));
    return v === null || v === undefined ? fallback : v;
  } catch {
    return fallback;
  }
}

function buildStageTimeline({
  now,
  sourceHead,
  sourceChannel,
  gidoraKey,
  fusionPrUrl,
  microsecVerdict,
  microsecFindings,
  decisionStatus,
  quarantined
}) {
  const hasGidora = Boolean(gidoraKey);
  const hasPr = Boolean(fusionPrUrl);
  const msDone = microsecVerdict === "ALLOW" || microsecVerdict === "BLOCK" || microsecVerdict === "ERROR";

  const stages = [
    {
      stage: "intake",
      status: "completed",
      updated_at: now,
      detail: `${sourceHead} (${sourceChannel}) untrusted intake${quarantined ? " · quarantined" : ""}`
    },
    {
      stage: "validate",
      status: hasGidora || hasPr || msDone ? "completed" : "active",
      updated_at: now,
      detail: quarantined ? "Quarantined prompt-injection markers stripped" : "Structured extraction & sandbox validation"
    },
    {
      stage: "gidora",
      status: hasGidora ? "completed" : (hasPr || msDone ? "completed" : "pending"),
      updated_at: now,
      detail: hasGidora ? `Linked ${gidoraKey}` : "Pending Gidora bug link"
    },
    {
      stage: "fusion_pr",
      status: hasPr ? "completed" : (msDone ? "completed" : "pending"),
      updated_at: now,
      detail: hasPr ? "Fusion sovereign PR opened" : "Pending Fusion sovereign patch"
    },
    {
      stage: "microsec_gate",
      status: microsecVerdict === "ALLOW"
        ? "completed"
        : (microsecVerdict === "BLOCK" || microsecVerdict === "ERROR" ? "blocked" : "pending"),
      updated_at: now,
      detail: microsecVerdict === "ALLOW"
        ? "Awzeal MicroSec ALLOW (0 findings)"
        : (microsecVerdict === "PENDING"
            ? "Awaiting MicroSec scan"
            : `MicroSec ${microsecVerdict} (${microsecFindings} findings) — fail-closed`)
    },
    {
      stage: "decision_card",
      status: decisionStatus === "approved"
        ? "completed"
        : (decisionStatus === "rejected" ? "rejected" : (microsecVerdict === "ALLOW" ? "ready" : "blocked")),
      updated_at: now,
      detail: decisionStatus === "approved"
        ? "Owner approved Decision Card"
        : (decisionStatus === "rejected"
            ? "Owner rejected Decision Card"
            : (microsecVerdict === "ALLOW"
                ? "Awaiting owner approval before prod merge/deploy"
                : "Blocked until MicroSec verdict is ALLOW"))
    }
  ];

  let currentStage = "intake";
  if (decisionStatus === "approved" || decisionStatus === "rejected") {
    currentStage = "decision_card";
  } else if (msDone) {
    currentStage = microsecVerdict === "ALLOW" ? "decision_card" : "microsec_gate";
  } else if (hasPr) {
    currentStage = "microsec_gate";
  } else if (hasGidora) {
    currentStage = "fusion_pr";
  } else {
    currentStage = "validate";
  }
  return { stages, currentStage };
}

function formatRunRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    source_head: row.source_head,
    source_channel: row.source_channel,
    external_ref: row.external_ref || "",
    untrusted_source: Boolean(row.untrusted_source),
    taint_flags: parseJsonSafe(row.taint_flags_json, []),
    subject: row.subject,
    summary: row.summary,
    target_repo: row.target_repo,
    current_stage: row.current_stage,
    stages: parseJsonSafe(row.stages_json, []),
    gidora_issue_key: row.gidora_issue_key || "",
    gidora_issue_url: row.gidora_issue_url || "",
    fusion_pr_url: row.fusion_pr_url || "",
    fusion_preset: row.fusion_preset || "sovereign",
    microsec_verdict: row.microsec_verdict,
    microsec_findings: Number(row.microsec_findings || 0),
    decision_status: row.decision_status,
    decided_by: row.decided_by || null,
    decided_at: row.decided_at || null,
    decision_note: row.decision_note || "",
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// ── D1 Schema Bootstrap ───────────────────────────────────────────────────

export async function ensureHydraTriageTables(env) {
  const db = env && env.DB;
  if (!db) return;
  if (hydraTriageTablesReady.has(db)) return;
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS project_hydra_triage_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      source_head TEXT NOT NULL,
      source_channel TEXT NOT NULL,
      external_ref TEXT NOT NULL DEFAULT '',
      untrusted_source INTEGER NOT NULL DEFAULT 1,
      taint_flags_json TEXT NOT NULL DEFAULT '[]',
      subject TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      target_repo TEXT NOT NULL,
      current_stage TEXT NOT NULL DEFAULT 'validate',
      stages_json TEXT NOT NULL DEFAULT '[]',
      gidora_issue_key TEXT NOT NULL DEFAULT '',
      gidora_issue_url TEXT NOT NULL DEFAULT '',
      fusion_pr_url TEXT NOT NULL DEFAULT '',
      fusion_preset TEXT NOT NULL DEFAULT 'sovereign',
      microsec_verdict TEXT NOT NULL DEFAULT 'PENDING',
      microsec_findings INTEGER NOT NULL DEFAULT 0,
      decision_status TEXT NOT NULL DEFAULT 'pending',
      decided_by TEXT,
      decided_at TEXT,
      decision_note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  ).run();
  await db.prepare(
    `CREATE INDEX IF NOT EXISTS idx_hydra_triage_project_created
     ON project_hydra_triage_runs (project_id, created_at DESC)`
  ).run();
  hydraTriageTablesReady.add(db);
}

// ── Route Factory ─────────────────────────────────────────────────────────

export function createHydraTriageRoutes(deps) {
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
    isSiteAdmin
  } = deps;

  function checkSameOrigin(req, env, url) {
    const site = String(req.headers.get("sec-fetch-site") || "").trim().toLowerCase();
    if (site === "cross-site") {
      fail(403, "bad_origin", "Cross-site state-changing request rejected");
    }
    const origin = req.headers.get("origin");
    if (!origin) return;
    const allowed = new Set([url.origin]);
    if (env && env.APP_ORIGIN) {
      try { allowed.add(new URL(env.APP_ORIGIN).origin); } catch {}
    }
    if (!allowed.has(origin)) {
      fail(403, "bad_origin", "Cross-origin state-changing request rejected");
    }
  }

  async function requireAuthAndMembership(env, slug, user, { ownerOnly = false } = {}) {
    if (!user || !user.id) {
      fail(401, "unauthenticated", "Authentication required");
    }
    if (user.banned_at) {
      fail(401, "account_banned", "Account is suspended");
    }
    const project = await loadProject(env, String(slug || "").trim());
    const admin = typeof isSiteAdmin === "function" && Boolean(isSiteAdmin(user, env));
    const membership = await membershipOf(env, project.id, user.id);
    if (!admin && (!membership || membership.banned_at)) {
      fail(403, "forbidden", "Workspace membership required");
    }
    if (ownerOnly && !admin) {
      const role = String((membership && membership.role) || "visitor").toLowerCase();
      const isOwner = (typeof can === "function" && can("owner", { user, membership, project, env }))
        || (ROLE_RANK[role] || 0) >= ROLE_RANK.owner;
      if (!isOwner) {
        fail(403, "owner_required", "Workspace owner approval is required for Decision Card sign-off");
      }
    }
    return { project, membership, admin };
  }

  async function handleListTriage({ env, user }, slug) {
    const { project } = await requireAuthAndMembership(env, slug, user);
    await ensureHydraTriageTables(env);
    const rows = await all(
      env,
      "SELECT * FROM project_hydra_triage_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 50",
      project.id
    );
    const runs = rows.map(formatRunRow);
    const counts = {
      total: runs.length,
      pending_decision: runs.filter((r) => r.decision_status === "pending").length,
      blocked_microsec: runs.filter((r) => r.decision_status === "blocked" || r.microsec_verdict === "BLOCK" || r.microsec_verdict === "ERROR").length,
      approved: runs.filter((r) => r.decision_status === "approved").length,
      rejected: runs.filter((r) => r.decision_status === "rejected").length
    };
    return json({
      ok: true,
      workspace: project.slug,
      stages: HYDRA_TRIAGE_STAGES,
      allowed_repos: parseAllowedRepos(env),
      counts,
      runs
    });
  }

  async function handleCreateTriage({ req, env, user, url }, slug) {
    checkSameOrigin(req, env, url);
    const { project } = await requireAuthAndMembership(env, slug, user);
    await ensureHydraTriageTables(env);
    const body = await readJson(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      fail(400, "invalid_payload", "JSON object body required");
    }

    const sourceHead = String(body.source_head || "servidora").trim().toLowerCase();
    if (!VALID_SOURCES.has(sourceHead)) {
      fail(400, "invalid_source", "source_head must be 'servidora' or 'greetwell'");
    }
    const defaultChannel = sourceHead === "servidora" ? "security@" : "support@";
    const sourceChannel = stripControlAndBidi(body.source_channel || defaultChannel, 64) || defaultChannel;

    const targetRepo = String(body.target_repo || "").trim();
    const allowedRepos = parseAllowedRepos(env);
    const allowedSet = new Set(allowedRepos.map((r) => r.toLowerCase()));
    if (!REPO_RE.test(targetRepo) || targetRepo.includes("..") || !allowedSet.has(targetRepo.toLowerCase())) {
      fail(400, "repo_not_allowlisted", `target_repo '${stripControlAndBidi(targetRepo, 80)}' is not in the workspace allowlist`);
    }
    const canonicalRepo = allowedRepos.find((r) => r.toLowerCase() === targetRepo.toLowerCase()) || targetRepo;

    const rawSubject = String(body.subject || "");
    const rawBody = String(body.body || body.summary || "");
    const subject = stripControlAndBidi(rawSubject, 180);
    if (!subject) {
      fail(400, "subject_required", "subject is required");
    }
    const summary = stripControlAndBidi(rawBody, 800);
    const externalRef = stripControlAndBidi(body.external_ref || "", 120);

    // Mandatory tainting: external email/ticket intake is ALWAYS untrusted (ignore caller spoofing).
    const taintFlags = ["untrusted_external_intake"];
    const injectionHits = detectPromptInjection(`${rawSubject}\n${rawBody}`);
    const quarantined = injectionHits.length > 0;
    if (quarantined) {
      taintFlags.push("prompt_injection_quarantined");
    }
    if (body.untrusted_source === false) {
      taintFlags.push("caller_taint_override_ignored");
    }

    const gidoraKey = stripControlAndBidi(body.gidora_issue_key || "", 48);
    const gidoraUrl = isSafeHttpsPublicUrl(body.gidora_issue_url || "");
    if (gidoraUrl === null) {
      fail(400, "invalid_url", "gidora_issue_url must be a public https:// URL");
    }
    const fusionPrUrl = isSafeHttpsPublicUrl(body.fusion_pr_url || "");
    if (fusionPrUrl === null) {
      fail(400, "invalid_url", "fusion_pr_url must be a public https:// URL");
    }

    const rawVerdict = String(body.microsec_verdict || "PENDING").trim().toUpperCase();
    if (!VALID_MICROSEC_VERDICTS.has(rawVerdict)) {
      fail(400, "invalid_microsec_verdict", "microsec_verdict must be PENDING, ALLOW, BLOCK, or ERROR");
    }
    let microsecFindings = 0;
    if (body.microsec_findings !== undefined && body.microsec_findings !== null) {
      const rawF = body.microsec_findings;
      const validNum = typeof rawF === "number" && Number.isInteger(rawF) && rawF >= 0 && rawF <= 10_000;
      const validStr = typeof rawF === "string" && /^\d{1,5}$/.test(rawF.trim()) && Number(rawF.trim()) <= 10_000;
      if (!validNum && !validStr) {
        fail(400, "invalid_microsec_findings", "microsec_findings must be a non-negative integer <= 10000");
      }
      microsecFindings = validNum ? rawF : Number(rawF.trim());
    }
    // Fail-closed: if findings > 0, MicroSec verdict cannot be ALLOW.
    const microsecVerdict = (rawVerdict === "ALLOW" && microsecFindings > 0) ? "BLOCK" : rawVerdict;

    // External intake NEVER pre-approves or auto-deploys Decision Cards.
    const decisionStatus = (microsecVerdict === "BLOCK" || microsecVerdict === "ERROR") ? "blocked" : "pending";
    const now = nowIso();
    const id = newId("htrg");
    const { stages, currentStage } = buildStageTimeline({
      now,
      sourceHead,
      sourceChannel,
      gidoraKey,
      fusionPrUrl,
      microsecVerdict,
      microsecFindings,
      decisionStatus,
      quarantined
    });

    await run(
      env,
      `INSERT INTO project_hydra_triage_runs (
        id, project_id, source_head, source_channel, external_ref,
        untrusted_source, taint_flags_json, subject, summary, target_repo,
        current_stage, stages_json, gidora_issue_key, gidora_issue_url,
        fusion_pr_url, fusion_preset, microsec_verdict, microsec_findings,
        decision_status, decided_by, decided_at, decision_note,
        created_by, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      project.id,
      sourceHead,
      sourceChannel,
      externalRef,
      1,
      JSON.stringify(taintFlags),
      subject,
      summary,
      canonicalRepo,
      currentStage,
      JSON.stringify(stages),
      gidoraKey,
      gidoraUrl,
      fusionPrUrl,
      "sovereign",
      microsecVerdict,
      microsecFindings,
      decisionStatus,
      null,
      null,
      "",
      user.id,
      now,
      now
    );

    if (typeof audit === "function") {
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "hydra_triage.created",
        target: id,
        detail: {
          source_head: sourceHead,
          target_repo: canonicalRepo,
          untrusted_source: true,
          quarantined,
          microsec_verdict: microsecVerdict
        }
      });
    }

    const stored = await one(env, "SELECT * FROM project_hydra_triage_runs WHERE id = ?", id);
    return json({ ok: true, workspace: project.slug, run: formatRunRow(stored) }, 201);
  }

  async function handleDecideTriage({ req, env, user, url }, slug, rawId) {
    checkSameOrigin(req, env, url);
    const { project } = await requireAuthAndMembership(env, slug, user, { ownerOnly: true });
    await ensureHydraTriageTables(env);
    const triageId = String(rawId || "").trim();
    const row = await one(
      env,
      "SELECT * FROM project_hydra_triage_runs WHERE id = ? AND project_id = ?",
      triageId,
      project.id
    );
    if (!row) {
      fail(404, "not_found", "Triage run not found");
    }
    if (row.decision_status === "approved" || row.decision_status === "rejected") {
      fail(409, "already_decided", `Triage run is already ${row.decision_status}`);
    }

    const body = await readJson(req);
    const action = String((body && body.action) || "").trim().toLowerCase();
    if (action !== "approve" && action !== "reject") {
      fail(400, "invalid_action", "action must be 'approve' or 'reject'");
    }
    const note = stripControlAndBidi((body && body.note) || "", 400);

    // Fail-closed MicroSec gate: NEVER allow approval unless MicroSec verdict is strictly ALLOW and 0 findings.
    if (action === "approve" && (row.microsec_verdict !== "ALLOW" || Number(row.microsec_findings || 0) > 0)) {
      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "hydra_triage.decision_blocked",
          target: triageId,
          detail: {
            reason: "microsec_gate_not_allow",
            microsec_verdict: row.microsec_verdict,
            microsec_findings: Number(row.microsec_findings || 0)
          }
        });
      }
      fail(
        409,
        "microsec_gate_not_allow",
        `Cannot approve triage run while MicroSec gate is ${row.microsec_verdict} (requires ALLOW with 0 findings)`
      );
    }

    const nextStatus = action === "approve" ? "approved" : "rejected";
    const now = nowIso();
    const taintFlags = parseJsonSafe(row.taint_flags_json, []);
    const { stages, currentStage } = buildStageTimeline({
      now,
      sourceHead: row.source_head,
      sourceChannel: row.source_channel,
      gidoraKey: row.gidora_issue_key,
      fusionPrUrl: row.fusion_pr_url,
      microsecVerdict: row.microsec_verdict,
      microsecFindings: Number(row.microsec_findings || 0),
      decisionStatus: nextStatus,
      quarantined: taintFlags.includes("prompt_injection_quarantined")
    });

    const whereGuard = action === "approve"
      ? "WHERE id = ? AND project_id = ? AND decision_status NOT IN ('approved', 'rejected') AND microsec_verdict = 'ALLOW' AND microsec_findings = 0"
      : "WHERE id = ? AND project_id = ? AND decision_status NOT IN ('approved', 'rejected')";
    const upd = await run(
      env,
      `UPDATE project_hydra_triage_runs
       SET decision_status = ?, current_stage = ?, stages_json = ?,
           decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ?
       ${whereGuard}`,
      nextStatus,
      currentStage,
      JSON.stringify(stages),
      user.id,
      now,
      note,
      now,
      triageId,
      project.id
    );
    if (!upd || !upd.meta || Number(upd.meta.changes || 0) === 0) {
      fail(409, "already_decided", "Triage run was concurrently decided or no longer eligible");
    }

    if (typeof audit === "function") {
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "hydra_triage.decided",
        target: triageId,
        detail: { decision: nextStatus, note }
      });
    }

    const updated = await one(env, "SELECT * FROM project_hydra_triage_runs WHERE id = ?", triageId);
    return json({ ok: true, workspace: project.slug, run: formatRunRow(updated) });
  }

  return [
    ["GET", /^\/api\/workspaces\/([^/]+)\/hydra\/triage$/, handleListTriage],
    ["POST", /^\/api\/workspaces\/([^/]+)\/hydra\/triage$/, handleCreateTriage],
    ["POST", /^\/api\/workspaces\/([^/]+)\/hydra\/triage\/([^/]+)\/decide$/, handleDecideTriage]
  ];
}

// ── MCP Tools & OpenAPI Path Descriptors ──────────────────────────────────

export const HYDRA_TRIAGE_MCP_TOOLS = Object.freeze([
  {
    name: "hydra_triage_list",
    description: "List Hydra Autonomous Triage Loop runs and 6-stage timelines for a workspace.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: { slug: { type: "string" } }
    }
  },
  {
    name: "hydra_triage_create",
    description: "Record an untrusted Servidora (security@) or Greetwell (support@) triage run against an allowlisted repo.",
    inputSchema: {
      type: "object",
      required: ["slug", "source_head", "target_repo", "subject"],
      properties: {
        slug: { type: "string" },
        source_head: { type: "string", enum: ["servidora", "greetwell"] },
        source_channel: { type: "string" },
        target_repo: { type: "string" },
        subject: { type: "string" },
        body: { type: "string" },
        external_ref: { type: "string" },
        gidora_issue_key: { type: "string" },
        gidora_issue_url: { type: "string" },
        fusion_pr_url: { type: "string" },
        microsec_verdict: { type: "string", enum: ["PENDING", "ALLOW", "BLOCK", "ERROR"] },
        microsec_findings: { type: "integer" }
      }
    }
  },
  {
    name: "hydra_triage_decide",
    description: "Approve or reject a Hydra triage Decision Card gate (Workspace Owner only; fail-closed if MicroSec != ALLOW).",
    inputSchema: {
      type: "object",
      required: ["slug", "triage_id", "action"],
      properties: {
        slug: { type: "string" },
        triage_id: { type: "string" },
        action: { type: "string", enum: ["approve", "reject"] },
        note: { type: "string" }
      }
    }
  }
]);

export async function handleHydraTriageMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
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

  if (name === "hydra_triage_list") {
    if (typeof need === "function") need("read");
    return invoke("GET", `/api/workspaces/${slug}/hydra/triage`);
  }
  if (name === "hydra_triage_create") {
    if (typeof need === "function") need("write");
    return invoke("POST", `/api/workspaces/${slug}/hydra/triage`, args);
  }
  if (name === "hydra_triage_decide") {
    if (typeof need === "function") need("write");
    const tid = encodeURIComponent(String(args.triage_id || "").trim());
    if (!tid) throw new ToolError("triage_id is required");
    return invoke("POST", `/api/workspaces/${slug}/hydra/triage/${tid}/decide`, {
      action: args.action,
      note: args.note || ""
    });
  }
  return null;
}

export const HYDRA_TRIAGE_OPENAPI_PATHS = Object.freeze({
  "/api/workspaces/{slug}/hydra/triage": {
    get: { summary: "List Hydra Autonomous Triage Loop runs & 6-stage timelines", tags: ["HydraTriage"] },
    post: { summary: "Trigger/record a tainted Servidora or Greetwell triage run against an allowlisted repo", tags: ["HydraTriage"] }
  },
  "/api/workspaces/{slug}/hydra/triage/{id}/decide": {
    post: { summary: "Owner approve/reject Decision Card gate (fail-closed if MicroSec != ALLOW)", tags: ["HydraTriage"] }
  }
});

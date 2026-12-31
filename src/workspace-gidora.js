// src/workspace-gidora.js — Sovereign Gidora (OccupySaaS Jira-compatible Issue Tracker) for openAW Spaces
// Wire-compatible with awpack/packs/gidora:
//   - Constant-time HMAC-SHA256 verification via X-Gidora-Signature ("sha256=<hex>")
//   - Fail-closed webhook intake with idempotent event_id deduplication & Space receipt embeds
//   - Space-scoped issue tracking (GET/POST/PATCH /api/projects/:slug/gidora/issues) with private-Space ACL
//   - Lead-only binding configuration with https:// validation and zero raw secret exposure
//   - 4 MCP tools (gidora_list_issues, gidora_create_issue, gidora_update_issue, gidora_get_binding)
//     with read/write scope gating + OpenAPI path descriptors

const gidoraTablesReady = new WeakSet();

export const GIDORA_MAX_BODY_BYTES = 1_048_576; // 1 MiB
export const GIDORA_ISSUE_STATUSES = Object.freeze([
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
  "cancelled"
]);
export const GIDORA_ISSUE_PRIORITIES = Object.freeze([
  "lowest",
  "low",
  "medium",
  "high",
  "highest",
  "critical"
]);
export const GIDORA_ISSUE_TYPES = Object.freeze([
  "task",
  "bug",
  "story",
  "epic",
  "subtask"
]);

const STATUS_ALIASES = new Map([
  ["todo", "todo"],
  ["to do", "todo"],
  ["to_do", "todo"],
  ["open", "todo"],
  ["backlog", "todo"],
  ["in_progress", "in_progress"],
  ["in progress", "in_progress"],
  ["in-progress", "in_progress"],
  ["doing", "in_progress"],
  ["in_review", "in_review"],
  ["in review", "in_review"],
  ["in-review", "in_review"],
  ["review", "in_review"],
  ["blocked", "blocked"],
  ["done", "done"],
  ["closed", "done"],
  ["resolved", "done"],
  ["completed", "done"],
  ["cancelled", "cancelled"],
  ["canceled", "cancelled"],
  ["wontfix", "cancelled"]
]);

const PRIORITY_SET = new Set(GIDORA_ISSUE_PRIORITIES);
const TYPE_SET = new Set(GIDORA_ISSUE_TYPES);
const MIN_SECRET_LEN = 12;
const MAX_SECRET_LEN = 256;
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{1,15}$/;
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{1,15}-\d{1,8}$/;

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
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

export async function signGidoraWebhook(rawBody, secret) {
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

export async function verifyGidoraWebhookSignature(rawBody, signatureHeader, secret) {
  const sec = String(secret || "");
  const sig = String(signatureHeader || "").trim();
  if (!sec || !sig) return false;
  if (!sig.toLowerCase().startsWith("sha256=")) return false;
  const expected = await signGidoraWebhook(rawBody, sec);
  return safeEqual(sig.toLowerCase(), expected.toLowerCase());
}

function getHeader(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    return String(headers.get(name) || "");
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === target) return String(v ?? "");
  }
  return "";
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

function cleanHttpsUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 300) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    return u.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function normalizeProjectKey(raw, fallbackSlug = "GID") {
  const candidate = String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "");
  if (candidate && PROJECT_KEY_RE.test(candidate)) return candidate;
  const derived = String(fallbackSlug || "GID")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .replace(/^[0-9]+/, "")
    .slice(0, 8);
  return derived.length >= 2 ? derived : "GID";
}

function normalizeStatus(raw, fallback = null) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return fallback;
  return STATUS_ALIASES.get(s) || null;
}

function normalizePriority(raw, fallback = "medium") {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return fallback;
  return PRIORITY_SET.has(s) ? s : null;
}

function normalizeIssueType(raw, fallback = "task") {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return fallback;
  return TYPE_SET.has(s) ? s : null;
}

function normalizeLabels(raw) {
  if (raw === undefined || raw === null) return [];
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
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

function normalizeStoryPoints(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 1000) return undefined;
  return Math.round(num * 10) / 10;
}

export async function parseGidoraWebhookEvent(headers, rawBody) {
  const bodyStr = typeof rawBody === "string"
    ? rawBody
    : new TextDecoder("utf-8", { fatal: true }).decode(rawBody);

  let payload;
  try {
    payload = JSON.parse(bodyStr);
  } catch (err) {
    throw new Error(`gidora body is not valid UTF-8 JSON: ${err.message}`);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("gidora JSON payload must be an object.");
  }

  const issue = payload.issue && typeof payload.issue === "object" ? payload.issue : {};
  const fields = issue.fields && typeof issue.fields === "object" ? issue.fields : {};

  const eventType = String(
    payload.event_type
    || payload.webhookEvent
    || payload.event
    || getHeader(headers, "X-Gidora-Event")
    || ""
  ).trim();
  if (!eventType) {
    throw new Error("gidora payload missing required 'event_type'.");
  }

  const issueKey = String(
    payload.issue_key
    || issue.key
    || payload.key
    || ""
  ).trim().toUpperCase();
  if (!issueKey || !ISSUE_KEY_RE.test(issueKey)) {
    throw new Error("gidora payload missing valid 'issue_key' (e.g. ENG-42).");
  }

  let eventId = String(
    payload.event_id
    || payload.id
    || getHeader(headers, "X-Gidora-Event-Id")
    || ""
  ).trim();
  if (!eventId) {
    const hash = await sha256Hex(bodyStr);
    eventId = `gidora-${hash.slice(0, 12)}`;
  }

  const summary = String(
    payload.summary
    || issue.summary
    || fields.summary
    || ""
  ).trim().slice(0, 240);

  const description = String(
    payload.description
    || issue.description
    || (typeof fields.description === "string" ? fields.description : "")
    || ""
  ).trim().slice(0, 8000);

  const rawStatus = payload.status
    || (issue.status && typeof issue.status === "object" ? issue.status.name : issue.status)
    || (fields.status && typeof fields.status === "object" ? fields.status.name : fields.status)
    || "";
  const status = normalizeStatus(rawStatus, "todo") || "todo";

  const rawPriority = payload.priority
    || (issue.priority && typeof issue.priority === "object" ? issue.priority.name : issue.priority)
    || (fields.priority && typeof fields.priority === "object" ? fields.priority.name : fields.priority)
    || "";
  const priority = normalizePriority(rawPriority, "medium") || "medium";

  const rawType = payload.issue_type
    || (issue.issue_type && typeof issue.issue_type === "object" ? issue.issue_type.name : issue.issue_type)
    || (fields.issuetype && typeof fields.issuetype === "object" ? fields.issuetype.name : fields.issuetype)
    || "";
  const issueType = normalizeIssueType(rawType, "task") || "task";

  const assigneeObj = fields.assignee && typeof fields.assignee === "object" ? fields.assignee : {};
  const assignee = String(
    payload.assignee
    || issue.assignee
    || assigneeObj.emailAddress
    || assigneeObj.displayName
    || ""
  ).trim().slice(0, 160);

  const reporterObj = fields.reporter && typeof fields.reporter === "object" ? fields.reporter : {};
  const reporter = String(
    payload.reporter
    || issue.reporter
    || reporterObj.emailAddress
    || reporterObj.displayName
    || ""
  ).trim().slice(0, 160);

  const sprint = String(payload.sprint || issue.sprint || fields.sprint || "").trim().slice(0, 120);
  const labels = normalizeLabels(payload.labels ?? issue.labels ?? fields.labels);
  const externalUrl = cleanHttpsUrl(payload.external_url || issue.self || issue.url || "") || "";
  const storyPoints = normalizeStoryPoints(payload.story_points ?? issue.story_points ?? fields.story_points);

  return {
    event_id: eventId.slice(0, 160),
    event_type: eventType.slice(0, 80),
    issue_key: issueKey,
    summary,
    description,
    status,
    priority,
    issue_type: issueType,
    assignee,
    reporter,
    sprint,
    labels,
    story_points: storyPoints === undefined ? null : storyPoints,
    external_url: externalUrl,
    payload
  };
}

export async function ensureGidoraTables(env) {
  if (!env || !env.DB || gidoraTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS project_gidora_bindings (
      project_id TEXT PRIMARY KEY,
      gidora_url TEXT NOT NULL DEFAULT '',
      gidora_project_key TEXT NOT NULL DEFAULT 'GID',
      webhook_secret TEXT NOT NULL DEFAULT '',
      webhook_secret_hash TEXT NOT NULL DEFAULT '',
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_gidora_issues (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      issue_key TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo',
      priority TEXT NOT NULL DEFAULT 'medium',
      issue_type TEXT NOT NULL DEFAULT 'task',
      assignee TEXT NOT NULL DEFAULT '',
      reporter TEXT NOT NULL DEFAULT '',
      sprint TEXT NOT NULL DEFAULT '',
      labels TEXT NOT NULL DEFAULT '[]',
      story_points REAL,
      external_url TEXT NOT NULL DEFAULT '',
      last_event_id TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, issue_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_gidora_issues_proj_updated
       ON project_gidora_issues(project_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_gidora_issues_proj_status
       ON project_gidora_issues(project_id, status)`,
    `CREATE TABLE IF NOT EXISTS project_gidora_events (
      project_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      issue_key TEXT NOT NULL,
      event_type TEXT NOT NULL,
      received_at TEXT NOT NULL,
      PRIMARY KEY (project_id, event_id)
    )`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  gidoraTablesReady.add(env.DB);
}

function formatBinding(row, projectSlug, origin) {
  const base = String(origin || "").replace(/\/+$/, "");
  const webhookPath = `/api/projects/${encodeURIComponent(projectSlug)}/integrations/gidora/webhook`;
  const webhookUrl = base ? `${base}${webhookPath}` : webhookPath;
  if (!row) {
    return {
      configured: false,
      gidora_url: "",
      gidora_project_key: normalizeProjectKey("", projectSlug),
      target_channel_key: "general",
      enabled: false,
      webhook_secret_configured: false,
      webhook_secret_fingerprint: null,
      webhook_url: webhookUrl,
      updated_by: null,
      created_at: null,
      updated_at: null
    };
  }
  const hasSecret = Boolean(row.webhook_secret || row.webhook_secret_hash);
  const fp = row.webhook_secret_hash ? String(row.webhook_secret_hash).slice(0, 12) : null;
  return {
    configured: true,
    project_id: row.project_id,
    gidora_url: row.gidora_url || "",
    gidora_project_key: row.gidora_project_key || normalizeProjectKey("", projectSlug),
    target_channel_key: row.target_channel_key || "general",
    enabled: Number(row.enabled) === 1,
    webhook_secret_configured: hasSecret,
    webhook_secret_fingerprint: fp,
    webhook_url: webhookUrl,
    updated_by: row.updated_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatIssue(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    issue_key: row.issue_key,
    summary: row.summary || "",
    description: row.description || "",
    status: row.status || "todo",
    priority: row.priority || "medium",
    issue_type: row.issue_type || "task",
    assignee: row.assignee || null,
    reporter: row.reporter || null,
    sprint: row.sprint || null,
    labels: parseJsonArray(row.labels),
    story_points: row.story_points !== null && row.story_points !== undefined ? Number(row.story_points) : null,
    external_url: row.external_url || null,
    last_event_id: row.last_event_id || null,
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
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
  return Boolean(membership && !membership.banned_at && membership.role === "contributor");
}

async function resolveWebhookSecret(env, binding) {
  if (!binding) return "";
  if (binding.webhook_secret && String(binding.webhook_secret).trim()) {
    return String(binding.webhook_secret).trim();
  }
  const envSecret = String((env && env.GIDORA_WEBHOOK_SECRET) || "").trim();
  if (envSecret) {
    if (!binding.webhook_secret_hash) return envSecret;
    const h = await sha256Hex(envSecret);
    if (safeEqual(h, String(binding.webhook_secret_hash).trim().toLowerCase())) {
      return envSecret;
    }
  }
  return "";
}

async function resolveWebhookActorId(env, deps, projectId, binding) {
  const { one } = deps;
  const updatedBy = binding && binding.updated_by ? String(binding.updated_by).trim() : "";
  if (updatedBy) {
    const u = await one(
      env,
      "SELECT id FROM users WHERE id = ? OR LOWER(login) = LOWER(?) LIMIT 1",
      updatedBy,
      updatedBy
    );
    if (u && u.id) return u.id;
  }
  const lead = await one(
    env,
    `SELECT user_id FROM memberships
      WHERE project_id = ? AND banned_at IS NULL
      ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'lead' THEN 1 ELSE 2 END ASC
      LIMIT 1`,
    projectId
  );
  if (lead && lead.user_id) return lead.user_id;
  return "system:gidora";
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
  const byKey = await one(
    env,
    "SELECT * FROM channels WHERE project_id = ? AND key = ? LIMIT 1",
    projectId,
    preferred
  );
  if (byKey) return byKey;
  return await one(
    env,
    "SELECT * FROM channels WHERE project_id = ? AND type = 'text' ORDER BY position ASC LIMIT 1",
    projectId
  );
}

async function nextIssueKey(env, all, projectId, projectKey) {
  const prefix = `${projectKey}-`;
  const rows = await all(
    env,
    "SELECT issue_key FROM project_gidora_issues WHERE project_id = ? AND issue_key LIKE ?",
    projectId,
    `${prefix}%`
  );
  let maxNum = 0;
  for (const r of rows) {
    const k = String(r.issue_key || "");
    if (!k.startsWith(prefix)) continue;
    const tail = parseInt(k.slice(prefix.length), 10);
    if (Number.isFinite(tail) && tail > maxNum) maxNum = tail;
  }
  return `${prefix}${maxNum + 1}`;
}

function buildIssueReceiptBody(issue, eventType) {
  const parts = [
    `[Gidora] **${issue.issue_key}** ${issue.summary || "(untitled)"} — \`${issue.status}\` (${issue.priority})`
  ];
  if (issue.assignee) parts.push(`Assignee: ${issue.assignee}`);
  if (issue.sprint) parts.push(`Sprint: \`${issue.sprint}\``);
  if (eventType) parts.push(`Event: \`${eventType}\``);
  return parts.join(" · ");
}

export function createGidoraRoutes(deps) {
  const {
    json, fail, deny, one, all, run, newId, nowIso, readJson,
    can, isSiteAdmin, loadProject, projectBySlug, membershipOf,
    insertMessage, broadcast, emitWorkspaceEvent, appOrigin, audit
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

  async function handleWebhookIntake({ req, env, ctx }, slug) {
    await ensureGidoraTables(env);
    const project = typeof projectBySlug === "function"
      ? await projectBySlug(env, slug)
      : await loadProject(env, slug).catch(() => null);
    if (!project) fail(404, "not_found", "Project not found");

    const binding = await one(
      env,
      "SELECT * FROM project_gidora_bindings WHERE project_id = ?",
      project.id
    );
    if (!binding || Number(binding.enabled) !== 1) {
      fail(403, "gidora_disabled", "Gidora webhook integration is not enabled for this Space");
    }

    const secret = await resolveWebhookSecret(env, binding);
    if (!secret) {
      fail(403, "webhook_secret_not_configured", "Refusing unsigned Gidora webhook: no secret configured");
    }

    const rawBody = await req.text();
    const bodyByteLen = new TextEncoder().encode(rawBody).byteLength;
    if (bodyByteLen === 0) {
      fail(400, "empty_body", "Webhook body must not be empty");
    }
    if (bodyByteLen > GIDORA_MAX_BODY_BYTES) {
      fail(413, "payload_too_large", "Gidora webhook payload exceeds 1 MiB limit");
    }

    const sigHeader = req.headers.get("x-gidora-signature") || "";
    const validSig = await verifyGidoraWebhookSignature(rawBody, sigHeader, secret);
    if (!validSig) {
      fail(403, "signature_invalid", "Invalid or missing X-Gidora-Signature header.");
    }

    let event;
    try {
      event = await parseGidoraWebhookEvent(req.headers, rawBody);
    } catch (err) {
      fail(400, "invalid_payload", err.message || "Invalid Gidora webhook payload");
    }

    const existing = await one(
      env,
      "SELECT * FROM project_gidora_issues WHERE project_id = ? AND issue_key = ?",
      project.id,
      event.issue_key
    );

    const priorEvent = await one(
      env,
      "SELECT event_id FROM project_gidora_events WHERE project_id = ? AND event_id = ?",
      project.id,
      event.event_id
    );
    if ((existing && existing.last_event_id === event.event_id) || priorEvent) {
      return json({
        ok: true,
        duplicate: true,
        verified: true,
        event_id: event.event_id,
        issue_key: event.issue_key,
        issue: formatIssue(existing)
      });
    }

    const now = nowIso();
    const issueId = existing ? existing.id : newId("gis");
    const summary = event.summary || (existing && existing.summary) || event.issue_key;
    const description = event.description || (existing && existing.description) || "";
    const assignee = event.assignee || (existing && existing.assignee) || "";
    const reporter = event.reporter || (existing && existing.reporter) || "";
    const sprint = event.sprint || (existing && existing.sprint) || "";
    const labelsJson = event.labels.length > 0
      ? JSON.stringify(event.labels)
      : (existing ? existing.labels : "[]");
    const storyPoints = event.story_points !== null
      ? event.story_points
      : (existing && existing.story_points !== undefined ? existing.story_points : null);
    const externalUrl = event.external_url
      || (existing && existing.external_url)
      || (binding.gidora_url ? `${binding.gidora_url}/browse/${encodeURIComponent(event.issue_key)}` : "");
    const createdBy = (existing && existing.created_by) || "gidora:webhook";
    const createdAt = existing ? existing.created_at : now;

    await run(
      env,
      `INSERT INTO project_gidora_issues
        (id, project_id, issue_key, summary, description, status, priority, issue_type,
         assignee, reporter, sprint, labels, story_points, external_url, last_event_id,
         created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(project_id, issue_key) DO UPDATE SET
        summary = excluded.summary,
        description = excluded.description,
        status = excluded.status,
        priority = excluded.priority,
        issue_type = excluded.issue_type,
        assignee = excluded.assignee,
        reporter = excluded.reporter,
        sprint = excluded.sprint,
        labels = excluded.labels,
        story_points = excluded.story_points,
        external_url = excluded.external_url,
        last_event_id = excluded.last_event_id,
        updated_at = excluded.updated_at`,
      issueId,
      project.id,
      event.issue_key,
      summary,
      description,
      event.status,
      event.priority,
      event.issue_type,
      assignee,
      reporter,
      sprint,
      labelsJson,
      storyPoints,
      externalUrl,
      event.event_id,
      createdBy,
      createdAt,
      now
    );

    await run(
      env,
      `INSERT OR IGNORE INTO project_gidora_events (project_id, event_id, issue_key, event_type, received_at)
       VALUES (?,?,?,?,?)`,
      project.id,
      event.event_id,
      event.issue_key,
      event.event_type,
      now
    );

    const savedRow = await one(
      env,
      "SELECT * FROM project_gidora_issues WHERE project_id = ? AND issue_key = ?",
      project.id,
      event.issue_key
    );
    const issue = formatIssue(savedRow);

    let postedMessage = null;
    const targetChannel = await resolveTargetChannel(env, deps, project.id, binding.target_channel_key);
    if (targetChannel && typeof insertMessage === "function") {
      const actorUserId = await resolveWebhookActorId(env, deps, project.id, binding);
      const embed = {
        type: "gidora_issue",
        issue_id: issue.id,
        issue_key: issue.issue_key,
        summary: issue.summary,
        status: issue.status,
        priority: issue.priority,
        issue_type: issue.issue_type,
        assignee: issue.assignee,
        sprint: issue.sprint,
        external_url: issue.external_url,
        event_type: event.event_type,
        verified: true
      };
      postedMessage = await insertMessage(env, {
        channel: targetChannel,
        userId: actorUserId,
        body: buildIssueReceiptBody(issue, event.event_type),
        embed
      });
      if (postedMessage && typeof broadcast === "function") {
        const bcastPromise = broadcast(env, targetChannel.id, {
          type: "message.created",
          message: postedMessage
        });
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(bcastPromise);
        } else {
          await bcastPromise;
        }
      }
    }

    if (typeof emitWorkspaceEvent === "function") {
      try {
        await emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: (targetChannel && targetChannel.key) || binding.target_channel_key || "general",
          eventType: `gidora.issue.${issue.status}`,
          entityKind: "gidora_issue",
          entityId: issue.id,
          actor: { id: null, login: "gidora", name: "Gidora" },
          payload: {
            event_id: event.event_id,
            event_type: event.event_type,
            issue_key: issue.issue_key,
            summary: issue.summary,
            status: issue.status,
            priority: issue.priority,
            assignee: issue.assignee,
            verified: true
          }
        });
      } catch {}
    }

    return json({
      ok: true,
      duplicate: false,
      verified: true,
      event_id: event.event_id,
      event_type: event.event_type,
      issue,
      message: postedMessage
    });
  }

  return [
    // ----- GET /api/projects/:slug/integrations/gidora (lead-only, masked secret) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/integrations\/gidora$/, async ({ env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to inspect Gidora integration settings");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can view Gidora integration settings");
      }
      await ensureGidoraTables(env);
      const row = await one(env, "SELECT * FROM project_gidora_bindings WHERE project_id = ?", project.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      return json({
        project: { id: project.id, slug: project.slug, name: project.name },
        binding: formatBinding(row, project.slug, origin)
      });
    }],

    // ----- PUT /api/projects/:slug/integrations/gidora (lead-only, validates https://) -----
    ["PUT", /^\/api\/projects\/([\w-]+)\/integrations\/gidora$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to configure Gidora integration");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can configure Gidora integration");
      }
      await ensureGidoraTables(env);
      const body = await readJson(req);
      const existing = await one(env, "SELECT * FROM project_gidora_bindings WHERE project_id = ?", project.id);

      const enabled = body.enabled !== undefined
        ? Boolean(body.enabled)
        : (existing ? Number(existing.enabled) === 1 : true);

      let gidoraUrl = existing ? String(existing.gidora_url || "") : "";
      if (body.gidora_url !== undefined) {
        const rawUrl = String(body.gidora_url || "").trim();
        if (!rawUrl && !enabled) {
          gidoraUrl = "";
        } else {
          const cleaned = cleanHttpsUrl(rawUrl);
          if (!cleaned) {
            fail(400, "invalid_gidora_url", "gidora_url must be a valid https:// URL");
          }
          gidoraUrl = cleaned;
        }
      } else if (enabled && !gidoraUrl) {
        fail(400, "invalid_gidora_url", "gidora_url must be a valid https:// URL");
      }

      let gidoraProjectKey = existing
        ? String(existing.gidora_project_key || normalizeProjectKey("", project.slug))
        : normalizeProjectKey("", project.slug);
      if (body.gidora_project_key !== undefined) {
        const rawKey = String(body.gidora_project_key || "").trim().toUpperCase();
        if (!PROJECT_KEY_RE.test(rawKey)) {
          fail(400, "invalid_project_key", "gidora_project_key must match ^[A-Z][A-Z0-9_]{1,15}$");
        }
        gidoraProjectKey = rawKey;
      }

      const targetChannelKey = body.target_channel_key !== undefined
        ? cleanChannelKey(body.target_channel_key, "general")
        : cleanChannelKey(existing && existing.target_channel_key, "general");

      let webhookSecret = existing ? String(existing.webhook_secret || "") : "";
      let webhookSecretHash = existing ? String(existing.webhook_secret_hash || "") : "";

      if (body.clear_webhook_secret === true) {
        webhookSecret = "";
        webhookSecretHash = "";
      } else if (body.webhook_secret !== undefined && String(body.webhook_secret).trim() !== "") {
        const rawSec = String(body.webhook_secret).trim();
        if (rawSec.length < MIN_SECRET_LEN || rawSec.length > MAX_SECRET_LEN) {
          fail(
            400,
            "invalid_webhook_secret",
            `webhook_secret must be ${MIN_SECRET_LEN}–${MAX_SECRET_LEN} characters`
          );
        }
        webhookSecret = rawSec;
        webhookSecretHash = await sha256Hex(rawSec);
      }

      const now = nowIso();
      const createdAt = existing ? existing.created_at : now;
      const updatedBy = String(user.login || user.id || "").slice(0, 80);

      await run(
        env,
        `INSERT INTO project_gidora_bindings
          (project_id, gidora_url, gidora_project_key, webhook_secret, webhook_secret_hash,
           target_channel_key, enabled, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
          gidora_url = excluded.gidora_url,
          gidora_project_key = excluded.gidora_project_key,
          webhook_secret = excluded.webhook_secret,
          webhook_secret_hash = excluded.webhook_secret_hash,
          target_channel_key = excluded.target_channel_key,
          enabled = excluded.enabled,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at`,
        project.id,
        gidoraUrl,
        gidoraProjectKey,
        webhookSecret,
        webhookSecretHash,
        targetChannelKey,
        enabled ? 1 : 0,
        updatedBy,
        createdAt,
        now
      );

      const saved = await one(env, "SELECT * FROM project_gidora_bindings WHERE project_id = ?", project.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      const binding = formatBinding(saved, project.slug, origin);

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "gidora.configure",
          target: gidoraUrl || project.slug,
          detail: {
            gidora_project_key: binding.gidora_project_key,
            target_channel_key: binding.target_channel_key,
            enabled: binding.enabled,
            webhook_secret_configured: binding.webhook_secret_configured
          }
        });
      }
      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: binding.target_channel_key,
            eventType: "gidora.configured",
            entityKind: "integration",
            entityId: project.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: {
              gidora_url: binding.gidora_url,
              gidora_project_key: binding.gidora_project_key,
              target_channel_key: binding.target_channel_key,
              enabled: binding.enabled
            }
          });
        } catch {}
      }

      return json({ ok: true, binding });
    }],

    // ----- POST /api/projects/:slug/integrations/gidora/webhook (fail-closed HMAC-SHA256) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/integrations\/gidora\/webhook$/, handleWebhookIntake],

    // ----- POST /integrations/gidora/webhook?project=<slug> (convenience alias) -----
    ["POST", /^\/integrations\/gidora\/webhook$/, async ({ req, env, ctx, url }) => {
      const slug = String(
        url.searchParams.get("project")
        || url.searchParams.get("slug")
        || req.headers.get("x-openaw-project")
        || ""
      ).trim();
      if (!slug || !/^[\w-]+$/.test(slug)) {
        fail(400, "missing_project", "Specify ?project=<slug> or X-OpenAW-Project header");
      }
      return await handleWebhookIntake({ req, env, ctx }, slug);
    }],

    // ----- GET /api/projects/:slug/gidora/issues (authenticated member read with private-Space ACL) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/gidora\/issues$/, async ({ env, user, url }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to view Gidora workspace issues");
      const { project, membership } = await requireRead(env, user, slug);
      const siteAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      if (!siteAdmin && (!membership || membership.banned_at)) {
        denyFn("Join this workspace to view Gidora workspace issues");
      }
      await ensureGidoraTables(env);

      const statusRaw = String(url.searchParams.get("status") || "").trim();
      const priorityRaw = String(url.searchParams.get("priority") || "").trim().toLowerCase();
      const typeRaw = String(url.searchParams.get("issue_type") || "").trim().toLowerCase();
      const assigneeRaw = String(url.searchParams.get("assignee") || "").trim().toLowerCase();
      const sprintRaw = String(url.searchParams.get("sprint") || "").trim();
      const qRaw = String(url.searchParams.get("q") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, parseInt(url.searchParams.get("limit") || "50", 10) || 50));

      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (statusRaw) {
        const st = normalizeStatus(statusRaw);
        clauses.push("LOWER(status) = ?");
        binds.push(st || statusRaw.toLowerCase());
      }
      if (priorityRaw) {
        clauses.push("LOWER(priority) = ?");
        binds.push(priorityRaw);
      }
      if (typeRaw) {
        clauses.push("LOWER(issue_type) = ?");
        binds.push(typeRaw);
      }
      if (assigneeRaw) {
        clauses.push("LOWER(assignee) = ?");
        binds.push(assigneeRaw);
      }
      if (sprintRaw) {
        clauses.push("sprint = ?");
        binds.push(sprintRaw);
      }
      if (qRaw) {
        const like = `%${qRaw}%`;
        clauses.push("(LOWER(issue_key) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(description) LIKE ?)");
        binds.push(like, like, like);
      }

      const rows = await all(
        env,
        `SELECT * FROM project_gidora_issues
          WHERE ${clauses.join(" AND ")}
          ORDER BY updated_at DESC
          LIMIT ?`,
        ...binds,
        limit
      );
      return json({
        project: { id: project.id, slug: project.slug, name: project.name },
        issues: rows.map(formatIssue)
      });
    }],

    // ----- POST /api/projects/:slug/gidora/issues (contributor/lead/owner create) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/gidora\/issues$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to create a Gidora issue");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space contributors, leads, or owners can create Gidora issues");
      }
      await ensureGidoraTables(env);
      const body = await readJson(req);

      const summary = String(body.summary || "").trim().slice(0, 240);
      if (summary.length < 2) {
        fail(400, "invalid_summary", "summary must be at least 2 characters");
      }
      const description = String(body.description || "").trim().slice(0, 8000);

      const status = body.status !== undefined ? normalizeStatus(body.status) : "todo";
      if (!status) {
        fail(400, "invalid_status", `status must be one of: ${GIDORA_ISSUE_STATUSES.join(", ")}`);
      }
      const priority = body.priority !== undefined ? normalizePriority(body.priority) : "medium";
      if (!priority) {
        fail(400, "invalid_priority", `priority must be one of: ${GIDORA_ISSUE_PRIORITIES.join(", ")}`);
      }
      const issueType = body.issue_type !== undefined ? normalizeIssueType(body.issue_type) : "task";
      if (!issueType) {
        fail(400, "invalid_issue_type", `issue_type must be one of: ${GIDORA_ISSUE_TYPES.join(", ")}`);
      }
      const storyPoints = normalizeStoryPoints(body.story_points);
      if (storyPoints === undefined) {
        fail(400, "invalid_story_points", "story_points must be a number between 0 and 1000");
      }

      const binding = await one(env, "SELECT * FROM project_gidora_bindings WHERE project_id = ?", project.id);
      const projectKey = (binding && binding.gidora_project_key) || normalizeProjectKey("", project.slug);

      let issueKey = String(body.issue_key || "").trim().toUpperCase();
      if (issueKey) {
        if (!ISSUE_KEY_RE.test(issueKey)) {
          fail(400, "invalid_issue_key", "issue_key must match ^[A-Z][A-Z0-9_]{1,15}-\\d{1,8}$");
        }
        const dup = await one(
          env,
          "SELECT id FROM project_gidora_issues WHERE project_id = ? AND issue_key = ?",
          project.id,
          issueKey
        );
        if (dup) {
          fail(409, "duplicate_issue_key", `Issue ${issueKey} already exists in this Space`);
        }
      } else {
        issueKey = await nextIssueKey(env, all, project.id, projectKey);
      }

      let externalUrl = "";
      if (body.external_url !== undefined && String(body.external_url).trim() !== "") {
        const cleaned = cleanHttpsUrl(body.external_url);
        if (!cleaned) fail(400, "invalid_external_url", "external_url must be a valid https:// URL");
        externalUrl = cleaned;
      } else if (binding && binding.gidora_url) {
        externalUrl = `${binding.gidora_url}/browse/${encodeURIComponent(issueKey)}`;
      }

      const assignee = String(body.assignee || "").trim().slice(0, 160);
      const reporter = String(body.reporter || user.login || user.id || "").trim().slice(0, 160);
      const sprint = String(body.sprint || "").trim().slice(0, 120);
      const labels = normalizeLabels(body.labels);
      const now = nowIso();
      const id = newId("gis");
      const createdBy = String(user.login || user.id || "").slice(0, 80);

      await run(
        env,
        `INSERT INTO project_gidora_issues
          (id, project_id, issue_key, summary, description, status, priority, issue_type,
           assignee, reporter, sprint, labels, story_points, external_url, last_event_id,
           created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        project.id,
        issueKey,
        summary,
        description,
        status,
        priority,
        issueType,
        assignee,
        reporter,
        sprint,
        JSON.stringify(labels),
        storyPoints,
        externalUrl,
        "",
        createdBy,
        now,
        now
      );

      const saved = await one(env, "SELECT * FROM project_gidora_issues WHERE id = ?", id);
      const issue = formatIssue(saved);

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "gidora.issue.create",
          target: issue.issue_key,
          detail: { status: issue.status, priority: issue.priority, issue_type: issue.issue_type }
        });
      }
      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: (binding && binding.target_channel_key) || "general",
            eventType: "gidora.issue.created",
            entityKind: "gidora_issue",
            entityId: issue.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: {
              issue_key: issue.issue_key,
              summary: issue.summary,
              status: issue.status,
              priority: issue.priority
            }
          });
        } catch {}
      }

      return json({ ok: true, issue }, 201);
    }],

    // ----- PATCH /api/projects/:slug/gidora/issues/:issueId (by id or issue_key) -----
    ["PATCH", /^\/api\/projects\/([\w-]+)\/gidora\/issues\/([\w-]+)$/, async ({ req, env, user }, slug, issueRef) => {
      if (!user) fail(401, "sign_in_required", "Sign in to update a Gidora issue");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space contributors, leads, or owners can update Gidora issues");
      }
      await ensureGidoraTables(env);

      const existing = await one(
        env,
        `SELECT * FROM project_gidora_issues
          WHERE project_id = ? AND (id = ? OR UPPER(issue_key) = UPPER(?))
          LIMIT 1`,
        project.id,
        issueRef,
        issueRef
      );
      if (!existing) {
        fail(404, "issue_not_found", `Gidora issue '${issueRef}' not found`);
      }

      const body = await readJson(req);

      let nextSummary = existing.summary;
      if (body.summary !== undefined) {
        nextSummary = String(body.summary || "").trim().slice(0, 240);
        if (nextSummary.length < 2) fail(400, "invalid_summary", "summary must be at least 2 characters");
      }
      const nextDescription = body.description !== undefined
        ? String(body.description || "").trim().slice(0, 8000)
        : existing.description;

      let nextStatus = existing.status;
      if (body.status !== undefined) {
        const st = normalizeStatus(body.status);
        if (!st) fail(400, "invalid_status", `status must be one of: ${GIDORA_ISSUE_STATUSES.join(", ")}`);
        nextStatus = st;
      }

      let nextPriority = existing.priority;
      if (body.priority !== undefined) {
        const pr = normalizePriority(body.priority, null);
        if (!pr) fail(400, "invalid_priority", `priority must be one of: ${GIDORA_ISSUE_PRIORITIES.join(", ")}`);
        nextPriority = pr;
      }

      let nextType = existing.issue_type;
      if (body.issue_type !== undefined) {
        const tp = normalizeIssueType(body.issue_type, null);
        if (!tp) fail(400, "invalid_issue_type", `issue_type must be one of: ${GIDORA_ISSUE_TYPES.join(", ")}`);
        nextType = tp;
      }

      let nextStoryPoints = existing.story_points;
      if (body.story_points !== undefined) {
        const sp = normalizeStoryPoints(body.story_points);
        if (sp === undefined) fail(400, "invalid_story_points", "story_points must be a number between 0 and 1000");
        nextStoryPoints = sp;
      }

      let nextExternalUrl = existing.external_url;
      if (body.external_url !== undefined) {
        const raw = String(body.external_url || "").trim();
        if (!raw) {
          nextExternalUrl = "";
        } else {
          const cleaned = cleanHttpsUrl(raw);
          if (!cleaned) fail(400, "invalid_external_url", "external_url must be a valid https:// URL");
          nextExternalUrl = cleaned;
        }
      }

      const nextAssignee = body.assignee !== undefined
        ? String(body.assignee || "").trim().slice(0, 160)
        : existing.assignee;
      const nextSprint = body.sprint !== undefined
        ? String(body.sprint || "").trim().slice(0, 120)
        : existing.sprint;
      const nextLabels = body.labels !== undefined
        ? JSON.stringify(normalizeLabels(body.labels))
        : existing.labels;

      const now = nowIso();
      await run(
        env,
        `UPDATE project_gidora_issues SET
          summary = ?, description = ?, status = ?, priority = ?, issue_type = ?,
          assignee = ?, sprint = ?, labels = ?, story_points = ?, external_url = ?,
          updated_at = ?
         WHERE id = ? AND project_id = ?`,
        nextSummary,
        nextDescription,
        nextStatus,
        nextPriority,
        nextType,
        nextAssignee,
        nextSprint,
        nextLabels,
        nextStoryPoints,
        nextExternalUrl,
        now,
        existing.id,
        project.id
      );

      const saved = await one(env, "SELECT * FROM project_gidora_issues WHERE id = ?", existing.id);
      const issue = formatIssue(saved);

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "gidora.issue.update",
          target: issue.issue_key,
          detail: {
            from_status: existing.status,
            to_status: issue.status,
            priority: issue.priority,
            assignee: issue.assignee
          }
        });
      }
      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: "general",
            eventType: "gidora.issue.updated",
            entityKind: "gidora_issue",
            entityId: issue.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: {
              issue_key: issue.issue_key,
              from_status: existing.status,
              status: issue.status,
              priority: issue.priority,
              assignee: issue.assignee
            }
          });
        } catch {}
      }

      return json({ ok: true, issue });
    }],

    // ----- POST /api/projects/:slug/gidora/sync (lead/owner idempotent batch or GitHub sync) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/gidora\/sync$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to sync Gidora issues");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can sync Gidora issues");
      }
      await ensureGidoraTables(env);
      const body = await readJson(req);

      const REPO_KEY_PREFIX = {
        gidora: "GID",
        zeroauthy: "ZA",
        salescompel: "SC",
        signxline: "SX",
        website: "WEB"
      };
      const repoPrefixFor = (fullRepo) => {
        const name = String(fullRepo || "").split("/").pop().toLowerCase();
        if (REPO_KEY_PREFIX[name]) return REPO_KEY_PREFIX[name];
        const clean = name.replace(/[^a-z0-9]/gi, "").toUpperCase().replace(/^[0-9]+/, "").slice(0, 6);
        return clean.length >= 2 ? clean : "GH";
      };

      const toUpsert = [];
      const reposChecked = [];
      const errors = [];

      if (Array.isArray(body.issues)) {
        for (const raw of body.issues.slice(0, 200)) {
          if (!raw || typeof raw !== "object") continue;
          const issueKey = String(raw.issue_key || "").trim().toUpperCase();
          if (!ISSUE_KEY_RE.test(issueKey)) continue;
          const summary = String(raw.summary || raw.title || "").trim().slice(0, 240);
          if (summary.length < 2) continue;
          const labels = normalizeLabels(raw.labels);
          const status = normalizeStatus(raw.status, labels.includes("claimed") ? "in_progress" : "todo") || "todo";
          const priority = normalizePriority(raw.priority, "medium") || "medium";
          const issueType = normalizeIssueType(raw.issue_type, labels.includes("bug") ? "bug" : "task") || "task";
          const sp = normalizeStoryPoints(raw.story_points);
          const externalUrl = cleanHttpsUrl(raw.external_url || raw.html_url || "") || "";
          toUpsert.push({
            issue_key: issueKey,
            summary,
            description: String(raw.description || "").trim().slice(0, 8000),
            status,
            priority,
            issue_type: issueType,
            assignee: String(raw.assignee || "").trim().slice(0, 160),
            reporter: String(raw.reporter || user.login || user.id || "").trim().slice(0, 160),
            sprint: String(raw.sprint || "").trim().slice(0, 120),
            labels,
            story_points: sp === undefined ? null : sp,
            external_url: externalUrl,
            last_event_id: String(raw.last_event_id || "sync:batch").slice(0, 160)
          });
        }
      } else {
        const wlRepos = (project.world_link && Array.isArray(project.world_link.repos))
          ? project.world_link.repos.map((r) => (typeof r === "string" ? r : r && r.repo)).filter(Boolean)
          : [];
        const rawRepos = Array.isArray(body.repos) && body.repos.length
          ? body.repos
          : [...new Set([project.repo_full_name, ...wlRepos].filter(Boolean))];
        const cleanRepos = rawRepos
          .map((r) => String(r || "").trim())
          .filter((r) => /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r))
          .slice(0, 10);
        if (!cleanRepos.length) {
          fail(400, "repos_required", "Provide repos (owner/name[]) or issues[] to sync");
        }
        const perRepo = Math.max(1, Math.min(50, parseInt(body.per_repo || "25", 10) || 25));
        const ghTok = String((env && (env.GITHUB_TOKEN || env.GH_TOKEN)) || "").trim();
        const ghHeaders = {
          accept: "application/vnd.github+json",
          "user-agent": "openaw-gidora-sync/1.0"
        };
        if (ghTok) ghHeaders.authorization = `Bearer ${ghTok}`;
        const fetchFn = (deps && typeof deps.fetchImpl === "function") ? deps.fetchImpl : fetch;

        for (const repo of cleanRepos) {
          reposChecked.push(repo);
          try {
            const resp = await fetchFn(
              `https://api.github.com/repos/${repo}/issues?state=open&per_page=${perRepo}`,
              { headers: ghHeaders, signal: AbortSignal.timeout(8000) }
            );
            if (!resp.ok) {
              errors.push({ repo, status: resp.status });
              continue;
            }
            const items = await resp.json();
            if (!Array.isArray(items)) continue;
            const prefix = repoPrefixFor(repo);
            const repoTag = String(repo.split("/").pop() || "").toLowerCase();
            for (const it of items) {
              if (!it || it.pull_request || !it.number) continue;
              const rawLabels = Array.isArray(it.labels)
                ? it.labels.map((l) => (typeof l === "string" ? l : l && l.name)).filter(Boolean)
                : [];
              const labels = normalizeLabels([repoTag, ...rawLabels]);
              const status = labels.includes("claimed") ? "in_progress" : "todo";
              const issueType = labels.includes("bug") ? "bug" : "task";
              const priority = labels.includes("critical")
                ? "critical"
                : (labels.includes("high") || labels.includes("bug") ? "high" : "medium");
              const assignee = (it.assignee && it.assignee.login) ? String(it.assignee.login) : "";
              const reporter = (it.user && it.user.login) ? String(it.user.login) : "";
              toUpsert.push({
                issue_key: `${prefix}-${it.number}`,
                summary: String(it.title || `${repo}#${it.number}`).trim().slice(0, 240),
                description: String(it.body || "").trim().slice(0, 8000),
                status,
                priority,
                issue_type: issueType,
                assignee,
                reporter,
                sprint: repo,
                labels,
                story_points: null,
                external_url: cleanHttpsUrl(it.html_url || "") || "",
                last_event_id: `gh:${repo}#${it.number}`
              });
            }
          } catch (err) {
            errors.push({ repo, error: String((err && err.message) || "fetch_failed").slice(0, 120) });
          }
        }
      }

      const now = nowIso();
      const actor = String(user.login || user.id || "sync").slice(0, 80);
      let created = 0;
      let updated = 0;
      for (const item of toUpsert) {
        const existing = await one(
          env,
          "SELECT id, created_at, created_by FROM project_gidora_issues WHERE project_id = ? AND issue_key = ?",
          project.id,
          item.issue_key
        );
        const issueId = existing ? existing.id : newId("gis");
        const createdAt = existing ? existing.created_at : now;
        const createdBy = existing ? existing.created_by : `sync:${actor}`;
        if (existing) updated += 1;
        else created += 1;
        await run(
          env,
          `INSERT INTO project_gidora_issues
            (id, project_id, issue_key, summary, description, status, priority, issue_type,
             assignee, reporter, sprint, labels, story_points, external_url, last_event_id,
             created_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(project_id, issue_key) DO UPDATE SET
            summary = excluded.summary,
            description = excluded.description,
            status = excluded.status,
            priority = excluded.priority,
            issue_type = excluded.issue_type,
            assignee = excluded.assignee,
            reporter = excluded.reporter,
            sprint = excluded.sprint,
            labels = excluded.labels,
            story_points = excluded.story_points,
            external_url = excluded.external_url,
            last_event_id = excluded.last_event_id,
            updated_at = excluded.updated_at`,
          issueId,
          project.id,
          item.issue_key,
          item.summary,
          item.description,
          item.status,
          item.priority,
          item.issue_type,
          item.assignee,
          item.reporter,
          item.sprint,
          JSON.stringify(item.labels),
          item.story_points,
          item.external_url,
          item.last_event_id,
          createdBy,
          createdAt,
          now
        );
      }

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "gidora.sync",
          target: project.slug,
          detail: { synced: toUpsert.length, created, updated, repos_checked: reposChecked.length }
        });
      }

      return json({
        ok: true,
        slug: project.slug,
        synced: toUpsert.length,
        created,
        updated,
        repos_checked: reposChecked,
        errors
      });
    }]
  ];
}

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const wrIdemp = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const GIDORA_MCP_TOOLS = [
  {
    name: "gidora_list_issues",
    title: "List Gidora issues in an openAW Space",
    description: "List and filter Gidora issues tracked in an openAW Space (respects private-Space ACLs).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        status: { type: "string", description: "Optional status filter (todo, in_progress, in_review, blocked, done, cancelled)" },
        priority: { type: "string", description: "Optional priority filter (lowest, low, medium, high, highest, critical)" },
        issue_type: { type: "string", description: "Optional issue type filter (task, bug, story, epic, subtask)" },
        assignee: { type: "string", description: "Optional assignee filter" },
        sprint: { type: "string", description: "Optional sprint filter" },
        q: { type: "string", description: "Optional substring query against issue_key, summary, or description" },
        limit: { type: "integer", minimum: 1, maximum: 200 }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "gidora_create_issue",
    title: "Create a Gidora issue in an openAW Space",
    description: "Create a new Gidora issue in an openAW Space (contributors/leads only; requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        issue_key: { type: "string", description: "Optional explicit issue key (e.g. ENG-42); auto-incremented if omitted" },
        summary: { type: "string", description: "Issue title / summary (min 2 chars)" },
        description: { type: "string", description: "Detailed issue description" },
        status: { type: "string", enum: [...GIDORA_ISSUE_STATUSES], description: "Initial workflow status (default: todo)" },
        priority: { type: "string", enum: [...GIDORA_ISSUE_PRIORITIES], description: "Priority level (default: medium)" },
        issue_type: { type: "string", enum: [...GIDORA_ISSUE_TYPES], description: "Issue type (default: task)" },
        assignee: { type: "string", description: "Assignee login or email" },
        sprint: { type: "string", description: "Sprint name" },
        labels: { type: "array", items: { type: "string" }, description: "Optional issue labels" },
        story_points: { type: "number", minimum: 0, maximum: 1000 }
      },
      required: ["project", "summary"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "gidora_update_issue",
    title: "Update a Gidora issue in an openAW Space",
    description: "Patch status, priority, assignee, sprint, labels, or details on a Gidora issue by id or issue_key (contributors/leads only; requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        issue: { type: "string", description: "Issue ID (gis_...) or issue_key (e.g. ENG-42)" },
        summary: { type: "string", description: "Updated summary" },
        description: { type: "string", description: "Updated description" },
        status: { type: "string", enum: [...GIDORA_ISSUE_STATUSES], description: "Updated workflow status" },
        priority: { type: "string", enum: [...GIDORA_ISSUE_PRIORITIES], description: "Updated priority" },
        issue_type: { type: "string", enum: [...GIDORA_ISSUE_TYPES], description: "Updated issue type" },
        assignee: { type: "string", description: "Updated assignee" },
        sprint: { type: "string", description: "Updated sprint" },
        labels: { type: "array", items: { type: "string" }, description: "Replacement labels list" },
        story_points: { type: "number", minimum: 0, maximum: 1000 }
      },
      required: ["project", "issue"],
      additionalProperties: false
    },
    annotations: wrIdemp
  },
  {
    name: "gidora_get_binding",
    title: "Get Gidora integration binding for a Space",
    description: "Read the Space's Gidora integration settings (lead/owner only; webhook secret is masked and never echoed).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  }
];

export async function handleGidoraMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = (typeof appOrigin === "function" ? appOrigin(env) : "") || "https://www.openaw.org";
  const a = args || {};

  if (name === "gidora_list_issues") {
    const slug = need(a.project, "project");
    const qp = new URLSearchParams();
    for (const k of ["status", "priority", "issue_type", "assignee", "sprint", "q"]) {
      if (a[k]) qp.set(k, String(a[k]));
    }
    if (a.limit !== undefined) qp.set("limit", String(a.limit));
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/gidora/issues${qs}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "gidora_create_issue") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to create Gidora issues.");
    }
    const slug = need(a.project, "project");
    const payload = { ...a };
    delete payload.project;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/gidora/issues`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "gidora_update_issue") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to update Gidora issues.");
    }
    const slug = need(a.project, "project");
    const issueRef = need(a.issue, "issue");
    const payload = { ...a };
    delete payload.project;
    delete payload.issue;
    const req = new Request(
      `${base}/api/projects/${encodeURIComponent(slug)}/gidora/issues/${encodeURIComponent(issueRef)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      }
    );
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "gidora_get_binding") {
    const slug = need(a.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/integrations/gidora`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  return null;
}

export const GIDORA_OPENAPI_PATHS = {
  "/api/projects/{slug}/integrations/gidora": {
    get: { summary: "Get Gidora issue tracker integration settings (lead/owner only; masked secret)", security: [{ bearerAuth: [] }] },
    put: { summary: "Configure Gidora HTTPS URL, project key, HMAC webhook secret, and channel (lead/owner only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/integrations/gidora/webhook": {
    post: { summary: "Receive HMAC-SHA256 verified Gidora webhook (X-Gidora-Signature), sync issue, and post Space embed" }
  },
  "/integrations/gidora/webhook": {
    post: { summary: "Receive HMAC-SHA256 verified Gidora webhook with ?project=<slug> or X-OpenAW-Project header" }
  },
  "/api/projects/{slug}/gidora/issues": {
    get: { summary: "List Gidora issues tracked in a Space (private-Space ACL enforced)", security: [{ bearerAuth: [] }] },
    post: { summary: "Create a Gidora issue in a Space (contributors/leads only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/gidora/issues/{issueId}": {
    patch: { summary: "Update a Gidora issue by id or issue_key (contributors/leads only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/gidora/sync": {
    post: { summary: "Idempotently sync GitHub or batch issues into a Space's Gidora D1 table (lead/owner only)", security: [{ bearerAuth: [] }] }
  }
};

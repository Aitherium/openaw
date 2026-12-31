// src/workspace-signx.js — Sovereign SignXLine (sign-x-line) eSign Integration for openAW Spaces
// Wire-compatible with AitherOS/packages/awdiscourse/awdiscourse/signx.py:
//   - Constant-time HMAC-SHA256 verification via X-SignX-Signature / X-Webhook-Signature ("sha256=<hex>")
//   - Canonical sign-x-line event normalization & idempotent event_id deduplication
//   - Verified eSign receipt embeds posted into Space channels + live broadcast + AitherFlux events
//   - Optional auto-advance callback into SalesCompel CRM (closed_won) on verified signed webhooks
//   - Strict private-Space ACL isolation, lead-only config, zero raw secret exposure

const signxTablesReady = new WeakSet();

export const SIGNX_ROLES_CLAIM = "https://doikayt.org/claims/roles";
export const SIGNX_MAX_BODY_BYTES = 1_048_576; // 1 MiB (matches signx.py DEFAULT_MAX_BODY_BYTES)

const MIN_SECRET_LEN = 12;
const MAX_SECRET_LEN = 256;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const MANUAL_ENVELOPE_STATUSES = new Set(["draft", "sent"]);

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

export async function computeSignxSignature(rawBody, secret) {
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

export async function verifySignxSignature(rawBody, signatureHeader, secret) {
  const sec = String(secret || "");
  const sig = String(signatureHeader || "").trim();
  if (!sec || !sig) return false;
  if (!sig.toLowerCase().startsWith("sha256=")) return false;
  const expected = await computeSignxSignature(rawBody, sec);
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

function cleanIdToken(raw, maxLen = 128) {
  return String(raw || "").trim().slice(0, maxLen);
}

function normalizeEventStatus(eventType) {
  const ev = String(eventType || "").trim().toLowerCase();
  if (!ev) return "updated";
  if ((ev.includes("signed") && !ev.includes("unsigned")) || ev.includes("completed")) return "signed";
  if (ev.includes("declined")) return "declined";
  if (ev.includes("voided")) return "voided";
  if (ev.includes("expired")) return "expired";
  if (ev.includes("viewed")) return "viewed";
  if (ev.includes("sent")) return "sent";
  if (ev.includes("created") || ev === "draft") return "draft";
  return ev.replace(/[^a-z0-9._-]+/g, "_").slice(0, 40) || "updated";
}

export async function parseSignxEvent(headers, rawBody) {
  const bodyStr = typeof rawBody === "string"
    ? rawBody
    : new TextDecoder("utf-8", { fatal: true }).decode(rawBody);

  let payload;
  try {
    payload = JSON.parse(bodyStr);
  } catch (err) {
    throw new Error(`sign-x-line body is not valid UTF-8 JSON: ${err.message}`);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("sign-x-line JSON payload must be an object.");
  }

  const doc = payload.document && typeof payload.document === "object" ? payload.document : {};
  const envObj = payload.envelope && typeof payload.envelope === "object" ? payload.envelope : {};
  const signer = payload.signer && typeof payload.signer === "object" ? payload.signer : {};

  const eventType = String(
    payload.event_type || payload.event || getHeader(headers, "X-SignX-Event") || ""
  ).trim();
  if (!eventType) {
    throw new Error("sign-x-line payload missing required 'event_type'.");
  }

  const documentId = String(
    payload.document_id || doc.id || envObj.id || ""
  ).trim();
  if (!documentId) {
    throw new Error("sign-x-line payload missing required 'document_id'.");
  }

  let eventId = String(
    payload.event_id || payload.id || getHeader(headers, "X-SignX-Event-Id") || ""
  ).trim();
  if (!eventId) {
    const hash = await sha256Hex(bodyStr);
    eventId = `signx-${hash.slice(0, 12)}`;
  }

  const documentTitle = String(
    payload.document_title || doc.title || envObj.title || ""
  ).trim().slice(0, 240);
  const signerEmail = String(
    payload.signer_email || signer.email || ""
  ).trim().slice(0, 180);
  const signerName = String(
    payload.signer_name || signer.name || ""
  ).trim().slice(0, 160);
  const clientRef = String(
    payload.client_ref || envObj.client_ref || ""
  ).trim().slice(0, 160);
  const signedAt = String(
    payload.signed_at || envObj.signed_at || ""
  ).trim().slice(0, 64);
  const sha256Digest = String(
    payload.sha256_digest || doc.sha256_digest || payload.sha256 || ""
  ).trim().slice(0, 128);
  const linkedDealId = String(
    payload.linked_deal_id || envObj.linked_deal_id || doc.linked_deal_id || ""
  ).trim().slice(0, 128);

  return {
    event_id: eventId.slice(0, 160),
    event_type: eventType.slice(0, 80),
    status: normalizeEventStatus(eventType),
    document_id: documentId.slice(0, 160),
    document_title: documentTitle,
    signer_email: signerEmail,
    signer_name: signerName,
    client_ref: clientRef,
    signed_at: signedAt,
    sha256_digest: sha256Digest,
    linked_deal_id: linkedDealId,
    payload
  };
}

export async function ensureSignxTables(env) {
  if (!env || !env.DB || signxTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS project_signx_bindings (
      project_id TEXT PRIMARY KEY,
      signx_url TEXT NOT NULL DEFAULT '',
      webhook_secret TEXT NOT NULL DEFAULT '',
      webhook_secret_hash TEXT NOT NULL DEFAULT '',
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      auto_advance_crm INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_signx_envelopes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      document_title TEXT NOT NULL DEFAULT '',
      signer_email TEXT NOT NULL DEFAULT '',
      signer_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      sha256_digest TEXT NOT NULL DEFAULT '',
      linked_deal_id TEXT NOT NULL DEFAULT '',
      last_event_id TEXT NOT NULL DEFAULT '',
      signed_at TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, document_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_signx_envelopes_proj_updated
       ON project_signx_envelopes(project_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_signx_envelopes_proj_event
       ON project_signx_envelopes(project_id, last_event_id)`,
    `CREATE TABLE IF NOT EXISTS project_signx_events (
      project_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      received_at TEXT NOT NULL,
      PRIMARY KEY (project_id, event_id)
    )`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  signxTablesReady.add(env.DB);
}

function formatBinding(row, projectSlug, origin) {
  const base = String(origin || "").replace(/\/+$/, "");
  const webhookPath = `/api/projects/${encodeURIComponent(projectSlug)}/integrations/signx/webhook`;
  const webhookUrl = base ? `${base}${webhookPath}` : webhookPath;
  if (!row) {
    return {
      configured: false,
      signx_url: "",
      target_channel_key: "general",
      auto_advance_crm: true,
      enabled: false,
      webhook_secret_configured: false,
      webhook_secret_fingerprint: null,
      webhook_url: webhookUrl,
      oidc_roles_claim: SIGNX_ROLES_CLAIM,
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
    signx_url: row.signx_url || "",
    target_channel_key: row.target_channel_key || "general",
    auto_advance_crm: Number(row.auto_advance_crm) === 1,
    enabled: Number(row.enabled) === 1,
    webhook_secret_configured: hasSecret,
    webhook_secret_fingerprint: fp,
    webhook_url: webhookUrl,
    oidc_roles_claim: SIGNX_ROLES_CLAIM,
    updated_by: row.updated_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatEnvelope(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    document_id: row.document_id,
    document_title: row.document_title || "",
    signer_email: row.signer_email || "",
    signer_name: row.signer_name || "",
    status: row.status || "draft",
    sha256_digest: row.sha256_digest || "",
    linked_deal_id: row.linked_deal_id || null,
    last_event_id: row.last_event_id || null,
    signed_at: row.signed_at || null,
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
  const envSecret = String((env && env.SIGNX_WEBHOOK_SECRET) || "").trim();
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
  return "system:signxline";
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

function buildReceiptBody(envelope) {
  const label = envelope.document_title || envelope.document_id;
  const signer = envelope.signer_name && envelope.signer_email
    ? `${envelope.signer_name} (${envelope.signer_email})`
    : envelope.signer_name || envelope.signer_email || "signer";
  const parts = [
    `[SignXLine Verified] **${label}** — status: \`${envelope.status}\` (${signer})`
  ];
  if (envelope.sha256_digest) {
    parts.push(`SHA-256: \`${envelope.sha256_digest.slice(0, 16)}…\``);
  }
  if (envelope.linked_deal_id) {
    parts.push(`Deal: \`${envelope.linked_deal_id}\``);
  }
  return parts.join(" · ");
}

export function createSignxRoutes(deps) {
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

  return [
    // ----- GET /api/projects/:slug/integrations/signx (lead-only, masked secret) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/integrations\/signx$/, async ({ env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to inspect SignXLine integration settings");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can view SignXLine integration settings");
      }
      await ensureSignxTables(env);
      const row = await one(env, "SELECT * FROM project_signx_bindings WHERE project_id = ?", project.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      return json({
        project: { id: project.id, slug: project.slug, name: project.name },
        binding: formatBinding(row, project.slug, origin)
      });
    }],

    // ----- PUT /api/projects/:slug/integrations/signx (lead-only, validates https://) -----
    ["PUT", /^\/api\/projects\/([\w-]+)\/integrations\/signx$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to configure SignXLine integration");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space leads or owners can configure SignXLine integration");
      }
      await ensureSignxTables(env);
      const body = await readJson(req);
      const existing = await one(env, "SELECT * FROM project_signx_bindings WHERE project_id = ?", project.id);

      const enabled = body.enabled !== undefined
        ? Boolean(body.enabled)
        : (existing ? Number(existing.enabled) === 1 : true);

      let signxUrl = existing ? String(existing.signx_url || "") : "";
      if (body.signx_url !== undefined) {
        const rawUrl = String(body.signx_url || "").trim();
        if (!rawUrl && !enabled) {
          signxUrl = "";
        } else {
          const cleaned = cleanHttpsUrl(rawUrl);
          if (!cleaned) {
            fail(400, "invalid_signx_url", "signx_url must be a valid https:// URL");
          }
          signxUrl = cleaned;
        }
      } else if (enabled && !signxUrl) {
        fail(400, "invalid_signx_url", "signx_url must be a valid https:// URL");
      }

      const targetChannelKey = body.target_channel_key !== undefined
        ? cleanChannelKey(body.target_channel_key, "general")
        : cleanChannelKey(existing && existing.target_channel_key, "general");

      const autoAdvanceCrm = body.auto_advance_crm !== undefined
        ? (body.auto_advance_crm ? 1 : 0)
        : (existing ? Number(existing.auto_advance_crm) : 1);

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
        `INSERT INTO project_signx_bindings
          (project_id, signx_url, webhook_secret, webhook_secret_hash, target_channel_key,
           auto_advance_crm, enabled, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
          signx_url = excluded.signx_url,
          webhook_secret = excluded.webhook_secret,
          webhook_secret_hash = excluded.webhook_secret_hash,
          target_channel_key = excluded.target_channel_key,
          auto_advance_crm = excluded.auto_advance_crm,
          enabled = excluded.enabled,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at`,
        project.id,
        signxUrl,
        webhookSecret,
        webhookSecretHash,
        targetChannelKey,
        autoAdvanceCrm,
        enabled ? 1 : 0,
        updatedBy,
        createdAt,
        now
      );

      const saved = await one(env, "SELECT * FROM project_signx_bindings WHERE project_id = ?", project.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "";
      const binding = formatBinding(saved, project.slug, origin);

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "signx.configure",
          target: signxUrl || project.slug,
          detail: {
            target_channel_key: binding.target_channel_key,
            auto_advance_crm: binding.auto_advance_crm,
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
            eventType: "signx.configured",
            entityKind: "integration",
            entityId: project.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: {
              signx_url: binding.signx_url,
              target_channel_key: binding.target_channel_key,
              auto_advance_crm: binding.auto_advance_crm,
              enabled: binding.enabled
            }
          });
        } catch {}
      }

      return json({ ok: true, binding });
    }],

    // ----- POST /api/projects/:slug/integrations/signx/webhook (fail-closed HMAC-SHA256) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/integrations\/signx\/webhook$/, async ({ req, env, ctx }, slug) => {
      await ensureSignxTables(env);
      const project = typeof projectBySlug === "function"
        ? await projectBySlug(env, slug)
        : await loadProject(env, slug).catch(() => null);
      if (!project) fail(404, "not_found", "Project not found");

      const binding = await one(
        env,
        "SELECT * FROM project_signx_bindings WHERE project_id = ?",
        project.id
      );
      if (!binding || Number(binding.enabled) !== 1) {
        fail(403, "signx_disabled", "SignXLine webhook integration is not enabled for this Space");
      }

      const secret = await resolveWebhookSecret(env, binding);
      if (!secret) {
        fail(403, "webhook_secret_not_configured", "Refusing unsigned SignXLine webhook: no secret configured");
      }

      const rawBody = await req.text();
      const bodyByteLen = new TextEncoder().encode(rawBody).byteLength;
      if (bodyByteLen === 0) {
        fail(400, "empty_body", "Webhook body must not be empty");
      }
      if (bodyByteLen > SIGNX_MAX_BODY_BYTES) {
        fail(413, "payload_too_large", "SignXLine webhook payload exceeds 1 MiB limit");
      }

      const sigHeader = req.headers.get("x-signx-signature") || req.headers.get("x-webhook-signature") || "";
      const validSig = await verifySignxSignature(rawBody, sigHeader, secret);
      if (!validSig) {
        fail(403, "signature_invalid", "Invalid or missing X-SignX-Signature / X-Webhook-Signature header.");
      }

      let event;
      try {
        event = await parseSignxEvent(req.headers, rawBody);
      } catch (err) {
        fail(400, "invalid_payload", err.message || "Invalid SignXLine webhook payload");
      }

      const existing = await one(
        env,
        "SELECT * FROM project_signx_envelopes WHERE project_id = ? AND document_id = ?",
        project.id,
        event.document_id
      );

      // Idempotent replay dedupe on last_event_id + event journal
      const priorEvent = await one(
        env,
        "SELECT event_id FROM project_signx_events WHERE project_id = ? AND event_id = ?",
        project.id,
        event.event_id
      );
      if ((existing && existing.last_event_id === event.event_id) || priorEvent) {
        return json({
          ok: true,
          duplicate: true,
          verified: true,
          event_id: event.event_id,
          document_id: event.document_id,
          envelope: formatEnvelope(existing)
        });
      }

      const now = nowIso();
      const envelopeId = existing ? existing.id : newId("sxe");
      const documentTitle = event.document_title || (existing && existing.document_title) || "";
      const signerEmail = event.signer_email || (existing && existing.signer_email) || "";
      const signerName = event.signer_name || (existing && existing.signer_name) || "";
      const sha256Digest = event.sha256_digest || (existing && existing.sha256_digest) || "";
      const linkedDealId = event.linked_deal_id || (existing && existing.linked_deal_id) || "";
      const signedAt = event.signed_at || (event.status === "signed" ? now : (existing && existing.signed_at) || "");
      const createdBy = (existing && existing.created_by) || "signxline:webhook";
      const createdAt = existing ? existing.created_at : now;

      await run(
        env,
        `INSERT INTO project_signx_envelopes
          (id, project_id, document_id, document_title, signer_email, signer_name,
           status, sha256_digest, linked_deal_id, last_event_id, signed_at,
           created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id, document_id) DO UPDATE SET
          document_title = excluded.document_title,
          signer_email = excluded.signer_email,
          signer_name = excluded.signer_name,
          status = excluded.status,
          sha256_digest = excluded.sha256_digest,
          linked_deal_id = excluded.linked_deal_id,
          last_event_id = excluded.last_event_id,
          signed_at = excluded.signed_at,
          updated_at = excluded.updated_at`,
        envelopeId,
        project.id,
        event.document_id,
        documentTitle,
        signerEmail,
        signerName,
        event.status,
        sha256Digest,
        linkedDealId,
        event.event_id,
        signedAt,
        createdBy,
        createdAt,
        now
      );

      await run(
        env,
        `INSERT OR IGNORE INTO project_signx_events (project_id, event_id, document_id, event_type, received_at)
         VALUES (?,?,?,?,?)`,
        project.id,
        event.event_id,
        event.document_id,
        event.event_type,
        now
      );

      const savedRow = await one(
        env,
        "SELECT * FROM project_signx_envelopes WHERE project_id = ? AND document_id = ?",
        project.id,
        event.document_id
      );
      const envelope = formatEnvelope(savedRow);

      // Post rich verified receipt embed into target Space channel + broadcast
      let postedMessage = null;
      const targetChannel = await resolveTargetChannel(env, deps, project.id, binding.target_channel_key);
      if (targetChannel && typeof insertMessage === "function") {
        const actorUserId = await resolveWebhookActorId(env, deps, project.id, binding);
        const receiptEmbed = {
          type: "signx_receipt",
          document_id: envelope.document_id,
          document_title: envelope.document_title,
          status: envelope.status,
          signer_name: envelope.signer_name,
          signer_email: envelope.signer_email,
          sha256_digest: envelope.sha256_digest,
          signed_at: envelope.signed_at || "",
          verified: true,
          linked_deal_id: envelope.linked_deal_id
        };
        postedMessage = await insertMessage(env, {
          channel: targetChannel,
          userId: actorUserId,
          body: buildReceiptBody(envelope),
          embed: receiptEmbed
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
            eventType: `signx.envelope.${envelope.status}`,
            entityKind: "signx_envelope",
            entityId: envelope.id,
            actor: { id: null, login: "signxline", name: "SignXLine" },
            payload: {
              event_id: event.event_id,
              event_type: event.event_type,
              document_id: envelope.document_id,
              document_title: envelope.document_title,
              status: envelope.status,
              signer_email: envelope.signer_email,
              sha256_digest: envelope.sha256_digest,
              linked_deal_id: envelope.linked_deal_id,
              verified: true
            }
          });
        } catch {}
      }

      // Auto-advance linked SalesCompel CRM deal to closed_won when signed
      let crmAdvance = null;
      if (
        envelope.status === "signed" &&
        Number(binding.auto_advance_crm) === 1 &&
        envelope.linked_deal_id &&
        typeof deps.advanceDealOnSignxSigned === "function"
      ) {
        try {
          crmAdvance = await deps.advanceDealOnSignxSigned(env, deps, {
            projectId: project.id,
            projectSlug: project.slug,
            externalDealId: envelope.linked_deal_id,
            dealId: envelope.linked_deal_id,
            envelopeId: envelope.id,
            documentId: envelope.document_id,
            documentTitle: envelope.document_title,
            sha256Digest: envelope.sha256_digest,
            signedAt: envelope.signed_at || now,
            signerEmail: envelope.signer_email,
            signerName: envelope.signer_name,
            eventId: event.event_id,
            ctx
          });
        } catch (err) {
          crmAdvance = { ok: false, error: String((err && err.message) || err) };
        }
      }

      return json({
        ok: true,
        duplicate: false,
        verified: true,
        event_id: event.event_id,
        event_type: event.event_type,
        envelope,
        message: postedMessage,
        crm_advance: crmAdvance
      });
    }],

    // ----- GET /api/projects/:slug/signx/envelopes (authenticated member read with private-Space ACL) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/signx\/envelopes$/, async ({ env, user, url }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to view SignXLine envelopes");
      const { project, membership } = await requireRead(env, user, slug);
      const siteAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      if (!siteAdmin && (!membership || membership.banned_at)) {
        denyFn("Join this workspace to view SignXLine envelopes");
      }
      await ensureSignxTables(env);
      const statusFilter = String(url.searchParams.get("status") || "").trim().toLowerCase();
      const dealFilter = String(url.searchParams.get("linked_deal_id") || "").trim();
      const limit = Math.max(1, Math.min(200, parseInt(url.searchParams.get("limit") || "50", 10) || 50));

      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (statusFilter) {
        clauses.push("LOWER(status) = ?");
        binds.push(statusFilter);
      }
      if (dealFilter) {
        clauses.push("linked_deal_id = ?");
        binds.push(dealFilter);
      }

      const rows = await all(
        env,
        `SELECT * FROM project_signx_envelopes
          WHERE ${clauses.join(" AND ")}
          ORDER BY updated_at DESC
          LIMIT ?`,
        ...binds,
        limit
      );
      return json({
        project: { id: project.id, slug: project.slug, name: project.name },
        envelopes: rows.map(formatEnvelope)
      });
    }],

    // ----- POST /api/projects/:slug/signx/envelopes (lead/contributor draft/register) -----
    ["POST", /^\/api\/projects\/([\w-]+)\/signx\/envelopes$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to register a SignXLine envelope");
      const { project, membership } = await requireRead(env, user, slug);
      if (!canContribute({ user, membership, project, can, isSiteAdmin, env })) {
        forbid("Only Space contributors, leads, or owners can draft SignXLine envelopes");
      }
      await ensureSignxTables(env);
      const body = await readJson(req);

      const documentTitle = String(body.document_title || "").trim().slice(0, 240);
      let documentId = cleanIdToken(body.document_id, 160);
      if (!documentId) {
        if (!documentTitle) {
          fail(400, "invalid_envelope", "document_id or document_title is required");
        }
        documentId = newId("doc");
      }

      const signerEmail = String(body.signer_email || "").trim().slice(0, 180);
      if (signerEmail && !EMAIL_RE.test(signerEmail)) {
        fail(400, "invalid_signer_email", "signer_email must be a valid email address");
      }
      const signerName = String(body.signer_name || "").trim().slice(0, 160);
      const linkedDealId = cleanIdToken(body.linked_deal_id, 128);
      const sha256Digest = String(body.sha256_digest || "").trim().slice(0, 128);
      if (sha256Digest && !SHA256_HEX_RE.test(sha256Digest)) {
        fail(400, "invalid_sha256_digest", "sha256_digest must be a 64-character hex SHA-256 digest");
      }

      const requestedStatus = String(body.status || "draft").trim().toLowerCase();
      if (!MANUAL_ENVELOPE_STATUSES.has(requestedStatus)) {
        fail(
          400,
          "invalid_status",
          "Manual envelope registration only accepts status 'draft' or 'sent' (signed receipts require verified HMAC webhook)"
        );
      }

      const existing = await one(
        env,
        "SELECT * FROM project_signx_envelopes WHERE project_id = ? AND document_id = ?",
        project.id,
        documentId
      );
      if (existing && existing.status === "signed") {
        fail(409, "envelope_already_signed", "Cannot overwrite a verified signed envelope");
      }

      const now = nowIso();
      const id = existing ? existing.id : newId("sxe");
      const createdBy = existing ? existing.created_by : String(user.login || user.id || "").slice(0, 80);
      const createdAt = existing ? existing.created_at : now;

      await run(
        env,
        `INSERT INTO project_signx_envelopes
          (id, project_id, document_id, document_title, signer_email, signer_name,
           status, sha256_digest, linked_deal_id, last_event_id, signed_at,
           created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id, document_id) DO UPDATE SET
          document_title = CASE WHEN excluded.document_title != '' THEN excluded.document_title ELSE project_signx_envelopes.document_title END,
          signer_email = CASE WHEN excluded.signer_email != '' THEN excluded.signer_email ELSE project_signx_envelopes.signer_email END,
          signer_name = CASE WHEN excluded.signer_name != '' THEN excluded.signer_name ELSE project_signx_envelopes.signer_name END,
          status = excluded.status,
          sha256_digest = CASE WHEN excluded.sha256_digest != '' THEN excluded.sha256_digest ELSE project_signx_envelopes.sha256_digest END,
          linked_deal_id = CASE WHEN excluded.linked_deal_id != '' THEN excluded.linked_deal_id ELSE project_signx_envelopes.linked_deal_id END,
          updated_at = excluded.updated_at`,
        id,
        project.id,
        documentId,
        documentTitle,
        signerEmail,
        signerName,
        requestedStatus,
        sha256Digest,
        linkedDealId,
        existing ? existing.last_event_id : "",
        existing ? existing.signed_at : "",
        createdBy,
        createdAt,
        now
      );

      const saved = await one(
        env,
        "SELECT * FROM project_signx_envelopes WHERE project_id = ? AND document_id = ?",
        project.id,
        documentId
      );
      const envelope = formatEnvelope(saved);

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "signx.envelope.register",
          target: envelope.document_id,
          detail: { status: envelope.status, linked_deal_id: envelope.linked_deal_id }
        });
      }
      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: "general",
            eventType: "signx.envelope.drafted",
            entityKind: "signx_envelope",
            entityId: envelope.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: {
              document_id: envelope.document_id,
              document_title: envelope.document_title,
              status: envelope.status,
              linked_deal_id: envelope.linked_deal_id
            }
          });
        } catch {}
      }

      return json({ ok: true, envelope }, 201);
    }]
  ];
}

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const SIGNX_MCP_TOOLS = [
  {
    name: "list_signx_envelopes",
    title: "List SignXLine eSign envelopes",
    description: "List e-signature envelopes and verified signed receipts tracked in an openAW Space (respects private-Space ACLs).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        status: { type: "string", description: "Optional status filter (draft, sent, viewed, signed, declined, voided)" },
        linked_deal_id: { type: "string", description: "Optional SalesCompel deal ID filter" },
        limit: { type: "integer", minimum: 1, maximum: 200 }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "draft_signx_envelope",
    title: "Register/draft a SignXLine eSign envelope",
    description: "Register or update a draft/sent SignXLine e-signature envelope in an openAW Space, optionally linked to a SalesCompel CRM deal ID (contributors/leads only; requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        document_id: { type: "string", description: "SignXLine document/envelope ID (auto-generated if omitted)" },
        document_title: { type: "string", description: "Human-readable contract or engagement title" },
        signer_email: { type: "string", description: "Recipient signer email address" },
        signer_name: { type: "string", description: "Recipient signer display name" },
        linked_deal_id: { type: "string", description: "Optional SalesCompel external deal ID to auto-advance on signature" },
        sha256_digest: { type: "string", description: "Optional 64-char hex SHA-256 digest of the PDF" },
        status: { type: "string", enum: ["draft", "sent"], description: "Initial status (default: draft)" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "get_signx_integration",
    title: "Get SignXLine integration configuration",
    description: "Read the Space's SignXLine integration settings (lead/owner only; webhook secret is masked and never echoed).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "configure_signx_integration",
    title: "Configure SignXLine integration for a Space",
    description: "Configure the SignXLine HTTPS base URL, target receipt channel, auto-advance CRM toggle, and webhook secret for a Space (lead/owner only; requires write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space/project slug" },
        signx_url: { type: "string", description: "Self-hosted SignXLine HTTPS URL (e.g. https://signx.aitherium.com)" },
        target_channel_key: { type: "string", description: "Target Space channel key for verified receipt embeds (default: general)" },
        auto_advance_crm: { type: "boolean", description: "Auto-advance linked SalesCompel deal to closed_won on verified signed webhook" },
        enabled: { type: "boolean", description: "Enable or disable webhook intake" },
        webhook_secret: { type: "string", description: "HMAC-SHA256 shared secret (12-256 chars; stored securely and never echoed)" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: wr
  }
];

export async function handleSignxMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = (typeof appOrigin === "function" ? appOrigin(env) : "") || "https://www.openaw.org";
  const a = args || {};

  if (name === "list_signx_envelopes") {
    const slug = need(a.project, "project");
    const qp = new URLSearchParams();
    if (a.status) qp.set("status", String(a.status));
    if (a.linked_deal_id) qp.set("linked_deal_id", String(a.linked_deal_id));
    if (a.limit !== undefined) qp.set("limit", String(a.limit));
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/signx/envelopes${qs}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "draft_signx_envelope") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to draft SignXLine envelopes.");
    }
    const slug = need(a.project, "project");
    const payload = { ...a };
    delete payload.project;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/signx/envelopes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "get_signx_integration") {
    const slug = need(a.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/integrations/signx`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "configure_signx_integration") {
    if (!(user && Array.isArray(user.scopes) && user.scopes.includes("write"))) {
      throw new ToolError("This token is read-only. Create a token with the write scope to configure SignXLine.");
    }
    const slug = need(a.project, "project");
    const payload = { ...a };
    delete payload.project;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/integrations/signx`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  return null;
}

export const SIGNX_OPENAPI_PATHS = {
  "/api/projects/{slug}/integrations/signx": {
    get: { summary: "Get SignXLine eSign integration settings (lead/owner only; masked secret)", security: [{ bearerAuth: [] }] },
    put: { summary: "Configure SignXLine HTTPS URL, HMAC webhook secret, channel, and CRM auto-advance (lead/owner only)", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/integrations/signx/webhook": {
    post: { summary: "Receive HMAC-SHA256 verified sign-x-line webhook, post receipt embed, and optionally auto-advance linked CRM deal" }
  },
  "/api/projects/{slug}/signx/envelopes": {
    get: { summary: "List SignXLine eSign envelopes tracked in a Space (private-Space ACL enforced)", security: [{ bearerAuth: [] }] },
    post: { summary: "Draft or register a SignXLine eSign envelope optionally linked to a CRM deal (contributors/leads only)", security: [{ bearerAuth: [] }] }
  }
};

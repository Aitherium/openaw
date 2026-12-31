// src/workspace-crm.js — SalesCompel CRM Native openAW Space Integration
// Modular D1 + REST + HMAC Webhook + Auto-Provisioned Private Client Space + MCP + OpenAPI.
//
// Security invariants:
//   - Fail-closed constant-time HMAC-SHA256 webhook verification (X-SalesCompel-Signature: sha256=<hex>).
//   - Webhook secrets are stored hashed (SHA-256 in webhook_secret_hash) and AES-256-GCM sealed at rest
//     (webhook_secret_enc); raw secrets are NEVER echoed in API responses, logs, events, or chat embeds.
//   - Strict https:// crm_url validation (no http://, no javascript:, no embedded credentials).
//   - Private-Space ACL isolation: non-members receive 404 on private Spaces; auto-provisioned
//     Client Spaces are created private + invite-only with owner-only initial membership.

const crmTablesReady = new WeakSet();

export const CRM_WEBHOOK_SIGNATURE_HEADER = "X-SalesCompel-Signature";
export const VALID_CRM_STAGES = Object.freeze([
  "lead",
  "qualified",
  "proposal",
  "negotiation",
  "closed_won",
  "closed_lost",
]);
const VALID_CRM_STAGE_SET = new Set(VALID_CRM_STAGES);

const STAGE_ALIASES = new Map([
  ["lead", "lead"],
  ["prospecting", "lead"],
  ["new", "lead"],
  ["inbound", "lead"],
  ["qualified", "qualified"],
  ["qualification", "qualified"],
  ["discovery", "qualified"],
  ["needs analysis", "qualified"],
  ["proposal", "proposal"],
  ["proposal/price quote", "proposal"],
  ["quote", "proposal"],
  ["value proposition", "proposal"],
  ["negotiation", "negotiation"],
  ["negotiation/review", "negotiation"],
  ["in engineering review", "negotiation"],
  ["contract", "negotiation"],
  ["closed_won", "closed_won"],
  ["closed won", "closed_won"],
  ["closedwon", "closed_won"],
  ["closed-won", "closed_won"],
  ["won", "closed_won"],
  ["delivery verified", "closed_won"],
  ["closed_lost", "closed_lost"],
  ["closed lost", "closed_lost"],
  ["closedlost", "closed_lost"],
  ["closed-lost", "closed_lost"],
  ["lost", "closed_lost"],
]);

const MAX_WEBHOOK_BYTES = 512 * 1024; // 512 KiB
const SHA256_SIG_RE = /^sha256=([a-fA-F0-9]{64})$/;
const SECRET_KEY_RE = /(secret|password|token|api_key|private_key|authorization)/i;

// ── Crypto & Pure Helpers ─────────────────────────────────────────────────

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

function timingSafeEqualStr(a, b) {
  const sa = String(a ?? "");
  const sb = String(b ?? "");
  if (sa.length === 0 || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input) {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(digest);
}

async function hmacSha256Hex(secret, rawBody) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(rawBody)));
  return toHex(sig);
}

async function deriveSealKey(env) {
  const seed = String(
    (env && (env.CRM_WEBHOOK_SEAL_KEY || env.SESSION_SECRET || env.AITHER_BUSINESS_SYNC_SECRET)) ||
      "openaw-salescompel-seal-v1"
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`crm-seal:${seed}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function sealWebhookSecret(env, rawSecret) {
  const key = await deriveSealKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = new TextEncoder().encode(String(rawSecret));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pt);
  return `aes256gcm:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ct))}`;
}

async function unsealWebhookSecret(env, sealed) {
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

export async function signSalesCompelWebhook(secret, rawBody) {
  const cleanSecret = String(secret || "").trim();
  if (!cleanSecret) throw new Error("webhook secret is required");
  const bodyStr = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody);
  const mac = await hmacSha256Hex(cleanSecret, bodyStr);
  return `sha256=${mac}`;
}

export async function verifySalesCompelWebhookSignature(secret, rawBody, signatureHeader) {
  const cleanSecret = String(secret || "").trim();
  if (!cleanSecret || typeof rawBody !== "string") return false;
  const sig = String(signatureHeader || "").trim();
  const m = SHA256_SIG_RE.exec(sig);
  if (!m) return false;
  const providedHex = m[1].toLowerCase();
  const expectedHex = await hmacSha256Hex(cleanSecret, rawBody);
  return timingSafeEqualStr(expectedHex, providedHex);
}

export function normalizeCrmStage(raw, { strict = false } = {}) {
  const cleaned = String(raw ?? "").trim().toLowerCase();
  if (!cleaned) return strict ? null : "lead";
  const mapped = STAGE_ALIASES.get(cleaned);
  if (mapped && VALID_CRM_STAGE_SET.has(mapped)) return mapped;
  const underscored = cleaned.replace(/[\s-]+/g, "_");
  if (VALID_CRM_STAGE_SET.has(underscored)) return underscored;
  return strict ? null : "lead";
}

function validateHttpsCrmUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 300) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    if (u.username || u.password) return null;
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
    .slice(0, 48);
  return s || fallback;
}

function cleanTenantSlug(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function cleanExternalDealId(raw) {
  const s = String(raw || "")
    .trim()
    .replace(/[^A-Za-z0-9._:-]+/g, "")
    .slice(0, 128);
  return s || null;
}

function cleanAmountUsd(raw) {
  if (raw === undefined || raw === null || raw === "") return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

function safeJsonParse(raw, fallback = {}) {
  try {
    const parsed = JSON.parse(String(raw || "{}"));
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function sanitizeMetadata(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEY_RE.test(k)) continue;
    if (v === undefined) continue;
    out[k] = typeof v === "string" ? v.slice(0, 500) : v;
  }
  return out;
}

function fallbackSlugify(text, fallback = "client") {
  const s = String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return s || fallback;
}

function formatUsd(amount) {
  const n = Number(amount || 0);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: n % 1 === 0 ? 0 : 2,
    }).format(n);
  } catch {
    return `$${n.toFixed(2)}`;
  }
}

async function safeAlter(env, sql) {
  try {
    await env.DB.prepare(sql).run();
  } catch (err) {
    const msg = String((err && err.message) || err || "");
    if (!/duplicate column/i.test(msg)) throw err;
  }
}

// ── D1 Schema Initialization ──────────────────────────────────────────────

export async function ensureCrmTables(env) {
  if (!env || !env.DB || crmTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS project_crm_bindings (
      project_id TEXT PRIMARY KEY,
      crm_url TEXT NOT NULL,
      tenant_slug TEXT NOT NULL DEFAULT '',
      webhook_secret_hash TEXT NOT NULL DEFAULT '',
      webhook_secret_enc TEXT NOT NULL DEFAULT '',
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      auto_create_client_space INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS project_crm_deals (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      external_deal_id TEXT NOT NULL,
      title TEXT NOT NULL,
      account_name TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'lead',
      amount_usd REAL NOT NULL DEFAULT 0,
      owner_login TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL DEFAULT '',
      signx_envelope_id TEXT,
      client_space_slug TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, external_deal_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_crm_deals_project_updated ON project_crm_deals(project_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_crm_deals_project_stage ON project_crm_deals(project_id, stage)`,
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  await safeAlter(env, `ALTER TABLE project_crm_bindings ADD COLUMN webhook_secret_enc TEXT NOT NULL DEFAULT ''`);
  crmTablesReady.add(env.DB);
}

// ── Serializers & Permissions ─────────────────────────────────────────────

function formatBinding(row, project, origin = "https://www.openaw.org") {
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const webhookUrl = project
    ? `${base}/api/projects/${encodeURIComponent(project.slug)}/integrations/salescompel/webhook`
    : null;
  if (!row) {
    return {
      project_id: project ? project.id : null,
      project_slug: project ? project.slug : null,
      crm_url: null,
      tenant_slug: "",
      target_channel_key: "general",
      auto_create_client_space: false,
      enabled: false,
      webhook_secret_configured: false,
      webhook_secret_masked: null,
      webhook_url: webhookUrl,
      updated_by: null,
      created_at: null,
      updated_at: null,
    };
  }
  const hasSecret = Boolean(row.webhook_secret_hash);
  return {
    project_id: row.project_id,
    project_slug: project ? project.slug : null,
    crm_url: row.crm_url,
    tenant_slug: row.tenant_slug || "",
    target_channel_key: row.target_channel_key || "general",
    auto_create_client_space: Number(row.auto_create_client_space || 0) === 1,
    enabled: Number(row.enabled || 0) === 1,
    webhook_secret_configured: hasSecret,
    webhook_secret_masked: hasSecret ? "••••••••" : null,
    webhook_url: webhookUrl,
    updated_by: row.updated_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function formatDeal(row, crmUrl = null) {
  if (!row) return null;
  return {
    id: row.id,
    deal_id: row.id,
    project_id: row.project_id,
    external_deal_id: row.external_deal_id,
    title: row.title,
    account_name: row.account_name || "",
    stage: row.stage || "lead",
    amount_usd: Number(row.amount_usd || 0),
    owner_login: row.owner_login || "",
    contact_email: row.contact_email || "",
    signx_envelope_id: row.signx_envelope_id || null,
    client_space_slug: row.client_space_slug || null,
    crm_url: crmUrl || null,
    metadata: safeJsonParse(row.metadata_json, {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function buildDealEmbed(deal, binding) {
  const baseCrm = binding && binding.crm_url ? String(binding.crm_url).replace(/\/+$/, "") : null;
  const dealUrl = baseCrm
    ? `${baseCrm}/opportunities/${encodeURIComponent(deal.external_deal_id)}`
    : null;
  return {
    type: "crm_deal",
    deal_id: deal.id,
    external_deal_id: deal.external_deal_id,
    title: deal.title,
    account_name: deal.account_name || "",
    stage: deal.stage,
    amount_usd: Number(deal.amount_usd || 0),
    crm_url: dealUrl || baseCrm,
    client_space_slug: deal.client_space_slug || null,
    signx_envelope_id: deal.signx_envelope_id || null,
  };
}

function canLead({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user || user.banned_at) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(user, env)) return true;
  if (typeof can === "function" && can("lead", { user, membership, project, env })) return true;
  return Boolean(membership && !membership.banned_at && ["owner", "lead"].includes(membership.role));
}

function canContributeDeal({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user || user.banned_at) return false;
  if (canLead({ user, membership, project, can, isSiteAdmin, env })) return true;
  return Boolean(membership && !membership.banned_at && ["contributor", "lead", "owner"].includes(membership.role));
}

function canMemberReadDeal({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user || user.banned_at) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(user, env)) return true;
  if (membership && !membership.banned_at) return true;
  return Boolean(typeof can === "function" && can("lead", { user, membership, project, env }));
}

// ── Shared Channel, Broadcast & Private Client Space Helpers ──────────────

async function resolveTargetChannel(env, deps, projectId, targetChannelKey) {
  const key = cleanChannelKey(targetChannelKey, "general");
  if (typeof deps.channelByKey === "function") {
    const ch =
      (await deps.channelByKey(env, projectId, key)) ||
      (key !== "general" ? await deps.channelByKey(env, projectId, "general") : null);
    if (ch) return ch;
  }
  const byKey = await env.DB.prepare(
    `SELECT * FROM channels WHERE project_id = ? AND key = ? LIMIT 1`
  ).bind(projectId, key).first();
  if (byKey) return byKey;
  const fallback = await env.DB.prepare(
    `SELECT * FROM channels WHERE project_id = ? AND type = 'text' ORDER BY position ASC, id ASC LIMIT 1`
  ).bind(projectId).first();
  return fallback || null;
}

async function resolveSystemActorId(env, projectId, actor = null) {
  if (actor && actor.id) return String(actor.id);
  const owner = await env.DB.prepare(
    `SELECT user_id FROM memberships
      WHERE project_id = ? AND role IN ('owner', 'lead') AND banned_at IS NULL
      ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1`
  ).bind(projectId).first();
  if (owner && owner.user_id) return String(owner.user_id);
  return "system";
}

function dispatchBroadcast(ctx, env, deps, channelId, event) {
  if (!deps || typeof deps.broadcast !== "function" || !channelId) return Promise.resolve();
  const p = Promise.resolve(deps.broadcast(env, channelId, event)).catch(() => {});
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(p);
    return Promise.resolve();
  }
  return p;
}

async function postDealCard(env, deps, ctx, { project, binding, deal, actor = null, summaryText = "" }) {
  const channel = await resolveTargetChannel(env, deps, project.id, binding && binding.target_channel_key);
  if (!channel || typeof deps.insertMessage !== "function") return { channel, message: null };
  const userId = await resolveSystemActorId(env, project.id, actor);
  const embed = buildDealEmbed(deal, binding);
  const body =
    summaryText ||
    `SalesCompel Deal: ${deal.title}${deal.account_name ? ` (${deal.account_name})` : ""} — ${deal.stage} · ${formatUsd(deal.amount_usd)}${deal.client_space_slug ? ` · Client Space: /s/${deal.client_space_slug}` : ""}`;
  const message = await deps.insertMessage(env, {
    channel,
    userId,
    body: body.slice(0, 3800),
    embed,
  });
  if (message) {
    await dispatchBroadcast(ctx, env, deps, channel.id, { type: "message.created", message });
  }
  return { channel, message };
}

async function provisionPrivateClientSpace(env, deps, { sourceProject, deal, actor = null }) {
  if (!deal) return null;
  if (deal.client_space_slug) {
    const existing = await env.DB.prepare(
      `SELECT id, slug, name, visibility FROM projects WHERE slug = ? LIMIT 1`
    ).bind(deal.client_space_slug).first();
    if (existing) {
      return {
        id: existing.id,
        slug: existing.slug,
        name: existing.name,
        visibility: "private",
        created: false,
      };
    }
  }

  const slugFn = typeof deps.slugify === "function" ? deps.slugify : fallbackSlugify;
  const reserved = deps.RESERVED_PROJECT_SLUGS instanceof Set ? deps.RESERVED_PROJECT_SLUGS : new Set();
  const rawBase = slugFn(deal.account_name || deal.title || deal.external_deal_id, "client");
  let baseSlug = `client-${rawBase}`.replace(/-+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42);
  if (!baseSlug || baseSlug.length < 3 || reserved.has(baseSlug)) {
    baseSlug = `client-${fallbackSlugify(deal.external_deal_id, "deal")}`.slice(0, 42);
  }

  let slug = baseSlug;
  const suffixSeed = fallbackSlugify(deal.external_deal_id, "1").slice(-6) || "1";
  for (let attempt = 0; attempt < 10; attempt++) {
    const taken = await env.DB.prepare(`SELECT id FROM projects WHERE slug = ? LIMIT 1`).bind(slug).first();
    if (!taken && !reserved.has(slug)) break;
    slug = `${baseSlug.slice(0, 34)}-${suffixSeed}${attempt > 0 ? attempt : ""}`;
  }

  const info =
    typeof deps.getProjectSchemaInfo === "function"
      ? await deps.getProjectSchemaInfo(env)
      : { cols: new Set(), notNullNoDef: [], allowsPrivate: true, privateValue: "private", invitePolicy: "invite" };
  const dbVisibility = info.allowsPrivate === false ? info.privateValue : "private";
  const dbJoinPolicy = info.invitePolicy || "invite";
  const posRow = await env.DB.prepare(`SELECT COALESCE(MAX(position), 0) + 1 AS p FROM projects`).first();
  const projectId = typeof deps.newId === "function" ? deps.newId("prj") : `prj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const now = typeof deps.nowIso === "function" ? deps.nowIso() : new Date().toISOString();
  const spaceName = `${deal.account_name || deal.title} — Client Space`.slice(0, 80);
  const spaceDesc = `Isolated private Client Space auto-provisioned from SalesCompel deal "${deal.title}" (${deal.external_deal_id}).`.slice(0, 400);

  const colMap = {
    id: projectId,
    slug,
    name: spaceName,
    description: spaceDesc,
    repo_full_name: null,
    is_hub: 0,
    visibility: dbVisibility,
    join_policy: dbJoinPolicy,
    discussion_policy: "members",
    position: (posRow && Number(posRow.p)) || 1,
  };
  for (const reqCol of info.notNullNoDef || []) {
    if (!(reqCol in colMap)) {
      if (reqCol.endsWith("_at")) colMap[reqCol] = now;
      else if (reqCol.includes("min_") || reqCol.includes("count") || reqCol.includes("pos")) colMap[reqCol] = 1;
      else colMap[reqCol] = "";
    }
  }
  const insertCols = Object.keys(colMap).filter((c) => !info.cols || info.cols.size === 0 || info.cols.has(c));
  const placeholders = insertCols.map(() => "?").join(",");
  const insertVals = insertCols.map((c) => colMap[c]);

  const ownerUserId = await resolveSystemActorId(env, sourceProject.id, actor);
  const batchStmts = [
    env.DB.prepare(`INSERT INTO projects (${insertCols.join(", ")}) VALUES (${placeholders})`).bind(...insertVals),
  ];
  if (ownerUserId && ownerUserId !== "system") {
    batchStmts.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?, ?, 'owner', ?)`
      ).bind(projectId, ownerUserId, now)
    );
  }
  await env.DB.batch(batchStmts);

  if (info.allowsPrivate === false && typeof deps.ensurePrivateOverridesTable === "function") {
    await deps.ensurePrivateOverridesTable(env);
    await env.DB.prepare(
      `INSERT OR REPLACE INTO project_privacy (project_id, visibility, updated_at) VALUES (?, 'private', ?)`
    ).bind(projectId, now).run();
  }

  if (typeof deps.seedProjectChannels === "function") {
    await deps.seedProjectChannels(env, projectId, { visibility: "private", repo: null });
  } else {
    const chId = typeof deps.newId === "function" ? deps.newId("ch") : `ch_${Date.now().toString(36)}_gen`;
    await env.DB.prepare(
      `INSERT INTO channels (id, project_id, key, name, type, topic, guide, tags, position)
       VALUES (?, ?, 'general', 'general', 'text', 'Private client delivery room.', 'Client & delivery leads.', '[]', 1)`
    ).bind(chId, projectId).run();
  }

  await env.DB.prepare(
    `UPDATE project_crm_deals SET client_space_slug = ?, updated_at = ? WHERE id = ?`
  ).bind(slug, now, deal.id).run();
  deal.client_space_slug = slug;
  deal.updated_at = now;

  if (typeof deps.audit === "function") {
    try {
      await deps.audit(env, {
        projectId: sourceProject.id,
        actorId: ownerUserId !== "system" ? ownerUserId : null,
        action: "crm.client_space.provisioned",
        target: slug,
        detail: { deal_id: deal.id, external_deal_id: deal.external_deal_id, client_project_id: projectId },
      });
    } catch {}
  }

  return {
    id: projectId,
    slug,
    name: spaceName,
    visibility: "private",
    join_policy: "invite",
    created: true,
  };
}

// ── Cross-Module Helper for SignXLine eSign Integration ───────────────────

export async function advanceDealOnSignxSigned(
  env,
  deps,
  { projectId, externalDealId = "", dealId = "", documentTitle = "", sha256Digest = "", envelopeId = null, signerName = "", signerEmail = "", ctx = null }
) {
  const targetDealRef = String(externalDealId || dealId || "").trim();
  if (!env || !env.DB || !projectId || !targetDealRef) {
    return { ok: false, found: false, reason: "invalid_arguments" };
  }
  await ensureCrmTables(env);

  const dealRow = await env.DB.prepare(
    `SELECT * FROM project_crm_deals
      WHERE project_id = ? AND (external_deal_id = ? OR id = ?)
      LIMIT 1`
  ).bind(String(projectId), targetDealRef, targetDealRef).first();

  if (!dealRow) {
    return { ok: false, found: false, reason: "deal_not_found" };
  }

  const prevStage = dealRow.stage || "lead";
  const now = deps && typeof deps.nowIso === "function" ? deps.nowIso() : new Date().toISOString();
  const meta = safeJsonParse(dealRow.metadata_json, {});
  meta.signx_signed_at = now;
  if (documentTitle) meta.signx_document_title = String(documentTitle).slice(0, 200);
  if (sha256Digest) meta.signx_sha256_digest = String(sha256Digest).slice(0, 128);
  if (signerName) meta.signx_signer_name = String(signerName).slice(0, 120);
  if (signerEmail) meta.signx_signer_email = String(signerEmail).slice(0, 160);
  const nextEnvelopeId = envelopeId ? String(envelopeId).slice(0, 128) : dealRow.signx_envelope_id || null;

  await env.DB.prepare(
    `UPDATE project_crm_deals
        SET stage = 'closed_won',
            signx_envelope_id = ?,
            metadata_json = ?,
            updated_at = ?
      WHERE id = ? AND project_id = ?`
  ).bind(nextEnvelopeId, JSON.stringify(meta), now, dealRow.id, String(projectId)).run();

  const updatedRow = await env.DB.prepare(
    `SELECT * FROM project_crm_deals WHERE id = ?`
  ).bind(dealRow.id).first();

  const binding = await env.DB.prepare(
    `SELECT * FROM project_crm_bindings WHERE project_id = ? LIMIT 1`
  ).bind(String(projectId)).first();

  const project =
    (deps && typeof deps.projectById === "function" ? await deps.projectById(env, String(projectId)) : null) ||
    (await env.DB.prepare(`SELECT * FROM projects WHERE id = ? LIMIT 1`).bind(String(projectId)).first());

  let clientSpace = null;
  if (
    project &&
    binding &&
    Number(binding.auto_create_client_space || 0) === 1 &&
    !updatedRow.client_space_slug
  ) {
    clientSpace = await provisionPrivateClientSpace(env, deps || {}, {
      sourceProject: project,
      deal: updatedRow,
      actor: null,
    });
  }

  const shortDigest = sha256Digest ? `${String(sha256Digest).slice(0, 16)}…` : "";
  const docLabel = documentTitle ? `"${String(documentTitle).slice(0, 120)}"` : "linked eSign agreement";
  const summaryText = `Deal closed_won via verified SignXLine signature on ${docLabel}${shortDigest ? ` (SHA-256 ${shortDigest})` : ""}: ${updatedRow.title} (${formatUsd(updatedRow.amount_usd)})${updatedRow.client_space_slug ? ` · Private Client Space provisioned: /s/${updatedRow.client_space_slug}` : ""}`;

  let posted = { channel: null, message: null };
  if (project && deps) {
    posted = await postDealCard(env, deps, ctx, {
      project,
      binding,
      deal: updatedRow,
      actor: null,
      summaryText,
    });
    if (posted.channel) {
      await dispatchBroadcast(ctx, env, deps, posted.channel.id, {
        type: "crm.deal.updated",
        deal: formatDeal(updatedRow, binding && binding.crm_url),
        previous_stage: prevStage,
        reason: "signx_signed",
      });
    }
    if (typeof deps.emitWorkspaceEvent === "function") {
      try {
        await deps.emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: (binding && binding.target_channel_key) || "general",
          eventType: "crm.deal.closed_won",
          entityKind: "crm_deal",
          entityId: updatedRow.id,
          actor: { id: null, login: "signxline", name: "SignXLine eSign" },
          payload: {
            deal_id: updatedRow.id,
            external_deal_id: updatedRow.external_deal_id,
            previous_stage: prevStage,
            stage: "closed_won",
            document_title: documentTitle || null,
            sha256_digest: sha256Digest || null,
            client_space_slug: updatedRow.client_space_slug || null,
          },
        });
      } catch {}
    }
    if (typeof deps.audit === "function") {
      try {
        await deps.audit(env, {
          projectId: project.id,
          actorId: null,
          action: "crm.deal.signx_closed_won",
          target: updatedRow.id,
          detail: { external_deal_id: updatedRow.external_deal_id, previous_stage: prevStage, client_space_slug: updatedRow.client_space_slug || null },
        });
      } catch {}
    }
  }

  return {
    ok: true,
    found: true,
    previous_stage: prevStage,
    deal: formatDeal(updatedRow, binding && binding.crm_url),
    client_space: clientSpace,
    message_id: posted.message ? posted.message.id : null,
  };
}

// ── REST Route Factory ────────────────────────────────────────────────────

export function createCrmRoutes(deps) {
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
    projectBySlug,
    membershipOf,
    appOrigin,
    emitWorkspaceEvent,
    audit,
    onDealStageChanged,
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

  async function requireProjectRead(env, user, slug) {
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user && user.id);
    if (!can("read", { user, membership, project })) {
      fail(404, "not_found", "Project not found");
    }
    return { project, membership };
  }

  return [
    // GET /api/projects/:slug/integrations/salescompel (lead-only; masked secret presence)
    ["GET", /^\/api\/projects\/([\w-]+)\/integrations\/salescompel$/, async ({ env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to view SalesCompel integration settings");
      const { project, membership } = await requireProjectRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        denyFn("Only Space leads or owners can manage SalesCompel CRM integration");
      }
      await ensureCrmTables(env);
      const row = await env.DB.prepare(
        `SELECT * FROM project_crm_bindings WHERE project_id = ? LIMIT 1`
      ).bind(project.id).first();
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
      return json({
        ok: true,
        configured: Boolean(row),
        binding: formatBinding(row, project, origin),
      });
    }],

    // PUT /api/projects/:slug/integrations/salescompel (lead-only; validates https:// crm_url; never echoes secret)
    ["PUT", /^\/api\/projects\/([\w-]+)\/integrations\/salescompel$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to configure SalesCompel integration");
      const { project, membership } = await requireProjectRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        denyFn("Only Space leads or owners can configure SalesCompel CRM integration");
      }
      await ensureCrmTables(env);
      const body = await readJson(req);
      const existing = await env.DB.prepare(
        `SELECT * FROM project_crm_bindings WHERE project_id = ? LIMIT 1`
      ).bind(project.id).first();

      const crmUrlRaw = body.crm_url !== undefined ? body.crm_url : existing && existing.crm_url;
      const crmUrl = validateHttpsCrmUrl(crmUrlRaw);
      if (!crmUrl) {
        fail(400, "invalid_crm_url", "crm_url must be a valid https:// URL without embedded credentials");
      }

      const tenantSlug =
        body.tenant_slug !== undefined
          ? cleanTenantSlug(body.tenant_slug)
          : (existing && existing.tenant_slug) || "";
      const targetChannelKey =
        body.target_channel_key !== undefined
          ? cleanChannelKey(body.target_channel_key, "general")
          : (existing && existing.target_channel_key) || "general";
      const autoCreateClientSpace =
        body.auto_create_client_space !== undefined
          ? (body.auto_create_client_space ? 1 : 0)
          : (existing ? Number(existing.auto_create_client_space || 0) : 0);
      const enabled =
        body.enabled !== undefined
          ? (body.enabled ? 1 : 0)
          : (existing ? Number(existing.enabled || 1) : 1);

      let secretHash = (existing && existing.webhook_secret_hash) || "";
      let secretEnc = (existing && existing.webhook_secret_enc) || "";
      if (body.webhook_secret !== undefined) {
        if (body.webhook_secret === null || String(body.webhook_secret).trim() === "") {
          secretHash = "";
          secretEnc = "";
        } else {
          const rawSecret = String(body.webhook_secret).trim();
          if (rawSecret.length < 8 || rawSecret.length > 256) {
            fail(400, "invalid_webhook_secret", "webhook_secret must be 8-256 characters");
          }
          secretHash = await sha256Hex(rawSecret);
          secretEnc = await sealWebhookSecret(env, rawSecret);
        }
      }

      const now = nowIso();
      const updatedBy = String(user.login || user.id || "lead").slice(0, 80);

      await env.DB.prepare(
        `INSERT INTO project_crm_bindings
          (project_id, crm_url, tenant_slug, webhook_secret_hash, webhook_secret_enc,
           target_channel_key, auto_create_client_space, enabled, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           crm_url = excluded.crm_url,
           tenant_slug = excluded.tenant_slug,
           webhook_secret_hash = excluded.webhook_secret_hash,
           webhook_secret_enc = excluded.webhook_secret_enc,
           target_channel_key = excluded.target_channel_key,
           auto_create_client_space = excluded.auto_create_client_space,
           enabled = excluded.enabled,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`
      ).bind(
        project.id,
        crmUrl,
        tenantSlug,
        secretHash,
        secretEnc,
        targetChannelKey,
        autoCreateClientSpace,
        enabled,
        updatedBy,
        (existing && existing.created_at) || now,
        now
      ).run();

      const saved = await env.DB.prepare(
        `SELECT * FROM project_crm_bindings WHERE project_id = ? LIMIT 1`
      ).bind(project.id).first();

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "crm.binding.updated",
          target: crmUrl,
          detail: {
            tenant_slug: tenantSlug,
            target_channel_key: targetChannelKey,
            auto_create_client_space: Boolean(autoCreateClientSpace),
            enabled: Boolean(enabled),
            webhook_secret_configured: Boolean(secretHash),
          },
        });
      }

      const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
      return json({
        ok: true,
        configured: true,
        binding: formatBinding(saved, project, origin),
      });
    }],

    // POST /api/projects/:slug/integrations/salescompel/webhook
    // Fail-closed constant-time HMAC-SHA256 verification via X-SalesCompel-Signature: sha256=<hex>
    ["POST", /^\/api\/projects\/([\w-]+)\/integrations\/salescompel\/webhook$/, async ({ req, env, ctx }, slug) => {
      const rawBody = await req.text();
      if (rawBody.length > MAX_WEBHOOK_BYTES) {
        fail(413, "payload_too_large", "Webhook payload exceeds 512 KiB limit");
      }

      await ensureCrmTables(env);
      const project =
        typeof projectBySlug === "function"
          ? await projectBySlug(env, slug)
          : await env.DB.prepare(`SELECT * FROM projects WHERE slug = ? LIMIT 1`).bind(slug).first();
      if (!project) {
        fail(403, "invalid_signature", "Webhook signature verification failed");
      }

      const binding = await env.DB.prepare(
        `SELECT * FROM project_crm_bindings WHERE project_id = ? LIMIT 1`
      ).bind(project.id).first();
      if (!binding || Number(binding.enabled || 0) !== 1 || !binding.webhook_secret_hash) {
        fail(403, "invalid_signature", "Webhook signature verification failed");
      }

      let signingSecret = binding.webhook_secret_enc
        ? await unsealWebhookSecret(env, binding.webhook_secret_enc)
        : null;
      if (!signingSecret && env && env.SALESCOMPEL_WEBHOOK_SECRET) {
        const envHash = await sha256Hex(String(env.SALESCOMPEL_WEBHOOK_SECRET).trim());
        if (timingSafeEqualStr(envHash, String(binding.webhook_secret_hash).toLowerCase())) {
          signingSecret = String(env.SALESCOMPEL_WEBHOOK_SECRET).trim();
        }
      }
      if (!signingSecret) {
        fail(403, "invalid_signature", "Webhook signature verification failed");
      }

      const sigHeader = req.headers.get("x-salescompel-signature") || "";
      const valid = await verifySalesCompelWebhookSignature(signingSecret, rawBody, sigHeader);
      if (!valid) {
        fail(403, "invalid_signature", "Invalid or missing X-SalesCompel-Signature");
      }

      let payload;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        fail(400, "invalid_json", "Webhook body must be valid JSON");
      }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        fail(400, "invalid_payload", "Webhook payload must be a JSON object");
      }

      const src =
        (payload.deal && typeof payload.deal === "object" && payload.deal) ||
        (payload.opportunity && typeof payload.opportunity === "object" && payload.opportunity) ||
        (payload.data && typeof payload.data === "object" && payload.data) ||
        payload;

      const externalDealId = cleanExternalDealId(
        src.external_deal_id || src.deal_id || src.opportunity_id || src.Id || src.id
      );
      if (!externalDealId) {
        fail(400, "invalid_payload", "external_deal_id (or deal_id / Id) is required");
      }
      const title = String(src.title || src.name || src.Name || "").trim().slice(0, 200);
      if (!title) {
        fail(400, "invalid_payload", "Deal title (or Name) is required");
      }
      const accountName = String(
        src.account_name ||
          src.account ||
          src.AccountName ||
          (src.Account && typeof src.Account === "object" ? src.Account.Name : "") ||
          ""
      ).trim().slice(0, 160);
      const stage = normalizeCrmStage(src.stage || src.StageName || "lead", { strict: false });
      const amountUsd = cleanAmountUsd(src.amount_usd ?? src.amount ?? src.Amount ?? 0);
      if (amountUsd === null) {
        fail(400, "invalid_payload", "amount_usd must be a non-negative number");
      }
      const ownerLogin = String(src.owner_login || src.owner || src.OwnerLogin || "").trim().slice(0, 80);
      const contactEmail = String(src.contact_email || src.email || src.ContactEmail || "").trim().toLowerCase().slice(0, 160);
      const signxEnvelopeId = src.signx_envelope_id ? String(src.signx_envelope_id).trim().slice(0, 128) : null;
      const metadata = sanitizeMetadata(src.metadata || (payload.event ? { event: payload.event } : {}));

      const existing = await env.DB.prepare(
        `SELECT * FROM project_crm_deals WHERE project_id = ? AND external_deal_id = ? LIMIT 1`
      ).bind(project.id, externalDealId).first();

      const now = nowIso();
      const dealId = existing ? existing.id : newId("deal");
      const mergedMeta = existing
        ? { ...safeJsonParse(existing.metadata_json, {}), ...metadata }
        : metadata;

      await env.DB.prepare(
        `INSERT INTO project_crm_deals
          (id, project_id, external_deal_id, title, account_name, stage, amount_usd,
           owner_login, contact_email, signx_envelope_id, client_space_slug, metadata_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, external_deal_id) DO UPDATE SET
           title = excluded.title,
           account_name = CASE WHEN excluded.account_name != '' THEN excluded.account_name ELSE project_crm_deals.account_name END,
           stage = excluded.stage,
           amount_usd = excluded.amount_usd,
           owner_login = CASE WHEN excluded.owner_login != '' THEN excluded.owner_login ELSE project_crm_deals.owner_login END,
           contact_email = CASE WHEN excluded.contact_email != '' THEN excluded.contact_email ELSE project_crm_deals.contact_email END,
           signx_envelope_id = COALESCE(excluded.signx_envelope_id, project_crm_deals.signx_envelope_id),
           metadata_json = excluded.metadata_json,
           updated_at = excluded.updated_at`
      ).bind(
        dealId,
        project.id,
        externalDealId,
        title,
        accountName,
        stage,
        amountUsd,
        ownerLogin,
        contactEmail,
        signxEnvelopeId,
        existing ? existing.client_space_slug : null,
        JSON.stringify(mergedMeta),
        existing ? existing.created_at : now,
        now
      ).run();

      const dealRow = await env.DB.prepare(
        `SELECT * FROM project_crm_deals WHERE id = ? LIMIT 1`
      ).bind(dealId).first();

      let clientSpace = null;
      if (
        dealRow.stage === "closed_won" &&
        Number(binding.auto_create_client_space || 0) === 1 &&
        !dealRow.client_space_slug
      ) {
        clientSpace = await provisionPrivateClientSpace(env, deps, {
          sourceProject: project,
          deal: dealRow,
          actor: null,
        });
      }

      const posted = await postDealCard(env, deps, ctx, {
        project,
        binding,
        deal: dealRow,
        actor: null,
      });

      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: binding.target_channel_key || "general",
            eventType: existing ? "crm.deal.updated" : "crm.deal.created",
            entityKind: "crm_deal",
            entityId: dealRow.id,
            actor: { id: null, login: "salescompel", name: "SalesCompel CRM" },
            payload: {
              deal_id: dealRow.id,
              external_deal_id: dealRow.external_deal_id,
              title: dealRow.title,
              stage: dealRow.stage,
              amount_usd: Number(dealRow.amount_usd || 0),
              client_space_slug: dealRow.client_space_slug || null,
            },
          });
        } catch {}
      }

      return json({
        ok: true,
        created: !existing,
        deal: formatDeal(dealRow, binding.crm_url),
        client_space: clientSpace,
        message_id: posted.message ? posted.message.id : null,
      });
    }],

    // GET /api/projects/:slug/crm/deals (member read with private-Space ACL)
    ["GET", /^\/api\/projects\/([\w-]+)\/crm\/deals$/, async ({ env, user, url }, slug) => {
      const { project, membership } = await requireProjectRead(env, user, slug);
      if (!user) fail(401, "sign_in_required", "Sign in to view Space CRM deals");
      if (!canMemberReadDeal({ user, membership, project, can, isSiteAdmin, env })) {
        denyFn("Join this Space to view CRM deals");
      }
      await ensureCrmTables(env);

      const binding = await env.DB.prepare(
        `SELECT * FROM project_crm_bindings WHERE project_id = ? LIMIT 1`
      ).bind(project.id).first();

      const stageParam = url.searchParams.get("stage") || "";
      const qParam = String(url.searchParams.get("q") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, Number.parseInt(url.searchParams.get("limit") || "100", 10) || 100));

      const clauses = ["project_id = ?"];
      const binds = [project.id];
      if (stageParam) {
        const normStage = normalizeCrmStage(stageParam, { strict: true });
        if (!normStage) fail(400, "invalid_stage", `stage must be one of: ${VALID_CRM_STAGES.join(", ")}`);
        clauses.push("stage = ?");
        binds.push(normStage);
      }
      if (qParam) {
        clauses.push("(LOWER(title) LIKE ? OR LOWER(account_name) LIKE ? OR LOWER(external_deal_id) LIKE ?)");
        const like = `%${qParam.slice(0, 80)}%`;
        binds.push(like, like, like);
      }

      const res = await env.DB.prepare(
        `SELECT * FROM project_crm_deals WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`
      ).bind(...binds, limit).all();
      const rows = (res && Array.isArray(res.results)) ? res.results : [];
      const deals = rows.map((r) => formatDeal(r, binding && binding.crm_url));

      const byStage = {};
      let totalUsd = 0;
      for (const d of deals) {
        totalUsd += d.amount_usd;
        const b = byStage[d.stage] || { count: 0, amount_usd: 0 };
        b.count += 1;
        b.amount_usd = Math.round((b.amount_usd + d.amount_usd) * 100) / 100;
        byStage[d.stage] = b;
      }

      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        crm_configured: Boolean(binding && Number(binding.enabled || 0) === 1),
        crm_url: binding ? binding.crm_url : null,
        deals,
        summary: {
          count: deals.length,
          total_amount_usd: Math.round(totalUsd * 100) / 100,
          by_stage: byStage,
        },
      });
    }],

    // POST /api/projects/:slug/crm/deals (lead/contributor create/upsert deal + post card)
    ["POST", /^\/api\/projects\/([\w-]+)\/crm\/deals$/, async ({ req, env, ctx, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to create or update CRM deals");
      const { project, membership } = await requireProjectRead(env, user, slug);
      if (!canContributeDeal({ user, membership, project, can, isSiteAdmin, env })) {
        denyFn("Only Space contributors, leads, or owners can create CRM deals");
      }
      await ensureCrmTables(env);

      const body = await readJson(req);
      const title = strFn(body.title, 200, { min: 2, name: "title" });
      const accountName = body.account_name ? strFn(body.account_name, 160, { min: 0, name: "account_name" }) : "";
      const stage = body.stage !== undefined
        ? normalizeCrmStage(body.stage, { strict: true })
        : "lead";
      if (!stage) {
        fail(400, "invalid_stage", `stage must be one of: ${VALID_CRM_STAGES.join(", ")}`);
      }
      const amountUsd = cleanAmountUsd(body.amount_usd ?? body.amount ?? 0);
      if (amountUsd === null) {
        fail(400, "invalid_amount", "amount_usd must be a non-negative number");
      }
      const externalDealId =
        cleanExternalDealId(body.external_deal_id) ||
        `sc_${newId("dl")}`;
      const ownerLogin = String(body.owner_login || user.login || "").trim().slice(0, 80);
      const contactEmail = String(body.contact_email || "").trim().toLowerCase().slice(0, 160);
      const signxEnvelopeId = body.signx_envelope_id ? String(body.signx_envelope_id).trim().slice(0, 128) : null;
      const metadata = sanitizeMetadata(body.metadata);

      const existing = await env.DB.prepare(
        `SELECT * FROM project_crm_deals WHERE project_id = ? AND external_deal_id = ? LIMIT 1`
      ).bind(project.id, externalDealId).first();

      const now = nowIso();
      const dealId = existing ? existing.id : newId("deal");
      const mergedMeta = existing
        ? { ...safeJsonParse(existing.metadata_json, {}), ...metadata }
        : metadata;

      await env.DB.prepare(
        `INSERT INTO project_crm_deals
          (id, project_id, external_deal_id, title, account_name, stage, amount_usd,
           owner_login, contact_email, signx_envelope_id, client_space_slug, metadata_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, external_deal_id) DO UPDATE SET
           title = excluded.title,
           account_name = excluded.account_name,
           stage = excluded.stage,
           amount_usd = excluded.amount_usd,
           owner_login = excluded.owner_login,
           contact_email = excluded.contact_email,
           signx_envelope_id = COALESCE(excluded.signx_envelope_id, project_crm_deals.signx_envelope_id),
           metadata_json = excluded.metadata_json,
           updated_at = excluded.updated_at`
      ).bind(
        dealId,
        project.id,
        externalDealId,
        title,
        accountName,
        stage,
        amountUsd,
        ownerLogin,
        contactEmail,
        signxEnvelopeId,
        existing ? existing.client_space_slug : null,
        JSON.stringify(mergedMeta),
        existing ? existing.created_at : now,
        now
      ).run();

      const dealRow = await env.DB.prepare(
        `SELECT * FROM project_crm_deals WHERE id = ? LIMIT 1`
      ).bind(dealId).first();
      const binding = await env.DB.prepare(
        `SELECT * FROM project_crm_bindings WHERE project_id = ? LIMIT 1`
      ).bind(project.id).first();

      let clientSpace = null;
      if (
        dealRow.stage === "closed_won" &&
        binding &&
        Number(binding.auto_create_client_space || 0) === 1 &&
        !dealRow.client_space_slug
      ) {
        clientSpace = await provisionPrivateClientSpace(env, deps, {
          sourceProject: project,
          deal: dealRow,
          actor: user,
        });
      }

      let posted = { channel: null, message: null };
      if (body.post_card !== false) {
        posted = await postDealCard(env, deps, ctx, {
          project,
          binding,
          deal: dealRow,
          actor: user,
        });
      }

      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: (binding && binding.target_channel_key) || "general",
            eventType: existing ? "crm.deal.updated" : "crm.deal.created",
            entityKind: "crm_deal",
            entityId: dealRow.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: {
              deal_id: dealRow.id,
              external_deal_id: dealRow.external_deal_id,
              title: dealRow.title,
              stage: dealRow.stage,
              amount_usd: Number(dealRow.amount_usd || 0),
              client_space_slug: dealRow.client_space_slug || null,
            },
          });
        } catch {}
      }

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: existing ? "crm.deal.update" : "crm.deal.create",
          target: dealRow.id,
          detail: { external_deal_id: dealRow.external_deal_id, stage: dealRow.stage, amount_usd: amountUsd },
        });
      }

      return json(
        {
          ok: true,
          created: !existing,
          deal: formatDeal(dealRow, binding && binding.crm_url),
          client_space: clientSpace,
          message_id: posted.message ? posted.message.id : null,
        },
        existing ? 200 : 201
      );
    }],

    // PATCH /api/projects/:slug/crm/deals/:dealId (lead advance stage -> broadcasts update + optional chat note)
    ["PATCH", /^\/api\/projects\/([\w-]+)\/crm\/deals\/([\w.:-]+)$/, async ({ req, env, ctx, user }, slug, dealIdParam) => {
      if (!user) fail(401, "sign_in_required", "Sign in to update CRM deals");
      const { project, membership } = await requireProjectRead(env, user, slug);
      if (!canLead({ user, membership, project, can, isSiteAdmin, env })) {
        denyFn("Only Space leads or owners can advance CRM deal stages");
      }
      await ensureCrmTables(env);

      const existing = await env.DB.prepare(
        `SELECT * FROM project_crm_deals
          WHERE project_id = ? AND (id = ? OR external_deal_id = ?)
          LIMIT 1`
      ).bind(project.id, dealIdParam, dealIdParam).first();
      if (!existing) {
        fail(404, "not_found", "CRM deal not found");
      }

      const body = await readJson(req);
      const prevStage = existing.stage || "lead";
      let nextStage = prevStage;
      if (body.stage !== undefined) {
        const parsed = normalizeCrmStage(body.stage, { strict: true });
        if (!parsed) fail(400, "invalid_stage", `stage must be one of: ${VALID_CRM_STAGES.join(", ")}`);
        nextStage = parsed;
      }

      const nextTitle = body.title !== undefined ? strFn(body.title, 200, { min: 2, name: "title" }) : existing.title;
      const nextAccount = body.account_name !== undefined ? strFn(body.account_name, 160, { min: 0, name: "account_name" }) : existing.account_name;
      const nextAmount = body.amount_usd !== undefined ? cleanAmountUsd(body.amount_usd) : Number(existing.amount_usd || 0);
      if (nextAmount === null) fail(400, "invalid_amount", "amount_usd must be a non-negative number");
      const nextOwner = body.owner_login !== undefined ? String(body.owner_login || "").trim().slice(0, 80) : existing.owner_login;
      const nextEmail = body.contact_email !== undefined ? String(body.contact_email || "").trim().toLowerCase().slice(0, 160) : existing.contact_email;
      const nextSignx = body.signx_envelope_id !== undefined
        ? (body.signx_envelope_id ? String(body.signx_envelope_id).trim().slice(0, 128) : null)
        : existing.signx_envelope_id;
      const mergedMeta =
        body.metadata && typeof body.metadata === "object"
          ? { ...safeJsonParse(existing.metadata_json, {}), ...sanitizeMetadata(body.metadata) }
          : safeJsonParse(existing.metadata_json, {});

      const now = nowIso();
      await env.DB.prepare(
        `UPDATE project_crm_deals
            SET title = ?, account_name = ?, stage = ?, amount_usd = ?,
                owner_login = ?, contact_email = ?, signx_envelope_id = ?,
                metadata_json = ?, updated_at = ?
          WHERE id = ? AND project_id = ?`
      ).bind(
        nextTitle,
        nextAccount,
        nextStage,
        nextAmount,
        nextOwner,
        nextEmail,
        nextSignx,
        JSON.stringify(mergedMeta),
        now,
        existing.id,
        project.id
      ).run();

      const updatedRow = await env.DB.prepare(
        `SELECT * FROM project_crm_deals WHERE id = ? LIMIT 1`
      ).bind(existing.id).first();
      const binding = await env.DB.prepare(
        `SELECT * FROM project_crm_bindings WHERE project_id = ? LIMIT 1`
      ).bind(project.id).first();

      let clientSpace = null;
      if (
        updatedRow.stage === "closed_won" &&
        binding &&
        Number(binding.auto_create_client_space || 0) === 1 &&
        !updatedRow.client_space_slug
      ) {
        clientSpace = await provisionPrivateClientSpace(env, deps, {
          sourceProject: project,
          deal: updatedRow,
          actor: user,
        });
      }

      const formatted = formatDeal(updatedRow, binding && binding.crm_url);
      const noteText = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
      const shouldPostNote =
        body.post_note === true ||
        Boolean(noteText) ||
        (body.post_note !== false && nextStage !== prevStage && nextStage === "closed_won");

      let posted = { channel: null, message: null };
      if (shouldPostNote) {
        const summary = noteText
          ? `SalesCompel Deal "${updatedRow.title}" (${prevStage} -> ${nextStage}): ${noteText}`
          : `SalesCompel Deal "${updatedRow.title}" advanced ${prevStage} -> ${nextStage} (${formatUsd(updatedRow.amount_usd)})${updatedRow.client_space_slug ? ` · Client Space: /s/${updatedRow.client_space_slug}` : ""}`;
        posted = await postDealCard(env, deps, ctx, {
          project,
          binding,
          deal: updatedRow,
          actor: user,
          summaryText: summary,
        });
      } else {
        posted.channel = await resolveTargetChannel(env, deps, project.id, binding && binding.target_channel_key);
      }

      if (posted.channel) {
        await dispatchBroadcast(ctx, env, deps, posted.channel.id, {
          type: "crm.deal.updated",
          deal: formatted,
          previous_stage: prevStage,
          actor_login: user.login || null,
        });
      }

      if (typeof emitWorkspaceEvent === "function") {
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: (binding && binding.target_channel_key) || "general",
            eventType: "crm.deal.updated",
            entityKind: "crm_deal",
            entityId: updatedRow.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: {
              deal_id: updatedRow.id,
              external_deal_id: updatedRow.external_deal_id,
              previous_stage: prevStage,
              stage: updatedRow.stage,
              amount_usd: Number(updatedRow.amount_usd || 0),
              client_space_slug: updatedRow.client_space_slug || null,
            },
          });
        } catch {}
      }

      if (typeof onDealStageChanged === "function" && prevStage !== updatedRow.stage) {
        try {
          await onDealStageChanged(env, {
            project,
            previousStage: prevStage,
            deal: formatted,
            actorLogin: user.login || "agent",
          });
        } catch {}
      }

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "crm.deal.advance",
          target: updatedRow.id,
          detail: { previous_stage: prevStage, stage: updatedRow.stage, note: noteText || undefined },
        });
      }

      return json({
        ok: true,
        previous_stage: prevStage,
        deal: formatted,
        client_space: clientSpace,
        message_id: posted.message ? posted.message.id : null,
      });
    }],
  ];
}

// ── MCP Tools & Handler ───────────────────────────────────────────────────

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const CRM_MCP_TOOLS = [
  {
    name: "list_crm_deals",
    title: "List SalesCompel CRM deals in a Space",
    description: "List synced SalesCompel CRM deals and pipeline totals for an openAW Space (enforces private-Space member ACL).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space slug, e.g. salescompel" },
        stage: { type: "string", enum: [...VALID_CRM_STAGES], description: "Optional canonical deal stage filter" },
        q: { type: "string", description: "Optional search string matching title, account_name, or external_deal_id" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["project"],
      additionalProperties: false,
    },
    annotations: ro,
  },
  {
    name: "upsert_crm_deal",
    title: "Create or update a SalesCompel CRM deal in a Space",
    description: "Create or upsert a SalesCompel CRM deal in a Space and post an Obsidian Deal Card into the Space target channel (contributor/lead + write scope).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space slug" },
        external_deal_id: { type: "string", description: "Optional SalesCompel Opportunity ID for idempotent upsert" },
        title: { type: "string", description: "Deal title" },
        account_name: { type: "string", description: "Customer account / organization name" },
        stage: { type: "string", enum: [...VALID_CRM_STAGES], description: "Canonical deal stage" },
        amount_usd: { type: "number", minimum: 0, description: "Deal value in USD" },
        owner_login: { type: "string", description: "Optional openAW owner login" },
        contact_email: { type: "string", description: "Optional primary contact email" },
        signx_envelope_id: { type: "string", description: "Optional linked SignXLine envelope ID" },
        post_card: { type: "boolean", description: "Post rich crm_deal card into target channel (default true)" },
      },
      required: ["project", "title"],
      additionalProperties: false,
    },
    annotations: wr,
  },
  {
    name: "advance_crm_deal_stage",
    title: "Advance a SalesCompel CRM deal stage",
    description: "Advance a Space CRM deal stage (lead/owner + write scope), broadcasting the update and auto-provisioning a private Client Space on closed_won if configured.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space slug" },
        deal_id: { type: "string", description: "Internal deal ID or external_deal_id" },
        stage: { type: "string", enum: [...VALID_CRM_STAGES], description: "Target canonical stage" },
        note: { type: "string", description: "Optional chat note to broadcast with the stage transition" },
        post_note: { type: "boolean", description: "Explicitly post a chat card/note on transition" },
      },
      required: ["project", "deal_id", "stage"],
      additionalProperties: false,
    },
    annotations: wr,
  },
  {
    name: "get_salescompel_binding",
    title: "Inspect Space SalesCompel CRM binding",
    description: "Inspect a Space's SalesCompel CRM binding metadata (lead/owner only; secret is always masked and never returned).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Space slug" },
      },
      required: ["project"],
      additionalProperties: false,
    },
    annotations: ro,
  },
];

export async function handleCrmMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = (typeof appOrigin === "function" ? appOrigin(env) : null) || "https://www.openaw.org";

  if (name === "list_crm_deals") {
    const slug = need(args.project, "project");
    const qp = new URLSearchParams();
    if (args.stage) qp.set("stage", String(args.stage));
    if (args.q) qp.set("q", String(args.q));
    if (args.limit !== undefined) qp.set("limit", String(args.limit));
    const qs = qp.toString() ? `?${qp.toString()}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/crm/deals${qs}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "upsert_crm_deal") {
    if (!user || !(user.scopes || []).includes("write")) {
      throw new ToolError("This token is read-only. Create a token with the write scope to upsert CRM deals.");
    }
    const slug = need(args.project, "project");
    const payload = {
      title: need(args.title, "title"),
      ...(args.external_deal_id ? { external_deal_id: String(args.external_deal_id) } : {}),
      ...(args.account_name !== undefined ? { account_name: String(args.account_name) } : {}),
      ...(args.stage ? { stage: String(args.stage) } : {}),
      ...(args.amount_usd !== undefined ? { amount_usd: Number(args.amount_usd) } : {}),
      ...(args.owner_login ? { owner_login: String(args.owner_login) } : {}),
      ...(args.contact_email ? { contact_email: String(args.contact_email) } : {}),
      ...(args.signx_envelope_id ? { signx_envelope_id: String(args.signx_envelope_id) } : {}),
      ...(args.post_card !== undefined ? { post_card: Boolean(args.post_card) } : {}),
    };
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/crm/deals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "advance_crm_deal_stage") {
    if (!user || !(user.scopes || []).includes("write")) {
      throw new ToolError("This token is read-only. Create a token with the write scope to advance CRM deals.");
    }
    const slug = need(args.project, "project");
    const dealId = need(args.deal_id, "deal_id");
    const payload = {
      stage: need(args.stage, "stage"),
      ...(args.note !== undefined ? { note: String(args.note) } : {}),
      ...(args.post_note !== undefined ? { post_note: Boolean(args.post_note) } : {}),
    };
    const req = new Request(
      `${base}/api/projects/${encodeURIComponent(slug)}/crm/deals/${encodeURIComponent(dealId)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  if (name === "get_salescompel_binding") {
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/integrations/salescompel`, {
      method: "GET",
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }

  return null;
}

// ── OpenAPI Paths ─────────────────────────────────────────────────────────

export const CRM_OPENAPI_PATHS = {
  "/api/projects/{slug}/integrations/salescompel": {
    get: {
      summary: "Get SalesCompel CRM binding for a Space (lead-only; masked secret presence)",
      security: [{ bearerAuth: [] }],
    },
    put: {
      summary: "Configure SalesCompel CRM binding for a Space (lead-only; https:// crm_url; fail-closed secret storage)",
      security: [{ bearerAuth: [] }],
    },
  },
  "/api/projects/{slug}/integrations/salescompel/webhook": {
    post: {
      summary: "Receive HMAC-SHA256 signed SalesCompel deal webhook (X-SalesCompel-Signature: sha256=...)",
    },
  },
  "/api/projects/{slug}/crm/deals": {
    get: {
      summary: "List SalesCompel CRM deals for a Space (member read with private-Space ACL)",
      security: [{ bearerAuth: [] }],
    },
    post: {
      summary: "Create or upsert a SalesCompel CRM deal and post a Deal Card (contributor/lead)",
      security: [{ bearerAuth: [] }],
    },
  },
  "/api/projects/{slug}/crm/deals/{dealId}": {
    patch: {
      summary: "Advance a SalesCompel CRM deal stage with broadcast and optional chat note (lead-only)",
      security: [{ bearerAuth: [] }],
    },
  },
};

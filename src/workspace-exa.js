// src/workspace-exa.js — Exa API integration for openaw.org (agentic web search & deep research)
// Built strictly to the canonical `build-with-exa` skill specification using `exa-js`.
//
// Surfaces:
//   - POST /api/exa/search                -> Exa POST /search (agentic retrieval, highlights, optional outputSchema/systemPrompt)
//   - POST /api/exa/contents              -> Exa POST /contents (known-URL extraction with statuses & failure guidance)
//   - POST /api/exa/research              -> Exa POST /agent/runs (async multi-step deep research + optional bounded wait)
//   - GET  /api/exa/research/:runId       -> Exa GET  /agent/runs/:id (terminal status check + output.text/structured/grounding)
//   - GET  /api/exa/research/:runId/events -> Exa GET /agent/runs/:id/events (paginated JSON or SSE replay)
//   - POST /api/exa/research/:runId/cancel -> Exa POST /agent/runs/:id/cancel
//   - GET/PUT/DELETE /api/exa/byok        -> Per-user AES-256-GCM encrypted Exa BYOK vault (never echoes raw key)
//   - GET  /api/exa/status                -> Non-secret capability, BYOK info & LLM system-prompt guidance manifest
//   - MCP tools: web_search, get_web_contents, deep_research_start, deep_research_status
//
// BYOK priority:
//   1. Per-request `X-Exa-Api-Key` header (`billing_source: "byok_header"`)
//   2. Per-user encrypted D1 vault (`PUT /api/exa/byok`, `billing_source: "byok_user"`)
//   3. Platform secret `env.EXA_API_KEY` (`billing_source: "platform"`)
//   When BYOK is active, shared D1 search_cache / world_model_beliefs writes are bypassed to preserve caller ZDR/HIPAA isolation.
//
// Note on ZDR: /search, /contents, /answer, and /agent support Zero Data Retention (ZDR).

import Exa, { SEARCH_OBJECTIVE_TOOL_DESCRIPTION } from "exa-js";

export const EXA_LLM_SYSTEM_PROMPT_GUIDANCE =
  "Call web_search before answering unless you're certain the answer can't have changed since your training cutoff.";

export const EXA_PRIMARY_SOURCE_PREFIX =
  "Prefer a specific primary or official answer page.";

export const EXA_BYOK_HEADER = "x-exa-api-key";

export const EXA_SEARCH_TYPES = new Set(["auto", "lite", "deep-lite", "deep"]);
export const EXA_AGENT_EFFORTS = new Set([
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "auto",
  "ultra"
]);
export const EXA_TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);
export const EXA_STATUS_GUIDANCE = {
  CRAWL_NOT_FOUND:
    "Exa could not retrieve the page at this URL; search for another URL or source instead of retrying.",
  CRAWL_TIMEOUT:
    "Fetching this URL timed out; one retry may succeed.",
  CRAWL_LIVECRAWL_TIMEOUT:
    "Live crawling this URL timed out; one retry may succeed.",
  SOURCE_NOT_AVAILABLE:
    "The site blocked or restricted access, or the fetch was stopped; retrying will not help."
};

const EXA_RUN_ID_RE = /^agent_run_[a-zA-Z0-9_-]{4,128}$/;

export class ExaValidationError extends Error {
  constructor(message, code = "invalid_exa_request", status = 400) {
    super(message);
    this.name = "ExaValidationError";
    this.code = code;
    this.status = status;
  }
}

export function hasExaKey(env) {
  return Boolean(env && typeof env.EXA_API_KEY === "string" && env.EXA_API_KEY.trim());
}

export function maskExaKeyHint(key) {
  const clean = String(key || "").trim();
  if (!clean) return "";
  if (clean.length < 12) return "(set)";
  return `****${clean.slice(-4)}`;
}

export function validateExaApiKey(rawKey) {
  const key = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!key || key.length < 12 || key.length > 256 || /\s/.test(key)) {
    throw new ExaValidationError(
      "Exa API key must be a non-empty token (12..256 chars, no whitespace).",
      "invalid_exa_byok_key",
      400
    );
  }
  return key;
}

export function extractExaByokHeader(req) {
  if (!req || !req.headers || typeof req.headers.get !== "function") return null;
  const raw = req.headers.get(EXA_BYOK_HEADER);
  if (raw === null || raw === "") return null;
  return validateExaApiKey(raw);
}

// ── Per-User Encrypted Exa BYOK Vault (D1 + Web Crypto AES-256-GCM) ─────────
const exaByokTableReady = new WeakSet();

function bytesToBase64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function byokMasterSecret(env) {
  const candidates = [
    env && env.EXA_BYOK_MASTER_KEY,
    env && env.SESSION_SECRET,
    env && env.GITHUB_CLIENT_SECRET,
    env && env.EXA_API_KEY
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length >= 16) return c.trim();
  }
  throw new ExaValidationError(
    "Server encryption key is not configured for persistent BYOK storage; pass X-Exa-Api-Key per request instead.",
    "byok_vault_unavailable",
    503
  );
}

async function deriveUserByokAesKey(env, userId) {
  const master = byokMasterSecret(env);
  const material = new TextEncoder().encode(`openaw-exa-byok-v1:${master}:${String(userId)}`);
  const hash = await crypto.subtle.digest("SHA-256", material);
  return await crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function ensureExaByokTable(env) {
  if (!env || !env.DB) return false;
  if (exaByokTableReady.has(env.DB)) return true;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS exa_user_byok (
      user_id TEXT PRIMARY KEY,
      ciphertext_b64 TEXT NOT NULL,
      iv_b64 TEXT NOT NULL,
      key_hint TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  ).run();
  exaByokTableReady.add(env.DB);
  return true;
}

export async function saveUserExaByokKey(env, userId, rawKey) {
  if (!env || !env.DB) {
    throw new ExaValidationError(
      "Persistent BYOK vault requires D1 storage; pass X-Exa-Api-Key per request instead.",
      "byok_vault_unavailable",
      503
    );
  }
  const uid = String(userId || "").trim();
  if (!uid) throw new ExaValidationError("Authenticated user required for BYOK vault", "auth_required", 401);
  const apiKey = validateExaApiKey(rawKey);
  await ensureExaByokTable(env);

  const aesKey = await deriveUserByokAesKey(env, uid);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode(`exa_byok:${uid}`);
  const plain = new TextEncoder().encode(apiKey);
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, aesKey, plain);

  const ciphertextB64 = bytesToBase64(new Uint8Array(ctBuf));
  const ivB64 = bytesToBase64(iv);
  const keyHint = maskExaKeyHint(apiKey);
  const updatedAt = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO exa_user_byok (user_id, ciphertext_b64, iv_b64, key_hint, updated_at)
     VALUES (?,?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET
       ciphertext_b64 = excluded.ciphertext_b64,
       iv_b64 = excluded.iv_b64,
       key_hint = excluded.key_hint,
       updated_at = excluded.updated_at`
  )
    .bind(uid, ciphertextB64, ivB64, keyHint, updatedAt)
    .run();

  return { configured: true, key_hint: keyHint, updated_at: updatedAt };
}

export async function getUserExaByokMeta(env, userId) {
  const uid = String(userId || "").trim();
  if (!uid || !env || !env.DB) return null;
  try {
    await ensureExaByokTable(env);
    const row = await env.DB.prepare(
      "SELECT key_hint, updated_at FROM exa_user_byok WHERE user_id = ?"
    )
      .bind(uid)
      .first();
    if (!row) return null;
    return {
      configured: true,
      key_hint: String(row.key_hint || "(set)"),
      updated_at: String(row.updated_at || "")
    };
  } catch {
    return null;
  }
}

export async function loadUserExaByokKey(env, userId) {
  const uid = String(userId || "").trim();
  if (!uid || !env || !env.DB) return null;
  try {
    await ensureExaByokTable(env);
    const row = await env.DB.prepare(
      "SELECT ciphertext_b64, iv_b64 FROM exa_user_byok WHERE user_id = ?"
    )
      .bind(uid)
      .first();
    if (!row || !row.ciphertext_b64 || !row.iv_b64) return null;
    const aesKey = await deriveUserByokAesKey(env, uid);
    const iv = base64ToBytes(row.iv_b64);
    const ct = base64ToBytes(row.ciphertext_b64);
    const aad = new TextEncoder().encode(`exa_byok:${uid}`);
    const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad }, aesKey, ct);
    const apiKey = new TextDecoder().decode(plainBuf).trim();
    return apiKey || null;
  } catch {
    return null;
  }
}

export async function deleteUserExaByokKey(env, userId) {
  const uid = String(userId || "").trim();
  if (!uid || !env || !env.DB) return false;
  await ensureExaByokTable(env);
  await env.DB.prepare("DELETE FROM exa_user_byok WHERE user_id = ?").bind(uid).run();
  return true;
}

export async function resolveExaCredentials({ req = null, env = null, user = null, exaByokKey = null } = {}) {
  const headerKey = exaByokKey ? validateExaApiKey(exaByokKey) : extractExaByokHeader(req);
  if (headerKey) {
    return { apiKey: headerKey, billingSource: "byok_header", isByok: true };
  }
  const uid = user && user.id ? String(user.id) : "";
  if (uid) {
    const userKey = await loadUserExaByokKey(env, uid);
    if (userKey) {
      return { apiKey: userKey, billingSource: "byok_user", isByok: true };
    }
  }
  if (hasExaKey(env)) {
    return { apiKey: env.EXA_API_KEY.trim(), billingSource: "platform", isByok: false };
  }
  throw new ExaValidationError(
    "No Exa API key available. Pass X-Exa-Api-Key per request or save your own key via PUT /api/exa/byok.",
    "exa_not_configured",
    503
  );
}

export function createExaClient(env, fetchImpl = fetch, apiKeyOverride = null) {
  const key = apiKeyOverride
    ? validateExaApiKey(apiKeyOverride)
    : hasExaKey(env)
      ? env.EXA_API_KEY.trim()
      : "";
  if (!key) {
    throw new ExaValidationError(
      "EXA_API_KEY is not configured on this worker. Pass X-Exa-Api-Key or save a BYOK key via PUT /api/exa/byok.",
      "exa_not_configured",
      503
    );
  }
  const opts = {};
  if (typeof fetchImpl === "function") opts.fetch = fetchImpl;
  return new Exa(key, opts);
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function cleanStringArray(arr, fieldName, maxItems = 50) {
  if (!Array.isArray(arr)) {
    throw new ExaValidationError(`${fieldName} must be an array of strings`);
  }
  const out = arr
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter(Boolean);
  if (!out.length) {
    throw new ExaValidationError(`${fieldName} must contain at least one non-empty entry`);
  }
  if (out.length > maxItems) {
    throw new ExaValidationError(`${fieldName} accepts at most ${maxItems} items`);
  }
  return out;
}

function countContentModes(obj) {
  if (!isPlainObject(obj)) return 0;
  let count = 0;
  if (obj.highlights !== undefined && obj.highlights !== false) count += 1;
  if (obj.text !== undefined && obj.text !== false) count += 1;
  if (obj.summary !== undefined && obj.summary !== false) count += 1;
  return count;
}

/**
 * Build canonical Exa /search options without over-specifying server defaults.
 * Recommended baseline: { type: "auto", contents: { highlights: true } } (+ objective when agentic).
 */
export function buildExaSearchRequest(input) {
  if (!isPlainObject(input)) {
    throw new ExaValidationError("JSON body must be an object");
  }
  let query = typeof input.query === "string" ? input.query.trim() : "";
  if (!query || query.length > 2000) {
    throw new ExaValidationError("query is required (1..2000 chars)");
  }

  let searchType = "auto";
  if (input.type !== undefined) {
    if (typeof input.type !== "string" || !EXA_SEARCH_TYPES.has(input.type)) {
      throw new ExaValidationError(
        `type must be one of: ${[...EXA_SEARCH_TYPES].join(", ")}`
      );
    }
    searchType = input.type;
  }

  if (
    input.preferPrimarySource === true &&
    (searchType === "auto" || searchType === "lite") &&
    !query.startsWith(EXA_PRIMARY_SOURCE_PREFIX)
  ) {
    query = `${EXA_PRIMARY_SOURCE_PREFIX} ${query}`;
  }

  const options = { type: searchType };

  if (input.objective !== undefined && input.objective !== null && input.objective !== "") {
    if (typeof input.objective !== "string" || input.objective.trim().length > 4096) {
      throw new ExaValidationError("objective must be a string up to 4096 chars");
    }
    options.objective = input.objective.trim();
  }

  // Only include gated parameters when explicitly supplied by the caller.
  if (input.numResults !== undefined) {
    const n = Number(input.numResults);
    if (!Number.isInteger(n) || n < 1 || n > 100) {
      throw new ExaValidationError("numResults must be an integer between 1 and 100");
    }
    options.numResults = n;
  }

  if (input.includeDomains !== undefined) {
    options.includeDomains = cleanStringArray(input.includeDomains, "includeDomains", 100);
  }
  if (input.excludeDomains !== undefined) {
    options.excludeDomains = cleanStringArray(input.excludeDomains, "excludeDomains", 100);
  }
  if (typeof input.startPublishedDate === "string" && input.startPublishedDate.trim()) {
    options.startPublishedDate = input.startPublishedDate.trim();
  }
  if (typeof input.endPublishedDate === "string" && input.endPublishedDate.trim()) {
    options.endPublishedDate = input.endPublishedDate.trim();
  }
  if (input.userLocation !== undefined) {
    if (typeof input.userLocation === "string" && input.userLocation.trim()) {
      options.userLocation = input.userLocation.trim();
    } else if (isPlainObject(input.userLocation)) {
      options.userLocation = input.userLocation;
    } else {
      throw new ExaValidationError("userLocation must be a 2-letter country code or { country, latitude, longitude }");
    }
  }
  if (typeof input.systemPrompt === "string" && input.systemPrompt.trim()) {
    if (searchType === "lite") {
      throw new ExaValidationError("systemPrompt is not supported with type: 'lite'");
    }
    options.systemPrompt = input.systemPrompt.trim();
  }
  if (input.outputSchema !== undefined) {
    if (searchType === "lite") {
      throw new ExaValidationError("outputSchema is not supported with type: 'lite'");
    }
    if (!isPlainObject(input.outputSchema)) {
      throw new ExaValidationError("outputSchema must be a JSON Schema object");
    }
    options.outputSchema = input.outputSchema;
  }

  // Contents: default to bare { highlights: true }; never stack highlights + text + summary.
  if (input.contents === false) {
    options.contents = false;
  } else if (input.contents !== undefined) {
    if (!isPlainObject(input.contents)) {
      throw new ExaValidationError("contents must be an object or false");
    }
    if (countContentModes(input.contents) > 1) {
      throw new ExaValidationError(
        "Pick exactly one of contents.highlights, contents.text, or contents.summary — do not stack them."
      );
    }
    if (input.contents.maxAgeHours !== undefined && input.contents.snapshotAsOf !== undefined) {
      throw new ExaValidationError("Cannot combine contents.maxAgeHours with contents.snapshotAsOf");
    }
    if (searchType === "lite") {
      if (input.contents.summary !== undefined && input.contents.summary !== false) {
        throw new ExaValidationError("contents.summary is not supported with type: 'lite'");
      }
      if (input.contents.maxAgeHours !== undefined) {
        throw new ExaValidationError("contents.maxAgeHours is not supported with type: 'lite'");
      }
    }
    const c = { ...input.contents };
    if (countContentModes(c) === 0) {
      c.highlights = true;
    }
    options.contents = c;
  } else {
    options.contents = { highlights: true };
  }

  return { query, options };
}

function snippetFromExaResult(item) {
  if (!item || typeof item !== "object") return "";
  if (Array.isArray(item.highlights) && item.highlights.length) {
    return item.highlights.map((h) => String(h || "").trim()).filter(Boolean).join(" … ").slice(0, 900);
  }
  if (typeof item.summary === "string" && item.summary.trim()) {
    return item.summary.trim().slice(0, 900);
  }
  if (typeof item.text === "string" && item.text.trim()) {
    return item.text.trim().slice(0, 900);
  }
  return "";
}

export function normalizeExaSearchResponse(raw, query, searchType = "auto", billingSource = "platform") {
  const results = Array.isArray(raw && raw.results) ? raw.results : [];
  const mapped = results.map((item, idx) => ({
    id: item.id || item.url || `exa_${idx}`,
    title: String(item.title || item.url || "Untitled"),
    url: String(item.url || ""),
    snippet: snippetFromExaResult(item),
    highlights: Array.isArray(item.highlights) ? item.highlights : undefined,
    text: typeof item.text === "string" ? item.text : undefined,
    summary: typeof item.summary === "string" ? item.summary : undefined,
    author: item.author || null,
    publishedDate: item.publishedDate || null,
    score: typeof item.score === "number" ? item.score : Math.max(0.2, Number((0.96 - idx * 0.04).toFixed(3))),
    source: "exa",
    metadata: {
      type: "web_result",
      provider: "exa",
      search_type: searchType
    }
  }));

  const out = {
    ok: true,
    provider: "exa",
    billing_source: billingSource,
    searchType,
    query,
    requestId: (raw && raw.requestId) || null,
    results: mapped,
    total_results: mapped.length
  };
  if (raw && raw.output !== undefined) {
    out.output = raw.output;
    if (raw.output && typeof raw.output.content === "string") {
      out.answer = raw.output.content;
    }
  }
  if (raw && raw.costDollars !== undefined) out.costDollars = raw.costDollars;
  if (raw && raw.searchTime !== undefined) out.searchTime = raw.searchTime;
  return out;
}

export async function runExaSearch(input, env, fetchImpl = fetch, { apiKey = null, billingSource = "platform" } = {}) {
  const { query, options } = buildExaSearchRequest(input);
  const exa = createExaClient(env, fetchImpl, apiKey);
  const raw = await exa.search(query, options);
  return normalizeExaSearchResponse(raw, query, options.type || "auto", billingSource);
}

/**
 * Build canonical Exa /contents request (top-level text / highlights / summary).
 */
export function buildExaContentsRequest(input) {
  if (!isPlainObject(input)) {
    throw new ExaValidationError("JSON body must be an object");
  }
  const urls = cleanStringArray(input.urls, "urls", 25);
  for (const u of urls) {
    let parsed;
    try {
      parsed = new URL(u);
    } catch {
      throw new ExaValidationError(`Invalid URL: ${u}`);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new ExaValidationError(`URL must use http(s): ${u}`);
    }
  }

  if (countContentModes(input) > 1) {
    throw new ExaValidationError(
      "Pick exactly one of text, highlights, or summary on /contents — do not stack them."
    );
  }
  if (input.maxAgeHours !== undefined && input.snapshotAsOf !== undefined) {
    throw new ExaValidationError("Cannot combine maxAgeHours with snapshotAsOf");
  }

  const options = {};
  if (input.highlights !== undefined && input.highlights !== false) {
    options.highlights = input.highlights;
  } else if (input.summary !== undefined && input.summary !== false) {
    options.summary = input.summary;
  } else if (input.text !== undefined && input.text !== false) {
    options.text = input.text;
  } else {
    // On /contents there is no search query to anchor highlights, so full text is the canonical default.
    options.text = true;
  }

  if (input.maxAgeHours !== undefined) {
    const h = Number(input.maxAgeHours);
    if (!Number.isInteger(h) || h < -1) {
      throw new ExaValidationError("maxAgeHours must be an integer >= -1 (0 = live crawl, -1 = cache only)");
    }
    options.maxAgeHours = h;
  }
  if (typeof input.snapshotAsOf === "string" && input.snapshotAsOf.trim()) {
    options.snapshotAsOf = input.snapshotAsOf.trim();
  }
  if (input.livecrawlTimeout !== undefined) {
    const ms = Number(input.livecrawlTimeout);
    if (!Number.isInteger(ms) || ms < 500 || ms > 60000) {
      throw new ExaValidationError("livecrawlTimeout must be an integer between 500 and 60000 ms");
    }
    options.livecrawlTimeout = ms;
  }
  if (input.subpages !== undefined) {
    const sp = Number(input.subpages);
    if (!Number.isInteger(sp) || sp < 0 || sp > 100) {
      throw new ExaValidationError("subpages must be an integer between 0 and 100");
    }
    if (sp > 0 && urls.length * sp > 100) {
      throw new ExaValidationError(
        `urls.length * subpages must be <= 100 (got ${urls.length} * ${sp} = ${urls.length * sp}); split into smaller batches.`
      );
    }
    options.subpages = sp;
  }
  if (input.subpageTarget !== undefined) {
    if (typeof input.subpageTarget === "string" && input.subpageTarget.trim()) {
      options.subpageTarget = input.subpageTarget.trim();
    } else if (Array.isArray(input.subpageTarget)) {
      options.subpageTarget = cleanStringArray(input.subpageTarget, "subpageTarget", 20);
    }
  }
  if (isPlainObject(input.extras)) {
    options.extras = input.extras;
  }

  return { urls, options };
}

export function annotateExaStatuses(statuses) {
  if (!Array.isArray(statuses)) return [];
  return statuses.map((s) => {
    const tag = (s && s.error && s.error.tag) || (s && s.tag) || null;
    const guidance = tag && EXA_STATUS_GUIDANCE[tag] ? EXA_STATUS_GUIDANCE[tag] : undefined;
    return {
      ...s,
      ...(guidance ? { guidance } : {})
    };
  });
}

export async function runExaContents(input, env, fetchImpl = fetch, { apiKey = null, billingSource = "platform" } = {}) {
  const { urls, options } = buildExaContentsRequest(input);
  const exa = createExaClient(env, fetchImpl, apiKey);
  const raw = await exa.getContents(urls, options);
  const statuses = annotateExaStatuses(raw && raw.statuses);
  const failed = statuses.filter((s) => s && s.status && s.status !== "success");
  const verifiedLiveUrls =
    options.maxAgeHours === 0
      ? statuses.filter((s) => s && s.status === "success" && s.source === "crawled").map((s) => s.id)
      : undefined;

  return {
    ok: true,
    provider: "exa",
    billing_source: billingSource,
    requestId: (raw && raw.requestId) || null,
    results: Array.isArray(raw && raw.results) ? raw.results : [],
    statuses,
    failedCount: failed.length,
    ...(verifiedLiveUrls !== undefined ? { verifiedLiveUrls } : {}),
    ...(raw && raw.costDollars !== undefined ? { costDollars: raw.costDollars } : {})
  };
}

/**
 * Build canonical Exa Agent API (/agent/runs) request.
 * Always sets `effort` explicitly; enforces budget rules per references/agent.md.
 */
export function buildExaAgentRunRequest(input) {
  if (!isPlainObject(input)) {
    throw new ExaValidationError("JSON body must be an object");
  }
  const query = typeof input.query === "string" ? input.query.trim() : "";
  if (!query || query.length > 8000) {
    throw new ExaValidationError("query is required (1..8000 chars)");
  }

  const effort = input.effort !== undefined ? String(input.effort).trim() : "auto";
  if (!EXA_AGENT_EFFORTS.has(effort)) {
    throw new ExaValidationError(
      `effort must be one of: ${[...EXA_AGENT_EFFORTS].join(", ")}`
    );
  }

  const params = { query, effort };

  const outputSchema = input.outputSchema !== undefined ? input.outputSchema : input.output_schema;
  if (outputSchema !== undefined) {
    if (!isPlainObject(outputSchema)) {
      throw new ExaValidationError("outputSchema must be a JSON Schema object");
    }
    params.outputSchema = outputSchema;
  }

  const previousRunId = input.previousRunId !== undefined ? input.previousRunId : input.previous_run_id;
  if (previousRunId !== undefined && previousRunId !== null && previousRunId !== "") {
    const pid = String(previousRunId).trim();
    if (!EXA_RUN_ID_RE.test(pid)) {
      throw new ExaValidationError("previousRunId must be a valid completed agent_run_* ID");
    }
    params.previousRunId = pid;
  }

  if (isPlainObject(input.input)) {
    params.input = input.input;
  }

  if (Array.isArray(input.dataSources) && input.dataSources.length) {
    params.dataSources = input.dataSources;
  }

  const rawBudget = isPlainObject(input.budget) ? { ...input.budget } : {};
  if (input.maxCostDollars !== undefined && rawBudget.maxCostDollars === undefined) {
    rawBudget.maxCostDollars = input.maxCostDollars;
  }
  if (input.max_cost_dollars !== undefined && rawBudget.maxCostDollars === undefined) {
    rawBudget.maxCostDollars = input.max_cost_dollars;
  }
  if (input.maxDurationSeconds !== undefined && rawBudget.maxDurationSeconds === undefined) {
    rawBudget.maxDurationSeconds = input.maxDurationSeconds;
  }

  if (rawBudget.maxCostDollars !== undefined || rawBudget.maxDurationSeconds !== undefined) {
    const budget = {};
    if (rawBudget.maxCostDollars !== undefined) {
      if (effort !== "auto" && effort !== "ultra") {
        throw new ExaValidationError(
          "budget.maxCostDollars is only accepted when effort is 'auto' or 'ultra' (fixed efforts reject budget)."
        );
      }
      const cost = Number(rawBudget.maxCostDollars);
      if (!Number.isFinite(cost) || cost < 1 || cost > 100) {
        throw new ExaValidationError("budget.maxCostDollars must be between 1 and 100");
      }
      budget.maxCostDollars = cost;
    }
    if (rawBudget.maxDurationSeconds !== undefined) {
      if (effort !== "ultra") {
        throw new ExaValidationError(
          "budget.maxDurationSeconds is only accepted when effort is 'ultra'."
        );
      }
      const sec = Number(rawBudget.maxDurationSeconds);
      if (!Number.isInteger(sec) || sec < 300 || sec > 10800) {
        throw new ExaValidationError("budget.maxDurationSeconds must be an integer between 300 and 10800");
      }
      budget.maxDurationSeconds = sec;
    }
    params.budget = budget;
  }

  return params;
}

export function formatExaAgentRun(run, billingSource = "platform") {
  const status = String((run && run.status) || "unknown");
  const isTerminal = EXA_TERMINAL_STATUSES.has(status);
  const completed = status === "completed";
  const id = (run && run.id) || null;
  const out = {
    ok: status !== "failed" && status !== "cancelled",
    provider: "exa",
    billing_source: billingSource,
    surface: "agent",
    id,
    status,
    terminal: isTerminal,
    effort: (run && run.effort) || null,
    stopReason: (run && run.stopReason) || null,
    costDollars: (run && run.costDollars) !== undefined ? run.costDollars : null,
    createdAt: (run && run.createdAt) || null,
    updatedAt: (run && run.updatedAt) || null,
    poll_url: id ? `/api/exa/research/${encodeURIComponent(id)}` : null,
    events_url: id ? `/api/exa/research/${encodeURIComponent(id)}/events` : null
  };

  if (completed && run && run.output) {
    out.output = {
      text: run.output.text !== undefined ? run.output.text : null,
      structured: run.output.structured !== undefined ? run.output.structured : null,
      grounding: Array.isArray(run.output.grounding) ? run.output.grounding : []
    };
  } else if (status === "failed" || status === "cancelled") {
    out.error = (run && run.error) || `Exa Agent run ended with status: ${status}`;
  }
  return out;
}

function validateRunId(runId) {
  const id = String(runId || "").trim();
  if (!EXA_RUN_ID_RE.test(id)) {
    throw new ExaValidationError("runId must be a valid Exa agent_run_* identifier");
  }
  return id;
}

export async function startExaAgentRun(input, env, fetchImpl = fetch, { apiKey = null, billingSource = "platform" } = {}) {
  const params = buildExaAgentRunRequest(input);
  const exa = createExaClient(env, fetchImpl, apiKey);
  let run = await exa.agent.runs.create(params);

  const wantWait = input.wait === true;
  if (wantWait && run && run.id && !EXA_TERMINAL_STATUSES.has(run.status)) {
    const waitTimeoutMs = Math.min(25000, Math.max(2000, Number(input.waitTimeoutMs || 20000) || 20000));
    const pollInterval = Math.min(5000, Math.max(1000, Number(input.pollIntervalMs || 2000) || 2000));
    const deadline = Date.now() + waitTimeoutMs;
    while (Date.now() < deadline && !EXA_TERMINAL_STATUSES.has(run.status)) {
      await new Promise((r) => setTimeout(r, Math.min(pollInterval, Math.max(250, deadline - Date.now()))));
      run = await exa.agent.runs.get(run.id);
    }
  }

  return formatExaAgentRun(run, billingSource);
}

export async function getExaAgentRun(runId, env, fetchImpl = fetch, { apiKey = null, billingSource = "platform" } = {}) {
  const id = validateRunId(runId);
  const exa = createExaClient(env, fetchImpl, apiKey);
  const run = await exa.agent.runs.get(id);
  return formatExaAgentRun(run, billingSource);
}

export async function cancelExaAgentRun(runId, env, fetchImpl = fetch, { apiKey = null, billingSource = "platform" } = {}) {
  const id = validateRunId(runId);
  const exa = createExaClient(env, fetchImpl, apiKey);
  const run = await exa.agent.runs.cancel(id);
  return formatExaAgentRun(run, billingSource);
}

export async function listExaAgentRunEvents(runId, { cursor, limit = 100 } = {}, env, fetchImpl = fetch, { apiKey = null } = {}) {
  const id = validateRunId(runId);
  const exa = createExaClient(env, fetchImpl, apiKey);
  const opts = { limit: Math.min(100, Math.max(1, Number(limit) || 100)) };
  if (typeof cursor === "string" && cursor.trim()) opts.cursor = cursor.trim();
  return await exa.agent.runs.events.list(id, opts);
}

/**
 * Edge search helper for worker.js `edgeWebSearchFallback` and `provider: "exa"` fast path.
 * Uses canonical Exa /search (`type: "auto"`, `contents: { highlights: true }`, plus optional `objective`).
 */
export async function exaEdgeSearch(
  query,
  { objective, type = "auto", limit = null, apiKey = null, billingSource = "platform" } = {},
  env,
  fetchImpl = fetch
) {
  if (!apiKey && !hasExaKey(env)) return null;
  const req = {
    query: String(query || "").trim().slice(0, 512),
    type: EXA_SEARCH_TYPES.has(type) ? type : "auto",
    contents: { highlights: true }
  };
  if (typeof objective === "string" && objective.trim()) {
    req.objective = objective.trim().slice(0, 4096);
  }
  if (Number.isInteger(limit) && limit >= 1 && limit <= 100) {
    req.numResults = limit;
  }
  return await runExaSearch(req, env, fetchImpl, { apiKey, billingSource });
}

/**
 * Edge LLM answer synthesis via Exa POST /answer (ZDR-compatible).
 * Returns a clean synthesized answer plus structured source citations.
 */
export async function exaEdgeAnswer(
  query,
  { systemPrompt = "", apiKey = null, billingSource = "platform" } = {},
  env,
  fetchImpl = fetch
) {
  const key = apiKey
    ? validateExaApiKey(apiKey)
    : hasExaKey(env)
      ? env.EXA_API_KEY.trim()
      : "";
  if (!key) return null;
  const q = String(query || "").trim().slice(0, 512);
  if (!q) return null;
  const body = {
    query: q,
    text: true,
    systemPrompt:
      (typeof systemPrompt === "string" && systemPrompt.trim()) ||
      "Write a clear, concise, helpful answer in plain prose. Cite facts naturally and never output raw markdown headings (##) or table pipes (| --- |)."
  };
  const r = await fetchImpl("https://api.exa.ai/answer", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "x-api-key": key
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12e3)
  });
  if (!r.ok) return null;
  const data = await r.json();
  const answer = typeof (data && data.answer) === "string" ? data.answer.trim() : "";
  if (!answer) return null;
  const rawCites = Array.isArray(data && data.citations) ? data.citations : [];
  const results = rawCites
    .filter((c) => c && (c.url || c.id))
    .slice(0, 8)
    .map((c, idx) => ({
      title: String(c.title || c.url || `Source ${idx + 1}`).slice(0, 200),
      url: String(c.url || c.id || ""),
      snippet: String(c.text || c.snippet || "").slice(0, 420),
      source: "exa_answer",
      score: Math.max(0.3, 0.96 - idx * 0.05),
      metadata: { type: "web_result", provider: "exa_answer" }
    }));
  return {
    answer,
    citations: results.map((x) => x.url).filter(Boolean),
    results,
    billing_source: billingSource,
    engine: "exa-answer"
  };
}

// ── HTTP Route Handler for /api/exa/* ────────────────────────────────────────
async function authorizeExaRoute(req, env, url, { requireComputeAuth, sessionUser, tokenUser }) {
  // Programmatic Bearer PAT / AitherIdentity Bearer works without browser Origin headers.
  const hasBearer = Boolean((req.headers.get("authorization") || "").trim());
  if (hasBearer) {
    const user = await tokenUser(req, env);
    if (!user) return { error: { status: 401, code: "invalid_token", message: "Invalid or expired Bearer token" } };
    return { user };
  }
  // Browser requests require same-origin + signed-in session.
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (req.method !== "GET" && req.method !== "HEAD") {
    if (origin && origin !== url.origin) {
      return { error: { status: 403, code: "bad_origin", message: "Cross-site Exa requests are refused" } };
    }
    if (!origin && site && site !== "same-origin") {
      return { error: { status: 403, code: "bad_origin", message: "Cross-site Exa requests are refused" } };
    }
  }
  const authErr = await requireComputeAuth(req, env, "Exa Web Search & Deep Research");
  if (authErr) return { response: authErr };
  const user = await sessionUser(req, env);
  return { user };
}

export async function handleExaRoute(req, env, ctx, url, deps) {
  const {
    json,
    errorResponse,
    readJson,
    requireComputeAuth,
    sessionUser,
    tokenUser,
    rateLimit,
    clientIp,
    indexIntoEdgeWorldModel,
    fetchImpl = fetch
  } = deps;
  const p = url.pathname.replace(/\/+$/, "");
  const m = req.method;

  if (p === "/api/exa/status") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    return json({
      ok: true,
      configured: hasExaKey(env),
      provider: "exa",
      sdk: "exa-js",
      zdr_surfaces: ["/search", "/contents", "/answer", "/agent"],
      byok: {
        supported: true,
        header: "X-Exa-Api-Key",
        user_vault_endpoint: "/api/exa/byok",
        mcp_header_supported: true,
        encryption: "AES-256-GCM (per-user AAD)",
        cache_isolation: true
      },
      llm_system_prompt_guidance: EXA_LLM_SYSTEM_PROMPT_GUIDANCE,
      endpoints: {
        status: "/api/exa/status",
        byok: "/api/exa/byok",
        search: "/api/exa/search",
        contents: "/api/exa/contents",
        research_create: "/api/exa/research",
        research_get: "/api/exa/research/{runId}",
        research_events: "/api/exa/research/{runId}/events",
        research_cancel: "/api/exa/research/{runId}/cancel"
      },
      mcp_tools: EXA_MCP_TOOLS.map((t) => t.name)
    }, 200, { "cache-control": "public, max-age=60" });
  }

  if (!p.startsWith("/api/exa/")) return null;

  const auth = await authorizeExaRoute(req, env, url, { requireComputeAuth, sessionUser, tokenUser });
  if (auth.response) return auth.response;
  if (auth.error) return errorResponse(auth.error.status, auth.error.code, auth.error.message);

  if (rateLimit && env && env.RL_WRITE) {
    await rateLimit(env.RL_WRITE, `exa:${(auth.user && auth.user.id) || (clientIp ? clientIp(req) : "anon")}`);
  }

  try {
    // ── Per-user encrypted Exa BYOK vault management ───────────────────────
    if (p === "/api/exa/byok") {
      const uid = auth.user && auth.user.id ? String(auth.user.id) : "";
      if (!uid) return errorResponse(401, "auth_required", "Sign in to manage your Exa BYOK key.");

      if (m === "GET") {
        const meta = await getUserExaByokMeta(env, uid);
        const headerPresent = Boolean(req.headers.get(EXA_BYOK_HEADER));
        return json({
          ok: true,
          configured: Boolean(meta && meta.configured),
          key_hint: (meta && meta.key_hint) || null,
          updated_at: (meta && meta.updated_at) || null,
          header_override_present: headerPresent,
          active_source: headerPresent
            ? "byok_header"
            : meta && meta.configured
              ? "byok_user"
              : hasExaKey(env)
                ? "platform"
                : "none",
          header: "X-Exa-Api-Key"
        }, 200, { "cache-control": "no-store" });
      }

      if (m === "PUT" || m === "POST") {
        const body = await readJson(req);
        const apiKey = validateExaApiKey(body && (body.api_key || body.apiKey));
        let verified = false;
        if (body && body.verify === true) {
          const testExa = createExaClient(env, fetchImpl, apiKey);
          await testExa.search("exa", { type: "lite", numResults: 1, contents: false });
          verified = true;
        }
        const saved = await saveUserExaByokKey(env, uid, apiKey);
        return json({
          ok: true,
          ...saved,
          verified,
          billing_source: "byok_user"
        }, 200, { "cache-control": "no-store" });
      }

      if (m === "DELETE") {
        await deleteUserExaByokKey(env, uid);
        return json({
          ok: true,
          configured: false,
          active_source: hasExaKey(env) ? "platform" : "none"
        }, 200, { "cache-control": "no-store" });
      }

      return errorResponse(405, "method_not_allowed", "Use GET, PUT, or DELETE");
    }

    const creds = await resolveExaCredentials({ req, env, user: auth.user });

    if (p === "/api/exa/search") {
      if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
      const body = await readJson(req);
      const result = await runExaSearch(body, env, fetchImpl, creds);
      // Never write caller BYOK queries into shared public WorldModel cache.
      if (!creds.isByok && indexIntoEdgeWorldModel && result.results.length) {
        const idxTask = indexIntoEdgeWorldModel(env, "search", result.query, result);
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(idxTask);
        else await idxTask;
      }
      return json(result, 200, { "cache-control": "no-store" });
    }

    if (p === "/api/exa/contents") {
      if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
      const body = await readJson(req);
      const result = await runExaContents(body, env, fetchImpl, creds);
      return json(result, 200, { "cache-control": "no-store" });
    }

    if (p === "/api/exa/research") {
      if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
      const body = await readJson(req);
      const result = await startExaAgentRun(body, env, fetchImpl, creds);
      if (
        !creds.isByok &&
        indexIntoEdgeWorldModel &&
        result.status === "completed" &&
        result.output &&
        (result.output.text || result.output.structured)
      ) {
        const wmPayload = {
          answer: result.output.text || JSON.stringify(result.output.structured || {}),
          sources: (result.output.grounding || []).flatMap((g) =>
            Array.isArray(g && g.citations)
              ? g.citations.map((c) => ({ title: c.title || c.url, url: c.url, snippet: g.field || "" }))
              : []
          )
        };
        const idxTask = indexIntoEdgeWorldModel(env, "research", body.query, wmPayload);
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(idxTask);
        else await idxTask;
      }
      return json(result, result.terminal ? 200 : 202, { "cache-control": "no-store" });
    }

    const decodeRunIdParam = (raw) => {
      try {
        return decodeURIComponent(raw);
      } catch {
        throw new ExaValidationError("Malformed URL encoding in research run ID", "invalid_run_id", 400);
      }
    };

    const eventsMatch = /^\/api\/exa\/research\/([^/]+)\/events$/.exec(p);
    if (eventsMatch) {
      if (m !== "GET") return errorResponse(405, "method_not_allowed", "Use GET");
      const runId = validateRunId(decodeRunIdParam(eventsMatch[1]));
      const accept = (req.headers.get("accept") || "").toLowerCase();
      if (accept.includes("text/event-stream")) {
        const headers = {
          accept: "text/event-stream",
          "x-api-key": creds.apiKey
        };
        const lastEventId = req.headers.get("last-event-id");
        if (lastEventId) headers["last-event-id"] = lastEventId;
        const upstream = await fetchImpl(`https://api.exa.ai/agent/runs/${encodeURIComponent(runId)}/events`, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(60000)
        });
        if (!upstream || !upstream.ok) {
          let errMsg = `Exa research stream failed (HTTP ${upstream ? upstream.status : 502})`;
          if (upstream && upstream.body) {
            try {
              const txt = await upstream.text();
              const parsed = JSON.parse(txt);
              if (parsed && typeof parsed.error === "string") errMsg = parsed.error.slice(0, 240);
              else if (parsed && parsed.error && typeof parsed.error.message === "string") errMsg = parsed.error.message.slice(0, 240);
            } catch {
              try { await upstream.body.cancel(); } catch {}
            }
          }
          const st = upstream && upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
          return errorResponse(st, "exa_api_error", errMsg);
        }
        return new Response(upstream.body, {
          status: upstream.status,
          headers: {
            "content-type": upstream.headers.get("content-type") || "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-store, no-transform",
            "x-accel-buffering": "no"
          }
        });
      }
      const cursor = url.searchParams.get("cursor") || undefined;
      const limit = Number(url.searchParams.get("limit") || 100);
      const events = await listExaAgentRunEvents(runId, { cursor, limit }, env, fetchImpl, creds);
      return json({ ok: true, provider: "exa", billing_source: creds.billingSource, runId, ...events }, 200, { "cache-control": "no-store" });
    }

    const cancelMatch = /^\/api\/exa\/research\/([^/]+)\/cancel$/.exec(p);
    if (cancelMatch) {
      if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
      const runId = decodeRunIdParam(cancelMatch[1]);
      const result = await cancelExaAgentRun(runId, env, fetchImpl, creds);
      return json(result, 200, { "cache-control": "no-store" });
    }

    const getMatch = /^\/api\/exa\/research\/([^/]+)$/.exec(p);
    if (getMatch) {
      if (m !== "GET") return errorResponse(405, "method_not_allowed", "Use GET");
      const runId = decodeRunIdParam(getMatch[1]);
      const result = await getExaAgentRun(runId, env, fetchImpl, creds);
      return json(result, 200, { "cache-control": "no-store" });
    }

    return errorResponse(404, "not_found", "Unknown /api/exa endpoint");
  } catch (err) {
    if (err instanceof ExaValidationError) {
      return errorResponse(err.status, err.code, err.message);
    }
    const status = Number((err && err.statusCode) || (err && err.status) || 502);
    const safeStatus = status >= 400 && status < 600 ? status : 502;
    return errorResponse(safeStatus, "exa_api_error", (err && err.message) || "Exa API request failed");
  }
}

// ── MCP Tools (exposed via POST https://www.openaw.org/mcp) ──────────────────
const exaRo = { readOnlyHint: true, openWorldHint: true };

export const EXA_MCP_TOOLS = [
  {
    name: "web_search",
    title: "Agentic web search (Exa)",
    description:
      "Search the live web using Exa and return the most relevant URLs and highlights. Use for fresh information beyond the model's training data. Supports BYOK via the X-Exa-Api-Key HTTP header or your saved /api/exa/byok vault key.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Natural language search query. Describe the ideal page rather than listing keywords."
        },
        objective: {
          type: "string",
          description: SEARCH_OBJECTIVE_TOOL_DESCRIPTION
        }
      },
      required: ["query", "objective"],
      additionalProperties: false
    },
    annotations: exaRo
  },
  {
    name: "get_web_contents",
    title: "Extract full page contents from URLs (Exa)",
    description:
      "Read the full contents of web pages you already have URLs for, such as pages returned by web_search or mentioned by the user. Always returns both extracted results and per-URL statuses (including failure guidance).",
    inputSchema: {
      type: "object",
      properties: {
        urls: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 25,
          description: "Absolute http(s) URLs of the pages to read."
        },
        max_age_hours: {
          type: "integer",
          minimum: -1,
          description:
            "Optional crawl freshness cap in hours. Omit for default cache+crawl; pass 0 only when the page must be live-crawled; -1 for cache only."
        }
      },
      required: ["urls"],
      additionalProperties: false
    },
    annotations: exaRo
  },
  {
    name: "deep_research_start",
    title: "Start async multi-step Deep Research (Exa Agent API)",
    description:
      "Launch an asynchronous multi-step Exa Agent deep research run for complex synthesis, list-building, or structured entity research with citations (output.grounding). Poll deep_research_status until terminal status (completed, failed, or cancelled) before reading output.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Natural-language deep research or list-building task."
        },
        effort: {
          type: "string",
          enum: ["minimal", "low", "medium", "high", "xhigh", "auto", "ultra"],
          default: "auto",
          description: "Explicit Exa Agent effort level (defaults to 'auto')."
        },
        output_schema: {
          type: "object",
          description: "Optional JSON Schema for validated output.structured (bound arrays with maxItems)."
        },
        previous_run_id: {
          type: "string",
          description: "Optional completed agent_run_* ID to ask a follow-up question over prior research."
        },
        max_cost_dollars: {
          type: "number",
          minimum: 1,
          maximum: 100,
          description: "Optional spend ceiling in USD (1-100). Accepted only when effort is 'auto' or 'ultra'."
        },
        wait: {
          type: "boolean",
          default: false,
          description: "If true, wait up to 20s for quick runs before returning the run ID and status."
        }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: exaRo
  },
  {
    name: "deep_research_status",
    title: "Check Exa Deep Research run status & grounded output",
    description:
      "Inspect an Exa Agent deep research run (agent_run_*). Returns output.text, output.structured, and output.grounding citations only when status is 'completed'; surfaces errors when 'failed' or 'cancelled'.",
    inputSchema: {
      type: "object",
      properties: {
        run_id: {
          type: "string",
          description: "Exa Agent run ID (agent_run_*)."
        },
        include_events: {
          type: "boolean",
          default: false,
          description: "If true, include recent run events alongside status."
        }
      },
      required: ["run_id"],
      additionalProperties: false
    },
    annotations: exaRo
  }
];

export async function handleExaMcpTool(
  name,
  args,
  { env, ctx, user = null, exaByokKey = null, ToolError, indexIntoEdgeWorldModel, fetchImpl = fetch }
) {
  if (
    name !== "web_search" &&
    name !== "get_web_contents" &&
    name !== "deep_research_start" &&
    name !== "deep_research_status"
  ) {
    return null;
  }
  try {
    const creds = await resolveExaCredentials({ env, user, exaByokKey });

    if (name === "web_search") {
      if (!args || typeof args.query !== "string" || !args.query.trim()) {
        throw new ToolError("query is required");
      }
      if (typeof args.objective !== "string" || !args.objective.trim()) {
        throw new ToolError("objective is required alongside query");
      }
      const res = await runExaSearch(
        {
          query: args.query,
          objective: args.objective,
          type: "auto",
          contents: { highlights: true }
        },
        env,
        fetchImpl,
        creds
      );
      if (!creds.isByok && indexIntoEdgeWorldModel && res.results.length) {
        const t = indexIntoEdgeWorldModel(env, "search", res.query, res);
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(t);
        else await t;
      }
      return res;
    }

    if (name === "get_web_contents") {
      const payload = {
        urls: args && args.urls,
        text: true
      };
      if (args && args.max_age_hours !== undefined) {
        payload.maxAgeHours = args.max_age_hours;
      }
      return await runExaContents(payload, env, fetchImpl, creds);
    }

    if (name === "deep_research_start") {
      return await startExaAgentRun(
        {
          query: args && args.query,
          effort: (args && args.effort) || "auto",
          outputSchema: args && args.output_schema,
          previousRunId: args && args.previous_run_id,
          maxCostDollars: args && args.max_cost_dollars,
          wait: Boolean(args && args.wait)
        },
        env,
        fetchImpl,
        creds
      );
    }

    if (name === "deep_research_status") {
      const statusObj = await getExaAgentRun(args && args.run_id, env, fetchImpl, creds);
      if (args && args.include_events === true) {
        const events = await listExaAgentRunEvents(args.run_id, { limit: 50 }, env, fetchImpl, creds);
        return { ...statusObj, events };
      }
      return statusObj;
    }
  } catch (err) {
    if (err instanceof ToolError) throw err;
    throw new ToolError((err && err.message) || "Exa tool call failed");
  }
  return null;
}

export const EXA_OPENAPI_PATHS = {
  "/api/exa/status": {
    get: {
      summary: "Inspect Exa API integration status, BYOK support, ZDR surfaces, MCP tools, and canonical LLM system prompt guidance",
      security: []
    }
  },
  "/api/exa/byok": {
    get: {
      summary: "Check your saved encrypted Exa BYOK key status (masked hint only; never returns raw secret)"
    },
    put: {
      summary: "Save or rotate your personal Exa BYOK API key (encrypted at rest with per-user AES-256-GCM; optional live verify)"
    },
    delete: {
      summary: "Delete your saved Exa BYOK API key"
    }
  },
  "/api/exa/search": {
    post: {
      summary: "Agentic semantic web search via Exa POST /search (supports X-Exa-Api-Key BYOK header or saved /api/exa/byok key)"
    }
  },
  "/api/exa/contents": {
    post: {
      summary: "Known-URL content extraction via Exa POST /contents with full per-URL statuses and freshness controls (supports BYOK)"
    }
  },
  "/api/exa/research": {
    post: {
      summary: "Start an asynchronous multi-step Deep Research run via Exa Agent API (POST /agent/runs; supports BYOK)"
    }
  },
  "/api/exa/research/{runId}": {
    get: {
      summary: "Poll an Exa Agent Deep Research run and retrieve grounded output (text, structured, grounding) upon completion"
    }
  },
  "/api/exa/research/{runId}/events": {
    get: {
      summary: "Stream (Accept: text/event-stream) or paginate events for an Exa Agent Deep Research run"
    }
  },
  "/api/exa/research/{runId}/cancel": {
    post: {
      summary: "Cancel an active Exa Agent Deep Research run"
    }
  }
};

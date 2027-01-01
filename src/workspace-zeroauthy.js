// src/workspace-zeroauthy.js — ZeroAuthy OIDC Discovery, PKCE Auth Flow & Group/Role-to-Space RBAC Sync
// Zero external dependencies; strict https:// validation, private-Space ACL isolation,
// lead/owner guards, banned-member protection, and non-downgrading owner preservation.

export const DEFAULT_ZEROAUTHY_ISSUER = "https://zeroauthy.aitherium.com";
export const OIDC_DISCOVERY_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const VALID_SPACE_ROLES = Object.freeze(["member", "contributor", "lead", "owner"]);

const ROLE_RANK = Object.freeze({
  member: 1,
  contributor: 2,
  lead: 3,
  owner: 4
});

const MAX_ROLE_MAP_ENTRIES = 64;
const STATE_PREFIX = "za";
const ROLE_CLAIM_RE = /^[a-zA-Z0-9_.,:/-]{1,120}$/;

const zeroAuthyTablesReady = new WeakSet();
const oidcDiscoveryCache = new Map();

export function clearOidcDiscoveryCache() {
  oidcDiscoveryCache.clear();
}

export function normalizeHttpsUrl(raw, label = "URL") {
  const s = String(raw || "").trim();
  if (!s || s.length > 512 || /[\s\r\n\0]/.test(s)) {
    throw new Error(`Invalid ${label}: must be a valid https:// URL`);
  }
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new Error(`Invalid ${label}: must be a valid https:// URL`);
  }
  if (u.protocol !== "https:") {
    throw new Error(`Invalid ${label}: must use https://`);
  }
  if (u.username || u.password) {
    throw new Error(`Invalid ${label}: credentials are not allowed in URL`);
  }
  if (!u.hostname) {
    throw new Error(`Invalid ${label}: missing hostname`);
  }
  return u.toString().replace(/\/+$/, "");
}

function defaultIssuer(env) {
  const raw = (env && env.ZEROAUTHY_OIDC_ISSUER) ? String(env.ZEROAUTHY_OIDC_ISSUER).trim() : DEFAULT_ZEROAUTHY_ISSUER;
  return raw.replace(/\/+$/, "") || DEFAULT_ZEROAUTHY_ISSUER;
}

function zeroAuthyClientId(env) {
  return String((env && env.ZEROAUTHY_OIDC_CLIENT_ID) || "").trim();
}

function isZeroAuthyEnabled(env) {
  const flag = String((env && env.ZEROAUTHY_OIDC_ENABLED) ?? "1").trim().toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off" || flag === "no") return false;
  return Boolean(zeroAuthyClientId(env));
}

// --- Built-in DB helpers (used when minimal deps are passed) ---

async function dbAll(env, deps, sql, ...params) {
  if (deps && typeof deps.all === "function") return deps.all(env, sql, ...params);
  const res = await env.DB.prepare(sql).bind(...params).all();
  return (res && Array.isArray(res.results)) ? res.results : [];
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

function isoNow(deps) {
  return (deps && typeof deps.nowIso === "function") ? deps.nowIso() : new Date().toISOString();
}

// --- Built-in Web Crypto fallbacks for standalone PKCE ---

function fallbackRandomToken(bytes = 32) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return fallbackB64url(arr);
}

async function fallbackSha256(str) {
  const data = new TextEncoder().encode(String(str));
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

function fallbackB64url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fallbackSafeEqual(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length || sa.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function decodeJwtPayloadUnsafe(jwt) {
  if (typeof jwt !== "string") return null;
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const jsonStr = atob(padded);
    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// --- Table bootstrap ---

export async function ensureZeroAuthyTables(env) {
  if (!env || !env.DB || zeroAuthyTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS project_oidc_bindings (
      project_id TEXT PRIMARY KEY,
      issuer TEXT NOT NULL,
      client_id TEXT NOT NULL DEFAULT '',
      role_claim TEXT NOT NULL DEFAULT 'groups',
      role_map_json TEXT NOT NULL DEFAULT '{}',
      auto_provision INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_project_oidc_bindings_enabled ON project_oidc_bindings(enabled, issuer)`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  zeroAuthyTablesReady.add(env.DB);
}

// --- OIDC Discovery (5-minute TTL, strict https:// URL validation) ---

export async function discoverOidcProvider(issuer, fetchFn = fetch, options = {}) {
  const normalizedIssuer = normalizeHttpsUrl(issuer, "OIDC issuer");
  const ttlMs = Number.isFinite(Number(options.ttlMs)) ? Math.max(0, Number(options.ttlMs)) : OIDC_DISCOVERY_TTL_MS;
  const nowMs = typeof options.nowFn === "function" ? Number(options.nowFn()) : Date.now();
  const forceRefresh = Boolean(options.forceRefresh);

  if (!forceRefresh && ttlMs > 0) {
    const cached = oidcDiscoveryCache.get(normalizedIssuer);
    if (cached && nowMs - cached.storedAt < ttlMs) {
      return { ...cached.doc, cached: true };
    }
  }

  const discoveryUrl = `${normalizedIssuer}/.well-known/openid-configuration`;
  const fn = typeof fetchFn === "function" ? fetchFn : fetch;
  const res = await fn(discoveryUrl, {
    method: "GET",
    headers: { accept: "application/json" }
  });
  if (!res || !res.ok) {
    throw new Error(`OIDC discovery failed (${res ? res.status : "network_error"}) for ${normalizedIssuer}`);
  }
  let raw;
  try {
    raw = await res.json();
  } catch {
    throw new Error(`OIDC discovery returned invalid JSON for ${normalizedIssuer}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`OIDC discovery document must be a JSON object for ${normalizedIssuer}`);
  }

  const authorization_endpoint = normalizeHttpsUrl(raw.authorization_endpoint, "authorization_endpoint");
  const token_endpoint = normalizeHttpsUrl(raw.token_endpoint, "token_endpoint");
  const userinfo_endpoint = raw.userinfo_endpoint
    ? normalizeHttpsUrl(raw.userinfo_endpoint, "userinfo_endpoint")
    : null;
  const jwks_uri = raw.jwks_uri ? normalizeHttpsUrl(raw.jwks_uri, "jwks_uri") : null;
  const end_session_endpoint = raw.end_session_endpoint
    ? normalizeHttpsUrl(raw.end_session_endpoint, "end_session_endpoint")
    : null;
  const docIssuer = raw.issuer ? normalizeHttpsUrl(raw.issuer, "discovery issuer") : normalizedIssuer;

  const doc = {
    issuer: docIssuer,
    discovery_url: discoveryUrl,
    authorization_endpoint,
    token_endpoint,
    userinfo_endpoint,
    jwks_uri,
    end_session_endpoint,
    code_challenge_methods_supported: Array.isArray(raw.code_challenge_methods_supported)
      ? raw.code_challenge_methods_supported.map((v) => String(v))
      : [],
    scopes_supported: Array.isArray(raw.scopes_supported)
      ? raw.scopes_supported.map((v) => String(v))
      : [],
    fetched_at: new Date(nowMs).toISOString()
  };

  if (ttlMs > 0) {
    oidcDiscoveryCache.set(normalizedIssuer, { doc, storedAt: nowMs });
  }
  return { ...doc, cached: false };
}

// --- Claim extraction & Group/Role/Tenant -> Space RBAC Sync ---

function getClaimByPath(claims, key) {
  if (!claims || typeof claims !== "object" || !key) return undefined;
  if (Object.prototype.hasOwnProperty.call(claims, key)) return claims[key];
  if (key.includes(".")) {
    let cur = claims;
    for (const seg of key.split(".")) {
      if (!cur || typeof cur !== "object" || !Object.prototype.hasOwnProperty.call(cur, seg)) {
        return undefined;
      }
      cur = cur[seg];
    }
    return cur;
  }
  return undefined;
}

function collectStringValues(val, out) {
  if (val === undefined || val === null) return;
  if (typeof val === "string" || typeof val === "number") {
    const s = String(val).trim();
    if (s) out.add(s);
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectStringValues(item, out);
  }
}

function extractCandidateClaimTokens(claims, roleClaim) {
  const tokens = new Set();
  const rawClaimSpec = String(roleClaim || "groups").trim();
  const keys = rawClaimSpec
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  if (keys.length === 0) keys.push("groups");

  for (const key of keys) {
    collectStringValues(getClaimByPath(claims, key), tokens);
  }

  // Default role_claim ("groups") also considers standard OIDC roles & tenant_id claims
  const isDefaultSpec = keys.length === 1 && (keys[0] === "groups" || keys[0] === "auto" || keys[0] === "*");
  if (isDefaultSpec) {
    collectStringValues(claims.roles, tokens);
    collectStringValues(claims.tenant_id, tokens);
  }

  // Also emit explicit prefixed tokens (group:<v>, role:<v>, tenant:<v>) so admins can disambiguate
  const groups = new Set();
  const roles = new Set();
  const tenants = new Set();
  collectStringValues(claims.groups, groups);
  collectStringValues(claims.roles, roles);
  collectStringValues(claims.tenant_id, tenants);
  for (const g of groups) tokens.add(`group:${g}`);
  for (const r of roles) tokens.add(`role:${r}`);
  for (const t of tenants) tokens.add(`tenant:${t}`);

  return tokens;
}

function resolveMappedRole(roleMap, tokens) {
  if (!roleMap || typeof roleMap !== "object" || Array.isArray(roleMap) || tokens.size === 0) {
    return null;
  }
  const lowerTokens = new Set();
  for (const t of tokens) lowerTokens.add(t.toLowerCase());

  let bestRole = null;
  let bestRank = 0;

  for (const [claimKey, rawRole] of Object.entries(roleMap)) {
    const k = String(claimKey || "").trim();
    const role = String(rawRole || "").trim().toLowerCase();
    const rank = ROLE_RANK[role] || 0;
    if (!k || !rank) continue;

    if (tokens.has(k) || lowerTokens.has(k.toLowerCase())) {
      if (rank > bestRank) {
        bestRank = rank;
        bestRole = role;
      }
    }
  }
  return bestRole;
}

export async function syncOidcClaimsToSpaces(env, deps, { user, claims, issuer } = {}) {
  if (!env || !env.DB || !user || !user.id || user.banned_at || !claims || typeof claims !== "object") {
    return { synced: [], skipped: [] };
  }
  await ensureZeroAuthyTables(env);

  let normalizedClaimIssuer = "";
  const rawIssuer = issuer || claims.iss || "";
  if (rawIssuer) {
    try {
      normalizedClaimIssuer = normalizeHttpsUrl(rawIssuer, "claim issuer");
    } catch {
      return { synced: [], skipped: [{ reason: "invalid_claim_issuer" }] };
    }
  }

  const bindings = await dbAll(
    env,
    deps,
    `SELECT b.project_id, b.issuer, b.client_id, b.role_claim, b.role_map_json,
            b.auto_provision, b.enabled, p.slug AS project_slug
       FROM project_oidc_bindings b
       JOIN projects p ON p.id = b.project_id
      WHERE b.enabled = 1`
  );

  const synced = [];
  const skipped = [];

  for (const b of bindings) {
    let bindingIssuer = "";
    try {
      bindingIssuer = normalizeHttpsUrl(b.issuer, "binding issuer");
    } catch {
      skipped.push({ project_id: b.project_id, project_slug: b.project_slug, reason: "invalid_binding_issuer" });
      continue;
    }

    if (normalizedClaimIssuer && bindingIssuer !== normalizedClaimIssuer) {
      skipped.push({ project_id: b.project_id, project_slug: b.project_slug, reason: "issuer_mismatch" });
      continue;
    }

    let roleMap = {};
    try {
      const parsed = JSON.parse(b.role_map_json || "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        roleMap = parsed;
      }
    } catch {
      roleMap = {};
    }

    const tokens = extractCandidateClaimTokens(claims, b.role_claim);
    const targetRole = resolveMappedRole(roleMap, tokens);
    if (!targetRole) {
      skipped.push({ project_id: b.project_id, project_slug: b.project_slug, reason: "no_claim_match" });
      continue;
    }

    const existing = await dbOne(
      env,
      deps,
      "SELECT project_id, user_id, role, banned_at, verified_via FROM memberships WHERE project_id = ? AND user_id = ?",
      b.project_id,
      user.id
    );

    if (existing) {
      // Security invariant: NEVER unban a banned member
      if (existing.banned_at) {
        skipped.push({
          project_id: b.project_id,
          project_slug: b.project_slug,
          reason: "member_banned",
          role: existing.role
        });
        continue;
      }

      // Security invariant: NEVER downgrade an existing owner (or higher existing role)
      const currentRank = ROLE_RANK[existing.role] || 0;
      const targetRank = ROLE_RANK[targetRole] || 0;
      if (existing.role === "owner" || currentRank >= targetRank) {
        skipped.push({
          project_id: b.project_id,
          project_slug: b.project_slug,
          reason: existing.role === "owner" ? "preserved_owner" : "role_already_sufficient",
          role: existing.role
        });
        continue;
      }

      await dbRun(
        env,
        deps,
        "UPDATE memberships SET role = ?, verified_via = ? WHERE project_id = ? AND user_id = ? AND banned_at IS NULL",
        targetRole,
        "zeroauthy",
        b.project_id,
        user.id
      );

      if (deps && typeof deps.audit === "function") {
        await deps.audit(env, {
          projectId: b.project_id,
          actorId: user.id,
          action: "oidc.membership_sync",
          target: user.id,
          detail: { action: "upgraded", from: existing.role, to: targetRole, issuer: bindingIssuer }
        });
      }

      synced.push({
        project_id: b.project_id,
        project_slug: b.project_slug,
        action: "upgraded",
        previous_role: existing.role,
        role: targetRole
      });
    } else {
      if (!Number(b.auto_provision)) {
        skipped.push({
          project_id: b.project_id,
          project_slug: b.project_slug,
          reason: "auto_provision_disabled"
        });
        continue;
      }

      await dbRun(
        env,
        deps,
        "INSERT OR IGNORE INTO memberships (project_id, user_id, role, verified_via) VALUES (?,?,?,?)",
        b.project_id,
        user.id,
        targetRole,
        "zeroauthy"
      );

      if (deps && typeof deps.audit === "function") {
        await deps.audit(env, {
          projectId: b.project_id,
          actorId: user.id,
          action: "oidc.membership_sync",
          target: user.id,
          detail: { action: "provisioned", role: targetRole, issuer: bindingIssuer }
        });
      }

      synced.push({
        project_id: b.project_id,
        project_slug: b.project_slug,
        action: "provisioned",
        role: targetRole
      });
    }
  }

  return { synced, skipped };
}

// --- ZeroAuthy OIDC PKCE Start & Callback ---

export async function handleZeroAuthyStart(req, env, deps) {
  if (deps.rateLimit && deps.clientIp) {
    await deps.rateLimit(env.RL_AUTH, `auth:${deps.clientIp(req)}`);
  }
  const reqUrl = new URL(req.url);
  let screenHint = reqUrl.searchParams.get("screen_hint") || reqUrl.searchParams.get("mode") || "";

  if (req.method === "POST") {
    if (deps.assertSameOrigin) {
      deps.assertSameOrigin(req, env, { requireHeader: false });
    }
    if (deps.readForm) {
      const form = await deps.readForm(req);
      screenHint = form.get("screen_hint") || form.get("mode") || screenHint;
      const isExplicitSignup = ["signup", "register", "create"].includes(String(screenHint || "").trim().toLowerCase());
      const hasAttestationFields = form.has("age18") || form.has("terms");
      if ((isExplicitSignup || hasAttestationFields) && (form.get("age18") !== "yes" || form.get("terms") !== "yes")) {
        return deps.back("attestation_required");
      }
    }
  }

  if (!isZeroAuthyEnabled(env)) {
    return deps.back("not_configured");
  }
  const clientId = zeroAuthyClientId(env);
  const issuer = defaultIssuer(env);

  let discovery;
  try {
    discovery = await discoverOidcProvider(issuer, deps.fetch || fetch);
  } catch {
    return deps.back("zeroauthy_error");
  }

  const randomToken = deps.randomToken || fallbackRandomToken;
  const sha256 = deps.sha256 || fallbackSha256;
  const b64url = deps.b64url || fallbackB64url;
  const stateCookieName = deps.STATE_COOKIE || "__Host-oaw_oauth";

  const state = randomToken(24);
  const verifier = randomToken(48);
  const challenge = b64url(await sha256(verifier));

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: `${deps.appOrigin(env)}/auth/zeroauthy/callback`,
    scope: String((env && env.ZEROAUTHY_OIDC_SCOPES) || "openid profile email").trim(),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  });

  const normHint = String(screenHint || "").trim().toLowerCase();
  if (normHint === "signup" || normHint === "register" || normHint === "create") {
    params.set("screen_hint", "signup");
  }
  const forceCookieName = deps.FORCE_LOGIN_COOKIE || "__Host-oaw_force_login";
  const reqCookies = deps.parseCookies ? deps.parseCookies(req) : {};
  const explicitPrompt = String(reqUrl.searchParams.get("prompt") || "").trim().toLowerCase();
  if (reqCookies[forceCookieName] === "1" || explicitPrompt === "login" || explicitPrompt === "select_account") {
    params.set("prompt", explicitPrompt === "select_account" ? "select_account" : "login");
  }

  const cookie = deps.setCookie(stateCookieName, `${STATE_PREFIX}.${state}.${verifier}.${Date.now()}`, { maxAge: 600 });
  return deps.redirect(`${discovery.authorization_endpoint}?${params}`, 303, { "set-cookie": cookie });
}

export async function handleZeroAuthyCallback(req, env, url, deps) {
  if (deps.rateLimit && deps.clientIp) {
    await deps.rateLimit(env.RL_AUTH, `auth:${deps.clientIp(req)}`);
  }
  const stateCookieName = deps.STATE_COOKIE || "__Host-oaw_oauth";
  const safeEqual = deps.safeEqual || fallbackSafeEqual;
  const rawCookie = String((deps.parseCookies(req)[stateCookieName]) || "");
  const parts = rawCookie.split(".");
  const clear = { "set-cookie": deps.clearCookie(stateCookieName) };

  if (parts.length !== 4 || parts[0] !== STATE_PREFIX) {
    return deps.back("expired", clear);
  }
  const [, state, verifier, ts] = parts;
  const tsNum = Number(ts);
  if (!state || !verifier || !safeEqual(state, url.searchParams.get("state")) || !Number.isFinite(tsNum) || Date.now() - tsNum > 6e5 || tsNum > Date.now() + 6e4) {
    return deps.back("expired", clear);
  }

  const errCode = url.searchParams.get("error") || "";
  const code = url.searchParams.get("code");
  if (!code) {
    if (errCode === "access_denied") return deps.back("cancelled", clear);
    return deps.back("zeroauthy_error", clear);
  }

  if (!isZeroAuthyEnabled(env)) {
    return deps.back("not_configured", clear);
  }
  const issuer = defaultIssuer(env);
  const clientId = zeroAuthyClientId(env);
  const fetchFn = deps.fetch || fetch;

  let discovery;
  try {
    discovery = await discoverOidcProvider(issuer, fetchFn);
  } catch {
    return deps.back("zeroauthy_error", clear);
  }

  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    redirect_uri: `${deps.appOrigin(env)}/auth/zeroauthy/callback`,
    code_verifier: verifier
  });
  if (env && env.ZEROAUTHY_OIDC_CLIENT_SECRET) {
    tokenBody.set("client_secret", String(env.ZEROAUTHY_OIDC_CLIENT_SECRET).trim());
  }

  const tok = await fetchFn(discovery.token_endpoint, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: tokenBody.toString()
  }).then((r) => (r && r.ok ? r.json() : {})).catch(() => ({}));

  if (!tok || !tok.access_token || !discovery.userinfo_endpoint) {
    return deps.back("zeroauthy_error", clear);
  }

  const info = await fetchFn(discovery.userinfo_endpoint, {
    headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/json" }
  }).then((r) => (r && r.ok ? r.json() : null)).catch(() => null);

  if (!info || !info.sub) {
    return deps.back("zeroauthy_error", clear);
  }

  // Merge non-identity claims (e.g. groups/roles/tenant_id) from id_token if sub matches
  let mergedClaims = { ...info };
  if (tok.id_token) {
    const idClaims = decodeJwtPayloadUnsafe(tok.id_token);
    if (idClaims && String(idClaims.sub || "") === String(info.sub)) {
      mergedClaims = { ...idClaims, ...info };
    }
  }
  if (!mergedClaims.iss) {
    mergedClaims.iss = discovery.issuer;
  }

  const user = await deps.upsertAitheriumUser(env, info);
  if (!user || user.banned_at) {
    return deps.back("suspended", clear);
  }

  await syncOidcClaimsToSpaces(env, deps, {
    user,
    claims: mergedClaims,
    issuer: discovery.issuer
  });

  const headers = new Headers({ location: "/", "cache-control": "no-store" });
  headers.append("set-cookie", clear["set-cookie"]);
  if (deps.clearCookie && deps.FORCE_LOGIN_COOKIE) {
    headers.append("set-cookie", deps.clearCookie(deps.FORCE_LOGIN_COOKIE));
  }
  headers.append("set-cookie", await deps.createSession(env, user.id));
  return new Response(null, { status: 303, headers });
}

// --- Binding Serialization & Validation ---

function serializeBinding(row) {
  let roleMap = {};
  try {
    const parsed = JSON.parse(row.role_map_json || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) roleMap = parsed;
  } catch {
    roleMap = {};
  }
  return {
    project_id: row.project_id,
    issuer: row.issuer,
    client_id: row.client_id || "",
    role_claim: row.role_claim || "groups",
    role_map: roleMap,
    auto_provision: Boolean(Number(row.auto_provision)),
    enabled: Boolean(Number(row.enabled)),
    updated_by: row.updated_by || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

function validateRoleMap(rawMap, fail) {
  if (rawMap === undefined || rawMap === null) return {};
  if (typeof rawMap !== "object" || Array.isArray(rawMap)) {
    fail(400, "invalid_role_map", "role_map must be a JSON object mapping claim values to Space roles");
  }
  const entries = Object.entries(rawMap);
  if (entries.length > MAX_ROLE_MAP_ENTRIES) {
    fail(400, "role_map_too_large", `role_map may have at most ${MAX_ROLE_MAP_ENTRIES} entries`);
  }
  const clean = {};
  for (const [rawKey, rawRole] of entries) {
    const key = String(rawKey || "").trim();
    if (!key || key.length > 120) {
      fail(400, "invalid_role_map_key", "role_map keys must be 1..120 characters");
    }
    const role = String(rawRole || "").trim().toLowerCase();
    if (!ROLE_RANK[role]) {
      fail(400, "invalid_role", `Invalid Space role "${rawRole}". Allowed: ${VALID_SPACE_ROLES.join(", ")}`);
    }
    clean[key] = role;
  }
  return clean;
}

// --- API Routes ---

export function createZeroAuthyRoutes(deps) {
  const {
    json, fail, deny, one, run, nowIso, readJson,
    can, loadProject, membershipOf, audit
  } = deps;
  const denyFn = typeof deny === "function" ? deny : (msg) => fail(403, "forbidden", msg);

  return [
    // ----- Public discovery & enabled status for sign-in UI -----
    ["GET", /^\/api\/integrations\/zeroauthy\/discovery$/, async ({ env, url }) => {
      const issuer = defaultIssuer(env);
      const enabled = isZeroAuthyEnabled(env);
      const payload = {
        ok: true,
        enabled,
        issuer,
        login_url: "/auth/zeroauthy/start",
        callback_path: "/auth/zeroauthy/callback",
        discovery_url: `${issuer}/.well-known/openid-configuration`
      };

      const wantProbe = url && (url.searchParams.get("probe") === "1" || url.searchParams.get("live") === "1");
      if (wantProbe) {
        try {
          const doc = await discoverOidcProvider(issuer, deps.fetch || fetch);
          payload.discovery = {
            issuer: doc.issuer,
            authorization_endpoint: doc.authorization_endpoint,
            token_endpoint: doc.token_endpoint,
            userinfo_endpoint: doc.userinfo_endpoint,
            jwks_uri: doc.jwks_uri,
            code_challenge_methods_supported: doc.code_challenge_methods_supported,
            cached: doc.cached
          };
        } catch (err) {
          payload.discovery_error = String((err && err.message) || "discovery_failed").slice(0, 200);
        }
      }

      return json(payload, 200, { "cache-control": "no-store" });
    }],

    // ----- Read Space ZeroAuthy OIDC binding (lead/owner-only, private-Space ACL) -----
    ["GET", /^\/api\/projects\/([\w-]+)\/integrations\/zeroauthy$/, async ({ env, user }, slug) => {
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user && user.id);
      if (!can("read", { user, membership, project })) {
        fail(404, "not_found", "Project not found");
      }
      if (!user) {
        fail(401, "sign_in_required", "Sign in to view ZeroAuthy integration");
      }
      if (!can("lead", { user, membership, project, env })) {
        denyFn("Only Space leads or owners can view ZeroAuthy OIDC settings");
      }

      await ensureZeroAuthyTables(env);
      const row = await one(env, "SELECT * FROM project_oidc_bindings WHERE project_id = ?", project.id);

      return json({
        project_id: project.id,
        project_slug: project.slug,
        configured: Boolean(row),
        binding: row
          ? serializeBinding(row)
          : {
              project_id: project.id,
              issuer: defaultIssuer(env),
              client_id: "",
              role_claim: "groups",
              role_map: {},
              auto_provision: true,
              enabled: false,
              updated_by: null,
              created_at: null,
              updated_at: null
            }
      }, 200, { "cache-control": "no-store" });
    }],

    // ----- Create / update Space ZeroAuthy OIDC binding (lead/owner-only, private-Space ACL) -----
    ["PUT", /^\/api\/projects\/([\w-]+)\/integrations\/zeroauthy$/, async ({ req, env, user }, slug) => {
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user && user.id);
      if (!can("read", { user, membership, project })) {
        fail(404, "not_found", "Project not found");
      }
      if (!user) {
        fail(401, "sign_in_required", "Sign in to configure ZeroAuthy integration");
      }
      if (!can("lead", { user, membership, project, env })) {
        denyFn("Only Space leads or owners can manage ZeroAuthy OIDC bindings");
      }

      const body = await readJson(req);
      let issuer;
      try {
        issuer = normalizeHttpsUrl(body.issuer || defaultIssuer(env), "issuer");
      } catch (err) {
        fail(400, "invalid_issuer", String((err && err.message) || "issuer must be an https:// URL"));
      }

      const clientId = String(body.client_id ?? "").trim();
      if (clientId.length > 160) {
        fail(400, "invalid_client_id", "client_id must be at most 160 characters");
      }

      const roleClaim = String(body.role_claim || "groups").trim();
      if (!ROLE_CLAIM_RE.test(roleClaim)) {
        fail(400, "invalid_role_claim", "role_claim must be 1..120 safe characters (letters, digits, _, ., :, /, -, ,)");
      }

      const roleMap = validateRoleMap(body.role_map, fail);

      // Privilege-escalation guard: only a Space owner (or site admin) may map claims to "owner"
      if (Object.values(roleMap).includes("owner") && !can("owner", { user, membership, project, env })) {
        denyFn("Only a Space owner can map an OIDC claim to the owner role");
      }

      const autoProvision = body.auto_provision === undefined ? 1 : (body.auto_provision ? 1 : 0);
      const enabled = body.enabled === undefined ? 1 : (body.enabled ? 1 : 0);

      await ensureZeroAuthyTables(env);
      const now = isoNow({ nowIso });
      const existing = await one(env, "SELECT created_at FROM project_oidc_bindings WHERE project_id = ?", project.id);
      const createdAt = (existing && existing.created_at) || now;

      await run(
        env,
        `INSERT INTO project_oidc_bindings
           (project_id, issuer, client_id, role_claim, role_map_json, auto_provision, enabled, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           issuer = excluded.issuer,
           client_id = excluded.client_id,
           role_claim = excluded.role_claim,
           role_map_json = excluded.role_map_json,
           auto_provision = excluded.auto_provision,
           enabled = excluded.enabled,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        issuer,
        clientId,
        roleClaim,
        JSON.stringify(roleMap),
        autoProvision,
        enabled,
        user.id,
        createdAt,
        now
      );

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "project.oidc_binding.updated",
          target: project.id,
          detail: {
            issuer,
            role_claim: roleClaim,
            mapped_claims_count: Object.keys(roleMap).length,
            auto_provision: Boolean(autoProvision),
            enabled: Boolean(enabled)
          }
        });
      }

      const row = await one(env, "SELECT * FROM project_oidc_bindings WHERE project_id = ?", project.id);
      return json({
        ok: true,
        project_id: project.id,
        project_slug: project.slug,
        binding: serializeBinding(row)
      }, 200, { "cache-control": "no-store" });
    }]
  ];
}

export const ZEROAUTHY_OPENAPI_PATHS = {
  "/api/integrations/zeroauthy/discovery": {
    get: {
      summary: "Get ZeroAuthy OIDC issuer and enabled status (optional ?probe=1 for live discovery metadata)"
    }
  },
  "/api/projects/{slug}/integrations/zeroauthy": {
    get: {
      summary: "Get a Space's ZeroAuthy OIDC group/role binding (lead/owner only)",
      security: [{ bearerAuth: [] }]
    },
    put: {
      summary: "Configure a Space's ZeroAuthy OIDC group/role RBAC binding (lead/owner only)",
      security: [{ bearerAuth: [] }]
    }
  },
  "/auth/zeroauthy/start": {
    get: { summary: "Initiate ZeroAuthy OIDC PKCE sign-in flow" },
    post: { summary: "Initiate ZeroAuthy OIDC PKCE sign-in flow with age/terms attestation" }
  },
  "/auth/zeroauthy/callback": {
    get: { summary: "Complete ZeroAuthy OIDC PKCE callback and sync Space memberships from OIDC claims" }
  }
};

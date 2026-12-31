// src/workspace-workloads.js — Unified Workloads & Routines owner/admin proxy for openaw.org
//
// Routes:
//   GET  /api/ops/workloads[?window_s=900]
//   POST /api/ops/workloads  { action: "pause_wake"|"resume_wake"|"run_wake_now", name: "<wake>" }
//
// Security invariants:
//   - Strictly fail-closed: requires an authenticated, non-banned site administrator / owner
//     BEFORE any upstream network call or mutation (401 unauthenticated, 403 non-owner/banned).
//   - Cookie-session POST requests require CSRF protection (X-OpenAW-CSRF: 1 + same-origin check).
//   - Strict action allowlist (pause_wake | resume_wake | run_wake_now) and strict wake-name
//     regex (^[a-zA-Z0-9._-]+$, max 128 chars, rejecting "." and "..").
//   - Zero fake numbers: when upstream is unreachable or rejects credentials, GET returns an
//     explicit `status: "unavailable"` snapshot with `null` numeric metrics (never fabricated 0s),
//     and POST fails closed (502/503).
//   - Zero token custody or leakage: never forwards openAW session cookies, never logs or echoes
//     upstream credentials.

const DEFAULT_UPSTREAM_ORIGIN = "https://api.aitherium.com";
const DEEP_LINK_OPS_URL = "https://aitherium.com/workspace/ops";
const UPSTREAM_TIMEOUT_MS = 8000;
const WORKER_USER_AGENT = "openaw-worker/1.0";

export const WORKLOAD_ALLOWED_ACTIONS = Object.freeze(
  new Set(["pause_wake", "resume_wake", "run_wake_now"])
);
export const WORKLOAD_WAKE_NAME_RE = /^[a-zA-Z0-9._-]+$/;
const BEARER_RE = /^[A-Za-z0-9._~+/=-]{20,4096}$/;

export function isOpsWorkloadsPath(pathname) {
  return pathname === "/api/ops/workloads";
}

function finiteOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function clampWindowSeconds(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 900;
  return Math.max(60, Math.min(3600, Math.round(n)));
}

export function validateWorkloadActionBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, code: "bad_request", message: "Request body must be a JSON object" };
  }
  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (!WORKLOAD_ALLOWED_ACTIONS.has(action)) {
    return {
      ok: false,
      code: "invalid_action",
      message: "Action must be one of: pause_wake, resume_wake, run_wake_now",
    };
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (
    !name ||
    name.length > 128 ||
    name === "." ||
    name === ".." ||
    !WORKLOAD_WAKE_NAME_RE.test(name)
  ) {
    return {
      ok: false,
      code: "invalid_wake_name",
      message: "Wake name must match ^[a-zA-Z0-9._-]+$ (1-128 chars)",
    };
  }
  return { ok: true, action, name };
}

export function resolveOpsWorkloadsOrigin(env) {
  const raw = String(
    (env && (env.OPS_WORKLOADS_ORIGIN || env.AITHERIUM_APP_ORIGIN || env.API_ORIGIN)) ||
      DEFAULT_UPSTREAM_ORIGIN
  ).trim();
  const base = (raw || DEFAULT_UPSTREAM_ORIGIN).replace(/\/+$/, "");
  // Bare aitherium.com serves static GitHub Pages (404 on /api/ops/workloads);
  // route API traffic to api.aitherium.com / app.aitherium.com.
  if (base === "https://aitherium.com" || base === "https://www.aitherium.com") {
    return DEFAULT_UPSTREAM_ORIGIN;
  }
  return base;
}

function extractSafeUpstreamBearer(req, env) {
  const authHdr = (req && req.headers && req.headers.get("authorization")) || "";
  const authMatch = /^Bearer\s+(\S+)$/i.exec(authHdr.trim());
  if (authMatch && !authMatch[1].startsWith("oaw_pat_") && BEARER_RE.test(authMatch[1])) {
    return authMatch[1];
  }
  const altHdr = (req && req.headers && req.headers.get("x-aither-bearer")) || "";
  const altTok = altHdr.replace(/^Bearer\s+/i, "").trim();
  if (altTok && !altTok.startsWith("oaw_pat_") && BEARER_RE.test(altTok)) {
    return altTok;
  }
  const envTok = String(
    (env && (env.AITHER_OPS_BEARER_TOKEN || env.OPS_WORKLOADS_TOKEN)) || ""
  ).trim();
  if (envTok && BEARER_RE.test(envTok)) {
    return envTok;
  }
  return null;
}

function extractAitherAuthCookieOnly(req) {
  const rawCookie = (req && req.headers && req.headers.get("cookie")) || "";
  if (!rawCookie) return null;
  for (const part of rawCookie.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = part.slice(0, eq).trim();
    if (k !== "aither_auth_token") continue;
    const v = part.slice(eq + 1).trim();
    if (v && v.length <= 4096 && !/[\r\n]/.test(v)) return v;
  }
  return null;
}

function buildUpstreamHeaders(req, env, isPost = false) {
  const headers = {
    accept: "application/json",
    "user-agent": WORKER_USER_AGENT,
  };
  if (isPost) headers["content-type"] = "application/json";
  const bearer = extractSafeUpstreamBearer(req, env);
  if (bearer) {
    headers.authorization = `Bearer ${bearer}`;
  } else {
    const aitherCookie = extractAitherAuthCookieOnly(req);
    if (aitherCookie) {
      headers.cookie = `aither_auth_token=${aitherCookie}`;
    }
  }
  return headers;
}

export function buildUnavailableSnapshot({
  reason = "upstream_unreachable",
  error = "Workloads telemetry origin is currently unavailable",
  upstreamStatus = 0,
  windowS = 900,
  origin = DEFAULT_UPSTREAM_ORIGIN,
  authRequiredUpstream = false,
} = {}) {
  return {
    ok: false,
    status: "unavailable",
    reason,
    error,
    upstream_status: upstreamStatus,
    auth_required_upstream: Boolean(authRequiredUpstream),
    ts: new Date().toISOString(),
    window_s: windowS,
    deep_link: DEEP_LINK_OPS_URL,
    upstream_origin: origin,
    summary: {
      active_slots: null,
      total_slots: null,
      prefill_tps: null,
      decode_tps: null,
      enabled_wakes: null,
      total_wakes: null,
      chronic_failing_wakes: null,
    },
    gpu_slots: {
      status: "unavailable",
      error,
      active_slots: null,
      total_slots: null,
      slots: [],
    },
    gpu_health: {
      status: "unavailable",
      error,
      model: null,
      engine: null,
      active_slots: null,
      total_slots: null,
      queued_total: null,
      pending_interactive: null,
      pending_background: null,
      prefill_tps: null,
      decode_tps: null,
      single_tps: null,
      gpu_name: null,
      gpu_util_pct: null,
      temp_c: null,
      vram_used_mb: null,
      vram_total_mb: null,
      vram_free_mb: null,
    },
    rolling: {
      status: "unavailable",
      error,
      window_s: windowS,
      total_calls: null,
      total_ms: null,
      total_errors: null,
      by_source: [],
    },
    wakes: {
      status: "unavailable",
      error,
      enabled: null,
      disabled: null,
      chronic_failing: null,
      total: null,
      items: [],
    },
    queued: [],
    inflight: [],
  };
}

function normalizeWakesSection(raw) {
  if (!raw || typeof raw !== "object") {
    return {
      status: "unavailable",
      error: "Wakes telemetry missing",
      enabled: null,
      disabled: null,
      chronic_failing: null,
      total: null,
      items: [],
    };
  }
  const rawList = Array.isArray(raw)
    ? raw
    : Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.wakes)
        ? raw.wakes
        : Array.isArray(raw.jobs)
          ? raw.jobs
          : raw.jobs && typeof raw.jobs === "object"
            ? Object.entries(raw.jobs).map(([name, val]) => ({ name, ...(val || {}) }))
            : null;
  const sectionStatus =
    raw.status === "unavailable"
      ? "unavailable"
      : rawList !== null
        ? "ok"
        : "unavailable";
  if (sectionStatus === "unavailable") {
    return {
      status: "unavailable",
      error: typeof raw.error === "string" ? raw.error : "Wakes telemetry unavailable",
      enabled: null,
      disabled: null,
      chronic_failing: null,
      total: null,
      items: [],
    };
  }
  const items = rawList
    .filter((w) => w && typeof w === "object")
    .map((w) => {
      const consecutiveFailures = finiteOrNull(
        w.consecutive_failures ?? w.consecutiveFailures ?? w.failures
      );
      return {
        name: String(w.name || w.id || "").trim(),
        enabled: Boolean(w.enabled),
        every: String(w.every || w.cadence || w.schedule || "").trim(),
        interval_s: finiteOrNull(w.interval_s ?? w.intervalS),
        executor: String(w.executor || w.kind || w.type || "").trim(),
        last_state: String(w.last_state || w.lastState || w.state || "").trim(),
        consecutive_failures: consecutiveFailures,
        last_why: String(w.last_why || w.lastWhy || w.last_reason || w.lastReason || "").trim(),
        last_run_at: w.last_run_at || w.lastRunAt || null,
        source: String(w.source || "awrise").trim(),
      };
    })
    .filter((w) => w.name);

  const computedEnabled = items.filter((w) => w.enabled).length;
  const computedChronic = items.filter(
    (w) => (w.consecutive_failures ?? 0) >= 3
  ).length;

  return {
    status: "ok",
    error: null,
    enabled: finiteOrNull(raw.enabled ?? raw.enabled_count) ?? computedEnabled,
    disabled:
      finiteOrNull(raw.disabled ?? raw.disabled_count) ??
      Math.max(0, items.length - computedEnabled),
    chronic_failing:
      finiteOrNull(raw.chronic_failing ?? raw.chronic_failing_count ?? raw.failing_count) ??
      computedChronic,
    total: finiteOrNull(raw.total ?? raw.count) ?? items.length,
    items,
  };
}

export function normalizeUpstreamWorkloads(raw, { windowS = 900, origin = DEFAULT_UPSTREAM_ORIGIN } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return buildUnavailableSnapshot({
      reason: "upstream_invalid_payload",
      error: "Workloads origin returned an invalid JSON payload",
      upstreamStatus: 502,
      windowS,
      origin,
    });
  }

  const rawSlotsObj =
    (raw.gpu_slots && typeof raw.gpu_slots === "object" ? raw.gpu_slots : null) ||
    (raw.slots && typeof raw.slots === "object" && !Array.isArray(raw.slots) ? raw.slots : null);
  const rawSlotsArr = Array.isArray(rawSlotsObj && rawSlotsObj.slots)
    ? rawSlotsObj.slots
    : Array.isArray(raw.slots)
      ? raw.slots
      : Array.isArray(raw.slot_holders)
        ? raw.slot_holders
        : null;
  const gpuSlotsUnavailable =
    !rawSlotsObj && rawSlotsArr === null
      ? true
      : rawSlotsObj && rawSlotsObj.status === "unavailable";

  const gpuSlots = gpuSlotsUnavailable
    ? {
        status: "unavailable",
        error:
          (rawSlotsObj && typeof rawSlotsObj.error === "string" && rawSlotsObj.error) ||
          "GPU slots unavailable",
        active_slots: null,
        total_slots: null,
        slots: [],
      }
    : {
        status: "ok",
        error: null,
        active_slots: finiteOrNull(
          (rawSlotsObj && rawSlotsObj.active_slots) ??
            (raw.summary && raw.summary.active_slots) ??
            (rawSlotsArr ? rawSlotsArr.filter((s) => s && (s.is_processing || s.state === "prefill" || s.state === "decode")).length : null)
        ),
        total_slots: finiteOrNull(
          (rawSlotsObj && rawSlotsObj.total_slots) ??
            (raw.summary && raw.summary.total_slots) ??
            (rawSlotsArr && rawSlotsArr.length ? rawSlotsArr.length : null)
        ),
        slots: (rawSlotsArr || []).map((s, idx) => ({
          id: finiteOrNull(s && s.id) ?? idx,
          state: String((s && s.state) || (s && s.is_processing ? "processing" : "idle")),
          is_processing: Boolean(s && s.is_processing),
          is_interactive: Boolean(s && s.is_interactive),
          priority: finiteOrNull(s && s.priority),
          priority_label: String((s && (s.priority_label || s.priority)) || ""),
          n_prompt: finiteOrNull(s && s.n_prompt),
          pos: finiteOrNull(s && s.pos),
          progress_pct: finiteOrNull(s && s.progress_pct),
          age_s: finiteOrNull(s && (s.age_s ?? s.held_s)),
          req_id: String((s && (s.req_id || s.request_id)) || ""),
          source: String((s && s.source) || ""),
        })),
      };

  const rawHealth = raw.gpu_health && typeof raw.gpu_health === "object" ? raw.gpu_health : null;
  const gpuHealthUnavailable = !rawHealth || rawHealth.status === "unavailable";
  const gpuHealth = gpuHealthUnavailable
    ? {
        status: "unavailable",
        error: (rawHealth && typeof rawHealth.error === "string" && rawHealth.error) || "GPU health unavailable",
        model: null,
        engine: null,
        active_slots: null,
        total_slots: null,
        queued_total: null,
        pending_interactive: null,
        pending_background: null,
        prefill_tps: null,
        decode_tps: null,
        single_tps: null,
        gpu_name: null,
        gpu_util_pct: null,
        temp_c: null,
        vram_used_mb: null,
        vram_total_mb: null,
        vram_free_mb: null,
      }
    : {
        status: "ok",
        error: null,
        model: rawHealth.model || null,
        engine: rawHealth.engine || null,
        active_slots: finiteOrNull(rawHealth.active_slots),
        total_slots: finiteOrNull(rawHealth.total_slots),
        queued_total: finiteOrNull(rawHealth.queued_total),
        pending_interactive: finiteOrNull(rawHealth.pending_interactive),
        pending_background: finiteOrNull(rawHealth.pending_background),
        prefill_tps: finiteOrNull(rawHealth.prefill_tps),
        decode_tps: finiteOrNull(rawHealth.decode_tps),
        single_tps: finiteOrNull(rawHealth.single_tps),
        gpu_name: rawHealth.gpu_name || null,
        gpu_util_pct: finiteOrNull(rawHealth.gpu_util_pct),
        temp_c: finiteOrNull(rawHealth.temp_c),
        vram_used_mb: finiteOrNull(rawHealth.vram_used_mb),
        vram_total_mb: finiteOrNull(rawHealth.vram_total_mb),
        vram_free_mb: finiteOrNull(rawHealth.vram_free_mb),
      };

  const rawRolling =
    (raw.rolling && typeof raw.rolling === "object" ? raw.rolling : null) ||
    (raw.microscheduler && raw.microscheduler.rolling && typeof raw.microscheduler.rolling === "object"
      ? raw.microscheduler.rolling
      : null);
  const rawBySource =
    (rawRolling && Array.isArray(rawRolling.by_source) ? rawRolling.by_source : null) ||
    (Array.isArray(raw.top_consumers) ? raw.top_consumers : null) ||
    (Array.isArray(raw.by_source) ? raw.by_source : null);
  const rollingUnavailable =
    (rawRolling && rawRolling.status === "unavailable") || rawBySource === null;
  const rolling = rollingUnavailable
    ? {
        status: "unavailable",
        error:
          (rawRolling && typeof rawRolling.error === "string" && rawRolling.error) ||
          "Rolling consumer metrics unavailable",
        window_s: finiteOrNull(rawRolling && rawRolling.window_s) ?? windowS,
        total_calls: null,
        total_ms: null,
        total_errors: null,
        by_source: [],
      }
    : {
        status: "ok",
        error: null,
        window_s: finiteOrNull(rawRolling && rawRolling.window_s) ?? windowS,
        total_calls: finiteOrNull(rawRolling && rawRolling.total_calls),
        total_ms: finiteOrNull(rawRolling && rawRolling.total_ms),
        total_errors: finiteOrNull(rawRolling && rawRolling.total_errors),
        by_source: rawBySource.map((c) => ({
          source: String((c && c.source) || "unknown"),
          calls: finiteOrNull(c && c.calls),
          total_ms: finiteOrNull(c && c.total_ms),
          avg_ms: finiteOrNull(c && c.avg_ms),
          errors: finiteOrNull(c && c.errors),
          share_pct: finiteOrNull(c && c.share_pct),
          models: Array.isArray(c && c.models) ? c.models.map(String) : [],
        })),
      };

  const wakes = normalizeWakesSection(raw.wakes ?? raw.routines);

  const anyOk =
    gpuSlots.status === "ok" ||
    gpuHealth.status === "ok" ||
    rolling.status === "ok" ||
    wakes.status === "ok";

  const activeSlots = gpuSlots.active_slots ?? gpuHealth.active_slots ?? finiteOrNull(raw.summary && raw.summary.active_slots);
  const totalSlots = gpuSlots.total_slots ?? gpuHealth.total_slots ?? finiteOrNull(raw.summary && raw.summary.total_slots);

  return {
    ok: anyOk,
    status: anyOk ? (raw.status === "degraded" ? "degraded" : "ok") : "unavailable",
    reason: anyOk ? null : "all_upstreams_unavailable",
    error: anyOk ? null : "All workloads telemetry sources reported unavailable",
    upstream_status: 200,
    auth_required_upstream: false,
    ts: raw.ts || new Date().toISOString(),
    window_s: finiteOrNull(raw.window_s) ?? windowS,
    deep_link: DEEP_LINK_OPS_URL,
    upstream_origin: origin,
    summary: {
      active_slots: activeSlots,
      total_slots: totalSlots,
      prefill_tps: gpuHealth.prefill_tps ?? finiteOrNull(raw.summary && raw.summary.prefill_tps),
      decode_tps: gpuHealth.decode_tps ?? finiteOrNull(raw.summary && raw.summary.decode_tps),
      enabled_wakes: wakes.enabled ?? finiteOrNull(raw.summary && raw.summary.enabled_wakes),
      total_wakes: wakes.total ?? finiteOrNull(raw.summary && raw.summary.total_wakes),
      chronic_failing_wakes:
        wakes.chronic_failing ?? finiteOrNull(raw.summary && raw.summary.chronic_failing_wakes),
    },
    gpu_slots: gpuSlots,
    gpu_health: gpuHealth,
    rolling,
    wakes,
    queued: Array.isArray(raw.queued) ? raw.queued : [],
    inflight: Array.isArray(raw.inflight) ? raw.inflight : [],
  };
}

function noStoreJson(jsonFn, data, status = 200) {
  const res = jsonFn(data, status);
  const headers = new Headers(res.headers);
  headers.set("cache-control", "no-store");
  headers.set("x-openaw-ops-workloads", "v1");
  return new Response(res.body, { status: res.status, headers });
}

function noStoreError(errorResponseFn, status, code, message, extra = {}) {
  const res = errorResponseFn(status, code, message, extra);
  const headers = new Headers(res.headers);
  headers.set("cache-control", "no-store");
  headers.set("x-openaw-ops-workloads", "v1");
  return new Response(res.body, { status: res.status, headers });
}

export async function handleOpsWorkloadsRoute(req, env, url, _ctx, deps) {
  if (!isOpsWorkloadsPath(url.pathname)) return null;

  const {
    json,
    errorResponse,
    sessionUser,
    tokenUser,
    isSiteAdmin,
    rateLimit,
    fetchViaVpcOrPublic,
    fetchImpl = fetch,
  } = deps;

  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    return noStoreError(errorResponse, 405, "method_not_allowed", "Only GET and POST are supported");
  }

  // 1. Fail-closed auth resolution BEFORE any validation or upstream fetch.
  let sUser = null;
  let tUser = null;
  try {
    sUser = typeof sessionUser === "function" ? await sessionUser(req, env) : null;
  } catch {
    sUser = null;
  }
  if (!sUser) {
    try {
      tUser = typeof tokenUser === "function" ? await tokenUser(req, env) : null;
    } catch {
      tUser = null;
    }
  }
  const user = sUser || tUser;
  if (!user) {
    return noStoreError(errorResponse, 401, "unauthorized", "Sign in required to access Workloads & Routines");
  }
  if (user.banned_at) {
    return noStoreError(errorResponse, 403, "forbidden", "Account is suspended");
  }
  if (!isSiteAdmin || !isSiteAdmin(user, env)) {
    return noStoreError(
      errorResponse,
      403,
      "forbidden",
      "Owner / site administrator access required for Workloads & Routines"
    );
  }

  const origin = resolveOpsWorkloadsOrigin(env);
  const doFetch = async (upstreamPath, init) => {
    if (typeof fetchViaVpcOrPublic === "function") {
      return fetchViaVpcOrPublic(env, "AITHER_VEIL", origin, upstreamPath, init, fetchImpl);
    }
    return fetchImpl(`${origin}${upstreamPath}`, init);
  };

  // 2. GET /api/ops/workloads
  if (method === "GET") {
    const windowS = clampWindowSeconds(url.searchParams.get("window_s"));
    const upstreamPath = `/api/ops/workloads?window_s=${encodeURIComponent(String(windowS))}`;
    let upstream;
    try {
      upstream = await doFetch(upstreamPath, {
        method: "GET",
        headers: buildUpstreamHeaders(req, env, false),
        redirect: "manual",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch {
      return noStoreJson(
        json,
        buildUnavailableSnapshot({
          reason: "upstream_unreachable",
          error: "Could not reach Aitherium ops workloads origin",
          upstreamStatus: 0,
          windowS,
          origin,
        }),
        200
      );
    }

    if (upstream.status === 401 || upstream.status === 403) {
      return noStoreJson(
        json,
        buildUnavailableSnapshot({
          reason: "upstream_auth_required",
          error:
            "openAW never custodies upstream AitherIdentity tokens in cookies. Open aitherium.com/workspace/ops or attach an AitherIdentity Bearer token to view live host telemetry.",
          upstreamStatus: upstream.status,
          windowS,
          origin,
          authRequiredUpstream: true,
        }),
        200
      );
    }

    if (!upstream.ok) {
      return noStoreJson(
        json,
        buildUnavailableSnapshot({
          reason: "upstream_error",
          error: `Workloads origin returned HTTP ${upstream.status}`,
          upstreamStatus: upstream.status,
          windowS,
          origin,
        }),
        200
      );
    }

    let parsed = null;
    try {
      parsed = await upstream.json();
    } catch {
      parsed = null;
    }
    if (!parsed || typeof parsed !== "object") {
      return noStoreJson(
        json,
        buildUnavailableSnapshot({
          reason: "upstream_not_json",
          error: "Workloads origin returned non-JSON response",
          upstreamStatus: upstream.status,
          windowS,
          origin,
        }),
        200
      );
    }
    return noStoreJson(json, normalizeUpstreamWorkloads(parsed, { windowS, origin }), 200);
  }

  // 3. POST /api/ops/workloads (cookie sessions require CSRF header + same-origin check)
  if (sUser && !tUser) {
    if (req.headers.get("x-openaw-csrf") !== "1") {
      return noStoreError(errorResponse, 403, "csrf", "Missing X-OpenAW-CSRF header");
    }
    const reqOrigin = req.headers.get("origin");
    if (reqOrigin) {
      const expected = String((env && env.APP_ORIGIN) || url.origin).replace(/\/+$/, "");
      if (reqOrigin !== expected && reqOrigin !== url.origin) {
        return noStoreError(errorResponse, 403, "csrf", "Cross-origin POST rejected");
      }
    }
  }

  if (typeof rateLimit === "function" && env && env.RL_WRITE) {
    try {
      await rateLimit(env.RL_WRITE, `ops-workloads:${user.id}`);
    } catch (err) {
      return noStoreError(
        errorResponse,
        err && err.status ? err.status : 429,
        "rate_limited",
        "Too many workload control requests"
      );
    }
  }

  let body = null;
  try {
    body = await req.json();
  } catch {
    return noStoreError(errorResponse, 400, "bad_request", "Invalid JSON body");
  }

  const validated = validateWorkloadActionBody(body);
  if (!validated.ok) {
    return noStoreError(errorResponse, 400, validated.code, validated.message);
  }

  const sanitizedPayload = { action: validated.action, name: validated.name };
  let upstream;
  try {
    upstream = await doFetch("/api/ops/workloads", {
      method: "POST",
      headers: buildUpstreamHeaders(req, env, true),
      body: JSON.stringify(sanitizedPayload),
      redirect: "manual",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return noStoreError(
      errorResponse,
      502,
      "upstream_unreachable",
      "Could not reach Aitherium ops workloads origin to apply wake action",
      { deep_link: DEEP_LINK_OPS_URL }
    );
  }

  if (upstream.status === 401 || upstream.status === 403) {
    return noStoreError(
      errorResponse,
      503,
      "upstream_auth_required",
      "Upstream AitherIdentity operator authorization is required to run wake actions. Use aitherium.com/workspace/ops or attach an AitherIdentity Bearer token.",
      { upstream_status: upstream.status, deep_link: DEEP_LINK_OPS_URL }
    );
  }

  let upData = null;
  try {
    upData = await upstream.json();
  } catch {
    upData = null;
  }

  if (!upstream.ok) {
    const errMsg =
      (upData && (upData.error && typeof upData.error === "string" ? upData.error : upData.error && upData.error.message)) ||
      (upData && upData.message) ||
      `Workloads origin returned HTTP ${upstream.status}`;
    return noStoreError(
      errorResponse,
      upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
      "upstream_action_failed",
      String(errMsg),
      { upstream_status: upstream.status, deep_link: DEEP_LINK_OPS_URL }
    );
  }

  return noStoreJson(
    json,
    {
      ok: true,
      action: sanitizedPayload.action,
      name: sanitizedPayload.name,
      deep_link: DEEP_LINK_OPS_URL,
      result: upData && typeof upData === "object" ? upData : { ok: true },
    },
    200
  );
}

export const OPS_WORKLOADS_OPENAPI_PATHS = Object.freeze({
  "/api/ops/workloads": {
    get: {
      summary:
        "Owner/site-admin live GPU slots, 15m rolling consumers, and awrise scheduled wakes snapshot (fail-closed 401/403, explicit unavailable state)",
    },
    post: {
      summary:
        "Owner/site-admin wake routine action proxy (strict allowlist: pause_wake | resume_wake | run_wake_now; strict wake-name regex)",
    },
  },
});

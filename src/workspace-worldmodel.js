// src/workspace-worldmodel.js — Closed-loop World Model demand & conversion learning for openAW.
//
// Captures strictly anonymized, PII-free (obs, action, next_obs, reward, done) state transitions
// from the center Ask/Search experience and conversion funnel, stores them in D1, pushes them
// live to AitherGenesis -> AitherWorldModel (:8197 /domain/observe + /domain/surprise + /decide),
// and serves learned next-best action recommendations back to openAW.
//
// Descriptor contract (MUST stay byte-identical with AitherOS/lib/cognitive/openaw_world_model_ingest.py):
//   stage=<landing|searched|refined|engaged|converted|exhausted>|auth=<guest|member>|vp=<mobile|tablet|desktop>|mode=<ask|swarm|build|agent|research>|intent=<bucket>|depth=<0|1|2|3+>|outcome=<ok|thin|error|quota_hit|none>

export const OPENAW_WM_DOMAIN = "decide.openaw_demand";

export const VALID_STAGES = new Set([
  "landing",
  "searched",
  "refined",
  "engaged",
  "converted",
  "exhausted",
]);

export const VALID_AUTH = new Set(["guest", "member"]);
export const VALID_VIEWPORTS = new Set(["mobile", "tablet", "desktop"]);
export const VALID_MODES = new Set(["ask", "swarm", "build", "agent", "research"]);
export const VALID_OUTCOMES = new Set(["ok", "thin", "error", "quota_hit", "none"]);

export const VALID_INTENTS = new Set([
  "coding",
  "research",
  "build_app",
  "agent_create",
  "pricing",
  "ops_devops",
  "business_crm",
  "grants_law",
  "linux_local",
  "general",
]);

export const VALID_WTP_SIGNALS = new Set([
  "none",
  "pricing_check",
  "self_host",
  "team_scale",
  "quota_wall",
  "pass_interest",
]);

export const VALID_ACTIONS = new Set([
  "ask_submit",
  "swarm_submit",
  "build_app_submit",
  "agent_submit",
  "research_submit",
  "chip_create_agent",
  "chip_research",
  "chip_build_app",
  "chip_awnix",
  "chip_find_app",
  "chip_draft_post",
  "followup_refine",
  "copy_answer",
  "open_source",
  "open_workspace",
  "switch_mode",
  "hit_guest_quota",
  "open_signin_modal",
  "click_create_agent",
  "signup_complete",
  "pass_interest",
  "bounce_after_answer",
]);

const ACTION_REWARDS = Object.freeze({
  signup_complete: 1.0,
  pass_interest: 0.75,
  click_create_agent: 0.7,
  chip_create_agent: 0.55,
  hit_guest_quota: 0.5,
  copy_answer: 0.4,
  open_source: 0.4,
  open_workspace: 0.4,
  followup_refine: 0.35,
  open_signin_modal: 0.35,
  chip_build_app: 0.25,
  chip_research: 0.25,
  chip_awnix: 0.25,
  chip_find_app: 0.2,
  chip_draft_post: 0.2,
  switch_mode: 0.1,
  bounce_after_answer: -0.25,
});

const SUBMIT_ACTIONS = new Set([
  "ask_submit",
  "swarm_submit",
  "build_app_submit",
  "agent_submit",
  "research_submit",
]);

const INTENT_RULES = [
  { intent: "pricing", re: /\b(pric(?:e|ing)|cost|plan|pro|pass|billing|subscribe|pay|enterprise|license|seat|free tier|upgrade)\b/i },
  { intent: "agent_create", re: /\b(create(?:\s+an?)?\s+agent|build(?:\s+an?)?\s+agent|agent\s+pack|mcp|awdk|adk|claw|bot|autonomous\s+agent|multi[- ]agent)\b/i },
  { intent: "build_app", re: /\b(build\s+(?:a|an|me)?\s*(?:live\s+)?(?:app|site|dashboard|tool|calculator|game|landing|web\s*app)|react|html|css|widget|prototype|scaffold)\b/i },
  { intent: "linux_local", re: /\b(awnix|linux|wsl|gpu|cuda|vram|gguf|llama|ollama|local\s+(?:llm|model|ai)|self[- ]?host|docker|podman|terminal|bash|ext4)\b/i },
  { intent: "grants_law", re: /\b(grant|nofo|501\s*\(?c\)?\s*\(?3\)?|nonprofit|statute|cfr|usc|federal\s+register|legal|compliance|regulation|grantdesk)\b/i },
  { intent: "business_crm", re: /\b(crm|salescompel|lead|pipeline|invoice|payroll|hr|serenehr|ticket|helpdesk|greetwell|signx|e-?sign|accounting|tax|taxdesk|marketing|gtm)\b/i },
  { intent: "ops_devops", re: /\b(deploy|ci\/cd|github\s+actions|kubernetes|cloudflare|worker|nginx|dns|tls|ssl|security|cve|vulnerability|audit|terraform|aws|hetzner)\b/i },
  { intent: "coding", re: /\b(code|python|javascript|typescript|rust|golang|sql|regex|debug|refactor|api|sdk|git|function|class|bug|error|stack\s*trace|algorithm)\b/i },
  { intent: "research", re: /\b(research|compare|benchmark|report|analysis|summary|summarize|cite|sources|latest|trends|market|competitor|study|paper|arxiv)\b/i },
];

export function classifyOpenAwIntent(rawText) {
  const text = String(rawText || "").slice(0, 600);
  if (!text.trim()) return { intent: "general", wtp_signal: "none" };
  let intent = "general";
  for (const rule of INTENT_RULES) {
    if (rule.re.test(text)) {
      intent = rule.intent;
      break;
    }
  }
  let wtp_signal = "none";
  if (/\b(enterprise|team|org|seats|soc2|hipaa|on-?prem|vpc|sla)\b/i.test(text)) {
    wtp_signal = "team_scale";
  } else if (/\b(self[- ]?host|own\s+(?:gpu|server|hardware)|local\s+only|zero\s+cloud)\b/i.test(text)) {
    wtp_signal = "self_host";
  } else if (/\b(aither\s+pass|subscribe|upgrade|buy|checkout)\b/i.test(text)) {
    wtp_signal = "pass_interest";
  } else if (/\b(pric(?:e|ing)|cost|plan|how\s+much|\$\d+)\b/i.test(text)) {
    wtp_signal = "pricing_check";
  }
  return { intent, wtp_signal };
}

export function normalizeDepthBucket(depth) {
  const n = Number(depth);
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n === 1) return "1";
  if (n === 2) return "2";
  return "3+";
}

export function buildDemandDescriptor(fields = {}) {
  const stage = VALID_STAGES.has(fields.stage) ? fields.stage : "landing";
  const auth = VALID_AUTH.has(fields.auth) ? fields.auth : "guest";
  const vp = VALID_VIEWPORTS.has(fields.viewport) ? fields.viewport : "desktop";
  const mode = VALID_MODES.has(fields.mode) ? fields.mode : "ask";
  const intent = VALID_INTENTS.has(fields.intent) ? fields.intent : "general";
  const depth = normalizeDepthBucket(fields.depth);
  const outcome = VALID_OUTCOMES.has(fields.outcome) ? fields.outcome : "none";
  return `stage=${stage}|auth=${auth}|vp=${vp}|mode=${mode}|intent=${intent}|depth=${depth}|outcome=${outcome}`;
}

export function rewardForTransition(action, outcome = "ok") {
  if (SUBMIT_ACTIONS.has(action)) {
    if (outcome === "quota_hit") return 0.5;
    if (outcome === "error") return -0.8;
    if (outcome === "thin") return -0.3;
    return 0.2;
  }
  if (Object.prototype.hasOwnProperty.call(ACTION_REWARDS, action)) {
    return ACTION_REWARDS[action];
  }
  return 0.0;
}

export function isTerminalTransition(action, outcome = "ok") {
  if (action === "signup_complete" || action === "bounce_after_answer") return true;
  if (SUBMIT_ACTIONS.has(action) && outcome === "error") return true;
  return false;
}

export function detectViewportFromUa(ua) {
  const s = String(ua || "");
  if (/ipad|tablet|playbook|silk/i.test(s)) return "tablet";
  if (/mobile|iphone|ipod|android.*mobile|windows phone/i.test(s)) return "mobile";
  return "desktop";
}

const wmTablesReady = new WeakSet();

export async function ensureOpenAwWorldModelTables(env) {
  if (!env || !env.DB) return false;
  if (wmTablesReady.has(env.DB)) return true;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS openaw_wm_transitions (
      id TEXT PRIMARY KEY,
      session_hash TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT 'decide.openaw_demand',
      obs TEXT NOT NULL,
      action TEXT NOT NULL,
      next_obs TEXT NOT NULL,
      reward REAL NOT NULL DEFAULT 0.0,
      done INTEGER NOT NULL DEFAULT 0,
      intent TEXT NOT NULL DEFAULT 'general',
      wtp_signal TEXT NOT NULL DEFAULT 'none',
      mode TEXT NOT NULL DEFAULT 'ask',
      viewport TEXT NOT NULL DEFAULT 'desktop',
      auth_state TEXT NOT NULL DEFAULT 'guest',
      outcome TEXT NOT NULL DEFAULT 'ok',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      surprise REAL,
      synced_to_wm INTEGER NOT NULL DEFAULT 0,
      synced_at TEXT,
      created_at TEXT NOT NULL
    )`
  ).run();
  await env.DB.prepare(
    `CREATE INDEX IF NOT EXISTS idx_oaw_wm_sync ON openaw_wm_transitions (synced_to_wm, created_at)`
  ).run();
  await env.DB.prepare(
    `CREATE INDEX IF NOT EXISTS idx_oaw_wm_intent ON openaw_wm_transitions (intent, mode, created_at)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS openaw_wm_policy (
      state_key TEXT PRIMARY KEY,
      recommended_action TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0.0,
      rationale TEXT NOT NULL DEFAULT '',
      observations INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`
  ).run();
  wmTablesReady.add(env.DB);
  return true;
}

async function sha256Short(text, len = 16) {
  const buf = new TextEncoder().encode(String(text || ""));
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, len);
}

function timingSafeEqualStr(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (!sa || !sb || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function isBridgeAuthorized(req, env) {
  const auth = String(req.headers.get("authorization") || "").trim();
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const hdrTok = String(req.headers.get("x-openaw-bridge-secret") || "").trim();
  const supplied = bearer || hdrTok;
  if (!supplied) return false;
  const secrets = [
    env && env.GENESIS_INTERNAL_TOKEN,
    env && env.OPENAW_BRIDGE_SECRET,
    env && env.AITHER_INTERNAL_SECRET,
  ].map((x) => String(x || "").trim()).filter(Boolean);
  return secrets.some((sec) => timingSafeEqualStr(supplied, sec));
}

export async function pushTransitionToWorldModel(env, row, fetchImpl = fetch) {
  const token = String(
    (env && (env.GENESIS_INTERNAL_TOKEN || env.OPENAW_BRIDGE_SECRET || env.AITHER_INTERNAL_SECRET)) || ""
  ).trim();
  const apiOrigin = String((env && env.API_ORIGIN) || "https://api.aitherium.com").replace(/\/+$/, "");
  if (!token || !apiOrigin) return { pushed: false, reason: "no_bridge_token" };
  try {
    const res = await fetchImpl(`${apiOrigin}/openaw/worldmodel/observe`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
        "user-agent": "openaw-worker/1.0",
      },
      body: JSON.stringify({
        id: row.id,
        domain: row.domain || OPENAW_WM_DOMAIN,
        obs: row.obs,
        action: row.action,
        next_obs: row.next_obs,
        reward: Number(row.reward || 0),
        done: Boolean(row.done),
        intent: row.intent,
        wtp_signal: row.wtp_signal,
        mode: row.mode,
        viewport: row.viewport,
        auth_state: row.auth_state,
        outcome: row.outcome,
        latency_ms: Number(row.latency_ms || 0),
      }),
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(3500) : undefined,
    });
    if (!res.ok) {
      return { pushed: false, status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    const surprise = typeof data.surprise === "number" && Number.isFinite(data.surprise) ? data.surprise : null;
    if (env && env.DB && row.id) {
      await env.DB.prepare(
        `UPDATE openaw_wm_transitions SET synced_to_wm = 1, surprise = ?, synced_at = ? WHERE id = ?`
      ).bind(surprise, new Date().toISOString(), row.id).run().catch(() => {});
    }
    return { pushed: true, surprise, observed: data.observed ?? null };
  } catch (err) {
    return { pushed: false, error: String((err && err.message) || err) };
  }
}

export async function recordOpenAwTransition(env, ctx, input, fetchImpl = fetch) {
  if (!env || !env.DB) return null;
  await ensureOpenAwWorldModelTables(env);
  const now = new Date().toISOString();
  const action = VALID_ACTIONS.has(input.action) ? input.action : "ask_submit";
  const outcome = VALID_OUTCOMES.has(input.outcome) ? input.outcome : "ok";
  const mode = VALID_MODES.has(input.mode) ? input.mode : "ask";
  const viewport = VALID_VIEWPORTS.has(input.viewport) ? input.viewport : "desktop";
  const auth_state = VALID_AUTH.has(input.auth_state) ? input.auth_state : "guest";
  const intent = VALID_INTENTS.has(input.intent) ? input.intent : "general";
  const wtp_signal = VALID_WTP_SIGNALS.has(input.wtp_signal) ? input.wtp_signal : "none";
  const prevStage = VALID_STAGES.has(input.prev_stage) ? input.prev_stage : "landing";
  const nextStage = VALID_STAGES.has(input.next_stage)
    ? input.next_stage
    : (action === "signup_complete"
        ? "converted"
        : outcome === "quota_hit"
          ? "exhausted"
          : (action === "copy_answer" || action === "open_source" || action === "open_workspace" || action === "click_create_agent" || action === "pass_interest")
            ? "engaged"
            : Number(input.depth || 1) >= 2
              ? "refined"
              : "searched");
  const prevDepth = Math.max(0, Number(input.prev_depth ?? Math.max(0, Number(input.depth || 1) - 1)));
  const nextDepth = Math.max(0, Number(input.depth ?? (SUBMIT_ACTIONS.has(action) ? prevDepth + 1 : prevDepth)));
  const obs = input.obs || buildDemandDescriptor({
    stage: prevStage,
    auth: auth_state,
    viewport,
    mode: input.prev_mode || mode,
    intent: input.prev_intent || intent,
    depth: prevDepth,
    outcome: input.prev_outcome || "none",
  });
  const next_obs = input.next_obs || buildDemandDescriptor({
    stage: nextStage,
    auth: action === "signup_complete" ? "member" : auth_state,
    viewport,
    mode,
    intent,
    depth: nextDepth,
    outcome,
  });
  const reward = typeof input.reward === "number" && Number.isFinite(input.reward)
    ? Math.max(-1.0, Math.min(1.0, input.reward))
    : rewardForTransition(action, outcome);
  const done = typeof input.done === "boolean" ? input.done : isTerminalTransition(action, outcome);
  const latencyMs = Math.max(0, Math.min(120000, Math.round(Number(input.latency_ms || 0))));
  const sessionHash = String(input.session_hash || "").replace(/[^a-f0-9]/gi, "").slice(0, 24)
    || await sha256Short(`${input.ip || "anon"}|${input.ua || ""}|${now.slice(0, 10)}`, 16);
  const id = `owm_${await sha256Short(`${sessionHash}|${now}|${action}|${Math.random()}`, 20)}`;
  const row = {
    id,
    session_hash: sessionHash,
    domain: OPENAW_WM_DOMAIN,
    obs,
    action,
    next_obs,
    reward,
    done,
    intent,
    wtp_signal,
    mode,
    viewport,
    auth_state,
    outcome,
    latency_ms: latencyMs,
    created_at: now,
  };
  await env.DB.prepare(
    `INSERT INTO openaw_wm_transitions
     (id, session_hash, domain, obs, action, next_obs, reward, done, intent, wtp_signal, mode, viewport, auth_state, outcome, latency_ms, synced_to_wm, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)`
  ).bind(
    row.id,
    row.session_hash,
    row.domain,
    row.obs,
    row.action,
    row.next_obs,
    row.reward,
    row.done ? 1 : 0,
    row.intent,
    row.wtp_signal,
    row.mode,
    row.viewport,
    row.auth_state,
    row.outcome,
    row.latency_ms,
    row.created_at
  ).run();

  const pushPromise = pushTransitionToWorldModel(env, row, fetchImpl);
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(pushPromise);
  } else {
    await pushPromise;
  }
  return row;
}

export async function recordServerSearchTransition(env, ctx, req, opts = {}, fetchImpl = fetch) {
  try {
    const { intent, wtp_signal } = classifyOpenAwIntent(opts.prompt || "");
    const ua = req ? req.headers.get("user-agent") || "" : "";
    const mode = opts.mode || "ask";
    const actionByMode = {
      ask: "ask_submit",
      swarm: "swarm_submit",
      build: "build_app_submit",
      agent: "agent_submit",
      research: "research_submit",
    };
    const action = opts.outcome === "quota_hit" ? "hit_guest_quota" : (actionByMode[mode] || "ask_submit");
    const finalWtp = opts.outcome === "quota_hit" ? "quota_wall" : wtp_signal;
    return await recordOpenAwTransition(
      env,
      ctx,
      {
        action,
        mode,
        intent,
        wtp_signal: finalWtp,
        viewport: detectViewportFromUa(ua),
        auth_state: opts.authenticated ? "member" : "guest",
        outcome: opts.outcome || "ok",
        depth: Number(opts.depth || 1),
        prev_stage: Number(opts.depth || 1) > 1 ? "searched" : "landing",
        latency_ms: opts.latency_ms || 0,
        ip: opts.ip || "",
        ua,
      },
      fetchImpl
    );
  } catch {
    return null;
  }
}

const DEFAULT_NEXT_BEST = Object.freeze({
  coding: { action: "build_app_chip", label: "Build a live app from this", rationale: "Coding queries convert best into interactive builds" },
  build_app: { action: "click_create_agent", label: "Save & download as your own agent", rationale: "App builders frequently want a repeatable local agent" },
  agent_create: { action: "click_create_agent", label: "Create & Download Your Agent", rationale: "Direct match for agent creation intent" },
  research: { action: "followup_refine", label: "Run multi-source deep research", rationale: "Research queries retain via cited follow-ups" },
  pricing: { action: "open_signin_modal", label: "Start free (5 asks/day) or sign in", rationale: "Pricing evaluators convert best after trying a live query" },
  linux_local: { action: "chip_awnix", label: "Launch awnix Linux in browser", rationale: "Local-AI visitors validate via in-browser awnix" },
  grants_law: { action: "followup_refine", label: "Verify eligibility & deadlines in GrantDesk", rationale: "Grant searchers need live NOFO verification" },
  business_crm: { action: "open_workspace", label: "Open Workspace tools", rationale: "Business/CRM queries convert into Workspace sessions" },
  ops_devops: { action: "open_workspace", label: "Run in Workspace or awnix terminal", rationale: "DevOps visitors value immediate command verification" },
  general: { action: "followup_refine", label: "Ask a follow-up or switch to Research", rationale: "General queries deepen via follow-up questions" },
});

export async function handleWorldModelRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, clientIp, sessionUser, tokenUser, isSiteAdmin, rateLimit, appOrigin } = deps;
  const p = url.pathname;
  const m = req.method;
  const fetchImpl = (env && env.__WM_FETCH) || fetch;

  // 1. Same-origin client product milestone event -> teaches World Model
  if (p === "/api/wm/event" && m === "POST") {
    const origin = (req.headers.get("origin") || "").replace(/\/+$/, "");
    const expected = (typeof appOrigin === "function" ? appOrigin(env) : "").replace(/\/+$/, "");
    const site = (req.headers.get("sec-fetch-site") || "").toLowerCase();
    if (origin && origin !== url.origin && (!expected || origin !== expected)) {
      return errorResponse(403, "bad_origin", "Cross-site world-model events are refused");
    }
    if (!origin && site && site !== "same-origin") {
      return errorResponse(403, "bad_origin", "Cross-site world-model events are refused");
    }
    if (typeof rateLimit === "function") {
      const rl = await rateLimit(req, env, "wm_event");
      if (rl && rl.limited) {
        return errorResponse(429, "rate_limited", "Too many events");
      }
    }
    const raw = await req.text().catch(() => "");
    if (raw.length > 4096) {
      return errorResponse(413, "too_large", "Event payload too large");
    }
    let body = null;
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      return errorResponse(400, "invalid_json", "Expected JSON object");
    }
    const action = String((body && body.action) || "").trim();
    if (!VALID_ACTIONS.has(action)) {
      return errorResponse(400, "invalid_action", `Unsupported world-model action: ${action}`);
    }
    const user = (typeof sessionUser === "function" ? await sessionUser(req, env) : null)
      || (typeof tokenUser === "function" ? await tokenUser(req, env) : null);
    const ua = req.headers.get("user-agent") || "";
    const vp = VALID_VIEWPORTS.has(body.viewport) ? body.viewport : detectViewportFromUa(ua);
    const intentFromHint = VALID_INTENTS.has(body.intent) ? body.intent : null;
    const classified = intentFromHint
      ? { intent: intentFromHint, wtp_signal: VALID_WTP_SIGNALS.has(body.wtp_signal) ? body.wtp_signal : "none" }
      : classifyOpenAwIntent(body.topic_hint || "");
    const row = await recordOpenAwTransition(
      env,
      ctx,
      {
        action,
        mode: VALID_MODES.has(body.mode) ? body.mode : "ask",
        intent: classified.intent,
        wtp_signal: classified.wtp_signal,
        viewport: vp,
        auth_state: user ? "member" : "guest",
        outcome: VALID_OUTCOMES.has(body.outcome) ? body.outcome : "ok",
        prev_stage: VALID_STAGES.has(body.prev_stage) ? body.prev_stage : "landing",
        next_stage: VALID_STAGES.has(body.next_stage) ? body.next_stage : undefined,
        depth: Number(body.depth || 0),
        prev_depth: body.prev_depth != null ? Number(body.prev_depth) : undefined,
        latency_ms: Number(body.latency_ms || 0),
        ip: typeof clientIp === "function" ? clientIp(req) : "",
        ua,
      },
      fetchImpl
    );
    return json({
      ok: true,
      id: row ? row.id : null,
      domain: OPENAW_WM_DOMAIN,
      intent: row ? row.intent : classified.intent,
      reward: row ? row.reward : 0,
    }, 202);
  }

  // 2. Fail-closed internal/admin pull-sync queue for AitherWorldModel catch-up
  if (p === "/api/wm/transitions" && (m === "GET" || m === "HEAD")) {
    const authedBridge = isBridgeAuthorized(req, env);
    let authedAdmin = false;
    if (!authedBridge) {
      const user = (typeof tokenUser === "function" ? await tokenUser(req, env) : null)
        || (typeof sessionUser === "function" ? await sessionUser(req, env) : null);
      authedAdmin = Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));
    }
    if (!authedBridge && !authedAdmin) {
      return errorResponse(401, "unauthorized", "Bridge token or site admin required");
    }
    await ensureOpenAwWorldModelTables(env);
    const unsyncedOnly = url.searchParams.get("unsynced") !== "0";
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 100));
    const stmt = unsyncedOnly
      ? env.DB.prepare(
          `SELECT id, domain, obs, action, next_obs, reward, done, intent, wtp_signal, mode, viewport, auth_state, outcome, latency_ms, surprise, synced_to_wm, created_at
             FROM openaw_wm_transitions
            WHERE synced_to_wm = 0
            ORDER BY created_at ASC LIMIT ?`
        ).bind(limit)
      : env.DB.prepare(
          `SELECT id, domain, obs, action, next_obs, reward, done, intent, wtp_signal, mode, viewport, auth_state, outcome, latency_ms, surprise, synced_to_wm, created_at
             FROM openaw_wm_transitions
            ORDER BY created_at DESC LIMIT ?`
        ).bind(limit);
    const rows = ((await stmt.all()) || {}).results || [];
    return json({ ok: true, domain: OPENAW_WM_DOMAIN, count: rows.length, transitions: rows });
  }

  // 3. Fail-closed ack + learned policy pushback from AitherWorldModel
  if (p === "/api/wm/transitions/ack" && m === "POST") {
    const authedBridge = isBridgeAuthorized(req, env);
    let authedAdmin = false;
    if (!authedBridge) {
      const user = (typeof tokenUser === "function" ? await tokenUser(req, env) : null)
        || (typeof sessionUser === "function" ? await sessionUser(req, env) : null);
      authedAdmin = Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));
    }
    if (!authedBridge && !authedAdmin) {
      return errorResponse(401, "unauthorized", "Bridge token or site admin required");
    }
    await ensureOpenAwWorldModelTables(env);
    let body = {};
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "invalid_json", "Expected JSON object");
    }
    const now = new Date().toISOString();
    const acked = Array.isArray(body.acked) ? body.acked.slice(0, 200) : [];
    let updated = 0;
    for (const item of acked) {
      const id = typeof item === "string" ? item : String((item && item.id) || "").trim();
      if (!id) continue;
      const surprise = item && typeof item === "object" && typeof item.surprise === "number" && Number.isFinite(item.surprise)
        ? item.surprise
        : null;
      await env.DB.prepare(
        `UPDATE openaw_wm_transitions SET synced_to_wm = 1, surprise = COALESCE(?, surprise), synced_at = ? WHERE id = ?`
      ).bind(surprise, now, id).run();
      updated++;
    }
    const policies = Array.isArray(body.policies) ? body.policies.slice(0, 100) : [];
    let policyCount = 0;
    for (const pol of policies) {
      if (!pol || !pol.state_key || !pol.recommended_action) continue;
      await env.DB.prepare(
        `INSERT INTO openaw_wm_policy (state_key, recommended_action, confidence, rationale, observations, updated_at)
         VALUES (?,?,?,?,?,?)
         ON CONFLICT(state_key) DO UPDATE SET
           recommended_action = excluded.recommended_action,
           confidence = excluded.confidence,
           rationale = excluded.rationale,
           observations = excluded.observations,
           updated_at = excluded.updated_at`
      ).bind(
        String(pol.state_key).slice(0, 120),
        String(pol.recommended_action).slice(0, 64),
        Math.max(0, Math.min(1, Number(pol.confidence || 0))),
        String(pol.rationale || "").slice(0, 240),
        Math.max(0, Math.round(Number(pol.observations || 0))),
        now
      ).run();
      policyCount++;
    }
    return json({ ok: true, acked: updated, policies_updated: policyCount });
  }

  // 4. Fail-closed demand & willingness-to-pay summary
  if (p === "/api/wm/demand-summary" && (m === "GET" || m === "HEAD")) {
    const authedBridge = isBridgeAuthorized(req, env);
    let authedAdmin = false;
    if (!authedBridge) {
      const user = (typeof tokenUser === "function" ? await tokenUser(req, env) : null)
        || (typeof sessionUser === "function" ? await sessionUser(req, env) : null);
      authedAdmin = Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));
    }
    if (!authedBridge && !authedAdmin) {
      return errorResponse(401, "unauthorized", "Bridge token or site admin required");
    }
    await ensureOpenAwWorldModelTables(env);
    const byIntent = (((await env.DB.prepare(
      `SELECT intent,
              COUNT(*) AS events,
              ROUND(AVG(reward), 3) AS avg_reward,
              SUM(CASE WHEN action = 'hit_guest_quota' OR outcome = 'quota_hit' THEN 1 ELSE 0 END) AS quota_hits,
              SUM(CASE WHEN action = 'signup_complete' THEN 1 ELSE 0 END) AS signups,
              SUM(CASE WHEN action IN ('pass_interest', 'click_create_agent') OR wtp_signal != 'none' THEN 1 ELSE 0 END) AS commercial_signals,
              SUM(CASE WHEN outcome IN ('thin', 'error') THEN 1 ELSE 0 END) AS weak_outcomes,
              SUM(CASE WHEN synced_to_wm = 1 THEN 1 ELSE 0 END) AS synced_count,
              ROUND(AVG(surprise), 4) AS mean_surprise
         FROM openaw_wm_transitions
        GROUP BY intent
        ORDER BY events DESC LIMIT 20`
    ).all()) || {}).results) || [];
    const totals = await env.DB.prepare(
      `SELECT COUNT(*) AS total_transitions,
              SUM(CASE WHEN synced_to_wm = 1 THEN 1 ELSE 0 END) AS synced_to_wm,
              SUM(CASE WHEN synced_to_wm = 0 THEN 1 ELSE 0 END) AS pending_sync
         FROM openaw_wm_transitions`
    ).first();
    return json({
      ok: true,
      domain: OPENAW_WM_DOMAIN,
      totals: totals || { total_transitions: 0, synced_to_wm: 0, pending_sync: 0 },
      by_intent: byIntent,
    });
  }

  // 5. Public read-only learned policy recommendation (closing the loop on openaw.org)
  if (p === "/api/wm/next-best" && (m === "GET" || m === "HEAD")) {
    const intent = VALID_INTENTS.has(url.searchParams.get("intent")) ? url.searchParams.get("intent") : "general";
    const mode = VALID_MODES.has(url.searchParams.get("mode")) ? url.searchParams.get("mode") : "ask";
    const vp = VALID_VIEWPORTS.has(url.searchParams.get("vp")) ? url.searchParams.get("vp") : "desktop";
    let learned = null;
    if (env && env.DB) {
      try {
        await ensureOpenAwWorldModelTables(env);
        const exactKey = `${intent}|${mode}|${vp}`;
        const intentKey = `${intent}|${mode}`;
        learned = await env.DB.prepare(
          `SELECT state_key, recommended_action, confidence, rationale, observations, updated_at
             FROM openaw_wm_policy
            WHERE state_key IN (?, ?, ?)
            ORDER BY CASE state_key WHEN ? THEN 0 WHEN ? THEN 1 ELSE 2 END
            LIMIT 1`
        ).bind(exactKey, intentKey, intent, exactKey, intentKey).first();
      } catch {
        learned = null;
      }
    }
    const fallback = DEFAULT_NEXT_BEST[intent] || DEFAULT_NEXT_BEST.general;
    return json(
      {
        ok: true,
        domain: OPENAW_WM_DOMAIN,
        source: learned ? "aither-world-model" : "prior",
        intent,
        mode,
        viewport: vp,
        recommended_action: (learned && learned.recommended_action) || fallback.action,
        label: fallback.label,
        confidence: learned ? Number(learned.confidence || 0) : 0,
        observations: learned ? Number(learned.observations || 0) : 0,
        rationale: (learned && learned.rationale) || fallback.rationale,
      },
      200,
      { "cache-control": "public, max-age=60" }
    );
  }

  return null;
}

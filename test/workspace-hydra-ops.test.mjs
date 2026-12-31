// node --test cloudflare/openaw-app/test/workspace-hydra-ops.test.mjs
// Real-SQLite D1 tests for Autonomous AI Ops Autopilot & Morning Brief (workspace-hydra-ops.js):
// - Fail-closed 401/403 RBAC across every route (unauthenticated, banned, outsider, member vs lead)
// - POST /events fail-closed HMAC-SHA256 + finite timestamp replay guard (NO untimestamped fallthrough)
// - Idempotency-key deduplication & high world_model_surprise >= 0.7 escalation to T2
// - POST /brief/approve-batch approves T1 in one click & strictly forbids T2 (403 t2_batch_forbidden)
// - PUT /policy enforces hard T2 floors on terminate_kill_switch & cve_to_patch (403) + masked secret
// - POST /decisions/:id/resolve (approve/edit/reject) + Earned Autonomy >=30 runs / >=95% untouched
// - GET /receipts + POST /receipts/:id/rollback with SHA-256 tamper detection & 1-click rollback
// - MCP tools & OpenAPI path descriptors

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import {
  HYDRA_HARD_T2_PLAYBOOKS,
  HYDRA_HEADS,
  HYDRA_OPS_MCP_TOOLS,
  HYDRA_OPS_OPENAPI_PATHS,
  HYDRA_PLAYBOOKS,
  createHydraOpsRoutes,
  ensureHydraOpsTables,
  handleHydraOpsMcpTool,
  signHydraWebhook,
  verifyHydraWebhookSignature
} from "../src/workspace-hydra-ops.js";

const ORIGIN = "https://openaw-preview.aitherium.com";

const BASE_SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  banned_at TEXT,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req['op']
    try:
        if op == 'exec':
            conn.executescript(req['sql'])
            out = {'ok': True}
        elif op == 'run':
            cur = conn.execute(req['sql'], req.get('params', []))
            conn.commit()
            out = {'ok': True, 'changes': cur.rowcount}
        elif op == 'all':
            cur = conn.execute(req['sql'], req.get('params', []))
            out = {'ok': True, 'results': [dict(r) for r in cur.fetchall()]}
        elif op == 'batch':
            res = []
            for st in req['stmts']:
                cur = conn.execute(st['sql'], st.get('params', []))
                res.append({'results': [dict(r) for r in cur.fetchall()], 'meta': {'changes': cur.rowcount}})
            conn.commit()
            out = {'ok': True, 'results': res}
        else:
            out = {'ok': False, 'error': 'unknown op'}
    except Exception as e:
        out = {'ok': False, 'error': str(e)}
    sys.stdout.write(json.dumps(out) + '\\n')
    sys.stdout.flush()
`;

function makeSqliteD1() {
  const child = spawn("python3", ["-u", "-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const pending = [];
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const p = pending.shift();
      if (!p) continue;
      const parsed = JSON.parse(line);
      if (!parsed.ok) p.reject(new Error(parsed.error));
      else p.resolve(parsed);
    }
  });
  const rpc = (payload) => new Promise((resolve, reject) => {
    pending.push({ resolve, reject });
    child.stdin.write(JSON.stringify(payload) + "\n");
  });
  const makeStmt = (sql, params = []) => ({
    sql,
    params,
    bind(...p) { return makeStmt(sql, p); },
    async run() { const r = await rpc({ op: "run", sql, params }); return { meta: { changes: r.changes } }; },
    async all() { const r = await rpc({ op: "all", sql, params }); return { results: r.results }; },
    async first() { const r = await rpc({ op: "all", sql, params }); return r.results[0] || null; }
  });
  return {
    exec: (sql) => rpc({ op: "exec", sql }),
    prepare: (sql) => makeStmt(sql),
    batch: async (stmts) => {
      const r = await rpc({ op: "batch", stmts: stmts.map((s) => ({ sql: s.sql, params: s.params })) });
      return r.results;
    },
    close: () => { try { child.kill(); } catch {} }
  };
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

class ToolError extends Error {}

function makeHarness(db) {
  let idSeq = 0;
  const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
  const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results || [];
  const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run();
  const newId = (prefix) => `${prefix}_${++idSeq}`;
  const nowIso = () => new Date().toISOString();
  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
  const fail = (status, code, message) => { throw new HttpError(status, code, message); };
  const readJson = async (req) => {
    try { return await req.json(); } catch { fail(400, "bad_json", "Invalid JSON body"); }
  };
  const projectBySlug = (env, slug) => one(env, "SELECT * FROM projects WHERE slug = ?", slug);
  const loadProject = async (env, slug) => {
    const p = await projectBySlug(env, slug);
    if (!p) fail(404, "not_found", "Project not found");
    return p;
  };
  const membershipOf = (env, projectId, userId) => {
    if (!userId) return Promise.resolve(null);
    return one(env, "SELECT * FROM memberships WHERE project_id = ? AND user_id = ?", projectId, userId);
  };
  const RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 };
  const can = (action, { user, membership }) => {
    const role = (!user || user.banned_at || !membership || membership.banned_at) ? "visitor" : membership.role;
    const r = RANK[role] || 0;
    if (action === "lead") return r >= 3;
    if (action === "owner") return r >= 4;
    return r >= 1;
  };
  const audit = async (env, { projectId = null, actorId = null, action, target = null, detail = null }) => {
    await run(
      env,
      "INSERT INTO audit_log (id, project_id, actor_id, action, target, detail) VALUES (?,?,?,?,?,?)",
      newId("aud"),
      projectId,
      actorId,
      action,
      target,
      detail ? JSON.stringify(detail) : null
    );
  };

  const routes = createHydraOpsRoutes({
    one, all, run, newId, nowIso, json, fail, readJson,
    loadProject, projectBySlug, membershipOf, can, audit
  });
  const env = { DB: db, APP_ORIGIN: ORIGIN, SESSION_SECRET: "test-seal-secret-2026" };

  async function handleApi(req, reqEnv, ctx, url, user) {
    const pathname = url.pathname.replace(/\/+$/, "");
    for (const [method, regex, handler] of routes) {
      if (method !== req.method) continue;
      const m = regex.exec(pathname);
      if (!m) continue;
      try {
        return await handler({ req, env: reqEnv, ctx, user, url }, ...m.slice(1));
      } catch (err) {
        if (err instanceof HttpError) {
          return json({ error: err.code, message: err.message }, err.status);
        }
        throw err;
      }
    }
    return json({ error: "not_found" }, 404);
  }

  async function call(method, path, { user = null, body = undefined, rawBody = undefined, headers = {} } = {}) {
    const reqHeaders = new Headers(headers);
    let payload;
    if (rawBody !== undefined) {
      payload = rawBody;
    } else if (body !== undefined) {
      reqHeaders.set("content-type", "application/json");
      payload = JSON.stringify(body);
    }
    const req = new Request(`${ORIGIN}${path}`, { method, headers: reqHeaders, body: payload });
    const res = await handleApi(req, env, { waitUntil: (p) => p }, new URL(req.url), user);
    return { status: res.status, data: await res.json() };
  }

  return { env, handleApi, call };
}

async function seedSpace(db) {
  await db.exec(BASE_SCHEMA_SQL);
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_lead", "lead_user", "Lead").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_mem", "member_user", "Member").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_out", "outsider", "Outsider").run();
  await db.prepare("INSERT INTO users (id, login, name, banned_at) VALUES (?,?,?,?)")
    .bind("u_ban", "banned_user", "Banned", "2026-01-01T00:00:00Z").run();
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)")
    .bind("p_aith", "aitherium", "Aitherium", "private").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)")
    .bind("p_aith", "u_lead", "lead").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)")
    .bind("p_aith", "u_mem", "member").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)")
    .bind("p_aith", "u_ban", "lead").run();
}

const LEAD = { id: "u_lead", login: "lead_user" };
const MEMBER = { id: "u_mem", login: "member_user" };
const OUTSIDER = { id: "u_out", login: "outsider" };
const BANNED = { id: "u_ban", login: "banned_user", banned_at: "2026-01-01T00:00:00Z" };

test("verifyHydraWebhookSignature enforces finite timestamp & blocks untimestamped fallthrough", async () => {
  const secret = "hydra-ops-secret-test-key-2026";
  const body = JSON.stringify({ head: "signxline", event_type: "offer.signed" });
  const now = 1750000000;
  const ts = String(now);
  const tsSig = await signHydraWebhook(body, secret, ts);
  const plainSig = await signHydraWebhook(body, secret, null);

  assert.equal(await verifyHydraWebhookSignature(body, tsSig, ts, secret, { nowSeconds: now }), true);
  // Stale timestamp (> 300s) rejected
  assert.equal(await verifyHydraWebhookSignature(body, tsSig, ts, secret, { nowSeconds: now + 301 }), false);
  // Non-finite timestamps rejected
  for (const badTs of ["NaN", "Infinity", "-Infinity", "", "abc", "-5", "0"]) {
    const badSig = await signHydraWebhook(body, secret, badTs);
    assert.equal(await verifyHydraWebhookSignature(body, badSig, badTs, secret, { nowSeconds: now }), false);
  }
  // CRITICAL: plain untimestamped HMAC MUST fail when timestamp header is present!
  assert.equal(await verifyHydraWebhookSignature(body, plainSig, ts, secret, { nowSeconds: now }), false);
  // Missing timestamp rejected when requireTimestamp=true
  assert.equal(await verifyHydraWebhookSignature(body, plainSig, null, secret, { nowSeconds: now, requireTimestamp: true }), false);
});

test("fail-closed 401/403 RBAC across all routes and hard T2 floor on PUT /policy", async () => {
  const db = makeSqliteD1();
  try {
    await seedSpace(db);
    const { call } = makeHarness(db);

    // Unauthenticated & banned -> 401
    for (const u of [null, BANNED]) {
      assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/brief", { user: u })).status, 401);
      assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/policy", { user: u })).status, 401);
      assert.equal((await call("PUT", "/api/projects/aitherium/hydra-ops/policy", { user: u, body: {} })).status, 401);
      assert.equal((await call("POST", "/api/projects/aitherium/hydra-ops/brief/approve-batch", { user: u, body: {} })).status, 401);
      assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/receipts", { user: u })).status, 401);
      assert.equal((await call("POST", "/api/projects/aitherium/hydra-ops/receipts/rcpt_1/rollback", { user: u, body: {} })).status, 401);
    }

    // Outsider -> 403 on all routes
    assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/brief", { user: OUTSIDER })).status, 403);
    assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/policy", { user: OUTSIDER })).status, 403);
    assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/receipts", { user: OUTSIDER })).status, 403);

    // Member can read brief/policy/receipts, but gets 403 on all lead-gated mutations
    assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/brief", { user: MEMBER })).status, 200);
    assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/policy", { user: MEMBER })).status, 200);
    assert.equal((await call("GET", "/api/projects/aitherium/hydra-ops/receipts", { user: MEMBER })).status, 200);
    assert.equal((await call("PUT", "/api/projects/aitherium/hydra-ops/policy", { user: MEMBER, body: { playbook: "ticket_to_kb", tier: "T0" } })).status, 403);
    assert.equal((await call("POST", "/api/projects/aitherium/hydra-ops/brief/approve-batch", { user: MEMBER, body: {} })).status, 403);
    assert.equal((await call("POST", "/api/projects/aitherium/hydra-ops/decisions/d-abcd2345/resolve", { user: MEMBER, body: { action: "approve" } })).status, 403);
    assert.equal((await call("POST", "/api/projects/aitherium/hydra-ops/receipts/rcpt_1/rollback", { user: MEMBER, body: {} })).status, 403);

    // Hard T2 safety floors NEVER lowered even by Lead!
    for (const pb of HYDRA_HARD_T2_PLAYBOOKS) {
      for (const lowTier of ["T0", "T1"]) {
        const res = await call("PUT", "/api/projects/aitherium/hydra-ops/policy", {
          user: LEAD,
          body: { playbook: pb, tier: lowTier }
        });
        assert.equal(res.status, 403);
        assert.equal(res.data.error, "hard_t2_floor_violation");
      }
    }

    // Lead can configure webhook secret (never exposed raw!) and set non-floored playbook to T0
    const rawSecret = "hydra-super-webhook-secret-998877";
    const putOk = await call("PUT", "/api/projects/aitherium/hydra-ops/policy", {
      user: LEAD,
      body: { playbook: "ticket_to_kb", tier: "T0", webhook_secret: rawSecret }
    });
    assert.equal(putOk.status, 200);
    assert.equal(putOk.data.policies.ticket_to_kb.tier, "T0");
    assert.equal(putOk.data.webhook.configured, true);
    assert.ok(!JSON.stringify(putOk.data).includes(rawSecret));
  } finally {
    db.close();
  }
});

test("end-to-end event ingress, dedup, surprise escalation, T1 batch vs T2 block, rollback, Earned Autonomy & MCP", async () => {
  const db = makeSqliteD1();
  try {
    await seedSpace(db);
    const { env, handleApi, call } = makeHarness(db);
    const secret = "hydra-e2e-webhook-secret-2026";

    // Unconfigured secret -> 401 fail-closed
    const noSec = await call("POST", "/api/projects/aitherium/hydra-ops/events", {
      rawBody: JSON.stringify({ head: "signxline", event_type: "offer.signed" })
    });
    assert.equal(noSec.status, 401);

    // Configure webhook secret + set ticket_to_kb = T0
    await call("PUT", "/api/projects/aitherium/hydra-ops/policy", {
      user: LEAD,
      body: { playbook: "ticket_to_kb", tier: "T0", webhook_secret: secret }
    });

    async function sendSignedEvent(obj, { idemKey = "", headerIdem = "", overrideSig = null, overrideTs = null } = {}) {
      const payloadObj = idemKey ? { ...obj, idempotency_key: idemKey } : obj;
      const rawBody = JSON.stringify(payloadObj);
      const ts = overrideTs !== null ? overrideTs : String(Math.floor(Date.now() / 1000));
      const sig = overrideSig !== null ? overrideSig : await signHydraWebhook(rawBody, secret, ts);
      const headers = {
        "content-type": "application/json",
        "x-hydra-signature": sig,
        "x-hydra-timestamp": ts
      };
      if (headerIdem) headers["x-idempotency-key"] = headerIdem;
      return call("POST", "/api/projects/aitherium/hydra-ops/events", { rawBody, headers });
    }

    // Invalid signature -> 401
    const badSig = await sendSignedEvent(
      { head: "signxline", event_type: "offer.signed" },
      { overrideSig: `sha256=${"a".repeat(64)}` }
    );
    assert.equal(badSig.status, 401);

    // Stale timestamp -> 401
    const stale = await sendSignedEvent(
      { head: "signxline", event_type: "offer.signed" },
      { overrideTs: "1000000" }
    );
    assert.equal(stale.status, 401);

    // 1) T0 silent auto execution (ticket_to_kb with low surprise)
    const t0Res = await sendSignedEvent(
      { head: "servidora", event_type: "incident.resolved", payload: { ticket_id: "INC-1", title: "Cache flush" }, world_model_surprise: 0.1 },
      { idemKey: "idem-t0-1" }
    );
    assert.equal(t0Res.status, 200);
    assert.equal(t0Res.data.status, "executed");
    assert.equal(t0Res.data.trust_tier, "T0");
    assert.equal(t0Res.data.receipt.hash_valid, true);

    // 2) High surprise >= 0.7 auto-escalates T0 to T2!
    const escRes = await sendSignedEvent(
      { head: "servidora", event_type: "incident.resolved", payload: { ticket_id: "INC-2", title: "Kernel panic" }, world_model_surprise: 0.82 },
      { idemKey: "idem-esc-1" }
    );
    assert.equal(escRes.status, 201);
    assert.equal(escRes.data.trust_tier, "T2");
    assert.equal(escRes.data.batch_approvable, false);

    // 3) T1 event (hire_to_onboard) + idempotency duplicate check
    const t1Res = await sendSignedEvent(
      { head: "signxline", event_type: "offer.signed", payload: { employee_name: "Grace Hopper", email: "grace@aitherium.com" } },
      { idemKey: "idem-t1-hire" }
    );
    assert.equal(t1Res.status, 201);
    assert.equal(t1Res.data.trust_tier, "T1");
    assert.equal(t1Res.data.batch_approvable, true);
    const t1DecisionId = t1Res.data.decision.id;

    const t1Dup = await sendSignedEvent(
      { head: "signxline", event_type: "offer.signed", payload: { employee_name: "Grace Hopper" } },
      { idemKey: "idem-t1-hire" }
    );
    assert.equal(t1Dup.status, 200);
    assert.equal(t1Dup.data.duplicate, true);
    assert.equal(t1Dup.data.decision_id, t1DecisionId);

    // SECURITY REGRESSION: Replaying the exact same signed T0 webhook with a spoofed/different
    // unsigned X-Idempotency-Key header MUST still deduplicate (zero duplicate executions)!
    const replayPayload = {
      head: "servidora",
      event_type: "incident.resolved",
      payload: { ticket_id: "INC-REPLAY", title: "Unsigned header bypass test" },
      world_model_surprise: 0.05
    };
    const replayRaw = JSON.stringify(replayPayload);
    const replayTs = String(Math.floor(Date.now() / 1000));
    const replaySig = await signHydraWebhook(replayRaw, secret, replayTs);
    const firstReplay = await call("POST", "/api/projects/aitherium/hydra-ops/events", {
      rawBody: replayRaw,
      headers: {
        "content-type": "application/json",
        "x-hydra-signature": replaySig,
        "x-hydra-timestamp": replayTs,
        "x-idempotency-key": "spoofed-header-1"
      }
    });
    assert.equal(firstReplay.status, 200);
    assert.equal(firstReplay.data.duplicate, false);

    const secondReplay = await call("POST", "/api/projects/aitherium/hydra-ops/events", {
      rawBody: replayRaw,
      headers: {
        "content-type": "application/json",
        "x-hydra-signature": replaySig,
        "x-hydra-timestamp": replayTs,
        "x-idempotency-key": "spoofed-header-2"
      }
    });
    assert.equal(secondReplay.status, 200);
    assert.equal(secondReplay.data.duplicate, true);
    assert.equal(secondReplay.data.receipt_id, firstReplay.data.receipt.id);

    // 4) Hard T2 event (terminate_kill_switch)
    const t2Res = await sendSignedEvent(
      { head: "serenehr", event_type: "employee.terminated", payload: { employee_id: "emp-7", email: "ex@aitherium.com" } },
      { idemKey: "idem-t2-term" }
    );
    assert.equal(t2Res.status, 201);
    assert.equal(t2Res.data.trust_tier, "T2");
    assert.equal(t2Res.data.batch_approvable, false);
    const t2DecisionId = t2Res.data.decision.id;

    // Brief shows 1 pending T1, 2 urgent T2 (escalated + terminate), 2 overnight T0 receipts
    const brief1 = await call("GET", "/api/projects/aitherium/hydra-ops/brief", { user: MEMBER });
    assert.equal(brief1.status, 200);
    assert.equal(brief1.data.summary.t1_pending, 1);
    assert.equal(brief1.data.summary.t2_urgent, 2);
    assert.equal(brief1.data.summary.t0_overnight, 2);

    // CRITICAL: Attempting to include T2 in approve-batch fails closed with 403!
    const badBatch = await call("POST", "/api/projects/aitherium/hydra-ops/brief/approve-batch", {
      user: LEAD,
      body: { decision_ids: [t1DecisionId, t2DecisionId] }
    });
    assert.equal(badBatch.status, 403);
    assert.equal(badBatch.data.error, "t2_batch_forbidden");

    // Default batch approve executes ONLY the T1 card, leaving T2 cards untouched!
    const okBatch = await call("POST", "/api/projects/aitherium/hydra-ops/brief/approve-batch", {
      user: LEAD,
      body: {}
    });
    assert.equal(okBatch.status, 200);
    assert.equal(okBatch.data.approved_count, 1);

    // Individually resolve T2 card with approve -> executes + seals chained receipt
    const resolveT2 = await call("POST", `/api/projects/aitherium/hydra-ops/decisions/${t2DecisionId}/resolve`, {
      user: LEAD,
      body: { action: "approve", note: "Verified with HR" }
    });
    assert.equal(resolveT2.status, 200);
    assert.equal(resolveT2.data.decision.status, "approved");
    assert.equal(resolveT2.data.receipt.hash_valid, true);
    const termReceiptId = resolveT2.data.receipt.id;

    // Double resolution fails closed with 409
    const dupResolve = await call("POST", `/api/projects/aitherium/hydra-ops/decisions/${t2DecisionId}/resolve`, {
      user: LEAD,
      body: { action: "reject" }
    });
    assert.equal(dupResolve.status, 409);

    // Receipts list & 1-click rollback (R1 -> R2 -> rollback R1 -> R3 preserves unbroken SHA-256 chain!)
    const rcpts = await call("GET", "/api/projects/aitherium/hydra-ops/receipts", { user: MEMBER });
    assert.equal(rcpts.status, 200);
    assert.equal(rcpts.data.count, 4);
    assert.ok(rcpts.data.receipts.every((r) => r.hash_valid === true));

    const r1HashBefore = firstReplay.data.receipt.receipt_hash;
    const r2Before = rcpts.data.receipts.find((r) => r.prev_hash === r1HashBefore);
    assert.ok(r2Before, "R2 should chain off R1");
    const headBeforeRb = rcpts.data.receipts[0].receipt_hash;

    const rb = await call("POST", `/api/projects/aitherium/hydra-ops/receipts/${firstReplay.data.receipt.id}/rollback`, {
      user: LEAD,
      body: { reason: "Chain preservation rollback test" }
    });
    assert.equal(rb.status, 200);
    assert.equal(rb.data.receipt.status, "rolled_back");
    assert.equal(rb.data.receipt.hash_valid, true);
    // R1's sealed hash is immutable; RB chains off true chain head!
    assert.equal(rb.data.receipt.receipt_hash, r1HashBefore);
    assert.equal(rb.data.rollback_receipt.prev_hash, headBeforeRb);
    assert.equal(rb.data.rollback_receipt.target_receipt_id, firstReplay.data.receipt.id);
    assert.equal(rb.data.rollback_receipt.target_receipt_hash, r1HashBefore);
    assert.equal(rb.data.rollback_receipt.hash_valid, true);

    // Subsequent execution R3 chains cleanly off RB!
    const r3Res = await sendSignedEvent(
      { head: "servidora", event_type: "incident.resolved", payload: { ticket_id: "INC-AFTER-RB" }, world_model_surprise: 0.05 },
      { idemKey: "idem-after-rb" }
    );
    assert.equal(r3Res.status, 200);
    assert.equal(r3Res.data.receipt.prev_hash, rb.data.rollback_receipt.receipt_hash);

    // Verify ALL receipts in the chain remain hash_valid and unbroken!
    const rcptsAfter = await call("GET", "/api/projects/aitherium/hydra-ops/receipts", { user: MEMBER });
    assert.equal(rcptsAfter.data.count, 6);
    assert.ok(rcptsAfter.data.receipts.every((r) => r.hash_valid === true));

    // Double rollback -> 409
    const dupRb = await call("POST", `/api/projects/aitherium/hydra-ops/receipts/${firstReplay.data.receipt.id}/rollback`, {
      user: LEAD,
      body: { reason: "again" }
    });
    assert.equal(dupRb.status, 409);

    // Rolling back a rollback receipt itself -> 409
    const rbOfRb = await call("POST", `/api/projects/aitherium/hydra-ops/receipts/${rb.data.rollback_receipt.id}/rollback`, {
      user: LEAD,
      body: { reason: "meta rollback" }
    });
    assert.equal(rbOfRb.status, 409);

    // Tampered receipt refuses rollback with 409 receipt_tampered
    const t0ReceiptId = t0Res.data.receipt.id;
    await db.prepare("UPDATE project_hydra_receipts SET playbook = 'tampered' WHERE id = ?").bind(t0ReceiptId).run();
    const tamperedRb = await call("POST", `/api/projects/aitherium/hydra-ops/receipts/${t0ReceiptId}/rollback`, {
      user: LEAD,
      body: { reason: "try tampered" }
    });
    assert.equal(tamperedRb.status, 409);
    assert.equal(tamperedRb.data.error, "receipt_tampered");

    // Earned Autonomy: 30 untouched approvals on deal_to_delivery unlocks T1 -> T0 prompt
    await db.prepare(
      `INSERT INTO project_hydra_autonomy
         (project_id, playbook, total_decisions, untouched_approvals, edited_approvals, rejections, updated_at)
       VALUES ('p_aith', 'deal_to_delivery', 29, 29, 0, 0, '2026-12-29T00:00:00Z')`
    ).run();
    const d30 = await sendSignedEvent(
      { head: "salescompel", event_type: "deal.closed_won", payload: { deal_id: "D-30", account_name: "OccupySaaS" } },
      { idemKey: "idem-deal-30" }
    );
    assert.equal(d30.status, 201);
    const resolved30 = await call("POST", `/api/projects/aitherium/hydra-ops/decisions/${d30.data.decision.id}/resolve`, {
      user: LEAD,
      body: { action: "approve" }
    });
    assert.equal(resolved30.data.earned_autonomy.promotion_eligible, true);
    assert.equal(resolved30.data.earned_autonomy.suggested_tier, "T0");

    // Accept 1-click promotion via PUT /policy
    const promoted = await call("PUT", "/api/projects/aitherium/hydra-ops/policy", {
      user: LEAD,
      body: { promote_playbook: "deal_to_delivery" }
    });
    assert.equal(promoted.status, 200);
    assert.equal(promoted.data.policies.deal_to_delivery.tier, "T0");

    // Hard T2 playbook promotion is forbidden even if autonomy row is 35/35
    await db.prepare(
      `INSERT INTO project_hydra_autonomy
         (project_id, playbook, total_decisions, untouched_approvals, edited_approvals, rejections, updated_at)
       VALUES ('p_aith', 'cve_to_patch', 35, 35, 0, 0, '2026-12-29T00:00:00Z')`
    ).run();
    const deniedPromote = await call("PUT", "/api/projects/aitherium/hydra-ops/policy", {
      user: LEAD,
      body: { promote_playbook: "cve_to_patch" }
    });
    assert.equal(deniedPromote.status, 403);
    assert.equal(deniedPromote.data.error, "hard_t2_floor_violation");

    // MCP & OpenAPI contract check
    assert.equal(HYDRA_HEADS.length, 10);
    assert.equal(HYDRA_PLAYBOOKS.length, 5);
    assert.equal(HYDRA_OPS_MCP_TOOLS.length, 4);
    assert.ok(HYDRA_OPS_OPENAPI_PATHS["/api/projects/{slug}/hydra-ops/brief"]);
    const mcpBrief = await handleHydraOpsMcpTool(
      "hydra_ops_morning_brief",
      { slug: "aitherium" },
      { env, ctx: {}, user: MEMBER, handleApi, appOrigin: () => ORIGIN, need: () => {}, ToolError }
    );
    assert.equal(mcpBrief.ok, true);
    assert.equal(mcpBrief.workspace, "aitherium");
  } finally {
    db.close();
  }
});

// node --test test/openaw-worldmodel.test.mjs
// Real-SQLite D1 tests for openAW closed-loop World Model demand & conversion learning.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { execFileSync } from "node:child_process";
import worker from "../src/worker.js";
import {
  OPENAW_WM_DOMAIN,
  buildDemandDescriptor,
  classifyOpenAwIntent,
  rewardForTransition,
} from "../src/workspace-worldmodel.js";

const ORIGIN = "https://www.openaw.org";
const BRIDGE_TOKEN = "test_genesis_bridge_secret_openaw_wm_01";

function makeSqliteD1() {
  const dbPath = `/tmp/openaw-wm-test-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`;
  const runPy = (op, sql, params = []) => {
    const out = execFileSync(
      "python3",
      [
        "-c",
        `import json, sqlite3, sys
p = json.loads(sys.stdin.read())
con = sqlite3.connect(p["db"])
con.row_factory = sqlite3.Row
cur = con.cursor()
try:
    cur.execute(p["sql"], p["params"])
    if p["op"] == "first":
        r = cur.fetchone()
        print(json.dumps({"ok": True, "val": dict(r) if r else None}))
    elif p["op"] == "all":
        print(json.dumps({"ok": True, "val": [dict(r) for r in cur.fetchall()]}))
    else:
        con.commit()
        print(json.dumps({"ok": True, "val": {"changes": cur.rowcount}}))
except Exception as e:
    print(json.dumps({"ok": False, "err": str(e)}))
finally:
    con.close()`,
      ],
      { input: JSON.stringify({ db: dbPath, op, sql, params }), encoding: "utf8" }
    );
    const parsed = JSON.parse(out);
    if (!parsed.ok) throw new Error(parsed.err || "sqlite error");
    return parsed.val;
  };
  return {
    cleanup() {
      try { fs.unlinkSync(dbPath); } catch {}
    },
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) { bound = args; return stmt; },
        async first() { return runPy("first", sql, bound); },
        async all() { return { results: runPy("all", sql, bound) }; },
        async run() { return { success: true, meta: runPy("run", sql, bound) }; },
      };
      return stmt;
    },
  };
}

test("Canonical intent classification, descriptor stability, and reward shaping", () => {
  assert.deepEqual(classifyOpenAwIntent("how much does enterprise team licensing cost?"), {
    intent: "pricing",
    wtp_signal: "team_scale",
  });
  assert.deepEqual(classifyOpenAwIntent("build a live app dashboard in React"), {
    intent: "build_app",
    wtp_signal: "none",
  });
  assert.deepEqual(classifyOpenAwIntent("self-host local llm on awnix GPU"), {
    intent: "linux_local",
    wtp_signal: "self_host",
  });

  const desc = buildDemandDescriptor({
    stage: "searched",
    auth: "guest",
    viewport: "mobile",
    mode: "ask",
    intent: "coding",
    depth: 4,
    outcome: "ok",
  });
  assert.equal(desc, "stage=searched|auth=guest|vp=mobile|mode=ask|intent=coding|depth=3+|outcome=ok");
  assert.equal(rewardForTransition("signup_complete", "ok"), 1.0);
  assert.equal(rewardForTransition("ask_submit", "error"), -0.8);
  assert.equal(rewardForTransition("ask_submit", "quota_hit"), 0.5);
  assert.equal(rewardForTransition("bounce_after_answer", "ok"), -0.25);
});

test("POST /api/wm/event records transition, rejects cross-origin & invalid actions, and pushes live to Genesis->WorldModel", async () => {
  const db = makeSqliteD1();
  const pushed = [];
  const pending = [];
  const ctx = { waitUntil(p) { pending.push(p); } };
  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    API_ORIGIN: "https://api.aitherium.com",
    GENESIS_INTERNAL_TOKEN: BRIDGE_TOKEN,
    __WM_FETCH: async (url, init) => {
      pushed.push({ url: String(url), auth: init.headers.authorization, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ ok: true, observed: 7, surprise: 0.412, journaled: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  };
  try {
    // 1. Cross-origin blocked (403)
    const badOrigin = await worker.fetch(
      new Request(`${ORIGIN}/api/wm/event`, {
        method: "POST",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: JSON.stringify({ action: "copy_answer" }),
      }),
      env,
      ctx
    );
    assert.equal(badOrigin.status, 403);

    // 2. Unknown action rejected (400)
    const badAction = await worker.fetch(
      new Request(`${ORIGIN}/api/wm/event`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ action: "drop_table_users" }),
      }),
      env,
      ctx
    );
    assert.equal(badAction.status, 400);

    // 3. Valid event stored & pushed live with Bearer token and zero PII
    const okRes = await worker.fetch(
      new Request(`${ORIGIN}/api/wm/event`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json", "user-agent": "Mozilla/5.0 iPhone Mobile" },
        body: JSON.stringify({ action: "click_create_agent", mode: "ask", intent: "agent_create", depth: 1 }),
      }),
      env,
      ctx
    );
    assert.equal(okRes.status, 202);
    await Promise.all(pending);

    assert.equal(pushed.length, 1);
    assert.equal(pushed[0].url, "https://api.aitherium.com/openaw/worldmodel/observe");
    assert.equal(pushed[0].auth, `Bearer ${BRIDGE_TOKEN}`);
    assert.equal(pushed[0].body.domain, OPENAW_WM_DOMAIN);
    assert.equal(pushed[0].body.action, "click_create_agent");
    assert.equal(pushed[0].body.reward, 0.7);
    assert.match(pushed[0].body.next_obs, /stage=engaged\|auth=guest\|vp=mobile\|mode=ask\|intent=agent_create\|depth=1\|outcome=ok/);

    // 4. Fail-closed 401 on /api/wm/transitions & /api/wm/demand-summary without bridge token
    const unauthTrans = await worker.fetch(new Request(`${ORIGIN}/api/wm/transitions`), env, ctx);
    assert.equal(unauthTrans.status, 401);
    const unauthSum = await worker.fetch(new Request(`${ORIGIN}/api/wm/demand-summary`), env, ctx);
    assert.equal(unauthSum.status, 401);

    // 5. Authorized summary shows synced transition + real surprise score
    const sumRes = await worker.fetch(
      new Request(`${ORIGIN}/api/wm/demand-summary`, {
        headers: { authorization: `Bearer ${BRIDGE_TOKEN}` },
      }),
      env,
      ctx
    );
    assert.equal(sumRes.status, 200);
    const sum = await sumRes.json();
    assert.equal(sum.totals.total_transitions, 1);
    assert.equal(sum.totals.synced_to_wm, 1);
    assert.equal(sum.by_intent[0].intent, "agent_create");
    assert.equal(sum.by_intent[0].mean_surprise, 0.412);

    // 6. Ack + push learned policy back from AitherWorldModel -> served by /api/wm/next-best
    const ackRes = await worker.fetch(
      new Request(`${ORIGIN}/api/wm/transitions/ack`, {
        method: "POST",
        headers: { authorization: `Bearer ${BRIDGE_TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify({
          acked: [],
          policies: [
            {
              state_key: "agent_create|ask",
              recommended_action: "click_create_agent",
              confidence: 0.91,
              rationale: "Learned by AitherWorldModel",
              observations: 42,
            },
          ],
        }),
      }),
      env,
      ctx
    );
    assert.equal(ackRes.status, 200);

    const nbRes = await worker.fetch(new Request(`${ORIGIN}/api/wm/next-best?intent=agent_create&mode=ask&vp=mobile`), env, ctx);
    assert.equal(nbRes.status, 200);
    const nb = await nbRes.json();
    assert.equal(nb.source, "aither-world-model");
    assert.equal(nb.recommended_action, "click_create_agent");
    assert.equal(nb.confidence, 0.91);
    assert.equal(nb.observations, 42);
  } finally {
    db.cleanup();
  }
});

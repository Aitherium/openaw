// node --test cloudflare/openaw-app/test/workspace-workloads.test.mjs
// Real SQLite D1 tests for /api/ops/workloads (fail-closed owner/admin auth, CSRF,
// strict action allowlist, strict wake-name regex, zero fake numbers / explicit
// unavailable state, upstream proxy, OpenAPI, and frontend CSP/theme hygiene).

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.js";
import { OPENAW_BUILD_META } from "../src/build-meta.js";
import {
  WORKLOAD_ALLOWED_ACTIONS,
  WORKLOAD_WAKE_NAME_RE,
  validateWorkloadActionBody,
  resolveOpsWorkloadsOrigin,
  handleOpsWorkloadsRoute,
} from "../src/workspace-workloads.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(HERE, "..");
const PUBLIC_DIR = join(APP_ROOT, "public");
const ORIGIN = "https://www.openaw.org";

const SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  github_id INTEGER UNIQUE,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  gh_created_at TEXT,
  age_attested_at TEXT,
  tos_accepted_at TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT 'read',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT
);
`;

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req["op"]
    try:
        if op == "exec":
            conn.executescript(req["sql"])
            conn.commit()
            out = {"ok": True}
        elif op == "query":
            cur = conn.execute(req["sql"], req.get("args", []))
            mode = req["mode"]
            if mode == "first":
                row = cur.fetchone()
                out = {"ok": True, "result": dict(row) if row else None}
            elif mode == "all":
                rows = [dict(r) for r in cur.fetchall()]
                out = {"ok": True, "results": rows}
            else:
                conn.commit()
                out = {"ok": True, "changes": cur.rowcount}
        else:
            out = {"ok": False, "error": "bad op"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function makeSqliteD1() {
  const child = spawn("python3", ["-u", "-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const pending = [];
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      const next = pending.shift();
      if (!next) continue;
      const msg = JSON.parse(line);
      if (msg.ok) next.resolve(msg);
      else next.reject(new Error(msg.error));
    }
  });
  const call = (payload) =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });

  const db = {
    exec: (sql) => call({ op: "exec", sql }),
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) {
          args = a;
          return stmt;
        },
        first: async () => (await call({ op: "query", sql, args, mode: "first" })).result,
        all: async () => ({ results: (await call({ op: "query", sql, args, mode: "all" })).results }),
        run: async () => ({ meta: { changes: (await call({ op: "query", sql, args, mode: "run" })).changes } }),
      };
      return stmt;
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    close: () => child.kill(),
  };
  return db;
}

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const futureIso = () => new Date(Date.now() + 86400_000).toISOString();

const db = makeSqliteD1();
after(() => db.close());

await db.exec(SCHEMA_SQL);
// Owner / site admin ("david"), regular user ("alice"), banned owner ("wizzense")
await db
  .prepare("INSERT INTO users (id, github_id, login, name, banned_at) VALUES (?, ?, ?, ?, ?)")
  .bind("u_owner", 1001, "david", "David", null)
  .run();
await db
  .prepare("INSERT INTO users (id, github_id, login, name, banned_at) VALUES (?, ?, ?, ?, ?)")
  .bind("u_member", 1002, "alice", "Alice", null)
  .run();
await db
  .prepare("INSERT INTO users (id, github_id, login, name, banned_at) VALUES (?, ?, ?, ?, ?)")
  .bind("u_banned", 1003, "wizzense", "Banned Admin", "2026-12-01T00:00:00Z")
  .run();

const OWNER_SID = "sess_owner_workloads_0001";
const MEMBER_SID = "sess_member_workloads_0002";
const BANNED_SID = "sess_banned_workloads_0003";
await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(sha256(OWNER_SID), "u_owner", futureIso()).run();
await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(sha256(MEMBER_SID), "u_member", futureIso()).run();
await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(sha256(BANNED_SID), "u_banned", futureIso()).run();

const OWNER_PAT = "oaw_pat_owner_workloads_token_1234567890";
await db
  .prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
  .bind("tok_owner_1", "u_owner", "ops-cli", sha256(OWNER_PAT), "read,write", futureIso())
  .run();

function makeEnv(overrides = {}) {
  return {
    DB: db,
    APP_ORIGIN: ORIGIN,
    API_ORIGIN: "https://api.aitherium.com",
    ...overrides,
  };
}

test("validateWorkloadActionBody enforces strict action allowlist and wake-name regex", () => {
  assert.deepEqual([...WORKLOAD_ALLOWED_ACTIONS].sort(), ["pause_wake", "resume_wake", "run_wake_now"]);
  assert.equal(WORKLOAD_WAKE_NAME_RE.test("garg-film-mail-intake"), true);
  assert.equal(WORKLOAD_WAKE_NAME_RE.test("wake.v2_test-1"), true);

  for (const act of ["pause_wake", "resume_wake", "run_wake_now"]) {
    const ok = validateWorkloadActionBody({ action: act, name: "aither-host-disk-hygiene", extra: "ignored" });
    assert.deepEqual(ok, { ok: true, action: act, name: "aither-host-disk-hygiene" });
  }

  for (const badAct of ["", "exec", "shell", "delete_wake", "PAUSE_WAKE", null, 123]) {
    const r = validateWorkloadActionBody({ action: badAct, name: "valid-wake" });
    assert.equal(r.ok, false);
    assert.equal(r.code, "invalid_action");
  }

  for (const badName of ["", ".", "..", "../etc/passwd", "wake;id", "wake name", "wake/sub", "a".repeat(129), "wake$()"]) {
    const r = validateWorkloadActionBody({ action: "pause_wake", name: badName });
    assert.equal(r.ok, false);
    assert.equal(r.code, "invalid_wake_name");
  }

  assert.equal(resolveOpsWorkloadsOrigin({ API_ORIGIN: "https://aitherium.com" }), "https://api.aitherium.com");
  assert.equal(resolveOpsWorkloadsOrigin({ API_ORIGIN: "https://api.aitherium.com/" }), "https://api.aitherium.com");
  assert.equal(resolveOpsWorkloadsOrigin({ OPS_WORKLOADS_ORIGIN: "https://app.aitherium.com/" }), "https://app.aitherium.com");
});

test("fail-closed auth: unauth gets 401, non-owner & banned owner get 403, invalid methods get 405 — zero upstream calls", async () => {
  let upstreamCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    upstreamCalls++;
    return new Response("{}", { status: 200 });
  };
  try {
    const env = makeEnv();
    const ctx = { waitUntil() {} };

    // Unauthenticated GET & POST -> 401
    for (const method of ["GET", "POST"]) {
      const res = await worker.fetch(
        new Request(`${ORIGIN}/api/ops/workloads`, {
          method,
          headers: method === "POST" ? { "content-type": "application/json", "x-openaw-csrf": "1" } : {},
          body: method === "POST" ? JSON.stringify({ action: "pause_wake", name: "test-wake" }) : undefined,
        }),
        env,
        ctx
      );
      assert.equal(res.status, 401, `unauth ${method} must return 401`);
      assert.equal(res.headers.get("cache-control"), "no-store");
    }

    // Non-owner ("alice") GET & POST -> 403 (even if spoofing X-Actor/X-Roles headers!)
    for (const method of ["GET", "POST"]) {
      const res = await worker.fetch(
        new Request(`${ORIGIN}/api/ops/workloads`, {
          method,
          headers: {
            cookie: `__Host-oaw_s=${MEMBER_SID}`,
            "x-openaw-csrf": "1",
            "x-actor": "david",
            "x-roles": "owner,super_admin",
            ...(method === "POST" ? { "content-type": "application/json" } : {}),
          },
          body: method === "POST" ? JSON.stringify({ action: "pause_wake", name: "test-wake" }) : undefined,
        }),
        env,
        ctx
      );
      assert.equal(res.status, 403, `non-owner ${method} must return 403`);
    }

    // Banned owner ("wizzense") -> 403
    const bannedRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "GET",
        headers: { cookie: `__Host-oaw_s=${BANNED_SID}` },
      }),
      env,
      ctx
    );
    assert.equal(bannedRes.status, 403, "banned owner must return 403");

    // Unsupported method DELETE -> 405
    const delRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "DELETE",
        headers: { cookie: `__Host-oaw_s=${OWNER_SID}` },
      }),
      env,
      ctx
    );
    assert.equal(delRes.status, 405, "DELETE must return 405");

    // Cookie-session POST without CSRF header -> 403
    const noCsrfRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "POST",
        headers: {
          cookie: `__Host-oaw_s=${OWNER_SID}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "pause_wake", name: "test-wake" }),
      }),
      env,
      ctx
    );
    assert.equal(noCsrfRes.status, 403, "cookie POST without X-OpenAW-CSRF must return 403");

    // Cookie-session POST from cross-origin -> 403
    const evilOriginRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "POST",
        headers: {
          cookie: `__Host-oaw_s=${OWNER_SID}`,
          "x-openaw-csrf": "1",
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "pause_wake", name: "test-wake" }),
      }),
      env,
      ctx
    );
    assert.equal(evilOriginRes.status, 403, "cross-origin cookie POST must return 403");

    // Owner POST with invalid action or wake name -> 400 before touching upstream
    const badActRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "POST",
        headers: {
          cookie: `__Host-oaw_s=${OWNER_SID}`,
          "x-openaw-csrf": "1",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "rm_rf", name: "test-wake" }),
      }),
      env,
      ctx
    );
    assert.equal(badActRes.status, 400);

    const badNameRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "POST",
        headers: {
          cookie: `__Host-oaw_s=${OWNER_SID}`,
          "x-openaw-csrf": "1",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "pause_wake", name: "../evil;id" }),
      }),
      env,
      ctx
    );
    assert.equal(badNameRes.status, 400);

    assert.equal(upstreamCalls, 0, "zero upstream calls may occur on auth/CSRF/validation rejections");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("owner GET /api/ops/workloads proxies live telemetry, normalizes summary, never leaks openAW cookie, and returns explicit unavailable with null metrics on error", async () => {
  const seenRequests = [];
  const sampleUpstreamPayload = {
    ok: true,
    ts: "2026-12-29T23:25:00Z",
    window_s: 900,
    gpu_slots: {
      status: "ok",
      active_slots: 5,
      total_slots: 8,
      slots: [
        { id: 0, state: "prefill", is_processing: true, is_interactive: true, priority_label: "interactive", n_prompt: 9014, progress_pct: 26.1, age_s: 12.4, source: "mcpgw:awsh" },
      ],
    },
    gpu_health: {
      status: "ok",
      model: "aitherzeal-35b",
      active_slots: 5,
      total_slots: 8,
      queued_total: 1,
      pending_interactive: 1,
      prefill_tps: 582.0,
      decode_tps: 73.86,
      gpu_name: "NVIDIA GeForce RTX 5090",
      gpu_util_pct: 64,
      temp_c: 55,
    },
    rolling: {
      window_s: 900,
      total_calls: 42,
      total_ms: 184230.5,
      total_errors: 1,
      by_source: [
        { source: "mcpgw:awsh", calls: 18, total_ms: 94210.3, avg_ms: 5233.9, errors: 0, share_pct: 51.1, models: ["aitherzeal-35b"] },
      ],
    },
    wakes: {
      status: "ok",
      items: [
        { name: "aither-host-disk-hygiene", enabled: true, every: "2h", executor: "http", last_state: "ok", consecutive_failures: 0, last_why: "http_200" },
        { name: "garg-film-mail-intake", enabled: false, every: "15m", executor: "session", last_state: "failed", consecutive_failures: 434, last_why: "http_404" },
      ],
    },
  };

  let mode = "ok";
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (u, init) => {
    seenRequests.push({ url: String(u), headers: init && init.headers ? Object.fromEntries(new Headers(init.headers).entries()) : {}, method: init && init.method });
    if (mode === "network_error") throw new Error("ECONNREFUSED");
    if (mode === "unauth_upstream") return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify(sampleUpstreamPayload), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const env = makeEnv({ AITHER_OPS_BEARER_TOKEN: "aither_live_ops_secret_token_abcdefghijklmnopqrstuvwxyz" });
    const ctx = { waitUntil() {} };

    // 1. Live 200 snapshot
    const okRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads?window_s=900`, {
        method: "GET",
        headers: { cookie: `__Host-oaw_s=${OWNER_SID}` },
      }),
      env,
      ctx
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get("cache-control"), "no-store");
    const data = await okRes.json();
    assert.equal(data.ok, true);
    assert.equal(data.status, "ok");
    assert.equal(data.deep_link, "https://aitherium.com/workspace/ops");
    assert.equal(data.summary.active_slots, 5);
    assert.equal(data.summary.total_slots, 8);
    assert.equal(data.summary.prefill_tps, 582);
    assert.equal(data.summary.decode_tps, 73.86);
    assert.equal(data.summary.enabled_wakes, 1);
    assert.equal(data.summary.total_wakes, 2);
    assert.equal(data.summary.chronic_failing_wakes, 1);
    assert.equal(data.gpu_slots.slots.length, 1);
    assert.equal(data.rolling.by_source[0].source, "mcpgw:awsh");
    assert.equal(data.wakes.items.length, 2);

    // Verify openAW session cookie NEVER leaked upstream and UA is non-default
    assert.equal(seenRequests.length, 1);
    assert.equal(seenRequests[0].url, "https://api.aitherium.com/api/ops/workloads?window_s=900");
    assert.equal(seenRequests[0].headers["user-agent"], "openaw-worker/1.0");
    assert.equal(seenRequests[0].headers["cookie"] || "", "");
    assert.match(seenRequests[0].headers["authorization"] || "", /^Bearer aither_live_ops_secret_token_/);

    // 2. Network unreachable -> explicit status="unavailable" and NULL numeric fields (zero fake zeros)
    mode = "network_error";
    const downRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "GET",
        headers: { cookie: `__Host-oaw_s=${OWNER_SID}` },
      }),
      env,
      ctx
    );
    assert.equal(downRes.status, 200);
    const downData = await downRes.json();
    assert.equal(downData.ok, false);
    assert.equal(downData.status, "unavailable");
    assert.equal(downData.summary.active_slots, null);
    assert.equal(downData.summary.total_slots, null);
    assert.equal(downData.summary.prefill_tps, null);
    assert.equal(downData.summary.decode_tps, null);
    assert.equal(downData.summary.enabled_wakes, null);
    assert.equal(downData.summary.chronic_failing_wakes, null);
    assert.equal(downData.gpu_slots.status, "unavailable");
    assert.equal(downData.gpu_health.status, "unavailable");
    assert.equal(downData.rolling.status, "unavailable");
    assert.equal(downData.wakes.status, "unavailable");

    // 3. Upstream 401 -> explicit status="unavailable" + auth_required_upstream=true + null metrics
    mode = "unauth_upstream";
    const unauthUpRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "GET",
        headers: { cookie: `__Host-oaw_s=${OWNER_SID}` },
      }),
      makeEnv(),
      ctx
    );
    assert.equal(unauthUpRes.status, 200);
    const unauthUpData = await unauthUpRes.json();
    assert.equal(unauthUpData.status, "unavailable");
    assert.equal(unauthUpData.auth_required_upstream, true);
    assert.equal(unauthUpData.summary.active_slots, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("owner POST /api/ops/workloads forwards ONLY sanitized {action,name} and fails closed on upstream error", async () => {
  const sentBodies = [];
  let failUpstream = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (_u, init) => {
    sentBodies.push(JSON.parse(String(init.body || "{}")));
    if (failUpstream) return new Response(JSON.stringify({ error: "Auth required" }), { status: 401 });
    return new Response(JSON.stringify({ ok: true, applied: true }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const env = makeEnv({ AITHER_OPS_BEARER_TOKEN: "aither_live_ops_secret_token_abcdefghijklmnopqrstuvwxyz" });
    const ctx = { waitUntil() {} };

    for (const action of ["pause_wake", "resume_wake", "run_wake_now"]) {
      const res = await worker.fetch(
        new Request(`${ORIGIN}/api/ops/workloads`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${OWNER_PAT}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ action, name: "garg-film-mail-intake", malicious: "drop table", role: "super_admin" }),
        }),
        env,
        ctx
      );
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.action, action);
      assert.equal(body.name, "garg-film-mail-intake");
    }

    assert.deepEqual(sentBodies, [
      { action: "pause_wake", name: "garg-film-mail-intake" },
      { action: "resume_wake", name: "garg-film-mail-intake" },
      { action: "run_wake_now", name: "garg-film-mail-intake" },
    ]);

    // Upstream 401 on POST fails closed (503)
    failUpstream = true;
    const failRes = await worker.fetch(
      new Request(`${ORIGIN}/api/ops/workloads`, {
        method: "POST",
        headers: {
          cookie: `__Host-oaw_s=${OWNER_SID}`,
          "x-openaw-csrf": "1",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "pause_wake", name: "garg-film-mail-intake" }),
      }),
      env,
      ctx
    );
    assert.equal(failRes.status, 503);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("OpenAPI advertises /api/ops/workloads, /api/version has compiled marker, and UI files obey 0-hex & strict CSP hygiene", async () => {
  const env = makeEnv();
  const ctx = { waitUntil() {} };

  const specRes = await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), env, ctx);
  assert.equal(specRes.status, 200);
  const spec = await specRes.json();
  assert.ok(spec.paths["/api/ops/workloads"], "OpenAPI must document /api/ops/workloads");
  assert.ok(spec.paths["/api/ops/workloads"].get, "OpenAPI must document GET /api/ops/workloads");
  assert.ok(spec.paths["/api/ops/workloads"].post, "OpenAPI must document POST /api/ops/workloads");

  const verRes = await worker.fetch(new Request(`${ORIGIN}/api/version`), env, ctx);
  assert.equal(verRes.status, 200);
  const ver = await verRes.json();
  assert.equal(ver.build || ver.commit, OPENAW_BUILD_META.build || OPENAW_BUILD_META.commit);
  assert.match(ver.build || "", /^openaw-/, "/api/version build must carry a non-stale openaw-* compiled marker");

  const panelJs = readFileSync(join(PUBLIC_DIR, "workloads-panel.js"), "utf8");
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(panelJs), false, "workloads-panel.js must have 0 hardcoded hex colors");
  assert.equal(/innerHTML\s*=/.test(panelJs), false, "workloads-panel.js must not use innerHTML");
  assert.equal(/\bon(?:click|error|load|submit)\s*=/i.test(panelJs), false, "workloads-panel.js must have 0 inline event handlers");
  assert.ok(panelJs.includes("openaw-workloads-routines-v1"), "workloads-panel.js must carry compiled marker");
  assert.ok(panelJs.includes("https://aitherium.com/workspace/ops"), "workloads-panel.js must deep-link to aitherium.com/workspace/ops");
  assert.ok(panelJs.includes("Active GPU Slots"));
  assert.ok(panelJs.includes("Live GPU Slot Holders"));
  assert.ok(panelJs.includes("Top Consumers (Last 15m)"));
  assert.ok(panelJs.includes("Scheduled Routines (awrise wakes)"));
  assert.ok(panelJs.includes("pause_wake"));
  assert.ok(panelJs.includes("resume_wake"));
  assert.ok(panelJs.includes("run_wake_now"));

  const indexHtml = readFileSync(join(PUBLIC_DIR, "index.html"), "utf8");
  assert.match(indexHtml, /\/workloads-panel\.js\?v=[0-9a-zA-Z_-]+/, "index.html must load cache-busted workloads-panel.js");

  const paneJs = readFileSync(join(PUBLIC_DIR, "workspace-3pane.js"), "utf8");
  assert.ok(paneJs.includes('data-3tab="Workloads"'), "workspace-3pane.js must expose Workloads tab");
  assert.ok(paneJs.includes("OpenAWWorkloadsPanel"), "workspace-3pane.js must mount OpenAWWorkloadsPanel");

  const osJs = readFileSync(join(PUBLIC_DIR, "os-workstation.js"), "utf8");
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(osJs), false, "os-workstation.js must maintain 0 hardcoded hex colors");
  assert.ok(osJs.includes('id: "workloads"'), "os-workstation.js must register workloads core app");
  assert.ok(osJs.includes("OpenAWWorkloadsPanel"), "os-workstation.js must mount OpenAWWorkloadsPanel");

  const swarmsJs = readFileSync(join(PUBLIC_DIR, "workspace-swarms.js"), "utf8");
  assert.ok(swarmsJs.includes('st.subtab === "workloads"'), "workspace-swarms.js must expose workloads subtab");
  assert.ok(swarmsJs.includes("OpenAWWorkloadsPanel"), "workspace-swarms.js must mount OpenAWWorkloadsPanel");
});

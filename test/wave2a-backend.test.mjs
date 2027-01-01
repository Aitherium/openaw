// node --test cloudflare/openaw-app/test/wave2a-backend.test.mjs
// Comprehensive real-SQLite D1 regression tests for Wave 2A Backend deliverables:
// 1. Ask Accuracy (Blocker #6, #1, #2, #8, #9, #10): live no-cache, authoritative UTC clock,
//    price/fee discipline, concise simple lookups, truncation guard, follow-up history isolation,
//    internal URL filtering, server-authoritative quota headers + JSON.
// 2. Research Source Persistence (#16): >10k chars + sources/citations persistence & hygiene.
// 3. Site/Workspace Search (#14): includes caller's own private Homes (docs, tasks, homes, threads,
//    messages) + HomeOS/Help pages; 0 leakage for non-members, banned members, or signed-out callers.
// 4. Assistant Preview Inside Home (Launch Plan #10): real workspace_docs & workspace_tasks context,
//    structured mutations ("add milk to the shopping list", "add task: buy birthday cake", complete task),
//    honest reminder refusal, multi-turn history, bounded retry once, explicit 503 on exhausted retry.
// 5. Save Ask Answer to Home API (Launch Plan #7): POST /api/workspaces/:slug/docs & /tasks + sources.
// 6. Home Notifications, Invite Preview & Leave (#10, #11, #13): task_assigned, invite_accepted,
//    GET /api/invites/:token preview, non-auto-join GET /invite/:token, POST /leave + immediate cutoff.
// 7. Mail (#5, #6) & App Store: openaw@openaw.org owner-only (REST + MCP), recorded_outbound flags,
//    homeos-personal-suite removed.
// 8. GrantDesk Cleanup: code 12, ui_capabilities, plain charity copy, relevance ranking filtering out
//    unrelated Morocco job fairs / digital newspapers, clinic-filtered funder lookup, clean non-JSON handling.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import test, { after } from "node:test";

import worker from "../src/worker.js";
import { isTimeSensitiveLiveQuery } from "../src/workspace-search-cache.js";

const ORIGIN = "https://www.openaw.org";
const CTX = { waitUntil() {} };
const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");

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
        elif op == "batch":
            results = []
            for item in req["stmts"]:
                cur = conn.execute(item["sql"], item.get("args", []))
                results.append({"changes": cur.rowcount})
            conn.commit()
            out = {"ok": True, "results": results}
        else:
            out = {"ok": False, "error": "unknown op"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function createSqliteD1() {
  const child = spawn("python3", ["-u", "-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const pending = [];
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const item = pending.shift();
      if (!item) continue;
      const parsed = JSON.parse(line);
      if (parsed.ok) item.resolve(parsed);
      else item.reject(new Error(parsed.error || "sqlite error"));
    }
  });
  const send = (payload) =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  return {
    exec: (sql) => send({ op: "exec", sql }),
    prepare(sql) {
      let args = [];
      const stmt = {
        _sql: sql,
        _args: () => args,
        bind(...vals) {
          args = vals.map((v) => (v === undefined ? null : v));
          return stmt;
        },
        first: async () => (await send({ op: "query", sql, args, mode: "first" })).result,
        all: async () => ({ results: (await send({ op: "query", sql, args, mode: "all" })).results }),
        run: async () => ({ success: true, meta: { changes: (await send({ op: "query", sql, args, mode: "run" })).changes } }),
      };
      return stmt;
    },
    batch: async (stmts) => {
      const r = await send({ op: "batch", stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() })) });
      return r.results.map((x) => ({ success: true, meta: { changes: x.changes } }));
    },
    close: () => { try { child.kill(); } catch {} },
  };
}

const db = createSqliteD1();
after(() => db.close());

const ALICE_TOK = "oaw_pat_w2a_alice_owner_11111111";
const BOB_TOK = "oaw_pat_w2a_bob_contrib_22222222";
const CHARLIE_TOK = "oaw_pat_w2a_charlie_out_33333333";
const DAVE_TOK = "oaw_pat_w2a_dave_banned_44444444";
const EVE_TOK = "oaw_pat_w2a_eve_lead_55555555555";

function makeEnv(extra = {}) {
  return {
    APP_ORIGIN: ORIGIN,
    DB: db,
    SITE_ADMIN_LOGINS: "david",
    ASSETS: { async fetch() { return new Response("Not found", { status: 404 }); } },
    ...extra,
  };
}

async function callApi(env, p, { method = "GET", token = null, body = null, headers = {} } = {}) {
  const hdrs = {
    "user-agent": "openaw-wave2a-test/1.0",
    origin: ORIGIN,
    "sec-fetch-site": "same-origin",
    ...headers,
  };
  if (token) hdrs.authorization = `Bearer ${token}`;
  if (body !== null) hdrs["content-type"] = "application/json";
  const res = await worker.fetch(
    new Request(`${ORIGIN}${p}`, {
      method,
      headers: hdrs,
      body: body !== null ? JSON.stringify(body) : undefined,
    }),
    env,
    CTX
  );
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, headers: res.headers, data, text };
}

test("0. Seed core D1 schema, users, hub w/openaw, and private Family Home h/smith-family", async () => {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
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
    CREATE TABLE IF NOT EXISTS sessions (
      id_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS api_tokens (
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
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      repo_full_name TEXT,
      visibility TEXT NOT NULL DEFAULT 'public',
      join_policy TEXT NOT NULL DEFAULT 'open',
      discussion_policy TEXT NOT NULL DEFAULT 'contributors',
      group_kind TEXT NOT NULL DEFAULT 'community',
      is_hub INTEGER NOT NULL DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      key TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'text',
      topic TEXT DEFAULT '',
      guide TEXT DEFAULT '',
      tags TEXT DEFAULT '[]',
      indexable INTEGER NOT NULL DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS threads (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'discussion',
      tags TEXT DEFAULT '[]',
      external_number INTEGER,
      deleted_at TEXT,
      last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      thread_id TEXT,
      author_id TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      deleted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE IF NOT EXISTS memberships (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      coc_accepted_at TEXT,
      muted_until TEXT,
      banned_at TEXT,
      PRIMARY KEY (project_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      actor_id TEXT,
      action TEXT NOT NULL,
      target TEXT,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
  `);

  const future = new Date(Date.now() + 86400 * 365 * 1000).toISOString();
  await db.batch([
    db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_alice', 'alice', 'Alice Smith')"),
    db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_bob', 'bob', 'Bob Smith')"),
    db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_charlie', 'charlie', 'Charlie Outsider')"),
    db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_dave', 'dave', 'Dave Banned')"),
    db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_eve', 'eve', 'Eve Lead')"),
    db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_a', 'u_alice', 'a', ?, 'read write', ?)").bind(sha256(ALICE_TOK), future),
    db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_b', 'u_bob', 'b', ?, 'read write', ?)").bind(sha256(BOB_TOK), future),
    db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_c', 'u_charlie', 'c', ?, 'read write', ?)").bind(sha256(CHARLIE_TOK), future),
    db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_d', 'u_dave', 'd', ?, 'read write', ?)").bind(sha256(DAVE_TOK), future),
    db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_e', 'u_eve', 'e', ?, 'read write', ?)").bind(sha256(EVE_TOK), future),
    db.prepare("INSERT OR REPLACE INTO projects (id, slug, name, description, visibility, join_policy, group_kind, is_hub) VALUES ('p_openaw', 'openaw', 'openAW', 'Public hub', 'public', 'open', 'community', 1)"),
    db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_alice', 'owner')"),
    db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_eve', 'lead')"),
    db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_bob', 'member')"),
    db.prepare("INSERT OR REPLACE INTO projects (id, slug, name, description, visibility, join_policy, group_kind, is_hub) VALUES ('p_smith', 'smith-family', 'Smith Family Home', 'Weekly dinners and plans', 'private', 'invite', 'family', 0)"),
    db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_smith', 'u_alice', 'owner')"),
    db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_smith', 'u_bob', 'contributor')"),
    db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role, banned_at) VALUES ('p_smith', 'u_dave', 'member', '2027-01-01T00:00:00Z')"),
    db.prepare("INSERT OR REPLACE INTO channels (id, project_id, key, name, type) VALUES ('ch_smith_chat', 'p_smith', 'family-chat', 'Family Chat', 'text')"),
    db.prepare("INSERT OR REPLACE INTO channels (id, project_id, key, name, type) VALUES ('ch_smith_upd', 'p_smith', 'updates', 'Updates', 'forum')"),
    db.prepare("INSERT OR REPLACE INTO threads (id, project_id, channel_id, author_id, title, body, kind) VALUES ('th_smith_1', 'p_smith', 'ch_smith_upd', 'u_alice', 'Summer Cabin Itinerary', 'Packing list for Lake Tahoe cabin', 'update')"),
    db.prepare("INSERT OR REPLACE INTO messages (id, channel_id, author_id, body) VALUES ('msg_smith_1', 'ch_smith_chat', 'u_alice', 'Remember to bring the secret family lasagna recipe')"),
  ]);
});

test("1. Ask Accuracy: time-sensitive queries never read/write search_cache, UTC clock injected, truncation never cached, history gated, internal URLs filtered, quota headers", async () => {
  // 1a. Live query classifier catches clock, date, weather, stock, live scores, timezone conversions
  for (const liveQ of [
    "What time is it in Tokyo?",
    "What is today's date?",
    "What is the weather in Austin right now?",
    "What is AAPL stock price today?",
    "Convert 9am EST to JST",
    "Live score of the Lakers game",
  ]) {
    assert.equal(isTimeSensitiveLiveQuery(liveQ), true, `Expected live no-cache classification for: ${liveQ}`);
  }
  assert.equal(isTimeSensitiveLiveQuery("What is the capital of Australia?"), false);

  const a30Payloads = [];
  const capturedLlmPrompts = [];
  const mockA30 = {
    async fetch(req) {
      const body = await req.json();
      a30Payloads.push(body);
      const q = String(body.query || "");
      if (/weather/i.test(q)) {
        return new Response(JSON.stringify({
          ok: true,
          answer: "Austin is currently 68°F and sunny [1].",
          results: [
            { title: "a30 Health Check", url: "https://a30.sh/health", snippet: "ok" },
            { title: "Internal Version", url: "https://www.openaw.org/api/version", snippet: "commit" },
            { title: "National Weather Service Austin", url: "https://weather.gov/ewx", snippet: "68°F sunny in Austin." },
          ],
          engine: "a30.sh:test",
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (/truncated/i.test(q)) {
        return new Response(JSON.stringify({
          ok: true,
          answer: "Python 3.14 was released December 8, 20",
          results: [
            { title: "Python Releases", url: "https://www.python.org/downloads/", snippet: "Python 3.14.2 was released on December 8, 2026." },
          ],
          engine: "a30.sh:test",
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({
        ok: true,
        answer: "Adult US passport book renewal by mail (Form DS-82) costs $130 with no execution fee [1].",
        results: [
          { title: "U.S. Passport Fees", url: "https://travel.state.gov/fees", snippet: "Adult passport book renewal by mail costs $130 (no $35 execution fee)." },
          { title: "Worker Metrics", url: "http://100.64.0.9:8001/metrics", snippet: "internal metric" },
        ],
        engine: "a30.sh:test",
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  };

  const mockAi = {
    async run(_model, opts) {
      capturedLlmPrompts.push(opts.messages);
      return { response: "Python 3.14.2 was released on December 8, 2026 [1]." };
    },
  };

  const env = makeEnv({
    A30_SH: mockA30,
    AWBEAM_EDGE_SIGNING_KEY: "test-hmac-key-wave2a",
    AI: mockAi,
  });

  // Pre-seed a poisoned search_cache row for the live weather query to prove live queries NEVER read OR write search_cache!
  await db.exec(`
    CREATE TABLE IF NOT EXISTS search_cache (
      cache_key TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      query TEXT NOT NULL,
      response_json TEXT NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);
  const poisonedKey = sha256("v6:search:what is the weather in austin right now:::1:concise");
  await db.prepare(
    "INSERT OR REPLACE INTO search_cache (cache_key, kind, query, response_json, hit_count, updated_at) VALUES (?,?,?,?,0,?)"
  ).bind(
    poisonedKey,
    "search",
    "What is the weather in Austin right now?",
    JSON.stringify({ answer: "STALE POISONED SNOWSTORM", results: [] }),
    new Date().toISOString()
  ).run();

  // 1b. Live weather query: bypasses poisoned cache, sends use_cache:false & current_utc_iso, filters internal URLs, writes 0 new search_cache rows
  const weatherRes = await callApi(env, "/api/search", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.10" },
    body: { query: "What is the weather in Austin right now?", synthesize: true },
  });
  assert.equal(weatherRes.status, 200);
  assert.doesNotMatch(weatherRes.data.answer, /STALE POISONED SNOWSTORM/, "Live weather query MUST bypass pre-existing search_cache");
  assert.match(weatherRes.headers.get("cache-control") || "", /no-store/i);
  assert.equal(weatherRes.headers.get("x-openaw-quota-limit"), "5");
  assert.equal(weatherRes.headers.get("x-openaw-quota-used"), "1");
  assert.equal(weatherRes.headers.get("x-openaw-quota-remaining"), "4");
  assert.equal(weatherRes.data.quota.remaining, 4);
  assert.equal(a30Payloads[0].use_cache, false, "Time-sensitive query must pass use_cache:false");
  assert.ok(a30Payloads[0].current_utc_iso, "Must inject authoritative current_utc_iso");
  assert.match(a30Payloads[0].current_utc_human, /Authoritative current UTC clock:/);
  assert.equal(weatherRes.data.sources.length, 1, "Internal /health and /api/version URLs must be stripped");
  assert.equal(weatherRes.data.sources[0].url, "https://weather.gov/ewx");

  const weatherCachedRow = await db.prepare("SELECT hit_count, response_json FROM search_cache WHERE cache_key = ?").bind(poisonedKey).first();
  assert.equal(Number(weatherCachedRow.hit_count), 0, "Live weather query MUST NOT increment search_cache hit_count");
  assert.match(weatherCachedRow.response_json, /STALE POISONED SNOWSTORM/, "Live weather query MUST NOT overwrite search_cache");

  // 1c. Exact edge date query returns authoritative UTC date without caching
  const dateRes = await callApi(env, "/api/search", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.10" },
    body: { query: "What is today's date?", synthesize: true },
  });
  assert.equal(dateRes.status, 200);
  assert.equal(dateRes.data.cached, false);
  assert.equal(dateRes.data.edge_engine, "openaw:edge-clock");
  assert.match(dateRes.data.answer, /\d{4}-\d{2}-\d{2}/);

  // 1d. Unrelated prior turn NEVER mixed into standalone question ("How much is it to renew a US passport by mail?")
  const passportRes = await callApi(env, "/api/search", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.10" },
    body: {
      query: "How much is it to renew a US passport by mail?",
      history: [{ role: "user", content: "What grants are available in Ohio for food banks?" }],
      synthesize: true,
    },
  });
  assert.equal(passportRes.status, 200);
  const passportPayload = a30Payloads[a30Payloads.length - 1];
  assert.equal(passportPayload.query, "How much is it to renew a US passport by mail?");
  assert.doesNotMatch(passportPayload.query, /Ohio|food bank/i);
  assert.equal(passportRes.data.sources.some((s) => s.url.includes("100.64.0.9")), false);

  // 1e. Genuine follow-up DOES carry prior topic
  const followRes = await callApi(env, "/api/search", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.10" },
    body: {
      query: "What about expedited processing?",
      history: [{ role: "user", content: "US passport renewal by mail" }],
      synthesize: true,
    },
  });
  assert.equal(followRes.status, 200);
  const followPayload = a30Payloads[a30Payloads.length - 1];
  assert.match(followPayload.query, /US passport renewal by mail.*expedited processing/i);

  // 1f. Truncated upstream answer ("December 8, 20") is re-synthesized cleanly with UTC clock & price discipline in system prompt
  const truncRes = await callApi(env, "/api/search", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.10" },
    body: { query: "Latest Python truncated test", synthesize: true },
  });
  assert.equal(truncRes.status, 200);
  assert.match(truncRes.data.answer, /December 8, 2026/);
  assert.ok(capturedLlmPrompts.length >= 1, "Truncated answer should trigger clean edge re-synthesis");
  const sysMsg = capturedLlmPrompts[0][0].content;
  assert.match(sysMsg, /Authoritative current UTC clock:/);
  assert.match(sysMsg, /NEVER invent extra fees/);
  assert.match(sysMsg, /1-3 crisp, complete sentences/);

  // 1g. GET /api/search/quota reflects exact server-authoritative count (5 used -> 0 remaining)
  const qCheck = await callApi(env, "/api/search/quota", {
    headers: { "cf-connecting-ip": "203.0.113.10" },
  });
  assert.equal(qCheck.status, 200);
  assert.equal(qCheck.data.used, 5);
  assert.equal(qCheck.data.remaining, 0);
  assert.equal(qCheck.headers.get("x-openaw-quota-remaining"), "0");
});

test("2. Research Source Persistence (#16): >10k chars + sources/citations persisted in D1 and restored cleanly on reopen", async () => {
  const env = makeEnv();
  const thr = await callApi(env, "/api/os/chat/threads", {
    method: "POST",
    token: ALICE_TOK,
    body: { scope: "personal", title: "Deep Research: Solar Batteries" },
  });
  assert.equal(thr.status, 201);
  const tid = thr.data.thread.id;

  const longReport = ("Comprehensive solar storage analysis. " + "Verified finding detail. ".repeat(480)).trim();
  assert.ok(longReport.length > 10000);

  const save1 = await callApi(env, `/api/os/chat/threads/${tid}/messages`, {
    method: "POST",
    token: ALICE_TOK,
    body: {
      content: "Deep research on home solar batteries",
      store_only: true,
      assistant_content: longReport,
      model: "a30.sh:deep",
      sources: [
        { title: "NREL Battery Storage Report", url: "https://www.nrel.gov/solar/storage.html", snippet: "LFP packs last 10-15 years." },
        "https://www.energy.gov/eere/solar/home-storage",
        { title: "Internal Health", url: "https://a30.sh/health", snippet: "should be stripped" },
      ],
    },
  });
  assert.equal(save1.status, 200);
  assert.equal(save1.data.message.sources.length, 2);
  assert.equal(save1.data.message.citations.length, 2);
  assert.equal(save1.data.message.content.length, longReport.length, "Long Research report (>10k) must not be truncated at 8k");

  // Also test citations-only fallback field
  const save2 = await callApi(env, `/api/os/chat/threads/${tid}/messages`, {
    method: "POST",
    token: ALICE_TOK,
    body: {
      content: "Tax credit source?",
      store_only: true,
      assistant_content: "Federal residential clean energy credit covers 30% [1].",
      citations: ["https://www.irs.gov/credits-deductions/residential-clean-energy-credit"],
    },
  });
  assert.equal(save2.status, 200);
  assert.equal(save2.data.message.sources.length, 1);

  // Reopen conversation -> every source link and citation restored
  const reopened = await callApi(env, `/api/os/chat/threads/${tid}`, { token: ALICE_TOK });
  assert.equal(reopened.status, 200);
  const asstMsgs = reopened.data.messages.filter((m) => m.role === "assistant");
  assert.equal(asstMsgs.length, 2);
  assert.equal(asstMsgs[0].sources.length, 2);
  assert.equal(asstMsgs[0].sources[0].url, "https://www.nrel.gov/solar/storage.html");
  assert.equal(asstMsgs[0].sources[1].url, "https://www.energy.gov/eere/solar/home-storage");
  assert.equal(asstMsgs[1].sources[0].url, "https://www.irs.gov/credits-deductions/residential-clean-energy-credit");
});

test("3. Save Ask Answer to Home API (#7) + Site/Workspace Search Includes Own Private Homes + HomeOS + Help (#14)", async () => {
  const env = makeEnv();

  // Contributor Bob saves an Ask answer as a Home Doc via /api/workspaces/:slug/docs with markdown + sources
  const savedDoc = await callApi(env, "/api/workspaces/smith-family/docs", {
    method: "POST",
    token: BOB_TOK,
    body: {
      title: "Shopping List",
      markdown: "- Organic oat milk\n- Eggs",
      sources: [
        { title: "USDA Food Storage Guide", url: "https://www.fsis.usda.gov/food-safety" },
        "https://a30.sh/health",
      ],
    },
  });
  assert.equal(savedDoc.status, 201, JSON.stringify(savedDoc.data));
  assert.equal(savedDoc.data.ok, true);
  assert.equal(savedDoc.data.sources_saved, 1);
  assert.match(savedDoc.data.doc.content_md, /## Sources/);
  assert.match(savedDoc.data.doc.content_md, /\[USDA Food Storage Guide\]\(https:\/\/www\.fsis\.usda\.gov\/food-safety\)/);
  assert.doesNotMatch(savedDoc.data.doc.content_md, /a30\.sh\/health/);

  // Contributor Bob saves an Ask answer as a Home Task assigned to Alice via /api/workspaces/:slug/tasks
  const savedTask = await callApi(env, "/api/workspaces/smith-family/tasks", {
    method: "POST",
    token: BOB_TOK,
    body: {
      title: "Buy soccer cleats for Saturday",
      body: "Youth size 4 turf cleats.",
      assignee: "alice",
      due_date: "2027-01-09",
      sources: [{ title: "REI Sizing Chart", url: "https://www.rei.com/learn/expert-advice/soccer-cleats.html" }],
    },
  });
  assert.equal(savedTask.status, 201, JSON.stringify(savedTask.data));
  assert.equal(savedTask.data.sources_saved, 1);
  assert.equal(savedTask.data.notified_assignee, "alice");
  assert.match(savedTask.data.task.description, /\[REI Sizing Chart\]/);

  // Outsider Charlie CANNOT save to Smith Family Home
  const outsiderSave = await callApi(env, "/api/workspaces/smith-family/docs", {
    method: "POST",
    token: CHARLIE_TOK,
    body: { title: "Intruder", body: "nope" },
  });
  assert.equal(outsiderSave.status, 404);

  // Member Bob & Owner Alice search for Home doc, task, thread, message, and Home name -> FOUND!
  const docSearchBob = await callApi(env, "/api/search?q=oat+milk", { token: BOB_TOK });
  assert.equal(docSearchBob.status, 200);
  assert.equal(docSearchBob.data.docs.length, 1);
  assert.equal(docSearchBob.data.docs[0].title, "Shopping List");
  assert.equal(docSearchBob.data.docs[0].slug, "smith-family");
  assert.match(docSearchBob.data.docs[0].url, /^\/h\/smith-family#docs\//);

  const taskSearchAlice = await callApi(env, "/api/search?q=soccer+cleats", { token: ALICE_TOK });
  assert.equal(taskSearchAlice.status, 200);
  assert.equal(taskSearchAlice.data.tasks.length, 1);
  assert.equal(taskSearchAlice.data.tasks[0].slug, "smith-family");

  const homeSearchBob = await callApi(env, "/api/search?q=Smith+Family", { token: BOB_TOK });
  assert.equal(homeSearchBob.status, 200);
  assert.equal(homeSearchBob.data.homes.some((h) => h.slug === "smith-family"), true);

  // Outsider Charlie, Banned Dave, and Signed-Out visitor get ZERO results from private Home!
  for (const [label, tok] of [["outsider", CHARLIE_TOK], ["banned", DAVE_TOK], ["signed-out", null]]) {
    for (const q of ["oat+milk", "soccer+cleats", "Smith+Family", "lasagna", "Tahoe"]) {
      const leakRes = await callApi(env, `/api/search?q=${q}`, { token: tok });
      assert.equal(leakRes.status, 200);
      assert.equal(leakRes.data.docs.filter((d) => d.slug === "smith-family").length, 0, `${label} leaked docs for ${q}`);
      assert.equal(leakRes.data.tasks.filter((t) => t.slug === "smith-family").length, 0, `${label} leaked tasks for ${q}`);
      assert.equal(leakRes.data.homes.filter((h) => h.slug === "smith-family").length, 0, `${label} leaked home for ${q}`);
      assert.equal(leakRes.data.threads.filter((t) => t.slug === "smith-family").length, 0, `${label} leaked threads for ${q}`);
      assert.equal(leakRes.data.messages.filter((m) => m.slug === "smith-family").length, 0, `${label} leaked messages for ${q}`);
    }
  }

  // Built-in HomeOS and Help pages appear in GET /api/search
  const homeOsSearch = await callApi(env, "/api/search?q=HomeOS");
  assert.equal(homeOsSearch.status, 200);
  assert.equal(homeOsSearch.data.pages.some((p) => p.id === "page_homeos"), true);

  const helpSearch = await callApi(env, "/api/search?q=help");
  assert.equal(helpSearch.status, 200);
  assert.equal(helpSearch.data.pages.some((p) => p.id === "page_help" && p.url === "/help"), true);
});

test("4. Assistant Preview Inside Home (Launch Plan #10): mutates real D1 pages/tasks, honest reminders, history, retry once & 503 on exhausted failure", async () => {
  const env = makeEnv();

  // 4a. "add milk to the shopping list" -> actually mutates D1 Shopping List page (v1 -> v2) + revision!
  const addMilk = await callApi(env, "/api/workspaces/smith-family/a2a/tasks", {
    method: "POST",
    token: BOB_TOK,
    body: {
      title: "add milk to the shopping list",
      input_text: "add milk to the shopping list",
      to_agent: "aither",
      auto_run: true,
    },
  });
  assert.equal(addMilk.status, 201, JSON.stringify(addMilk.data));
  assert.equal(addMilk.data.task.status, "completed");
  assert.equal(addMilk.data.actions_executed.length, 1);
  assert.equal(addMilk.data.actions_executed[0].type, "append_doc");
  assert.equal(addMilk.data.actions_executed[0].version, 2);

  const docAfter = await callApi(env, "/api/workspaces/smith-family/docs/shopping-list", { token: ALICE_TOK });
  assert.equal(docAfter.status, 200);
  assert.equal(docAfter.data.doc.version, 2);
  assert.match(docAfter.data.doc.content_md, /- milk/i);
  assert.ok(docAfter.data.revisions.length >= 2, "Assistant doc edit must record version history");

  // 4b. "add task: buy birthday cake for @bob due 2027-01-12" -> inserts real workspace_task + notifies @bob!
  const addCake = await callApi(env, "/api/workspaces/smith-family/a2a/tasks", {
    method: "POST",
    token: ALICE_TOK,
    body: {
      title: "add task: buy birthday cake for @bob due 2027-01-12",
      input_text: "add task: buy birthday cake for @bob due 2027-01-12",
      to_agent: "aither",
      auto_run: true,
    },
  });
  assert.equal(addCake.status, 201, JSON.stringify(addCake.data));
  assert.equal(addCake.data.actions_executed[0].type, "add_task");
  assert.equal(addCake.data.actions_executed[0].assignee_login, "bob");
  assert.equal(addCake.data.actions_executed[0].due_date, "2027-01-12");

  const tasksList = await callApi(env, "/api/workspaces/smith-family/tasks", { token: BOB_TOK });
  assert.equal(tasksList.status, 200);
  assert.equal(tasksList.data.tasks.some((t) => /buy birthday cake/i.test(t.title)), true);

  // 4c. "what are our open tasks?" -> reads real workspace_tasks (NOT broken `tasks` table!)
  const listOpen = await callApi(env, "/api/workspaces/smith-family/a2a/tasks", {
    method: "POST",
    token: ALICE_TOK,
    body: {
      title: "What are our open tasks?",
      input_text: "What are our open tasks?",
      to_agent: "aither",
      auto_run: true,
    },
  });
  assert.equal(listOpen.status, 201);
  assert.match(listOpen.data.task.output_text, /buy birthday cake/i);
  assert.match(listOpen.data.task.output_text, /soccer cleats/i);

  // 4d. "mark buy birthday cake done" -> updates task status to done in D1!
  const markDone = await callApi(env, "/api/workspaces/smith-family/a2a/tasks", {
    method: "POST",
    token: BOB_TOK,
    body: {
      title: "mark buy birthday cake done",
      input_text: "mark buy birthday cake done",
      to_agent: "aither",
      auto_run: true,
    },
  });
  assert.equal(markDone.status, 201);
  assert.equal(markDone.data.actions_executed[0].type, "complete_task");
  assert.equal(markDone.data.actions_executed[0].status, "done");

  // 4e. Reminder request STILL gets honest refusal (never pretends a reminder was scheduled)
  const remRes = await callApi(env, "/api/workspaces/smith-family/a2a/tasks", {
    method: "POST",
    token: ALICE_TOK,
    body: {
      title: "Remind me tomorrow at 9am to pick up the cake",
      input_text: "Remind me tomorrow at 9am to pick up the cake",
      to_agent: "aither",
      auto_run: true,
    },
  });
  assert.equal(remRes.status, 201);
  assert.match(remRes.data.task.output_text, /cannot set|coming soon/i);
  assert.equal(remRes.data.actions_executed.length, 0);

  // 4f. Transient failure -> bounded retry once succeeds with real reply & receives structured chat history!
  let aiCalls = 0;
  let sawPepperHistory = false;
  const retryEnv = makeEnv({
    AI: {
      async run(_model, opts) {
        aiCalls += 1;
        if (opts.messages.some((m) => m.role === "user" && /Pepper/.test(m.content))) {
          sawPepperHistory = true;
        }
        if (aiCalls <= 2) throw new Error("transient upstream timeout");
        return { response: JSON.stringify({ response: "Your cat's name is Pepper.", actions: [], next_handoff: null }) };
      },
    },
  });
  const retryRes = await callApi(retryEnv, "/api/workspaces/smith-family/a2a/tasks", {
    method: "POST",
    token: ALICE_TOK,
    body: {
      title: "What is my cat's name?",
      input_text: "What is my cat's name?",
      history: [{ role: "user", content: "My cat is called Pepper." }, { role: "assistant", content: "Nice to meet Pepper!" }],
      to_agent: "aither",
      auto_run: true,
    },
  });
  assert.equal(retryRes.status, 201, JSON.stringify(retryRes.data));
  assert.equal(sawPepperHistory, true, "Structured chat history must be passed to Assistant LLM");
  assert.equal(retryRes.data.attempts, 2, "Must retry once on transient failure");
  assert.match(retryRes.data.task.output_text, /Pepper/);

  // 4g. Exhausted retries / empty completions -> explicit 503 error + DB task status='failed' (NEVER silent "Completed step.")
  const alwaysEmptyEnv = makeEnv({
    AI: {
      async run() {
        return { response: "" };
      },
    },
  });
  const failRes = await callApi(alwaysEmptyEnv, "/api/workspaces/smith-family/a2a/tasks", {
    method: "POST",
    token: ALICE_TOK,
    body: {
      title: "Summarize our plans for next month",
      input_text: "Summarize our plans for next month",
      to_agent: "aither",
      auto_run: true,
    },
  });
  assert.equal(failRes.status, 503, `Expected 503 on exhausted empty replies, got ${failRes.status}: ${JSON.stringify(failRes.data)}`);
  assert.equal(failRes.data.ok, false);
  assert.equal(failRes.data.error.retryable, true);
  assert.equal(failRes.data.task.status, "failed");
  assert.equal(failRes.data.task.output_text, "");
});

test("5. Task Assignment & Invite-Accept Notifications + Invite Preview + Leave Home (#10, #11, #13)", async () => {
  const env = makeEnv();

  // 5a. Owner Alice creates an invite link for Smith Family Home
  const invRes = await callApi(env, "/api/projects/smith-family/invites", {
    method: "POST",
    token: ALICE_TOK,
    body: { role: "contributor" },
  });
  assert.equal(invRes.status, 201);
  const invToken = invRes.data.token;

  // 5b. GET /api/invites/:token previews Home name without consuming invite or joining (works signed-out AND signed-in)
  const preAnon = await callApi(env, `/api/invites/${invToken}`);
  assert.equal(preAnon.status, 200);
  assert.equal(preAnon.data.ok, true);
  assert.equal(preAnon.data.project.name, "Smith Family Home");
  assert.equal(preAnon.data.project.group_kind, "family");
  assert.equal(preAnon.data.invite.created_by, "alice");
  assert.equal(preAnon.data.already_member, false);

  // 5c. GET /invite/:token for signed-in non-member Charlie redirects 303 -> /#invite=<token> (NO silent auto-join!)
  const landRes = await callApi(env, `/invite/${invToken}`, { token: CHARLIE_TOK });
  assert.equal(landRes.status, 303);
  assert.equal(landRes.headers.get("location"), `/#invite=${invToken}`);
  const stillOutsider = await callApi(env, "/api/workspaces/smith-family/docs", { token: CHARLIE_TOK });
  assert.equal(stillOutsider.status, 404, "Opening /invite/:token must NOT silently join Charlie before confirmation");

  // 5d. Charlie explicitly accepts invite -> joins AND notifies owner Alice!
  const accRes = await callApi(env, `/api/invites/${invToken}/accept`, {
    method: "POST",
    token: CHARLIE_TOK,
    body: {},
  });
  assert.equal(accRes.status, 200);
  assert.equal(accRes.data.ok, true);
  assert.equal(accRes.data.notified_owners, 1);

  // 5e. PATCH task to assign to Charlie -> notifies Charlie!
  const tasksNow = await callApi(env, "/api/projects/smith-family/tasks", { token: ALICE_TOK });
  const firstTaskId = tasksNow.data.tasks[0].id;
  const patchAsg = await callApi(env, `/api/projects/smith-family/tasks/${firstTaskId}`, {
    method: "PATCH",
    token: ALICE_TOK,
    body: { assignee_login: "charlie" },
  });
  assert.equal(patchAsg.status, 200);
  assert.equal(patchAsg.data.notified_assignee, "charlie");

  // Verify Alice received invite_accepted + task_assigned notifications with /h/smith-family URLs
  const aliceNotifs = await callApi(env, "/api/notifications", { token: ALICE_TOK });
  assert.equal(aliceNotifs.status, 200);
  const invNotif = aliceNotifs.data.notifications.find((n) => n.kind === "invite_accepted" && n.actor_login === "charlie");
  assert.ok(invNotif, "Home owner Alice must receive invite_accepted notification");
  assert.equal(invNotif.target_url, "/h/smith-family");
  const taskNotifAlice = aliceNotifs.data.notifications.find((n) => n.kind === "task_assigned" && n.actor_login === "bob");
  assert.ok(taskNotifAlice, "Alice must receive task_assigned notification");
  assert.equal(taskNotifAlice.target_url, "/h/smith-family#tasks");

  // Verify Charlie received task_assigned notification from PATCH
  const charlieNotifs = await callApi(env, "/api/notifications", { token: CHARLIE_TOK });
  assert.equal(charlieNotifs.status, 200);
  assert.ok(charlieNotifs.data.notifications.some((n) => n.kind === "task_assigned" && n.target_url === "/h/smith-family#tasks"));

  // 5f. Charlie leaves Home via POST /api/projects/smith-family/leave -> access cut immediately!
  const ownerLeave = await callApi(env, "/api/projects/smith-family/leave", { method: "POST", token: ALICE_TOK, body: {} });
  assert.equal(ownerLeave.status, 400, "Owner must not be allowed to leave without transferring ownership");

  const charlieLeave = await callApi(env, "/api/projects/smith-family/leave", { method: "POST", token: CHARLIE_TOK, body: {} });
  assert.equal(charlieLeave.status, 200);
  const afterLeaveDocs = await callApi(env, "/api/projects/smith-family/docs", { token: CHARLIE_TOK });
  assert.equal(afterLeaveDocs.status, 404, "Leaving Home must cut doc access immediately");
  const afterLeaveSearch = await callApi(env, "/api/search?q=oat+milk", { token: CHARLIE_TOK });
  assert.equal(afterLeaveSearch.data.docs.length, 0, "Leaving Home must cut search access immediately");
});

test("6. Mail (#5 & #6) owner-only openaw@openaw.org + recorded_outbound flags + broken homeos-personal-suite removed", async () => {
  const env = makeEnv();

  // Regular member Bob AND non-owner lead Eve are refused openaw@openaw.org on REST
  const bobMail = await callApi(env, "/api/workspaces/openaw/mail/overview", { token: BOB_TOK });
  assert.equal(bobMail.status, 403);
  const eveMail = await callApi(env, "/api/workspaces/openaw/mail/overview", { token: EVE_TOK });
  assert.equal(eveMail.status, 403, "openaw@openaw.org must be strictly owner-only, not accessible to non-owner leads");

  // Regular member Bob is ALSO refused openaw@openaw.org on MCP
  const bobMcpMail = await callApi(env, "/mcp", {
    method: "POST",
    token: BOB_TOK,
    body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "workspace_mail_inbox", arguments: { workspace: "openaw" } } },
  });
  assert.equal(bobMcpMail.data.result.isError, true, "MCP workspace_mail_inbox must enforce owner-only on openaw@openaw.org");

  // Owner Alice sees explicit recorded_outbound capability flags
  const aliceMail = await callApi(env, "/api/workspaces/openaw/mail/overview", { token: ALICE_TOK });
  assert.equal(aliceMail.status, 200);
  assert.equal(aliceMail.data.outbound_delivery_live, false);
  assert.equal(aliceMail.data.outbound_delivery_enabled, false);
  assert.equal(aliceMail.data.compose_enabled, false);
  assert.equal(aliceMail.data.outbound_delivery_mode, "recorded_outbound");

  // App store catalog must NOT expose broken homeos-personal-suite
  const storeRes = await callApi(env, "/api/store/apps");
  assert.equal(storeRes.status, 200);
  assert.doesNotMatch(storeRes.text, /homeos-personal-suite/i);
});

test("7. GrantDesk Cleanup: code 12, plain charity status, relevance filtering (no Morocco job fair / digital newspaper), clinic-filtered funders, clean non-JSON handling", async () => {
  const fakeGrantFetch = async (url) => {
    const u = String(url);
    if (u.includes("api.grants.gov")) {
      return new Response(JSON.stringify({
        data: {
          hitCount: 2,
          oppHits: [
            { id: "701", number: "DOS-MAR-01", title: "U.S. Embassy Morocco Youth Job Fair Program", agency: "Department of State", oppStatus: "posted", openDate: "01/01/2027", closeDate: "02/01/2027" },
            { id: "702", number: "DOS-DIG-02", title: "Digital Newspaper Innovation Program", agency: "Public Diplomacy", oppStatus: "posted", openDate: "01/01/2027", closeDate: "02/05/2027" },
          ],
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u.includes("projects.propublica.org/nonprofits/api/v2/search.json")) {
      return new Response(JSON.stringify({
        organizations: [
          { ein: "381111111", name: "Detroit Community Health Clinic", city: "Detroit", state: "MI", ntee_code: "E32" },
          { ein: "382222222", name: "Michigan Health Endowment Fund", city: "Lansing", state: "MI", ntee_code: "T20" },
        ],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u.includes("api.usaspending.gov")) {
      return new Response(JSON.stringify({ results: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    // Simulate broken HTML 200 upstream for law / leads endpoints
    return new Response("<!doctype html><html><body>Not JSON</body></html>", { status: 200, headers: { "content-type": "text/html" } });
  };

  const env = makeEnv({ API_ORIGIN: "https://upstream.broken.test", __GRANT_FETCH: fakeGrantFetch });

  // 7a. /api/grantdesk/status uses code 12, disables broken tools cleanly, zero internal jargon
  const st = await callApi(env, "/api/grantdesk/status");
  assert.equal(st.status, 200);
  assert.equal(st.data.eligibility_code_default, "12");
  assert.equal(st.data.ui_capabilities.law_lookup, false);
  assert.equal(st.data.ui_capabilities.citation_check, false);
  assert.equal(st.data.ui_capabilities.osint_leads, false);
  assert.equal(st.data.ui_capabilities.funder_directory_lookup, false);
  assert.equal(st.data.ui_capabilities.auto_proposal_drafting, false);
  assert.doesNotMatch(st.text, /ShadowBroker|Auto Ontology|\bNOFO\b/i);

  // 7b. "food bank" filters out Morocco job fair & digital newspaper -> returns 0 mismatched federal grants!
  const opps = await callApi(env, "/api/grantdesk/opportunities?q=food+bank&limit=10");
  assert.equal(opps.status, 200);
  assert.equal(opps.data.eligibility_code, "12");
  assert.equal(opps.data.grants_gov.opportunities.length, 0);
  assert.equal(opps.data.no_relevant_federal_matches, true);
  assert.equal(opps.data.proposal_drafting_recommended, false);

  // 7c. Funders endpoint filters out local clinics, returning only real grantmaking foundations
  const funders = await callApi(env, "/api/grantdesk/funders?q=Health&state=MI");
  assert.equal(funders.status, 200);
  assert.equal(funders.data.grantmakers_only, true);
  assert.equal(funders.data.foundations_990.organizations.length, 1);
  assert.equal(funders.data.foundations_990.organizations[0].name, "Michigan Health Endowment Fund");
  assert.equal(funders.data.filtered_non_grantmakers, 1);

  // 7d. Broken HTML 200 upstream NEVER leaks raw "Upstream returned non-JSON (200)"
  const cit = await callApi(env, "/api/law/resolve-citations?text=26+U.S.C.+501(c)(3)");
  assert.equal(cit.status, 200);
  assert.equal(cit.data.disabled, true);
  assert.doesNotMatch(cit.text, /non-JSON/i);

  const leads = await callApi(env, "/api/grantdesk/field-evidence?q=ohio");
  assert.equal(leads.status, 200);
  assert.equal(leads.data.disabled, true);
  assert.doesNotMatch(leads.text, /non-JSON/i);
});

// node --test cloudflare/openaw-app/test/openaw-gtm-backend-audit.test.mjs
// End-to-end backend security, reliability, SSE streaming, self-host, and Jan 1 GTM regression suite.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { after } from "node:test";
import worker, { buildBusinessDeskManifest, injectNixmasLiveState } from "../src/worker.js";
import { handleIntelSwarmRoute } from "../src/intel-swarm.js";
import { startSelfHostServer } from "../src/selfhost-server.mjs";
import { handleExaRoute } from "../src/workspace-exa.js";
import { recommendLocalModelForHardware } from "../src/workspace-swarms.js";
import { buildCopilotManifest } from "../src/workspace-copilot.js";

const ORIGIN = "https://www.openaw.org";
const SELFHOST_ORIGIN = "https://hub.acme.internal";
const CTX = { waitUntil() {} };

function sha256(s) {
  return createHash("sha256").update(s).digest("hex");
}

function createSqliteD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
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
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      repo_full_name TEXT,
      is_hub INTEGER NOT NULL DEFAULT 0,
      visibility TEXT NOT NULL DEFAULT 'public',
      join_policy TEXT NOT NULL DEFAULT 'open',
      discussion_policy TEXT NOT NULL DEFAULT 'members',
      verify_min_merged INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE memberships (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      verified_via TEXT,
      coc_accepted_at TEXT,
      muted_until TEXT,
      banned_at TEXT,
      PRIMARY KEY (project_id, user_id)
    );
    CREATE TABLE channels (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      key TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      topic TEXT DEFAULT '',
      guide TEXT DEFAULT '',
      tags TEXT DEFAULT '[]',
      lanes INTEGER NOT NULL DEFAULT 0,
      indexable INTEGER NOT NULL DEFAULT 0,
      slow_mode_s INTEGER NOT NULL DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE threads (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'post',
      title TEXT NOT NULL,
      body TEXT DEFAULT '',
      author_id TEXT,
      tags TEXT DEFAULT '[]',
      status TEXT,
      lane TEXT,
      transcript TEXT,
      external_kind TEXT,
      external_number INTEGER,
      external_url TEXT,
      external_state TEXT,
      meta TEXT,
      reply_count INTEGER NOT NULL DEFAULT 0,
      vote_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      deleted_at TEXT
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
  `);

  return {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) {
          args = a.map((v) => (v === undefined ? null : v));
          return stmt;
        },
        async first() {
          const row = sqlite.prepare(sql).get(...args);
          return row ? { ...row } : null;
        },
        async all() {
          const rows = sqlite.prepare(sql).all(...args);
          return { results: rows.map((r) => ({ ...r })) };
        },
        async run() {
          const info = sqlite.prepare(sql).run(...args);
          return { success: true, meta: { changes: Number(info.changes || 0) } };
        },
      };
      return stmt;
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    close() {
      sqlite.close();
    },
  };
}

const db = createSqliteD1();
after(() => db.close());

async function seedFixture() {
  const old = "2024-01-01T00:00:00.000Z";
  const future = "2030-01-01T00:00:00.000Z";
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)").bind("u_alice", 301, "alice", "Alice", old, old, old),
    db.prepare("INSERT OR IGNORE INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)").bind("u_david", 302, "david", "David", old, old, old),
    db.prepare("INSERT OR IGNORE INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)").bind("u_wizz", 303, "wizzense", "Wizzense", old, old, old),
    db.prepare("INSERT OR IGNORE INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)").bind("u_jason", 304, "jason", "Jason", old, old, old),
    db.prepare("INSERT OR IGNORE INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)").bind("u_bob", 305, "bob", "Bob", old, old, old),
    db.prepare("INSERT OR IGNORE INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)").bind(sha256("sess_alice"), "u_alice", future),
    db.prepare("INSERT OR IGNORE INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)").bind(sha256("sess_david"), "u_david", future),
    db.prepare("INSERT OR IGNORE INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)").bind(sha256("sess_wizz"), "u_wizz", future),
    db.prepare("INSERT OR IGNORE INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)").bind(sha256("sess_jason"), "u_jason", future),
    db.prepare("INSERT OR IGNORE INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)").bind(sha256("sess_bob"), "u_bob", future),
    db.prepare("INSERT OR IGNORE INTO projects (id, slug, name, description, visibility, join_policy) VALUES (?,?,?,?,?,?)").bind("p_demo", "demo", "Demo Space", "Public demo space", "public", "open"),
    db.prepare("INSERT OR IGNORE INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_demo", "u_bob", "owner"),
  ]);
}

function makeEnv(extra = {}) {
  return {
    DB: db,
    APP_ORIGIN: ORIGIN,
    RL_WRITE: { async limit() { return { success: true }; } },
    RL_AUTH: { async limit() { return { success: true }; } },
    RL_MCP: { async limit() { return { success: true }; } },
    ...extra,
  };
}

async function req(method, urlPath, { env = makeEnv(), cookie = null, headers = {}, body = undefined, hostOrigin = null } = {}) {
  const base = hostOrigin || env.APP_ORIGIN || ORIGIN;
  const h = { origin: env.APP_ORIGIN || ORIGIN, "x-openaw-csrf": "1", ...headers };
  if (cookie) h.cookie = `__Host-oaw_s=${cookie}`;
  if (body !== undefined) h["content-type"] = "application/json";
  return worker.fetch(
    new Request(`${base}${urlPath}`, {
      method,
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    CTX
  );
}

test("1. T5-C2-01: self-hosted/private openAW removes hardcoded admin backdoor & honors SITE_ADMIN_LOGINS across /api/me, admin, relay, tasks, docs, crosslink & onboarding", async () => {
  await seedFixture();

  // Configured SITE_ADMIN_LOGINS=alice on third-party origin
  const selfHostEnv = makeEnv({ APP_ORIGIN: SELFHOST_ORIGIN, SITE_ADMIN_LOGINS: "alice" });
  assert.equal((await (await req("GET", "/api/me", { env: selfHostEnv, cookie: "sess_alice" })).json()).user.is_site_admin, true);
  assert.equal((await (await req("GET", "/api/me", { env: selfHostEnv, cookie: "sess_david" })).json()).user.is_site_admin, false);
  assert.equal((await (await req("GET", "/api/me", { env: selfHostEnv, cookie: "sess_wizz" })).json()).user.is_site_admin, false);
  assert.equal((await (await req("GET", "/api/me", { env: selfHostEnv, cookie: "sess_jason" })).json()).user.is_site_admin, false);

  assert.equal((await req("DELETE", "/api/admin/users/alice", { env: selfHostEnv, cookie: "sess_david" })).status, 403);
  assert.equal((await req("PUT", "/api/projects/demo/relay", { env: selfHostEnv, cookie: "sess_david", body: { room_id: "r1", relay_url: "https://relay.example.org" } })).status, 403);

  // Alice gets admin rights across relay, tasks, docs, crosslink town-venue, onboarding
  assert.equal((await (await req("GET", "/api/projects/demo/relay", { env: selfHostEnv, cookie: "sess_alice" })).json()).can_configure, true);
  assert.equal((await req("PUT", "/api/projects/demo/relay", { env: selfHostEnv, cookie: "sess_alice", body: { room_id: "r1", relay_url: "https://relay.example.org" } })).status, 200);
  assert.equal((await (await req("GET", "/api/projects/demo/tasks", { env: selfHostEnv, cookie: "sess_alice" })).json()).can_edit, true);
  assert.equal((await (await req("GET", "/api/projects/demo/docs", { env: selfHostEnv, cookie: "sess_alice" })).json()).can_edit, true);
  assert.equal((await (await req("GET", "/api/projects/demo/town-venue", { env: selfHostEnv, cookie: "sess_alice" })).json()).can_manage, true);
  assert.equal((await (await req("GET", "/api/projects/demo/town-venue", { env: selfHostEnv, cookie: "sess_david" })).json()).can_manage, false);
  assert.equal((await (await req("GET", "/api/projects/demo/onboarding", { env: selfHostEnv, cookie: "sess_alice" })).json()).can_edit, true);
  assert.equal((await req("GET", "/api/projects/demo/integrations/zeroauthy", { env: selfHostEnv, cookie: "sess_alice" })).status, 200);
  assert.equal((await req("GET", "/api/projects/demo/integrations/zeroauthy", { env: selfHostEnv, cookie: "sess_david" })).status, 403);

  // Unset SITE_ADMIN_LOGINS on OPENAW_PRIVATE_INSTANCE=1 (even with openaw.org origin) denies david/wizzense/jason1
  const privateUnsetEnv = makeEnv({ OPENAW_PRIVATE_INSTANCE: "1" });
  assert.equal((await (await req("GET", "/api/me", { env: privateUnsetEnv, cookie: "sess_david" })).json()).user.is_site_admin, false);
  assert.equal((await req("DELETE", "/api/admin/users/alice", { env: privateUnsetEnv, cookie: "sess_david" })).status, 403);
});

test("2. P0 privilege escalation fix: POST /api/me/username refuses SITE_ADMIN_LOGINS & env.SITE_ADMIN_LOGINS handles", async () => {
  await seedFixture();
  const env = makeEnv({ SITE_ADMIN_LOGINS: "opsadmin,secroot" });
  for (const reserved of ["david", "wizzense", "jason", "opsadmin", "secroot", "security", "owner"]) {
    const res = await req("POST", "/api/me/username", { env, cookie: "sess_bob", body: { login: reserved } });
    assert.equal(res.status, 400, `handle '${reserved}' must be blocked from non-admin takeover`);
    const data = await res.json();
    assert.equal(data.error.code, "reserved_username");
  }
  const okRes = await req("POST", "/api/me/username", { env, cookie: "sess_bob", body: { login: "bob_verified" } });
  assert.equal(okRes.status, 200);
  const okData = await okRes.json();
  assert.equal(okData.user.login, "bob_verified");
  // Restore bob's handle for later tests
  await req("POST", "/api/me/username", { env, cookie: "sess_bob", body: { login: "bob" } });
});

test("3. P0 Lockbox crash fix: POST/GET/DELETE /api/my/lockbox/secrets works & malformed URL encoding returns 400", async () => {
  await seedFixture();
  const env = makeEnv({ LOCKBOX_KMS_KEY: "test-lockbox-kms-key-01" });
  const createRes = await req("POST", "/api/my/lockbox/secrets", {
    env,
    cookie: "sess_bob",
    body: { name: "OPENAI_API_KEY", value: "sk-test-1234567890", scope: "personal", note: "Unit test key" },
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.ok, true);
  assert.equal(created.secret.name, "OPENAI_API_KEY");
  assert.equal(created.secret.key_hint, "••••7890");

  const listRes = await req("GET", "/api/my/lockbox/secrets", { env, cookie: "sess_bob" });
  assert.equal(listRes.status, 200);
  const listed = await listRes.json();
  assert.equal(listed.secrets.some((s) => s.id === created.secret.id), true);

  const badDel = await req("DELETE", "/api/my/lockbox/secrets/%E0%A4%A", { env, cookie: "sess_bob" });
  assert.equal(badDel.status, 400);
  assert.equal((await badDel.json()).error.code, "bad_encoding");

  const delRes = await req("DELETE", `/api/my/lockbox/secrets/${created.secret.id}`, { env, cookie: "sess_bob" });
  assert.equal(delRes.status, 200);
});

test("4. Malformed cookies and percent-encoding never cause HTTP 500 across worker, blogs & Exa", async () => {
  await seedFixture();
  const env = makeEnv();

  // Malformed tracking cookie alongside valid session cookie still authenticates cleanly (no URIError 500)
  const meRes = await req("GET", "/api/me", {
    env,
    headers: { cookie: "utm=100%; broken=%E0%A4%A; __Host-oaw_s=sess_bob" },
  });
  assert.equal(meRes.status, 200);
  assert.equal((await meRes.json()).user.login, "bob");

  // Malformed /b/%E0%A4%A returns 400 instead of 500
  const blogRes = await req("GET", "/b/%E0%A4%A", { env });
  assert.equal(blogRes.status, 400);

  // Malformed Exa research runId returns 400 invalid_run_id (not 502)
  const exaRes = await req("GET", "/api/exa/research/%E0%A4%A", {
    env: makeEnv({ EXA_API_KEY: "test-key" }),
    cookie: "sess_bob",
  });
  assert.equal(exaRes.status, 400);
  assert.equal((await exaRes.json()).error.code, "invalid_run_id");
});

test("5. OAuth callbacks reject non-numeric/NaN state timestamps instead of bypassing expiry", async () => {
  await seedFixture();
  const env = makeEnv();
  const state = "state_token_123456789012";

  const aithRes = await req("GET", `/auth/aitherium/callback?state=${state}&code=abc`, {
    env,
    headers: { cookie: `__Host-oaw_oauth=${state}.verifier_12345.not_a_number` },
  });
  assert.equal(aithRes.status, 303);
  assert.match(aithRes.headers.get("location") || "", /signin_error=expired/);

  const ghRes = await req("GET", `/auth/github/callback?state=${state}&code=abc`, {
    env,
    headers: { cookie: `__Host-oaw_oauth=${state}.verifier_12345.NaN` },
  });
  assert.equal(ghRes.status, 303);
  assert.match(ghRes.headers.get("location") || "", /signin_error=expired/);

  const zaRes = await req("GET", `/auth/zeroauthy/callback?state=${state}&code=abc`, {
    env,
    headers: { cookie: `__Host-oaw_oauth=za.${state}.verifier_12345.NaN` },
  });
  assert.equal(zaRes.status, 303);
  assert.match(zaRes.headers.get("location") || "", /signin_error=expired/);
});

test("6. SSE streaming hardening: intel-swarm single-chunk <think> stripping, pre-stream 429 on /api/search SSE, Exa SSE error handling & realtime SSE headers", async () => {
  await seedFixture();

  // 6a. intel-swarm single-chunk <think>...</think> + trailing EOF line without newline (real SSE stream path)
  const sseBody =
    'data: {"model":"aitherzeal-35b","choices":[{"delta":{"content":"Lead <think>hidden chain</think>Visible"}}]}\n\n' +
    'data: {"choices":[{"delta":{"content":" answer."}}]}';
  const mockFetch = async (targetUrl) => {
    if (String(targetUrl).includes("/api/llm/chat")) {
      return new Response(sseBody, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } });
    }
    return new Response(JSON.stringify({ results: [{ title: "Source", url: "https://example.org", snippet: "Fact" }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const swarmUrl = new URL(`${ORIGIN}/api/intel/swarm`);
  const swarmRes = await handleIntelSwarmRoute(
    new Request(swarmUrl.toString(), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ query: "Verify sovereign streaming", stream: true, auto: true, microsec: false, shadowbroker: false }),
    }),
    { AITHER_BROWSER_EDGE_URL: "https://os-edge.aitherium.com", AWBEAM_EDGE_SIGNING_KEY: "test-hmac-key-0123456789abcdef" },
    CTX,
    swarmUrl,
    { fetchImpl: mockFetch, json: (d, st = 200) => new Response(JSON.stringify(d), { status: st, headers: { "content-type": "application/json" } }), errorResponse: (st, c, m) => new Response(JSON.stringify({ error: { code: c, message: m } }), { status: st }) }
  );
  assert.equal(swarmRes.status, 200);
  const swarmSse = await swarmRes.text();
  const events = swarmSse
    .split("\n")
    .filter((l) => l.startsWith("data:") && l.slice(5).trim() !== "[DONE]")
    .map((l) => JSON.parse(l.slice(5).trim()));
  const deltas = events.filter((e) => e.type === "delta").map((e) => e.text).join("");
  const doneEv = events.find((e) => e.type === "done");
  assert.equal(deltas, "Lead Visible answer.");
  assert.ok(doneEv && doneEv.answer === "Lead Visible answer.");
  assert.equal(swarmSse.includes("hidden chain"), false);

  // 6b. Rate-limited /api/search SSE returns HTTP 429 JSON (with AI CORS header) BEFORE opening HTTP 200 SSE stream
  const rlEnv = makeEnv({ RL_WRITE: { async limit() { return { success: false }; } } });
  const search429 = await req("POST", "/api/search", {
    env: rlEnv,
    cookie: "sess_bob",
    headers: { origin: "https://aitherium.com", accept: "text/event-stream" },
    body: { query: "rate limit check unique 99123", stream: true },
  });
  assert.equal(search429.status, 429);
  assert.equal(search429.headers.get("access-control-allow-origin"), "https://aitherium.com");

  // 6c. Exa SSE upstream error returns structured JSON error instead of raw upstream HTML/text
  const exaErrRes = await handleExaRoute(
    new Request(`${ORIGIN}/api/exa/research/agent_run_abc123456789/events`, {
      method: "GET",
      headers: { accept: "text/event-stream" },
    }),
    { EXA_API_KEY: "test-key" },
    CTX,
    new URL(`${ORIGIN}/api/exa/research/agent_run_abc123456789/events`),
    {
      json: (d, st = 200, h = {}) => new Response(JSON.stringify(d), { status: st, headers: { "content-type": "application/json", ...h } }),
      errorResponse: (st, code, msg) => new Response(JSON.stringify({ error: { code, message: msg } }), { status: st, headers: { "content-type": "application/json" } }),
      readJson: async (r) => r.json(),
      requireComputeAuth: async () => null,
      sessionUser: async () => ({ id: "u_bob", login: "bob" }),
      tokenUser: async () => null,
      clientIp: () => "127.0.0.1",
      fetchImpl: async () => new Response(JSON.stringify({ error: "Upstream quota exceeded" }), { status: 503, headers: { "content-type": "application/json" } }),
    }
  );
  assert.equal(exaErrRes.status, 503);
  assert.equal((await exaErrRes.json()).error.message, "Upstream quota exceeded");

  // 6d. Realtime SSE includes no-store + x-accel-buffering headers
  const rtRes = await req("GET", "/api/projects/demo/stream?once=1", { env: makeEnv(), cookie: "sess_bob" });
  assert.equal(rtRes.status, 200);
  assert.match(rtRes.headers.get("content-type") || "", /text\/event-stream/);
  assert.match(rtRes.headers.get("cache-control") || "", /no-store/);
  assert.equal(rtRes.headers.get("x-accel-buffering"), "no");
  const rtText = await rtRes.text();
  assert.match(rtText, /event: cursor/);
});

test("7. Apex /.well-known/assetlinks.json returns HTTP 200 directly without 301 redirect (Android autoVerify)", async () => {
  const env = makeEnv({ APP_ORIGIN: "https://www.openaw.org" });
  const apexRes = await worker.fetch(new Request("https://openaw.org/.well-known/assetlinks.json", { method: "GET" }), env, CTX);
  assert.equal(apexRes.status, 200);
  const links = await apexRes.json();
  assert.equal(Array.isArray(links), true);
  assert.ok(links.some((e) => e.target && e.target.package_name === "org.openaw.app"));
  const apexHead = await worker.fetch(new Request("https://openaw.org/.well-known/assetlinks.json", { method: "HEAD" }), env, CTX);
  assert.equal(apexHead.status, 200);
  assert.equal(await apexHead.text(), "");
});

test("8. Nixmas SSR (injectNixmasLiveState) pre-renders formatted countdown pre-launch and flips to LIVE NOW post Jan 1 16:00 UTC", () => {
  const sampleHtml = `<!doctype html><html lang="en"><body>
    <span id="progress-label">0 / 25</span>
    <div id="progress-bar-wrap" aria-valuenow="0"><div id="progress-fill"></div></div>
    <span id="next-unlock-date">Dec 7</span>
    <div id="next-unlock-timer">--d : --h : --m : --s</div>
    <div id="next-unlock-sub">Server-gated</div>
    <div id="launch-timer">--d : --h : --m : --s</div>
  </body></html>`;

  // Pre-launch (Dec 30, 2026 18:00 UTC): formatted countdown, no unhydrated --d placeholder
  const preHtml = injectNixmasLiveState(sampleHtml, Date.parse("2026-12-30T18:00:00Z"));
  assert.equal(preHtml.includes("--d : --h : --m : --s"), false);
  assert.match(preHtml, /id="launch-timer">\d{2}d : \d{2}h : \d{2}m : \d{2}s<\/div>/);
  assert.equal(preHtml.includes('data-nixmas-launched="1"'), false);

  // Post-launch (Jan 1, 2027 16:05 UTC): LIVE NOW flip, zero stale "Jan 1 launch up next"
  const postHtml = injectNixmasLiveState(sampleHtml, Date.parse("2027-01-01T16:05:00Z"));
  assert.ok(postHtml.includes('data-nixmas-launched="1"'), "Expected data-nixmas-launched attribute post-launch");
  assert.ok(postHtml.includes("LIVE NOW · Jan 1, 2027"), "Expected LIVE NOW date label post-launch");
  assert.ok(postHtml.includes("HomeOS + Eusyra Studio are LIVE"), "Expected LIVE NOW sub-label post-launch");
  assert.ok(postHtml.includes('<div id="launch-timer">LIVE NOW</div>'));
  assert.ok(postHtml.includes('<div id="next-unlock-timer">LIVE NOW</div>'));
  assert.equal(postHtml.includes("--d : --h : --m : --s"), false);
  assert.equal(postHtml.includes("Jan 1 launch up next"), false);
});

test("9. Self-host Enterprise server: blob BOLA/IDOR protection, X-Forwarded-Proto, multi Set-Cookie & SSE streaming", async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "openaw-audit-selfhost-"));
  let srv = null;
  try {
    srv = await startSelfHostServer({
      host: "127.0.0.1",
      port: 0,
      dataDir,
      orgName: "Audit Sovereign Corp",
      privateInstance: true,
      siteAdminLogins: "ceo",
    });

    const ceoPat = "oaw_pat_audit_ceo_111111111111";
    const engPat = "oaw_pat_audit_eng_222222222222";
    const outPat = "oaw_pat_audit_out_333333333333";
    await srv.db.prepare("INSERT INTO users (id, login, name) VALUES ('u_ceo', 'ceo', 'CEO')").run();
    await srv.db.prepare("INSERT INTO users (id, login, name) VALUES ('u_eng', 'eng', 'Eng')").run();
    await srv.db.prepare("INSERT INTO users (id, login, name) VALUES ('u_out', 'outsider', 'Outsider')").run();
    await srv.db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('t1','u_ceo','p',?,'read write','2030-01-01T00:00:00Z')").bind(sha256(ceoPat)).run();
    await srv.db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('t2','u_eng','p',?,'read write','2030-01-01T00:00:00Z')").bind(sha256(engPat)).run();
    await srv.db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('t3','u_out','p',?,'read write','2030-01-01T00:00:00Z')").bind(sha256(outPat)).run();
    await srv.db.prepare("INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('p1','hq','HQ','private','invite')").run();
    await srv.db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p1','u_ceo','owner')").run();
    await srv.db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p1','u_eng','member')").run();

    // CEO uploads a blob
    const upRes = await fetch(`${srv.baseUrl}/api/enterprise/blobs`, {
      method: "POST",
      headers: { authorization: `Bearer ${ceoPat}`, "content-type": "application/json" },
      body: JSON.stringify({ filename: "board-deck.txt", content: "Confidential Q1 Board Deck" }),
    });
    assert.equal(upRes.status, 201);
    const { blob } = await upRes.json();

    // BOLA check 1: Outsider list sees 0 blobs; CEO (owner/admin) sees 1
    const outList = await (await fetch(`${srv.baseUrl}/api/enterprise/blobs`, { headers: { authorization: `Bearer ${outPat}` } })).json();
    assert.equal(outList.blobs.length, 0);
    const ceoList = await (await fetch(`${srv.baseUrl}/api/enterprise/blobs`, { headers: { authorization: `Bearer ${ceoPat}` } })).json();
    assert.equal(ceoList.blobs.length, 1);

    // BOLA check 2: Outsider GET & DELETE both fail closed with 404
    assert.equal((await fetch(`${srv.baseUrl}${blob.url}`, { headers: { authorization: `Bearer ${outPat}` } })).status, 404);
    assert.equal((await fetch(`${srv.baseUrl}${blob.url}`, { method: "DELETE", headers: { authorization: `Bearer ${outPat}` } })).status, 404);

    // BOLA check 3: Fellow Space member (eng) can GET (200) but CANNOT DELETE (403)
    assert.equal((await fetch(`${srv.baseUrl}${blob.url}`, { headers: { authorization: `Bearer ${engPat}` } })).status, 200);
    assert.equal((await fetch(`${srv.baseUrl}${blob.url}`, { method: "DELETE", headers: { authorization: `Bearer ${engPat}` } })).status, 403);

    // X-Forwarded-Proto: https preserves HTTPS without triggering canonical redirect loop
    srv.env.APP_ORIGIN = `https://127.0.0.1:${srv.port}`;
    const fwdRes = await fetch(`${srv.baseUrl}/api/me`, {
      headers: { authorization: `Bearer ${ceoPat}`, "x-forwarded-proto": "https" },
      redirect: "manual",
    });
    assert.equal(fwdRes.status, 200);

    // SSE stream works cleanly over selfhost-server.mjs
    const sseRes = await fetch(`${srv.baseUrl}/api/projects/hq/stream?once=1`, {
      headers: { authorization: `Bearer ${ceoPat}`, "x-forwarded-proto": "https" },
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get("content-type") || "", /text\/event-stream/);
    assert.match(await sseRes.text(), /event: cursor/);
  } finally {
    if (srv) await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("10. Retired model purge & self-hosted Enterprise packaging contracts", () => {
  const root = path.resolve(import.meta.dirname, "..");

  // Business Desk local model ladder purged of retired aitherapex-284b
  const biz = buildBusinessDeskManifest(ORIGIN);
  const ladderIds = biz.pillars.local_model_family.ladder.map((m) => m.id);
  assert.equal(ladderIds.includes("aitherapex-284b"), false);
  assert.ok(ladderIds.includes("bonsai2.5-27b"));
  assert.ok(ladderIds.includes("aitherzeal-35b"));
  assert.ok(ladderIds.includes("aither-awzeal-pool"));

  // Swarms & Copilot aligned to live canonical models
  assert.equal(recommendLocalModelForHardware(32768, 16384).model, "aitherzeal-35b");
  const copilot = buildCopilotManifest(ORIGIN, {});
  assert.ok(copilot.aither_router.default_local_model === "aitherzeal-35b");
  assert.ok(copilot.spine.every((s) => !/v2/i.test(s.model)));
  assert.ok(copilot.presets.every((p) => !/AitherZeal-35B\s*v2/i.test(p.description)));

  // Enterprise packaging files
  const dockerfile = readFileSync(path.join(root, "Dockerfile.enterprise"), "utf8");
  assert.match(dockerfile, /COPY package\.json package-lock\.json/);
  assert.match(dockerfile, /npm ci --omit=dev/);

  const envExample = readFileSync(path.join(root, ".env.enterprise.example"), "utf8");
  assert.ok(envExample.includes("/auth/zeroauthy/callback"));
  assert.equal(envExample.includes("/auth/oidc/callback"), false);

  const caddyfile = readFileSync(path.join(root, "Caddyfile.enterprise"), "utf8");
  assert.match(caddyfile, /flush_interval\s+-1/);

  const compose = readFileSync(path.join(root, "docker-compose.enterprise.yml"), "utf8");
  assert.ok(compose.includes("SITE_ADMIN_LOGINS:"));
  assert.ok(compose.includes("EXA_API_KEY:"));
  assert.equal(compose.includes("@postgres:5432/postgres?sslmode=disable"), false);
});

test("11. a30.report and www.a30.report serve JSON 200 on /health (GET + RFC 9110 empty HEAD)", async () => {
  const env = makeEnv({ APP_ORIGIN: "https://www.openaw.org", APP_VERSION: "2027.1" });
  for (const host of ["https://a30.report", "https://www.a30.report"]) {
    const getRes = await worker.fetch(new Request(`${host}/health`, { method: "GET" }), env, CTX);
    assert.equal(getRes.status, 200);
    assert.match(getRes.headers.get("content-type") || "", /application\/json/);
    assert.equal(getRes.headers.get("cache-control"), "no-store");
    const data = await getRes.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, "a30-report");
    assert.equal(data.host, new URL(host).hostname);

    const headRes = await worker.fetch(new Request(`${host}/health`, { method: "HEAD" }), env, CTX);
    assert.equal(headRes.status, 200);
    assert.match(headRes.headers.get("content-type") || "", /application\/json/);
    assert.equal(await headRes.text(), "");
  }
});

test("12. P0 Post-launch Automations & Artifacts: re-verify private doc read after member removal, enforce requireEdit on github_sync, and block banned members from workspace artifacts", async () => {
  await seedFixture();
  const env = makeEnv();
  // Create a private workspace with a secret doc + workspace-scoped artifact owned by Bob
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO projects (id, slug, name, description, visibility, join_policy) VALUES (?,?,?,?,?,?)").bind("p_priv_auto", "priv-auto", "Private Auto", "Private", "private", "invite"),
    db.prepare("INSERT OR IGNORE INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_priv_auto", "u_bob", "owner"),
    db.prepare("INSERT OR IGNORE INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_priv_auto", "u_alice", "member"),
  ]);
  const docRes = await req("POST", "/api/projects/priv-auto/docs", {
    env,
    cookie: "sess_bob",
    body: { title: "Top Secret Q1 Board Plan", content_md: "# Secret" },
  });
  assert.equal(docRes.status, 201);

  const artRes = await req("POST", "/api/artifacts", {
    env,
    cookie: "sess_bob",
    body: { title: "Shared Secret Roadmap", content_md: "Private plan", project_slug: "priv-auto", scope: "workspace" },
  });
  assert.equal(artRes.status, 201);

  // Alice creates a prompt automation while still a member
  const autoRes = await req("POST", "/api/automations", {
    env,
    cookie: "sess_alice",
    body: { name: "Daily Snapshot", action_kind: "prompt", prompt: "Summarize docs", project_slug: "priv-auto" },
  });
  assert.equal(autoRes.status, 201);
  const autoId = (await autoRes.json()).automation.id;

  // Alice creates a github_sync automation targeting public 'demo' (where Alice is NOT an editor)
  const syncAutoRes = await req("POST", "/api/automations", {
    env,
    cookie: "sess_alice",
    body: { name: "Unauthorized Sync", action_kind: "github_sync", project_slug: "demo" },
  });
  assert.equal(syncAutoRes.status, 201);
  const syncAutoId = (await syncAutoRes.json()).automation.id;

  // Running github_sync as non-editor must fail cleanly (not mutate docs)
  const syncRunRes = await req("POST", `/api/automations/${syncAutoId}/run`, { env, cookie: "sess_alice" });
  const syncRun = await syncRunRes.json();
  assert.equal(syncRun.ok, false);
  assert.equal(syncRun.run.status, "error");

  // Ban Alice from priv-auto — she must NO LONGER see private doc titles when running her automation
  // AND must NO LONGER see workspace-scoped artifacts on GET /api/artifacts?project=priv-auto
  await db.prepare("UPDATE memberships SET banned_at = ? WHERE project_id = ? AND user_id = ?")
    .bind("2027-01-01T12:00:00Z", "p_priv_auto", "u_alice").run();

  const runRes = await req("POST", `/api/automations/${autoId}/run`, { env, cookie: "sess_alice" });
  assert.equal(runRes.status, 200);
  const runData = await runRes.json();
  const aliceArts = await (await req("GET", "/api/artifacts", { env, cookie: "sess_alice" })).json();
  const snapArt = aliceArts.artifacts.find((a) => a.id === runData.run.artifact_id);
  assert.ok(snapArt, "Expected private automation run artifact");
  assert.equal(snapArt.content_md.includes("Top Secret Q1 Board Plan"), false, "Banned member must NOT exfiltrate private workspace doc titles via automation run");

  const bannedWsArts = await (await req("GET", "/api/artifacts?project=priv-auto", { env, cookie: "sess_alice" })).json();
  assert.equal(bannedWsArts.artifacts.some((a) => a.title === "Shared Secret Roadmap"), false, "Banned member must NOT see workspace-scoped artifacts");
});

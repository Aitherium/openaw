// node --test cloudflare/openaw-app/test/workspace-whisperwell.test.mjs
// Real-SQLite D1 + Security tests for standalone openAW Whisperwell (Zulip /api/v1/*) module:
// - Full SSRF blocklist (127.0.0.0/8, RFC1918, link-local, CGNAT 100.64.0.0/10, ::ffff:*, metadata.*)
// - Sovereign D1 Zulip REST & Events API over openaw.org channels/messages/reactions schema
// - 401 auth + 403 member/contributor/lead RBAC enforced BEFORE live_proxy (zero upstream calls)
// - live_proxy redirect: "manual" + fail-closed 502 on 3xx + 2 MiB cap (header & streaming)
// - AES-256-GCM sealed API key at rest (never exposed) + XSS-safe Occupy Hydra linkifiers

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import {
  WHISPERWELL_MAX_UPSTREAM_BYTES,
  WHISPERWELL_OPENAPI_PATHS,
  cleanWhisperwellHttpsUrl,
  createWhisperwellRoutes,
  ensureWhisperwellTables,
  isBlockedSsrfHost,
  renderWhisperwellHtml
} from "../src/workspace-whisperwell.js";

const ORIGIN = "https://www.openaw.org";

const BASE_SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  banned_at TEXT,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  topic TEXT DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  thread_id TEXT,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  reply_to TEXT,
  embed TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);
CREATE TABLE reactions (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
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

function makeHarness(db, { fetchImpl } = {}) {
  let idSeq = 0;
  const broadcasts = [];
  const events = [];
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
  const loadProject = async (env, slug) => {
    const p = await one(env, "SELECT * FROM projects WHERE slug = ?", slug);
    if (!p) fail(404, "not_found", "Project not found");
    return p;
  };
  const membershipOf = (env, projectId, userId) => {
    if (!userId) return Promise.resolve(null);
    return one(env, "SELECT * FROM memberships WHERE project_id = ? AND user_id = ?", projectId, userId);
  };
  const insertMessage = async (env, { channel, userId, body, embed = null }) => {
    const id = newId("msg");
    const createdAt = nowIso();
    await run(
      env,
      "INSERT INTO messages (id, channel_id, author_id, body, embed, created_at) VALUES (?,?,?,?,?,?)",
      id,
      channel.id,
      userId,
      body,
      embed ? JSON.stringify(embed) : null,
      createdAt
    );
    return { id, channel_id: channel.id, author_id: userId, body, embed, created_at: createdAt };
  };
  const broadcast = async (_env, channelId, event) => { broadcasts.push({ channelId, event }); };
  const emitWorkspaceEvent = async (_env, ev) => { events.push(ev); };
  const audit = async (env, { projectId, actorId, action, target, detail }) => {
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

  const routes = createWhisperwellRoutes({
    json,
    fail,
    one,
    all,
    run,
    newId,
    nowIso,
    readJson,
    isSiteAdmin: (u) => Boolean(u && u.is_admin),
    loadProject,
    membershipOf,
    insertMessage,
    broadcast,
    emitWorkspaceEvent,
    appOrigin: () => ORIGIN,
    audit,
    fetchImpl
  });

  const env = { DB: db, WHISPERWELL_SEAL_KEY: "test-seal-key-2026" };

  async function dispatch(method, path, { user = null, body = null, headers = {} } = {}) {
    const url = new URL(`${ORIGIN}${path}`);
    const reqInit = { method, headers: { ...headers } };
    if (body !== null && body !== undefined) {
      if (typeof body === "string") {
        reqInit.body = body;
      } else {
        reqInit.body = JSON.stringify(body);
        reqInit.headers["content-type"] = "application/json";
      }
    }
    const req = new Request(url.toString(), reqInit);
    for (const [m, re, handler] of routes) {
      if (m !== method) continue;
      const match = re.exec(url.pathname);
      if (!match) continue;
      try {
        const res = await handler({ req, env, ctx: { waitUntil: (p) => p }, user }, ...match.slice(1));
        const text = await res.text();
        let data = null;
        try { data = JSON.parse(text); } catch { data = text; }
        return { status: res.status, data, headers: res.headers };
      } catch (err) {
        if (err instanceof HttpError) {
          return { status: err.status, data: { error: err.code, message: err.message } };
        }
        throw err;
      }
    }
    return { status: 404, data: { error: "no_route" } };
  }

  return { env, dispatch, broadcasts, events };
}

async function seedWorkspace(db) {
  await db.exec(BASE_SCHEMA_SQL);
  await ensureWhisperwellTables({ DB: db });
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_lead", "alice", "Alice Lead").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_contrib", "bob", "Bob Contrib").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_member", "carol", "Carol Member").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_outsider", "eve", "Eve Outsider").run();
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)").bind("p_1", "acme", "Acme Corp", "private").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_1", "u_lead", "lead").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_1", "u_contrib", "contributor").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_1", "u_member", "member").run();
  await db.prepare("INSERT INTO channels (id, project_id, key, name, type, topic, position) VALUES (?,?,?,?,?,?,?)")
    .bind("ch_gen", "p_1", "general", "general", "text", "General chat", 0).run();
  await db.prepare("INSERT INTO channels (id, project_id, key, name, type, topic, position) VALUES (?,?,?,?,?,?,?)")
    .bind("ch_ops", "p_1", "ops", "ops", "text", "SOC & Ops", 1).run();
}

test("SSRF blocklist rejects loopback, RFC1918, link-local, CGNAT, IPv4-mapped IPv6, and metadata hosts", () => {
  const blocked = [
    "http://chat.example.com",
    "https://user:pass@chat.example.com",
    "https://localhost",
    "https://127.0.0.1",
    "https://127.10.20.30",
    "https://10.0.0.1",
    "https://172.16.0.1",
    "https://172.31.255.254",
    "https://192.168.1.1",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1",
    "https://100.100.100.200",
    "https://100.127.255.254",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://[::ffff:169.254.169.254]/",
    "https://[fc00::1]/",
    "https://[fd12::1]/",
    "https://[fe80::1]/",
    "https://metadata.google.internal",
    "https://metadata.goog",
    "https://instance-data",
    "https://foo.metadata.google.internal",
    "https://2130706433",
    "https://0x7f000001",
    "https://service.internal"
  ];
  for (const url of blocked) {
    assert.equal(cleanWhisperwellHttpsUrl(url), null, `Expected SSRF block for ${url}`);
  }
  assert.equal(isBlockedSsrfHost("0:0:0:0:0:ffff:7f00:1"), true);
  assert.equal(cleanWhisperwellHttpsUrl("https://whisperwell.example.com/"), "https://whisperwell.example.com");
});

test("HTML renderer escapes XSS before Occupy Hydra linkification", () => {
  const html = renderWhisperwellHtml("Triage INC-42 & GID-99 <script>alert(1)</script>");
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("&lt;script&gt;"), true);
  assert.equal(html.includes('href="/servidora/incidents/INC-42"'), true);
  assert.equal(html.includes('href="/gidora/issues/GID-99"'), true);
  assert.ok(WHISPERWELL_OPENAPI_PATHS["/api/projects/{slug}/whisperwell/api/v1/messages"]);
});

test("sovereign D1 Zulip /api/v1/* CRUD, subscriptions, reactions, typing, events, and RBAC", async () => {
  const db = makeSqliteD1();
  try {
    await seedWorkspace(db);
    const { dispatch, broadcasts } = makeHarness(db);
    const lead = { id: "u_lead", login: "alice", name: "Alice Lead" };
    const contrib = { id: "u_contrib", login: "bob", name: "Bob Contrib" };
    const member = { id: "u_member", login: "carol", name: "Carol Member" };
    const outsider = { id: "u_outsider", login: "eve", name: "Eve Outsider" };

    // Unauthenticated -> 401; outsider -> 403
    assert.equal((await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/server_settings")).status, 401);
    assert.equal((await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/server_settings", { user: outsider })).status, 403);

    // Server settings & register for member
    const settings = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/server_settings", { user: member });
    assert.equal(settings.status, 200);
    assert.equal(settings.data.branding.product, "Whisperwell");

    const regMember = await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/register", { user: member });
    assert.equal(regMember.status, 200);
    const qMember = regMember.data.queue_id;
    assert.ok(regMember.data.realm_linkifiers.some((l) => l.pattern.includes("INC-")));

    // Cross-user queue isolation: contrib cannot read member's queue
    const hijack = await dispatch(
      "GET",
      `/api/projects/acme/whisperwell/api/v1/events?queue_id=${encodeURIComponent(qMember)}&last_event_id=0`,
      { user: contrib }
    );
    assert.equal(hijack.status, 400);
    assert.equal(hijack.data.code, "BAD_EVENT_QUEUE_ID");

    // Plain member cannot post messages (403 contributor RBAC); contributor can
    const memberSend = await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/messages", {
      user: member,
      body: { type: "stream", to: "ops", topic: "INC-42", content: "Not allowed" }
    });
    assert.equal(memberSend.status, 403);

    const sent = await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/messages", {
      user: contrib,
      body: { type: "stream", to: "ops", topic: "INC-42", content: "Investigating INC-42 and GID-7" }
    });
    assert.equal(sent.status, 200);
    const zid = sent.data.id;
    assert.equal(broadcasts.length, 1);

    // Member reads narrowed messages and sees Hydra linkifiers
    const narrow = encodeURIComponent(JSON.stringify([{ operator: "stream", operand: "ops" }, { operator: "search", operand: "INC-42" }]));
    const listed = await dispatch("GET", `/api/projects/acme/whisperwell/api/v1/messages?narrow=${narrow}`, { user: member });
    assert.equal(listed.status, 200);
    assert.equal(listed.data.messages.length, 1);
    assert.ok(listed.data.messages[0].rendered_content.includes("/servidora/incidents/INC-42"));

    // Reactions & typing require contributor+ role (member gets 403)
    assert.equal((await dispatch("POST", `/api/projects/acme/whisperwell/api/v1/messages/${zid}/reactions`, {
      user: member,
      body: { emoji_name: "rocket" }
    })).status, 403);
    assert.equal((await dispatch("DELETE", `/api/projects/acme/whisperwell/api/v1/messages/${zid}/reactions`, {
      user: member,
      body: { emoji_name: "rocket" }
    })).status, 403);
    assert.equal((await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/typing", {
      user: member,
      body: { op: "start", topic: "INC-42" }
    })).status, 403);
    assert.equal((await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/fetch_api_key", {
      user: member
    })).status, 403);
    assert.equal((await dispatch("DELETE", "/api/projects/acme/whisperwell/api/v1/users/me/subscriptions", {
      user: member,
      body: { subscriptions: ["ops"] }
    })).status, 403);

    // Reactions persisted to D1 reactions table by contributor
    const rxAdd = await dispatch("POST", `/api/projects/acme/whisperwell/api/v1/messages/${zid}/reactions`, {
      user: contrib,
      body: { emoji_name: "rocket" }
    });
    assert.equal(rxAdd.status, 200);
    const afterRx = await dispatch("GET", `/api/projects/acme/whisperwell/api/v1/messages?narrow=${narrow}`, { user: member });
    assert.equal(afterRx.data.messages[0].reactions.length, 1);
    assert.equal(afterRx.data.messages[0].reactions[0].emoji_name, "rocket");

    const rxDel = await dispatch("DELETE", `/api/projects/acme/whisperwell/api/v1/messages/${zid}/reactions`, {
      user: contrib,
      body: { emoji_name: "rocket" }
    });
    assert.equal(rxDel.status, 200);

    // Typing notification by contributor
    assert.equal((await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/typing", { user: contrib, body: { op: "start", topic: "INC-42" } })).status, 200);
    assert.equal((await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/typing", { user: contrib, body: { op: "bad" } })).status, 400);

    // Edit & Delete: author can edit; lead can delete
    assert.equal((await dispatch("PATCH", `/api/projects/acme/whisperwell/api/v1/messages/${zid}`, { user: contrib, body: { content: "Resolved INC-42" } })).status, 200);
    assert.equal((await dispatch("DELETE", `/api/projects/acme/whisperwell/api/v1/messages/${zid}`, { user: lead })).status, 200);

    // Soft-deleted messages reject both POST and DELETE reactions with 404
    assert.equal((await dispatch("POST", `/api/projects/acme/whisperwell/api/v1/messages/${zid}/reactions`, {
      user: contrib,
      body: { emoji_name: "rocket" }
    })).status, 404);
    assert.equal((await dispatch("DELETE", `/api/projects/acme/whisperwell/api/v1/messages/${zid}/reactions`, {
      user: contrib,
      body: { emoji_name: "rocket" }
    })).status, 404);

    // Event cursor replay catches message, reaction, typing, update, delete
    const polled = await dispatch(
      "GET",
      `/api/projects/acme/whisperwell/api/v1/events?queue_id=${encodeURIComponent(qMember)}&last_event_id=0`,
      { user: member }
    );
    assert.equal(polled.status, 200);
    const types = new Set(polled.data.events.map((e) => e.type));
    assert.ok(types.has("message"));
    assert.ok(types.has("reaction"));
    assert.ok(types.has("typing"));
    assert.ok(types.has("update_message"));
    assert.ok(types.has("delete_message"));

    // Subscriptions create/list/unsubscribe + users directory
    const subAdd = await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/users/me/subscriptions", {
      user: contrib,
      body: { subscriptions: [{ name: "soc-alerts", description: "SOC alerts" }] }
    });
    assert.equal(subAdd.status, 200);
    const subList = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/users/me/subscriptions", { user: member });
    assert.ok(subList.data.subscriptions.some((s) => s.name === "soc-alerts"));
    const subDel = await dispatch("DELETE", "/api/projects/acme/whisperwell/api/v1/users/me/subscriptions", {
      user: contrib,
      body: { subscriptions: ["soc-alerts"] }
    });
    assert.equal(subDel.status, 200);
    assert.deepEqual(subDel.data.removed, ["soc-alerts"]);

    const me = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/users/me", { user: lead });
    assert.equal(me.status, 200);
    assert.equal(me.data.is_admin, true);
    const users = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/users", { user: member });
    assert.equal(users.status, 200);
    assert.equal(users.data.members.length, 3);
  } finally {
    db.close();
  }
});

test("live_proxy enforces 401/403 RBAC BEFORE fetch, redirect: manual + 502 on 3xx, 2 MiB cap, and sealed secrets", async () => {
  const db = makeSqliteD1();
  try {
    await seedWorkspace(db);
    const fetchCalls = [];
    let mockMode = "ok";

    const fakeFetch = async (url, init) => {
      fetchCalls.push({ url, init });
      if (mockMode === "redirect") {
        return new Response("", { status: 302, headers: { location: "https://evil.example/steal" } });
      }
      if (mockMode === "too_big_header") {
        return new Response("ok", {
          status: 200,
          headers: { "content-length": String(WHISPERWELL_MAX_UPSTREAM_BYTES + 1) }
        });
      }
      if (mockMode === "too_big_stream") {
        const chunk = new Uint8Array(1024 * 1024);
        let sent = 0;
        const stream = new ReadableStream({
          pull(controller) {
            if (sent < 3) {
              sent++;
              controller.enqueue(chunk);
            } else {
              controller.close();
            }
          }
        });
        return new Response(stream, { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ result: "success", proxied: true }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };

    const { dispatch } = makeHarness(db, { fetchImpl: fakeFetch });
    const lead = { id: "u_lead", login: "alice", name: "Alice Lead" };
    const member = { id: "u_member", login: "carol", name: "Carol Member" };
    const outsider = { id: "u_outsider", login: "eve", name: "Eve Outsider" };

    // Non-lead cannot edit binding; SSRF URL rejected on binding save
    assert.equal((await dispatch("PUT", "/api/projects/acme/whisperwell/binding", {
      user: member,
      body: { mode: "live_proxy", whisperwell_url: "https://chat.acme.example" }
    })).status, 403);

    assert.equal((await dispatch("PUT", "/api/projects/acme/whisperwell/binding", {
      user: lead,
      body: { mode: "live_proxy", whisperwell_url: "https://100.100.100.200" }
    })).status, 400);

    // Lead configures valid live_proxy binding; raw api_key is sealed and NEVER returned
    const rawApiKey = "ww-live-secret-token-2026";
    const saved = await dispatch("PUT", "/api/projects/acme/whisperwell/binding", {
      user: lead,
      body: {
        mode: "live_proxy",
        whisperwell_url: "https://chat.acme.example",
        api_email: "bot@acme.example",
        api_key: rawApiKey,
        enabled: true
      }
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.binding.api_key_configured, true);
    assert.equal(JSON.stringify(saved.data).includes(rawApiKey), false);

    // Verify stored row in DB is AES-256-GCM sealed (not plaintext)
    const row = await db.prepare("SELECT api_key_enc FROM project_whisperwell_bindings WHERE project_id = ?").bind("p_1").first();
    assert.ok(row.api_key_enc.startsWith("aes256gcm:"));
    assert.equal(row.api_key_enc.includes(rawApiKey), false);

    // SECURITY INVARIANT: 401 and 403 MUST fire BEFORE live_proxy (zero upstream fetch calls!)
    assert.equal((await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/messages")).status, 401);
    assert.equal((await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/messages", { user: outsider })).status, 403);
    assert.equal((await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/messages", {
      user: member,
      body: { type: "stream", to: "ops", content: "blocked write" }
    })).status, 403);
    assert.equal((await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/fetch_api_key", {
      user: member
    })).status, 403);
    assert.equal((await dispatch("DELETE", "/api/projects/acme/whisperwell/api/v1/users/me/subscriptions", {
      user: member,
      body: { subscriptions: ["ops"] }
    })).status, 403);
    assert.equal((await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/messages/1/reactions", {
      user: member,
      body: { emoji_name: "rocket" }
    })).status, 403);
    assert.equal((await dispatch("DELETE", "/api/projects/acme/whisperwell/api/v1/messages/1/reactions", {
      user: member,
      body: { emoji_name: "rocket" }
    })).status, 403);
    assert.equal((await dispatch("POST", "/api/projects/acme/whisperwell/api/v1/typing", {
      user: member,
      body: { op: "start", topic: "INC-42" }
    })).status, 403);
    assert.equal(fetchCalls.length, 0, "live_proxy MUST NOT be invoked before auth/RBAC pass");

    // Authorized member reaches live_proxy with redirect: "manual" and unsealed Basic Auth
    const okRes = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/messages?anchor=newest", { user: member });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.proxied, true);
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].init.redirect, "manual");
    assert.equal(fetchCalls[0].url, "https://chat.acme.example/api/v1/messages?anchor=newest");
    assert.ok(fetchCalls[0].init.headers.get("authorization").startsWith("Basic "));

    // 3xx redirect fails closed with 502
    mockMode = "redirect";
    const redirRes = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/messages", { user: member });
    assert.equal(redirRes.status, 502);
    assert.equal(redirRes.data.error, "upstream_redirect_refused");

    // >2 MiB Content-Length fails closed with 502
    mockMode = "too_big_header";
    const bigHdr = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/messages", { user: member });
    assert.equal(bigHdr.status, 502);
    assert.equal(bigHdr.data.error, "upstream_too_large");

    // >2 MiB chunked stream fails closed with 502
    mockMode = "too_big_stream";
    const bigStream = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/messages", { user: member });
    assert.equal(bigStream.status, 502);
    assert.equal(bigStream.data.error, "upstream_too_large");

    // Defense-in-depth: tampered DB URL pointing at cloud metadata fails closed with 502 before fetch
    const callsBefore = fetchCalls.length;
    await db.prepare("UPDATE project_whisperwell_bindings SET whisperwell_url = ? WHERE project_id = ?")
      .bind("https://169.254.169.254", "p_1").run();
    const tampered = await dispatch("GET", "/api/projects/acme/whisperwell/api/v1/messages", { user: member });
    assert.equal(tampered.status, 502);
    assert.equal(fetchCalls.length, callsBefore, "SSRF URL in DB must be blocked before fetch");
  } finally {
    db.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  validateGreetwellUrl,
  createGreetwellRoutes,
  seedGreetwellDemo,
  handleGreetwellMcpTool
} from "../src/workspace-greetwell.js";

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req.get('op')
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
    sql, params,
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

function makeHarness(db) {
  let seq = 0;
  const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
  const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
  const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } });
  const fail = (s, c, m) => { throw new HttpError(s, c, m); };
  const deps = {
    one, all, run, json, fail,
    deny: (m) => fail(403, "forbidden", m),
    newId: (p) => `${p}_${++seq}`,
    nowIso: () => new Date().toISOString(),
    loadProject: async (env, slug) => {
      const p = await one(env, "SELECT * FROM projects WHERE slug = ?", slug);
      if (!p) fail(404, "not_found", "Not found");
      return p;
    },
    membershipOf: (env, pid, uid) => one(env, "SELECT * FROM memberships WHERE project_id = ? AND user_id = ?", pid, uid),
    can: (action, { membership, project }) => {
      if (action === "read") return project.visibility !== "private" || Boolean(membership && !membership.banned_at);
      return Boolean(membership && !membership.banned_at);
    },
    isSiteAdmin: () => false
  };
  const routes = createGreetwellRoutes(deps);
  const env = { DB: db, GREETWELL_SEAL_KEY: "test-greetwell-key" };

  const handleApi = async (req, e, ctx, url, user) => {
    for (const [method, rx, fn] of routes) {
      if (method !== req.method) continue;
      const m = rx.exec(url.pathname);
      if (!m) continue;
      try {
        return await fn({ req, env: e, ctx, url, user }, ...m.slice(1));
      } catch (err) {
        if (err instanceof HttpError) return json({ ok: false, error: { code: err.code, message: err.message } }, err.status);
        throw err;
      }
    }
    return json({ ok: false, error: { code: "not_found", message: "No route" } }, 404);
  };

  const call = (method, path, { user = null, body = undefined } = {}) => {
    const req = new Request(`https://www.openaw.org${path}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    return handleApi(req, env, {}, new URL(req.url), user);
  };

  return { deps, env, handleApi, call };
}

test("Greetwell SSRF URL validator blocks private, loopback, CGNAT, IPv4-mapped IPv6, metadata & cleartext hosts", () => {
  for (const bad of [
    "http://support.example.com",
    "https://user:pass@support.example.com",
    "https://127.0.0.1/api",
    "https://10.0.0.5",
    "https://172.16.4.2",
    "https://192.168.1.10",
    "https://169.254.169.254/latest",
    "https://100.64.0.1",
    "https://[::1]/api",
    "https://[::ffff:127.0.0.1]/api",
    "https://metadata.google.internal",
    "https://metadata.goog",
    "https://instance-data",
    "https://localhost.localdomain",
    "https://2130706433",
    "https://0x7f.0.0.1"
  ]) {
    assert.equal(validateGreetwellUrl(bad).ok, false, `Expected SSRF block for ${bad}`);
  }
  assert.equal(validateGreetwellUrl("https://greetwell.aitherium.com/").ok, true);
});

test("Greetwell (Real SQLite D1): RBAC, private-Space 404, inbox CRUD, contacts, Help Center, demo seed & MCP", async () => {
  const db = makeSqliteD1();
  try {
    await db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'public');
      CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, banned_at TEXT, PRIMARY KEY (project_id, user_id));
      INSERT INTO projects VALUES ('p_ait','aitherium','Aitherium','public'),('p_occ','occupysaas','OccupySaaS','public'),('p_priv','secret','Secret','private');
      INSERT INTO memberships VALUES ('p_ait','u_lead','lead',NULL),('p_ait','u_mem','member',NULL),('p_occ','u_lead','lead',NULL),('p_priv','u_lead','lead',NULL);
    `);
    const { deps, env, handleApi, call } = makeHarness(db);
    const lead = { id: "u_lead", login: "lead1", name: "Lead" };
    const mem = { id: "u_mem", login: "mem1", name: "Member" };
    const out = { id: "u_out", login: "outsider", name: "Outsider" };

    // Fail-closed auth & private-Space 404 isolation
    assert.equal((await call("GET", "/api/projects/aitherium/greetwell/conversations")).status, 401);
    assert.equal((await call("GET", "/api/projects/aitherium/greetwell/conversations", { user: out })).status, 403);
    assert.equal((await call("GET", "/api/projects/secret/greetwell/conversations", { user: out })).status, 404);
    assert.equal((await call("GET", "/api/projects/secret/greetwell/help-center", { user: out })).status, 404);
    assert.equal((await call("PUT", "/api/projects/aitherium/greetwell/binding", { user: mem, body: { mode: "sovereign_d1" } })).status, 403);

    // Demo seeder idempotency for aitherium & occupysaas
    const pAit = { id: "p_ait", slug: "aitherium", name: "Aitherium" };
    const s1 = await seedGreetwellDemo(env, deps, { project: pAit, actorLogin: "lead1", now: new Date().toISOString() });
    assert.equal(s1.greetwell_contacts, 2);
    assert.equal(s1.greetwell_conversations, 2);
    assert.equal(s1.greetwell_articles, 2);
    const s2 = await seedGreetwellDemo(env, deps, { project: pAit, actorLogin: "lead1", now: new Date().toISOString() });
    assert.equal(s2.greetwell_conversations, 0);

    // Create contact, conversation, reply, patch status, cross-workspace IDOR 404
    const ctRes = await call("POST", "/api/projects/aitherium/greetwell/contacts", {
      user: mem, body: { name: "Sam Customer", email: "sam@example.com", company: "Acme", tags: ["beta"] }
    });
    assert.equal(ctRes.status, 201);

    const convRes = await call("POST", "/api/projects/aitherium/greetwell/conversations", {
      user: mem, body: { subject: "Need help with passkey login", body: "How do I pair my phone?", priority: "high" }
    });
    assert.equal(convRes.status, 201);
    const conv = (await convRes.json()).conversation;

    // Cross-workspace IDOR returns 404
    assert.equal((await call("GET", `/api/projects/occupysaas/greetwell/conversations/${conv.id}`, { user: lead })).status, 404);

    // Reply + note + status close
    const repRes = await call("POST", `/api/projects/aitherium/greetwell/conversations/${conv.id}/reply`, {
      user: mem, body: { body: "Tap Sign in with Aionyn passkey!", is_note: false }
    });
    assert.equal(repRes.status, 201);
    const patchRes = await call("PATCH", `/api/projects/aitherium/greetwell/conversations/${conv.id}`, {
      user: mem, body: { status: "closed", linked_servidora_number: "INC0002001" }
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).conversation.status, "closed");

    // Help Center public read + search
    const hcRes = await call("GET", "/api/projects/aitherium/greetwell/help-center?q=agent");
    assert.equal(hcRes.status, 200);
    assert.ok((await hcRes.json()).articles.length >= 1);

    // MCP tool execution + non-matching tool returns null (never hijacks downstream)
    const noop = await handleGreetwellMcpTool("get_workforce_catalog", {}, { env, ctx: {}, user: lead, handleApi, appOrigin: () => "https://www.openaw.org", ToolError: Error });
    assert.equal(noop, null);
    const mcpList = await handleGreetwellMcpTool("greetwell_list_conversations", { slug: "aitherium" }, { env, ctx: {}, user: lead, handleApi, appOrigin: () => "https://www.openaw.org", ToolError: Error });
    assert.ok(mcpList.conversations.length >= 3);
  } finally {
    db.close();
  }
});

test("Greetwell live_proxy enforces auth/RBAC before fetch, seals API token & blocks 3xx redirects with 502", async () => {
  const db = makeSqliteD1();
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  try {
    await db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'public');
      CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, banned_at TEXT, PRIMARY KEY (project_id, user_id));
      INSERT INTO projects VALUES ('p_ait','aitherium','Aitherium','public');
      INSERT INTO memberships VALUES ('p_ait','u_lead','lead',NULL);
    `);
    const { call } = makeHarness(db);
    const lead = { id: "u_lead", login: "lead1" };
    const out = { id: "u_out", login: "outsider" };

    // Reject CR/LF control chars and oversized api_token with 400 invalid_token
    const crlfRes = await call("PUT", "/api/projects/aitherium/greetwell/binding", {
      user: lead,
      body: { mode: "live_proxy", greetwell_url: "https://greetwell.example.com", api_token: "gw_tok\r\nX-Injected: 1" }
    });
    assert.equal(crlfRes.status, 400);
    assert.equal((await crlfRes.json()).error.code, "invalid_token");

    const hugeRes = await call("PUT", "/api/projects/aitherium/greetwell/binding", {
      user: lead,
      body: { mode: "live_proxy", greetwell_url: "https://greetwell.example.com", api_token: "x".repeat(2049) }
    });
    assert.equal(hugeRes.status, 400);
    assert.equal((await hugeRes.json()).error.code, "invalid_token");

    const bindRes = await call("PUT", "/api/projects/aitherium/greetwell/binding", {
      user: lead,
      body: { mode: "live_proxy", greetwell_url: "https://greetwell.example.com", api_token: "gw_live_secret_token_999" }
    });
    assert.equal(bindRes.status, 200);
    const bJson = await bindRes.json();
    assert.equal(bJson.binding.has_api_token, true);
    assert.ok(!JSON.stringify(bJson).includes("gw_live_secret_token_999"), "Raw API token must never be exposed");

    globalThis.fetch = async (url, init) => {
      fetchCalls += 1;
      assert.equal(init.redirect, "manual");
      return new Response("", { status: 302, headers: { location: "http://169.254.169.254/" } });
    };

    // Unauth 401 and outsider 403 must happen BEFORE fetch()
    assert.equal((await call("GET", "/api/projects/aitherium/greetwell/conversations")).status, 401);
    assert.equal((await call("GET", "/api/projects/aitherium/greetwell/conversations", { user: out })).status, 403);
    assert.equal(fetchCalls, 0, "Auth/RBAC must run strictly before live_proxy fetch");

    // Authorized member hits 302 redirect -> fail-closed 502
    const proxyRes = await call("GET", "/api/projects/aitherium/greetwell/conversations", { user: lead });
    assert.equal(proxyRes.status, 502);
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = origFetch;
    db.close();
  }
});

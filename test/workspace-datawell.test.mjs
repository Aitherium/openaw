import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  validateDatawellUrl,
  validateReadOnlySql,
  createDatawellRoutes,
  seedDatawellDemo,
  handleDatawellMcpTool
} from "../src/workspace-datawell.js";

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
  const routes = createDatawellRoutes(deps);
  const env = { DB: db, DATAWELL_SEAL_KEY: "test-datawell-key" };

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

test("Datawell SSRF & read-only SQL guards block unsafe URLs and all non-SELECT/write/multi-statement SQL", () => {
  for (const bad of [
    "http://lakehouse.example.com",
    "https://127.0.0.1",
    "https://10.1.2.3",
    "https://169.254.169.254",
    "https://100.64.1.1",
    "https://[::ffff:10.0.0.1]",
    "https://metadata.goog",
    "https://metadata.google.internal"
  ]) {
    assert.equal(validateDatawellUrl(bad).ok, false, `Expected SSRF block for ${bad}`);
  }
  assert.equal(validateDatawellUrl("https://datawell.aitherium.com").ok, true);

  for (const badSql of [
    "DROP TABLE users",
    "DELETE FROM project_datawell_catalogs",
    "INSERT INTO t VALUES (1)",
    "UPDATE t SET a = 1",
    "SELECT * FROM t; DROP TABLE users",
    "SELECT * FROM t -- comment",
    "SELECT * FROM t /* block */",
    "PRAGMA table_info(users)",
    "ATTACH DATABASE 'x' AS y"
  ]) {
    assert.equal(validateReadOnlySql(badSql).ok, false, `Expected SQL rejection for: ${badSql}`);
  }
  assert.equal(validateReadOnlySql("SELECT head, actions_24h FROM hydra_morning_brief_metrics LIMIT 10;").ok, true);
  assert.equal(validateReadOnlySql("SHOW TABLES").ok, true);
  assert.equal(validateReadOnlySql("DESCRIBE hydra_morning_brief_metrics").ok, true);
});

test("Datawell (Real SQLite D1): Unity Catalog, read-only SQL sandbox, notebooks, jobs/runs, IDOR, demo seed & MCP", async () => {
  const db = makeSqliteD1();
  try {
    await db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'public');
      CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, banned_at TEXT, PRIMARY KEY (project_id, user_id));
      INSERT INTO projects VALUES ('p_ait','aitherium','Aitherium','public'),('p_occ','occupysaas','OccupySaaS','public'),('p_priv','secret','Secret','private');
      INSERT INTO memberships VALUES ('p_ait','u_lead','lead',NULL),('p_ait','u_mem','member',NULL),('p_occ','u_lead','lead',NULL),('p_priv','u_lead','lead',NULL);
    `);
    const { deps, env, handleApi, call } = makeHarness(db);
    const lead = { id: "u_lead", login: "lead1" };
    const mem = { id: "u_mem", login: "mem1" };
    const out = { id: "u_out", login: "outsider" };

    // Fail-closed auth, private-Space 404, RBAC 403
    assert.equal((await call("POST", "/api/projects/aitherium/datawell/sql/query", { body: { sql: "SHOW TABLES" } })).status, 401);
    assert.equal((await call("POST", "/api/projects/aitherium/datawell/sql/query", { user: out, body: { sql: "SHOW TABLES" } })).status, 403);
    assert.equal((await call("GET", "/api/projects/secret/datawell/catalogs", { user: out })).status, 404);
    assert.equal((await call("PUT", "/api/projects/aitherium/datawell/binding", { user: mem, body: { mode: "sovereign_d1" } })).status, 403);

    // Seed demo data idempotently
    const pAit = { id: "p_ait", slug: "aitherium", name: "Aitherium" };
    const s1 = await seedDatawellDemo(env, deps, { project: pAit, actorLogin: "lead1", now: new Date().toISOString() });
    assert.equal(s1.datawell_tables, 2);
    assert.equal(s1.datawell_notebooks, 1);
    assert.equal(s1.datawell_jobs, 1);
    const s2 = await seedDatawellDemo(env, deps, { project: pAit, actorLogin: "lead1", now: new Date().toISOString() });
    assert.equal(s2.datawell_tables, 0);

    // List Unity Catalog (requires workspace sign-in + membership consistently with CRM/HR/Chat)
    assert.equal((await call("GET", "/api/projects/aitherium/datawell/catalogs")).status, 401);
    assert.equal((await call("GET", "/api/projects/aitherium/datawell/catalogs", { user: out })).status, 403);
    const catRes = await call("GET", "/api/projects/aitherium/datawell/catalogs", { user: mem });
    assert.equal(catRes.status, 200);
    const catJson = await catRes.json();
    assert.equal(catJson.tables.length, 2);

    // Execute safe read-only SQL queries
    const q1 = await call("POST", "/api/projects/aitherium/datawell/sql/query", {
      user: mem, body: { sql: "SELECT head, actions_24h FROM aitherium.ops.hydra_morning_brief_metrics WHERE trust_tier = 'T1' LIMIT 10" }
    });
    assert.equal(q1.status, 200);
    const q1Json = await q1.json();
    assert.equal(q1Json.read_only, true);
    assert.equal(q1Json.row_count, 2);

    const qCount = await call("POST", "/api/projects/aitherium/datawell/sql/query", {
      user: mem, body: { sql: "SELECT COUNT(*) FROM hydra_morning_brief_metrics" }
    });
    assert.equal((await qCount.json()).rows[0].count, 4);

    // Reject write/INTO/OUTFILE SQL cleanly with 400 readonly_sql_rejected
    for (const badSql of [
      "DELETE FROM hydra_morning_brief_metrics",
      "SELECT * INTO evil_tbl FROM hydra_morning_brief_metrics",
      "SELECT * FROM hydra_morning_brief_metrics INTO OUTFILE '/tmp/pwn'",
      "OPTIMIZE hydra_morning_brief_metrics"
    ]) {
      const badRes = await call("POST", "/api/projects/aitherium/datawell/sql/query", {
        user: mem, body: { sql: badSql }
      });
      assert.equal(badRes.status, 400, `Expected 400 for ${badSql}`);
      assert.equal((await badRes.json()).error.code, "readonly_sql_rejected");
    }

    // Query history recorded
    const hist = await (await call("GET", "/api/projects/aitherium/datawell/sql/history", { user: mem })).json();
    assert.equal(hist.queries.length, 2);

    // Create notebook + create & trigger job + cross-workspace IDOR 404
    const nbRes = await call("POST", "/api/projects/aitherium/datawell/notebooks", {
      user: mem, body: { title: "SLA Latency Explorer", language: "sql", cells: [{ id: "c1", source: "SHOW TABLES" }] }
    });
    assert.equal(nbRes.status, 201);

    const jobRes = await call("POST", "/api/projects/aitherium/datawell/jobs", {
      user: mem, body: { name: "Hourly Posture Snapshot", schedule_cron: "0 * * * *" }
    });
    assert.equal(jobRes.status, 201);
    const job = (await jobRes.json()).job;

    assert.equal((await call("POST", `/api/projects/occupysaas/datawell/jobs/${job.id}/run`, { user: lead })).status, 404);
    const runRes = await call("POST", `/api/projects/aitherium/datawell/jobs/${job.id}/run`, { user: mem });
    assert.equal(runRes.status, 201);

    // MCP tool execution + non-matching tool returns null
    const noop = await handleDatawellMcpTool("get_workforce_catalog", {}, { env, ctx: {}, user: lead, handleApi, appOrigin: () => "https://www.openaw.org", ToolError: Error });
    assert.equal(noop, null);
    const mcpCat = await handleDatawellMcpTool("datawell_list_catalogs", { slug: "aitherium" }, { env, ctx: {}, user: lead, handleApi, appOrigin: () => "https://www.openaw.org", ToolError: Error });
    assert.equal(mcpCat.tables.length, 2);
  } finally {
    db.close();
  }
});

test("Datawell live_proxy enforces auth before fetch, seals API token & fails closed on 3xx redirects", async () => {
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
    const outsider = { id: "u_out", login: "outsider1" };

    // Reject CR/LF control chars and oversized api_token with 400 invalid_token
    const crlfRes = await call("PUT", "/api/projects/aitherium/datawell/binding", {
      user: lead,
      body: { mode: "live_proxy", datawell_url: "https://datawell.example.com", api_token: "dw_tok\r\nX-Injected: 1" }
    });
    assert.equal(crlfRes.status, 400);
    assert.equal((await crlfRes.json()).error.code, "invalid_token");

    const hugeRes = await call("PUT", "/api/projects/aitherium/datawell/binding", {
      user: lead,
      body: { mode: "live_proxy", datawell_url: "https://datawell.example.com", api_token: "a".repeat(2049) }
    });
    assert.equal(hugeRes.status, 400);
    assert.equal((await hugeRes.json()).error.code, "invalid_token");

    const bindRes = await call("PUT", "/api/projects/aitherium/datawell/binding", {
      user: lead,
      body: { mode: "live_proxy", datawell_url: "https://datawell.example.com", api_token: "dw_secret_pat_12345" }
    });
    assert.equal(bindRes.status, 200);
    assert.ok(!JSON.stringify(await bindRes.json()).includes("dw_secret_pat_12345"));

    globalThis.fetch = async (url, init) => {
      fetchCalls += 1;
      assert.equal(init.redirect, "manual");
      return new Response("", { status: 307, headers: { location: "http://127.0.0.1/" } });
    };

    // Unauthenticated (401) AND signed-in non-member on public Space (403) MUST be blocked before fetch()
    assert.equal((await call("GET", "/api/projects/aitherium/datawell/catalogs")).status, 401);
    assert.equal((await call("GET", "/api/projects/aitherium/datawell/catalogs", { user: outsider })).status, 403);
    assert.equal(fetchCalls, 0);

    const proxyRes = await call("GET", "/api/projects/aitherium/datawell/catalogs", { user: lead });
    assert.equal(proxyRes.status, 502);
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = origFetch;
    db.close();
  }
});

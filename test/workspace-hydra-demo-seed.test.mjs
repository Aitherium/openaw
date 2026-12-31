// node --test cloudflare/openaw-app/test/workspace-hydra-demo-seed.test.mjs
// Real-SQLite D1 tests for the Lead/Admin-Gated Idempotent Occupy Hydra Demo Seeder
// covering Customers #1 (aitherium) and #2 (occupysaas) across Servidora, Sophidora,
// Whisperwell, SereneHR, and strict RBAC + zero-private-customer-name invariants.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { createHydraDemoSeedRoutes } from "../src/workspace-hydra-demo-seed.js";
import worker from "../src/worker.js";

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
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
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
    sql, params,
    bind(...p) { return makeStmt(sql, p); },
    async run() { const r = await rpc({ op: "run", sql, params }); return { meta: { changes: r.changes } }; },
    async all() { const r = await rpc({ op: "all", sql, params }); return { results: r.results }; },
    async first() { const r = await rpc({ op: "all", sql, params }); return r.results[0] || null; }
  });
  return {
    exec: (sql) => rpc({ op: "exec", sql }),
    prepare: (sql) => makeStmt(sql),
    batch: async (stmts) => (await rpc({ op: "batch", stmts: stmts.map((s) => ({ sql: s.sql, params: s.params })) })).results,
    close: () => { try { child.kill(); } catch {} }
  };
}

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

test("Hydra Demo Seeder enforces lead/admin RBAC (401/403) and idempotently seeds aitherium & occupysaas", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  await db.exec(`
    INSERT INTO users (id, login, name) VALUES ('u_lead','lead1','Lead'),('u_mem','mem1','Member'),('u_out','out1','Outsider');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_ait','aitherium','Aitherium','public'),('p_occ','occupysaas','OccupySaaS','public'),('p_priv','secret-space','Secret Space','private');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_ait','u_lead','lead'),('p_ait','u_mem','member'),('p_occ','u_lead','lead'),('p_priv','u_lead','lead');
  `);

  let seq = 0;
  const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
  const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
  const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } });
  const fail = (s, c, m) => { throw new HttpError(s, c, m); };
  const routes = createHydraDemoSeedRoutes({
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
    can: (action, { user, membership, project }) => {
      if (action === "read") return project.visibility !== "private" || Boolean(membership && !membership.banned_at);
      return Boolean(membership && !membership.banned_at && ["owner", "lead"].includes(membership.role));
    },
    isSiteAdmin: () => false,
    audit: async () => {}
  });
  const env = { DB: db };
  const call = async (slug, user) => {
    const req = new Request(`${ORIGIN}/api/projects/${slug}/hydra-ops/seed-demo`, { method: "POST" });
    const [, rx, fn] = routes[0];
    const m = rx.exec(new URL(req.url).pathname);
    try {
      return await fn({ req, env, user }, ...m.slice(1));
    } catch (e) {
      if (e instanceof HttpError) return json({ ok: false, error: { code: e.code, message: e.message } }, e.status);
      throw e;
    }
  };

  // 1. Anonymous -> 401; non-lead member -> 403; outsider on private Space -> 404 (no existence leak)
  assert.equal((await call("aitherium", null)).status, 401);
  assert.equal((await call("aitherium", { id: "u_mem", login: "mem1" })).status, 403);
  assert.equal((await call("secret-space", { id: "u_out", login: "out1" })).status, 404);

  // 2. Lead seeds aitherium (201) -> re-run is idempotent (200, 0 duplicates)
  const r1 = await call("aitherium", { id: "u_lead", login: "lead1" });
  assert.equal(r1.status, 201);
  const b1 = await r1.json();
  assert.equal(b1.idempotent, false);
  assert.equal(b1.inserted.servidora_incidents, 2);
  assert.equal(b1.inserted.sophidora_articles, 2);
  assert.equal(b1.inserted.whisperwell_streams, 2);
  assert.equal(b1.inserted.serenehr_employees, 3);
  assert.equal(b1.inserted.hydra_decisions, 2);
  assert.equal(b1.inserted.hydra_receipts, 1);
  assert.equal(b1.inserted.uprize_roles, 4);
  assert.equal(b1.inserted.greetwell_contacts, 2);
  assert.equal(b1.inserted.greetwell_conversations, 2);
  assert.equal(b1.inserted.greetwell_articles, 2);
  assert.equal(b1.inserted.datawell_tables, 2);
  assert.equal(b1.inserted.datawell_notebooks, 1);
  assert.equal(b1.inserted.datawell_jobs, 1);

  const r2 = await call("aitherium", { id: "u_lead", login: "lead1" });
  assert.equal(r2.status, 200);
  assert.equal((await r2.json()).idempotent, true);

  // 3. Lead seeds occupysaas (201) cleanly and preserves existing receipt prev_hash chain
  await db.exec(`
    INSERT INTO project_hydra_receipts (
      id, project_id, event_id, record_type, playbook, trust_tier, status,
      steps_json, rollback_plan_json, anb_cells_json, prev_hash, receipt_hash, executed_by, created_at
    ) VALUES (
      'hrc_prior_occ', 'p_occ', 'ev_prior_occ', 'execution', 'deal_to_delivery', 'T0', 'executed',
      '[]', '[]', '[]', '0000000000000000000000000000000000000000000000000000000000000000',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'autopilot:t0', '2026-01-01T00:00:00.000Z'
    );
  `);
  const r3 = await call("occupysaas", { id: "u_lead", login: "lead1" });
  assert.equal(r3.status, 201);
  const b3 = await r3.json();
  assert.equal(b3.org_name, "OccupySaaS Collective");
  assert.equal(b3.inserted.servidora_incidents, 2);
  assert.equal(b3.inserted.serenehr_employees, 2);
  const occReceipts = (await db.prepare("SELECT prev_hash, receipt_hash FROM project_hydra_receipts WHERE project_id = 'p_occ' ORDER BY created_at ASC, rowid ASC").all()).results;
  assert.equal(occReceipts.length, 2);
  assert.equal(occReceipts[1].prev_hash, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "Seeded receipt must chain prev_hash to existing tip receipt");
});

test("Unified Worker exposes Whisperwell, SereneHR, Servidora, Sophidora & Ops Autopilot in /api/store/apps & OpenAPI", async () => {
  const env = { APP_ORIGIN: "https://www.openaw.org" };
  const storeRes = await worker.fetch(new Request("https://www.openaw.org/api/store/apps"), env, { waitUntil() {} });
  assert.equal(storeRes.status, 200);
  const storeJson = await storeRes.json();
  for (const slug of ["servidora", "sophidora", "whisperwell", "serenehr", "greetwell", "datawell", "hydra-ops", "uprize-roles"]) {
    assert.ok(storeJson.apps.some((a) => a.slug === slug && a.price_cents === 0), `Missing free store app: ${slug}`);
  }
  const oaRes = await worker.fetch(new Request("https://www.openaw.org/api/openapi.json"), env, { waitUntil() {} });
  const oa = await oaRes.json();
  assert.ok(oa.paths["/api/projects/{slug}/servidora/incidents"]);
  assert.ok(oa.paths["/api/projects/{slug}/sophidora/search"]);
  assert.ok(oa.paths["/api/projects/{slug}/whisperwell/api/v1/messages"]);
  assert.ok(oa.paths["/api/projects/{slug}/serenehr/employees"]);
  assert.ok(oa.paths["/api/projects/{slug}/greetwell/conversations"]);
  assert.ok(oa.paths["/api/projects/{slug}/greetwell/help-center"]);
  assert.ok(oa.paths["/api/projects/{slug}/datawell/catalogs"]);
  assert.ok(oa.paths["/api/projects/{slug}/datawell/sql/query"]);
  assert.ok(oa.paths["/api/projects/{slug}/datawell/queries"]);
  assert.ok(oa.paths["/api/projects/{slug}/hydra-ops/brief"]);
  assert.ok(oa.paths["/api/projects/{slug}/uprize-roles"]);

  // Authenticated /mcp tools/call regression:
  // 1) SereneHR & HydraOps do NOT hijack downstream tools like get_workforce_catalog
  // 2) serenehr_list_employees and hydra_ops_morning_brief execute cleanly via /mcp
  const db = makeSqliteD1();
  try {
    await db.exec(BASE_SCHEMA_SQL + `
      CREATE TABLE IF NOT EXISTS api_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        prefix TEXT NOT NULL DEFAULT '',
        token_hash TEXT UNIQUE NOT NULL,
        scopes TEXT NOT NULL DEFAULT '["read","write"]',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        last_used_at TEXT,
        expires_at TEXT,
        revoked_at TEXT
      );
      INSERT INTO users (id, login, name) VALUES ('u_mcp','lead1','Lead');
      INSERT INTO projects (id, slug, name, visibility) VALUES ('p_mcp','aitherium','Aitherium','public');
      INSERT INTO memberships (project_id, user_id, role) VALUES ('p_mcp','u_mcp','lead');
    `);
    const pat = "oaw_pat_hydra_mcp_regression_token_01";
    const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pat));
    const patHash = Array.from(new Uint8Array(hashBuf), (b) => b.toString(16).padStart(2, "0")).join("");
    await db.prepare("INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, scopes, expires_at) VALUES ('tok_1','u_mcp','test','oaw_pat_',?,'read write','2029-01-01T00:00:00Z')").bind(patHash).run();

    const authEnv = { ...env, DB: db };
    const callMcp = async (toolName, args) => {
      const r = await worker.fetch(
        new Request("https://www.openaw.org/mcp", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${pat}` },
          body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: toolName, arguments: args } })
        }),
        authEnv,
        { waitUntil() {} }
      );
      assert.equal(r.status, 200);
      return await r.json();
    };
    const wfRes = await callMcp("get_workforce_catalog", {});
    assert.ok(wfRes.result && !wfRes.result.isError, `Downstream get_workforce_catalog was hijacked: ${JSON.stringify(wfRes)}`);
    const hrRes = await callMcp("serenehr_list_employees", { slug: "aitherium" });
    assert.ok(hrRes.result && !hrRes.result.isError, `serenehr_list_employees failed: ${JSON.stringify(hrRes)}`);
    const briefRes = await callMcp("hydra_ops_morning_brief", { slug: "aitherium" });
    assert.ok(briefRes.result && !briefRes.result.isError, `hydra_ops_morning_brief failed: ${JSON.stringify(briefRes)}`);
    const gwRes = await callMcp("greetwell_list_conversations", { slug: "aitherium" });
    assert.ok(gwRes.result && !gwRes.result.isError, `greetwell_list_conversations failed: ${JSON.stringify(gwRes)}`);
    const dwRes = await callMcp("datawell_list_catalogs", { slug: "aitherium" });
    assert.ok(dwRes.result && !dwRes.result.isError, `datawell_list_catalogs failed: ${JSON.stringify(dwRes)}`);
  } finally {
    db.close();
  }
});

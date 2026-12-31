// node --test cloudflare/openaw-app/test/workspace-servidora.test.mjs
// Real-SQLite D1 tests for Servidora ITSM (OccupySaaS ServiceNow-compatible Help Desk) in openAW Workspaces:
// - Constant-time HMAC-SHA256 webhook signing/verification + SSRF URL validation + ITIL priority matrix
// - Lead-only binding config with AES-GCM sealed secrets (zero raw secret/token echo)
// - Fail-closed webhooks (403) + valid webhook upsert + Space embed + idempotent event_id dedupe
// - Incidents, Work Notes, Problems, Service Catalog, Requests, SLAs, Declarative W1 Flows, Self-Service Portal
// - Aither AI Triage with Sophidora KB matching + Escalate-to-Gidora + CRM-to-Servidora onboarding cross-links
// - ServiceNow-compatible /api/now/table/* in both sovereign D1 mode AND live_proxy bridge mode
// - MCP tools (read/write scope gating) + OpenAPI paths + private-Space ACL isolation

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  ensureServidoraTables,
  createServidoraRoutes,
  createOnboardingIncidentFromDeal,
  computeItilPriority,
  cleanServidoraHttpsUrl,
  signServidoraWebhook,
  verifyServidoraWebhookSignature,
  SERVIDORA_MCP_TOOLS,
  handleServidoraMcpTool,
  SERVIDORA_OPENAPI_PATHS
} from "../src/workspace-servidora.js";
import { ensureSophidoraTables } from "../src/workspace-sophidora.js";

const ORIGIN = "https://openaw-preview.aitherium.com";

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
    batch: async (stmts) => (await rpc({ op: "batch", stmts: stmts.map((s) => ({ sql: s.sql, params: s.params })) })).results,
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

function makeHarness(db, extraDeps = {}) {
  let idSeq = 0;
  const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
  const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results || [];
  const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run();
  const newId = (p) => `${p}_${++idSeq}`;
  const nowIso = () => new Date().toISOString();
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  const fail = (status, code, message) => { throw new HttpError(status, code, message); };
  const deny = (msg) => fail(403, "forbidden", msg);
  const readJson = async (req) => { try { return await req.json(); } catch { fail(400, "bad_json", "Invalid JSON"); } };
  const projectBySlug = (env, slug) => one(env, "SELECT * FROM projects WHERE slug = ?", slug);
  const loadProject = async (env, slug) => {
    const p = await projectBySlug(env, slug);
    if (!p) fail(404, "not_found", "Project not found");
    return p;
  };
  const membershipOf = (env, pid, uid) => uid ? one(env, "SELECT * FROM memberships WHERE project_id = ? AND user_id = ?", pid, uid) : Promise.resolve(null);
  const channelByKey = (env, pid, key) => one(env, "SELECT * FROM channels WHERE project_id = ? AND key = ?", pid, key);
  const RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 };
  const can = (action, { user, membership, project }) => {
    const role = (!user || user.banned_at || !membership || membership.banned_at) ? "visitor" : membership.role;
    const r = RANK[role] || 0;
    if (action === "read") return project.visibility === "public" || r >= 1;
    if (action === "lead") return r >= 3;
    return false;
  };
  const insertMessage = async (env, { channel, userId, body, embed = null }) => {
    const id = newId("msg");
    const createdAt = nowIso();
    await run(env, "INSERT INTO messages (id, channel_id, author_id, body, embed, created_at) VALUES (?,?,?,?,?,?)",
      id, channel.id, userId, body, embed ? JSON.stringify(embed) : null, createdAt);
    return { id, channel_id: channel.id, author_id: userId, body, embed, created_at: createdAt };
  };
  const audit = async (env, { projectId = null, actorId = null, action, target = null, detail = null }) => {
    await run(env, "INSERT INTO audit_log (id, project_id, actor_id, action, target, detail) VALUES (?,?,?,?,?,?)",
      newId("aud"), projectId, actorId, action, target, detail ? JSON.stringify(detail) : null);
  };
  const deps = {
    json, fail, deny, one, all, run, newId, nowIso, readJson,
    can, isSiteAdmin: (u) => Boolean(u && u.is_site_admin),
    loadProject, projectBySlug, membershipOf, channelByKey,
    insertMessage, broadcast: async () => {}, emitWorkspaceEvent: async () => {},
    appOrigin: () => ORIGIN, audit,
    ...extraDeps
  };
  const routes = createServidoraRoutes(deps);
  const env = { DB: db, APP_ORIGIN: ORIGIN, SESSION_SECRET: "test-session-secret-servidora" };
  const ctx = { waitUntil() {} };

  async function handleApi(req, _env = env, _ctx = ctx, url = new URL(req.url), user = null) {
    for (const [m, rx, fn] of routes) {
      if (m !== req.method) continue;
      const match = rx.exec(url.pathname);
      if (!match) continue;
      try {
        return await fn({ req, env: _env, ctx: _ctx, url, user }, ...match.slice(1));
      } catch (err) {
        if (err instanceof HttpError) {
          return json({ ok: false, error: { code: err.code, message: err.message } }, err.status);
        }
        throw err;
      }
    }
    return json({ ok: false, error: { code: "not_found", message: "Route not found" } }, 404);
  }

  return { env, ctx, deps, handleApi };
}

test("Servidora pure helpers: HMAC-SHA256, ITIL priority matrix, and SSRF URL guard", async () => {
  const secret = "servidora-hmac-secret-123456";
  const body = JSON.stringify({ event_id: "ev-1", number: "INC0001001", short_description: "Outage" });
  const sig = await signServidoraWebhook(body, secret);
  const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  assert.equal(sig, expected);
  assert.equal(await verifyServidoraWebhookSignature(body, sig, secret), true);
  assert.equal(await verifyServidoraWebhookSignature(body + " ", sig, secret), false);
  assert.equal(await verifyServidoraWebhookSignature(body, "sha256=deadbeef", secret), false);

  assert.equal(computeItilPriority(1, 1), 1);
  assert.equal(computeItilPriority(1, 2), 2);
  assert.equal(computeItilPriority(2, 2), 3);
  assert.equal(computeItilPriority(3, 3), 5);

  assert.equal(cleanServidoraHttpsUrl("https://itsm.aitherium.com/"), "https://itsm.aitherium.com");
  assert.equal(cleanServidoraHttpsUrl("http://itsm.aitherium.com"), null);
  assert.equal(cleanServidoraHttpsUrl("https://127.0.0.1/api"), null);
  assert.equal(cleanServidoraHttpsUrl("https://169.254.169.254/latest"), null);
  assert.equal(cleanServidoraHttpsUrl("https://10.0.0.5/api"), null);
  assert.equal(cleanServidoraHttpsUrl("https://servidora.local/api"), null);
  assert.equal(cleanServidoraHttpsUrl("https://100.100.100.200/latest"), null);
  assert.equal(cleanServidoraHttpsUrl("https://100.64.0.1/api"), null);
  assert.equal(cleanServidoraHttpsUrl("https://[::ffff:127.0.0.1]/api"), null);
  assert.equal(cleanServidoraHttpsUrl("https://metadata.google.internal/computeMetadata/v1"), null);
  assert.equal(cleanServidoraHttpsUrl("https://metadata.goog/computeMetadata/v1"), null);
  assert.equal(cleanServidoraHttpsUrl("https://instance-data/latest"), null);
});

test("Servidora ITSM full lifecycle: binding, fail-closed webhooks, incidents, notes, AI triage, catalog, SLAs, flows, Gidora & CRM cross-links", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  await ensureServidoraTables({ DB: db });
  await ensureSophidoraTables({ DB: db });

  await db.exec(`
    INSERT INTO users (id, login, name) VALUES ('u_lead','lead1','Lead User'),('u_mem','mem1','Member'),('u_out','out1','Outsider');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_priv','acme-ops','Acme Ops','private');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv','u_lead','lead'),('p_priv','u_mem','member');
    INSERT INTO channels (id, project_id, key, name, type, position) VALUES ('c_gen','p_priv','general','General','text',0);
  `);

  const lead = { id: "u_lead", login: "lead1", name: "Lead User", scopes: ["read", "write"] };
  const member = { id: "u_mem", login: "mem1", name: "Member", scopes: ["read"] };
  const outsider = { id: "u_out", login: "out1", name: "Outsider", scopes: ["read", "write"] };
  const { env, ctx, deps, handleApi } = makeHarness(db);

  // Private-Space ACL isolation for outsider -> 404
  const outRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/portal`), env, ctx, undefined, outsider);
  assert.equal(outRes.status, 404);

  // Member cannot configure binding -> 403
  const memCfg = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/integrations/servidora`, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "sovereign_d1" })
  }), env, ctx, undefined, member);
  assert.equal(memCfg.status, 403);

  // Lead configures binding with webhook secret + api_token -> zero raw secret echo
  const webhookSecret = "servidora-super-secret-012345";
  const cfgRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/integrations/servidora`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      mode: "sovereign_d1",
      servidora_url: "https://itsm.acme.example",
      webhook_secret: webhookSecret,
      api_token: "tok_live_secret_99999",
      auto_triage_ai: true,
      enabled: true
    })
  }), env, ctx, undefined, lead);
  assert.equal(cfgRes.status, 200);
  const cfgText = await cfgRes.text();
  assert.equal(cfgText.includes(webhookSecret), false, "webhook_secret must never be echoed");
  assert.equal(cfgText.includes("tok_live_secret_99999"), false, "api_token must never be echoed");
  const cfgJson = JSON.parse(cfgText);
  assert.equal(cfgJson.binding.webhook_secret_configured, true);
  assert.equal(cfgJson.binding.api_token_configured, true);

  // Fail-closed webhook: bad signature -> 403
  const whPayload = JSON.stringify({
    event_id: "srv-ev-100",
    event_type: "incident.created",
    number: "INC0009001",
    short_description: "VPN gateway packet loss",
    priority: 2,
    category: "network"
  });
  const badWh = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/integrations/servidora/webhook`, {
    method: "POST", headers: { "content-type": "application/json", "x-servidora-signature": "sha256=" + "0".repeat(64) }, body: whPayload
  }), env, ctx);
  assert.equal(badWh.status, 403);

  // Valid signed webhook -> creates incident + posts Space embed; replay -> duplicate: true
  const goodSig = await signServidoraWebhook(whPayload, webhookSecret);
  const okWh1 = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/integrations/servidora/webhook`, {
    method: "POST", headers: { "content-type": "application/json", "x-servidora-signature": goodSig }, body: whPayload
  }), env, ctx);
  assert.equal(okWh1.status, 200);
  const okWh1Json = await okWh1.json();
  assert.equal(okWh1Json.duplicate, false);
  assert.equal(okWh1Json.incident.number, "INC0009001");
  assert.equal(okWh1Json.message.embed.type, "servidora_incident");

  const okWh2 = await handleApi(new Request(`${ORIGIN}/integrations/servidora/webhook?project=acme-ops`, {
    method: "POST", headers: { "content-type": "application/json", "x-servidora-signature": goodSig }, body: whPayload
  }), env, ctx);
  assert.equal((await okWh2.json()).duplicate, true);

  // Define a custom SLA and a declarative W1 Flow
  const slaRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/slas`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "P1 Critical 30m", priority_match: "1", response_minutes: 5, resolution_minutes: 30 })
  }), env, ctx, undefined, lead);
  assert.equal(slaRes.status, 201);

  const flowRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/flows`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "P1 Security Auto-Assign",
      trigger_type: "p1_opened",
      conditions: { category: "security" },
      actions: [
        { type: "assign_group", group: "soc-response" },
        { type: "add_work_note", body: "Auto-paged SOC on-call via W1 flow." }
      ]
    })
  }), env, ctx, undefined, lead);
  assert.equal(flowRes.status, 201);

  // Seed a matching Sophidora KB article so Aither AI Triage matches it
  await db.prepare(
    `INSERT INTO project_sophidora_articles (id, project_id, space_id, space_key, article_number, slug, title, summary, body_md, status, category, labels_json, version, created_at, updated_at)
     VALUES ('kba_1','p_priv','ks_1','RUNBOOKS','KB0001001','microsec-breach-runbook','MicroSec Malware Containment Runbook','Containment steps for malware breach alerts','Isolate host and verify awseal receipt','published','security','["microsec"]',1,'2026-12-29T00:00:00Z','2026-12-29T00:00:00Z')`
  ).run();

  // Create a P1 security incident -> triggers W1 flow + auto AI triage matching KB0001001
  const createIncRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/incidents`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      short_description: "MicroSec malware breach alert on edge gateway",
      description: "awzeal_microsec detected unauthorized token leak",
      impact: 1, urgency: 1, category: "security"
    })
  }), env, ctx, undefined, member);
  assert.equal(createIncRes.status, 201);
  const incData = await createIncRes.json();
  assert.equal(incData.incident.priority, 1);
  assert.equal(incData.incident.assignment_group, "soc-response");
  assert.equal(incData.flows_executed.length, 1);
  assert.equal(incData.incident.ai_triage.suggested_kb_articles[0].article_number, "KB0001001");

  // Add work note + run explicit AI triage with apply: true
  const noteRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/incidents/${incData.incident.number}/notes`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "work_note", body: "Isolated pod and captured awseal proof." })
  }), env, ctx, undefined, member);
  assert.equal(noteRes.status, 201);

  const triageRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/incidents/${incData.incident.number}/triage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ apply: true })
  }), env, ctx, undefined, lead);
  assert.equal(triageRes.status, 200);
  assert.equal((await triageRes.json()).incident.linked_kb_article_id, "KB0001001");

  // Escalate incident -> creates linked Gidora bug
  const escRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/incidents/${incData.incident.number}/escalate-gidora`, {
    method: "POST"
  }), env, ctx, undefined, lead);
  assert.equal(escRes.status, 201);
  const escJson = await escRes.json();
  assert.match(escJson.gidora_issue_key, /^GID-\d+$/);
  assert.equal(escJson.incident.linked_gidora_key, escJson.gidora_issue_key);

  // Problems CRUD
  const prbRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/problems`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ short_description: "Recurring edge token rotation issue", known_error: true, workaround: "Rotate key via Lockbox" })
  }), env, ctx, undefined, lead);
  assert.equal(prbRes.status, 201);
  assert.match((await prbRes.json()).problem.number, /^PRB\d+$/);

  // Service Catalog (auto-seeded) & Onboarding Request (auto-opens linked incident)
  const portalRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/portal`), env, ctx, undefined, member);
  assert.equal(portalRes.status, 200);
  const portalJson = await portalRes.json();
  assert.ok(portalJson.catalog.length >= 4);

  const reqRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-ops/servidora/requests`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ catalog_item_slug: "customer-onboarding", linked_deal_id: "DEAL-777", justification: "Closed won enterprise account" })
  }), env, ctx, undefined, member);
  assert.equal(reqRes.status, 201);
  const reqJson = await reqRes.json();
  assert.match(reqJson.request.number, /^REQ\d+$/);
  assert.ok(reqJson.request.linked_incident_id, "Onboarding request must auto-create linked incident");

  // CRM Deal -> Servidora Onboarding Incident helper (idempotent)
  const projectRow = await db.prepare("SELECT * FROM projects WHERE id = 'p_priv'").first();
  const onboard1 = await createOnboardingIncidentFromDeal(env, deps, {
    project: projectRow,
    deal: { id: "dl_1", external_deal_id: "SF-42", account_name: "Globex Corp", title: "Globex Annual", stage: "closed_won" },
    actorLogin: "salescompel"
  });
  const onboard2 = await createOnboardingIncidentFromDeal(env, deps, {
    project: projectRow,
    deal: { id: "dl_1", external_deal_id: "SF-42", account_name: "Globex Corp", title: "Globex Annual", stage: "closed_won" },
    actorLogin: "salescompel"
  });
  assert.equal(onboard1.id, onboard2.id);
  assert.equal(onboard1.linked_deal_id, "SF-42");

  // ServiceNow-compatible /api/now/table/incident in sovereign D1 mode
  const snowPost = await handleApi(new Request(`${ORIGIN}/api/now/table/incident?project=acme-ops`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ short_description: "Created via ServiceNow Table API", urgency: "1", impact: "2" })
  }), env, ctx, undefined, lead);
  assert.equal(snowPost.status, 201);
  const snowCreated = await snowPost.json();
  assert.ok(snowCreated.result.sys_id);
  assert.equal(snowCreated.result.priority, "2");

  const snowGet = await handleApi(new Request(`${ORIGIN}/api/now/table/incident/${snowCreated.result.number}?project=acme-ops`), env, ctx, undefined, member);
  assert.equal(snowGet.status, 200);
  assert.equal((await snowGet.json()).result.number, snowCreated.result.number);

  // MCP tools: read works for read-only token, write fails for read-only token, write succeeds for write token
  const need = (v, n) => { if (!v) throw new ToolError(`missing ${n}`); return v; };
  const mcpList = await handleServidoraMcpTool("servidora_list_incidents", { project: "acme-ops" }, { env, ctx, user: member, handleApi, appOrigin: () => ORIGIN, need, ToolError });
  assert.ok(mcpList.incidents.length >= 3);
  await assert.rejects(
    () => handleServidoraMcpTool("servidora_create_incident", { project: "acme-ops", short_description: "Blocked" }, { env, ctx, user: member, handleApi, appOrigin: () => ORIGIN, need, ToolError }),
    /read-only/
  );
  const mcpSla = await handleServidoraMcpTool("servidora_sla_status", { project: "acme-ops" }, { env, ctx, user: lead, handleApi, appOrigin: () => ORIGIN, need, ToolError });
  assert.equal(mcpSla.ok, true);
  assert.ok(SERVIDORA_MCP_TOOLS.length >= 5);
  assert.ok(SERVIDORA_OPENAPI_PATHS["/api/now/table/{table}"]);
});

test("Servidora live_proxy mode enforces write auth/RBAC before proxy, blocks redirects, and forwards authorized calls with sealed Bearer token", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  await ensureServidoraTables({ DB: db });
  await db.exec(`
    INSERT INTO users (id, login, name) VALUES ('u_lead','lead1','Lead'),('u_out','out1','Outsider');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_pub','live-ops','Live Ops','public');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub','u_lead','lead');
  `);

  const captured = [];
  let nextStatus = 200;
  const fakeFetch = async (url, opts) => {
    captured.push({ url, opts });
    if (nextStatus >= 300 && nextStatus < 400) {
      return new Response("", { status: nextStatus, headers: { location: "https://169.254.169.254/latest/meta-data/" } });
    }
    return new Response(JSON.stringify({ result: [{ sys_id: "remote-1", number: "INC0099999", short_description: "From live Servidora" }] }), {
      status: nextStatus,
      headers: { "content-type": "application/json" }
    });
  };
  const { env, ctx, handleApi } = makeHarness(db, { fetchImpl: fakeFetch });
  const lead = { id: "u_lead", login: "lead1", scopes: ["read", "write"] };
  const outsider = { id: "u_out", login: "out1", scopes: ["read", "write"] };

  const putRes = await handleApi(new Request(`${ORIGIN}/api/projects/live-ops/integrations/servidora`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "live_proxy", servidora_url: "https://servidora.customer.example", api_token: "srv_live_bearer_tok" })
  }), env, ctx, undefined, lead);
  assert.equal(putRes.status, 200);

  // CRITICAL regression guard: anonymous & non-member POST/PATCH in live_proxy mode MUST return 401/403 with 0 upstream fetch calls
  const anonPost = await handleApi(new Request(`${ORIGIN}/api/projects/live-ops/servidora/api/now/table/incident`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ short_description: "Unauthenticated injection" })
  }), env, ctx, undefined, null);
  assert.equal(anonPost.status, 401);
  assert.equal(captured.length, 0, "Anonymous POST must never invoke upstream fetch");

  const outPatch = await handleApi(new Request(`${ORIGIN}/api/now/table/incident/INC0099999?project=live-ops`, {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ state: "closed" })
  }), env, ctx, undefined, outsider);
  assert.equal(outPatch.status, 403);
  assert.equal(captured.length, 0, "Non-member PATCH must never invoke upstream fetch");

  // Authorized GET succeeds and sets redirect: "manual"
  const proxyRes = await handleApi(new Request(`${ORIGIN}/api/projects/live-ops/servidora/api/now/table/incident?sysparm_limit=5`), env, ctx, undefined, lead);
  assert.equal(proxyRes.status, 200);
  const proxyJson = await proxyRes.json();
  assert.equal(proxyJson.result[0].number, "INC0099999");
  assert.equal(captured.length, 1);
  assert.equal(captured[0].url, "https://servidora.customer.example/api/now/table/incident?sysparm_limit=5");
  assert.equal(captured[0].opts.headers.authorization, "Bearer srv_live_bearer_tok");
  assert.equal(captured[0].opts.redirect, "manual");

  // Upstream 302 redirect fails closed with 502 (never follows redirect or leaks Bearer token)
  nextStatus = 302;
  const redirRes = await handleApi(new Request(`${ORIGIN}/api/projects/live-ops/servidora/api/now/table/incident`), env, ctx, undefined, lead);
  assert.equal(redirRes.status, 502);
  assert.equal((await redirRes.json()).error.code, "upstream_redirect_blocked");
});

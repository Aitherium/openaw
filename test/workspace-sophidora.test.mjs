// node --test cloudflare/openaw-app/test/workspace-sophidora.test.mjs
// Real-SQLite D1 tests for Sophidora Knowledge Base (OccupySaaS Team Wiki) + Business Suite Registration:
// - Constant-time HMAC-SHA256 webhook signing/verification + SSRF URL validation
// - Lead-only binding config with AES-GCM sealed secrets (zero raw secret/token echo)
// - Spaces, Articles, Immutable SHA-256 Revision History & 1-click Restore, Ranked Full-Text Search
// - Servidora S6 Bidirectional Incident-to-KB Linking + AI Draft Generation from a live Servidora Incident
// - Live Sophidora Proxy mode via injectable fetchImpl
// - MCP tools (read/write scope gating) + OpenAPI paths
// - Business Suite Registration across STORE_APPS, CATALOG_PRESETS, workspace-business.js,
//   workspace-business-sync.js, worker.js OpenAPI/Store, business.html, workspace-hub.js, app.js & ecosystem-catalog.js

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  ensureSophidoraTables,
  createSophidoraRoutes,
  cleanSophidoraHttpsUrl,
  signSophidoraWebhook,
  verifySophidoraWebhookSignature,
  SOPHIDORA_MCP_TOOLS,
  handleSophidoraMcpTool,
  SOPHIDORA_OPENAPI_PATHS
} from "../src/workspace-sophidora.js";
import { ensureServidoraTables, createServidoraRoutes } from "../src/workspace-servidora.js";
import { STORE_APPS_BY_SLUG } from "../src/app-store.js";
import { CATALOG_PRESETS } from "../src/workspace-apps.js";
import { buildBusinessDeskManifest } from "../src/workspace-business.js";
import worker from "../src/worker.js";

const ORIGIN = "https://openaw-preview.aitherium.com";
const ROOT = path.resolve(import.meta.dirname, "..");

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

function makeCombinedHarness(db, extraDeps = {}) {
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
  const routes = [...createServidoraRoutes(deps), ...createSophidoraRoutes(deps)];
  const env = { DB: db, APP_ORIGIN: ORIGIN, SESSION_SECRET: "test-session-secret-sophidora" };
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

test("Sophidora pure helpers: HMAC-SHA256 verification and SSRF URL guard", async () => {
  const secret = "sophidora-hmac-secret-987654";
  const body = JSON.stringify({ event_id: "kb-1", title: "ZeroAuthy Setup" });
  const sig = await signSophidoraWebhook(body, secret);
  const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  assert.equal(sig, expected);
  assert.equal(await verifySophidoraWebhookSignature(body, sig, secret), true);
  assert.equal(await verifySophidoraWebhookSignature(body + "x", sig, secret), false);

  assert.equal(cleanSophidoraHttpsUrl("https://wiki.aitherium.com/"), "https://wiki.aitherium.com");
  assert.equal(cleanSophidoraHttpsUrl("http://wiki.aitherium.com"), null);
  assert.equal(cleanSophidoraHttpsUrl("https://localhost/kb"), null);
  assert.equal(cleanSophidoraHttpsUrl("https://192.168.1.10/kb"), null);
  assert.equal(cleanSophidoraHttpsUrl("https://100.100.100.200/kb"), null);
  assert.equal(cleanSophidoraHttpsUrl("https://100.64.1.2/kb"), null);
  assert.equal(cleanSophidoraHttpsUrl("https://[::ffff:127.0.0.1]/kb"), null);
  assert.equal(cleanSophidoraHttpsUrl("https://metadata.google.internal/kb"), null);
  assert.equal(cleanSophidoraHttpsUrl("https://metadata.goog/kb"), null);
  assert.equal(cleanSophidoraHttpsUrl("https://instance-data/kb"), null);
});

test("Sophidora full lifecycle: spaces, articles, revisions & restore, full-text search, S6 incident linking, AI draft, webhooks & MCP", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  await ensureServidoraTables({ DB: db });
  await ensureSophidoraTables({ DB: db });

  await db.exec(`
    INSERT INTO users (id, login, name) VALUES ('u_lead','lead1','Lead'),('u_mem','mem1','Member'),('u_out','out1','Outsider');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_priv','acme-kb','Acme KB','private');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv','u_lead','lead'),('p_priv','u_mem','member');
    INSERT INTO channels (id, project_id, key, name, type, position) VALUES ('c_gen','p_priv','general','General','text',0);
  `);

  const lead = { id: "u_lead", login: "lead1", scopes: ["read", "write"] };
  const member = { id: "u_mem", login: "mem1", scopes: ["read"] };
  const outsider = { id: "u_out", login: "out1", scopes: ["read", "write"] };
  const { env, ctx, handleApi } = makeCombinedHarness(db);

  // Private-Space ACL isolation -> 404
  assert.equal((await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/articles`), env, ctx, undefined, outsider)).status, 404);

  // Lead configures Sophidora binding -> zero secret echo
  const secret = "sophidora-webhook-secret-xyz";
  const cfgRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/integrations/sophidora`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "sovereign_d1", sophidora_url: "https://wiki.acme.example", default_space_key: "RUNBOOKS", webhook_secret: secret, api_token: "sph_tok_hidden" })
  }), env, ctx, undefined, lead);
  assert.equal(cfgRes.status, 200);
  const cfgRaw = await cfgRes.text();
  assert.equal(cfgRaw.includes(secret), false);
  assert.equal(cfgRaw.includes("sph_tok_hidden"), false);

  // Fail-closed webhook + valid webhook + duplicate dedupe
  const whBody = JSON.stringify({ event_id: "sph-ev-1", title: "SSO Troubleshooting", body_md: "Check ZeroAuthy issuer URL." });
  assert.equal((await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/integrations/sophidora/webhook`, {
    method: "POST", headers: { "content-type": "application/json" }, body: whBody
  }), env, ctx)).status, 403);

  const whSig = await signSophidoraWebhook(whBody, secret);
  const whOk1 = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/integrations/sophidora/webhook`, {
    method: "POST", headers: { "content-type": "application/json", "x-sophidora-signature": whSig }, body: whBody
  }), env, ctx);
  assert.equal(whOk1.status, 200);
  const whOk1Json = await whOk1.json();
  assert.equal(whOk1Json.duplicate, false);
  assert.equal(whOk1Json.message.embed.type, "sophidora_article");

  const whOk2 = await handleApi(new Request(`${ORIGIN}/integrations/sophidora/webhook?project=acme-kb`, {
    method: "POST", headers: { "content-type": "application/json", "x-sophidora-signature": whSig }, body: whBody
  }), env, ctx);
  assert.equal((await whOk2.json()).duplicate, true);

  // Create custom Space + Article -> Edit (v2) -> Inspect Revisions -> Restore v1 (creates v3)
  const spRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/spaces`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ space_key: "ONBOARDING", name: "Customer Onboarding" })
  }), env, ctx, undefined, lead);
  assert.equal(spRes.status, 201);

  const artCreate = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/articles`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      space_key: "ONBOARDING",
      title: "Enterprise ZeroAuthy Provisioning Guide",
      body_md: "# Step 1\nConfigure OIDC issuer and client ID.",
      labels: ["zeroauthy", "onboarding"]
    })
  }), env, ctx, undefined, member);
  assert.equal(artCreate.status, 201);
  const art1 = (await artCreate.json()).article;
  assert.equal(art1.version, 1);

  const artEdit = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/articles/${art1.article_number}`, {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ body_md: "# Step 1\nConfigure OIDC issuer, client ID, and MFA passkeys.", change_note: "Added passkey step" })
  }), env, ctx, undefined, lead);
  assert.equal(artEdit.status, 200);
  assert.equal((await artEdit.json()).article.version, 2);

  const revsRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/articles/${art1.article_number}/revisions`), env, ctx, undefined, member);
  const revsJson = await revsRes.json();
  assert.equal(revsJson.revisions.length, 2);
  assert.equal(revsJson.revisions[0].version, 2);
  assert.match(revsJson.revisions[0].sha256, /^[a-f0-9]{64}$/);

  const restoreRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/articles/${art1.article_number}/restore`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: 1 })
  }), env, ctx, undefined, lead);
  assert.equal(restoreRes.status, 200);
  const restored = await restoreRes.json();
  assert.equal(restored.article.version, 3);
  assert.match(restored.article.body_md, /Configure OIDC issuer and client ID\./);

  // Full-text ranked search
  const searchRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/search?q=ZeroAuthy+Provisioning`), env, ctx, undefined, member);
  assert.equal(searchRes.status, 200);
  const searchJson = await searchRes.json();
  assert.ok(searchJson.results.length >= 1);
  assert.equal(searchJson.results[0].article_number, art1.article_number);

  // Open a Servidora incident + add note + AI-draft a Sophidora KB article from it -> verify S6 bidirectional link!
  const incRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/servidora/incidents`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      short_description: "Postgres connection pool exhaustion on checkout",
      description: "PgBouncer max_client_conn hit 100%",
      category: "software",
      linked_deal_id: "DEAL-900",
      linked_gidora_key: "ENG-42"
    })
  }), env, ctx, undefined, lead);
  const inc = (await incRes.json()).incident;

  const aiDraftRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/articles/ai-draft`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ incident_ref: inc.number })
  }), env, ctx, undefined, lead);
  assert.equal(aiDraftRes.status, 201);
  const aiDraftJson = await aiDraftRes.json();
  assert.equal(aiDraftJson.article.ai_generated, true);
  assert.equal(aiDraftJson.article.status, "draft");
  assert.equal(aiDraftJson.links.some((l) => l.target_kind === "servidora_incident" && l.target_ref === inc.number), true);
  assert.equal(aiDraftJson.links.some((l) => l.target_kind === "gidora_issue" && l.target_ref === "ENG-42"), true);
  assert.equal(aiDraftJson.links.some((l) => l.target_kind === "crm_deal" && l.target_ref === "DEAL-900"), true);

  // Verify Servidora incident was bidirectionally updated with linked_kb_article_id (S6)
  const incCheck = await (await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/servidora/incidents/${inc.number}`), env, ctx, undefined, lead)).json();
  assert.equal(incCheck.incident.linked_kb_article_id, aiDraftJson.article.article_number);

  // Helpful feedback voting
  const fbRes = await handleApi(new Request(`${ORIGIN}/api/projects/acme-kb/sophidora/articles/${art1.article_number}/feedback`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ helpful: true })
  }), env, ctx, undefined, member);
  assert.equal((await fbRes.json()).article.helpful_yes, 1);

  // MCP tools + read-only scope guard
  const need = (v, n) => { if (!v) throw new ToolError(`missing ${n}`); return v; };
  const mcpSearch = await handleSophidoraMcpTool("sophidora_search_kb", { project: "acme-kb", q: "ZeroAuthy" }, { env, ctx, user: member, handleApi, appOrigin: () => ORIGIN, need, ToolError });
  assert.ok(mcpSearch.results.length >= 1);
  await assert.rejects(
    () => handleSophidoraMcpTool("sophidora_create_article", { project: "acme-kb", title: "Blocked" }, { env, ctx, user: member, handleApi, appOrigin: () => ORIGIN, need, ToolError }),
    /read-only/
  );
  assert.ok(SOPHIDORA_MCP_TOOLS.length >= 5);
  assert.ok(SOPHIDORA_OPENAPI_PATHS["/api/projects/{slug}/sophidora/search"]);
});

test("Sophidora live_proxy mode uses Sophidora OpenAPI paths (/api/sophidora/1/search, 404 fallback to /wiki/api/v2/pages) and blocks redirects", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  await ensureSophidoraTables({ DB: db });
  await db.exec(`
    INSERT INTO users (id, login, name) VALUES ('u_lead','lead1','Lead');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_pub','live-kb','Live KB','public');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub','u_lead','lead');
  `);

  const captured = [];
  let mode = "search_ok";
  const fakeFetch = async (url, opts) => {
    captured.push({ url, opts });
    if (mode === "redirect") {
      return new Response("", { status: 302, headers: { location: "https://127.0.0.1/secret" } });
    }
    if (mode === "search_404" && url.includes("/api/sophidora/1/search")) {
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ ok: true, results: [{ id: "pg-999", article_number: "KB999", title: "Remote Wiki Page" }] }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  };
  const { env, ctx, handleApi } = makeCombinedHarness(db, { fetchImpl: fakeFetch });
  const lead = { id: "u_lead", login: "lead1", scopes: ["read", "write"] };

  await handleApi(new Request(`${ORIGIN}/api/projects/live-kb/integrations/sophidora`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "live_proxy", sophidora_url: "https://wiki.customer.example", api_token: "sph_live_token_123" })
  }), env, ctx, undefined, lead);

  // 1. Search maps q -> query and space -> spaceId on /api/sophidora/1/search with redirect: manual
  const res = await handleApi(new Request(`${ORIGIN}/api/projects/live-kb/sophidora/search?q=remote&space=RUNBOOKS`), env, ctx, undefined, lead);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).results[0].article_number, "KB999");
  assert.equal(captured[0].url, "https://wiki.customer.example/api/sophidora/1/search?query=remote&spaceId=RUNBOOKS&limit=25");
  assert.equal(captured[0].opts.headers.authorization, "Bearer sph_live_token_123");
  assert.equal(captured[0].opts.redirect, "manual");

  // 2. 404 on /api/sophidora/1/search cleanly falls back to /wiki/api/v2/pages?status=current
  mode = "search_404";
  const fbRes = await handleApi(new Request(`${ORIGIN}/api/projects/live-kb/sophidora/search?q=fallback&space=KB`), env, ctx, undefined, lead);
  assert.equal(fbRes.status, 200);
  assert.equal(captured[1].url, "https://wiki.customer.example/api/sophidora/1/search?query=fallback&spaceId=KB&limit=25");
  assert.equal(captured[2].url, "https://wiki.customer.example/wiki/api/v2/pages?status=current&limit=25&spaceId=KB&title=fallback");

  // 3. Articles list proxies to /wiki/api/v2/pages?status=current
  mode = "search_ok";
  const listRes = await handleApi(new Request(`${ORIGIN}/api/projects/live-kb/sophidora/articles?space_key=KB&status=published`), env, ctx, undefined, lead);
  assert.equal(listRes.status, 200);
  assert.equal(captured[3].url, "https://wiki.customer.example/wiki/api/v2/pages?status=current&spaceId=KB&limit=50");

  // 4. Upstream 302 redirect fails closed with 502
  mode = "redirect";
  const redirRes = await handleApi(new Request(`${ORIGIN}/api/projects/live-kb/sophidora/articles`), env, ctx, undefined, lead);
  assert.equal(redirRes.status, 502);
  assert.equal((await redirRes.json()).error.code, "upstream_redirect_blocked");
});

test("Business Suite registration: STORE_APPS, CATALOG_PRESETS, Business Desk manifest, OpenAPI, MCP & UI wiring", async () => {
  for (const slug of ["servidora", "sophidora"]) {
    const app = STORE_APPS_BY_SLUG.get(slug);
    assert.ok(app, `${slug} must be registered in STORE_APPS`);
    assert.equal(app.price_cents, 0);
    assert.equal(app.price_label, "Free");
    assert.equal(app.category, "OccupySaaS");
    assert.ok(CATALOG_PRESETS.some((p) => p.slug === slug && p.tab_key === `__${slug}__`), `CATALOG_PRESETS must include ${slug}`);
  }

  const manifest = buildBusinessDeskManifest("https://www.openaw.org");
  assert.ok(manifest.pillars.occupysaas_suite, "Business Desk manifest must expose pillars.occupysaas_suite");
  const suiteSlugs = manifest.pillars.occupysaas_suite.apps.map((a) => a.slug);
  for (const s of ["salescompel", "gidora", "servidora", "sophidora"]) {
    assert.ok(suiteSlugs.includes(s), `occupysaas_suite missing ${s}`);
  }

  // Worker OpenAPI + /api/store/apps expose Servidora & Sophidora
  const baseEnv = { APP_ORIGIN: "https://www.openaw.org" };
  const oa = await (await worker.fetch(new Request("https://www.openaw.org/api/openapi.json"), baseEnv, { waitUntil() {} })).json();
  assert.ok(oa.paths["/api/projects/{slug}/servidora/incidents"]);
  assert.ok(oa.paths["/api/projects/{slug}/sophidora/search"]);
  assert.ok(oa.paths["/api/now/table/{table}"]);
  const toolNames = oa["x-mcp"].tools.map((t) => t.name);
  assert.ok(toolNames.includes("servidora_create_incident"));
  assert.ok(toolNames.includes("sophidora_draft_from_incident"));

  const storeApps = await (await worker.fetch(new Request("https://www.openaw.org/api/store/apps"), baseEnv, { waitUntil() {} })).json();
  assert.ok(storeApps.apps.some((a) => a.slug === "servidora" && a.price_cents === 0));
  assert.ok(storeApps.apps.some((a) => a.slug === "sophidora" && a.price_cents === 0));

  // UI files wire Servidora & Sophidora with zero inline onclick handlers
  const bizHtml = fs.readFileSync(path.join(ROOT, "public", "business.html"), "utf8");
  const bizJs = fs.readFileSync(path.join(ROOT, "public", "business.js"), "utf8");
  const hubJs = fs.readFileSync(path.join(ROOT, "public", "workspace-hub.js"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "public", "app.js"), "utf8");
  const ecoJs = fs.readFileSync(path.join(ROOT, "public", "ecosystem-catalog.js"), "utf8");

  assert.match(bizHtml, /Servidora ITSM/);
  assert.match(bizHtml, /Sophidora Knowledge/);
  assert.match(bizJs, /ws-servidora/);
  assert.match(bizJs, /ws-sophidora/);
  assert.match(hubJs, /__servidora__/);
  assert.match(hubJs, /__sophidora__/);
  assert.match(appJs, /mountServidoraWorkspacePane/);
  assert.match(appJs, /mountSophidoraWorkspacePane/);
  assert.match(appJs, /crmtoincident/);
  assert.match(appJs, /servidoraescalate/);
  assert.match(appJs, /servidoradraftkb/);
  assert.match(ecoJs, /"id": "servidora"/);
  assert.match(ecoJs, /"id": "sophidora"/);
});

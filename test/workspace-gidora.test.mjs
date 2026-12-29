// node --test cloudflare/openaw-app/test/workspace-gidora.test.mjs
// Real-SQLite D1 tests for Gidora (OccupySaaS Jira-compatible Issue Tracker) integration:
// - Constant-time HMAC-SHA256 signGidoraWebhook / verifyGidoraWebhookSignature (X-Gidora-Signature)
// - Fail-closed 403 on missing, tampered, wrong, or disabled webhook signatures
// - Lead-only binding config, https:// validation, masked secret (zero raw secret exposure)
// - Valid webhook on both /api/projects/:slug/integrations/gidora/webhook and /integrations/gidora/webhook
// - Idempotent replay dedupe on event_id / last_event_id (zero duplicate embeds)
// - GET/POST/PATCH /api/projects/:slug/gidora/issues with strict private-Space ACL isolation
// - GIDORA_MCP_TOOLS + handleGidoraMcpTool (read/write scope gating) + GIDORA_OPENAPI_PATHS contract

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  ensureGidoraTables,
  createGidoraRoutes,
  GIDORA_MCP_TOOLS,
  handleGidoraMcpTool,
  GIDORA_OPENAPI_PATHS,
  signGidoraWebhook,
  verifyGidoraWebhookSignature
} from "../src/workspace-gidora.js";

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
    batch: async (stmts) => {
      const r = await rpc({ op: "batch", stmts: stmts.map((s) => ({ sql: s.sql, params: s.params })) });
      return r.results;
    },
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

function makeHarness(db) {
  let idSeq = 0;
  const broadcasts = [];
  const fluxEvents = [];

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
  const deny = (message) => fail(403, "forbidden", message);
  const readJson = async (req) => {
    try { return await req.json(); } catch { fail(400, "bad_json", "Invalid JSON body"); }
  };
  const projectBySlug = (env, slug) => one(env, "SELECT * FROM projects WHERE slug = ?", slug);
  const loadProject = async (env, slug) => {
    const p = await projectBySlug(env, slug);
    if (!p) fail(404, "not_found", "Project not found");
    return p;
  };
  const membershipOf = (env, projectId, userId) => {
    if (!userId) return Promise.resolve(null);
    return one(env, "SELECT * FROM memberships WHERE project_id = ? AND user_id = ?", projectId, userId);
  };
  const channelByKey = (env, projectId, key) => one(
    env,
    "SELECT * FROM channels WHERE project_id = ? AND key = ?",
    projectId,
    key
  );
  const RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 };
  const can = (action, { user, membership, project }) => {
    const role = (!user || user.banned_at || !membership || membership.banned_at) ? "visitor" : membership.role;
    const r = RANK[role] || 0;
    if (action === "read") {
      if (project.visibility === "public" || project.visibility === "unlisted") return true;
      return r >= 1;
    }
    if (action === "lead") return r >= 3;
    if (action === "owner") return r >= 4;
    return false;
  };
  const insertMessage = async (env, { channel, threadId = null, userId, body, replyTo = null, embed = null }) => {
    const id = newId("msg");
    const createdAt = nowIso();
    await run(
      env,
      "INSERT INTO messages (id, channel_id, thread_id, author_id, body, reply_to, embed, created_at) VALUES (?,?,?,?,?,?,?,?)",
      id,
      channel.id,
      threadId,
      userId,
      body,
      replyTo,
      embed ? JSON.stringify(embed) : null,
      createdAt
    );
    return {
      id,
      channel_id: channel.id,
      author_id: userId,
      body,
      embed,
      created_at: createdAt
    };
  };
  const broadcast = async (_env, channelId, event) => {
    broadcasts.push({ channelId, event });
  };
  const emitWorkspaceEvent = async (_env, ev) => {
    fluxEvents.push(ev);
  };
  const audit = async (env, { projectId = null, actorId = null, action, target = null, detail = null }) => {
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

  const deps = {
    json,
    fail,
    deny,
    one,
    all,
    run,
    newId,
    nowIso,
    readJson,
    can,
    isSiteAdmin: () => false,
    loadProject,
    projectBySlug,
    membershipOf,
    channelByKey,
    insertMessage,
    broadcast,
    emitWorkspaceEvent,
    appOrigin: (e) => e.APP_ORIGIN || ORIGIN,
    audit
  };

  const routes = createGidoraRoutes(deps);
  const env = { DB: db, APP_ORIGIN: ORIGIN };

  async function handleApi(req, reqEnv, ctx, url, user) {
    const pathname = url.pathname.replace(/\/+$/, "");
    for (const [method, regex, handler] of routes) {
      if (method !== req.method) continue;
      const m = regex.exec(pathname);
      if (!m) continue;
      try {
        return await handler({ req, env: reqEnv, ctx, user, url }, ...m.slice(1));
      } catch (err) {
        if (err instanceof HttpError) {
          return json({ error: err.code, message: err.message }, err.status);
        }
        throw err;
      }
    }
    return json({ error: "not_found" }, 404);
  }

  async function call(method, path, { user = null, body = undefined, rawBody = undefined, headers = {} } = {}) {
    const reqHeaders = new Headers(headers);
    let payload;
    if (rawBody !== undefined) {
      payload = rawBody;
    } else if (body !== undefined) {
      reqHeaders.set("content-type", "application/json");
      payload = JSON.stringify(body);
    }
    const req = new Request(`${ORIGIN}${path}`, { method, headers: reqHeaders, body: payload });
    const res = await handleApi(req, env, { waitUntil: (p) => p }, new URL(req.url), user);
    return { status: res.status, data: await res.json() };
  }

  return { env, handleApi, call, broadcasts, fluxEvents };
}

async function seedSpace(db) {
  await db.exec(BASE_SCHEMA_SQL);
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_lead", "lead_user", "Lead User").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_contrib", "dev_user", "Dev User").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_member", "viewer_user", "Viewer").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_out", "outsider", "Outsider").run();

  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)")
    .bind("p_priv", "eng-core", "Engineering Core", "private").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)")
    .bind("p_priv", "u_lead", "lead").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)")
    .bind("p_priv", "u_contrib", "contributor").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)")
    .bind("p_priv", "u_member", "member").run();
  await db.prepare("INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?,?,?,?,?,?)")
    .bind("ch_eng", "p_priv", "engineering", "engineering", "text", 0).run();
}

test("HMAC-SHA256 signing & constant-time verification match Node crypto", async () => {
  const secret = "gidora-hmac-test-secret-2026";
  const body = JSON.stringify({ event_type: "issue.updated", issue_key: "ENG-7", status: "in_progress" });
  const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  const sig = await signGidoraWebhook(body, secret);
  assert.equal(sig, expected);
  assert.equal(await verifyGidoraWebhookSignature(body, sig, secret), true);
  assert.equal(await verifyGidoraWebhookSignature(body, sig.toUpperCase(), secret), true);
  assert.equal(await verifyGidoraWebhookSignature(`${body} `, sig, secret), false);
  assert.equal(await verifyGidoraWebhookSignature(body, "sha256=deadbeef", secret), false);
  assert.equal(await verifyGidoraWebhookSignature(body, "", secret), false);
  assert.equal(await verifyGidoraWebhookSignature(body, sig, ""), false);
});

test("Lead-only binding config, https validation, masked secret, and fail-closed webhooks", async () => {
  const db = makeSqliteD1();
  try {
    await seedSpace(db);
    const h = makeHarness(db);
    await ensureGidoraTables(h.env);

    const lead = { id: "u_lead", login: "lead_user", name: "Lead User", scopes: ["read", "write"] };
    const member = { id: "u_member", login: "viewer_user", name: "Viewer", scopes: ["read"] };
    const outsider = { id: "u_out", login: "outsider", name: "Outsider", scopes: ["read", "write"] };

    // Unauthenticated & non-lead rejected
    assert.equal((await h.call("GET", "/api/projects/eng-core/integrations/gidora")).status, 401);
    assert.equal((await h.call("GET", "/api/projects/eng-core/integrations/gidora", { user: outsider })).status, 404);
    assert.equal((await h.call("GET", "/api/projects/eng-core/integrations/gidora", { user: member })).status, 403);

    // Rejects non-https gidora_url and short secret
    const badUrl = await h.call("PUT", "/api/projects/eng-core/integrations/gidora", {
      user: lead,
      body: { gidora_url: "http://gidora.internal", webhook_secret: "super-strong-gidora-secret-01" }
    });
    assert.equal(badUrl.status, 400);
    assert.equal(badUrl.data.error, "invalid_gidora_url");

    const badSec = await h.call("PUT", "/api/projects/eng-core/integrations/gidora", {
      user: lead,
      body: { gidora_url: "https://gidora.acme.example", webhook_secret: "short" }
    });
    assert.equal(badSec.status, 400);
    assert.equal(badSec.data.error, "invalid_webhook_secret");

    // Valid lead configuration masks raw secret
    const secret = "gidora-prod-webhook-secret-9988";
    const putRes = await h.call("PUT", "/api/projects/eng-core/integrations/gidora", {
      user: lead,
      body: {
        gidora_url: "https://gidora.acme.example/",
        gidora_project_key: "ENG",
        target_channel_key: "engineering",
        webhook_secret: secret,
        enabled: true
      }
    });
    assert.equal(putRes.status, 200);
    assert.equal(putRes.data.binding.gidora_url, "https://gidora.acme.example");
    assert.equal(putRes.data.binding.gidora_project_key, "ENG");
    assert.equal(putRes.data.binding.webhook_secret_configured, true);
    assert.equal(putRes.data.binding.webhook_secret_fingerprint.length, 12);
    assert.ok(!JSON.stringify(putRes.data).includes(secret), "raw secret must never be returned");

    // Fail-closed 403 on unsigned / wrong-signature webhook
    const rawBody = JSON.stringify({
      event_id: "evt_gid_001",
      event_type: "issue.created",
      issue_key: "ENG-101",
      summary: "Wire ZeroAuthy PKCE callback over Caddy TLS",
      status: "In Progress",
      priority: "high",
      issue_type: "story",
      assignee: "dev_user",
      sprint: "Sprint-14",
      labels: ["security", "oidc"]
    });

    const unsigned = await h.call("POST", "/api/projects/eng-core/integrations/gidora/webhook", { rawBody });
    assert.equal(unsigned.status, 403);
    assert.equal(unsigned.data.error, "signature_invalid");

    const wrongSig = await h.call("POST", "/api/projects/eng-core/integrations/gidora/webhook", {
      rawBody,
      headers: { "X-Gidora-Signature": await signGidoraWebhook(rawBody, "wrong-secret-0000") }
    });
    assert.equal(wrongSig.status, 403);

    // Signed webhook succeeds, syncs issue, posts embed + broadcast
    const validSig = await signGidoraWebhook(rawBody, secret);
    const okHook = await h.call("POST", "/api/projects/eng-core/integrations/gidora/webhook", {
      rawBody,
      headers: { "X-Gidora-Signature": validSig }
    });
    assert.equal(okHook.status, 200);
    assert.equal(okHook.data.verified, true);
    assert.equal(okHook.data.duplicate, false);
    assert.equal(okHook.data.issue.issue_key, "ENG-101");
    assert.equal(okHook.data.issue.status, "in_progress");
    assert.equal(okHook.data.issue.external_url, "https://gidora.acme.example/browse/ENG-101");
    assert.equal(okHook.data.message.embed.type, "gidora_issue");
    assert.equal(h.broadcasts.length, 1);

    // Idempotent replay dedupes without duplicate embeds or broadcasts
    const replay = await h.call("POST", "/api/projects/eng-core/integrations/gidora/webhook", {
      rawBody,
      headers: { "X-Gidora-Signature": validSig }
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.data.duplicate, true);
    assert.equal(h.broadcasts.length, 1);

    // Convenience /integrations/gidora/webhook?project=eng-core alias also verifies HMAC
    const rawBody2 = JSON.stringify({
      event_id: "evt_gid_002",
      event_type: "issue.resolved",
      issue_key: "ENG-101",
      status: "done",
      priority: "high"
    });
    const aliasOk = await h.call("POST", "/integrations/gidora/webhook?project=eng-core", {
      rawBody: rawBody2,
      headers: { "X-Gidora-Signature": await signGidoraWebhook(rawBody2, secret) }
    });
    assert.equal(aliasOk.status, 200);
    assert.equal(aliasOk.data.issue.status, "done");
    assert.equal(h.broadcasts.length, 2);
  } finally {
    db.close();
  }
});

test("Issues GET/POST/PATCH private-Space ACL + 4 MCP tools read/write scope gating + OpenAPI", async () => {
  const db = makeSqliteD1();
  try {
    await seedSpace(db);
    const h = makeHarness(db);
    await ensureGidoraTables(h.env);

    const lead = { id: "u_lead", login: "lead_user", name: "Lead User", scopes: ["read", "write"] };
    const contrib = { id: "u_contrib", login: "dev_user", name: "Dev User", scopes: ["read", "write"] };
    const contribRo = { id: "u_contrib", login: "dev_user", name: "Dev User", scopes: ["read"] };
    const member = { id: "u_member", login: "viewer_user", name: "Viewer", scopes: ["read", "write"] };
    const outsider = { id: "u_out", login: "outsider", name: "Outsider", scopes: ["read", "write"] };

    // Configure binding with project key ENG
    await h.call("PUT", "/api/projects/eng-core/integrations/gidora", {
      user: lead,
      body: { gidora_url: "https://gidora.acme.example", gidora_project_key: "ENG", enabled: true }
    });

    // Private-Space ACL: outsider gets 404, member can read but cannot write
    assert.equal((await h.call("GET", "/api/projects/eng-core/gidora/issues", { user: outsider })).status, 404);
    assert.equal((await h.call("POST", "/api/projects/eng-core/gidora/issues", {
      user: member,
      body: { summary: "Unauthorized issue" }
    })).status, 403);

    // Contributor creates issue with auto-incremented key ENG-1
    const created = await h.call("POST", "/api/projects/eng-core/gidora/issues", {
      user: contrib,
      body: {
        summary: "Add SalesCompel 3-principal Postgres init",
        description: "Ensure records and identity logins never hold owner privileges.",
        priority: "highest",
        issue_type: "task",
        assignee: "dev_user",
        sprint: "Sprint-15",
        labels: ["postgres", "crm"],
        story_points: 3
      }
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.issue.issue_key, "ENG-1");
    assert.equal(created.data.issue.priority, "highest");
    assert.deepEqual(created.data.issue.labels, ["postgres", "crm"]);

    // Patch by issue_key
    const patched = await h.call("PATCH", "/api/projects/eng-core/gidora/issues/ENG-1", {
      user: contrib,
      body: { status: "in_review", story_points: 5 }
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.issue.status, "in_review");
    assert.equal(patched.data.issue.story_points, 5);

    // Member can list issues and filter by status
    const listed = await h.call("GET", "/api/projects/eng-core/gidora/issues?status=in_review&priority=highest", {
      user: member
    });
    assert.equal(listed.status, 200);
    assert.equal(listed.data.issues.length, 1);
    assert.equal(listed.data.issues[0].issue_key, "ENG-1");

    // Verify exact 4 MCP tools & OpenAPI paths
    assert.deepEqual(
      GIDORA_MCP_TOOLS.map((t) => t.name),
      ["gidora_list_issues", "gidora_create_issue", "gidora_update_issue", "gidora_get_binding"]
    );
    assert.ok(GIDORA_OPENAPI_PATHS["/api/projects/{slug}/integrations/gidora"]);
    assert.ok(GIDORA_OPENAPI_PATHS["/api/projects/{slug}/integrations/gidora/webhook"]);
    assert.ok(GIDORA_OPENAPI_PATHS["/api/projects/{slug}/gidora/issues"]);
    assert.ok(GIDORA_OPENAPI_PATHS["/api/projects/{slug}/gidora/issues/{issueId}"]);

    const need = (v, k) => {
      if (!v) throw new ToolError(`Missing ${k}`);
      return String(v);
    };
    const mcpCtx = (user) => ({
      env: h.env,
      ctx: { waitUntil: (p) => p },
      user,
      handleApi: h.handleApi,
      appOrigin: () => ORIGIN,
      need,
      ToolError
    });

    // Read-only token is blocked from write MCP tools
    await assert.rejects(
      () => handleGidoraMcpTool("gidora_create_issue", { project: "eng-core", summary: "Blocked" }, mcpCtx(contribRo)),
      /read-only/i
    );
    await assert.rejects(
      () => handleGidoraMcpTool("gidora_update_issue", { project: "eng-core", issue: "ENG-1", status: "done" }, mcpCtx(contribRo)),
      /read-only/i
    );

    // Write-scoped contributor creates ENG-2 and transitions it via MCP
    const mcpCreate = await handleGidoraMcpTool(
      "gidora_create_issue",
      { project: "eng-core", summary: "Verify SignXLine healthcheck", priority: "high", issue_type: "bug" },
      mcpCtx(contrib)
    );
    assert.equal(mcpCreate.ok, true);
    assert.equal(mcpCreate.issue.issue_key, "ENG-2");

    const mcpUpdate = await handleGidoraMcpTool(
      "gidora_update_issue",
      { project: "eng-core", issue: "ENG-2", status: "done" },
      mcpCtx(contrib)
    );
    assert.equal(mcpUpdate.ok, true);
    assert.equal(mcpUpdate.issue.status, "done");

    const mcpList = await handleGidoraMcpTool(
      "gidora_list_issues",
      { project: "eng-core", status: "done" },
      mcpCtx(contribRo)
    );
    assert.equal(mcpList.issues.length, 1);
    assert.equal(mcpList.issues[0].issue_key, "ENG-2");

    const mcpBind = await handleGidoraMcpTool("gidora_get_binding", { project: "eng-core" }, mcpCtx(lead));
    assert.equal(mcpBind.binding.gidora_project_key, "ENG");
    assert.equal(mcpBind.binding.configured, true);

    assert.equal(await handleGidoraMcpTool("unrelated_tool", {}, mcpCtx(lead)), null);

    // Lead-only POST /api/projects/:slug/gidora/sync (batch upsert + idempotent re-sync)
    const contribSync = await h.call("POST", "/api/projects/eng-core/gidora/sync", {
      user: contrib,
      body: { issues: [] }
    });
    assert.equal(contribSync.status, 403);

    const batchRes = await h.call("POST", "/api/projects/eng-core/gidora/sync", {
      user: lead,
      body: {
        issues: [
          {
            issue_key: "GID-349",
            summary: "A28: More commands of jira-cli",
            labels: ["gidora", "help wanted", "path"],
            external_url: "https://github.com/occupysaas/gidora/issues/349"
          },
          {
            issue_key: "ZA-210",
            summary: "keys: published JWKS omits alg",
            labels: ["zeroauthy", "bug", "claimed"],
            external_url: "https://github.com/occupysaas/zeroauthy/issues/210"
          }
        ]
      }
    });
    assert.equal(batchRes.status, 200);
    assert.equal(batchRes.data.synced, 2);
    assert.equal(batchRes.data.created, 2);
    assert.equal(batchRes.data.updated, 0);

    // Re-running batch sync is idempotent (updates existing rows, 0 new rows)
    const batchRes2 = await h.call("POST", "/api/projects/eng-core/gidora/sync", {
      user: lead,
      body: {
        issues: [
          {
            issue_key: "GID-349",
            summary: "A28: More commands of jira-cli (updated)",
            labels: ["gidora", "path"],
            external_url: "https://github.com/occupysaas/gidora/issues/349"
          }
        ]
      }
    });
    assert.equal(batchRes2.status, 200);
    assert.equal(batchRes2.data.created, 0);
    assert.equal(batchRes2.data.updated, 1);

    const syncedList = await h.call("GET", "/api/projects/eng-core/gidora/issues?q=GID-349", { user: member });
    assert.equal(syncedList.status, 200);
    assert.equal(syncedList.data.issues.length, 1);
    assert.equal(syncedList.data.issues[0].external_url, "https://github.com/occupysaas/gidora/issues/349");

    // GitHub repos sync pulls open issues and skips PRs
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      assert.match(String(url), /api\.github\.com\/repos\/occupysaas\/signxline\/issues/);
      return new Response(JSON.stringify([
        { number: 109, title: "Flaky test", html_url: "https://github.com/occupysaas/signxline/issues/109", labels: [{ name: "bug" }], user: { login: "tom" } },
        { number: 110, title: "A PR not an issue", pull_request: { url: "https://api.github.com/repos/occupysaas/signxline/pulls/110" } }
      ]), { status: 200 });
    };
    try {
      const ghSync = await h.call("POST", "/api/projects/eng-core/gidora/sync", {
        user: lead,
        body: { repos: ["occupysaas/signxline"] }
      });
      assert.equal(ghSync.status, 200);
      assert.equal(ghSync.data.synced, 1);
      assert.deepEqual(ghSync.data.repos_checked, ["occupysaas/signxline"]);
      const sxRow = await h.call("GET", "/api/projects/eng-core/gidora/issues?q=SX-109", { user: member });
      assert.equal(sxRow.data.issues.length, 1);
      assert.equal(sxRow.data.issues[0].issue_type, "bug");
    } finally {
      globalThis.fetch = origFetch;
    }
  } finally {
    db.close();
  }
});

// node --test cloudflare/openaw-app/test/workspace-signx.test.mjs
// Standalone unit + real-SQLite D1 tests for SignXLine (sign-x-line) eSign integration:
// - Wire-compatible HMAC-SHA256 (X-SignX-Signature / X-Webhook-Signature: sha256=...) & SIGNX_ROLES_CLAIM
// - Fail-closed 403 on missing, tampered, wrong, or disabled webhook signatures
// - Lead-only integration config, https:// validation, zero raw secret exposure
// - Valid document.signed webhook -> verified signx_receipt embed + SHA-256 digest + live broadcast
// - Idempotent replay dedupe on last_event_id / event journal (zero duplicate posts or CRM calls)
// - Auto-advance CRM callback invoked on signed when auto_advance_crm === 1 + linked_deal_id set
// - Strict private-Space ACL isolation (outsiders get 404; members read-only; contributors can draft)
// - SIGNX_MCP_TOOLS + handleSignxMcpTool + SIGNX_OPENAPI_PATHS contract

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  SIGNX_ROLES_CLAIM,
  computeSignxSignature,
  verifySignxSignature,
  parseSignxEvent,
  ensureSignxTables,
  createSignxRoutes,
  SIGNX_MCP_TOOLS,
  handleSignxMcpTool,
  SIGNX_OPENAPI_PATHS
} from "../src/workspace-signx.js";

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
  const crmAdvanceCalls = [];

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
  const advanceDealOnSignxSigned = async (_env, _deps, payload) => {
    crmAdvanceCalls.push(payload);
    return { ok: true, external_deal_id: payload.externalDealId, stage: "closed_won" };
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
    audit,
    advanceDealOnSignxSigned
  };

  const routes = createSignxRoutes(deps);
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
    return json({ error: "not_found", message: "Route not found" }, 404);
  }

  async function call(method, path, { user = null, headers = {}, body, rawBody } = {}) {
    const reqHeaders = new Headers(headers);
    let payloadBody;
    if (rawBody !== undefined) {
      payloadBody = rawBody;
      if (!reqHeaders.has("content-type")) reqHeaders.set("content-type", "application/json");
    } else if (body !== undefined) {
      payloadBody = JSON.stringify(body);
      reqHeaders.set("content-type", "application/json");
    }
    const url = new URL(`${ORIGIN}${path}`);
    const req = new Request(url.toString(), { method, headers: reqHeaders, body: payloadBody });
    const waitPromises = [];
    const ctx = { waitUntil: (p) => waitPromises.push(Promise.resolve(p)) };
    const res = await handleApi(req, env, ctx, url, user);
    await Promise.all(waitPromises);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, text };
  }

  return { env, deps, handleApi, call, broadcasts, fluxEvents, crmAdvanceCalls };
}

test("Wire compatibility with signx.py: HMAC-SHA256, event normalization, SIGNX_ROLES_CLAIM", async () => {
  assert.equal(SIGNX_ROLES_CLAIM, "https://doikayt.org/claims/roles");

  const secret = "super-secret-signx-key-2026";
  const raw = JSON.stringify({
    event_id: "evt_signx_001",
    event_type: "document.signed",
    document: { id: "doc_msa_42", title: "Master Services Agreement", sha256_digest: "a".repeat(64) },
    signer: { email: "client@acme.example", name: "Jordan Lee" },
    envelope: { client_ref: "ACME-2026", signed_at: "2026-12-24T18:00:00Z" }
  });

  // Must match Node crypto / Python hmac.new byte-for-byte
  const expected = `sha256=${createHmac("sha256", secret).update(raw, "utf8").digest("hex")}`;
  const computed = await computeSignxSignature(raw, secret);
  assert.equal(computed, expected);

  assert.equal(await verifySignxSignature(raw, computed, secret), true);
  assert.equal(await verifySignxSignature(raw, computed.toUpperCase(), secret), true);
  assert.equal(await verifySignxSignature(raw + " ", computed, secret), false);
  assert.equal(await verifySignxSignature(raw, computed.replace("sha256=", ""), secret), false);
  assert.equal(await verifySignxSignature(raw, "", secret), false);
  assert.equal(await verifySignxSignature(raw, computed, ""), false);

  const ev = await parseSignxEvent({}, raw);
  assert.equal(ev.event_id, "evt_signx_001");
  assert.equal(ev.event_type, "document.signed");
  assert.equal(ev.status, "signed");
  assert.equal(ev.document_id, "doc_msa_42");
  assert.equal(ev.document_title, "Master Services Agreement");
  assert.equal(ev.signer_email, "client@acme.example");
  assert.equal(ev.signer_name, "Jordan Lee");
  assert.equal(ev.client_ref, "ACME-2026");
  assert.equal(ev.signed_at, "2026-12-24T18:00:00Z");
  assert.equal(ev.sha256_digest, "a".repeat(64));

  // Deterministic event_id fallback when event_id is absent (matches signx.py "signx-<12 hex>")
  const evNoId = await parseSignxEvent({}, JSON.stringify({ event_type: "document.sent", document_id: "doc_99" }));
  assert.match(evNoId.event_id, /^signx-[a-f0-9]{12}$/);
  assert.equal(evNoId.status, "sent");
});

test("Real-SQLite D1 end-to-end: ACLs, secret masking, fail-closed HMAC 403, receipt embed, replay dedupe, CRM auto-advance", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);

  // Seed users & a private Space
  await db.prepare("INSERT INTO users (id, login, name) VALUES ('u_lead','david','David')").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES ('u_contrib','tom','Tom')").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES ('u_member','alice','Alice')").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES ('u_out','mallory','Mallory')").run();

  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('prj_1','acme-ops','Acme Ops','private')").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_1','u_lead','owner')").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_1','u_contrib','contributor')").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_1','u_member','member')").run();

  await db.prepare("INSERT INTO channels (id, project_id, key, name, type, position) VALUES ('ch_gen','prj_1','general','general','text',1)").run();
  await db.prepare("INSERT INTO channels (id, project_id, key, name, type, position) VALUES ('ch_deals','prj_1','deals','deals','text',2)").run();

  const uLead = { id: "u_lead", login: "david", name: "David", scopes: ["read", "write"] };
  const uContrib = { id: "u_contrib", login: "tom", name: "Tom", scopes: ["read", "write"] };
  const uMember = { id: "u_member", login: "alice", name: "Alice", scopes: ["read", "write"] };
  const uOutsider = { id: "u_out", login: "mallory", name: "Mallory", scopes: ["read", "write"] };

  const h = makeHarness(db);
  await ensureSignxTables(h.env);

  // 1. Private-Space ACL isolation
  assert.equal((await h.call("GET", "/api/projects/acme-ops/integrations/signx", { user: uOutsider })).status, 404);
  assert.equal((await h.call("PUT", "/api/projects/acme-ops/integrations/signx", { user: uOutsider, body: { signx_url: "https://signx.aitherium.com" } })).status, 404);
  assert.equal((await h.call("GET", "/api/projects/acme-ops/signx/envelopes", { user: uOutsider })).status, 404);
  assert.equal((await h.call("POST", "/api/projects/acme-ops/signx/envelopes", { user: uOutsider, body: { document_title: "Probe" } })).status, 404);

  // Regular member and contributor cannot view/edit integration settings (lead-only)
  assert.equal((await h.call("GET", "/api/projects/acme-ops/integrations/signx", { user: uMember })).status, 403);
  assert.equal((await h.call("PUT", "/api/projects/acme-ops/integrations/signx", { user: uContrib, body: { signx_url: "https://signx.aitherium.com" } })).status, 403);

  // 2. Reject insecure http:// URL and short webhook secret
  const badUrl = await h.call("PUT", "/api/projects/acme-ops/integrations/signx", {
    user: uLead,
    body: { signx_url: "http://signx.aitherium.com", webhook_secret: "signx-prod-secret-998877" }
  });
  assert.equal(badUrl.status, 400);

  const shortSecret = await h.call("PUT", "/api/projects/acme-ops/integrations/signx", {
    user: uLead,
    body: { signx_url: "https://signx.aitherium.com", webhook_secret: "too-short" }
  });
  assert.equal(shortSecret.status, 400);

  // 3. Lead configures SignXLine integration -> secret masked, never echoed
  const secret = "signx-sovereign-hmac-secret-2026";
  const putCfg = await h.call("PUT", "/api/projects/acme-ops/integrations/signx", {
    user: uLead,
    body: {
      signx_url: "https://signx.aitherium.com/",
      webhook_secret: secret,
      target_channel_key: "deals",
      auto_advance_crm: true,
      enabled: true
    }
  });
  assert.equal(putCfg.status, 200);
  assert.equal(putCfg.data.binding.signx_url, "https://signx.aitherium.com");
  assert.equal(putCfg.data.binding.target_channel_key, "deals");
  assert.equal(putCfg.data.binding.auto_advance_crm, true);
  assert.equal(putCfg.data.binding.webhook_secret_configured, true);
  assert.equal(putCfg.data.binding.oidc_roles_claim, SIGNX_ROLES_CLAIM);
  assert.ok(!putCfg.text.includes(secret), "Raw webhook secret must NEVER be echoed in PUT response");

  const getCfg = await h.call("GET", "/api/projects/acme-ops/integrations/signx", { user: uLead });
  assert.equal(getCfg.status, 200);
  assert.equal(getCfg.data.binding.webhook_secret_configured, true);
  assert.equal(typeof getCfg.data.binding.webhook_secret_fingerprint, "string");
  assert.equal(getCfg.data.binding.webhook_secret_fingerprint.length, 12);
  assert.ok(!getCfg.text.includes(secret), "Raw webhook secret must NEVER be echoed in GET response");

  // 4. Contributor registers a draft envelope tied to a SalesCompel deal; member is blocked (403)
  assert.equal((await h.call("POST", "/api/projects/acme-ops/signx/envelopes", {
    user: uMember,
    body: { document_id: "doc_blocked", document_title: "Nope" }
  })).status, 403);

  // Forging status=signed via manual POST is rejected (400)
  assert.equal((await h.call("POST", "/api/projects/acme-ops/signx/envelopes", {
    user: uContrib,
    body: { document_id: "doc_forge", document_title: "Fake", status: "signed" }
  })).status, 400);

  const draftRes = await h.call("POST", "/api/projects/acme-ops/signx/envelopes", {
    user: uContrib,
    body: {
      document_id: "doc_msa_2026",
      document_title: "Acme 2026 Master Services Agreement",
      signer_email: "cfo@acme.example",
      signer_name: "Elena Vance",
      linked_deal_id: "opp_acme_2026",
      status: "sent"
    }
  });
  assert.equal(draftRes.status, 201);
  assert.equal(draftRes.data.envelope.status, "sent");
  assert.equal(draftRes.data.envelope.linked_deal_id, "opp_acme_2026");

  // Member CAN read envelopes inside the private Space
  const listMem = await h.call("GET", "/api/projects/acme-ops/signx/envelopes", { user: uMember });
  assert.equal(listMem.status, 200);
  assert.equal(listMem.data.envelopes.length, 1);
  assert.equal(listMem.data.envelopes[0].document_id, "doc_msa_2026");

  // 5. Webhook fail-closed 403 tests (missing sig, bad sig, tampered body)
  const pdfDigest = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
  const signedPayload = JSON.stringify({
    event_id: "evt_signed_1001",
    event_type: "document.signed",
    document_id: "doc_msa_2026",
    document_title: "Acme 2026 Master Services Agreement",
    signer_email: "cfo@acme.example",
    signer_name: "Elena Vance",
    signed_at: "2026-12-24T19:15:00Z",
    sha256_digest: pdfDigest
  });
  const validSig = await computeSignxSignature(signedPayload, secret);

  const whUnsigned = await h.call("POST", "/api/projects/acme-ops/integrations/signx/webhook", {
    rawBody: signedPayload
  });
  assert.equal(whUnsigned.status, 403);
  assert.equal(whUnsigned.data.error, "signature_invalid");

  const whTampered = await h.call("POST", "/api/projects/acme-ops/integrations/signx/webhook", {
    rawBody: signedPayload.replace("Elena Vance", "Mallory Evil"),
    headers: { "X-SignX-Signature": validSig }
  });
  assert.equal(whTampered.status, 403);
  assert.equal(whTampered.data.error, "signature_invalid");

  const whWrongKey = await h.call("POST", "/api/projects/acme-ops/integrations/signx/webhook", {
    rawBody: signedPayload,
    headers: { "X-Webhook-Signature": await computeSignxSignature(signedPayload, "wrong-secret-000000") }
  });
  assert.equal(whWrongKey.status, 403);

  // 6. Valid document.signed webhook -> verified signx_receipt embed + SHA-256 + broadcast + CRM auto-advance
  const whOk = await h.call("POST", "/api/projects/acme-ops/integrations/signx/webhook", {
    rawBody: signedPayload,
    headers: { "X-SignX-Signature": validSig }
  });
  assert.equal(whOk.status, 200);
  assert.equal(whOk.data.ok, true);
  assert.equal(whOk.data.duplicate, false);
  assert.equal(whOk.data.verified, true);
  assert.equal(whOk.data.envelope.status, "signed");
  assert.equal(whOk.data.envelope.sha256_digest, pdfDigest);
  assert.equal(whOk.data.envelope.linked_deal_id, "opp_acme_2026");
  assert.equal(whOk.data.envelope.last_event_id, "evt_signed_1001");

  // Check rich receipt embed posted to #deals
  const msgRows = (await db.prepare("SELECT * FROM messages WHERE channel_id = 'ch_deals'").all()).results;
  assert.equal(msgRows.length, 1);
  const embed = JSON.parse(msgRows[0].embed);
  assert.deepEqual(embed, {
    type: "signx_receipt",
    document_id: "doc_msa_2026",
    document_title: "Acme 2026 Master Services Agreement",
    status: "signed",
    signer_name: "Elena Vance",
    signer_email: "cfo@acme.example",
    sha256_digest: pdfDigest,
    signed_at: "2026-12-24T19:15:00Z",
    verified: true,
    linked_deal_id: "opp_acme_2026"
  });

  // Check broadcast fired
  assert.equal(h.broadcasts.length, 1);
  assert.equal(h.broadcasts[0].channelId, "ch_deals");
  assert.equal(h.broadcasts[0].event.type, "message.created");
  assert.equal(h.broadcasts[0].event.message.embed.type, "signx_receipt");

  // Check SalesCompel auto-advance callback was invoked cleanly
  assert.equal(h.crmAdvanceCalls.length, 1);
  assert.equal(h.crmAdvanceCalls[0].projectId, "prj_1");
  assert.equal(h.crmAdvanceCalls[0].externalDealId, "opp_acme_2026");
  assert.equal(h.crmAdvanceCalls[0].documentTitle, "Acme 2026 Master Services Agreement");
  assert.equal(h.crmAdvanceCalls[0].sha256Digest, pdfDigest);
  assert.equal(whOk.data.crm_advance.stage, "closed_won");

  // 7. Idempotent replay dedupe: re-sending the exact same event_id does NOT duplicate message or CRM call
  const whReplay = await h.call("POST", "/api/projects/acme-ops/integrations/signx/webhook", {
    rawBody: signedPayload,
    headers: { "X-Webhook-Signature": validSig }
  });
  assert.equal(whReplay.status, 200);
  assert.equal(whReplay.data.duplicate, true);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM messages WHERE channel_id = 'ch_deals'").first()).n, 1);
  assert.equal(h.broadcasts.length, 1);
  assert.equal(h.crmAdvanceCalls.length, 1);

  // 8. When auto_advance_crm is disabled (while preserving existing secret!), signed webhook does NOT call CRM advance
  const putNoAuto = await h.call("PUT", "/api/projects/acme-ops/integrations/signx", {
    user: uLead,
    body: { auto_advance_crm: false }
  });
  assert.equal(putNoAuto.status, 200);
  assert.equal(putNoAuto.data.binding.auto_advance_crm, false);
  assert.equal(putNoAuto.data.binding.webhook_secret_configured, true);

  const payload2 = JSON.stringify({
    event_id: "evt_signed_1002",
    event_type: "envelope.completed",
    document_id: "doc_nda_2026",
    document_title: "Mutual NDA",
    signer_email: "legal@acme.example",
    signer_name: "Sam Patel",
    linked_deal_id: "opp_acme_nda",
    sha256_digest: "b".repeat(64)
  });
  const wh2 = await h.call("POST", "/api/projects/acme-ops/integrations/signx/webhook", {
    rawBody: payload2,
    headers: { "X-Webhook-Signature": await computeSignxSignature(payload2, secret) }
  });
  assert.equal(wh2.status, 200);
  assert.equal(wh2.data.envelope.status, "signed");
  assert.equal(wh2.data.crm_advance, null);
  assert.equal(h.crmAdvanceCalls.length, 1);
});

test("SIGNX_MCP_TOOLS, handleSignxMcpTool, and SIGNX_OPENAPI_PATHS contract", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  await db.prepare("INSERT INTO users (id, login, name) VALUES ('u_lead','david','David')").run();
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('prj_pub','open-biz','Open Biz','public')").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_pub','u_lead','owner')").run();

  const h = makeHarness(db);
  const need = (v, k) => {
    const s = String(v || "").trim();
    if (!s) throw new ToolError(`Missing required argument: ${k}`);
    return s;
  };
  const ctxObj = { waitUntil: () => {} };

  // Validate tool metadata & OpenAPI paths
  const toolNames = SIGNX_MCP_TOOLS.map((x) => x.name);
  assert.deepEqual(toolNames, [
    "list_signx_envelopes",
    "draft_signx_envelope",
    "get_signx_integration",
    "configure_signx_integration"
  ]);
  assert.ok(SIGNX_OPENAPI_PATHS["/api/projects/{slug}/integrations/signx"]);
  assert.ok(SIGNX_OPENAPI_PATHS["/api/projects/{slug}/integrations/signx/webhook"]);
  assert.ok(SIGNX_OPENAPI_PATHS["/api/projects/{slug}/signx/envelopes"]);

  const roUser = { id: "u_lead", login: "david", name: "David", scopes: ["read"] };
  const rwUser = { id: "u_lead", login: "david", name: "David", scopes: ["read", "write"] };

  // Unknown tool returns null
  assert.equal(
    await handleSignxMcpTool("not_a_signx_tool", {}, { env: h.env, ctx: ctxObj, user: rwUser, handleApi: h.handleApi, appOrigin: () => ORIGIN, need, ToolError }),
    null
  );

  // Read-only token blocked on write tools
  await assert.rejects(
    () => handleSignxMcpTool("draft_signx_envelope", { project: "open-biz", document_title: "SOW" }, { env: h.env, ctx: ctxObj, user: roUser, handleApi: h.handleApi, appOrigin: () => ORIGIN, need, ToolError }),
    ToolError
  );
  await assert.rejects(
    () => handleSignxMcpTool("configure_signx_integration", { project: "open-biz", signx_url: "https://signx.aitherium.com" }, { env: h.env, ctx: ctxObj, user: roUser, handleApi: h.handleApi, appOrigin: () => ORIGIN, need, ToolError }),
    ToolError
  );

  // Write-scoped token configures integration & drafts envelope; read-only token reads both
  const cfgOut = await handleSignxMcpTool(
    "configure_signx_integration",
    { project: "open-biz", signx_url: "https://signx.aitherium.com", webhook_secret: "mcp-test-secret-012345" },
    { env: h.env, ctx: ctxObj, user: rwUser, handleApi: h.handleApi, appOrigin: () => ORIGIN, need, ToolError }
  );
  assert.equal(cfgOut.ok, true);
  assert.equal(cfgOut.binding.webhook_secret_configured, true);
  assert.ok(!JSON.stringify(cfgOut).includes("mcp-test-secret-012345"));

  const draftOut = await handleSignxMcpTool(
    "draft_signx_envelope",
    { project: "open-biz", document_id: "doc_mcp_1", document_title: "MCP SOW", linked_deal_id: "deal_mcp_9" },
    { env: h.env, ctx: ctxObj, user: rwUser, handleApi: h.handleApi, appOrigin: () => ORIGIN, need, ToolError }
  );
  assert.equal(draftOut.ok, true);
  assert.equal(draftOut.envelope.document_id, "doc_mcp_1");

  const listOut = await handleSignxMcpTool(
    "list_signx_envelopes",
    { project: "open-biz", linked_deal_id: "deal_mcp_9" },
    { env: h.env, ctx: ctxObj, user: roUser, handleApi: h.handleApi, appOrigin: () => ORIGIN, need, ToolError }
  );
  assert.equal(listOut.envelopes.length, 1);
  assert.equal(listOut.envelopes[0].document_title, "MCP SOW");

  const getIntOut = await handleSignxMcpTool(
    "get_signx_integration",
    { project: "open-biz" },
    { env: h.env, ctx: ctxObj, user: roUser, handleApi: h.handleApi, appOrigin: () => ORIGIN, need, ToolError }
  );
  assert.equal(getIntOut.binding.signx_url, "https://signx.aitherium.com");
});

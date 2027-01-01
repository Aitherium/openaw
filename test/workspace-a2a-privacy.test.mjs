// Real SQLite D1 tests for:
// 1) Zero shared graph/neuron leakage for private/public-workspace Agent mode A2A tasks + Cache-Control: private, no-store + all_mine cleanup
// 2) Strict workspace_slug scoping on GET /api/mesh/a2a/tasks?workspace=<slug> (private Tendril threads never bleed into Aitherium x Wesyn)
// 3) UI invariants: workspace-scoped Agents tab, Monitor 2 Onboarding tab, and persistent expanded More menu

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

import worker from "../src/worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, "..");
const ORIGIN = "https://www.openaw.org";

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
        else:
            out = {"ok": False, "error": "bad op"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function makeSqliteD1() {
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
  const call = (payload) =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  return {
    exec: (sql) => call({ op: "exec", sql }),
    prepare: (sql) => {
      let args = [];
      const stmt = {
        bind(...vals) {
          args = vals.map((v) => (v === undefined ? null : v));
          return stmt;
        },
        first: async () => (await call({ op: "query", sql, args, mode: "first" })).result,
        all: async () => ({ results: (await call({ op: "query", sql, args, mode: "all" })).results }),
        run: async () => ({ success: true, meta: { changes: (await call({ op: "query", sql, args, mode: "run" })).changes } }),
      };
      return stmt;
    },
    batch: async (stmts) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    close: () => { try { child.kill(); } catch {} },
  };
}

function sha256Hex(v) {
  return createHash("sha256").update(String(v)).digest("hex");
}

const db = makeSqliteD1();
after(() => db.close());

const WESYN_TOK = "oaw_pat_a2a_priv_wesyn_111111";
const JASON_TOK = "oaw_pat_a2a_priv_jason_222222";
const DAVID_TOK = "oaw_pat_a2a_priv_david_333333";

function makeEnv() {
  return {
    APP_ORIGIN: ORIGIN,
    DB: db,
    SITE_ADMIN_LOGINS: "david",
    ASSETS: { async fetch() { return new Response("Not found", { status: 404 }); } },
  };
}

async function reqApi(env, p, { method = "GET", token = null, csrf = false, body = null } = {}) {
  const headers = { "user-agent": "openaw-a2a-privacy-test/1.0" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (csrf) headers["x-openaw-csrf"] = "1";
  if (body !== null) headers["content-type"] = "application/json";
  const res = await worker.fetch(
    new Request(`${ORIGIN}${p}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    }),
    env,
    { waitUntil() {} }
  );
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, headers: res.headers, data, text };
}

test("1. Private Agent mode A2A tasks never leak into shared graph_edges or neurons, return private no-store, and support all_mine cleanup", async () => {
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
      visibility TEXT NOT NULL DEFAULT 'public',
      join_policy TEXT NOT NULL DEFAULT 'open',
      discussion_policy TEXT NOT NULL DEFAULT 'contributors',
      group_kind TEXT NOT NULL DEFAULT 'community',
      is_hub INTEGER NOT NULL DEFAULT 0,
      tenant_id TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS memberships (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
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

  const future = new Date(Date.now() + 86400000).toISOString();
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_wesyn', 'wesyntest', 'Wesyn')").run();
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_jason', 'jasontest', 'Jason')").run();
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_david', 'david', 'David')").run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('t_w', 'u_wesyn', 'w', ?, 'read write', ?)").bind(sha256Hex(WESYN_TOK), future).run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('t_j', 'u_jason', 'j', ?, 'read write', ?)").bind(sha256Hex(JASON_TOK), future).run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('t_d', 'u_david', 'd', ?, 'read write', ?)").bind(sha256Hex(DAVID_TOK), future).run();

  await db.prepare("INSERT OR REPLACE INTO projects (id, slug, name, visibility, group_kind, is_hub) VALUES ('p_openaw', 'openaw', 'openAW', 'public', 'community', 1)").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_wesyn', 'member')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_jason', 'member')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_david', 'owner')").run();

  const env = makeEnv();

  // Signed-out GET must fail closed with 401
  const anonList = await reqApi(env, "/api/workspaces/openaw/a2a/tasks");
  assert.equal(anonList.status, 401);

  // @wesyntest creates a private Agent mode A2A task with a secret sentinel and responds to it
  const SECRET_TITLE = "Secret Tax Filing Canary 918273";
  const SECRET_OUT = "Confidential refund estimate $42,100 canary";
  const created = await reqApi(env, "/api/workspaces/openaw/a2a/tasks", {
    method: "POST",
    token: WESYN_TOK,
    csrf: true,
    body: {
      title: SECRET_TITLE,
      input_text: "Analyze my private tax scenario",
      to_agent: "aither",
      private: true,
      auto_run: false,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const tid = created.data.task.id;

  const responded = await reqApi(env, `/api/workspaces/openaw/a2a/tasks/${tid}/respond`, {
    method: "PATCH",
    token: WESYN_TOK,
    csrf: true,
    body: { status: "completed", output_text: SECRET_OUT },
  });
  assert.equal(responded.status, 200, JSON.stringify(responded.data));

  // Cache-Control must be private, no-store on GET /a2a/tasks and /a2a/inbox
  const ownerList = await reqApi(env, "/api/workspaces/openaw/a2a/tasks", { token: WESYN_TOK });
  assert.equal(ownerList.status, 200);
  assert.match(String(ownerList.headers.get("cache-control") || ""), /private/i);
  assert.match(String(ownerList.headers.get("cache-control") || ""), /no-store/i);

  const ownerInbox = await reqApi(env, "/api/workspaces/openaw/a2a/inbox", { token: WESYN_TOK });
  assert.equal(ownerInbox.status, 200);
  assert.match(String(ownerInbox.headers.get("cache-control") || ""), /private/i);

  // CRITICAL: Shared brain/bootstrap (both signed-out AND another member) MUST NOT contain SECRET_TITLE or SECRET_OUT in graph_edges, neurons, or a2a_tasks
  const anonBoot = await reqApi(env, "/api/workspaces/openaw/brain/bootstrap");
  assert.equal(anonBoot.status, 200);
  assert.equal(anonBoot.text.includes(SECRET_TITLE), false, "Signed-out brain/bootstrap must never leak private A2A title via graph/neurons");
  assert.equal(anonBoot.text.includes(SECRET_OUT), false, "Signed-out brain/bootstrap must never leak private A2A output via neurons");

  const jasonBoot = await reqApi(env, "/api/workspaces/openaw/brain/bootstrap", { token: JASON_TOK });
  assert.equal(jasonBoot.status, 200);
  assert.equal(jasonBoot.text.includes(SECRET_TITLE), false, "Other member brain/bootstrap must never leak private A2A title");
  assert.equal(jasonBoot.text.includes(SECRET_OUT), false, "Other member brain/bootstrap must never leak private A2A output");

  // @wesyntest can wipe all their own tasks with ?all_mine=1 without deleting anyone else's
  const jasonTask = await reqApi(env, "/api/workspaces/openaw/a2a/tasks", {
    method: "POST",
    token: JASON_TOK,
    csrf: true,
    body: { title: "Jason own task", input_text: "Hello", to_agent: "aither", private: true, auto_run: false },
  });
  assert.equal(jasonTask.status, 201);

  const wipeWesyn = await reqApi(env, "/api/workspaces/openaw/a2a/tasks?all_mine=1", {
    method: "DELETE",
    token: WESYN_TOK,
    csrf: true,
  });
  assert.equal(wipeWesyn.status, 200);
  assert.equal(wipeWesyn.data.deleted >= 1, true);

  const jasonStillThere = await reqApi(env, "/api/workspaces/openaw/a2a/tasks", { token: JASON_TOK });
  assert.equal(jasonStillThere.data.tasks.some((t) => t.id === jasonTask.data.task.id), true, "all_mine=1 must only delete caller's own rows");
});

test("2. Mesh A2A tasks enforce strict workspace_slug scoping so private workspace threads never bleed into another workspace's Agents tab", async () => {
  const env = makeEnv();

  const reg = await reqApi(env, "/api/mesh/a2a/agents", {
    method: "POST",
    token: DAVID_TOK,
    csrf: true,
    body: {
      slug: "aither-tendril",
      display_name: "Aither Tendril Architect",
      description: "Private Tendril room architect",
      visibility: "private",
    },
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const agentId = reg.data.agent.id;

  const sendTendril = await reqApi(env, `/api/mesh/a2a/agents/${agentId}/rpc`, {
    method: "POST",
    token: DAVID_TOK,
    csrf: true,
    body: {
      jsonrpc: "2.0",
      id: "req-tendril-1",
      method: "tasks/send",
      params: {
        message: { role: "user", parts: [{ type: "text", text: "@Compass checking in for private Room 01 Tendril" }] },
        metadata: { workspace_slug: "tendril-room01" },
      },
    },
  });
  assert.equal(sendTendril.status, 200, JSON.stringify(sendTendril.data));
  const tendrilTaskId = sendTendril.data.result.id;

  const sendWesyn = await reqApi(env, `/api/mesh/a2a/agents/${agentId}/rpc`, {
    method: "POST",
    token: DAVID_TOK,
    csrf: true,
    body: {
      jsonrpc: "2.0",
      id: "req-wesyn-1",
      method: "tasks/send",
      params: {
        message: { role: "user", parts: [{ type: "text", text: "Joint Wesyn x Aitherium architecture note" }] },
        metadata: { workspace_slug: "aitherium-wesyn" },
      },
    },
  });
  assert.equal(sendWesyn.status, 200, JSON.stringify(sendWesyn.data));
  const wesynTaskId = sendWesyn.data.result.id;

  const wesynOnly = await reqApi(env, "/api/mesh/a2a/tasks?role=all&workspace=aitherium-wesyn", { token: DAVID_TOK });
  assert.equal(wesynOnly.status, 200);
  assert.match(String(wesynOnly.headers.get("cache-control") || ""), /private/i);
  assert.equal(wesynOnly.data.tasks.some((t) => t.id === wesynTaskId), true);
  assert.equal(wesynOnly.data.tasks.some((t) => t.id === tendrilTaskId), false, "Private tendril-room01 thread MUST NOT appear when scoped to aitherium-wesyn");

  const tendrilOnly = await reqApi(env, "/api/mesh/a2a/tasks?role=all&workspace=tendril-room01", { token: DAVID_TOK });
  assert.equal(tendrilOnly.status, 200);
  assert.equal(tendrilOnly.data.tasks.some((t) => t.id === tendrilTaskId), true);
  assert.equal(tendrilOnly.data.tasks.some((t) => t.id === wesynTaskId), false);
});

test("3. UI invariants: workspace-scoped Agents tab, Monitor 2 Onboarding tab, and persistent More section", () => {
  const socialJs = fs.readFileSync(path.join(APP_DIR, "public/social-ui.js"), "utf8");
  const wbJs = fs.readFileSync(path.join(APP_DIR, "public/workbench.js"), "utf8");
  const appJs = fs.readFileSync(path.join(APP_DIR, "public/app.js"), "utf8");
  const idxHtml = fs.readFileSync(path.join(APP_DIR, "public/index.html"), "utf8");

  assert.match(socialJs, /scopeToWorkspace/);
  assert.match(socialJs, /&workspace=/);
  assert.match(wbJs, /scopeToWorkspace:\s*Boolean\(tab\.kind === "a2a" && slug\)/);
  assert.match(wbJs, /function mountOnboardingTab\(/);
  assert.match(wbJs, /if \(tab\.kind === "onboarding"\)/);
  assert.match(appJs, /openTab\(\{\s*kind:\s*"onboarding"/);
  assert.match(appJs, /openaw\.ws\.more\.expanded/);
  assert.match(appJs, /id="snavWsMoreSec"/);

  for (const fname of ["social-ui.js", "workbench.js", "app.js"]) {
    const h = createHash("sha256").update(fs.readFileSync(path.join(APP_DIR, "public", fname))).digest("hex").slice(0, 8);
    assert.match(idxHtml, new RegExp(`/${fname.replace(".", "\\.")}\\?v=${h}"`), `index.html hash mismatch for ${fname}`);
  }
});

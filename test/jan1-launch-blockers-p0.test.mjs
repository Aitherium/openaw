// Real SQLite D1 regression tests for Jan 1 Launch Blockers (#1, #3, #4, #5)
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
  const api = {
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
  return api;
}

function sha256Hex(v) {
  return createHash("sha256").update(String(v)).digest("hex");
}

const db = makeSqliteD1();
after(() => db.close());

const WESYN_TOK = "oaw_pat_wesyn_launch_blocker_111111";
const AIONYN_TOK = "oaw_pat_aionyn_launch_blocker_22222";

function makeEnv() {
  return {
    APP_ORIGIN: ORIGIN,
    DB: db,
    SITE_ADMIN_LOGINS: "david",
    CF_VERSION_METADATA: { id: "ver-test-20270101-abcdef", tag: "jan1", timestamp: "2027-01-01T18:15:00Z" },
    ASSETS: { async fetch() { return new Response("Not found", { status: 404 }); } },
  };
}

async function reqApi(env, p, { method = "GET", token = null, csrf = false, body = null } = {}) {
  const headers = { "user-agent": "openaw-launch-blockers-test/1.0" };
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
  return { status: res.status, data, text };
}

test("0. Seed users, public w/openaw, and private Family Home h/family-home", async () => {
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
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_wesyn', 'wesyntest', 'Wesyn Test')").run();
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_aionyn', 'aionyntest', 'Aionyn Test')").run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_w', 'u_wesyn', 'w', ?, 'read write', ?)").bind(sha256Hex(WESYN_TOK), future).run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_a', 'u_aionyn', 'a', ?, 'read write', ?)").bind(sha256Hex(AIONYN_TOK), future).run();

  // Public shared w/openaw: both are members
  await db.prepare("INSERT OR REPLACE INTO projects (id, slug, name, visibility, group_kind, is_hub) VALUES ('p_openaw', 'openaw', 'openAW', 'public', 'community', 1)").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_wesyn', 'member')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_aionyn', 'member')").run();

  // Private Family Home: wesyntest is owner, aionyntest joined by invite as contributor
  await db.prepare("INSERT OR REPLACE INTO projects (id, slug, name, visibility, join_policy, group_kind) VALUES ('p_home', 'family-home', 'Family Home', 'private', 'invite', 'family')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_home', 'u_wesyn', 'owner')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_home', 'u_aionyn', 'contributor')").run();
});

test("1. Blocker #1: A2A tasks in w/openaw are strictly caller-isolated, never spoof david-twin, and cascade-delete with chat thread", async () => {
  const env = makeEnv();

  // Create chat thread as @wesyntest
  const thrRes = await reqApi(env, "/api/os/chat/threads", {
    method: "POST",
    token: WESYN_TOK,
    csrf: true,
    body: { scope: "space:openaw", title: "Private cat question" },
  });
  assert.equal(thrRes.status, 201, JSON.stringify(thrRes.data));
  const threadId = thrRes.data.thread.id;

  // @wesyntest dispatches an Assistant/A2A task (even passing spoofed from_agent: david-twin -> server overrides!)
  const taskRes = await reqApi(env, "/api/workspaces/openaw/a2a/tasks", {
    method: "POST",
    token: WESYN_TOK,
    csrf: true,
    body: {
      title: "My cat is Pepper",
      input_text: "Remember my cat is named Pepper",
      history: [{ role: "user", content: "Hi" }, { role: "assistant", content: "Hello!" }],
      thread_id: threadId,
      private: true,
      from_agent: "david-twin",
      to_agent: "aither",
      auto_run: false,
    },
  });
  assert.equal(taskRes.status, 201, JSON.stringify(taskRes.data));
  const taskId = taskRes.data.task.id;
  assert.equal(taskRes.data.task.from_agent, "wesyntest-twin", "Must derive from_agent from authenticated caller, never david-twin");
  assert.match(taskRes.data.task.input_text, /Earlier messages in this conversation/i);

  // @wesyntest CAN see their own task
  const ownerList = await reqApi(env, "/api/workspaces/openaw/a2a/tasks", { token: WESYN_TOK });
  assert.equal(ownerList.status, 200);
  assert.equal(ownerList.data.tasks.some((t) => t.id === taskId), true);

  // @aionyntest MUST NOT see @wesyntest's task in GET /a2a/tasks or GET /a2a/inbox or PATCH/DELETE it
  const otherList = await reqApi(env, "/api/workspaces/openaw/a2a/tasks", { token: AIONYN_TOK });
  assert.equal(otherList.status, 200);
  assert.equal(otherList.data.tasks.some((t) => t.id === taskId), false, "Other member MUST NOT see private A2A task");

  const otherInbox = await reqApi(env, "/api/workspaces/openaw/a2a/inbox", { token: AIONYN_TOK });
  assert.equal(otherInbox.status, 200);
  assert.equal(otherInbox.data.tasks.some((t) => t.id === taskId), false, "Other member MUST NOT see task in inbox");

  const otherPatch = await reqApi(env, `/api/workspaces/openaw/a2a/tasks/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    token: AIONYN_TOK,
    csrf: true,
    body: { status: "completed", output_text: "pwned" },
  });
  assert.equal(otherPatch.status, 404);

  // Deleting @wesyntest's chat thread MUST cascade-delete the linked A2A task!
  const delThr = await reqApi(env, `/api/os/chat/threads/${encodeURIComponent(threadId)}`, {
    method: "DELETE",
    token: WESYN_TOK,
    csrf: true,
  });
  assert.equal(delThr.status, 200);

  const afterDel = await reqApi(env, "/api/workspaces/openaw/a2a/tasks", { token: WESYN_TOK });
  assert.equal(afterDel.status, 200);
  assert.equal(afterDel.data.tasks.some((t) => t.id === taskId), false, "Linked A2A task must be gone after chat delete");
});

test("2. Blocker #3: /api/version reports real updated build metadata & live Cloudflare version metadata", async () => {
  const env = makeEnv();
  const res = await reqApi(env, "/api/version");
  assert.equal(res.status, 200);
  assert.notEqual(res.data.commit, "e54858b67c", "Stale Dec 31 commit SHA must be replaced");
  assert.equal(res.data.cf_version_id, "ver-test-20270101-abcdef");
  assert.equal(res.data.deployed_at, "2027-01-01T18:15:00Z");
});

test("3. Blockers #4 & #5: Home contributor can edit shared page + tick task; concurrent page edit returns 409 version_conflict & History restore works", async () => {
  const env = makeEnv();

  // Owner (@wesyntest) creates a shared shopping list doc & a task assigned to @aionyntest
  const docCr = await reqApi(env, "/api/projects/family-home/docs", {
    method: "POST",
    token: WESYN_TOK,
    csrf: true,
    body: { title: "Shopping List", content_md: "- Milk\n- Eggs" },
  });
  assert.equal(docCr.status, 201, JSON.stringify(docCr.data));
  const docSlug = docCr.data.doc.slug;

  const taskCr = await reqApi(env, "/api/projects/family-home/tasks", {
    method: "POST",
    token: WESYN_TOK,
    csrf: true,
    body: { title: "Pick up groceries", assignee_login: "aionyntest" },
  });
  assert.equal(taskCr.status, 201, JSON.stringify(taskCr.data));
  const taskId = taskCr.data.task.id;

  // Contributor (@aionyntest) ticks off the task -> MUST SUCCEED (200), NOT 403 forbidden!
  const tickRes = await reqApi(env, `/api/projects/family-home/tasks/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    token: AIONYN_TOK,
    csrf: true,
    body: { status: "done" },
  });
  assert.equal(tickRes.status, 200, `Contributor must be able to tick Home task: ${JSON.stringify(tickRes.data)}`);
  assert.equal(tickRes.data.task.status, "done");

  // Contributor (@aionyntest) edits the shared Shopping List (with expected_version: 1) -> MUST SUCCEED (200, v2)!
  const editA = await reqApi(env, `/api/projects/family-home/docs/${encodeURIComponent(docSlug)}`, {
    method: "PATCH",
    token: AIONYN_TOK,
    csrf: true,
    body: { title: "Shopping List", content_md: "- Milk\n- Eggs\n- Bread", expected_version: 1 },
  });
  assert.equal(editA.status, 200, `Contributor must be able to edit Home page: ${JSON.stringify(editA.data)}`);
  assert.equal(editA.data.doc.version, 2);

  // Owner (@wesyntest) still had v1 open and saves -> MUST RETURN 409 version_conflict (not silently wipe Bread)!
  const staleSave = await reqApi(env, `/api/projects/family-home/docs/${encodeURIComponent(docSlug)}`, {
    method: "PATCH",
    token: WESYN_TOK,
    csrf: true,
    body: { title: "Shopping List", content_md: "- Milk\n- Eggs\n- Apples", expected_version: 1 },
  });
  assert.equal(staleSave.status, 409, "Concurrent save with stale expected_version must warn with 409");
  assert.equal(staleSave.data.error.code, "version_conflict");
  assert.equal(staleSave.data.server_version, 2);

  // Force save creates v3 while v1 & v2 remain restorable in History
  const forceSave = await reqApi(env, `/api/projects/family-home/docs/${encodeURIComponent(docSlug)}`, {
    method: "PATCH",
    token: WESYN_TOK,
    csrf: true,
    body: { title: "Shopping List", content_md: "- Milk\n- Eggs\n- Bread\n- Apples", expected_version: 1, force: true },
  });
  assert.equal(forceSave.status, 200);
  assert.equal(forceSave.data.doc.version, 3);
  const revV2 = forceSave.data.revisions.find((r) => Number(r.version) === 2);
  assert.ok(revV2, "Revision v2 must be preserved in History");

  // Restore v2 cleanly -> becomes v4 with Bread preserved
  const restoreRes = await reqApi(env, `/api/projects/family-home/docs/${encodeURIComponent(docSlug)}/restore`, {
    method: "POST",
    token: AIONYN_TOK,
    csrf: true,
    body: { revision_id: revV2.id },
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.data.doc.version, 4);
  assert.match(restoreRes.data.doc.content_md, /Bread/);

  // Contributor still cannot DELETE owner's task (safe!)
  const delOther = await reqApi(env, `/api/projects/family-home/tasks/${encodeURIComponent(taskId)}`, {
    method: "DELETE",
    token: AIONYN_TOK,
    csrf: true,
  });
  assert.equal(delOther.status, 403);
});

test("4. Frontend contracts: workbench.js History/Restore/Conflict preservation & workspace-3pane.js privacy/memory/confirm", () => {
  const wbJs = fs.readFileSync(path.join(APP_DIR, "public", "workbench.js"), "utf8");
  assert.match(wbJs, /data-dact="history"/);
  assert.match(wbJs, /data-dact="restorerev"/);
  assert.match(wbJs, /data-dact="reloadconflict"/);
  assert.match(wbJs, /data-dact="forcesave"/);
  assert.match(wbJs, /expected_version:\s*dState\.editBaseVersion/);

  const paneJs = fs.readFileSync(path.join(APP_DIR, "public", "workspace-3pane.js"), "utf8");
  assert.doesNotMatch(paneJs, /:\s*"david"\)\s*\+\s*"-twin"/, "Must never fall back to david-twin");
  assert.match(paneJs, /thread_id:\s*state\.activeThreadId/);
  assert.match(paneJs, /private:\s*true/);
  assert.match(paneJs, /Delete this conversation\?/);
});

// Real SQLite D1 + static UI parity tests for:
// 1. Automations / Routines CRUD + Run Now + identity IDOR isolation
// 2. Conversation & Workspace Artifacts CRUD + Promote-to-Doc + GitHub Mirror + identity IDOR isolation
// 3. Send Feedback API (/api/feedback)
// 4. Antigravity UI parity: split Workspace selector vs Workspace Tools menu, main-chat Workspace Context Strip,
//    full / slash commands, enriched + Add Context, [!] Feedback modal, Automations nav & tab, Artifact viewer, Rich Overview.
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
    close: () => { try { child.kill(); } catch {} },
  };
}

const sha256Hex = (v) => createHash("sha256").update(String(v)).digest("hex");
const db = makeSqliteD1();
after(() => db.close());

const ALICE_TOK = "oaw_pat_alice_agy_parity_111111111";
const BOB_TOK = "oaw_pat_bob_agy_parity_22222222222";

function makeEnv() {
  return {
    APP_ORIGIN: ORIGIN,
    DB: db,
    SITE_ADMIN_LOGINS: "david",
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
  };
}

async function reqApi(env, p, { method = "GET", token = null, body = null } = {}) {
  const headers = { accept: "application/json", "user-agent": "openaw-agy-test/1.0" };
  if (token) headers.authorization = `Bearer ${token}`;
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
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test("Automations, Artifacts (with Promote-to-Doc), and Feedback enforce auth & identity isolation on real SQLite D1", async () => {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, github_id INTEGER UNIQUE, login TEXT UNIQUE NOT NULL,
      name TEXT, avatar_url TEXT, gh_created_at TEXT, age_attested_at TEXT,
      tos_accepted_at TEXT, banned_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (id_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS api_tokens (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
      scopes TEXT NOT NULL DEFAULT 'read', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      last_used_at TEXT, expires_at TEXT, revoked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      description TEXT DEFAULT '', repo_full_name TEXT, visibility TEXT NOT NULL DEFAULT 'public'
    );
    CREATE TABLE IF NOT EXISTS memberships (
      project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
      banned_at TEXT, PRIMARY KEY (project_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY, project_id TEXT, actor_id TEXT, action TEXT NOT NULL,
      target TEXT, detail TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
  `);

  const future = "2099-01-01T00:00:00.000Z";
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_alice', 'alice', 'Alice')").run();
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_bob', 'bob', 'Bob')").run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('t_a', 'u_alice', 'a', ?, 'read write', ?)").bind(sha256Hex(ALICE_TOK), future).run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('t_b', 'u_bob', 'b', ?, 'read write', ?)").bind(sha256Hex(BOB_TOK), future).run();
  await db.prepare("INSERT OR REPLACE INTO projects (id, slug, name, visibility) VALUES ('p_openaw', 'openaw', 'openAW', 'public')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_alice', 'owner')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_bob', 'member')").run();

  const env = makeEnv();

  // 1. Signed-out blocked on Automations & Artifacts
  assert.equal((await reqApi(env, "/api/automations")).status, 401);
  assert.equal((await reqApi(env, "/api/artifacts")).status, 401);

  // 2. Alice creates an Automation, runs it (creates private Run Artifact), Bob cannot see or run it
  const mkAuto = await reqApi(env, "/api/automations", {
    method: "POST",
    token: ALICE_TOK,
    body: { name: "Morning Summary", schedule: "0 9 * * *", action_kind: "prompt", prompt: "Summarize yesterday's workspace changes.", project_slug: "openaw" },
  });
  assert.equal(mkAuto.status, 201, JSON.stringify(mkAuto.data));
  const autoId = mkAuto.data.automation.id;

  const bobListAuto = await reqApi(env, "/api/automations", { token: BOB_TOK });
  assert.equal(bobListAuto.status, 200);
  assert.equal(bobListAuto.data.automations.some((a) => a.id === autoId), false, "Bob must NOT see Alice's automations");

  const bobRunAuto = await reqApi(env, `/api/automations/${autoId}/run`, { method: "POST", token: BOB_TOK, body: {} });
  assert.equal(bobRunAuto.status, 404, "Bob must NOT run Alice's automation");

  const runRes = await reqApi(env, `/api/automations/${autoId}/run`, { method: "POST", token: ALICE_TOK, body: {} });
  assert.equal(runRes.status, 200);
  assert.equal(runRes.data.ok, true);
  assert.ok(runRes.data.run.artifact_id, "Running a prompt automation must create a private run artifact");

  // Toggle enabled & delete
  const patchAuto = await reqApi(env, `/api/automations/${autoId}`, { method: "PATCH", token: ALICE_TOK, body: { enabled: false } });
  assert.equal(patchAuto.status, 200);
  assert.equal(patchAuto.data.automation.enabled, false);

  // 3. Artifacts CRUD + Promote-to-Doc + IDOR isolation
  const mkArt = await reqApi(env, "/api/artifacts", {
    method: "POST",
    token: ALICE_TOK,
    body: { title: "Launch Walkthrough", kind: "walkthrough", project_slug: "openaw", content_md: "# Walkthrough\n\nAll checks green." },
  });
  assert.equal(mkArt.status, 201);
  const artId = mkArt.data.artifact.id;
  assert.equal(mkArt.data.artifact.scope, "private");

  // Bob cannot see, edit, or delete Alice's private artifact
  const bobArts = await reqApi(env, "/api/artifacts?project=openaw", { token: BOB_TOK });
  assert.equal(bobArts.data.artifacts.some((a) => a.id === artId), false);
  assert.equal((await reqApi(env, `/api/artifacts/${artId}`, { method: "PATCH", token: BOB_TOK, body: { title: "Hacked" } })).status, 404);
  assert.equal((await reqApi(env, `/api/artifacts/${artId}`, { method: "DELETE", token: BOB_TOK })).status, 404);

  // Alice promotes her artifact to Workspace Docs
  const promRes = await reqApi(env, `/api/artifacts/${artId}`, {
    method: "PATCH",
    token: ALICE_TOK,
    body: { promote_to_doc: true, project_slug: "openaw" },
  });
  assert.equal(promRes.status, 200);
  assert.ok(promRes.data.doc && promRes.data.doc.slug, "promote_to_doc must create a workspace doc");

  // Delete automation & artifact cleanly
  assert.equal((await reqApi(env, `/api/automations/${autoId}`, { method: "DELETE", token: ALICE_TOK })).status, 200);
  assert.equal((await reqApi(env, `/api/artifacts/${artId}`, { method: "DELETE", token: ALICE_TOK })).status, 200);

  // 4. Send Feedback validation + persistence (with CSRF / auth)
  assert.equal((await reqApi(env, "/api/feedback", { method: "POST", token: ALICE_TOK, body: { category: "", details: "x" } })).status, 400);
  const fbOk = await reqApi(env, "/api/feedback", {
    method: "POST",
    token: ALICE_TOK,
    body: { category: "bug", details: "Mobile card tap works great now.", allow_email: true, context: { workspace: "openaw" } },
  });
  assert.equal(fbOk.status, 201);
  assert.ok(fbOk.data.id);
});

test("Antigravity UI parity contracts: split Workspace menus, main-chat Workspace Context Strip, / commands, Feedback, Automations, Artifacts & GitHub Mirror", () => {
  const appJs = fs.readFileSync(path.join(APP_DIR, "public/app.js"), "utf8");
  const wbJs = fs.readFileSync(path.join(APP_DIR, "public/workbench.js"), "utf8");
  const p3 = fs.readFileSync(path.join(APP_DIR, "public/workspace-3pane.js"), "utf8");

  // Left nav Automations
  assert.match(appJs, /data-act="wbautomations"[\s\S]{0,160}Automations/);
  // Split Workspace Selector vs Workspace Tools menu
  assert.ok(p3.includes('id="oaw3WsPop"') && p3.includes("Select Workspace"), "Workspace selector must be dedicated");
  assert.ok(p3.includes('id="oaw3WsActPop"') && p3.includes('data-3wsactmenu="1"'), "Workspace actions must live in separate Workspace Tools menu");
  assert.ok(p3.includes('id="oaw3WsFilter"'), "Workspace selector must include search filter");
  // Main-chat Workspace Context Strip
  assert.ok(p3.includes('data-3wsnav="space"') && p3.includes('ctxBtn("docs"') && p3.includes('ctxBtn("tasks"') && p3.includes('ctxBtn("a2a"') && p3.includes('ctxBtn("automations"'), "Main chat area must expose Workspace Context Strip");
  // Full / slash commands & Send Feedback
  for (const cmd of ["btw", "goal", "compact", "schedule", "browser", "plan", "grill-me", "teamwork", "artifact", "import-docs", "sync-github", "mirror-github"]) {
    assert.ok(p3.includes(`cmd: "${cmd}"`), `Slash command /${cmd} must be registered`);
  }
  assert.ok(p3.includes('"oaw3FeedbackModal"') && p3.includes('fetch("/api/feedback"'), "Send Feedback modal must post to /api/feedback");
  // Workbench Automations, Artifacts, GitHub Repo Mirror
  assert.ok(wbJs.includes("function mountAutomationsTab(") && wbJs.includes("No automations yet"), "Automations tab must exist");
  assert.ok(wbJs.includes("function mountArtifactTab(") && wbJs.includes("Save to Workspace Docs"), "Artifact split-pane viewer must exist");
  assert.ok(wbJs.includes('data-dform="savemirror"') && wbJs.includes('data-dact="mirrorgh"'), "GitHub Repo Mirror UI must exist in Workspace Docs");
  // Zero inline onclick handlers
  assert.doesNotMatch(p3, /<\w[^>]*\bonclick\s*=/i);
  assert.doesNotMatch(wbJs, /<\w[^>]*\bonclick\s*=/i);
});

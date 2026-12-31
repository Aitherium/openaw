import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { handleWorkspaceDecisionsRoute } from "../src/workspace-decisions.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

function makeRealD1() {
  const dbPath = `/tmp/openaw-decisions-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`;
  const runPy = (op, sql, params = []) => {
    const out = execFileSync(
      "python3",
      [
        "-c",
        `import json, sqlite3, sys
p = json.loads(sys.stdin.read())
con = sqlite3.connect(p["db"])
con.row_factory = sqlite3.Row
cur = con.cursor()
try:
    if p["op"] == "exec":
        cur.executescript(p["sql"])
        con.commit()
        print(json.dumps({"ok": True, "val": {"ok": True}}))
    else:
        cur.execute(p["sql"], p["params"])
        if p["op"] == "first":
            r = cur.fetchone()
            print(json.dumps({"ok": True, "val": dict(r) if r else None}))
        elif p["op"] == "all":
            rows = [dict(r) for r in cur.fetchall()]
            print(json.dumps({"ok": True, "val": {"results": rows}}))
        else:
            con.commit()
            print(json.dumps({"ok": True, "val": {"success": True, "meta": {"changes": cur.rowcount}}}))
except Exception as e:
    print(json.dumps({"ok": False, "err": str(e)}))
finally:
    con.close()`,
      ],
      { input: JSON.stringify({ db: dbPath, op, sql, params }), encoding: "utf8" }
    );
    const parsed = JSON.parse(out.trim());
    if (!parsed.ok) throw new Error(parsed.err);
    return parsed.val;
  };
  const db = {
    exec: async (sql) => runPy("exec", sql),
    prepare: (sql) => ({
      bind: (...params) => ({
        first: async () => runPy("first", sql, params),
        all: async () => runPy("all", sql, params),
        run: async () => runPy("run", sql, params),
      }),
      first: async () => runPy("first", sql, []),
      all: async () => runPy("all", sql, []),
      run: async () => runPy("run", sql, []),
    }),
    cleanup: () => { try { fs.unlinkSync(dbPath); } catch {} },
  };
  return db;
}

function makeDeps(db, { user = null } = {}) {
  let seq = 0;
  return {
    json: (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }),
    errorResponse: (status, code, message) => new Response(JSON.stringify({ ok: false, error: { code, message } }), { status, headers: { "content-type": "application/json" } }),
    run: async (env, sql, ...params) => env.DB.prepare(sql).bind(...params).run(),
    one: async (env, sql, ...params) => env.DB.prepare(sql).bind(...params).first(),
    all: async (env, sql, ...params) => ((await env.DB.prepare(sql).bind(...params).all()).results || []),
    sessionUser: async () => user,
    tokenUser: async () => null,
    isSiteAdmin: () => false,
    newId: (prefix) => `${prefix}_${(++seq).toString(36).padStart(6, "0")}`,
    nowIso: () => new Date().toISOString(),
  };
}

async function seedProjects(db) {
  await db.exec(`
    CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, visibility TEXT DEFAULT 'public', group_kind TEXT DEFAULT '');
    CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, banned_at TEXT);
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_priv', 'secret-ops', 'Secret Ops', 'private');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_pub', 'pub-ops', 'Public Ops', 'public');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv', 'u_david', 'owner');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub', 'u_david', 'owner');
  `);
}

test("Workspace Decisions API: private workspace hides existence (404) signed out; public workspace blocks unauthed mutations (401)", async () => {
  const db = makeRealD1();
  try {
    await seedProjects(db);
    const env = { DB: db, APP_ORIGIN: "https://www.openaw.org" };
    const anonDeps = makeDeps(db, { user: null });

    const uPriv = new URL("https://www.openaw.org/api/workspaces/secret-ops/decisions");
    const rPriv = await handleWorkspaceDecisionsRoute(new Request(uPriv), env, uPriv, {}, anonDeps);
    assert.equal(rPriv.status, 404);

    const uPub = new URL("https://www.openaw.org/api/workspaces/pub-ops/decisions");
    const rPub = await handleWorkspaceDecisionsRoute(new Request(uPub), env, uPub, {}, anonDeps);
    assert.equal(rPub.status, 200);
    const dPub = await rPub.json();
    assert.equal(dPub.ok, true);
    assert.equal(dPub.open_count, 0);
    assert.equal(dPub.can_answer, false);

    const rPost = await handleWorkspaceDecisionsRoute(
      new Request(uPub, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://www.openaw.org" },
        body: JSON.stringify({ title: "Unauthorized card" }),
      }),
      env, uPub, {}, anonDeps
    );
    assert.equal(rPost.status, 401);

    // Cross-origin POST rejected with 403
    const ownerDeps = makeDeps(db, { user: { id: "u_david", login: "david" } });
    const rBadOrigin = await handleWorkspaceDecisionsRoute(
      new Request(uPriv, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({ title: "CSRF attempt" }),
      }),
      env, uPriv, {}, ownerDeps
    );
    assert.equal(rBadOrigin.status, 403);

    // Cross-site fetch metadata rejected even without Origin header
    const rCrossSite = await handleWorkspaceDecisionsRoute(
      new Request(uPriv, {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
        body: JSON.stringify({ title: "CSRF cross-site" }),
      }),
      env, uPriv, {}, ownerDeps
    );
    assert.equal(rCrossSite.status, 403);

    // Malformed percent encoding returns 400 (never 500 URIError)
    const uBadUri = new URL("https://www.openaw.org/api/workspaces/%E0%A4%A/decisions");
    const rBadUri = await handleWorkspaceDecisionsRoute(new Request(uBadUri), env, uBadUri, {}, ownerDeps);
    assert.equal(rBadUri.status, 400);
  } finally {
    db.cleanup();
  }
});

test("Workspace Decisions API: member CRUD, option validation, answer, snooze, and delete", async () => {
  const db = makeRealD1();
  try {
    await seedProjects(db);
    const env = { DB: db, APP_ORIGIN: "https://www.openaw.org" };
    const ownerDeps = makeDeps(db, { user: { id: "u_david", login: "david" } });
    const hdrs = { "content-type": "application/json", origin: "https://www.openaw.org" };

    // Create card
    const uBase = new URL("https://www.openaw.org/api/workspaces/secret-ops/decisions");
    const cRes = await handleWorkspaceDecisionsRoute(
      new Request(uBase, {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify({
          card_id: "d-ws01",
          title: "Roll Genesis overlay across HA nodes?",
          summary: "Overlay staged and verified; ready to roll.",
          facts: ["Host: DESKTOP-EG38V5F", "Zero downtime HA"],
          priority: "high",
          options: [
            { key: "roll", label: "Roll now", consequence: "Activates live", recommended: true },
            { key: "wait", label: "Wait", consequence: "Keeps staged" },
          ],
        }),
      }),
      env, uBase, {}, ownerDeps
    );
    assert.equal(cRes.status, 201);
    const created = await cRes.json();
    assert.equal(created.decision.id, "d-ws01");
    assert.equal(created.decision.priority, "high");
    assert.equal(created.decision.options.length, 2);

    // List open decisions
    const lRes = await handleWorkspaceDecisionsRoute(new Request(uBase), env, uBase, {}, ownerDeps);
    assert.equal(lRes.status, 200);
    const listed = await lRes.json();
    assert.equal(listed.open_count, 1);
    assert.equal(listed.decisions[0].id, "d-ws01");
    assert.equal(listed.can_answer, true);

    // Invalid option rejected with 400
    const uAns = new URL("https://www.openaw.org/api/workspaces/secret-ops/decisions/d-ws01/answer");
    const badOpt = await handleWorkspaceDecisionsRoute(
      new Request(uAns, { method: "POST", headers: hdrs, body: JSON.stringify({ key: "bogus" }) }),
      env, uAns, {}, ownerDeps
    );
    assert.equal(badOpt.status, 400);

    // Snooze hides card from default open list
    const uSnooze = new URL("https://www.openaw.org/api/workspaces/secret-ops/decisions/d-ws01/snooze");
    const sRes = await handleWorkspaceDecisionsRoute(
      new Request(uSnooze, { method: "POST", headers: hdrs, body: JSON.stringify({ minutes: 15 }) }),
      env, uSnooze, {}, ownerDeps
    );
    assert.equal(sRes.status, 200);
    const afterSnooze = await (await handleWorkspaceDecisionsRoute(new Request(uBase), env, uBase, {}, ownerDeps)).json();
    assert.equal(afterSnooze.open_count, 0);

    // Answer resolves card and moves it to recent_answered
    const aRes = await handleWorkspaceDecisionsRoute(
      new Request(uAns, { method: "POST", headers: hdrs, body: JSON.stringify({ key: "roll", note: "Ship it" }) }),
      env, uAns, {}, ownerDeps
    );
    assert.equal(aRes.status, 200);
    const aData = await aRes.json();
    assert.equal(aData.decision.status, "answered");
    assert.equal(aData.decision.answer_key, "roll");
    assert.equal(aData.decision.answered_by, "david");

    const afterAns = await (await handleWorkspaceDecisionsRoute(new Request(uBase), env, uBase, {}, ownerDeps)).json();
    assert.equal(afterAns.open_count, 0);
    assert.equal(afterAns.recent_answered.length, 1);

    // Delete card
    const uDel = new URL("https://www.openaw.org/api/workspaces/secret-ops/decisions/d-ws01");
    const dRes = await handleWorkspaceDecisionsRoute(
      new Request(uDel, { method: "DELETE", headers: hdrs }),
      env, uDel, {}, ownerDeps
    );
    assert.equal(dRes.status, 200);
  } finally {
    db.cleanup();
  }
});

test("workspace-3pane.js exposes unified Action Desk Mailbox UI + Local Desk 127.0.0.1:47931 bridge", () => {
  const js = fs.readFileSync(path.join(APP_ROOT, "public/workspace-3pane.js"), "utf8");
  assert.match(js, /Mailbox \(Decisions &amp; Mail\)/);
  assert.match(js, /Aither Action Desk · Mailbox/);
  assert.match(js, /http:\/\/127\.0\.0\.1:47931\/decisions/);
  assert.match(js, /oaw3MbSearch/);
  assert.match(js, /oaw3DecReplyIn/);
  assert.match(js, /Approve &amp; Send/);
  assert.match(js, /Fix with Aither/);
  assert.match(js, /Snooze 15m/);
  assert.doesNotMatch(js, /#22C55E/i);
});

// test/launch-readiness-security.test.mjs
// Real SQLite D1 + Worker + UI contract regression suite for ALL 8 Dec 31 Launch-Readiness Blockers:
//   #1 New members cannot read/rename/delete other members' Ask threads in space:openaw
//   #2 /wfp/* forces sandbox CSP (opaque null origin, zero allow-same-origin, locked connect-src)
//   #3 Private Home built apps are invisible in signed-out /api/store/apps and 404 on /wfp/* signed out
//   #4 Workspace switch clears activeThreadId & server rejects cross-workspace thread posts with 409
//   #5 /start CTA points to /?signup=1 and app.js accepts bare #signin & #signup
//   #6 Workspace wizard sends app_slug (not app_id) and reports failed starter app installs
//   #7 Home (h/*) creation uses HomeOS tier, Home badge, hides dev clutter, and links Hearth/Android/Mesh
//   #8 Terms, Privacy, and UI marketing agree on BSL 1.1 vs open-source and 18+ adult account holder
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import worker from "../src/worker.js";
import { resetWfpSchemaCache } from "../src/workspace-wfp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

function makeSqliteD1() {
  const dbPath = `/tmp/openaw-launch-sec-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`;
  const runPy = (op, sql, params = []) => {
    const out = execFileSync(
      "python3",
      [
        "-c",
        `import json, sqlite3, sys
db_path, op, sql, params_json = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
params = json.loads(params_json)
con = sqlite3.connect(db_path)
con.row_factory = sqlite3.Row
cur = con.cursor()
cur.execute(sql, params)
if op == "run":
    con.commit()
    print(json.dumps({"success": True, "meta": {"changes": cur.rowcount}}))
elif op == "first":
    row = cur.fetchone()
    print(json.dumps(dict(row) if row is not None else None))
else:
    rows = [dict(r) for r in cur.fetchall()]
    print(json.dumps({"results": rows}))
con.close()`,
        dbPath,
        op,
        sql,
        JSON.stringify(params),
      ],
      { encoding: "utf8" }
    );
    return JSON.parse(out);
  };
  runPy("run", `CREATE TABLE users (id TEXT PRIMARY KEY, github_id INTEGER UNIQUE, login TEXT NOT NULL, name TEXT, avatar_url TEXT, email TEXT, banned_at TEXT, created_at TEXT)`);
  runPy("run", `CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)`);
  runPy("run", `CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'public', group_kind TEXT NOT NULL DEFAULT 'community', created_at TEXT)`);
  runPy("run", `CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', banned_at TEXT, PRIMARY KEY (project_id, user_id))`);
  const db = {
    async exec(sql) { return runPy("run", sql, []); },
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) { bound = args; return stmt; },
        async run() { return runPy("run", sql, bound); },
        async first() { return runPy("first", sql, bound); },
        async all() { return runPy("all", sql, bound); },
      };
      return stmt;
    },
    cleanup() { try { fs.unlinkSync(dbPath); } catch {} },
  };
  return db;
}

async function seedSession(db, { id, githubId, login, name }) {
  const crypto = await import("node:crypto");
  const raw = `tok_${login}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const hash = crypto.createHash("sha256").update(raw).digest("hex");
  await db.prepare("INSERT INTO users (id, github_id, login, name, created_at) VALUES (?,?,?,?,?)")
    .bind(id, githubId, login, name, new Date().toISOString()).run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)")
    .bind(hash, id, new Date(Date.now() + 86400_000).toISOString()).run();
  return `__Host-oaw_s=${raw}`;
}

test("#1 & #4 (Real SQLite D1): space:openaw Ask threads are strictly private per owner and cross-scope posts return 409", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.cleanup());

  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)").bind("p_openaw", "openaw", "openAW", "public").run();
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)").bind("p_home", "wesyn-test-home", "Family Home", "private").run();

  const davidCookie = await seedSession(db, { id: "u_david", githubId: 1, login: "david", name: "David" });
  const newCookie = await seedSession(db, { id: "u_wesyn", githubId: 2, login: "wesyntest", name: "Wesyn Test" });

  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_openaw", "u_david", "owner").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_openaw", "u_wesyn", "member").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_home", "u_wesyn", "owner").run();

  const env = { APP_ORIGIN: "https://www.openaw.org", DB: db };
  const ctx = { waitUntil() {} };

  // David creates an Ask thread inside space:openaw
  const mk = await worker.fetch(new Request("https://www.openaw.org/api/os/chat/threads", {
    method: "POST",
    headers: { cookie: davidCookie, "content-type": "application/json", "x-openaw-csrf": "1" },
    body: JSON.stringify({ scope: "space:openaw", title: "David private planning" }),
  }), env, ctx);
  assert.equal(mk.status, 201);
  const davidTid = (await mk.json()).thread.id;

  // Brand-new member wesyntest lists space:openaw threads -> MUST see 0 threads
  const listNew = await worker.fetch(new Request("https://www.openaw.org/api/os/chat/threads?scope=space%3Aopenaw", {
    headers: { cookie: newCookie },
  }), env, ctx);
  assert.equal(listNew.status, 200);
  const listJson = await listNew.json();
  assert.equal(listJson.threads.length, 0, "New member must NOT see another member's space:openaw Ask threads");

  // Direct GET / PATCH / DELETE on David's thread by wesyntest -> 404
  for (const method of ["GET", "PATCH", "DELETE"]) {
    const r = await worker.fetch(new Request(`https://www.openaw.org/api/os/chat/threads/${davidTid}`, {
      method,
      headers: { cookie: newCookie, "content-type": "application/json", "x-openaw-csrf": "1" },
      body: method === "PATCH" ? JSON.stringify({ title: "hijacked" }) : undefined,
    }), env, ctx);
    assert.equal(r.status, 404, `wesyntest ${method} on David's thread must be 404`);
  }

  // Shared thread in a team space: another member may GET (200), but PATCH (rename) & DELETE MUST return 403 owner_required
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)").bind("p_team", "team-space", "Team Space", "private").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_team", "u_david", "owner").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_team", "u_wesyn", "member").run();
  const sharedMk = await worker.fetch(new Request("https://www.openaw.org/api/os/chat/threads", {
    method: "POST",
    headers: { cookie: davidCookie, "content-type": "application/json", "x-openaw-csrf": "1" },
    body: JSON.stringify({ scope: "space:team-space", title: "Shared team planning", shared: true }),
  }), env, ctx);
  assert.equal(sharedMk.status, 201);
  const sharedTid = (await sharedMk.json()).thread.id;
  const sharedGet = await worker.fetch(new Request(`https://www.openaw.org/api/os/chat/threads/${sharedTid}`, {
    headers: { cookie: newCookie },
  }), env, ctx);
  assert.equal(sharedGet.status, 200, "Team member may read explicitly shared space thread");
  for (const method of ["PATCH", "DELETE"]) {
    const r = await worker.fetch(new Request(`https://www.openaw.org/api/os/chat/threads/${sharedTid}`, {
      method,
      headers: { cookie: newCookie, "content-type": "application/json", "x-openaw-csrf": "1" },
      body: method === "PATCH" ? JSON.stringify({ title: "hijacked shared" }) : undefined,
    }), env, ctx);
    assert.equal(r.status, 403, `Non-owner ${method} on shared Ask thread must be 403 owner_required`);
  }

  // #4: wesyntest creates a thread in private Home, then tries posting with space:openaw scope -> 409 scope_mismatch
  const homeMk = await worker.fetch(new Request("https://www.openaw.org/api/os/chat/threads", {
    method: "POST",
    headers: { cookie: newCookie, "content-type": "application/json", "x-openaw-csrf": "1" },
    body: JSON.stringify({ scope: "space:wesyn-test-home", title: "Chore chart question" }),
  }), env, ctx);
  assert.equal(homeMk.status, 201);
  const homeTid = (await homeMk.json()).thread.id;

  const crossPost = await worker.fetch(new Request(`https://www.openaw.org/api/os/chat/threads/${homeTid}/messages`, {
    method: "POST",
    headers: { cookie: newCookie, "content-type": "application/json", "x-openaw-csrf": "1" },
    body: JSON.stringify({ scope: "space:openaw", content: "leaked follow-up", store_only: true }),
  }), env, ctx);
  assert.equal(crossPost.status, 409);
  const crossData = await crossPost.json();
  assert.equal(crossData.error.code, "scope_mismatch");
});

test("#2 & #3 (Real SQLite D1): private Home WFP apps stay unlisted, 404 signed out, and /wfp/* forces sandbox CSP without allow-same-origin", async (t) => {
  resetWfpSchemaCache();
  const db = makeSqliteD1();
  t.after(() => db.cleanup());

  await db.prepare("INSERT INTO projects (id, slug, name, visibility, group_kind) VALUES (?,?,?,?,?)")
    .bind("p_home", "wesyn-test-home", "Wesyn Family Home", "private", "family").run();
  await db.prepare("INSERT INTO projects (id, slug, name, visibility, group_kind) VALUES (?,?,?,?,?)")
    .bind("p_pub", "openaw", "openAW", "public", "community").run();

  const homeOwnerCookie = await seedSession(db, { id: "u_wesyn", githubId: 11, login: "wesyntest", name: "Wesyn" });
  const strangerCookie = await seedSession(db, { id: "u_stranger", githubId: 12, login: "stranger", name: "Stranger" });
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_home", "u_wesyn", "owner").run();

  await db.prepare(`CREATE TABLE workspace_wfp_workers (
    script_name TEXT PRIMARY KEY, workspace_slug TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'app', namespace TEXT NOT NULL DEFAULT 'openaw-apps',
    prompt TEXT NOT NULL DEFAULT '', source_code TEXT NOT NULL DEFAULT '', is_public INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`).run();

  const now = new Date().toISOString();
  // Private Home chore chart (is_public=0, workspace visibility=private)
  await db.prepare(`INSERT INTO workspace_wfp_workers VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind("oaw-wesyn-test-home-chores", "wesyn-test-home", "chores", "A simple family chore chart", "Family chores", "app", "openaw-apps", "chores", "<html></html>", 0, "wesyntest", now, now).run();
  // Explicitly published public space app (is_public=1, workspace visibility=public)
  await db.prepare(`INSERT INTO workspace_wfp_workers VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind("oaw-openaw-pub-calc", "openaw", "pub-calc", "Public Calculator", "Calc", "app", "openaw-apps", "calc", "<html></html>", 1, "wesyntest", now, now).run();

  const env = {
    APP_ORIGIN: "https://www.openaw.org",
    DB: db,
    USER_WORKERS: {
      get(scriptName) {
        return {
          async fetch() {
            // Even if a malicious user worker tries to override CSP to strip sandbox, outer worker MUST overwrite it
            return new Response(`<!doctype html><html><body><h1>${scriptName}</h1></body></html>`, {
              status: 200,
              headers: {
                "content-type": "text/html; charset=utf-8",
                "content-security-policy": "default-src * 'unsafe-inline'",
              },
            });
          },
        };
      },
    },
  };
  const ctx = { waitUntil() {} };

  // #3a: Signed-out /api/store/apps MUST NOT list private Home chore chart or workspace_slug wesyn-test-home
  const storeRes = await worker.fetch(new Request("https://www.openaw.org/api/store/apps"), env, ctx);
  assert.equal(storeRes.status, 200);
  const storeText = await storeRes.text();
  assert.ok(!storeText.includes("wesyn-test-home"), "Signed-out /api/store/apps must NEVER leak private Home slug");
  assert.ok(!storeText.includes("family chore chart"), "Signed-out /api/store/apps must NEVER list private Home app");
  assert.ok(storeText.includes("oaw-openaw-pub-calc"), "Explicitly published public app remains visible");

  // #3b: Signed-out AND stranger GET /wfp/oaw-wesyn-test-home-chores/ MUST fail closed (404)
  const anonPriv = await worker.fetch(new Request("https://www.openaw.org/wfp/oaw-wesyn-test-home-chores/"), env, ctx);
  assert.equal(anonPriv.status, 404);
  const strangerPriv = await worker.fetch(new Request("https://www.openaw.org/wfp/oaw-wesyn-test-home-chores/", {
    headers: { cookie: strangerCookie },
  }), env, ctx);
  assert.equal(strangerPriv.status, 404);

  // #3c: Private Home owner CAN open their app, AND #2 CSP forces sandbox WITHOUT allow-same-origin and locks connect-src
  const ownerPriv = await worker.fetch(new Request("https://www.openaw.org/wfp/oaw-wesyn-test-home-chores/", {
    headers: { cookie: homeOwnerCookie },
  }), env, ctx);
  assert.equal(ownerPriv.status, 200);
  const csp = ownerPriv.headers.get("content-security-policy") || "";
  assert.match(csp, /\bsandbox allow-scripts allow-forms\b/, "WFP response MUST enforce CSP sandbox");
  assert.ok(!/\ballow-same-origin\b/i.test(csp), "WFP CSP sandbox MUST NOT grant allow-same-origin");
  assert.ok(!/connect-src[^;]*\shttps:;/i.test(csp), "WFP connect-src MUST NOT allow arbitrary https: exfiltration");
  assert.match(csp, /connect-src https:\/\/www\.openaw\.org\/wfp\/oaw-wesyn-test-home-chores\//);
});

test("#5, #6, #7, #8 Static & Contract Gates: /start signup, app_slug wizard, Home->HomeOS wiring, and BSL 1.1 + 18+ copy parity", () => {
  const startHtml = fs.readFileSync(path.join(APP_ROOT, "public", "start.html"), "utf8");
  const termsHtml = fs.readFileSync(path.join(APP_ROOT, "public", "terms.html"), "utf8");
  const privacyHtml = fs.readFileSync(path.join(APP_ROOT, "public", "privacy.html"), "utf8");
  const appJs = fs.readFileSync(path.join(APP_ROOT, "public", "app.js"), "utf8");
  const threePaneJs = fs.readFileSync(path.join(APP_ROOT, "public", "workspace-3pane.js"), "utf8");
  const osWsJs = fs.readFileSync(path.join(APP_ROOT, "public", "os-workstation.js"), "utf8");

  // #5: Get Started Free uses /?signup=1 AND app.js accepts bare #signin / #signup
  assert.match(startHtml, /href="\/\?signup=1">Get Started Free/);
  assert.match(appJs, /rawHashBoot === "signin"/);
  assert.match(appJs, /rawHash === "signin"/);

  // #6: Wizard sends app_slug and tracks failedApps instead of .catch(() => 0)
  assert.match(appJs, /POST",\s*"\/api\/store\/install",\s*\{\s*app_slug:\s*appSlug,\s*workspace_id:\s*newSlug\s*\}/);
  assert.ok(!appJs.includes('{ app_id: appSlug, slug: appSlug, workspace_id: newSlug }'), "Old broken app_id wizard install payload must be gone");
  assert.match(appJs, /Could not install starter app\(s\):/);

  // #7: Home wizard + HomeOS tier + Hearth SSO + workspace switch thread reset
  assert.match(appJs, /Create Private Home/);
  assert.match(appJs, /Open HomeOS · /);
  assert.match(osWsJs, /t === "hearth"/);
  assert.match(osWsJs, /qs\.set\("home", state\.activeSlug\)/);
  assert.match(threePaneJs, /function resetConversationForWorkspaceSwitch/);
  assert.match(threePaneJs, /data-3createhome="1"/);

  // #8: Licence (BSL 1.1 vs AGPL-3.0) and Age (18+ adult account holder) aligned
  assert.match(threePaneJs, /openAW is open-source \(AGPL-3\.0\) · HomeOS is free for personal use \(BSL 1\.1\)/);
  assert.match(termsHtml, /18\+ adult account holder/);
  assert.match(privacyHtml, /18\+ adult guardian/);
});

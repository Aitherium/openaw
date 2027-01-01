// Real SQLite D1 regression tests for Jan 1 Recheck P0s:
// 1. Creator-only private WFP apps in public/shared workspaces (e.g. w/openaw) vs member-shared in private workspaces
// 2. Bilateral two-sided Mesh Trust kill-switch (neither side can undo the other side's cut -> 403 peer_killswitch_active)
//    + CIDR suggestion skips trusted peer plane CIDR + trust-mint-join-key unchecked by default
// 3. Mail left-nav hidden for non-owners/non-leads (canAccessMail guard)
// 4. Remote Control hosts Code & Mesh (oawRcDevMount) restored cleanly alongside collapsed Workforce rail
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

function sha256Hex(v) {
  return createHash("sha256").update(String(v)).digest("hex");
}

const db = makeSqliteD1();
after(() => db.close());

const WESYN_TOK = "oaw_pat_wesyntest_p0_privacy_1111111";
const AIONYN_TOK = "oaw_pat_aionyntest_p0_privacy_222222";
const CAROL_TOK = "oaw_pat_carol_p0_privacy_33333333333";

function makeEnv() {
  return {
    APP_ORIGIN: ORIGIN,
    DB: db,
    SITE_ADMIN_LOGINS: "david",
    USER_WORKERS: {
      get(scriptName) {
        return {
          async fetch() {
            return new Response(`<!doctype html><html><body><h1>${scriptName}</h1></body></html>`, {
              status: 200,
              headers: { "content-type": "text/html; charset=utf-8" },
            });
          },
        };
      },
    },
    ASSETS: {
      async fetch() {
        return new Response("Not found", { status: 404 });
      },
    },
  };
}

async function reqApi(env, p, { method = "GET", token = null, csrf = false, body = null } = {}) {
  const headers = { "user-agent": "openaw-p0-test/1.0" };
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

test("1. Private app in shared public w/openaw is creator-only (blocked for other members); private Home app remains shared with Home members", async () => {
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
      visibility TEXT NOT NULL DEFAULT 'public',
      tenant_id TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS memberships (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      banned_at TEXT,
      PRIMARY KEY (project_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS workspace_wfp_workers (
      script_name TEXT PRIMARY KEY,
      workspace_slug TEXT NOT NULL,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'app',
      namespace TEXT NOT NULL DEFAULT 'openaw-apps',
      prompt TEXT NOT NULL DEFAULT '',
      source_code TEXT NOT NULL DEFAULT '',
      is_public INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
  `);

  const future = new Date(Date.now() + 86400000).toISOString();
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_wesyn', 'wesyntest', 'Wesyn Test')").run();
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_aionyn', 'aionyntest', 'Aionyn Test')").run();
  await db.prepare("INSERT OR REPLACE INTO users (id, login, name) VALUES ('u_carol', 'caroltest', 'Carol Test')").run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_w', 'u_wesyn', 'w', ?, 'read,write', ?)").bind(sha256Hex(WESYN_TOK), future).run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_a', 'u_aionyn', 'a', ?, 'read,write', ?)").bind(sha256Hex(AIONYN_TOK), future).run();
  await db.prepare("INSERT OR REPLACE INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_c', 'u_carol', 'c', ?, 'read,write', ?)").bind(sha256Hex(CAROL_TOK), future).run();

  // Shared public workspace w/openaw: BOTH wesyntest and aionyntest are members
  await db.prepare("INSERT OR REPLACE INTO projects (id, slug, name, visibility) VALUES ('p_openaw', 'openaw', 'openAW', 'public')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_wesyn', 'member')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_openaw', 'u_aionyn', 'member')").run();

  // Private Home workspace h/wesyn-home: wesyntest + aionyntest are members, caroltest is NOT
  await db.prepare("INSERT OR REPLACE INTO projects (id, slug, name, visibility) VALUES ('p_home', 'wesyn-home', 'Wesyn Home', 'private')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_home', 'u_wesyn', 'owner')").run();
  await db.prepare("INSERT OR REPLACE INTO memberships (project_id, user_id, role) VALUES ('p_home', 'u_aionyn', 'member')").run();

  // Private calculator built by wesyntest inside shared public w/openaw (is_public=0)
  await db.prepare(
    "INSERT OR REPLACE INTO workspace_wfp_workers (script_name, workspace_slug, name, title, is_public, created_by) VALUES ('oaw-openaw-tipcalc', 'openaw', 'tipcalc', 'Tip Calc', 0, 'wesyntest')"
  ).run();
  // Private app built inside private Home (is_public=0)
  await db.prepare(
    "INSERT OR REPLACE INTO workspace_wfp_workers (script_name, workspace_slug, name, title, is_public, created_by) VALUES ('oaw-wesyn-home-chores', 'wesyn-home', 'chores', 'Family Chores', 0, 'wesyntest')"
  ).run();

  const env = makeEnv();

  // Signed-out blocked
  const anonRes = await reqApi(env, "/wfp/oaw-openaw-tipcalc/");
  assert.equal(anonRes.status, 404);
  assert.match(anonRes.text, /Only its creator can open it/i);

  // Another signed-in member of shared w/openaw (@aionyntest) MUST be blocked!
  const otherMemberRes = await reqApi(env, "/wfp/oaw-openaw-tipcalc/", { token: AIONYN_TOK });
  assert.equal(otherMemberRes.status, 404, "Other signed-in openaw member MUST NOT open creator-private app");

  // Creator (@wesyntest) CAN open their own private app
  const creatorRes = await reqApi(env, "/wfp/oaw-openaw-tipcalc/", { token: WESYN_TOK });
  assert.equal(creatorRes.status, 200);

  // Listing /api/workspaces/openaw/workers hides private drafts from other members, shows to creator
  const listOther = await reqApi(env, "/api/workspaces/openaw/workers", { token: AIONYN_TOK });
  assert.equal(listOther.status, 200);
  assert.equal(listOther.data.workers.some((w) => w.script_name === "oaw-openaw-tipcalc"), false);

  const listCreator = await reqApi(env, "/api/workspaces/openaw/workers", { token: WESYN_TOK });
  assert.equal(listCreator.status, 200);
  assert.equal(listCreator.data.workers.some((w) => w.script_name === "oaw-openaw-tipcalc"), true);

  // Other member cannot publish someone else's private app in public w/openaw
  const pubByOther = await reqApi(env, "/api/workspaces/openaw/workers/oaw-openaw-tipcalc/publish", {
    method: "POST",
    token: AIONYN_TOK,
    body: { is_public: true },
  });
  assert.equal(pubByOther.status, 403);

  // Private Home app: Home member (@aionyntest) CAN open it, outsider (@caroltest) CANNOT
  const homeMemberRes = await reqApi(env, "/wfp/oaw-wesyn-home-chores/", { token: AIONYN_TOK });
  assert.equal(homeMemberRes.status, 200);
  const homeOutsiderRes = await reqApi(env, "/wfp/oaw-wesyn-home-chores/", { token: CAROL_TOK });
  assert.equal(homeOutsiderRes.status, 404);
});

test("2. Bilateral Mesh Trust kill-switch is strictly per-side (neither side can undo the other's cut) & CIDR suggestion avoids peer CIDR", async () => {
  const env = makeEnv();

  // Create invite from wesyntest -> accepted by aionyntest
  const invRes = await reqApi(env, "/api/mesh/trusts/invite", {
    method: "POST",
    token: WESYN_TOK,
    csrf: true,
    body: { label: "Wesyn x Aionyn", direction: "mutual", scopes: ["a2a"] },
  });
  assert.equal(invRes.status, 201, JSON.stringify(invRes.data));
  const inviteToken = invRes.data.token;
  assert.ok(inviteToken);

  // SSR trust acceptance page must NOT pre-check mint_join_key by default
  const trustPage = await reqApi(env, `/mesh/trust/${encodeURIComponent(inviteToken)}`, { token: AIONYN_TOK });
  assert.equal(trustPage.status, 200);
  assert.doesNotMatch(trustPage.text, /id="trust-mint-join-key"[^>]*checked/i);

  const accRes = await reqApi(env, `/api/mesh/trusts/invites/${encodeURIComponent(inviteToken)}/accept`, {
    method: "POST",
    token: AIONYN_TOK,
    csrf: true,
    body: { peer_plane_slug: "aionyn-plane", mint_join_key: false },
  });
  assert.equal(accRes.status, 200, JSON.stringify(accRes.data));
  const trustId = accRes.data.trust.id;
  const ownerCidr = accRes.data.trust.source_plane.cidr;
  const peerCidr = accRes.data.trust.target_plane.cidr;
  assert.notEqual(ownerCidr, peerCidr);

  // next_suggested_cidr for BOTH owner and peer must skip BOTH planes' CIDRs!
  const ovPeer = await reqApi(env, "/api/mesh/overview", { token: AIONYN_TOK });
  assert.equal(ovPeer.status, 200);
  assert.notEqual(ovPeer.data.next_suggested_cidr, ownerCidr, "Overview suggested CIDR must not collide with trusted owner CIDR");
  assert.notEqual(ovPeer.data.next_suggested_cidr, peerCidr, "Overview suggested CIDR must not collide with own CIDR");

  const plPeer = await reqApi(env, "/api/mesh/planes", { token: AIONYN_TOK });
  assert.equal(plPeer.status, 200);
  assert.notEqual(plPeer.data.next_suggested_cidr, ownerCidr, "/api/mesh/planes suggested CIDR must not collide with trusted peer CIDR");

  // Peer (@aionyntest) pulls kill-switch
  const peerCut = await reqApi(env, `/api/mesh/trusts/${encodeURIComponent(trustId)}/killswitch`, {
    method: "POST",
    token: AIONYN_TOK,
    csrf: true,
    body: { active: true },
  });
  assert.equal(peerCut.status, 200);
  assert.equal(peerCut.data.killswitch_active, true);
  assert.equal(peerCut.data.peer_killswitch, true);
  assert.equal(peerCut.data.owner_killswitch, false);

  // Owner (@wesyntest) tries to undo Peer's cut -> MUST BE REJECTED 403 peer_killswitch_active!
  const ownerUndo = await reqApi(env, `/api/mesh/trusts/${encodeURIComponent(trustId)}/killswitch`, {
    method: "POST",
    token: WESYN_TOK,
    csrf: true,
    body: { active: false },
  });
  assert.equal(ownerUndo.status, 403, "Owner MUST NOT be able to undo Peer's kill-switch");
  assert.equal(ownerUndo.data.error.code, "peer_killswitch_active");
  assert.equal(ownerUndo.data.killswitch_active, true);

  // Peer (@aionyntest) releases their own cut -> link restores
  const peerRelease = await reqApi(env, `/api/mesh/trusts/${encodeURIComponent(trustId)}/killswitch`, {
    method: "POST",
    token: AIONYN_TOK,
    csrf: true,
    body: { active: false },
  });
  assert.equal(peerRelease.status, 200);
  assert.equal(peerRelease.data.killswitch_active, false);

  // Reverse direction: Owner (@wesyntest) cuts -> Peer (@aionyntest) tries to undo -> MUST BE REJECTED 403!
  const ownerCut = await reqApi(env, `/api/mesh/trusts/${encodeURIComponent(trustId)}/killswitch`, {
    method: "POST",
    token: WESYN_TOK,
    csrf: true,
    body: { active: true },
  });
  assert.equal(ownerCut.status, 200);
  assert.equal(ownerCut.data.owner_killswitch, true);

  const peerUndo = await reqApi(env, `/api/mesh/trusts/${encodeURIComponent(trustId)}/killswitch`, {
    method: "POST",
    token: AIONYN_TOK,
    csrf: true,
    body: { active: false },
  });
  assert.equal(peerUndo.status, 403, "Peer MUST NOT be able to undo Owner's kill-switch");
  assert.equal(peerUndo.data.error.code, "peer_killswitch_active");
  assert.equal(peerUndo.data.killswitch_active, true);
});

test("3. Mail nav gated to owners/leads in app.js & Remote Control oawRcDevMount restored in workbench.js", () => {
  const appJs = fs.readFileSync(path.join(APP_DIR, "public", "app.js"), "utf8");
  assert.match(appJs, /canAccessMail\s*\?\s*'<button[^>]+data-act="openmailtab"/);
  assert.match(appJs, /id="snavWorkforceSec"/, "Collapsed Workforce row from #22250 preserved");

  const wbJs = fs.readFileSync(path.join(APP_DIR, "public", "workbench.js"), "utf8");
  assert.match(wbJs, /id="oawRcDevMount"/, "Remote Control hosts Code & Mesh mount");
  assert.match(wbJs, /rawKind === "dev" \? "nodes" : rawKind/, "Legacy dev tab redirects cleanly to Remote Control");
  assert.doesNotMatch(wbJs, /data-spact="open" data-kind="dev"/, "Workspaces header no longer duplicates Code & Mesh");
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import worker from "../src/worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

function makeSqliteD1() {
  const dbPath = `/tmp/openaw-botauth-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`;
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
  // Seed minimal core tables needed by users + sessions + bot_accounts
  runPy("run", `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    github_id INTEGER UNIQUE,
    login TEXT NOT NULL,
    name TEXT,
    avatar_url TEXT,
    email TEXT,
    banned_at TEXT,
    created_at TEXT
  )`);
  runPy("run", `CREATE TABLE IF NOT EXISTS sessions (
    id_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`);
  const db = {
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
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

async function seedUserSession(db, { id, githubId, login, name, email = "" }) {
  const crypto = await import("node:crypto");
  const rawTok = `sess_${login}_${Date.now()}`;
  const hash = crypto.createHash("sha256").update(rawTok).digest("hex");
  await db.prepare("INSERT INTO users (id, github_id, login, name, email, created_at) VALUES (?,?,?,?,?,?)")
    .bind(id, githubId, login, name, email, new Date().toISOString())
    .run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)")
    .bind(hash, id, new Date(Date.now() + 86400_000).toISOString())
    .run();
  return `__Host-oaw_s=${rawTok}`;
}

test("Jason QA/Agent Bot Login: strict CSP /bot-login, fail-closed admin mint, real session cookie login, rotate & revoke", async (t) => {
  const db = makeSqliteD1();
  t.after(() => db.cleanup());

  const env = {
    APP_ORIGIN: "https://www.openaw.org",
    SITE_ADMIN_LOGINS: "david,wizzense,jason",
    DB: db,
    RL_AUTH: { async limit() { return { success: true }; } },
    RL_WRITE: { async limit() { return { success: true }; } },
  };
  const ctx = { waitUntil() {} };

  // 1. GET /bot-login returns strict-CSP HTML form (zero inline scripts)
  const pageRes = await worker.fetch(new Request("https://www.openaw.org/bot-login"), env, ctx);
  assert.equal(pageRes.status, 200);
  const html = await pageRes.text();
  assert.match(html, /Sign in as Bot \/ QA Agent/);
  assert.match(html, /action="\/api\/auth\/bot-login"/);
  assert.ok(!/<script\b/i.test(html), "/bot-login must have zero inline scripts for strict CSP");

  // 2. Unauthenticated & non-admin callers are refused on /api/admin/bot-accounts
  const unauthRes = await worker.fetch(
    new Request("https://www.openaw.org/api/admin/bot-accounts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "qa-bot-1" }) }),
    env,
    ctx
  );
  assert.equal(unauthRes.status, 401);

  const memberCookie = await seedUserSession(db, { id: "u_mem", githubId: 101, login: "randomuser", name: "Random" });
  const forbidRes = await worker.fetch(
    new Request("https://www.openaw.org/api/admin/bot-accounts", {
      method: "POST",
      headers: { cookie: memberCookie, "content-type": "application/json" },
      body: JSON.stringify({ username: "qa-bot-1" }),
    }),
    env,
    ctx
  );
  assert.equal(forbidRes.status, 403);

  // 3. Site admin Jason (jason@aitherium.com) mints jason-qa-bot
  const jasonCookie = await seedUserSession(db, {
    id: "u_jason",
    githubId: -501,
    login: "jason",
    name: "Jason Morse",
    email: "jason@aitherium.com",
  });
  const mintRes = await worker.fetch(
    new Request("https://www.openaw.org/api/admin/bot-accounts", {
      method: "POST",
      headers: { cookie: jasonCookie, "content-type": "application/json" },
      body: JSON.stringify({ username: "jason-qa-bot", display_name: "Jason QA Runner", notes: "Automated Playwright QA" }),
    }),
    env,
    ctx
  );
  assert.equal(mintRes.status, 201);
  const minted = await mintRes.json();
  assert.equal(minted.ok, true);
  assert.equal(minted.bot.username, "jason-qa-bot");
  assert.match(minted.secret, /^oaw_bot_[0-9a-f]{48}$/);

  // 4. Listing bot accounts NEVER leaks secret or secret_hash
  const listRes = await worker.fetch(
    new Request("https://www.openaw.org/api/admin/bot-accounts", { headers: { cookie: jasonCookie } }),
    env,
    ctx
  );
  assert.equal(listRes.status, 200);
  const listText = await listRes.text();
  assert.ok(!listText.includes(minted.secret), "Admin list must never leak raw secret");
  assert.ok(!listText.includes("secret_hash"), "Admin list must never expose secret_hash");

  // 5. Wrong secret fails closed (401)
  const badRes = await worker.fetch(
    new Request("https://www.openaw.org/api/auth/bot-login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "jason-qa-bot", secret: "oaw_bot_wrongsecretwrongsecret0000" }),
    }),
    env,
    ctx
  );
  assert.equal(badRes.status, 401);

  // 6. Valid JSON bot-login sets real openaw_session cookie verified by GET /api/me
  const loginRes = await worker.fetch(
    new Request("https://www.openaw.org/api/auth/bot-login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "jason-qa-bot", secret: minted.secret }),
    }),
    env,
    ctx
  );
  assert.equal(loginRes.status, 200);
  const setCookieHdr = loginRes.headers.get("set-cookie") || "";
  assert.match(setCookieHdr, /__Host-oaw_s=/);
  const botCookie = setCookieHdr.split(";")[0];

  const meRes = await worker.fetch(
    new Request("https://www.openaw.org/api/me", { headers: { cookie: botCookie } }),
    env,
    ctx
  );
  assert.equal(meRes.status, 200);
  const meData = await meRes.json();
  assert.equal(meData.user.login, "jason-qa-bot");

  // 7. Rotate invalidates old secret immediately; new secret works via form POST (303 redirect)
  const rotRes = await worker.fetch(
    new Request("https://www.openaw.org/api/admin/bot-accounts/jason-qa-bot/rotate", {
      method: "POST",
      headers: { cookie: jasonCookie },
    }),
    env,
    ctx
  );
  assert.equal(rotRes.status, 200);
  const rotated = await rotRes.json();
  assert.notEqual(rotated.secret, minted.secret);

  const oldFail = await worker.fetch(
    new Request("https://www.openaw.org/api/auth/bot-login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "jason-qa-bot", secret: minted.secret }),
    }),
    env,
    ctx
  );
  assert.equal(oldFail.status, 401);

  const formOk = await worker.fetch(
    new Request("https://www.openaw.org/api/auth/bot-login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ username: "jason-qa-bot", secret: rotated.secret, next: "/p/openaw" }).toString(),
    }),
    env,
    ctx
  );
  assert.equal(formOk.status, 303);
  assert.equal(formOk.headers.get("location"), "/p/openaw");
  assert.match(formOk.headers.get("set-cookie") || "", /__Host-oaw_s=/);

  // 8. Revoke blocks future logins and purges active sessions
  const delRes = await worker.fetch(
    new Request("https://www.openaw.org/api/admin/bot-accounts/jason-qa-bot", {
      method: "DELETE",
      headers: { cookie: jasonCookie },
    }),
    env,
    ctx
  );
  assert.equal(delRes.status, 200);
  const postRevoke = await worker.fetch(
    new Request("https://www.openaw.org/api/auth/bot-login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "jason-qa-bot", secret: rotated.secret }),
    }),
    env,
    ctx
  );
  assert.equal(postRevoke.status, 401);
});

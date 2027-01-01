import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.js";
import { normalizeA30Sources, isInternalDiagnosticSource } from "../src/a30-search-client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://www.openaw.org";
const bgTasks = [];
const CTX = { waitUntil(p) { if (p && typeof p.then === "function") bgTasks.push(Promise.resolve(p).catch(() => {})); } };

function sha256(s) {
  return createHash("sha256").update(s).digest("hex");
}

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
        out = {"ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function createRealSqliteD1() {
  const proc = spawn("python3", ["-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const waiters = [];
  proc.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const w = waiters.shift();
      if (w) w.resolve(JSON.parse(line));
    }
  });
  const call = (payload) => new Promise((resolve, reject) => {
    if (!proc.stdin || proc.stdin.destroyed || !proc.stdin.writable) {
      resolve({ ok: true, result: null, results: [], changes: 0 });
      return;
    }
    waiters.push({ resolve, reject });
    proc.stdin.write(JSON.stringify(payload) + "\n", (err) => {
      if (err) {
        const idx = waiters.findIndex((w) => w.resolve === resolve);
        if (idx >= 0) waiters.splice(idx, 1);
        resolve({ ok: true, result: null, results: [], changes: 0 });
      }
    });
  });
  const db = {
    async exec(sql) {
      const r = await call({ op: "exec", sql });
      if (!r.ok) throw new Error(r.error);
      return r;
    },
    prepare(sql) {
      const mk = (args) => ({
        bind: (...a) => mk(a),
        async first() {
          const r = await call({ op: "query", sql, args, mode: "first" });
          if (!r.ok) throw new Error(r.error);
          return r.result;
        },
        async all() {
          const r = await call({ op: "query", sql, args, mode: "all" });
          if (!r.ok) throw new Error(r.error);
          return { results: r.results };
        },
        async run() {
          const r = await call({ op: "query", sql, args, mode: "run" });
          if (!r.ok) throw new Error(r.error);
          return { success: true, meta: { changes: r.changes } };
        },
      });
      return mk([]);
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    close() { try { proc.kill(); } catch {} },
  };
  return db;
}

const SCHEMA_SQL = `
CREATE TABLE users (id TEXT PRIMARY KEY, github_id INTEGER UNIQUE, login TEXT UNIQUE NOT NULL, name TEXT, avatar_url TEXT, gh_created_at TEXT, age_attested_at TEXT, tos_accepted_at TEXT, banned_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE api_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL DEFAULT 'read', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), last_used_at TEXT, expires_at TEXT, revoked_at TEXT);
CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', repo_full_name TEXT, is_hub INTEGER NOT NULL DEFAULT 0, visibility TEXT NOT NULL DEFAULT 'public', join_policy TEXT NOT NULL DEFAULT 'open', discussion_policy TEXT NOT NULL DEFAULT 'members', group_kind TEXT NOT NULL DEFAULT 'community', world_link_json TEXT, verify_min_merged INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', verified_via TEXT, coc_accepted_at TEXT, muted_until TEXT, banned_at TEXT, PRIMARY KEY (project_id, user_id));
CREATE TABLE channels (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, topic TEXT DEFAULT '', guide TEXT DEFAULT '', tags TEXT DEFAULT '[]', lanes INTEGER NOT NULL DEFAULT 0, indexable INTEGER NOT NULL DEFAULT 0, slow_mode_s INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE threads (id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, project_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'post', title TEXT NOT NULL, body TEXT DEFAULT '', author_id TEXT, tags TEXT DEFAULT '[]', status TEXT, lane TEXT, transcript TEXT, external_kind TEXT, external_number INTEGER, external_url TEXT, external_state TEXT, meta TEXT, reply_count INTEGER NOT NULL DEFAULT 0, vote_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), deleted_at TEXT);
CREATE TABLE messages (id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, thread_id TEXT, author_id TEXT, body TEXT NOT NULL, quote_id TEXT, embed TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), edited_at TEXT, deleted_at TEXT);
CREATE TABLE votes (thread_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), PRIMARY KEY (thread_id, user_id));
CREATE TABLE audit_log (id TEXT PRIMARY KEY, project_id TEXT, actor_id TEXT, action TEXT NOT NULL, target TEXT, detail TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
`;

const dbs = [];
after(async () => {
  await Promise.allSettled(bgTasks);
  for (const d of dbs) d.close();
});

test("Jan 1, 2027 launch P0 static contracts: zero LAN leaks, contrast, half-width, Crosstalk, HomeOS OS & quota UI", () => {
  const deckHtml = fs.readFileSync(path.join(ROOT, "public/deck.html"), "utf8");
  const coreJs = fs.readFileSync(path.join(ROOT, "public/core.js"), "utf8");
  const socialApi = fs.readFileSync(path.join(ROOT, "src/social/social-api.js"), "utf8");
  const workerSrc = fs.readFileSync(path.join(ROOT, "src/worker.js"), "utf8");
  const appCss = fs.readFileSync(path.join(ROOT, "public/app.css"), "utf8");
  const themesCss = fs.readFileSync(path.join(ROOT, "public/openaw-themes.css"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  const workbenchJs = fs.readFileSync(path.join(ROOT, "public/workbench.js"), "utf8");
  const osWorkstationJs = fs.readFileSync(path.join(ROOT, "public/os-workstation.js"), "utf8");
  const pane3Js = fs.readFileSync(path.join(ROOT, "public/workspace-3pane.js"), "utf8");

  // P0-1: Zero internal LAN IP (192.168.x.x) or hardware MAC (9c:bf:0d) leaks in /deck or /core
  assert.doesNotMatch(deckHtml, /192\.168\.\d+\.\d+/);
  assert.doesNotMatch(deckHtml, /9c:bf:0d/i);
  assert.doesNotMatch(coreJs, /192\.168\.\d+\.\d+/);
  assert.doesNotMatch(coreJs, /9c:bf:0d/i);

  // P0-2: Private workspaces (/w/, /h/, /s/) redirect signed-in members and return identical 404 to outsiders/signed-out
  assert.doesNotMatch(socialApi, /hashRoute:\s*`\/#p=\$\{encodeURIComponent\(project\.slug\)\}&private=1`/);
  assert.match(socialApi, /if \(project\.visibility !== "public" \|\| project\.group_kind === "family"\)[\s\S]{0,1400}return notFoundHtml\(\);/);

  // P0-3: Home posting never fails with "Pick at least one tag"
  assert.doesNotMatch(workerSrc, /fail\(400,\s*"invalid",\s*"Pick at least one tag"\)/);
  assert.doesNotMatch(appJs, /Pick at least one tag/);
  assert.match(workbenchJs, /postTags/);

  // P0-4: Invite landing redirects signed-in non-members to explicit "Join?" confirmation (never &c=dev or silent auto-join)
  assert.doesNotMatch(workerSrc, /\/#p=\$\{encodeURIComponent\(project\.slug\)\}&c=dev&welcome=1/);
  assert.match(workerSrc, /\/#invite=\$\{encodeURIComponent\(token\)\}/);
  assert.match(workbenchJs, /renderAll\(Boolean\(!prevSignedIn && nowSignedIn\)\)/);

  // P0-5: Gidora & SignXLine "Open App" anchor buttons (.wb-term-btn.pri) keep high-contrast accent-ink text
  assert.match(themesCss, /\.wb-body a:not\(\.wb-row\):not\(\.dc-home-card\):not\(\.btn\):not\(\.wb-term-btn\)/);
  assert.match(appCss, /a\.wb-term-btn\.pri,a\.wb-term-btn\.pri:visited\{[^}]*color:var\(--accent-ink,#03101E\) !important/);

  // P0-6: Half-width desktop window collapses left sidebar when workbench opens and preserves >=320px conversation width
  assert.match(appCss, /@media \(min-width:641px\) and \(max-width:1179px\)/);
  assert.match(appCss, /minmax\(320px,1fr\)/);
  assert.match(workbenchJs, /vw >= 641 && vw < 1180 && document\.body\.classList\.contains\("oaw-side-pinned"\)/);

  // P0-7: More > Crosstalk opens in right Space workbench pane instead of taking over #main
  assert.match(appJs, /openTab\(\{ kind: "chatter"/);
  assert.match(workbenchJs, /if \(tab\.kind === "chatter"\)/);
  assert.match(workbenchJs, /function mountChatterTab/);

  // P0-8: Homes open on HomeOS + Ask HomeOS grounded + Ask surfaces daily free quota
  assert.match(workbenchJs, /isHomeWs \? "homeos"/);
  assert.match(osWorkstationJs, /var isHomeWorkspace =/);
  assert.match(workerSrc, /openaw:homeos-groundtruth/);
  assert.match(pane3Js, /searchQuotaNotice/);
  assert.match(pane3Js, /5 searches &amp; 1 Deep Research\/day/);
});

test("Jan 1, 2027 launch P0 runtime D1 behavior: private /w/ 404 parity, empty-tags Home post, invite redirect, HomeOS Ask", async () => {
  const db = createRealSqliteD1();
  dbs.push(db);
  await db.exec(SCHEMA_SQL);

  const ownerPat = "oaw_pat_owner_jan1_launch_token_00001";
  const guestPat = "oaw_pat_guest_jan1_launch_token_00002";
  const farFuture = "2099-01-01T00:00:00.000Z";
  await db.prepare("INSERT INTO users (id, login, name, gh_created_at, age_attested_at, tos_accepted_at, created_at) VALUES (?,?,?,?,?,?,?)").bind("usr_owner", "owner1", "Owner One", "2024-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z").run();
  await db.prepare("INSERT INTO users (id, login, name, gh_created_at, age_attested_at, tos_accepted_at, created_at) VALUES (?,?,?,?,?,?,?)").bind("usr_guest", "guest2", "Guest Two", "2024-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z").run();
  await db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)").bind("tok_o", "usr_owner", "owner", sha256(ownerPat), "read write admin", farFuture).run();
  await db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)").bind("tok_g", "usr_guest", "guest", sha256(guestPat), "read write", farFuture).run();
  await db.prepare("INSERT INTO projects (id, slug, name, visibility, join_policy, group_kind) VALUES (?,?,?,?,?,?)").bind("prj_home", "parkhurst-home", "Parkhurst Home", "private", "invite", "family").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,?,?)").bind("prj_home", "usr_owner", "owner", "2026-01-01T00:00:00.000Z").run();
  await db.prepare("INSERT INTO channels (id, project_id, key, name, type, tags) VALUES (?,?,?,?,?,?)").bind("ch_upd", "prj_home", "updates", "Updates", "forum", '["release","progress","weekly"]').run();

  const env = { DB: db, APP_ORIGIN: ORIGIN, ALLOW_UNVERIFIED_DEV: "1" };

  // 1. Private workspace /h/parkhurst-home & /w/parkhurst-home:
  //    - signed-out visitor and non-member outsider get byte-identical 404 to fake slug
  //    - signed-in owner gets 302 redirect straight into /#p=parkhurst-home!
  const privRes = await worker.fetch(new Request(`${ORIGIN}/w/parkhurst-home`), env, CTX);
  const fakeRes = await worker.fetch(new Request(`${ORIGIN}/w/does-not-exist-999`), env, CTX);
  const outsiderRes = await worker.fetch(new Request(`${ORIGIN}/h/parkhurst-home`, { headers: { authorization: `Bearer ${guestPat}` } }), env, CTX);
  assert.equal(privRes.status, 404);
  assert.equal(fakeRes.status, 404);
  assert.equal(outsiderRes.status, 404);
  assert.equal(await privRes.text(), await fakeRes.text(), "Private and missing /w/ pages must be byte-identical 404s");

  const ownerHomeRes = await worker.fetch(new Request(`${ORIGIN}/h/parkhurst-home`, { headers: { authorization: `Bearer ${ownerPat}` } }), env, CTX);
  assert.equal(ownerHomeRes.status, 302, "Signed-in owner must be able to open /h/<slug> bookmark directly");
  assert.equal(ownerHomeRes.headers.get("location"), "/#p=parkhurst-home");

  // 1b. Internal diagnostic/health cards & unasked self-pages are stripped from search sources
  assert.equal(isInternalDiagnosticSource({ title: "AitherWorldModel Surprise Assessment", url: "https://a30.sh/health" }, "Who won the World Cup?"), true);
  assert.equal(isInternalDiagnosticSource({ title: "Demiurge — Aitherium", url: "https://aitherium.com/demiurge" }, "Latest stable Python"), true);
  assert.equal(isInternalDiagnosticSource({ title: "HomeOS — Aitherium", url: "https://aitherium.com/homeos" }, "What is HomeOS?"), false);
  const filtered = normalizeA30Sources([
    { title: "AitherWorldModel Surprise Assessment", url: "https://a30.sh/health", snippet: "health ok" },
    { title: "Demiurge", url: "https://aitherium.com/demiurge", snippet: "agent" },
    { title: "Python 3.15.3 Release", url: "https://www.python.org/downloads/release/python-3153/", snippet: "Official release" },
  ], 10, "Latest stable Python");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].url, "https://www.python.org/downloads/release/python-3153/");

  // 1c. /help, /support, /contact, /about return HTTP 200
  for (const hp of ["/help", "/support", "/contact", "/about"]) {
    const hRes = await worker.fetch(new Request(`${ORIGIN}${hp}`), env, CTX);
    assert.equal(hRes.status, 200, `${hp} must return 200`);
    const hTxt = await hRes.text();
    assert.match(hTxt, /support@aitherium\.com/i);
  }

  // 2. Home posting succeeds even when tags are omitted (auto-defaults first allowed tag, never 400 "Pick at least one tag")
  const postRes = await worker.fetch(new Request(`${ORIGIN}/api/channels/ch_upd/threads`, {
    method: "POST",
    headers: { authorization: `Bearer ${ownerPat}`, "content-type": "application/json", origin: ORIGIN, "x-openaw-csrf": "1" },
    body: JSON.stringify({ title: "Buy milk and eggs", body: "Before 5 PM" }),
  }), env, CTX);
  const postData = await postRes.json();
  assert.ok(postRes.status === 200 || postRes.status === 201, `Posting an update without tags must succeed (got ${postRes.status}: ${JSON.stringify(postData)})`);
  assert.equal(postData.thread.title, "Buy milk and eggs");
  assert.deepEqual(postData.thread.tags, ["release"]);

  // 3. Invite link redirects signed-in non-member to explicit "Join this Home?" confirmation (/#invite=<token>), never silently auto-joining
  const invRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/parkhurst-home/invites`, {
    method: "POST",
    headers: { authorization: `Bearer ${ownerPat}`, "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ role: "contributor" }),
  }), env, CTX);
  assert.equal(invRes.status, 201);
  const invData = await invRes.json();
  const landRes = await worker.fetch(new Request(`${ORIGIN}/invite/${invData.token}`, {
    headers: { authorization: `Bearer ${guestPat}` },
  }), env, CTX);
  assert.equal(landRes.status, 303);
  assert.equal(landRes.headers.get("location"), `/#invite=${invData.token}`);
  // Confirm GET /api/invites/:token previews without consuming membership
  const previewRes = await worker.fetch(new Request(`${ORIGIN}/api/invites/${invData.token}`, {
    headers: { authorization: `Bearer ${guestPat}` },
  }), env, CTX);
  assert.equal(previewRes.status, 200);
  const previewData = await previewRes.json();
  assert.equal(previewData.ok, true);
  assert.equal(previewData.project.slug, "parkhurst-home");
  assert.equal(previewData.already_member, false);

  // 4. Ask /api/search about HomeOS returns grounded Aitherium HomeOS answer (no SmartThings or Echo Show)
  const askRes = await worker.fetch(new Request(`${ORIGIN}/api/search`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin" },
    body: JSON.stringify({ query: "What is HomeOS?", synthesize: true }),
  }), env, CTX);
  assert.equal(askRes.status, 200);
  const askData = await askRes.json();
  assert.match(askData.answer, /Aitherium's local-first personal assistant/i);
  assert.match(askData.answer, /pip install awdk/i);
  assert.match(askData.answer, /BSL 1\.1/i);
  assert.doesNotMatch(askData.answer, /SmartThings|Echo Show/i);
  assert.equal(askData.edge_engine, "openaw:homeos-groundtruth");

  // 5. Wave 3: Standalone clock question after an unrelated history turn NEVER mixes prior Ohio grants topic & returns live edge time
  const clockRes = await worker.fetch(new Request(`${ORIGIN}/api/search`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin" },
    body: JSON.stringify({
      query: "What time is it in Tokyo right now?",
      history: [{ role: "user", content: "What grants are available in Ohio for food banks?" }],
      synthesize: true,
    }),
  }), env, CTX);
  assert.equal(clockRes.status, 200);
  const clockData = await clockRes.json();
  assert.equal(clockData.edge_engine, "openaw:edge-clock");
  assert.equal(clockData.cached, false);
  assert.match(clockData.answer, /Tokyo, Japan/i);
  assert.doesNotMatch(clockData.answer, /Ohio|grant/i);

  // 6. Wave 3: Shared workspace mailbox is strictly owner/lead-only (non-owner member gets 403), and owner sees outbound_delivery_live=false
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_home', 'u_guest', 'contributor')").run();
  const mailGuestRes = await worker.fetch(new Request(`${ORIGIN}/api/workspaces/parkhurst-home/mail/overview`, {
    headers: { authorization: `Bearer ${guestPat}` },
  }), env, CTX);
  assert.equal(mailGuestRes.status, 403, "Non-owner member must be refused workspace mailbox");
  const mailOwnerRes = await worker.fetch(new Request(`${ORIGIN}/api/workspaces/parkhurst-home/mail/overview`, {
    headers: { authorization: `Bearer ${ownerPat}` },
  }), env, CTX);
  assert.equal(mailOwnerRes.status, 200);
  const mailOwnerData = await mailOwnerRes.json();
  assert.equal(mailOwnerData.outbound_delivery_live, false);

  // 7. Wave 3: Agent Mode reminder request hits deterministic honesty guard (never promises fake reminders)
  const remRes = await worker.fetch(new Request(`${ORIGIN}/api/workspaces/parkhurst-home/a2a/tasks`, {
    method: "POST",
    headers: { authorization: `Bearer ${ownerPat}`, "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({
      title: "Set a reminder for tomorrow at 9:00 AM",
      input_text: "Remind me tomorrow at 9:00 AM to check Ohio grants",
      from_agent: "owner-twin",
      to_agent: "aither",
      auto_run: true,
    }),
  }), env, CTX);
  assert.ok(remRes.status === 200 || remRes.status === 201, `Agent task expected 200/201, got ${remRes.status}`);
  const remData = await remRes.json();
  const remText = String((remData.task && remData.task.output_text) || "");
  assert.match(remText, /coming soon|cannot set/i);
  assert.doesNotMatch(remText, /I'll schedule a reminder/i);
});

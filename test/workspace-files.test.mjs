import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { handleWorkspaceFilesRoute } from "../src/workspace-files.js";
import { sanitizeChatAttachments } from "../src/workspace-chat.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

function makeRealD1() {
  const dbPath = `/tmp/openaw-wsfiles-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`;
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
  return {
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
}

function makeMemoryR2() {
  const map = new Map();
  return {
    put: async (key, bytes) => { map.set(key, new Uint8Array(bytes)); },
    get: async (key) => {
      const val = map.get(key);
      if (!val) return null;
      return { arrayBuffer: async () => val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength) };
    },
    delete: async (key) => { map.delete(key); },
    size: () => map.size,
  };
}

let _testIdSeq = 0;
function makeDeps(db, { user = null, isAdmin = false } = {}) {
  return {
    json: (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }),
    errorResponse: (status, code, message) => new Response(JSON.stringify({ ok: false, error: { code, message } }), { status, headers: { "content-type": "application/json" } }),
    run: async (env, sql, ...params) => env.DB.prepare(sql).bind(...params).run(),
    one: async (env, sql, ...params) => env.DB.prepare(sql).bind(...params).first(),
    all: async (env, sql, ...params) => ((await env.DB.prepare(sql).bind(...params).all()).results || []),
    sessionUser: async () => user,
    tokenUser: async () => null,
    isSiteAdmin: () => isAdmin,
    newId: (prefix) => `${prefix}_${(++_testIdSeq).toString(36).padStart(6, "0")}`,
    nowIso: () => new Date().toISOString(),
  };
}

async function seed(db) {
  await db.exec(`
    CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, visibility TEXT DEFAULT 'public', group_kind TEXT DEFAULT '');
    CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, banned_at TEXT);
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_priv', 'secret-ws', 'Secret WS', 'private');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_pub', 'openaw', 'openAW', 'public');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv', 'u_david', 'owner');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv', 'u_family', 'member');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub', 'u_david', 'owner');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub', 'u_member', 'member');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub', 'u_bob', 'member');
  `);
}

test("Workspace & Identity Files API: strict identity + tenant/workspace isolation, signed-out lockdown, private chat attachments & XSS hardening", async () => {
  const db = makeRealD1();
  const r2 = makeMemoryR2();
  try {
    await seed(db);
    const env = { DB: db, STRATA_CACHE: r2, APP_ORIGIN: "https://www.openaw.org" };
    const anonDeps = makeDeps(db, { user: null });
    const ownerDeps = makeDeps(db, { user: { id: "u_david", login: "david" } });
    const memberDeps = makeDeps(db, { user: { id: "u_member", login: "alice" } });
    const bobDeps = makeDeps(db, { user: { id: "u_bob", login: "bob" } });
    const familyDeps = makeDeps(db, { user: { id: "u_family", login: "family" } });
    const outsiderDeps = makeDeps(db, { user: { id: "u_outsider", login: "outsider" } });

    // 1. Private workspace returns 404 signed out and to non-members
    const privAnon = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/secret-ws/files"),
      env,
      new URL("https://www.openaw.org/api/workspaces/secret-ws/files"),
      {},
      anonDeps
    );
    assert.equal(privAnon.status, 404);

    const privOther = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/secret-ws/files"),
      env,
      new URL("https://www.openaw.org/api/workspaces/secret-ws/files"),
      {},
      memberDeps
    );
    assert.equal(privOther.status, 404);

    // 2. Public workspace file listing is CLOSED to signed-out visitors (401) and non-members (403)
    const pubAnonList = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/openaw/files"),
      env,
      new URL("https://www.openaw.org/api/workspaces/openaw/files"),
      {},
      anonDeps
    );
    assert.equal(pubAnonList.status, 401, "Signed-out visitors must NEVER list /api/workspaces/openaw/files");

    const pubOutsiderList = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/openaw/files"),
      env,
      new URL("https://www.openaw.org/api/workspaces/openaw/files"),
      {},
      outsiderDeps
    );
    assert.equal(pubOutsiderList.status, 403, "Non-members must NOT list /api/workspaces/openaw/files");

    // 3. Signed-out POST rejected with 401 on both /api/workspaces/openaw/files and /api/me/files
    const fd0 = new FormData();
    fd0.append("file", new File(["%PDF-1.7 test"], "proposal.pdf", { type: "application/pdf" }));
    const unauthedUp = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/openaw/files", { method: "POST", body: fd0 }),
      env,
      new URL("https://www.openaw.org/api/workspaces/openaw/files"),
      {},
      anonDeps
    );
    assert.equal(unauthedUp.status, 401);

    const unauthedMe = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/me/files"),
      env,
      new URL("https://www.openaw.org/api/me/files"),
      {},
      anonDeps
    );
    assert.equal(unauthedMe.status, 401);

    // 4. Cross-site POST and cookie POST without X-OpenAW-CSRF rejected with 403
    const fdCsrf = new FormData();
    fdCsrf.append("file", new File(["hello"], "note.txt", { type: "text/plain" }));
    const crossSite = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/openaw/files", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
        body: fdCsrf,
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/openaw/files"),
      {},
      ownerDeps
    );
    assert.equal(crossSite.status, 403);

    const fdNoCsrf = new FormData();
    fdNoCsrf.append("file", new File(["hello"], "note.txt", { type: "text/plain" }));
    const cookieNoCsrf = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/me/files", {
        method: "POST",
        headers: { cookie: "__Host-oaw_s=abc" },
        body: fdNoCsrf,
      }),
      env,
      new URL("https://www.openaw.org/api/me/files"),
      {},
      memberDeps
    );
    assert.equal(cookieNoCsrf.status, 403);

    // 5. Chat attachment uploaded via /api/me/files is strictly identity-private to uploader
    const fdChat = new FormData();
    fdChat.append("file", new File(["%PDF-1.7 private tax return"], "tax-2026.pdf", { type: "application/pdf" }));
    fdChat.append("scope", "private");
    const chatUp = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/me/files", {
        method: "POST",
        headers: { cookie: "__Host-oaw_s=alice", "x-openaw-csrf": "1" },
        body: fdChat,
      }),
      env,
      new URL("https://www.openaw.org/api/me/files"),
      {},
      memberDeps
    );
    assert.equal(chatUp.status, 201);
    const chatJson = await chatUp.json();
    assert.equal(chatJson.file.scope, "private");
    assert.equal(chatJson.file.owner_user_id, "u_member");
    assert.match(chatJson.file.download_url, /^\/api\/me\/files\/wsf_/);

    const chatDlUrl = `https://www.openaw.org${chatJson.file.download_url}`;
    // Signed-out -> 401
    assert.equal(
      (await handleWorkspaceFilesRoute(new Request(chatDlUrl), env, new URL(chatDlUrl), {}, anonDeps)).status,
      401
    );
    // Another member (Bob) AND even workspace owner (David) cannot open Alice's private /api/me/files/:id -> 404
    assert.equal(
      (await handleWorkspaceFilesRoute(new Request(chatDlUrl), env, new URL(chatDlUrl), {}, bobDeps)).status,
      404
    );
    assert.equal(
      (await handleWorkspaceFilesRoute(new Request(chatDlUrl), env, new URL(chatDlUrl), {}, ownerDeps)).status,
      404
    );
    // Does NOT appear in w/openaw listing for Bob or David
    const bobListOpenaw = await (await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/openaw/files"),
      env,
      new URL("https://www.openaw.org/api/workspaces/openaw/files"),
      {},
      bobDeps
    )).json();
    assert.equal(bobListOpenaw.files.some((f) => f.id === chatJson.file.id), false);

    // Uploader (Alice) CAN open her own file with Cache-Control: private, no-store
    const aliceDl = await handleWorkspaceFilesRoute(new Request(chatDlUrl), env, new URL(chatDlUrl), {}, memberDeps);
    assert.equal(aliceDl.status, 200);
    assert.equal(aliceDl.headers.get("cache-control"), "private, no-store");
    assert.equal(await aliceDl.text(), "%PDF-1.7 private tax return");

    // 6. Default upload to public w/openaw defaults to scope='private' (owner-only!) — other members cannot list or open
    const fdPdf = new FormData();
    fdPdf.append("file", new File(["%PDF-1.7\n1 0 obj\n<<>>\nendobj"], "Q4 Budget (Final).pdf", { type: "application/pdf" }));
    const upRes = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/openaw/files", { method: "POST", body: fdPdf }),
      env,
      new URL("https://www.openaw.org/api/workspaces/openaw/files"),
      {},
      ownerDeps
    );
    assert.equal(upRes.status, 201);
    const upJson = await upRes.json();
    assert.equal(upJson.ok, true);
    assert.equal(upJson.file.scope, "private");
    assert.equal(upJson.file.owner_user_id, "u_david");
    assert.equal(upJson.file.filename, "Q4 Budget (Final).pdf");
    assert.equal(upJson.file.content_type, "application/pdf");
    assert.equal(upJson.file.storage_kind, "r2");

    const dlUrl = `https://www.openaw.org${upJson.file.download_url}`;
    // Signed-out download -> 401
    assert.equal(
      (await handleWorkspaceFilesRoute(new Request(dlUrl), env, new URL(dlUrl), {}, anonDeps)).status,
      401
    );
    // Other w/openaw member (Alice) cannot see it in list OR download it -> 404
    const aliceListOpenaw = await (await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/openaw/files"),
      env,
      new URL("https://www.openaw.org/api/workspaces/openaw/files"),
      {},
      memberDeps
    )).json();
    assert.equal(aliceListOpenaw.files.some((f) => f.id === upJson.file.id), false);
    assert.equal(
      (await handleWorkspaceFilesRoute(new Request(dlUrl), env, new URL(dlUrl), {}, memberDeps)).status,
      404
    );

    // Owner (David) downloads exact bytes with attachment + nosniff + sandbox CSP + private, no-store
    const dlRes = await handleWorkspaceFilesRoute(new Request(dlUrl), env, new URL(dlUrl), {}, ownerDeps);
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get("content-disposition") || "", /^attachment; filename="Q4 Budget \(Final\)\.pdf"$/);
    assert.equal(dlRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(dlRes.headers.get("content-security-policy"), "default-src 'none'; sandbox");
    assert.equal(dlRes.headers.get("cache-control"), "private, no-store");
    assert.equal(await dlRes.text(), "%PDF-1.7\n1 0 obj\n<<>>\nendobj");

    // 7. Private Home workspace (secret-ws): workspace-scoped file IS shared with Home members, blocked for outsiders; private file stays uploader-only
    const fdHome = new FormData();
    fdHome.append("file", new File(["family recipe"], "recipe.txt", { type: "text/plain" }));
    const homeUp = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/secret-ws/files", { method: "POST", body: fdHome }),
      env,
      new URL("https://www.openaw.org/api/workspaces/secret-ws/files"),
      {},
      ownerDeps
    );
    assert.equal(homeUp.status, 201);
    const homeJson = await homeUp.json();
    assert.equal(homeJson.file.scope, "workspace");
    assert.equal(homeJson.file.tenant_id, "ws:p_priv");

    const homeDlUrl = `https://www.openaw.org${homeJson.file.download_url}`;
    // Fellow Home member CAN download
    assert.equal((await handleWorkspaceFilesRoute(new Request(homeDlUrl), env, new URL(homeDlUrl), {}, familyDeps)).status, 200);
    // Outsider & signed-out get 404
    assert.equal((await handleWorkspaceFilesRoute(new Request(homeDlUrl), env, new URL(homeDlUrl), {}, memberDeps)).status, 404);
    assert.equal((await handleWorkspaceFilesRoute(new Request(homeDlUrl), env, new URL(homeDlUrl), {}, anonDeps)).status, 404);

    // 8. Pre-migration legacy row (owner_user_id='', scope='private') is accessible ONLY to matching uploaded_by
    await db.prepare(
      `INSERT INTO workspace_files (id, project_id, project_slug, filename, content_type, byte_size, sha256, storage_kind, data_b64, uploaded_by, owner_user_id, scope, created_at)
       VALUES ('wsf_legacy_001', 'p_pub', 'openaw', 'legacy.md', 'text/markdown', 5, '', 'd1', 'aGVsbG8=', 'david', '', 'private', '2026-12-31T00:00:00.000Z')`
    ).run();
    const legUrl = "https://www.openaw.org/api/workspaces/openaw/files/wsf_legacy_001";
    assert.equal((await handleWorkspaceFilesRoute(new Request(legUrl), env, new URL(legUrl), {}, anonDeps)).status, 401);
    assert.equal((await handleWorkspaceFilesRoute(new Request(legUrl), env, new URL(legUrl), {}, memberDeps)).status, 404);
    assert.equal((await handleWorkspaceFilesRoute(new Request(legUrl), env, new URL(legUrl), {}, ownerDeps)).status, 200);

    // 9. Disguised SVG/HTML polyglot upload NEVER renders inline even with ?inline=1
    const fdSvg = new FormData();
    fdSvg.append("file", new File(["<svg onload=alert(1)></svg>"], "evil.png", { type: "image/png" }));
    const svgUp = await handleWorkspaceFilesRoute(
      new Request("https://www.openaw.org/api/workspaces/openaw/files", { method: "POST", body: fdSvg }),
      env,
      new URL("https://www.openaw.org/api/workspaces/openaw/files"),
      {},
      ownerDeps
    );
    assert.equal(svgUp.status, 201);
    const svgJson = await svgUp.json();
    const svgDlUrl = `https://www.openaw.org${svgJson.file.download_url}?inline=1`;
    const svgDl = await handleWorkspaceFilesRoute(new Request(svgDlUrl), env, new URL(svgDlUrl), {}, ownerDeps);
    assert.equal(svgDl.status, 200);
    assert.match(svgDl.headers.get("content-disposition") || "", /^attachment;/);
    assert.equal(svgDl.headers.get("content-type"), "application/octet-stream");

    // 10. Chat attachment sanitizer accepts both workspace and personal /api/me/files URLs and blocks external URLs
    const failFn = (status, code, msg) => { const e = new Error(msg); e.status = status; e.code = code; throw e; };
    const clean = sanitizeChatAttachments([
      {
        kind: "file",
        file_id: chatJson.file.id,
        url: chatJson.file.download_url,
        name: chatJson.file.filename,
        content_type: chatJson.file.content_type,
        byte_size: chatJson.file.byte_size,
      },
      {
        kind: "file",
        file_id: upJson.file.id,
        url: upJson.file.download_url,
        name: upJson.file.filename,
        content_type: upJson.file.content_type,
        byte_size: upJson.file.byte_size,
      },
    ], failFn);
    assert.equal(clean.length, 2);
    assert.equal(clean[0].url, chatJson.file.download_url);
    assert.equal(clean[1].url, upJson.file.download_url);

    assert.throws(
      () => sanitizeChatAttachments([{ kind: "file", url: "https://evil.example/payload.pdf", name: "x.pdf" }], failFn),
      /workspace file/
    );

    // 11. Non-owner cannot delete private file (403); owner can delete (200)
    const delForbid = await handleWorkspaceFilesRoute(
      new Request(dlUrl, { method: "DELETE" }),
      env,
      new URL(dlUrl),
      {},
      memberDeps
    );
    assert.equal(delForbid.status, 403);

    const delOk = await handleWorkspaceFilesRoute(
      new Request(dlUrl, { method: "DELETE" }),
      env,
      new URL(dlUrl),
      {},
      ownerDeps
    );
    assert.equal(delOk.status, 200);
  } finally {
    db.cleanup();
  }
});

test("Chat attachment UI stages binary files locally until Send and uploads strictly to identity-private /api/me/files", () => {
  const p3 = fs.readFileSync(path.join(APP_ROOT, "public/workspace-3pane.js"), "utf8");
  const fiStart = p3.indexOf('if (t.id === "oaw3FileIn"');
  const fiEnd = p3.indexOf('} else if (t.id === "oaw3WsFileIn"', fiStart);
  assert.ok(fiStart > 0 && fiEnd > fiStart, "oaw3FileIn change handler must exist");
  const fiBlock = p3.slice(fiStart, fiEnd);

  assert.equal(
    fiBlock.includes("fetch("),
    false,
    "oaw3FileIn pick handler must NEVER call fetch/upload files before the message is sent"
  );
  assert.equal(
    fiBlock.includes("/api/workspaces/"),
    false,
    "oaw3FileIn pick handler must NEVER upload to shared /api/workspaces/*/files"
  );
  assert.ok(
    fiBlock.includes("pendingFile: file"),
    "oaw3FileIn must stage binary files locally in memory until Send"
  );
  assert.ok(
    p3.includes('fetch("/api/me/files"') && p3.includes('fd.append("scope", "private")'),
    "Send-time chat attachment upload must target identity-private /api/me/files with scope=private"
  );
});

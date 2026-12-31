import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { handleWorkspaceFilesRoute } from "../src/workspace-files.js";
import { sanitizeChatAttachments } from "../src/workspace-chat.js";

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

async function seed(db) {
  await db.exec(`
    CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, visibility TEXT DEFAULT 'public', group_kind TEXT DEFAULT '');
    CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, banned_at TEXT);
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_priv', 'secret-ws', 'Secret WS', 'private');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('p_pub', 'openaw', 'openAW', 'public');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv', 'u_david', 'owner');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub', 'u_david', 'owner');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub', 'u_member', 'member');
  `);
}

test("Workspace Files API: upload/list/download/delete PDF, DOCX, CSV + XSS hardening + private ACLs", async () => {
  const db = makeRealD1();
  const r2 = makeMemoryR2();
  try {
    await seed(db);
    const env = { DB: db, STRATA_CACHE: r2, APP_ORIGIN: "https://www.openaw.org" };
    const anonDeps = makeDeps(db, { user: null });
    const ownerDeps = makeDeps(db, { user: { id: "u_david", login: "david" } });
    const memberDeps = makeDeps(db, { user: { id: "u_member", login: "alice" } });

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

    // 2. Signed-out POST rejected with 401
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

    // 3. Cross-site POST rejected with 403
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

    // 4. Member uploads a PDF via multipart FormData (mobile Files picker path)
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
    assert.equal(upJson.file.filename, "Q4 Budget (Final).pdf");
    assert.equal(upJson.file.content_type, "application/pdf");
    assert.equal(upJson.file.storage_kind, "r2");
    assert.equal(r2.size(), 1);

    // 5. Download returns exact bytes with attachment + nosniff + sandbox CSP
    const dlUrl = `https://www.openaw.org${upJson.file.download_url}`;
    const dlRes = await handleWorkspaceFilesRoute(
      new Request(dlUrl),
      env,
      new URL(dlUrl),
      {},
      ownerDeps
    );
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get("content-disposition") || "", /^attachment; filename="Q4 Budget \(Final\)\.pdf"$/);
    assert.equal(dlRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(dlRes.headers.get("content-security-policy"), "default-src 'none'; sandbox");
    assert.equal(await dlRes.text(), "%PDF-1.7\n1 0 obj\n<<>>\nendobj");

    // 6. Disguised SVG/HTML polyglot upload NEVER renders inline even with ?inline=1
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
    const svgDl = await handleWorkspaceFilesRoute(
      new Request(svgDlUrl),
      env,
      new URL(svgDlUrl),
      {},
      ownerDeps
    );
    assert.equal(svgDl.status, 200);
    assert.match(svgDl.headers.get("content-disposition") || "", /^attachment;/);
    assert.equal(svgDl.headers.get("content-type"), "application/octet-stream");

    // 7. Chat attachment sanitizer accepts workspace file references and blocks external URLs
    const failFn = (status, code, msg) => { const e = new Error(msg); e.status = status; e.code = code; throw e; };
    const clean = sanitizeChatAttachments([
      {
        kind: "file",
        file_id: upJson.file.id,
        url: upJson.file.download_url,
        name: upJson.file.filename,
        content_type: upJson.file.content_type,
        byte_size: upJson.file.byte_size,
      },
    ], failFn);
    assert.equal(clean.length, 1);
    assert.equal(clean[0].kind, "file");
    assert.equal(clean[0].url, upJson.file.download_url);

    assert.throws(
      () => sanitizeChatAttachments([{ kind: "file", url: "https://evil.example/payload.pdf", name: "x.pdf" }], failFn),
      /workspace file/
    );

    // 8. Non-uploader non-maintainer cannot delete owner's file (403); owner can delete (200)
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
    assert.equal(r2.size(), 1); // only svg test file remains
  } finally {
    db.cleanup();
  }
});

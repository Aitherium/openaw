import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import worker from "../src/worker.js";
import { sanitizeAgentSlug, PORTAL_TEMPLATES, AUTONOMY_TIERS, PORTAL_SUPERPOWERS } from "../src/agent-portal.js";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(TEST_DIR, "..", "public");

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
conn.execute('PRAGMA foreign_keys = ON')
for line in sys.stdin:
    req = json.loads(line)
    op = req.get('op')
    try:
        if op == 'exec':
            conn.executescript(req['sql'])
            out = {'ok': True}
        elif op == 'run':
            cur = conn.execute(req['sql'], req.get('params', []))
            conn.commit()
            out = {'ok': True, 'changes': cur.rowcount}
        elif op == 'all':
            cur = conn.execute(req['sql'], req.get('params', []))
            out = {'ok': True, 'results': [dict(r) for r in cur.fetchall()]}
        else:
            out = {'ok': False, 'error': 'unknown op'}
    except Exception as e:
        out = {'ok': False, 'error': str(e)}
    sys.stdout.write(json.dumps(out) + '\\n')
    sys.stdout.flush()
`;

function makeSqliteD1() {
  const child = spawn("python3", ["-u", "-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const pending = [];
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const p = pending.shift();
      if (!p) continue;
      const parsed = JSON.parse(line);
      if (!parsed.ok) p.reject(new Error(parsed.error));
      else p.resolve(parsed);
    }
  });
  const rpc = (payload) => new Promise((resolve, reject) => {
    pending.push({ resolve, reject });
    child.stdin.write(JSON.stringify(payload) + "\n");
  });
  const makeStmt = (sql, params = []) => ({
    sql, params,
    bind(...p) { return makeStmt(sql, p); },
    async run() { const r = await rpc({ op: "run", sql, params }); return { meta: { changes: r.changes } }; },
    async all() { const r = await rpc({ op: "all", sql, params }); return { results: r.results }; },
    async first(col) {
      const r = await rpc({ op: "all", sql, params });
      const row = r.results[0] || null;
      return row && col ? row[col] : row;
    }
  });
  return {
    exec: (sql) => rpc({ op: "exec", sql }),
    prepare: (sql) => makeStmt(sql),
    batch: async (stmts) => {
      const out = [];
      for (const st of stmts) out.push(await st.run());
      return out;
    },
    close: () => { try { child.kill(); } catch {} }
  };
}

const ORIGIN = "https://www.openaw.org";

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function seedAuthDb() {
  const db = makeSqliteD1();
  await db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      login TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      email TEXT,
      avatar_url TEXT,
      gh_created_at TEXT,
      age_attested_at TEXT,
      tos_accepted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE api_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      prefix TEXT NOT NULL DEFAULT '',
      token_hash TEXT UNIQUE NOT NULL,
      scopes TEXT NOT NULL DEFAULT 'read write',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      last_used_at TEXT,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public',
      group_kind TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE channels (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      key TEXT NOT NULL,
      name TEXT NOT NULL,
      indexable INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE threads (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'post',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      deleted_at TEXT
    );
    CREATE TABLE project_world_meta (
      project_id TEXT PRIMARY KEY,
      group_kind TEXT NOT NULL DEFAULT ''
    );
    INSERT INTO users (id, login, name) VALUES ('u_alice', 'alice', 'Alice'), ('u_bob', 'bob', 'Bob');
    INSERT INTO projects (id, slug, name, visibility) VALUES
      ('p_oaw', 'openaw', 'openAW', 'public'),
      ('p_ait', 'aitherium', 'Aitherium', 'public');
    CREATE TABLE memberships (
      user_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      banned_at TEXT,
      PRIMARY KEY (user_id, project_id)
    );
    INSERT INTO memberships (user_id, project_id, role) VALUES ('u_alice', 'p_ait', 'member'), ('u_bob', 'p_ait', 'member');
  `);

  const patAlice = "oaw_pat_agent_portal_alice_token_0001";
  const patBob = "oaw_pat_agent_portal_bob_token_0002";
  await db.prepare(
    "INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, scopes, expires_at) VALUES ('tok_a','u_alice','alice','oaw_pat_',?,'read write','2029-01-01T00:00:00Z')"
  ).bind(await sha256Hex(patAlice)).run();
  await db.prepare(
    "INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, scopes, expires_at) VALUES ('tok_b','u_bob','bob','oaw_pat_',?,'read write','2029-01-01T00:00:00Z')"
  ).bind(await sha256Hex(patBob)).run();

  return { db, patAlice, patBob };
}

test("Agent Portal: public templates, /docs/agents docs page, /create-agent -> chat redirect, in-chat builder markers, OpenAPI & sitemap", async () => {
  const { db } = await seedAuthDb();
  try {
    const env = { DB: db, APP_ORIGIN: ORIGIN };

    // 1. Public templates endpoint points portal_url at interactive chat and docs_url at /docs/agents
    const tplRes = await worker.fetch(new Request(`${ORIGIN}/api/agent-portal/templates`), env, { waitUntil() {} });
    assert.equal(tplRes.status, 200);
    const tplJson = await tplRes.json();
    assert.equal(tplJson.ok, true);
    assert.equal(tplJson.portal_url, `${ORIGIN}/?create-agent=1`);
    assert.equal(tplJson.docs_url, `${ORIGIN}/docs/agents`);
    assert.equal(tplJson.templates.length, PORTAL_TEMPLATES.length);
    assert.equal(tplJson.templates.length, 6);
    assert.equal(tplJson.autonomy_tiers.length, AUTONOMY_TIERS.length);
    assert.equal(tplJson.superpowers.length, PORTAL_SUPERPOWERS.length);
    assert.equal(tplJson.old_vs_new.length, 3);

    // 2. Docs pages (/docs/agents, /agent-docs) return HTTP 200 HTML documentation
    for (const p of ["/docs/agents", "/agent-docs"]) {
      const pageRes = await worker.fetch(new Request(`${ORIGIN}${p}`), env, { waitUntil() {} });
      assert.equal(pageRes.status, 200, `${p} must return HTTP 200`);
      assert.match(pageRes.headers.get("content-type") || "", /text\/html/i);
      const html = await pageRes.text();
      assert.match(html, /Personal Agents Guide &amp; Portable Blueprint Docs/i);
    }

    // 3. /create-agent redirects 302 into interactive chat (preserving sanitized from/template params, stripping hostile input)
    const redirPlain = await worker.fetch(new Request(`${ORIGIN}/create-agent`), env, { waitUntil() {} });
    assert.equal(redirPlain.status, 302);
    assert.equal(redirPlain.headers.get("location"), "/?create-agent=1");

    const redirWithParams = await worker.fetch(new Request(`${ORIGIN}/create-agent?from=aitherium&template=morning-ops`), env, { waitUntil() {} });
    assert.equal(redirWithParams.status, 302);
    assert.equal(redirWithParams.headers.get("location"), "/?create-agent=1&from=aitherium&template=morning-ops");

    const redirHostile = await worker.fetch(new Request(`${ORIGIN}/create-agent?from=../../evil%0d%0aSet-Cookie:x`), env, { waitUntil() {} });
    assert.equal(redirHostile.status, 302);
    assert.equal(redirHostile.headers.get("location"), "/?create-agent=1");

    // 4. Legacy /agent-portal redirects 301 to /docs/agents
    const redirDocs = await worker.fetch(new Request(`${ORIGIN}/agent-portal`), env, { waitUntil() {} });
    assert.equal(redirDocs.status, 301);
    assert.equal(redirDocs.headers.get("location"), "/docs/agents");

    // 5. Static docs HTML/JS have zero hardcoded mock receipt hashes and link straight into chat; chat bundle wires interactive creator
    const docsHtml = readFileSync(join(PUBLIC_DIR, "agent-portal.html"), "utf8");
    const docsJs = readFileSync(join(PUBLIC_DIR, "agent-portal.js"), "utf8");
    const ws3Js = readFileSync(join(PUBLIC_DIR, "workspace-3pane.js"), "utf8");
    const appJs = readFileSync(join(PUBLIC_DIR, "app.js"), "utf8");
    assert.match(docsHtml, /rel="canonical" href="https:\/\/www\.openaw\.org\/docs\/agents"/);
    assert.match(docsHtml, /href="\/\?create-agent=1"/);
    assert.doesNotMatch(docsHtml, /sha256:9f82c1a4e7b0d3/);
    assert.doesNotMatch(docsJs, /sha256:9f82c1a4e7b0d3/);
    assert.match(ws3Js, /function startAgentCreator\(/);
    assert.match(ws3Js, /data-3createagent="1"/);
    assert.match(ws3Js, /data-3agspace="/);
    assert.match(ws3Js, /data-3agspacesel="1"/);
    assert.match(ws3Js, /href="\/docs\/agents"/);
    assert.match(appJs, /data-act="createagent"/);
    assert.match(appJs, /data-act="openplatformdocs"/);
    const devHtml = readFileSync(join(PUBLIC_DIR, "developers.html"), "utf8");
    assert.match(docsHtml, /href="\/#p=openaw&amp;c=__docs__"/);
    assert.match(devHtml, /href="\/docs\/agents"/);
    assert.match(devHtml, /href="\/#p=openaw&amp;c=__docs__"/);
    const docsCss = readFileSync(join(PUBLIC_DIR, "agent-portal.css"), "utf8");
    assert.match(docsCss, /\.ap-nav a\.ap-btn-primary[\s\S]*color:\s*#05090D/);
    const renameReMatch = /var mRename = (\/[^\n]+\/i)\.exec\(text\);/.exec(ws3Js);
    assert.ok(renameReMatch, "workspace-3pane.js must define mRename regex");
    const renameRe = new RegExp(renameReMatch[1].slice(1, -2), "i");
    for (const [sample, expectedPrefix] of [
      ["rename it Nova and switch to Ask First", "Nova"],
      ["rename it Nova", "Nova"],
      ["rename it to Atlas Brief", "Atlas Brief"],
      ["call it Clover", "Clover"]
    ]) {
      const m = renameRe.exec(sample);
      assert.ok(m && m[1].startsWith(expectedPrefix), `mRename failed on "${sample}"`);
    }

    // 6. OpenAPI exposes all 5 agent-portal routes
    const oaRes = await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), env, { waitUntil() {} });
    const oa = await oaRes.json();
    for (const route of [
      "/api/agent-portal/templates",
      "/api/agent-portal/mine",
      "/api/agent-portal/agents",
      "/api/agent-portal/agents/{id}",
      "/api/agent-portal/agents/{id}/download"
    ]) {
      assert.ok(oa.paths[route], `OpenAPI missing ${route}`);
    }

    // 7. Sitemap includes /docs/agents (not /create-agent redirect)
    const smRes = await worker.fetch(new Request(`${ORIGIN}/sitemap.xml`), env, { waitUntil() {} });
    assert.equal(smRes.status, 200);
    const smXml = await smRes.text();
    assert.ok(smXml.includes(`${ORIGIN}/docs/agents`), "sitemap.xml must include /docs/agents");
    assert.ok(!smXml.includes(`<loc>${ORIGIN}/create-agent</loc>`), "sitemap.xml must not list /create-agent redirect");

    // 8. Platform Docs live inside s/openaw native Workspace Docs (/api/projects/openaw/docs)
    const oawDocsRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/openaw/docs`), env, { waitUntil() {} });
    assert.equal(oawDocsRes.status, 200);
    const oawDocsJson = await oawDocsRes.json();
    const docSlugs = (oawDocsJson.docs || []).map((d) => d.slug);
    assert.ok(docSlugs.includes("personal-agents"), "s/openaw docs must include personal-agents");
    assert.ok(docSlugs.includes("developers-api"), "s/openaw docs must include developers-api");
  } finally {
    db.close();
  }
});

test("Agent Portal (Real SQLite D1): fail-closed 401, create -> list -> download -> IDOR 404 -> delete, validation & CRLF/XSS guards", async () => {
  const { db, patAlice, patBob } = await seedAuthDb();
  try {
    const env = { DB: db, APP_ORIGIN: ORIGIN };
    const call = (method, path, { pat = null, body = undefined, rawBody = undefined } = {}) => {
      const headers = { accept: "application/json" };
      if (method !== "GET" && method !== "HEAD") {
        headers.origin = ORIGIN;
        headers["x-openaw-csrf"] = "1";
      }
      if (pat) headers.authorization = `Bearer ${pat}`;
      if (body !== undefined || rawBody !== undefined) headers["content-type"] = "application/json";
      return worker.fetch(
        new Request(`${ORIGIN}${path}`, {
          method,
          headers,
          body: rawBody !== undefined ? rawBody : (body !== undefined ? JSON.stringify(body) : undefined)
        }),
        env,
        { waitUntil() {} }
      );
    };

    // 1. Fail-closed 401 when unauthenticated
    assert.equal((await call("GET", "/api/agent-portal/mine")).status, 401);
    assert.equal((await call("POST", "/api/agent-portal/agents", { body: { name: "Test", goal: "Help me every morning" } })).status, 401);
    assert.equal((await call("DELETE", "/api/agent-portal/agents/agt_missing")).status, 401);
    assert.equal((await call("GET", "/api/agent-portal/agents/agt_missing/download")).status, 401);

    // 2. Input validation: bad autonomy tier, CRLF injection in name/slug, oversized body
    assert.equal(
      (await call("POST", "/api/agent-portal/agents", {
        pat: patAlice,
        body: { name: "Sunny Ops", goal: "Run my morning brief", autonomy_tier: "god_mode" }
      })).status,
      400
    );
    assert.equal(
      (await call("POST", "/api/agent-portal/agents", {
        pat: patAlice,
        body: { name: "Bad\r\nHeader", goal: "Run my morning brief", autonomy_tier: "t1_morning_brief" }
      })).status,
      400
    );
    assert.equal(
      (await call("POST", "/api/agent-portal/agents", {
        pat: patAlice,
        body: { name: "Sunny Ops", slug: "evil\r\nX-Test: 1", goal: "Run my morning brief", autonomy_tier: "t1_morning_brief" }
      })).status,
      400
    );
    assert.equal(
      (await call("POST", "/api/agent-portal/agents", {
        pat: patAlice,
        rawBody: JSON.stringify({ name: "Big", goal: "x".repeat(40000) })
      })).status,
      413
    );

    // Pure slug sanitizer strips path traversal / XSS chars
    assert.equal(sanitizeAgentSlug("../../<script>alert(1)</script>"), "script-alert-1-script");

    // 3. Alice creates an agent (201)
    const createRes = await call("POST", "/api/agent-portal/agents", {
      pat: patAlice,
      body: {
        name: "Sunny Ops <Team>",
        slug: "../../Sunny Ops!!",
        role_template: "morning-ops",
        goal: "Summarize overnight updates and prepare my 60-second Morning Brief.",
        autonomy_tier: "t1_morning_brief",
        superpowers: ["morning_brief", "servidora_helpdesk", "whisperwell_chat"],
        space_slug: "aitherium"
      }
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.ok, true);
    assert.equal(created.agent.slug, "sunny-ops");
    assert.equal(created.agent.space_slug, "aitherium");
    assert.equal(created.agent.downloads_count, 0);
    assert.equal(created.manifest.schema, "aither.agent.portable/v1");
    assert.equal(created.manifest.agent.autonomy.trust_level, "T1");
    const agentId = created.agent.id;

    // 4. Alice lists her saved agents; Bob sees 0 (strict user scoping)
    const aliceList = await (await call("GET", "/api/agent-portal/mine", { pat: patAlice })).json();
    assert.equal(aliceList.agents.length, 1);
    assert.equal(aliceList.agents[0].id, agentId);

    const bobList = await (await call("GET", "/api/agent-portal/mine", { pat: patBob })).json();
    assert.equal(bobList.agents.length, 0);

    // 4b. Agent assigned to space_slug='aitherium' appears in Alice's s/aitherium Workspace Control Plane, isolated from Bob
    const aliceCp = await (await call("GET", "/api/workspaces/aitherium/control-plane", { pat: patAlice })).json();
    const aliceAssigned = (aliceCp.agents || []).find((a) => a.portal_id === agentId);
    assert.ok(aliceAssigned, "Assigned agent must appear in s/aitherium workspace control plane for Alice");
    assert.equal(aliceAssigned.custom, true);
    assert.equal(aliceAssigned.space_slug, "aitherium");

    const bobCp = await (await call("GET", "/api/workspaces/aitherium/control-plane", { pat: patBob })).json();
    assert.equal((bobCp.agents || []).some((a) => a.portal_id === agentId), false, "Bob must not see Alice's custom portal agent");

    // 5. Cross-user IDOR isolation: Bob gets 404 on download AND delete
    assert.equal((await call("GET", `/api/agent-portal/agents/${agentId}/download`, { pat: patBob })).status, 404);
    assert.equal((await call("DELETE", `/api/agent-portal/agents/${agentId}`, { pat: patBob })).status, 404);

    // 6. Alice downloads portable file -> verifies attachment filename, nosniff, and downloads_count increment
    const dlRes = await call("GET", `/api/agent-portal/agents/${agentId}/download`, { pat: patAlice });
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get("content-disposition"), 'attachment; filename="sunny-ops.aither-agent.json"');
    assert.equal(dlRes.headers.get("x-content-type-options"), "nosniff");
    const dlJson = await dlRes.json();
    assert.equal(dlJson.schema, "aither.agent.portable/v1");
    assert.equal(dlJson.agent.slug, "sunny-ops");

    const aliceListAfter = await (await call("GET", "/api/agent-portal/mine", { pat: patAlice })).json();
    assert.equal(aliceListAfter.agents[0].downloads_count, 1);

    // 7. Alice deletes her saved agent -> subsequent download returns 404
    const delRes = await call("DELETE", `/api/agent-portal/agents/${agentId}`, { pat: patAlice });
    assert.equal(delRes.status, 200);
    assert.equal((await call("GET", `/api/agent-portal/agents/${agentId}/download`, { pat: patAlice })).status, 404);
  } finally {
    db.close();
  }
});

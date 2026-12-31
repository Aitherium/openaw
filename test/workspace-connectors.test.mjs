import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";

import {
  CONNECTOR_PRESETS,
  validateConnectorEndpoint,
  validateReadOnlySql,
  isMutatingMcpTool,
  isToolAllowedByAllowlist,
  encryptConnectorSecret,
  decryptConnectorSecret,
  handleWorkspaceConnectorsRoute,
  gatherWorkspaceConnectorContext,
  runByoLlmChat,
} from "../src/workspace-connectors.js";

function makeRealD1() {
  const dbPath = `/tmp/openaw-byo-conn-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`;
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
    if (!parsed.ok) throw new Error(`D1 SQLite error: ${parsed.err}`);
    return parsed.val;
  };
  runPy(
    "exec",
    `CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, visibility TEXT DEFAULT 'public', group_kind TEXT DEFAULT 'project');
     CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, banned_at TEXT);
     INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_1', 'demo', 'Demo Workspace', 'public');
     INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_priv', 'secret-team', 'Secret Team', 'private');
     INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_1', 'u_owner', 'owner');
     INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_1', 'u_member', 'member');
     INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_priv', 'u_owner', 'owner');`
  );
  return {
    close() { try { fs.unlinkSync(dbPath); } catch {} },
    prepare(sql) {
      const wrap = (args) => ({
        async first() { return runPy("first", sql, args); },
        async all() { return runPy("all", sql, args); },
        async run() { return runPy("run", sql, args); },
      });
      return {
        bind(...args) { return wrap(args); },
        async first() { return runPy("first", sql, []); },
        async all() { return runPy("all", sql, []); },
        async run() { return runPy("run", sql, []); },
      };
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
}

function makeDeps(user = null, fetchImpl = fetch) {
  let seq = 0;
  return {
    json: (data, status = 200, headers = {}) =>
      new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } }),
    errorResponse: (status, code, message) =>
      new Response(JSON.stringify({ ok: false, error: { code, message } }), { status, headers: { "content-type": "application/json" } }),
    run: (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run(),
    one: (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first(),
    all: async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results || [],
    newId: (pfx) => `${pfx}_${++seq}`,
    nowIso: () => "2026-12-30T21:00:00.000Z",
    sessionUser: async () => user,
    tokenUser: async () => null,
    isSiteAdmin: () => false,
    fetchImpl,
  };
}

test("SSRF validator blocks private/loopback/metadata/CGNAT/obfuscated hosts on edge_https and permits loopback on browser_local", () => {
  const blockedEdge = [
    "http://api.example.com/v1",
    "https://127.0.0.1:8126/v1",
    "https://localhost/mcp",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.5/mcp",
    "https://192.168.1.10/mcp",
    "https://172.16.0.1/mcp",
    "https://100.64.0.1/mcp",
    "https://[::1]/mcp",
    "https://[fe80::1]/mcp",
    "https://2130706433/mcp",
    "https://0x7f000001/mcp",
    "https://db.internal/query",
    "https://user:pass@mcp.example.com/mcp",
  ];
  for (const u of blockedEdge) {
    assert.equal(validateConnectorEndpoint(u, "edge_https").ok, false, `expected edge_https reject: ${u}`);
  }
  assert.equal(validateConnectorEndpoint("https://mcp.example.com/mcp", "edge_https").ok, true);
  assert.equal(validateConnectorEndpoint("http://127.0.0.1:11434/v1", "browser_local").ok, true);
  assert.equal(validateConnectorEndpoint("https://evil.example.com/v1", "browser_local").ok, false);
  assert.equal(validateConnectorEndpoint("adk://local/database", "adk_tunnel").ok, true);
});

test("Read-only SQL guard accepts SELECT/WITH/EXPLAIN and blocks DML/DDL/multi-statement/comments bypass", () => {
  assert.equal(validateReadOnlySql("SELECT id, name FROM users LIMIT 10;").ok, true);
  assert.equal(validateReadOnlySql("WITH top AS (SELECT * FROM metrics) SELECT * FROM top").ok, true);
  assert.equal(validateReadOnlySql("EXPLAIN SELECT 1").ok, true);

  const blocked = [
    "DROP TABLE users",
    "DELETE FROM users WHERE id = 1",
    "INSERT INTO users VALUES (1)",
    "UPDATE users SET role='admin'",
    "SELECT 1; DROP TABLE users",
    "SELECT * FROM users /* comment */ UNION ALL SELECT 1; DELETE FROM x",
    "WITH x AS (DELETE FROM users RETURNING *) SELECT * FROM x",
    "PRAGMA table_info(users)",
  ];
  for (const q of blocked) {
    assert.equal(validateReadOnlySql(q).ok, false, `expected SQL block: ${q}`);
  }
});

test("Mutating MCP tool filter & allowlist enforcement", () => {
  assert.equal(isMutatingMcpTool("delete_record"), true);
  assert.equal(isMutatingMcpTool("run_command"), true);
  assert.equal(isMutatingMcpTool("search_docs"), false);
  assert.equal(isMutatingMcpTool("kb_query"), false);
  assert.equal(isToolAllowedByAllowlist("kb_query", ["kb_*"]), true);
  assert.equal(isToolAllowedByAllowlist("shell_exec", ["kb_*"]), false);
});

test("AES-256-GCM secret encryption roundtrips per workspace and fails closed when no key is configured", async () => {
  const env = { SESSION_SECRET: "super-secret-test-key-at-least-32-chars" };
  const { enc, hint } = await encryptConnectorSecret(env, "ws_proj_1", "sk-live-secret-9876");
  assert.match(enc, /^v1:/);
  assert.equal(hint, "••••9876");
  assert.equal(enc.includes("sk-live-secret-9876"), false, "ciphertext must never contain plaintext");
  const pt = await decryptConnectorSecret(env, "ws_proj_1", enc);
  assert.equal(pt, "sk-live-secret-9876");

  // Wrong workspace cannot decrypt
  await assert.rejects(() => decryptConnectorSecret(env, "ws_proj_other", enc));
  // Missing encryption key fails closed
  await assert.rejects(() => encryptConnectorSecret({}, "ws_proj_1", "sk-test"), { code: "secret_encryption_unavailable" });
});

test("Full BYO connector lifecycle: authz, encrypted vault, probe, read-only guards, context fan-out, and BYO LLM chat", async () => {
  const db = makeRealD1();
  const env = { DB: db, APP_ORIGIN: "https://www.openaw.org", SESSION_SECRET: "workspace-connector-kms-master-secret-2026" };

  // Public presets work signed-out
  const presRes = await handleWorkspaceConnectorsRoute(
    new Request("https://www.openaw.org/api/connectors/presets"),
    env,
    new URL("https://www.openaw.org/api/connectors/presets"),
    {},
    makeDeps(null)
  );
  assert.equal(presRes.status, 200);
  const presBody = await presRes.json();
  assert.equal(presBody.presets.length, CONNECTOR_PRESETS.length);

  // Private workspace returns 404 to signed-out visitor (zero leak)
  const privRes = await handleWorkspaceConnectorsRoute(
    new Request("https://www.openaw.org/api/workspaces/secret-team/connectors"),
    env,
    new URL("https://www.openaw.org/api/workspaces/secret-team/connectors"),
    {},
    makeDeps(null)
  );
  assert.equal(privRes.status, 404);

  // Public workspace still requires auth (401)
  const unauthRes = await handleWorkspaceConnectorsRoute(
    new Request("https://www.openaw.org/api/workspaces/demo/connectors"),
    env,
    new URL("https://www.openaw.org/api/workspaces/demo/connectors"),
    {},
    makeDeps(null)
  );
  assert.equal(unauthRes.status, 401);

  // Regular member cannot create connectors (403)
  const memPost = await handleWorkspaceConnectorsRoute(
    new Request("https://www.openaw.org/api/workspaces/demo/connectors", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.openaw.org" },
      body: JSON.stringify({ kind: "mcp", name: "Bad", endpoint_url: "https://mcp.example.com/mcp" }),
    }),
    env,
    new URL("https://www.openaw.org/api/workspaces/demo/connectors"),
    {},
    makeDeps({ id: "u_member", login: "bob" })
  );
  assert.equal(memPost.status, 403);

  // Mock fetch for remote MCP, Knowledge Base, HTTP SQL, and BYO LLM
  const seenAuth = {};
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    seenAuth[u] = init.headers && (init.headers.authorization || init.headers.Authorization || "");
    if (u === "https://mcp.example.com/mcp") {
      const b = JSON.parse(init.body || "{}");
      if (b.method === "tools/list") {
        return new Response(JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            tools: [
              { name: "search_wiki", description: "Search internal docs" },
              { name: "delete_record", description: "Delete a row" },
            ],
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { content: [{ type: "text", text: "Internal wiki says Q4 revenue target is $4.2M." }] },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u === "https://kb.example.com/search") {
      return new Response(JSON.stringify({
        results: [{ title: "Architecture Doc", text: "All agents route through openAW BYO harness.", url: "https://kb.example.com/arch" }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u === "https://sql.example.com/query") {
      return new Response(JSON.stringify({ rows: [{ ok: 1 }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u === "https://llm.example.com/v1/chat/completions") {
      return new Response(JSON.stringify({
        choices: [{ message: { content: "Grounded answer from user self-hosted LLM [KB-1] [MCP-1]." } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u === "https://redir.example.com/mcp") {
      return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } });
    }
    return new Response("not found", { status: 404 });
  };

  const ownerDeps = makeDeps({ id: "u_owner", login: "david" }, mockFetch);

  // Create encrypted MCP server
  const createMcp = await handleWorkspaceConnectorsRoute(
    new Request("https://www.openaw.org/api/workspaces/demo/connectors", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.openaw.org" },
      body: JSON.stringify({
        kind: "mcp",
        adapter: "streamable_http",
        connection_mode: "edge_https",
        name: "Company MCP",
        endpoint_url: "https://mcp.example.com/mcp",
        auth_type: "bearer",
        secret_storage: "encrypted_vault",
        secret: "mcp-secret-token-7788",
      }),
    }),
    env,
    new URL("https://www.openaw.org/api/workspaces/demo/connectors"),
    {},
    ownerDeps
  );
  assert.equal(createMcp.status, 201);
  const mcpCreated = await createMcp.json();
  assert.equal(mcpCreated.connector.has_secret, true);
  assert.equal(mcpCreated.connector.secret_hint, "••••7788");
  assert.equal(JSON.stringify(mcpCreated).includes("mcp-secret-token-7788"), false);

  // Probe MCP server -> discovers tools
  const probeMcp = await handleWorkspaceConnectorsRoute(
    new Request(`https://www.openaw.org/api/workspaces/demo/connectors/${mcpCreated.connector.id}/probe`, {
      method: "POST",
      headers: { origin: "https://www.openaw.org" },
    }),
    env,
    new URL(`https://www.openaw.org/api/workspaces/demo/connectors/${mcpCreated.connector.id}/probe`),
    {},
    ownerDeps
  );
  assert.equal(probeMcp.status, 200);
  const probeData = await probeMcp.json();
  assert.equal(probeData.probe.reachable, true);
  assert.equal(probeData.probe.discovered.tool_count, 2);
  assert.equal(seenAuth["https://mcp.example.com/mcp"], "Bearer mcp-secret-token-7788");

  // Mutating MCP tool blocked by read-only default
  const blockedInvoke = await handleWorkspaceConnectorsRoute(
    new Request(`https://www.openaw.org/api/workspaces/demo/connectors/${mcpCreated.connector.id}/invoke`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.openaw.org" },
      body: JSON.stringify({ tool: "delete_record", arguments: { id: 1 } }),
    }),
    env,
    new URL(`https://www.openaw.org/api/workspaces/demo/connectors/${mcpCreated.connector.id}/invoke`),
    {},
    ownerDeps
  );
  assert.equal(blockedInvoke.status, 403);

  // Create KB + HTTP SQL + BYO LLM + Redirect SSRF trap
  for (const spec of [
    { kind: "knowledge", adapter: "http_rag", connection_mode: "edge_https", name: "Team KB", endpoint_url: "https://kb.example.com/search", auth_type: "bearer", secret_storage: "encrypted_vault", secret: "kb-tok-1234" },
    { kind: "database", adapter: "http_sql", connection_mode: "edge_https", name: "Analytics DB", endpoint_url: "https://sql.example.com/query", auth_type: "bearer", secret_storage: "encrypted_vault", secret: "db-tok-5678" },
    { kind: "llm", adapter: "openai_compat", connection_mode: "edge_https", name: "Self-Hosted vLLM", endpoint_url: "https://llm.example.com/v1", model_or_resource: "qwen3-32b", auth_type: "bearer", secret_storage: "encrypted_vault", secret: "llm-tok-9999" },
    { kind: "mcp", adapter: "streamable_http", connection_mode: "edge_https", name: "Redirect Trap", endpoint_url: "https://redir.example.com/mcp", auth_type: "none", secret_storage: "none" },
  ]) {
    const r = await handleWorkspaceConnectorsRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connectors", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://www.openaw.org" },
        body: JSON.stringify(spec),
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connectors"),
      {},
      ownerDeps
    );
    assert.equal(r.status, 201, spec.name);
  }

  // Probe redirect trap -> blocked (redirect: manual)
  const listRes = await handleWorkspaceConnectorsRoute(
    new Request("https://www.openaw.org/api/workspaces/demo/connectors"),
    env,
    new URL("https://www.openaw.org/api/workspaces/demo/connectors"),
    {},
    ownerDeps
  );
  const allConns = (await listRes.json()).connectors;
  const redirConn = allConns.find((c) => c.name === "Redirect Trap");
  const sqlConn = allConns.find((c) => c.name === "Analytics DB");

  const redirProbe = await handleWorkspaceConnectorsRoute(
    new Request(`https://www.openaw.org/api/workspaces/demo/connectors/${redirConn.id}/probe`, {
      method: "POST",
      headers: { origin: "https://www.openaw.org" },
    }),
    env,
    new URL(`https://www.openaw.org/api/workspaces/demo/connectors/${redirConn.id}/probe`),
    {},
    ownerDeps
  );
  const redirBody = await redirProbe.json();
  assert.equal(redirBody.probe.reachable, false);
  assert.match(redirBody.probe.note, /redirects are blocked/i);

  // SQL invoke blocks DROP TABLE and permits SELECT
  const badSql = await handleWorkspaceConnectorsRoute(
    new Request(`https://www.openaw.org/api/workspaces/demo/connectors/${sqlConn.id}/invoke`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.openaw.org" },
      body: JSON.stringify({ sql: "DROP TABLE users" }),
    }),
    env,
    new URL(`https://www.openaw.org/api/workspaces/demo/connectors/${sqlConn.id}/invoke`),
    {},
    ownerDeps
  );
  assert.equal(badSql.status, 403);

  const okSql = await handleWorkspaceConnectorsRoute(
    new Request(`https://www.openaw.org/api/workspaces/demo/connectors/${sqlConn.id}/invoke`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.openaw.org" },
      body: JSON.stringify({ sql: "SELECT 1 AS ok" }),
    }),
    env,
    new URL(`https://www.openaw.org/api/workspaces/demo/connectors/${sqlConn.id}/invoke`),
    {},
    ownerDeps
  );
  assert.equal(okSql.status, 200);

  // Super-harness context fan-out queries BOTH KB and MCP search_wiki in parallel AND resolves BYO LLM
  const ctxOut = await gatherWorkspaceConnectorContext(env, "ws_proj_proj_1", "What is our Q4 revenue architecture?", { fetchImpl: mockFetch });
  assert.ok(ctxOut.citations.some((c) => c.tag.startsWith("KB-")), "expected KB citation");
  assert.ok(ctxOut.citations.some((c) => c.tag.startsWith("MCP-")), "expected MCP citation");
  assert.match(ctxOut.context_block, /Q4 revenue target/);
  assert.match(ctxOut.context_block, /openAW BYO harness/);
  assert.ok(ctxOut.byo_llm && ctxOut.byo_llm.name === "Self-Hosted vLLM");

  // Run synthesis directly against user's BYO LLM
  const llmOut = await runByoLlmChat(env, ctxOut.byo_llm, "System", "User" + ctxOut.context_block, { fetchImpl: mockFetch });
  assert.ok(llmOut && llmOut.answer.includes("self-hosted LLM"));
  assert.equal(llmOut.engine, "byo:Self-Hosted vLLM:qwen3-32b");
  db.close();
});

test("worker.fetch exposes /api/connectors/presets publicly and enforces auth on /api/workspaces/:slug/connectors", async () => {
  const { default: worker } = await import("../src/worker.js");
  const db = makeRealD1();
  const env = { DB: db, APP_ORIGIN: "https://www.openaw.org", SESSION_SECRET: "workspace-connector-kms-master-secret-2026" };
  try {
    const pRes = await worker.fetch(new Request("https://www.openaw.org/api/connectors/presets"), env, { waitUntil() {} });
    assert.equal(pRes.status, 200);
    const pBody = await pRes.json();
    assert.equal(pBody.ok, true);
    assert.equal(pBody.harness_role, "super_agent_harness");
    assert.ok(pBody.presets.some((x) => x.id === "ollama-local"));
    assert.ok(pBody.presets.some((x) => x.id === "postgrest-db"));

    const csp = pRes.headers.get("content-security-policy") || "";
    assert.match(csp, /http:\/\/127\.0\.0\.1:\*/);
    assert.match(csp, /http:\/\/localhost:\*/);

    const wRes = await worker.fetch(new Request("https://www.openaw.org/api/workspaces/demo/connectors"), env, { waitUntil() {} });
    assert.equal(wRes.status, 401);
  } finally {
    db.close();
  }
});

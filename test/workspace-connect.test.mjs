import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

import worker from "../src/worker.js";
import {
  buildWorkspaceConnectBundle,
  classifyConnectTool,
  handleWorkspaceConnectRoute,
  normalizeConnectSlug,
} from "../src/workspace-connect.js";

const APP_ROOT = path.resolve(import.meta.dirname, "..");

function makeRealD1() {
  const dbPath = `/tmp/openaw-ws-connect-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`;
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
     INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_demo', 'demo', 'Demo Team', 'public');
     INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_priv', 'stealth', 'Stealth Ops', 'private');
     INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_demo', 'u_owner', 'owner');
     INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_demo', 'u_member', 'member');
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

function makeDeps(user = null) {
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
    nowIso: () => "2026-12-30T22:00:00.000Z",
    sessionUser: async () => user,
    tokenUser: async () => null,
    isSiteAdmin: () => false,
    fetchImpl: fetch,
  };
}

test("Workspace connect bundle builds scoped routed MCP URL, 6 harness commands, .mcp.json & a30.link pair URL", () => {
  assert.equal(normalizeConnectSlug("w/Demo-Team"), "demo-team");
  assert.equal(normalizeConnectSlug("../bad"), null);

  const b = buildWorkspaceConnectBundle("demo", { GATEWAY_ORIGIN: "https://mcp.aitherium.com" });
  assert.equal(b.mcp_url, "https://mcp.aitherium.com/w/demo/mcp");
  assert.equal(b.routed_mode, true);
  assert.deepEqual(b.meta_tools, ["aither_find_tools", "aither_call", "aither_status"]);
  assert.equal(b.max_schema_cap, 8);
  assert.equal(b.max_read_hops, 4);
  assert.equal(b.device_pair_url, "https://a30.link/pair?workspace=demo");
  assert.equal(b.harnesses.length, 6);
  assert.equal(b.harnesses[0].config_path, "~/.gemini/antigravity/mcp_config.json");
  assert.equal(b.commands.stack, "adk connect w/demo --stack");
  assert.ok(b.aither_stack, "expected aither_stack manifest");
  assert.equal(b.aither_stack.command, "adk connect w/demo --stack");
  assert.equal(
    b.aither_stack.install_command,
    "curl -fsSL https://a30.sh/install -o aither-install.sh && sh aither-install.sh"
  );
  assert.equal(b.aither_stack.store_path, "~/.aither/stack_bindings.json");
  assert.equal(b.aither_stack.routed_mode, true);
  assert.equal(b.aither_stack.zero_secrets_on_disk, true);
  assert.deepEqual(
    b.aither_stack.components.map((c) => c.id),
    ["awdk", "awsh", "awnode", "awdaemons"]
  );
  assert.equal(b.aither_stack.daemons.length, 6);
  for (const h of ["antigravity", "claude", "codex", "cursor", "windsurf", "hermes"]) {
    assert.ok(b.commands[h], `missing command for ${h}`);
  }
  assert.equal(b.mcp_json_snippet.mcpServers["aitherium-w-demo"].url, "https://mcp.aitherium.com/w/demo/mcp");

  assert.equal(classifyConnectTool("crm_pipeline_summary").access, "read");
  assert.equal(classifyConnectTool("crm_lead_upsert").access, "write");
  assert.equal(classifyConnectTool("unknown_tool_xyz").access, "write");
});

test("GET /api/workspaces/openaw/connect/info works publicly, private workspaces return 404, and mutations fail closed", async () => {
  const db = makeRealD1();
  const env = { DB: db, APP_ORIGIN: "https://www.openaw.org", SESSION_SECRET: "openaw-connect-test-secret-key-32-chars" };
  try {
    // Public built-in openaw default works via worker.fetch without a projects row
    const liveRes = await worker.fetch(new Request("https://www.openaw.org/api/workspaces/openaw/connect/info"), env, {});
    assert.equal(liveRes.status, 200);
    const liveData = await liveRes.json();
    assert.equal(liveData.ok, true);
    assert.equal(liveData.workspace, "openaw");
    assert.equal(liveData.mcp_url, "https://mcp.aitherium.com/w/openaw/mcp");
    assert.equal(liveData.harnesses.length, 6);
    assert.equal(liveData.device_pair_url, "https://a30.link/pair?workspace=openaw");
    assert.equal(liveData.aither_stack.command, "adk connect w/openaw --stack");
    assert.equal(liveData.aither_stack.zero_secrets_on_disk, true);
    assert.deepEqual(
      liveData.aither_stack.components.map((c) => c.id),
      ["awdk", "awsh", "awnode", "awdaemons"]
    );

    // Private workspace returns 404 to signed-out visitor (zero existence leak)
    const privRes = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/stealth/connect/info"),
      env,
      new URL("https://www.openaw.org/api/workspaces/stealth/connect/info"),
      {},
      makeDeps(null)
    );
    assert.equal(privRes.status, 404);

    // Unauthenticated POST fails closed (401)
    const unauthPost = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connect/mcp", {
        method: "POST",
        headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
        body: JSON.stringify({ name: "Linear", transport: "http", url: "https://mcp.linear.app/mcp" }),
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connect/mcp"),
      {},
      makeDeps(null)
    );
    assert.equal(unauthPost.status, 401);

    // Non-owner member cannot add connectors on team workspace (403)
    const memPost = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connect/mcp", {
        method: "POST",
        headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
        body: JSON.stringify({ name: "Linear", transport: "http", url: "https://mcp.linear.app/mcp" }),
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connect/mcp"),
      {},
      makeDeps({ id: "u_member", login: "bob" })
    );
    assert.equal(memPost.status, 403);
  } finally {
    db.close();
  }
});

test("POST /connect/mcp enforces SSRF blocks, parses mcp.json for awnode without shell exec, encrypts secrets with zero echo, and supports DELETE", async () => {
  const db = makeRealD1();
  const env = { DB: db, APP_ORIGIN: "https://www.openaw.org", SESSION_SECRET: "openaw-connect-test-secret-key-32-chars" };
  const ownerDeps = makeDeps({ id: "u_owner", login: "alice" });
  try {
    // 1. SSRF blocks loopback, RFC1918, metadata, CGNAT, IPv6, obfuscated IPs, embedded creds
    const blockedUrls = [
      "http://mcp.linear.app/mcp",
      "https://127.0.0.1:8182/mcp",
      "https://localhost/mcp",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.12/mcp",
      "https://172.16.0.5/mcp",
      "https://192.168.1.19/mcp",
      "https://100.64.0.1/mcp",
      "https://[::1]/mcp",
      "https://2130706433/mcp",
      "https://user:pass@mcp.example.com/mcp",
    ];
    for (const badUrl of blockedUrls) {
      const r = await handleWorkspaceConnectRoute(
        new Request("https://www.openaw.org/api/workspaces/demo/connect/mcp", {
          method: "POST",
          headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
          body: JSON.stringify({ name: "Evil", transport: "http", url: badUrl }),
        }),
        env,
        new URL("https://www.openaw.org/api/workspaces/demo/connect/mcp"),
        {},
        ownerDeps
      );
      assert.equal(r.status, 400, `Expected SSRF block 400 for ${badUrl}`);
    }

    // 2. Register valid remote HTTPS MCP with secret -> encrypted in D1, NEVER echoed in response!
    const rawSecret = "sk_live_NEVER_ECHO_THIS_9999";
    const remoteRes = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connect/mcp", {
        method: "POST",
        headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
        body: JSON.stringify({
          name: "Linear Prod",
          transport: "http",
          url: "https://mcp.linear.app/mcp",
          auth_mode: "aither_secrets",
          secret: rawSecret,
          tools: ["linear_list_issues", "linear_create_issue"],
        }),
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connect/mcp"),
      {},
      ownerDeps
    );
    assert.equal(remoteRes.status, 201);
    const remoteText = await remoteRes.text();
    assert.equal(remoteText.includes(rawSecret), false, "Raw secret MUST NEVER appear in POST response");
    const remoteData = JSON.parse(remoteText);
    assert.equal(remoteData.mcp.has_secret, true);
    assert.equal(remoteData.mcp.secret_hint, "••••9999");
    assert.equal(remoteData.mcp.read_tools_count, 1);
    assert.equal(remoteData.mcp.write_tools_count, 1);

    // 3. Import local mcp.json stdio config -> awrun+awwall confinement, env_keys only, zero secret values!
    const stdioSecret = "ghp_SUPER_SECRET_TOKEN_XYZ";
    const localRes = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connect/mcp", {
        method: "POST",
        headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
        body: JSON.stringify({
          mcp_json: JSON.stringify({
            mcpServers: {
              "github-local": {
                command: "npx",
                args: ["-y", "@modelcontextprotocol/server-github"],
                env: { GITHUB_TOKEN: stdioSecret, ORG: "Aitherium" },
                tools: ["github_search_repos", "github_merge_pr"],
              },
            },
          }),
        }),
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connect/mcp"),
      {},
      ownerDeps
    );
    assert.equal(localRes.status, 201);
    const localText = await localRes.text();
    assert.equal(localText.includes(stdioSecret), false, "Raw stdio env secret MUST NEVER be persisted or echoed");
    const localData = JSON.parse(localText);
    assert.equal(localData.mcp.transport, "stdio");
    assert.equal(localData.mcp.confinement.runner, "awrun");
    assert.equal(localData.mcp.confinement.firewall, "awwall");
    assert.equal(localData.mcp.confinement.delegated_to, "awnode");
    assert.equal(localData.mcp.confinement.arbitrary_shell_exec, false);
    assert.deepEqual(localData.mcp.env_keys, ["GITHUB_TOKEN", "ORG"]);
    assert.equal(localData.mcp.read_tools_count, 1);
    assert.equal(localData.mcp.write_tools_count, 1);

    // 4. Info lists both MCPs cleanly with zero secret leaks
    const infoRes = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connect/info"),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connect/info"),
      {},
      ownerDeps
    );
    const infoText = await infoRes.text();
    assert.equal(infoText.includes(rawSecret), false);
    assert.equal(infoText.includes(stdioSecret), false);
    const infoData = JSON.parse(infoText);
    assert.equal(infoData.connected_mcps.length, 2);

    // 5. DELETE removes connector cleanly
    const delRes = await handleWorkspaceConnectRoute(
      new Request(`https://www.openaw.org/api/workspaces/demo/connect/mcp/${remoteData.mcp.id}`, {
        method: "DELETE",
        headers: { origin: "https://www.openaw.org" },
      }),
      env,
      new URL(`https://www.openaw.org/api/workspaces/demo/connect/mcp/${remoteData.mcp.id}`),
      {},
      ownerDeps
    );
    assert.equal(delRes.status, 200);
    assert.equal((await delRes.json()).removed, true);
  } finally {
    db.close();
  }
});

test("POST /connect/agent enforces SSRF, tight capability namespaces (no wildcard *), <= 4 hop cap, and DELETE", async () => {
  const db = makeRealD1();
  const env = { DB: db, APP_ORIGIN: "https://www.openaw.org", SESSION_SECRET: "openaw-connect-test-secret-key-32-chars" };
  const ownerDeps = makeDeps({ id: "u_owner", login: "alice" });
  try {
    // SSRF block on A2A card URL
    const badA2a = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connect/agent", {
        method: "POST",
        headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
        body: JSON.stringify({ name: "BadBot", protocol: "a2a", agent_card_url: "https://169.254.169.254/.well-known/agent.json" }),
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connect/agent"),
      {},
      ownerDeps
    );
    assert.equal(badA2a.status, 400);

    // Valid A2A agent: strips wildcard '*' and clamps max_read_hops=99 -> 4
    const okA2a = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connect/agent", {
        method: "POST",
        headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
        body: JSON.stringify({
          name: "Partner Research Agent",
          protocol: "a2a",
          agent_card_url: "https://agent.example.com/.well-known/agent.json",
          allowed_namespaces: ["*", "research.*", "docs.*"],
          max_read_hops: 99,
        }),
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connect/agent"),
      {},
      ownerDeps
    );
    assert.equal(okA2a.status, 201);
    const ag = (await okA2a.json()).agent;
    assert.equal(ag.protocol, "a2a");
    assert.deepEqual(ag.allowed_namespaces, ["research.*", "docs.*"]);
    assert.equal(ag.max_read_hops, 4);
    assert.equal(ag.write_gated, true);

    // Valid ACP agent delegated to awnode
    const okAcp = await handleWorkspaceConnectRoute(
      new Request("https://www.openaw.org/api/workspaces/demo/connect/agent", {
        method: "POST",
        headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
        body: JSON.stringify({ name: "Claude ACP", protocol: "acp", command: "claude-agent-acp", max_read_hops: 2 }),
      }),
      env,
      new URL("https://www.openaw.org/api/workspaces/demo/connect/agent"),
      {},
      ownerDeps
    );
    assert.equal(okAcp.status, 201);
    const acp = (await okAcp.json()).agent;
    assert.equal(acp.protocol, "acp");
    assert.equal(acp.max_read_hops, 2);

    // DELETE agent
    const delRes = await handleWorkspaceConnectRoute(
      new Request(`https://www.openaw.org/api/workspaces/demo/connect/agent/${ag.id}`, {
        method: "DELETE",
        headers: { origin: "https://www.openaw.org" },
      }),
      env,
      new URL(`https://www.openaw.org/api/workspaces/demo/connect/agent/${ag.id}`),
      {},
      ownerDeps
    );
    assert.equal(delRes.status, 200);
    assert.equal((await delRes.json()).removed, true);
  } finally {
    db.close();
  }
});

test("workspace-3pane.js exposes DarkGlass + Connect button & 4-tab modal with zero emojis, zero forbidden teal, and zero WorkOS", () => {
  const uiJs = fs.readFileSync(path.join(APP_ROOT, "public/workspace-3pane.js"), "utf8");
  const modJs = fs.readFileSync(path.join(APP_ROOT, "src/workspace-connect.js"), "utf8");

  assert.ok(uiJs.includes('id="oaw3ConnectBtn"'), "Missing + Connect button in workspace top bar");
  assert.ok(uiJs.includes('id="oaw3DockConnectBtn"'), "Missing + Connect button in right workspace pane header");
  assert.ok(uiJs.includes("function openConnectModal"), "Missing openConnectModal function");
  assert.ok(uiJs.includes('id = "oaw3ConnectModal"'), "Missing #oaw3ConnectModal container");
  assert.ok(uiJs.includes('1. Choose'), "Connect wizard must include Step 1: Choose");
  assert.ok(uiJs.includes('2. Connect'), "Connect wizard must include Step 2: Connect");
  assert.ok(uiJs.includes('3. Done'), "Connect wizard must include Step 3: Done");
  assert.ok(uiJs.includes('A Coding Agent'), "Connect wizard must offer A Coding Agent");
  assert.ok(uiJs.includes('An MCP Server'), "Connect wizard must offer An MCP Server");
  assert.ok(uiJs.includes('An External Agent (A2A)'), "Connect wizard must offer An External Agent (A2A)");
  assert.ok(uiJs.includes("/connect/info"), "Modal must load /api/workspaces/:slug/connect/info");
  assert.ok(uiJs.includes("/connect/mcp"), "Modal must post to /connect/mcp");
  assert.ok(uiJs.includes("/connect/agent"), "Modal must post to /connect/agent");

  const FORBIDDEN_TEAL_RE = /#(?:4FD8DC|5EC9CC|0B7A83|A8FAFF|00E5FF|22D3EE|2DD4BF)\b/i;
  const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/u;
  assert.equal(FORBIDDEN_TEAL_RE.test(modJs), false, "Forbidden teal hex in workspace-connect.js");
  assert.equal(EMOJI_RE.test(modJs), false, "Emoji found in workspace-connect.js");
  assert.equal(/\bWorkOS\b/i.test(modJs), false, "Forbidden WorkOS copy in workspace-connect.js");
  assert.equal(modJs.includes("\r\n"), false, "CRLF line ending in workspace-connect.js");

  // Check our new modal block specifically for zero emojis & zero forbidden teal
  const modalSlice = uiJs.slice(uiJs.indexOf("function openConnectModal("));
  assert.equal(FORBIDDEN_TEAL_RE.test(modalSlice), false, "Forbidden teal hex in openConnectModal");
  assert.equal(EMOJI_RE.test(modalSlice), false, "Emoji found in openConnectModal");
  assert.equal(/\bWorkOS\b/i.test(modalSlice), false, "WorkOS copy found in openConnectModal");

  // Headline BYOA pillar present across Monitor 1, Monitor 2 Overview/Workspaces, and Plugins Hero
  const wbJs = fs.readFileSync(path.join(APP_ROOT, "public/workbench.js"), "utf8");
  const hubJs = fs.readFileSync(path.join(APP_ROOT, "public/workspace-hub.js"), "utf8");
  assert.ok(uiJs.includes("+ Connect Your Own Agent"), "Monitor 1 capsule missing + Connect Your Own Agent pillar");
  assert.ok(uiJs.includes("Connect Your Own Agent · w/"), "Connect wizard missing Connect Your Own Agent header");
  assert.ok(wbJs.includes("wb-byoa-pillar"), "Monitor 2 New Tab missing Connect Your Own Agent pillar card");
  assert.ok(wbJs.includes('data-wact="connect-agent"'), "Monitor 2 Workspaces cards missing + Agent action");
  assert.ok(hubJs.includes("Connect Your Own Agent"), "Monitor 2 Plugins hero missing Connect Your Own Agent headline");
});

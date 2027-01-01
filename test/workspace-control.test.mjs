import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { handleAppStoreRoute } from "../src/app-store.js";
import { handleWorkspaceControlRoute, validateSecureMcpUrl } from "../src/workspace-control.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, "..");

const PY_BRIDGE = `
import sys, json, sqlite3
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
conn.execute("PRAGMA foreign_keys = ON")
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req = json.loads(line)
    op = req.get("op")
    try:
        if op == "exec":
            conn.executescript(req["sql"])
            out = {"ok": True}
        elif op == "query":
            cur = conn.execute(req["sql"], req.get("args", []))
            mode = req.get("mode")
            if mode == "first":
                row = cur.fetchone()
                out = {"ok": True, "result": dict(row) if row else None}
            elif mode == "all":
                rows = [dict(r) for r in cur.fetchall()]
                out = {"ok": True, "results": rows}
            else:
                conn.commit()
                out = {"ok": True, "changes": cur.rowcount}
        elif op == "batch":
            results = []
            for item in req["stmts"]:
                cur = conn.execute(item["sql"], item.get("args", []))
                results.append({"changes": cur.rowcount})
            conn.commit()
            out = {"ok": True, "results": results}
        else:
            out = {"ok": False, "error": "unknown op"}
    except Exception as e:
        out = {"ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function createSqliteD1() {
  const proc = spawn("python3", ["-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const pending = [];
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const job = pending.shift();
      if (job) job.resolve(JSON.parse(line));
    }
  });
  const call = (payload) =>
    new Promise((resolveFn, rejectFn) => {
      pending.push({
        resolve: (res) => (res.ok ? resolveFn(res) : rejectFn(new Error(res.error || "sqlite error"))),
      });
      proc.stdin.write(JSON.stringify(payload) + "\n");
    });

  return {
    exec: (sql) => call({ op: "exec", sql }),
    prepare(sql) {
      let args = [];
      const stmt = {
        _sql: sql,
        _args: () => args,
        bind(...a) { args = a; return stmt; },
        async run() {
          const r = await call({ op: "query", mode: "run", sql, args });
          return { success: true, meta: { changes: r.changes || 0 } };
        },
        async first() {
          const r = await call({ op: "query", mode: "first", sql, args });
          return r.result ?? null;
        },
        async all() {
          const r = await call({ op: "query", mode: "all", sql, args });
          return { results: r.results || [] };
        },
      };
      return stmt;
    },
    async batch(stmts) {
      const r = await call({ op: "batch", stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() })) });
      return r.results || [];
    },
    close() {
      try { proc.stdin.end(); proc.kill(); } catch {}
    },
  };
}

function makeDeps(user) {
  let seq = 1;
  return {
    json: (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }),
    errorResponse: (status, code, message) =>
      new Response(JSON.stringify({ ok: false, error: { code, message } }), { status, headers: { "content-type": "application/json" } }),
    run: async (env, sql, ...b) => env.DB.prepare(sql).bind(...b).run(),
    one: async (env, sql, ...b) => env.DB.prepare(sql).bind(...b).first(),
    all: async (env, sql, ...b) => ((await env.DB.prepare(sql).bind(...b).all()).results || []),
    sessionUser: async () => user,
    tokenUser: async () => null,
    rateLimit: async () => {},
    newId: (p) => `${p}_${seq++}`,
    nowIso: () => "2026-12-27T12:35:00.000Z",
    isSiteAdmin: (u) => Boolean(u && u.login === "david"),
  };
}

test("Workspace Control Plane (Real SQLite D1): install app -> activate agent -> give app & file -> run agent -> secure MCP guard", async (t) => {
  const DB = createSqliteD1();
  t.after(() => DB.close());
  await DB.exec(`
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE memberships (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      banned_at TEXT,
      PRIMARY KEY (project_id, user_id)
    );
    CREATE TABLE api_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      scopes TEXT NOT NULL DEFAULT 'read,write',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      last_used_at TEXT,
      expires_at TEXT,
      revoked_at TEXT
    );
    CREATE TABLE discord_installs (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      openaw_space TEXT NOT NULL DEFAULT '',
      agents_json TEXT NOT NULL DEFAULT '[]',
      inference_mode TEXT NOT NULL DEFAULT 'sovereign',
      status TEXT NOT NULL DEFAULT 'active',
      owner_user_id TEXT,
      owner_login TEXT,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    INSERT INTO projects (id, slug, name, description) VALUES ('proj_aitherium', 'aitherium', 'Aitherium', 'Core Workspace');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_aitherium', 'u_owner', 'owner');
  `);

  const env = { DB, APP_ORIGIN: "https://www.openaw.org", GATEWAY_ORIGIN: "https://mcp.aitherium.com" };
  const owner = { id: "u_owner", login: "david", name: "David" };
  const deps = makeDeps(owner);

  const callStore = async (method, path, body) => {
    const url = new URL(`https://www.openaw.org${path}`);
    const req = new Request(url.toString(), {
      method,
      headers: body ? { "content-type": "application/json", origin: "https://www.openaw.org" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const res = await handleAppStoreRoute(req, env, url, null, deps);
    return { status: res.status, data: await res.json() };
  };

  const callCtrl = async (method, path, body) => {
    const url = new URL(`https://www.openaw.org${path}`);
    const req = new Request(url.toString(), {
      method,
      headers: body ? { "content-type": "application/json", origin: "https://www.openaw.org" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const res = await handleWorkspaceControlRoute(req, env, url, null, deps);
    return { status: res.status, data: await res.json() };
  };

  // 1. Control plane resolves s/aitherium -> ws_proj_proj_aitherium with priced Store apps + 7 agents + 2 built-in secure MCP servers
  const cp0 = await callCtrl("GET", "/api/workspaces/aitherium/control-plane");
  assert.equal(cp0.status, 200);
  assert.equal(cp0.data.workspace.id, "ws_proj_proj_aitherium");
  assert.ok(cp0.data.store_apps.length >= 8);
  assert.ok(cp0.data.store_apps.every((a) => typeof a.price_label === "string" && a.price_label.length > 0));
  assert.equal(cp0.data.agents.length, 7);
  assert.equal(cp0.data.mcp_servers.length, 2);

  // 2. Install free app directly into THIS Workspace (ws_proj_proj_aitherium)
  const freeApp = cp0.data.store_apps.find((a) => a.price_cents === 0);
  assert.ok(freeApp, "must have a free curated app");
  const inst = await callStore("POST", "/api/store/install", {
    app_slug: freeApp.slug,
    workspace_id: "ws_proj_proj_aitherium",
    grants: { data_scopes: ["web_public"], agents: ["aither"] },
  });
  assert.equal(inst.status, 201);
  const installId = inst.data.install.id;

  // 3. Activate Lyra in managed_cloud mode inside s/aitherium
  const actLyra = await callCtrl("POST", "/api/workspaces/aitherium/agents/lyra", {
    status: "active",
    mode: "managed_cloud",
    model_profile: "aitherzeal-35b",
  });
  assert.equal(actLyra.status, 200);
  assert.equal(actLyra.data.agent.mode, "managed_cloud");

  // 4. Give installed app + file:q4-plan.md to Lyra and verify fail-closed allow/deny
  const grantRes = await callStore("PUT", `/api/store/installs/${installId}/grants`, {
    agents: ["lyra"],
    data_scopes: [{ data_scope: "file:q4-plan.md", mode: "read" }],
  });
  assert.equal(grantRes.status, 200);

  const allowLyra = await callStore("POST", `/api/store/installs/${installId}/authorize`, {
    agent_id: "lyra",
    data_scope: "file:q4-plan.md",
    action: "read",
  });
  assert.equal(allowLyra.status, 200);
  assert.equal(allowLyra.data.allowed, true);

  const denyPlutus = await callStore("POST", `/api/store/installs/${installId}/authorize`, {
    agent_id: "plutus",
    data_scope: "file:q4-plan.md",
    action: "read",
  });
  assert.equal(denyPlutus.status, 403);

  // 5. Run task with active Lyra -> sees granted app; paused Plutus -> 403 agent_paused
  const runLyra = await callCtrl("POST", "/api/workspaces/aitherium/agents/lyra/run", {
    prompt: "Summarize q4-plan.md",
  });
  assert.equal(runLyra.status, 200);
  assert.ok(runLyra.data.run.granted_apps.includes(freeApp.slug));

  const runPaused = await callCtrl("POST", "/api/workspaces/aitherium/agents/plutus/run", {
    prompt: "Check budget",
  });
  assert.equal(runPaused.status, 403);
  assert.equal(runPaused.data.error.code, "agent_paused");

  // 6. Secure MCP Server validation: reject plain HTTP & cloud metadata SSRF; accept HTTPS
  const badHttp = await callCtrl("POST", "/api/workspaces/aitherium/mcp-servers", {
    name: "Insecure",
    url: "http://evil.example.com/mcp",
    transport: "streamable-http",
  });
  assert.equal(badHttp.status, 400);
  assert.equal(badHttp.data.error.code, "insecure_mcp_url");

  const badSsrf = await callCtrl("POST", "/api/workspaces/aitherium/mcp-servers", {
    name: "Metadata",
    url: "https://169.254.169.254/latest/meta-data",
    transport: "streamable-http",
  });
  assert.equal(badSsrf.status, 400);

  const goodMcp = await callCtrl("POST", "/api/workspaces/aitherium/mcp-servers", {
    name: "Stripe Ops MCP",
    url: "https://mcp.stripe.example/mcp",
    transport: "streamable-http",
    auth_type: "bearer",
    allowed_agents: ["aither", "lyra"],
    tool_allowlist: ["list_invoices", "get_balance"],
  });
  assert.equal(goodMcp.status, 201);
  const mcpId = goodMcp.data.server.id;

  const probeBuiltIn = await callCtrl("POST", "/api/workspaces/aitherium/mcp-servers/builtin_openaw_mcp/probe", {});
  assert.equal(probeBuiltIn.status, 200);
  assert.equal(probeBuiltIn.data.probe.reachable, true);

  const cp1 = await callCtrl("GET", "/api/workspaces/aitherium/control-plane");
  assert.equal(cp1.data.installed_apps.length, 1);
  assert.equal(cp1.data.mcp_servers.length, 3);
  assert.equal(cp1.data.recent_runs.length, 1);

  const delMcp = await callCtrl("DELETE", `/api/workspaces/aitherium/mcp-servers/${mcpId}`);
  assert.equal(delMcp.status, 200);
});

test("Responsive Space tabs & unified Workspace UI hygiene", () => {
  const css = readFileSync(resolve(APP_ROOT, "public/app.css"), "utf8");
  assert.match(css, /\.space-tabs\{[^}]*overflow-x:auto/, "space-tabs must scroll cleanly and never clip mid-word");
  assert.ok(!css.includes(".space-tabs-more-desk-hide{display:none"), "More dropdown must never be hidden on desktop");
  assert.equal(validateSecureMcpUrl("http://127.0.0.1:8088/mcp").ok, true);
  assert.equal(validateSecureMcpUrl("http://10.0.0.5/mcp").ok, false);
  assert.equal(validateSecureMcpUrl("https://user:pass@mcp.example.com/mcp").ok, false);
});

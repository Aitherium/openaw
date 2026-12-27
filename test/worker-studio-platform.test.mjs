import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  handleAppBuild,
  handleStudioRoute,
  injectOpenawSdk,
  lintStudioBundle,
  makeAppPackYaml,
} from "../src/worker.js";
import { parseLlmFileBlocks, resetStudioTablesCacheForTest } from "../src/studio-platform.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_JS_PATH = path.resolve(__dirname, "../public/app.js");

function makeMemoryDb() {
  const projects = new Map();
  const versions = [];
  const grants = new Map();
  const kv = new Map();

  const run = async (_env, sql, ...params) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.startsWith("CREATE TABLE")) return { success: true };
    if (s.startsWith("INSERT INTO studio_projects")) {
      const [id, slug, owner_id, owner_login, name, kind, theme, model, prompt, connectors_json, html, pack_yaml, files_json, cli_json, visibility, version, served_by, created_at, updated_at] = params;
      projects.set(slug, { id, slug, owner_id, owner_login, name, kind, theme, model, prompt, connectors_json, html, pack_yaml, files_json, cli_json, visibility, version, served_by, created_at, updated_at });
      return { success: true };
    }
    if (s.startsWith("UPDATE studio_projects SET name=")) {
      const [name, kind, theme, model, prompt, connectors_json, html, pack_yaml, files_json, cli_json, visibility, version, served_by, updated_at, id] = params;
      for (const row of projects.values()) {
        if (row.id === id) Object.assign(row, { name, kind, theme, model, prompt, connectors_json, html, pack_yaml, files_json, cli_json, visibility, version, served_by, updated_at });
      }
      return { success: true };
    }
    if (s.startsWith("UPDATE studio_projects SET html=")) {
      const [html, files_json, pack_yaml, connectors_json, version, updated_at, id] = params;
      for (const row of projects.values()) {
        if (row.id === id) Object.assign(row, { html, files_json, pack_yaml, connectors_json, version, updated_at });
      }
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_versions")) {
      const [id, project_id, version, prompt, html, files_json, pack_yaml, connectors_json, created_at] = params;
      versions.push({ id, project_id, version, prompt, html, files_json, pack_yaml, connectors_json, created_at });
      return { success: true };
    }
    if (s.startsWith("DELETE FROM studio_versions")) {
      const [pid] = params;
      for (let i = versions.length - 1; i >= 0; i--) if (versions[i].project_id === pid) versions.splice(i, 1);
      return { success: true };
    }
    if (s.startsWith("DELETE FROM studio_projects")) {
      const [id] = params;
      for (const [k, v] of projects.entries()) if (v.id === id) projects.delete(k);
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_grants")) {
      if (s.includes("use_count + 1")) {
        const [id, user_id, app_slug, connector_id, last_used_at, created_at] = params;
        const k = `${user_id}:${app_slug}:${connector_id}`;
        const cur = grants.get(k);
        if (cur) { cur.use_count += 1; cur.last_used_at = last_used_at; }
        else grants.set(k, { id, user_id, app_slug, connector_id, scope: "allow", use_count: 1, last_used_at, created_at });
      } else {
        const [id, user_id, app_slug, connector_id, scope, created_at] = params;
        const k = `${user_id}:${app_slug}:${connector_id}`;
        const cur = grants.get(k);
        if (cur) cur.scope = scope;
        else grants.set(k, { id, user_id, app_slug, connector_id, scope, use_count: 0, last_used_at: "", created_at });
      }
      return { success: true };
    }
    if (s.startsWith("DELETE FROM studio_grants")) {
      const [user_id, app_slug, connector_id] = params;
      grants.delete(`${user_id}:${app_slug}:${connector_id}`);
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_kv")) {
      const [app_slug, owner_id, k, v, updated_at] = params;
      kv.set(`${app_slug}:${owner_id}:${k}`, { app_slug, owner_id, k, v, updated_at });
      return { success: true };
    }
    if (s.startsWith("DELETE FROM studio_kv")) {
      const [app_slug, owner_id, k] = params;
      kv.delete(`${app_slug}:${owner_id}:${k}`);
      return { success: true };
    }
    return { success: true };
  };

  const one = async (_env, sql, ...params) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM studio_projects WHERE slug = ?")) return projects.get(params[0]) || null;
    if (s.includes("FROM studio_projects WHERE id = ?")) return [...projects.values()].find((r) => r.id === params[0]) || null;
    if (s.includes("FROM studio_versions WHERE project_id = ? AND version = ?")) {
      return versions.find((v) => v.project_id === params[0] && v.version === params[1]) || null;
    }
    if (s.includes("FROM studio_kv WHERE app_slug = ? AND owner_id = ? AND k = ?")) {
      return kv.get(`${params[0]}:${params[1]}:${params[2]}`) || null;
    }
    return null;
  };

  const all = async (_env, sql, ...params) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM studio_projects WHERE owner_id = ?")) return [...projects.values()].filter((r) => r.owner_id === params[0]);
    if (s.includes("FROM studio_projects WHERE visibility = 'public'")) return [...projects.values()].filter((r) => r.visibility === "public");
    if (s.includes("FROM studio_versions WHERE project_id = ?")) return versions.filter((v) => v.project_id === params[0]).sort((a, b) => b.version - a.version);
    if (s.includes("FROM studio_grants WHERE user_id = ?")) return [...grants.values()].filter((g) => g.user_id === params[0]);
    if (s.includes("FROM studio_kv WHERE app_slug = ? AND owner_id = ?")) return [...kv.values()].filter((r) => r.app_slug === params[0] && r.owner_id === params[1]);
    return [];
  };

  return { run, one, all, projects, versions, grants, kv };
}

function makeDeps(db, { user = { id: "u_david", login: "david" }, fetchImpl } = {}) {
  let seq = 0;
  const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
  const html = (body, status = 200, headers = {}) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });
  const errorResponse = (status, code, message) => json({ error: { code, message } }, status);
  return {
    json,
    html,
    errorResponse,
    run: db.run,
    one: db.one,
    all: db.all,
    sessionUser: async () => user,
    tokenUser: async () => null,
    rateLimit: async () => {},
    clientIp: () => "127.0.0.1",
    newId: (p) => `${p}_${++seq}`,
    nowIso: () => "2026-12-25T16:45:00.000Z",
    slugify: (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
    esc: (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    fetchViaVpcOrPublic: async (_env, _b, base, p, init, fn) => (fn || fetchImpl)(`${base}${p}`, init),
    localTools: [{ name: "openaw_ping" }],
    callLocalTool: async (name, args) => ({ pong: true, tool: name, args }),
    injectOpenawSdk,
    makeAppPackYaml,
    fetchImpl: fetchImpl || (async () => json({ jsonrpc: "2.0", id: "1", result: { content: [{ type: "text", text: "gateway-ok" }] } })),
  };
}

test("POST /api/studio/mcp-call bridges session cookies to local tools AND mcp.aitherium.com (2,749+ tools) with grant auditing", async () => {
  resetStudioTablesCacheForTest();
  const db = makeMemoryDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org", GATEWAY_ORIGIN: "https://mcp.aitherium.com" };
  let proxiedUrl = "";
  let proxiedBody = null;
  const deps = makeDeps(db, {
    fetchImpl: async (url, init) => {
      proxiedUrl = url;
      proxiedBody = JSON.parse(init.body);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: proxiedBody.id, result: { issues: [{ number: 42 }] } }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  // 1. Local openAW tool
  const localReq = new Request("https://openaw.org/api/studio/mcp-call", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ app_slug: "ops-dash", connector: "mcp:openaw", tool: "openaw_ping", arguments: { x: 1 } }),
  });
  const localRes = await handleStudioRoute(localReq, env, new URL(localReq.url), {}, deps);
  assert.equal(localRes.status, 200);
  const localData = await localRes.json();
  assert.equal(localData.route, "openaw-local");
  assert.equal(localData.result.pong, true);

  // 2. Remote Aitherium MCP Gateway tool
  const gwReq = new Request("https://openaw.org/api/studio/mcp-call", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ app_slug: "ops-dash", connector: "mcp:github", tool: "github_list_issues", arguments: { repo: "Aitherium/AitherOS" } }),
  });
  const gwRes = await handleStudioRoute(gwReq, env, new URL(gwReq.url), {}, deps);
  assert.equal(gwRes.status, 200);
  const gwData = await gwRes.json();
  assert.equal(gwData.route, "aitherium-mcp-gateway");
  assert.equal(proxiedUrl, "https://mcp.aitherium.com/mcp");
  assert.equal(proxiedBody.method, "tools/call");
  assert.equal(proxiedBody.params.name, "github_list_issues");
  assert.deepEqual(gwData.result.issues, [{ number: 42 }]);

  // 3. Grant usage recorded in studio_grants
  const grant = db.grants.get("u_david:ops-dash:mcp:github");
  assert.equal(grant.use_count, 1);
});

test("Studio D1 Registry: save -> version -> hosted /apps/:slug -> rollback -> secret leak block (PKA006) -> DB & grants revoke", async () => {
  resetStudioTablesCacheForTest();
  const db = makeMemoryDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org" };
  const deps = makeDeps(db);

  // 1. Secret leak blocked (PKA006) — assemble synthetic token at runtime so
  // public-mirror boundary scanners (sync-openaw-public.yml) never flag a literal key.
  const syntheticSecret = ["sk", "proj", "1234567890abcdefghijklmno"].join("-");
  const leakReq = new Request("https://openaw.org/api/studio/projects", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ slug: "leaky-app", name: "Leaky", html: `<!doctype html><html><body>${syntheticSecret}</body></html>` }),
  });
  const leakRes = await handleStudioRoute(leakReq, env, new URL(leakReq.url), {}, deps);
  assert.equal(leakRes.status, 400);
  assert.equal((await leakRes.json()).error.code, "secret_leak_blocked");

  // 2. Save v1 (public) & v2
  const saveV1 = new Request("https://openaw.org/api/studio/projects", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({
      slug: "fleet-hub",
      name: "Fleet Hub",
      kind: "app",
      theme: "darkglass",
      visibility: "public",
      connectors: ["search", "mcp:github"],
      html: "<!doctype html><html><head><title>v1</title></head><body><h1>V1</h1></body></html>",
    }),
  });
  const r1 = await handleStudioRoute(saveV1, env, new URL(saveV1.url), {}, deps);
  assert.equal(r1.status, 201);
  const p1 = (await r1.json()).project;
  assert.equal(p1.version, 1);
  assert.equal(p1.live_url, "https://openaw.org/apps/fleet-hub");

  const saveV2 = new Request("https://openaw.org/api/studio/projects", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({
      slug: "fleet-hub",
      name: "Fleet Hub",
      visibility: "public",
      html: "<!doctype html><html><head><title>v2</title></head><body><h1>V2</h1></body></html>",
    }),
  });
  const r2 = await handleStudioRoute(saveV2, env, new URL(saveV2.url), {}, deps);
  assert.equal(r2.status, 200);
  assert.equal((await r2.json()).project.version, 2);

  // 3. Hosted live URL serves public shell
  const hostReq = new Request("https://openaw.org/apps/fleet-hub", { method: "GET" });
  const hostRes = await handleStudioRoute(hostReq, env, new URL(hostReq.url), {}, makeDeps(db, { user: null }));
  assert.equal(hostRes.status, 200);
  const shellHtml = await hostRes.text();
  assert.match(shellHtml, /Fleet Hub — openAW Studio App/);
  assert.match(shellHtml, /\/api\/studio\/mcp-call/);
  assert.match(shellHtml, /Remix in openAW/);

  // 4. Rollback to v1 -> creates v3 with V1 HTML
  const rbReq = new Request("https://openaw.org/api/studio/projects/fleet-hub/rollback", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ version: 1 }),
  });
  const rbRes = await handleStudioRoute(rbReq, env, new URL(rbReq.url), {}, deps);
  assert.equal(rbRes.status, 200);
  const rbData = await rbRes.json();
  assert.equal(rbData.project.version, 3);
  assert.match(rbData.project.html, /<h1>V1<\/h1>/);

  // 5. Shared Cloud DB (window.openaw.db.*)
  const setReq = new Request("https://openaw.org/api/studio/db", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ app_slug: "fleet-hub", op: "set", key: "nodes", value: ["awnix0", "spark"] }),
  });
  assert.equal((await handleStudioRoute(setReq, env, new URL(setReq.url), {}, deps)).status, 200);
  const getReq = new Request("https://openaw.org/api/studio/db", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ app_slug: "fleet-hub", op: "get", key: "nodes" }),
  });
  const getData = await (await handleStudioRoute(getReq, env, new URL(getReq.url), {}, deps)).json();
  assert.deepEqual(getData.result, ["awnix0", "spark"]);

  // 6. Grants create -> list -> revoke
  const gPost = new Request("https://openaw.org/api/studio/grants", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ app_slug: "fleet-hub", connector_id: "mcp:github", scope: "allow" }),
  });
  assert.equal((await handleStudioRoute(gPost, env, new URL(gPost.url), {}, deps)).status, 200);
  const gDel = new Request("https://openaw.org/api/studio/grants", {
    method: "DELETE",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ app_slug: "fleet-hub", connector_id: "mcp:github" }),
  });
  assert.equal((await handleStudioRoute(gDel, env, new URL(gDel.url), {}, deps)).status, 200);
  const gList = await (await handleStudioRoute(new Request("https://openaw.org/api/studio/grants"), env, new URL("https://openaw.org/api/studio/grants"), {}, deps)).json();
  assert.equal(gList.grants.length, 0);
});

test("handleAppBuild supports theme/model selection, LLM STUDIO_FILE merging, and PKA001-PKA009 lint report", async () => {
  let capturedModel = "";
  const mockFetch = async (_u, init) => {
    const body = JSON.parse(init.body);
    capturedModel = body.model;
    const raw = [
      "<!doctype html><html><head><title>Custom Pack</title></head><body><h1>Pack</h1></body></html>",
      "<!-- STUDIO_FILE: tools.py -->",
      "from adk.packs import tool",
      "@tool(name='custom_probe', description='Live probe')",
      "def custom_probe(host: str) -> dict: return {'ok': True, 'host': host}",
      "<!-- END_STUDIO_FILE -->",
    ].join("\n");
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: raw } }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const req = new Request("https://openaw.org/api/app-build", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({
      prompt: "Build a custom fleet probe toolpack",
      kind: "awpack",
      theme: "darkglass",
      model: "deepseek-v4",
      connectors: ["mcp:github", "brick:awrun"],
    }),
  });
  const res = await handleAppBuild(req, { APP_ORIGIN: "https://openaw.org", GATEWAY_ORIGIN: "https://mcp.aitherium.com", RL_WRITE: { limit: async () => ({ success: true }) } }, new URL(req.url), mockFetch);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(capturedModel, "deepseek-v4");
  assert.equal(data.theme, "darkglass");
  assert.equal(data.model_tier, "deepseek-v4");
  assert.equal(data.lint.ok, true);
  const toolsFile = data.files.find((f) => f.path.endsWith("/tools.py"));
  assert.match(toolsFile.content, /def custom_probe/);
  assert.match(data.html, /window\.openaw=\{/);
  assert.match(data.html, /db:\{get:function/);
  assert.match(data.html, /ai:\{ask:function/);
  assert.match(data.html, /__openaw_err:1/);
});

test("Frontend app.js wires P0/P1 Studio IDE, /api/studio/mcp-call, Theme/Model pickers, Error Auto-Fix, Cloud Publish, and awpermit Governance", () => {
  const src = fs.readFileSync(APP_JS_PATH, "utf8");
  assert.match(src, /\/api\/studio\/mcp-call/);
  assert.match(src, /\/api\/studio\/db/);
  assert.match(src, /\/api\/studio\/ai/);
  assert.match(src, /\/api\/studio\/projects/);
  assert.match(src, /\/api\/studio\/grants/);
  assert.match(src, /data-act="publishbuilt"/);
  assert.match(src, /data-act="applystudiofile"/);
  assert.match(src, /data-act="autofixerr"/);
  assert.match(src, /data-act="mounttospace"/);
  assert.match(src, /data-act="rollbackver"/);
  assert.match(src, /data-act="revokegrant"/);
});

test("P0-SP-1 operator MCP tier gate returns 403 for non-enterprise users & G7 anonymous preview skips LLM gateway", async () => {
  resetStudioTablesCacheForTest();
  const db = makeMemoryDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org", GATEWAY_ORIGIN: "https://mcp.aitherium.com", RL_WRITE: { limit: async () => ({ success: true }) } };
  const deps = makeDeps(db);
  deps.loadStaticCatalogAsset = async () => ({
    domains: [
      { id: "ops", module: "mcp_ops", auth_tier: "operator", tools: [{ name: "ops_reboot_cluster" }] },
    ],
  });

  // Non-operator blocked with 403 operator_required
  const opReq = new Request("https://openaw.org/api/studio/mcp-call", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ app_slug: "studio", tool: "ops_reboot_cluster", arguments: {} }),
  });
  const opRes = await handleStudioRoute(opReq, env, new URL(opReq.url), {}, deps);
  assert.equal(opRes.status, 403);
  assert.equal((await opRes.json()).error.code, "operator_required");

  // G7 anonymous edge preview returns 200 without calling fetchImpl (0 LLM COGS)
  let llmCalls = 0;
  const anonReq = new Request("https://openaw.org/api/app-build", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Simple task board", kind: "app" }),
  });
  const anonRes = await handleAppBuild(
    anonReq,
    env,
    new URL(anonReq.url),
    async () => { llmCalls += 1; throw new Error("must not call LLM"); },
    { anonymousPreview: true, anonPreviewsRemaining: 1 }
  );
  assert.equal(anonRes.status, 200);
  const anonData = await anonRes.json();
  assert.equal(llmCalls, 0);
  assert.equal(anonData.anonymous_preview, true);
  assert.equal(anonData.anon_previews_remaining, 1);
  assert.equal(anonData.served_by, "openaw-cloudflare-edge");
});

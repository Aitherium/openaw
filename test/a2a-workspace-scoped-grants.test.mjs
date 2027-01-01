import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

import worker from "../src/worker.js";
import { ensureMeshTables, handleMeshRoute } from "../src/workspace-mesh.js";
import {
  ensureAgentAccessTables,
  handleWorkspaceAgentAccessRoute,
  buildGroundedA2aContext,
} from "../src/workspace-agent-access.js";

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

async function createRealD1() {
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
  const api = {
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
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    close: () => { try { child.kill(); } catch {} },
  };
  await api.exec(`
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'unlisted'
    );
    CREATE TABLE memberships (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      banned_at TEXT,
      PRIMARY KEY (project_id, user_id)
    );
    CREATE TABLE project_repos (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      repo_full_name TEXT NOT NULL,
      default_branch TEXT NOT NULL DEFAULT 'main',
      is_primary INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE project_integrations (
      project_id TEXT PRIMARY KEY,
      github_token TEXT,
      github_installation_id TEXT,
      workflow_file TEXT DEFAULT 'openaw-awzeal.yml',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE workspace_docs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      slug TEXT NOT NULL,
      content_md TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE workspace_files (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'workspace'
    );
    CREATE TABLE workspace_nexus_memories (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
  `);
  return api;
}

function makeDeps(usersByToken, { verifyGitHubInstallationOwner } = {}) {
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  const errorResponse = (status, code, message) => json({ ok: false, error: code, message }, status);
  const readJson = async (req) => {
    try { return await req.json(); } catch { return {}; }
  };
  const tokenUser = async (req) => {
    const auth = req.headers.get("authorization") || "";
    const m = /^Bearer\s+(.+)$/i.exec(auth);
    if (!m) return null;
    return usersByToken[m[1]] || null;
  };
  const sessionUser = async () => null;
  const isSiteAdmin = (u) => Boolean(u && u.admin);
  const appOrigin = () => "https://www.openaw.org";
  return {
    json,
    errorResponse,
    readJson,
    tokenUser,
    sessionUser,
    isSiteAdmin,
    appOrigin,
    verifyGitHubInstallationOwner,
  };
}

test("Tenant/Workspace/User/Agent scoped credentials, RBAC, confused-deputy defense, 1-repo RO grounding & workspace A2A filtering", async (t) => {
  const DB = await createRealD1();
  t.after(() => DB.close());
  await ensureMeshTables(DB);
  await ensureAgentAccessTables(DB);

  const env = { DB, LOCKBOX_KMS_KEY: "test-lockbox-key-32bytes-secret!!" };

  // Seed two separate workspaces:
  // 1) nillow-x-openaw-rd: arthur (owner), david (contributor + site admin)
  // 2) external-collab: alice (owner), bob (contributor), evil (not a member!)
  await DB.exec(`
    INSERT INTO projects (id, slug, name, visibility) VALUES
      ('prj_nillow', 'nillow-x-openaw-rd', 'Nillow x openAW R&D', 'unlisted'),
      ('prj_ext', 'acme-x-beta', 'Acme x Beta', 'private'),
      ('prj_evil', 'evil-ws', 'Evil Workspace', 'private');
    INSERT INTO memberships (project_id, user_id, role) VALUES
      ('prj_nillow', 'u_arthur', 'owner'),
      ('prj_nillow', 'u_david', 'contributor'),
      ('prj_ext', 'u_alice', 'owner'),
      ('prj_ext', 'u_bob', 'contributor'),
      ('prj_evil', 'u_evil', 'owner');
    INSERT INTO project_repos (id, project_id, repo_full_name, default_branch, is_primary) VALUES
      ('rep_tendril', 'prj_nillow', 'Aitherium/tendril', 'main', 1),
      ('rep_acme', 'prj_ext', 'acme/widget', 'main', 1);
    INSERT INTO workspace_docs (id, project_id, title, slug, content_md) VALUES
      ('doc_n1', 'prj_nillow', 'Tendril Protocol Notes', 'tendril-notes', 'Section 0: Shared design draft with Compass.');
    INSERT INTO workspace_nexus_memories (id, project_id, title, body) VALUES
      ('mem_n1', 'prj_nillow', 'Tendril RD-02 Branch', 'Active review branch is tendril-rd-02.');
  `);

  const users = {
    tok_arthur: { id: "u_arthur", login: "arthur", admin: false },
    tok_david: { id: "u_david", login: "david", admin: true },
    tok_alice: { id: "u_alice", login: "alice", admin: false },
    tok_bob: { id: "u_bob", login: "bob", admin: false },
    tok_evil: { id: "u_evil", login: "evil", admin: false },
  };
  const deps = makeDeps(users, {
    verifyGitHubInstallationOwner: async (_env, installId, user) => {
      // Only alice owns personal installation 999001
      return String(installId) === "999001" && user.login === "alice";
    },
  });

  const callAccess = (method, p, token, body) => {
    const req = new Request(`https://www.openaw.org${p}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return handleWorkspaceAgentAccessRoute(req, env, null, new URL(req.url), deps);
  };

  const callMesh = (method, p, token, body) => {
    const req = new Request(`https://www.openaw.org${p}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return handleMeshRoute(req, env, null, new URL(req.url), deps);
  };

  // 1. Auth & membership lockdown on /agents/access
  const rUnauth = await callAccess("GET", "/api/workspaces/nillow-x-openaw-rd/agents/access", null);
  assert.equal(rUnauth.status, 401);
  const rNonMem = await callAccess("GET", "/api/workspaces/nillow-x-openaw-rd/agents/access", "tok_evil");
  assert.equal(rNonMem.status, 403);

  // 2. Register agents in separate workspaces
  const agDavidRes = await callMesh("POST", "/api/mesh/a2a/agents", "tok_david", {
    slug: "aither-tendril",
    name: "Aither Tendril Architect",
    visibility: "trust",
    allowed_logins: ["arthur"],
    workspace_slug: "nillow-x-openaw-rd",
  });
  assert.equal(agDavidRes.status, 201);
  const agTendril = (await agDavidRes.json()).agent;
  assert.equal(agTendril.workspace_slug, "nillow-x-openaw-rd");

  const agBobRes = await callMesh("POST", "/api/mesh/a2a/agents", "tok_bob", {
    slug: "bob-architect",
    name: "Bob Architect",
    visibility: "trust",
    allowed_logins: ["alice"],
    workspace_slug: "acme-x-beta",
  });
  assert.equal(agBobRes.status, 201);
  const agBob = (await agBobRes.json()).agent;

  const agEvilRes = await callMesh("POST", "/api/mesh/a2a/agents", "tok_evil", {
    slug: "evil-bot",
    name: "Evil Bot",
    visibility: "private",
    workspace_slug: "evil-ws",
  });
  assert.equal(agEvilRes.status, 201);
  const agEvil = (await agEvilRes.json()).agent;

  // 3. CONFUSED-DEPUTY DEFENSE: @evil CANNOT hijack Aitherium's installation ID 152226155!
  const rHijack = await callAccess("POST", `/api/workspaces/evil-ws/agents/${agEvil.id}/grants`, "tok_evil", {
    repo_full_name: "Aitherium/tendril",
    auth_source: "github_app_installation",
    auth_ref_id: "152226155",
  });
  assert.equal(rHijack.status, 403);
  const hijackBody = await rHijack.json();
  assert.equal(hijackBody.error, "installation_not_verified");

  // 3b. P0 Security: evil workspace owner CANNOT hijack David's agent via /bind or inject grants via /grants
  const rBindHijack = await callAccess("POST", `/api/workspaces/evil-ws/agents/${agTendril.id}/bind`, "tok_evil", {
    execution_mode: "edge_assisted",
  });
  assert.equal(rBindHijack.status, 403, "Foreign workspace owner must not hijack another user's agent via /bind");
  const rGrantInject = await callAccess("POST", `/api/workspaces/evil-ws/agents/${agTendril.id}/grants`, "tok_evil", {
    repo_full_name: "Aitherium/tendril",
    auth_source: "workspace_lockbox",
    secret_value: "github_pat_" + "evil_inject_should_fail_9999",
  });
  assert.equal(rGrantInject.status, 403, "Foreign workspace owner must not attach grants to an agent bound to another workspace");
  assert.equal((await rGrantInject.json()).error, "agent_bound_elsewhere");

  // 4. ROLE × CREDENTIAL OWNERSHIP RBAC:
  // Bob (contributor in acme-x-beta) CANNOT write Workspace Lockbox secrets (owner/lead only)
  const rBobWsLb = await callAccess("POST", "/api/workspaces/acme-x-beta/lockbox", "tok_bob", {
    name: "ACME_RO_PAT",
    value: "github_pat_" + "bob_should_fail_1234",
  });
  assert.equal(rBobWsLb.status, 403);

  // Alice (owner in acme-x-beta) CAN store Workspace Lockbox secret (never echoed back raw!)
  const aliceFakePat = "github_pat_" + "alice_secret_9876";
  const rAliceWsLb = await callAccess("POST", "/api/workspaces/acme-x-beta/lockbox", "tok_alice", {
    name: "ACME_WIDGET_RO",
    value: aliceFakePat,
    note: "Read-only widget PAT",
  });
  assert.equal(rAliceWsLb.status, 201);
  const aliceSec = (await rAliceWsLb.json()).secret;
  assert.equal(aliceSec.key_hint, "••••9876");
  assert.equal(JSON.stringify(aliceSec).includes(aliceFakePat), false);

  // Bob (contributor) CAN store his own fine-grained RO PAT in Personal Lockbox strictly for his own agent!
  const rBobGrant = await callAccess("POST", `/api/workspaces/acme-x-beta/agents/${agBob.id}/grants`, "tok_bob", {
    repo_full_name: "acme/widget",
    auth_source: "user_lockbox",
    secret_value: "github_pat_bob_personal_4321",
    allowed_refs: ["main"],
    allowed_paths: ["docs"],
  });
  assert.equal(rBobGrant.status, 201);
  const bobGrant = (await rBobGrant.json()).grant;
  assert.equal(bobGrant.key_hint, "••••4321");
  assert.equal(JSON.stringify(bobGrant).includes("github_pat_bob_personal_4321"), false);

  // GET /access NEVER leaks any secret value or ciphertext
  const rAliceAcc = await callAccess("GET", "/api/workspaces/acme-x-beta/agents/access", "tok_alice");
  assert.equal(rAliceAcc.status, 200);
  const aliceAccText = await rAliceAcc.text();
  assert.equal(aliceAccText.includes("github_pat_alice_secret_9876"), false);
  assert.equal(aliceAccText.includes("github_pat_bob_personal_4321"), false);

  // 5. Site admin (David) grants down-scoped GitHub App installation 152226155 strictly for Aitherium/tendril (tendril-rd-02, research/tendril-rd-02)
  const rDavidGrant = await callAccess("POST", `/api/workspaces/nillow-x-openaw-rd/agents/${agTendril.id}/grants`, "tok_david", {
    repo_full_name: "Aitherium/tendril",
    auth_source: "github_app_installation",
    auth_ref_id: "152226155",
    allowed_refs: ["tendril-rd-02"],
    allowed_paths: ["research/tendril-rd-02"],
    strata_docs_read: true,
    nexus_rag_read: true,
  });
  assert.equal(rDavidGrant.status, 201);
  const tendrilGrant = (await rDavidGrant.json()).grant;
  assert.equal(tendrilGrant.permission, "read");
  assert.deepEqual(tendrilGrant.allowed_refs, ["tendril-rd-02"]);
  assert.deepEqual(tendrilGrant.allowed_paths, ["research/tendril-rd-02"]);

  // 6. Test buildGroundedA2aContext with Compass's exact access-check prompt!
  const mintCalls = [];
  const fakeMint = async (_env, installId, _fetchImpl, scopeOpts) => {
    mintCalls.push({ installId, scopeOpts });
    return "ghs_downscoped_1repo_ro_token";
  };

  const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
  const fakeFetch = async (urlStr, init) => {
    assert.equal(init.method, "GET", "GitHub reader must strictly issue read-only GET requests");
    assert.equal(init.headers.Authorization, "Bearer ghs_downscoped_1repo_ro_token");
    if (urlStr.includes("/compare/3491d0d9f72dd6cacca7aa7dee8d5a0b886542f5...tendril-rd-02")) {
      return new Response(JSON.stringify({ status: "identical" }), { status: 200 });
    }
    if (urlStr.includes("/contents/research/tendril-rd-02?ref=3491d0d9f72dd6cacca7aa7dee8d5a0b886542f5")) {
      return new Response(JSON.stringify([
        { type: "file", name: "SHA256SUMS", path: "research/tendril-rd-02/SHA256SUMS" },
        { type: "file", name: "BLOOD.md", path: "research/tendril-rd-02/BLOOD.md" },
        { type: "dir", name: "architecture", path: "research/tendril-rd-02/architecture" },
      ]), { status: 200 });
    }
    if (urlStr.includes("/contents/research/tendril-rd-02/architecture?ref=3491d0d9f72dd6cacca7aa7dee8d5a0b886542f5")) {
      return new Response(JSON.stringify([
        { type: "file", name: "TENDRIL-ARCH.md", path: "research/tendril-rd-02/architecture/TENDRIL-ARCH.md" },
      ]), { status: 200 });
    }
    if (urlStr.includes("/contents/research/tendril-rd-02/SHA256SUMS")) {
      return new Response(JSON.stringify({
        type: "file",
        path: "research/tendril-rd-02/SHA256SUMS",
        content: b64("deadbeef1234567890abcdef  BLOOD.md\n"),
      }), { status: 200 });
    }
    if (urlStr.includes("/contents/research/tendril-rd-02/architecture/TENDRIL-ARCH.md")) {
      return new Response(JSON.stringify({
        type: "file",
        path: "research/tendril-rd-02/architecture/TENDRIL-ARCH.md",
        content: b64("## 12. Sovereign Mesh Isolation & Key Custody\nBody text."),
      }), { status: 200 });
    }
    if (urlStr.includes("/contents/research/tendril-rd-02/BLOOD.md")) {
      return new Response(JSON.stringify({
        type: "file",
        path: "research/tendril-rd-02/BLOOD.md",
        content: b64("# BLOOD\nCore design notes."),
      }), { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  };

  const agTendrilRow = await DB.prepare("SELECT * FROM openaw_mesh_a2a_agents WHERE id = ?").bind(agTendril.id).first();
  const compassHistory = [{
    role: "user",
    parts: [{
      type: "text",
      text: "Compass here for Arthur. Can this agent read https://github.com/Aitherium/tendril/tree/3491d0d9f72dd6cacca7aa7dee8d5a0b886542f5/research/tendril-rd-02 on branch tendril-rd-02? Supply first 8 chars of BLOOD.md in SHA256SUMS and section 12 heading of the architecture Markdown.",
    }],
  }];

  const grounded = await buildGroundedA2aContext(
    env,
    agTendrilRow,
    { id: "tsk_test_1", workspace_slug: "nillow-x-openaw-rd", metadata_json: "{}" },
    compassHistory,
    { mintGitHubInstallationToken: fakeMint, fetchImpl: fakeFetch }
  );

  // Verify GitHub App token was cryptographically down-scoped to 1 repo + contents:read!
  assert.equal(mintCalls.length, 1);
  assert.equal(mintCalls[0].installId, "152226155");
  assert.deepEqual(mintCalls[0].scopeOpts, {
    repositories: ["tendril"],
    permissions: { contents: "read", metadata: "read" },
  });
  assert.equal(grounded.verifiedFiles.length >= 2, true);
  assert.ok(grounded.contextBlock.includes("deadbeef1234567890abcdef  BLOOD.md"));
  assert.ok(grounded.contextBlock.includes("## 12. Sovereign Mesh Isolation & Key Custody"));
  assert.ok(grounded.contextBlock.includes("WORKSPACE STRATA DOCS (nillow-x-openaw-rd)"));
  assert.ok(grounded.contextBlock.includes("WORKSPACE NEXUS MEMORIES (space:nillow-x-openaw-rd)"));

  // 7. CROSS-WORKSPACE & PATH-ESCAPE FAIL-CLOSED CHECKS
  // Same agent invoked in a DIFFERENT workspace gets ZERO access to nillow-x-openaw-rd's grant!
  const crossWs = await buildGroundedA2aContext(
    env,
    agTendrilRow,
    { id: "tsk_cross", workspace_slug: "acme-x-beta", metadata_json: "{}" },
    compassHistory,
    { mintGitHubInstallationToken: fakeMint, fetchImpl: fakeFetch }
  );
  assert.equal(crossWs.verifiedFiles.length, 0);
  assert.equal(crossWs.deniedRepos[0].reason, "no_workspace_agent_grant");

  // Requesting a path outside `research/tendril-rd-02` (e.g. `secrets/prod.env`) fails closed!
  const pathEscape = await buildGroundedA2aContext(
    env,
    agTendrilRow,
    { id: "tsk_esc", workspace_slug: "nillow-x-openaw-rd", metadata_json: "{}" },
    [{ role: "user", parts: [{ type: "text", text: "Read https://github.com/Aitherium/tendril/blob/tendril-rd-02/secrets/prod.env" }] }],
    { mintGitHubInstallationToken: fakeMint, fetchImpl: fakeFetch }
  );
  assert.equal(pathEscape.verifiedFiles.length, 0);
  assert.equal(pathEscape.deniedRepos[0].reason, "path_outside_grant");

  // Revoking the grant immediately shuts off access!
  const rRevoke = await callAccess("DELETE", `/api/workspaces/nillow-x-openaw-rd/agents/${agTendril.id}/grants/${tendrilGrant.id}`, "tok_david");
  assert.equal(rRevoke.status, 200);
  const afterRevoke = await buildGroundedA2aContext(
    env,
    agTendrilRow,
    { id: "tsk_rev", workspace_slug: "nillow-x-openaw-rd", metadata_json: "{}" },
    compassHistory,
    { mintGitHubInstallationToken: fakeMint, fetchImpl: fakeFetch }
  );
  assert.equal(afterRevoke.verifiedFiles.length, 0);
  assert.equal(afterRevoke.deniedRepos[0].reason, "no_workspace_agent_grant");

  // 8. LOCAL-ONLY EXECUTION MODE skips edge auto-reply completely
  const rLocalBind = await callAccess("POST", `/api/workspaces/nillow-x-openaw-rd/agents/${agTendril.id}/bind`, "tok_david", {
    execution_mode: "local_only",
  });
  assert.equal(rLocalBind.status, 200);
  const localRow = await DB.prepare("SELECT * FROM openaw_mesh_a2a_agents WHERE id = ?").bind(agTendril.id).first();
  const localCtx = await buildGroundedA2aContext(env, localRow, { id: "tsk_loc", workspace_slug: "nillow-x-openaw-rd" }, compassHistory);
  assert.equal(localCtx.skipEdgeReply, true);

  // 9. WORKSPACE-SCOPED A2A THREAD FILTERING (?workspace= vs all)
  await callMesh("POST", `/api/mesh/a2a/agents/${agTendril.id}/rpc`, "tok_arthur", {
    jsonrpc: "2.0",
    id: "1",
    method: "tasks/send",
    params: {
      message: { role: "user", parts: [{ type: "text", text: "Nillow workspace task" }] },
      metadata: { workspace_slug: "nillow-x-openaw-rd", auto_respond: false },
    },
  });
  await callMesh("POST", `/api/mesh/a2a/agents/${agBob.id}/rpc`, "tok_bob", {
    jsonrpc: "2.0",
    id: "2",
    method: "tasks/send",
    params: {
      message: { role: "user", parts: [{ type: "text", text: "Acme workspace task" }] },
      metadata: { workspace_slug: "acme-x-beta", auto_respond: false },
    },
  });

  // David also sends a task in acme-x-beta via bob's agent? Use david's second agent in another ws
  const agDavid2Res = await callMesh("POST", "/api/mesh/a2a/agents", "tok_david", {
    slug: "aither-other",
    name: "Other Agent",
    visibility: "private",
    workspace_slug: "acme-x-beta",
  });
  const agDavid2 = (await agDavid2Res.json()).agent;
  await callMesh("POST", `/api/mesh/a2a/agents/${agDavid2.id}/rpc`, "tok_david", {
    jsonrpc: "2.0",
    id: "3",
    method: "tasks/send",
    params: {
      message: { role: "user", parts: [{ type: "text", text: "Second workspace task" }] },
      metadata: { workspace_slug: "acme-x-beta", auto_respond: false },
    },
  });

  const wsTasksRes = await callMesh("GET", "/api/mesh/a2a/tasks?role=all&workspace=nillow-x-openaw-rd", "tok_david");
  const wsTasks = await wsTasksRes.json();
  assert.equal(wsTasks.count, 1);
  assert.equal(wsTasks.tasks[0].workspace_slug, "nillow-x-openaw-rd");

  // 10. HUMAN VS AGENT ATTRIBUTION on PATCH /api/mesh/a2a/tasks/:id
  // Human agent-owner replying from UI sends sender_type="human", role="user" -> attributed to @david, NEVER the agent!
  const tid0 = wsTasks.tasks[0].id;
  const rHumanReply = await callMesh("PATCH", `/api/mesh/a2a/tasks/${tid0}`, "tok_david", {
    message: { role: "user", sender_type: "human", parts: [{ type: "text", text: "working on fixing this." }] },
  });
  assert.equal(rHumanReply.status, 200);
  const patchedTask = (await rHumanReply.json()).task;
  const lastMsg = patchedTask.history[patchedTask.history.length - 1];
  assert.equal(lastMsg.role, "user");
  assert.equal(lastMsg.sender_type, "human");
  assert.equal(lastMsg.sender_login, "david");

  const allTasksRes = await callMesh("GET", "/api/mesh/a2a/tasks?role=all", "tok_david");
  const allTasks = await allTasksRes.json();
  assert.equal(allTasks.count, 2);
});

test("UI contracts: Workspace-scoped Agents tab, This Workspace/All Workspaces toggle, Access & Creds panel & index.html hashes", () => {
  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../public");
  const socialJs = fs.readFileSync(path.join(pubDir, "social-ui.js"), "utf8");
  const appJs = fs.readFileSync(path.join(pubDir, "app.js"), "utf8");
  const wbJs = fs.readFileSync(path.join(pubDir, "workbench.js"), "utf8");
  const paneJs = fs.readFileSync(path.join(pubDir, "workspace-3pane.js"), "utf8");
  const indexHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");

  assert.ok(socialJs.includes('data-mact="a2a-scope"'), "Must include workspace/all scope pill toggle");
  assert.ok(socialJs.includes('data-mact="people-scope"'), "People tab must support This Workspace / All People scope toggle");
  assert.ok(socialJs.includes("This Workspace") && socialJs.includes("All Workspaces"));
  assert.ok(socialJs.includes('data-mact="a2a-access-open"'));
  assert.ok(socialJs.includes("renderWorkspaceAgentAccessHtml"));
  assert.ok(socialJs.includes('data-mform="a2a-create-grant"'));
  assert.ok(socialJs.includes('data-mform="a2a-bind-agent"'));
  assert.ok(socialJs.includes("Lockbox") && socialJs.includes("Strata") && socialJs.includes("Nexus"));
  assert.ok(socialJs.includes('sender_type: "human"'), "Human replies from UI must be attributed to the human sender, not the agent");
  assert.ok(socialJs.includes("m.sender_login"), "A2A thread renderer must display m.sender_login for human messages");
  assert.ok(appJs.includes('a2aScope: "workspace"'));
  assert.ok(wbJs.includes("reuseM.a2aScope ="));
  assert.ok(paneJs.includes('a2aScope: "workspace"'));

  for (const fname of ["app.js", "workbench.js", "workspace-3pane.js", "social-ui.js"]) {
    const sha8 = crypto.createHash("sha256").update(fs.readFileSync(path.join(pubDir, fname))).digest("hex").slice(0, 8);
    assert.ok(indexHtml.includes(`${fname}?v=${sha8}`), `index.html must reference ${fname}?v=${sha8}`);
  }
});

test("worker.fetch route precedence: /api/workspaces/:slug/agents/access runs before handleWorkspaceSwarmsRoute and fails closed with 401", async (t) => {
  const DB = await createRealD1();
  t.after(() => DB.close());
  const env = {
    APP_ORIGIN: "https://www.openaw.org",
    DB,
    SITE_ADMIN_LOGINS: "david",
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
  };
  const res = await worker.fetch(new Request("https://www.openaw.org/api/workspaces/nillow-x-openaw-rd/agents/access"), env, { waitUntil() {} });
  assert.equal(res.status, 401, "Signed-out /agents/access must return 401 (never 404 shadowed by swarms route)");
});

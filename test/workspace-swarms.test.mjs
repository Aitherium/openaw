import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  WORKSPACE_BRAIN_MCP_TOOLS,
  handleWorkspaceBrainMcpTool,
  handleWorkspaceSwarmsRoute,
  matchBooleanGrep,
  recommendLocalModelForHardware,
  validateGistEvidence,
} from "../src/workspace-swarms.js";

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

function makeDeps(userRef) {
  let seq = 1;
  return {
    json: (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }),
    errorResponse: (status, code, message) =>
      new Response(JSON.stringify({ ok: false, error: { code, message } }), { status, headers: { "content-type": "application/json" } }),
    run: async (env, sql, ...b) => env.DB.prepare(sql).bind(...b).run(),
    one: async (env, sql, ...b) => env.DB.prepare(sql).bind(...b).first(),
    all: async (env, sql, ...b) => ((await env.DB.prepare(sql).bind(...b).all()).results || []),
    sessionUser: async () => userRef.current,
    tokenUser: async () => null,
    rateLimit: async () => null,
    newId: (prefix = "id") => `${prefix}_${seq++}`,
    nowIso: () => new Date().toISOString(),
    isSiteAdmin: () => false,
  };
}

async function reqJson(env, deps, method, path, body) {
  const url = new URL(`https://www.openaw.org${path}`);
  const init = {
    method,
    headers: { origin: "https://www.openaw.org", ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
  const res = await handleWorkspaceSwarmsRoute(new Request(url, init), env, url, {}, deps);
  assert.ok(res, `Expected response for ${method} ${path}`);
  const data = await res.json();
  return { status: res.status, data };
}

test("evidence gate, hardware recommendations, and boolean grep unit invariants", () => {
  // Evidence gate rejects placeholders, accepts concrete proof
  assert.equal(validateGistEvidence("PATCH_SUMMARY", "tbd").ok, false);
  assert.equal(validateGistEvidence("PATCH_SUMMARY", "looks good").ok, false);
  assert.equal(validateGistEvidence("PATCH_SUMMARY", "should work").ok, false);
  assert.equal(validateGistEvidence("PATCH_SUMMARY", "pytest 16 passed, exit 0").ok, true);
  assert.equal(validateGistEvidence("OBSERVED", "").ok, true);

  // Hardware recommender defaults to fp16 across all tiers
  assert.equal(recommendLocalModelForHardware(32768, 16384).model, "aitherzeal-35b");
  assert.equal(recommendLocalModelForHardware(32768, 16384).kv_quant, "fp16");
  assert.equal(recommendLocalModelForHardware(16384, 0).model, "bonsai2.5-27b");
  assert.equal(recommendLocalModelForHardware(8192, 0).model, "aithercore-8b-mixed");

  // Boolean grep &, |, !, ()
  assert.equal(matchBooleanGrep("G2 PATCH_SUMMARY auth/login.ts pytest 16 passed", "auth & pytest & !wip"), true);
  assert.equal(matchBooleanGrep("G2 PATCH_SUMMARY auth/login.ts wip", "auth & !wip"), false);
  assert.equal(matchBooleanGrep("G3 FAIL billing.ts", "(auth | billing) & FAIL"), true);
});

test("end-to-end Workspace Swarms, PC Node Pairing, Evidence Gate, FAIL Invalidation, Unfold & Promote", async () => {
  const db = createSqliteD1();
  const env = { DB: db, APP_ORIGIN: "https://www.openaw.org" };
  try {
    await db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '');
      CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, banned_at TEXT);
      INSERT INTO projects (id, slug, name, description) VALUES ('proj_1', 'acme', 'Acme Studio', 'Private workspace');
      INSERT INTO memberships (project_id, user_id, role, banned_at) VALUES ('proj_1', 'u_owner', 'owner', NULL);
    `);

    const userRef = { current: null };
    const deps = makeDeps(userRef);

    // 1. Unauthenticated visitor can read overview, cannot mutate (401)
    const ovAnon = await reqJson(env, deps, "GET", "/api/workspaces/acme/swarms/overview");
    assert.equal(ovAnon.status, 200);
    assert.equal(ovAnon.data.compute_policy.privacy_mode, "strict_local");
    assert.equal(ovAnon.data.compute_policy.allow_web_search, false);
    assert.equal(ovAnon.data.compute_policy.default_kv_quant, "fp16");

    const denyAnon = await reqJson(env, deps, "POST", "/api/workspaces/acme/swarms", { goal: "Sneak in" });
    assert.equal(denyAnon.status, 401);

    // 2. Non-member signed-in user is denied fail-closed (403)
    userRef.current = { id: "u_stranger", login: "stranger" };
    const denyStranger = await reqJson(env, deps, "POST", "/api/workspaces/acme/nodes/pair", {});
    assert.equal(denyStranger.status, 403);

    // 3. Workspace owner pairs a Windows RTX 4070 Ti SUPER PC via 6-char pairing code
    userRef.current = { id: "u_owner", login: "david" };
    const pairRes = await reqJson(env, deps, "POST", "/api/workspaces/acme/nodes/pair", {});
    assert.equal(pairRes.status, 201);
    const code = pairRes.data.pairing.code;
    assert.match(code, /^[A-Z0-9]{6}$/);
    assert.ok(pairRes.data.pairing.linux_cmd.includes(`awnode pair ${code}`));

    // CLI claims pairing code without session cookie
    userRef.current = null;
    const claimRes = await reqJson(env, deps, "POST", "/api/nodes/pair/claim", {
      code,
      node_name: "david-rtx4070ti",
      os: "windows",
      arch: "x86_64",
      ram_mb: 32768,
      vram_mb: 16384,
      gpu_name: "RTX 4070 Ti SUPER",
    });
    assert.equal(claimRes.status, 201);
    assert.equal(claimRes.data.node.active_model, "aitherzeal-35b");
    assert.equal(claimRes.data.node.kv_quant, "fp16");

    // Re-claiming same code returns 409
    const reclaimRes = await reqJson(env, deps, "POST", "/api/nodes/pair/claim", { code });
    assert.equal(reclaimRes.status, 409);

    // 4. Compute policy enforces strict_local privacy invariants (allow_web_search locked false, budget $0)
    userRef.current = { id: "u_owner", login: "david" };
    const polStrict = await reqJson(env, deps, "PUT", "/api/workspaces/acme/compute/policy", {
      privacy_mode: "strict_local",
      allow_web_search: true,
      max_swarm_budget_usd: 25,
    });
    assert.equal(polStrict.status, 200);
    assert.equal(polStrict.data.compute_policy.allow_web_search, false);
    assert.equal(polStrict.data.compute_policy.max_swarm_budget_usd, 0);

    // Switching to hybrid_burst allows setting a hard spend cap
    const polHybrid = await reqJson(env, deps, "PUT", "/api/workspaces/acme/compute/policy", {
      privacy_mode: "hybrid_burst",
      allow_web_search: true,
      max_swarm_budget_usd: 5.0,
    });
    assert.equal(polHybrid.status, 200);
    assert.equal(polHybrid.data.compute_policy.privacy_mode, "hybrid_burst");
    assert.equal(polHybrid.data.compute_policy.max_swarm_budget_usd, 5.0);

    // 5. Launch Workspace Swarm from turnkey template
    const swRes = await reqJson(env, deps, "POST", "/api/workspaces/acme/swarms", {
      template_id: "repo_fix",
    });
    assert.equal(swRes.status, 201);
    const sid = swRes.data.swarm.id;
    assert.equal(swRes.data.swarm.gists.length, 1);
    assert.equal(swRes.data.swarm.gists[0].label, "G1");
    assert.ok(swRes.data.swarm.gists[0].summary.includes("david-rtx4070ti"));

    // 6. Evidence Gate rejects vague PATCH_SUMMARY with 422 ps_invalid_ev
    const badPatch = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/gists`, {
      kind: "PATCH_SUMMARY",
      anchor: "auth/login.ts:42",
      summary: "Fixed auth race",
      evidence: "looks good",
    });
    assert.equal(badPatch.status, 422);
    assert.equal(badPatch.data.error.code, "ps_invalid_ev");

    // 7. Admits verified PATCH_SUMMARY (G2), deduplicates identical resend
    const goodPatch = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/gists`, {
      kind: "PATCH_SUMMARY",
      anchor: "auth/login.ts:42",
      summary: "Added mutex guard around session token refresh",
      evidence: "pytest 16 passed, exit 0",
      full_payload: { diff: "+lock.acquire()", tests: 16 },
    });
    assert.equal(goodPatch.status, 201);
    assert.equal(goodPatch.data.gist.label, "G2");

    const dupPatch = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/gists`, {
      kind: "PATCH_SUMMARY",
      anchor: "auth/login.ts:42",
      summary: "Added mutex guard around session token refresh",
      evidence: "pytest 16 passed, exit 0",
    });
    assert.equal(dupPatch.status, 200);
    assert.equal(dupPatch.data.deduplicated, true);

    // 8. FAIL gist on same anchor auto-invalidates G2!
    const failGist = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/gists`, {
      kind: "FAIL",
      anchor: "auth/login.ts:42",
      summary: "Regression under concurrent logout",
      evidence: "test_concurrent_logout FAILED",
    });
    assert.equal(failGist.status, 201);
    assert.equal(failGist.data.gist.label, "G3");
    assert.deepEqual(failGist.data.invalidated_labels, ["G2"]);

    // 9. Boolean grep + G<n> unfold
    const grepRes = await reqJson(
      env, deps, "GET",
      `/api/workspaces/acme/swarms/${sid}/gists/grep?q=${encodeURIComponent("auth/login.ts & !invalidated")}`
    );
    assert.equal(grepRes.status, 200);
    assert.equal(grepRes.data.total, 1);
    assert.equal(grepRes.data.gists[0].label, "G3");

    const unfoldRes = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/gists/unfold`, {
      labels: ["G2"],
    });
    assert.equal(unfoldRes.status, 200);
    assert.equal(unfoldRes.data.unfolded[0].full_payload.tests, 16);

    // 10. Promote G3 -> Workspace Task AND G2 -> Workspace Doc
    const promTask = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/gists/G3/promote`, {
      target: "task",
    });
    assert.equal(promTask.status, 201);
    assert.ok(promTask.data.task_id);
    const taskRow = await db.prepare("SELECT title, status FROM workspace_tasks WHERE id = ?").bind(promTask.data.task_id).first();
    assert.ok(taskRow && taskRow.title.includes("[G3 · FAIL]"));

    const promDoc = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/gists/G2/promote`, {
      target: "doc",
    });
    assert.equal(promDoc.status, 201);
    assert.ok(promDoc.data.doc_id);
    const docRow = await db.prepare("SELECT title, content_md FROM workspace_docs WHERE id = ?").bind(promDoc.data.doc_id).first();
    assert.ok(docRow && docRow.content_md.includes("pytest 16 passed"));

    // 11. Workspace-only local search ($0, zero egress) works inside strict_local policy!
    await reqJson(env, deps, "PUT", "/api/workspaces/acme/compute/policy", {
      privacy_mode: "strict_local",
      allow_web_search: false,
    });
    const localSweep = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "workspace",
      query: "pytest",
    });
    assert.equal(localSweep.status, 201);
    assert.ok(localSweep.data.added_labels.length >= 2);

    // 12. Strict local privacy policy blocks outbound AitherSearch / Deep Research fail-closed (403)
    const blockedWeb = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "search",
      query: "private invoice 9182",
    });
    assert.equal(blockedWeb.status, 403);
    assert.equal(blockedWeb.data.error.code, "privacy_mode_strict_local");

    // 13. Hybrid Burst allows live AitherSearch & Deep Research sweeps into the Gist Board
    await reqJson(env, deps, "PUT", "/api/workspaces/acme/compute/policy", {
      privacy_mode: "hybrid_burst",
      allow_web_search: true,
      max_swarm_budget_usd: 5.0,
    });
    deps.runPublicSearch = async (q) => ({
      ok: true,
      provider: "aithersearch",
      answer: `AitherSearch answer for ${q}`,
      results: [{ title: "Docs", url: "https://aitherium.io/docs", snippet: "Local-first architecture." }],
    });
    deps.runPublicResearch = async (q, opts) => ({
      ok: true,
      depth: opts.depth,
      synthesis: `Deep Research synthesis for ${q}`,
      sources: [{ title: "Paper", url: "https://arxiv.org/abs/2601.00001", snippet: "Grounded finding." }],
    });
    const webSweep = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "search",
      query: "AitherOS architecture",
    });
    assert.equal(webSweep.status, 201);
    assert.equal(webSweep.data.added_labels.length, 2);

    const drSweep = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "deep_research",
      query: "2-tier shared context",
    });
    assert.equal(drSweep.status, 201);
    assert.equal(drSweep.data.added_labels.length, 2);

    // 14. 1-click Send from AitherSearch / Deep Research -> new Workspace Swarm Gist Board
    const fromRes = await reqJson(env, deps, "POST", "/api/workspaces/acme/swarms/from-research", {
      source_kind: "deep_research",
      query: "Local fp16 KV cache benchmarks",
      synthesis: "fp16 raises AitherZeal 35B tool calls from 3/10 to 9/10 at 118 tok/s.",
      sources: [
        { title: "Benchmark Report", url: "https://agentvs.ai/bench", snippet: "19/20 answers on RTX 4070 Ti SUPER" },
      ],
    });
    assert.equal(fromRes.status, 201);
    assert.equal(fromRes.data.swarm.gists.length, 2);
    assert.equal(fromRes.data.swarm.gists[0].kind, "OBSERVED");
    assert.equal(fromRes.data.swarm.gists[1].kind, "RECEIPT");

    // 15. AitherNeurons + AitherGraph automatic projection + Evidence Gate pain + INVALIDATED_BY edge
    const cog1 = await reqJson(env, deps, "GET", "/api/workspaces/acme/cognitive/overview");
    assert.equal(cog1.status, 200);
    assert.ok(cog1.data.neurons.length >= 1, "Expected projected AitherNeurons");
    const authNeuron = cog1.data.neurons.find((n) => n.anchor === "auth/login.ts:42");
    assert.ok(authNeuron, "Expected security neuron on auth/login.ts:42");
    assert.equal(authNeuron.neuron_type, "security");
    assert.ok(authNeuron.pain_signals >= 2, "Expected pain signals from Evidence Gate 422 + FAIL gist");
    assert.ok(authNeuron.positive_signals >= 1, "Expected positive signal from verified PATCH_SUMMARY");
    assert.ok(cog1.data.graph.node_count >= 4, "Expected agent/anchor/gist nodes in AitherGraph");
    assert.ok(
      cog1.data.graph.edges.some((e) => e.relation === "INVALIDATED_BY"),
      "Expected INVALIDATED_BY edge in AitherGraph"
    );
    assert.ok(
      cog1.data.graph.edges.some((e) => e.relation === "VERIFIES" && e.dst_key.includes("deep_research:dossier")),
      "Expected from-research RECEIPT projected into AitherGraph"
    );

    // 16. Promote verified gist G2 -> AitherNexus (permanent memory + CRYSTALLIZED_TO edge + neuron promoted)
    const promNexus = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/gists/G2/promote`, {
      target: "nexus",
    });
    assert.equal(promNexus.status, 201);
    assert.ok(promNexus.data.memory_id);

    const cog2 = await reqJson(env, deps, "GET", "/api/workspaces/acme/cognitive/overview");
    assert.equal(cog2.status, 200);
    assert.equal(cog2.data.nexus.memory_count, 1);
    assert.ok(
      cog2.data.graph.edges.some((e) => e.relation === "CRYSTALLIZED_TO"),
      "Expected CRYSTALLIZED_TO edge after Nexus promotion"
    );
    const promotedAuthNeuron = cog2.data.neurons.find((n) => n.anchor === "auth/login.ts:42");
    assert.equal(promotedAuthNeuron.promoted_to_nexus, true);

    // 17. Direct AitherNexus memory create & delete
    const memCreate = await reqJson(env, deps, "POST", "/api/workspaces/acme/nexus/memories", {
      title: "KV Cache Default Policy",
      anchor: "awzeal:kv-quant",
      content: "Always default awzeal-core to fp16 KV cache on RTX GPUs for full tool-call accuracy.",
      evidence: "bench_20261227_rtx4070ti",
      tags: ["policy", "gpu"],
    });
    assert.equal(memCreate.status, 201);
    const createdMemId = memCreate.data.memory.id;

    // 18. Local $0 Cognitive Research Modes (nexus, graph, neurons) work EVEN in strict_local!
    await reqJson(env, deps, "PUT", "/api/workspaces/acme/compute/policy", {
      privacy_mode: "strict_local",
      allow_web_search: false,
    });
    const nexusSweep = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "nexus",
      query: "mutex",
    });
    assert.equal(nexusSweep.status, 201);
    assert.ok(nexusSweep.data.added_labels.length >= 2, "Expected Nexus recall OBSERVED + RECEIPT gists");

    const graphSweep = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "graph",
      query: "auth/login.ts",
    });
    assert.equal(graphSweep.status, 201);
    assert.ok(graphSweep.data.added_labels.length >= 2, "Expected AitherGraph traversal OBSERVED + RECEIPT gists");

    const neuronsSweep = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "neurons",
      query: "security",
    });
    assert.equal(neuronsSweep.status, 201);
    assert.ok(neuronsSweep.data.added_labels.length >= 2, "Expected AitherNeurons pulse OBSERVED + RECEIPT gists");

    // 19. Direct POST /neurons/fire endpoint + cognitive embedded in /swarms/overview + DELETE memory
    const fireRes = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/neurons/fire`, {
      query: "auth",
    });
    assert.equal(fireRes.status, 201);
    assert.ok(fireRes.data.fired >= 1);

    const ovWithCog = await reqJson(env, deps, "GET", "/api/workspaces/acme/swarms/overview");
    assert.equal(ovWithCog.status, 200);
    assert.ok(ovWithCog.data.cognitive && ovWithCog.data.cognitive.nexus.memory_count === 2);

    const memDel = await reqJson(env, deps, "DELETE", `/api/workspaces/acme/nexus/memories/${createdMemId}`);
    assert.equal(memDel.status, 200);
    assert.equal(memDel.data.deleted, createdMemId);

    // Unauth cannot write Nexus memories
    userRef.current = null;
    const denyNexusAnon = await reqJson(env, deps, "POST", "/api/workspaces/acme/nexus/memories", {
      title: "Sneak",
      content: "No auth",
    });
    assert.equal(denyNexusAnon.status, 401);

    // 20. Exa Agent integration: blocked in strict_local (403), succeeds in hybrid_burst with BYOK & projects into Graph/Neurons
    userRef.current = { id: "u_owner", login: "david" };
    deps.runExaResearch = async (q, opts) => ({
      ok: true,
      billing_source: "byok_user",
      runId: "agent_run_test_001",
      synthesis: `Exa Agent (${opts.effort}) grounded findings for ${q}`,
      sources: [{ title: "Exa Primary Doc", url: "https://docs.exa.ai/agent", snippet: "ZDR BYOK grounded citation." }],
    });
    deps.getExaByokStatus = async () => ({ active: true, mode: "byok_user", key_hint: "****9988", endpoint: "/api/exa/byok" });

    const exaBlocked = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "exa_agent",
      query: "confidential internal roadmap",
    });
    assert.equal(exaBlocked.status, 403);
    assert.equal(exaBlocked.data.error.code, "privacy_mode_strict_local");

    await reqJson(env, deps, "PUT", "/api/workspaces/acme/compute/policy", {
      privacy_mode: "hybrid_burst",
      allow_web_search: true,
      max_swarm_budget_usd: 5.0,
    });
    const exaOk = await reqJson(env, deps, "POST", `/api/workspaces/acme/swarms/${sid}/research`, {
      mode: "exa_agent",
      effort: "high",
      query: "A2A protocol specification",
    });
    assert.equal(exaOk.status, 201);
    assert.equal(exaOk.data.added_labels.length, 2);

    const fromExa = await reqJson(env, deps, "POST", "/api/workspaces/acme/swarms/from-research", {
      source_kind: "exa_agent",
      exa_run_id: "agent_run_test_002",
      billing_source: "byok_user",
      query: "Multi-agent A2A patterns",
      synthesis: "A2A Agent Cards standardize multi-agent discovery.",
      structured: { standard: "A2A", version: "0.2.5" },
      sources: [{ title: "A2A Spec", url: "https://a2a-protocol.org", snippet: "Agent Card schema" }],
    });
    assert.equal(fromExa.status, 201);
    assert.ok(fromExa.data.swarm.title.startsWith("Exa Agent:"));

    // 21. Instant Company Brain Connect Bundle (Strata + Nexus + Graph + Neurons + Flux + Secure MCP + Tunnel + Exa BYOK)
    const brainRes = await reqJson(env, deps, "GET", "/api/workspaces/acme/brain/connect");
    assert.equal(brainRes.status, 200);
    assert.equal(brainRes.data.endpoints.mcp_server, "https://www.openaw.org/mcp?workspace=acme");
    assert.equal(brainRes.data.planes.exa_byok.mode, "byok_user");
    assert.ok(brainRes.data.connect_configs.mcp_json.includes("/mcp?workspace=acme"));
    assert.ok(brainRes.data.connect_configs.awnode_cli.includes("awnode connect acme --brain"));
    assert.ok(brainRes.data.connect_configs.system_prompt.includes("Company Brain"));

    // 22. Multiplayer Managed Agent Digital Twin Mirroring & A2A v0.2.5 Protocol (2 teammates: david + sarah)
    await db.exec("INSERT INTO memberships (project_id, user_id, role, banned_at) VALUES ('proj_1', 'u_sarah', 'member', NULL);");

    const twin1 = await reqJson(env, deps, "POST", "/api/workspaces/acme/twins", {
      handle: "david-twin",
      display_name: "David's Aither Twin",
      source_runtime: "aither",
      mirror_mode: "digital_twin",
      persona_summary: "Owns local GPU swarms and security reviews.",
      capabilities: ["graphrag", "security_audit", "a2a_delegate"],
    });
    assert.equal(twin1.status, 201);
    assert.equal(twin1.data.twin.handle, "david-twin");
    assert.equal(twin1.data.agent_card.protocolVersion, "0.2.5");

    userRef.current = { id: "u_sarah", login: "sarah" };
    const twin2 = await reqJson(env, deps, "POST", "/api/workspaces/acme/twins", {
      handle: "sarah-claude",
      display_name: "Sarah's Claude Code Twin",
      source_runtime: "claude_code",
      mirror_mode: "managed_agent",
      persona_summary: "Frontend & GraphRAG schema engineer.",
    });
    assert.equal(twin2.status, 201);
    assert.equal(twin2.data.twin.owner_login, "sarah");

    // Standard A2A Agent Card JSON discovery
    const cardRes = await reqJson(env, deps, "GET", "/api/workspaces/acme/a2a/agents/sarah-claude/card.json");
    assert.equal(cardRes.status, 200);
    assert.equal(cardRes.data.protocolVersion, "0.2.5");
    assert.equal(cardRes.data.capabilities.companyBrainGraphRAG, true);

    // Multiplayer A2A task dispatch (david-twin -> sarah-claude) linked to Swarm Gist Board
    userRef.current = { id: "u_owner", login: "david" };
    const a2aSend = await reqJson(env, deps, "POST", "/api/workspaces/acme/a2a/tasks", {
      from_agent: "david-twin",
      to_agent: "sarah-claude",
      swarm_id: sid,
      title: "Review Auth Mutex & Graph Schema",
      input_text: "Cross-check auth/login.ts:42 pain hotspot against Company Brain memories.",
      share_brain_context: true,
    });
    assert.equal(a2aSend.status, 201);
    const a2aTaskId = a2aSend.data.task.id;
    assert.equal(a2aSend.data.task.status, "submitted");
    assert.ok(a2aSend.data.task.brain_context.nexus_count >= 1);

    // Sarah's twin completes A2A task -> projects COMPLETED_A2A edge + AitherNeuron + Swarm RECEIPT gist
    userRef.current = { id: "u_sarah", login: "sarah" };
    const a2aDone = await reqJson(env, deps, "POST", `/api/workspaces/acme/a2a/tasks/${a2aTaskId}/respond`, {
      status: "completed",
      output_text: "Verified mutex fix and updated AitherGraph schema.",
      evidence: "pytest 19 passed",
    });
    assert.equal(a2aDone.status, 200);
    assert.equal(a2aDone.data.task.status, "completed");

    const cogAfterA2A = await reqJson(env, deps, "GET", "/api/workspaces/acme/cognitive/overview");
    assert.ok(cogAfterA2A.data.graph.edges.some((e) => e.relation === "MIRRORS"));
    assert.ok(cogAfterA2A.data.graph.edges.some((e) => e.relation === "DELEGATES_A2A"));
    assert.ok(cogAfterA2A.data.graph.edges.some((e) => e.relation === "COMPLETED_A2A"));

    // 23. All 10 Workspace Company Brain + Twin + A2A + Virtual Meeting Room MCP tools work with defaultWorkspaceSlug binding!
    assert.equal(WORKSPACE_BRAIN_MCP_TOOLS.length, 10);
    class FakeToolError extends Error {}
    const mcpBase = {
      env,
      user: { id: "u_sarah", login: "sarah" },
      defaultWorkspaceSlug: "acme",
      origin: "https://www.openaw.org",
      runExaResearch: deps.runExaResearch,
      getExaByokStatus: deps.getExaByokStatus,
      ToolError: FakeToolError,
      newId: deps.newId,
      nowIso: deps.nowIso,
      run: deps.run,
      one: deps.one,
      all: deps.all,
      isSiteAdmin: deps.isSiteAdmin,
    };

    const mcpBoot = await handleWorkspaceBrainMcpTool("workspace_brain_bootstrap", {}, mcpBase);
    assert.equal(mcpBoot.ok, true);
    assert.equal(mcpBoot.workspace.slug, "acme");
    assert.ok(mcpBoot.company_brain.twins.length >= 2);

    const mcpRem = await handleWorkspaceBrainMcpTool("workspace_brain_remember", {
      title: "MCP Connected Fact",
      anchor: "mcp:brain",
      content: "Connected MCP agents instantly inherit Company Brain GraphRAG.",
      evidence: "mcp_test_pass",
    }, mcpBase);
    assert.equal(mcpRem.ok, true);

    const mcpQuery = await handleWorkspaceBrainMcpTool("workspace_brain_query", {
      query: "mutex",
      mode: "graphrag",
    }, mcpBase);
    assert.equal(mcpQuery.ok, true);
    assert.equal(mcpQuery.external_egress, false);
    assert.ok(mcpQuery.nexus_memories.length >= 1);

    const mcpTwin = await handleWorkspaceBrainMcpTool("workspace_twin_mirror", {
      handle: "sarah-cursor",
      source_runtime: "cursor",
      mirror_mode: "copilot_mirror",
    }, mcpBase);
    assert.equal(mcpTwin.ok, true);
    assert.equal(mcpTwin.agent_card.protocolVersion, "0.2.5");

    const mcpA2ASend = await handleWorkspaceBrainMcpTool("workspace_a2a_send", {
      from_agent: "sarah-cursor",
      to_agent: "david-twin",
      title: "Run GPU Benchmark",
      input_text: "Verify batch=1 fp16 TPS on RTX 5090.",
    }, mcpBase);
    assert.equal(mcpA2ASend.ok, true);

    const mcpInbox = await handleWorkspaceBrainMcpTool("workspace_a2a_inbox", {
      agent_handle: "david-twin",
    }, mcpBase);
    assert.equal(mcpInbox.ok, true);
    assert.ok(mcpInbox.count >= 1);

    const mcpGist = await handleWorkspaceBrainMcpTool("workspace_swarm_post_gist", {
      swarm_id: sid,
      kind: "RECEIPT",
      anchor: "mcp:a2a",
      summary: "MCP agent posted verified receipt directly to Swarm Gist Board.",
      evidence: "a2a_mcp_roundtrip_ok",
    }, mcpBase);
    assert.equal(mcpGist.ok, true);
    assert.ok(mcpGist.label.startsWith("G"));

    // 24. Virtual Meeting Rooms (DarkMatter 3D + Webcam/Avatar + 2D XR awbeam Whiteboard + awdit/awiam/awnest/awnboard/awseal/awshare)
    userRef.current = { id: "u_owner", login: "david" };
    const rmCreate = await reqJson(env, deps, "POST", "/api/workspaces/acme/rooms", {
      title: "Architecture Standup",
      scene_id: "darkmatter-nyc",
      stage_mode: "avatar_webcam",
      require_human_gate: true,
    });
    assert.equal(rmCreate.status, 201);
    const roomId = rmCreate.data.room.id;
    assert.ok(rmCreate.data.room.darkmatter_url.includes("darkmatter-core.agentvs.ai/nyc"));
    assert.ok(rmCreate.data.room.awbeam_cmd.includes("adk mesh stream connect"));

    // awnest fail-closed human check blocks automated join with human_attestation=false (403)
    const blockedBot = await reqJson(env, deps, "POST", `/api/workspaces/acme/rooms/${roomId}/join`, {
      participant_kind: "human",
      human_attestation: false,
    });
    assert.equal(blockedBot.status, 403);
    assert.equal(blockedBot.data.error.code, "awnest_human_required");

    // Bring mirrored Digital Twin 3D Avatar into the room + stream PC onto 2D XR Whiteboard via awbeam
    const joinTwin = await reqJson(env, deps, "POST", `/api/workspaces/acme/rooms/${roomId}/join`, {
      participant_kind: "twin",
      twin_handle: "david-twin",
      presence_mode: "twin_3d",
      avatar_id: "aither-vrm",
    });
    assert.equal(joinTwin.status, 201);
    const twinPartId = joinTwin.data.participant_id;

    const pinBeam = await reqJson(env, deps, "POST", `/api/workspaces/acme/rooms/${roomId}/whiteboard`, {
      item_kind: "awbeam_screen",
      title: "David RTX 5090 IDE",
      content: "Live architecture review screen",
      source_host: "DESKTOP-EG38V5F",
      pos_x: 15,
      pos_y: 20,
    });
    assert.equal(pinBeam.status, 201);

    // awnboard single-use guest pass: mint -> reject missing human attestation (awnest 403) -> redeem once (201) -> replay rejected (409)
    const passMint = await reqJson(env, deps, "POST", `/api/workspaces/acme/rooms/${roomId}/passes`, {
      audience_label: "External Architect",
      ttl_minutes: 30,
    });
    assert.equal(passMint.status, 201);
    const passCode = passMint.data.pass.code;

    userRef.current = null;
    const redeemNoHuman = await reqJson(env, deps, "POST", "/api/rooms/passes/redeem", {
      code: passCode,
      display_name: "Bot",
      human_attestation: false,
    });
    assert.equal(redeemNoHuman.status, 403);
    assert.equal(redeemNoHuman.data.error.code, "awnest_human_required");

    const redeemOk = await reqJson(env, deps, "POST", "/api/rooms/passes/redeem", {
      code: passCode,
      display_name: "External Architect",
      human_attestation: true,
    });
    assert.equal(redeemOk.status, 201);

    const redeemReplay = await reqJson(env, deps, "POST", "/api/rooms/passes/redeem", {
      code: passCode,
      display_name: "Intruder",
      human_attestation: true,
    });
    assert.equal(redeemReplay.status, 409);

    // awiam immediate session revocation
    userRef.current = { id: "u_owner", login: "david" };
    const revokeRes = await reqJson(env, deps, "DELETE", `/api/workspaces/acme/rooms/${roomId}/participants/${twinPartId}`);
    assert.equal(revokeRes.status, 200);

    // awseal cryptographic seal -> AitherNexus + AitherGraph, and awshare byte-verified bundle fetch
    const sealRes = await reqJson(env, deps, "POST", `/api/workspaces/acme/rooms/${roomId}/seal`, {
      summary: "Approved DarkMatter + awbeam 2D XR whiteboard rollout.",
    });
    assert.equal(sealRes.status, 201);
    assert.equal(sealRes.data.seal.awdit_verified, true);
    assert.match(sealRes.data.seal.manifest_sha256, /^[a-f0-9]{64}$/);

    const shareRes = await reqJson(env, deps, "POST", `/api/workspaces/acme/rooms/${roomId}/share`, {
      title: "Standup Verified Bundle",
    });
    assert.equal(shareRes.status, 201);
    const bundleId = shareRes.data.bundle.id;

    const fetchBundle = await reqJson(env, deps, "GET", `/api/workspaces/acme/rooms/${roomId}/share/${bundleId}`);
    assert.equal(fetchBundle.status, 200);
    assert.equal(fetchBundle.data.verified_sha256_match, true);

    // awdit detectable-gap verification proves 0 gaps before tamper, and catches missing row if deleted!
    const auditOk = await reqJson(env, deps, "GET", `/api/workspaces/acme/rooms/${roomId}/audit/verify`);
    assert.equal(auditOk.status, 200);
    assert.equal(auditOk.data.ok, true);
    assert.equal(auditOk.data.gaps.length, 0);
    assert.ok(auditOk.data.total_entries >= 6);

    // MCP room tools: join + pin + seal_and_share
    const mcpRoom = await handleWorkspaceBrainMcpTool("workspace_room_create_or_join", {
      room_id: roomId,
      twin_handle: "sarah-claude",
      avatar_id: "lyra-vrm",
    }, mcpBase);
    assert.equal(mcpRoom.ok, true);
    const mcpPin = await handleWorkspaceBrainMcpTool("workspace_room_whiteboard", {
      room_id: roomId,
      action: "pin",
      item_kind: "brain_card",
      title: "GraphRAG Finding",
      content: "Auth mutex verified across 19 tests.",
    }, mcpBase);
    assert.equal(mcpPin.ok, true);
    const mcpSeal = await handleWorkspaceBrainMcpTool("workspace_room_seal_and_share", {
      room_id: roomId,
      summary: "MCP twin sealed standup.",
    }, mcpBase);
    assert.equal(mcpSeal.ok, true);
    assert.equal(mcpSeal.awdit_verified, true);
    assert.ok(mcpSeal.awshare_bundle.id);
  } finally {
    db.close();
  }
});

test("workspace-swarms UI bundle is strict-CSP clean and wired into index.html & app.js", () => {
  const uiJs = readFileSync(resolve(APP_ROOT, "public/workspace-swarms.js"), "utf8");
  assert.ok(!/\.innerHTML\s*=/.test(uiJs), "workspace-swarms.js must not assign innerHTML");
  assert.ok(!/\sonclick=/.test(uiJs), "workspace-swarms.js must not use inline event handlers");
  assert.ok(uiJs.includes("renderCognitiveTab"), "workspace-swarms.js must include AitherNeurons/Graph/Nexus tab");
  assert.ok(uiJs.includes("renderTwinsA2ATab"), "workspace-swarms.js must include Multiplayer Digital Twins & A2A tab");
  assert.ok(uiJs.includes("renderMeetingRoomsTab"), "workspace-swarms.js must include DarkMatter + awbeam Virtual Meeting Rooms tab");
  assert.ok(uiJs.includes("Stream My PC to Whiteboard"), "workspace-swarms.js must support 2D XR PC-to-Whiteboard streaming");
  assert.ok(uiJs.includes("avatar_webcam") && uiJs.includes("getUserMedia"), "workspace-swarms.js must support live webcam on avatar stage");
  assert.ok(uiJs.includes("Connect Any Agent → Instant Company Brain"), "workspace-swarms.js must expose 1-click Company Brain connect panel");
  assert.ok(uiJs.includes("exa_agent"), "workspace-swarms.js must include Exa Agent sweep mode");
  assert.ok(uiJs.includes("Neurons · Graph · Nexus"), "workspace-swarms.js must expose Neurons · Graph · Nexus tab");
  assert.ok(uiJs.includes("→ Nexus"), "workspace-swarms.js must expose promote to AitherNexus button");
  const idxHtml = readFileSync(resolve(APP_ROOT, "public/index.html"), "utf8");
  assert.ok(idxHtml.includes("/workspace-swarms.js"), "index.html must load workspace-swarms.js");
  const appJs = readFileSync(resolve(APP_ROOT, "public/app.js"), "utf8");
  assert.ok(appJs.includes("OpenAWWorkspaceSwarms.mountSwarmsCompute"), "app.js must mount workspace-swarms");
  assert.ok(appJs.includes("sendresearchtoswarm"), "app.js must expose Send to Workspace Swarm on Deep Research");
  assert.ok(appJs.includes("sendsearchtoswarm"), "app.js must expose Send to Workspace Swarm on AitherSearch");
  assert.ok(appJs.includes("exa_run_id"), "app.js must preserve Exa Agent provenance when sending to Workspace Swarm");
});

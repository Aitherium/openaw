// node --test cloudflare/openaw-app/test/workspace-exa.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import worker, { handlePublicSearch } from "../src/worker.js";
import {
  EXA_LLM_SYSTEM_PROMPT_GUIDANCE,
  EXA_MCP_TOOLS,
  ExaValidationError,
  buildExaAgentRunRequest,
  buildExaContentsRequest,
  buildExaSearchRequest,
  handleExaMcpTool,
  handleExaRoute,
  runExaContents,
  runExaSearch,
  startExaAgentRun,
  getExaAgentRun
} from "../src/workspace-exa.js";
import { SEARCH_OBJECTIVE_TOOL_DESCRIPTION } from "exa-js";

const EXA_ENV = {
  APP_ORIGIN: "https://openaw-preview.aitherium.com",
  API_ORIGIN: "https://api.aitherium.com",
  EXA_API_KEY: "exa_sk_test_fake_key_000000",
  RL_WRITE: { async limit() { return { success: true }; } }
};

test("buildExaSearchRequest emits minimal canonical shape with no boilerplate fields", () => {
  const { query, options } = buildExaSearchRequest({
    query: "latest developments in LLMs",
    objective: "Find primary papers and announcements from the past month."
  });
  assert.equal(query, "latest developments in LLMs");
  assert.deepEqual(options, {
    type: "auto",
    objective: "Find primary papers and announcements from the past month.",
    contents: { highlights: true }
  });
  assert.equal("numResults" in options, false);
  assert.equal("includeDomains" in options, false);
  assert.equal("maxAgeHours" in options, false);
});

test("buildExaSearchRequest enforces primary source prefix opt-in, lite rules, and no content stacking", () => {
  const prefixed = buildExaSearchRequest({
    query: "MiCA reporting requirements for crypto-asset service providers",
    preferPrimarySource: true
  });
  assert.equal(
    prefixed.query,
    "Prefer a specific primary or official answer page. MiCA reporting requirements for crypto-asset service providers"
  );

  assert.throws(
    () => buildExaSearchRequest({ query: "q", type: "lite", outputSchema: { type: "object" } }),
    ExaValidationError
  );
  assert.throws(
    () => buildExaSearchRequest({ query: "q", contents: { highlights: true, text: true } }),
    ExaValidationError
  );
  assert.throws(
    () =>
      buildExaSearchRequest({
        query: "q",
        contents: { highlights: true, maxAgeHours: 0, snapshotAsOf: "2026-01-01T00:00:00Z" }
      }),
    ExaValidationError
  );
});

test("buildExaContentsRequest uses top-level content controls and enforces subpage batch limit", () => {
  const req = buildExaContentsRequest({ urls: ["https://exa.ai/docs"] });
  assert.deepEqual(req.options, { text: true });

  assert.throws(
    () => buildExaContentsRequest({ urls: ["https://exa.ai/docs"], text: true, highlights: true }),
    ExaValidationError
  );
  assert.throws(
    () =>
      buildExaContentsRequest({
        urls: Array.from({ length: 13 }, (_, i) => `https://example.org/${i}`),
        subpages: 8
      }),
    ExaValidationError
  );
});

test("buildExaAgentRunRequest sets explicit effort and enforces budget constraints", () => {
  const autoReq = buildExaAgentRunRequest({
    query: "Find 5 agent eval tools",
    maxCostDollars: 4
  });
  assert.equal(autoReq.effort, "auto");
  assert.deepEqual(autoReq.budget, { maxCostDollars: 4 });

  assert.throws(
    () => buildExaAgentRunRequest({ query: "test", effort: "high", maxCostDollars: 5 }),
    ExaValidationError
  );
  assert.throws(
    () => buildExaAgentRunRequest({ query: "test", effort: "auto", maxDurationSeconds: 600 }),
    ExaValidationError
  );
  const ultraReq = buildExaAgentRunRequest({
    query: "exhaustive survey",
    effort: "ultra",
    maxCostDollars: 15,
    maxDurationSeconds: 600
  });
  assert.equal(ultraReq.effort, "ultra");
  assert.deepEqual(ultraReq.budget, { maxCostDollars: 15, maxDurationSeconds: 600 });
});

test("runExaSearch sends canonical POST /search via exa-js and normalizes highlights", async () => {
  let capturedUrl = "";
  let capturedBody = null;
  let capturedKey = "";
  const mockFetch = async (url, init) => {
    capturedUrl = String(url);
    capturedKey = init.headers["x-api-key"] || (init.headers.get && init.headers.get("x-api-key")) || "";
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        requestId: "req_exa_1",
        results: [
          {
            id: "https://www.openaw.org",
            title: "openAW — Open Access World",
            url: "https://www.openaw.org",
            highlights: ["openAW exposes a Streamable HTTP MCP server at /mcp."]
          }
        ]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const out = await runExaSearch(
    {
      query: "openaw mcp server",
      objective: "Find the openAW MCP endpoint path and capabilities."
    },
    EXA_ENV,
    mockFetch
  );
  assert.equal(capturedUrl, "https://api.exa.ai/search");
  assert.equal(capturedKey, EXA_ENV.EXA_API_KEY);
  assert.equal(capturedBody.type, "auto");
  assert.equal(capturedBody.objective, "Find the openAW MCP endpoint path and capabilities.");
  assert.deepEqual(capturedBody.contents, { highlights: true });
  assert.equal(out.provider, "exa");
  assert.equal(out.results.length, 1);
  assert.match(out.results[0].snippet, /Streamable HTTP MCP/);
});

test("runExaContents returns annotated statuses and verifiedLiveUrls for maxAgeHours=0", async () => {
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        requestId: "req_contents_1",
        results: [{ id: "https://exa.ai/docs", url: "https://exa.ai/docs", text: "Exa documentation" }],
        statuses: [
          { id: "https://exa.ai/docs", status: "success", source: "crawled" },
          { id: "https://dead.example/x", status: "error", error: { tag: "CRAWL_NOT_FOUND" } },
          { id: "https://blocked.example/y", status: "error", error: { tag: "SOURCE_NOT_AVAILABLE" } }
        ]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );

  const out = await runExaContents(
    { urls: ["https://exa.ai/docs", "https://dead.example/x", "https://blocked.example/y"], maxAgeHours: 0 },
    EXA_ENV,
    mockFetch
  );
  assert.equal(out.failedCount, 2);
  assert.deepEqual(out.verifiedLiveUrls, ["https://exa.ai/docs"]);
  assert.match(out.statuses[1].guidance, /search for another URL/i);
  assert.match(out.statuses[2].guidance, /retrying will not help/i);
});

test("Exa Agent run exposes output.grounding only on completed and surfaces error on failed", async () => {
  const mockFetch = async (url, init) => {
    const u = String(url);
    if (u === "https://api.exa.ai/agent/runs" && init.method === "POST") {
      return new Response(
        JSON.stringify({ id: "agent_run_01abc", status: "running", effort: "auto" }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u === "https://api.exa.ai/agent/runs/agent_run_01abc") {
      return new Response(
        JSON.stringify({
          id: "agent_run_01abc",
          status: "completed",
          effort: "auto",
          stopReason: "schema_satisfied",
          costDollars: { total: 0.08 },
          output: {
            text: "Summary of findings",
            structured: { verdict: "ready" },
            grounding: [{ field: "verdict", citations: [{ url: "https://exa.ai/docs", title: "Exa Docs" }] }]
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u === "https://api.exa.ai/agent/runs/agent_run_02fail") {
      return new Response(
        JSON.stringify({ id: "agent_run_02fail", status: "failed", effort: "auto", error: "budget exhausted" }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    throw new Error("unexpected fetch: " + u);
  };

  const started = await startExaAgentRun({ query: "research openaw", effort: "auto" }, EXA_ENV, mockFetch);
  assert.equal(started.id, "agent_run_01abc");
  assert.equal(started.status, "running");
  assert.equal(started.output, undefined);

  const done = await getExaAgentRun("agent_run_01abc", EXA_ENV, mockFetch);
  assert.equal(done.ok, true);
  assert.equal(done.status, "completed");
  assert.equal(done.output.text, "Summary of findings");
  assert.equal(done.output.grounding.length, 1);

  const failed = await getExaAgentRun("agent_run_02fail", EXA_ENV, mockFetch);
  assert.equal(failed.ok, false);
  assert.equal(failed.status, "failed");
  assert.equal(failed.output, undefined);
  assert.match(String(failed.error), /budget exhausted/);
});

test("MCP discovery includes Exa web_search with verbatim objective description and LLM system prompt guidance", async () => {
  const res = await worker.fetch(new Request("https://openaw-preview.aitherium.com/.well-known/mcp.json"), EXA_ENV, {});
  assert.equal(res.status, 200);
  const md = await res.json();
  assert.ok(md.instructions.includes(EXA_LLM_SYSTEM_PROMPT_GUIDANCE));

  const webSearchTool = md.tools.find((t) => t.name === "web_search");
  assert.ok(webSearchTool, "web_search MCP tool must be registered");
  assert.deepEqual(webSearchTool.inputSchema.required, ["query", "objective"]);
  assert.equal(webSearchTool.inputSchema.properties.objective.description, SEARCH_OBJECTIVE_TOOL_DESCRIPTION);

  assert.ok(md.tools.some((t) => t.name === "get_web_contents"));
  assert.ok(md.tools.some((t) => t.name === "deep_research_start"));
  assert.ok(md.tools.some((t) => t.name === "deep_research_status"));
});

test("GET /api/exa/status reports non-secret Exa readiness and POST /api/search honors provider='exa'", async () => {
  const stRes = await worker.fetch(new Request("https://openaw-preview.aitherium.com/api/exa/status"), EXA_ENV, {});
  assert.equal(stRes.status, 200);
  const st = await stRes.json();
  assert.equal(st.configured, true);
  assert.equal(st.llm_system_prompt_guidance, EXA_LLM_SYSTEM_PROMPT_GUIDANCE);
  assert.equal(JSON.stringify(st).includes(EXA_ENV.EXA_API_KEY), false);

  const mockFetch = async (url) => {
    assert.equal(String(url), "https://api.exa.ai/search");
    return new Response(
      JSON.stringify({
        requestId: "req_direct_exa",
        results: [{ title: "Exa Result", url: "https://exa.ai", highlights: ["Direct Exa edge hit"] }]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const sReq = new Request("https://openaw-preview.aitherium.com/api/search", {
    method: "POST",
    headers: { origin: "https://openaw-preview.aitherium.com", "content-type": "application/json" },
    body: JSON.stringify({
      query: "agentic web search",
      objective: "Return primary docs for agentic search.",
      provider: "exa"
    })
  });
  const sRes = await handlePublicSearch(sReq, EXA_ENV, new URL(sReq.url), mockFetch);
  assert.equal(sRes.status, 200);
  const sBody = await sRes.json();
  assert.equal(sBody.provider, "exa");
  assert.equal(sBody.results[0].title, "Exa Result");
});

function makeMockByokD1() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (/INSERT INTO exa_user_byok/i.test(sql)) {
                const [user_id, ciphertext_b64, iv_b64, key_hint, updated_at] = args;
                rows.set(user_id, { user_id, ciphertext_b64, iv_b64, key_hint, updated_at });
              } else if (/DELETE FROM exa_user_byok/i.test(sql)) {
                rows.delete(args[0]);
              }
              return { success: true };
            },
            async first() {
              if (/FROM exa_user_byok WHERE user_id/i.test(sql)) {
                return rows.get(args[0]) || null;
              }
              return null;
            }
          };
        },
        async run() {
          return { success: true };
        }
      };
    }
  };
}

test("Exa BYOK supports per-request X-Exa-Api-Key header, encrypted AES-GCM D1 vault, and ZDR cache isolation", async () => {
  const db = makeMockByokD1();
  const byokEnv = {
    APP_ORIGIN: "https://openaw-preview.aitherium.com",
    SESSION_SECRET: "test-master-secret-at-least-32-chars-long",
    DB: db,
    RL_WRITE: { async limit() { return { success: true }; } }
  };
  const userA = { id: "usr_alice", login: "alice" };
  const userB = { id: "usr_bob", login: "bob" };
  const userKey = "exa_sk_alice_private_byok_key_9876";
  const headerKey = "exa_sk_header_override_key_4321";

  let indexedCount = 0;
  let lastSeenKey = "";
  const mockFetch = async (url, init) => {
    lastSeenKey = init.headers["x-api-key"] || (init.headers.get && init.headers.get("x-api-key")) || "";
    return new Response(
      JSON.stringify({
        requestId: "req_byok_1",
        results: [{ title: "Private Hit", url: "https://exa.ai/docs", highlights: ["ZDR hit"] }]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const deps = (u) => ({
    json: (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } }),
    errorResponse: (s, c, m) => new Response(JSON.stringify({ error: { code: c, message: m } }), { status: s }),
    readJson: async (r) => r.json(),
    requireComputeAuth: async () => null,
    sessionUser: async () => u,
    tokenUser: async () => u,
    indexIntoEdgeWorldModel: async () => { indexedCount += 1; },
    fetchImpl: mockFetch
  });

  // 1. Save Alice's BYOK key via PUT /api/exa/byok (encrypted at rest, never echoed)
  const putReq = new Request("https://openaw-preview.aitherium.com/api/exa/byok", {
    method: "PUT",
    headers: { origin: "https://openaw-preview.aitherium.com", "content-type": "application/json" },
    body: JSON.stringify({ api_key: userKey, verify: true })
  });
  const putRes = await handleExaRoute(putReq, byokEnv, {}, new URL(putReq.url), deps(userA));
  assert.equal(putRes.status, 200);
  const putBody = await putRes.json();
  assert.equal(putBody.configured, true);
  assert.equal(putBody.verified, true);
  assert.equal(putBody.key_hint, "****9876");
  assert.equal(JSON.stringify(putBody).includes(userKey), false);
  // Stored row must be ciphertext, not plaintext
  assert.equal(db.rows.get("usr_alice").ciphertext_b64.includes(userKey), false);

  // 2. Alice's search automatically uses her saved BYOK key (no platform EXA_API_KEY set) & skips public WorldModel index
  const sReq = new Request("https://openaw-preview.aitherium.com/api/exa/search", {
    method: "POST",
    headers: { origin: "https://openaw-preview.aitherium.com", "content-type": "application/json" },
    body: JSON.stringify({ query: "confidential audit", objective: "Find relevant standards." })
  });
  const sRes = await handleExaRoute(sReq, byokEnv, {}, new URL(sReq.url), deps(userA));
  assert.equal(sRes.status, 200);
  const sBody = await sRes.json();
  assert.equal(sBody.billing_source, "byok_user");
  assert.equal(lastSeenKey, userKey);
  assert.equal(indexedCount, 0);

  // 3. Per-request X-Exa-Api-Key header overrides saved user key AND works on MCP tools
  const mcpOut = await handleExaMcpTool(
    "web_search",
    { query: "latest ai chip news", objective: "Rank primary vendor announcements first." },
    { env: byokEnv, ctx: {}, user: userA, exaByokKey: headerKey, ToolError: Error, indexIntoEdgeWorldModel: async () => { indexedCount += 1; }, fetchImpl: mockFetch }
  );
  assert.equal(mcpOut.billing_source, "byok_header");
  assert.equal(lastSeenKey, headerKey);
  assert.equal(indexedCount, 0);

  // 4. Bob cannot read or use Alice's key (cross-user isolation)
  const bobGet = new Request("https://openaw-preview.aitherium.com/api/exa/byok", { method: "GET" });
  const bobBody = await (await handleExaRoute(bobGet, byokEnv, {}, new URL(bobGet.url), deps(userB))).json();
  assert.equal(bobBody.configured, false);
  assert.equal(bobBody.active_source, "none");

  // 5. POST /api/search with X-Exa-Api-Key routes directly to Exa without platform EXA_API_KEY
  const pubSearchReq = new Request("https://openaw-preview.aitherium.com/api/search", {
    method: "POST",
    headers: {
      origin: "https://openaw-preview.aitherium.com",
      "content-type": "application/json",
      "x-exa-api-key": headerKey
    },
    body: JSON.stringify({ query: "byok web query" })
  });
  const pubSearchRes = await handlePublicSearch(pubSearchReq, byokEnv, new URL(pubSearchReq.url), mockFetch);
  assert.equal(pubSearchRes.status, 200);
  const pubBody = await pubSearchRes.json();
  assert.equal(pubBody.provider, "exa");
  assert.equal(pubBody.billing_source, "byok_header");
  assert.equal(lastSeenKey, headerKey);

  // 6. DELETE /api/exa/byok clears Alice's key
  const delReq = new Request("https://openaw-preview.aitherium.com/api/exa/byok", {
    method: "DELETE",
    headers: { origin: "https://openaw-preview.aitherium.com" }
  });
  const delRes = await handleExaRoute(delReq, byokEnv, {}, new URL(delReq.url), deps(userA));
  assert.equal(delRes.status, 200);
  assert.equal((await delRes.json()).configured, false);
  assert.equal(db.rows.has("usr_alice"), false);
});

test("public/app.js & app.css wire Exa BYOK modal vault and streaming Exa Agent Deep Research UI", async () => {
  const { readFileSync } = await import("node:fs");
  const { dirname, join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const appJs = readFileSync(join(root, "public", "app.js"), "utf8");
  const appCss = readFileSync(join(root, "public", "app.css"), "utf8");

  assert.ok(appJs.includes('data-act="exabyoksave"'));
  assert.ok(appJs.includes('data-act="exabyokdel"'));
  assert.ok(appJs.includes("/api/exa/byok"));
  assert.ok(appJs.includes('data-act="homedepth" data-d="exa"'));
  assert.ok(appJs.includes("/api/exa/research"));
  assert.ok(appJs.includes("previousRunId"));
  assert.ok(appJs.includes("flattenExaGroundingSources"));
  assert.ok(appJs.includes('id="exaFollowupForm"'));
  assert.ok(appCss.includes(".exa-byok-card"));
  assert.ok(appCss.includes(".exa-live-card"));
  assert.ok(appCss.includes(".exa-followup-bar"));
});

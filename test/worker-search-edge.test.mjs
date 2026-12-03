import test from "node:test";
import assert from "node:assert/strict";
import worker, {
  handlePublicSearch,
  handlePublicResearch,
  handleRecall,
  handleMcpDiscover,
  handleEdgeRuntime,
  handleEdgeWorkflowYaml,
  handleAppBuild
} from "../src/worker.js";

function makeMockD1() {
  const cacheRows = new Map();
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (/CREATE TABLE IF NOT EXISTS search_cache/i.test(sql)) return { success: true };
              if (/INSERT INTO search_cache/i.test(sql)) {
                const [key, kind, query, response_json, updated_at] = args;
                cacheRows.set(key, { cache_key: key, kind, query, response_json, hit_count: 0, updated_at });
                return { success: true };
              }
              if (/UPDATE search_cache SET hit_count/i.test(sql)) {
                const row = cacheRows.get(args[0]);
                if (row) row.hit_count += 1;
                return { success: true };
              }
              return { success: true };
            },
            async first() {
              if (/FROM search_cache WHERE cache_key/i.test(sql)) {
                return cacheRows.get(args[0]) || null;
              }
              return null;
            },
            async all() {
              if (/FROM search_cache WHERE lower\(query\) LIKE/i.test(sql)) {
                const needle = String(args[0] || "").replace(/^%|%$/g, "").toLowerCase();
                const results = [...cacheRows.values()].filter(
                  (r) => r.query.toLowerCase().includes(needle) || r.response_json.toLowerCase().includes(needle)
                );
                return { results };
              }
              return { results: [] };
            }
          };
        }
      };
    }
  };
}

test("POST /api/search caches live hits in D1 and serves repeat hits from openaw-d1", async () => {
  const env = { APP_ORIGIN: "https://www.openaw.org", API_ORIGIN: "https://api.aitherium.com", DB: makeMockD1() };
  let upstreamCalls = 0;
  const fetchMock = async () => {
    upstreamCalls += 1;
    return new Response(
      JSON.stringify({
        query: "model context protocol",
        results: [{ title: "MCP Docs", url: "https://modelcontextprotocol.io/docs", snippet: "Protocol for agent tools" }],
        provider: "parallel",
        total_results: 1
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  const makeReq = () =>
    new Request("https://www.openaw.org/api/search", {
      method: "POST",
      headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
      body: JSON.stringify({ query: "model context protocol", mode: "quick" })
    });

  const r1 = await handlePublicSearch(makeReq(), env, new URL("https://www.openaw.org/api/search"), fetchMock);
  assert.equal(r1.status, 200);
  const d1 = await r1.json();
  assert.equal(d1.results.length, 1);
  assert.equal(upstreamCalls, 1);

  const r2 = await handlePublicSearch(makeReq(), env, new URL("https://www.openaw.org/api/search"), fetchMock);
  assert.equal(r2.status, 200);
  const d2 = await r2.json();
  assert.equal(d2.cached, true);
  assert.equal(d2.cache_layer, "openaw-d1");
  assert.equal(upstreamCalls, 1);
});

test("POST /api/search & /api/research fail over to Cloudflare Edge search + awzeal synthesis when origin errors", async () => {
  const env = {
    APP_ORIGIN: "https://www.openaw.org",
    API_ORIGIN: "https://api.aitherium.com",
    AWZEAL_EDGE_URL: "https://awzeal-edge.aitherium.com",
    DB: makeMockD1()
  };
  const fetchMock = async (target) => {
    const u = String(target);
    if (u.startsWith("https://api.aitherium.com/")) {
      return new Response(JSON.stringify({ detail: "upstream busy" }), {
        status: 503,
        headers: { "content-type": "application/json" }
      });
    }
    if (u === "https://search.parallel.ai/mcp") {
      return new Response(
        JSON.stringify({
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  results: [
                    { title: "awdk SDK", url: "https://github.com/Aitherium/awdk", snippet: "Local-first AI agent SDK" }
                  ]
                })
              }
            ]
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u === "https://awzeal-edge.aitherium.com/v1/chat/completions") {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "awdk is Aitherium's local-first SDK [1]." } }]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    throw new Error("unexpected fetch: " + u);
  };

  const req = new Request("https://www.openaw.org/api/research", {
    method: "POST",
    headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ query: "awdk agent sdk", depth: "quick" })
  });
  const res = await handlePublicResearch(req, env, new URL(req.url), fetchMock);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.edge_served, true);
  assert.equal(body.edge_engine, "awzeal-cloudflare-worker");
  assert.equal(body.sources.length, 1);
  assert.match(body.synthesis, /awdk/);

  // Recall now finds both D1 edge cache and WorldModel fallback
  const recallFetch = async (target) => {
    const u = String(target);
    if (u.endsWith("/api/search/recall")) return new Response("not found", { status: 404 });
    if (u.endsWith("/api/search/query")) {
      return new Response(
        JSON.stringify({
          query: "awdk",
          provider: "worldmodel,semantic_cache",
          total_results: 1,
          results: [{ title: "WorldModel: awdk", url: "https://github.com/Aitherium/awdk", snippet: "Indexed belief" }]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    throw new Error("unexpected recall fetch: " + u);
  };
  const recUrl = new URL("https://www.openaw.org/api/recall?q=awdk");
  const recRes = await handleRecall(new Request(recUrl.toString()), env, recUrl, recallFetch);
  assert.equal(recRes.status, 200);
  const recBody = await recRes.json();
  assert.equal(recBody.ok, true);
  assert.equal(recBody.edge_cache_hits.length, 1);
  assert.equal(recBody.world_model.total_results, 1);
});

test("Anonymous POST /api/mcp-discover serves ranked tools from static catalog", async () => {
  const env = { APP_ORIGIN: "https://www.openaw.org" };
  const fakeCatalog = {
    domains: [
      {
        id: "openaw",
        module: "openaw",
        label: "openAW",
        auth_tier: "bearer",
        tools: [
          { name: "recall_knowledge", summary: "Recall indexed searches from WorldModel" },
          { name: "list_projects", summary: "List openAW projects" }
        ]
      }
    ]
  };
  const req = new Request("https://www.openaw.org/api/mcp-discover", {
    method: "POST",
    headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ query: "recall worldmodel", limit: 5 })
  });
  const res = await handleMcpDiscover(req, env, new URL(req.url), fetch, async () => fakeCatalog);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.source, "openaw-catalog");
  assert.equal(body.tools[0].name, "recall_knowledge");
});

test("GET /api/edge-runtime & /api/edge-runtime/workflow.yml expose public & enterprise awzeal tiers", async () => {
  const env = { APP_ORIGIN: "https://www.openaw.org", AWZEAL_EDGE_URL: "https://awzeal-edge.aitherium.com" };
  const mRes = handleEdgeRuntime(new Request("https://www.openaw.org/api/edge-runtime"), env, new URL("https://www.openaw.org/api/edge-runtime"));
  assert.equal(mRes.status, 200);
  const mBody = await mRes.json();
  assert.equal(mBody.ok, true);
  assert.equal(mBody.awzeal_edge_worker_bound, true);
  assert.equal(mBody.tiers.length, 4);

  const pubWf = handleEdgeWorkflowYaml(
    new Request("https://www.openaw.org/api/edge-runtime/workflow.yml?tier=public&project=awdk"),
    env,
    new URL("https://www.openaw.org/api/edge-runtime/workflow.yml?tier=public&project=awdk")
  );
  assert.equal(pubWf.status, 200);
  const pubText = await pubWf.text();
  assert.match(pubText, /ubuntu-latest, ubuntu-24\.04-arm/);
  assert.match(pubText, /AwzealZeroLibcProvider/);

  const entWf = handleEdgeWorkflowYaml(
    new Request("https://www.openaw.org/api/edge-runtime/workflow.yml?tier=enterprise&project=awdk"),
    env,
    new URL("https://www.openaw.org/api/edge-runtime/workflow.yml?tier=enterprise&project=awdk")
  );
  const entText = await entWf.text();
  assert.match(entText, /\[self-hosted, Linux, X64\]/);
  assert.match(entText, /max-parallel: 24/);
});

test("POST /api/app-build prefers AWZEAL_EDGE_URL and fails over cleanly to GATEWAY_ORIGIN", async () => {
  const env = {
    APP_ORIGIN: "https://www.openaw.org",
    AWZEAL_EDGE_URL: "https://awzeal-edge.aitherium.com",
    GATEWAY_ORIGIN: "https://mcp.aitherium.com"
  };
  const calls = [];
  const fetchMock = async (target) => {
    calls.push(String(target));
    if (String(target).startsWith("https://awzeal-edge.aitherium.com")) {
      return new Response("edge cold", { status: 503 });
    }
    return new Response(
      JSON.stringify({
        model: "aither-small",
        choices: [{ message: { content: "<!doctype html><html><head><title>App</title></head><body><h1>Hi</h1></body></html>" } }]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  const req = new Request("https://www.openaw.org/api/app-build", {
    method: "POST",
    headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Build a hello counter app" })
  });
  const res = await handleAppBuild(req, env, new URL(req.url), fetchMock);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /awzeal-edge\.aitherium\.com/);
  assert.match(calls[1], /mcp\.aitherium\.com/);
});

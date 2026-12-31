import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCacheQuery,
  classifySurprisePolicy,
  scoreWorldModelSurprise,
  readStrataTierCache,
  writeStrataTierCache,
  handleSearchCacheApiRoute,
} from "../src/workspace-search-cache.js";
import { handleWfpRoute, wrapHtmlAsWfpWorker, resetWfpSchemaCache } from "../src/workspace-wfp.js";

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...extra } });
const errorResponse = (status, code, message) => json({ ok: false, error: { code, message } }, status);

test("Search Cache: normalizes queries and maps World Model surprise to TTL + Strata tier + LoRA priority", async () => {
  assert.equal(normalizeCacheQuery("  What happened in Cuba today?! "), "what happened in cuba today");

  const high = classifySurprisePolicy(0.82, "search");
  assert.equal(high.surprise_band, "high");
  assert.equal(high.ttl_sec, 600);
  assert.equal(high.archive_to_strata, false);
  assert.equal(high.lora_priority, "urgent");

  const med = classifySurprisePolicy(0.42, "search");
  assert.equal(med.surprise_band, "medium");
  assert.equal(med.archive_to_strata, true);
  assert.equal(med.lora_priority, "high");

  const low = classifySurprisePolicy(0.12, "research");
  assert.equal(low.surprise_band, "low");
  assert.equal(low.ttl_sec, 24 * 3600);
  assert.equal(low.archive_to_strata, true);
  assert.equal(low.lora_priority, "low");

  // Live AitherWorldModel /surprise hook
  const wmPolicy = await scoreWorldModelSurprise(
    "Breaking news in Cuba",
    "Recent developments reported today.",
    [{ url: "https://example.com/1" }],
    { WORLD_MODEL_URL: "https://wm.test" },
    {
      fetchImpl: async () => json({ surprise_score: 0.91 }),
    }
  );
  assert.equal(wmPolicy.surprise_source, "aither-worldmodel");
  assert.equal(wmPolicy.surprise_band, "high");
  assert.equal(wmPolicy.lora_priority, "urgent");
});

test("Search Cache: L3 AitherStrata R2 tier archives warm/evergreen and skips high-surprise volatile items", async () => {
  const bucket = new Map();
  const env = {
    STRATA_CACHE: {
      async put(key, val) { bucket.set(key, val); },
      async get(key) {
        if (!bucket.has(key)) return null;
        return { text: async () => bucket.get(key) };
      },
    },
  };

  const highPol = classifySurprisePolicy(0.85, "search");
  assert.equal(await writeStrataTierCache(env, "abc111", { answer: "breaking" }, highPol), false);
  assert.equal(bucket.size, 0);

  const lowPol = classifySurprisePolicy(0.15, "search");
  assert.equal(await writeStrataTierCache(env, "abc222", { answer: "evergreen ohio tax law" }, lowPol), true);
  const hit = await readStrataTierCache(env, "abc222");
  assert.equal(hit.answer, "evergreen ohio tax law");
  assert.equal(hit.strata_tier, "evergreen");
});

test("Search Cache: /api/search/daily-digest ranks by surprise DESC and emits valid SFT JSONL", async () => {
  const now = new Date().toISOString();
  const rows = [
    {
      cache_key: "k1",
      kind: "search",
      query: "What is photosynthesis?",
      hit_count: 50,
      updated_at: now,
      response_json: JSON.stringify({
        answer: "Photosynthesis converts sunlight into chemical energy in plants using chlorophyll.",
        results: [{ title: "Bio Guide", url: "https://example.org/bio" }],
        world_model_cache: classifySurprisePolicy(0.10, "search"),
      }),
    },
    {
      cache_key: "k2",
      kind: "search",
      query: "What happened in Cuba today?",
      hit_count: 3,
      updated_at: now,
      response_json: JSON.stringify({
        answer: "Major grid updates and diplomatic developments occurred in Cuba today according to live reports.",
        results: [{ title: "World Wire", url: "https://example.org/cuba" }],
        world_model_cache: classifySurprisePolicy(0.88, "search"),
      }),
    },
  ];
  const deps = {
    json,
    errorResponse,
    ensureSearchCacheTable: async () => {},
    one: async () => ({ total_entries: 2, total_hits: 53, recent_entries: 2 }),
    all: async () => rows,
  };

  const req = new Request("https://www.openaw.org/api/search/daily-digest?days=1&format=json");
  const res = await handleSearchCacheApiRoute(req, { DB: {} }, new URL(req.url), deps);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.count, 2);
  assert.equal(body.items[0].query, "What happened in Cuba today?");
  assert.equal(body.items[0].lora_priority, "urgent");

  const reqJsonl = new Request("https://www.openaw.org/api/search/daily-digest?days=1&format=jsonl&min_surprise=0.5");
  const resJsonl = await handleSearchCacheApiRoute(reqJsonl, { DB: {} }, new URL(reqJsonl.url), deps);
  assert.equal(resJsonl.status, 200);
  const lines = (await resJsonl.text()).trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].messages[1].content, "What happened in Cuba today?");
  assert.equal(lines[0].meta.lora_priority, "urgent");
});

test("WFP Build: generates, deploys, and iteratively edits a live app in place", async () => {
  resetWfpSchemaCache();
  const dbRows = new Map();
  const uploads = [];
  const deps = {
    json,
    errorResponse,
    run: async (_env, sql, ...args) => {
      if (/INSERT INTO workspace_wfp_workers/i.test(sql)) {
        const [script_name, workspace_slug, name, title, description, namespace, prompt, source_code, created_by, created_at, updated_at] = args;
        dbRows.set(script_name, { script_name, workspace_slug, name, title, description, namespace, prompt, source_code, created_by, created_at, updated_at });
      }
    },
    one: async (_env, _sql, scriptName) => dbRows.get(scriptName) || null,
    all: async () => [...dbRows.values()],
    sessionUser: async () => ({ id: "u1", login: "consultant" }),
    isSiteAdmin: () => false,
    fetchImpl: async (url, init) => {
      uploads.push({ url, method: init.method });
      return json({ success: true, result: { id: "ok" } });
    },
    runPublicSearch: async (q) => ({
      ok: true,
      answer: `Live summary for ${q}`,
      results: [{ title: "Live News Item", url: "https://example.org/news", snippet: "Latest live update." }],
    }),
    generateAppHtml: async (_sys, userPrompt) => {
      const isEdit = userPrompt.includes("Existing HTML source");
      return {
        text: isEdit
          ? "```html\n<!doctype html><html><head><title>Ohio Tax v2</title></head><body><h1>Updated Interactive Quiz</h1><section id='quiz'><p>Ohio school district income tax calculator and live check-for-understanding quiz module.</p></section><script>console.log('v2');</script></body></html>\n```"
          : "```html\n<!doctype html><html><head><title>Ohio Tax</title></head><body><h1>Ohio Kids Tax Lesson</h1><p>Starter interactive page.</p><script>console.log('v1');</script></body></html>\n```",
        engine: "sovereign:aitherzeal-35b",
      };
    },
  };
  const env = { DB: {}, CF_ACCOUNT_ID: "acct1", CF_WFP_API_TOKEN: "tok1", APP_ORIGIN: "https://www.openaw.org" };

  // 1. Initial build
  const r1 = await handleWfpRoute(
    new Request("https://www.openaw.org/api/wfp/build", {
      method: "POST",
      body: JSON.stringify({ prompt: "Build an Ohio kids tax lesson", name: "ohio-tax" }),
    }),
    env,
    null,
    new URL("https://www.openaw.org/api/wfp/build"),
    deps
  );
  assert.equal(r1.status, 201);
  const b1 = await r1.json();
  assert.equal(b1.iterative_edit, false);
  assert.equal(b1.engine, "sovereign:aitherzeal-35b");
  assert.ok(b1.worker.url.startsWith("https://www.openaw.org/wfp/oaw-openaw-ohio-tax-"));

  // 2. Iterative edit on same script_name
  const r2 = await handleWfpRoute(
    new Request("https://www.openaw.org/api/wfp/build", {
      method: "POST",
      body: JSON.stringify({ prompt: "Add Ohio school district income tax quiz", script_name: b1.worker.script_name }),
    }),
    env,
    null,
    new URL("https://www.openaw.org/api/wfp/build"),
    deps
  );
  assert.equal(r2.status, 200);
  const b2 = await r2.json();
  assert.equal(b2.iterative_edit, true);
  assert.equal(b2.worker.script_name, b1.worker.script_name);
  assert.ok(b2.diff && b2.diff.changed_lines > 0);
  assert.equal(uploads.length, 2);

  // 3. Unchanged iterative edit MUST fail honestly (422) and NOT pretend it iterated
  const noOpDeps = {
    ...deps,
    generateAppHtml: async () => ({
      text: dbRows.get(b1.worker.script_name).source_code,
      engine: "sovereign:aitherzeal-35b",
    }),
  };
  const r3 = await handleWfpRoute(
    new Request("https://www.openaw.org/api/wfp/build", {
      method: "POST",
      body: JSON.stringify({ prompt: "Add live feeds", script_name: b1.worker.script_name }),
    }),
    env,
    null,
    new URL("https://www.openaw.org/api/wfp/build"),
    noOpDeps
  );
  assert.equal(r3.status, 422);
  assert.equal(uploads.length, 2);

  // 4. Built-in live data bridge /wfp/:scriptName/_openaw/search returns live JSON with CORS
  const rBridge = await handleWfpRoute(
    new Request(`https://www.openaw.org/wfp/${b1.worker.script_name}/_openaw/search?q=iran+cuba`),
    env,
    null,
    new URL(`https://www.openaw.org/wfp/${b1.worker.script_name}/_openaw/search?q=iran+cuba`),
    deps
  );
  assert.equal(rBridge.status, 200);
  assert.equal(rBridge.headers.get("access-control-allow-origin"), "*");
  const bBridge = await rBridge.json();
  assert.equal(bBridge.ok, true);
  assert.equal(bBridge.results.length, 1);

  // Wrapper produces valid ESM Worker
  const wrapped = wrapHtmlAsWfpWorker("<!doctype html><html></html>", "Demo");
  assert.ok(wrapped.includes("export default"));
});

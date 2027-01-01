import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import worker from "../src/worker.js";
import { signA30ServiceHeaders, callA30Search, streamA30Ask } from "../src/a30-search-client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

function makeEnv(overrides = {}) {
  return {
    APP_ORIGIN: "https://www.openaw.org",
    API_ORIGIN: "https://api.aitherium.com",
    RL_WRITE: { async limit() { return { success: true }; } },
    RL_AUTH: { async limit() { return { success: true }; } },
    RL_MCP: { async limit() { return { success: true }; } },
    ...overrides,
  };
}

function verifyExpectedHmac(secret, service, ts, pathname, sig) {
  const expected = crypto.createHmac("sha256", secret).update(`${service}:${ts}:${pathname}`).digest("hex");
  return expected === sig;
}

test("a30.sh Service Binding routes POST /api/search & /api/research with verified HMAC auth", async () => {
  const secret = "test-edge-signing-key-a30-unified";
  const calls = [];
  const a30Binding = {
    async fetch(req) {
      const u = new URL(req.url);
      const svc = req.headers.get("x-a30-service");
      const ts = req.headers.get("x-a30-ts");
      const sig = req.headers.get("x-a30-sig");
      assert.equal(svc, "openaw", "Expected X-A30-Service: openaw");
      assert.ok(verifyExpectedHmac(secret, svc, ts, u.pathname, sig), "HMAC signature must verify cleanly");
      const body = await req.json();
      calls.push({ pathname: u.pathname, body });
      return new Response(JSON.stringify({
        ok: true,
        query: body.query,
        mode: body.mode,
        specialists_dispatched: ["hera", "plutus"],
        specialist_reports: [{ id: "hera", name: "Hera" }],
        results: [
          {
            title: "NVDA Q4 SEC Filing",
            url: "https://www.sec.gov/edgar/nvda-q4",
            snippet: "Revenue grew strongly across data center silicon.",
            specialist: "plutus",
          },
        ],
        sources: [
          {
            title: "NVDA Q4 SEC Filing",
            url: "https://www.sec.gov/edgar/nvda-q4",
            snippet: "Revenue grew strongly across data center silicon.",
            specialist: "plutus",
          },
        ],
        answer: "NVIDIA reported strong data center revenue growth in its latest SEC filing [1].",
        engine: "sovereign:aitherzeal-35b",
        elapsed_ms: 42,
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  };

  const env = makeEnv({
    AWBEAM_EDGE_SIGNING_KEY: secret,
    A30_SH_ORIGIN: "https://a30.sh",
    A30_SH: a30Binding,
  });

  // 1. JSON search
  const sReq = new Request("https://www.openaw.org/api/search", {
    method: "POST",
    headers: {
      origin: "https://www.openaw.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({ query: "NVDA latest SEC earnings", synthesize: true, use_cache: false }),
  });
  const sRes = await worker.fetch(sReq, env, { waitUntil() {} });
  assert.equal(sRes.status, 200);
  assert.equal(sRes.headers.get("x-openaw-search-engine"), "a30.sh");
  const sData = await sRes.json();
  assert.equal(sData.provider, "a30.sh");
  assert.deepEqual(sData.specialists_dispatched, ["hera", "plutus"]);
  assert.equal(sData.results.length, 1);
  assert.match(sData.answer, /NVIDIA reported strong data center/i);
  assert.equal(calls[0].pathname, "/api/search");

  // 2. Deep research
  const rReq = new Request("https://www.openaw.org/api/research", {
    method: "POST",
    headers: {
      origin: "https://www.openaw.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({ query: "SEC filing deep dive NVDA", depth: "deep", use_cache: false }),
  });
  const rRes = await worker.fetch(rReq, env, { waitUntil() {} });
  assert.equal(rRes.status, 200);
  assert.equal(rRes.headers.get("x-openaw-search-engine"), "a30.sh");
  const rData = await rRes.json();
  assert.equal(rData.provider, "a30.sh");
  assert.match(rData.synthesis, /NVIDIA reported strong data center/i);
  assert.equal(calls[1].pathname, "/api/research");
  assert.equal(calls[1].body.mode, "deep");
});

test("POST /api/search stream:true bridges a30.sh /api/ask/stream SSE frames directly", async () => {
  const secret = "test-edge-signing-key-sse";
  const a30Binding = {
    async fetch(req) {
      const u = new URL(req.url);
      assert.equal(u.pathname, "/api/ask/stream");
      const enc = new TextEncoder();
      const body = new ReadableStream({
        start(c) {
          c.enqueue(enc.encode(
            `event: sources\ndata: ${JSON.stringify({
              specialists_dispatched: ["lyra", "vera"],
              sources: [{ title: "arXiv Paper 2612.00001", url: "https://arxiv.org/abs/2612.00001", snippet: "Ternary MoTE architecture.", specialist: "lyra" }],
            })}\n\n` +
            `event: delta\ndata: ${JSON.stringify({ text: "Ternary MoTE " })}\n\n` +
            `event: delta\ndata: ${JSON.stringify({ text: "cuts KV bandwidth [1]." })}\n\n` +
            `event: done\ndata: ${JSON.stringify({ engine: "sovereign:aitherzeal-35b", specialists_dispatched: ["lyra", "vera"] })}\n\n`
          ));
          c.close();
        },
      });
      return new Response(body, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } });
    },
  };

  const env = makeEnv({
    AWBEAM_EDGE_SIGNING_KEY: secret,
    A30_SH_ORIGIN: "https://a30.sh",
    A30_SH: a30Binding,
  });

  const req = new Request("https://www.openaw.org/api/search", {
    method: "POST",
    headers: {
      origin: "https://www.openaw.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({ query: "latest arXiv ternary MoTE paper", stream: true, use_cache: false }),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") || "", /text\/event-stream/i);
  const sseText = await res.text();
  const events = sseText
    .split("\n\n")
    .map((blk) => blk.trim())
    .filter((blk) => blk.startsWith("data:"))
    .map((blk) => JSON.parse(blk.slice(5).trim()));

  const srcEv = events.find((e) => e.type === "sources");
  assert.ok(srcEv, "Expected sources SSE event");
  assert.equal(srcEv.provider, "a30.sh");
  assert.deepEqual(srcEv.specialists_dispatched, ["lyra", "vera"]);
  assert.equal(srcEv.sources[0].url, "https://arxiv.org/abs/2612.00001");

  const deltas = events.filter((e) => e.type === "delta").map((e) => e.text).join("");
  assert.equal(deltas, "Ternary MoTE cuts KV bandwidth [1].");

  const doneEv = events.find((e) => e.type === "done");
  assert.ok(doneEv, "Expected done SSE event");
  assert.equal(doneEv.provider, "a30.sh");
  assert.equal(doneEv.engine, "a30.sh:sovereign:aitherzeal-35b");
});

test("callA30Search & streamA30Ask return null cleanly on 503 so fallback runs", async () => {
  const env = {
    AWBEAM_EDGE_SIGNING_KEY: "test-key",
    A30_SH_ORIGIN: "https://a30.sh",
    A30_SH: {
      async fetch() {
        return new Response("upstream down", { status: 503 });
      },
    },
  };
  const r1 = await callA30Search(env, { query: "test query" });
  assert.equal(r1, null);
  const r2 = await streamA30Ask(env, { query: "test query" });
  assert.equal(r2, null);

  const hdrs = await signA30ServiceHeaders(env, "/api/search", "openaw");
  assert.equal(hdrs["x-a30-service"], "openaw");
  assert.match(hdrs["x-a30-sig"], /^[0-9a-f]{64}$/);
});

test("openaw-app wrangler.toml binds A30_SH service and mobile Ask textarea avoids clipping", () => {
  const wranglerPath = path.join(APP_ROOT, "wrangler.toml");
  if (fs.existsSync(wranglerPath)) {
    const toml = fs.readFileSync(wranglerPath, "utf8");
    assert.match(toml, /binding\s*=\s*"A30_SH"/);
    assert.match(toml, /service\s*=\s*"a30-sh"/);
    assert.match(toml, /A30_SH_ORIGIN\s*=\s*"https:\/\/a30\.sh"/);
  } else {
    const examplePath = path.join(APP_ROOT, "wrangler.example.toml");
    if (fs.existsSync(examplePath)) {
      const exToml = fs.readFileSync(examplePath, "utf8");
      assert.match(exToml, /A30_SH_ORIGIN\s*=/);
    }
  }

  const js = fs.readFileSync(path.join(APP_ROOT, "public/workspace-3pane.js"), "utf8");
  assert.match(js, /\.oaw3-box textarea,\.oaw3-box input\{[^}]*height:\d+px;min-height:\d+px/);
  assert.match(js, /white-space:nowrap;overflow:hidden;text-overflow:ellipsis/);
  assert.ok(!js.includes('"Ask anything, search workspaces, or search the web…"'), "Long wrapping placeholder should be replaced with concise single-line placeholder");
});

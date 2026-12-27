import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { handleAppBuild } from "../src/worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_JS_PATH = path.resolve(__dirname, "../public/app.js");

function makeEnv() {
  return {
    APP_ORIGIN: "https://openaw.org",
    GATEWAY_ORIGIN: "http://127.0.0.1:9",
    RL_WRITE: {
      limit: async () => ({ success: true }),
    },
  };
}

test("POST /api/app-build preserves namespaced MCP/brick/service connectors (>8) and injects window.openaw.mcp SDK", async () => {
  const connectors = [
    "search",
    "deep_research",
    "identity",
    "awdesk_files",
    "mediaforge",
    "mcp:github",
    "mcp:academy",
    "brick:awm",
    "service:plutus",
    "service:aithermail",
  ];
  const req = new Request("https://openaw.org/api/app-build", {
    method: "POST",
    headers: {
      origin: "https://openaw.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      prompt: "Build a research dashboard with GitHub, Plutus, and AitherMail",
      kind: "app",
      connectors,
    }),
  });

  let capturedPrompt = "";
  const mockFetch = async (_url, init) => {
    const payload = JSON.parse(init.body);
    capturedPrompt = payload.messages[1].content;
    return new Response(JSON.stringify({
      model: "aither-small",
      choices: [{ message: { content: "<!doctype html><html><head><title>Test</title></head><body><h1>Dash</h1></body></html>" } }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const res = await handleAppBuild(req, makeEnv(), new URL(req.url), mockFetch);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.deepEqual(body.connectors, connectors);
  assert.match(capturedPrompt, /mcp\.discover\(q\), mcp\.call\(tool, args\)/);
  assert.match(capturedPrompt, /mcp:github/);
  assert.match(body.html, /window\.openaw=\{/);
  assert.match(body.html, /mcp:\{discover:function/);
  assert.match(body.html, /call:function\(t,a\)\{return call\("mcp\.call"/);
  assert.match(body.pack_yaml, /mcp:github/);
  assert.match(body.pack_yaml, /brick:awm/);
  assert.match(body.pack_yaml, /service:plutus/);
});

test("Frontend app.js aligns awpermit permMap with APP_CONNECTORS IDs and exposes Connectors Explorer + MCP bridge", () => {
  const src = fs.readFileSync(APP_JS_PATH, "utf8");
  // Core IDs match permMap (fixing the legacy aithersearch/deep-research/aitherium-id mismatch)
  assert.match(src, /search:\s*\["search",\s*"aithersearch"\]/);
  assert.match(src, /research:\s*\["deep_research",\s*"deep-research"\]/);
  assert.match(src, /me:\s*\["identity",\s*"aitherium-id"\]/);
  // Explorer UI + catalog wiring
  assert.match(src, /data-act="openconnpicker"/);
  assert.match(src, /\/api\/mcp-catalog\?limit=200/);
  assert.match(src, /\/api\/bricks\?limit=200/);
  assert.match(src, /APP_SERVICES_CATALOG/);
  // Generic MCP postMessage RPC bridge -> session-auth /api/studio/mcp-call
  assert.match(src, /d\.method === "mcp\.discover"/);
  assert.match(src, /d\.method === "mcp\.call"/);
  assert.match(src, /\/api\/studio\/mcp-call/);
  // awdk Agent, awpack, Skill, aw* Brick Studio UI
  assert.match(src, /AW_STACK_BRICKS/);
  assert.match(src, /APP_STARTER_PRESETS/);
  assert.match(src, /data-act="studiotab"/);
  assert.match(src, /data-act="buildpreset"/);
});

test("POST /api/app-build generates complete awdk bundles (agent, awpack, skill, brick) with files and CLI commands", async () => {
  const cases = [
    { kind: "agent", expectFile: /\/agent\.yaml$/, expectCli: /adk run --agent/ },
    { kind: "awpack", expectFile: /\/\.toolpack\.yaml$/, expectCli: /adk pack validate/ },
    { kind: "skill", expectFile: /\/SKILL\.md$/, expectCli: /adk skills install/ },
    { kind: "brick", expectFile: /\/brick\.yaml$/, expectCli: /awrun submit/ },
  ];
  const failFetch = async () => { throw new Error("offline"); };
  for (const tc of cases) {
    const req = new Request("https://openaw.org/api/app-build", {
      method: "POST",
      headers: { origin: "https://openaw.org", "content-type": "application/json" },
      body: JSON.stringify({
        prompt: `Build a sovereign ${tc.kind} for fleet triage`,
        kind: tc.kind,
        connectors: ["search", "mcp:github", "brick:awm", "brick:awdecide"],
      }),
    });
    const res = await handleAppBuild(req, makeEnv(), new URL(req.url), failFetch);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.kind, tc.kind);
    assert.ok(Array.isArray(body.files) && body.files.length >= 2, `${tc.kind} should return files`);
    assert.ok(body.files.some((f) => tc.expectFile.test(f.path)), `${tc.kind} missing expected manifest file`);
    assert.ok(Array.isArray(body.cli_commands) && body.cli_commands.some((c) => tc.expectCli.test(c)), `${tc.kind} missing expected CLI command`);
    assert.match(body.html, /Built with openAW Studio/);
  }
});

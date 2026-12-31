import test from "node:test";
import assert from "node:assert/strict";
import { buildGenesisManifest, GENESIS_MCP_TOOLS, handleGenesisMcpTool, renderOpenAwWebMcpJs } from "../src/genesis-webmcp.js";

test("openAW Genesis manifest exposes managed DevEx/PM/DevOps option and local-first suite", () => {
  const m = buildGenesisManifest("https://www.openaw.org");
  assert.equal(m.ok, true);
  assert.equal(m.role, "genesis");
  assert.equal(m.mcp_url, "https://www.openaw.org/mcp");
  assert.equal(m.webmcp_url, "https://www.openaw.org/webmcp.js");
  assert.ok(m.pillars.dev_experience);
  assert.ok(m.pillars.project_management);
  assert.ok(m.pillars.devops_and_publishing);
  const ids = new Set(m.suite.map((s) => s.id));
  for (const req of ["gobbonet", "artcraft", "aitherone", "awcopilot", "aitherrelay", "spaces"]) {
    assert.ok(ids.has(req), `missing suite surface: ${req}`);
  }
});

test("GENESIS_MCP_TOOLS and handler support filtering by surface", async () => {
  assert.ok(GENESIS_MCP_TOOLS.some((t) => t.name === "openaw_genesis_manifest"));
  const res = await handleGenesisMcpTool("openaw_genesis_manifest", { surface: "gobbonet" }, { origin: "https://www.openaw.org" });
  assert.equal(res.ok, true);
  assert.equal(res.surface.local_mcp, "http://127.0.0.1:4196/mcp");
  assert.equal(res.surface.local_webmcp, "http://127.0.0.1:4196/webmcp.js");
});

test("renderOpenAwWebMcpJs registers navigator.modelContext tools", () => {
  const js = renderOpenAwWebMcpJs("https://www.openaw.org");
  assert.match(js, /navigator\.modelContext/);
  assert.match(js, /openaw_genesis_manifest/);
  assert.match(js, /openaw_probe_local_suite/);
  assert.match(js, /127\.0\.0\.1:4196\/mcp/);
  assert.match(js, /127\.0\.0\.1:12345\/mcp/);
  assert.match(js, /127\.0\.0\.1:8224\/mcp/);
});

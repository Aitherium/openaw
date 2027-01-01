import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.resolve(__dirname, "../public");

function sha8(relPath) {
  return crypto.createHash("sha256").update(fs.readFileSync(path.join(PUB, relPath))).digest("hex").slice(0, 8);
}

test("Code & Mesh is removed from Workspaces and hosted inside Remote Control (anti-regression)", () => {
  const appJs = fs.readFileSync(path.join(PUB, "app.js"), "utf8");
  const wbJs = fs.readFileSync(path.join(PUB, "workbench.js"), "utf8");

  assert.equal(
    appJs.includes('navBtn("opendevtab"'),
    false,
    "Workspace sidebar must NOT render Code & Mesh (moved to Remote Control)"
  );
  assert.match(appJs, /const onRemoteControl = wbKind === "nodes" \|\| wbKind === "dev"/);

  assert.ok(
    wbJs.includes('id="oawRcDevMount"') && wbJs.includes('mode: "remote"'),
    "Remote Control (mountRemoteControlTab) must mount OpenAWDevPanel (Code & Mesh)"
  );
  assert.ok(
    wbJs.includes('const wantKind = rawKind === "dev" ? "nodes" : rawKind;'),
    "addTab must normalize kind=dev into Remote Control (kind=nodes)"
  );
  assert.equal(
    wbJs.includes('data-kind="dev"'),
    false,
    "Workspace Space quick-bar and Workspaces Hub rows must NOT render Code & Mesh buttons"
  );
});

test("Workspace Docs shows workspace docs + file uploads and omits generic Developer Documentation wall", () => {
  const wbJs = fs.readFileSync(path.join(PUB, "workbench.js"), "utf8");
  const docsStart = wbJs.indexOf("function mountDocsTab(");
  const docsEnd = wbJs.indexOf("function mountTasksTab(", docsStart);
  assert.ok(docsStart > 0 && docsEnd > docsStart, "mountDocsTab block must exist");
  const docsBlock = wbJs.slice(docsStart, docsEnd);

  assert.equal(
    docsBlock.includes("Developer Documentation"),
    false,
    "Workspace Docs tab must NOT embed generic Developer Documentation links"
  );
  assert.ok(docsBlock.includes('data-dact="upload"'), "Workspace Docs must expose Upload button");
  assert.ok(docsBlock.includes('data-dact="sources"') && docsBlock.includes("/docs/sync-github"), "Workspace Docs must expose Import & Connect Data Sources (GitHub Sync, Connectors, MCP)");
  assert.ok(docsBlock.includes("/api/one/docs/import/docx"), "Workspace Docs must support native .docx OOXML import");
  assert.ok(docsBlock.includes("/api/workspaces/") && docsBlock.includes("/files"), "Workspace Docs must load & upload workspace files");
  assert.ok(docsBlock.includes("/api/projects/") && docsBlock.includes("/docs"), "Workspace Docs must load & create workspace docs");
});

test("workspace-3pane askTitle does not double-escape workspace names containing &", () => {
  const p3 = fs.readFileSync(path.join(PUB, "workspace-3pane.js"), "utf8");
  assert.equal(
    p3.includes(': esc(state.wsName || "openAW");'),
    false,
    "askTitle must not pre-escape state.wsName before esc(askTitle)"
  );
});

test("index.html cache-busting hashes match app.js, workbench.js, and workspace-3pane.js", () => {
  const html = fs.readFileSync(path.join(PUB, "index.html"), "utf8");
  for (const f of ["app.js", "workbench.js", "workspace-3pane.js"]) {
    const expected = `/${f}?v=${sha8(f)}`;
    assert.ok(html.includes(expected), `index.html must reference ${expected}`);
  }
});

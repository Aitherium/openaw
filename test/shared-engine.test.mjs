// node --test test/shared-engine.test.mjs
// Verifies zero-duplication shared browser engine wiring, COOP/COEP/CORP/CSP
// header parity, and cross-origin-isolated iframe delegation on openaw.org.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");

function loadSharedEngine(sandboxOverrides = {}) {
  const src = fs.readFileSync(path.join(ROOT, "public", "shared-engine.js"), "utf8");
  const ctx = {
    URLSearchParams,
    console,
    setTimeout,
    crossOriginIsolated: false,
    navigator: {},
    ...sandboxOverrides,
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInNewContext(src, ctx, { filename: "public/shared-engine.js" });
  return ctx.OpenAWSharedEngine;
}

test("shared-engine.js: exposes canonical first-party origins with zero third-party CDNs", async () => {
  const engine = loadSharedEngine({ crossOriginIsolated: true, navigator: { gpu: {} } });
  assert.ok(engine, "OpenAWSharedEngine must be exposed on globalThis");

  const cfg = engine.getConfig();
  assert.equal(cfg.zeroDuplication, true);
  assert.equal(cfg.origins.osEmbedOrigin, "https://aitherium.com/os/");
  assert.equal(cfg.origins.workersBase, "https://aitherium.com/workers");
  assert.equal(cfg.origins.workersManifestUrl, "https://aitherium.com/workers/manifest.json");
  assert.equal(cfg.origins.unkernelBase, "https://aitherium.com/unkernel");
  assert.equal(cfg.origins.unkernelEntry, "https://aitherium.com/unkernel/web.mjs");
  assert.equal(cfg.origins.weightsOrigin, "https://weights.aitherium.com");
  assert.equal(cfg.origins.pleOrigin, "https://ple.a30.services");
  assert.equal(cfg.origins.microembedderOrigin, "https://artifact.aitherium.com/microembedder-v1");
  assert.equal(cfg.capabilities.crossOriginIsolated, true);
  assert.equal(cfg.capabilities.webgpu, true);
  assert.equal(cfg.isolationPolicy.coop, "same-origin");
  assert.equal(cfg.isolationPolicy.coep, "credentialless");
  assert.match(engine.buildOsIframeAllow(), /\bcross-origin-isolated\b/);

  const rawSrc = fs.readFileSync(path.join(ROOT, "public", "shared-engine.js"), "utf8");
  assert.doesNotMatch(rawSrc, /jsdelivr|unpkg|huggingface\.co|xenova/i, "zero third-party CDN or HF references");
});

test("shared-engine.js: manifest validation, path traversal rejection, and unkernel isolation gate", async () => {
  const engine = loadSharedEngine({ crossOriginIsolated: false });

  const mockManifest = {
    files: ["webgpu-brain-bonsai-worker.js", "webgpu-brain-wasm-worker.js", "webml-memory.js", "awzeal-mt.wasm"],
  };
  const fetched = await engine.fetchWorkersManifest(async (url) => {
    assert.equal(url, "https://aitherium.com/workers/manifest.json");
    return { ok: true, status: 200, async json() { return mockManifest; } };
  });
  assert.deepEqual(fetched.files, mockManifest.files);

  assert.equal(
    engine.resolveWorkerAsset("webgpu-brain-bonsai-worker.js", mockManifest),
    "https://aitherium.com/workers/webgpu-brain-bonsai-worker.js"
  );
  assert.throws(() => engine.resolveWorkerAsset("../secret.js", mockManifest), /Invalid shared worker asset name/);
  assert.throws(() => engine.resolveWorkerAsset("not-in-manifest.js", mockManifest), /not present in canonical manifest/);

  let importedMemUrl = "";
  await engine.loadMemoryModule(async (url) => {
    importedMemUrl = url;
    return { ok: true };
  });
  assert.equal(importedMemUrl, "https://aitherium.com/workers/webml-memory.js");

  // Unkernel must fail closed with an actionable diagnostic when crossOriginIsolated === false
  await assert.rejects(
    () => engine.loadUnkernelSdk({ crossOriginIsolated: false }),
    /cross-origin isolation.*SharedArrayBuffer/i
  );

  // When crossOriginIsolated === true, it imports the canonical aitherium.com/unkernel/web.mjs
  let importedUnkernelUrl = "";
  const sdk = await engine.loadUnkernelSdk({
    crossOriginIsolated: true,
    importImpl: async (url) => {
      importedUnkernelUrl = url;
      return { createKernel: async () => ({}) };
    },
  });
  assert.equal(importedUnkernelUrl, "https://aitherium.com/unkernel/web.mjs");
  assert.equal(typeof sdk.createKernel, "function");
});

test("COOP/COEP/CORP/CSP header parity between public/_headers and src/worker.js", () => {
  const headersFile = fs.readFileSync(path.join(ROOT, "public", "_headers"), "utf8");
  const workerSrc = fs.readFileSync(path.join(ROOT, "src", "worker.js"), "utf8");

  for (const [name, text] of [
    ["public/_headers", headersFile],
    ["src/worker.js", workerSrc],
  ]) {
    assert.match(text, /Cross-Origin-Opener-Policy["']?\s*:\s*["']?same-origin/, `${name} must set COOP: same-origin`);
    assert.match(text, /Cross-Origin-Embedder-Policy["']?\s*:\s*["']?credentialless/, `${name} must set COEP: credentialless`);
    assert.match(text, /cross-origin-isolated=\(self \\?"https:\/\/aitherium\.com\\?" \\?"https:\/\/app\.aitherium\.com\\?"\)/, `${name} must delegate cross-origin-isolated in Permissions-Policy`);
    assert.match(text, /'wasm-unsafe-eval'/, `${name} CSP must allow wasm-unsafe-eval for WASM inference & unkernel`);
    assert.match(text, /https:\/\/weights\.aitherium\.com/, `${name} CSP must allow weights.aitherium.com`);
    assert.match(text, /https:\/\/ple\.a30\.services/, `${name} CSP must allow ple.a30.services`);
    assert.match(text, /https:\/\/artifact\.aitherium\.com/, `${name} CSP must allow artifact.aitherium.com`);
    assert.match(text, /https:\/\/app\.aitherium\.com/, `${name} CSP must allow app.aitherium.com`);
  }

  // Service Worker & shared-engine.js rules in public/_headers
  assert.match(headersFile, /\/sw\.js[\s\S]*Cross-Origin-Embedder-Policy:\s*credentialless/, "/sw.js must carry COEP: credentialless");
  assert.match(headersFile, /\/sw\.js[\s\S]*Cross-Origin-Resource-Policy:\s*cross-origin/, "/sw.js must carry CORP: cross-origin");
  assert.match(headersFile, /\/shared-engine\.js[\s\S]*Cross-Origin-Resource-Policy:\s*cross-origin/, "/shared-engine.js must carry CORP: cross-origin");

  // Worker /api/edge-runtime manifest exposes shared_browser_engine
  assert.match(workerSrc, /shared_browser_engine:\s*\{[\s\S]*zero_duplication:\s*true/, "buildEdgeRuntimeManifest must declare shared_browser_engine.zero_duplication");
  assert.match(workerSrc, /workers_manifest_url:\s*"https:\/\/aitherium\.com\/workers\/manifest\.json"/);
  assert.match(workerSrc, /unkernel_entry:\s*"https:\/\/aitherium\.com\/unkernel\/web\.mjs"/);
  assert.match(workerSrc, /microembedder_origin:\s*"https:\/\/artifact\.aitherium\.com\/microembedder-v1"/);
});

test("OS embeds delegate cross-origin-isolated and zero duplicated engine binaries exist in public/", () => {
  const osJs = fs.readFileSync(path.join(ROOT, "public", "os-workstation.js"), "utf8");
  const pane3Js = fs.readFileSync(path.join(ROOT, "public", "workspace-3pane.js"), "utf8");
  const indexHtml = fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8");

  assert.match(osJs, /cross-origin-isolated/, "os-workstation.js must delegate cross-origin-isolated to aitherium.com/os iframe");
  assert.match(osJs, /OpenAWSharedEngine/, "os-workstation.js must integrate OpenAWSharedEngine");
  assert.match(pane3Js, /cross-origin-isolated/, "workspace-3pane.js must delegate cross-origin-isolated to aitherium.com/os iframe");
  assert.match(indexHtml, /<script src="\/shared-engine\.js\?v=[0-9a-f]{8}" defer><\/script>/, "index.html must load shared-engine.js");
  const inlineExec = indexHtml.match(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>/gi);
  assert.equal(inlineExec, null, "index.html must preserve strict CSP (zero inline executable scripts)");

  // Zero-duplication check: openaw-app/public must NOT contain duplicated wasm/worker engine copies
  assert.equal(fs.existsSync(path.join(ROOT, "public", "unkernel")), false, "public/unkernel must not be duplicated in openaw-app");
  assert.equal(fs.existsSync(path.join(ROOT, "public", "workers")), false, "public/workers must not be duplicated in openaw-app");
});

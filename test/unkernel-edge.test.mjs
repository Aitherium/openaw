// node --test test/unkernel-edge.test.mjs
// Verifies the /unkernel/* dynamic upstream proxy allowlist, path-traversal rejection,
// CORP/CORS/Cache-Control headers, /linux COOP/COEP/CORP/CSP isolation headers,
// zero X-Frame-Options, MIT/GPL-2.0 license boundary, and zero emojis/commercial strings.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import worker from "../src/worker.js";
import {
  UNKERNEL_ATTRIBUTION,
  LINUX_OS_CSP,
  AWNIX_EROFS_R2_KEY,
  WORKERS_ALLOWLIST,
  isUnkernelEdgePath,
  isWorkersEdgePath,
  validateUnkernelFilename,
  validateWorkerFilename,
  contentTypeForUnkernelAsset,
  contentTypeForWorkerAsset,
  parseByteRange,
  handleUnkernelEdgeRoute,
  handleWorkersProxy,
} from "../src/unkernel-edge.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const ORIGIN = "https://www.openaw.org";
const CTX = { waitUntil() {} };

function makeMockAssetsEnv(extra = {}) {
  const linuxHtml = readFileSync(path.join(ROOT, "public/linux-os.html"), "utf8");
  const linuxJs = readFileSync(path.join(ROOT, "public/linux-os.js"), "utf8");
  return {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === "/linux-os.html") {
          return new Response(linuxHtml, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        if (u.pathname === "/linux-os.js") {
          return new Response(linuxJs, {
            status: 200,
            headers: { "content-type": "text/javascript; charset=utf-8" },
          });
        }
        return new Response("Not found", { status: 404 });
      },
    },
    ...extra,
  };
}

test("unkernel-edge: filename validator strictly allowlists safe assets and rejects traversal/extensions", () => {
  for (const good of [
    "/unkernel/web.mjs",
    "/unkernel/unkernel.wasm",
    "/unkernel/virgl.mjs",
    "/unkernel/kwvk-naga.wasm",
    "/unkernel/alpine-3.20.erofs",
    "/unkernel/helper_1.js",
    "/unkernel/_chunks/core.mjs",
    "/unkernel/_chunks/vk-host.mjs",
    "/unkernel/_chunks/vk-shader.mjs",
  ]) {
    const res = validateUnkernelFilename(good);
    assert.equal(res.ok, true, `Expected ${good} to be allowed`);
  }

  for (const bad of [
    "/unkernel",
    "/unkernel/",
    "/unkernel/_chunks/",
    "/unkernel/../secret.js",
    "/unkernel/..%2fsecret.js",
    "/unkernel/%2e%2e/web.mjs",
    "/unkernel/_chunks/../web.mjs",
    "/unkernel/_chunks/sub/core.mjs",
    "/unkernel/_chunks/.hidden.mjs",
    "/unkernel/_chunks/evil.html",
    "/unkernel/other/core.mjs",
    "/unkernel/sub/web.mjs",
    "/unkernel//web.mjs",
    "/unkernel/_chunks//core.mjs",
    "/unkernel/a\\b.js",
    "/unkernel/foo..bar.js",
    "/unkernel/.hidden.js",
    "/unkernel/index.html",
    "/unkernel/config.json",
    "/unkernel/script.sh",
    "/unkernel/" + "a".repeat(80) + ".js",
  ]) {
    const res = validateUnkernelFilename(bad);
    assert.equal(res.ok, false, `Expected ${bad} to be rejected`);
  }
});

test("unkernel-edge: /unkernel/* rejects path traversal and invalid extensions with 400", async () => {
  const env = makeMockAssetsEnv();
  const badPaths = [
    "/unkernel/",
    "/unkernel/_chunks/",
    "/unkernel/..%2Fetc%2Fpasswd",
    "/unkernel/%2e%2e%2fweb.mjs",
    "/unkernel/_chunks/..%2fweb.mjs",
    "/unkernel/_chunks/sub/core.mjs",
    "/unkernel/other/core.mjs",
    "/unkernel/sub/web.mjs",
    "/unkernel/foo..bar.wasm",
    "/unkernel/evil.html",
    "/unkernel/.env",
  ];

  for (const p of badPaths) {
    const req = new Request(`${ORIGIN}${p}`);
    const res = await worker.fetch(req, env, CTX);
    assert.equal(res.status, 400, `GET ${p} must return 400`);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
  }
});

test("unkernel-edge: /unkernel/:file proxies primary upstream with exact Content-Type, CORP, CORS, and Cache-Control", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init && init.method, ua: init && init.headers && init.headers.get("user-agent") });
    if (url === "https://app.aitherium.com/unkernel/unkernel.wasm") {
      return new Response(new Uint8Array([0x00, 0x61, 0x73, 0x6d]), {
        status: 200,
        headers: { "content-type": "application/octet-stream", etag: '"wasm-v1"' },
      });
    }
    if (url === "https://app.aitherium.com/unkernel/web.mjs") {
      return new Response("export function createKernel() {}", {
        status: 200,
        headers: { "content-type": "application/javascript" },
      });
    }
    if (url === "https://app.aitherium.com/unkernel/_chunks/core.mjs") {
      return new Response("export const core = 1;", {
        status: 200,
        headers: { "content-type": "application/javascript" },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const env = makeMockAssetsEnv();

  const wasmUrl = new URL(`${ORIGIN}/unkernel/unkernel.wasm`);
  const wasmRes = await handleUnkernelEdgeRoute(new Request(wasmUrl), env, wasmUrl, { fetchImpl: mockFetch });
  assert.equal(wasmRes.status, 200);
  assert.equal(wasmRes.headers.get("content-type"), "application/wasm");
  assert.equal(wasmRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(wasmRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(wasmRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(wasmRes.headers.get("cache-control"), "public, max-age=86400");
  assert.equal(wasmRes.headers.get("etag"), '"wasm-v1"');
  assert.equal(wasmRes.headers.get("x-frame-options"), null);
  const wasmBytes = new Uint8Array(await wasmRes.arrayBuffer());
  assert.deepEqual([...wasmBytes], [0x00, 0x61, 0x73, 0x6d]);

  const mjsUrl = new URL(`${ORIGIN}/unkernel/web.mjs`);
  const mjsRes = await handleUnkernelEdgeRoute(new Request(mjsUrl), env, mjsUrl, { fetchImpl: mockFetch });
  assert.equal(mjsRes.status, 200);
  assert.equal(mjsRes.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(mjsRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(mjsRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(mjsRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(mjsRes.headers.get("cache-control"), "public, max-age=86400");
  assert.equal(calls[0].ua, "openaw-worker/1.0");

  const chunkUrl = new URL(`${ORIGIN}/unkernel/_chunks/core.mjs`);
  const chunkRes = await handleUnkernelEdgeRoute(new Request(chunkUrl), env, chunkUrl, { fetchImpl: mockFetch });
  assert.equal(chunkRes.status, 200);
  assert.equal(chunkRes.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(chunkRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(chunkRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(chunkRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(chunkRes.headers.get("cache-control"), "public, max-age=86400");
});

test("unkernel-edge: /unkernel/:file falls back to https://aitherium.com/unkernel/<file> if primary fails", async () => {
  const attempted = [];
  const mockFetch = async (url) => {
    attempted.push(url);
    if (url.startsWith("https://app.aitherium.com/")) {
      return new Response("upstream error", { status: 503 });
    }
    if (url === "https://aitherium.com/unkernel/web.mjs") {
      return new Response("export const ok = true;", {
        status: 200,
        headers: { "content-type": "application/javascript" },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const url = new URL(`${ORIGIN}/unkernel/web.mjs`);
  const res = await handleUnkernelEdgeRoute(new Request(url), makeMockAssetsEnv(), url, { fetchImpl: mockFetch });
  assert.equal(res.status, 200);
  assert.deepEqual(attempted, [
    "https://app.aitherium.com/unkernel/web.mjs",
    "https://aitherium.com/unkernel/web.mjs",
  ]);
  assert.equal(res.headers.get("x-unkernel-upstream"), "https://aitherium.com");
  assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
});

test("unkernel-edge: GET /linux and /linux/ return exact COOP/COEP/CORP/CSP headers and ZERO X-Frame-Options through full worker.fetch", async () => {
  const env = makeMockAssetsEnv();

  for (const routePath of ["/linux", "/linux/", "/linux?workspace=demo"]) {
    const res = await worker.fetch(new Request(`${ORIGIN}${routePath}`), env, CTX);
    assert.equal(res.status, 200, `GET ${routePath} must return 200`);
    assert.match(res.headers.get("content-type") || "", /^text\/html/i);

    // Exact Cross-Origin Isolation headers required for SharedArrayBuffer
    assert.equal(res.headers.get("cross-origin-opener-policy"), "same-origin", `${routePath} COOP`);
    assert.equal(res.headers.get("cross-origin-embedder-policy"), "require-corp", `${routePath} COEP`);
    assert.equal(res.headers.get("cross-origin-resource-policy"), "same-origin", `${routePath} CORP`);

    // Must NOT include X-Frame-Options (withSecurity must not re-add DENY)
    assert.equal(res.headers.get("x-frame-options"), null, `${routePath} must have zero X-Frame-Options`);

    const csp = res.headers.get("content-security-policy") || "";
    assert.ok(csp.includes("'wasm-unsafe-eval'"), "CSP must allow wasm-unsafe-eval");
    assert.ok(csp.includes("worker-src 'self' blob:"), "CSP must allow blob workers");
    assert.ok(csp.includes("https://app.aitherium.com"), "CSP connect-src must include app.aitherium.com");
    assert.ok(csp.includes("https://aitherium.com"), "CSP connect-src must include aitherium.com");
    assert.ok(csp.includes("https://weights.aitherium.com"), "CSP connect-src must include weights.aitherium.com");
    assert.ok(csp.includes("https://huggingface.co"), "CSP connect-src must include huggingface.co");
    assert.ok(csp.includes("https://*.hf.co"), "CSP connect-src must include *.hf.co");
    assert.ok(csp.includes("https://ple.a30.services"), "CSP connect-src must include ple.a30.services");
    assert.ok(csp.includes("https://www.openaw.org"), "CSP must include www.openaw.org");
    assert.ok(
      csp.includes("frame-ancestors 'self' https://www.openaw.org https://openaw.org https://aitherium.com https://*.aitherium.com"),
      "CSP frame-ancestors must allow openaw.org and aitherium.com"
    );

    const html = await res.text();
    assert.match(html, /src="\/linux-os\.js(?:\?v=[^"]*)?"/, "HTML must load /linux-os.js");
    assert.ok(html.includes("pithings/unkernel"), "HTML must include pithings/unkernel attribution");
  }
});

test("unkernel-edge: license boundary, zero emojis, zero commercial strings, and postMessage RPC contract present", () => {
  const edgeSrc = readFileSync(path.join(ROOT, "src/unkernel-edge.js"), "utf8");
  const htmlSrc = readFileSync(path.join(ROOT, "public/linux-os.html"), "utf8");
  const jsSrc = readFileSync(path.join(ROOT, "public/linux-os.js"), "utf8");

  assert.equal(isUnkernelEdgePath("/linux"), true);
  assert.equal(isUnkernelEdgePath("/unkernel/web.mjs"), true);
  assert.equal(isUnkernelEdgePath("/api/search"), false);
  assert.equal(contentTypeForUnkernelAsset("unkernel.wasm"), "application/wasm");
  assert.equal(contentTypeForUnkernelAsset("web.mjs"), "text/javascript; charset=utf-8");
  assert.ok(UNKERNEL_ATTRIBUTION.includes("GPL-2.0-only"));
  assert.ok(LINUX_OS_CSP.includes("frame-ancestors"));

  // License boundary: dynamically imports /unkernel/web.mjs, never bundles unkernel.wasm
  assert.ok(jsSrc.includes("/unkernel/web.mjs"));
  assert.doesNotMatch(jsSrc, /data:application\/wasm/i);

  // Boot state ordering: never mark running before waitForShellReady + bootstrapAitherOsUserland
  assert.doesNotMatch(jsSrc, /setStatus\("running",\s*"initializing"\)/);
  assert.ok(jsSrc.includes("allowDuringBoot"));
  assert.ok(jsSrc.includes('emitLinuxReady("error", msg)'));

  // PostMessage RPC contract for @openaw-linux-dock
  for (const token of [
    "openaw:linux-ready",
    "openaw:linux-exec",
    "openaw:linux-result",
    "openaw:linux-sync",
    "__OAW_DONE_",
    "__AITH_RPC_START__",
    "__AITH_RPC_END__",
    "/etc/aitheros/release",
    "/usr/local/bin/awstatus",
    "/usr/local/bin/aither",
    "/usr/local/bin/awkno",
  ]) {
    assert.ok(jsSrc.includes(token), `linux-os.js must contain ${token}`);
  }

  // Zero inline event handlers in HTML (CSP strictness)
  assert.doesNotMatch(htmlSrc, /\son(?:click|submit|keydown|load|change|input)=/i);

  // Zero color emojis and zero commercial strings across all owned files
  const emojiRe = /\p{Extended_Pictographic}/u;
  const commercialPatterns = [/\$0\b/i, /\$20\/mo/i, /\$29\/mo/i, /Aither Pass/i, /Solo Pro/i];
  for (const [name, content] of [
    ["src/unkernel-edge.js", edgeSrc],
    ["public/linux-os.html", htmlSrc],
    ["public/linux-os.js", jsSrc],
  ]) {
    assert.equal(emojiRe.test(content), false, `${name} must contain zero emojis`);
    for (const pat of commercialPatterns) {
      assert.doesNotMatch(content, pat, `${name} must not contain commercial pattern ${pat}`);
    }
  }
});

function makeMockR2Bucket(bytes, etag = "erofs-etag-v1") {
  const store = new Map([[AWNIX_EROFS_R2_KEY, { bytes, etag }]]);
  const calls = [];
  return {
    calls,
    async head(key) {
      calls.push({ op: "head", key });
      const item = store.get(key);
      if (!item) return null;
      return {
        key,
        size: item.bytes.byteLength,
        etag: item.etag,
        httpEtag: `"${item.etag}"`,
      };
    },
    async get(key, opts = {}) {
      calls.push({ op: "get", key, opts });
      const item = store.get(key);
      if (!item) return null;
      let slice = item.bytes;
      if (opts && opts.range && typeof opts.range.offset === "number") {
        const start = opts.range.offset;
        const end = typeof opts.range.length === "number" ? start + opts.range.length : item.bytes.byteLength;
        slice = item.bytes.subarray(start, end);
      }
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(slice);
          controller.close();
        },
      });
      return {
        key,
        size: item.bytes.byteLength,
        etag: item.etag,
        httpEtag: `"${item.etag}"`,
        body: stream,
      };
    },
  };
}

test("unkernel-edge: /unkernel/awnix-browser.erofs serves HEAD, full GET, HTTP Range 206, invalid Range 416, and missing R2 503", async () => {
  const payload = new Uint8Array(16384);
  for (let i = 0; i < payload.length; i++) payload[i] = i & 0xff;
  // Write EROFS magic & kwroot label at superblock offsets 1024 and 1088
  new DataView(payload.buffer).setUint32(1024, 0xe0f5e1e2, true);
  payload.set(new TextEncoder().encode("kwroot"), 1088);

  const r2 = makeMockR2Bucket(payload, "kwroot-sha256-v1");
  const env = makeMockAssetsEnv({ STRATA_CACHE: r2 });

  // 1. HEAD
  const headRes = await worker.fetch(
    new Request(`${ORIGIN}/unkernel/awnix-browser.erofs`, { method: "HEAD" }),
    env,
    CTX
  );
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("content-type"), "application/octet-stream");
  assert.equal(headRes.headers.get("content-length"), "16384");
  assert.equal(headRes.headers.get("accept-ranges"), "bytes");
  assert.equal(headRes.headers.get("etag"), '"kwroot-sha256-v1"');
  assert.equal(headRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(headRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(headRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(
    headRes.headers.get("access-control-expose-headers"),
    "Content-Length, Content-Range, Accept-Ranges, ETag"
  );
  assert.equal(headRes.headers.get("cache-control"), "public, max-age=3600");
  assert.equal((await headRes.arrayBuffer()).byteLength, 0);

  // 2. Full GET
  const fullRes = await worker.fetch(
    new Request(`${ORIGIN}/unkernel/awnix-browser.erofs`, { method: "GET" }),
    env,
    CTX
  );
  assert.equal(fullRes.status, 200);
  assert.equal(fullRes.headers.get("content-length"), "16384");
  assert.equal(fullRes.headers.get("accept-ranges"), "bytes");
  assert.equal(fullRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(fullRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  const fullBytes = new Uint8Array(await fullRes.arrayBuffer());
  assert.equal(fullBytes.byteLength, 16384);
  assert.equal(new DataView(fullBytes.buffer).getUint32(1024, true), 0xe0f5e1e2);

  // 3. HTTP Range: bytes=0-4095 -> 206 Partial Content
  const rangeRes = await worker.fetch(
    new Request(`${ORIGIN}/unkernel/awnix-browser.erofs`, {
      method: "GET",
      headers: { Range: "bytes=0-4095" },
    }),
    env,
    CTX
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get("content-range"), "bytes 0-4095/16384");
  assert.equal(rangeRes.headers.get("content-length"), "4096");
  assert.equal(rangeRes.headers.get("accept-ranges"), "bytes");
  assert.equal(rangeRes.headers.get("etag"), '"kwroot-sha256-v1"');
  assert.equal(rangeRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(rangeRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(rangeRes.headers.get("access-control-allow-origin"), "*");
  const rangeBytes = new Uint8Array(await rangeRes.arrayBuffer());
  assert.equal(rangeBytes.byteLength, 4096);
  assert.equal(new DataView(rangeBytes.buffer).getUint32(1024, true), 0xe0f5e1e2);
  assert.equal(new TextDecoder().decode(rangeBytes.subarray(1088, 1094)), "kwroot");

  // 4. Invalid Ranges -> 416 Range Not Satisfiable
  for (const badRange of ["bytes=999999-1000000", "bytes=500-100", "bytes=0-10,20-30", "items=0-10"]) {
    const badRes = await worker.fetch(
      new Request(`${ORIGIN}/unkernel/awnix-browser.erofs`, {
        method: "GET",
        headers: { Range: badRange },
      }),
      env,
      CTX
    );
    assert.equal(badRes.status, 416, `Expected 416 for Range: ${badRange}`);
    assert.equal(badRes.headers.get("content-range"), "bytes */16384");
    assert.equal(badRes.headers.get("cross-origin-embedder-policy"), "require-corp");
    assert.equal(badRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  }

  // 5. parseByteRange unit edge cases
  assert.deepEqual(parseByteRange("bytes=0-4095", 16384), { ok: true, start: 0, end: 4095, length: 4096 });
  assert.deepEqual(parseByteRange("bytes=16000-", 16384), { ok: true, start: 16000, end: 16383, length: 384 });
  assert.deepEqual(parseByteRange("bytes=-512", 16384), { ok: true, start: 15872, end: 16383, length: 512 });
  assert.equal(parseByteRange("bytes=16384-16400", 16384).ok, false);

  // 6. Unbound STRATA_CACHE or missing key -> clean 503 JSON
  const unboundRes = await worker.fetch(
    new Request(`${ORIGIN}/unkernel/awnix-browser.erofs`),
    makeMockAssetsEnv(),
    CTX
  );
  assert.equal(unboundRes.status, 503);
  const unboundJson = await unboundRes.json();
  assert.equal(unboundJson.ok, false);

  const emptyBucket = { async head() { return null; }, async get() { return null; } };
  const missingRes = await worker.fetch(
    new Request(`${ORIGIN}/unkernel/awnix-browser.erofs`),
    makeMockAssetsEnv({ STRATA_CACHE: emptyBucket }),
    CTX
  );
  assert.equal(missingRes.status, 503);
  const missingJson = await missingRes.json();
  assert.equal(missingJson.ok, false);
});

test("unkernel-edge: /workers/:file allowlists awzeal assets, sets COEP/CORP/MIME, and rejects traversal with 400", async () => {
  assert.equal(isWorkersEdgePath("/workers/manifest.json"), true);
  assert.equal(isWorkersEdgePath("/api/search"), false);
  assert.ok(WORKERS_ALLOWLIST.has("awzeal-mt.wasm"));
  assert.ok(WORKERS_ALLOWLIST.has("webgpu-brain-bonsai-worker.js"));
  assert.ok(WORKERS_ALLOWLIST.has("manifest.json"));

  assert.equal(contentTypeForWorkerAsset("awzeal-mt.wasm"), "application/wasm");
  assert.equal(contentTypeForWorkerAsset("webgpu-brain-bonsai-worker.js"), "text/javascript; charset=utf-8");
  assert.equal(contentTypeForWorkerAsset("manifest.json"), "application/json; charset=utf-8");

  const mockFetch = async (url) => {
    if (url === "https://app.aitherium.com/workers/awzeal-mt.wasm") {
      return new Response(new Uint8Array([0x00, 0x61, 0x73, 0x6d]), {
        status: 200,
        headers: { "content-type": "application/octet-stream", etag: '"awzeal-mt-v1"' },
      });
    }
    if (url === "https://app.aitherium.com/workers/webgpu-brain-bonsai-worker.js") {
      return new Response("self.onmessage = () => {};", {
        status: 200,
        headers: { "content-type": "application/javascript" },
      });
    }
    if (url === "https://app.aitherium.com/workers/manifest.json") {
      return new Response(JSON.stringify({ files: ["awzeal-mt.wasm", "webgpu-brain-bonsai-worker.js"] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const env = makeMockAssetsEnv();

  // Allowed assets
  const wasmUrl = new URL(`${ORIGIN}/workers/awzeal-mt.wasm`);
  const wasmRes = await handleWorkersProxy(new Request(wasmUrl), env, wasmUrl, mockFetch);
  assert.equal(wasmRes.status, 200);
  assert.equal(wasmRes.headers.get("content-type"), "application/wasm");
  assert.equal(wasmRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(wasmRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(wasmRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(wasmRes.headers.get("etag"), '"awzeal-mt-v1"');

  const workerUrl = new URL(`${ORIGIN}/workers/webgpu-brain-bonsai-worker.js`);
  const workerRes = await handleUnkernelEdgeRoute(new Request(workerUrl), env, workerUrl, { fetchImpl: mockFetch });
  assert.equal(workerRes.status, 200);
  assert.equal(workerRes.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(workerRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(workerRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(workerRes.headers.get("access-control-allow-origin"), "*");

  const manifestUrl = new URL(`${ORIGIN}/workers/manifest.json`);
  const manifestRes = await handleWorkersProxy(new Request(manifestUrl), env, manifestUrl, mockFetch);
  assert.equal(manifestRes.status, 200);
  assert.equal(manifestRes.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(manifestRes.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.equal(manifestRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(manifestRes.headers.get("access-control-allow-origin"), "*");

  // Traversal & non-allowlisted paths -> 400 through full worker.fetch
  for (const badPath of [
    "/workers/",
    "/workers/../secret",
    "/workers/..%2fsecret",
    "/workers/%2e%2e%2fetc%2fpasswd",
    "/workers/sub/awzeal.wasm",
    "/workers/not-allowlisted.js",
    "/workers/.env",
  ]) {
    assert.equal(validateWorkerFilename(badPath).ok, false, `Validator must reject ${badPath}`);
    if (badPath.includes("/../")) {
      // Simulate raw un-normalized HTTP request (e.g. curl --path-as-is /workers/../secret)
      const rawReq = { method: "GET", url: `${ORIGIN}${badPath}`, headers: new Headers() };
      const res = await worker.fetch(rawReq, env, CTX);
      assert.equal(res.status, 400, `Raw GET ${badPath} via worker.fetch must return 400`);
      assert.equal(res.headers.get("cross-origin-embedder-policy"), "require-corp");
      assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
    } else {
      const res = await worker.fetch(new Request(`${ORIGIN}${badPath}`), env, CTX);
      assert.equal(res.status, 400, `GET ${badPath} via worker.fetch must return 400`);
      assert.equal(res.headers.get("cross-origin-embedder-policy"), "require-corp");
      assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
    }
  }
});

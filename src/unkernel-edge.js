// src/unkernel-edge.js — Edge runtime proxy & Cross-Origin Isolated page handler
// for AitherOS Linux 7.3.4+ in-browser WASM (pithings/unkernel).
//
// LICENSE BOUNDARY (NON-NEGOTIABLE):
//   - pithings/unkernel JS SDK (web.mjs) is MIT-licensed.
//   - Unmodified unkernel.wasm (Linux 7.3.4+ aarch64) is GPL-2.0-only.
//   - NEVER bundle or statically link unkernel.wasm into any openAW JS bundle.
//     This module dynamically proxies unmodified upstream assets at runtime
//     from https://app.aitherium.com/unkernel/ (fallback https://aitherium.com/unkernel/).

export const UNKERNEL_ATTRIBUTION =
  "Linux 7.3.4+ WebAssembly kernel powered by pithings/unkernel (MIT SDK / GPL-2.0-only unmodified kernel binary — https://github.com/pithings/unkernel)";

export const DEFAULT_UNKERNEL_PRIMARY_ORIGIN = "https://app.aitherium.com";
export const DEFAULT_UNKERNEL_FALLBACK_ORIGIN = "https://aitherium.com";

export const AWNIX_EROFS_FILENAME = "awnix-browser.erofs";
export const AWNIX_EROFS_R2_KEY = "unkernel/awnix-browser.erofs";

export const WORKERS_ALLOWLIST = new Set([
  "manifest.json",
  "aither-voice-worker.js",
  "awzeal-mt.wasm",
  "awzeal.wasm",
  "bonsai-tools.js",
  "code-embed-wasm-worker.js",
  "code-embed-webgpu-worker.js",
  "espeak-ng-phonemizer.LICENSE.txt",
  "espeak-ng-phonemizer.NOTICE.txt",
  "espeak-ng-phonemizer.js",
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
  "webgpu-brain-bonsai-worker.js",
  "webgpu-brain-wasm-worker.js",
  "webml-memory.iife.js",
  "webml-memory.js",
  "wllama.wasm",
]);

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]{1,80}$/;
const ALLOWED_EXT_RE = /\.(?:mjs|js|wasm|erofs)$/i;

export const LINUX_OS_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob: 'sha256-WJ5nu2ihX41J+gYpRDg7EwiwXxhk0l5CvpONkXO0QPs=' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: https://www.openaw.org https://openaw.org https://*.a30.run",
  "connect-src 'self' blob: data: https://cloudflareinsights.com https://www.openaw.org https://openaw.org https://opencopilot.dev https://www.opencopilot.dev https://app.aitherium.com https://aitherium.com https://weights.aitherium.com https://artifact.aitherium.com https://huggingface.co https://*.hf.co https://ple.a30.services",
  "base-uri 'none'",
  "object-src 'none'",
  "form-action 'self'",
  "frame-ancestors 'self' https://www.openaw.org https://openaw.org https://aitherium.com https://*.aitherium.com https://opencopilot.dev https://www.opencopilot.dev",
  "upgrade-insecure-requests",
].join("; ");

export function isUnkernelEdgePath(pathname) {
  const p = String(pathname || "");
  return (
    p === "/linux" ||
    p === "/linux/" ||
    p === "/linux-os.html" ||
    p === "/unkernel" ||
    p.startsWith("/unkernel/")
  );
}

export function isWorkersEdgePath(pathname) {
  const p = String(pathname || "");
  return p === "/workers" || p.startsWith("/workers/");
}

/**
 * Strictly validate an asset path under /unkernel/:file or /unkernel/_chunks/:file.
 * Rejects path traversal (..), raw or percent-encoded slashes/backslashes,
 * arbitrary subdirectories, double slashes, hidden dotfiles, overly long names,
 * and non-allowlisted extensions.
 */
export function validateUnkernelFilename(rawPathname) {
  const raw = String(rawPathname || "");
  if (!raw.startsWith("/unkernel/")) {
    return { ok: false, reason: "missing_filename" };
  }
  const rawRest = raw.slice("/unkernel/".length);
  if (!rawRest) {
    return { ok: false, reason: "missing_filename" };
  }
  // Reject traversal sequences, backslashes, double slashes, or encoded separators before decoding
  if (
    rawRest.includes("\\") ||
    rawRest.includes("..") ||
    rawRest.includes("//") ||
    /%(?:2f|5c|2e|00)/i.test(rawRest)
  ) {
    return { ok: false, reason: "path_traversal_rejected" };
  }

  let prefix = "";
  let leafRaw = rawRest;
  if (rawRest.startsWith("_chunks/")) {
    prefix = "_chunks/";
    leafRaw = rawRest.slice("_chunks/".length);
  }
  if (!leafRaw || leafRaw.includes("/")) {
    return { ok: false, reason: "path_traversal_rejected" };
  }

  let decoded;
  try {
    decoded = decodeURIComponent(leafRaw);
  } catch {
    return { ok: false, reason: "invalid_encoding" };
  }
  if (
    decoded !== leafRaw ||
    decoded.includes("/") ||
    decoded.includes("\\") ||
    decoded.includes("..") ||
    decoded.startsWith(".") ||
    !SAFE_FILENAME_RE.test(decoded)
  ) {
    return { ok: false, reason: "invalid_filename" };
  }
  if (!ALLOWED_EXT_RE.test(decoded)) {
    return { ok: false, reason: "disallowed_extension" };
  }
  return { ok: true, filename: `${prefix}${decoded}` };
}

export function contentTypeForUnkernelAsset(filename, upstreamContentType = "") {
  const lower = String(filename || "").toLowerCase();
  if (lower.endsWith(".wasm")) return "application/wasm";
  if (lower.endsWith(".mjs") || lower.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (lower.endsWith(".erofs")) return "application/octet-stream";
  return upstreamContentType || "application/octet-stream";
}

/**
 * Strictly validate an allowlisted worker asset path under /workers/:file.
 * Rejects path traversal, slashes/backslashes, percent-encoded separators,
 * hidden dotfiles, and any filename not in WORKERS_ALLOWLIST.
 */
export function validateWorkerFilename(rawPathname) {
  const raw = String(rawPathname || "");
  if (!raw.startsWith("/workers/")) {
    return { ok: false, reason: "missing_filename" };
  }
  const rawRest = raw.slice("/workers/".length);
  if (!rawRest) {
    return { ok: false, reason: "missing_filename" };
  }
  if (
    rawRest.includes("\\") ||
    rawRest.includes("..") ||
    rawRest.includes("/") ||
    /%(?:2f|5c|2e|00)/i.test(rawRest)
  ) {
    return { ok: false, reason: "path_traversal_rejected" };
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawRest);
  } catch {
    return { ok: false, reason: "invalid_encoding" };
  }
  if (
    decoded !== rawRest ||
    decoded.includes("/") ||
    decoded.includes("\\") ||
    decoded.includes("..") ||
    decoded.startsWith(".") ||
    !SAFE_FILENAME_RE.test(decoded)
  ) {
    return { ok: false, reason: "invalid_filename" };
  }
  if (!WORKERS_ALLOWLIST.has(decoded)) {
    return { ok: false, reason: "disallowed_worker_asset" };
  }
  return { ok: true, filename: decoded };
}

export function contentTypeForWorkerAsset(filename, upstreamContentType = "") {
  const lower = String(filename || "").toLowerCase();
  if (lower.endsWith(".wasm")) return "application/wasm";
  if (lower.endsWith(".mjs") || lower.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
  return upstreamContentType || "application/octet-stream";
}

function extractRawPathname(req, url) {
  let rawPathname = String((url && url.pathname) || "");
  try {
    const m = /^https?:\/\/[^/?#]+([^?#]*)/i.exec(String((req && req.url) || ""));
    if (m && m[1]) rawPathname = m[1];
  } catch {
    // keep url.pathname
  }
  return rawPathname;
}

/**
 * Parse a single HTTP byte-range header against total size.
 * Returns { ok: true, start, end, length } or { ok: false }.
 */
export function parseByteRange(rangeHeader, totalSize) {
  const total = Number(totalSize);
  if (!Number.isFinite(total) || total <= 0) return { ok: false };
  const raw = String(rangeHeader || "").trim();
  const m = /^bytes=(\d*)-(\d*)$/i.exec(raw);
  if (!m) return { ok: false };

  const startStr = m[1];
  const endStr = m[2];
  if (!startStr && !endStr) return { ok: false };

  let start;
  let end;
  if (!startStr) {
    // Suffix range: bytes=-N
    const suffix = Number(endStr);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { ok: false };
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(startStr);
    if (!Number.isSafeInteger(start) || start < 0 || start >= total) return { ok: false };
    if (!endStr) {
      end = total - 1;
    } else {
      end = Number(endStr);
      if (!Number.isSafeInteger(end) || end < start) return { ok: false };
      if (end >= total) end = total - 1;
    }
  }
  return { ok: true, start, end, length: end - start + 1 };
}

function buildErofsHeaders({ etag, contentLength, contentRange } = {}) {
  const headers = new Headers({
    "content-type": "application/octet-stream",
    "accept-ranges": "bytes",
    "cross-origin-embedder-policy": "require-corp",
    "cross-origin-resource-policy": "cross-origin",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, HEAD, OPTIONS",
    "access-control-expose-headers": "Content-Length, Content-Range, Accept-Ranges, ETag",
    "cache-control": "public, max-age=3600",
    "x-content-type-options": "nosniff",
    "x-unkernel-source": "r2:openaw-strata-cache",
  });
  if (etag) headers.set("etag", etag);
  if (contentLength !== undefined && contentLength !== null) {
    headers.set("content-length", String(contentLength));
  }
  if (contentRange) headers.set("content-range", contentRange);
  return headers;
}

function normalizeR2Etag(obj) {
  if (!obj) return "";
  if (obj.httpEtag) return String(obj.httpEtag);
  if (obj.etag) {
    const e = String(obj.etag);
    return e.startsWith('"') ? e : `"${e}"`;
  }
  return "";
}

export async function handleAwnixErofsR2(req, env) {
  const method = String(req.method || "GET").toUpperCase();
  const corsErrorHeaders = {
    "cross-origin-embedder-policy": "require-corp",
    "cross-origin-resource-policy": "cross-origin",
    "access-control-allow-origin": "*",
    "access-control-expose-headers": "Content-Length, Content-Range, Accept-Ranges, ETag",
  };

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsErrorHeaders,
        "access-control-allow-methods": "GET, HEAD, OPTIONS",
        "access-control-allow-headers": "Range, If-None-Match",
        "cache-control": "public, max-age=3600",
      },
    });
  }
  if (method !== "GET" && method !== "HEAD") {
    return jsonError(405, "method_not_allowed", "Use GET or HEAD for /unkernel/awnix-browser.erofs", corsErrorHeaders);
  }

  const bucket = env && env.STRATA_CACHE;
  if (!bucket || typeof bucket.head !== "function" || typeof bucket.get !== "function") {
    return jsonError(
      503,
      "strata_cache_unavailable",
      "R2 STRATA_CACHE binding is not configured for awnix-browser.erofs",
      corsErrorHeaders
    );
  }

  if (method === "HEAD") {
    let headObj = null;
    try {
      headObj = await bucket.head(AWNIX_EROFS_R2_KEY);
    } catch {
      headObj = null;
    }
    if (!headObj || !Number.isFinite(Number(headObj.size))) {
      return jsonError(
        503,
        "erofs_image_unavailable",
        "awnix-browser.erofs image is not currently available in STRATA_CACHE",
        corsErrorHeaders
      );
    }
    const headers = buildErofsHeaders({
      etag: normalizeR2Etag(headObj),
      contentLength: Number(headObj.size),
    });
    return new Response(null, { status: 200, headers });
  }

  const rangeHeader = req.headers.get("range");
  if (rangeHeader) {
    let headObj = null;
    try {
      headObj = await bucket.head(AWNIX_EROFS_R2_KEY);
    } catch {
      headObj = null;
    }
    if (!headObj || !Number.isFinite(Number(headObj.size))) {
      return jsonError(
        503,
        "erofs_image_unavailable",
        "awnix-browser.erofs image is not currently available in STRATA_CACHE",
        corsErrorHeaders
      );
    }
    const total = Number(headObj.size);
    const parsed = parseByteRange(rangeHeader, total);
    if (!parsed.ok) {
      const headers = buildErofsHeaders({
        etag: normalizeR2Etag(headObj),
        contentRange: `bytes */${total}`,
      });
      headers.set("cache-control", "no-store");
      return new Response(null, { status: 416, headers });
    }

    let obj = null;
    try {
      obj = await bucket.get(AWNIX_EROFS_R2_KEY, {
        range: { offset: parsed.start, length: parsed.length },
      });
    } catch {
      obj = null;
    }
    if (!obj || !obj.body) {
      return jsonError(
        503,
        "erofs_image_unavailable",
        "Unable to read byte range for awnix-browser.erofs from STRATA_CACHE",
        corsErrorHeaders
      );
    }
    const headers = buildErofsHeaders({
      etag: normalizeR2Etag(obj) || normalizeR2Etag(headObj),
      contentLength: parsed.length,
      contentRange: `bytes ${parsed.start}-${parsed.end}/${total}`,
    });
    return new Response(obj.body, { status: 206, headers });
  }

  let obj = null;
  try {
    obj = await bucket.get(AWNIX_EROFS_R2_KEY);
  } catch {
    obj = null;
  }
  if (!obj || !obj.body) {
    return jsonError(
      503,
      "erofs_image_unavailable",
      "awnix-browser.erofs image is not currently available in STRATA_CACHE",
      corsErrorHeaders
    );
  }
  const headers = buildErofsHeaders({
    etag: normalizeR2Etag(obj),
    contentLength: Number.isFinite(Number(obj.size)) ? Number(obj.size) : null,
  });
  return new Response(obj.body, { status: 200, headers });
}

export async function handleWorkersProxy(req, env, url, fetchImpl = fetch) {
  const method = String(req.method || "GET").toUpperCase();
  const corsHeaders = {
    "cross-origin-embedder-policy": "require-corp",
    "cross-origin-resource-policy": "cross-origin",
    "access-control-allow-origin": "*",
  };
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders,
        "access-control-allow-methods": "GET, HEAD, OPTIONS",
        "access-control-allow-headers": "Range, If-None-Match",
        "cache-control": "public, max-age=3600",
      },
    });
  }
  if (method !== "GET" && method !== "HEAD") {
    return jsonError(405, "method_not_allowed", "Use GET or HEAD for /workers/* assets", corsHeaders);
  }

  const rawPathname = extractRawPathname(req, url);
  const check = validateWorkerFilename(rawPathname);
  if (!check.ok) {
    return jsonError(400, check.reason, "Invalid or non-allowlisted worker asset filename", corsHeaders);
  }

  const primaryOrigin = String((env && env.WORKERS_UPSTREAM_ORIGIN) || (env && env.UNKERNEL_UPSTREAM_ORIGIN) || DEFAULT_UNKERNEL_PRIMARY_ORIGIN).replace(/\/+$/, "");
  const fallbackOrigin = String((env && env.UNKERNEL_FALLBACK_ORIGIN) || DEFAULT_UNKERNEL_FALLBACK_ORIGIN).replace(/\/+$/, "");
  const origins = primaryOrigin === fallbackOrigin ? [primaryOrigin] : [primaryOrigin, fallbackOrigin];

  const forwardHeaders = new Headers({
    "user-agent": "openaw-worker/1.0",
    "accept": "*/*",
  });
  const inmHdr = req.headers.get("if-none-match");
  if (inmHdr) forwardHeaders.set("if-none-match", inmHdr);

  let upstreamRes = null;
  let usedOrigin = "";
  let lastStatus = 502;

  for (const origin of origins) {
    const targetUrl = `${origin}/workers/${check.filename}`;
    try {
      const res = await fetchImpl(targetUrl, {
        method,
        headers: forwardHeaders,
        redirect: "follow",
      });
      if (res && (res.status === 200 || res.status === 304)) {
        upstreamRes = res;
        usedOrigin = origin;
        break;
      }
      if (res) lastStatus = res.status;
    } catch {
      lastStatus = 502;
    }
  }

  if (!upstreamRes) {
    return jsonError(
      lastStatus === 404 ? 404 : 502,
      lastStatus === 404 ? "worker_asset_not_found" : "worker_upstream_unavailable",
      `Unable to fetch worker asset ${check.filename}`,
      corsHeaders
    );
  }

  const headers = new Headers();
  headers.set("content-type", contentTypeForWorkerAsset(check.filename, upstreamRes.headers.get("content-type") || ""));
  headers.set("cross-origin-embedder-policy", "require-corp");
  headers.set("cross-origin-resource-policy", "cross-origin");
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, HEAD, OPTIONS");
  headers.set("cache-control", check.filename.endsWith(".wasm") ? "public, max-age=86400" : "public, max-age=3600");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-workers-upstream", usedOrigin);

  for (const passthrough of ["content-length", "etag", "last-modified"]) {
    const v = upstreamRes.headers.get(passthrough);
    if (v) headers.set(passthrough, v);
  }

  return new Response(method === "HEAD" ? null : upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers,
  });
}

function jsonError(status, code, message, extraHeaders = {}) {
  return new Response(
    JSON.stringify({ ok: false, error: { code, message } }),
    {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        ...extraHeaders,
      },
    }
  );
}

export async function handleUnkernelProxy(req, env, url, fetchImpl = fetch) {
  // Inspect raw URL pathname before URL normalization can collapse ".." segments.
  const rawPathname = extractRawPathname(req, url);
  if (rawPathname === `/unkernel/${AWNIX_EROFS_FILENAME}`) {
    return handleAwnixErofsR2(req, env);
  }

  const method = String(req.method || "GET").toUpperCase();
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, HEAD, OPTIONS",
        "access-control-allow-headers": "Range, If-None-Match",
        "cross-origin-embedder-policy": "require-corp",
        "cross-origin-resource-policy": "cross-origin",
        "cache-control": "public, max-age=86400",
      },
    });
  }
  if (method !== "GET" && method !== "HEAD") {
    return jsonError(405, "method_not_allowed", "Use GET or HEAD for /unkernel/* assets", {
      "cross-origin-resource-policy": "cross-origin",
      "access-control-allow-origin": "*",
    });
  }

  const check = validateUnkernelFilename(rawPathname);
  if (!check.ok) {
    return jsonError(400, check.reason, "Invalid unkernel asset filename", {
      "cross-origin-resource-policy": "cross-origin",
      "access-control-allow-origin": "*",
    });
  }
  if (check.filename === AWNIX_EROFS_FILENAME) {
    return handleAwnixErofsR2(req, env);
  }

  const primaryOrigin = String((env && env.UNKERNEL_UPSTREAM_ORIGIN) || DEFAULT_UNKERNEL_PRIMARY_ORIGIN).replace(/\/+$/, "");
  const fallbackOrigin = String((env && env.UNKERNEL_FALLBACK_ORIGIN) || DEFAULT_UNKERNEL_FALLBACK_ORIGIN).replace(/\/+$/, "");
  const origins = primaryOrigin === fallbackOrigin ? [primaryOrigin] : [primaryOrigin, fallbackOrigin];

  const forwardHeaders = new Headers({
    "user-agent": "openaw-worker/1.0",
    "accept": "*/*",
  });
  const rangeHdr = req.headers.get("range");
  if (rangeHdr) forwardHeaders.set("range", rangeHdr);
  const inmHdr = req.headers.get("if-none-match");
  if (inmHdr) forwardHeaders.set("if-none-match", inmHdr);

  let upstreamRes = null;
  let usedOrigin = "";
  let lastStatus = 502;

  for (const origin of origins) {
    const targetUrl = `${origin}/unkernel/${check.filename}`;
    try {
      const res = await fetchImpl(targetUrl, {
        method,
        headers: forwardHeaders,
        redirect: "follow",
      });
      if (res && (res.status === 200 || res.status === 206 || res.status === 304)) {
        upstreamRes = res;
        usedOrigin = origin;
        break;
      }
      if (res) lastStatus = res.status;
    } catch {
      lastStatus = 502;
    }
  }

  if (!upstreamRes) {
    return jsonError(
      lastStatus === 404 ? 404 : 502,
      lastStatus === 404 ? "unkernel_asset_not_found" : "unkernel_upstream_unavailable",
      `Unable to fetch unmodified unkernel asset ${check.filename}`,
      {
        "cross-origin-resource-policy": "cross-origin",
        "access-control-allow-origin": "*",
      }
    );
  }

  const headers = new Headers();
  headers.set("content-type", contentTypeForUnkernelAsset(check.filename, upstreamRes.headers.get("content-type") || ""));
  headers.set("cross-origin-embedder-policy", "require-corp");
  headers.set("cross-origin-resource-policy", "cross-origin");
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, HEAD, OPTIONS");
  headers.set("cache-control", "public, max-age=86400");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-unkernel-upstream", usedOrigin);

  for (const passthrough of ["content-length", "etag", "last-modified", "accept-ranges", "content-range"]) {
    const v = upstreamRes.headers.get(passthrough);
    if (v) headers.set(passthrough, v);
  }

  return new Response(method === "HEAD" ? null : upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers,
  });
}

function buildLinuxOsHeaders(env) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": LINUX_OS_CSP,
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
    "cross-origin-resource-policy": "same-origin",
    "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "clipboard-read=(self), clipboard-write=(self), geolocation=(), payment=(), usb=()",
    "cache-control": "no-cache",
  });
  headers.delete("x-frame-options");
  if (env && (env.NOINDEX === "1" || env.OPENAW_PRIVATE_INSTANCE === "1")) {
    headers.set("x-robots-tag", "noindex, nofollow");
  }
  return headers;
}

const FALLBACK_LINUX_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AitherOS Linux 7 — openAW In-Browser Kernel</title>
</head>
<body style="margin:0;background:#07080B;color:#F1F5F9;font-family:Inter,system-ui,sans-serif">
  <main style="padding:24px">
    <h1>AitherOS Linux 7 (In-Browser WASM)</h1>
    <p>Loading /linux-os.js runtime...</p>
    <footer>${UNKERNEL_ATTRIBUTION}</footer>
  </main>
  <script type="module" src="/linux-os.js"></script>
</body>
</html>`;

export async function handleLinuxOsPage(req, env, url) {
  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return jsonError(405, "method_not_allowed", "Use GET or HEAD for /linux");
  }

  let body = null;
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    try {
      const assetUrl = new URL("/linux-os.html", url.origin);
      const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: "GET" }));
      if (assetRes && assetRes.ok) {
        body = method === "HEAD" ? null : assetRes.body;
      }
    } catch {
      body = null;
    }
  }

  const headers = buildLinuxOsHeaders(env);
  if (body === null && method !== "HEAD") {
    body = FALLBACK_LINUX_HTML;
  }

  return new Response(body, { status: 200, headers });
}

/**
 * Top-level edge router for /linux, /linux/, /linux-os.html, /unkernel/*, and /workers/*.
 * Must be called in worker.js BEFORE route() and BEFORE withSecurity() so
 * exact COOP/COEP/CORP/CSP headers (and zero X-Frame-Options) are preserved.
 */
export async function handleUnkernelEdgeRoute(req, env, url, deps = {}) {
  const pathname = String((url && url.pathname) || "");
  const rawPathname = extractRawPathname(req, url);
  if (isWorkersEdgePath(pathname) || isWorkersEdgePath(rawPathname)) {
    return handleWorkersProxy(req, env, url, deps.fetchImpl || fetch);
  }
  if (rawPathname.startsWith("/unkernel/") && !pathname.startsWith("/unkernel/")) {
    return handleUnkernelProxy(req, env, url, deps.fetchImpl || fetch);
  }
  if (!isUnkernelEdgePath(pathname)) {
    return null;
  }
  if (pathname === "/linux" || pathname === "/linux/" || pathname === "/linux-os.html") {
    return handleLinuxOsPage(req, env, url);
  }
  if (pathname === "/unkernel" || pathname.startsWith("/unkernel/")) {
    return handleUnkernelProxy(req, env, url, deps.fetchImpl || fetch);
  }
  return null;
}

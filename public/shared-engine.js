/* openAW Shared Browser Engine Loader (Zero-Duplication Bridge)
 *
 * Consumes the exact same first-party WebGPU/WASM inference workers,
 * CPU-WASM MicroEmbedder, awkit/webml memory module, and pithings/unkernel
 * Linux 7.x WASM runtime published by AitherOS (`aitherium.com/workers/`,
 * `aitherium.com/unkernel/`, `weights.aitherium.com`, `ple.a30.services`,
 * `artifact.aitherium.com/microembedder-v1/`).
 *
 * Zero duplicated worker bundles, zero duplicated model weights, zero third-party CDNs.
 * Strict-CSP safe (no eval, no inline handlers).
 */
(function (root) {
  "use strict";

  var CANONICAL_ORIGINS = Object.freeze({
    osEmbedOrigin: "https://aitherium.com/os/",
    workersBase: "https://aitherium.com/workers",
    workersManifestUrl: "https://aitherium.com/workers/manifest.json",
    unkernelBase: "https://aitherium.com/unkernel",
    unkernelEntry: "https://aitherium.com/unkernel/web.mjs",
    weightsOrigin: "https://weights.aitherium.com",
    pleOrigin: "https://ple.a30.services",
    microembedderOrigin: "https://artifact.aitherium.com/microembedder-v1",
  });

  var OS_IFRAME_ALLOW =
    "clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen; cross-origin-isolated";

  var SAFE_ASSET_RE = /^[a-zA-Z0-9._-]+$/;
  var _manifestPromise = null;

  function getConfig() {
    var isolated = Boolean(typeof root !== "undefined" && root && root.crossOriginIsolated);
    var hasSab = typeof SharedArrayBuffer !== "undefined";
    var hasWebGpu = Boolean(typeof navigator !== "undefined" && navigator && navigator.gpu);
    return {
      zeroDuplication: true,
      origins: Object.assign({}, CANONICAL_ORIGINS),
      capabilities: {
        crossOriginIsolated: isolated,
        sharedArrayBuffer: hasSab && isolated,
        webgpu: hasWebGpu,
      },
      isolationPolicy: {
        coop: "same-origin",
        coep: "credentialless",
        iframeAllow: OS_IFRAME_ALLOW,
      },
    };
  }

  function buildOsIframeAllow() {
    return OS_IFRAME_ALLOW;
  }

  function buildOsUrl(opts) {
    var o = opts || {};
    var qs = new URLSearchParams();
    qs.set("channel", o.channel || "welcome");
    qs.set("mode", o.mode || "company");
    if (o.mode !== "personal" && o.project) {
      qs.set("project", String(o.project));
    }
    return CANONICAL_ORIGINS.osEmbedOrigin + "?" + qs.toString();
  }

  function fetchWorkersManifest(fetchImpl) {
    var doFetch = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!doFetch) {
      return Promise.reject(new Error("fetch is unavailable in this environment"));
    }
    if (!fetchImpl && _manifestPromise) return _manifestPromise;
    var p = Promise.resolve(
      doFetch(CANONICAL_ORIGINS.workersManifestUrl, { mode: "cors", credentials: "omit" })
    ).then(function (res) {
      if (!res || !res.ok) {
        throw new Error("Failed to fetch shared workers manifest (HTTP " + (res ? res.status : "0") + ")");
      }
      return res.json();
    }).then(function (data) {
      if (!data || !Array.isArray(data.files) || data.files.length === 0) {
        throw new Error("Shared workers manifest is missing non-empty files[] list");
      }
      return data;
    });
    if (!fetchImpl) {
      _manifestPromise = p.catch(function (err) {
        _manifestPromise = null;
        throw err;
      });
      return _manifestPromise;
    }
    return p;
  }

  function resolveWorkerAsset(filename, manifest) {
    var name = String(filename || "").trim();
    if (!name || !SAFE_ASSET_RE.test(name) || name.indexOf("..") >= 0) {
      throw new Error("Invalid shared worker asset name: " + name);
    }
    if (manifest && Array.isArray(manifest.files) && manifest.files.indexOf(name) < 0) {
      throw new Error("Worker asset not present in canonical manifest: " + name);
    }
    return CANONICAL_ORIGINS.workersBase + "/" + name;
  }

  function createSharedWorker(filename, opts) {
    var o = opts || {};
    var url = resolveWorkerAsset(filename, o.manifest);
    if (typeof Worker !== "function" || typeof Blob !== "function" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      throw new Error("Web Worker + Blob URL APIs are required to spawn shared workers");
    }
    // Cross-origin Worker bootstrap: browsers enforce same-origin on Worker(url),
    // so a 1-line module Blob imports the canonical bundle from aitherium.com/workers/
    // with zero local file duplication (permitted by worker-src 'self' blob: + CORP: cross-origin).
    var shim = new Blob(['import "' + url + '";\n'], { type: "text/javascript" });
    var blobUrl = URL.createObjectURL(shim);
    var worker = new Worker(blobUrl, { type: "module", name: o.name || filename });
    // Revoke after microtask/tick once the browser initiates the module graph fetch.
    if (typeof setTimeout === "function") {
      setTimeout(function () {
        try { URL.revokeObjectURL(blobUrl); } catch (_) {}
      }, 5000);
    }
    return worker;
  }

  function loadMemoryModule(importImpl) {
    var url = resolveWorkerAsset("webml-memory.js");
    if (typeof importImpl === "function") return importImpl(url);
    return import(url);
  }

  function loadUnkernelSdk(opts) {
    var o = opts || {};
    var isolated = typeof o.crossOriginIsolated === "boolean"
      ? o.crossOriginIsolated
      : Boolean(typeof root !== "undefined" && root && root.crossOriginIsolated);
    if (!isolated) {
      return Promise.reject(
        new Error(
          "unkernel Linux 7.x WASM requires cross-origin isolation (COOP: same-origin + COEP: credentialless) for SharedArrayBuffer. " +
          "Ensure this page is served with COOP/COEP headers or open https://app.aitherium.com/aitherzeal."
        )
      );
    }
    var entry = CANONICAL_ORIGINS.unkernelEntry;
    if (typeof o.importImpl === "function") return o.importImpl(entry);
    return import(entry);
  }

  var api = Object.freeze({
    ORIGINS: CANONICAL_ORIGINS,
    OS_IFRAME_ALLOW: OS_IFRAME_ALLOW,
    getConfig: getConfig,
    buildOsIframeAllow: buildOsIframeAllow,
    buildOsUrl: buildOsUrl,
    fetchWorkersManifest: fetchWorkersManifest,
    resolveWorkerAsset: resolveWorkerAsset,
    createSharedWorker: createSharedWorker,
    loadMemoryModule: loadMemoryModule,
    loadUnkernelSdk: loadUnkernelSdk,
  });

  if (root && typeof root === "object") {
    root.OpenAWSharedEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this));

// public/linux-os.js — awnix Linux 7 (7.3.4+ aarch64) + In-Browser awzeal Engine Workbench
// Dynamically imports unmodified pithings/unkernel SDK (/unkernel/web.mjs) and GPL-2.0-only
// unkernel.wasm at runtime, boots directly into awnix-browser.erofs (kwroot EROFS via HTTP
// Range streaming) with clean fallback to built-in BusyBox initramfs, and bridges in-browser
// awzeal WebGPU + awzeal-mt.wasm SIMD128 local inference into the POSIX shell & UI.
//
// VERIFIED LIVE AWZEAL WORKER PROTOCOL (from AitherVeil bonsai-worker-core.ts &
// bonsai-wasm-worker-core.ts + /workers/manifest.json):
//   WebGPU Worker: /workers/webgpu-brain-bonsai-worker.js  (ES module Worker)
//     - Load request:      { type: "load", modelId }  where modelId is a catalog ID:
//                          "bonsai-1.7b" | "bonsai-4b" | "bonsai2-4b" | "aitherbits-4b-v2"
//                          (worker resolves mirror https://weights.aitherium.com/<file> + HF)
//     - Generate request:  { type: "generate", messages: [{ role, content }], maxTokens,
//                            temperature, topK, topP, repetitionPenalty }
//     - Interrupt request: { type: "interrupt" }
//     - Responses:
//         { type: "progress", progress?: 0..100, file?: string }
//         { type: "ready", modelId: string, gpu?: { cls, vendor?, architecture?, gbps } }
//         { type: "token", text: string, channel?: "thinking" | "answer" | "tool" }
//         { type: "done", text: string, reasoning?: string, tokensPerSecond?: number }
//         { type: "error", message: string, fatal?: "device-lost" }
//
//   WASM CPU Worker: /workers/webgpu-brain-wasm-worker.js  (ES module Worker)
//     - Internally selects AwzealWasmRuntime (/workers/awzeal-mt.wasm when crossOriginIsolated
//       + SharedArrayBuffer exist, else /workers/awzeal.wasm) for PTQ1_0 / PQ2_0 / Q2_0 / Q1_0
//       (AitherBits-4B-v2, Ternary-Bonsai-2-4B), or wllama (/workers/wllama.wasm) for TQ1_0.
//     - Load request:      { type: "load", modelId }  where modelId MUST be the full HTTPS
//                          GGUF URL (worker runs HEAD on modelId directly via resolveModel).
//     - Generate / Interrupt / Responses: identical shape to WebGPU worker above.

const UNKERNEL_ATTRIBUTION =
  "Linux 7.3.4+ WebAssembly kernel powered by pithings/unkernel (MIT SDK / GPL-2.0-only unmodified kernel binary — https://github.com/pithings/unkernel)";

const SDK_URLS = [
  "/unkernel/web.mjs",
  "https://app.aitherium.com/unkernel/web.mjs",
  "https://aitherium.com/unkernel/web.mjs",
];

const AWNIX_EROFS_PATH = "/unkernel/awnix-browser.erofs";
const AWZEAL_WEBGPU_WORKER_URL = "/workers/webgpu-brain-bonsai-worker.js";
const AWZEAL_WASM_WORKER_URL = "/workers/webgpu-brain-wasm-worker.js";
const WEIGHTS_MIRROR_BASE = "https://weights.aitherium.com";

const MAX_TERM_NODES = 1200;
const RPC_ENVELOPE_RE = /__AITH_RPC_START__([^\r\n]+?)__AITH_RPC_END__/g;

// Minimal valid WebAssembly module containing a v128.const SIMD128 instruction
const WASM_SIMD_PROBE_BYTES = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123,
  3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
]);

// Verified in-browser model catalog backed by webgpu-brain-bonsai-worker.js & webgpu-brain-wasm-worker.js
const AWZEAL_MODELS = [
  {
    id: "bonsai-1.7b",
    label: "Bonsai-1.7B-Q1_0",
    sizeMb: 236,
    lane: "webgpu",
    backendLabel: "WebGPU",
    workerUrl: AWZEAL_WEBGPU_WORKER_URL,
    workerModelId: "bonsai-1.7b",
    weightsUrl: `${WEIGHTS_MIRROR_BASE}/Bonsai-1.7B-Q1_0.gguf`,
  },
  {
    id: "bonsai-4b",
    label: "Bonsai-4B-Q1_0",
    sizeMb: 545,
    lane: "webgpu",
    backendLabel: "WebGPU",
    workerUrl: AWZEAL_WEBGPU_WORKER_URL,
    workerModelId: "bonsai-4b",
    weightsUrl: `${WEIGHTS_MIRROR_BASE}/Bonsai-4B-Q1_0.gguf`,
  },
  {
    id: "bonsai2-4b",
    label: "Ternary-Bonsai-2-4B",
    sizeMb: 906,
    lane: "webgpu",
    backendLabel: "WebGPU",
    workerUrl: AWZEAL_WEBGPU_WORKER_URL,
    workerModelId: "bonsai2-4b",
    weightsUrl: `${WEIGHTS_MIRROR_BASE}/Ternary-Bonsai-2-4B-PTQ1_0.gguf`,
  },
  {
    id: "aitherbits-4b-v2",
    label: "AitherBits-4B-v2 PTQ1_0",
    sizeMb: 2571,
    lane: "webgpu",
    backendLabel: "WebGPU",
    workerUrl: AWZEAL_WEBGPU_WORKER_URL,
    workerModelId: "aitherbits-4b-v2",
    weightsUrl: `${WEIGHTS_MIRROR_BASE}/AitherBits-4B-v2-Qwen35-PTQ1_0.gguf`,
  },
  {
    id: "awzeal-wasm-bonsai-1.7b",
    label: "Bonsai-1.7B-TQ1_0 (CPU)",
    sizeMb: 533,
    lane: "wasm",
    backendLabel: "wllama.wasm",
    workerUrl: AWZEAL_WASM_WORKER_URL,
    workerModelId: `${WEIGHTS_MIRROR_BASE}/Bonsai-1.7B-TQ1_0.gguf`,
    weightsUrl: `${WEIGHTS_MIRROR_BASE}/Bonsai-1.7B-TQ1_0.gguf`,
  },
  {
    id: "awzeal-wasm-bonsai2-4b",
    label: "Ternary-Bonsai-2-4B (awzeal-mt.wasm)",
    sizeMb: 906,
    lane: "wasm",
    backendLabel: "awzeal-mt.wasm",
    workerUrl: AWZEAL_WASM_WORKER_URL,
    workerModelId: `${WEIGHTS_MIRROR_BASE}/Ternary-Bonsai-2-4B-PTQ1_0.gguf`,
    weightsUrl: `${WEIGHTS_MIRROR_BASE}/Ternary-Bonsai-2-4B-PTQ1_0.gguf`,
  },
  {
    id: "awzeal-wasm-aitherbits-4b",
    label: "AitherBits-4B-v2 (awzeal-mt.wasm)",
    sizeMb: 2571,
    lane: "wasm",
    backendLabel: "awzeal-mt.wasm",
    workerUrl: AWZEAL_WASM_WORKER_URL,
    workerModelId: `${WEIGHTS_MIRROR_BASE}/AitherBits-4B-v2-Qwen35-PTQ1_0.gguf`,
    weightsUrl: `${WEIGHTS_MIRROR_BASE}/AitherBits-4B-v2-Qwen35-PTQ1_0.gguf`,
  },
];

// DOM elements
const els = {
  statusDot: document.getElementById("statusDot"),
  statusBadge: document.getElementById("statusBadge"),
  distroBadge: document.getElementById("distroBadge"),
  unameBadge: document.getElementById("unameBadge"),
  bootMsBadge: document.getElementById("bootMsBadge"),
  coiBadge: document.getElementById("coiBadge"),
  diskBadge: document.getElementById("diskBadge"),
  wsBadge: document.getElementById("wsBadge"),
  btnSync: document.getElementById("btnSync"),
  btnClear: document.getElementById("btnClear"),
  btnResetDisk: document.getElementById("btnResetDisk"),
  btnReboot: document.getElementById("btnReboot"),
  btnSidebar: document.getElementById("btnSidebar"),
  btnPreviewApp: document.getElementById("btnPreviewApp"),
  btnOpenCopilot: document.getElementById("btnOpenCopilot"),
  btnOpenTab: document.getElementById("btnOpenTab"),
  awzealDot: document.getElementById("awzealDot"),
  awzealStatusBadge: document.getElementById("awzealStatusBadge"),
  awzealProgressWrap: document.getElementById("awzealProgressWrap"),
  awzealProgressFill: document.getElementById("awzealProgressFill"),
  awzealModelSelect: document.getElementById("awzealModelSelect"),
  btnAwzealLoad: document.getElementById("btnAwzealLoad"),
  btnAwzealStop: document.getElementById("btnAwzealStop"),
  awzealPromptForm: document.getElementById("awzealPromptForm"),
  awzealPromptInput: document.getElementById("awzealPromptInput"),
  btnAwzealRun: document.getElementById("btnAwzealRun"),
  diagBanner: document.getElementById("diagBanner"),
  diagText: document.getElementById("diagText"),
  chipsBar: document.getElementById("chipsBar"),
  termOutput: document.getElementById("termOutput"),
  cmdForm: document.getElementById("cmdForm"),
  cmdInput: document.getElementById("cmdInput"),
  btnRun: document.getElementById("btnRun"),
  fileSidebar: document.getElementById("fileSidebar"),
  sidebarTitle: document.getElementById("sidebarTitle"),
  btnRefreshFiles: document.getElementById("btnRefreshFiles"),
  fileList: document.getElementById("fileList"),
  filePreview: document.getElementById("filePreview"),
  previewPath: document.getElementById("previewPath"),
  previewBody: document.getElementById("previewBody"),
  btnClosePreview: document.getElementById("btnClosePreview"),
  tabFiles: document.getElementById("tabFiles"),
  tabSandbox: document.getElementById("tabSandbox"),
  tabDeploys: document.getElementById("tabDeploys"),
  panelFiles: document.getElementById("panelFiles"),
  panelSandbox: document.getElementById("panelSandbox"),
  panelDeploys: document.getElementById("panelDeploys"),
  btnSandboxRun: document.getElementById("btnSandboxRun"),
  sandboxAppName: document.getElementById("sandboxAppName"),
  btnSandboxDeploy: document.getElementById("btnSandboxDeploy"),
  sandboxStatusText: document.getElementById("sandboxStatusText"),
  sandboxLiveLink: document.getElementById("sandboxLiveLink"),
  appSandboxFrame: document.getElementById("appSandboxFrame"),
  sandboxConsole: document.getElementById("sandboxConsole"),
  btnRefreshDeploys: document.getElementById("btnRefreshDeploys"),
  deployList: document.getElementById("deployList"),
  attributionText: document.getElementById("attributionText"),
};

const ALLOWED_BRIDGE_ORIGINS = new Set([
  window.location.origin,
  "https://opencopilot.dev",
  "https://www.opencopilot.dev",
  "https://www.openaw.org",
  "https://openaw.org",
]);

// Kernel runtime state
const urlParams = new URLSearchParams(window.location.search);
let currentWorkspace = sanitizeSlug(urlParams.get("workspace") || "openaw");
let kernelVm = null;
let kernelState = "idle"; // idle | booting | running | exited | error
let realUname = "";
let bootMs = 0;
let distroMode = "probing"; // probing | awnix-erofs | busybox-fallback
let distroLabel = "distro: probing";
let awnixReleaseBaked = false;
let persistentDiskLabel = "MemoryFs";
let dataDiskLockHeld = false;
let releaseDataDiskLockFn = null;
let loadedUnkernelSdk = null;
let bootedWithPersistentDisk = false;
let autoRecoveredExt4Once = false;
let ext4RecoveryInFlight = false;
const EXT4_CORRUPTION_RE = /EXT4-fs error|checksum invalid|Remounting filesystem read-only|EXT4-fs.*corrupt|JBD2.*error|ext4_.*error|structure needs cleaning/i;
const DATA_DISK_LOCK_NAME = "awnix-kwdata-disk-lock-v1";
let bootReadyPromise = null;
let execChain = Promise.resolve();
let outputListeners = new Set();
let rpcScanBuffer = "";
let activeRpcInFlight = false;
let interactiveLineBuf = "";
let activeSuppressPattern = null;
let commandHistory = [];
let historyCursor = -1;
let decoder = new TextDecoder("utf-8", { fatal: false });

// In-browser awzeal engine state (strictly lazy-loaded; zero auto-download on boot)
const awzealState = {
  status: "idle", // idle | loading | ready | generating | error
  selectedModelId: "bonsai-1.7b",
  loadedModelId: "",
  activeBackend: "", // webgpu | awzeal-mt.wasm | awzeal.wasm | wllama.wasm | ""
  recommendedBackend: "probing",
  activeWorkerUrl: "",
  progress: 0,
  progressDetail: "",
  tokensPerSecond: 0,
  lastOutput: "",
  error: "",
  gpuReport: null,
  capabilities: {
    probed: false,
    webgpu: false,
    webgpuFallback: false,
    adapterLabel: "",
    crossOriginIsolated: Boolean(window.crossOriginIsolated),
    sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
    wasmSimd: false,
    wasmMt: false,
  },
};

let awzealWorker = null;
let awzealLoadPromise = null;
let awzealLoadDeferred = null;
let awzealGenDeferred = null;

function sanitizeSlug(raw) {
  const s = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return s || "openaw";
}

function stripAnsi(str) {
  return String(str || "")
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[@-Z\\-_]/g, "")
    .replace(/\r/g, "");
}

function toBase64Utf8(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function escapeSingleQuotes(s) {
  return String(s || "").replace(/'/g, "'\\''");
}

function getAwzealModel(id) {
  return AWZEAL_MODELS.find((m) => m.id === id) || AWZEAL_MODELS[0];
}

function setStatus(state, label) {
  kernelState = state;
  if (els.statusDot) els.statusDot.setAttribute("data-state", state);
  if (els.statusBadge) {
    els.statusBadge.textContent = label || state;
    els.statusBadge.className =
      "badge " + (state === "running" ? "ok" : state === "error" ? "err" : state === "booting" ? "warn" : "");
  }
}

function setDistroBadge(mode, label) {
  distroMode = mode;
  distroLabel = label;
  if (!els.distroBadge) return;
  els.distroBadge.textContent = label;
  els.distroBadge.title = label;
  els.distroBadge.className =
    "badge " + (mode === "awnix-erofs" ? "ok" : mode === "busybox-fallback" ? "warn" : "");
}

function showDiagnostic(text, isError = false) {
  if (!els.diagBanner || !els.diagText) return;
  els.diagText.textContent = text;
  els.diagBanner.classList.add("visible");
  els.diagBanner.classList.toggle("error", Boolean(isError));
}

function hideDiagnostic() {
  if (!els.diagBanner) return;
  els.diagBanner.classList.remove("visible", "error");
}

function appendLine(text, kind = "out") {
  if (!els.termOutput) return null;
  const line = document.createElement("div");
  line.className = "term-line " + kind;
  line.textContent = String(text);
  els.termOutput.appendChild(line);
  while (els.termOutput.childNodes.length > MAX_TERM_NODES) {
    els.termOutput.removeChild(els.termOutput.firstChild);
  }
  els.termOutput.scrollTop = els.termOutput.scrollHeight;
  return line;
}

function appendStreamText(rawChunk) {
  const clean = stripAnsi(rawChunk);
  if (!clean) return;
  interactiveLineBuf += clean;
  const parts = interactiveLineBuf.split("\n");
  interactiveLineBuf = parts.pop() || "";
  for (const rawLine of parts) {
    if (shouldHideInternalLine(rawLine)) continue;
    appendLine(rawLine, "out");
  }
}

function shouldHideInternalLine(line) {
  const s = String(line || "");
  if (!s) return false;
  if (
    s.includes("__OAW_BOOT_") ||
    s.includes("__OAW_INT_") ||
    s.includes("__OAW_DONE_") ||
    s.includes("__AWNIX_BAKED=") ||
    s.includes("__AITH_RPC_START__") ||
    s.includes("__AITH_RPC_END__") ||
    (activeSuppressPattern && activeSuppressPattern.test(s))
  ) {
    return true;
  }
  return false;
}

function notifyParent(payload) {
  if (window.parent && window.parent !== window) {
    try {
      window.parent.postMessage(payload, window.location.origin);
    } catch {
      // ignore cross-origin parent posting failure
    }
  }
}

function getEffectiveAwzealBackend() {
  return awzealState.activeBackend || awzealState.recommendedBackend || "probing";
}

function isAwzealLoaded() {
  return awzealState.status === "ready" || awzealState.status === "generating";
}

function getAwzealStatusSnapshot() {
  const model = getAwzealModel(awzealState.loadedModelId || awzealState.selectedModelId);
  return {
    status: awzealState.status,
    loaded: isAwzealLoaded(),
    backend: getEffectiveAwzealBackend(),
    recommended_backend: awzealState.recommendedBackend,
    worker: awzealState.activeWorkerUrl || (model ? model.workerUrl : AWZEAL_WEBGPU_WORKER_URL),
    model_id: awzealState.loadedModelId || awzealState.selectedModelId,
    model_label: model ? model.label : "",
    progress: Math.round(awzealState.progress || 0),
    progress_detail: awzealState.progressDetail || "",
    tokens_per_second: Number((awzealState.tokensPerSecond || 0).toFixed(2)),
    webgpu_available: awzealState.capabilities.webgpu,
    webgpu_fallback_adapter: awzealState.capabilities.webgpuFallback,
    webgpu_adapter: awzealState.capabilities.adapterLabel || "",
    wasm_simd: awzealState.capabilities.wasmSimd,
    wasm_mt: awzealState.capabilities.wasmMt,
    cross_origin_isolated: Boolean(window.crossOriginIsolated),
    shared_array_buffer: typeof SharedArrayBuffer !== "undefined",
    distro: distroMode,
    distro_label: distroLabel,
    error: awzealState.error || "",
  };
}

function buildAwzealStatusMessage() {
  const snap = getAwzealStatusSnapshot();
  return {
    type: "openaw:awzeal-status",
    status: snap.status,
    loaded: snap.loaded,
    backend: snap.backend,
    recommendedBackend: snap.recommended_backend,
    worker: snap.worker,
    model: snap.model_id,
    modelId: snap.model_id,
    modelLabel: snap.model_label,
    progress: snap.progress,
    progressDetail: snap.progress_detail,
    tokPerSec: snap.tokens_per_second,
    tokensPerSecond: snap.tokens_per_second,
    webgpu: snap.webgpu_available,
    wasm: snap.wasm_mt || snap.wasm_simd,
    webgpuAvailable: snap.webgpu_available,
    webgpuAdapter: snap.webgpu_adapter,
    wasmSimdAvailable: snap.wasm_simd,
    wasmMtAvailable: snap.wasm_mt,
    crossOriginIsolated: snap.cross_origin_isolated,
    distro: snap.distro_label,
    distroMode: snap.distro,
    distroLabel: snap.distro_label,
    error: snap.error,
  };
}

function buildLinuxReadyMessage(statusOverride, errorMsg) {
  const payload = {
    type: "openaw:linux-ready",
    status: statusOverride || kernelState,
    uname: realUname || "Linux 7.3.4+ aarch64",
    bootMs,
    distro: distroLabel,
    distroMode,
    distroLabel,
    awzealBackend: getEffectiveAwzealBackend(),
    awzealLoaded: isAwzealLoaded(),
    awzealStatus: awzealState.status,
    awzealModel: awzealState.loadedModelId || awzealState.selectedModelId,
    awzealModelId: awzealState.loadedModelId || awzealState.selectedModelId,
    awzealTokPerSec: Number((awzealState.tokensPerSecond || 0).toFixed(2)),
    crossOriginIsolated: Boolean(window.crossOriginIsolated),
    workspace: currentWorkspace,
  };
  if (errorMsg) payload.error = String(errorMsg);
  return payload;
}

function emitAwzealStatus() {
  notifyParent(buildAwzealStatusMessage());
}

function emitLinuxReady(statusOverride, errorMsg) {
  notifyParent(buildLinuxReadyMessage(statusOverride, errorMsg));
}

function renderAwzealUi() {
  const st = awzealState.status;
  const caps = awzealState.capabilities;
  let badgeText = "Probing WebGPU / WASM";
  let badgeCls = "badge accent";
  let dotState = "idle";

  if (st === "loading") {
    const pct = Math.max(0, Math.min(100, Math.round(awzealState.progress || 0)));
    badgeText = `Loading Weights ${pct}%`;
    badgeCls = "badge warn";
    dotState = "loading";
  } else if (st === "generating") {
    const tps = awzealState.tokensPerSecond > 0 ? ` · ${awzealState.tokensPerSecond.toFixed(1)} tok/s` : "";
    badgeText = `awzeal Live${tps}`;
    badgeCls = "badge ok";
    dotState = "generating";
  } else if (st === "ready") {
    const tps = awzealState.tokensPerSecond > 0 ? ` · ${awzealState.tokensPerSecond.toFixed(1)} tok/s` : "";
    badgeText = `awzeal Live${tps}`;
    badgeCls = "badge ok";
    dotState = "live";
  } else if (st === "error") {
    badgeText = "awzeal Error";
    badgeCls = "badge err";
    dotState = "error";
  } else if (caps.probed) {
    if (caps.webgpu && !caps.webgpuFallback) {
      badgeText = "WebGPU Ready";
      badgeCls = "badge accent";
    } else if (caps.wasmMt) {
      badgeText = "awzeal-mt.wasm Ready";
      badgeCls = "badge accent";
    } else if (caps.wasmSimd) {
      badgeText = "awzeal.wasm Ready";
      badgeCls = "badge accent";
    } else {
      badgeText = "WASM Fallback";
      badgeCls = "badge warn";
    }
    dotState = "idle";
  }

  if (els.awzealDot) els.awzealDot.setAttribute("data-state", dotState);
  if (els.awzealStatusBadge) {
    els.awzealStatusBadge.textContent = badgeText;
    els.awzealStatusBadge.className = badgeCls;
    const tipParts = [
      `backend=${getEffectiveAwzealBackend()}`,
      caps.adapterLabel ? `gpu=${caps.adapterLabel}` : "",
      `wasmSimd=${caps.wasmSimd}`,
      `wasmMt=${caps.wasmMt}`,
      awzealState.progressDetail ? `step=${awzealState.progressDetail}` : "",
      awzealState.error ? `error=${awzealState.error}` : "",
    ].filter(Boolean);
    els.awzealStatusBadge.title = tipParts.join(" | ");
  }

  if (els.awzealProgressWrap && els.awzealProgressFill) {
    const showProg = st === "loading";
    els.awzealProgressWrap.classList.toggle("visible", showProg);
    els.awzealProgressWrap.setAttribute("aria-hidden", showProg ? "false" : "true");
    els.awzealProgressFill.style.width = `${Math.max(0, Math.min(100, awzealState.progress || 0))}%`;
  }

  if (els.btnAwzealLoad) {
    if (st === "loading") {
      els.btnAwzealLoad.textContent = "Loading...";
      els.btnAwzealLoad.disabled = true;
    } else if (st === "ready" || st === "generating") {
      const needsSwitch = awzealState.loadedModelId && awzealState.selectedModelId !== awzealState.loadedModelId;
      els.btnAwzealLoad.textContent = needsSwitch ? "Switch Model" : "Unload";
      els.btnAwzealLoad.disabled = st === "generating";
    } else {
      els.btnAwzealLoad.textContent = "Load awzeal";
      els.btnAwzealLoad.disabled = false;
    }
  }

  if (els.btnAwzealStop) {
    els.btnAwzealStop.style.display = st === "generating" ? "inline-flex" : "none";
  }

  if (els.btnAwzealRun) {
    els.btnAwzealRun.disabled = st === "generating";
  }

  emitAwzealStatus();
}

/**
 * Lightweight browser capability probe (WebGPU + crossOriginIsolated + WASM SIMD128).
 * Performs ZERO weight or worker network fetches so initial Linux 7 boot stays instant.
 */
async function probeAwzealCapabilities() {
  const coi = Boolean(window.crossOriginIsolated);
  const hasSab = typeof SharedArrayBuffer !== "undefined";
  let hasSimd = false;
  try {
    hasSimd = typeof WebAssembly === "object" && WebAssembly.validate(WASM_SIMD_PROBE_BYTES);
  } catch {
    hasSimd = false;
  }

  let hasWebGpu = false;
  let webgpuFallback = false;
  let adapterLabel = "";

  if (typeof navigator !== "undefined" && navigator.gpu && typeof navigator.gpu.requestAdapter === "function") {
    try {
      const adapter = await Promise.race([
        navigator.gpu.requestAdapter({ powerPreference: "high-performance" }),
        new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (adapter) {
        hasWebGpu = true;
        const info = adapter.info || {};
        webgpuFallback = Boolean(adapter.isFallbackAdapter || info.isFallbackAdapter);
        const parts = [info.vendor, info.architecture, info.device].filter(Boolean);
        adapterLabel = parts.length ? parts.join(" / ") : (webgpuFallback ? "software-adapter" : "webgpu-adapter");
      }
    } catch {
      hasWebGpu = false;
    }
  }

  const wasmMt = coi && hasSab && hasSimd;
  awzealState.capabilities = {
    probed: true,
    webgpu: hasWebGpu,
    webgpuFallback,
    adapterLabel,
    crossOriginIsolated: coi,
    sharedArrayBuffer: hasSab,
    wasmSimd: hasSimd,
    wasmMt,
  };

  if (hasWebGpu && !webgpuFallback) {
    awzealState.recommendedBackend = "webgpu";
    awzealState.selectedModelId = "bonsai-1.7b";
  } else if (wasmMt) {
    awzealState.recommendedBackend = "awzeal-mt.wasm";
    awzealState.selectedModelId = "awzeal-wasm-bonsai2-4b";
  } else if (hasSimd) {
    awzealState.recommendedBackend = "awzeal.wasm";
    awzealState.selectedModelId = "awzeal-wasm-bonsai-1.7b";
  } else {
    awzealState.recommendedBackend = "wllama.wasm";
    awzealState.selectedModelId = "awzeal-wasm-bonsai-1.7b";
  }

  if (els.awzealModelSelect) {
    els.awzealModelSelect.value = awzealState.selectedModelId;
  }
  renderAwzealUi();
  return awzealState.capabilities;
}

function resolveWorkerBackendName(model) {
  if (model.lane === "webgpu") return "webgpu";
  if (model.backendLabel === "wllama.wasm") return "wllama.wasm";
  return awzealState.capabilities.wasmMt ? "awzeal-mt.wasm" : "awzeal.wasm";
}

function unloadAwzealEngine(reason = "unloaded by user") {
  if (awzealWorker) {
    try {
      awzealWorker.terminate();
    } catch {
      // ignore termination error
    }
    awzealWorker = null;
  }
  if (awzealLoadDeferred) {
    awzealLoadDeferred.reject(new Error(reason));
    awzealLoadDeferred = null;
  }
  if (awzealGenDeferred) {
    awzealGenDeferred.reject(new Error(reason));
    awzealGenDeferred = null;
  }
  awzealLoadPromise = null;
  awzealState.status = "idle";
  awzealState.loadedModelId = "";
  awzealState.activeBackend = "";
  awzealState.activeWorkerUrl = "";
  awzealState.progress = 0;
  awzealState.progressDetail = "";
  awzealState.error = "";
  renderAwzealUi();
  void syncAwzealGuestFiles();
  emitLinuxReady();
}

function stopAwzealGeneration() {
  if (awzealWorker && awzealState.status === "generating") {
    try {
      awzealWorker.postMessage({ type: "interrupt" });
    } catch {
      // ignore
    }
  }
}

async function loadAwzealEngine(requestedModelId, { allowFallbackToWasm = true } = {}) {
  if (!awzealState.capabilities.probed) {
    await probeAwzealCapabilities();
  }

  const targetId = requestedModelId || (els.awzealModelSelect ? els.awzealModelSelect.value : awzealState.selectedModelId);
  const model = getAwzealModel(targetId);

  if (isAwzealLoaded() && awzealState.loadedModelId === model.id && awzealWorker) {
    return getAwzealStatusSnapshot();
  }

  if (awzealLoadPromise && awzealState.status === "loading" && awzealState.selectedModelId === model.id) {
    return awzealLoadPromise;
  }

  // If user chose a WebGPU model on a browser without navigator.gpu, seamlessly select the WASM fallback
  if (model.lane === "webgpu" && !awzealState.capabilities.webgpu && allowFallbackToWasm) {
    const fallbackId = awzealState.capabilities.wasmMt ? "awzeal-wasm-bonsai2-4b" : "awzeal-wasm-bonsai-1.7b";
    appendLine(
      `[awzeal] WebGPU unavailable; switching cleanly to ${fallbackId} (${awzealState.capabilities.wasmMt ? "awzeal-mt.wasm" : "awzeal.wasm"}).`,
      "sys"
    );
    awzealState.selectedModelId = fallbackId;
    if (els.awzealModelSelect) els.awzealModelSelect.value = fallbackId;
    return loadAwzealEngine(fallbackId, { allowFallbackToWasm: false });
  }

  // Tear down any previous worker before spawning a fresh one
  if (awzealWorker) {
    try {
      awzealWorker.terminate();
    } catch {
      // ignore
    }
    awzealWorker = null;
  }

  awzealState.selectedModelId = model.id;
  if (els.awzealModelSelect) els.awzealModelSelect.value = model.id;
  awzealState.status = "loading";
  awzealState.loadedModelId = "";
  awzealState.activeBackend = resolveWorkerBackendName(model);
  awzealState.activeWorkerUrl = model.workerUrl;
  awzealState.progress = 1;
  awzealState.progressDetail = "initializing worker";
  awzealState.error = "";
  renderAwzealUi();

  appendLine(
    `[awzeal] Loading ${model.label} (${model.sizeMb} MB) via ${awzealState.activeBackend} (${model.workerUrl})...`,
    "sys"
  );

  const loadTask = new Promise((resolve, reject) => {
    awzealLoadDeferred = { resolve, reject };

    let worker;
    try {
      worker = new Worker(model.workerUrl, { type: "module" });
    } catch (err) {
      awzealState.status = "error";
      awzealState.error = err && err.message ? err.message : String(err);
      renderAwzealUi();
      awzealLoadDeferred = null;
      reject(err);
      return;
    }

    awzealWorker = worker;

    worker.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "progress") {
        if (typeof msg.progress === "number" && Number.isFinite(msg.progress)) {
          awzealState.progress = Math.max(0, Math.min(100, msg.progress));
        }
        if (typeof msg.file === "string" && msg.file) {
          awzealState.progressDetail = msg.file;
        }
        renderAwzealUi();
        return;
      }

      if (msg.type === "ready") {
        awzealState.status = "ready";
        awzealState.loadedModelId = model.id;
        awzealState.progress = 100;
        awzealState.progressDetail = "ready";
        awzealState.error = "";
        if (msg.gpu) {
          awzealState.gpuReport = msg.gpu;
          if (msg.gpu.vendor || msg.gpu.architecture) {
            awzealState.capabilities.adapterLabel = [msg.gpu.vendor, msg.gpu.architecture].filter(Boolean).join(" / ");
          }
        }
        renderAwzealUi();
        emitLinuxReady();
        void syncAwzealGuestFiles();
        appendLine(
          `[awzeal] Ready: ${model.label} on ${awzealState.activeBackend}. Run awzeal "<prompt>" or use the Infer box.`,
          "rpc"
        );
        if (awzealLoadDeferred) {
          const d = awzealLoadDeferred;
          awzealLoadDeferred = null;
          d.resolve(getAwzealStatusSnapshot());
        }
        return;
      }

      if (msg.type === "token") {
        if (awzealGenDeferred) {
          awzealGenDeferred.onToken(String(msg.text || ""), msg.channel || "answer");
        }
        return;
      }

      if (msg.type === "done") {
        const finalText = String(msg.text || "");
        const tps = typeof msg.tokensPerSecond === "number" && Number.isFinite(msg.tokensPerSecond)
          ? msg.tokensPerSecond
          : 0;
        if (tps > 0) awzealState.tokensPerSecond = tps;
        awzealState.lastOutput = finalText;
        awzealState.status = "ready";
        renderAwzealUi();
        void syncAwzealGuestFiles();
        if (awzealGenDeferred) {
          const d = awzealGenDeferred;
          awzealGenDeferred = null;
          d.resolve({
            text: finalText,
            reasoning: String(msg.reasoning || ""),
            tokensPerSecond: tps,
          });
        }
        return;
      }

      if (msg.type === "error") {
        const errText = String(msg.message || "awzeal worker error");
        awzealState.error = errText;
        if (msg.fatal === "device-lost") {
          try {
            worker.terminate();
          } catch {
            // ignore
          }
          if (awzealWorker === worker) awzealWorker = null;
          awzealState.loadedModelId = "";
        }
        awzealState.status = isAwzealLoaded() && msg.fatal !== "device-lost" ? "ready" : "error";
        renderAwzealUi();
        void syncAwzealGuestFiles();

        if (awzealLoadDeferred) {
          const d = awzealLoadDeferred;
          awzealLoadDeferred = null;
          d.reject(new Error(errText));
        } else if (awzealGenDeferred) {
          const d = awzealGenDeferred;
          awzealGenDeferred = null;
          d.reject(new Error(errText));
        } else {
          appendLine(`[awzeal] error: ${errText}`, "err");
        }
      }
    };

    worker.onerror = (ev) => {
      const msg = (ev && ev.message) || `Worker failed to start (${model.workerUrl})`;
      awzealState.status = "error";
      awzealState.error = msg;
      awzealState.loadedModelId = "";
      renderAwzealUi();
      void syncAwzealGuestFiles();
      if (awzealLoadDeferred) {
        const d = awzealLoadDeferred;
        awzealLoadDeferred = null;
        d.reject(new Error(msg));
      } else if (awzealGenDeferred) {
        const d = awzealGenDeferred;
        awzealGenDeferred = null;
        d.reject(new Error(msg));
      } else {
        appendLine(`[awzeal] worker error: ${msg}`, "err");
      }
    };

    // Exact worker load contract:
    // - WebGPU worker receives catalog modelId ("bonsai-1.7b", "bonsai2-4b", ...)
    // - WASM worker receives full GGUF URL ("https://weights.aitherium.com/...")
    worker.postMessage({ type: "load", modelId: model.workerModelId });
  });

  awzealLoadPromise = loadTask
    .catch(async (err) => {
      // Automatic WebGPU -> awzeal-mt.wasm fallback if initial WebGPU load fails
      if (model.lane === "webgpu" && allowFallbackToWasm && !/device-lost/i.test(String(err.message || ""))) {
        const fallbackId = awzealState.capabilities.wasmMt ? "awzeal-wasm-bonsai2-4b" : "awzeal-wasm-bonsai-1.7b";
        appendLine(`[awzeal] WebGPU load failed (${err.message}); falling back to ${fallbackId}...`, "sys");
        return loadAwzealEngine(fallbackId, { allowFallbackToWasm: false });
      }
      throw err;
    })
    .finally(() => {
      if (awzealLoadPromise === loadTask) {
        awzealLoadPromise = null;
      }
    });

  return awzealLoadPromise;
}

async function runAwzealInference(prompt, opts = {}) {
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt) {
    appendLine('[awzeal] usage: awzeal "<prompt>"', "sys");
    return { ok: false, text: "", error: "Empty prompt" };
  }

  if (awzealState.status === "generating") {
    appendLine("[awzeal] generation already in progress; click Stop to interrupt.", "sys");
    return { ok: false, text: "", error: "Generation already in progress" };
  }

  if (!isAwzealLoaded()) {
    appendLine(
      `[awzeal] Engine not loaded yet — loading ${getAwzealModel(awzealState.selectedModelId).label} now...`,
      "sys"
    );
    try {
      await loadAwzealEngine(awzealState.selectedModelId);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      appendLine(`[awzeal] load error: ${msg}`, "err");
      if (kernelState === "running") {
        await writeGuestFile("/tmp/awzeal-last.txt", `awzeal error: ${msg}\n`, { executable: false }).catch(() => {});
      }
      return { ok: false, text: "", error: msg };
    }
  }

  if (!awzealWorker) {
    const msg = "awzeal worker unavailable after load";
    appendLine(`[awzeal] ${msg}`, "err");
    return { ok: false, text: "", error: msg };
  }

  awzealState.status = "generating";
  awzealState.error = "";
  renderAwzealUi();

  const model = getAwzealModel(awzealState.loadedModelId || awzealState.selectedModelId);
  appendLine(`[awzeal:${model.id} @ ${awzealState.activeBackend}] > ${cleanPrompt}`, "sys");
  const streamLine = appendLine("", "awzeal");

  const t0 = performance.now();
  let streamedAnswer = "";
  let tokenCount = 0;

  try {
    const result = await new Promise((resolve, reject) => {
      awzealGenDeferred = {
        resolve,
        reject,
        onToken(piece, channel) {
          if (!piece) return;
          tokenCount += 1;
          const elapsedSec = (performance.now() - t0) / 1000;
          if (elapsedSec > 0.2) {
            awzealState.tokensPerSecond = tokenCount / elapsedSec;
            if (tokenCount % 4 === 0) renderAwzealUi();
          }
          if (channel === "thinking") {
            if (!streamedAnswer && streamLine && !streamLine.textContent) {
              streamLine.textContent = "[thinking...] ";
            }
            return;
          }
          if (streamedAnswer === "" && streamLine && streamLine.textContent === "[thinking...] ") {
            streamLine.textContent = "";
          }
          streamedAnswer += piece;
          if (streamLine) {
            streamLine.textContent = streamedAnswer;
            if (els.termOutput) els.termOutput.scrollTop = els.termOutput.scrollHeight;
          }
        },
      };

      const messages = [
        {
          role: "system",
          content: "You are awzeal running locally inside awnix Linux 7 in the user's browser. Reply clearly and concisely.",
        },
        { role: "user", content: cleanPrompt },
      ];

      awzealWorker.postMessage({
        type: "generate",
        messages,
        maxTokens: Math.max(32, Math.min(Number(opts.maxTokens) || 256, 1024)),
        temperature: typeof opts.temperature === "number" ? opts.temperature : 0.7,
        topK: 20,
        topP: 0.95,
        repetitionPenalty: 1.1,
      });
    });

    const finalReply = (result.text || streamedAnswer || "").trim();
    if (streamLine && finalReply) {
      streamLine.textContent = finalReply;
    }
    const elapsedSec = Math.max(0.001, (performance.now() - t0) / 1000);
    const tps = result.tokensPerSecond > 0 ? result.tokensPerSecond : tokenCount / elapsedSec;
    awzealState.tokensPerSecond = tps;
    awzealState.lastOutput = finalReply;
    renderAwzealUi();

    if (kernelState === "running") {
      await writeGuestFile("/tmp/awzeal-last.txt", `${finalReply}\n`, { executable: false }).catch(() => {});
      const mdReport = [
        `# awzeal local inference (${model.label})`,
        "",
        `- Backend: ${awzealState.activeBackend}`,
        `- Speed: ${tps.toFixed(1)} tok/s`,
        `- Prompt: ${cleanPrompt}`,
        "",
        finalReply || "(empty response)",
        "",
      ].join("\n");
      await writeGuestFile("/workspace/last-result.md", mdReport, { executable: false }).catch(() => {});
      await syncAwzealGuestFiles();
      await refreshFileSidebar();
    }

    appendLine(
      `[awzeal] done · ${tps.toFixed(1)} tok/s · saved /tmp/awzeal-last.txt & /workspace/last-result.md`,
      "rpc"
    );
    return { ok: true, text: finalReply, tokensPerSecond: tps };
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    appendLine(`[awzeal] inference error: ${msg}`, "err");
    if (kernelState === "running") {
      await writeGuestFile("/tmp/awzeal-last.txt", `awzeal error: ${msg}\n`, { executable: false }).catch(() => {});
    }
    return { ok: false, text: "", error: msg };
  }
}

async function loadUnkernelSdk() {
  let lastErr = null;
  for (const spec of SDK_URLS) {
    try {
      const mod = await import(spec);
      if (mod && typeof mod.createKernel === "function") {
        return { mod, spec };
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Failed to dynamically load pithings/unkernel SDK: ${lastErr ? lastErr.message : "module unavailable"}`
  );
}

function onKernelChunk(cb) {
  outputListeners.add(cb);
  return () => outputListeners.delete(cb);
}

function rawWrite(data, allowDuringBoot = false) {
  const canWrite = kernelState === "running" || (allowDuringBoot && kernelState === "booting");
  if (!kernelVm || !canWrite) {
    throw new Error(`Linux kernel is not running (state=${kernelState})`);
  }
  kernelVm.write(data);
}

/**
 * Wait until /bin/sh is actively executing stdin commands by probing with a
 * split printf string that cannot falsely match TTY echo.
 */
async function waitForShellReady(timeoutMs = 45000) {
  const token = `READY_${Math.random().toString(36).slice(2, 8)}`;
  const target = `__OAW_BOOT_${token}__`;
  const probeCmd = `printf '__OAW_BOOT_%s__\\n' '${token}'\n`;

  return await new Promise((resolve, reject) => {
    let settled = false;
    let buf = "";
    let probeInterval = null;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      if (probeInterval) clearInterval(probeInterval);
      unsub();
      if (err) reject(err);
      else resolve();
    };

    const deadline = setTimeout(() => {
      finish(new Error(`Timed out waiting for Linux 7 shell prompt after ${timeoutMs}ms`));
    }, timeoutMs);

    const unsub = onKernelChunk((chunk) => {
      buf += stripAnsi(chunk);
      if (buf.length > 32768) buf = buf.slice(-16384);
      if (buf.includes(target)) {
        finish(null);
      }
    });

    const sendProbe = () => {
      if (settled || !kernelVm) return;
      try {
        kernelVm.write(probeCmd);
      } catch {
        // ignore transient write errors during early boot
      }
    };
    setTimeout(sendProbe, 300);
    probeInterval = setInterval(sendProbe, 450);
  });
}

/**
 * Execute a shell command serially on the Linux 7 kernel with sentinel framing.
 * Returns { stdout, exitCode, elapsedMs }.
 */
function execSerialized(command, opts = {}) {
  const task = execChain.then(() => runSingleExec(command, opts));
  execChain = task.catch(() => {});
  return task;
}

async function runSingleExec(command, opts = {}) {
  const allowDuringBoot = Boolean(opts.allowDuringBoot);
  const canExec = kernelState === "running" || (allowDuringBoot && kernelState === "booting");
  if (!kernelVm || !canExec) {
    throw new Error(`Linux kernel is not running (state=${kernelState})`);
  }
  const timeoutMs = Math.max(1000, Math.min(Number(opts.timeoutMs) || 20000, 120000));
  const rawId = opts.sentinelId ? String(opts.sentinelId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) : "";
  const sentinelPrefix = rawId ? `__OAW_DONE_${rawId}` : `__OAW_INT_${Math.random().toString(36).slice(2, 10)}`;
  const sentinelRe = new RegExp(`${sentinelPrefix}:(\\d+)__`);
  const quiet = Boolean(opts.quiet);
  const t0 = performance.now();

  let captured = "";
  let settled = false;
  const prevSuppress = activeSuppressPattern;
  if (quiet) {
    activeSuppressPattern = /./;
  }

  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        unsub();
        reject(new Error(`Command timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      const unsub = onKernelChunk((chunk) => {
        captured += stripAnsi(chunk);
        const m = sentinelRe.exec(captured);
        if (m && !settled) {
          settled = true;
          clearTimeout(timer);
          unsub();
          const beforeSentinel = captured.slice(0, m.index);
          const cleaned = cleanCommandOutput(beforeSentinel, command, sentinelPrefix);
          resolve({
            stdout: cleaned,
            exitCode: Number(m[1]),
            elapsedMs: Math.round(performance.now() - t0),
          });
        }
      });

      const cmdStr = String(command || "").trimEnd();
      const payload = `${cmdStr}\necho "${sentinelPrefix}:$?__"\n`;
      rawWrite(payload, allowDuringBoot);
    });
  } finally {
    if (quiet) {
      activeSuppressPattern = prevSuppress;
    }
  }
}

function cleanCommandOutput(raw, command, sentinelPrefix) {
  const lines = String(raw || "").split("\n");
  const cmdFirstLine = String(command || "").trim().split("\n")[0] || "";
  const out = [];
  let droppedCmdEcho = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!droppedCmdEcho && cmdFirstLine && trimmed.endsWith(cmdFirstLine)) {
      droppedCmdEcho = true;
      continue;
    }
    if (
      trimmed.includes(`echo "${sentinelPrefix}:$?__"`) ||
      trimmed.includes(sentinelPrefix) ||
      trimmed.includes("__OAW_BOOT_")
    ) {
      continue;
    }
    if (/^(?:\/[\w./-]*|~)\s*#\s*$/.test(trimmed)) {
      continue;
    }
    const strippedPrompt = line.replace(/^(?:\/[\w./-]*|~)\s*#\s+/, "");
    if (!droppedCmdEcho && cmdFirstLine && strippedPrompt.trim() === cmdFirstLine) {
      droppedCmdEcho = true;
      continue;
    }
    out.push(strippedPrompt);
  }
  return out.join("\n").trim();
}

async function writeGuestFile(filePath, content, { executable = false, allowDuringBoot = false } = {}) {
  const b64 = toBase64Utf8(content);
  const safePath = escapeSingleQuotes(filePath);
  const CHUNK_SIZE = 1200;

  if (b64.length <= CHUNK_SIZE) {
    const chmod = executable ? ` && chmod +x '${safePath}'` : "";
    await execSerialized(`printf '%s' '${b64}' | base64 -d > '${safePath}'${chmod}`, {
      timeoutMs: 15000,
      quiet: true,
      allowDuringBoot,
    });
    return;
  }

  const tmpB64 = `/tmp/.oaw_b64_${Math.random().toString(36).slice(2, 8)}`;
  await execSerialized(`: > '${tmpB64}'`, { timeoutMs: 8000, quiet: true, allowDuringBoot });
  for (let i = 0; i < b64.length; i += CHUNK_SIZE) {
    const slice = b64.slice(i, i + CHUNK_SIZE);
    await execSerialized(`printf '%s' '${slice}' >> '${tmpB64}'`, { timeoutMs: 8000, quiet: true, allowDuringBoot });
  }
  const chmod = executable ? ` && chmod +x '${safePath}'` : "";
  await execSerialized(`base64 -d '${tmpB64}' > '${safePath}' && rm -f '${tmpB64}'${chmod}`, {
    timeoutMs: 15000,
    quiet: true,
    allowDuringBoot,
  });
}

async function syncAwzealGuestFiles({ allowDuringBoot = false } = {}) {
  const canWrite = kernelState === "running" || (allowDuringBoot && kernelState === "booting");
  if (!canWrite) return;
  const statusJson = JSON.stringify(getAwzealStatusSnapshot(), null, 2) + "\n";
  const modelsJson = JSON.stringify(
    AWZEAL_MODELS.map((m) => ({
      id: m.id,
      label: m.label,
      size_mb: m.sizeMb,
      lane: m.lane,
      backend: resolveWorkerBackendName(m),
      active: m.id === (awzealState.loadedModelId || awzealState.selectedModelId),
      loaded: isAwzealLoaded() && m.id === awzealState.loadedModelId,
    })),
    null,
    2
  ) + "\n";
  await writeGuestFile("/tmp/awzeal-status.json", statusJson, { executable: false, allowDuringBoot }).catch(() => {});
  await writeGuestFile("/tmp/awzeal-models.json", modelsJson, { executable: false, allowDuringBoot }).catch(() => {});
}

function buildReleaseFileContent() {
  return [
    "OS=awnix Browser Edition (AitherOS Linux 7)",
    `DISTRO_MODE=${distroMode}`,
    "KERNEL=Linux 7.3.4+ aarch64 unkernel",
    `UNAME=${realUname || "Linux 7.3.4+ aarch64"}`,
    `AWZEAL_BACKEND=${getEffectiveAwzealBackend()}`,
    `WORKSPACE=${currentWorkspace}`,
    `ORIGIN=${window.location.origin}`,
    "",
  ].join("\n");
}

function buildFallbackUserlandScripts() {
  const awstatus = [
    "#!/bin/sh",
    'echo "=== awnix Linux 7 (AitherOS Browser Runtime) ==="',
    'echo "Kernel:    $(uname -a)"',
    'if [ -r /proc/uptime ]; then',
    '  UP=$(cut -d" " -f1 /proc/uptime 2>/dev/null)',
    '  echo "Uptime:    ${UP}s"',
    "else",
    '  echo "Uptime:    $(uptime 2>/dev/null || echo unavailable)"',
    "fi",
    'if [ -r /proc/meminfo ]; then',
    '  echo "--- Memory ---"',
    '  grep -E "^(MemTotal|MemFree|MemAvailable):" /proc/meminfo 2>/dev/null || true',
    "fi",
    'if [ -r /etc/awnix-release ]; then',
    '  echo "--- /etc/awnix-release ---"',
    "  cat /etc/awnix-release",
    'elif [ -r /etc/aitheros/release ]; then',
    '  echo "--- /etc/aitheros/release ---"',
    "  cat /etc/aitheros/release",
    "fi",
    'if [ -r /tmp/awzeal-status.json ]; then',
    '  echo "--- awzeal engine ---"',
    "  cat /tmp/awzeal-status.json",
    "fi",
    'echo "--- /workspace files ---"',
    "ls -la /workspace 2>/dev/null || echo '(empty)'",
    "",
  ].join("\n");

  const awzealCli = [
    "#!/bin/sh",
    'SUB="${1:-status}"',
    'case "$SUB" in',
    "  status)",
    '    if [ -r /tmp/awzeal-status.json ]; then',
    "      cat /tmp/awzeal-status.json",
    "    else",
    '      echo "awzeal bridge initializing..."',
    "    fi",
    '    printf \'%s%s%s\\n\' "__AITH_RPC_START__" \'{"op":"awzeal_status"}\' "__AITH_RPC_END__"',
    "    ;;",
    "  models)",
    '    if [ -r /tmp/awzeal-models.json ]; then',
    "      cat /tmp/awzeal-models.json",
    "    fi",
    '    printf \'%s%s%s\\n\' "__AITH_RPC_START__" \'{"op":"awzeal_models"}\' "__AITH_RPC_END__"',
    "    ;;",
    "  load)",
    '    MODEL="${2:-}"',
    '    ESC_M=$(printf \'%s\' "$MODEL" | sed \'s/\\\\/\\\\\\\\/g; s/"/\\\\"/g\')',
    '    printf \'%s{"op":"awzeal_load","model":"%s"}%s\\n\' "__AITH_RPC_START__" "$ESC_M" "__AITH_RPC_END__"',
    '    echo "[awzeal] requested model load on host engine..."',
    "    ;;",
    "  help|-h|--help)",
    '    echo "awzeal — In-Browser WebGPU / awzeal-mt.wasm Inference CLI"',
    '    echo "Usage:"',
    '    echo "  awzeal status           Show live WebGPU / awzeal-mt.wasm capability & status"',
    '    echo "  awzeal models           List supported in-browser models"',
    '    echo "  awzeal load [model_id]  Load model weights in browser worker"',
    '    echo "  awzeal \"<prompt>\"       Run local in-browser inference -> /tmp/awzeal-last.txt"',
    "    ;;",
    "  *)",
    '    PROMPT="$*"',
    '    ESC_P=$(printf \'%s\' "$PROMPT" | sed \'s/\\\\/\\\\\\\\/g; s/"/\\\\"/g\')',
    '    printf \'%s{"op":"awzeal_infer","prompt":"%s"}%s\\n\' "__AITH_RPC_START__" "$ESC_P" "__AITH_RPC_END__"',
    '    echo "[awzeal] dispatched local inference to browser engine..."',
    "    ;;",
    "esac",
    "",
  ].join("\n");

  const aither = [
    "#!/bin/sh",
    'SUB="${1:-status}"',
    'case "$SUB" in',
    "  status)",
    "    exec /usr/local/bin/awstatus",
    "    ;;",
    "  ls)",
    "    ls -la /workspace /workspace/docs 2>/dev/null",
    "    ;;",
    "  local)",
    "    shift",
    '    exec /usr/local/bin/awzeal "$@"',
    "    ;;",
    "  preview)",
    "    shift",
    '    ENTRY="${*:-index.html}"',
    '    printf \'%s%s%s|%s%s%s\\n\' "__AITH_RPC_" "START__" "preview" "$ENTRY" "__AITH_RPC_" "END__"',
    '    echo "[aither] opening /workspace App Sandbox preview..."',
    "    ;;",
    "  deploy)",
    "    shift",
    '    APPNAME="${*:-sandbox-app}"',
    '    printf \'%s%s%s|%s%s%s\\n\' "__AITH_RPC_" "START__" "deploy" "$APPNAME" "__AITH_RPC_" "END__"',
    '    echo "[aither] deploying /workspace to openAW WFP sandbox ($APPNAME)..."',
    "    ;;",
    "  ask|swarm|build)",
    "    shift",
    '    QUERY="$*"',
    '    if [ -z "$QUERY" ]; then',
    '      echo "usage: aither $SUB \"<query>\""',
    "      exit 1",
    "    fi",
    '    printf \'%s%s%s|%s%s%s\\n\' "__AITH_RPC_" "START__" "$SUB" "$QUERY" "__AITH_RPC_" "END__"',
    '    echo "[aither] dispatched $SUB request to openAW bridge..."',
    "    ;;",
    "  *)",
    '    echo "AitherOS CLI (awnix Browser Linux 7)"',
    '    echo "Usage:"',
    '    echo "  aither status           Show kernel, memory, release, awzeal, and workspace status"',
    '    echo "  aither ls               List /workspace and /workspace/docs"',
    '    echo "  aither local \"<prompt>\" Run local in-browser awzeal inference"',
    '    echo "  aither ask \"<query>\"    Query live openAW AitherSearch -> /workspace/last-result.md"',
    '    echo "  aither swarm \"<query>\"  Run openAW Aither Swarm -> /workspace/last-result.md"',
    '    echo "  aither build \"<prompt>\" Build a live openAW WFP app -> /workspace/last-result.md"',
    '    echo "  aither preview [file]   Render /workspace app in the in-unkernel App Sandbox"',
    '    echo "  aither deploy [name]    Deploy /workspace app live to openAW WFP (/wfp/<name>/)"',
    "    ;;",
    "esac",
    "",
  ].join("\n");

  const awkno = [
    "#!/bin/sh",
    'cat <<\'EOF\'',
    "awnix Linux 7 + awzeal Browser Edition — Quick Reference",
    "-------------------------------------------------------------",
    "  uname -a                 Real Linux 7.3.4+ aarch64 kernel version",
    "  cat /etc/awnix-release   Show awnix Browser Edition release metadata",
    "  awstatus                 Kernel, uptime, memory, release, awzeal, and /workspace status",
    "  awzeal status            Live WebGPU / awzeal-mt.wasm capability and loaded model",
    "  awzeal models            List supported in-browser GGUF models",
    '  awzeal "<prompt>"        Run local in-browser inference -> /tmp/awzeal-last.txt',
    '  aither local "<prompt>"  Alias for awzeal "<prompt>"',
    '  aither ask "<query>"     Live AitherSearch -> /workspace/last-result.md',
    '  aither swarm "<query>"   Live Aither Swarm -> /workspace/last-result.md',
    '  aither build "<prompt>"  Deploy live WFP app -> /workspace/last-result.md',
    "  awkno                    Show this offline command reference",
    "",
    "Paths:",
    "  /etc/awnix-release       Baked awnix Browser Edition manifest (when booted on kwroot EROFS)",
    "  /tmp/awzeal-status.json  Live in-browser awzeal capability & telemetry JSON",
    "  /tmp/awzeal-last.txt     Latest local awzeal inference response",
    "  /workspace               Active openAW workspace directory",
    "  /workspace/docs          Synced openAW workspace Markdown docs",
    "  /workspace/last-result.md Latest output from aither / awzeal",
    "",
    "License:",
    `  ${UNKERNEL_ATTRIBUTION}`,
    "EOF",
    "",
  ].join("\n");

  const readme = [
    "# awnix Linux 7 + awzeal Browser Workspace",
    "",
    `Connected openAW workspace: ${currentWorkspace}`,
    `Origin: ${window.location.origin}`,
    "",
    "## Commands",
    "- `uname -a` — inspect the live Linux 7.3.4+ aarch64 WebAssembly kernel",
    "- `cat /etc/awnix-release` — inspect the awnix Browser Edition release manifest",
    "- `awstatus` — kernel telemetry, memory, release info, awzeal engine, and workspace inventory",
    "- `awzeal status` — check WebGPU and awzeal-mt.wasm readiness",
    '- `awzeal "Explain EROFS in one sentence"` — run local in-browser inference',
    '- `aither ask "latest AI news"` — run live openAW search and save to `/workspace/last-result.md`',
    "- `awkno` — offline command quick reference",
    "",
  ].join("\n");

  return {
    release: buildReleaseFileContent(),
    readme,
    bins: {
      "/usr/local/bin/awstatus": awstatus,
      "/usr/local/bin/awzeal": awzealCli,
      "/usr/local/bin/aither": aither,
      "/usr/local/bin/awkno": awkno,
    },
  };
}

/**
 * Idempotent userland bootstrap:
 * - Preserves baked /etc/awnix-release and baked /usr/local/bin/* tools when booted on kwroot EROFS.
 * - Ensures /workspace, /workspace/docs, /tmp/awzeal-status.json, and /tmp/awzeal-models.json exist.
 * - Installs POSIX fallback helpers only when missing.
 */
async function bootstrapAitherOsUserland(bootedWithDistro) {
  await execSerialized(
    'mkdir -p /workspace /workspace/docs /tmp 2>/dev/null || true; mkdir -p /etc/aitheros /usr/local/bin 2>/dev/null || true; export PATH="/usr/local/bin:/usr/bin:/bin:/sbin:$PATH"; cd /workspace',
    { timeoutMs: 15000, quiet: true, allowDuringBoot: true }
  );

  const unameRes = await execSerialized("uname -a", { timeoutMs: 10000, quiet: true, allowDuringBoot: true });
  realUname = unameRes.stdout.split("\n").find((l) => l.includes("Linux")) || unameRes.stdout || "Linux 7.3.4+ aarch64";
  if (els.unameBadge) {
    els.unameBadge.textContent = realUname;
    els.unameBadge.title = realUname;
  }

  // Detect whether /etc/awnix-release is baked into the booted kwroot EROFS rootfs
  // using shell exit code (never stdout substring matching, which can false-match TTY echo).
  const releaseCheck = await execSerialized(
    "test -r /etc/awnix-release && grep -q '^DISTRO=awnix' /etc/awnix-release",
    { timeoutMs: 8000, quiet: true, allowDuringBoot: true }
  );
  awnixReleaseBaked = releaseCheck.exitCode === 0;

  if (awnixReleaseBaked) {
    setDistroBadge("awnix-erofs", "awnix-browser (kwroot EROFS)");
  } else {
    setDistroBadge("busybox-fallback", "BusyBox fallback");
  }

  // Always write live awzeal capability JSON into /tmp so `awzeal status` works immediately on boot
  await syncAwzealGuestFiles({ allowDuringBoot: true });

  const fallback = buildFallbackUserlandScripts();

  // Preserve baked /etc/awnix-release and /etc/aitheros/release when present on EROFS
  if (!awnixReleaseBaked) {
    await writeGuestFile("/etc/aitheros/release", fallback.release, {
      executable: false,
      allowDuringBoot: true,
    }).catch(() => {});
  }

  // Preserve existing /workspace/README.md if already present (exit-code check)
  const readmeCheck = await execSerialized("test -f /workspace/README.md", {
    timeoutMs: 6000,
    quiet: true,
    allowDuringBoot: true,
  });
  if (readmeCheck.exitCode !== 0) {
    await writeGuestFile("/workspace/README.md", fallback.readme, {
      executable: false,
      allowDuringBoot: true,
    }).catch(() => {});
  }

  // Only install fallback binaries if they are NOT already baked & executable (exit-code check)
  for (const binPath of Object.keys(fallback.bins)) {
    const binCheck = await execSerialized(`test -x '${escapeSingleQuotes(binPath)}'`, {
      timeoutMs: 6000,
      quiet: true,
      allowDuringBoot: true,
    });
    if (binCheck.exitCode !== 0) {
      await writeGuestFile(binPath, fallback.bins[binPath], {
        executable: true,
        allowDuringBoot: true,
      }).catch(() => {});
    }
  }

  await execSerialized(
    'export PATH="/usr/local/bin:/usr/bin:/bin:/sbin:$PATH" && cd /workspace && (grep -q "/usr/local/bin" /etc/profile 2>/dev/null || echo \'export PATH="/usr/local/bin:$PATH"\' >> /etc/profile 2>/dev/null || true)',
    { timeoutMs: 10000, quiet: true, allowDuringBoot: true }
  );
}

async function syncWorkspaceDocs(slug, { allowDuringBoot = false } = {}) {
  currentWorkspace = sanitizeSlug(slug || currentWorkspace);
  if (els.wsBadge) els.wsBadge.textContent = `ws: ${currentWorkspace}`;
  const canWriteGuest = kernelState === "running" || (allowDuringBoot && kernelState === "booting");

  if (canWriteGuest && !awnixReleaseBaked) {
    await writeGuestFile("/etc/aitheros/release", buildReleaseFileContent(), {
      executable: false,
      allowDuringBoot,
    }).catch(() => {});
  }

  let syncedCount = 0;
  let guestFallback = false;

  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(currentWorkspace)}/docs`, {
      method: "GET",
      credentials: "same-origin",
      headers: { accept: "application/json" },
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined,
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      const docs = Array.isArray(data && data.docs) ? data.docs.slice(0, 8) : [];
      for (const doc of docs) {
        const docSlug = sanitizeSlug(doc.slug || doc.id || doc.title || "doc");
        let md = typeof doc.content_md === "string" && doc.content_md.trim() ? doc.content_md : "";
        if (!md) {
          try {
            const fullRes = await fetch(
              `/api/projects/${encodeURIComponent(currentWorkspace)}/docs/${encodeURIComponent(docSlug)}`,
              {
                method: "GET",
                credentials: "same-origin",
                headers: { accept: "application/json" },
                signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined,
              }
            );
            if (fullRes.ok) {
              const fullData = await fullRes.json().catch(() => null);
              md = String((fullData && fullData.doc && fullData.doc.content_md) || "");
            }
          } catch {
            // fallback to summary excerpt
          }
        }
        if (!md) {
          md = `# ${doc.title || docSlug}\n\n${doc.excerpt || ""}\n`;
        }
        if (canWriteGuest) {
          await writeGuestFile(`/workspace/docs/${docSlug}.md`, md.slice(0, 24000), {
            executable: false,
            allowDuringBoot,
          });
          syncedCount += 1;
        }
      }
    } else {
      guestFallback = true;
    }
  } catch {
    guestFallback = true;
  }

  if (syncedCount === 0 && canWriteGuest) {
    const note = [
      `# Workspace: ${currentWorkspace}`,
      "",
      guestFallback
        ? "Running in guest or offline mode. Sign in at https://www.openaw.org to sync private workspace docs into /workspace/docs/."
        : "No documents were found in this workspace yet.",
      "",
      'Try running `awstatus`, `awzeal status`, or `aither ask "latest AI news"`.',
      "",
    ].join("\n");
    await writeGuestFile("/workspace/docs/welcome.md", note, {
      executable: false,
      allowDuringBoot,
    }).catch(() => {});
  }

  if (canWriteGuest) {
    await refreshFileSidebar({ allowDuringBoot });
  }
  return { ok: true, workspace: currentWorkspace, syncedCount, guestFallback };
}

async function refreshFileSidebar({ allowDuringBoot = false } = {}) {
  const canList = kernelState === "running" || (allowDuringBoot && kernelState === "booting");
  if (!els.fileList || !canList) return;
  try {
    const res = await execSerialized(
      "find /workspace -maxdepth 3 -type f 2>/dev/null | sort",
      { timeoutMs: 10000, quiet: true, allowDuringBoot }
    );
    const files = res.stdout
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.startsWith("/workspace/"));

    if (els.sidebarTitle) {
      els.sidebarTitle.textContent = `/workspace (${files.length})`;
    }
    els.fileList.innerHTML = "";
    if (!files.length) {
      const empty = document.createElement("div");
      empty.className = "file-empty";
      empty.textContent = "No files in /workspace yet.";
      els.fileList.appendChild(empty);
      return;
    }
    for (const filePath of files) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "file-item";
      btn.dataset.path = filePath;
      btn.textContent = filePath.replace(/^\/workspace\//, "");
      btn.title = filePath;
      els.fileList.appendChild(btn);
    }
  } catch {
    // keep previous list on transient error
  }
}

async function openFilePreview(filePath) {
  if (!filePath || !filePath.startsWith("/workspace/")) return;
  try {
    const safePath = escapeSingleQuotes(filePath);
    const res = await execSerialized(`cat '${safePath}'`, { timeoutMs: 10000, quiet: true });
    if (els.previewPath) els.previewPath.textContent = filePath;
    if (els.previewBody) els.previewBody.textContent = res.stdout || "(empty file)";
    if (els.filePreview) els.filePreview.classList.add("visible");
    for (const item of els.fileList.querySelectorAll(".file-item")) {
      item.classList.toggle("active", item.dataset.path === filePath);
    }
  } catch (err) {
    appendLine(`[files] unable to read ${filePath}: ${err.message}`, "err");
  }
}

function parseRpcPayload(rawInner) {
  const trimmed = String(rawInner || "").trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj.op === "string") {
        return {
          op: obj.op.trim().toLowerCase(),
          prompt: String(obj.prompt ?? obj.query ?? "").trim(),
          model: typeof obj.model === "string" ? obj.model.trim() : "",
        };
      }
    } catch {
      return null;
    }
  }
  const pipeIdx = trimmed.indexOf("|");
  if (pipeIdx > 0) {
    const op = trimmed.slice(0, pipeIdx).trim().toLowerCase();
    const prompt = trimmed.slice(pipeIdx + 1).trim();
    return { op, prompt, model: "" };
  }
  return null;
}

function scanChunkForRpc(rawChunk) {
  const clean = stripAnsi(rawChunk);
  if (!clean) return;
  rpcScanBuffer += clean;
  if (rpcScanBuffer.length > 16384) {
    rpcScanBuffer = rpcScanBuffer.slice(-8192);
  }
  RPC_ENVELOPE_RE.lastIndex = 0;
  let match;
  const found = [];
  while ((match = RPC_ENVELOPE_RE.exec(rpcScanBuffer)) !== null) {
    const parsed = parseRpcPayload(match[1]);
    if (parsed) found.push(parsed);
  }
  if (found.length) {
    rpcScanBuffer = "";
    for (const req of found) {
      void dispatchConsoleRpc(req);
    }
  }
}

async function dispatchConsoleRpc(req) {
  const op = req.op;

  if (op === "awzeal_status") {
    if (!awzealState.capabilities.probed) {
      await probeAwzealCapabilities();
    }
    const snap = getAwzealStatusSnapshot();
    await syncAwzealGuestFiles();
    appendLine(
      `[awzeal] status=${snap.status} | backend=${snap.backend} | webgpu=${snap.webgpu_available} | awzeal-mt.wasm=${snap.wasm_mt} | model=${snap.model_id} | loaded=${snap.loaded} | tok/s=${snap.tokens_per_second}`,
      "rpc"
    );
    return;
  }

  if (op === "awzeal_models") {
    await syncAwzealGuestFiles();
    appendLine("[awzeal] Supported in-browser models:", "rpc");
    for (const m of AWZEAL_MODELS) {
      const marker = isAwzealLoaded() && awzealState.loadedModelId === m.id ? " [LOADED]" : "";
      appendLine(`  - ${m.id} (${m.label}, ${m.sizeMb} MB, ${resolveWorkerBackendName(m)})${marker}`, "rpc");
    }
    return;
  }

  if (op === "awzeal_load") {
    try {
      await loadAwzealEngine(req.model || awzealState.selectedModelId);
    } catch (err) {
      appendLine(`[awzeal] load failed: ${err && err.message ? err.message : String(err)}`, "err");
    }
    return;
  }

  if (op === "awzeal_infer" || op === "local") {
    await runAwzealInference(req.prompt);
    return;
  }

  if (op === "preview") {
    await previewWorkspaceApp();
    return;
  }

  if (op === "deploy") {
    await deployWorkspaceApp(req.prompt || "");
    return;
  }

  if (op === "ask" || op === "swarm" || op === "build") {
    await handleInlineAitherRpc(op, req.prompt);
  }
}

async function handleInlineAitherRpc(action, query) {
  if (activeRpcInFlight) {
    appendLine(`[aither:${action}] another request is already running; please wait.`, "sys");
    return;
  }
  activeRpcInFlight = true;
  appendLine(`[aither:${action}] executing against ${window.location.origin}...`, "sys");

  try {
    let mdReport = "";
    let summary = "";

    if (action === "ask") {
      const res = await fetch("/api/search", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data && data.error && data.error.message) || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      const answer = String(data.answer || data.summary || "").trim();
      const hits = Array.isArray(data.results) ? data.results.slice(0, 5) : [];
      const lines = [`# aither ask: ${query}`, "", answer || "Search completed.", ""];
      if (hits.length) {
        lines.push("## Sources");
        for (const h of hits) {
          lines.push(`- ${h.title || h.url} (${h.url || ""})`);
        }
        lines.push("");
      }
      mdReport = lines.join("\n");
      summary = answer
        ? answer.slice(0, 500) + (answer.length > 500 ? "..." : "")
        : `${hits.length} results retrieved.`;
    } else if (action === "swarm") {
      const res = await fetch("/api/intel/swarm", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query, mode: "swarm", stream: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data && data.error && data.error.message) || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      const answer = String(data.answer || data.synthesis || data.summary || "").trim();
      const lanes = Array.isArray(data.lanes)
        ? data.lanes.map((l) => (typeof l === "string" ? l : l.lane || "")).filter(Boolean)
        : [];
      mdReport = [
        `# aither swarm: ${query}`,
        "",
        lanes.length ? `Lanes: ${lanes.join(", ")}` : "",
        "",
        answer || JSON.stringify(data, null, 2).slice(0, 2000),
        "",
      ].join("\n");
      summary = answer
        ? answer.slice(0, 500) + (answer.length > 500 ? "..." : "")
        : `Swarm completed (${lanes.join(", ") || "ok"}).`;
    } else if (action === "build") {
      const res = await fetch("/api/wfp/build", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ prompt: query, workspace_slug: currentWorkspace }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data && data.error && data.error.message) || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      const liveUrl =
        data.url ||
        data.live_url ||
        (data.script_name ? `${window.location.origin}/wfp/${data.script_name}/` : "");
      mdReport = [
        `# aither build: ${query}`,
        "",
        `- Script: ${data.script_name || "deployed"}`,
        `- Title: ${data.title || query}`,
        `- URL: ${liveUrl || "pending"}`,
        "",
      ].join("\n");
      summary = liveUrl ? `Live app built: ${liveUrl}` : `Build complete (${data.script_name || "ok"}).`;
    }

    if (kernelState === "running" && mdReport) {
      await writeGuestFile("/workspace/last-result.md", mdReport, { executable: false });
      await refreshFileSidebar();
    }
    appendLine(`[aither:${action}] saved /workspace/last-result.md`, "rpc");
    if (summary) appendLine(summary, "rpc");
  } catch (err) {
    const errText = `# aither ${action} error\n\nQuery: ${query}\nError: ${err.message}\n`;
    if (kernelState === "running") {
      await writeGuestFile("/workspace/last-result.md", errText, { executable: false }).catch(() => {});
      await refreshFileSidebar();
    }
    appendLine(`[aither:${action}] error: ${err.message}`, "err");
  } finally {
    activeRpcInFlight = false;
  }
}

function releaseDataDiskLock() {
  const fn = releaseDataDiskLockFn;
  releaseDataDiskLockFn = null;
  dataDiskLockHeld = false;
  if (typeof fn === "function") {
    try { fn(); } catch {}
  }
}

async function acquireDataDiskLock() {
  if (dataDiskLockHeld) return true;
  if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
    return false;
  }
  return new Promise((resolve) => {
    let settled = false;
    try {
      navigator.locks
        .request(DATA_DISK_LOCK_NAME, { mode: "exclusive", ifAvailable: true }, (lock) => {
          if (!lock) {
            if (!settled) {
              settled = true;
              resolve(false);
            }
            return;
          }
          dataDiskLockHeld = true;
          if (!settled) {
            settled = true;
            resolve(true);
          }
          return new Promise((done) => {
            releaseDataDiskLockFn = done;
          });
        })
        .catch(() => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        });
    } catch {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }
  });
}

async function wipeCorruptedDataDisk(sdk) {
  let cleared = false;
  if (sdk && typeof sdk.resetDataDisk === "function") {
    try {
      await sdk.resetDataDisk();
      cleared = true;
    } catch {
      // fall back to direct indexedDB deletion below
    }
  }
  if (typeof indexedDB !== "undefined" && typeof indexedDB.deleteDatabase === "function") {
    await new Promise((resolve) => {
      try {
        const req = indexedDB.deleteDatabase("kwdata");
        req.onsuccess = () => { cleared = true; resolve(); };
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
        setTimeout(resolve, 1500);
      } catch {
        resolve();
      }
    });
  }
  return cleared;
}

async function resetDataDiskAndReboot(reason = "manual reset") {
  if (ext4RecoveryInFlight) return;
  ext4RecoveryInFlight = true;
  try {
    appendLine(`[awnix] Resetting persistent /data disk (${reason})...`, "sys");
    await shutdownKernel();
    const sdk = loadedUnkernelSdk;
    await wipeCorruptedDataDisk(sdk);
    appendLine("[awnix] Clean /data disk ready — rebooting awnix Linux 7...", "sys");
  } finally {
    ext4RecoveryInFlight = false;
  }
  await startBoot();
}

async function shutdownKernel() {
  const vm = kernelVm;
  kernelVm = null;
  if (vm) {
    try {
      if (typeof vm.write === "function") {
        try { vm.write("sync\n"); } catch {}
      }
      if (typeof vm.terminate === "function") {
        await vm.terminate();
      } else if (typeof vm.stop === "function") {
        await vm.stop({ code: 0, reason: "reboot" });
      } else if (typeof vm.write === "function") {
        vm.write("poweroff\n");
      }
    } catch {
      // ignore shutdown errors
    }
  }
  bootedWithPersistentDisk = false;
  releaseDataDiskLock();
}

function attachKernelStreams(vm) {
  vm.onOutput((bytes) => {
    const text = typeof bytes === "string" ? bytes : decoder.decode(bytes, { stream: true });
    if (!text) return;
    if (bootedWithPersistentDisk && !autoRecoveredExt4Once && !ext4RecoveryInFlight && EXT4_CORRUPTION_RE.test(text)) {
      autoRecoveredExt4Once = true;
      showDiagnostic("Detected damaged persistent /data ext4 image — automatically resetting IndexedDB disk and rebooting cleanly.", false);
      setTimeout(() => {
        void resetDataDiskAndReboot("auto-recover ext4 checksum error");
      }, 150);
    }
    for (const fn of outputListeners) {
      try {
        fn(text);
      } catch {
        // isolate listener errors
      }
    }
    scanChunkForRpc(text);
    appendStreamText(text);
  });

  if (vm.exited && typeof vm.exited.then === "function") {
    vm.exited
      .then((info) => {
        if (kernelVm !== vm) return;
        setStatus("exited", "exited");
        kernelVm = null;
        appendLine(
          `Linux 7 kernel exited (kind=${info && info.kind ? info.kind : "halt"}, code=${info && info.code !== undefined ? info.code : 0}).`,
          "sys"
        );
        emitLinuxReady("exited");
      })
      .catch((exitErr) => {
        if (kernelVm !== vm) return;
        const exitMsg = exitErr && exitErr.message ? exitErr.message : "kernel exited with error";
        setStatus("error", "error");
        kernelVm = null;
        emitLinuxReady("error", exitMsg);
      });
  }
}

async function createKernelWithFallback(sdk) {
  loadedUnkernelSdk = sdk;
  const distroUrl = `${window.location.origin}${AWNIX_EROFS_PATH}`;
  // Guard IndexedDB ext4 /data disk with an exclusive cross-tab Web Lock so two open
  // /linux tabs or Workspace iframes never mount & corrupt the same ext4 image concurrently.
  const gotLock = await acquireDataDiskLock();
  const optionalDataDiskSpec = gotLock
    ? [{ kind: "data", template: "bundled", optional: true }]
    : [];
  if (!gotLock) {
    appendLine(
      "[awnix] Another tab holds the persistent /data disk lock — booting in isolated MemoryFs to prevent ext4 corruption.",
      "sys"
    );
  }

  // Primary boot path: awnix-browser.erofs (kwroot EROFS via HTTP Range streaming)
  try {
    appendLine(`Mounting rootfs ${distroUrl} (kwroot EROFS over HTTP Range)...`, "sys");
    const vm = await sdk.createKernel({
      distro: distroUrl,
      disks: optionalDataDiskSpec,
    });
    kernelVm = vm;
    const idbAttached = gotLock && (!Array.isArray(vm.skippedDisks) || vm.skippedDisks.length === 0);
    bootedWithPersistentDisk = idbAttached;
    attachKernelStreams(vm);
    setStatus("booting", "initializing");
    await waitForShellReady(45000);
    return { vm, bootedWithDistro: true, idbAttached, lockBlocked: !gotLock };
  } catch (distroErr) {
    const reason = distroErr && distroErr.message ? distroErr.message : String(distroErr);
    appendLine(`[awnix] EROFS rootfs unavailable (${reason}); falling back cleanly to BusyBox initramfs...`, "sys");
    await shutdownKernel();
    interactiveLineBuf = "";
    rpcScanBuffer = "";
    execChain = Promise.resolve();
    setStatus("booting", "fallback boot");
  }

  const gotFallbackLock = await acquireDataDiskLock();
  const fallbackDiskSpec = gotFallbackLock
    ? [{ kind: "data", template: "bundled", optional: true }]
    : [];
  // Fallback boot path: built-in unkernel BusyBox initramfs
  const vm = await sdk.createKernel({
    disks: fallbackDiskSpec,
  });
  kernelVm = vm;
  const idbAttached = gotFallbackLock && (!Array.isArray(vm.skippedDisks) || vm.skippedDisks.length === 0);
  bootedWithPersistentDisk = idbAttached;
  attachKernelStreams(vm);
  setStatus("booting", "initializing");
  await waitForShellReady(45000);
  return { vm, bootedWithDistro: false, idbAttached, lockBlocked: !gotFallbackLock };
}

async function bootKernel() {
  setStatus("booting", "booting");
  setDistroBadge("probing", "distro: probing");
  await shutdownKernel();
  hideDiagnostic();
  realUname = "";
  bootMs = 0;
  awnixReleaseBaked = false;
  interactiveLineBuf = "";
  rpcScanBuffer = "";
  execChain = Promise.resolve();

  const coi = Boolean(window.crossOriginIsolated);
  const hasSab = typeof SharedArrayBuffer !== "undefined";
  const hasWasm = typeof WebAssembly !== "undefined";

  if (els.coiBadge) {
    els.coiBadge.textContent = coi ? "COI: Isolated" : "COI: Unisolated";
    els.coiBadge.className = "badge " + (coi ? "ok" : "warn");
  }
  if (els.wsBadge) {
    els.wsBadge.textContent = `ws: ${currentWorkspace}`;
  }
  if (!coi) {
    showDiagnostic(
      `crossOriginIsolated is false (SharedArrayBuffer=${hasSab}, WebAssembly=${hasWasm}). ` +
        "Open /linux directly in a top-level tab for full SharedArrayBuffer cross-origin isolation.",
      false
    );
  }

  // Probe WebGPU / awzeal-mt.wasm capabilities in parallel (zero weight download)
  const capProbePromise = probeAwzealCapabilities();

  appendLine("Booting awnix Linux 7 (7.3.4+ aarch64 WebAssembly kernel)...", "sys");
  appendLine(`Workspace: ${currentWorkspace} | Origin: ${window.location.origin} | crossOriginIsolated=${coi}`, "sys");

  const t0 = performance.now();
  try {
    const { mod: sdk, spec } = await loadUnkernelSdk();
    appendLine(`Loaded MIT unkernel SDK dynamically from ${spec}`, "sys");

    const { bootedWithDistro, idbAttached, lockBlocked } = await createKernelWithFallback(sdk);
    await capProbePromise;

    persistentDiskLabel = idbAttached ? "IndexedDB" : (lockBlocked ? "Read-only (another tab active)" : "MemoryFs");
    if (els.diskBadge) {
      els.diskBadge.textContent = `disk: ${persistentDiskLabel}`;
      els.diskBadge.className = "badge " + (idbAttached ? "ok" : (lockBlocked ? "warn" : ""));
    }
    if (lockBlocked) {
      showDiagnostic(
        "Read-only mode: another awnix tab currently holds the persistent disk lock. Files saved in this tab will NOT persist across reloads — close the other awnix tab and reload this tab to edit.",
        false
      );
    }

    setStatus("booting", "bootstrapping");
    await bootstrapAitherOsUserland(bootedWithDistro);
    const syncRes = await syncWorkspaceDocs(currentWorkspace, { allowDuringBoot: true });
    bootMs = Math.round(performance.now() - t0);
    if (els.bootMsBadge) {
      els.bootMsBadge.textContent = `boot: ${bootMs} ms`;
    }

    appendLine(
      `awnix Linux 7 ready in ${bootMs} ms (${realUname} | ${distroLabel} | awzeal=${getEffectiveAwzealBackend()}). Commands: awstatus, awzeal status, aither, awkno.`,
      "sys"
    );
    if (syncRes.syncedCount > 0) {
      appendLine(`Synced ${syncRes.syncedCount} doc(s) into /workspace/docs.`, "sys");
    }

    setStatus("running", "running");
    emitAwzealStatus();
    emitLinuxReady("running");
  } catch (err) {
    bootMs = Math.round(performance.now() - t0);
    setStatus("error", "boot failed");
    const msg = err && err.message ? err.message : String(err);
    appendLine(`Kernel boot failed: ${msg}`, "err");
    showDiagnostic(
      `awnix Linux 7 boot error: ${msg} (crossOriginIsolated=${coi}, SharedArrayBuffer=${hasSab}, WebAssembly=${hasWasm}).`,
      true
    );
    emitLinuxReady("error", msg);
    throw err;
  }
}

function startBoot() {
  bootReadyPromise = bootKernel().catch(() => {});
  return bootReadyPromise;
}

async function runInteractiveCommand(rawCmd) {
  const cmd = String(rawCmd || "").trim();
  if (!cmd) return;
  commandHistory.push(cmd);
  if (commandHistory.length > 200) commandHistory.shift();
  historyCursor = commandHistory.length;

  appendLine(`$ ${cmd}`, "cmd");
  if (kernelState !== "running" || !kernelVm) {
    appendLine("Kernel is not running yet. Wait for boot or click Reboot.", "err");
    return;
  }
  try {
    await execChain;
    rawWrite(`${cmd}\n`);
    if (/\b(?:touch|rm|mv|cp|mkdir|tee|>)\b/.test(cmd)) {
      setTimeout(() => void refreshFileSidebar(), 600);
    }
  } catch (err) {
    appendLine(`write error: ${err.message}`, "err");
  }
}

// ── In-Unkernel App Preview, Deployment & Sandbox ─────────────────────────
function switchSidebarTab(tabName) {
  const active = tabName === "sandbox" || tabName === "deploys" ? tabName : "files";
  if (els.fileSidebar) els.fileSidebar.classList.remove("collapsed");
  const pairs = [
    ["files", els.tabFiles, els.panelFiles],
    ["sandbox", els.tabSandbox, els.panelSandbox],
    ["deploys", els.tabDeploys, els.panelDeploys],
  ];
  for (const [key, btn, panel] of pairs) {
    const isAct = key === active;
    if (btn) {
      btn.classList.toggle("active", isAct);
      btn.setAttribute("aria-selected", isAct ? "true" : "false");
    }
    if (panel) panel.hidden = !isAct;
  }
}

function appendSandboxConsole(text, level = "info") {
  if (!els.sandboxConsole) return;
  const line = document.createElement("div");
  line.className = level === "err" ? "sandbox-console-line err" : "sandbox-console-line";
  line.textContent = String(text || "");
  els.sandboxConsole.appendChild(line);
  while (els.sandboxConsole.childNodes.length > 80) {
    els.sandboxConsole.removeChild(els.sandboxConsole.firstChild);
  }
  els.sandboxConsole.scrollTop = els.sandboxConsole.scrollHeight;
}

function setSandboxStatus(text, liveUrl = "") {
  if (els.sandboxStatusText) els.sandboxStatusText.textContent = String(text || "");
  if (els.sandboxLiveLink) {
    if (liveUrl) {
      els.sandboxLiveLink.href = liveUrl;
      els.sandboxLiveLink.hidden = false;
    } else {
      els.sandboxLiveLink.hidden = true;
    }
  }
}

function sanitizeGuestRelPath(raw) {
  const clean = String(raw || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^workspace\//, "")
    .trim();
  if (!clean || clean.includes("..") || clean.includes("\0") || clean.length > 160) return "";
  if (!/^[A-Za-z0-9._/-]+$/.test(clean)) return "";
  return clean;
}

async function mountWorkspaceFiles(files, { autoPreview = true } = {}) {
  if (kernelState !== "running" && bootReadyPromise) {
    await bootReadyPromise;
  }
  if (kernelState !== "running") {
    throw new Error(`Linux kernel unavailable (state=${kernelState})`);
  }
  const list = Array.isArray(files) ? files.slice(0, 60) : [];
  let mounted = 0;
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const rel = sanitizeGuestRelPath(item.path);
    if (!rel) continue;
    const full = `/workspace/${rel}`;
    const content = String(item.content == null ? "" : item.content).slice(0, 262144);
    await writeGuestFile(full, content, { executable: false });
    mounted += 1;
  }
  await refreshFileSidebar();
  appendLine(`[sandbox] mounted ${mounted} file(s) into /workspace`, "sys");
  if (autoPreview && mounted > 0) {
    await previewWorkspaceApp();
  }
  return { ok: true, count: mounted };
}

async function readWorkspaceBundleFiles() {
  if (kernelState !== "running" && bootReadyPromise) {
    await bootReadyPromise;
  }
  if (kernelState !== "running") return [];
  const lsRes = await execSerialized(
    "find /workspace -maxdepth 3 -type f 2>/dev/null | sort | head -n 40",
    { timeoutMs: 10000, quiet: true }
  );
  const paths = String(lsRes.stdout || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((p) => p.startsWith("/workspace/") && /\.(?:html|htm|css|js|mjs|json|svg)$/i.test(p));
  const files = [];
  for (const full of paths.slice(0, 24)) {
    const rel = full.slice("/workspace/".length);
    const catRes = await execSerialized(`cat ${shellQuote(full)}`, { timeoutMs: 8000, quiet: true });
    if (catRes.exitCode === 0) {
      files.push({ path: rel, content: String(catRes.stdout || "") });
    }
  }
  return files;
}

function buildSandboxedHtmlFromFiles(files, { includeConsoleBridge = true } = {}) {
  const byPath = new Map();
  for (const f of files || []) {
    if (f && f.path) byPath.set(String(f.path), String(f.content || ""));
  }
  let html = byPath.get("index.html") || "";
  if (!html) {
    const firstHtml = (files || []).find((f) => /\.html?$/i.test(f.path));
    html = firstHtml ? firstHtml.content : "";
  }
  if (!html) {
    const jsEntry = byPath.get("app.js") || byPath.get("main.js") || byPath.get("index.js") || "";
    const cssEntry = byPath.get("styles.css") || byPath.get("style.css") || "";
    html = [
      "<!doctype html><html><head><meta charset='utf-8'><title>awnix Sandbox App</title>",
      cssEntry ? `<style>${cssEntry}</style>` : "",
      "</head><body style='background:#07080B;color:#F1F5F9;font-family:Inter,system-ui,sans-serif;padding:20px'>",
      "<h2>awnix Linux 7 App Sandbox</h2>",
      jsEntry ? `<div id='app'></div><script>${jsEntry.replace(/<\/script>/gi, "<\\/script>")}</script>` : "<p>Create <code>/workspace/index.html</code> or sync from OpenCopilot IDE to preview live.</p>",
      "</body></html>",
    ].join("\n");
  } else {
    html = html.replace(/<link\b[^>]*href=["']\.?\/?([^"']+\.css)["'][^>]*>/gi, (m, href) => {
      const css = byPath.get(href) || byPath.get(href.replace(/^\.\//, ""));
      return css != null ? `<style data-inlined="${href}">\n${css}\n</style>` : m;
    });
    html = html.replace(/<script\b[^>]*src=["']\.?\/?([^"']+\.m?js)["'][^>]*>\s*<\/script>/gi, (m, src) => {
      const js = byPath.get(src) || byPath.get(src.replace(/^\.\//, ""));
      return js != null ? `<script data-inlined="${src}">\n${js.replace(/<\/script>/gi, "<\\/script>")}\n</script>` : m;
    });
  }
  if (includeConsoleBridge) {
    const bridge = [
      "<script>",
      "(function(){",
      "  function post(lv,a){try{window.parent.postMessage({type:'awnix_sandbox_console',level:lv,text:Array.prototype.map.call(a,function(x){return typeof x==='string'?x:JSON.stringify(x);}).join(' ')},'*');}catch(_){}}",
      "  var ol=console.log,oe=console.error,ow=console.warn;",
      "  console.log=function(){post('info',arguments);if(ol)ol.apply(console,arguments);};",
      "  console.warn=function(){post('info',arguments);if(ow)ow.apply(console,arguments);};",
      "  console.error=function(){post('err',arguments);if(oe)oe.apply(console,arguments);};",
      "  window.addEventListener('error',function(e){post('err',[e.message||'Runtime error']);});",
      "})();",
      "</script>",
    ].join("");
    if (/<head\b[^>]*>/i.test(html)) {
      html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${bridge}`);
    } else {
      html = `${bridge}\n${html}`;
    }
  }
  return html;
}

async function previewWorkspaceApp() {
  switchSidebarTab("sandbox");
  setSandboxStatus("Bundling /workspace files...");
  const files = await readWorkspaceBundleFiles();
  const doc = buildSandboxedHtmlFromFiles(files, { includeConsoleBridge: true });
  if (els.appSandboxFrame) {
    els.appSandboxFrame.removeAttribute("src");
    els.appSandboxFrame.srcdoc = doc;
  }
  setSandboxStatus(`Local Sandbox (${files.length} file${files.length === 1 ? "" : "s"} from /workspace)`);
  appendSandboxConsole(`[sandbox] Rendered ${files.length} file(s) from /workspace`);
  return { ok: true, fileCount: files.length };
}

async function deployWorkspaceApp(rawName = "") {
  switchSidebarTab("sandbox");
  const appName = sanitizeSlug(rawName || (els.sandboxAppName && els.sandboxAppName.value) || "sandbox-app") || "sandbox-app";
  if (els.sandboxAppName) els.sandboxAppName.value = appName;
  setSandboxStatus(`Deploying ${appName} to openAW WFP...`);
  appendSandboxConsole(`[deploy] Bundling /workspace -> openAW WFP (${currentWorkspace}/${appName})...`);

  const files = await readWorkspaceBundleFiles();
  const html = buildSandboxedHtmlFromFiles(files, { includeConsoleBridge: false });
  const res = await fetch(`/api/workspaces/${encodeURIComponent(currentWorkspace)}/workers`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      name: appName,
      title: `${appName} (awnix Sandbox)`,
      description: `Deployed from openAW awnix Linux 7 unkernel (${currentWorkspace})`,
      kind: "app",
      html,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (data && data.error && data.error.message) || data.message || `HTTP ${res.status}`;
    setSandboxStatus(`Deploy failed: ${errMsg}`);
    appendSandboxConsole(`[deploy] Error: ${errMsg}`, "err");
    appendLine(`[aither:deploy] error: ${errMsg}`, "err");
    return { ok: false, error: errMsg, status: res.status };
  }
  const workerRow = data.worker || data;
  const scriptName = workerRow.script_name || data.script_name || "";
  const liveUrl = workerRow.live_url || data.live_url || (scriptName ? `${window.location.origin}/wfp/${scriptName}/` : "");
  if (els.appSandboxFrame && liveUrl) {
    els.appSandboxFrame.removeAttribute("srcdoc");
    els.appSandboxFrame.src = liveUrl;
  }
  setSandboxStatus(`Live WFP: ${scriptName || appName}`, liveUrl);
  appendSandboxConsole(`[deploy] Live at ${liveUrl}`);
  appendLine(`[aither:deploy] live: ${liveUrl}`, "rpc");
  if (kernelState === "running") {
    const report = `# aither deploy: ${appName}\n\n- Workspace: ${currentWorkspace}\n- Script: ${scriptName}\n- URL: ${liveUrl}\n`;
    await writeGuestFile("/workspace/last-result.md", report, { executable: false }).catch(() => {});
  }
  void refreshDeployments();
  return { ok: true, script_name: scriptName, url: liveUrl };
}

async function refreshDeployments() {
  if (!els.deployList) return [];
  try {
    const res = await fetch(`/api/workspaces/${encodeURIComponent(currentWorkspace)}/workers`, {
      credentials: "same-origin",
      headers: { accept: "application/json" },
    });
    const data = await res.json().catch(() => ({}));
    const list = Array.isArray(data.workers) ? data.workers : [];
    els.deployList.innerHTML = "";
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "file-empty";
      empty.textContent = res.ok
        ? `No WFP apps deployed in "${currentWorkspace}" yet.`
        : `Sign in to openAW to view/deploy WFP apps (HTTP ${res.status}).`;
      els.deployList.appendChild(empty);
      return [];
    }
    for (const w of list) {
      const url = w.live_url || `${window.location.origin}/wfp/${w.script_name}/`;
      const card = document.createElement("div");
      card.className = "deploy-item";
      const hd = document.createElement("div");
      hd.className = "deploy-item-hd";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = w.title || w.script_name;
      const kindSpan = document.createElement("span");
      kindSpan.className = "badge";
      kindSpan.textContent = w.kind || "app";
      hd.appendChild(nameSpan);
      hd.appendChild(kindSpan);

      const actions = document.createElement("div");
      actions.className = "deploy-item-actions";
      const btnLoad = document.createElement("button");
      btnLoad.type = "button";
      btnLoad.className = "btn primary";
      btnLoad.textContent = "Preview in Sandbox";
      btnLoad.addEventListener("click", () => {
        switchSidebarTab("sandbox");
        if (els.appSandboxFrame) {
          els.appSandboxFrame.removeAttribute("srcdoc");
          els.appSandboxFrame.src = url;
        }
        setSandboxStatus(`Live WFP: ${w.script_name}`, url);
      });
      const link = document.createElement("a");
      link.className = "btn";
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open";
      actions.appendChild(btnLoad);
      actions.appendChild(link);
      card.appendChild(hd);
      card.appendChild(actions);
      els.deployList.appendChild(card);
    }
    return list;
  } catch (err) {
    els.deployList.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "file-empty";
    empty.textContent = `Deploy list error: ${err && err.message ? err.message : String(err)}`;
    els.deployList.appendChild(empty);
    return [];
  }
}

// Parent postMessage RPC bridge (strict origin allowlist: same-origin + opencopilot.dev)
window.addEventListener("message", async (ev) => {
  const msg = ev.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "awnix_sandbox_console" && els.appSandboxFrame && ev.source === els.appSandboxFrame.contentWindow) {
    appendSandboxConsole(`[app] ${String(msg.text || "")}`, msg.level === "err" ? "err" : "info");
    return;
  }
  if (!ALLOWED_BRIDGE_ORIGINS.has(ev.origin)) return;
  const replyOrigin = ev.origin;
  const replyTarget = ev.source && typeof ev.source.postMessage === "function" ? ev.source : window.parent;

  if (msg.type === "openaw:linux-ping") {
    if (replyTarget && replyTarget !== window) {
      replyTarget.postMessage(buildLinuxReadyMessage(), replyOrigin);
      replyTarget.postMessage(buildAwzealStatusMessage(), replyOrigin);
    }
    return;
  }

  if (msg.type === "openaw:linux-mount-files") {
    try {
      if (msg.workspace) {
        currentWorkspace = sanitizeSlug(msg.workspace || currentWorkspace);
        if (els.wsBadge) els.wsBadge.textContent = `ws: ${currentWorkspace}`;
      }
      const res = await mountWorkspaceFiles(msg.files, { autoPreview: msg.autoPreview !== false });
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage(
          { type: "openaw:linux-files-mounted", id: msg.id || "", ok: true, count: res.count, workspace: currentWorkspace },
          replyOrigin
        );
      }
    } catch (err) {
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage(
          { type: "openaw:linux-files-mounted", id: msg.id || "", ok: false, error: err && err.message ? err.message : String(err) },
          replyOrigin
        );
      }
    }
    return;
  }

  if (msg.type === "openaw:linux-preview") {
    try {
      const res = await previewWorkspaceApp();
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage({ type: "openaw:linux-preview-ready", id: msg.id || "", ...res }, replyOrigin);
      }
    } catch (err) {
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage({ type: "openaw:linux-preview-ready", id: msg.id || "", ok: false, error: String(err) }, replyOrigin);
      }
    }
    return;
  }

  if (msg.type === "openaw:linux-deploy") {
    try {
      const res = await deployWorkspaceApp(msg.name || "");
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage({ type: "openaw:linux-deployed", id: msg.id || "", ...res }, replyOrigin);
      }
    } catch (err) {
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage({ type: "openaw:linux-deployed", id: msg.id || "", ok: false, error: String(err) }, replyOrigin);
      }
    }
    return;
  }

  if (msg.type === "openaw:linux-sync") {
    const nextWs = sanitizeSlug(msg.workspace || currentWorkspace);
    if (bootReadyPromise) await bootReadyPromise;
    const res = await syncWorkspaceDocs(nextWs);
    if (replyTarget && replyTarget !== window) {
      replyTarget.postMessage(
        {
          type: "openaw:linux-synced",
          workspace: res.workspace,
          ok: res.ok,
          syncedCount: res.syncedCount,
        },
        replyOrigin
      );
    }
    return;
  }

  if (msg.type === "openaw:linux-exec") {
    const id = msg.id !== undefined ? msg.id : `req_${Date.now()}`;
    const command = String(msg.command || "");
    const timeoutMs = Number(msg.timeoutMs) || 30000;
    const t0 = performance.now();

    if (!command.trim()) {
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage(
          {
            type: "openaw:linux-result",
            id,
            ok: false,
            stdout: "",
            exitCode: 1,
            elapsedMs: 0,
            error: "Empty command",
          },
          replyOrigin
        );
      }
      return;
    }

    try {
      if (kernelState !== "running" && bootReadyPromise) {
        await bootReadyPromise;
      }
      if (kernelState !== "running") {
        throw new Error(`Linux kernel unavailable (state=${kernelState})`);
      }
      appendLine(`[rpc:${id}] $ ${command}`, "sys");
      const result = await execSerialized(command, {
        timeoutMs,
        sentinelId: String(id),
        quiet: false,
      });
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage(
          {
            type: "openaw:linux-result",
            id,
            ok: result.exitCode === 0,
            stdout: result.stdout,
            exitCode: result.exitCode,
            elapsedMs: result.elapsedMs,
            distro: distroMode,
            distroLabel,
            awzealBackend: getEffectiveAwzealBackend(),
            awzealLoaded: isAwzealLoaded(),
          },
          replyOrigin
        );
      }
      if (/\b(?:touch|rm|mv|cp|mkdir|tee|>)\b/.test(command)) {
        void refreshFileSidebar();
      }
    } catch (err) {
      if (replyTarget && replyTarget !== window) {
        replyTarget.postMessage(
          {
            type: "openaw:linux-result",
            id,
            ok: false,
            stdout: "",
            exitCode: -1,
            elapsedMs: Math.round(performance.now() - t0),
            error: err && err.message ? err.message : String(err),
          },
          replyOrigin
        );
      }
    }
  }
});

// Wire UI event listeners (strictly zero inline event handlers for CSP)
function bindUi() {
  if (els.attributionText) {
    els.attributionText.textContent = UNKERNEL_ATTRIBUTION;
  }
  if (window.parent && window.parent !== window && els.btnOpenTab) {
    els.btnOpenTab.style.display = "inline-flex";
  }

  if (els.awzealModelSelect) {
    els.awzealModelSelect.addEventListener("change", () => {
      awzealState.selectedModelId = els.awzealModelSelect.value;
      renderAwzealUi();
    });
  }

  if (els.btnAwzealLoad) {
    els.btnAwzealLoad.addEventListener("click", () => {
      const selected = els.awzealModelSelect ? els.awzealModelSelect.value : awzealState.selectedModelId;
      if (isAwzealLoaded() && awzealState.loadedModelId === selected) {
        unloadAwzealEngine("unloaded by user");
        appendLine("[awzeal] Engine unloaded.", "sys");
        return;
      }
      void loadAwzealEngine(selected).catch((err) => {
        appendLine(`[awzeal] load failed: ${err && err.message ? err.message : String(err)}`, "err");
      });
    });
  }

  if (els.btnAwzealStop) {
    els.btnAwzealStop.addEventListener("click", () => {
      stopAwzealGeneration();
      appendLine("[awzeal] Interrupted active generation.", "sys");
    });
  }

  if (els.awzealPromptForm) {
    els.awzealPromptForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const prompt = els.awzealPromptInput ? els.awzealPromptInput.value.trim() : "";
      if (!prompt) {
        if (els.awzealPromptInput) els.awzealPromptInput.focus();
        return;
      }
      if (els.awzealPromptInput) els.awzealPromptInput.value = "";
      void runAwzealInference(prompt);
    });
  }

  if (els.cmdForm) {
    els.cmdForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = els.cmdInput ? els.cmdInput.value : "";
      if (els.cmdInput) els.cmdInput.value = "";
      void runInteractiveCommand(val);
    });
  }

  if (els.cmdInput) {
    els.cmdInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (commandHistory.length === 0) return;
        historyCursor = Math.max(0, historyCursor - 1);
        els.cmdInput.value = commandHistory[historyCursor] || "";
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (commandHistory.length === 0) return;
        historyCursor = Math.min(commandHistory.length, historyCursor + 1);
        els.cmdInput.value = historyCursor < commandHistory.length ? commandHistory[historyCursor] : "";
      } else if (e.ctrlKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        if (els.termOutput) els.termOutput.innerHTML = "";
      } else if (e.ctrlKey && e.key.toLowerCase() === "c") {
        if (kernelState === "running" && kernelVm) {
          e.preventDefault();
          rawWrite("\x03");
          appendLine("^C", "sys");
        }
      }
    });
  }

  if (els.chipsBar) {
    els.chipsBar.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-cmd]");
      if (!chip) return;
      const cmd = chip.getAttribute("data-cmd");
      if (cmd) void runInteractiveCommand(cmd);
      if (els.cmdInput) els.cmdInput.focus();
    });
  }

  if (els.btnClear) {
    els.btnClear.addEventListener("click", () => {
      if (els.termOutput) els.termOutput.innerHTML = "";
      if (els.cmdInput) els.cmdInput.focus();
    });
  }

  if (els.btnResetDisk) {
    els.btnResetDisk.addEventListener("click", () => {
      void resetDataDiskAndReboot("user requested disk reset");
    });
  }

  if (els.btnReboot) {
    els.btnReboot.addEventListener("click", () => {
      void startBoot();
    });
  }

  if (typeof window !== "undefined") {
    const onUnload = () => {
      if (kernelVm && typeof kernelVm.write === "function") {
        try { kernelVm.write("sync\n"); } catch {}
      }
      releaseDataDiskLock();
    };
    window.addEventListener("pagehide", onUnload);
    window.addEventListener("beforeunload", onUnload);
  }

  if (els.btnSync) {
    els.btnSync.addEventListener("click", async () => {
      appendLine(`Syncing openAW workspace "${currentWorkspace}" docs into /workspace/docs...`, "sys");
      const res = await syncWorkspaceDocs(currentWorkspace);
      appendLine(
        res.syncedCount > 0
          ? `Workspace sync complete: ${res.syncedCount} doc(s) updated.`
          : "Workspace sync complete (guest/default welcome doc in /workspace/docs).",
        "sys"
      );
    });
  }

  if (els.btnSidebar && els.fileSidebar) {
    const isEmbedMode = Boolean(
      new URLSearchParams(window.location.search).get("embed") ||
      window.self !== window.top
    );
    const isCompactViewport = typeof window !== "undefined" && window.innerWidth <= 760;
    if (isEmbedMode) {
      document.documentElement.classList.add("is-embed");
      els.fileSidebar.classList.add("collapsed");
    } else if (isCompactViewport) {
      els.fileSidebar.classList.add("collapsed");
    }
    els.btnSidebar.addEventListener("click", () => {
      els.fileSidebar.classList.toggle("collapsed");
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && window.innerWidth <= 760 && !els.fileSidebar.classList.contains("collapsed")) {
        els.fileSidebar.classList.add("collapsed");
      }
    });
  }

  if (els.btnRefreshFiles) {
    els.btnRefreshFiles.addEventListener("click", () => {
      void refreshFileSidebar();
    });
  }

  if (els.fileList) {
    els.fileList.addEventListener("click", (e) => {
      const item = e.target.closest(".file-item[data-path]");
      if (!item) return;
      void openFilePreview(item.dataset.path);
    });
  }

  if (els.btnClosePreview && els.filePreview) {
    els.btnClosePreview.addEventListener("click", () => {
      els.filePreview.classList.remove("visible");
    });
  }

  if (els.btnOpenCopilot) {
    els.btnOpenCopilot.href = `https://opencopilot.dev/?openaw_space=${encodeURIComponent(currentWorkspace)}`;
  }

  if (els.btnPreviewApp) {
    els.btnPreviewApp.addEventListener("click", () => {
      void previewWorkspaceApp();
    });
  }

  if (els.tabFiles) els.tabFiles.addEventListener("click", () => switchSidebarTab("files"));
  if (els.tabSandbox) els.tabSandbox.addEventListener("click", () => switchSidebarTab("sandbox"));
  if (els.tabDeploys) {
    els.tabDeploys.addEventListener("click", () => {
      switchSidebarTab("deploys");
      void refreshDeployments();
    });
  }
  if (els.btnSandboxRun) {
    els.btnSandboxRun.addEventListener("click", () => {
      void previewWorkspaceApp();
    });
  }
  if (els.btnSandboxDeploy) {
    els.btnSandboxDeploy.addEventListener("click", () => {
      void deployWorkspaceApp(els.sandboxAppName ? els.sandboxAppName.value : "");
    });
  }
  if (els.btnRefreshDeploys) {
    els.btnRefreshDeploys.addEventListener("click", () => {
      void refreshDeployments();
    });
  }

  if (urlParams.get("tab") === "sandbox") {
    switchSidebarTab("sandbox");
  } else if (urlParams.get("tab") === "deploys") {
    switchSidebarTab("deploys");
  }

  if (els.termOutput && els.cmdInput) {
    els.termOutput.addEventListener("click", () => {
      const sel = window.getSelection();
      if (!sel || !sel.toString()) {
        els.cmdInput.focus();
      }
    });
  }
}

// Diagnostic & automation hook (read-only + serialized exec + awzeal controls)
window.__OPENAW_LINUX__ = {
  getStatus: () => kernelState,
  getUname: () => realUname,
  getBootMs: () => bootMs,
  getDistro: () => ({ mode: distroMode, label: distroLabel, awnixReleaseBaked }),
  getWorkspace: () => currentWorkspace,
  isCrossOriginIsolated: () => Boolean(window.crossOriginIsolated),
  getAwzealStatus: () => getAwzealStatusSnapshot(),
  loadAwzeal: (modelId) => loadAwzealEngine(modelId),
  unloadAwzeal: () => unloadAwzealEngine("unloaded via API"),
  inferAwzeal: (prompt, opts) => runAwzealInference(prompt, opts),
  exec: (command, timeoutMs = 20000) => execSerialized(command, { timeoutMs }),
  syncWorkspace: (slug) => syncWorkspaceDocs(slug),
  mountFiles: (files, opts) => mountWorkspaceFiles(files, opts),
  previewWorkspaceApp: () => previewWorkspaceApp(),
  deployWorkspaceApp: (name) => deployWorkspaceApp(name),
  listDeployments: () => refreshDeployments(),
  reboot: () => startBoot(),
  resetDisk: () => resetDataDiskAndReboot("API resetDisk"),
  attribution: UNKERNEL_ATTRIBUTION,
};

bindUi();
void startBoot();

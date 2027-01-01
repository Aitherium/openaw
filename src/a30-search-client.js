// src/a30-search-client.js — Sovereign first-party client for a30.sh unified search & research.
// Uses Cloudflare Worker Service Binding (`env.A30_SH`) for sub-millisecond in-colo RPC when bound,
// falling back to HTTPS (`env.A30_SH_ORIGIN` / https://a30.sh). Authenticated with HMAC-SHA256
// (`X-A30-Service`, `X-A30-Ts`, `X-A30-Sig`) using `env.AWBEAM_EDGE_SIGNING_KEY`.

const A30_DEFAULT_ORIGIN = "https://a30.sh";

function toHex(buf) {
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function isA30SearchEnabled(env) {
  if (!env) return false;
  const origin = String(env.A30_SH_ORIGIN || "").trim().toLowerCase();
  if (origin === "off" || origin === "0" || origin === "false") return false;
  const hasKey = Boolean(String(env.AWBEAM_EDGE_SIGNING_KEY || "").trim());
  if (!hasKey) return false;
  return Boolean((env.A30_SH && typeof env.A30_SH.fetch === "function") || origin);
}

export async function signA30ServiceHeaders(env, pathname, service = "openaw") {
  const key = String((env && env.AWBEAM_EDGE_SIGNING_KEY) || "").trim();
  if (!key) return null;
  const ts = String(Math.floor(Date.now() / 1000));
  const msg = `${service}:${ts}:${pathname}`;
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(msg));
  return {
    "x-a30-service": service,
    "x-a30-ts": ts,
    "x-a30-sig": toHex(sigBuf),
  };
}

function cleanText(raw, maxLen = 340) {
  return String(raw || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\((?:https?|mailto):[^)]*\)/gi, "$1")
    .replace(/\[\]\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

const INTERNAL_DIAG_URL_RE = /(?:^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.168\.|10\.|[^/]+\.(?:internal|local)\b)|a30\.sh\/(?:health|status)\b|(?:api|mcp)\.aitherium\.com\/health\b|\/(?:healthz?|readyz?|livez?|statusz?|metrics|internal\/|api\/health|api\/version)\b)/i;
const INTERNAL_DIAG_TITLE_RE = /(?:aitherworldmodel|surprise\s+assessment|internal\s+health|system\s+check|worker\s+health|microscheduler)/i;
const SELF_BRAND_HOST_RE = /^https?:\/\/(?:[\w-]+\.)?(?:aitherium\.com|openaw\.org|a30\.sh|a30\.run|a30\.report)\b/i;
const QUERY_ABOUT_US_RE = /\b(aitherium|openaw|homeos|home\s+os|aitheros|awnix|awdk|awsh|a30|uprize|fairies|demiurge|occupysaas|salescompel|servidora|zeroauthy)\b/i;

export function isInternalDiagnosticSource(r, query = "") {
  if (!r || typeof r !== "object") return true;
  const url = String(r.url || r.href || "").trim();
  const title = String(r.title || "").trim();
  const snippet = String(r.snippet || r.description || r.summary || "").trim();
  const domain = String(r.domain || "").trim().toLowerCase();
  const provider = String(r.provider || "").trim().toLowerCase();
  if (domain === "worldmodel.aitherium" || provider === "worldmodel_neurons") return true;
  if (url && INTERNAL_DIAG_URL_RE.test(url)) return true;
  if (title && INTERNAL_DIAG_TITLE_RE.test(title)) return true;
  if (snippet && /aitherworldmodel\s+surprise\s+assessment/i.test(snippet)) return true;
  if (url && SELF_BRAND_HOST_RE.test(url) && !QUERY_ABOUT_US_RE.test(String(query || ""))) {
    return true;
  }
  return false;
}

export function normalizeA30Sources(rawList, max = 10, query = "") {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const r of rawList) {
    if (!r || typeof r !== "object") continue;
    if (isInternalDiagnosticSource(r, query)) continue;
    const url = String(r.url || r.href || "").trim();
    const title = cleanText(r.title || url || "Source", 180);
    if (!url && !title) continue;
    const dedupeKey = (url || title).toLowerCase().replace(/\/+$/, "");
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push({
      title,
      url,
      snippet: cleanText(r.snippet || r.description || r.summary || "", 340),
      source: String(r.source || r.specialist || "a30.sh"),
      specialist: r.specialist ? String(r.specialist) : undefined,
      provider: r.specialist ? `a30.sh:${r.specialist}` : String(r.provider || "a30.sh"),
      published_date: r.published_date || undefined,
    });
    if (out.length >= max) break;
  }
  return out;
}

async function dispatchA30Fetch(env, pathname, bodyObj, { accept = "application/json", service = "openaw", signal, fetchImpl = fetch, hop = false } = {}) {
  const sigHeaders = await signA30ServiceHeaders(env, pathname, service);
  if (!sigHeaders) return null;
  const base = String((env && env.A30_SH_ORIGIN) || A30_DEFAULT_ORIGIN).trim().replace(/\/$/, "");
  const headers = {
    "content-type": "application/json",
    accept,
    "user-agent": "openaw-a30-client/1.0",
    ...sigHeaders,
  };
  if (hop) headers["x-a30-hop"] = "1";
  const reqInit = {
    method: "POST",
    headers,
    body: JSON.stringify(bodyObj || {}),
    redirect: "manual",
    ...(signal ? { signal } : {}),
  };
  if (env && env.A30_SH && typeof env.A30_SH.fetch === "function") {
    try {
      return await env.A30_SH.fetch(new Request(`${base}${pathname}`, reqInit));
    } catch {
      // Fall through to origin fetch when local test/dev binding fails
    }
  }
  return fetchImpl(`${base}${pathname}`, reqInit);
}

/**
 * Call a30.sh JSON search or deep research endpoint (/api/search or /api/research).
 * Returns normalized search/research payload, or null on error so caller falls back cleanly.
 */
export async function callA30Search(env, opts = {}) {
  if (!isA30SearchEnabled(env)) return null;
  const query = String(opts.query || "").trim();
  if (!query) return null;
  const endpoint = opts.endpoint || (opts.mode === "research" ? "/api/research" : "/api/search");
  const maxResults = Math.min(Math.max(Number(opts.maxResults || opts.limit) || 10, 1), 20);
  const synthesize = opts.synthesize !== false;
  const mode = opts.mode === "research" || opts.depth === "deep" || opts.mode === "deep" ? "deep" : "quick";
  const timeoutMs = Number(opts.timeoutMs || (synthesize ? (mode === "deep" ? 55000 : 42000) : 12000));
  const nowIsoUtc = String(opts.currentUtcIso || new Date().toISOString());
  const payload = {
    query,
    mode,
    synthesize,
    max_results: maxResults,
    use_web: opts.useWeb !== false,
    use_rag: opts.useRag !== false,
    current_utc_iso: nowIsoUtc,
    ...(opts.currentUtcHuman ? { current_utc_human: String(opts.currentUtcHuman) } : {}),
    ...(opts.useCache === false ? { use_cache: false } : {}),
    ...(opts.answerStyle ? { answer_style: String(opts.answerStyle) } : {}),
    ...(opts.templateId ? { template_id: String(opts.templateId) } : {}),
    ...(Array.isArray(opts.specialists) && opts.specialists.length ? { specialists: opts.specialists } : {}),
  };

  let res;
  try {
    res = await dispatchA30Fetch(env, endpoint, payload, {
      accept: "application/json",
      service: opts.service || "openaw",
      signal: opts.signal || AbortSignal.timeout(timeoutMs),
      fetchImpl: opts.fetchImpl || fetch,
      hop: Boolean(opts.hop),
    });
  } catch {
    return null;
  }
  if (!res || !res.ok) return null;
  const ct = String(res.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) return null;
  const data = await res.json().catch(() => null);
  if (!data || typeof data !== "object") return null;

  const rawList = Array.isArray(data.results)
    ? data.results
    : Array.isArray(data.sources)
      ? data.sources
      : [];
  const results = normalizeA30Sources(rawList, maxResults, query);
  const answer = String(data.answer || data.synthesis || "").trim();
  if (!results.length && !answer) return null;

  const citations = results.map((r) => r.url).filter(Boolean);
  const rawEngine = String(data.engine || "a30.sh").trim();
  const engine = rawEngine.startsWith("a30.sh") ? rawEngine : `a30.sh:${rawEngine}`;

  return {
    ok: true,
    query,
    mode,
    results,
    sources: results,
    answer,
    synthesis: answer,
    citations,
    synthesized: Boolean(answer),
    specialists_dispatched: Array.isArray(data.specialists_dispatched) ? data.specialists_dispatched : [],
    specialist_reports: Array.isArray(data.specialist_reports) ? data.specialist_reports : [],
    follow_ups: Array.isArray(data.follow_ups) ? data.follow_ups : [],
    provider: "a30.sh",
    engine,
    edge_engine: engine,
    total_results: results.length,
    elapsed_ms: Number(data.elapsed_ms || 0),
  };
}

/**
 * Stream live multi-specialist sources + tokens from a30.sh /api/ask/stream.
 * Parses `event: <name>\ndata: <json>\n\n` frames and bridges to openAW callbacks.
 * Returns summary object if sources or tokens arrived, else null so caller falls back cleanly.
 */
export async function streamA30Ask(env, opts = {}) {
  if (!isA30SearchEnabled(env)) return null;
  const query = String(opts.query || "").trim();
  if (!query) return null;
  const mode = opts.mode === "deep" ? "deep" : "quick";
  const maxResults = Math.min(Math.max(Number(opts.maxResults) || 8, 1), 16);
  const timeoutMs = Number(opts.timeoutMs || (mode === "deep" ? 58000 : 45000));
  const nowIsoUtc = String(opts.currentUtcIso || new Date().toISOString());
  const payload = {
    query,
    mode,
    use_web: opts.useWeb !== false,
    use_rag: opts.useRag !== false,
    enable_thinking: Boolean(opts.enableThinking),
    current_utc_iso: nowIsoUtc,
    ...(opts.currentUtcHuman ? { current_utc_human: String(opts.currentUtcHuman) } : {}),
    ...(opts.useCache === false ? { use_cache: false } : {}),
    ...(opts.answerStyle ? { answer_style: String(opts.answerStyle) } : {}),
    ...(opts.templateId ? { template_id: String(opts.templateId) } : {}),
  };

  let res;
  try {
    res = await dispatchA30Fetch(env, "/api/ask/stream", payload, {
      accept: "text/event-stream",
      service: opts.service || "openaw",
      signal: opts.signal || AbortSignal.timeout(timeoutMs),
      fetchImpl: opts.fetchImpl || fetch,
      hop: Boolean(opts.hop),
    });
  } catch {
    return null;
  }
  if (!res || !res.ok || !res.body) return null;
  const ct = String(res.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("text/event-stream")) return null;

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let currentEvent = "";
  let sources = [];
  let specialists = [];
  let answer = "";
  let engine = "a30.sh";
  let cacheHit = false;
  let sawError = false;
  let sawDone = false;
  let timedOut = false;

  const handleFrame = (evName, dataStr) => {
    let parsed = null;
    try { parsed = JSON.parse(dataStr); } catch { return; }
    if (!parsed || typeof parsed !== "object") return;
    if (evName === "sources") {
      sources = normalizeA30Sources(parsed.sources || parsed.results || [], maxResults, query);
      specialists = Array.isArray(parsed.specialists_dispatched) ? parsed.specialists_dispatched : specialists;
      cacheHit = Boolean(parsed.cache_hit);
      if (typeof opts.onSources === "function") {
        opts.onSources({ sources, specialists_dispatched: specialists, cache_hit: cacheHit });
      }
    } else if (evName === "reasoning") {
      const txt = String(parsed.text || "");
      if (txt && typeof opts.onReasoning === "function") opts.onReasoning(txt);
    } else if (evName === "delta") {
      const txt = String(parsed.text || "");
      if (txt) {
        answer += txt;
        if (typeof opts.onDelta === "function") opts.onDelta(txt);
      }
    } else if (evName === "done") {
      sawDone = true;
      if (!answer && typeof parsed.answer === "string" && parsed.answer.trim()) {
        answer = parsed.answer.trim();
        if (typeof opts.onDelta === "function") opts.onDelta(answer);
      }
      if (!sources.length && Array.isArray(parsed.sources)) {
        sources = normalizeA30Sources(parsed.sources, maxResults, query);
      }
      if (Array.isArray(parsed.specialists_dispatched) && parsed.specialists_dispatched.length) {
        specialists = parsed.specialists_dispatched;
      }
      if (parsed.engine) {
        const rawEng = String(parsed.engine).trim();
        engine = rawEng.startsWith("a30.sh") ? rawEng : `a30.sh:${rawEng}`;
      }
      if (typeof opts.onDone === "function") opts.onDone(parsed);
    } else if (evName === "error") {
      sawError = true;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, "");
        if (!line) {
          currentEvent = "";
          continue;
        }
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          const dataStr = line.slice(5).trim();
          if (dataStr && dataStr !== "[DONE]") {
            handleFrame(currentEvent || "message", dataStr);
          }
        }
      }
    }
  } catch {
    timedOut = true;
    if (!answer.trim()) return null;
  }

  const finalAns = answer.trim();
  if (!finalAns || sawError) return null;

  return {
    ok: true,
    answer: finalAns,
    truncated: Boolean(timedOut || !sawDone),
    sources,
    citations: sources.map((s) => s.url).filter(Boolean),
    specialists_dispatched: specialists,
    provider: "a30.sh",
    engine,
    cache_hit: cacheHit,
  };
}
